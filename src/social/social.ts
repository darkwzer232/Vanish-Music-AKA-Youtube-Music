// Friends, chat and "listen together" on the sync Supabase project (supabase/social.sql).
//
// The page never holds a refresh token: the Rust side signs in (sync) and hands out short
// access tokens through social_token. Row changes (messages, requests, what friends play)
// arrive through Realtime postgres_changes, filtered by RLS. A listen-together room is a
// private broadcast channel room:<code>; the host sends the playback state, guests follow.
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { isTauri } from "../lib/tauriVanish";
import { isMobile } from "../lib/platform";
import { onUserToggle, setTrackEndGuard, useAppStore } from "../store/useAppStore";
import { useProgressStore } from "../store/useProgressStore";
import type { Track } from "../types/music";
import { DRIFT_SEC, guestStep, HOST_LOST_MS, HostClock, nextLead, PositionClock, SETTLE_MS } from "./roomSync";
import { inFront, notify, useAlerts } from "./alerts";
import { countUnread, loadSeen, markSeen } from "./seen";
import { say } from "../i18n/say";

interface Session {
  url: string;
  key: string;
  userId: string;
  email: string;
}

export interface NowPlaying {
  id: string;
  title: string;
  artist: string;
  thumbnail: string;
  playing: boolean;
  room?: string | null;
}

export interface Profile {
  id: string;
  name: string;
  friend_code: string;
  now_playing: NowPlaying | null;
  seen_at: string;
}

export interface Friendship {
  requester: string;
  addressee: string;
  accepted: boolean;
}

export interface Message {
  id: number;
  sender: string;
  recipient: string;
  body: string;
  track: Track | null;
  room: string | null;
  created_at: string;
}

export interface RoomMember {
  id: string;
  name: string;
  host: boolean;
  /** A guest who paused for themselves. */
  held?: boolean;
}

interface RoomState {
  code: string;
  host: boolean;
  members: RoomMember[];
  /** Who leads the room; kept after the host drops out. */
  hostName: string;
  hostOnline: boolean;
  /** This guest paused on its own: the room goes on without it until it plays again. */
  held: boolean;
}

/** What the host broadcasts: enough for a guest to land on the same second. */
interface PlayState {
  track: Track | null;
  positionSec: number;
  playing: boolean;
  sentAt: number;
  /** Since 2.0.15. */
  rate?: number;
  name?: string;
}

type Status = "off" | "signed-out" | "loading" | "ready" | "no-schema" | "error";

interface SocialState {
  status: Status;
  error: string | null;
  me: Profile | null;
  profiles: Record<string, Profile>;
  friendships: Friendship[];
  messages: Message[];
  unread: Record<string, number>;
  openChat: string | null;
  room: RoomState | null;

  start: () => Promise<void>;
  stop: () => void;
  setName: (name: string) => Promise<void>;
  addFriend: (code: string) => Promise<void>;
  accept: (otherId: string) => Promise<void>;
  removeFriend: (otherId: string) => Promise<void>;
  /** Remove, and take no more requests. Adding them by code again lifts it. */
  blockUser: (otherId: string) => Promise<void>;
  setOpenChat: (id: string | null) => void;
  send: (to: string, body: string, extra?: { track?: Track; room?: string }) => Promise<void>;
  createRoom: () => Promise<string>;
  joinRoom: (code: string) => Promise<void>;
  leaveRoom: () => Promise<void>;
}

const ROOM_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const ROOM_CODE = /^[0-9A-Z]{10}$/;

export function newRoomCode(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ROOM_ALPHABET[b % 32]).join("");
}

/** Room codes are typed by hand: drop spaces and dashes, read O as 0 and I/L as 1. */
export function normalizeRoomCode(typed: string): string | null {
  const code = typed
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  return ROOM_CODE.test(code) ? code : null;
}


/** Where a guest should be, given the host's state and when it was sent. */
export function targetPosition(state: PlayState, now: number): number {
  if (!state.playing) return state.positionSec;
  return state.positionSec + (Math.max(0, now - state.sentAt) / 1000) * (state.rate ?? 1);
}

