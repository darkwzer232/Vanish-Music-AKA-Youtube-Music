import React from "react";
import { cleanParticles, type ParticleKind, type ParticleSettings } from "../../lib/particles";
import { isMobile } from "../../lib/platform";
import { motionMode } from "../../lib/motion";
import type { AppSettings } from "../../types/music";

const KINDS: Array<[ParticleKind, string, string]> = [
  ["off", "Выключены", "Off"],
  ["snow", "Снег", "Snow"],
  ["stars", "Звёзды", "Stars"],
  ["fireflies", "Светлячки", "Fireflies"],
  ["bubbles", "Пузыри", "Bubbles"],
  ["notes", "Ноты", "Notes"],
  ["sparks", "Искры", "Sparks"],
  ["petals", "Лепестки", "Petals"],
  ["hearts", "Сердечки", "Hearts"],
  ["confetti", "Конфетти", "Confetti"],
  ["rain", "Дождь", "Rain"],
];

const Range = ({ label, value, min = 1, max = 100, step = 1, unit = "", onChange }: { label: string; value: number; min?: number; max?: number; step?: number; unit?: string; onChange: (v: number) => void }) => (
  <div className="setting-row">
    <span className="setting-label">{label}</span>
    <span className="custom-range">
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="custom-num">
        {value}
        {unit}
      </span>
    </span>
  </div>
);

/** Particles, the light behind the pages, the cover's shape and the size of everything. */
export const EffectsSettings: React.FC<{
  settings: AppSettings;
  isEn: boolean;
  change: (patch: Partial<AppSettings>) => void;
  Switch: React.FC<{ label: string; value: boolean; onChange: (v: boolean) => void }>;
}> = ({ settings, isEn, change, Switch }) => {
  const say = (ru: string, en: string) => (isEn ? en : ru);
  const p = cleanParticles(settings.particles);
  const set = (patch: Partial<ParticleSettings>) => change({ particles: { ...p, ...patch } });
  const still = motionMode(settings.motion) === "off";
  const own = p.color.startsWith("#");
  const scale = settings.uiScale ?? 100;

  return (
    <>
      <div className="setting-row">
        <div className="setting-text">
          <span className="setting-label">{say("Частицы", "Particles")}</span>
          <span className="setting-desc">
            {still
              ? say("Не видны: движение выключено выше", "Hidden: motion is switched off above")
              : say("Летают по окну. В играх и в свёрнутом окне отдыхают", "Drift across the window. They rest during games and while it is hidden")}
          </span>
        </div>
        <select className="field-select" aria-label={say("Частицы", "Particles")} value={p.kind} onChange={(e) => set({ kind: e.target.value as ParticleKind })}>
          {KINDS.map(([id, ru, en]) => (
            <option key={id} value={id}>
              {say(ru, en)}
            </option>
          ))}
        </select>
      </div>

      {p.kind !== "off" && (
        <div className="fx-options">
          <Range label={say("Количество", "Amount")} value={p.amount} onChange={(amount) => set({ amount })} />
          <Range label={say("Размер", "Size")} value={p.size} onChange={(size) => set({ size })} />
          <Range label={say("Скорость", "Speed")} value={p.speed} onChange={(speed) => set({ speed })} />
          <div className="setting-row">
            <span className="setting-label">{say("Цвет частиц", "Particle colour")}</span>
            <span className="fx-color">
              <select
                className="field-select"
                aria-label={say("Цвет частиц", "Particle colour")}
                value={own ? "own" : p.color}
                onChange={(e) => set({ color: e.target.value === "own" ? "#ffffff" : e.target.value })}
              >
                <option value="accent">{say("Как акцент", "Accent")}</option>
                <option value="text">{say("Как текст", "Text")}</option>
                <option value="rainbow">{say("Радуга", "Rainbow")}</option>
                <option value="own">{say("Свой", "My own")}</option>
              </select>
              {own && <input type="color" aria-label={say("Свой цвет частиц", "My particle colour")} value={p.color} onChange={(e) => set({ color: e.target.value })} />}
            </span>
          </div>
          <div className="setting-row">
            <span className="setting-label">{say("Двигаются под музыку", "Move with the music")}</span>
            <Switch label={say("Двигаются под музыку", "Move with the music")} value={p.react} onChange={(react) => set({ react })} />
          </div>
          <div className="setting-row">
            <span className="setting-label">{say("Поверх окна", "In front of the pages")}</span>
            <Switch label={say("Поверх окна", "In front of the pages")} value={p.front} onChange={(front) => set({ front })} />
          </div>
        </div>
      )}

      <Range label={say("Свет музыки на фоне", "Music light behind")} value={settings.glow ?? 100} min={0} max={200} step={10} unit="%" onChange={(glow) => change({ glow })} />

      <div className="setting-row">
        <span className="setting-label">{say("Обложка в плеере", "Cover in the player")}</span>
        <select className="field-select" aria-label={say("Обложка в плеере", "Cover in the player")} value={settings.coverShape ?? "square"} onChange={(e) => change({ coverShape: e.target.value })}>
          <option value="square">{say("Квадрат", "Square")}</option>
          <option value="round">{say("Круг", "Circle")}</option>
          <option value="vinyl">{say("Пластинка, крутится", "Spinning record")}</option>
        </select>
      </div>

      {!isMobile && (
        <div className="setting-row">
          <span className="setting-label">{say("Размер интерфейса", "Interface size")}</span>
          <select className="field-select" aria-label={say("Размер интерфейса", "Interface size")} value={scale} onChange={(e) => change({ uiScale: Number(e.target.value) })}>
            {[80, 90, 100, 110, 125, 140].map((v) => (
              <option key={v} value={v}>
                {v}%
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  );
};
