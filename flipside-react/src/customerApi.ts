import { ACCOUNT_CHANGED, authToken, call, type Reply } from "./auth";
import type { Customer, History } from "./model";
import { seedCustomers } from "./seed";

// The backend stores codes; the app shows Korean labels.
const STAGES = { relationship: "관계 형성", proposal: "제안 검토", negotiation: "협상 중" } as const;
type StageCode = keyof typeof STAGES;
export const stageCode = (label: string) =>
  (Object.entries(STAGES).find(([, l]) => l === label)?.[0] ?? "relationship") as StageCode;
const OUTCOMES = { won: "수주", lost: "실패" } as const;
type OutcomeCode = keyof typeof OUTCOMES;
export const outcomeCode = (label: string): OutcomeCode => (label === "수주" ? "won" : "lost");

export type ServerCustomer = {
  customer_id: number;
  company_name: string;
  industry: string | null;
  name: string;
  department: string | null;
  title: string | null;
  phone: string | null;
  email: string | null;
  stage: StageCode;
  extra: Record<string, string>;
};
type ServerDeal = {
  deal_id: number;
  customer_id: number;
  outcome: OutcomeCode;
  amount: number | null; // won
  reason: string | null;
  closed_on: string | null;
  create_at: string;
};
// What the screens send when adding or changing a customer.
export type CustomerFields = {
  company_name: string;
  name: string;
  industry?: string | null;
  department?: string | null;
  title?: string | null;
  phone?: string | null;
  email?: string | null;
  stage?: StageCode;
  extra?: Record<string, string>;
};
export type ImportRow = CustomerFields & {
  deal?: { outcome: OutcomeCode; amount: number | null; reason: string | null };
};

// A server customer in the shape the screens use. Relationship memory fields the backend does not
// keep yet (need, price, promise, …) start at the same placeholders as a newly added customer.
export function fromServer(c: ServerCustomer): Customer {
  return {
    ...seedCustomers[0],
    id: String(c.customer_id),
    name: c.company_name,
    initial: c.company_name[0],
    person: c.name,
    role: [c.department, c.title].filter(Boolean).join(" ") || "-",
    industry: c.industry || "미분류",
    stage: STAGES[c.stage] ?? STAGES.relationship,
    color: "",
    score: 1,
    need: "요구사항 확인 예정",
    price: "미확인",
    promise: "첫 미팅 일정 확인",
    timing: "미확인",
    title: "첫 미팅",
    location: null,
    phone: c.phone ?? "",
    email: c.email ?? "",
    extra: c.extra ?? {},
  };
}
// A deal as the 수주·실패 이력 tab shows it: 만원, and the closing day or else the day it was recorded.
export function dealFromServer(d: ServerDeal): History {
  return {
    id: `deal-${d.deal_id}`,
    customer: String(d.customer_id),
    date: d.closed_on ?? d.create_at.slice(0, 10),
    outcome: OUTCOMES[d.outcome],
    amount: Math.round((d.amount ?? 0) / 10000),
    note: d.reason ?? "",
    scope: "private",
  };
}

// A request as the signed-in member. If the account changes before the answer comes (sign-out, or another
// tab signing in), the answer belongs to the old account and never lands in the new one's data:
//   account unchanged            → the answer as it is
//   changed, a save that worked  → "saved to the previous account", so nobody repeats it (an import, say)
//   changed, anything else       → ACCOUNT_CHANGED (a read, or a failed save; never an old "expired")
export async function asMember<T>(path: string, body?: unknown, method?: string): Promise<Reply<T>> {
  const who = authToken();
  const r = await call<T>(path, body, who ?? undefined, method);
  if (authToken() === who) return r;
  const save = body !== undefined || method !== undefined;
  return r.success && save
    ? {
        success: false,
        code: "ACCOUNT_CHANGED_AFTER_SAVE",
        message: "이전 계정에 저장됐어요. 계정이 바뀌어 이 화면에는 표시하지 않았어요.",
      }
    : ACCOUNT_CHANGED;
}
export const listCustomers = () => asMember<{ customers: ServerCustomer[] }>("/customers");
export const createCustomer = (fields: CustomerFields) =>
  asMember<ServerCustomer>("/customers", fields);
export const updateCustomer = (id: string, changes: Partial<CustomerFields>) =>
  asMember<ServerCustomer>(`/customers/${id}`, changes, "PATCH");
export const deleteCustomer = (id: string) =>
  asMember<null>(`/customers/${id}`, undefined, "DELETE");
export const importCustomers = (customers: ImportRow[]) =>
  asMember<{ created: ServerCustomer[]; skipped: { index: number; reason: string }[] }>(
    "/customers/import",
    { customers },
  );
export const listDeals = (id: string) => asMember<{ deals: ServerDeal[] }>(`/customers/${id}/deals`);
export const addDeal = (id: string, deal: { outcome: OutcomeCode; amount: number; reason: string }) =>
  asMember<ServerDeal>(`/customers/${id}/deals`, deal);
