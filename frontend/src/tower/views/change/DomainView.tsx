// « Par domaine »: who writes or reads one table, for a reader who is not a developer. One row per component, its
// screens at the left and its batch jobs at the right on one shared scale, dark for those that write. A row opens in
// place on the screens and jobs themselves, one of them opens the navy panel. No method name outside its last section.
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { IconButton } from "../../ui/controls.tsx";
import { NavyPanel } from "../../ui/panels.tsx";
import {
  BODY,
  BORDER,
  Eyebrow,
  HYPOTHESIS,
  INK,
  LINK_BLUE,
  MONO,
  NavyTitle,
  ON_NAVY,
  SECONDARY,
} from "../../ui/text.tsx";
import { CITED } from "../../words.ts";
import { codeName, fileOfKey } from "../components.ts";
import { Breakable } from "../shell/Breakable.tsx";
import {
  type Act,
  accessOf,
  actWords,
  barLabel,
  can,
  commonLine,
  counted,
  headline,
  JOB,
  type Noun,
  screenLine,
  sum,
  type TableUse,
  type UseItem,
  type UseRow,
  unsure,
  writes,
} from "./use.ts";

export const WRITES = LINK_BLUE;
export const READS = "#c5d3e8";
const NO_DOMAIN = "Sans domaine";
const CENTRE = "clamp(210px,17vw,320px)";
const PANEL = 340;
/** Room kept beside a bar for « 120, dont 45 écrivent » in 13 px. */
const LABEL = 192;
const FIRST = 8;

/** Which sides the rows have: a kind of access the application does not have leaves its room to the other. */
interface Sides {
  left: boolean;
  jobs: boolean;
}
const columnsOf = (s: Sides): string =>
  s.left && s.jobs
    ? `minmax(0,1fr) ${CENTRE} minmax(0,1fr)`
    : s.left
      ? `minmax(0,1fr) ${CENTRE}`
      : `${CENTRE} minmax(0,1fr)`;

function Bar({
  side,
  all,
  w,
  max,
  label,
  doubt,
}: {
  side: "left" | "jobs";
  all: number;
  w: number;
  /** Among those shown, the ones to be confirmed. */
  doubt: number;
  max: number;
  label: string;
}) {
  if (all === 0) return <span />;
  const size = (n: number) => ({ flex: `${n} 0 0`, minWidth: n > 0 ? 3 : 0 });
  return (
    <span
      style={{
        display: "flex",
        flexDirection: side === "left" ? "row-reverse" : "row",
        alignItems: "center",
        gap: 10,
        minWidth: 0,
      }}
    >
      <span
        data-bar={side}
        style={{
          flex: "none",
          width: `calc((100% - ${LABEL}px) * ${all / max})`,
          minWidth: 6,
          height: 16,
          display: "flex",
          flexDirection: side === "left" ? "row-reverse" : "row",
          borderRadius: side === "left" ? "3px 0 0 3px" : "0 3px 3px 0",
          overflow: "hidden",
        }}
      >
        {w > 0 && <span style={{ ...size(w), background: WRITES }} />}
        {all > w && <span style={{ ...size(all - w), background: READS }} />}
      </span>
      <span
        style={{
          fontSize: 13,
          lineHeight: "18px",
          textAlign: side === "left" ? "right" : "left",
          color: BODY,
          whiteSpace: "nowrap",
        }}
      >
        {label}
        {doubt > 0 && (
          <span
            style={{
              display: "block",
              fontSize: 12,
              lineHeight: "15px",
              color: HYPOTHESIS,
            }}
          >
            {doubt} à confirmer
          </span>
        )}
      </span>
    </span>
  );
}

function ItemLine({
  item,
  right,
  current,
  onPick,
}: {
  item: UseItem;
  right: string;
  current: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      className="kt-row"
      aria-current={current ? "true" : undefined}
      onClick={onPick}
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 12,
        width: "100%",
        boxSizing: "border-box",
        padding: "6px 10px",
        border: 0,
        borderRadius: 6,
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, lineHeight: "18px", color: INK, overflowWrap: "anywhere" }}>
        {item.title}{" "}
        {item.sub !== null && (
          <span style={{ display: "inline-block", maxWidth: "100%", color: SECONDARY, fontSize: 12 }}>
            <Breakable text={item.sub} />
          </span>
        )}
        {item.launchers !== null && item.confirmed && (
          <span style={{ display: "block", fontSize: 12, lineHeight: "16px", color: HYPOTHESIS }}>
            {item.kind === "job" ? "" : "par un "}
            {commonLine(item.launchers)}
          </span>
        )}
      </span>
      <span
        style={{ flex: "none", maxWidth: "45%", fontSize: 12.5, lineHeight: "18px", textAlign: "right", color: BODY }}
      >
        {right}
      </span>
    </button>
  );
}

