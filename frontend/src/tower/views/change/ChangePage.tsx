// Ce qu'un changement touche (VIEWS-BRIEF 8.4, decision 13): from one table, the screens and requests that reach it,
// the code that accesses it grouped by component (or by application), the batch jobs, and the tables linked to it.
// A choice lights what leads to it in blue and what it reaches in teal; its sheet takes the left column's place.
import type { ViewCell } from "@kanopai/server/contract";
import { type ReactNode, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { type Loaded, useRunView, useWholeView } from "../../api/hooks.ts";
import { rowsOf, type ViewResult } from "../../api/mcp.ts";
import { useTower } from "../../context.tsx";
import { explorerPath } from "../../paths.ts";
import { Await, Empty } from "../../ui/Await.tsx";
import { Segmented } from "../../ui/controls.tsx";
import { BODY, BORDER, Eyebrow, HYPOTHESIS, INK, LINK_BLUE, MONO, SECONDARY } from "../../ui/text.tsx";
import { CALLS_ONLY, CITED, levelWord } from "../../words.ts";
import { isRef } from "../cells.ts";
import { codeName, usePlatformComponents } from "../components.ts";
import { Breakable } from "../shell/Breakable.tsx";
import { CALLED_BY, CALLS, CHOSEN, DIMMED } from "../shell/look.ts";
import { SubjectPicker } from "../shell/SubjectPicker.tsx";
import { ViewShell } from "../shell/ViewShell.tsx";
import { DomainView, READS, WRITES } from "./DomainView.tsx";
import {
  type ChangeLayers,
  type ChangeRole,
  type Chosen,
  type CodeGroup,
  changeLayers,
  commonPrefix,
  confirmedRows,
  type Doubtful,
  type Entry,
  groupsOfEntry,
  itemId,
  litBy,
  type ReachLayer,
  readReachRows,
} from "./layers.ts";
import { CLASS_PITCH, classH, jobH, jobName, MONO_LINE, MORE_H, requestH, screenH, stack } from "./rows.ts";
import { accessOf, can, certaintyOf, citedBy, commonLine, noWriter, readTableUse } from "./use.ts";

const TITLE = "Ce qu'un changement touche";
const LINE = "#cdd5e4";
const MAX_TABLES = 12;
const MAX_SCREENS = 5;

/** The long lists of the drawing; what does not fit the card opens whole in the sheet. */
export type ListKind = "requests" | "screens" | "groups" | "jobs" | "doubtful";

// columns of the drawing (mockup: requests, code, batch jobs, data)
const AX = 0;
const AW = 276;
const BX = AX + AW + 36;
const BW = 240;
const CX = BX + BW + 32;
const CW = 220;
const DX = CX + CW + 32;
const DW = 200;
const WIDTH = DX + DW;
const BUS_A = AX + AW + 14;
const FEED = BX - 12;
const BUS_B = BX + BW + 14;
const BUS_C = CX + CW + 14;
const Y0 = 152;
const TABLE_H = 64;
export const colourOf = (r: ChangeRole): string =>
  r === "up" ? CALLED_BY : r === "down" ? CALLS : r === "chosen" ? CHOSEN : LINE;
export const opacityOf = (r: ChangeRole): number => (r === "dim" ? DIMMED : 1);

export interface GroupBox {
  group: CodeGroup;
  y: number;
  h: number;
  shown: { name: string; count: number }[];
  more: number;
}

function stackGroups(groups: readonly CodeGroup[], first: number, rest: number): GroupBox[] {
  let y = Y0;
  return groups.map((g, i) => {
    const shown = g.classes.slice(0, i === 0 ? first : rest);
    const listed = shown.reduce((t, c) => t + c.count, 0);
    const more = g.methods - listed;
    const h = 62 + shown.reduce((t, c) => t + classH(c.name), 0) + (more > 0 ? CLASS_PITCH : 0) + 10;
    const box = { group: g, y, h, shown, more };
    y += h + 12;
    return box;
  });
}

export const bottomOf = (boxes: readonly GroupBox[]): number => {
  const last = boxes[boxes.length - 1];
  return last === undefined ? Y0 : last.y + last.h;
};

/**
 * The group cards that fit above `limit`: fewer classes per card first, then the last groups left out (they open in
 * the sheet), so that no card is ever cut by the edge of the drawing.
 */
export function placeGroups(groups: readonly CodeGroup[], limit: number): { boxes: GroupBox[]; hidden: number } {
  let boxes: GroupBox[] = [];
  for (const [first, rest] of [
    [6, 3],
    [4, 2],
    [3, 1],
  ] as const) {
    boxes = stackGroups(groups, first, rest);
    if (bottomOf(boxes) <= limit) return { boxes, hidden: 0 };
  }
  let kept = boxes.filter((b) => b.y + b.h <= limit - MORE_H);
  if (kept.length === 0) kept = boxes.slice(0, 1);
  return { boxes: kept, hidden: groups.length - kept.length };
}

export function MoreButton({
  left,
  top,
  onClick,
  children,
}: {
  left: number;
  top: number;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        position: "absolute",
        left,
        top,
        padding: "2px 10px",
        border: `1px solid ${BORDER}`,
        borderRadius: 999,
        background: "#ffffff",
        fontSize: 12.5,
        color: INK,
        cursor: "pointer",
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </button>
  );
}

/** After a zero: it is what the hub sees. */
const SEEN = ", à ce que voit le hub";
/** « , 3 peuvent y écrire, dont 1 à confirmer », beside a figure; a zero is what the hub sees. */
const writing = (n: number, unsure: number): string =>
  n === 0 ? ", aucune écriture vue" : `, ${n} ${can(n)} y écrire${someUnsure(unsure, n)}`;
/** « , dont 5 à confirmer », beside a figure. */
const someUnsure = (n: number, all: number): string =>
  n === 0 ? "" : n < all ? `, dont ${n} à confirmer` : ", à confirmer";
/** « peut écrire, à confirmer », in a list. */
const accessWord = (e: Entry): string => `${accessOf(e.writes)}${e.launchers === null ? "" : ", à confirmer"}`;

interface Wire {
  id: string;
  d: string;
  role: ChangeRole;
  dashed: boolean;
  head: [number, number] | null;
}

function Drawing({
  layers,
  writers,
  roles,
  choose,
  showList,
  scale,
  limit,
}: {
  layers: ChangeLayers;
  writers: boolean;
  roles: Map<string, ChangeRole>;
  choose: (c: Chosen) => void;
  showList: (l: ListKind) => void;
  scale: number;
  /** The height of the card, in the drawing's own units: every list stops above it. */
  limit: number;
}) {
  const role = (id: string): ChangeRole => roles.get(id) ?? "rest";
  const requests = layers.requests.filter((r) => r.writes === writers);
  const screens = stack(
    layers.screens.length > MAX_SCREENS + 1 ? layers.screens.slice(0, MAX_SCREENS) : layers.screens,
    Y0,
    4,
    Number.POSITIVE_INFINITY,
    screenH,
  );
  const moreScreens = layers.screens.length - screens.shown.length;
  const screensEnd = screens.end + (moreScreens > 0 ? 26 : 0) + (layers.screens.length > 0 ? 12 : 0);
  const reqTop = screensEnd + 26;
  const prefix = commonPrefix(requests.map((r) => r.label));
  const reqs = stack(requests, reqTop, 0, limit, (r) => requestH(r.label.slice(prefix.length)));
  const { boxes, hidden: hiddenGroups } = placeGroups(layers.groups, limit);
  const boxOf = new Map(boxes.map((b) => [b.group.name, b]));
  const anchor = (b: GroupBox) => b.y + 22;
  const tableY = Y0;
  const tyCode = tableY + 22;
  const tyJobs = tableY + 44;
  const jobTop = Y0 + 48;
  const tablesTop = tableY + TABLE_H + 24;
  const jobs = stack(layers.jobs, jobTop, 8, limit, jobH);
  const tableRoom = Math.floor((limit - tablesTop - 26) / 22);
  const shownTables =
    layers.referencedBy.length <= Math.min(MAX_TABLES, tableRoom)
      ? layers.referencedBy
      : layers.referencedBy.slice(
          0,
          Math.max(3, Math.min(MAX_TABLES, Math.floor((limit - tablesTop - 26 - MORE_H) / 22))),
        );

  const wires: Wire[] = [];
  for (const { item: r, y: top, h } of reqs.shown) {
    const y = top + h / 2;
    const groups = groupsOfEntry(layers, r);
    const own = [...groups][0];
    const b = own === undefined ? undefined : boxOf.get(own);
    const id = itemId("request", r.key);
    wires.push({
      id,
      d: b === undefined ? `M${AX + AW + 2} ${y}H${BUS_A}` : `M${AX + AW + 2} ${y}H${BUS_A}V${anchor(b)}H${BX - 1}`,
      role: role(id),
      dashed: r.level === "hypothesis" || r.launchers !== null,
      head: b === undefined ? null : [BX, anchor(b)],
    });
  }
  for (const b of boxes) {
    const id = itemId("group", b.group.name);
    if (b.group.access > 0) {
      wires.push({
        id,
        d: `M${BX + BW} ${anchor(b)}H${BUS_B}V${tyCode}H${DX - 1}`,
        role: role(id),
        dashed: false,
        head: [DX, tyCode],
      });
    } else {
      // a group whose methods only call into another group: a line on the left, into that group
      const target = [...b.group.reaches].map((n) => boxOf.get(n)).find((x) => x !== undefined);
      if (target !== undefined) {
        const ey = target.y + target.h - 20;
        wires.push({
          id,
          d: `M${BX} ${anchor(b)}H${FEED}V${ey}H${BX - 1}`,
          role: role(id),
          dashed: false,
          head: [BX, ey],
        });
      }
    }
  }
  for (const { item: j, y, h } of jobs.shown) {
    const id = itemId("job", j.key);
    wires.push({
      id,
      d: `M${CX + CW} ${y + h / 2}H${BUS_C}V${tyJobs}H${DX - 1}`,
      role: role(id),
      dashed: j.level === "hypothesis" || j.launchers !== null,
      head: [DX, tyJobs],
    });
  }

  const height = Math.max(
    reqs.end + (reqs.shown.length < requests.length ? MORE_H : 0),
    bottomOf(boxes) + (hiddenGroups > 0 ? MORE_H : 0),
    jobs.end + (jobs.shown.length < layers.jobs.length ? MORE_H : 0),
    tablesTop + 26 + shownTables.length * 22 + (shownTables.length < layers.referencedBy.length ? MORE_H : 0),
  );
  const tableRole = role(itemId("table", layers.table.key));
  const sorted = [...wires].sort(
    (a, b) => Number(a.role !== "rest" && a.role !== "dim") - Number(b.role !== "rest" && b.role !== "dim"),
  );
  const f = layers.figures;
  const entriesCut = layers.cut.has("entry");
  // a list cut by the hub gives a minimum; a zero there says nothing, so it is not written as one
  const atLeast = (n: number, cut: boolean): string => (cut ? (n === 0 ? "?" : `${n}+`) : String(n));
  const figures: { x: number; n: string; text: string }[] = [
    {
      x: AX,
      n: atLeast(f.requests, entriesCut),
      text: `${f.requests > 1 ? `${layers.words.many} y mènent` : `${layers.words.one} y mène`}${f.requests === 0 ? SEEN : writing(f.writers, f.unsureWriters)}`,
    },
    {
      x: BX,
      n: atLeast(f.access, layers.cut.has("access")),
      text: `${f.access > 1 ? `${layers.code.many} y accèdent` : `${layers.code.one} y accède`}${f.accessIn !== null ? `, dans ${f.accessIn}` : ""}`,
    },
    {
      x: CX,
      n: atLeast(f.jobs, entriesCut),
      text: `${f.jobs > 1 ? "traitements y mènent" : "traitement y mène"}${f.jobs === 0 ? SEEN : writing(f.jobWriters, f.unsureJobWriters)}`,
    },
    {
      x: DX,
      n: atLeast(f.referencing, layers.cut.has("table")),
      text:
        f.referencing > 1
          ? "tables la référencent"
          : f.referencing === 1
            ? "table la référence"
            : "table connue pour la référencer",
    },
  ];
  const pick = (c: Chosen) => () => choose(c);

  return (
    <div style={{ width: WIDTH * scale, height: height * scale, position: "relative", margin: "0 auto" }}>
      <div style={{ position: "absolute", width: WIDTH, height, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
        {figures.map((fig) => (
          <div key={fig.x} style={{ position: "absolute", left: fig.x, top: 0, width: 220 }}>
            <div style={{ fontSize: 30, fontWeight: 300, lineHeight: "36px", color: INK }}>{fig.n}</div>
            <div style={{ marginTop: 6, fontSize: 13, lineHeight: "18px", color: BODY }}>{fig.text}</div>
          </div>
        ))}
        <div style={{ position: "absolute", left: 0, top: 88, width: WIDTH, height: 1, background: BORDER }} />
        {[
          { x: AX, t: `Écrans et ${layers.words.many}` },
          { x: BX, t: `Code · ${layers.groups.length} ${layers.groups.length > 1 ? "groupes" : "groupe"}` },
          { x: CX, t: `Traitements · ${atLeast(layers.jobs.length, entriesCut)}` },
          { x: DX, t: "Données" },
        ].map((h) => (
          <Eyebrow key={h.x} style={{ position: "absolute", left: h.x, top: 106 }}>
            {h.t}
          </Eyebrow>
        ))}
        <div style={{ position: "absolute", left: AX, top: 126, fontSize: 12.5, color: BODY }}>
          {layers.screens.length === 0
            ? layers.cut.has("screen")
              ? "écrans non lus"
              : "aucun écran relié"
            : `${atLeast(layers.screens.length, layers.cut.has("screen"))} ${layers.screens.length > 1 ? "écrans" : "écran"}`}
        </div>
        <div style={{ position: "absolute", left: CX, top: 126, fontSize: 12.5, color: BODY }}>
          {layers.jobs.length > 0 ? "Lancés sans écran" : entriesCut ? "traitements non lus" : "aucun traitement vu"}
        </div>

        <svg
          aria-hidden="true"
          width={WIDTH}
          height={height}
          style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}
        >
          {sorted.map((w) => {
            const c = w.role === "rest" || w.role === "dim" ? (w.dashed ? "#e0a77f" : LINE) : colourOf(w.role);
            return (
              <g key={w.id} opacity={opacityOf(w.role)}>
                <path
                  d={w.d}
                  fill="none"
                  stroke={c}
                  strokeWidth={w.role === "rest" || w.role === "dim" ? 1 : 1.6}
                  strokeDasharray={w.dashed ? "4 3" : undefined}
                />
                {w.head !== null && (
                  <path
                    d={`M${w.head[0]} ${w.head[1]}l-6 -3.5v7z`}
                    fill={w.role === "rest" || w.role === "dim" ? "#b9c3da" : c}
                  />
                )}
              </g>
            );
          })}
        </svg>

        {moreScreens > 0 && (
          <MoreButton left={AX} top={screens.end} onClick={() => showList("screens")}>
            + {moreScreens} autres écrans
          </MoreButton>
        )}
        {screens.shown.map(({ item: s, y, h }) => {
          const id = itemId("screen", s.key);
          const r = role(id);
          return (
            <button
              key={s.key}
              type="button"
              aria-pressed={r === "chosen"}
              onClick={pick({ kind: "screen", key: s.key })}
              style={{
                position: "absolute",
                left: AX,
                top: y,
                height: h,
                maxWidth: AW,
                boxSizing: "border-box",
                padding: "0 8px",
                display: "flex",
                alignItems: "center",
                gap: 6,
                border: `${r === "chosen" ? 1.5 : 1}px solid ${r === "rest" || r === "dim" ? BORDER : colourOf(r)}`,
                borderRadius: 4,
                background: "#ffffff",
                fontFamily: MONO,
                fontSize: 11.5,
                lineHeight: `${MONO_LINE}px`,
                color: INK,
                opacity: opacityOf(r),
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <svg
                width="11"
                height="9"
                viewBox="0 0 11 9"
                fill="none"
                stroke="#8a94ad"
                aria-hidden="true"
                style={{ flex: "none" }}
              >
                <rect x="0.5" y="0.5" width="10" height="6.5" rx="1" />
                <path d="M3.5 8.5h4" />
              </svg>
              <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                <Breakable text={s.label} />
              </span>
            </button>
          );
        })}
        <div
          style={{
            position: "absolute",
            left: AX,
            top: screensEnd,
            width: AW,
            display: "flex",
            gap: 12,
            fontSize: 12.5,
            color: BODY,
          }}
        >
          {prefix !== "" && <span style={{ fontFamily: MONO, fontSize: 11.5, color: SECONDARY }}>{prefix}</span>}
          <span>
            {atLeast(requests.length, entriesCut)} {requests.length > 1 ? layers.words.many : layers.words.one} qui{" "}
            {can(requests.length)} {writers ? "écrire" : "lire"}
          </span>
        </div>
        {reqs.shown.map(({ item: q, y, h }) => {
          const id = itemId("request", q.key);
          const r = role(id);
          return (
            <button
              key={q.key}
              type="button"
              aria-pressed={r === "chosen"}
              aria-label={q.label}
              onClick={pick({ kind: "request", key: q.key })}
              style={{
                position: "absolute",
                left: AX,
                top: y,
                height: h,
                width: AW,
                padding: 0,
                display: "flex",
                alignItems: "center",
                gap: 8,
                border: 0,
                background: "transparent",
                fontFamily: MONO,
                fontSize: 11.5,
                lineHeight: `${MONO_LINE}px`,
                color: r === "chosen" ? CHOSEN : INK,
                opacity: opacityOf(r),
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  flex: "none",
                  width: 7,
                  height: 7,
                  boxSizing: "border-box",
                  borderRadius: "50%",
                  background: q.writes ? "#4a5675" : "#ffffff",
                  border: "1.2px solid #4a5675",
                }}
              />
              <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                <Breakable text={q.label.slice(prefix.length)} />
              </span>
            </button>
          );
        })}
        {reqs.shown.length < requests.length && (
          <MoreButton left={AX + 12} top={reqs.end + 5} onClick={() => showList("requests")}>
            + {requests.length - reqs.shown.length} autres
          </MoreButton>
        )}
        {hiddenGroups > 0 && (
          <MoreButton left={BX} top={bottomOf(boxes) + 8} onClick={() => showList("groups")}>
            + {hiddenGroups} {hiddenGroups > 1 ? "autres groupes" : "autre groupe"}
          </MoreButton>
        )}
        {jobs.shown.length < layers.jobs.length && (
          <MoreButton left={CX} top={jobs.end + 2} onClick={() => showList("jobs")}>
            + {layers.jobs.length - jobs.shown.length} autres
          </MoreButton>
        )}

        {boxes.map((b) => {
          const id = itemId("group", b.group.name);
          const r = role(id);
          return (
            <button
              key={b.group.name}
              type="button"
              aria-pressed={r === "chosen"}
              aria-label={b.group.name}
              onClick={pick({ kind: "group", key: b.group.name })}
              style={{
                position: "absolute",
                left: BX,
                top: b.y,
                width: BW,
                height: b.h,
                padding: "12px 14px",
                boxSizing: "border-box",
                display: "flex",
                flexDirection: "column",
                alignItems: "stretch",
                textAlign: "left",
                background: "#ffffff",
                border: `${r === "chosen" ? 2 : 1}px solid ${r === "rest" || r === "dim" ? BORDER : colourOf(r)}`,
                borderRadius: 10,
                opacity: opacityOf(r),
                cursor: "pointer",
              }}
            >
              <span style={{ fontSize: 15, lineHeight: "20px", color: INK }}>{b.group.name}</span>
              <span style={{ marginTop: 2, fontSize: 12, lineHeight: "16px", color: BODY }}>
                {b.group.access > 0
                  ? `${b.group.methods} ${b.group.methods > 1 ? layers.code.many : layers.code.one}, ${b.group.access} y ${b.group.access > 1 ? "accèdent" : "accède"}`
                  : `${b.group.methods} ${b.group.methods > 1 ? `${layers.code.many} mènent` : `${layers.code.one} mène`} à ${[...b.group.reaches].join(", ")}`}
              </span>
              <span style={{ height: 14 }} />
              {b.shown.map((c) => (
                <span
                  key={c.name}
                  style={{
                    height: classH(c.name),
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontFamily: MONO,
                    fontSize: 11.5,
                    lineHeight: `${MONO_LINE}px`,
                    color: INK,
                  }}
                >
                  <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                    <Breakable text={c.name} />
                  </span>
                  <span style={{ flex: "none", width: 22, textAlign: "right", fontFamily: "inherit", color: BODY }}>
                    {c.count}
                  </span>
                </span>
              ))}
              {b.more > 0 && (
                <span style={{ height: CLASS_PITCH, fontSize: 12, lineHeight: `${CLASS_PITCH}px`, color: SECONDARY }}>
                  + {b.more} dans {b.more > 1 ? "d'autres classes" : "une autre classe"}
                </span>
              )}
            </button>
          );
        })}

        {jobs.shown.map(({ item: j, y, h }) => {
          const id = itemId("job", j.key);
          const r = role(id);
          const hyp = j.level === "hypothesis" || j.launchers !== null;
          return (
            <button
              key={j.key}
              type="button"
              aria-pressed={r === "chosen"}
              aria-label={j.label}
              onClick={pick({ kind: "job", key: j.key })}
              style={{
                position: "absolute",
                left: CX,
                top: y,
                width: CW,
                height: h,
                padding: "5px 10px",
                boxSizing: "border-box",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: 2,
                textAlign: "left",
                background: "#ffffff",
                border: `${r === "chosen" ? 1.5 : 1}px ${hyp && (r === "rest" || r === "dim") ? "dashed" : "solid"} ${
                  r === "rest" || r === "dim" ? (hyp ? "#c9d1e1" : BORDER) : colourOf(r)
                }`,
                borderRadius: 6,
                opacity: opacityOf(r),
                cursor: "pointer",
              }}
            >
              <span
                style={{
                  fontFamily: MONO,
                  fontSize: 11.5,
                  lineHeight: `${MONO_LINE}px`,
                  color: INK,
                  overflowWrap: "anywhere",
                }}
              >
                <Breakable text={jobName(j)} />
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: SECONDARY }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: 6,
                    height: 6,
                    boxSizing: "border-box",
                    borderRadius: "50%",
                    background: j.writes ? "#4a5675" : "#ffffff",
                    border: "1.2px solid #4a5675",
                  }}
                />
                {jobName(j) !== j.label && `${j.label} · `}
                {accessWord(j)}
                {j.launchers === null && j.hops !== null && ` · ${j.hops} ${j.hops > 1 ? "sauts" : "saut"}`}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          aria-pressed={tableRole === "chosen"}
          aria-label={layers.table.name}
          onClick={pick({ kind: "table", key: layers.table.key })}
          style={{
            position: "absolute",
            left: DX,
            top: tableY,
            width: DW,
            height: TABLE_H,
            padding: "10px 14px",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 4,
            textAlign: "left",
            background: "#ffffff",
            border: `${tableRole === "chosen" || tableRole === "rest" ? 1.5 : 1.5}px solid ${
              tableRole === "up" ? CALLED_BY : tableRole === "down" ? CALLS : CHOSEN
            }`,
            borderRadius: 8,
            boxShadow: tableRole === "chosen" ? "0 6px 18px rgba(233,4,30,0.12)" : "none",
            cursor: "pointer",
          }}
        >
          <span
            style={{
              fontFamily: MONO,
              fontSize: 15,
              color: tableRole === "down" ? CALLS : CHOSEN,
              overflowWrap: "break-word",
            }}
          >
            {layers.table.name}
          </span>
          <span style={{ fontSize: 12, color: BODY }}>table de départ</span>
        </button>
        <div
          style={{
            position: "absolute",
            left: DX,
            top: tablesTop,
            width: DW,
            display: "flex",
            justifyContent: "space-between",
            opacity: tableRole === "dim" ? DIMMED : 1,
          }}
        >
          <Eyebrow>La référencent</Eyebrow>
          <span style={{ fontSize: 12, color: SECONDARY }}>
            {layers.referencedBy.length} {layers.referencedBy.length > 1 ? "tables" : "table"}
          </span>
        </div>
        {shownTables.map((t, i) => (
          <div
            key={t}
            style={{
              position: "absolute",
              left: DX + 12,
              top: tablesTop + 26 + i * 22,
              fontFamily: MONO,
              fontSize: 11.5,
              lineHeight: "18px",
              color: INK,
              opacity: roles.size > 0 && tableRole !== "rest" && tableRole !== "chosen" ? DIMMED : 1,
              whiteSpace: "nowrap",
            }}
          >
            {t}
          </div>
        ))}
        {shownTables.length < layers.referencedBy.length && (
          <MoreButton
            left={DX + 12}
            top={tablesTop + 30 + shownTables.length * 22}
            onClick={() => {
              if (tableRole !== "chosen") choose({ kind: "table", key: layers.table.key });
            }}
          >
            + {layers.referencedBy.length - shownTables.length} autres
          </MoreButton>
        )}
      </div>
    </div>
  );
}

// ---- the sheet

export function Head({
  eyebrow,
  title,
  mono = false,
  level,
}: {
  eyebrow: string;
  title: string;
  mono?: boolean;
  level?: string;
}) {
  const h = level === "hypothesis";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingRight: 32 }}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <div
        style={{
          fontSize: mono ? 16 : 22,
          lineHeight: 1.25,
          color: INK,
          fontFamily: mono ? MONO : undefined,
          overflowWrap: "break-word",
        }}
      >
        {mono ? <Breakable text={title} /> : title}
      </div>
      {level !== undefined && (
        <span
          style={{
            alignSelf: "flex-start",
            padding: "1px 9px",
            borderRadius: 999,
            border: `1px solid ${h ? "#f0c9ad" : BORDER}`,
            background: h ? "#fff4ec" : "#ffffff",
            fontSize: 12,
            color: h ? HYPOTHESIS : BODY,
          }}
        >
          {levelWord(level)}
        </span>
      )}
    </div>
  );
}

export function Block({ label, count, children }: { label: string; count?: number; children: ReactNode }) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <Eyebrow>{label}</Eyebrow>
        {count !== undefined && <span style={{ fontSize: 12, color: SECONDARY }}>{count}</span>}
      </div>
      {children}
    </section>
  );
}

