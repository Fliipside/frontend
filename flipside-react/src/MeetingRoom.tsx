import {
  useEffect,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ConnectionState,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  type Participant,
} from "livekit-client";
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Volume2,
  VolumeX,
  Send,
  Users,
  MessageSquare,
  Link2,
  Copy,
  X,
} from "lucide-react";
import { Avatar } from "./ui";
import "./meeting.css";

export const CONNECT_FAILED =
  "통화 서버에 연결할 수 없어요. 잠시 후 다시 시도하거나 다른 네트워크에서 시도해주세요.";
// The join page lives at #join; the code travels separately, so the link alone lets nobody in.
export const joinLink = () => `${location.origin}${location.pathname}#join`;

// Connects with a pass from the server, then turns on mic and camera one by one, so a missing camera
// still lets the user talk. Rejects when the call server cannot be reached.
export async function enterRoom(url: string, token: string) {
  const room = new Room({ adaptiveStream: true, dynacast: true });
  await room.connect(url, token);
  const denied: string[] = [];
  await room.localParticipant.setMicrophoneEnabled(true).catch(() => denied.push("마이크"));
  await room.localParticipant.setCameraEnabled(true).catch(() => denied.push("카메라"));
  const notice = denied.length
    ? `${denied.join("와 ")}를 사용할 수 없어요. 브라우저 권한을 확인해주세요.`
    : "";
  return { room, notice };
}

type Message = { name: string; time: string; text: string; system?: boolean };
const now = () => new Date().toTimeString().slice(0, 5);
const encoder = new TextEncoder(),
  decoder = new TextDecoder();
// Any of these changes who is shown, what they show, or the connection state.
const redraw = [
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.TrackSubscribed,
  RoomEvent.TrackUnsubscribed,
  RoomEvent.TrackMuted,
  RoomEvent.TrackUnmuted,
  RoomEvent.LocalTrackPublished,
  RoomEvent.LocalTrackUnpublished,
  RoomEvent.ConnectionStateChanged,
  RoomEvent.AudioPlaybackStatusChanged,
] as const;

