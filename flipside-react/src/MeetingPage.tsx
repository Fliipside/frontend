import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Room } from "livekit-client";
import { Plus, Video, KeyRound, X, Users, CalendarDays, MoreHorizontal, Sparkles, ArrowUpRight, Check } from "lucide-react";
import { useStore } from "./store";
import {
  createMeeting,
  forgetJoinAfterLogin,
  inviteCodeError,
  joinAfterLogin,
  joinMeeting,
} from "./auth";
import MeetingRoom, { CONNECT_FAILED, enterRoom } from "./MeetingRoom";
import { Head, Empty, Badge } from "./ui";
import { latest, visibleRecords, type Meeting } from "./model";
import "./meeting.css";

// A member's meeting list: start a meeting (the server gives the room and an invite code),
// or join one with a code someone sent, in a popup. Guests use the separate join page (#join).
export default function MeetingPage() {
  const { s, user, notify, signOut, open } = useStore();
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
    [codeProblem, setCodeProblem] = useState(""),
    [tab, setTab] = useState<"upcoming" | "past">("upcoming"),
    // The meeting whose briefing shows beside the list; the first one until another is clicked.
    [picked, setPicked] = useState(""),
    [page, setPage] = useState(0);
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

  const today = s.clock.slice(0, 10);
  const shown = (
    tab === "upcoming"
      ? s.meetings
          .filter((m) => m.date >= today)
          .toSorted((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
      : s.meetings
          .filter((m) => m.date < today)
          .toSorted((a, b) => (b.date + b.start).localeCompare(a.date + a.start))
  );
  // Four meetings fill the fixed-height list card; more go on further pages.
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const onPage = shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const selected = shown.find((m) => m.id === picked) ?? onPage[0];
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
      <div className="meeting-tabs" role="tablist">
        {(
          [
            ["upcoming", "예정된 미팅"],
            ["past", "지난 미팅"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "active" : ""}
            onClick={() => {
              setTab(id);
              setPage(0);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="meeting-layout">
        <section className="card">
          {shown.length ? (
            <ul className="meeting-list">
              {onPage.map((m) => {
                const guest =
                  s.customers.find((c) => c.id === m.customer)?.name || "참석자";
                return (
                  <li key={m.id} className={m.id === selected?.id ? "picked" : ""}>
                    <button
                      className="meeting-list-main"
                      aria-pressed={m.id === selected?.id}
                      onClick={() => setPicked(m.id)}
                    >
                      <span className="meeting-list-icon">
                        <Users size={19} />
                      </span>
                      <span className="meeting-list-text">
                        <strong>{m.title}</strong>
                        <small>{guest}</small>
                      </span>
                      <span className="meeting-list-when">
                        <CalendarDays size={16} />
                        {when(m)}
                      </span>
                    </button>
                    {tab === "upcoming" && (
                      <button
                        className="btn small primary"
                        disabled={busy}
                        onClick={() => start(m.title)}
                      >
                        <Video size={15} />
                        시작
                      </button>
                    )}
                    <button
                      className="icon-button"
                      aria-label={`${m.title} 일정 상세`}
                      onClick={() => open("meeting-detail", m.id)}
                    >
                      <MoreHorizontal size={18} />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty>
              {tab === "upcoming"
                ? "예정된 미팅이 없어요. 캘린더에서 미팅을 등록해보세요."
                : "지난 미팅이 없어요."}
            </Empty>
          )}
        </section>
        {selected && <MeetingBrief m={selected} />}
      </div>
      {pages > 1 && (
        <div className="meeting-pager" role="group" aria-label="미팅 목록 페이지">
          {Array.from({ length: pages }, (_, i) => (
            <button
              key={i}
              className={i === page ? "active" : ""}
              aria-current={i === page ? "page" : undefined}
              onClick={() => setPage(i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

const PAGE_SIZE = 4;
const when = (m: Meeting) =>
  `${m.date.slice(5).replace("-", ".")} (${"일월화수목금토"[new Date(`${m.date}T12:00`).getDay()]}) ${m.start}`;
// The picked meeting's briefing beside the list: the same facts as the full briefing popup
// (latest conversation, open promises, what to confirm), shortened to fit a side card.
function MeetingBrief({ m }: { m: Meeting }) {
  const { s, open } = useStore();
  const c = s.customers.find((c) => c.id === m.customer);
  const r = c && latest(s, c.id);
  const pending = c
    ? visibleRecords(s, c.id).filter((r) => !s.done.includes(r.id))
    : [];
  return (
    <aside className="card meeting-brief">
      <span className="meeting-brief-label">
        <Sparkles size={15} />
        미팅 브리핑
      </span>
      <h2>{m.title}</h2>
      <p className="meeting-brief-meta">
        {c ? `${c.name} · ${c.person}` : "참석자"} · {when(m)}
      </p>
      <div className="meeting-brief-block">
        <h3>지난 대화의 핵심</h3>
        <p>{r ? `${r.fields.need} · ${r.fields.price}` : "확인 가능한 대화가 없어요."}</p>
      </div>
      <div className="meeting-brief-block">
        <h3>아직 남아 있는 약속</h3>
        {pending.length ? (
          pending.slice(0, 2).map((r) => (
            <p key={r.id}>
              <Check size={14} />
              {r.fields.promise}
              <Badge>{r.dueDate}</Badge>
            </p>
          ))
        ) : (
          <p>남아 있는 후속 약속이 없어요.</p>
        )}
      </div>
      <div className="meeting-brief-block">
        <h3>이번에 확인할 내용</h3>
        <p>
          {r
            ? `${r.fields.timing} · ${r.fields.decision}`
            : "첫 미팅에서 요구사항과 의사결정자를 확인하세요."}
        </p>
      </div>
      {c && (
        <button className="btn" onClick={() => open("briefing", c.id)}>
          브리핑 전체 보기
          <ArrowUpRight size={15} />
        </button>
      )}
    </aside>
  );
}
