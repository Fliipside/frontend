import { uid, type Customer, type History, type State } from "./model";
import { extraColumn, showColumns } from "./customerColumns";
import { outcomeCode, stageCode, type ImportRow } from "./customerApi";
import { seedCustomers } from "./seed";

// A spreadsheet as read from a file: the first row's names, then the data rows.
// `lines`: each data row's row number in the file (header = row 1); without it, rows follow the header.
export type Sheet = { headers: string[]; rows: string[][]; lines?: number[] };
export type FieldKey =
  | "company"
  | "person"
  | "title"
  | "department"
  | "industry"
  | "phone"
  | "email"
  | "stage"
  | "outcome"
  | "amount"
  | "reason";
// Where one spreadsheet column goes: one of our fields, the customer's extra notes, or nowhere.
export type Target = FieldKey | "extra" | "skip";

export const MAX_ROWS = 1000;
// Our customer fields, with the column names people commonly use for each in Korean and English sheets.
export const fields: { key: FieldKey; label: string; required?: boolean; aliases: string[] }[] = [
  { key: "company", label: "고객사", required: true, aliases: ["고객사", "회사", "회사명", "거래처", "거래처명", "업체", "업체명", "기업", "기업명", "상호", "company", "account"] },
  { key: "person", label: "담당자", required: true, aliases: ["담당자", "담당자명", "이름", "성명", "고객명", "contact", "name"] },
  { key: "title", label: "직함", aliases: ["직함", "직급", "직책", "직위", "title", "position"] },
  { key: "department", label: "부서", aliases: ["부서", "부서명", "팀", "소속", "department", "team"] },
  { key: "industry", label: "업종", aliases: ["업종", "산업", "분야", "industry"] },
  { key: "phone", label: "연락처", aliases: ["연락처", "전화", "전화번호", "휴대폰", "핸드폰", "휴대전화", "phone", "mobile", "tel"] },
  { key: "email", label: "이메일", aliases: ["이메일", "메일", "email", "e-mail"] },
  { key: "stage", label: "관계 단계", aliases: ["관계단계", "단계", "진행단계", "영업단계", "상태", "stage", "status"] },
  { key: "outcome", label: "거래 결과", aliases: ["거래결과", "결과", "수주여부", "최근거래결과", "outcome", "result"] },
  { key: "amount", label: "거래 금액", aliases: ["거래금액", "금액", "계약금액", "매출", "amount"] },
  { key: "reason", label: "거래 사유", aliases: ["사유", "거래사유", "실패사유", "수주사유", "reason"] },
];
export const labelOf = (t: Target) =>
  t === "extra" ? "추가 정보로 보관" : t === "skip" ? "가져오지 않음" : fields.find((f) => f.key === t)!.label;

const squash = (s: string) => s.toLowerCase().replace(/[\s_\-.·/()]/g, "");
// Guesses each column's field from its name. An exact name beats a name that only contains an alias,
// a longer alias beats a shorter one, an alias at the end wins a tie ("담당자 이메일" is an email),
// and each field takes one column; the rest become extra notes.
export function autoMap(headers: string[]): Target[] {
  const scored: { col: number; key: FieldKey; score: number }[] = [];
  headers.forEach((h, col) => {
    const name = squash(h);
    if (!name) return;
    for (const f of fields)
      for (const a of f.aliases.map(squash)) {
        const score =
          name === a
            ? 100 + a.length
            : a.length >= 2 && name.includes(a)
              ? a.length + (name.endsWith(a) ? 0.5 : 0)
              : 0;
        if (score) scored.push({ col, key: f.key, score });
      }
  });
  const map: Target[] = headers.map((h) => (squash(h) ? "extra" : "skip"));
  const taken = new Set<FieldKey>(),
    done = new Set<number>();
  for (const m of scored.sort((a, b) => b.score - a.score)) {
    if (taken.has(m.key) || done.has(m.col)) continue;
    map[m.col] = m.key;
    taken.add(m.key);
    done.add(m.col);
  }
  return map;
}

