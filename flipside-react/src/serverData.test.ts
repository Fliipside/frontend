import { test } from "node:test";
import assert from "node:assert/strict";
import { loadServerMemory, loadTeamData } from "./serverData";
import { withServer } from "./store";
import { initialState, type Customer } from "./model";

const ok = (data: unknown) => ({ success: true, code: "SUCCESS", data });
// Answers by path without its query string; a path missing from `replies` is a server error.
function fakeServer(replies: Record<string, unknown>) {
  const asked: string[] = [];
  const saved = new Map([["flipside-token", JSON.stringify("token")]]);
  globalThis.localStorage = {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, v),
    removeItem: (k: string) => void saved.delete(k),
  } as Storage;
  globalThis.fetch = (async (url: string) => {
    const path = decodeURIComponent(url.replace("/api/v1", ""));
    asked.push(path);
    const key = Object.keys(replies).find((k) => path === k || path.startsWith(k + "?"));
    return { json: async () => (key ? replies[key] : { success: false, code: "NOT_FOUND", message: "없음" }) };
  }) as typeof fetch;
  return asked;
}
const customer = (id: string, name: string, person: string) => ({ ...initialState().customers[0], id, name, person }) as Customer;
const interaction = (id: string, company: string, at: string, kind = "meeting") => ({
  type: "interaction", id, date: at.slice(0, 10), company, title: `${company} ${id}`, owned_by_me: true, kind, occurred_at: at,
});

