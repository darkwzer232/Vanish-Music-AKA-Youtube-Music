//! Public lists by link: YouTube (Music), Apple Music, Deezer; short links of every service.

use super::parsers::mk_str;
use super::sources::{client, collection, get_json, s, Body};
use super::{ImportedCollection, ImportedTrack};
use crate::innertube::{self, parse::Track};
use regex::Regex;
use reqwest::Url;
use serde_json::Value;
use std::sync::LazyLock;
use tauri::AppHandle;

const MAX_LINKS: usize = 20;
const MAX_TRACKS: usize = 10_000;

static LINK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"https?://[^\s<>"«»]+|spotify:(?:playlist|album|track):[A-Za-z0-9]+"#).unwrap());
static BARE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:www\.)?(?:[a-z]+\.)?(?:spotify\.com|spotify\.link|youtube\.com|youtu\.be|apple\.com|deezer\.com|soundcloud\.com|yandex\.[a-z]+)/").unwrap()
});

/// Links in a pasted text, each once. A one-line field glues pasted lines together.
pub fn find_links(raw: &str) -> Vec<String> {
    let text = raw.trim().replace("http://", " http://").replace("https://", " https://");
    let text = if BARE.is_match(text.trim()) { format!("https://{}", text.trim()) } else { text };
    let mut out: Vec<String> = Vec::new();
    for m in LINK.find_iter(&text) {
        let link = m.as_str().trim_end_matches(['.', ',', ';', ')', ']', '!', '\'']).to_string();
        if !out.contains(&link) && out.len() < MAX_LINKS {
            out.push(link);
        }
    }
    out
}

pub fn is_short(url: &Url) -> bool {
    matches!(url.host_str().unwrap_or(""), "spotify.link" | "spotify.app.link" | "link.deezer.com" | "deezer.page.link" | "on.soundcloud.com")
}

static LANDING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"https://open\.spotify\.com/(?:intl-[a-z]+/)?(?:playlist|album|track)/[A-Za-z0-9]+").unwrap());

/// Where a short link leads. Spotify's may answer with a page that holds the address.
pub async fn follow(url: &Url) -> Result<Url, String> {
    let res = client().get(url.clone()).send().await.map_err(|e| format!("Сервис не отвечает: {e}"))?;
    let end = res.url().clone();
    if !is_short(&end) {
        return Ok(end);
    }
    let html = res.text().await.unwrap_or_default();
    LANDING.find(&html).and_then(|m| Url::parse(m.as_str()).ok()).ok_or_else(|| "Короткая ссылка никуда не ведёт. Скопируйте полную.".into())
}

// ───────────── YouTube ─────────────

