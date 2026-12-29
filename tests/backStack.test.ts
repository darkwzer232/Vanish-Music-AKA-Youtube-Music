import { beforeEach, describe, expect, it, vi } from "vitest";

/** A WebView's history: go() lands later, and a push during that time would be undone by it. */
let depth = 0;
let landing: Array<() => void> = [];
const land = () => landing.splice(0).forEach((f) => f());
vi.stubGlobal("window", globalThis);
const events = new EventTarget();
vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
vi.stubGlobal("history", {
  pushState: () => {
    if (landing.length) throw new Error("push during a traversal");
    depth += 1;
  },
  go: (n: number) => {
    if (landing.length) throw new Error("two traversals at once");
    landing.push(() => ((depth += n), events.dispatchEvent(new Event("popstate"))));
  },
});
const { pushLayer, removeLayers } = await import("../src/mobile/backStack");
const back = () => ((depth -= 1), events.dispatchEvent(new Event("popstate")));

describe("the phone's Back button", () => {
  beforeEach(() => {
    depth = 0;
    landing = [];
  });
  it("closes the top layer only", () => {
    const closed: string[] = [];
    pushLayer(() => closed.push("page"));
    pushLayer(() => closed.push("sheet"));
    back();
    expect(closed).toEqual(["sheet"]);
    back();
    expect(closed).toEqual(["sheet", "page"]);
    expect(depth).toBe(0);
  });
  it("keeps the count when layers close and open at the same moment", () => {
    const closed: string[] = [];
    const a = pushLayer(() => closed.push("a"));
    const b = pushLayer(() => closed.push("b"));
    removeLayers([b]);
    removeLayers([a]); // while the first is still on its way
    pushLayer(() => closed.push("c"));
    land();
    land();
    expect(depth).toBe(1);
    back();
    expect(closed).toEqual(["c"]);
    expect(depth).toBe(0);
  });
});
