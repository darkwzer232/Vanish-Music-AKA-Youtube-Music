import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Link2,
  FileText,
  UserRound,
  Loader2,
  Check,
  AlertTriangle,
  X,
  ChevronDown,
  ChevronRight,
  Play,
  FolderOpen,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "../../store/useAppStore";
import { importApi } from "../../lib/importBridge";
import { formatTime, plural } from "../../lib/format";
import { useKept } from "../../lib/kept";
import { addCollections } from "../../lib/importInbox";
import type {
  ImportAccountStatus,
  ImportedCollection,
  ImportJobProgress,
  ImportJobResult,
  MatchedTrack,
} from "../../types/import";
import type { Track } from "../../types/music";
import { say } from "../../i18n/say";
import { isMobile } from "../../lib/platform";

type SourceTab = "link" | "file" | "account";
type Service = keyof ImportAccountStatus;
type Phase = "pick" | "matching" | "review" | "saved";

const serviceLabel = (): Record<ImportedCollection["service"], string> => ({
  spotify: "Spotify",
  yandex: say("Яндекс Музыка", "Yandex Music"),
  soundcloud: "SoundCloud",
  youtube: "YouTube",
  apple: "Apple Music",
  deezer: "Deezer",
  file: say("Файл", "File"),
});

const songs = (n: number) => `${n} ${say(plural(n, "песня", "песни", "песен"), n === 1 ? "song" : "songs")}`;

const SPOTIFY_CLIENT_KEY = "vanish.import.spotifyClientId";

/** The matching job. It goes on while the user is on another page and is stopped with its button. */
const job = { id: "", running: false };