export const monoLine = (t: string) => (
  <div key={t} style={{ fontFamily: MONO, fontSize: 12, lineHeight: "17px", color: INK, overflowWrap: "break-word" }}>
    <Breakable text={t} />
  </div>
);

function EntryFacts({ e, layers }: { e: Entry; layers: ChangeLayers }) {
  const groups = [...groupsOfEntry(layers, e)];
  return (
    <>
      <div style={{ fontSize: 13, lineHeight: 1.5, color: BODY }}>
        {e.writes ? "Peut y écrire" : "Peut seulement la lire"}
        {e.operations.length > 0 && ` (${e.operations.join(", ")})`}
        {e.hops !== null && `, à ${e.hops} ${e.hops > 1 ? "sauts" : "saut"} de la table`}.
      </div>
      {e.launchers !== null && (
        <div style={{ fontSize: 13, lineHeight: 1.5, color: HYPOTHESIS }}>
          Par un {commonLine(e.launchers)} : le hub ne sait pas ce que ce programme fait pour celui-ci.
        </div>
      )}
      {e.file !== null && <Block label="Déclarée dans">{monoLine(e.file)}</Block>}
      <Block label="Code qui la réalise">
        {e.method === null ? (
          <Empty>Le hub ne relie aucune méthode à ce point d'entrée.</Empty>
        ) : (
          <>
            {monoLine(codeName(e.method))}
            {groups.length > 0 && <div style={{ fontSize: 12.5, color: BODY }}>passe par {groups.join(", ")}</div>}
          </>
        )}
      </Block>
    </>
  );
}

