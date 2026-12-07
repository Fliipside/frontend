import { test } from "node:test";
import assert from "node:assert/strict";
import {
  autoMap,
  decodeText,
  importRows,
  parseCsv,
  preview,
  sampleSheet,
  toAmount,
  toOutcome,
  toSheet,
  toStage,
} from "./customerSheet";
import { initialState } from "./model";

test("column names are matched to our fields, unknown ones kept as extra notes", () => {
  assert.deepEqual(autoMap(sampleSheet.headers), [
    "company", "person", "title", "department", "phone", "email", "stage", "outcome", "amount", "extra", "extra",
  ]);
  // Exact beats contains, a trailing alias wins a tie, each field takes one column, blank names are skipped.
  assert.deepEqual(autoMap(["회사명", "고객사 이름", "담당자 이메일", "Name", ""]), [
    "company", "extra", "email", "person", "skip",
  ]);
});

test("CSV: quotes, commas and line breaks inside cells, CRLF, other separators, empty rows", () => {
  const sheet = parseCsv('회사,담당자,비고\r\n"에버라인, 서울",정지훈,"두 줄\n메모 ""중요"""\r\n\r\n노바테크,김민준,\r\n');
  assert.deepEqual(sheet.headers, ["회사", "담당자", "비고"]);
  assert.deepEqual(sheet.rows, [
    ["에버라인, 서울", "정지훈", '두 줄\n메모 "중요"'],
    ["노바테크", "김민준", ""],
  ]);
  assert.deepEqual(parseCsv("회사\t담당자\n노바테크\t김민준").rows, [["노바테크", "김민준"]]);
  assert.deepEqual(parseCsv("회사;담당자\n노바테크;김민준").rows, [["노바테크", "김민준"]]);
});

test("CSV text: UTF-8 (with or without BOM) and Excel's Korean EUC-KR both decode", () => {
  const utf8 = new TextEncoder().encode("﻿회사,담당자");
  assert.equal(decodeText(utf8), "회사,담당자");
  // "회사" in EUC-KR: C8 B8 BB E7 — invalid as UTF-8, so the fallback is used.
  assert.equal(decodeText(new Uint8Array([0xc8, 0xb8, 0xbb, 0xe7])), "회사");
});

test("stage, outcome and amount are read the way people write them", () => {
  assert.equal(toStage("협상중"), "협상 중");
  assert.equal(toStage("견적 검토"), "제안 검토");
  assert.equal(toStage("신규"), "관계 형성");
  assert.equal(toOutcome("수주 완료"), "수주");
  assert.equal(toOutcome("Lost"), "실패");
  assert.equal(toOutcome("진행 중"), "");
  assert.equal(toAmount("1,800만 원"), 1800);
  assert.equal(toAmount("1억 2,000만"), 12000);
  assert.equal(toAmount("18000000"), 1800);
  assert.equal(toAmount("900"), 900);
  assert.equal(toAmount("미정"), 0);
});

test("preview skips missing required fields, existing customers and repeats in the file", () => {
  const s = initialState();
  const rows = preview(sampleSheet, autoMap(sampleSheet.headers), s.customers);
  assert.deepEqual(
    rows.map((r) => [r.line, r.skip]),
    [
      [2, ""],
      [3, ""],
      [4, "이미 등록된 고객이에요"],
      [5, "담당자가 비어 있어요"],
      [6, ""],
      [7, "파일 안에서 중복된 고객이에요"],
    ],
  );
  assert.deepEqual(rows[0].extra, { 비고: "ERP 연동이 선정 이유", 지역: "서울" });
  // Same company and contact but different emails are different people.
  const twins = toSheet([
    ["회사", "담당자", "이메일"],
    ["노바테크", "김민준", "a@nova.kr"],
    ["노바테크", "김민준", "b@nova.kr"],
  ]);
  assert.deepEqual(preview(twins, autoMap(twins.headers), []).map((r) => r.skip), ["", ""]);
});

test("importing adds the good rows as private customers with won/lost history", () => {
  const s = initialState();
  const rows = preview(sampleSheet, autoMap(sampleSheet.headers), s.customers);
  const next = importRows(s, rows);
  const added = next.customers.slice(s.customers.length);
  assert.deepEqual(added.map((c) => [c.name, c.person, c.stage]), [
    ["에버라인", "정지훈", "제안 검토"],
    ["모노스튜디오", "한소희", "협상 중"],
    ["루미나헬스", "오세린", "관계 형성"],
  ]);
  assert.equal(added[0].role, "유통전략팀 팀장");
  assert.equal(added[0].email, "jh.jung@everline.co.kr");
  const deals = next.history.slice(s.history.length);
  assert.deepEqual(deals.map((h) => [h.outcome, h.amount, h.scope]), [
    ["수주", 1800, "private"],
    ["실패", 900, "private"],
  ]);
  // Importing the same file again adds nobody.
  assert.equal(preview(sampleSheet, autoMap(sampleSheet.headers), next.customers).filter((r) => !r.skip).length, 0);
});

