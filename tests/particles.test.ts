import { describe, expect, it } from "vitest";
import { cleanParticles, crowd, DEFAULT_PARTICLES, PARTICLE_KINDS, Swarm } from "../src/lib/particles";
import { onAccent, readableAccent, trackCount } from "../src/lib/format";

const noise = () => {
  let n = 7;
  return () => (n = (n * 16807) % 2147483647) / 2147483647;
};

describe("particles", () => {
  it("survives damaged settings", () => {
    expect(cleanParticles(undefined)).toEqual(DEFAULT_PARTICLES);
    expect(cleanParticles({ kind: "lava", amount: 9999, size: "x", speed: NaN, color: "url(evil)", react: 1 })).toEqual({ ...DEFAULT_PARTICLES, amount: 100 });
    expect(cleanParticles({ kind: "snow", color: "#AABBCC", front: true })).toMatchObject({ kind: "snow", color: "#AABBCC", front: true });
  });

  it("keeps every kind on the screen for ten minutes, however fast", () => {
    for (const kind of PARTICLE_KINDS) {
      const s = { ...DEFAULT_PARTICLES, kind, amount: 100, speed: 100, size: 100 };
      const swarm = new Swarm(s, noise());
      swarm.resize(1280, 800);
      expect(swarm.motes.length).toBe(crowd(kind, 100, 1280, 800));
      for (let i = 0; i < 6000; i++) swarm.step(0.1, 1, 1);
      for (const m of swarm.motes) {
        expect(m.x).toBeGreaterThan(-100);
        expect(m.x).toBeLessThan(1400);
        expect(m.y).toBeGreaterThan(-300);
        expect(m.y).toBeLessThan(1100);
      }
    }
  });

  it("follows the window and the amount, and is bounded on a huge screen", () => {
    const s = { ...DEFAULT_PARTICLES, kind: "snow" as const };
    const swarm = new Swarm(s, noise());
    swarm.resize(1000, 800);
    const before = swarm.motes.length;
    swarm.configure({ ...s, amount: 10 });
    expect(swarm.motes.length).toBeLessThan(before);
    swarm.resize(2000, 1600);
    expect(Math.max(...swarm.motes.map((m) => m.x))).toBeGreaterThan(1000);
    expect(crowd("snow", 100, 7680, 4320)).toBeLessThanOrEqual(260);
    expect(crowd("snow", 100, 0, 0)).toBe(0);
    swarm.configure({ ...s, kind: "off" });
    expect(swarm.motes.length).toBe(0);
  });
});

describe("the accent", () => {
  it("lifts a deep blue and leaves a bright colour alone", () => {
    const blue = readableAccent([40, 80, 150]);
    expect(blue[2]).toBeGreaterThan(150);
    expect(blue[2]).toBeGreaterThan(blue[0]);
    expect(readableAccent([255, 138, 76])).toEqual([255, 138, 76]);
    expect(readableAccent([0, 0, 0])[0]).toBeGreaterThan(80);
  });
  it("has text that can be read on it", () => {
    expect(onAccent([20, 40, 120])).toBe("#fff");
    expect(onAccent([255, 230, 100])).toBe("#160d07");
  });
});

it("counts songs in Russian and English", () => {
  expect([1, 2, 5, 11, 21, 104, 112].map((n) => trackCount(n, false))).toEqual(["1 трек", "2 трека", "5 треков", "11 треков", "21 трек", "104 трека", "112 треков"]);
  expect([1, 2].map((n) => trackCount(n, true))).toEqual(["1 track", "2 tracks"]);
});
