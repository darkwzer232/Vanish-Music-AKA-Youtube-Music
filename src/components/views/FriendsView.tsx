import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Ban,
  Check,
  Copy,
  Headphones,
  LogOut,
  Music2,
  Radio,
  Send,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { isMobile } from "../../lib/platform";
import { useBackLayer } from "../../mobile/backStack";
import { useAppStore } from "../../store/useAppStore";
import { isOnline, safeTrack, useFriendLists, useSocial, type Message, type Profile } from "../../social/social";
import { Artwork } from "../Artwork";
import "../../styles/social.css";
import { say } from "../../i18n/say";

const displayName = (p: Profile | null | undefined) => p?.name || (p?.friend_code ? `${say("Друг", "Friend")} ${p.friend_code.slice(0, 4)}` : say("Без имени", "No name"));

function useAsync() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

function Avatar({ p, size = 40 }: { p: Profile; size?: number }) {
  const letter = displayName(p).slice(0, 1).toUpperCase();
  return (
    <span className="soc-avatar" style={{ width: size, height: size }} aria-hidden>
      {letter}
      {isOnline(p) && <span className="soc-online" />}
    </span>
  );
}

export function FriendsView() {
  const status = useSocial((s) => s.status);
  const error = useSocial((s) => s.error);
  const openChat = useSocial((s) => s.openChat);
  const setOpenChat = useSocial((s) => s.setOpenChat);
  const start = useSocial((s) => s.start);

  useEffect(() => {
    void start();
  }, [start]);

  // The chat left open is read again once the user is back at it.
  useEffect(() => {
    const st = useSocial.getState();
    if (st.openChat) st.setOpenChat(st.openChat);
  }, []);

  // On a phone the chat covers the list; Back returns to it.
  useBackLayer(isMobile && !!openChat, () => setOpenChat(null));

  if (status !== "ready") {
    return (
      <div className="soc-page">
        <header className="soc-head">
          <h1 className="soc-title">{say("Друзья", "Friends")}</h1>
        </header>
        <SetupState status={status} error={error} />
      </div>
    );
  }

  return (
    <div className={`soc-page soc-ready ${openChat ? "chat-open" : ""}`}>
      <div className="soc-side">
        <header className="soc-head">
          <h1 className="soc-title">{say("Друзья", "Friends")}</h1>
          <MyCode />
        </header>
        <RoomPanel />
        <AddFriend />
        <FriendList />
      </div>
      <div className="soc-main">{openChat ? <Chat key={openChat} friendId={openChat} /> : <ChatPlaceholder />}</div>
    </div>
  );
}

function SetupState({ status, error }: { status: string; error: string | null }) {
  const setTab = useAppStore((s) => s.setTab);
  if (status === "loading") {
    return (
      <div className="soc-skeleton" aria-busy>
        {[0, 1, 2].map((i) => (
          <div key={i} className="soc-skel-row" />
        ))}
      </div>
    );
  }
  const text =
    status === "off"
      ? say("Друзья, чат и совместное прослушивание работают в приложении Vanish Sound для Windows и Android.", "Friends, chat and listening together work in the Vanish Sound app for Windows, Linux and Android.")
      : status === "signed-out"
        ? say("Войдите в синхронизацию через GitHub: тот же вход открывает друзей, чат и комнаты для совместного прослушивания.", "Sign in to sync with GitHub: the same sign-in opens friends, chat and rooms to listen together.")
        : error || say("Не удалось подключиться", "Could not connect");
  return (
    <div className="soc-empty">
      <Users size={32} strokeWidth={1.6} />
      <p>{text}</p>
      {status === "signed-out" && (
        <button className="soc-btn primary" onClick={() => setTab("settings")}>
          {say("Открыть настройки синхронизации", "Open the sync settings")}
        </button>
      )}
      {(status === "error" || status === "no-schema") && (
        <button className="soc-btn" onClick={() => void useSocial.getState().start()}>
          {say("Повторить", "Try again")}
        </button>
      )}
    </div>
  );
}

function MyCode() {
  const me = useSocial((s) => s.me);
  const setName = useSocial((s) => s.setName);
  const [name, setDraft] = useState(me?.name ?? "");
  const [copied, setCopied] = useState(false);
  const { run, error } = useAsync();
  useEffect(() => setDraft(me?.name ?? ""), [me?.name]);
  if (!me) return null;
  const copy = async () => {
    await navigator.clipboard.writeText(me.friend_code).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="soc-me">
      <input
        className="soc-input soc-name"
        placeholder={say("Ваше имя для друзей", "Your name for friends")}
        maxLength={40}
        value={name}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => name.trim() !== me.name && void run(() => setName(name))}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        aria-label={say("Ваше имя", "Your name")}
      />
      <button className="soc-code" onClick={() => void copy()} title={say("Скопировать код", "Copy the code")}>
        <span className="soc-code-label">{say("Мой код", "My code")}</span>
        <span className="soc-mono">{me.friend_code}</span>
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
      {error && <p className="soc-error">{error}</p>}
    </div>
  );
}

