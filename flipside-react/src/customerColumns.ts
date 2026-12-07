import type { Customer } from "./model";

// The customer list's optional columns. The company/contact column and the "상세 보기" button are always
// there; these the user turns on and orders. Imported spreadsheet columns join as "extra:<column name>".
export const builtInColumns = [
  { id: "stage", label: "관계 단계" },
  { id: "temperature", label: "관계 온도" },
  { id: "recent", label: "최근 대화" },
  { id: "next", label: "다음 미팅" },
  { id: "phone", label: "연락처" },
  { id: "email", label: "이메일" },
  { id: "industry", label: "업종" },
  { id: "role", label: "소속 · 직함" },
] as const;
// What the list shows before anyone changes it: the columns it always had.
export const DEFAULT_COLUMNS = ["stage", "temperature", "recent", "next"];

const EXTRA = "extra:";
export const extraColumn = (name: string) => EXTRA + name;
export const extraName = (id: string) => (id.startsWith(EXTRA) ? id.slice(EXTRA.length) : "");
export const columnLabel = (id: string) =>
  builtInColumns.find((c) => c.id === id)?.label ?? extraName(id);

// Every imported column name among these customers, in the order first seen, plus any already shown.
export function extraColumns(customers: Customer[], shown: string[]) {
  const ids = new Set<string>();
  for (const c of customers) for (const name of Object.keys(c.extra ?? {})) ids.add(extraColumn(name));
  for (const id of shown) if (extraName(id)) ids.add(id);
  return [...ids];
}
// Turns on the given columns at the end of the list, each once, leaving ones already shown where they are.
export const showColumns = (shown: string[], ids: string[]) => [...new Set([...shown, ...ids])];
