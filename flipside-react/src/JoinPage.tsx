import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Room } from "livekit-client";
import { ArrowRight } from "lucide-react";
import { useStore } from "./store";
import { inviteCodeError, joinMeeting, rememberJoinAfterLogin } from "./auth";
import { AuthBrand, Field } from "./AuthPage";
import { Shell } from "./App";
import MeetingRoom, { CONNECT_FAILED, enterRoom } from "./MeetingRoom";
import "./auth.css";
import "./meeting.css";

const NAME_MAX = 30;

// The page an invite link opens (#join). A guest gives the code and a nickname together;
// a signed-in member gives only the code and joins under their own name.
export default function JoinPage() {
  const { user, signOut, go } = useStore();
  const [code, setCode] = useState(""),
    [name, setName] = useState(""),
    [errors, setErrors] = useState<{ code?: string; name?: string }>({}),
    [problem, setProblem] = useState(""),
    [busy, setBusy] = useState(false);
  const [live, setLive] = useState<{ room: Room; name: string; notice: string } | null>(null);
  const current = useRef<Room | null>(null),
    alive = useRef(true);

  // Leaving the page (another menu, or the tab closing) must leave the call.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      current.current?.disconnect();
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setProblem("");
    const found = {
      code: inviteCodeError(code) || undefined,
      name: !user && !name.trim() ? "미팅에서 보일 닉네임을 입력해주세요." : undefined,
    };
    setErrors(found);
    if (found.code || found.name) return;
    setBusy(true);
    try {
      const pass = await joinMeeting(code, user ? undefined : name);
      if (!pass.success) {
        if (pass.code === "UNAUTHORIZED" || pass.code === "INACTIVE_USER") {
          // The server will not quietly treat an expired member as a guest.
          signOut();
          return setProblem("로그인이 만료되었어요. 닉네임을 입력하면 비회원으로 참여할 수 있어요.");
        }
        return setProblem(pass.message);
      }
      const { room, notice } = await enterRoom(pass.data.url, pass.data.token);
      if (!alive.current) return room.disconnect();
      current.current = room;
      setLive({ room, name: user ? user.name : name.trim(), notice });
    } catch {
      setProblem(CONNECT_FAILED);
    } finally {
      setBusy(false);
    }
  };
  const toLogin = () => {
    rememberJoinAfterLogin(code);
    // Without a session the app shows the login form; once signed in it opens the meeting page.
    go("meeting");
  };

  if (live)
    return (
      <Shell guest={live.name}>
        <MeetingRoom
          room={live.room}
          title="화상 미팅"
          selfName={live.name}
          firstNotice={live.notice}
          onLeave={() => {
            current.current = null;
            setLive(null);
            setProblem("미팅에서 나왔어요. 다시 참여하려면 입장하기를 눌러주세요.");
          }}
        />
      </Shell>
    );

  return (
    <div className="auth">
      <AuthBrand />
      <main className="auth-main">
        <form
          className="auth-card auth-card-narrow"
          onSubmit={submit}
          noValidate
        >
          <h1>화상 미팅 참여</h1>
          <p className="auth-sub">
            {user
              ? "초대받은 미팅의 초대코드 8자리를 입력해주세요."
              : "초대코드와 미팅에서 보일 닉네임을 입력해주세요."}
          </p>
          <Field
            id="invite-code"
            label="초대코드"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={11}
            placeholder="ABCDEFGH"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            error={errors.code}
            autoFocus
          />
          {user ? (
            <p className="auth-hint">{user.name}님 계정으로 참여해요.</p>
          ) : (
            <Field
              id="nickname"
              label="닉네임"
              autoComplete="nickname"
              maxLength={NAME_MAX}
              placeholder="예: 김민준"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={errors.name}
            />
          )}
          {problem && (
            <p className="auth-problem" role="alert">
              {problem}
            </p>
          )}
          <button className="btn primary auth-submit" disabled={busy}>
            입장하기
            <ArrowRight size={16} />
          </button>
          <p className="auth-switch">
            {user ? (
              <button type="button" onClick={() => go("meeting")}>
                화상 미팅 목록으로 돌아가기
              </button>
            ) : (
              <>
                회원이신가요?
                <button type="button" onClick={toLogin}>
                  로그인하고 참여하기
                </button>
              </>
            )}
          </p>
        </form>
      </main>
    </div>
  );
}
