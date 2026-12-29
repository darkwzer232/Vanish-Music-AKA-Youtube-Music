// Particles over or under the app: snow, stars, bubbles, notes and so on. This file is the
// movement and the picture; components/Particles.tsx runs it. No React, no app state.

export const PARTICLE_KINDS = ["off", "snow", "stars", "fireflies", "bubbles", "notes", "sparks", "petals", "hearts", "confetti", "rain"] as const;
export type ParticleKind = (typeof PARTICLE_KINDS)[number];

export interface ParticleSettings {
  kind: ParticleKind;
  /** 1..100 each; 50 is the middle for size and speed. */
  amount: number;
  size: number;
  speed: number;
  /** "accent", "text", "rainbow" or a #rrggbb colour. */
  color: string;
  /** Faster and larger with the music. */
  react: boolean;
  /** In front of the pages instead of behind them. */
  front: boolean;
}

export const DEFAULT_PARTICLES: ParticleSettings = { kind: "off", amount: 50, size: 50, speed: 50, color: "accent", react: true, front: false };

/** Stored or synced settings may be older, newer or damaged. */
export function cleanParticles(raw: unknown): ParticleSettings {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof ParticleSettings, unknown>>;
  const d = DEFAULT_PARTICLES;
  const num = (n: unknown, or: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(100, Math.max(1, Math.round(n))) : or);
  return {
    kind: PARTICLE_KINDS.includes(v.kind as ParticleKind) ? (v.kind as ParticleKind) : d.kind,
    amount: num(v.amount, d.amount),
    size: num(v.size, d.size),
    speed: num(v.speed, d.speed),
    color: typeof v.color === "string" && /^(accent|text|rainbow|#[0-9a-f]{6})$/i.test(v.color) ? v.color : d.color,
    react: typeof v.react === "boolean" ? v.react : d.react,
    front: typeof v.front === "boolean" ? v.front : d.front,
  };
}

interface Habit {
  /** px per second, slowest and fastest; below zero is upwards. */
  vy: [number, number];
  /** How far it swings sideways, px. */
  sway: number;
  /** Radius, px. */
  size: [number, number];
  alpha: [number, number];
  /** Turns, radians per second. */
  spin?: number;
  /** Share of the light that comes and goes. */
  twinkle?: number;
  /** Fades on the way up, like a spark. */
  dies?: boolean;
  /** How many, compared with snow. */
  crowd?: number;
}

const HABITS: Record<Exclude<ParticleKind, "off">, Habit> = {
  snow: { vy: [16, 48], sway: 18, size: [1.4, 4], alpha: [0.35, 0.9] },
  stars: { vy: [-3, 3], sway: 4, size: [2.2, 7], alpha: [0.55, 1], twinkle: 0.7 },
  fireflies: { vy: [-9, 9], sway: 46, size: [8, 18], alpha: [0.7, 1], twinkle: 0.85, crowd: 0.45 },
  bubbles: { vy: [-46, -14], sway: 14, size: [5, 20], alpha: [0.2, 0.6], crowd: 0.45 },
  notes: { vy: [-34, -14], sway: 22, size: [8, 14], alpha: [0.35, 0.85], spin: 0.35, crowd: 0.4 },
  sparks: { vy: [-190, -60], sway: 16, size: [1.2, 3.2], alpha: [0.6, 1], dies: true },
  petals: { vy: [18, 44], sway: 42, size: [5, 10], alpha: [0.45, 0.9], spin: 0.9, crowd: 0.5 },
  hearts: { vy: [-40, -16], sway: 20, size: [6, 13], alpha: [0.35, 0.85], spin: 0.25, crowd: 0.4 },
  confetti: { vy: [40, 96], sway: 26, size: [3, 6], alpha: [0.7, 1], spin: 3 },
  rain: { vy: [460, 820], sway: 0, size: [7, 15], alpha: [0.18, 0.5] },
};

export const RAINBOW = ["#ff6b6b", "#ffb454", "#ffe066", "#5ee08a", "#5cc8ff", "#b18cff"];

/** 50 is 1; the ends are a third and three times. */
const around = (v: number) => Math.pow(3, (v - 50) / 50);

/** How many fit a window of this size. */
export function crowd(kind: ParticleKind, amount: number, w: number, h: number): number {
  if (kind === "off" || w < 2 || h < 2) return 0;
  const full = Math.min(260, Math.max(30, (w * h) / 5200));
  return Math.max(1, Math.round((full * amount * (HABITS[kind].crowd ?? 1)) / 100));
}

export interface Mote {
  x: number;
  y: number;
  /** Own place between the slowest and the fastest, the smallest and the largest: 0..1. */
  deep: number;
  phase: number;
  shade: number;
}

export class Swarm {
  motes: Mote[] = [];
  private w = 0;
  private h = 0;
  private time = 0;
  private turn = 0;
  private lift = 0;
  constructor(
    private s: ParticleSettings,
    private random: () => number = Math.random,
  ) {}

  resize(w: number, h: number) {
    // The picture stretches with the window instead of leaving an empty side.
    if (this.w > 0 && this.h > 0 && w > 0 && h > 0) for (const m of this.motes) (m.x *= w / this.w), (m.y *= h / this.h);
    this.w = w;
    this.h = h;
    this.fill();
  }

  configure(s: ParticleSettings) {
    if (s.kind !== this.s.kind) this.motes = [];
    this.s = s;
    this.fill();
  }

  private fill() {
    const want = crowd(this.s.kind, this.s.amount, this.w, this.h);
    if (this.motes.length > want) this.motes.length = want;
    while (this.motes.length < want)
      this.motes.push({
        x: this.random() * this.w,
        y: this.random() * this.h,
        deep: this.random(),
        phase: this.random() * Math.PI * 2,
        shade: Math.floor(this.random() * RAINBOW.length),
      });
  }

  /** `energy` and `bass` are 0..1; zero when it does not follow the music. */
  step(dt: number, energy: number, bass: number) {
    if (this.s.kind === "off") return;
    const habit = HABITS[this.s.kind];
    const pace = around(this.s.speed) * (1 + energy * 1.6);
    this.time += dt * pace;
    this.turn += dt * pace;
    this.lift += (bass - this.lift) * Math.min(1, dt * 10);
    const edge = 24 * around(this.s.size);
    for (const m of this.motes) {
      m.y += (habit.vy[0] + (habit.vy[1] - habit.vy[0]) * m.deep) * pace * dt;
      if (this.s.kind === "rain") m.x += 40 * pace * dt;
      if (m.y > this.h + edge) (m.y = -edge), (m.x = this.random() * this.w);
      else if (m.y < -edge) (m.y = this.h + edge), (m.x = this.random() * this.w);
      if (m.x > this.w + edge) m.x = -edge;
    }
  }

  draw(ctx: CanvasRenderingContext2D, sprites: CanvasImageSource[], scale: number) {
    if (this.s.kind === "off" || !sprites.length) return;
    const habit = HABITS[this.s.kind];
    const big = around(this.s.size) * (1 + this.lift * 0.55);
    for (const m of this.motes) {
      const wave = Math.sin(this.time * (0.5 + m.deep * 0.6) + m.phase);
      const r = (habit.size[0] + (habit.size[1] - habit.size[0]) * m.deep) * big;
      let alpha = habit.alpha[0] + (habit.alpha[1] - habit.alpha[0]) * m.deep;
      if (habit.twinkle) alpha *= 1 - habit.twinkle * (0.5 + 0.5 * Math.sin(this.time * (0.9 + m.deep) + m.phase * 3)) * (1 - this.lift * 0.6);
      if (habit.dies) alpha *= Math.min(1, Math.max(0, (m.y / this.h) * 1.25));
      if (alpha < 0.02) continue;
      const a = this.s.kind === "rain" ? -0.06 : habit.spin ? (this.s.kind === "petals" || this.s.kind === "confetti" ? m.phase + this.turn * habit.spin * (m.deep - 0.5) * 2 : wave * habit.spin) : 0;
      const cos = Math.cos(a) * scale;
      const sin = Math.sin(a) * scale;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.setTransform(cos, sin, -sin, cos, (m.x + wave * habit.sway) * scale, m.y * scale);
      ctx.drawImage(sprites[m.shade % sprites.length], -r, -r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}

const SPRITE = 64;

/** One picture of a particle: drawn once, then stamped many times a frame. */
export function sprite(kind: ParticleKind, color: string): HTMLCanvasElement {
  const el = document.createElement("canvas");
  el.width = el.height = SPRITE;
  const c = el.getContext("2d");
  if (!c) return el;
  c.translate(SPRITE / 2, SPRITE / 2);
  c.scale(SPRITE / 2, SPRITE / 2); // from here the picture is -1..1
  c.fillStyle = c.strokeStyle = color;
  const disc = (x: number, y: number, r: number) => (c.beginPath(), c.arc(x, y, r, 0, Math.PI * 2), c.fill());
  const glow = (core: number) => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, color);
    g.addColorStop(core, color);
    g.addColorStop(1, "transparent");
    c.fillStyle = g;
    disc(0, 0, 1);
  };
  switch (kind) {
    case "snow":
      glow(0.45);
      break;
    case "fireflies":
      c.globalAlpha = 0.55;
      glow(0.05);
      c.globalAlpha = 1;
      c.fillStyle = color;
      disc(0, 0, 0.22);
      break;
    case "sparks":
      glow(0.3);
      break;
    case "stars":
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 ? 0.2 : 1;
        c.lineTo(Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r);
      }
      c.fill();
      break;
    case "bubbles":
      c.globalAlpha = 0.14;
      disc(0, 0, 0.92);
      c.globalAlpha = 1;
      c.lineWidth = 0.08;
      c.beginPath();
      c.arc(0, 0, 0.9, 0, Math.PI * 2);
      c.stroke();
      c.lineWidth = 0.12;
      c.lineCap = "round";
      c.beginPath();
      c.arc(0, 0, 0.62, Math.PI * 1.1, Math.PI * 1.45);
      c.stroke();
      break;
    case "notes":
      c.save();
      c.rotate(-0.35);
      c.beginPath();
      c.ellipse(-0.42, 0.5, 0.36, 0.26, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
      c.lineWidth = 0.13;
      c.beginPath();
      c.moveTo(0.1, 0.5);
      c.lineTo(0.1, -0.85);
      c.quadraticCurveTo(0.2, -0.45, 0.62, -0.2);
      c.stroke();
      break;
    case "petals":
      c.beginPath();
      c.moveTo(0, -0.95);
      c.bezierCurveTo(0.85, -0.5, 0.6, 0.6, 0, 0.95);
      c.bezierCurveTo(-0.6, 0.6, -0.85, -0.5, 0, -0.95);
      c.fill();
      break;
    case "hearts":
      c.beginPath();
      c.moveTo(0, 0.85);
      c.bezierCurveTo(-1.35, -0.1, -0.75, -1.05, 0, -0.4);
      c.bezierCurveTo(0.75, -1.05, 1.35, -0.1, 0, 0.85);
      c.fill();
      break;
    case "confetti":
      c.fillRect(-0.9, -0.45, 1.8, 0.9);
      break;
    case "rain":
      c.lineWidth = 0.1;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(0, -0.9);
      c.lineTo(0, 0.9);
      c.stroke();
      break;
  }
  return el;
}
