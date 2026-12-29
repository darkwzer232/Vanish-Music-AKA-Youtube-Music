const REPO = "darkwzer232/Vanish-Music-AKA-Youtube-Music";
const $ = (id) => document.getElementById(id);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Covers and tunes made for this page, with the three lights the player takes from each cover.
const SONGS = [
  ["sun", "Midnight Telemetry", "Kaito Waves", [246, 104, 54], [191, 137, 64], [255, 73, 87]],
  ["dune", "Velvet Horizon", "Nora Solis", [201, 54, 255], [129, 44, 255], [235, 88, 223]],
  ["rain", "Neon Rain", "Sora & Vex", [22, 159, 211], [20, 84, 190], [255, 79, 139]],
  ["pulse", "Silent Pulse", "Miroslav", [23, 168, 124], [12, 110, 120], [120, 226, 120]],
  ["city", "Эхо ночного города", "Серебро и Неон", [121, 92, 255], [60, 75, 255], [232, 100, 188]],
  ["drift", "Chromatic Drift", "Lumen District", [99, 59, 255], [58, 70, 255], [255, 60, 210]],
  ["planet", "Тихий космос", "Перемотка", [117, 49, 255], [208, 127, 99], [235, 106, 138]],
  ["aurora", "Aurora Synthesis", "Aether Nine", [44, 110, 255], [42, 160, 198], [60, 214, 120]],
];
const cover = (id) => (real ? `${REAL[id][6]}=w544-h544-l90-rj` : `img/cover-${id}.webp`);

// Real songs. Nothing is copied: covers come from YouTube Music, sound from YouTube's own player, which stays in view
// as its rules ask. Where a page may not reach YouTube (a file on disk, a Claude artifact) the songs above play instead.
const REAL = {
  sun: ["Инсайд", "Первый RGN", [255, 60, 40], [150, 60, 48], [255, 120, 84], "_eqjthG0gbA", "https://yt3.googleusercontent.com/yLc5Gc2a-43R-BfXGRxn3AXeSvlBfiik6KzucNRuYQtJiSg1iUGdNB2pN-gNQ8reU-Nv4270VF2T7aQZkA"],
  dune: ["PLAN A", "REEZY RITRATE", [206, 30, 160], [74, 80, 170], [255, 70, 190], "SRWhAlQF99I", "https://yt3.googleusercontent.com/5gQrW4ba4jjnV5o4rDuDm1zx-5mLqcJ6eqt32Sm7XuuqUo26CPgamuqOogapMmhupcAv3Ud85i9crPsd"],
  rain: ["остров", "SaintPrince 52", [86, 140, 200], [50, 84, 130], [170, 205, 240], "lDoT3A7lFD0", "https://yt3.googleusercontent.com/cI0b15tT0-erOBkIv8Z8IEfb7S3RM45vV14xpuyrIkFnqowtTQt3MRw7ZaYPOFAQ22JRjddQyZyxjPlo"],
  pulse: ["Цезарь group", "ICEGERGERT", [96, 180, 70], [60, 120, 150], [190, 215, 120], "LyAaZs1K8aA", "https://yt3.googleusercontent.com/cm4KGQHWw4hXg_VqMuovv2XFxMi6YXQJgnylwFpp6NnO3OxYLGtjOOfnL6ouYNGHDelCcGATkhBKsuM"],
  city: ["Безлимит", "HOODMISSION", [40, 80, 200], [30, 50, 140], [110, 150, 255], "quo_JKBA318", "https://yt3.googleusercontent.com/KfIqvLTc0q0XTzWkOhkFsPi42GFT9Br7TGs5bWT-6axLvjWTIo5U1iXfKHzm7mLfz0-3qivr6D4WGpBD"],
  drift: ["Untill I Die", "$mokingaz", [232, 110, 100], [40, 150, 150], [255, 180, 140], "9rkOphYp_Tg", "https://yt3.googleusercontent.com/ozqxbWBoW3Om6rTLSFOl7kha5-mPCv0FSJQ8pOhbI2iQkmIRTd6fZiNyYLQSWMF7vYEmVMTUT1lqfjDq"],
  planet: ["Не поздно?", "the Hony", [232, 140, 60], [130, 70, 40], [255, 190, 120], "fGa15b8rGnw", "https://yt3.googleusercontent.com/oda09ts_5cFPwPOHLe8N6G4-kH0MFWVBV-11lsTr7WftxLZZrnmitGFs0YomUGGPNmwd_plp8rWEacvy"],
  aurora: ["Top Dawg", "ALBLAK 52", [205, 160, 50], [120, 90, 40], [245, 205, 110], "KLYPuaTSRRc", "https://yt3.googleusercontent.com/pxBAo9QwQjU8moguFQ-mI-0d9ANpZmJtaajHRZMXX8njBzPVbfDXsA4zRCqCtPJC6b6v5B_8My7WmFI"],
};
let real = false;
const BANDS = 8;
const heard = Object.fromEntries(Object.entries(LEVELS).map(([k, v]) => [k, Uint8Array.from(atob(v), (c) => c.charCodeAt(0))]));

