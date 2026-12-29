import { Check, Download, MessageCircle, UserPlus, X } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { useAlerts, type Alert } from "./alerts";
import { runAction } from "./actions";
import { say } from "../i18n/say";

const ICON = { message: MessageCircle, info: UserPlus, request: UserPlus, update: Download };

/** Cards at the top of the screen: messages, friend requests, updates. */
export function Alerts() {
  const alerts = useAlerts((s) => s.alerts);
  if (!alerts.length) return null;
  return (
    <div className="alerts" role="status" aria-live="polite">
      {alerts.map((a) => (
        <AlertCard key={a.id} a={a} />
      ))}
    </div>
  );
}

function AlertCard({ a }: { a: Alert }) {
  const progress = useAppStore((s) => s.updateProgress);
  const Icon = ICON[a.kind];
  const close = () => useAlerts.getState().close(a.id);
  const text = (
    <>
      <span className="alert-title">{a.title}</span>
      <span className="alert-body">{a.kind === "update" && progress !== null ? `${say("Скачивается", "Downloading")}: ${Math.round(progress * 100)}%` : a.body}</span>
    </>
  );
  return (
    <div className="alert">
      <Icon size={18} aria-hidden className="alert-icon" />
      {a.kind === "update" ? (
        <div className="alert-text">{text}</div>
      ) : (
        <button className="alert-text" onClick={() => void runAction("open", a.who)}>
          {text}
        </button>
      )}
      {a.kind === "request" && (
        <div className="alert-actions">
          <button className="soc-btn primary" onClick={() => void runAction("accept", a.who)}>
            <Check size={14} /> {say("Принять", "Accept")}
          </button>
          <button className="soc-btn" onClick={() => void runAction("decline", a.who)}>
            {say("Отклонить", "Decline")}
          </button>
        </div>
      )}
      {a.kind === "update" && (
        <button className="soc-btn primary" disabled={progress !== null} onClick={() => void useAppStore.getState().installUpdate()}>
          {say("Обновить", "Update")}
        </button>
      )}
      <button className="alert-close" aria-label={say("Закрыть", "Close")} onClick={close}>
        <X size={16} />
      </button>
    </div>
  );
}