test("typing into a skipped row's empty field brings it back; leaving a row out skips it", () => {
  const s = initialState();
  const map = autoMap(sampleSheet.headers);
  // Line 5 (한빛물산) has no contact; line 2 (에버라인) is fine but the user leaves it out.
  const rows = preview(sampleSheet, map, s.customers, { 5: { person: " 최도윤 " } }, new Set([2]));
  const byLine = Object.fromEntries(rows.map((r) => [r.line, r]));
  assert.equal(byLine[5].skip, "");
  assert.equal(byLine[5].values.person, "최도윤");
  assert.equal(byLine[2].skip, "제외했어요");
  // With line 2 left out, its repeat on line 7 is no longer a repeat.
  assert.equal(byLine[7].skip, "");
  // Typed values only fill empty fields; they never overwrite what the file has.
  const kept = preview(sampleSheet, map, s.customers, { 3: { company: "다른회사" } });
  assert.equal(kept[1].values.company, "모노스튜디오");
  // A typed-in contact that matches an existing customer is still a duplicate.
  const dup = preview(toSheet([["회사", "담당자"], ["노바테크", ""]]), autoMap(["회사", "담당자"]), s.customers, { 2: { person: "김민준" } });
  assert.equal(dup[0].skip, "이미 등록된 고객이에요");
  assert.deepEqual(dup[0].missing, []);
});

test("importing turns on the file's extra columns in the list, once, after the ones already shown", async () => {
  const { DEFAULT_COLUMNS, extraColumns, columnLabel, showColumns } = await import("./customerColumns");
  const s = initialState();
  assert.deepEqual(s.columns, DEFAULT_COLUMNS);
  const map = autoMap(sampleSheet.headers);
  const next = importRows(s, preview(sampleSheet, map, s.customers));
  assert.deepEqual(next.columns, [...DEFAULT_COLUMNS, "extra:비고", "extra:지역"]);
  assert.deepEqual(extraColumns(next.customers, next.columns), ["extra:비고", "extra:지역"]);
  assert.equal(columnLabel("extra:지역"), "지역");
  assert.equal(columnLabel("phone"), "연락처");
  // A column the user hid stays hidden until the next import brings it again; shown ones keep their place.
  assert.deepEqual(showColumns(["extra:지역", "stage"], ["stage", "extra:비고"]), ["extra:지역", "stage", "extra:비고"]);
});

test("amounts go to the server in exact won, and the server's rows come back as the screens show them", async () => {
  const { toWon, toServerRows } = await import("./customerSheet");
  const { fromServer, dealFromServer, stageCode } = await import("./customerApi");
  assert.equal(toWon("1,250만 5천"), 12505000);
  assert.equal(toWon("12,505,000"), 12505000);
  assert.equal(toWon("1억 2,000만"), 120000000);
  assert.equal(toWon("900"), 9000000);
  assert.equal(stageCode("협상 중"), "negotiation");

  const s = initialState();
  const rows = toServerRows(preview(sampleSheet, autoMap(sampleSheet.headers), s.customers));
  assert.deepEqual(rows.map((r) => r.line), [2, 3, 6]);
  assert.deepEqual(rows[0].row, {
    company_name: "에버라인",
    name: "정지훈",
    industry: null,
    department: "유통전략팀",
    title: "팀장",
    phone: "010-2345-6789",
    email: "jh.jung@everline.co.kr",
    stage: "proposal",
    extra: { 비고: "ERP 연동이 선정 이유", 지역: "서울" },
    deal: { outcome: "won", amount: 18000000, reason: null },
  });
  assert.equal(rows[2].row.deal, undefined, "진행 중 is not a won or lost deal");

  const c = fromServer({
    customer_id: 7, company_name: "에버라인", industry: null, name: "정지훈", department: "유통전략팀",
    title: "팀장", phone: null, email: "a@b.kr", stage: "negotiation", extra: { 지역: "서울" },
  });
  assert.deepEqual([c.id, c.name, c.person, c.role, c.industry, c.stage, c.phone, c.extra], [
    "7", "에버라인", "정지훈", "유통전략팀 팀장", "미분류", "협상 중", "", { 지역: "서울" },
  ]);
  const h = dealFromServer({ deal_id: 3, customer_id: 7, outcome: "lost", amount: 9000000, reason: null, closed_on: null, create_at: "2026-12-07T01:00:00Z" });
  assert.deepEqual([h.customer, h.outcome, h.amount, h.date, h.scope], ["7", "실패", 900, "2026-12-07", "private"]);
});

test("review fixes: failed deals, explicit won, column names, row numbers", async () => {
  const { toWon } = await import("./customerSheet");
  // A failure word wins over 수주/계약; an unclear value stays empty.
  assert.equal(toOutcome("수주 실패"), "실패");
  assert.equal(toOutcome("계약 무산"), "실패");
  assert.equal(toOutcome("계약 검토"), "");
  assert.equal(toOutcome("계약 체결"), "수주");
  assert.equal(toOutcome("수주"), "수주");
  // 원 or ₩ means the number is already won; only a bare small number is 만원.
  assert.equal(toWon("50,000원"), 50000);
  assert.equal(toWon("₩50,000"), 50000);
  assert.equal(toWon("900"), 9000000);
  assert.equal(toWon("900만원"), 9000000);

  // Repeated, padded and unnamed columns each keep their own name; a column with neither name nor data goes.
  const sheet = toSheet([
    ["회사", "담당자", "비고", " 비고 ", "", ""],
    [],
    ["노바테크", "김민준", "a", "b", "c", ""],
  ]);
  assert.deepEqual(sheet.headers, ["회사", "담당자", "비고", "비고 (2)", "열 5"]);
  const [row] = preview(sheet, autoMap(sheet.headers), []);
  assert.deepEqual(row.extra, { 비고: "a", "비고 (2)": "b", "열 5": "c" });
  assert.equal(row.line, 3, "the row number in the file, after the empty row 2");
});
