export type User = { name: string; email: string; company: string };
export type SignupForm = User & {
  phone: string;
  // The 6-digit number mailed to prove the email (signup) or to allow a new password (reset).
  code: string;
  password: string;
  confirm: string;
  agree: boolean;
};
type Errors<T> = Partial<Record<keyof T, string>>;

const emailOk = (email: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
export const demoUser: User = {
  name: "이지원",
  email: "demo@flipside.app",
  company: "Flipside 영업팀",
};

// The backend's rule: a mobile number, with or without hyphens or spaces (010-1234-5678).
const phoneDigits = (phone: string) => phone.replace(/[\s-]/g, "");
const phoneError = (phone: string) =>
  /^01\d{8,9}$/.test(phoneDigits(phone))
    ? ""
    : "010-1234-5678 형식으로 입력해주세요.";

export function loginErrors(email: string, password: string) {
  const errors: Errors<{ email: string; password: string }> = {};
  if (!emailOk(email)) errors.email = "이메일 형식을 확인해주세요.";
  if (!password) errors.password = "비밀번호를 입력해주세요.";
  return errors;
}
export function signupErrors(f: SignupForm) {
  const errors: Errors<SignupForm> = {};
  if (!f.name.trim()) errors.name = "이름을 입력해주세요.";
  if (!f.company.trim()) errors.company = "회사 또는 팀 이름을 입력해주세요.";
  if (phoneError(f.phone)) errors.phone = phoneError(f.phone);
  if (!emailOk(f.email)) errors.email = "이메일 형식을 확인해주세요.";
  if (!f.agree)
    errors.agree = "개인정보 수집·이용에 동의해야 가입할 수 있어요.";
  return { ...errors, ...passwordErrors(f) };
}
// The same rule for a first password (signup) and a new one (reset).
function passwordErrors(f: SignupForm) {
  const errors: Errors<SignupForm> = {};
  if (
    f.password.length < 8 ||
    !/[A-Za-z]/.test(f.password) ||
    !/\d/.test(f.password)
  )
    errors.password = "영문과 숫자를 섞어 8자 이상으로 만들어주세요.";
  if (f.confirm !== f.password) errors.confirm = "비밀번호가 서로 달라요.";
  return errors;
}
export const codeError = (code: string) =>
  /^\d{6}$/.test(code.trim()) ? "" : "메일로 받은 숫자 6자리를 입력해주세요.";

export function findIdErrors(name: string, phone: string) {
  const errors: Errors<{ name: string; phone: string }> = {};
  if (!name.trim()) errors.name = "가입할 때 적은 이름을 입력해주세요.";
  if (phoneError(phone)) errors.phone = phoneError(phone);
  return errors;
}
// Before the code is sent only the email is checked; after that, the code and the new password too.
export function resetErrors(f: SignupForm, sent: boolean) {
  const errors: Errors<SignupForm> = {};
  if (!emailOk(f.email)) errors.email = "이메일 형식을 확인해주세요.";
  if (!sent) return errors;
  if (codeError(f.code)) errors.code = codeError(f.code);
  return { ...errors, ...passwordErrors(f) };
}

// Every backend answer, success or failure, has this shape; `message` is Korean and safe to show.
export type Reply<T> =
  | { success: true; data: T }
  | { success: false; code: string; message: string };
// `company` is missing while the server still runs a backend from before that field existed.
type ApiUser = { id: string; email: string; nickname: string; company?: string };
const TOKEN = "flipside-token";
// What a request gets when the signed-in account changed (sign-out, or another tab signing in) before
// its failure came back: that failure belongs to the old account, so it must not act on the new one —
// above all, an old "expired" answer must not sign the new account out.
export const ACCOUNT_CHANGED = {
  success: false,
  code: "ACCOUNT_CHANGED",
  message: "계정이 바뀌어 반영하지 않았어요.",
} as const;

// The path is relative on purpose: Nginx (production) and the Vite proxy (dev) forward /api to the backend.
export async function call<T>(
  path: string,
  body?: unknown,
  token?: string,
  // GET without a body and POST with one, unless said otherwise (PATCH, DELETE).
  method = body ? "POST" : "GET",
): Promise<Reply<T>> {
  // Sent as the stored account (not, say, a fresh login's token that is not stored yet).
  const asStored = !!token && read<string | null>(TOKEN, null) === token;
  try {
    const res = await fetch(`/api/v1${path}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const reply: Reply<T> = await res.json();
    if (!reply.success && asStored && read<string | null>(TOKEN, null) !== token) return ACCOUNT_CHANGED;
    return reply;
  } catch {
    // No network, the backend is down, or the answer was not JSON (a proxy error page).
    return {
      success: false,
      code: "NETWORK",
      message: "서버에 연결할 수 없어요. 잠시 후 다시 시도해주세요.",
    };
  }
}

// Resolves the signed-in User, or the message to show when it failed.
export async function logIn(
  email: string,
  password: string,
): Promise<User | string> {
  const login = await call<{ access_token: string }>("/auth/login", {
    email: email.trim(),
    password,
  });
  if (!login.success) return login.message;
  // Login returns only a token, so the name comes from a second call.
  const token = login.data.access_token;
  const me = await call<ApiUser>("/auth/me", undefined, token);
  if (!me.success) return me.message;
  try {
    localStorage.setItem(TOKEN, JSON.stringify(token));
  } catch {
    // Storage blocked: the session simply lasts until the tab closes.
  }
  // Accounts created before the company field existed have none.
  return {
    name: me.data.nickname,
    email: me.data.email,
    company: me.data.company ?? "",
  };
}
// Resolves null when the account was created, or the failure: the page shows `message`, and
// `code` "EMAIL_NOT_VERIFIED" tells it the 30-minute verification ran out and must be redone.
// It does not sign in: the user logs in with the new account on the login screen.
export async function signUp(form: SignupForm) {
  const signup = await call<ApiUser>("/auth/signup", {
    email: form.email.trim(),
    password: form.password,
    // One name field fills both: the nickname is shown in the app, the name is matched by find-ID.
    nickname: form.name.trim(),
    name: form.name.trim(),
    phone: phoneDigits(form.phone),
    company: form.company.trim(),
  });
  return signup.success ? null : signup;
}
// The four mail-code calls resolve "" on success, or the message to show when it failed.
const said = async (reply: Promise<Reply<unknown>>) => {
  const r = await reply;
  return r.success ? "" : r.message;
};
// Signup: mail a code to the address, then prove it. Only a proven address can sign up.
export const requestEmailCode = (email: string) =>
  said(call("/auth/email-verification/request", { email: email.trim() }));
export const confirmEmailCode = (email: string, code: string) =>
  said(
    call("/auth/email-verification/confirm", {
      email: email.trim(),
      code: code.trim(),
    }),
  );
// Reset: the server answers the same whether or not the address has an account, so nobody can probe for members.
export const requestPasswordReset = (email: string) =>
  said(call("/auth/password-reset/request", { email: email.trim() }));
export const resetPassword = (f: SignupForm) =>
  said(
    call("/auth/password-reset/confirm", {
      email: f.email.trim(),
      code: f.code.trim(),
      new_password: f.password,
    }),
  );
// True only when the server rejects the saved token (expired, or the account was deactivated).
// A demo session has no token, and a network failure is not a rejection, so both stay signed in.
export async function sessionRejected() {
  const token = read<string | null>(TOKEN, null);
  if (!token) return false;
  const me = await call<ApiUser>("/auth/me", undefined, token);
  return (
    !me.success && (me.code === "UNAUTHORIZED" || me.code === "INACTIVE_USER")
  );
}
// Resolves the masked email of every matching account (the full address is mailed to each),
// or the message to show when it failed: no match, too many tries, or no server.
export async function findId(
  name: string,
  phone: string,
): Promise<string[] | string> {
  const found = await call<{ emails: string[] }>("/auth/find-id", {
    name: name.trim(),
    phone: phoneDigits(phone),
  });
  return found.success ? found.data.emails : found.message;
}

// A pass into one call room: where to connect and with what. It expires in 10 minutes and is never stored.
type Pass = { url: string; token: string };
export type Meeting = Pass & { invite_code: string; invite_expires_in: number };

// Invite codes are 8 characters without the look-alikes 0, O, 1, I and L; people may type them
// in lowercase or with spaces and hyphens, which the server also forgives.
export const normalizeInviteCode = (raw: string) =>
  raw.replace(/[\s-]/g, "").toUpperCase();
export const inviteCodeError = (raw: string) =>
  /^[2-9A-HJKMNP-Z]{8}$/.test(normalizeInviteCode(raw))
    ? ""
    : "초대코드 8자리를 확인해주세요.";

// Only a signed-in account can open a meeting; the answer carries the host's pass and the invite code.
export async function createMeeting() {
  const token = read<string | null>(TOKEN, null);
  if (!token)
    return {
      success: false as const,
      code: "DEMO",
      message: "미팅은 로그인한 계정으로 만들 수 있어요.",
    };
  return call<Meeting>("/livekit/meetings", {}, token);
}
// A signed-in member joins under their own name; a guest must give one.
export function joinMeeting(code: string, name?: string) {
  const token = read<string | null>(TOKEN, null);
  return call<Pass>(
    "/livekit/meetings/join",
    { invite_code: normalizeInviteCode(code), ...(name ? { name: name.trim() } : {}) },
    token ?? undefined,
  );
}
// A guest who signs in from the join page comes back to the meeting page's invite-code popup
// with the code they typed; this tab remembers it until the meeting page takes it.
const JOIN_AFTER_LOGIN = "flipside-join-after-login";
export function rememberJoinAfterLogin(code: string) {
  try {
    sessionStorage.setItem(JOIN_AFTER_LOGIN, normalizeInviteCode(code));
  } catch {
    // Storage blocked: after signing in the member opens the popup by hand.
  }
}
// Reading leaves the note in place (React may render twice); forgetJoinAfterLogin removes it.
export function joinAfterLogin() {
  try {
    return sessionStorage.getItem(JOIN_AFTER_LOGIN);
  } catch {
    return null;
  }
}
export function forgetJoinAfterLogin() {
  try {
    sessionStorage.removeItem(JOIN_AFTER_LOGIN);
  } catch {
    // Nothing was stored.
  }
}

const read = <T>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
};
export const loadSession = () => read<User | null>("flipside-session", null);
// The login token of a real account; a demo session has none, which is how the app tells them apart.
export const authToken = () => read<string | null>(TOKEN, null);
export function saveSession(user: User | null) {
  try {
    if (user) localStorage.setItem("flipside-session", JSON.stringify(user));
    else {
      localStorage.removeItem("flipside-session");
      localStorage.removeItem(TOKEN);
    }
  } catch {
    // Storage blocked: the session simply lasts until the tab closes.
  }
}