// ---------- the music ----------
let song = 0, demo = 0, touched = false;
const audio = new Audio();
audio.preload = "none";
audio.volume = .8;
const tube = { player: null, ready: false, on: false, want: false, jump: null, misses: 0 };
const length = () => (real && tube.ready && tube.player.getDuration()) || heard[SONGS[song][0]].length / BANDS / 25;
const now = () => (!touched ? demo : real ? tube.jump ?? ((tube.ready && tube.player.getCurrentTime()) || 0) : audio.currentTime);
const playing = () => touched && (real ? tube.on : !audio.paused);

function leap() {
  tube.player.seekTo(tube.jump, true);
  clearTimeout(tube.landing);
  tube.landing = setTimeout(() => { tube.jump = null; }, 700);
}
function openTube() {
  if (tube.player || document.getElementById("tube-api")) return;
  window.onYouTubeIframeAPIReady = () => {
    tube.player = new YT.Player("tube", {
      width: "100%", height: "100%", host: "https://www.youtube-nocookie.com", videoId: REAL[SONGS[song][0]][5],
      playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
      events: {
        onReady: () => { tube.ready = true; tube.player.setVolume(80); if (touched) tube.player.loadVideoById(REAL[SONGS[song][0]][5]); },
        onStateChange: (e) => {
          tube.on = e.data === YT.PlayerState.PLAYING || (tube.want && e.data === YT.PlayerState.BUFFERING);
          if (tube.on) { tube.misses = 0; $("video").pause(); }
          mark();
          if (e.data === YT.PlayerState.ENDED) choose(song + 1);
        },
        onError: () => { if (++tube.misses < SONGS.length) choose(song + 1); },
      },
    });
  };
  document.head.append(Object.assign(document.createElement("script"), { id: "tube-api", src: "https://www.youtube.com/iframe_api" }));
}

function show() {
  const [id, title, artist] = SONGS[song];
  document.querySelectorAll("#fan button").forEach((b, i) => b.setAttribute("aria-pressed", i === song));
  $("d-cover").src = cover(id); $("d-title").textContent = title; $("d-artist").textContent = artist;
  document.querySelectorAll(".phone").forEach((p) => {
    p.querySelector("img").src = cover(id); p.querySelector("h3").textContent = title;
  });
}
function choose(i, start = true) {
  song = (i + SONGS.length) % SONGS.length;
  if (!real) audio.src = `tunes/${SONGS[song][0]}.mp3`;
  else if (tube.ready) { if (start) tube.player.loadVideoById(REAL[SONGS[song][0]][5]); else tube.player.cueVideoById(REAL[SONGS[song][0]][5]); }
  demo = 0; burst = 1; tube.jump = null;
  toFront(song);
  show();
  if (start) play();
}
function play() {
  touched = true; burst = 1;
  $("video").pause();
  if (real) {
    tube.want = true;
    $("screen").classList.add("up");
    if (!tube.ready) openTube();
    else { tube.player.playVideo(); if (tube.jump !== null) leap(); }
    return;
  }
  if (!audio.src) audio.src = `tunes/${SONGS[song][0]}.mp3`;
  audio.play().catch(() => mark());
}
function pause() {
  if (!real) { audio.pause(); return; }
  tube.want = tube.on = false;
  if (tube.ready) tube.player.pauseVideo();
  mark();
}
const toggle = () => (playing() ? pause() : play());
function seek(share) {
  const t = share * length();
  if (!touched) { demo = t; return; }
  if (!real) audio.currentTime = t; else { tube.jump = t; if (tube.on) leap(); } // a paused player reports old times, so the place waits here
}
function mark() {
  const on = playing();
  clearTimeout(tube.away);
  if (real && on) { $("screen").classList.add("up"); document.body.classList.add("tuned"); }
  else if (real) tube.away = setTimeout(() => { $("screen").classList.remove("up"); document.body.classList.remove("tuned"); }, 2500);
  for (const id of ["drop", "d-play"]) {
    $(id).classList.toggle("on", on);
    $(id).setAttribute("aria-label", on ? "Пауза" : "Включить музыку");
  }
}
audio.addEventListener("play", mark);
audio.addEventListener("pause", mark);
audio.addEventListener("ended", () => choose(song + 1));
$("d-play").addEventListener("click", toggle);
$("d-next").addEventListener("click", () => choose(song + 1));
$("video").addEventListener("play", pause);

SONGS.forEach(([id, title, artist], i) => {
  const b = document.createElement("button");
  b.type = "button";
  b.setAttribute("aria-label", `${title}, ${artist}`);
  b.append(Object.assign(new Image(600, 600), { src: cover(id), alt: "", draggable: false }));
  b.addEventListener("click", () => { if (spin.dragged) return; if (i === song && touched) toggle(); else choose(i); });
  $("fan").append(b);
});

