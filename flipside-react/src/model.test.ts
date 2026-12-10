import { test } from "node:test";
import assert from "node:assert/strict";
import {
  initialState,
  newRecord,
  latest,
  visibleRecords,
  visibleHistory,
  answer,
  collectCalls,
  withBriefings,
  validateMeeting,
  durationMinutes,
} from "./model";
test("new conversations drive memory and are excluded from the team view until shared", () => {
  let s = initialState();
  const r = newRecord(s, "nova", "budget", "미팅", "private")!;
  s.records.unshift(r);
  assert.equal(latest(s, "nova")?.id, r.id);
  assert.match(answer(s, "nova", "예산"), /3,600/);
  assert.equal(Object.keys(r.fields).length, 6);
  s.viewer = "team";
  assert.ok(!visibleRecords(s).some((x) => x.id === r.id));
  assert.doesNotMatch(answer(s, "nova", "예산"), /3,600/);
  assert.equal(visibleHistory(s, "green").length, 0);
  r.scope = "team";
  assert.match(answer(s, "nova", "예산"), /3,600/);
});
test("call collection obeys selected contacts, toggle, viewer and daily deduplication", () => {
  let s = initialState();
  s.contacts = ["nova"];
  s = collectCalls(s);
  assert.equal(s.records.length, 4);
  assert.equal(s.records[0].customer, "nova");
  assert.equal(collectCalls(s).records.length, 4);
  s.auto = false;
  assert.equal(collectCalls(s).records.length, 4);
  s.auto = true;
  s.viewer = "team";
  s.clock = "2026-10-22T13:00";
  assert.equal(collectCalls(s).records.length, 4);
  s.viewer = "me";
  assert.equal(collectCalls(s).records.length, 5);
});
test("meeting validation catches impossible dates and reversed times", () => {
  const m = {
    title: "고객 미팅",
    customer: "nova",
    date: "2026-10-21",
    start: "14:00",
    end: "15:00",
    place: "온라인",
  };
  assert.equal(validateMeeting(m), "");
  assert.ok(validateMeeting({ ...m, end: "13:00" }));
  assert.ok(validateMeeting({ ...m, date: "2026-02-30" }));
  assert.ok(validateMeeting({ ...m, title: " " }));
});
test("briefings activate only in the 30 minute window and do not duplicate", () => {
  let s = initialState();
  assert.equal(withBriefings(s).briefings.length, 0);
  s.clock = "2026-10-21T13:30";
  s = withBriefings(s);
  assert.deepEqual(s.briefings, ["m0"]);
  assert.deepEqual(withBriefings(s).briefings, ["m0"]);
});
test("record source keys deduplicate and invalid customers are rejected", () => {
  const s = initialState();
  assert.equal(newRecord(s, "unknown", "budget", "미팅", "private"), null);
  const r = newRecord(
    s,
    "nova",
    "budget",
    "미팅",
    "team",
    undefined,
    "sample",
  )!;
  s.records.push(r);
  assert.equal(
    newRecord(s, "nova", "budget", "미팅", "team", undefined, "sample"),
    null,
  );
});

test("the account sample connects only matching customers to its conversations and scheduled meetings", async () => {
  const { applyAccountDemo } = await import("./accountDemo");
  const { memberState, recommendationEvidence, transcript } = await import("./model");
  const state = memberState();
  const serverCustomers = initialState().customers.slice(0, 3).map((customer, index) => ({
    ...customer,
    id: String(index + 100),
    email: ["erp@nova.example", "operations@green.example", "service-planning@bloom.example"][index],
  }));
  assert.equal(applyAccountDemo(state, serverCustomers.slice(1)), state);
  const seeded = applyAccountDemo({ ...state, customers: serverCustomers }, serverCustomers);
  assert.equal(visibleRecords(seeded).filter((record) => record.kind === "미팅").length, 3);
  assert.equal(visibleRecords(seeded).filter((record) => record.kind === "통화").length, 3);
  assert.equal(seeded.records.filter((record) => !seeded.done.includes(record.id) && !seeded.confirmed.includes(record.id)).length, 3);
  assert.equal(seeded.done.length, 1);
  assert.equal(seeded.confirmed.length, 2);
  assert.equal(seeded.meetings.length, 2);
  assert.equal(new Set(seeded.records.map((record) => record.introPath?.[1])).size, 3);
  for (const record of seeded.records) {
    assert.equal(transcript(record).length, 6);
    assert.ok(transcript(record).includes(recommendationEvidence(record)));
  }
  for (const meeting of seeded.meetings) {
    const record = seeded.records.find((record) => record.id === meeting.actionRecordId)!;
    assert.equal(record.actionTitle, meeting.title);
    assert.equal(record.customer, meeting.customer);
    assert.equal(record.dueDate, meeting.date);
  }
  assert.equal(applyAccountDemo(seeded, serverCustomers), seeded);
});

test("people are shown by name and title and addressed naturally", async () => {
  const { splitPerson, honorific } = await import("./model");
  assert.deepEqual(splitPerson("정수현 솔루션팀 매니저"), { name: "정수현", title: "솔루션팀 매니저" });
  assert.deepEqual(splitPerson("김민준"), { name: "김민준", title: "" });
  assert.equal(honorific("정수현 솔루션팀 매니저"), "정수현 매니저님");
  assert.equal(honorific("윤하늘 이사"), "윤하늘 이사님");
  assert.equal(honorific("오지훈 본부장"), "오지훈 본부장님");
  assert.equal(honorific("김민준"), "김민준 님");
});
test("record durations in either stored format read as whole minutes", () => {
  for (const [stored, shown] of [
    ["32분 18초", "32분"],
    ["24분 18초 · 샘플", "24분"],
    ["12:34", "13분"],
    ["00:20", "1분"],
    ["5분", "5분"],
  ])
    assert.equal(durationMinutes(stored), shown, stored);
});
