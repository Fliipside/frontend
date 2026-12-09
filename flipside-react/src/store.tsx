import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { initialState, memberState, withBriefings, type State } from "./model";
import {
  authToken,
  loadSession,
  saveSession,
  sessionRejected,
  type User,
} from "./auth";
import { applyAccountDemo } from "./accountDemo";
import { fromServer, listCustomers } from "./customerApi";
export type Modal = { type: string; id?: string; tab?: string };
type Store = {
  s: State;
  update: (fn: (s: State) => State) => void;
  modal: Modal | null;
  open: (type: string, id?: string, tab?: string) => void;
  close: () => void;
  notify: (message: string) => void;
  toast: string;
  page: string;
  go: (page: string) => void;
  user: User | null;
  // A real account: its customers live on the server and it never sees the demo's example data.
  member: boolean;
  signIn: (user: User) => void;
  signOut: () => void;
};
const Context = createContext<Store>(null!);
const pages = [
  "overview",
  "customers",
  "records",
  "network",
  "actions",
  "calendar",
  "meeting",
  "settings",
  // The meeting join page, which opens without signing in.
  "join",
];
const getPage = () =>
  pages.includes(location.hash.slice(1)) ? location.hash.slice(1) : "overview";
// The demo keeps the example data under the old key; each real account gets its own key and starts empty.
const isMember = (user: User | null) => !!user && !!authToken();
const storageKey = (user: User | null) =>
  isMember(user) ? `flipside-react-v1:${user!.email}` : "flipside-react-v1";
function load(user: User | null) {
  const start = isMember(user) ? memberState() : initialState();
  try {
    const raw = localStorage.getItem(storageKey(user));
    if (!raw) return start;
    const saved = JSON.parse(raw);
    if (
      !Array.isArray(saved.customers) ||
      !Array.isArray(saved.records) ||
      !Array.isArray(saved.meetings) ||
      !Array.isArray(saved.history)
    )
      return start;
    // A member's customers and deals come from the server, never from this cache.
    return isMember(user)
      ? ({ ...start, ...saved, customers: [], history: [] } as State)
      : ({ ...start, ...saved } as State);
  } catch {
    return start;
  }
}
export function Provider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(loadSession),
    [s, setS] = useState<State>(() => load(loadSession())),
    [modal, setModal] = useState<Modal | null>(null),
    [toast, notify] = useState(""),
    [page, setPage] = useState(getPage);
  const member = isMember(user);
  useEffect(() => {
    try {
      // Server data is not cached in the browser; the rest (calendar, settings, …) is, per account.
      const kept = member ? { ...s, customers: [], history: [] } : s;
      localStorage.setItem(storageKey(user), JSON.stringify(kept));
    } catch {
      notify("브라우저 저장 공간이 부족해 변경 사항을 저장하지 못했어요.");
    }
  }, [s, user, member]);
  // A member's customers, loaded from the server each time they sign in or open the app.
  useEffect(() => {
    if (!member) return;
    let current = true;
    listCustomers().then((r) => {
      if (!current) return;
      if (r.success)
        setS((prev) => {
          // Customers added while this list was on its way stay, whether or not the list already has them.
          const listed = r.data.customers.map(fromServer);
          const ids = new Set(listed.map((c) => c.id));
          return applyAccountDemo({ ...prev, customers: [...listed, ...prev.customers.filter((c) => !ids.has(c.id))] }, listed);
        });
      else if (r.code === "UNAUTHORIZED" || r.code === "INACTIVE_USER") {
        saveSession(null);
        setUser(null);
        setS(load(null));
        notify("로그인이 만료되었어요. 다시 로그인해주세요.");
      } else notify(r.message);
    });
    return () => {
      current = false;
    };
  }, [user, member]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => notify(""), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  // shortcut: an expired token is noticed on page load and by the meeting page's call-room request;
  // when other screens call the API, send their 401 answers here too.
  useEffect(() => {
    sessionRejected().then((rejected) => {
      if (!rejected) return;
      saveSession(null);
      setUser(null);
      setS(load(null));
      setModal(null);
      notify("로그인이 만료되었어요. 다시 로그인해주세요.");
    });
  }, []);
  // Another tab signed in or out: reload so this tab shows, and sends requests as, that same account.
  useEffect(() => {
    const fn = (e: StorageEvent) => {
      if (e.key === "flipside-token" || e.key === "flipside-session" || e.key === null) location.reload();
    };
    window.addEventListener("storage", fn);
    return () => window.removeEventListener("storage", fn);
  }, []);
  useEffect(() => {
    const fn = () => setPage(getPage());
    window.addEventListener("hashchange", fn);
    return () => window.removeEventListener("hashchange", fn);
  }, []);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        setModal({ type: "search" });
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);
  const update = (fn: (s: State) => State) =>
    setS((previous) => withBriefings(fn(previous)));
  const go = (p: string) => {
    location.hash = p;
    setPage(p);
    setModal(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  return (
    <Context.Provider
      value={{
        s,
        update,
        modal,
        open: (type, id, tab) => setModal({ type, id, tab }),
        close: () => setModal(null),
        notify,
        toast,
        page,
        go,
        user,
        member,
        // Switching accounts switches the data: the demo's examples or that account's own.
        signIn: (u) => {
          saveSession(u);
          setUser(u);
          setS(load(u));
        },
        signOut: () => {
          saveSession(null);
          setUser(null);
          setModal(null);
          setS(load(null));
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export const useStore = () => useContext(Context);
