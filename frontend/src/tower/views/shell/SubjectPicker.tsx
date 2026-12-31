// The choice of a view's subject in the left column: the current subject on a button; a click opens a list filtered as
// one types (an entry point among hundreds, a table, a process). The list is placed against the window, not inside the
// left column, so that the column's own scroll never clips or shifts it. Escape or a click outside closes it.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BODY, BORDER, INK, MONO, SECONDARY, TINT } from "../../ui/text.tsx";
import { WRAP_AT_BREAKS } from "../components.ts";
import { Breakable } from "./Breakable.tsx";

export interface SubjectOption {
  value: string;
  label: string;
  hint?: string;
}

/** Rows drawn at once: past that the filter narrows the list (a long list stays fast and readable). */
const SHOWN = 100;
const LIST_WIDTH = 440;

export function SubjectPicker({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly SubjectOption[];
  value: string | null;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [at, setAt] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const pop = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const current = options.find((o) => o.value === value);

  useLayoutEffect(() => {
    if (!open || button.current === null) return;
    const r = button.current.getBoundingClientRect();
    const top = r.bottom + 4;
    setAt({ left: r.left, top, maxHeight: Math.max(220, window.innerHeight - top - 24) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || pop.current?.contains(t)) return;
      setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (pop.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  const matching = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f === ""
      ? options
      : options.filter((o) => o.label.toLowerCase().includes(f) || (o.hint ?? "").toLowerCase().includes(f));
  }, [options, filter]);

  const choose = (v: string) => {
    setOpen(false);
    if (v !== value) onChange(v);
  };

  return (
    <div ref={box} style={{ width: "100%" }}>
      <div style={{ fontSize: 12, color: SECONDARY, marginBottom: 4 }}>{label}</div>
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((o) => !o);
          setFilter("");
        }}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "6px 10px",
          border: `1px solid ${open ? INK : BORDER}`,
          borderRadius: 8,
          background: "#ffffff",
          color: INK,
          fontSize: 12.5,
          lineHeight: "17px",
          textAlign: "left",
          cursor: "pointer",
        }}
      >
        <span style={{ flex: 1, minWidth: 0, fontFamily: MONO, ...WRAP_AT_BREAKS }}>
          <Breakable text={current?.label ?? value ?? "choisir"} />
        </span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true">
          <path d={open ? "M2 6.5l3-3 3 3" : "M2 3.5l3 3 3-3"} />
        </svg>
      </button>
      {open && at !== null && (
        <div
          ref={pop}
          style={{
            position: "fixed",
            zIndex: 50,
            left: at.left,
            top: at.top,
            width: LIST_WIDTH,
            maxHeight: Math.min(480, at.maxHeight),
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            padding: 8,
            background: "#ffffff",
            border: `1px solid ${BORDER}`,
            borderRadius: 10,
            boxShadow: "0 12px 32px rgba(18,26,56,0.14)",
          }}
        >
          <input
            // biome-ignore lint/a11y/noAutofocus: the list opens to be typed into
            autoFocus
            aria-label={`Filtrer : ${label}`}
            aria-controls={listId}
            value={filter}
            placeholder="Filtrer"
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
                button.current?.focus();
              } else if (e.key === "Enter" && matching[0] !== undefined) {
                choose(matching[0].value);
              }
            }}
            style={{
              flex: "none",
              width: "100%",
              boxSizing: "border-box",
              padding: "6px 8px",
              border: `1px solid ${BORDER}`,
              borderRadius: 6,
              fontSize: 12.5,
              color: INK,
              outline: "none",
            }}
          />
          <div
            style={{
              flex: "none",
              display: "flex",
              justifyContent: "space-between",
              padding: "8px 8px 4px",
              fontSize: 11.5,
              color: SECONDARY,
            }}
          >
            <span>
              {matching.length === options.length
                ? `${options.length} au choix`
                : `${matching.length} sur ${options.length}`}
            </span>
            {matching.length > SHOWN && <span>les {SHOWN} premiers ; filtrer pour les autres</span>}
          </div>
          <div
            id={listId}
            role="listbox"
            aria-label={label}
            className="kt-scroll"
            style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain" }}
          >
            {matching.slice(0, SHOWN).map((o) => {
              const on = o.value === value;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => choose(o.value)}
                  className="kt-row"
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "baseline",
                    gap: 12,
                    padding: "6px 8px",
                    border: 0,
                    borderRadius: 6,
                    background: on ? TINT : "transparent",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontFamily: MONO,
                      fontSize: 12,
                      lineHeight: "16px",
                      color: INK,
                      ...WRAP_AT_BREAKS,
                    }}
                  >
                    <Breakable text={o.label} />
                  </span>
                  {o.hint !== undefined && (
                    <span style={{ flex: "none", fontSize: 11.5, color: SECONDARY, whiteSpace: "nowrap" }}>
                      {o.hint}
                    </span>
                  )}
                </button>
              );
            })}
            {matching.length === 0 && (
              <div style={{ padding: "6px 8px", fontSize: 12.5, color: BODY }}>Aucun ne contient « {filter} ».</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