let client: SupabaseClient | null = null;
let session: Session | null = null;
let rowsChannel: RealtimeChannel | null = null;
let roomChannel: RealtimeChannel | null = null;
let requestChannel: RealtimeChannel | null = null;
/** Bumped on every sign-in, sign-out and room change: an answer to an older one is dropped. */
let signIns = 0;
let roomEntries = 0;
/** Channels still being closed: joining the same room before that would get the dying one. */
let closing: Promise<unknown> = Promise.resolve();
let stopRoomSync: (() => void) | null = null;
/** What the guest listened to before the room: its queue and speed come back afterwards. */
let ownMusic: { rate: number; queue: Track[]; index: number } | null = null;

function giveBackOwnMusic() {
  const own = ownMusic;
  ownMusic = null;
  if (!own) return;
  const app = useAppStore.getState();
  if (app.playback.playbackRate !== own.rate) void app.setPlaybackRate(own.rate);
  const now = app.playback.track;
  if (!own.queue.length || !now) return;
  // The room's last song stays on; "next" goes on with the user's own list.
  const at = own.queue.findIndex((t) => t.id === now.id);
  const queue = at >= 0 ? own.queue : [...own.queue.slice(0, own.index + 1), now, ...own.queue.slice(own.index + 1)];
  app.setQueue(queue, at >= 0 ? at : own.index + 1);
}
let stopPresence: (() => void) | null = null;

const friendlyError = (e: unknown): string => {
  const msg = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e);
  if (/relation .* does not exist|Could not find the (table|function)|PGRST20[25]/i.test(msg)) {
    return say("В проекте Supabase нет таблиц для друзей — выполните supabase/social.sql", "The Supabase project has no tables for friends: run supabase/social.sql");
  }
  if (/no user with this code/i.test(msg)) return say("Нет пользователя с таким кодом", "Nobody has this code");
  if (/too many requests/i.test(msg)) return say("Слишком много попыток. Попробуйте через час", "Too many attempts. Try again in an hour");
  if (/too many messages/i.test(msg)) return say("Слишком много сообщений подряд. Подождите минуту", "Too many messages at once. Wait a minute");
  if (/own code/i.test(msg)) return say("Это ваш собственный код", "This is your own code");
  if (/row-level security/i.test(msg)) return say("Можно писать только друзьям", "You can write only to friends");
  return msg;
};

const position = new PositionClock();
useProgressStore.subscribe((p, prev) => {
  if (p.currentTime !== prev.currentTime) position.report(p.currentTime, Date.now());
});

function livePosition(): number {
  const p = useProgressStore.getState();
  return position.now(Date.now(), p.isPlaying && !p.isBuffering, useAppStore.getState().playback.playbackRate || 1);
}

function snapshot(): PlayState {
  const app = useAppStore.getState();
  return {
    track: app.playback.track ?? null,
    positionSec: livePosition(),
    playing: useProgressStore.getState().isPlaying,
    sentAt: Date.now(),
    rate: app.playback.playbackRate || 1,
    name: myName(),
  };
}

const myName = () => useSocial.getState().me?.name || say("Гость", "Guest");
const cleanName = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 40) : "");

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const ART_HOST = /^https:\/\/([a-z0-9-]+\.)*(ytimg\.com|googleusercontent\.com|ggpht\.com|sndcdn\.com)\//i;

/** A track that came from another user (chat, room): only the fields we use, bounded, and a
 *  cover only from the music CDNs, so a crafted message cannot make us load a tracker image
 *  (which would show the sender our IP address) or play something that is not a video id. */
export function safeTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const id = text(r.id, 11);
  if (!VIDEO_ID.test(id)) return null;
  const thumb = text(r.thumbnail, 1000);
  const dur = Number(r.durationSec);
  return {
    id,
    title: text(r.title, 300),
    artist: text(r.artist, 300),
    album: text(r.album, 300) || null,
    durationSec: Number.isFinite(dur) && dur >= 0 && dur < 86_400 ? dur : 0,
    thumbnail: ART_HOST.test(thumb) ? thumb : "",
  };
}

/** A broadcast from the host, checked: another client may send anything. */
function cleanState(raw: unknown): PlayState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const positionSec = Number(r.positionSec);
  const sentAt = Number(r.sentAt);
  if (!Number.isFinite(positionSec) || positionSec < 0 || !Number.isFinite(sentAt)) return null;
  const rate = Number(r.rate);
  return {
    track: safeTrack(r.track),
    positionSec,
    playing: r.playing === true,
    sentAt,
    rate: rate >= 0.5 && rate <= 2 ? rate : 1,
    name: cleanName(r.name),
  };
}

