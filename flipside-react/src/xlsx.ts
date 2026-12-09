import { unzipSync, strFromU8 } from "fflate";
import { toSheet, type Sheet } from "./customerSheet";

// An .xlsx file is a zip of XML parts. This reads the first worksheet's cell text, which is all a customer
// list needs; formulas give their saved result. Loaded only when someone picks an Excel file.
// shortcut: dates come out as Excel's serial numbers; convert them if a date column is ever imported.
export function readXlsx(bytes: Uint8Array): Sheet {
  const files = unzipSync(bytes);
  const xml = (path: string) =>
    files[path] && new DOMParser().parseFromString(strFromU8(files[path]), "application/xml");
  const book = xml("xl/workbook.xml"),
    rels = xml("xl/_rels/workbook.xml.rels");
  // The first <sheet> in the workbook, followed through its relationship to the worksheet part.
  const rid = book?.getElementsByTagName("sheet")[0]?.getAttribute("r:id");
  const target = [...(rels?.getElementsByTagName("Relationship") ?? [])]
    .find((r) => r.getAttribute("Id") === rid)
    ?.getAttribute("Target");
  const path = target ? "xl/" + target.replace(/^\/?(xl\/)?/, "") : "xl/worksheets/sheet1.xml";
  const sheet = xml(path);
  if (!sheet) throw new Error("No worksheet");
  const text = (el: Element) =>
    [...el.getElementsByTagName("t")].map((t) => t.textContent ?? "").join("");
  const shared = [...(xml("xl/sharedStrings.xml")?.getElementsByTagName("si") ?? [])].map(text);
  const rows: string[][] = [];
  for (const row of sheet.getElementsByTagName("row")) {
    // Empty rows may be left out of the file; "r" keeps each row at its own number.
    const at = Number(row.getAttribute("r")) - 1;
    const cells: string[] = [];
    for (const c of row.getElementsByTagName("c")) {
      // "C12" → column 3 (index 2); cells may skip columns that are empty.
      const letters = (c.getAttribute("r") ?? "").replace(/\d+/g, "");
      const col = letters
        ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
        : cells.length;
      const type = c.getAttribute("t"),
        v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      cells[col] = type === "s" ? shared[+v] ?? "" : type === "inlineStr" ? text(c) : v;
    }
    rows[at >= 0 ? at : rows.length] = Array.from(cells, (c) => c ?? "");
  }
  return toSheet(rows);
}