function ChangeSheet({ chosen, layers, monolith }: { chosen: Chosen; layers: ChangeLayers; monolith: boolean }) {
  if (chosen.kind === "table") {
    return (
      <>
        <Head eyebrow="Table de départ" title={layers.table.name} mono />
        <Block label="La référencent" count={layers.referencedBy.length}>
          {layers.referencedBy.length === 0 ? <Empty>Aucune table connue.</Empty> : layers.referencedBy.map(monoLine)}
        </Block>
        <Block label="Elle pointe vers" count={layers.references.length}>
          {layers.references.length === 0 ? <Empty>Aucune table connue.</Empty> : layers.references.map(monoLine)}
        </Block>
      </>
    );
  }
  if (chosen.kind === "group") {
    const g = layers.groups.find((x) => x.name === chosen.key);
    if (g === undefined) return null;
    const entries = layers.requests.filter((r) => groupsOfEntry(layers, r).has(g.name)).length;
    return (
      <>
        <Head eyebrow="Code" title={g.name} />
        <div style={{ fontSize: 13, lineHeight: 1.5, color: BODY }}>
          {g.methods} {g.methods > 1 ? `${layers.code.many} mènent` : `${layers.code.one} mène`} à la table, {g.access}{" "}
          {g.access > 1 ? "y accèdent" : "y accède"} directement ; {entries}{" "}
          {entries > 1 ? `${layers.words.many} passent` : `${layers.words.one} passe`} par ce code.
        </div>
        <Block label="Classes" count={g.classes.length}>
          {g.classes.map((c) => (
            <div key={c.name} style={{ display: "flex", gap: 8, fontFamily: MONO, fontSize: 12, color: INK }}>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: "break-word" }}>
                <Breakable text={c.name} />
              </span>
              <span style={{ color: BODY }}>{c.count}</span>
            </div>
          ))}
        </Block>
        <Link
          to={explorerPath(g.name, 2, monolith ? "component" : "application")}
          style={{ marginTop: "auto", fontSize: 13, color: LINK_BLUE, textDecoration: "none" }}
        >
          Voir dans l'Explorateur →
        </Link>
      </>
    );
  }
  if (chosen.kind === "screen") {
    const s = layers.screens.find((x) => x.key === chosen.key);
    if (s === undefined) return null;
    const sent = s.entries.map((k) => {
      const e = layers.requests.find((x) => x.key === k);
      return { key: k, label: e?.label ?? k, unsure: (e?.launchers ?? null) !== null };
    });
    return (
      <>
        <Head eyebrow="Écran" title={s.label} mono level={s.level} />
        {s.file !== null && <Block label="Fichier">{monoLine(s.file)}</Block>}
        <Block
          label={`${sent.length > 1 ? layers.words.many : layers.words.one} ${layers.words.sent}`}
          count={sent.length}
        >
          {sent.map((x) => (
            <div key={x.key}>
              {monoLine(x.label)}
              {x.unsure && <span style={{ fontSize: 12, color: HYPOTHESIS }}>à confirmer</span>}
            </div>
          ))}
        </Block>
      </>
    );
  }
  const list = chosen.kind === "request" ? layers.requests : layers.jobs;
  const e = list.find((x) => x.key === chosen.key);
  if (e === undefined) return null;
  const screens = layers.screens.filter((s) => s.entries.includes(e.key));
  return (
    <>
      <Head
        eyebrow={chosen.kind === "request" ? layers.words.one : `Traitement ${e.label}`}
        title={chosen.kind === "request" ? e.label : jobName(e)}
        mono
        level={e.level}
      />
      <EntryFacts e={e} layers={layers} />
      {chosen.kind === "request" && (
        <Block label="Écrans" count={screens.length}>
          {screens.length === 0 ? <Empty>Aucun écran relié.</Empty> : screens.map((s) => monoLine(s.label))}
        </Block>
      )}
    </>
  );
}

