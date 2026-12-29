import { useAppStore } from "../store/useAppStore";

/** A list that did not load: what happened and a way to try again. */
export function LoadFailed({ error, onRetry }: { error: string; onRetry: () => void }) {
  const isEn = useAppStore((s) => s.settings.language === "en");
  return (
    <div className="load-failed" role="alert">
      <div className="load-failed-title">{isEn ? "Could not load" : "Не удалось загрузить"}</div>
      <div className="load-failed-text">{error}</div>
      <button className="btn-primary" onClick={onRetry}>
        {isEn ? "Try again" : "Повторить"}
      </button>
    </div>
  );
}