function ItemList({
  title,
  items,
  rightOf,
  chosen,
  pick,
}: {
  title: string;
  items: readonly UseItem[];
  rightOf: (i: UseItem) => string;
  chosen: UseItem | null;
  pick: (i: UseItem) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <section aria-label={title} style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "0 10px 6px" }}>
        <Eyebrow>{title}</Eyebrow>
      </div>
      {shown.map((i) => (
        <ItemLine
          key={i.key}
          item={i}
          right={rightOf(i)}
          current={chosen?.key === i.key && chosen.kind === i.kind}
          onPick={() => pick(i)}
        />
      ))}
      {shown.length < items.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          style={{
            alignSelf: "flex-start",
            margin: "4px 0 0 10px",
            padding: "2px 10px",
            border: `1px solid ${BORDER}`,
            borderRadius: 999,
            background: "#ffffff",
            fontSize: 12.5,
            color: INK,
            cursor: "pointer",
          }}
        >
          + {items.length - shown.length} {items.length - shown.length > 1 ? "autres" : "autre"}
        </button>
      )}
    </section>
  );
}

const DETAIL: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
  gap: "18px 32px",
  padding: "10px 6px 18px",
};

/** Brings what has just been opened into sight: opened at the bottom of the list, it would open out of view. */
function useOpened(open: boolean) {
  const box = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const at = box.current;
    const list = at?.closest(".kt-scroll");
    if (!open || !at || !list) return;
    const [a, l] = [at.getBoundingClientRect(), list.getBoundingClientRect()];
    // 60 px: the headings stay above the rows
    if (a.bottom > l.bottom) list.scrollTop += Math.min(a.bottom - l.bottom, a.top - l.top - 60);
  }, [open]);
  return box;
}

function OpenRow({ open, children }: { open: boolean; children: ReactNode }) {
  const box = useOpened(open);
  return (
    <section ref={box} style={{ borderBottom: `1px solid ${BORDER}` }}>
      {children}
    </section>
  );
}

/** A closed group under the rows, with its own count: nothing in it is counted above. */
function Aside({
  title,
  count,
  colour,
  why,
  children,
}: {
  title: string;
  count: string;
  colour: string;
  why: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useOpened(open);
  return (
    <section ref={box} style={{ borderBottom: `1px solid ${BORDER}` }}>
      <button
        type="button"
        className="kt-row"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{
          display: "flex",
          alignItems: "baseline",
          flexWrap: "wrap",
          gap: "2px 12px",
          width: "100%",
          padding: "12px 10px",
          border: 0,
          textAlign: "left",
          cursor: "pointer",
        }}
      >
        <span style={{ fontSize: 14, lineHeight: "20px", color: colour }}>
          <span aria-hidden="true">{open ? "−" : "+"}</span> {title}
        </span>
        <span style={{ fontSize: 13, color: BODY }}>{count}</span>
      </button>
      {open && (
        <>
          <div style={{ padding: "0 10px 6px", fontSize: 13, lineHeight: 1.5, color: BODY, maxWidth: 820 }}>{why}</div>
          <div style={DETAIL}>{children}</div>
        </>
      )}
    </section>
  );
}

export function NavyLine({ label, word, doubt }: { label: string; word: string; doubt: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 12, fontSize: 13, lineHeight: "18px" }}>
      <span style={{ flex: 1, minWidth: 0, color: "#ffffff", overflowWrap: "anywhere" }}>{label}</span>
      <span style={{ flex: "none", textAlign: "right", color: ON_NAVY.text }}>
        {word}
        {doubt && <span style={{ color: ON_NAVY.hypothesis }}> · à confirmer</span>}
      </span>
    </div>
  );
}

