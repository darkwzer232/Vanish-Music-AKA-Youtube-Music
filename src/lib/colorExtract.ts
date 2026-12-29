const PALETTE_FALLBACKS: [number, number, number][] = [
  [255, 138, 76],  // Ember
  [56, 189, 248],  // Cryo Cyan
  [244, 63, 94],   // Crimson Rose
  [52, 211, 153],  // Emerald Pulse
  [251, 191, 36],  // Amber
  [94, 234, 212],  // Teal Mist
];

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

// Small LRU so replaying / skipping back doesn't re-download and re-decode the cover each time
const RGB_CACHE_LIMIT = 120;
const rgbCache = new Map<string, Promise<[number, number, number]>>();

export function extractDominantRgb(
  imageUrl: string,
  seedKey: string
): Promise<[number, number, number]> {
  const fallback = PALETTE_FALLBACKS[hashSeed(seedKey || imageUrl) % PALETTE_FALLBACKS.length];
  if (!imageUrl) return Promise.resolve(fallback);

  const cached = rgbCache.get(imageUrl);
  if (cached) {
    rgbCache.delete(imageUrl);
    rgbCache.set(imageUrl, cached);
    return cached;
  }
  const job = computeDominantRgb(imageUrl, fallback);
  rgbCache.set(imageUrl, job);
  if (rgbCache.size > RGB_CACHE_LIMIT) {
    const oldest = rgbCache.keys().next().value;
    if (oldest !== undefined) rgbCache.delete(oldest);
  }
  return job;
}

function computeDominantRgb(
  imageUrl: string,
  fallback: [number, number, number]
): Promise<[number, number, number]> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    const timer = setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      img.src = ""; // abort the download instead of letting it finish in the background
      rgbCache.delete(imageUrl); // don't cache a timeout as the final answer
      resolve(fallback);
    }, 2500);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement("canvas");
        const size = 28;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(fallback);

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let bestR = fallback[0];
        let bestG = fallback[1];
        let bestB = fallback[2];
        let bestScore = -1;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

          // Favor vibrant mid-bright colors that look electric on Obsidian Glass
          if (lum < 0.16 || lum > 0.92) continue;
          const lumBias = 1 - Math.abs(lum - 0.56) * 1.4;
          const score = sat * 2.1 + lumBias;
          if (score > bestScore) {
            bestScore = score;
            bestR = r;
            bestG = g;
            bestB = b;
          }
        }

        // Lift slightly if too muted
        const boost = (c: number) => Math.min(245, Math.max(48, Math.round(c)));
        resolve([boost(bestR), boost(bestG), boost(bestB)]);
      } catch {
        resolve(fallback);
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      resolve(fallback);
    };

    img.src = imageUrl;
  });
}

type Rgb = [number, number, number];
const HUES = 12;
/** White text stays readable where the light is strongest. */
const LIGHT_LUMINANCE = 0.3;

function asLight([r, g, b]: Rgb): Rgb {
  const linear = (c: number) => (c / 255) ** 2.2;
  const up = 255 / Math.max(1, r, g, b);
  const lum = 0.2126 * linear(r * up) + 0.7152 * linear(g * up) + 0.0722 * linear(b * up);
  const k = up * Math.min(1, (LIGHT_LUMINANCE / lum) ** (1 / 2.2));
  return [Math.round(r * k), Math.round(g * k), Math.round(b * k)];
}

/** The three strongest colours of a picture (RGBA pixels) as light: dark colours count too, only
 *  the hue matters. Fewer hues repeat; a black and white picture gives grey. */
export function lightColours(data: ArrayLike<number>): [Rgb, Rgb, Rgb] {
  const bins = Array.from({ length: HUES }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    if (data[i + 3] < 180 || chroma < 14 || chroma / max < 0.2) continue;
    const hue = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
    const bin = bins[Math.floor((hue / 6) * HUES) % HUES];
    bin.weight += chroma;
    bin.r += r * chroma;
    bin.g += g * chroma;
    bin.b += b * chroma;
  }
  const best = bins.sort((a, b) => b.weight - a.weight).filter((x) => x.weight > bins[0].weight * 0.08 && x.weight > 0);
  if (best.length === 0) best.push({ weight: 1, r: 150, g: 155, b: 170 });
  const at = (i: number) => {
    const x = best[i % best.length];
    return asLight([x.r / x.weight, x.g / x.weight, x.b / x.weight]);
  };
  return [at(0), at(1), at(2)];
}

/** null when the picture cannot be read. */
export async function coverLights(url: string): Promise<[Rgb, Rgb, Rgb] | null> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  try {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 32, 32);
    return lightColours(ctx.getImageData(0, 0, 32, 32).data);
  } catch {
    return null;
  }
}
