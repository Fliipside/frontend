import { lazy, Suspense, useState, type ReactNode } from "react";
import {
  LayoutDashboard,
  Users,
  AudioLines,
  Network,
  Sparkles,
  CalendarDays,
  Video,
  Settings,
  Search,
  Bell,
  ChevronRight,
  Command,
  Check,
  Download,
  Calendar,
  Sun,
  Menu,
  X,
  Lock,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { Provider, useStore } from "./store";
import { visibleRecords, visibleHistory, durationMinutes, dateKey } from "./model";
import {
  Badge,
  Avatar,
  Head,
  Empty,
} from "./ui";
import {
  CustomersPage,
  RecordsPage,
  NetworkPage,
  ActionsPage,
  CalendarPage,
  SettingsPage,
} from "./pages";
import Dialogs from "./dialogs";
import { MicIcon, VideoIcon } from "./overviewIcons";
import AuthPage from "./AuthPage";
// The call SDK is large, so it loads only when a meeting page opens.
const MeetingPage = lazy(() => import("./MeetingPage"));
const JoinPage = lazy(() => import("./JoinPage"));
export const navigation = [
  { id: "overview", label: "오버뷰", icon: LayoutDashboard },
  { id: "customers", label: "고객 & 관계 기억", icon: Users },
  { id: "records", label: "대화 기록", icon: AudioLines },
  { id: "network", label: "관계도", icon: Network },
  { id: "actions", label: "다음 행동", icon: Sparkles },
  { id: "calendar", label: "캘린더", icon: CalendarDays },
  { id: "meeting", label: "화상 미팅", icon: Video },
];
const WEEKDAYS = "일월화수목금토";
// The overview: a video meeting card and a recording card above the latest records.
// Clicking a card picks it (it turns blue) and narrows the list to meetings or calls;
// clicking it again shows every record. "시작하기" opens that card's page.
function Dashboard() {
  const { s, go, user } = useStore();
  const [picked, setPicked] = useState<"미팅" | "통화" | null>(null);
  const records = visibleRecords(s)
    .filter((r) => !picked || r.kind === picked)
    .toSorted((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);
  const card = (
    kind: "미팅" | "통화",
    title: string,
    text: string,
    icon: ReactNode,
    page: string,
  ) => (
    <div
      className={`overview-start-card ${picked === kind ? "picked" : ""}`}
      onClick={() => setPicked(picked === kind ? null : kind)}
    >
      <button className="overview-start-main" aria-pressed={picked === kind}>
        <span className="overview-tile">{icon}</span>
        <h2>{title}</h2>
        <p>{text}</p>
      </button>
      <button
        className="overview-start-button"
        onClick={(e) => {
          e.stopPropagation();
          go(page);
        }}
      >
        시작하기
        <ChevronRight size={16} />
      </button>
    </div>
  );
  return (
    <>
      <Head
        title={`좋은 아침이에요, ${user?.name}님`}
        sub="오늘도 대화 속 기회를 발견하고, 관계의 다음을 이어가세요."
      >
        <span className="today">
          <CalendarDays size={15} />
          {dateKey(new Date()).replaceAll("-", ". ")}
        </span>
      </Head>
      <div className="overview-start">
        {card("미팅", "화상 미팅 시작", "고객과 화상으로 만나고, 초대코드로 바로 연결해요.", <VideoIcon />, "meeting")}
        {card("통화", "녹음 시작", "대화를 녹음하고 핵심을 정리해요.", <MicIcon />, "records")}
      </div>
      <section className="overview-recent">
        <div className="overview-recent-head">
          <h2>{picked === "미팅" ? "화상 미팅 기록" : picked === "통화" ? "녹음 기록" : "최근 기록"}</h2>
          <button className="text-button" onClick={() => go("records")}>
            전체 보기
            <ChevronRight size={15} />
          </button>
        </div>
        {records.length ? (
          <ul className="card overview-recent-list">
            {records.map((r) => (
              <li key={r.id}>
                <button onClick={() => go("records")}>
                  <span className="overview-recent-icon">
                    {r.kind === "미팅" ? <Video size={17} /> : <Mic size={17} />}
                  </span>
                  <strong>{r.title}</strong>
                  <span className="overview-recent-meta">
                    {r.date.replaceAll("-", ".")} ({WEEKDAYS[new Date(`${r.date}T12:00`).getDay()]})
                    {r.duration && (
                      <>
                        <i>·</i>
                        {durationMinutes(r.duration)}
                      </>
                    )}
                  </span>
                  <span className="overview-recent-tags">
                    <Badge tone="blue">{r.kind === "미팅" ? "고객 미팅" : "고객 통화"}</Badge>
                    <Badge tone="gray">
                      {s.customers.find((c) => c.id === r.customer)?.name}
                    </Badge>
                  </span>
                  <span className="overview-recent-go">
                    분석 보기
                    <ChevronRight size={14} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="card">
            <Empty>아직 기록이 없어요.</Empty>
          </div>
        )}
      </section>
    </>
  );
}
const SIDEBAR_COLLAPSED = "flipside-sidebar-collapsed";
// The app frame. A guest in a call (`guest` = their nickname) gets the same frame around the call,
// but everything except the meeting is locked and only says that it needs signing in.
export function Shell({ guest, children }: { guest?: string; children?: ReactNode }) {
  const { s, update, page, go, open, toast, user, notify } = useStore();
  const [menu, setMenu] = useState(false);
  // Remembered per browser; storage can be blocked, so it falls back to expanded.
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED) === "1";
    } catch {
      return false;
    }
  });
  const toggleSidebar = () => {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED, collapsed ? "0" : "1");
    } catch {
      // Not remembered; it still toggles for this visit.
    }
  };
  const locked = guest !== undefined;
  const ask = () => notify("로그인하면 이용할 수 있어요. 미팅을 마친 뒤 로그인해주세요.");
  // Every button that leads somewhere else; a guest gets the notice instead.
  const act = (fn: () => void) => (locked ? ask : fn);
  const name = locked ? guest : user!.name;
  const pending = visibleRecords(s).filter(
    (r) => !s.done.includes(r.id),
  ).length;
  return (
    <div className={collapsed ? "app sidebar-collapsed" : "app"}>
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <div className="sidebar-head">
          <button
            className="brand"
            aria-label="Flipside 홈"
            onClick={act(() => go("overview"))}
          >
            <span className="brand-logo">
              <img src="/brand/flipside-symbol.png" alt="" />
              Flipside
            </span>
          </button>
          <button
            className="sidebar-toggle"
            aria-label={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
            aria-expanded={!collapsed}
            title={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
            onClick={toggleSidebar}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>
        <nav aria-label="주 메뉴">
          {navigation.map((n) => (
            <button
              key={n.id}
              className={
                (locked ? n.id === "meeting" : page === n.id)
                  ? "active"
                  : locked
                    ? "locked"
                    : ""
              }
              aria-current={(locked ? n.id === "meeting" : page === n.id) ? "page" : undefined}
              onClick={
                locked
                  ? n.id === "meeting"
                    ? undefined
                    : ask
                  : () => {
                      go(n.id);
                      setMenu(false);
                    }
              }
              title={collapsed ? n.label : undefined}
            >
              <n.icon size={19} />
              <span className="nav-label">{n.label}</span>
              {locked ? (
                n.id !== "meeting" && <Lock size={14} className="nav-lock" aria-label="로그인 필요" />
              ) : (
                <>
                  {n.id === "actions" && <b className="nav-count">{pending}</b>}
                  {n.id === "customers" && (
                    <span className="nav-number">{s.customers.length}</span>
                  )}
                </>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <button
          className={`sidebar-settings ${page === "settings" ? "active" : ""}`}
          title={collapsed ? "설정" : undefined}
          onClick={act(() => {
            go("settings");
            setMenu(false);
          })}
        >
          <Settings size={18} />
          <span className="nav-label">설정</span>
        </button>
      </aside>
      {menu && (
        <button
          className="sidebar-overlay"
          aria-label="메뉴 닫기"
          onClick={() => setMenu(false)}
        />
      )}
      <div className="app-main">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-button mobile-only"
              aria-label="메뉴 열기"
              onClick={() => setMenu(true)}
            >
              <Menu size={20} />
            </button>
          </div>
          <div className="topbar-tools">
            <button
              className="global-search"
              aria-label="고객과 대화 검색"
              onClick={act(() => open("search"))}
            >
              <Search size={16} />
              <span>고객, 대화 검색</span>
              <kbd>⌘ K</kbd>
            </button>
            {!locked && (
              <div className="viewer" role="group" aria-label="보기 권한">
                {(["me", "team"] as const).map((v) => (
                  <button
                    key={v}
                    aria-pressed={s.viewer === v}
                    onClick={() => update((s) => ({ ...s, viewer: v }))}
                  >
                    {v === "me" ? "내 보기" : "팀원 보기"}
                  </button>
                ))}
              </div>
            )}
            <span className="topbar-divider" />
            <button
              className="icon-button notification"
              aria-label="알림"
              onClick={act(() => open("notifications"))}
            >
              <Bell size={19} />
              {!locked && (pending > 0 || s.briefings.length > 0) && <i />}
            </button>
            <button
              className="avatar-button"
              onClick={act(() => open("profile"))}
              aria-label="내 프로필"
            >
              <Avatar name={name} />
            </button>
          </div>
        </header>
        <main key={page}>
          {children ? (
            children
          ) : page === "overview" ? (
            <Dashboard />
          ) : page === "customers" ? (
            <CustomersPage />
          ) : page === "records" ? (
            <RecordsPage />
          ) : page === "network" ? (
            <NetworkPage />
          ) : page === "actions" ? (
            <ActionsPage />
          ) : page === "calendar" ? (
            <CalendarPage key={s.demoDataset} />
          ) : page === "meeting" ? (
            <Suspense fallback={null}>
              <MeetingPage />
            </Suspense>
          ) : (
            <SettingsPage />
          )}
        </main>
        <footer>
          <span>
            <i />
            모든 관계에는 다음이 있습니다.
          </span>
          <span>Flipside · AI Relationship Intelligence</span>
        </footer>
      </div>
      {!locked && <Dialogs />}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}
// An invite link (#join) opens the join page whether or not anyone is signed in.
function Gate() {
  const { user, page } = useStore();
  if (page === "join")
    return (
      <Suspense fallback={null}>
        <JoinPage />
      </Suspense>
    );
  return user ? <Shell /> : <AuthPage />;
}
export default function App() {
  return (
    <Provider>
      <Gate />
    </Provider>
  );
}