function RoomPanel() {
  const room = useSocial((s) => s.room);
  const { createRoom, joinRoom, leaveRoom } = useSocial.getState();
  const [code, setCode] = useState("");
  const { busy, error, run } = useAsync();

  if (room) {
    return (
      <section className="soc-room live" aria-label={say("Комната", "Room")}>
        <div className="soc-room-top">
          <Radio size={16} />
          <span className="soc-room-title">{`${room.host ? say("Ведёте вы", "You host") : say("Ведёт", "Host")}: ${room.hostName || say("подключение…", "connecting…")}`}</span>
          <span className="soc-mono soc-room-code">{room.code}</span>
        </div>
        <p className="soc-room-members">
          {room.members.length ? `${say("Слушают", "Listening")}: ${room.members.map((m) => (m.host ? `${m.name} (${say("ведущий", "host")})` : m.held ? `${m.name} (${say("на паузе", "paused")})` : m.name)).join(", ")}` : say("Подключение…", "Connecting…")}
        </p>
        <p className="soc-hint">
          {room.host
            ? say("Все слышат ваш трек и позицию. Пригласите друга из чата или продиктуйте код.", "Everyone hears your song at your place in it. Invite a friend from the chat or tell them the code.")
            : !room.hostOnline
              ? say("Ведущий сейчас не в сети.", "The host is offline now.")
              : room.held
                ? say("У вас пауза. Нажмите «Играть», чтобы вернуться к ведущему.", "You are on pause. Press Play to rejoin the host.")
                : say("Трек, пауза и перемотка идут от ведущего.", "The song, pauses and seeking come from the host.")}
        </p>
        <button className="soc-btn" onClick={() => void leaveRoom()}>
          <LogOut size={14} /> {say("Выйти из комнаты", "Leave the room")}
        </button>
      </section>
    );
  }
  return (
    <section className="soc-room" aria-label={say("Слушать вместе", "Listen together")}>
      <div className="soc-room-top">
        <Headphones size={16} />
        <span className="soc-room-title">{say("Слушать вместе", "Listen together")}</span>
      </div>
      <div className="soc-row">
        <button className="soc-btn primary" disabled={busy} onClick={() => void run(createRoom)}>
          {say("Создать комнату", "Create a room")}
        </button>
      </div>
      <form
        className="soc-row"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => joinRoom(code)).then((ok) => ok && setCode(""));
        }}
      >
        <input
          className="soc-input soc-mono"
          placeholder={say("Код комнаты", "Room code")}
          value={code}
          maxLength={14}
          onChange={(e) => setCode(e.target.value)}
          aria-label={say("Код комнаты", "Room code")}
        />
        <button className="soc-btn" disabled={busy || !code.trim()} type="submit">
          {say("Войти", "Join")}
        </button>
      </form>
      {error && <p className="soc-error">{error}</p>}
    </section>
  );
}

function AddFriend() {
  const addFriend = useSocial((s) => s.addFriend);
  const [code, setCode] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAsync();
  return (
    <form
      className="soc-add"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => addFriend(code)).then((ok) => {
          if (ok) {
            setCode("");
            setDone(true);
            setTimeout(() => setDone(false), 2500);
          }
        });
      }}
    >
      <div className="soc-row">
        <input
          className="soc-input soc-mono"
          placeholder={say("Код друга", "Friend's code")}
          value={code}
          maxLength={8}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          aria-label={say("Код друга", "Friend's code")}
        />
        <button className="soc-btn" disabled={busy || code.trim().length < 8} type="submit">
          <UserPlus size={14} /> {say("Добавить", "Add")}
        </button>
      </div>
      {error && <p className="soc-error">{error}</p>}
      {done && <p className="soc-ok">{say("Заявка отправлена", "Request sent")}</p>}
    </form>
  );
}

