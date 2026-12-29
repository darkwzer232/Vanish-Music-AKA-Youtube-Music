const REPO = "darkwzer232/Vanish-Music-AKA-Youtube-Music";
const $ = (id) => document.getElementById(id);

// Each cover with the three lights that the app itself took from it.
const SONGS = [
  ["sun", "Midnight Telemetry", ["246 104 54", "191 137 64", "255 73 87"]],
  ["dune", "Velvet Horizon", ["201 54 255", "129 44 255", "235 88 223"]],
  ["rain", "Neon Rain Over Shinjuku", ["22 159 211", "22 159 211", "22 159 211"]],
  ["pulse", "Silent Pulse", ["23 168 124", "23 168 124", "23 168 124"]],
  ["city", "Эхо ночного города", ["121 92 255", "60 75 255", "232 100 188"]],
  ["drift", "Chromatic Drift", ["99 59 255", "58 70 255", "182 55 255"]],
  ["planet", "Тихий космос", ["117 49 255", "208 127 99", "235 106 138"]],
  ["aurora", "Aurora Synthesis", ["44 110 255", "42 160 198", "38 167 128"]],
];

// Swaps a picture only once the new one has loaded; a later choice wins.
function swap(img, src, alt) {
  const next = new Image();
  img.dataset.want = src;
  next.onload = () => {
    if (img.dataset.want !== src) return;
    img.src = src;
    if (alt) img.alt = alt;
  };
  next.src = src;
}

for (const [id, name, lights] of SONGS) {
  const label = document.createElement("label");
  const input = Object.assign(document.createElement("input"), { type: "radio", name: "song", value: id, checked: id === "sun" });
  const img = Object.assign(new Image(120, 120), { src: `img/cover-${id}.webp`, alt: name });
  label.append(input, img);
  $("covers").append(label);
  input.addEventListener("change", () => {
    lights.forEach((c, i) => document.documentElement.style.setProperty(`--l${i + 1}`, `rgb(${c})`));
    swap($("song"), `img/song-${id}.webp`, `Vanish Sound играет «${name}», фон окрашен в цвета обложки`);
  });
}

$("theme-pick").addEventListener("change", (e) =>
  swap($("theme"), `img/theme-${e.target.value}.webp`, `Vanish Sound: ${e.target.nextElementSibling.textContent}`));

// Download links: this version by name, then whatever GitHub says is the newest.
const files = [...document.querySelectorAll("[data-file]")];
const base = `https://github.com/${REPO}/releases/download/v2.0.22/`;
const known = { "-setup.exe": "Vanish.Sound_2.0.22_x64-setup.exe", ".apk": "Vanish-Sound-2.0.22-android.apk", ".deb": "Vanish.Sound_2.0.22_amd64.deb", ".AppImage": "Vanish.Sound_2.0.22_amd64.AppImage" };
const ua = navigator.userAgent;
const mine = /Android/i.test(ua) ? [".apk", "Android"] : /Windows/i.test(ua) ? ["-setup.exe", "Windows"] : null;
function link(urls) {
  for (const a of files) if (urls[a.dataset.file]) a.href = urls[a.dataset.file];
  if (mine) Object.assign($("main-get"), { href: urls[mine[0]] || "#get", textContent: `Скачать для ${mine[1]}` });
}
link(Object.fromEntries(Object.entries(known).map(([k, v]) => [k, base + v])));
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