// ---------- what the page hears: 8 bands, smoothed ----------
const level = new Float32Array(BANDS);
function listen(dt, t) {
  const data = heard[SONGS[song][0]], on = playing(), at = (now() * 25) % (data.length / BANDS - 1), k = Math.floor(at), f = at - k;
  for (let i = 0; i < BANDS; i++) {
    const want = on
      ? ((data[k * BANDS + i] || 0) * (1 - f) + (data[(k + 1) * BANDS + i] || 0) * f) / 255
      : calm ? .2 : .2 + .14 * Math.sin(t * 1.1 + i * .9);
    level[i] += (want - level[i]) * (1 - Math.exp(-dt / (want > level[i] ? .03 : .16)));
  }
}

// ---------- the liquid light behind everything ----------
const sea = $("sea");
let burst = 0;
const light = SONGS[0].slice(3).map((c) => [...c]);
const mouse = { x: .5, y: .5 };
addEventListener("pointermove", (e) => { mouse.x = e.clientX / innerWidth; mouse.y = 1 - e.clientY / innerHeight; }, { passive: true });
const paint = (() => {
  const gl = sea.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl) return () => {};
  const src = [[gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"], [gl.FRAGMENT_SHADER, `
precision highp float;
uniform vec2 size, mouse; uniform float t, low, mid, high, burst, scroll; uniform vec3 a, b, c;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){return .57*noise(p)+.29*noise(p*2.03+7.1)+.14*noise(p*4.1+3.7);}
void main(){
  vec2 uv=gl_FragCoord.xy/size; vec2 p=(uv-.5)*vec2(size.x/size.y,1.)*1.35; p.y-=scroll;
  vec2 m=(mouse-.5)*vec2(size.x/size.y,1.)*1.35; m.y-=scroll;
  float near=exp(-dot(p-m,p-m)*3.);
  p+=(p-m)*near*.35;
  vec2 q=vec2(fbm(p+t*.07),fbm(p*1.1+vec2(5.2,1.3)-t*.06));
  float r=fbm(p*.9+q*(2.1+low*.55)+t*.03);
  float fold=sin((p.x*.8-p.y*.5+r*3.4+q.x*1.5)*3.1+t*.22);
  float silk=pow(.5+.5*fold,5.), edge=pow(.5+.5*fold,40.);
  vec3 col=a*smoothstep(.3,.85,r)*(.34+.75*low);
  col=mix(col,b*(.35+.5*mid),smoothstep(.35,.8,q.y)*.62);
  col+=c*silk*(.13+.42*mid+.25*burst);
  col+=mix(c,vec3(1.),.45)*edge*(.05+.34*high);
  col*=.5+.62*smoothstep(1.15,.15,length(uv-vec2(.5,.35)));
  col=col/(1.+col*.55);
  col+=(hash(gl_FragCoord.xy+t)-.5)*.016;
  gl_FragColor=vec4(col,1.);
}`]];
  const prog = gl.createProgram();
  for (const [type, text] of src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return () => {};
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
  const u = {};
  for (const n of ["size", "mouse", "t", "low", "mid", "high", "burst", "scroll", "a", "b", "c"]) u[n] = gl.getUniformLocation(prog, n);
  const fit = () => {
    const k = Math.min(1, 900 / Math.max(innerWidth, innerHeight)); // soft light needs few pixels
    sea.width = Math.round(innerWidth * k); sea.height = Math.round(innerHeight * k);
    gl.viewport(0, 0, sea.width, sea.height);
  };
  addEventListener("resize", fit); fit();
  return (t) => {
    gl.uniform2f(u.size, sea.width, sea.height); gl.uniform2f(u.mouse, mouse.x, mouse.y);
    gl.uniform1f(u.t, t); gl.uniform1f(u.burst, burst); gl.uniform1f(u.scroll, scrollY / innerHeight * .4);
    gl.uniform1f(u.low, (level[0] + level[1]) / 2); gl.uniform1f(u.mid, (level[3] + level[4]) / 2); gl.uniform1f(u.high, (level[6] + level[7]) / 2);
    ["a", "b", "c"].forEach((n, i) => gl.uniform3f(u[n], ...light[i].map((v) => v / 255)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
})();

// ---------- letters that swell with the music ----------
const letters = [];
document.querySelectorAll("#word > span").forEach((line) => {
  const text = line.textContent;
  line.textContent = "";
  for (const ch of text) { const i = document.createElement("i"); i.textContent = ch; line.append(i); letters.push(i); }
});
let away = letters.map(() => 0), intro = calm ? 1 : 0, ready = false, fly = 0;
const out = (x) => 1 - (1 - clamp(x)) ** 4;
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
function measure() { // every letter keeps the room of its middle weight, so the word stands still
  for (const i of letters) { i.style.width = ""; i.style.fontWeight = 640; }
  const w = letters.map((i) => i.getBoundingClientRect().width), size = parseFloat(getComputedStyle($("word")).fontSize);
  letters.forEach((i, n) => { i.style.width = `${w[n] / size}em`; });
  away = letters.map((i) => (i.offsetLeft + i.offsetWidth / 2) / innerWidth - .5);
  ready = true;
}
addEventListener("resize", () => { away = letters.map((i) => (i.offsetLeft + i.offsetWidth / 2) / innerWidth - .5); });
document.fonts.load("640 100px Unbounded", "Vanish Sound").then(measure, measure);
let beat = 0;
function swell() {
  beat++;
  letters.forEach((el, n) => {
    const v = level[(n * 3) % BANDS], up = 1 - out((intro - .05 - n * .045) / .5);
    const x = away[n] * fly * innerWidth * 2.6, y = (n < 6 ? -1 : 1) * fly * fly * innerHeight * .9;
    // Redrawing a giant letter is dear, so each frame reshapes a quarter of them; moving them is free.
    if (n % 4 === beat % 4 && fly < .02) el.style.fontWeight = Math.round((330 + 560 * v - 230 * up) / 12) * 12;
    el.style.opacity = 1 - up;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateY(${(up * 70 - v * 5).toFixed(2)}%) scale(${(1 + fly * 2.6).toFixed(3)})`;
  });
}