export const useSocial = create<SocialState>((set, get) => ({
  status: "off",
  error: null,
  me: null,
  profiles: {},
  friendships: [],
  messages: [],
  unread: {},
  openChat: null,
  room: null,

  start: async () => {
    if (!isTauri()) {
      set({ status: "off" });
      return;
    }
    let s: Session | null;
    const before = signIns;
    try {
      s = await invoke<Session | null>("social_session");
    } catch (e) {
      set({ status: "error", error: friendlyError(e) });
      return;
    }
    if (before !== signIns) return;
    if (!s) {
      set({ status: "signed-out" });
      return;
    }
    // After a failed start "Retry" comes here with the client still set: begin again.
    if (client && session?.userId === s.userId && /^(loading|ready)$/.test(get().status)) return;
    get().stop();
    session = s;
    set({ status: "loading", error: null });
    client = createClient(s.url, s.key, {
      accessToken: () => invoke<string>("social_token"),
    });
    const sb = client;
    try {
      const me = await sb.rpc("social_me");
      if (me.error) throw me.error;
      const [links, ms] = await Promise.all([
        loadLinks(sb),
        sb.from("messages").select("*").order("created_at", { ascending: false }).limit(300),
      ]);
      if (ms.error) throw ms.error;
      if (client !== sb) return;
      set({
        status: "ready",
        me: me.data as Profile,
        ...links,
        messages: ((ms.data ?? []) as Message[]).reverse(),
      });
      const all = get().messages;
      seen = loadSeen(s.userId, Math.max(0, ...all.map((m) => m.id)));
      set({ unread: countUnread(seen, all) });
      for (const f of get().friendships) if (!f.accepted && f.addressee === s.userId) announceRequest(f.requester);
    } catch (e) {
      if (client !== sb) return;
      const error = friendlyError(e);
      set({ status: /social\.sql/.test(error) ? "no-schema" : "error", error });
      return;
    }

    rowsChannel = sb
      .channel("social-rows")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, ({ new: row }) => {
        if (client === sb) receive(row as Message);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "friendships" }, ({ eventType, new: row }) => {
        const f = row as Partial<Friendship>;
        if (client !== sb) return;
        void refreshLinks().then(() => {
          if (client !== sb) return;
          const me = session?.userId;
          if (eventType === "INSERT" && !f.accepted && f.addressee === me && f.requester) announceRequest(f.requester);
          if (eventType === "UPDATE" && f.accepted && f.requester === me && f.addressee) {
            notify({ id: `info:${f.addressee}`, kind: "info", who: f.addressee, title: nameOf(f.addressee), body: say("Заявка принята, теперь вы друзья", "Request accepted: you are friends now") });
          }
        });
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "profiles" }, ({ new: row }) => {
        if (client !== sb) return;
        const p = cleanProfile(row as Profile);
        set((st) => ({
          profiles: { ...st.profiles, [p.id]: p },
          me: p.id === session?.userId ? p : st.me,
        }));
      })
      .subscribe((state) => {
        // Also after a lost connection: fetch what arrived meanwhile.
        if (state === "SUBSCRIBED" && client === sb) void catchUp();
      });

    stopPresence = startNowPlaying();
  },

  stop: () => {
    stopPresence?.();
    stopPresence = null;
    signIns++;
    void get().leaveRoom();
    if (rowsChannel && client) void client.removeChannel(rowsChannel);
    rowsChannel = null;
    client = null;
    session = null;
    set({ status: "off", me: null, profiles: {}, friendships: [], messages: [], unread: {}, room: null });
  },

  setName: async (name) => {
    const sb = client;
    if (!sb || !session) return;
    const clean = name.trim().slice(0, 40);
    const r = await sb.from("profiles").update({ name: clean }).eq("id", session.userId).select().single();
    if (r.error) throw new Error(friendlyError(r.error));
    if (client === sb) set({ me: r.data as Profile });
  },

  addFriend: async (code) => {
    if (!client) throw new Error(say("Сначала войдите в синхронизацию", "Sign in to sync first"));
    const r = await client.rpc("social_add_friend", { code });
    if (r.error) throw new Error(friendlyError(r.error));
    if (!r.data) throw new Error(say("Нет пользователя с таким кодом", "Nobody has this code"));
    await refreshLinks();
  },

  accept: async (otherId) => {
    if (!client || !session) return;
    const r = await client.from("friendships").update({ accepted: true }).eq("requester", otherId).eq("addressee", session.userId);
    if (r.error) throw new Error(friendlyError(r.error));
    await refreshLinks();
  },

  removeFriend: async (otherId) => {
    if (!client || !session) return;
    const me = session.userId;
    const r = await client
      .from("friendships")
      .delete()
      .or(`and(requester.eq.${me},addressee.eq.${otherId}),and(requester.eq.${otherId},addressee.eq.${me})`);
    if (r.error) throw new Error(friendlyError(r.error));
    await refreshLinks();
  },

  blockUser: async (otherId) => {
    if (!client) return;
    const r = await client.rpc("social_block", { other: otherId });
    if (r.error) throw new Error(friendlyError(r.error));
    await refreshLinks();
  },

  setOpenChat: (id) =>
    set((st) => {
      if (!id) return { openChat: null };
      const unread = { ...st.unread };
      delete unread[id];
      const last = st.messages.filter((m) => m.sender === id).pop();
      if (seen && last) seen = markSeen(seen, id, last.id);
      useAlerts.getState().close(`message:${id}`);
      return { openChat: id, unread };
    }),

  send: async (to, body, extra) => {
    const sb = client;
    if (!sb) return;
    const track = extra?.track
      ? {
          id: extra.track.id,
          title: extra.track.title,
          artist: extra.track.artist,
          album: extra.track.album ?? null,
          durationSec: extra.track.durationSec,
          thumbnail: extra.track.thumbnail,
        }
      : null;
    const r = await sb
      .from("messages")
      .insert({ recipient: to, body: body.trim().slice(0, 2000), track, room: extra?.room ?? null })
      .select()
      .single();
    if (r.error) throw new Error(friendlyError(r.error));
    if (client !== sb) return; // sent, but another account is shown now
    const m = r.data as Message;
    set((st) => (st.messages.some((x) => x.id === m.id) ? st : { messages: [...st.messages, m].slice(-500) }));
  },

  createRoom: async () => {
    const code = newRoomCode();
    await enterRoom(code, true);
    // Another room was chosen meanwhile: do not hand out the code of one that never opened.
    if (get().room?.code !== code) throw new Error(say("Комната не открылась: вы перешли в другую", "The room did not open: you went to another one"));
    return code;
  },

  joinRoom: async (typed) => {
    const code = normalizeRoomCode(typed);
    if (!code) throw new Error(say("Код комнаты — 10 букв и цифр", "A room code has 10 letters and digits"));
    await enterRoom(code, false);
  },

  leaveRoom: async () => {
    stopRoomSync?.();
    stopRoomSync = null;
    giveBackOwnMusic();
    const closed = closeChannels();
    if (get().room) set({ room: null });
    void publishNowPlaying();
    await closed;
  },
}));

