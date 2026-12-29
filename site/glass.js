// Real glass: the rim bends what lies under it, by the same maths as in the player itself.
// Only Chromium can bend a page's backdrop; other browsers get frosted glass from the stylesheet.
const Glass = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const canBend = /Chrome\//.test(navigator.userAgent) && CSS.supports("backdrop-filter", "blur(1px)");
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = "position:fixed;width:0;height:0;pointer-events:none";
  document.body.append(svg);
  let made = 0;

  /** How far a ray moves at a depth of 0..1 from the rim (glass, index 1.5). */
  function bend(x) {
    if (x >= 1) return 0;
    x = Math.max(0, x);
    const into = Math.atan((1 - x) / Math.sqrt(Math.max(1e-6, 1 - (1 - x) ** 2)));
    return Math.tan(into - Math.asin(Math.sin(into) / 1.5)) / 1.118;
  }

  function map(w, h, radius, edge) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d"), im = ctx.createImageData(w, h), px = im.data;
    const r = Math.min(radius, w / 2, h / 2), ix = w / 2 - r, iy = h / 2 - r;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = x + .5 - w / 2, dy = y + .5 - h / 2, qx = Math.abs(dx) - ix, qy = Math.abs(dy) - iy;
      const corner = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const depth = r - corner - Math.min(Math.max(qx, qy), 0), s = depth < 0 ? 0 : bend(depth / edge);
      let nx = 0, ny = 0;
      if (qx > 0 && qy > 0) { nx = qx / corner; ny = qy / corner; } else if (qx > qy) nx = 1; else ny = 1;
      const i = (y * w + x) * 4;
      px[i] = 128 - Math.sign(dx) * nx * s * 127; px[i + 1] = 128 - Math.sign(dy) * ny * s * 127; px[i + 2] = 128; px[i + 3] = 255;
    }
    ctx.putImageData(im, 0, 0);
    return c.toDataURL();
  }

  function filter(edge, depth) {
    const f = document.createElementNS(NS, "filter"), m = document.createElementNS(NS, "feImage"), d = document.createElementNS(NS, "feDisplacementMap");
    f.id = `lens-${++made}`;
    f.setAttribute("filterUnits", "userSpaceOnUse"); f.setAttribute("color-interpolation-filters", "sRGB");
    m.setAttribute("preserveAspectRatio", "none"); m.setAttribute("result", "map");
    for (const [k, v] of Object.entries({ in: "SourceGraphic", in2: "map", scale: depth * 2, xChannelSelector: "R", yChannelSelector: "G" })) d.setAttribute(k, v);
    f.append(m, d); svg.append(f);
    let was = "";
    return { id: f.id, fit(w, h, r) {
      const key = `${w} ${h} ${r}`;
      if (key === was || w < 8 || h < 8) return;
      was = key;
      m.setAttribute("href", map(Math.ceil(w / 2), Math.ceil(h / 2), r / 2, edge / 2));
      for (const el of [f, m]) for (const [k, v] of [["x", 0], ["y", 0], ["width", w], ["height", h]]) el.setAttribute(k, v);
    } };
  }

  /** Bends what is under `el` (or, with `own`, what is inside it). */
  function pane(el, edge, own) {
    if (!canBend) return;
    const lens = filter(edge, edge * .9);
    new ResizeObserver(() => {
      const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      lens.fit(el.offsetWidth, el.offsetHeight, r);
    }).observe(el);
    if (own) own.style.filter = `url(#${lens.id})`;
    else el.style.setProperty("--lens", `url(#${lens.id})`);
  }
  document.querySelectorAll("[data-lens]").forEach((el) => pane(el, +el.dataset.lens));
  return { pane };
})();