const devLine = (label: string, text: string | null) =>
  text === null ? null : (
    <div style={{ overflowWrap: "anywhere" }}>
      <span style={{ color: ON_NAVY.eyebrow }}>{label} </span>
      <span style={{ fontFamily: MONO, fontSize: 11.5, color: ON_NAVY.mono }}>
        <Breakable text={text} />
      </span>
    </div>
  );

export function ForDevelopers({ item }: { item: UseItem }) {
  const one = (a: Act) => (
    <div key={a.key} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {item.kind !== "job" && (
        <span style={{ color: "#ffffff" }}>{a.id === null ? a.label : `${a.label} (${a.id})`}</span>
      )}
      {devLine("code", a.code === null ? null : codeName(a.code))}
      {devLine("fichier", (a.code === null ? null : fileOfKey(a.code)) ?? a.file)}
      {a.operations.length > 0 && devLine("SQL", a.operations.join(", "))}
    </div>
  );
  return (
    <details style={{ fontSize: 12.5, lineHeight: 1.5 }}>
      <summary style={{ cursor: "pointer", color: ON_NAVY.text }}>Pour le développeur</summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 10 }}>
        {item.sub !== null && item.kind !== "entry" && devLine("nom", item.sub)}
        {devLine("déclaré dans", item.file)}
        {item.program !== null && devLine("programme", codeName(item.program))}
        {item.acts.map(one)}
      </div>
    </details>
  );
}

/** The navy panel at the right of the rows: its cross, Escape, and a new choice read from the top. */
export function PanelFrame({ of, onClose, children }: { of: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new choice starts at the top of the panel
  useEffect(() => {
    box.current?.firstElementChild?.scrollTo?.({ top: 0 });
  }, [of]);
  // Escape closes the panel before the page's own Escape leaves full screen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div ref={box} style={{ flex: "none", width: PANEL, height: "100%", minHeight: 0 }}>
      <NavyPanel label="Fiche de l'élément choisi">
        <IconButton
          label="Fermer la fiche"
          onClick={onClose}
          style={{ position: "absolute", top: 14, right: 14, color: INK }}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
          </svg>
        </IconButton>
        {children}
      </NavyPanel>
    </div>
  );
}

function Panel({
  item,
  table,
  offered,
  noun,
  domainWord,
  onClose,
}: {
  item: UseItem;
  table: string;
  offered: Noun;
  noun: Noun;
  domainWord: string;
  onClose: () => void;
}) {
  const only = item.acts[0];
  const common = item.acts.flatMap((a) => (a.confirmed && a.launchers !== null ? [a.launchers] : []));
  const word = item.kind === "job" ? JOB.one : noun.one;
  return (
    <PanelFrame of={item.key} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingRight: 32, overflowWrap: "anywhere" }}>
        <Eyebrow navy>{item.kind === "entry" ? offered.one : word}</Eyebrow>
        <NavyTitle>{item.title}</NavyTitle>
        <span style={{ fontSize: 13, color: ON_NAVY.text }}>
          {domainWord} : {item.domain ?? NO_DOMAIN.toLowerCase()}
        </span>
      </div>
      {item.kind === "screen" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <Eyebrow navy>
            {counted(item.acts.length, offered)} {can(item.acts.length)} atteindre {table}
          </Eyebrow>
          {item.acts.map((a) => (
            <NavyLine key={a.key} label={a.label} {...actWords(a)} />
          ))}
        </div>
      ) : (
        only !== undefined && <NavyLine label={table} {...actWords(only)} />
      )}
      {item.through !== null && item.confirmed && (
        <div style={{ fontSize: 12.5, lineHeight: 1.5, color: ON_NAVY.text }}>
          Par un traitement qu'il demande : {item.through}.
        </div>
      )}
      {item.acts.some((a) => !a.confirmed) && (
        <div style={{ fontSize: 12.5, lineHeight: 1.5, color: ON_NAVY.text }}>
          {item.kind === "job"
            ? "Le seul chemin connu passe par un programme que beaucoup de traitements partagent. Le hub ne sait pas ce que ce programme fait pour celui-ci."
            : "« À confirmer » : le chemin passe par un traitement dont le programme est partagé par beaucoup d'autres. Le hub ne sait pas ce qu'il fait pour celui-ci."}
        </div>
      )}
      {common.length > 0 && (
        <div style={{ fontSize: 12.5, lineHeight: 1.5, color: ON_NAVY.text }}>
          {item.kind === "job" ? "" : "« À confirmer » : "}
          {item.kind === "job" ? "Le" : "le"} chemin passe par un programme commun à {Math.max(...common)} traitements.
          Le hub sait ce que ce programme peut faire dans {table}, mais pas s'il le fait pour{" "}
          {item.kind === "job" ? "celui-ci" : "celui qui est demandé ici"}. Il reste compté.
        </div>
      )}
      {item.acts.some((a) => a.confirmed && a.level === "hypothesis") && (
        <div style={{ fontSize: 12.5, lineHeight: 1.5, color: ON_NAVY.text }}>
          Un lien « à confirmer » peut aussi être une hypothèse : il est déduit du code, sans preuve directe.
        </div>
      )}
      {item.acts.some((a) => a.confirmed && a.mayWrite) && (
        <div style={{ fontSize: 12.5, lineHeight: 1.5, color: ON_NAVY.text }}>
          Une écriture existe aussi par un programme partagé : elle reste à confirmer.
        </div>
      )}
      <ForDevelopers key={item.key} item={item} />
    </PanelFrame>
  );
}

