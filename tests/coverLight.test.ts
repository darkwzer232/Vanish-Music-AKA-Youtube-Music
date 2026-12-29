import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { lightColours } from "../src/lib/colorExtract";

const picture = (...parts: [number, number, number, number][]) =>
  parts.flatMap(([n, r, g, b]) => Array.from({ length: n }, () => [r, g, b, 255]).flat());

it("a dark green cover with white and grey lights the background green", () => {
  const [first] = lightColours(picture([300, 240, 240, 240], [200, 134, 135, 145], [100, 10, 48, 30]));
  expect(first[1]).toBeGreaterThan(first[0] * 2);
  expect(first[1]).toBeGreaterThan(110);
});

it("takes different hues of one cover, the strongest first", () => {
  const [a, b] = lightColours(picture([200, 200, 20, 20], [100, 20, 20, 200]));
  expect(a[0]).toBeGreaterThan(a[2]);
  expect(b[2]).toBeGreaterThan(b[0]);
});

it("a black and white cover gives a neutral light", () => {
  const [a] = lightColours(picture([50, 0, 0, 0], [50, 255, 255, 255]));
  expect(Math.max(...a) - Math.min(...a)).toBeLessThan(40);
});

it("only the hi-fi look hides the light that moves with the music", () => {
  for (const file of ["globals", "themes", "glass"]) {
    const css = readFileSync(`src/styles/${file}.css`, "utf8");
    expect(css).not.toMatch(/(ambient-canvas|music-field)[^{}]*\{\s*display: none/);
  }
});

it("the light's strength does not share a name with a registered, not inherited property", () => {
  const css = ["globals", "themes", "glass", "hifi"].map((f) => readFileSync(`src/styles/${f}.css`, "utf8")).join("\n");
  const registered = [...css.matchAll(/@property (--[\w-]+) \{[^}]*inherits: false/g)].map((m) => m[1]);
  expect(registered.length).toBeGreaterThan(0);
  const field = [...css.matchAll(/\.music-field[^{}]*\{([^}]*)\}/g)].map((m) => m[1]).join();
  for (const name of registered) expect(field).not.toContain(`var(${name}`);
  const set = [...readFileSync("src/store/useAppStore.ts", "utf8").matchAll(/setProperty\("(--[\w-]+)"/g)].map((m) => m[1]);
  expect(set.filter((n) => registered.includes(n))).toEqual([]);
});