// ---------- covers circle the word: some pass behind the letters, some in front ----------
const discs = [...document.querySelectorAll("#fan button")];
const spin = { at: 0, v: 0, goal: null, held: false, dragged: false, hover: false };
const TURN = Math.PI * 2;
function toFront(i) { // the short way round
  const want = -i / SONGS.length * TURN;
  spin.goal = want + Math.round((spin.at - want) / TURN) * TURN;
}
const hero = $("hero");
hero.addEventListener("pointerdown", (e) => {
  spin.dragged = false;
  if (!e.isPrimary || e.target.closest("#drop")) return;
  Object.assign(spin, { held: true, x: e.clientX, from: e.clientX, time: e.timeStamp });
});
addEventListener("pointermove", (e) => {
  if (!spin.held || !e.isPrimary) return;
  if (Math.abs(e.clientX - spin.from) > 7) { spin.dragged = true; spin.goal = null; }
  if (!spin.dragged) return;
  const step = (e.clientX - spin.x) / innerWidth * 3.1, dt = Math.max(8, e.timeStamp - spin.time) / 1000;
  spin.at += step; spin.v = spin.v * .6 + clamp(step / dt, -9, 9) * .4;
  spin.x = e.clientX; spin.time = e.timeStamp;
});
for (const n of ["pointerup", "pointercancel"]) addEventListener(n, () => { spin.held = false; });
$("fan").addEventListener("pointerover", (e) => { spin.hover = e.pointerType === "mouse" && !!e.target.closest("button"); });
$("fan").addEventListener("pointerout", () => { spin.hover = false; });
function orbit(dt) {
  if (!spin.held) {
    if (spin.goal !== null) { // a spring, so a new choice bends the way instead of restarting it
      spin.v += ((spin.goal - spin.at) * 46 - spin.v * 11) * dt;
    } else spin.v += ((spin.hover || calm ? 0 : .22) - spin.v) * (1 - Math.exp(-dt * 1.7));
    spin.at += spin.v * dt;
  }
  const small = innerWidth < 861, e = out((intro - .2) / .8), wide = innerWidth * (small ? .37 : .41) * (e + fly * 1.6), tall = innerHeight * (small ? .21 : .3) * (e + fly * 1.4);
  const turn = spin.at + (1 - e) * -4;
  discs.forEach((b, i) => {
    const a = turn + i / SONGS.length * TURN, x = Math.sin(a), z = Math.cos(a), near = (z + 1) / 2;
    const s = (.5 + .5 * near + (i === song ? .16 * near : 0) + level[i] * .1) * (.4 + .6 * e) * (1 + fly * 1.5);
    b.style.transform = `translate(${(x * wide).toFixed(1)}px, ${(z * tall).toFixed(1)}px) perspective(900px) rotateY(${(x * -38 - spin.v * 3).toFixed(1)}deg) rotate(${(x * 9).toFixed(1)}deg) scale(${s.toFixed(3)})`;
    b.style.zIndex = z > 0 ? 2 : 0;
    b.style.opacity = e * Math.min(1, .4 + 1.2 * near);
  });
}