let seen: ReturnType<typeof loadSeen> | null = null;

const nameOf = (id: string) => cleanName(useSocial.getState().profiles[id]?.name) || say("Друг", "Friend");

function announceRequest(who: string) {
  notify({ id: `request:${who}`, kind: "request", who, title: nameOf(who), body: say("Хочет добавить вас в друзья", "Wants to add you as a friend") });
}

/** A new message: into the chat, and to the user unless they are looking at that chat. */
function receive(m: Message) {
  const st = useSocial.getState();
  if (st.messages.some((x) => x.id === m.id)) return;
  const messages = [...st.messages, m].slice(-500);
  if (m.sender === session?.userId) {
    useSocial.setState({ messages });
    return;
  }
  const reading = st.openChat === m.sender && useAppStore.getState().activeTab === "friends" && inFront();
  if (reading) {
    if (seen) seen = markSeen(seen, m.sender, m.id);
    useSocial.setState({ messages });
    return;
  }
  useSocial.setState({ messages, unread: { ...st.unread, [m.sender]: (st.unread[m.sender] ?? 0) + 1 } });
  const body = m.body || (m.room ? say("Зовёт слушать вместе", "Invites you to listen together") : m.track ? `${say("Трек", "Song")}: ${m.track.title}` : "");
  notify({ id: `message:${m.sender}`, kind: "message", who: m.sender, title: nameOf(m.sender), body });
}

