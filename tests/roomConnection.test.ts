import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProgressStore } from "../src/store/useProgressStore";

/** A Realtime channel like the library's: the status callback fires again after every rejoin. */
class FakeChannel {
  sent: { event: string; at: number }[] = [];
  tracked = 0;
  status: (s: string, e?: Error) => void = () => {};
  constructor(public topic: string) {}
  on() {
    return this;
  }
  subscribe(cb?: (s: string) => void) {
    if (cb) this.status = cb;
    queueMicrotask(() => this.status(offline ? "CHANNEL_ERROR" : "SUBSCRIBED"));
    return this;
  }
  async track() {
    this.tracked += 1;
    return "ok";
  }
  async send(m: { event: string }) {
    this.sent.push({ event: m.event, at: Date.now() });
    return "ok";
  }
  presenceState() {
    return {};
  }
}
let channels: FakeChannel[] = [];
let opened = 0;
let offline = false;
const latest = (prefix: string) => channels.filter((c) => c.topic.startsWith(prefix)).pop() as FakeChannel;
const rows = () => {
  const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: [], error: null }) };
  for (const k of ["select", "order", "limit", "update", "eq", "or", "gt", "single"]) q[k] = () => q;
  return q;
};
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    rpc: async (name: string) => {
      if (name === "social_open_room") opened += 1;
      return { data: name === "social_me" ? { id: "me", name: "Я", friend_code: "", now_playing: null, seen_at: "" } : [], error: null };
    },
    from: rows,
    channel: (topic: string) => {
      const c = new FakeChannel(topic);
      channels.push(c);
      return c;
    },
    removeChannel: async (c: FakeChannel) => c.status("CLOSED"),
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => ({ url: "u", key: "k", userId: "me", email: "" }) }));
vi.mock("../src/lib/tauriVanish", () => ({ isTauri: () => true }));
vi.mock("../src/store/useAppStore", () => ({
  setTrackEndGuard: () => {},
  onUserToggle: () => {},
  useAppStore: { getState: () => ({ playback: { track: null, playbackRate: 1 }, settings: { language: "ru" } }), subscribe: () => () => {} },
}));
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const { useSocial } = await import("../src/social/social");
const CODE = "7K2M9QXA4B";

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_000_000 });
  channels = [];
  opened = 0;
  offline = false;
  await useSocial.getState().start();
});
afterEach(() => {
  useSocial.getState().stop();
  vi.useRealTimers();
});

describe("a room whose connection drops", () => {
  it("shows the member again after the library rejoined", async () => {
    await useSocial.getState().joinRoom(CODE);
    const room = latest("room:");
    expect(room.tracked).toBe(1);
    room.status("CHANNEL_ERROR");
    room.status("SUBSCRIBED");
    await vi.advanceTimersByTimeAsync(100);
    expect(room.tracked).toBe(2);
    expect(latest("roomreq:").sent.filter((m) => m.event === "hello").length).toBe(2);
  });

  it.each([false, true])("comes back when the server closed the channel (host: %s)", async (host) => {
    if (host) await useSocial.getState().createRoom();
    else await useSocial.getState().joinRoom(CODE);
    const code = useSocial.getState().room?.code;
    const old = latest("room:");
    offline = true; // the first tries fail as well
    old.status("CLOSED");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(useSocial.getState().room?.code).toBe(code);
    offline = false;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(latest("room:")).not.toBe(old);
    expect(latest("room:").tracked).toBe(1);
    expect(useSocial.getState().room).toMatchObject({ code, host });
    expect(opened).toBe(host ? 1 : 0);
  });

  it("does not come back after the user left", async () => {
    await useSocial.getState().joinRoom(CODE);
    const count = channels.length;
    await useSocial.getState().leaveRoom();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(useSocial.getState().room).toBeNull();
    expect(channels.length).toBe(count);
  });

  it("keeps telling the guests while the host's window is asleep", async () => {
    const real = globalThis.setInterval;
    // A hidden page: timers hardly run, only the player's reports arrive.
    vi.stubGlobal("setInterval", () => 0);
    await useSocial.getState().createRoom();
    vi.stubGlobal("setInterval", real);
    for (let t = 0; t < 60; t++) {
      await vi.advanceTimersByTimeAsync(500);
      useProgressStore.getState().setTick({ spectrum: [0] });
    }
    expect(latest("room:").sent.filter((m) => m.event === "state").length).toBeGreaterThanOrEqual(6);
  });
});