// ---------- the drop: press it to play, drag it over the letters ----------
const drop = $("drop"), d = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, held: false, moved: false };
drop.addEventListener("pointerdown", (e) => {
  Object.assign(d, { held: true, moved: false, sx: e.clientX - d.x, sy: e.clientY - d.y, dx: e.clientX, dy: e.clientY });
  drop.setPointerCapture(e.pointerId);
});
drop.addEventListener("pointermove", (e) => {
  if (!d.held) return;
  if (Math.hypot(e.clientX - d.dx, e.clientY - d.dy) > 6) d.moved = true;
  d.tx = e.clientX - d.sx; d.ty = e.clientY - d.sy;
});
const letGo = () => { d.held = false; d.tx = d.ty = 0; };
drop.addEventListener("pointerup", letGo);
drop.addEventListener("pointercancel", letGo);
drop.addEventListener("click", () => { if (!d.moved) toggle(); d.moved = false; });
function float(dt, t) {
  const idle = calm || d.held ? 0 : 1, tx = d.tx + idle * Math.sin(t * .7) * 16, ty = d.ty + idle * Math.cos(t * .9) * 12;
  const pull = d.held ? 320 : 70, drag = d.held ? 26 : 8, h = dt / 2;
  for (let k = 0; k < 2; k++) {
    d.vx += ((tx - d.x) * pull - d.vx * drag) * h; d.vy += ((ty - d.y) * pull - d.vy * drag) * h;
    d.x += d.vx * h; d.y += d.vy * h;
  }
  const speed = Math.hypot(d.vx, d.vy), s = clamp(speed / 5200, 0, .2), a = Math.atan2(d.vy, d.vx), beat = (1 + level[0] * .07) * (1 + (1 - out((intro - .1) / .6)) * .9) * (1 + fly * 1.2);
  drop.style.opacity = clamp(intro * 3) * (1 - ease(fly * 5));
  drop.style.visibility = fly > .2 ? "hidden" : "";
  drop.style.transform = `translate(${d.x.toFixed(1)}px, ${d.y.toFixed(1)}px) rotate(${a}rad) scale(${(beat * (1 + s)).toFixed(4)}, ${(beat * (1 - s)).toFixed(4)}) rotate(${-a}rad)`;
}

// ---------- glass over the window: another theme shows through ----------
const win = $("win"), peek = $("peek"), under = $("under"), g = { x: .62, y: .34, tx: .62, ty: .34, free: true };
Glass.pane(peek, 40, peek.firstElementChild);
function layPeek() {
  const W = win.clientWidth, H = win.clientHeight, x = g.x * (W + 40 - peek.offsetWidth) - 20, y = g.y * (H + 40 - peek.offsetHeight) - 20;
  peek.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  const base = win.firstElementChild, scale = Math.max(W / 1600, H / 900), w = 1600 * scale;
  const px = getComputedStyle(base).objectFit === "cover" ? (W - w) * .26 : 0;
  under.style.width = `${w}px`;
  under.style.transform = `translate(${(px - x).toFixed(1)}px, ${(-y).toFixed(1)}px)`;
}
const aim = (e) => {
  const r = win.getBoundingClientRect();
  g.free = false;
  g.tx = clamp((e.clientX - r.left - peek.offsetWidth / 2 + 20) / (r.width + 40 - peek.offsetWidth));
  g.ty = clamp((e.clientY - r.top - peek.offsetHeight / 2 + 20) / (r.height + 40 - peek.offsetHeight));
};
win.addEventListener("pointerdown", (e) => { win.setPointerCapture(e.pointerId); aim(e); });
win.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" || win.hasPointerCapture(e.pointerId)) aim(e); });
peek.addEventListener("keydown", (e) => {
  const step = { ArrowLeft: [-.1, 0], ArrowRight: [.1, 0], ArrowUp: [0, -.15], ArrowDown: [0, .15] }[e.key];
  if (!step) return;
  e.preventDefault(); g.free = false;
  g.tx = clamp(g.tx + step[0]); g.ty = clamp(g.ty + step[1]);
  peek.setAttribute("aria-valuenow", Math.round(g.tx * 100));
});
document.querySelectorAll("[data-skin]").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("[data-skin]").forEach((o) => o.setAttribute("aria-pressed", o === b));
  under.src = `img/theme-${b.dataset.skin}.webp`;
}));

