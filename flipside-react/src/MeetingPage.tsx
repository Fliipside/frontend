import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Room } from "livekit-client";
import { Plus, Video, KeyRound, X } from "lucide-react";
import { useStore } from "./store";
import {
  createMeeting,
  forgetJoinAfterLogin,
  inviteCodeError,
  joinAfterLogin,
  joinMeeting,
} from "./auth";
import MeetingRoom, { CONNECT_FAILED, enterRoom } from "./MeetingRoom";
import { Head, CardHead, Avatar, Empty } from "./ui";
import "./meeting.css";

// A member's meeting list: start a meeting (the server gives the room and an invite code),
// or join one with a code someone sent, in a popup. Guests use the separate join page (#join).
export default function MeetingPage() {
  const { s, user, notify, signOut } = useStore();
  const [live, setLive] = useState<{
    room: Room;
    title: string;
    notice: string;
    // Only the host holds the code; someone who joined with it does not.
    invite?: { code: string; expiresIn: number };
  } | null>(null);
  // Set when the user signed in from the join page: open the popup with the code they typed.
  const [fromJoin] = useState(joinAfterLogin);
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    // The "join with a code" popup: open or not, what was typed, and what went wrong.
    [joining, setJoining] = useState(fromJoin !== null),
    [code, setCode] = useState(fromJoin ?? ""),
    [codeProblem, setCodeProblem] = useState("");
  const current = useRef<Room | null>(null),
    alive = useRef(true);

  // Leaving the page (another menu, or the tab closing) must leave the call.
  useEffect(() => {
    alive.current = true;
    forgetJoinAfterLogin();
    return () => {
      alive.current = false;
      current.current?.disconnect();
    };
  }, []);

  const expired = (code: string) => {
    if (code !== "UNAUTHORIZED" && code !== "INACTIVE_USER") return false;
    notify("로그인이 만료되었어요. 다시 로그인해주세요.");
    signOut();
    return true;
  };
  // Connects with a pass; resolves "" once in the call, or the message to show.
  const connect = async (
    pass: { url: string; token: string },
    title: string,
    invite?: { code: string; expiresIn: number },
  ) => {
    try {
      const { room, notice } = await enterRoom(pass.url, pass.token);
      // The user may have left the page while connecting.
      if (!alive.current) {
        room.disconnect();
        return "";
      }
      current.current = room;
      setLive({ room, title, notice, invite });
      return "";
    } catch {
      return CONNECT_FAILED;
    }
  };
  const start = async (title: string) => {
    setBusy(true);
    setNotice("");
    const made = await createMeeting();
    if (!made.success) {
      setBusy(false);
      if (!expired(made.code)) setNotice(made.message);
      return;
    }
    setNotice(
      await connect(made.data, title, {
        code: made.data.invite_code,
        expiresIn: made.data.invite_expires_in,
      }),
    );
    setBusy(false);
  };
  const joinByCode = async (e: FormEvent) => {
    e.preventDefault();
    const wrong = inviteCodeError(code);
    setCodeProblem(wrong);
    if (wrong) return;
    setBusy(true);
    const pass = await joinMeeting(code);
    if (!pass.success) {
      setBusy(false);
      if (!expired(pass.code)) setCodeProblem(pass.message);
      return;
    }
    const failed = await connect(pass.data, "화상 미팅");
    setBusy(false);
    if (failed) return setCodeProblem(failed);
    setJoining(false);
    setCode("");
  };

  if (live)
    return (
      <MeetingRoom
        room={live.room}
        title={live.title}
        selfName={user?.name || "나"}
        invite={live.invite}
        firstNotice={live.notice}
        onLeave={() => {
          current.current = null;
          setLive(null);
        }}
      />
    );

  const upcoming = s.meetings
    .filter((m) => m.date >= s.clock.slice(0, 10))
    .toSorted((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
    .slice(0, 6);
  return (
    <>
      <Head
        title="화상 미팅"
        sub="고객과 얼굴을 보며 대화하고, 그 자리에서 관계를 이어가세요."
      >
        <button
          className="btn"
          onClick={() => {
            setCodeProblem("");
            setJoining(true);
          }}
        >
          <KeyRound size={16} />
          초대코드로 참여
        </button>
        <button className="btn primary" disabled={busy} onClick={() => start("새 미팅")}>
          <Plus size={16} />새 미팅 시작
        </button>
      </Head>
      {notice && (
        <p className="meeting-lobby-notice" role="alert">
          {notice}
        </p>
      )}
      {joining && (
        <dialog
          className="dialog dialog-join-code"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => setJoining(false)}
          onClick={(e) => {
            if (e.target === e.currentTarget) setJoining(false);
          }}
          aria-labelledby="join-code-title"
        >
          <header className="dialog-header">
            <div>
              <h2 id="join-code-title">초대코드로 참여</h2>
            </div>
            <button
              className="icon-button"
              onClick={() => setJoining(false)}
              aria-label="닫기"
            >
              <X size={20} />
            </button>
          </header>
          <form className="dialog-body" onSubmit={joinByCode} noValidate>
            <p className="dialog-description">
              받은 초대코드 8자리를 입력하면 {user?.name}님 계정으로 바로 참여해요.
            </p>
            <label className="form-field">
              <span>초대코드</span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="ABCDEFGH"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={11}
                autoFocus
                aria-invalid={!!codeProblem}
              />
            </label>
            {codeProblem && (
              <p className="form-error" role="alert">
                {codeProblem}
              </p>
            )}
            <div className="dialog-footer">
              <button type="button" className="btn" onClick={() => setJoining(false)}>
                취소
              </button>
              <button className="btn primary" disabled={busy}>
                <Video size={15} />
                입장하기
              </button>
            </div>
          </form>
        </dialog>
      )}
      <section className="card">
        <CardHead
          title="예정된 미팅"
          sub="미팅을 시작하면 참여 링크와 초대코드가 만들어져요. 둘 다 참석자에게 보내주세요."
        />
        {upcoming.length ? (
          <ul className="meeting-list">
            {upcoming.map((m) => {
              const guest =
                s.customers.find((c) => c.id === m.customer)?.name || "참석자";
              return (
                <li key={m.id}>
                  <Avatar name={guest} />
                  <div>
                    <strong>{m.title}</strong>
                    <small>
                      {guest} · {m.date.slice(5).replace("-", ".")} {m.start}
                    </small>
                  </div>
                  <button
                    className="btn small primary"
                    disabled={busy}
                    onClick={() => start(m.title)}
                  >
                    <Video size={15} />
                    시작
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>예정된 미팅이 없어요. 캘린더에서 미팅을 등록해보세요.</Empty>
        )}
      </section>
    </>
  );
}