const LIST_TITLE: Record<Exclude<ListKind, "requests">, string> = {
  screens: "Écrans",
  groups: "Groupes de code",
  jobs: "Traitements",
  doubtful: "À confirmer",
};

/** What only a shared program leads to the table: named, never drawn nor counted with the rest. */
function DoubtSheet({ doubtful, layers }: { doubtful: Doubtful; layers: ChangeLayers }) {
  const lists: [string, string[]][] = [
    ["Écrans", doubtful.screens],
    [layers.words.title, doubtful.entries],
    ["Traitements", doubtful.jobs],
  ];
  return (
    <>
      <Head eyebrow={`À confirmer · ${layers.table.name}`} title="Seulement par un programme partagé" />
      <div style={{ fontSize: 13, lineHeight: 1.5, color: BODY }}>
        Leur seul chemin connu passe par un programme que beaucoup de traitements lancent, et qui choisit quoi faire
        selon le traitement reçu : une partie de ces liens est sans doute fausse.
      </div>
      {lists.map(
        ([label, names]) =>
          names.length > 0 && (
            <Block key={label} label={label} count={names.length}>
              {[...names]
                .sort((a, b) => a.localeCompare(b, "fr"))
                .map((n, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: two buttons can share a name, the list never moves
                  <div key={i} style={{ fontSize: 12.5, lineHeight: "17px", color: INK, overflowWrap: "anywhere" }}>
                    {n}
                  </div>
                ))}
            </Block>
          ),
      )}
    </>
  );
}