test("server conversations become records with their facts, upcoming ones become meetings", async () => {
  const asked = fakeServer({
    "/calendar": ok({
      items: [
        interaction("c1", "샘플물산", "2026-12-04T01:00:00Z", "call"),
        interaction("c2", "샘플물산", "2026-12-08T05:00:00Z"),
        interaction("c3", "모르는회사", "2026-12-05T01:00:00Z"),
        interaction("c4", "샘플물산", "2026-12-20T05:30:00Z", "call"),
        { ...interaction("t1", "샘플물산", "2026-12-06T01:00:00Z"), owned_by_me: false },
        { type: "promise_due", id: "f9", date: "2026-12-14", company: "샘플물산", title: "x", owned_by_me: true, kind: null, occurred_at: null },
      ],
    }),
    "/customers/relationship-graph": ok({
      nodes: [
        { id: "f1", type: "fact", fact_type: "requirement", title: "ERP 연동 출하 관리", status: null, due_at: null },
        { id: "f2", type: "fact", fact_type: "promise", title: "사례 자료 전달", status: "done", due_at: "2026-12-03" },
        { id: "f3", type: "fact", fact_type: "promise", title: "수정 견적서 전달", status: "open", due_at: "2026-12-07" },
        { id: "f4", type: "fact", fact_type: "price_reaction", title: "할인 요청", status: null, due_at: null },
        { id: "f5", type: "fact", fact_type: "promise", title: "결재 일정 공유", status: "done", due_at: "2026-12-14" },
      ],
      edges: [
        { from: "f1", to: "c1", type: "mentioned_in" },
        { from: "f2", to: "c1", type: "mentioned_in" },
        { from: "f3", to: "c1", type: "mentioned_in" },
        { from: "f4", to: "c1", type: "mentioned_in" },
        { from: "f5", to: "c2", type: "mentioned_in" },
        { from: "f2", to: "c2", type: "resolved_in" },
      ],
    }),
  });
  const m = await loadServerMemory([customer("11", "샘플물산", "김예시")], "관리자", new Date("2026-12-10T03:00:00Z"));
  assert.deepEqual(m.records.map((r) => r.id), ["c1", "c2"], "past ones of my known customers only");
  const [call, meeting] = m.records;
  assert.equal(call.kind, "통화");
  assert.equal(call.customer, "11");
  assert.deepEqual(call.fields, { need: "ERP 연동 출하 관리", price: "할인 요청", promise: "수정 견적서 전달", timing: "", signal: "", decision: "" });
  assert.equal(call.dueDate, "2026-12-07", "the open promise wins over the kept one");
  assert.deepEqual(call.lines, [], "no transcript is made up");
  assert.deepEqual(m.done, ["c2"], "a conversation whose promise was kept");
  assert.equal(meeting.client, "김예시");
  assert.deepEqual(m.meetings, [{ id: "c4", customer: "11", title: "샘플물산 c4", date: "2026-12-20", start: "14:30", end: "", place: "통화" }]);
  assert.equal(asked.filter((p) => p.startsWith("/customers/relationship-graph")).length, 2, "one graph per company");
});
test("no calendar or no graph leaves that part empty instead of failing", async () => {
  fakeServer({});
  assert.deepEqual(await loadServerMemory([customer("11", "샘플물산", "김예시")], "관리자"), { records: [], meetings: [], done: [] });
  fakeServer({ "/calendar": ok({ items: [interaction("c1", "샘플물산", "2026-12-04T01:00:00Z")] }) });
  assert.deepEqual((await loadServerMemory([customer("11", "샘플물산", "김예시")], "관리자")).records, []);
});
test("team data lists only teammates' shared records, with their customers and transcripts", async () => {
  const shared = (record_id: string, owned_by_me = false) => ({
    record_id, owner_id: "u2", owned_by_me, owner_nickname: "관리자1", customer_id: 9,
    customer_company: "오르빗에너지", customer_name: "한태오", title: `통화 ${record_id}`, date: "2026-12-09", kind: "통화",
    fields: { need: "n", price: "p", promise: "약속", timing: "t", signal: "s", decision: "d" },
  });
  fakeServer({
    "/team/records": ok({ team_member: true, records: [shared("r1"), shared("r2"), shared("mine", true)], next_cursor: null }),
    "/team/records/u2/r1": ok({ ...shared("r1"), lines: [{ time: "00:05", speaker: "한태오", text: "안녕하세요" }, { time: "12:34", speaker: "나", text: "네" }] }),
  });
  const team = await loadTeamData();
  assert.deepEqual(team.records.map((r) => [r.id, r.duration, r.lines?.length]), [["team-u2-r1", "12:34", 2], ["team-u2-r2", "", 0]]);
  assert.deepEqual(team.customers.map((c) => [c.id, c.name, c.person, c.teammates]), [["9", "오르빗에너지", "한태오", true]]);
  fakeServer({ "/team/records": ok({ team_member: false, records: [], next_cursor: null }) });
  assert.deepEqual(await loadTeamData(), { records: [], customers: [] });
});
test("the screens see server data merged in, and teammates' data only in the team view", () => {
  const s = initialState();
  const own = s.records[0];
  const memory = {
    records: [{ ...own, id: own.id, title: "server copy" }, { ...own, id: "server-1" }],
    meetings: [{ id: "m-server", customer: own.customer, title: "예정", date: "2026-12-20", start: "10:00", end: "", place: "미팅" }],
    done: ["server-1"],
  };
  const team = { records: [{ ...own, id: "team-1", customer: "9", scope: "team" as const }], customers: [customer("9", "오르빗에너지", "한태오")] };
  const mine = withServer(s, { memory, team });
  assert.equal(mine.records.find((r) => r.id === own.id)!.title, own.title, "a demo record keeps its richer copy");
  assert.ok(mine.records.some((r) => r.id === "server-1") && !mine.records.some((r) => r.id === "team-1"));
  assert.ok(mine.meetings.some((m) => m.id === "m-server") && mine.done.includes("server-1"));
  assert.ok(!mine.customers.some((c) => c.id === "9"));
  const shared = withServer({ ...s, viewer: "team" }, { memory, team });
  assert.ok(shared.records.some((r) => r.id === "team-1") && shared.customers.some((c) => c.id === "9"));
});