export const ImportView: React.FC = () => {
  const { pushToast, setTab, playTrack } = useAppStore(
    useShallow((s) => ({ pushToast: s.pushToast, setTab: s.setTab, playTrack: s.playTrack }))
  );

  const [phase, setPhase] = useKept<Phase>("import.phase", "pick");
  const [sourceTab, setSourceTab] = useKept<SourceTab>("import.sourceTab", "link");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useKept<string | null>("import.error", null);
  const [stage, setStage] = useState<string | null>(null);

  const [link, setLink] = useState("");
  const [pasted, setPasted] = useState("");
  const [accounts, setAccounts] = useState<ImportAccountStatus>({ spotify: false, yandex: false, soundcloud: false });
  const [spotifyClientId, setSpotifyClientId] = useState(() => localStorage.getItem(SPOTIFY_CLIENT_KEY) || "");
  const [redirectUri, setRedirectUri] = useState("");

  const [collections, setCollections] = useKept<ImportedCollection[]>("import.collections", []);
  const [selectedCols, setSelectedCols] = useKept<Set<string>>("import.selectedCols", () => new Set());

  const [progress, setProgress] = useKept<ImportJobProgress | null>("import.progress", null);
  const [result, setResult] = useKept<ImportJobResult | null>("import.result", null);
  /** key `${colIdx}:${trackIdx}` -> included in save */
  const [excluded, setExcluded] = useKept<Set<string>>("import.excluded", () => new Set());
  const [likesToFavorites, setLikesToFavorites] = useKept("import.likesToFavorites", true);
  const [openCol, setOpenCol] = useKept<number | null>("import.openCol", null);
  const [savedCount, setSavedCount] = useKept("import.savedCount", 0);
  const [arrived, setArrived] = useKept("import.arrived", 0);
  const listRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!arrived || !listRef.current) return;
    listRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    setArrived(0);
  }, [arrived, setArrived]);

  useEffect(() => {
    void importApi.accountStatus().then((r) => r.ok && setAccounts(r.data));
    void importApi.spotifyRedirectUri().then(setRedirectUri);
    const offProgress = importApi.onProgress((p) => {
      if (p.jobId === job.id) setProgress(p);
    });
    const offStage = importApi.onStage(setStage);
    return () => {
      offProgress();
      offStage();
    };
  }, []);


  const run = useCallback(
    async <T,>(label: string, fn: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>) => {
      setBusy(label);
      setError(null);
      setStage(null);
      try {
        const r = await fn();
        if (!r.ok) {
          setError(r.error);
          return null;
        }
        return r.data;
      } catch (err) {
        setError(String(err));
        return null;
      } finally {
        setBusy(null);
        setStage(null);
      }
    },
    []
  );

  const loadLink = async () => {
    const cols = await run("link", () => importApi.loadLink(link));
    if (cols) {
      addCollections(cols);
      setLink("");
    }
  };

  const openSpotify = async () => {
    await run("open-spotify", () => importApi.openSpotify());
  };

  const loadPasted = async () => {
    const cols = await run("text", () => importApi.loadText(pasted, say("Мой список", "My list")));
    if (cols) {
      addCollections(cols);
      setPasted("");
    }
  };

  const pickFiles = async () => {
    const cols = await run("files", () => importApi.pickFiles());
    if (cols) addCollections(cols);
  };

  const connect = async (service: Service) => {
    if (service === "spotify") localStorage.setItem(SPOTIFY_CLIENT_KEY, spotifyClientId.trim());
    const cid = /^[a-f0-9]{32}$/i.test(spotifyClientId.trim()) ? spotifyClientId.trim() : undefined;
    const st = await run(`connect-${service}`, () => importApi.connect(service, service === "spotify" ? cid : undefined));
    if (st) setAccounts(st);
  };

  const disconnect = async (service: Service) => {
    const st = await run(`disconnect-${service}`, () => importApi.disconnect(service));
    if (st) setAccounts(st);
  };

  const loadAccount = async (service: Service) => {
    const cols = await run(`account-${service}`, () => importApi.loadAccount(service));
    if (cols) addCollections(cols);
  };

  const chosen = collections.filter((c) => selectedCols.has(c.id));
  const chosenTracks = chosen.reduce((n, c) => n + c.tracks.length, 0);

  const startMatching = async () => {
    if (!chosen.length) return;
    const jobId = `job_${Date.now().toString(36)}`;
    job.id = jobId;
    setProgress({ jobId, state: "matching", collectionName: chosen[0].name, done: 0, total: chosen[0].tracks.length, matched: 0, weak: 0, missing: 0 });
    setPhase("matching");
    setError(null);
    job.running = true;
    const r = await importApi.match(jobId, chosen).finally(() => {
      if (job.id === jobId) job.running = false;
    });
    if (!r.ok) {
      setError(r.error);
      setPhase("pick");
      return;
    }
    // Weak matches start unchecked: the user confirms them in the review list
    const ex = new Set<string>();
    r.data.collections.forEach((c, ci) =>
      c.results.forEach((m, ti) => {
        if (m.status !== "matched") ex.add(`${ci}:${ti}`);
      })
    );
    setExcluded(ex);
    setResult(r.data);
    setOpenCol(null);
    setPhase("review");
  };

  const cancelMatching = () => {
    if (job.id) void importApi.cancel(job.id);
  };

  const toSave = useMemo(() => {
    if (!result) return [];
    return result.collections.map((c, ci) => {
      const seen = new Set<string>();
      const tracks: Track[] = [];
      c.results.forEach((m, ti) => {
        if (!m.match || excluded.has(`${ci}:${ti}`) || seen.has(m.match.id)) return;
        seen.add(m.match.id);
        tracks.push(m.match);
      });
      return { name: c.collection.name, kind: c.collection.kind, tracks };
    });
  }, [result, excluded]);
  const toSaveCount = toSave.reduce((n, i) => n + i.tracks.length, 0);

  const save = async () => {
    const r = await run("save", () => importApi.save({ items: toSave, likesToFavorites }));
    if (!r) return;
    useAppStore.setState({ library: r.library });
    setSavedCount(r.added);
    setPhase("saved");
    pushToast(`${say("Импортировано песен", "Songs imported")}: ${r.added}`, "accent");
  };

  const reset = () => {
    setPhase("pick");
    setCollections([]);
    setSelectedCols(new Set());
    setResult(null);
    setProgress(null);
    setError(null);
  };

  const toggleExcluded = (key: string) =>
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // ───────────────────────── render ─────────────────────────

  return (
    <div className="import-wrap">
      <header className="import-head">
        <h1 className="greeting-title">{say("Перенос музыки", "Bring your music")}</h1>
        <p className="import-lead">
          {say("Плейлисты и альбомы из Spotify, YouTube, Apple Music, Deezer, Яндекс Музыки и SoundCloud. Каждую песню я найду на YouTube Music и сохраню в медиатеку Vanish.", "Playlists and albums from Spotify, YouTube, Apple Music, Deezer, Yandex Music and SoundCloud. Every song is looked up on YouTube Music and saved to your Vanish library.")}
        </p>
      </header>

      <ol className="import-steps" aria-label={say("Шаги импорта", "Import steps")}>
        {([say("Источник", "Source"), say("Поиск совпадений", "Finding the songs"), say("Проверка и сохранение", "Check and save")] as const).map((label, i) => {
          const idx = phase === "pick" ? 0 : phase === "matching" ? 1 : 2;
          return (
            <li key={label} className={i === idx ? "active" : i < idx ? "done" : ""}>
              <span className="import-step-num">{i < idx ? <Check size={12} /> : i + 1}</span>
              {label}
            </li>
          );
        })}
      </ol>

      {error && (
        <div className="import-alert" role="alert">
          <AlertTriangle size={15} />
          <span>{error}</span>
          <button className="icon-btn" aria-label={say("Скрыть", "Hide")} onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {phase === "pick" && (
        <>
          <div className="seg-tabs" role="tablist">
            {(
              [
                ["link", say("Ссылка", "Link"), <Link2 key="i" size={13} />],
                ["file", say("Файл или список", "File or list"), <FileText key="i" size={13} />],
                ["account", say("Аккаунт", "Account"), <UserRound key="i" size={13} />],
              ] as const
            ).map(([id, label, icon]) => (
              <button
                key={id}
                role="tab"
                aria-selected={sourceTab === id}
                className={`seg-tab ${sourceTab === id ? "active" : ""}`}
                onClick={() => setSourceTab(id)}
              >
                <span className="import-tab-icon">{icon}</span>
                {label}
              </button>
            ))}
          </div>

          <section className="import-card">
            {sourceTab === "link" && (
              <>
                <form
                  className="import-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (link.trim()) void loadLink();
                  }}
                >
                  <input
                    className="field-input import-grow"
                    placeholder={say("Вставьте ссылку из любого сервиса, можно несколько сразу", "Paste a link from any service, several at once is fine")}
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    aria-label={say("Ссылка на плейлист или альбом", "Link to a playlist or album")}
                  />
                  <button className="btn-primary" type="submit" disabled={!link.trim() || busy !== null}>
                    {busy === "link" ? <Loader2 size={14} className="spin" /> : null} {say("Загрузить", "Load")}
                  </button>
                </form>
                <ul className="import-hints">
                  <li>
                    <b>Spotify</b> {say("— плейлист, альбом или трек. По ссылке видны только первые 100 песен. Целиком свои плейлисты берите во вкладке «Аккаунт».", "— a playlist, an album or a song. A link shows only the first 100 songs. Take your own playlists whole under “Account”.")}
                  </li>
                  <li>
                    <b>YouTube, Apple Music, Deezer</b> {say("— плейлист, альбом или песня.", "— a playlist, an album or a song.")}
                  </li>
                  <li>
                    <b>{say("Яндекс Музыка", "Yandex Music")}</b> {say("— публичный плейлист или альбом.", "— a public playlist or an album.")}
                  </li>
                  <li>
                    <b>SoundCloud</b> {say("— трек, плейлист или ссылка на свой профиль: сразу приедут лайки и все плейлисты, без входа.", "— a song, a playlist or the link to your profile: your likes and all playlists come at once, no sign-in.")}
                  </li>
                </ul>
              </>
            )}

            {sourceTab === "file" && (
              <>
                <div className="import-row">
                  <button className="btn-primary" onClick={() => void pickFiles()} disabled={busy !== null}>
                    {busy === "files" ? <Loader2 size={14} className="spin" /> : <FolderOpen size={14} />} {say("Выбрать файлы", "Choose files")}
                  </button>
                  <span className="setting-desc">{say("JSON, CSV, M3U или TXT; можно несколько сразу", "JSON, CSV, M3U or TXT; several at once is fine")}</span>
                </div>
                <ul className="import-hints">
                  <li>
                    <b>{say("Весь Spotify", "All of Spotify")}</b>{say(": запросите «Данные аккаунта» в настройках конфиденциальности Spotify и выберите из архива", ": ask for “Account data” in Spotify's privacy settings, then choose these from the archive:")} <code>YourLibrary.json</code> и <code>Playlist*.json</code>.
                  </li>
                  <li>
                    <b>CSV</b> {say("из Exportify, TuneMyMusic, Soundiiz и похожих сервисов.", "from Exportify, TuneMyMusic, Soundiiz and the like.")}
                  </li>
                </ul>
                <label className="setting-label" htmlFor="import-paste">
                  {say("Или вставьте список, по песне на строку", "Or paste a list, one song per line")}
                </label>
                <textarea
                  id="import-paste"
                  className="field-input import-textarea"
                  placeholder={"Кино — Группа крови\nDaft Punk - Get Lucky\nRadiohead – Creep 3:56"}
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  rows={6}
                />
                <div className="import-row">
                  <button className="btn-ghost" onClick={() => void loadPasted()} disabled={!pasted.trim() || busy !== null}>
                    {busy === "text" ? <Loader2 size={14} className="spin" /> : null} {say("Разобрать список", "Read the list")}
                  </button>
                </div>
              </>
            )}

            {sourceTab === "account" && (
              <div className="import-services">
                <ServiceCard
                  name="Spotify"
                  connected={accounts.spotify}
                  busy={busy}
                  service="spotify"
                  onConnect={connect}
                  onDisconnect={disconnect}
                  onLoad={loadAccount}
                  pick={openSpotify}
                  extra={
                    !accounts.spotify && (
                      <div className="import-spotify-setup">
                        <p className="setting-desc">
                          {isMobile
                            ? say("В браузере откроется Exportify. Войдите в Spotify, нажмите Export у нужных плейлистов, вернитесь сюда и выберите файлы CSV во вкладке «Файл или список».", "Exportify opens in the browser. Sign in to Spotify, press Export next to the playlists you want, come back and choose the CSV files under “File or list”.")
                            : say("Откроется окно Exportify. Нажмите Get Started, войдите в Spotify и нажмите Export у нужных плейлистов: они сразу появятся здесь, целиком и вместе с любимыми песнями. Export All берёт всё сразу.", "The Exportify window opens. Press Get Started, sign in to Spotify and press Export next to the playlists you want: they appear here at once, complete, your liked songs too. Export All takes everything.")}
                        </p>
                        <details className="import-advanced">
                          <summary>{say("Свой Client ID разработчика (необязательно)", "Your own developer Client ID (optional)")}</summary>
                          <p className="setting-desc">
                            {say("Другой способ: создайте приложение на developer.spotify.com, добавьте Redirect URI", "Another way: create an app at developer.spotify.com, add the Redirect URI")} <code>{redirectUri}</code> {say("и вставьте Client ID — тогда используется официальный вход Spotify.", "and paste its Client ID: Spotify's official sign-in is then used.")}
                          </p>
                          <input
                            className="field-input"
                            placeholder={say("Client ID (32 символа)", "Client ID (32 characters)")}
                            value={spotifyClientId}
                            onChange={(e) => setSpotifyClientId(e.target.value)}
                            aria-label="Spotify Client ID"
                            spellCheck={false}
                          />
                          <button
                            className="btn-ghost"
                            onClick={() => void connect("spotify")}
                            disabled={busy !== null || !/^[a-f0-9]{32}$/i.test(spotifyClientId.trim())}
                          >
                            {busy === "connect-spotify" ? <Loader2 size={14} className="spin" /> : null} {say("Войти с этим Client ID", "Sign in with this Client ID")}
                          </button>
                        </details>
                      </div>
                    )
                  }
                />
                <ServiceCard
                  name={say("Яндекс Музыка", "Yandex Music")}
                  connected={accounts.yandex}
                  busy={busy}
                  service="yandex"
                  onConnect={connect}
                  onDisconnect={disconnect}
                  onLoad={loadAccount}
                  extra={
                    !accounts.yandex && (
                      <p className="setting-desc">{say("Откроется окно входа Яндекса. «Мне нравится» и все ваши плейлисты.", "Yandex's sign-in window opens. Your likes and all your playlists.")}</p>
                    )
                  }
                />
                <div className="import-service soundcloud">
                  <div className="import-row import-between">
                    <span className="import-service-name">
                      <span className="status-dot" />
                      SoundCloud
                    </span>
                    <button className="btn-primary" onClick={() => setSourceTab("link")} disabled={busy !== null}>
                      {say("Вставить ссылку на профиль", "Paste your profile link")}
                    </button>
                  </div>
                  <p className="setting-desc">
                    {say("Вход не нужен: по ссылке вида soundcloud.com/ваше-имя приедут лайки и открытые плейлисты.", "No sign-in needed: a link like soundcloud.com/your-name brings your likes and public playlists.")}
                  </p>
                </div>
                {stage && (
                  <p className="import-stage">
                    <Loader2 size={13} className="spin" /> {stage}
                  </p>
                )}
              </div>
            )}
          </section>

          {collections.length > 0 && (
            <section className="import-card" ref={listRef}>
              <div className="import-row import-between">
                <h2 className="settings-group-title">{say("Что переносим", "What to bring")}</h2>
                <span className="setting-desc">
                  {chosen.length} {say("из", "of")} {collections.length} · {songs(chosenTracks)}
                </span>
              </div>
              <ul className="import-cols">
                {collections.map((c) => (
                  <li key={c.id}>
                    <label className="import-col">
                      <input
                        type="checkbox"
                        checked={selectedCols.has(c.id)}
                        onChange={() =>
                          setSelectedCols((prev) => {
                            const next = new Set(prev);
                            if (next.has(c.id)) next.delete(c.id);
                            else next.add(c.id);
                            return next;
                          })
                        }
                      />
                      <span className="import-col-main">
                        <span className="item-title">{c.name}</span>
                        <span className="item-sub">
                          {serviceLabel()[c.service]} · {c.kind === "likes" ? say("лайки", "likes") : say("плейлист", "playlist")} · {songs(c.tracks.length)}
                        </span>
                        {c.truncatedNote && <span className="import-note">{c.truncatedNote}</span>}
                      </span>
                    </label>
                    <button
                      className="icon-btn"
                      aria-label={`${say("Убрать", "Remove")} ${c.name}`}
                      onClick={() => {
                        setCollections((prev) => prev.filter((x) => x.id !== c.id));
                        setSelectedCols((prev) => {
                          const next = new Set(prev);
                          next.delete(c.id);
                          return next;
                        });
                      }}
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="import-row">
                <button className="btn-primary" onClick={() => void startMatching()} disabled={!chosen.length || busy !== null}>
                  {say("Найти на YouTube Music", "Find on YouTube Music")}
                </button>
                <span className="setting-desc">≈ {Math.max(1, Math.round((chosenTracks * 0.5) / 60))} {say("мин.", "min")}</span>
              </div>
            </section>
          )}
        </>
      )}

      {phase === "matching" && progress && (
        <section className="import-card" aria-live="polite">
          <div className="import-row import-between">
            <h2 className="settings-group-title">{progress.collectionName}</h2>
            <span className="setting-desc">
              {progress.done} / {progress.total}
            </span>
          </div>
          <div
            className="import-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.done}
          >
            <span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
          </div>
          <div className="import-counts">
            <span className="ok">
              <Check size={13} /> {progress.matched} {say("найдено", "found")}
            </span>
            <span className="weak">
              <AlertTriangle size={13} /> {progress.weak} {say("под вопросом", "unsure")}
            </span>
            <span className="miss">
              <X size={13} /> {progress.missing} {say("нет", "not found")}
            </span>
          </div>
          <div className="import-row">
            <button className="btn-ghost" onClick={cancelMatching} disabled={progress.state === "cancelled"}>
              {say("Остановить", "Stop")}
            </button>
            <span className="setting-desc">{say("Найденное до остановки не потеряется.", "What was found before stopping is kept.")}</span>
          </div>
        </section>
      )}

      {(phase === "review" || phase === "saved") && result && (
        <section className="import-card">
          {phase === "saved" ? (
            <div className="import-done">
              <Check size={22} />
              <div>
                <h2 className="settings-group-title">{say("Готово", "Done")}: {songs(savedCount)} {say("в медиатеке", "in the library")}</h2>
                <p className="setting-desc">{say("Плейлисты появились в боковой панели, лайки — в «Избранном».", "Playlists are in the sidebar, likes in Favorites.")}</p>
              </div>
              <button className="btn-primary" onClick={() => setTab("library")}>
                {say("Открыть медиатеку", "Open the library")}
              </button>
              <button className="btn-ghost" onClick={reset}>
                {say("Импортировать ещё", "Import more")}
              </button>
            </div>
          ) : (
            <>
              <div className="import-row import-between">
                <h2 className="settings-group-title">{say("Проверьте совпадения", "Check the matches")}</h2>
                <span className="setting-desc">{say("Песни «под вопросом» отмечены выключенными — включите те, что подходят.", "Unsure songs are switched off: switch on the ones that fit.")}</span>
              </div>
              <ul className="import-results">
                {result.collections.map((c, ci) => {
                  const counts = countStatuses(c.results);
                  const isOpen = openCol === ci;
                  return (
                    <li key={c.collection.id}>
                      <button className="import-result-head" onClick={() => setOpenCol(isOpen ? null : ci)} aria-expanded={isOpen}>
                        {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        <span className="item-title">{c.collection.name}</span>
                        <span className="import-counts">
                          <span className="ok">{counts.matched}</span>
                          <span className="weak">{counts.weak}</span>
                          <span className="miss">{counts.missing}</span>
                        </span>
                        <span className="setting-desc">{say("в сохранение", "to save")}: {toSave[ci]?.tracks.length ?? 0}</span>
                      </button>
                      {isOpen && (
                        <div className="import-table" role="table">
                          {c.results.map((m, ti) => {
                            const key = `${ci}:${ti}`;
                            return (
                              <div key={key} className={`import-tr ${m.status}`} role="row">
                                <input
                                  type="checkbox"
                                  aria-label={say("Сохранять эту песню", "Save this song")}
                                  disabled={!m.match}
                                  checked={Boolean(m.match) && !excluded.has(key)}
                                  onChange={() => toggleExcluded(key)}
                                />
                                <span className="import-td" role="cell">
                                  <span className="item-title">{m.source.title}</span>
                                  <span className="item-sub">
                                    {m.source.artist || "—"}
                                    {m.source.durationSec ? ` · ${formatTime(m.source.durationSec)}` : ""}
                                  </span>
                                </span>
                                <span className="import-td" role="cell">
                                  {m.match ? (
                                    <>
                                      <span className="item-title">{m.match.title}</span>
                                      <span className="item-sub">
                                        {m.match.artist}
                                        {m.match.durationSec ? ` · ${formatTime(m.match.durationSec)}` : ""}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="item-sub">{say("Не найдено на YouTube Music", "Not found on YouTube Music")}</span>
                                  )}
                                </span>
                                {m.match && (
                                  <button
                                    className="icon-btn"
                                    aria-label={`${say("Послушать", "Listen to")} ${m.match.title}`}
                                    onClick={() => void playTrack(m.match!, [m.match!], 0)}
                                  >
                                    <Play size={13} />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <label className="import-col">
                <input type="checkbox" checked={likesToFavorites} onChange={(e) => setLikesToFavorites(e.target.checked)} />
                <span className="setting-desc">{say("Лайки добавить в «Избранное» (иначе — отдельным плейлистом)", "Add likes to Favorites (otherwise as a playlist)")}</span>
              </label>
              <div className="import-row">
                <button className="btn-primary" onClick={() => void save()} disabled={!toSaveCount || busy !== null}>
                  {busy === "save" ? <Loader2 size={14} className="spin" /> : null} {say("Сохранить песен:", "Save songs:")} {toSaveCount}
                </button>
                <button className="btn-ghost" onClick={reset}>
                  {say("Отмена", "Cancel")}
                </button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
};

function countStatuses(results: MatchedTrack[]) {
  const c = { matched: 0, weak: 0, missing: 0 };
  for (const r of results) c[r.status] += 1;
  return c;
}

const ServiceCard: React.FC<{
  name: string;
  service: Service;
  connected: boolean;
  busy: string | null;
  extra?: React.ReactNode;
  connectDisabled?: boolean;
  /** Opens a window to choose playlists in, in place of the sign-in. */
  pick?: () => void;
  onConnect: (s: Service) => void;
  onDisconnect: (s: Service) => void;
  onLoad: (s: Service) => void;
}> = ({ name, service, connected, busy, extra, connectDisabled, pick, onConnect, onDisconnect, onLoad }) => (
  <div className={`import-service ${service}`}>
    <div className="import-row import-between">
      <span className="import-service-name">
        <span className={`status-dot ${connected ? "live" : ""}`} />
        {name}
      </span>
      <span className="import-row">
        {connected ? (
          <>
            <button className="btn-primary" onClick={() => onLoad(service)} disabled={busy !== null}>
              {busy === `account-${service}` ? <Loader2 size={14} className="spin" /> : null} {say("Загрузить мою музыку", "Load my music")}
            </button>
            <button className="btn-ghost" onClick={() => onDisconnect(service)} disabled={busy !== null}>
              {say("Выйти", "Sign out")}
            </button>
          </>
        ) : pick ? (
          <>
            <button className="btn-primary" onClick={pick} disabled={busy !== null}>
              {say("Выбрать плейлисты", "Choose playlists")}
            </button>
            {!isMobile && (
              <button className="btn-ghost" onClick={() => onDisconnect(service)} disabled={busy !== null}>
                {say("Забыть вход", "Forget sign-in")}
              </button>
            )}
          </>
        ) : (
          <button className="btn-ghost" onClick={() => onConnect(service)} disabled={busy !== null || connectDisabled}>
            {busy === `connect-${service}` ? <Loader2 size={14} className="spin" /> : null} {say("Войти", "Sign in")}
          </button>
        )}
      </span>
    </div>
    {extra}
  </div>
);