/** A whole list the drawing could not hold; each line opens its own sheet. */
function ListSheet({
  list,
  layers,
  writers,
  choose,
}: {
  list: ListKind;
  layers: ChangeLayers;
  writers: boolean;
  choose: (c: Chosen) => void;
}) {
  const items: { key: string; label: string; hint: string; chosen: Chosen; mono: boolean }[] =
    list === "requests"
      ? layers.requests
          .filter((r) => r.writes === writers)
          .map((r) => ({
            key: r.key,
            label: r.label,
            hint: accessWord(r),
            chosen: { kind: "request", key: r.key },
            mono: true,
          }))
      : list === "screens"
        ? layers.screens.map((s) => ({
            key: s.key,
            label: s.label,
            hint: "",
            chosen: { kind: "screen", key: s.key },
            mono: true,
          }))
        : list === "jobs"
          ? layers.jobs.map((j) => ({
              key: j.key,
              label: jobName(j),
              hint: accessWord(j),
              chosen: { kind: "job", key: j.key },
              mono: true,
            }))
          : layers.groups.map((g) => ({
              key: g.name,
              label: g.name,
              hint: `${g.methods} ${g.methods > 1 ? layers.code.many : layers.code.one}`,
              chosen: { kind: "group", key: g.name },
              mono: false,
            }));
  const title =
    list === "requests" ? `${layers.words.title} qui peuvent ${writers ? "écrire" : "lire"}` : LIST_TITLE[list];
  return (
    <>
      <Head eyebrow={`Toute la liste · ${layers.table.name}`} title={title} />
      <Block label={`${items.length} au total`}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {items.map((it) => (
            <button
              key={it.key}
              type="button"
              className="kt-row"
              onClick={() => choose(it.chosen)}
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 10,
                padding: "5px 6px",
                margin: "0 -6px",
                border: 0,
                borderRadius: 6,
                background: "transparent",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontFamily: it.mono ? MONO : undefined,
                  fontSize: it.mono ? 12 : 13,
                  lineHeight: "17px",
                  color: INK,
                  overflowWrap: "break-word",
                }}
              >
                {it.mono ? <Breakable text={it.label} /> : it.label}
              </span>
              {it.hint !== "" && <span style={{ flex: "none", fontSize: 11.5, color: SECONDARY }}>{it.hint}</span>}
            </button>
          ))}
        </div>
      </Block>
    </>
  );
}