export interface ItemGroup {
  title: string;
  items: readonly UseItem[];
  /** What the right of a line says; the group's own when it differs from the drawing's. */
  right?: (i: UseItem) => string;
}
export interface AsideGroup {
  title: string;
  count: string;
  colour: string;
  why: string;
  groups: ItemGroup[];
}
export interface SideFace {
  /** Its heading and the small line under it. */
  head: string;
  note: string;
  /** The label at the end of a bar: all, and those that write. */
  label: (all: number, writers: number) => string;
  /** What it counts, for a reader who hears the row. */
  many: string;
}

/**
 * The finished drawing « Par domaine »: a sentence, then one row per domain with one or two sides on one scale, each
 * row opening in place on its elements and an element on the navy panel. What the sides are, and every word, come from
 * the caller: the same drawing says who touches a table, and what a screen touches.
 */
export function DomainRows({
  headline: said,
  cut,
  domainWord,
  rows,
  left,
  jobs,
  groupsOf,
  rightOf,
  none,
  asides,
  panel,
}: {
  headline: readonly { text: string; strong: boolean }[];
  /** The note of a list the hub cut; null when whole. */
  cut: string | null;
  domainWord: string;
  rows: readonly UseRow[];
  /** null: this subject has no such side, which leaves its room to the other. */
  left: SideFace | null;
  jobs: SideFace | null;
  groupsOf: (r: UseRow) => ItemGroup[];
  rightOf: (i: UseItem) => string;
  /** Said in place of the rows when there is none. */
  none: string | null;
  asides: readonly AsideGroup[];
  panel: (item: UseItem, onClose: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [chosen, setChosen] = useState<UseItem | null>(null);
  const grid = columnsOf({ left: left !== null, jobs: jobs !== null });
  const max = Math.max(1, ...rows.flatMap((r) => [r.left.length, r.jobs.length]));
  const heading = (side: "left" | "jobs", face: SideFace) => (
    <span style={{ display: "flex", flexDirection: "column", textAlign: side === "left" ? "right" : "left" }}>
      <span style={{ fontSize: 15, lineHeight: "20px", color: INK }}>{face.head}</span>
      <span style={{ fontSize: 12.5, lineHeight: "17px", color: SECONDARY }}>{face.note}</span>
    </span>
  );
  const pick = (i: UseItem) => setChosen((c) => (c?.key === i.key && c.kind === i.kind ? null : i));
  const list = (g: ItemGroup) =>
    g.items.length === 0 ? null : (
      <ItemList
        key={g.title}
        title={g.title}
        items={g.items}
        rightOf={g.right ?? rightOf}
        chosen={chosen}
        pick={pick}
      />
    );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, height: "100%", minHeight: 0 }}>
      <p
        data-headline=""
        style={{
          flex: "none",
          margin: 0,
          paddingRight: 40,
          fontSize: 19,
          lineHeight: 1.45,
          fontWeight: 300,
          color: INK,
        }}
      >
        {said.map((p) => (
          <span key={p.text} style={{ fontWeight: p.strong ? 400 : 300, color: p.strong ? INK : BODY }}>
            {p.text}{" "}
          </span>
        ))}
      </p>
      {cut !== null && <CutNote text={cut} />}
      <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 20 }}>
        <div className="kt-scroll" style={{ flex: 1, minWidth: 0, height: "100%", paddingRight: 6 }}>
          {rows.length > 0 && (
            <div
              style={{
                position: "sticky",
                top: 0,
                zIndex: 1,
                display: "grid",
                gridTemplateColumns: grid,
                alignItems: "end",
                padding: "4px 0 10px",
                background: "#ffffff",
                borderBottom: `1px solid ${BORDER}`,
              }}
            >
              {left !== null && heading("left", left)}
              <span style={{ fontSize: 12.5, lineHeight: "17px", color: SECONDARY, textAlign: "center" }}>
                {domainWord}
              </span>
              {jobs !== null && heading("jobs", jobs)}
            </div>
          )}
          {rows.map((r) => {
            const name = r.domain ?? NO_DOMAIN;
            const id = r.domain ?? "";
            const isOpen = open === id;
            const sides = [
              { side: "left" as const, face: left, items: r.left },
              { side: "jobs" as const, face: jobs, items: r.jobs },
            ].flatMap((s) => (s.face === null ? [] : [{ ...s, face: s.face }]));
            const bar = (side: "left" | "jobs") => {
              const s = sides.find((x) => x.side === side);
              if (s === undefined) return null;
              const w = writes(s.items);
              return (
                <Bar
                  side={side}
                  all={s.items.length}
                  w={w}
                  doubt={unsure(s.items)}
                  max={max}
                  label={s.face.label(s.items.length, w)}
                />
              );
            };
            const words = sides
              .filter((s) => s.items.length > 0)
              .map((s) => {
                const n = unsure(s.items);
                return `${s.face.label(s.items.length, writes(s.items))} (${s.face.many})${n > 0 ? `, ${n} à confirmer` : ""}`;
              });
            return (
              <OpenRow key={id} open={isOpen}>
                <button
                  type="button"
                  className="kt-row"
                  aria-expanded={isOpen}
                  aria-label={`${name} : ${words.join(", ")}`}
                  onClick={() => {
                    setOpen(isOpen ? null : id);
                    setChosen(null);
                  }}
                  style={{
                    display: "grid",
                    gridTemplateColumns: grid,
                    alignItems: "center",
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "8px 0",
                    border: 0,
                    cursor: "pointer",
                  }}
                >
                  {bar("left")}
                  <span
                    style={{
                      padding: "0 12px",
                      fontSize: 14,
                      lineHeight: "19px",
                      textAlign: "center",
                      color: r.domain === null ? SECONDARY : INK,
                      fontWeight: isOpen ? 500 : 400,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {name}
                  </span>
                  {bar("jobs")}
                </button>
                {isOpen && <div style={DETAIL}>{groupsOf(r).map(list)}</div>}
              </OpenRow>
            );
          })}
          {rows.length === 0 && none !== null && (
            <div style={{ padding: "10px 0 16px", fontSize: 13.5, color: BODY }}>{none}</div>
          )}
          {asides.map((a) => (
            <Aside key={a.title} title={a.title} count={a.count} colour={a.colour} why={a.why}>
              {a.groups.map(list)}
            </Aside>
          ))}
        </div>
        {chosen !== null && panel(chosen, () => setChosen(null))}
      </div>
    </div>
  );
}

