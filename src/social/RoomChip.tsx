import { Radio } from "lucide-react";
import { useSocial } from "./social";
import "../styles/social.css";
import { say } from "../i18n/say";

/** "Ведёт: Лиза" next to the track while in a listen-together room, on every screen. */
export function RoomChip() {
  const room = useSocial((s) => s.room);
  if (!room) return null;
  const who = `${room.host ? say("Ведёте вы", "You host") : say("Ведёт", "Host")}: ${room.hostName || "…"}`;
  const note = room.host ? "" : !room.hostOnline ? say(" · не в сети", " · offline") : room.held ? say(" · у вас пауза", " · you are paused") : "";
  return (
    <span className="room-chip" title={`${say("Комната", "Room")} ${room.code}`}>
      <Radio size={11} aria-hidden />
      <span>
        {who}
        {note}
      </span>
    </span>
  );
}