// ---- the page

interface TableOption {
  value: string;
  label: string;
  hint: string;
}

function tableOptions(rows: Record<string, unknown>[]): TableOption[] {
  return rows
    .filter((r) => typeof r.name === "string")
    .map((r) => {
      const code = typeof r.code === "number" ? r.code : 0;
      const entries = typeof r.entries === "number" ? r.entries : 0;
      return {
        value: r.name as string,
        label: r.name as string,
        hint:
          code > 0
            ? `${code} ${code > 1 ? "accès" : "accès"}`
            : `${entries} ${entries > 1 ? "points d'entrée" : "point d'entrée"}`,
      };
    });
}

/** Where the hub holds the table: its graph and key; one the list does not name is looked for beside the others. */
function nodeOf(data: ViewResult | undefined, table: string): { graph: string; key: string } | null {
  if (data === undefined) return null;
  const rows = rowsOf(data);
  const own = (r: Record<string, unknown> | undefined) => {
    const c = r?.data as ViewCell | undefined;
    return c !== undefined && isRef(c) ? c : null;
  };
  const ref = own(rows.find((r) => r.name === table));
  if (ref !== null) return { graph: ref.graph_id, key: ref.natural_key };
  const beside = own(rows[0]);
  return beside === null ? null : { graph: beside.graph_id, key: `table:${table}` };
}

