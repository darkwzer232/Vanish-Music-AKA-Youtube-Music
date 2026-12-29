import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

it("every command of the app is allowed to be called", () => {
  const list = read("src-tauri/src/lib.rs").match(/generate_handler!\[([\s\S]*?)\]\)/)![1];
  const commands = [...list.matchAll(/([a-z_0-9]+)\s*(?:,|$)/g)].map((m) => m[1]);
  expect(commands.length).toBeGreaterThan(40);
  const build = read("src-tauri/build.rs");
  const allowed = read("src-tauri/capabilities/default.json") + read("src-tauri/capabilities/island.json");
  const missing = commands.filter((c) => !build.includes(`"${c}"`) || !allowed.includes(`"allow-${c.replaceAll("_", "-")}"`));
  expect(missing).toEqual([]);
});