// Plays one LiveKit track; attach() hooks the track to the element and detach() lets it go.
function Media({
  track,
  muted = false,
  className,
}: {
  track: Track;
  muted?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLMediaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return track.kind === Track.Kind.Video ? (
    <video
      ref={ref as RefObject<HTMLVideoElement>}
      className={className}
      autoPlay
      playsInline
      muted
    />
  ) : (
    <audio ref={ref as RefObject<HTMLAudioElement>} autoPlay muted={muted} />
  );
}

// The call view for a room that is already connected. Leaving disconnects and hands control back;
// the page that owns the room also disconnects it if the page goes away.
export default function MeetingRoom({
  room,
  title,
  selfName,
  invite,
  firstNotice = "",
  onLeave,
}: {
  room: Room;
  title: string;
  selfName: string;
  // Only the host gets the code, to pass on with the link.
  invite?: { code: string; expiresIn: number };
  firstNotice?: string;
  onLeave: () => void;
}) {
  const [sound, setSound] = useState(true),
    [chatOpen, setChatOpen] = useState(false),
    [chat, setChat] = useState<Message[]>([]),
    [draft, setDraft] = useState(""),
    [notice, setNotice] = useState(firstNotice),
    [copied, setCopied] = useState("");
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const leaving = useRef(false),
    chatEnd = useRef<HTMLDivElement>(null);
  const say = (m: Message) => setChat((c) => [...c, m]);

  useEffect(() => {
    const joined = (p: Participant) =>
      say({ name: "", time: now(), text: `${p.name || "참석자"}님이 들어왔어요.`, system: true });
    const left = (p: Participant) =>
      say({ name: "", time: now(), text: `${p.name || "참석자"}님이 나갔어요.`, system: true });
    const received = (
      payload: Uint8Array,
      p?: Participant,
      _kind?: unknown,
      topic?: string,
    ) => {
      if (topic !== "chat") return;
      // Sent by another browser: keep only a short plain string.
      try {
        const text = String(JSON.parse(decoder.decode(payload)).text ?? "").slice(0, 500);
        if (text) say({ name: p?.name || "참석자", time: now(), text });
      } catch {
        // Not a chat message from this app.
      }
    };
    const dropped = (reason?: DisconnectReason) => {
      if (leaving.current) return;
      setNotice(
        reason === DisconnectReason.DUPLICATE_IDENTITY
          ? "다른 탭이나 기기에서 같은 계정으로 들어와 연결이 끊겼어요."
          : "연결이 끊겼어요. 나간 뒤 다시 참여해주세요.",
      );
    };
    redraw.forEach((e) => room.on(e, refresh));
    room
      .on(RoomEvent.ParticipantConnected, joined)
      .on(RoomEvent.ParticipantDisconnected, left)
      .on(RoomEvent.DataReceived, received)
      .on(RoomEvent.Disconnected, dropped);
    return () => {
      redraw.forEach((e) => room.off(e, refresh));
      room
        .off(RoomEvent.ParticipantConnected, joined)
        .off(RoomEvent.ParticipantDisconnected, left)
        .off(RoomEvent.DataReceived, received)
        .off(RoomEvent.Disconnected, dropped);
    };
  }, [room]);
  // Braces matter: newer Chrome returns a Promise from scrollIntoView, and React would call it as a cleanup.
  useEffect(() => {
    chatEnd.current?.scrollIntoView({ block: "nearest" });
  }, [chat]);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(""), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  const leave = () => {
    leaving.current = true;
    room.disconnect();
    onLeave();
  };
  const copy = (what: string, text: string) =>
    navigator.clipboard
      .writeText(text)
      .then(() => setCopied(what))
      .catch(() => setNotice(`${what}: ${text}`));
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    try {
      await room.localParticipant.publishData(encoder.encode(JSON.stringify({ text })), {
        reliable: true,
        topic: "chat",
      });
      say({ name: selfName, time: now(), text });
      setDraft("");
    } catch {
      setNotice("메시지를 보내지 못했어요. 연결 상태를 확인해주세요.");
    }
  };

  const me = room.localParticipant;
  const others = [...room.remoteParticipants.values()];
  const people: Participant[] = [me, ...others];
  const nameOf = (p: Participant) => (p === me ? selfName : p.name || "참석자");
  // Remote tracks exist only once subscribed; a muted camera shows the avatar.
  const shown = (p: Participant, source: Track.Source) => {
    const pub = p.getTrackPublication(source);
    return pub && !pub.isMuted ? pub.track : undefined;
  };
  const sharer = people.find((p) => shown(p, Track.Source.ScreenShare));
  const sharing = me.isScreenShareEnabled;
  const live = room.state === ConnectionState.Connected;
  const state =
    room.state === ConnectionState.Reconnecting
      ? "재연결 중…"
      : room.state === ConnectionState.Disconnected
        ? "연결 끊김"
        : "";
  const face = (p: Participant, i: number) => {
    const cam = shown(p, Track.Source.Camera);
    return (
      <>
        {cam ? (
          <Media track={cam} className={p === me ? "mirror" : undefined} />
        ) : (
          <span className="meeting-wait">
            <Avatar name={nameOf(p)} index={i} />
          </span>
        )}
        <span className="meeting-name">
          {nameOf(p)}
          {p === me && " (나)"}
          {!p.isMicrophoneEnabled && <MicOff size={13} />}
        </span>
      </>
    );
  };
  // Until someone joins, an empty tile says how to bring them in.
  const tiles = people.map((p, i) => (
    <div className="meeting-tile" key={p.identity}>
      {face(p, i)}
    </div>
  ));
  if (!others.length)
    tiles.push(
      <div className="meeting-tile" key="invite">
        <span className="meeting-wait">
          <small>
            {invite
              ? "참여 링크와 초대코드를 보내면 상대가 여기에 나타나요."
              : "다른 참석자를 기다리고 있어요."}
          </small>
        </span>
      </div>,
    );
  // Icon-only dock buttons; the label is the tooltip and the screen-reader name.
  const ctl = (
    label: string,
    icon: ReactNode,
    onClick: () => void,
    cls = "",
    disabled = false,
  ) => (
    <button
      className={cls}
      aria-label={label}
      data-tip={label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  );
  return (
    <section className={`meeting-room ${chatOpen ? "chat-open" : ""}`}>
      <header>
        <h1>{title}</h1>
        <span className="meeting-count">
          <Users size={14} />
          {people.length}
        </span>
        {state && <span className="meeting-state">{state}</span>}
        {invite && (
          <div className="meeting-invite">
            <span className="meeting-code" title={`${Math.round(invite.expiresIn / 3600)}시간 동안 쓸 수 있어요`}>
              초대코드 <b>{invite.code}</b>
            </span>
            <button onClick={() => copy("초대코드", invite.code)}>
              <Copy size={15} />
              {copied === "초대코드" ? "복사했어요" : "코드 복사"}
            </button>
            <button onClick={() => copy("참여 링크", joinLink())}>
              <Link2 size={15} />
              {copied === "참여 링크" ? "복사했어요" : "링크 복사"}
            </button>
          </div>
        )}
      </header>
      <div className="meeting-view">
        {sharer ? (
          // While someone shares, the screen is the big tile and everyone moves to a strip above it.
          <>
            <div className="meeting-strip">{tiles}</div>
            <div className="meeting-tile">
              <Media track={shown(sharer, Track.Source.ScreenShare)!} className="contain" />
              <span className="meeting-name">{nameOf(sharer)} 화면 공유</span>
            </div>
          </>
        ) : (
          // Everyone gets an equal tile: 2 side by side, 3-4 in a 2x2 grid, more in 3 columns.
          <div className={`meeting-grid ${tiles.length > 4 ? "many" : ""}`}>{tiles}</div>
        )}
      </div>
      {/* Other people's voices, including a shared screen's sound. */}
      {others.flatMap((p) =>
        [...p.audioTrackPublications.values()].map(
          (pub) => pub.track && <Media key={pub.trackSid} track={pub.track} muted={!sound} />,
        ),
      )}
      {(notice || !room.canPlaybackAudio) && (
        <p className="meeting-notice" role="alert">
          {notice}
          {!room.canPlaybackAudio && (
            // The browser blocked sound until the user acts on the page.
            <button className="meeting-unblock" onClick={() => room.startAudio()}>
              소리 켜기
            </button>
          )}
        </p>
      )}
      <div className="meeting-controls">
        <div>
          {ctl(
            me.isMicrophoneEnabled ? "음소거" : "음소거 해제",
            me.isMicrophoneEnabled ? <Mic size={20} /> : <MicOff size={20} />,
            () =>
              me
                .setMicrophoneEnabled(!me.isMicrophoneEnabled)
                .catch(() => setNotice("마이크를 사용할 수 없어요. 브라우저 권한을 확인해주세요.")),
            me.isMicrophoneEnabled ? "" : "off",
            !live,
          )}
          {ctl(
            me.isCameraEnabled ? "카메라 끄기" : "카메라 켜기",
            me.isCameraEnabled ? <Video size={20} /> : <VideoOff size={20} />,
            () =>
              me
                .setCameraEnabled(!me.isCameraEnabled)
                .catch(() => setNotice("카메라를 사용할 수 없어요. 브라우저 권한을 확인해주세요.")),
            me.isCameraEnabled ? "" : "off",
            !live,
          )}
        </div>
        <div>
          {ctl(
            sharing ? "화면 공유 중지" : "화면 공유하기",
            <MonitorUp size={20} />,
            // Closing the screen picker rejects; nothing to show for that.
            () => me.setScreenShareEnabled(!sharing).catch(() => {}),
            sharing ? "on" : "",
            !live,
          )}
          {ctl(
            sound ? "소리 끄기" : "소리 켜기",
            sound ? <Volume2 size={20} /> : <VolumeX size={20} />,
            () => setSound(!sound),
            sound ? "" : "off",
          )}
          {ctl(
            chatOpen ? "채팅 닫기" : "채팅 열기",
            <MessageSquare size={20} />,
            () => setChatOpen(!chatOpen),
            chatOpen ? "on" : "",
          )}
        </div>
        {ctl("나가기", <PhoneOff size={22} />, leave, "end")}
      </div>
      {chatOpen && (
        <aside className="meeting-chat" aria-label="채팅">
          <header>
            <MessageSquare size={18} />
            <h2>채팅</h2>
            <button aria-label="닫기" title="닫기" onClick={() => setChatOpen(false)}>
              <X size={18} />
            </button>
          </header>
          <div className="meeting-messages" aria-live="polite">
            <div className="meeting-welcome">
              <span>
                <MessageSquare size={30} />
              </span>
              <strong>채팅에 오신 걸 환영합니다!</strong>
              <p>{title} 채팅의 시작이에요.</p>
            </div>
            {chat.map((m, i) =>
              m.system ? (
                <p className="meeting-system" key={i}>
                  {m.text}
                </p>
              ) : (
                <div className="meeting-message" key={i}>
                  <Avatar name={m.name} />
                  <div>
                    <b>{m.name}</b>
                    <small>{m.time}</small>
                    <p>{m.text}</p>
                  </div>
                </div>
              ),
            )}
            <div ref={chatEnd} />
          </div>
          <form onSubmit={send}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="메시지 보내기"
              aria-label="메시지"
              maxLength={500}
            />
            <button aria-label="보내기" title="보내기" disabled={!draft.trim() || !live}>
              <Send size={17} />
            </button>
          </form>
        </aside>
      )}
    </section>
  );
}
