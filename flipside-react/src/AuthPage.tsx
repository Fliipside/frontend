import { useState, type FormEvent } from "react";
import { ArrowRight, AudioLines, Network, Sparkles } from "lucide-react";
import { useStore } from "./store";
import {
  codeError,
  confirmEmailCode,
  demoUser,
  findId,
  findIdErrors,
  logIn,
  loginErrors,
  requestEmailCode,
  requestPasswordReset,
  resetErrors,
  resetPassword,
  signUp,
  signupErrors,
  type SignupForm,
  type User,
} from "./auth";
import "./auth.css";

type Mode = "login" | "signup" | "find-id" | "reset";
// This popup only closes; the other "all done" popups go on to the login form.
const VERIFIED = "이메일 인증이 완료되었습니다";
const titles: Record<Mode, string> = {
  login: "로그인",
  signup: "회원가입",
  "find-id": "아이디 찾기",
  reset: "비밀번호 찾기",
};
const empty: SignupForm = {
  name: "",
  company: "",
  phone: "",
  email: "",
  code: "",
  password: "",
  confirm: "",
  agree: false,
};

// `children` sit to the right of the input: the "send code" and "confirm" buttons.
export function Field({
  id,
  label,
  error,
  children,
  ...input
}: {
  id: string;
  label: string;
  error?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <div>
        <input
          id={id}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          {...input}
        />
        {children}
      </div>
      {error && (
        <small id={`${id}-error`} role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
// The blue panel beside the login and meeting-join forms.
export function AuthBrand() {
  return (
    <aside className="auth-brand">
      <span className="brand-image">
        <img src="/brand/flipside-wordmark-no-dot.png" alt="Flipside" />
      </span>
      <div className="auth-copy">
        <h2>
          대화는 기억하고,
          <br />
          관계는 이어가요
        </h2>
        <ul>
          <li>
            <AudioLines size={17} />
            미팅·통화를 녹음하면 요구사항과 약속을 정리해요
          </li>
          <li>
            <Sparkles size={17} />
            지금 해야 할 일을 이유와 함께 추천해요
          </li>
          <li>
            <Network size={17} />
            누구를 거치면 고객을 만날 수 있는지 보여줘요
          </li>
        </ul>
      </div>
    </aside>
  );
}
export default function AuthPage() {
  const { signIn, notify, toast } = useStore();
  const [mode, setMode] = useState<Mode>("login");
  const [f, setF] = useState(empty);
  const [errors, setErrors] = useState<
    Partial<Record<keyof SignupForm, string>>
  >({});
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  // The title of the "all done" popup, or "" while it is closed.
  const [done, setDone] = useState("");
  // The address the latest code was mailed to, and the address that proved itself with a code.
  // Both are compared with the email field, so editing the email starts over by itself.
  const [sentTo, setSentTo] = useState("");
  const [verified, setVerified] = useState("");
  // The masked emails find-ID answered with; while there are any, they replace the form.
  const [found, setFound] = useState<string[]>([]);
  const email = f.email.trim();
  const sent = !!email && sentTo === email;
  const proven = !!email && verified === email;
  const set =
    (key: keyof SignupForm) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setF({
        ...f,
        [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value,
      });
  const switchTo = (next: Mode) => {
    setMode(next);
    setErrors({});
    setProblem("");
    setFound([]);
    // A signup code does not work for a reset, and the other way round.
    setSentTo("");
  };
  // Runs one mail-code request; true when it worked, otherwise the message is on screen.
  const ask = async (request: Promise<string>) => {
    setProblem("");
    setBusy(true);
    const failed = await request.finally(() => setBusy(false));
    setProblem(failed);
    return !failed;
  };
  async function sendCode() {
    const found = resetErrors(f, false);
    setErrors(found);
    if (found.email) return;
    const request = mode === "signup" ? requestEmailCode : requestPasswordReset;
    if (!(await ask(request(email)))) return;
    setSentTo(email);
    setF({ ...f, code: "" });
  }
  async function confirmCode() {
    const code = codeError(f.code);
    setErrors({ code });
    if (!code && (await ask(confirmEmailCode(email, f.code)))) {
      setVerified(email);
      setDone(VERIFIED);
    }
  }
  const enter = (result: User | string, welcome: string) => {
    if (typeof result === "string") return setProblem(result);
    signIn(result);
    notify(`${welcome}, ${result.name}님`);
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    setProblem("");
    const invalid: typeof errors =
      mode === "login"
        ? loginErrors(f.email, f.password)
        : mode === "signup"
          ? signupErrors(f)
          : mode === "find-id"
            ? findIdErrors(f.name, f.phone)
            : resetErrors(f, sent);
    if (mode === "signup" && !invalid.email && !proven)
      invalid.email = "이메일 인증을 먼저 완료해주세요.";
    setErrors(invalid);
    if (Object.keys(invalid).length) return;
    // A second click while the request is on its way would sign up twice.
    setBusy(true);
    try {
      if (mode === "login")
        enter(await logIn(f.email, f.password), "다시 만나서 반가워요");
      else if (mode === "signup") {
        const failed = await signUp(f);
        if (!failed) setDone("회원가입이 완료되었습니다");
        else {
          setProblem(failed.message);
          // The verification ran out before signing up: let the user get a new code.
          if (failed.code === "EMAIL_NOT_VERIFIED") {
            setVerified("");
            setSentTo("");
          }
        }
      } else if (mode === "find-id") {
        const result = await findId(f.name, f.phone);
        if (typeof result === "string") setProblem(result);
        else setFound(result);
      }
      else if (!sent) await sendCode();
      else if (await ask(resetPassword(f)))
        setDone("비밀번호가 변경되었습니다");
    } finally {
      setBusy(false);
    }
  }
  // Closing the "all done" popup lands on the login form with the email already filled in.
  const toLogin = () => {
    setDone("");
    setF({ ...f, code: "", password: "", confirm: "" });
    switchTo("login");
  };
  const closeDone = done === VERIFIED ? () => setDone("") : toLogin;
  const login = mode === "login";
  const phone = (
    <Field
      id="phone"
      label="휴대폰 번호"
      type="tel"
      inputMode="numeric"
      autoComplete="tel"
      placeholder="010-1234-5678"
      value={f.phone}
      onChange={set("phone")}
      error={errors.phone}
    />
  );
  return (
    <div className="auth">
      {done && (
        <dialog
          className="dialog auth-done"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={closeDone}
          aria-labelledby="auth-done-title"
        >
          <div className="dialog-body">
            <h2 id="auth-done-title">{done}</h2>
            <p>
              {done === VERIFIED
                ? "나머지 항목을 입력하고 가입을 마쳐주세요."
                : "이메일과 비밀번호로 로그인해주세요."}
            </p>
            <button className="btn primary" autoFocus onClick={closeDone}>
              {done === VERIFIED ? "확인" : "로그인하러 가기"}
            </button>
          </div>
        </dialog>
      )}
      <AuthBrand />
      <main className="auth-main">
        <form
          className={
            mode === "signup" ? "auth-card" : "auth-card auth-card-narrow"
          }
          onSubmit={submit}
          noValidate
        >
          <h1>{titles[mode]}</h1>
          {found.length > 0 && (
            <div className="auth-found" role="status">
              <p>입력한 정보와 일치하는 아이디예요.</p>
              <ul>
                {found.map((email) => (
                  <li key={email}>{email}</li>
                ))}
              </ul>
              <small>
                전체 아이디는 가입한 이메일로 보내드렸어요. 메일이 오지 않으면
                스팸함을 확인해주세요.
              </small>
            </div>
          )}
          {(mode === "signup" || (mode === "find-id" && !found.length)) && (
            // Signup keeps two fields per row; find-ID stacks name over phone.
            <div className={mode === "signup" ? "auth-row" : undefined}>
              <Field
                id="name"
                label="이름"
                autoComplete="name"
                value={f.name}
                onChange={set("name")}
                error={errors.name}
              />
              {mode === "signup" ? (
                <Field
                  id="company"
                  label="회사 또는 팀"
                  autoComplete="organization"
                  value={f.company}
                  onChange={set("company")}
                  error={errors.company}
                />
              ) : (
                phone
              )}
            </div>
          )}
          {mode === "signup" && phone}
          {mode !== "find-id" && (
            <Field
              id="email"
              label="이메일"
              type="email"
              autoComplete="email"
              placeholder="name@company.com"
              value={f.email}
              onChange={set("email")}
              error={errors.email}
            >
              {(mode === "signup" || (mode === "reset" && sent)) && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy || proven}
                  onClick={sendCode}
                >
                  {proven ? "인증 완료" : sent ? "다시 받기" : "인증번호 받기"}
                </button>
              )}
            </Field>
          )}
          {(mode === "signup" || mode === "reset") && sent && !proven && (
            <>
              <Field
                id="code"
                label="인증번호"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="메일로 받은 숫자 6자리"
                value={f.code}
                onChange={set("code")}
                error={errors.code}
              >
                {mode === "signup" && (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={confirmCode}
                  >
                    확인
                  </button>
                )}
              </Field>
              <p className="auth-hint">
                {mode === "signup" ? (
                  "메일이 오지 않으면 스팸함을 확인해주세요."
                ) : (
                  <>
                    가입된 이메일이라면 인증번호가 도착해요.
                    <br />
                    오지 않으면 스팸함을 확인해주세요.
                  </>
                )}
              </p>
            </>
          )}
          {(login || mode === "signup" || (mode === "reset" && sent)) && (
            <Field
              id="password"
              label={mode === "reset" ? "새 비밀번호" : "비밀번호"}
              type="password"
              autoComplete={login ? "current-password" : "new-password"}
              placeholder={login ? "" : "영문과 숫자를 섞어 8자 이상"}
              value={f.password}
              onChange={set("password")}
              error={errors.password}
            />
          )}
          {(mode === "signup" || (mode === "reset" && sent)) && (
            <Field
              id="confirm"
              label="비밀번호 확인"
              type="password"
              autoComplete="new-password"
              value={f.confirm}
              onChange={set("confirm")}
              error={errors.confirm}
            />
          )}
          {mode === "signup" && (
            <>
              <label className="auth-agree">
                <input
                  type="checkbox"
                  checked={f.agree}
                  onChange={set("agree")}
                  aria-invalid={!!errors.agree}
                  aria-describedby={errors.agree ? "agree-error" : undefined}
                />
                <span>
                  [필수] 개인정보 수집·이용에 동의해요. 녹음한 대화는 내가 정한
                  공유 범위 안에서만 쓰여요.
                </span>
              </label>
              {errors.agree && (
                <small id="agree-error" className="auth-error" role="alert">
                  {errors.agree}
                </small>
              )}
            </>
          )}
          {/* The toast only renders inside the app shell, so the "session expired" notice shows here. */}
          {(problem || toast) && (
            <p className="auth-problem" role="alert">
              {problem || toast}
            </p>
          )}
          {found.length ? (
            <button
              type="button"
              className="btn primary auth-submit"
              onClick={() => switchTo("login")}
            >
              로그인하러 가기
              <ArrowRight size={16} />
            </button>
          ) : (
            <button className="btn primary auth-submit" disabled={busy}>
              {
                {
                  login: "로그인",
                  signup: "가입하고 시작하기",
                  "find-id": "아이디 찾기",
                  reset: sent ? "비밀번호 변경하기" : "인증번호 받기",
                }[mode]
              }
              <ArrowRight size={16} />
            </button>
          )}
          {login ? (
            <p className="auth-find">
              <button type="button" onClick={() => switchTo("find-id")}>
                아이디 찾기
              </button>
              <button type="button" onClick={() => switchTo("reset")}>
                비밀번호 찾기
              </button>
              <button type="button" onClick={() => switchTo("signup")}>
                회원가입
              </button>
            </p>
          ) : (
            <p className="auth-switch">
              {mode === "signup" ? "이미 계정이 있나요?" : "기억나셨나요?"}
              <button type="button" onClick={() => switchTo("login")}>
                로그인으로 돌아가기
              </button>
            </p>
          )}
          <div className="auth-demo">
            <span>또는</span>
            <button
              type="button"
              className="btn"
              onClick={() => enter(demoUser, "데모로 둘러보세요")}
            >
              데모 계정으로 둘러보기
            </button>
            <small>계정 없이 예시 데이터로 먼저 둘러볼 수 있어요.</small>
          </div>
        </form>
      </main>
    </div>
  );
}
