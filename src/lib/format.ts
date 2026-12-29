import { LyricLine } from "../types/music";

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function findActiveLyricIndex(lines: LyricLine[], currentTimeSec: number): number {
  if (!lines.length) return -1;
  const nowMs = currentTimeSec * 1000 + 180;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].timeMs <= nowMs) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return [255, 138, 76];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return [255, 138, 76];
  return [r, g, b];
}

export function formatRelativeTime(unixSec: number, lang: string): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (diff < 60) return lang === "en" ? "just now" : "только что";
  if (diff < 3600) {
    const m = Math.floor(diff / 60);
    return lang === "en" ? `${m}m ago` : `${m} мин назад`;
  }
  if (diff < 86400) {
    const h = Math.floor(diff / 3600);
    return lang === "en" ? `${h}h ago` : `${h} ч назад`;
  }
  const d = Math.floor(diff / 86400);
  return lang === "en" ? `${d}d ago` : `${d} дн назад`;
}

/** Relative luminance (WCAG), 0..1. */
function lightness([r, g, b]: readonly number[]): number {
  const [x, y, z] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
}

/** Black or white, whichever reads better on this colour. */
export const onAccent = (rgb: readonly number[]): string => (lightness(rgb) > 0.2 ? "#160d07" : "#fff");

/** A cover's colour, lifted until it is seen on a dark page: same hue, more light. */
export function readableAccent(rgb: [number, number, number]): [number, number, number] {
  let out = rgb;
  for (let i = 0; i < 12 && lightness(out) < 0.2; i++) out = out.map((v) => Math.round(v + (255 - v) * 0.1)) as [number, number, number];
  return out;
}

/** "1 песня, 3 песни, 5 песен, 21 песня". */
export function plural(n: number, one: string, few: string, many: string): string {
  const tens = n % 100;
  const ones = n % 10;
  if (tens > 10 && tens < 20) return many;
  return ones === 1 ? one : ones > 1 && ones < 5 ? few : many;
}

/** "3 трека" / "3 tracks". */
export const trackCount = (n: number, en: boolean): string => `${n} ${en ? (n === 1 ? "track" : "tracks") : plural(n, "трек", "трека", "треков")}`;
