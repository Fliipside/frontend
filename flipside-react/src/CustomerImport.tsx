import { useState } from "react";
import { FileSpreadsheet, ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import { useStore } from "./store";
import { Badge } from "./ui";
import {
  autoMap,
  fields,
  importRows,
  labelOf,
  MAX_ROWS,
  parseCsv,
  decodeText,
  preview,
  sampleSheet,
  toAmount,
  toOutcome,
  toServerRows,
  toStage,
  type Edits,
  type FieldKey,
  type Sheet,
  type Target,
} from "./customerSheet";
import { fromServer, importCustomers } from "./customerApi";
import { extraColumn, showColumns } from "./customerColumns";
import "./customer-import.css";

const targets: Target[] = [...fields.map((f) => f.key), "extra", "skip"];
const steps = ["파일 선택", "항목 연결", "미리보기", "건너뛴 고객 정리"];

// "기존 고객 가져오기": read a CSV or Excel file, match its columns to our fields (guessed, then
// adjustable), check every row, let the user fill in or leave out the skipped ones,
// and add the good ones as the user's own customers.
export default function CustomerImport() {
  const { s, update, notify, go, member } = useStore();
  const [step, setStep] = useState(0);
  const [file, setFile] = useState(""),
    [sheet, setSheet] = useState<Sheet | null>(null),
    [map, setMap] = useState<Target[]>([]),
    [guess, setGuess] = useState<Target[]>([]),
    [problem, setProblem] = useState(""),
    [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false),
    // Step 4: what the user typed into skipped rows, and the rows they left out.
    [edits, setEdits] = useState<Edits>({}),
    [dropped, setDropped] = useState<Set<number>>(new Set());
  // A different file or column match changes what each row means, so earlier fixes are dropped.
  const resetFixes = () => {
    setEdits({});
    setDropped(new Set());
  };

  const load = (name: string, data: Sheet) => {
    if (!data.headers.length || !data.rows.length)
      return setProblem(
        "첫 줄에 항목 이름이, 그 아래에 고객이 한 줄 이상 있어야 해요.",
      );
    const auto = autoMap(data.headers);
    setFile(name);
    setSheet(data);
    setMap(auto);
    setGuess(auto);
    resetFixes();
    setProblem("");
    setStep(1);
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    const ext = f.name.split(".").pop()?.toLowerCase();
    if (ext === "xls")
      return setProblem(
        "예전 엑셀 형식(XLS)은 읽을 수 없어요. 엑셀에서 'XLSX로 저장'한 뒤 올려주세요.",
      );
    if (ext !== "csv" && ext !== "xlsx")
      return setProblem("CSV 또는 엑셀(XLSX) 파일을 선택해주세요.");
    setBusy(true);
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      load(
        f.name,
        ext === "csv"
          ? parseCsv(decodeText(bytes))
          : (await import("./xlsx")).readXlsx(bytes),
      );
    } catch {
      setProblem(
        "파일을 읽지 못했어요. 암호가 걸려 있거나 손상된 파일인지 확인해주세요.",
      );
    } finally {
      setBusy(false);
    }
  };

  const missing = fields.filter((f) => f.required && !map.includes(f.key));
  // The rows as the file has them, and as they stand after the user's fixes.
  const base = sheet && step >= 2 ? preview(sheet, map, s.customers) : [];
  const rows = sheet && step >= 2 ? preview(sheet, map, s.customers, edits, dropped) : [];
  const adding = rows.filter((r) => !r.skip).length;
  // Step 4 lists every row the file alone would skip, and any row a fix has made a repeat;
  // only rows with empty fields can be fixed.
  const toFix = rows.filter((r, i) => base[i].skip || r.skip);
  const asRead = new Map(base.map((r) => [r.line, r]));
  const fixable = (line: number) => (asRead.get(line)?.missing.length ?? 0) > 0;
  const type = (line: number, key: FieldKey, value: string) =>
    setEdits({ ...edits, [line]: { ...edits[line], [key]: value } });
  const drop = (line: number) => {
    const next = new Set(dropped);
    if (!next.delete(line)) next.add(line);
    setDropped(next);
  };
  const done = (added: number) => {
    const skipped = rows.length - added;
    notify(
      `고객 ${added}명을 가져왔어요.${skipped ? ` ${skipped}명은 가져오지 않았어요.` : ""}`,
    );
    go("customers");
  };
  // The demo keeps imports in this browser; a member's go to their account on the server,
  // which checks every row again and may still leave some out.
  const finish = async () => {
    if (!member) {
      update((state) => importRows(state, rows));
      return done(adding);
    }
    setSaving(true);
    const r = await importCustomers(toServerRows(rows).map((x) => x.row));
    setSaving(false);
    if (!r.success) return notify(r.message);
    const created = r.data.created.map(fromServer);
    update((state) => ({
      ...state,
      customers: [...state.customers, ...created],
      columns: showColumns(
        state.columns,
        created.flatMap((c) => Object.keys(c.extra ?? {}).map(extraColumn)),
      ),
    }));
    done(created.length);
  };

  return (
    <div className="import">
      <ol className="import-steps" aria-label="가져오기 단계">
        {steps.map((label, i) => (
          <li
            key={label}
            className={i === step ? "now" : i < step ? "done" : ""}
          >
            <span>{i + 1}</span>
            {label}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <>
          <p className="dialog-description">
            가지고 있는 고객 목록 파일을 올리면, 엑셀의 항목을 읽어 Flipside
            항목에 자동으로 연결해요.
            <br />
            항목 이름이 달라도 다음 단계에서 직접 고칠 수 있어요.
          </p>
          <label className="dropzone">
            <FileSpreadsheet size={28} />
            <b>{busy ? "파일을 읽는 중…" : "고객 목록 파일 선택"}</b>
            <span>
              CSV, XLSX · 첫 줄은 항목 이름 · 최대 {MAX_ROWS.toLocaleString()}명
            </span>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              disabled={busy}
              onChange={(e) => {
                pick(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {problem && (
            <p className="form-error" role="alert">
              {problem}
            </p>
          )}
          <div className="info-note">
            {member
              ? "가져온 고객은 내 계정에 저장되고, 나에게만 보여요."
              : "데모 계정이라 이 브라우저에만 저장돼요. 로그인하면 내 계정에 저장할 수 있어요."}
          </div>
          <div className="dialog-footer">
            <button
              className="btn"
              disabled={busy}
              onClick={() => load("예시 고객 목록.xlsx", sampleSheet)}
            >
              <Sparkles size={15} />
              예시 파일로 해보기
            </button>
          </div>
        </>
      )}

      {step === 1 && sheet && (
        <>
          <p className="dialog-description">
            <b>{file}</b>에서 항목 {sheet.headers.length}개, 고객{" "}
            {sheet.rows.length.toLocaleString()}줄을 읽었어요.
            <br />
            엑셀 항목이 Flipside의 어떤 항목인지 확인해주세요. 맞지 않는 항목은
            추가 정보로 보관하거나 빼면 돼요.
          </p>
          <div className="table-wrap import-map">
            <table>
              <thead>
                <tr>
                  <th>엑셀 항목</th>
                  <th>첫 번째 값</th>
                  <th>Flipside 항목</th>
                </tr>
              </thead>
              <tbody>
                {sheet.headers.map((h, col) => (
                  <tr key={col}>
                    <td>
                      <b>{h || `(이름 없는 ${col + 1}번째 항목)`}</b>
                    </td>
                    <td className="import-sample">
                      {sheet.rows.find((r) => r[col])?.[col] || "—"}
                    </td>
                    <td>
                      <div className="import-pick">
                        <select
                          aria-label={`${h} 연결`}
                          value={map[col]}
                          onChange={(e) => {
                            resetFixes();
                            setMap(
                              map.map((t, i) =>
                                i === col ? (e.target.value as Target) : t,
                              ),
                            );
                          }}
                        >
                          {targets.map((t) => (
                            <option
                              key={t}
                              value={t}
                              // A field takes one column; extra notes and skipping can repeat.
                              disabled={
                                t !== map[col] &&
                                t !== "extra" &&
                                t !== "skip" &&
                                map.includes(t)
                              }
                            >
                              {labelOf(t)}
                              {fields.find((f) => f.key === t)?.required
                                ? " (필수)"
                                : ""}
                            </option>
                          ))}
                        </select>
                        {map[col] === guess[col] &&
                          guess[col] !== "extra" &&
                          guess[col] !== "skip" && (
                            <small className="import-auto">자동 연결</small>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {missing.length > 0 && (
            <p className="form-error" role="alert">
              {missing.map((f) => f.label).join("와 ")} 항목을 연결해야 가져올
              수 있어요.
            </p>
          )}
          <div className="dialog-footer">
            <button className="btn" onClick={() => setStep(0)}>
              <ArrowLeft size={15} />
              다른 파일 선택
            </button>
            <button
              className="btn primary"
              disabled={missing.length > 0}
              onClick={() => setStep(2)}
            >
              미리보기
              <ArrowRight size={15} />
            </button>
          </div>
        </>
      )}

      {step === 2 && sheet && (
        <>
          <div className="import-summary">
            <span className="add">
              추가 <b>{adding}</b>명
            </span>
            <span className="skip">
              건너뜀 <b>{rows.length - adding}</b>명
            </span>
            {sheet.rows.length > MAX_ROWS && (
              <small>
                한 번에 {MAX_ROWS.toLocaleString()}명까지 가져와요. 나머지는
                파일을 나눠 올려주세요.
              </small>
            )}
          </div>
          <div className="table-wrap import-preview">
            <table>
              <thead>
                <tr>
                  <th>줄</th>
                  <th>고객사 / 담당자</th>
                  <th>연락처</th>
                  <th>관계 단계</th>
                  <th>거래</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const v = r.values,
                    outcome = toOutcome(v.outcome),
                    extras = Object.keys(r.extra);
                  return (
                    <tr key={r.line} className={r.skip ? "skipped" : ""}>
                      <td className="import-line">{r.line}</td>
                      <td>
                        <b>{v.company || "—"}</b>
                        <small>
                          {[v.person, v.department, v.title]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </small>
                        {extras.length > 0 && (
                          <small
                            className="import-extra"
                            title={extras
                              .map((k) => `${k}: ${r.extra[k]}`)
                              .join("\n")}
                          >
                            추가 정보 {extras.length}개
                          </small>
                        )}
                      </td>
                      <td>
                        {v.phone || "—"}
                        {v.email && <small>{v.email}</small>}
                      </td>
                      <td>{toStage(v.stage)}</td>
                      <td>
                        {outcome ? (
                          <>
                            <Badge
                              tone={outcome === "수주" ? "green" : "orange"}
                            >
                              {outcome}
                            </Badge>
                            {toAmount(v.amount) > 0 && (
                              <small>
                                {toAmount(v.amount).toLocaleString()}만 원
                              </small>
                            )}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        {r.skip ? (
                          <>
                            <Badge tone="orange">건너뜀</Badge>
                            <small>{r.skip}</small>
                          </>
                        ) : (
                          <Badge tone="green">추가</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="dialog-footer">
            <button className="btn" onClick={() => setStep(1)}>
              <ArrowLeft size={15} />
              항목 연결로
            </button>
            {toFix.length ? (
              <button className="btn primary" onClick={() => setStep(3)}>
                건너뛴 {toFix.length}명 정리하기
                <ArrowRight size={15} />
              </button>
            ) : (
              <button className="btn primary" disabled={!adding || saving} onClick={finish}>
                고객 {adding}명 가져오기
              </button>
            )}
          </div>
        </>
      )}

      {step === 3 && sheet && (
        <>
          <p className="dialog-description">
            빈칸을 채우면 함께 가져오고, 필요 없는 고객은 제외하면 돼요.
            <br />
            이미 등록된 고객과 파일 안의 중복은 두 번 생기지 않도록 가져오지 않아요.
          </p>
          <div className="import-summary">
            <span className="add">
              추가 <b>{adding}</b>명
            </span>
            <span className="skip">
              가져오지 않음 <b>{rows.length - adding}</b>명
            </span>
          </div>
          <div className="table-wrap import-fix">
            <table>
              <thead>
                <tr>
                  <th>줄</th>
                  <th>고객사</th>
                  <th>담당자</th>
                  <th>상태</th>
                  <th>처리</th>
                </tr>
              </thead>
              <tbody>
                {toFix.map((r) => {
                  const empty = asRead.get(r.line)?.missing ?? [];
                  // A required field the file left empty becomes an input; the rest stay as read.
                  const cell = (key: FieldKey) =>
                    empty.includes(key) ? (
                      <input
                        value={edits[r.line]?.[key] ?? ""}
                        onChange={(e) => type(r.line, key, e.target.value)}
                        placeholder={`${labelOf(key)} 입력`}
                        aria-label={`${r.line}번째 줄 ${labelOf(key)}`}
                        maxLength={key === "company" ? 100 : 50}
                        disabled={r.dropped}
                      />
                    ) : (
                      <b>{r.values[key]}</b>
                    );
                  return (
                    <tr key={r.line} className={r.skip ? "skipped" : ""}>
                      <td className="import-line">{r.line}</td>
                      <td>{cell("company")}</td>
                      <td>{cell("person")}</td>
                      <td>
                        {r.dropped ? (
                          <Badge tone="gray">제외</Badge>
                        ) : r.skip ? (
                          <>
                            <Badge tone="orange">건너뜀</Badge>
                            <small>{r.skip}</small>
                          </>
                        ) : (
                          <Badge tone="green">추가</Badge>
                        )}
                      </td>
                      <td>
                        {fixable(r.line) ? (
                          <button className="btn small" onClick={() => drop(r.line)}>
                            {r.dropped ? "되살리기" : "제외"}
                          </button>
                        ) : (
                          <small>중복이라 가져오지 않아요</small>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="dialog-footer">
            <button className="btn" onClick={() => setStep(2)}>
              <ArrowLeft size={15} />
              미리보기로
            </button>
            <button className="btn primary" disabled={!adding || saving} onClick={finish}>
              고객 {adding}명 가져오기
            </button>
          </div>
        </>
      )}
    </div>
  );
}