// ---------- scrolling dives through the drop into the player ----------
const stage = $("stage"), dive = $("dive"), ring = $("ring"), flying = !calm;
stage.classList.toggle("fly", flying);
let way = 0, box = null;
const place = () => { box = { w: win.offsetWidth, h: win.offsetHeight, x: win.offsetLeft + win.offsetWidth / 2, y: win.offsetTop + win.offsetHeight / 2 }; };
new ResizeObserver(place).observe($("pin"));
function travel(dt) {
  if (!flying) return;
  const goal = clamp(scrollY / (stage.offsetHeight - innerHeight));
  way += (goal - way) * (1 - Math.exp(-dt * 9));
  if (Math.abs(goal - way) < .0004) way = goal;
  fly = ease((way - .03) / .42);
  const W = innerWidth, H = $("pin").clientHeight, cx = W / 2 + d.x, cy = H * (W < 861 ? .34 : .44) + d.y;
  const r = ease((way - .06) / .4) ** 1.6 * Math.hypot(W, H), open = r > Math.hypot(W, H) * .98;
  hero.style.visibility = open ? "hidden" : "";
  dive.style.visibility = r > 1 ? "visible" : "hidden";
  dive.style.pointerEvents = way > .7 ? "" : "none";
  dive.style.clipPath = open ? "none" : `circle(${r.toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)`;
  ring.style.visibility = r > 1 && !open ? "visible" : "hidden";
  ring.style.width = ring.style.height = `${(r * 2).toFixed(1)}px`;
  ring.style.transform = `translate(${(cx - r).toFixed(1)}px, ${(cy - r).toFixed(1)}px)`;
  if (r <= 1 || !box) return;
  const back = 1 - ease((way - .36) / .36), big = Math.max(W / box.w, H / box.h) * 1.04, s = 1 + (big - 1) * back;
  const tip = Math.sin(ease((way - .36) / .4) * Math.PI) * 16;
  win.style.transform = back || tip ? `perspective(1600px) translate(${((W / 2 - box.x) * back).toFixed(1)}px, ${((H / 2 - box.y) * back).toFixed(1)}px) rotateX(${tip.toFixed(2)}deg) scale(${s.toFixed(4)})` : "";
  const show = ease((way - .62) / .16);
  $("dive-title").style.opacity = $("pills").style.opacity = show;
  $("dive-title").style.transform = `translateY(${((1 - show) * -50).toFixed(1)}px)`;
  $("pills").style.transform = `translateY(${((1 - show) * 70).toFixed(1)}px)`;
  peek.style.opacity = show;
}

// ---------- headings gain weight as they come up, letter after letter ----------
const alive = [...document.querySelectorAll("[data-alive]")].map((h) => {
  const text = h.textContent, list = [];
  h.setAttribute("aria-label", text);
  h.replaceChildren(...text.split(" ").flatMap((word, k) => {
    const box = document.createElement("span");
    box.setAttribute("aria-hidden", "true");
    for (const ch of word) { const i = document.createElement("i"); i.textContent = ch; box.append(i); list.push(i); }
    return k ? [" ", box] : [box];
  }));
  return { h, list, was: -1 };
});
document.fonts.load("640 60px Unbounded", "Скачай").then(() => alive.forEach(({ h, list }) => {
  for (const i of list) i.style.fontWeight = 640;
  const size = parseFloat(getComputedStyle(h).fontSize), w = list.map((i) => i.getBoundingClientRect().width);
  list.forEach((i, n) => { i.style.width = `${w[n] / size}em`; });
}));
const frameEl = $("frame"), pair = $("pair"), tray = $("tray"), lean = { x: 0, y: 0 };
function scenes(dt) { // read every place first, then write
  const H = innerHeight, tops = alive.map(({ h }) => h.getBoundingClientRect().top), f = frameEl.parentElement.getBoundingClientRect().top, r = pair.getBoundingClientRect().top;
  alive.forEach((o, k) => {
    const p = clamp((H * .98 - tops[k]) / (H * .5));
    if (tops[k] < -H * .4 || tops[k] > H * 1.1 || p === o.was) return;
    o.was = p;
    o.list.forEach((el, n) => {
      const q = ease(p * 1.7 - n / o.list.length * .7);
      el.style.fontWeight = Math.round((210 + 490 * q) / 10) * 10;
      el.style.transform = `translateY(${((1 - q) * 34).toFixed(1)}%)`;
    });
  });
  const film = 1 - ease((H * 1.0 - f) / (H * .85));
  if (f < H * 1.3) frameEl.style.transform = film ? `perspective(1500px) rotateX(${(film * 34).toFixed(1)}deg) scale(${(1 - film * .26).toFixed(3)})` : "";
  if (seen.pair) {
    const q = 1 - ease((H * 1.05 - r) / (H * .7)), side = [-1, 1];
    [...pair.children].forEach((p, i) => { p.style.transform = `translateX(${(side[i] * q * 60).toFixed(1)}%) rotateY(${(-side[i] * (14 + q * 60)).toFixed(1)}deg) rotate(${(side[i] * (3 + q * 9)).toFixed(1)}deg) scale(${(1 + level[0] * .025).toFixed(4)})`; });
  }
  if (seen.slots) {
    const e = 1 - Math.exp(-dt * 6);
    lean.x += (mouse.x - .5 - lean.x) * e; lean.y += (mouse.y - .5 - lean.y) * e;
    tray.style.transform = `perspective(1200px) rotateY(${(lean.x * 16).toFixed(2)}deg) rotateX(${(lean.y * 12).toFixed(2)}deg) rotate(1.6deg)`;
  }
}

