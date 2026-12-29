//! Spotify playlists of any length, without a developer Client ID: exportify.net, an open tool that
//! signs in through Spotify's own page and saves playlists as CSV. It opens in an app window, and
//! what it saves goes straight into the import instead of the downloads folder.

use super::parsers::parse_import_file;
use super::ImportedCollection;
use std::io::{Cursor, Read};

const MAX_FILES: usize = 2_000;
const MAX_BYTES: u64 = 20 * 1024 * 1024;

/// A saved file: one playlist (.csv) or all of them (.zip).
pub fn read_export(name: &str, bytes: &[u8]) -> Vec<ImportedCollection> {
    if !bytes.starts_with(b"PK") {
        return playlist(name, &String::from_utf8_lossy(bytes));
    }
    let Ok(mut zip) = zip::ZipArchive::new(Cursor::new(bytes)) else { return Vec::new() };
    let mut out = Vec::new();
    let mut left = MAX_BYTES * 5;
    for i in 0..zip.len().min(MAX_FILES) {
        let Ok(file) = zip.by_index(i) else { continue };
        let name = file.name().map(|n| n.into_owned()).unwrap_or_default();
        let mut text = Vec::new();
        if !name.to_lowercase().ends_with(".csv") || file.take(MAX_BYTES.min(left)).read_to_end(&mut text).is_err() {
            continue;
        }
        left -= text.len() as u64;
        out.extend(playlist(&name, &String::from_utf8_lossy(&text)));
        if left == 0 {
            break;
        }
    }
    out
}

fn playlist(file: &str, text: &str) -> Vec<ImportedCollection> {
    let mut cols = parse_import_file(text, &file.replace('_', " "));
    for c in &mut cols {
        c.id = format!("spotify:export:{}", c.name);
        c.service = "spotify".into();
        for t in &mut c.tracks {
            t.artist = t.artist.replace(';', ", ");
        }
    }
    cols
}

#[cfg(desktop)]
pub use window::{forget, open};

#[cfg(desktop)]
mod window {
    use super::{read_export, MAX_BYTES};
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tauri::webview::DownloadEvent;
    use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};

    const LABEL: &str = "import-spotify";
    const PAGE: &str = "https://exportify.net";

    fn data_dir(app: &AppHandle) -> Option<PathBuf> {
        app.path().app_local_data_dir().ok().map(|d| d.join("import-spotify"))
    }

    /// The window stays open, so several playlists can be taken; each arrives as `import-collections`.
    pub fn open(app: &AppHandle) -> Result<(), String> {
        if let Some(w) = app.get_webview_window(LABEL) {
            let _ = w.unminimize();
            return w.set_focus().map_err(|e| e.to_string());
        }
        let dir = std::env::temp_dir().join(format!("vanish-export-{}", std::process::id()));
        let count = AtomicUsize::new(0);
        let handle = app.clone();
        let mut builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(Url::parse(PAGE).expect("static url")))
            .title("Spotify: войдите и нажмите Export у нужных плейлистов")
            .inner_size(980.0, 760.0)
            .on_download(move |_, event| match event {
                DownloadEvent::Requested { url, destination } => {
                    // The page saves what it made itself; nothing else is taken.
                    if !url.as_str().starts_with("blob:https://exportify.net/") {
                        return false;
                    }
                    let Some(name) = destination.file_name().map(ToOwned::to_owned) else { return false };
                    let folder = dir.join(count.fetch_add(1, Ordering::Relaxed).to_string());
                    if std::fs::create_dir_all(&folder).is_err() {
                        return false;
                    }
                    *destination = folder.join(name);
                    true
                }
                DownloadEvent::Finished { path, success, .. } => {
                    let app = handle.clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        let Some(path) = path.filter(|_| success) else {
                            let _ = app.emit_to("main", "import-collections", Vec::<super::ImportedCollection>::new());
                            return;
                        };
                        let fits = std::fs::metadata(&path).is_ok_and(|m| m.len() <= MAX_BYTES);
                        let bytes = if fits { std::fs::read(&path).unwrap_or_default() } else { Vec::new() };
                        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                        let _ = app.emit_to("main", "import-collections", read_export(&name, &bytes));
                        // All playlists at once: nothing more to pick here, show them.
                        if name.ends_with(".zip") {
                            if let Some(main) = app.get_webview_window("main") {
                                let _ = main.unminimize();
                                let _ = main.set_focus();
                            }
                        }
                        if let Some(folder) = path.parent().filter(|p| p.to_string_lossy().contains("vanish-export-")) {
                            let _ = std::fs::remove_dir_all(folder);
                        }
                    });
                    true
                }
                _ => true,
            });
        if let Some(dir) = data_dir(app) {
            builder = builder.data_directory(dir);
        }
        builder.build().map(|_| ()).map_err(|e| e.to_string())
    }

    /// Sign out: the window's cookies go. The folder may stay locked until the app restarts.
    pub fn forget(app: &AppHandle) {
        if let Some(w) = app.get_webview_window(LABEL) {
            let _ = w.clear_all_browsing_data();
            let _ = w.destroy();
        }
        if let Some(dir) = data_dir(app) {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}