async function catchUp() {
  const sb = client;
  if (!sb) return;
  const newest = Math.max(0, ...useSocial.getState().messages.map((m) => m.id));
  const r = await sb.from("messages").select("*").gt("id", newest).order("id").limit(100);
  if (client !== sb) return; // signed out or another account meanwhile
  for (const m of (r.data ?? []) as Message[]) receive(m);
  const known = new Set(useSocial.getState().friendships.map((f) => f.requester));
  await refreshLinks();
  if (client !== sb) return;
  for (const f of useSocial.getState().friendships) {
    if (!f.accepted && f.addressee === session?.userId && !known.has(f.requester)) announceRequest(f.requester);
  }
}

/** What a friend plays, as written by the friend's own client: anything may be in there, and an
 *  object where text belongs would take the whole page down. */
export function cleanNowPlaying(v: unknown): NowPlaying | null {
  const track = safeTrack(v);
  if (!track) return null;
  const { playing, room } = v as { playing?: unknown; room?: unknown };
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    thumbnail: track.thumbnail,
    playing: playing === true,
    room: typeof room === "string" && /^[0-9A-Z]{10}$/.test(room) ? room : null,
  };
}

const cleanProfile = (p: Profile): Profile => ({ ...p, now_playing: cleanNowPlaying(p.now_playing) });

/** Friendships and the people in them. Someone whose request is still open is only a name. */
async function loadLinks(sb: SupabaseClient) {
  const [fr, pr, open] = await Promise.all([
    sb.from("friendships").select("requester,addressee,accepted"),
    sb.from("profiles").select("id,name,friend_code,now_playing,seen_at"),
    sb.rpc("social_pending"),
  ]);
  if (fr.error) throw fr.error;
  if (pr.error) throw pr.error;
  const profiles: Record<string, Profile> = {};
  // A failure here only costs the names in the request list.
  for (const p of (open.data ?? []) as Pick<Profile, "id" | "name" | "friend_code">[]) {
    profiles[p.id] = { ...p, now_playing: null, seen_at: "" };
  }
  for (const p of (pr.data ?? []) as Profile[]) profiles[p.id] = cleanProfile(p);
  return { friendships: (fr.data ?? []) as Friendship[], profiles };
}

/** Answers may arrive out of order: an older one must not bring a removed friend back. */
let linksAsked = 0;
let linksShown = 0;

async function refreshLinks() {
  const sb = client;
  if (!sb) return;
  const ask = ++linksAsked;
  try {
    const links = await loadLinks(sb);
    if (client !== sb || ask < linksShown) return;
    linksShown = ask;
    useSocial.setState(links);
  } catch {
    // offline: the next change or reconnect asks again
  }
}

/** Also ends whatever still waits for the old channels (roomEntries). */
function closeChannels(): Promise<unknown> {
  roomEntries++;
  const sb = client;
  const open = [roomChannel, requestChannel].filter((c) => c !== null);
  roomChannel = null;
  requestChannel = null;
  if (sb && open.length) {
    closing = Promise.all([closing, ...open.map((c) => sb.removeChannel(c))]).catch(() => undefined);
  }
  return closing;
}

/** Resolves on the first join. After that the library rejoins by itself when the connection
 *  returns (`again`), but not when the server closed the channel, e.g. over an old token (`lost`). */
function joined(ch: RealtimeChannel, again: () => void, lost: () => void) {
  let open = false;
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(say("Комната не отвечает", "The room does not answer"))), 10_000);
    ch.subscribe((status, err) => {
      if (status === "SUBSCRIBED") {
        clearTimeout(timer);
        if (open) again();
        open = true;
        resolve();
      } else if (status === "CLOSED") {
        clearTimeout(timer);
        if (open) lost();
        else reject(new Error(say("Комната закрылась", "The room has closed")));
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        clearTimeout(timer);
        reject(new Error(err?.message ? friendlyError(err) : say("Не удалось подключиться к комнате", "Could not connect to the room")));
      }
    });
  });
}

/** The server closed the room's channel: come back to the same room until the user leaves it. */
async function reopenRoom(code: string, host: boolean) {
  void closeChannels();
  for (let wait = 1000; ; wait = Math.min(wait * 2, 15_000)) {
    const mine = roomEntries;
    await new Promise((r) => setTimeout(r, wait));
    if (mine !== roomEntries || useSocial.getState().room?.code !== code) return;
    try {
      await enterRoom(code, host, true);
      return;
    } catch {
      // still offline: try again
    }
  }
}