/** Who touches a table. */
export function DomainView({
  use,
  table,
  cited,
  only,
  platform,
}: {
  use: TableUse;
  table: string;
  /** Code of the database names the table: said beside an absence. */
  cited: boolean;
  /** « Ce qui écrit »: the rows that write, their bars counting nothing else. */
  only: boolean;
  /** The rows are applications rather than declared components. */
  platform: boolean;
}) {
  const total = { left: sum(use, "left"), jobs: sum(use, "jobs") };
  const doubts = use.doubtful.left.length + use.doubtful.loose.length + use.doubtful.jobs.length;
  const cut = use.cut ? cutNote("cette table") : null;
  if (total.left + total.jobs + doubts + use.loose.length === 0)
    return cut !== null ? (
      <CutNote text={cut} />
    ) : (
      <div style={{ fontSize: 14, lineHeight: 1.5, color: BODY, paddingRight: 40 }}>
        Le hub ne relie aucun écran ni aucun traitement à {table}. Elle peut servir à du code dont il ne voit pas
        l'appel, ou qui n'a pas été lu.{cited && ` ${CITED}`}
      </div>
    );
  const rows = only
    ? use.rows
        .map((r) => ({ ...r, left: r.left.filter((i) => i.writes), jobs: r.jobs.filter((i) => i.writes) }))
        .filter((r) => r.left.length + r.jobs.length > 0)
    : use.rows;
  const face = (side: "left" | "jobs", noun: Noun, note: string): SideFace | null => {
    if (total[side] === 0) return null;
    const n = sum(use, side, only);
    return {
      head: `${counted(n, noun)}${only ? ` qui ${can(n)} écrire` : ""}`,
      note,
      label: (all, w) => (only ? (w === 0 ? "" : `${w} ${can(w)} écrire`) : barLabel(all, w, noun)),
      many: noun.many,
    };
  };
  const right = (i: UseItem) => i.domain ?? NO_DOMAIN;
  const screens = capital(use.noun.many);
  const offered = capital(use.offered.many);
  const domainWord = platform ? "Application" : "Domaine";
  const asides: AsideGroup[] = [];
  if (use.loose.length > 0)
    asides.push({
      title: `${offered} sans écran relié`,
      count: counted(use.loose.length, use.offered),
      colour: INK,
      why: "Le hub ne connaît pas l'écran d'où cela part. Rien ici n'est compté ci-dessus.",
      groups: [{ title: offered, items: use.loose }],
    });
  if (doubts > 0)
    asides.push({
      title: SHARED_ONLY,
      count: [
        use.doubtful.left.length > 0 ? counted(use.doubtful.left.length, use.noun) : null,
        use.doubtful.loose.length > 0 ? `${counted(use.doubtful.loose.length, use.offered)} sans écran` : null,
        use.doubtful.jobs.length > 0 ? counted(use.doubtful.jobs.length, JOB) : null,
      ]
        .filter((x) => x !== null)
        .join(", "),
      colour: HYPOTHESIS,
      why: "Leur seul chemin connu vers la table passe par un programme que beaucoup de traitements lancent, et qui choisit quoi faire selon le traitement reçu. Le hub ne sait pas distinguer ces cas : une partie de ces liens est sans doute fausse. Ils ne sont pas comptés ci-dessus, à la différence de ceux dont le programme n'est commun qu'à quelques traitements.",
      groups: [
        { title: screens, items: use.doubtful.left, right },
        { title: `${offered} sans écran relié`, items: use.doubtful.loose, right },
        { title: "Traitements", items: use.doubtful.jobs, right },
      ],
    });
  return (
    <DomainRows
      headline={headline(use, table, cited)}
      cut={cut}
      domainWord={domainWord}
      rows={rows}
      left={face(
        "left",
        use.noun,
        use.noun === use.offered ? "ce que l'application reçoit" : "ce que l'utilisateur voit",
      )}
      jobs={face("jobs", JOB, "lancés sans écran")}
      groupsOf={(r) => [
        { title: screens, items: r.left },
        { title: "Traitements", items: r.jobs },
      ]}
      rightOf={(i) => (i.kind === "screen" ? screenLine(i, use.offered) : accessOf(i.writes))}
      none={
        only
          ? `${use.cut ? "Dans ce qu'il a rendu, le hub" : "Le hub"} ne voit rien écrire dans ${table} de façon certaine.`
          : null
      }
      asides={asides}
      panel={(item, onClose) => (
        <Panel
          item={item}
          table={table}
          offered={use.offered}
          noun={use.noun}
          domainWord={domainWord}
          onClose={onClose}
        />
      )}
    />
  );
}

export const SHARED_ONLY = "Seulement par un programme partagé, à confirmer";
export const cutNote = (subject: string): string =>
  `Liste coupée : le hub n'a pas tout rendu pour ${subject}, ces nombres sont un minimum.`;

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function CutNote({ text }: { text: string }) {
  return (
    <div role="note" style={{ fontSize: 13, lineHeight: 1.5, color: HYPOTHESIS, paddingRight: 40 }}>
      {text}
    </div>
  );
}
