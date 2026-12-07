import { useEffect, useRef, useState } from "react";
import { Columns3, RotateCcw } from "lucide-react";
import { useStore } from "./store";
import {
  builtInColumns,
  columnLabel,
  DEFAULT_COLUMNS,
  extraColumns,
} from "./customerColumns";
import "./customer-list.css";

// "표시 항목": which columns the customer list shows. A column turned on joins at the end.
// Imported spreadsheet columns appear here by their own names.
export default function ColumnPicker() {
  const { s, update } = useStore();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // A click outside the panel or Escape closes it.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const shown = s.columns;
  const set = (columns: string[]) => update((state) => ({ ...state, columns }));
  const toggle = (id: string) =>
    set(shown.includes(id) ? shown.filter((x) => x !== id) : [...shown, id]);
  const extras = extraColumns(s.customers, shown);
  const option = (id: string) => (
    <label className="column-option" key={id}>
      <input type="checkbox" checked={shown.includes(id)} onChange={() => toggle(id)} />
      {columnLabel(id)}
    </label>
  );

  return (
    <div className="column-picker" ref={box}>
      <button
        className="btn"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <Columns3 size={16} />
        표시 항목
      </button>
      {open && (
        <div className="column-panel" role="dialog" aria-label="표시 항목">
          <p className="column-group">기본 항목</p>
          {builtInColumns.map((c) => option(c.id))}
          {extras.length > 0 && (
            <>
              <p className="column-group">가져온 항목</p>
              {extras.map(option)}
            </>
          )}
          <button className="column-reset" onClick={() => set(DEFAULT_COLUMNS)}>
            <RotateCcw size={14} />
            기본값으로
          </button>
        </div>
      )}
    </div>
  );
}