#[derive(Debug, PartialEq)]
pub enum YouTube {
    List(String, &'static str),
    Song(String),
}

pub fn youtube_target(url: &Url) -> Option<YouTube> {
    let q = |key: &str| url.query_pairs().find(|(k, _)| k == key).map(|(_, v)| v.into_owned()).filter(|v| !v.is_empty());
    let path: Vec<&str> = url.path().split('/').filter(|p| !p.is_empty()).collect();
    let video = if url.host_str() == Some("youtu.be") { path.first().map(|p| p.to_string()) } else { q("v") };
    // "RD…" is an endless mix started from the song, not a list somebody made.
    if let Some(list) = q("list").filter(|l| video.is_none() || !l.starts_with("RD")) {
        return Some(YouTube::List(list, "playlist"));
    }
    if let Some(v) = video {
        return Some(YouTube::Song(v));
    }
    match path.as_slice() {
        ["browse", id] if id.starts_with("MPRE") => Some(YouTube::List(id.to_string(), "album")),
        ["browse", id] if id.starts_with("VL") => Some(YouTube::List(id.to_string(), "playlist")),
        ["shorts" | "live", id, ..] => Some(YouTube::Song(id.to_string())),
        _ => None,
    }
}

fn exact(t: Track) -> Option<ImportedTrack> {
    let mut song = mk_str(&t.title, &t.artist, t.album.as_deref(), Some(f64::from(t.duration_sec)))?;
    song.exact = Some(t);
    Some(song)
}

pub async fn youtube(app: &AppHandle, url: &Url, language: &str) -> Result<ImportedCollection, String> {
    let (id, name, tracks) = match youtube_target(url).ok_or("Поддерживаются ссылки YouTube на плейлист, альбом или песню")? {
        YouTube::List(id, kind) => {
            let list = innertube::yt_collection(app.clone(), language.into(), id.clone(), kind.into())
                .await
                .map_err(|_| "YouTube не отдал этот список. Если он приватный, войдите через Google.".to_string())?;
            (id, list.title, list.tracks)
        }
        YouTube::Song(id) => {
            let mix = innertube::yt_radio(app.clone(), language.into(), id.clone()).await?;
            let song = mix.into_iter().find(|t| t.id == id).ok_or("YouTube не нашёл эту песню")?;
            (id, song.title.clone(), vec![song])
        }
    };
    if tracks.is_empty() {
        return Err("В этом списке YouTube нет песен, или он приватный: тогда войдите через Google.".into());
    }
    Ok(collection(format!("youtube:{id}"), "youtube", "playlist", name, tracks.into_iter().filter_map(exact).collect()))
}

// ───────────── Apple Music ─────────────

static APPLE_DATA: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"<script[^>]*id="?serialized-server-data"?[^>]*>([\s\S]*?)</script>"#).unwrap());

pub async fn apple(url: &Url) -> Result<ImportedCollection, String> {
    let page = get_json(url.as_str(), &[], Body::None).await?;
    let song = url.query_pairs().find(|(k, _)| k == "i").map(|(_, v)| v.into_owned());
    parse_apple_page(page.as_str().unwrap_or(""), song.as_deref())
}

fn link_titles(v: &Value) -> String {
    let names: Vec<String> = v.as_array().into_iter().flatten().map(|a| s(a, "title")).filter(|n| !n.is_empty()).collect();
    names.join(", ")
}

/// The page of a playlist, an album or a song. `song`: only this one of the album.
pub fn parse_apple_page(html: &str, song: Option<&str>) -> Result<ImportedCollection, String> {
    let none = || "Apple Music не отдал список: он приватный, удалён или ссылка неверная".to_string();
    let raw = APPLE_DATA.captures(html).ok_or_else(none)?;
    let data: Value = serde_json::from_str(&raw[1]).map_err(|_| none())?;
    let root = data.get("data").unwrap_or(&data);
    let sections = root.pointer("/0/data/sections").and_then(Value::as_array).ok_or_else(none)?;
    let items = |kind: &str| {
        let section = sections.iter().find(|x| x.get("itemKind").and_then(Value::as_str) == Some(kind));
        section.and_then(|x| x.get("items")).and_then(Value::as_array).cloned().unwrap_or_default()
    };
    if let Some(one) = items("songDetailHeader").first() {
        let track = mk_str(&s(one, "title"), &s(one, "artists"), Some(&s(one, "album")), None).ok_or_else(none)?;
        return Ok(collection(format!("apple:song:{}:{}", track.artist, track.title), "apple", "playlist", track.title.clone(), vec![track]));
    }
    let header = items("containerDetailHeaderLockup").first().cloned().unwrap_or(Value::Null);
    let title = s(&header, "title");
    let by = link_titles(&header["subtitleLinks"]);
    let is_album = header.pointer("/contentDescriptor/kind").and_then(Value::as_str) == Some("album");
    let rows = items("trackLockup");
    let tracks: Vec<ImportedTrack> = rows
        .iter()
        .filter(|t| song.is_none_or(|id| t.pointer("/contentDescriptor/identifiers/storeAdamID").and_then(Value::as_str) == Some(id)))
        .filter_map(|t| {
            // Rows of an album name an artist only when it is not the album's own.
            let own = link_titles(&t["subtitleLinks"]);
            let artist = if own.is_empty() && is_album { by.clone() } else { own };
            let album = if is_album { title.clone() } else { link_titles(&t["tertiaryLinks"]) };
            mk_str(&s(t, "title"), &artist, Some(&album), t.get("duration").and_then(Value::as_f64).map(|d| d / 1000.0))
        })
        .collect();
    if tracks.is_empty() {
        return Err(none());
    }
    let id = header.pointer("/contentDescriptor/identifiers/storeAdamID").and_then(Value::as_str).unwrap_or(&title).to_string();
    let (id, name) = match song {
        Some(one) => (format!("apple:{id}:{one}"), tracks[0].title.clone()),
        None => (format!("apple:{id}"), title),
    };
    let mut col = collection(id, "apple", "playlist", if name.is_empty() { "Apple Music".into() } else { name }, tracks);
    // "1,234 songs, 80 hours": the page itself may show fewer.
    let footer = items("containerDetailTracklistFooterLockup").first().map(|f| s(f, "description")).unwrap_or_default();
    let total = footer.split_whitespace().find_map(|w| w.replace([',', '.', '\u{a0}'], "").parse::<usize>().ok()).unwrap_or(0);
    if song.is_none() && !is_album && total > col.tracks.len() {
        col.truncated_note = Some(format!("Страница Apple Music показывает {} из {total} песен.", col.tracks.len()));
    }
    Ok(col)
}

// ───────────── Deezer ─────────────

static DEEZER_PATH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"/(playlist|album|track)/([0-9]+)").unwrap());

async fn deezer_api(url: &str) -> Result<Value, String> {
    let v = get_json(url, &[], Body::None).await?;
    match v.pointer("/error/code").and_then(Value::as_u64) {
        None => Ok(v),
        Some(4) => Err("Deezer временно ограничил запросы. Попробуйте через минуту.".into()),
        Some(_) => Err("Deezer не отдал список: он приватный, удалён или ссылка неверная".into()),
    }
}

pub fn deezer_track(t: &Value, album: &str) -> Option<ImportedTrack> {
    let own = t.pointer("/album/title").and_then(Value::as_str).unwrap_or(album);
    let artist = t.pointer("/artist/name").and_then(Value::as_str).unwrap_or("");
    mk_str(&s(t, "title"), artist, Some(own), t.get("duration").and_then(Value::as_f64))
}

pub async fn deezer(url: &Url) -> Result<ImportedCollection, String> {
    let c = DEEZER_PATH.captures(url.path()).ok_or("Поддерживаются ссылки Deezer на плейлист, альбом или песню")?;
    let (kind, id) = (&c[1], &c[2]);
    let head = deezer_api(&format!("https://api.deezer.com/{kind}/{id}")).await?;
    let name = s(&head, "title");
    let tracks = if kind == "track" {
        deezer_track(&head, "").into_iter().collect()
    } else {
        let album = if kind == "album" { name.as_str() } else { "" };
        let mut tracks = Vec::new();
        let mut index = 0;
        while index < MAX_TRACKS {
            let page = deezer_api(&format!("https://api.deezer.com/{kind}/{id}/tracks?limit=100&index={index}")).await?;
            let rows = page.get("data").and_then(Value::as_array).cloned().unwrap_or_default();
            tracks.extend(rows.iter().filter_map(|t| deezer_track(t, album)));
            index += 100;
            if rows.is_empty() || page.get("next").is_none_or(Value::is_null) {
                break;
            }
        }
        tracks
    };
    Ok(collection(format!("deezer:{kind}:{id}"), "deezer", "playlist", if name.is_empty() { "Deezer".into() } else { name }, tracks))
}
