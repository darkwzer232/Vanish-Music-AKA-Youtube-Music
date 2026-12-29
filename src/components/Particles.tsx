import { useEffect, useMemo, useRef } from "react";
import { isMobile } from "../lib/platform";
import { motionMode } from "../lib/motion";
import { cleanParticles, RAINBOW, sprite, Swarm } from "../lib/particles";
import { onPulse } from "../lib/pulse";
import { useAppStore } from "../store/useAppStore";
import { useProgressStore } from "../store/useProgressStore";

/**
 * Snow, stars, notes… drawn by a timer of its own, so that they also move while the music is
 * paused. Nothing runs when the window is hidden, a game is in front, karaoke covers the app, or
 * motion is off.
 *
 * "back" lies under the pages, "front" over everything. Glass must blur again whatever moves
 * under it, on every frame: with that theme the particles always go in front.
 */
export function Particles({ place, covered = false }: { place: "back" | "front"; covered?: boolean }) {
  const raw = useAppStore((s) => s.settings.particles);
  const s = useMemo(() => cleanParticles(raw), [raw]);
  const glass = useAppStore((st) => st.settings.theme === "liquid-glass" || (st.settings.theme === "custom" && st.settings.customTheme?.base === "liquid-glass"));
  const awake = useAppStore((st) => !st.gaming && !st.karaokeOpen && motionMode(st.settings.motion) !== "off");
  const calm = useAppStore((st) => motionMode(st.settings.motion) === "calm");
  const mine = (s.front || glass ? "front" : "back") === place;
  if (s.kind === "off" || !awake || !mine || covered) return null;
  return <Field place={place} settings={s} calm={calm} />;
}

function Field({ place, settings, calm }: { place: string; settings: ReturnType<typeof cleanParticles>; calm: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const swarm = useRef<Swarm | null>(null);
  swarm.current ??= new Swarm(settings);
  useEffect(() => swarm.current?.configure(settings), [settings]);

  // The pictures are made again only for another kind or colour.
  const accent = useAppStore((s) => (settings.color === "accent" ? s.playback.accentRgb?.join(",") : ""));
  const theme = useAppStore((s) => (settings.color === "text" ? `${s.settings.theme} ${s.settings.customTheme?.text ?? ""}` : ""));
  const sprites = useRef<HTMLCanvasElement[]>([]);
  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    const colors =
      settings.color === "rainbow"
        ? RAINBOW
        : settings.color === "accent"
          ? [`rgb(${accent || "255,138,76"})`]
          : settings.color === "text"
            ? [css.getPropertyValue("--text-primary").trim() || "#fff"]
            : [settings.color];
    sprites.current = colors.map((c) => sprite(settings.kind, c));
  }, [settings.kind, settings.color, accent, theme]);

  const react = settings.react && !calm;
  useEffect(() => {
    const el = ref.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    let timer = 0;
    let last = performance.now();
    let energy = 0;
    let bass = 0;
    const scale = Math.min(isMobile ? 1.5 : 1, window.devicePixelRatio || 1);
    const size = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      el.width = Math.round(width * scale);
      el.height = Math.round(height * scale);
      swarm.current?.resize(width, height);
    });
    size.observe(el);
    const off = react
      ? onPulse((p) => {
          energy = p.energy;
          bass = p.bass;
        })
      : undefined;
    const frame = () => {
      timer = 0;
      if (document.hidden) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000) * (calm ? 0.5 : 1);
      last = now;
      swarm.current?.step(dt, energy, bass);
      ctx.clearRect(0, 0, el.width, el.height);
      swarm.current?.draw(ctx, sprites.current, scale);
      const busy = document.hasFocus() && !calm;
      timer = window.setTimeout(frame, busy ? (useProgressStore.getState().isPlaying ? 33 : 42) : 66);
    };
    const wake = () => {
      if (timer || document.hidden) return;
      last = performance.now();
      timer = window.setTimeout(frame, 0);
    };
    wake();
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      size.disconnect();
      off?.();
    };
  }, [react, calm]);

  return <canvas ref={ref} className={`particles ${place}`} aria-hidden="true" />;
}
