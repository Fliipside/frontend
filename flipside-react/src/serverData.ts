import type { Reply } from "./auth";
import { asMember, fromServer } from "./customerApi";
import { dateKey, type Customer, type Fields, type Meeting, type RecordItem } from "./model";

// A member's server data that the screens show next to the demo file:
//   - my conversations and their key facts (/calendar + /customers/relationship-graph)
//   - conversations teammates shared with the team (/team/records), shown in the team view

type CalendarItem = {
  type: "interaction" | "promise_due";
  id: string;
  date: string; // Korean day
  company: string;
  title: string;
  owned_by_me: boolean;
  kind: string | null; // meeting / call
  occurred_at: string | null;
};
type GraphNode = {
  id: string;
  type: string;
  title: string | null;
  fact_type: string | null;
  status: string | null;
  due_at: string | null;
};
type Graph = { nodes: GraphNode[]; edges: { from: string; to: string; type: string }[] };

const FIELD: Record<string, keyof Fields> = {
  requirement: "need",
  price_reaction: "price",
  promise: "promise",
  purchase_timing: "timing",
  buying_signal: "signal",
  decision: "decision",
};
const kstTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const shift = (day: Date, days: number) => {
  const d = new Date(day);
  d.setDate(d.getDate() + days);
  return dateKey(d);
};

export type ServerMemory = { records: RecordItem[]; meetings: Meeting[]; done: string[] };

// My conversations from the server: past ones become records (with the facts the AI kept for that
// conversation), upcoming ones become meetings. A request that fails just leaves its part out.
export async function loadServerMemory(customers: Customer[], self: string, now = new Date()): Promise<ServerMemory> {
  const calendar = await asMember<{ items: CalendarItem[] }>(
    `/calendar?from=${shift(now, -180)}&to=${shift(now, 180)}`,
  );
  if (!calendar.success) return { records: [], meetings: [], done: [] };
  const mine = calendar.data.items.filter((i) => i.type === "interaction" && i.owned_by_me && i.occurred_at);
  const past = mine.filter((i) => new Date(i.occurred_at!) <= now);
  const companies = [...new Set(past.map((i) => i.company))];
  const graphs = new Map<string, Graph>();
  await Promise.all(
    companies.map(async (company) => {
      const g = await asMember<Graph>(`/customers/relationship-graph?company=${encodeURIComponent(company)}`);
      if (g.success) graphs.set(company, g.data);
    }),
  );
  const customerOf = (company: string) => customers.find((c) => c.name === company);
  const records: RecordItem[] = [];
  const done: string[] = [];
  for (const i of past) {
    const c = customerOf(i.company);
    const graph = graphs.get(i.company);
    if (!c || !graph) continue; // no customer to file it under, or no kept memory for it
    const factIds = new Set(graph.edges.filter((e) => e.type === "mentioned_in" && e.to === i.id).map((e) => e.from));
    const facts = graph.nodes.filter((n) => n.type === "fact" && factIds.has(n.id));
    const fields: Fields = { need: "", price: "", promise: "", timing: "", signal: "", decision: "" };
    for (const f of facts) {
      const key = FIELD[f.fact_type ?? ""];
      if (key && f.title && !fields[key]) fields[key] = f.title;
    }
    // One promise per conversation drives its next action; an open one before a kept one.
    const promise =
      facts.find((f) => f.fact_type === "promise" && f.status === "open") ??
      facts.find((f) => f.fact_type === "promise");
    if (promise?.title) fields.promise = promise.title;
    if (promise?.status === "done") done.push(i.id);
    records.push({
      id: i.id,
      customer: c.id,
      title: i.title,
      date: i.date,
      duration: "", // the server keeps no length; the screens then show none
      kind: i.kind === "call" ? "통화" : "미팅",
      scope: "private",
      fields,
      dueDate: promise?.due_at ?? i.date,
      self,
      client: c.person,
      confirmed: true,
      // The server keeps the facts, not the transcript; an empty list keeps the screens from making one up.
      lines: [],
    });
  }
  const meetings: Meeting[] = mine
    .filter((i) => new Date(i.occurred_at!) > now)
    .flatMap((i) => {
      const c = customerOf(i.company);
      return c
        ? [{
            id: i.id,
            customer: c.id,
            title: i.title,
            date: i.date,
            start: kstTime.format(new Date(i.occurred_at!)),
            end: "",
            place: i.kind === "call" ? "통화" : "미팅",
          }]
        : [];
    });
  return { records, meetings, done };
}

type TeamLine = { time: string; speaker: string; text: string };
type TeamSummary = {
  record_id: string;
  owner_id: string;
  owned_by_me: boolean;
  owner_nickname: string;
  customer_id: number;
  customer_company: string;
  customer_name: string;
  title: string;
  date: string;
  kind: "미팅" | "통화";
  fields: Fields;
};
type TeamPage = { team_member: boolean; records: TeamSummary[]; next_cursor: string | null };
export type TeamData = { records: RecordItem[]; customers: Customer[] };

// What teammates shared with my team, with each record's transcript. Their customers are not in my
// list, so each comes with a customer built from the names the server sends (marked as a teammate's).
// shortcut: one detail request per record for its transcript; fine at demo size, upgrade when the
// list returns lines or the team view pages on screen.
export async function loadTeamData(): Promise<TeamData> {
  const listed: TeamSummary[] = [];
  let cursor: string | null = null;
  do {
    const query: URLSearchParams = new URLSearchParams({ limit: "50", ...(cursor ? { cursor } : {}) });
    const page: Reply<TeamPage> = await asMember<TeamPage>(`/team/records?${query}`);
    if (!page.success || !page.data.team_member) return { records: [], customers: [] };
    listed.push(...page.data.records.filter((r) => !r.owned_by_me));
    cursor = page.data.next_cursor;
  } while (cursor);
  const details = await Promise.all(
    listed.map((r) =>
      asMember<TeamSummary & { lines: TeamLine[] }>(
        `/team/records/${encodeURIComponent(r.owner_id)}/${encodeURIComponent(r.record_id)}`,
      ),
    ),
  );
  const records: RecordItem[] = [];
  const customers = new Map<string, Customer>();
  details.forEach((d, n) => {
    const r = d.success ? d.data : { ...listed[n], lines: [] };
    const id = String(r.customer_id);
    if (!customers.has(id))
      customers.set(id, {
        ...fromServer({
          customer_id: r.customer_id,
          company_name: r.customer_company,
          name: r.customer_name,
          industry: null,
          department: null,
          title: null,
          phone: null,
          email: null,
          stage: "relationship",
          extra: {},
        }),
        teammates: true,
      });
    const last = r.lines.at(-1)?.time;
    records.push({
      id: `team-${r.owner_id}-${r.record_id}`,
      customer: id,
      title: r.title,
      date: r.date,
      duration: last && /^\d+:\d{2}$/.test(last) ? last : "",
      kind: r.kind,
      scope: "team",
      fields: r.fields,
      dueDate: r.date,
      self: r.owner_nickname,
      client: r.customer_name,
      confirmed: true,
      lines: r.lines,
    });
  });
  return { records, customers: [...customers.values()] };
}