const CUT_NAME: Record<ReachLayer, string> = {
  entry: "les points d'entrée et traitements",
  screen: "les écrans",
  access: "le code qui accède à la table",
  caller: "le code qui les appelle",
  table: "les tables liées",
};

export function LegendLine({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span aria-hidden="true" style={{ width: 20, display: "flex", justifyContent: "center", flex: "none" }}>
        {mark}
      </span>
      {children}
    </span>
  );
}

/** Without the rows of the table left behind: under the new table's name they would be false. */
export function fresh<T>(read: Loaded<T>): Loaded<T> {
  return read.loading ? { ...read, data: undefined } : read;
}

export function ChangePage() {
  const [params, setParams] = useSearchParams();
  const { platform } = useTower();
  const declared = usePlatformComponents();
  const application = platform?.key ?? null;
  const tables = useRunView(
    application === null ? null : "tables_reached",
    application === null ? {} : { application },
    500,
  );
  const options = useMemo(() => (tables.data === undefined ? [] : tableOptions(rowsOf(tables.data))), [tables.data]);
  const table = params.get("table") ?? options[0]?.value ?? null;
  // both drawings and their filter are in the address, so that a link opens on what its author saw
  const technical = params.get("vue") === "schema";
  const access = params.get("acces");
  const setParam = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes))
      if (v === null) next.delete(k);
      else next.set(k, v);
    setParams(next);
  };
  const asked = application === null || table === null ? null : { application, table };
  const reach = fresh(useWholeView(asked === null || !technical ? null : "table_reach", asked ?? {}));
  const used = fresh(useWholeView(asked === null ? null : "table_use", asked ?? {}));
  const components = declared.data;
  const use = useMemo(
    () => (used.data === undefined || components === undefined ? null : readTableUse(used.data, components)),
    [used.data, components],
  );
  // only beside an absence: one more read, of the links of the table itself
  const node = useMemo(() => (table === null ? null : nodeOf(tables.data, table)), [tables.data, table]);
  const links = fresh(
    useRunView(use === null || node === null || !noWriter(use) ? null : "map_thread", { ...node, steps: 1 }),
  );
  const cited = links.data !== undefined && citedBy(rowsOf(links.data));
  const drawn = useMemo(() => {
    if (reach.data === undefined || used.data === undefined || components === undefined) return null;
    const rows = readReachRows(reach.data);
    if (rows === null) return null;
    const sure = confirmedRows(rows, certaintyOf(used.data));
    return {
      layers: changeLayers(sure.rows, components, table ?? "", reach.data.truncated),
      doubtful: sure.doubtful,
    };
  }, [reach.data, used.data, components, table]);
  const layers = drawn?.layers ?? null;
  const doubts = drawn === null ? 0 : Object.values(drawn.doubtful).reduce((n, l) => n + l.length, 0);
  // writers first, unless nothing writes to this table: then the readers, rather than an empty column
  const writers =
    access === "ecrit" || (access !== "lit" && (layers === null || layers.requests.some((r) => r.writes)));
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [list, setList] = useState<ListKind | null>(null);
  const roles = useMemo(
    () => (layers === null ? new Map<string, ChangeRole>() : litBy(layers, chosen)),
    [layers, chosen],
  );
  const choose = (c: Chosen) => {
    setList(null);
    setChosen((cur) => (cur !== null && cur.kind === c.kind && cur.key === c.key ? null : c));
  };
  const showList = (l: ListKind) => {
    setChosen(null);
    setList((cur) => (cur === l ? null : l));
  };
  const empty = tables.data !== undefined && options.length === 0;

  return (
    <ViewShell
      title={TITLE}
      subject={table ?? (empty ? "aucune table" : "…")}
      top={
        <Segmented
          label="Vue"
          onWhite
          wide
          options={[
            { value: "domaine", label: "Par domaine" },
            { value: "schema", label: "Schéma technique" },
          ]}
          value={technical ? "schema" : "domaine"}
          onChange={(v) => {
            setChosen(null);
            setList(null);
            setParam({ vue: v === "schema" ? v : null });
          }}
        />
      }
      sentence={
        <>
          Si l'on modifie cette table, voici ce qui bouge, de ce que l'utilisateur voit jusqu'aux données.
          <span style={{ display: "block", marginTop: 10, fontSize: 12.5, color: SECONDARY }}>
            Point de départ : une table. Une initiative décrite dans le hub pourra en être un autre.
          </span>
        </>
      }
      choices={
        <>
          {options.length > 0 && (
            <SubjectPicker
              label="Table"
              options={options}
              value={table}
              onChange={(v) => {
                setChosen(null);
                setList(null);
                setParam({ table: v });
              }}
            />
          )}
          {technical ? (
            <Segmented
              label={layers?.words.title ?? "Points d'entrée"}
              onWhite
              wide
              options={[
                { value: "w", label: "peuvent écrire" },
                { value: "r", label: "peuvent lire" },
              ]}
              value={writers ? "w" : "r"}
              onChange={(v) => {
                setParam({ acces: v === "w" ? "ecrit" : "lit" });
                if (list === "requests") setList(null);
              }}
            />
          ) : (
            <Segmented
              label="Montrer"
              onWhite
              wide
              options={[
                { value: "tout", label: "Tout" },
                { value: "ecrit", label: "Ce qui peut écrire" },
              ]}
              value={access === "ecrit" ? "ecrit" : "tout"}
              onChange={(v) => setParam({ acces: v === "ecrit" ? v : null })}
            />
          )}
          {technical && doubts > 0 && (
            <button
              type="button"
              className="kt-ghost"
              onClick={() => showList("doubtful")}
              style={{
                padding: "5px 12px",
                borderRadius: 14,
                background: "#ffffff",
                fontSize: 12.5,
                lineHeight: "17px",
                color: HYPOTHESIS,
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              {doubts} à confirmer, non {doubts > 1 ? "comptés" : "compté"} : seulement par un programme partagé
            </button>
          )}
        </>
      }
      legend={
        !technical ? (
          <>
            <LegendLine mark={<span style={{ width: 18, height: 10, borderRadius: 2, background: WRITES }} />}>
              peut écrire dans la table
            </LegendLine>
            <LegendLine mark={<span style={{ width: 18, height: 10, borderRadius: 2, background: READS }} />}>
              peut la lire, sans écriture vue
            </LegendLine>
            <span style={{ marginTop: 6, fontSize: 12, lineHeight: 1.5, color: SECONDARY }}>
              Seul ce que le hub a lu est compté : ces nombres sont un minimum. {CALLS_ONLY}
            </span>
          </>
        ) : (
          <>
            <LegendLine mark={<span style={{ width: 7, height: 7, borderRadius: "50%", background: "#4a5675" }} />}>
              peut écrire dans la table
            </LegendLine>
            <LegendLine
              mark={
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    border: "1.2px solid #4a5675",
                    boxSizing: "border-box",
                  }}
                />
              }
            >
              peut la lire, sans écriture vue
            </LegendLine>
            <LegendLine mark={<span style={{ width: 20, borderTop: "1px dashed #e0a77f" }} />}>
              hypothèse, ou lien à confirmer
            </LegendLine>
            <LegendLine
              mark={<span style={{ width: 16, height: 9, borderRadius: 2, border: `1.5px solid ${CHOSEN}` }} />}
            >
              le choix ; au repos, la table
            </LegendLine>
            <LegendLine mark={<span style={{ width: 20, height: 2, background: CALLED_BY }} />}>
              ce qui mène au choix
            </LegendLine>
            <LegendLine mark={<span style={{ width: 20, height: 2, background: CALLS }} />}>
              ce que le choix atteint
            </LegendLine>
            <span style={{ marginTop: 6, fontSize: 12, lineHeight: 1.5, color: SECONDARY }}>
              Seuls les accès que le hub a lus sont comptés : ces nombres sont un minimum. {CALLS_ONLY}
            </span>
            {layers !== null && layers.cut.size > 0 && (
              <span role="note" style={{ marginTop: 6, fontSize: 12.5, lineHeight: 1.5, color: HYPOTHESIS }}>
                Liste coupée : le hub n'a pas tout rendu pour {[...layers.cut].map((l) => CUT_NAME[l]).join(", ")}.
              </span>
            )}
          </>
        )
      }
      sheet={
        !technical || drawn === null || layers === null ? null : list === "doubtful" ? (
          <DoubtSheet doubtful={drawn.doubtful} layers={layers} />
        ) : list !== null ? (
          <ListSheet list={list} layers={layers} writers={writers} choose={choose} />
        ) : chosen === null ? null : (
          <ChangeSheet chosen={chosen} layers={layers} monolith={components !== null && components !== undefined} />
        )
      }
      onCloseSheet={() => {
        setChosen(null);
        setList(null);
      }}
      provenance={
        table === null
          ? "Lu dans le hub : view:tables_reached."
          : `Lu dans le hub : ${technical ? "view:table_reach, " : ""}view:table_use (table=${table}) et view:tables_reached${components !== null && components !== undefined ? ", composants par les chemins déclarés de l'application" : ""}. Regroupement et chiffres calculés à l'écran.`
      }
      footer={
        technical
          ? `${cited ? `${CITED} ` : ""}Appelants suivis sur six appels au plus ; le hub ne dit pas quelles colonnes changent.`
          : undefined
      }
    >
      {(box) => {
        if (empty) return <Empty>Le hub ne voit aucune table atteinte par du code ou un point d'entrée.</Empty>;
        if (table === null) return <Await state={tables}>{() => null}</Await>;
        // what is confirmed comes from table_use in both drawings
        if (used.data === undefined) return <Await state={used}>{() => null}</Await>;
        if (!technical)
          return declared.data === undefined ? (
            <Await state={declared} loading="Lecture des composants…">
              {() => null}
            </Await>
          ) : use === null ? (
            <Empty>Cette vue ne rend pas les colonnes attendues.</Empty>
          ) : (
            <DomainView
              key={table}
              use={use}
              table={table}
              cited={cited}
              only={access === "ecrit"}
              platform={components === null}
            />
          );
        return (
          <Await state={reach}>
            {() =>
              declared.data === undefined ? (
                <Await state={declared} loading="Lecture des composants…">
                  {() => null}
                </Await>
              ) : layers === null ? (
                <Empty>Cette vue ne rend pas les colonnes attendues.</Empty>
              ) : (
                (() => {
                  const scale = Math.min(1, (box.width - 8) / WIDTH);
                  return (
                    <Drawing
                      layers={layers}
                      writers={writers}
                      roles={roles}
                      choose={choose}
                      showList={showList}
                      scale={scale}
                      limit={Math.max(520, (box.height - 4) / scale)}
                    />
                  );
                })()
              )
            }
          </Await>
        );
      }}
    </ViewShell>
  );
}