// Excel saves Korean CSV as EUC-KR unless told otherwise, so UTF-8 is tried first and EUC-KR is the fallback.
export function decodeText(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}
// Reads CSV (or tab- or semicolon-separated text): quoted cells may hold separators, line breaks and "".
export function parseCsv(text: string): Sheet {
  const first = text.slice(0, text.search(/\r?\n|$/));
  const sep = [",", "\t", ";"].reduce((best, c) =>
    first.split(c).length > first.split(best).length ? c : best,
  );
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') cell += text[++i];
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return toSheet(rows);
}
// First non-empty row is the header row; empty rows are dropped (each row keeps its number in the file)
// and cells trimmed. Every column gets its own name, so no value is lost under a shared one:
// an unnamed column with data becomes "열 5", a repeated name "비고 (2)". Columns with no name and no data go.
export function toSheet(raw: string[][]): Sheet {
  const rows = Array.from(raw, (r, i) => ({
    line: i + 1,
    cells: (r ?? []).map((c) => String(c ?? "").trim()),
  })).filter((r) => r.cells.some(Boolean));
  const [head, ...data] = rows;
  const width = Math.max(0, ...rows.map((r) => r.cells.length));
  const cols = [...Array(width).keys()].filter(
    (c) => head?.cells[c] || data.some((r) => r.cells[c]),
  );
  const taken = new Set<string>();
  const headers = cols.map((c) => {
    const base = head?.cells[c] || `열 ${c + 1}`;
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base} (${n})`;
    taken.add(name);
    return name;
  });
  return {
    headers,
    rows: data.map((r) => cols.map((c) => r.cells[c] ?? "")),
    lines: data.map((r) => r.line),
  };
}

const STAGES = ["관계 형성", "제안 검토", "협상 중"];
// Free-form stage words in a sheet, folded into the app's three stages; anything else starts at the first.
export function toStage(raw: string) {
  const v = squash(raw);
  return /협상|계약|negoti/.test(v)
    ? "협상 중"
    : /제안|검토|견적|propos|review/.test(v)
      ? "제안 검토"
      : STAGES[0];
}
// Only a won or lost deal becomes a history entry; "in progress" and blanks do not.
export function toOutcome(raw: string) {
  const v = squash(raw);
  // Failure first, so "수주 실패" and "계약 무산" are failures; "계약 검토" and other unclear values stay empty.
  if (/실패|무산|드롭|불발|취소|lost|lose|fail/.test(v)) return "실패";
  return /수주|성공|계약완료|계약체결|계약성사|체결|won|win/.test(v) ? "수주" : "";
}
// Amounts in won (원), exact, as the server keeps them. "1억 2,000만", "1,800만 원", "900만원" and "1,250만 5천"
// read as written;
// "50,000원" and "₩50,000" are won; only a bare number is guessed: 100,000 or more is won, smaller is 만원.
export function toWon(raw: string) {
  const inWon = /[원₩]/.test(raw);
  const v = raw.replace(/[\s,원₩]/g, "");
  if (!v) return 0;
  const unit = (u: string, size: number) => {
    const m = v.match(new RegExp(`([\\d.]+)${u}`));
    return m ? +m[1] * size : 0;
  };
  if (/[억만천]/.test(v)) return Math.round(unit("억", 1e8) + unit("만", 1e4) + unit("천", 1e3));
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(inWon || n >= 100000 ? n : n * 1e4);
}
// The same amount in 만원, the unit the app shows.
export const toAmount = (raw: string) => Math.round(toWon(raw) / 1e4);

export type PreviewRow = {
  line: number; // The spreadsheet row number, header being row 1.
  values: Record<FieldKey, string>;
  extra: Record<string, string>;
  skip: string; // Why the row is left out, or "".
  missing: FieldKey[]; // Required fields still empty; the user can type them in.
  dropped: boolean; // The user chose to leave this row out.
};
type Known = Pick<Customer, "name" | "person"> & { email?: string };
const sameCustomer = (a: Known, b: Known) =>
  squash(a.name) === squash(b.name) &&
  squash(a.person) === squash(b.person) &&
  (!a.email || !b.email || a.email.toLowerCase() === b.email.toLowerCase());

// What the user typed into a row's empty required fields, by spreadsheet line.
export type Edits = Record<number, Partial<Record<FieldKey, string>>>;
const required = fields.filter((f) => f.required);

// What each row would become, and why a row is skipped: left out by the user, a missing required field,
// an existing customer (same company and contact, and the same email when both have one),
// or a repeat of an earlier row. Typed-in values fill the row's empty fields before any of these checks.
export function preview(
  sheet: Sheet,
  map: Target[],
  existing: Known[],
  edits: Edits = {},
  dropped: ReadonlySet<number> = new Set(),
): PreviewRow[] {
  const kept: Known[] = [];
  return sheet.rows.slice(0, MAX_ROWS).map((cells, i) => {
    const values = Object.fromEntries(fields.map((f) => [f.key, ""])) as Record<FieldKey, string>;
    const extra: Record<string, string> = {};
    map.forEach((t, col) => {
      const cell = cells[col] ?? "";
      if (t === "extra") {
        if (cell) extra[sheet.headers[col]] = cell;
      } else if (t !== "skip") values[t] = cell;
    });
    const line = sheet.lines?.[i] ?? i + 2;
    for (const [k, v] of Object.entries(edits[line] ?? {}))
      if (!values[k as FieldKey]) values[k as FieldKey] = v.trim();
    const missing = required.filter((f) => !values[f.key]).map((f) => f.key);
    const me = { name: values.company, person: values.person, email: values.email };
    const repeat = kept.findIndex((k) => sameCustomer(k, me));
    const skip = dropped.has(line)
      ? "제외했어요"
      : missing.length
        ? `${missing.map((k) => labelOf(k)).join("와 ")}가 비어 있어요`
        : existing.some((e) => sameCustomer(e, me))
          ? "이미 등록된 고객이에요"
          : repeat >= 0
            ? "파일 안에서 중복된 고객이에요"
            : "";
    if (!skip) kept.push(me);
    return { line, values, extra, skip, missing, dropped: dropped.has(line) };
  });
}

// Adds the rows that are not skipped as the user's own customers, plus a won/lost history entry where given,
// and shows the file's extra columns in the customer list so it looks like the sheet right away.
// shortcut: saved in this browser like the rest of the demo data; send to the backend import API once it exists.
export function importRows(s: State, rows: PreviewRow[]): State {
  const customers: Customer[] = [],
    history: History[] = [];
  for (const { values: v, extra, skip } of rows) {
    if (skip) continue;
    const id = uid();
    customers.push({
      ...seedCustomers[0],
      id,
      name: v.company,
      initial: v.company[0],
      person: v.person,
      role: [v.department, v.title].filter(Boolean).join(" ") || "-",
      industry: v.industry || "미분류",
      stage: toStage(v.stage),
      color: "",
      score: 1,
      need: "요구사항 확인 예정",
      price: "미확인",
      promise: "첫 미팅 일정 확인",
      timing: "미확인",
      title: "첫 미팅",
      location: null,
      phone: v.phone,
      email: v.email,
      extra,
    });
    const outcome = toOutcome(v.outcome);
    if (outcome)
      history.push({
        id: uid(),
        customer: id,
        date: s.clock.slice(0, 10),
        outcome,
        amount: toAmount(v.amount),
        note: v.reason || "가져온 거래 이력",
        scope: "private",
      });
  }
  const extras = customers.flatMap((c) => Object.keys(c.extra ?? {}).map(extraColumn));
  return {
    ...s,
    customers: [...s.customers, ...customers],
    history: [...s.history, ...history],
    columns: showColumns(s.columns, extras),
  };
}

// A made-up sheet with column names that differ from ours, for trying the import without a file.
export const sampleSheet: Sheet = {
  headers: ["거래처명", "담당자", "직급", "부서", "휴대폰", "이메일", "진행단계", "최근 거래 결과", "계약금액", "비고", "지역"],
  rows: [
    ["에버라인", "정지훈", "팀장", "유통전략팀", "010-2345-6789", "jh.jung@everline.co.kr", "제안 검토", "수주", "1,800만 원", "ERP 연동이 선정 이유", "서울"],
    ["모노스튜디오", "한소희", "실장", "브랜드팀", "010-3456-7890", "sohee@monostudio.kr", "협상중", "실패", "900만원", "예산 축소로 보류", "성수"],
    ["노바테크", "김민준", "부장", "사업개발팀", "010-1111-2222", "", "관계 형성", "", "", "기존 거래처", "판교"],
    ["한빛물산", "", "과장", "구매팀", "010-5555-6666", "buy@hanbit.com", "관계 형성", "", "", "담당자 미정", "부산"],
    ["루미나헬스", "오세린", "매니저", "디지털혁신팀", "010-7777-8888", "serin.oh@lumina.health", "신규", "진행 중", "3,000만 원", "PoC 논의 중", "대전"],
    ["에버라인", "정지훈", "팀장", "유통전략팀", "010-2345-6789", "jh.jung@everline.co.kr", "제안 검토", "", "", "중복 입력", "서울"],
  ],
};

// The rows to send to the server import, with where each came from, for a member's account.
// The server checks them again and may still skip some.
export function toServerRows(rows: PreviewRow[]): { line: number; row: ImportRow }[] {
  return rows
    .filter((r) => !r.skip)
    .map(({ line, values: v, extra }) => {
      const outcome = toOutcome(v.outcome);
      return {
        line,
        row: {
          company_name: v.company,
          name: v.person,
          industry: v.industry || null,
          department: v.department || null,
          title: v.title || null,
          phone: v.phone || null,
          email: v.email || null,
          stage: stageCode(toStage(v.stage)),
          extra,
          ...(outcome && {
            deal: { outcome: outcomeCode(outcome), amount: toWon(v.amount) || null, reason: v.reason || null },
          }),
        },
      };
    });
}