function FriendList() {
  const { friends, incoming, outgoing } = useFriendLists();
  const unread = useSocial((s) => s.unread);
  const openChat = useSocial((s) => s.openChat);
  const { setOpenChat, accept, removeFriend, blockUser, joinRoom } = useSocial.getState();
  const { busy, error, run } = useAsync();
  const sorted = useMemo(
    () => [...friends].sort((a, b) => Number(isOnline(b)) - Number(isOnline(a)) || displayName(a).localeCompare(displayName(b))),
    [friends],
  );

  return (
    <div className="soc-lists">
      {error && <p className="soc-error">{error}</p>}
      {incoming.length > 0 && (
        <section>
          <h2 className="soc-label">{say("Заявки", "Requests")}</h2>
          {incoming.map((p) => (
            <div key={p.id} className="soc-friend">
              <Avatar p={p} />
              <span className="soc-friend-text">
                <span className="soc-friend-name">{displayName(p)}</span>
                <span className="soc-friend-sub">{say("хочет добавить вас", "wants to add you")}</span>
              </span>
              <button className="soc-icon-btn accent" disabled={busy} onClick={() => void run(() => accept(p.id))} aria-label={say("Принять", "Accept")}>
                <Check size={16} />
              </button>
              <button className="soc-icon-btn" disabled={busy} onClick={() => void run(() => removeFriend(p.id))} aria-label={say("Отклонить", "Decline")} title={say("Отклонить", "Decline")}>
                <X size={16} />
              </button>
              <button
                className="soc-icon-btn"
                disabled={busy} onClick={() => void run(() => blockUser(p.id))}
                aria-label={say("Заблокировать", "Block")}
                title={say("Заблокировать: заявок от этого человека больше не будет", "Block: no more requests from this person")}
              >
                <Ban size={16} />
              </button>
            </div>
          ))}
        </section>
      )}

      <section>
        <h2 className="soc-label">{say("Друзья", "Friends")}</h2>
        {sorted.length === 0 && (
          <p className="soc-hint soc-pad">{say("Дайте другу свой код выше или введите его код: после подтверждения появится чат.", "Give a friend your code above or enter theirs: the chat appears once accepted.")}</p>
        )}
        {sorted.map((p) => {
          const np = p.now_playing;
          const online = isOnline(p);
          return (
            <div key={p.id} className={`soc-friend clickable ${openChat === p.id ? "active" : ""}`}>
              <button className="soc-friend-open" onClick={() => setOpenChat(p.id)}>
                <Avatar p={p} />
                <span className="soc-friend-text">
                  <span className="soc-friend-name">{displayName(p)}</span>
                  <span className="soc-friend-sub">
                    {online && np ? (
                      <>
                        <Music2 size={12} /> {np.title} — {np.artist}
                      </>
                    ) : online ? (
                      say("в сети", "online")
                    ) : (
                      say("не в сети", "offline")
                    )}
                  </span>
                </span>
                {unread[p.id] ? <span className="soc-badge">{unread[p.id]}</span> : null}
              </button>
              {online && np?.room && (
                <button className="soc-btn small" disabled={busy} onClick={() => void run(() => joinRoom(np.room!))} title={say("Слушать вместе", "Listen together")}>
                  <Headphones size={14} /> {say("К нему", "Join")}
                </button>
              )}
            </div>
          );
        })}
      </section>

      {outgoing.length > 0 && (
        <section>
          <h2 className="soc-label">{say("Ждут ответа", "Waiting for an answer")}</h2>
          {outgoing.map((p) => (
            <div key={p.id} className="soc-friend">
              <Avatar p={p} />
              <span className="soc-friend-text">
                <span className="soc-friend-name">{displayName(p)}</span>
                <span className="soc-friend-sub">{say("заявка отправлена", "request sent")}</span>
              </span>
              <button className="soc-icon-btn" disabled={busy} onClick={() => void run(() => removeFriend(p.id))} aria-label={say("Отменить заявку", "Cancel the request")}>
                <X size={16} />
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function ChatPlaceholder() {
  return (
    <div className="soc-empty soc-chat-empty">
      <Send size={28} strokeWidth={1.6} />
      <p>{say("Выберите друга, чтобы написать ему, поделиться треком или позвать слушать вместе.", "Choose a friend to write to, share a song with or invite to listen together.")}</p>
    </div>
  );
}

function Chat({ friendId }: { friendId: string }) {
  const friend = useSocial((s) => s.profiles[friendId]);
  const myId = useSocial((s) => s.me?.id);
  const all = useSocial((s) => s.messages);
  const room = useSocial((s) => s.room);
  const { send, setOpenChat, removeFriend, blockUser, joinRoom } = useSocial.getState();
  const track = useAppStore((s) => s.playback.track);
  const [text, setText] = useState("");
  const [armed, setArmed] = useState(false);
  const { busy, error, run } = useAsync();
  const listRef = useRef<HTMLDivElement>(null);

  const messages = useMemo(
    () => all.filter((m) => (m.sender === friendId && m.recipient === myId) || (m.sender === myId && m.recipient === friendId)),
    [all, friendId, myId],
  );

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, friendId]);

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    // Cleared at once: the next message may be typed while this one is on its way.
    setText("");
    void run(() => send(friendId, body)).then((ok) => ok || setText((now) => now || body));
  };

  return (
    <section className="soc-chat" aria-label={`${say("Чат с", "Chat with")} ${displayName(friend)}`}>
      <header className="soc-chat-head">
        {isMobile && (
          <button className="soc-icon-btn" onClick={() => setOpenChat(null)} aria-label={say("Назад", "Back")}>
            <ArrowLeft size={18} />
          </button>
        )}
        {friend && <Avatar p={friend} size={32} />}
        <span className="soc-chat-name">{displayName(friend)}</span>
        {/* Two taps: the first arms it, so a stray tap does not drop a friend. */}
        <button
          className={armed ? "soc-btn small danger" : "soc-icon-btn"}
          onClick={() => {
            if (!armed) {
              setArmed(true);
              setTimeout(() => setArmed(false), 3000);
              return;
            }
            void run(() => removeFriend(friendId)).then((ok) => ok && setOpenChat(null));
          }}
          aria-label={say("Удалить из друзей", "Remove from friends")}
          title={say("Удалить из друзей", "Remove from friends")}
        >
          <UserMinus size={16} />
          {armed && say("Удалить?", "Remove?")}
        </button>
        {armed && (
          <button
            className="soc-btn small danger"
            onClick={() => {
              void run(() => blockUser(friendId)).then((ok) => ok && setOpenChat(null));
            }}
            title={say("Удалить из друзей и не принимать заявки", "Remove and refuse further requests")}
          >
            <Ban size={16} /> {say("Заблокировать", "Block")}
          </button>
        )}
      </header>

      <div className="soc-messages" ref={listRef}>
        {messages.length === 0 && <p className="soc-hint soc-pad">{say("Сообщений пока нет.", "No messages yet.")}</p>}
        {messages.map((m, i) => (
          <Bubble key={m.id} m={m} mine={m.sender === myId} prev={messages[i - 1]} onJoin={(c) => void run(() => joinRoom(c))} />
        ))}
      </div>

      <div className="soc-compose">
        <div className="soc-row soc-actions">
          <button
            className="soc-btn small"
            disabled={!track || busy}
            onClick={() => track && void run(() => send(friendId, "", { track }))}
          >
            <Music2 size={14} /> {say("Поделиться треком", "Share the song")}
          </button>
          <button
            className="soc-btn small"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const code = room?.host ? room.code : await useSocial.getState().createRoom();
                await send(friendId, say("Пойдём слушать вместе", "Let's listen together"), { room: code });
              })
            }
          >
            <Headphones size={14} /> {say("Позвать слушать", "Invite to listen")}
          </button>
        </div>
        <form
          className="soc-row"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            className="soc-input"
            placeholder={say("Сообщение", "Message")}
            value={text}
            maxLength={2000}
            onChange={(e) => setText(e.target.value)}
            aria-label={say("Сообщение", "Message")}
          />
          <button className="soc-icon-btn accent" type="submit" disabled={busy || !text.trim()} aria-label={say("Отправить", "Send")}>
            <Send size={16} />
          </button>
        </form>
        {error && <p className="soc-error">{error}</p>}
      </div>
    </section>
  );
}

function Bubble({ m, mine, prev, onJoin }: { m: Message; mine: boolean; prev?: Message; onJoin: (code: string) => void }) {
  const playTrack = useAppStore((s) => s.playTrack);
  const track = safeTrack(m.track);
  const time = new Date(m.created_at);
  const showTime = !prev || time.getTime() - new Date(prev.created_at).getTime() > 10 * 60_000;
  return (
    <>
      {showTime && (
        <div className="soc-time">
          {time.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
        </div>
      )}
      <div className={`soc-bubble ${mine ? "mine" : ""}`}>
        {m.body && <p>{m.body}</p>}
        {track && (
          <button className="soc-track" onClick={() => void playTrack(track, [track])}>
            <Artwork src={track.thumbnail} className="soc-track-art" iconSize={16} />
            <span className="soc-track-text">
              <span className="soc-track-title">{track.title}</span>
              <span className="soc-track-artist">{track.artist}</span>
            </span>
          </button>
        )}
        {m.room && !mine && (
          <button className="soc-btn small primary" onClick={() => onJoin(m.room!)}>
            <Headphones size={14} /> {say("Присоединиться", "Join")}
          </button>
        )}
        {m.room && mine && <span className="soc-hint soc-mono">{say("комната", "room")} {m.room}</span>}
      </div>
    </>
  );
}