async function enterRoom(code: string, host: boolean, back = false) {
  const st = useSocial.getState();
  if (!client || !session) throw new Error(say("Сначала войдите в синхронизацию", "Sign in to sync first"));
  const sb = client;
  const leaving = back ? closeChannels() : st.leaveRoom();
  const mine = roomEntries;
  const current = () => mine === roomEntries && client === sb;
  const me = session.userId;
  await leaving;
  if (!current()) return;
  const name = myName();
  if (host && !back) {
    // First: from here on the server lets nobody else broadcast in this room.
    const r = await sb.rpc("social_open_room", { room_code: code });
    if (r.error) throw new Error(friendlyError(r.error));
  }
  // Another room was chosen, or the user left, while this one was opening.
  if (!current()) return;
  const req = sb.channel(`roomreq:${code}`, { config: { private: true, broadcast: { self: false } } });
  requestChannel = req;
  const ch = sb.channel(`room:${code}`, {
    config: { private: true, broadcast: { self: false }, presence: { key: me } },
  });
  roomChannel = ch;
  // Guests ask on their own channel. A host older than 2.0.16 listens only in the room itself;
  // its states do not say `req`.
  let oldHost = false;
  const ask: Pick<RealtimeChannel, "send"> = { send: (m) => (oldHost ? ch : req).send(m) };
  const guest = host ? null : guestSync(ask, me, () => void announce());
  if (host) {
    req
      .on("broadcast", { event: "ping" }, ({ payload }) => {
        const p = payload as { from?: unknown; at?: unknown };
        void ch.send({ type: "broadcast", event: "pong", payload: { to: p?.from, at: p?.at, hostAt: Date.now() } });
      })
      .on("broadcast", { event: "hello" }, () => {
        if (useSocial.getState().room?.host) void ch.send({ type: "broadcast", event: "state", payload: { ...snapshot(), req: true } });
      });
  }
  ch.on("broadcast", { event: "state" }, ({ payload }) => {
    oldHost = (payload as { req?: unknown } | null)?.req !== true;
    guest?.state(payload);
  })
    .on("broadcast", { event: "pong" }, ({ payload }) => guest?.pong(payload))
    .on("presence", { event: "sync" }, () => showMembers());
  const announce = () => ch.track({ name, host, held: useSocial.getState().room?.held === true });
  const showMembers = () => {
    const members: RoomMember[] = [];
    for (const [id, metas] of Object.entries(ch.presenceState<{ name: string; host: boolean; held?: boolean }>())) {
      const meta = metas[metas.length - 1]; // the newest: an old connection may still be listed
      if (meta) members.push({ id, name: cleanName(meta.name) || say("Без имени", "No name"), host: meta.host === true, held: meta.held === true });
    }
    const lead = members.find((m) => m.host);
    useSocial.setState((s) =>
      s.room && current() ? { room: { ...s.room, members, hostName: lead?.name || s.room.hostName, hostOnline: Boolean(lead) } } : s
    );
  };

  try {
    const again = () => {
      if (!current()) return;
      // The server forgot us with the old connection.
      void announce();
      if (guest) void ask.send({ type: "broadcast", event: "hello", payload: {} });
    };
    const lost = () => {
      if (current()) void reopenRoom(code, host);
    };
    await Promise.all([joined(ch, again, lost), joined(req, () => {}, lost)]);
    if (current()) await announce();
  } catch (e) {
    // Leaving removes the channels; when overtaken, whoever overtook us has done it.
    if (!current()) return;
    await (back ? closeChannels() : useSocial.getState().leaveRoom());
    throw e;
  }
  if (!current()) return;
  const before = back ? useSocial.getState().room : null;
  useSocial.setState({ room: before ?? { code, host, members: [], hostName: host ? name : "", hostOnline: host, held: false } });
  stopRoomSync?.();
  // Who is here may have arrived before there was a room to show it in.
  if (Object.keys(ch.presenceState()).length) showMembers();
  if (guest) {
    stopRoomSync = guest.start();
    await ask.send({ type: "broadcast", event: "hello", payload: {} });
  } else {
    stopRoomSync = startHostSync(ch);
  }
  void publishNowPlaying();
}

