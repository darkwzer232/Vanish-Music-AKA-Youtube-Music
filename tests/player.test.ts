import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaybackState, Track } from "../src/types/music";

const listeners: Record<string, (p: unknown) => void> = {};
const api: Record<string, unknown> = {};
const calls: { name: string; args: unknown[] }[] = [];
let answer: Record<string, (...args: any[]) => unknown> = {};
vi.stubGlobal("window", { setInterval: () => 0, setTimeout: () => 0, addEventListener: () => {} });
vi.stubGlobal("document", {
  addEventListener: () => {},
  hidden: false,
  hasFocus: () => true,
  documentElement: { style: { setProperty() {}, removeProperty() {} }, setAttribute() {}, removeAttribute() {}, toggleAttribute() {}, dataset: {} },
});
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
vi.mock("../src/social/alerts", () => ({ useAlerts: { getState: () => ({}) } }));
vi.mock("../src/lib/colorExtract", () => ({ extractDominantRgb: async () => [1, 2, 3] }));
vi.mock("../src/lib/bridge", async (load) => ({
  ...(await load<object>()),
  isElectronEnv: () => true,
  api: new Proxy(api, {
    get: (_, name: string) =>
      name === "listenEvent"
        ? (event: string, cb: (p: unknown) => void) => (listeners[event] = cb)
        : (...args: unknown[]) => {
            calls.push({ name, args });
            return Promise.resolve(answer[name]?.(...args));
          },
  }),
}));
const { DEFAULT_LIBRARY, DEFAULT_PLAYBACK, DEFAULT_SETTINGS } = await import("../src/lib/bridge");
const { useAppStore } = await import("../src/store/useAppStore");
const { useProgressStore } = await import("../src/store/useProgressStore");

const song = (id: string): Track => ({ id, title: id, artist: "x", thumbnail: "", durationSec: 200 }) as Track;
const songs = (ids: string) => [...ids].map(song);
const s = () => useAppStore.getState();
const now = () => s().playback.track?.id;
const report = (over: Partial<PlaybackState>) => listeners["playback-state"]({ ...DEFAULT_PLAYBACK, ...over });
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  answer = {
    getSettings: () => ({ ...structuredClone(DEFAULT_SETTINGS), autoplayRadio: false, autoCheckUpdates: false }),
    getLibrary: () => structuredClone(DEFAULT_LIBRARY),
    getPlaybackState: () => structuredClone(DEFAULT_PLAYBACK),
    fetchHomeFeed: () => [],
    fetchLyrics: () => ({ synced: [], plain: null }),
  };
  await s().bootstrap();
  useAppStore.setState({
    queue: [], queueIndex: 0, toasts: [],
    playback: { ...DEFAULT_PLAYBACK, track: null, shuffle: false, repeatMode: "off", volume: 60, loggedIn: false },
    library: structuredClone(DEFAULT_LIBRARY),
  });
  useProgressStore.getState().setTick({ currentTime: 0 });
  await settle();
  calls.length = 0;
});

describe("the queue", () => {
  it("gets past a song that is in it twice, both ways", async () => {
    await s().playTrack(song("A"), songs("ABAC"));
    const seen = [now()];
    for (let i = 0; i < 3; i++) { await s().nextTrack(); seen.push(now()); }
    expect(seen.join("")).toBe("ABAC");
    await s().prevTrack();
    await s().prevTrack();
    expect(s().queueIndex).toBe(1);
  });

  it("repeats one song only when it ended by itself", async () => {
    await s().playTrack(song("A"), songs("AB"));
    useAppStore.setState((st) => ({ playback: { ...st.playback, repeatMode: "one" } }));
    await s().nextTrack(true);
    expect(now()).toBe("A");
    await s().nextTrack();
    expect(now()).toBe("B");
  });

  it("does not show the last song as stopped when there is nothing next", async () => {
    await s().playTrack(song("A"), songs("A"));
    await s().nextTrack();
    expect(s().playback.isPlaying).toBe(true);
  });

  it("shuffled: goes back to what was heard, and honours 'play next'", async () => {
    await s().playTrack(song("A"), songs("ABCDEFGH"));
    s().toggleShuffle();
    await s().nextTrack();
    const second = now();
    await s().nextTrack();
    await s().prevTrack();
    expect(now()).toBe(second);
    await s().prevTrack();
    expect(now()).toBe("A");
    s().addToQueue(song("H"), true);
    s().addToQueue(song("Z"), true);
    await s().nextTrack();
    expect(now()).toBe("Z");
    await s().nextTrack();
    expect(now()).toBe("H");
  });
});

describe("the player's reports", () => {
  it("of the song before do not bring it back while a new one starts", async () => {
    let ready = () => {};
    await s().playTrack(song("A"), songs("AB"));
    await settle();
    answer.playTrack = () => new Promise<void>((r) => (ready = r));
    await s().nextTrack();
    report({ track: song("A"), isPlaying: false, volume: 33 });
    expect(now()).toBe("B");
    expect(s().playback).toMatchObject({ isPlaying: true, volume: 33 });
    ready();
    await settle();
    report({ track: song("C"), isPlaying: true });
    expect(now()).toBe("C");
  });

  it("do not empty the heart of a liked song", async () => {
    listeners["library-updated"]({ ...structuredClone(DEFAULT_LIBRARY), favorites: songs("A") });
    report({ track: song("A"), isFavorite: false });
    expect(s().playback.isFavorite).toBe(true);
    listeners["library-updated"]({ ...structuredClone(DEFAULT_LIBRARY), favorites: [] });
    expect(s().playback.isFavorite).toBe(false);
  });
});

it("a radio that arrives late does not replace what the user chose since", async () => {
  let mix = (_: Track[]) => {};
  answer.fetchRadioMix = () => new Promise<Track[]>((r) => (mix = r));
  const radio = s().startRadioFromTrack(song("A"));
  await s().playTrack(song("B"), songs("B"));
  mix(songs("ACD"));
  await radio;
  expect(now()).toBe("B");
});

it("a failed search does not leave the old list under the new words", async () => {
  answer.searchMusic = () => ({ tracks: songs("A"), playlists: [] });
  await s().runSearch("one");
  answer.searchMusic = () => { throw new Error("offline"); };
  await s().runSearch("two");
  expect(s().searchResult).toBeNull();
  expect(s().searchError).toBe("offline");
});

it("the speaker button brings the sound back from zero", async () => {
  await s().setVolume(40);
  await s().setVolume(0);
  await s().toggleMute();
  expect(s().playback).toMatchObject({ volume: 40, muted: false });
});