// ---------- karaoke ----------
const WORDS = ["Город мерцает в чужом окне", "Кто-то включил эту песню мне", "Свет по обоям бежит волной", "Ночь начинается, пой со мной", "Улицы дышат в такт фонарям", "Все огни загорелись нам", "Песня, с которой никто не спит"];
const lines = WORDS.map((w) => { const p = document.createElement("p"); p.textContent = w; $("lines").append(p); return p; });
let line = -1;
function sing() {
  const at = ((now() / 30) % 1) * lines.length, k = Math.floor(at);
  if (k !== line) {
    line = k;
    lines.forEach((p, i) => { p.style.setProperty("--at", clamp(i - k, -2, 2)); p.style.setProperty("--p", i < k ? "100%" : "0%"); });
  }
  lines[k].style.setProperty("--p", `${clamp((at - k) * 1.2) * 100}%`);
}

// ---------- songs fly into the playlist ----------
const NOTES = {
  spotify: "Любимые песни и плейлисты любой длины. Нужен вход в Spotify.",
  soundcloud: "Вставь ссылку на профиль: придут лайки и открытые плейлисты. Входить не нужно.",
  link: "Подойдёт ссылка на песню, альбом или плейлист из YouTube, Apple Music и Deezer.",
};
const PICK = { spotify: [0, 1, 2, 3, 4, 5], soundcloud: [7, 5, 2, 6, 3, 1], link: [4, 6, 0, 7, 1, 2] };
const slots = Array.from({ length: 6 }, () => { const li = document.createElement("li"); $("slots").append(li); return li; });
let run = 0;
function carry(from) {
  const mine = ++run, b = document.querySelector(`[data-from=${from}]`);
  document.querySelectorAll("[data-from]").forEach((o) => o.setAttribute("aria-pressed", o === b));
  $("move-note").textContent = NOTES[from];
  $("count").textContent = "0 из 6";
  slots.forEach((li) => li.replaceChildren());
  PICK[from].forEach((n, i) => setTimeout(() => {
    if (mine !== run) return;
    const [id, title, artist] = SONGS[n], row = document.createElement("div"), text = document.createElement("span"), small = document.createElement("small");
    small.textContent = artist; text.append(title, small);
    row.append(Object.assign(new Image(48, 48), { src: cover(id), alt: "" }), text);
    slots[i].append(row);
    const done = () => {
      if (mine !== run) return;
      row.insertAdjacentHTML("beforeend", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13l5 5L20 6"/></svg>');
      $("count").textContent = `${i + 1} из 6`;
    };
    if (calm) return done();
    const a = b.getBoundingClientRect(), z = slots[i].getBoundingClientRect();
    const dx = a.left + a.width / 2 - z.left - z.width / 2, dy = a.top + a.height / 2 - z.top - z.height / 2;
    row.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(.25) rotate(-14deg)`, opacity: 0 },
      { transform: `translate(${dx * .55}px, ${dy * .55 - 90}px) scale(.8) rotate(7deg)`, opacity: 1, offset: .45 },
      { transform: "none", opacity: 1 },
    ], { duration: 720, easing: "cubic-bezier(.3,.7,.3,1)" }).finished.then(done, () => {});
  }, i * 170));
}
document.querySelectorAll("[data-from]").forEach((b) => b.addEventListener("click", () => carry(b.dataset.from)));

// ---------- one song on two phones ----------
const phones = [["Ты", "Лови момент"], ["Лена", "О, эта. Громче!"]].map(([name, words]) => {
  const p = document.createElement("div");
  p.className = "glass phone";
  const h = document.createElement("h3"), who = document.createElement("p"), bar = document.createElement("input"), say = document.createElement("span");
  Object.assign(bar, { type: "range", min: 0, max: 1000, value: 0 });
  bar.setAttribute("aria-label", `Перемотка: ${name}`);
  who.textContent = name; say.className = "say"; say.textContent = words;
  p.append(Object.assign(new Image(480, 480), { alt: "" }), h, who, bar, say);
  $("pair").append(p);
  Glass.pane(p, 28);
  bar.addEventListener("input", () => { seek(bar.value / 1000); saySoon(); });
  return { bar, say };
});
let chat = 0;
function saySoon() {
  clearTimeout(chat);
  phones.forEach((p) => p.say.classList.remove("up"));
  chat = setTimeout(() => { phones[0].say.classList.add("up"); chat = setTimeout(() => phones[1].say.classList.add("up"), 900); }, 500);
}
function together() {
  const v = clamp(now() / length());
  for (const { bar } of phones) { bar.value = v * 1000; bar.style.setProperty("--v", `${v * 100}%`); }
}

// ---------- downloads ----------
const slab = $("slab"), rows = [...document.querySelectorAll(".row")], ua = navigator.userAgent;
const home = rows.find((r) => r.dataset.os === (/Android/i.test(ua) ? "Android" : /Linux/i.test(ua) ? "Linux" : "Windows"));
let under_ = home;
const lay = (r = under_) => { under_ = r; rows.forEach((o) => o.classList.toggle("near", o === r)); slab.style.transform = `translateY(${r.offsetTop}px)`; slab.style.height = `${r.offsetHeight}px`; };
for (const r of rows) { r.addEventListener("pointerenter", () => lay(r)); r.addEventListener("focusin", () => lay(r)); }
$("rows").addEventListener("pointerleave", () => lay(home));
new ResizeObserver(() => lay()).observe($("rows"));

const files = [...document.querySelectorAll("[data-file]")];
const known = { "-setup.exe": "Vanish.Sound_2.0.22_x64-setup.exe", ".apk": "Vanish-Sound-2.0.22-android.apk", ".deb": "Vanish.Sound_2.0.22_amd64.deb", ".AppImage": "Vanish.Sound_2.0.22_amd64.AppImage" };
const link = (urls) => files.forEach((a) => { if (urls[a.dataset.file]) a.href = urls[a.dataset.file]; });
link(Object.fromEntries(Object.entries(known).map(([k, v]) => [k, `https://github.com/${REPO}/releases/download/v2.0.22/${v}`])));
fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
  .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
  .then((r) => {
    const urls = {};
    for (const k of Object.keys(known)) {
      const url = r.assets.find((a) => a.name.endsWith(k))?.browser_download_url;
      if (url?.startsWith(`https://github.com/${REPO}/`)) urls[k] = url;
    }
    if (Object.keys(urls).length < 4) return;
    link(urls);
    $("ver").textContent = r.tag_name.replace(/^v/, "");
  })
  .catch(() => {});

// ---------- one clock for everything; only what is on screen moves ----------
const seen = {};
const eye = new IntersectionObserver((list) => list.forEach((e) => {
  const id = e.target.id, first = e.isIntersecting && !(id in seen);
  if (e.isIntersecting || id in seen) seen[id] = e.isIntersecting;
  if (first && id === "slots" && !run) carry("spotify");
  if (first && id === "pair") saySoon();
}), { threshold: .12 });
for (const id of ["hero", "win", "lines", "slots", "pair"]) eye.observe($(id));

const bars = $("d-bars").getContext("2d");
function meter() {
  bars.clearRect(0, 0, 160, 56); bars.fillStyle = "#fff";
  for (let i = 0; i < BANDS; i++) { const h = 6 + level[i] * 48; bars.beginPath(); bars.roundRect(i * 20 + 4, (56 - h) / 2, 10, h, 5); bars.fill(); }
}
let last = performance.now();
function frame(ms) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (ms - last) / 1000), t = ms / 1000;
  last = ms;
  if (!touched) demo = (demo + dt) % length();
  listen(dt, t);
  burst *= Math.exp(-dt * 2.4);
  const glow = 1 - Math.exp(-dt * 3.2);
  light.forEach((c, i) => c.forEach((v, k) => { c[k] = v + (SONGS[song][3 + i][k] - v) * glow; }));
  paint(calm ? 8 : t);
  if (ready && intro < 1) intro = Math.min(1, intro + dt / 1.9);
  const first = scrollY < stage.offsetHeight - innerHeight * .2;
  if (first) travel(dt);
  if (first && fly < 1) { if (!calm) swell(); orbit(dt); float(dt, t); }
  $("lead").style.opacity = clamp(intro * 2 - 1) * (1 - ease(fly * 4));
  const docked = flying ? way > .8 : !seen.hero;
  $("dock").classList.toggle("up", docked);
  if (docked) meter();
  if (!calm) scenes(dt);
  if (seen.win && (!flying || (first && way > .5))) {
    if (g.free && !calm) { g.tx = .5 + .42 * Math.sin(t * .5); g.ty = .5 + .32 * Math.sin(t * .8); }
    const e = 1 - Math.exp(-dt * 11);
    g.x += (g.tx - g.x) * e; g.y += (g.ty - g.y) * e;
    layPeek();
  }
  if (seen.lines) sing();
  if (seen.pair) together();
}
show();
requestAnimationFrame(frame);

if (/^http/.test(location.protocol)) {
  const probe = new Image();
  probe.onload = () => {
    if (touched) return; // somebody is already listening
    real = true;
    SONGS.forEach((s) => s.splice(1, 5, ...REAL[s[0]].slice(0, 5)));
    discs.forEach((b, i) => { b.firstElementChild.src = cover(SONGS[i][0]); b.setAttribute("aria-label", `${SONGS[i][1]}, ${SONGS[i][2]}`); });
    $("rights").textContent = "Песни играют в официальном плеере YouTube, обложки приходят из YouTube Music. Права на них принадлежат их авторам.";
    show();
    if (run) carry(document.querySelector("[data-from][aria-pressed=true]").dataset.from);
  };
  probe.src = `${REAL.sun[6]}=w544-h544-l90-rj`;
}