/** Host: send the state on every change of track or play/pause, on seeks, and every 5 s. */
function startHostSync(ch: RealtimeChannel): () => void {
  let sentAt = 0;
  const send = () => {
    sentAt = Date.now();
    void ch.send({ type: "broadcast", event: "state", payload: { ...snapshot(), req: true } });
  };
  let last = snapshot();
  const unsub = useProgressStore.subscribe((p) => {
    const now = snapshot();
    const jumped = !p.isBuffering && Math.abs(now.positionSec - targetPosition(last, Date.now())) > DRIFT_SEC;
    // Timers sleep in a hidden window; the player's reports still come.
    const late = Date.now() - sentAt >= 5500;
    if (now.track?.id !== last.track?.id || now.playing !== last.playing || now.rate !== last.rate || jumped || late) {
      last = now;
      send();
    }
  });
  const timer = setInterval(() => {
    last = snapshot();
    send();
  }, 5000);
  send();
  return () => {
    unsub();
    clearInterval(timer);
  };
}

/**
 * Guest: keep our player where the host is. The host's state says where it was at a moment of
 * its own clock; once a second we work out where it is now and correct only a real difference.
 */
export function guestSync(ch: Pick<RealtimeChannel, "send">, me: string, onHeld: (held: boolean) => void = () => {}) {
  const clock = new HostClock();
  let host: PlayState | null = null;
  let heardAt = 0;
  let movedAt = 0;
  let touchedAt = 0;
  let lead = 0.3;
  let learn = false;
  let asked = { id: "", at: 0 };
  let pressedAt = 0;

  const want = () => (host ? targetPosition(host, Date.now() + clock.offset) : 0);
  const fresh = () => Date.now() - heardAt < HOST_LOST_MS;
  const setHeld = (held: boolean) => {
    const room = useSocial.getState().room;
    if (!room || room.held === held) return;
    useSocial.setState({ room: { ...room, held } });
    onHeld(held);
  };

  const step = () => {
    const room = useSocial.getState().room;
    if (!room || !host?.track || !fresh()) return;
    const app = useAppStore.getState();
    const p = useProgressStore.getState();
    const track = host.track;
    const since = Date.now() - movedAt;
    if (learn && since >= SETTLE_MS && p.isPlaying && !p.isBuffering && host.playing) {
      learn = false;
      lead = nextLead(lead, livePosition(), want());
    }
    const act = guestStep({
      sameTrack: app.playback.track?.id === track.id,
      hostPlaying: host.playing,
      want: want(),
      duration: p.duration,
      playing: p.isPlaying,
      buffering: p.isBuffering,
      position: livePosition(),
      held: room.held,
      sinceMoveMs: since,
      lead,
    });
    const rate = host.rate ?? 1;
    if (!room.held && Math.abs((app.playback.playbackRate || 1) - rate) > 0.01) void app.setPlaybackRate(rate);
    if (act.do === "none") return;
    // Its version is still being looked up: asking again would start the wait over.
    if (act.do === "load" && asked.id === track.id && Date.now() - asked.at < 5000) return;
    // Give the player time to start before pressing play again.
    if (act.do === "play" && Date.now() - pressedAt < 3000) return;
    touchedAt = Date.now();
    if (act.do === "load" || act.do === "seek") {
      movedAt = touchedAt;
      learn = host.playing;
    }
    if (act.do === "load") {
      asked = { id: track.id, at: touchedAt };
      void app.playTrack(track, [track], act.at, { paused: !host.playing });
    } else if (act.do === "seek") void app.seekTo(act.at);
    else {
      pressedAt = act.do === "play" ? touchedAt : 0;
      void app.togglePlay("room");
    }
  };

  return {
    state(raw: unknown) {
      const next = cleanState(raw);
      if (!next) return;
      heardAt = Date.now();
      clock.message(next.sentAt, heardAt);
      host = next;
      if (next.name) {
        const hostName = next.name;
        useSocial.setState((s) => (s.room && s.room.hostName !== hostName ? { room: { ...s.room, hostName } } : s));
      }
      step();
    },
    pong(raw: unknown) {
      const p = raw as { to?: unknown; at?: unknown; hostAt?: unknown } | null;
      if (p?.to === me) clock.pong(Number(p.at), Number(p.hostAt), Date.now());
    },
    start(): () => void {
      const app = useAppStore.getState();
      // Coming back after a lost connection: what is on now is the room's, not the user's own.
      ownMusic ??= { rate: app.playback.playbackRate || 1, queue: app.queue ?? [], index: app.queueIndex ?? 0 };
      const ping = () => void ch.send({ type: "broadcast", event: "ping", payload: { from: me, at: Date.now() } });
      const first = [0, 400, 800, 1200, 1600].map((ms) => setTimeout(ping, ms));
      const pings = setInterval(ping, 20_000);
      const steps = setInterval(step, 1000);
      // The guest paused: do not start the music again behind their back.
      onUserToggle((playing) => {
        if (host?.playing || playing) setHeld(!playing);
      });
      // A phone also pauses by itself, for a call or another app's sound. On a computer the
      // music only stops by itself when the song ended or stalled: that is not a pause.
      const unsub = useProgressStore.subscribe((p, prev) => {
        if (!isMobile || p.isPlaying === prev.isPlaying || !host) return;
        if (p.isPlaying) {
          setHeld(false);
          return;
        }
        const at = Math.max(p.currentTime, prev.currentTime);
        const ended = (p.duration > 0 && at > p.duration - 5) || p.currentTime < 1;
        if (host.playing && !ended && !p.isBuffering && Date.now() - touchedAt > 1500) setHeld(true);
      });
      // The host picks the next track: our own queue and radio stay out of it.
      setTrackEndGuard(() => Boolean(host) && fresh());
      return () => {
        first.forEach(clearTimeout);
        clearInterval(pings);
        clearInterval(steps);
        unsub();
        onUserToggle(null);
        setTrackEndGuard(null);
      };
    },
  };
}

/** Friends see what the user plays: written on track or play/pause changes, at most every 10 s. */
let lastPublished = "";
async function publishNowPlaying() {
  if (!client || !session) return;
  const app = useAppStore.getState();
  const t = app.playback.track;
  const room = useSocial.getState().room;
  const np: NowPlaying | null = t
    ? {
        id: t.id,
        title: t.title,
        artist: t.artist,
        thumbnail: t.thumbnail,
        playing: useProgressStore.getState().isPlaying,
        room: room?.host ? room.code : null,
      }
    : null;
  const key = JSON.stringify(np);
  if (key === lastPublished) return;
  lastPublished = key;
  await client
    .from("profiles")
    .update({ now_playing: np, seen_at: new Date().toISOString() })
    .eq("id", session.userId);
}

function startNowPlaying(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void publishNowPlaying();
    }, 10_000);
  };
  let lastId = useAppStore.getState().playback.track?.id;
  let lastPlaying = useProgressStore.getState().isPlaying;
  const a = useAppStore.subscribe((s) => {
    if (s.playback.track?.id !== lastId) {
      lastId = s.playback.track?.id;
      schedule();
    }
  });
  const b = useProgressStore.subscribe((p) => {
    if (p.isPlaying !== lastPlaying) {
      lastPlaying = p.isPlaying;
      schedule();
    }
  });
  // "Online" means seen in the last 2 minutes: refresh while the app is open.
  const beat = setInterval(() => {
    lastPublished = "";
    void publishNowPlaying();
  }, 90_000);
  void publishNowPlaying();
  return () => {
    a();
    b();
    clearInterval(beat);
    if (timer) clearTimeout(timer);
  };
}

/** Friends (accepted), incoming requests and outgoing requests, with their profiles. */
export function useFriendLists() {
  const friendships = useSocial((s) => s.friendships);
  const profiles = useSocial((s) => s.profiles);
  const me = useSocial((s) => s.me);
  const myId = me?.id;
  const other = (f: Friendship) => (f.requester === myId ? f.addressee : f.requester);
  const pick = (id: string): Profile => profiles[id] ?? { id, name: "", friend_code: "", now_playing: null, seen_at: "" };
  return {
    friends: friendships.filter((f) => f.accepted).map((f) => pick(other(f))),
    incoming: friendships.filter((f) => !f.accepted && f.addressee === myId).map((f) => pick(f.requester)),
    outgoing: friendships.filter((f) => !f.accepted && f.requester === myId).map((f) => pick(f.addressee)),
  };
}

export const isOnline = (p: Profile) => !!p.seen_at && Date.now() - new Date(p.seen_at).getTime() < 120_000;

// Dev builds: let the browser preview fill the store with sample data.
if ((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV && typeof window !== "undefined") {
  (window as unknown as { __social: typeof useSocial }).__social = useSocial;
}
