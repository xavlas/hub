// The drawing of « Qui appelle qui » (W/parts/Appels.*) and the screen around it: boxes of one size by floors or on a
// rank, the shared component on a base band, right-angled hairlines at rest; a hovered or chosen box lights what it
// calls in teal and what calls it in blue, the rest dims; the sheet names its strongest neighbours each way. Used by
// MapPage (the platform's map) and by ViewPage (a mission view whose rows link applications of the platform).
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router";
import { type ExplorerModel, neighbours, type PairEdge, strongestEdges } from "../../explorer/model.ts";
import { explorerPath } from "../../paths.ts";
import { Segmented } from "../../ui/controls.tsx";
import { LoopBadge } from "../../ui/panels.tsx";
import { BODY, BORDER, DISABLED, Eyebrow, INK, LINK_BLUE, MONO, SECONDARY, TINT } from "../../ui/text.tsx";
import { kindWord } from "../../words.ts";
import { CALLED_BY, CALLS, CHOSEN, DIMMED, HYPOTHESIS_STROKE } from "../shell/look.ts";
import { type DrawingBox, ViewShell } from "../shell/ViewShell.tsx";
import {
  edgeWidth,
  familyOf,
  type MapBox,
  type MapLayout,
  mapLayout,
  type Point,
  RANK_W,
  type Route,
  rankNeeded,
  routeEdges,
} from "./layout.ts";

const REST = "#aab5cb";
/** The strongest links alone: few enough to be drawn darker. */
const REST_STRONG = "#8794b1";
/** Stubs to the base band: lighter than the links, since every component has one. */
const STUB = "#c9d1e0";
const DOT = "#5a6b8c";
const STRONG = 2;

/** Split at hyphens into the fewest lines of at most n characters, the longest as short as possible (Appels). */
export function wrapName(id: string, n = 16): string[] {
  if (id.length <= n) return [id];
  const segs = id.split("-").map((s, i, all) => (i < all.length - 1 ? `${s}-` : s));
  let best: { m: number; lines: string[] } | null = null;
  for (let i = 1; i < segs.length; i++) {
    const a = segs.slice(0, i).join("");
    const b = segs.slice(i).join("");
    const m = Math.max(a.length, b.length);
    if (a.length <= n && b.length <= n && (best === null || m < best.m)) best = { m, lines: [a, b] };
  }
  return best?.lines ?? [id];
}

type BoxRole = "rest" | "chosen" | "hover" | "calls" | "calledBy" | "dimmed";

export interface MapFocus {
  chosen: string | null;
  hover: string | null;
}

function roles(model: ExplorerModel, focus: MapFocus) {
  const f = focus.chosen ?? focus.hover;
  const callees = new Set<string>();
  const callers = new Set<string>();
  if (f !== null)
    for (const e of model.edges) {
      if (e.source === f) callees.add(e.target);
      if (e.target === f) callers.add(e.source);
    }
  return (id: string): BoxRole => {
    if (f === null) return "rest";
    if (id === f) return focus.chosen === null ? "hover" : "chosen";
    if (callees.has(id)) return "calls";
    if (callers.has(id)) return "calledBy";
    return "dimmed";
  };
}

/** The kind's mark: a dot for a service, a ring for a worker, a diamond for a screen. */
function kindShape(kind: string, colour: string): CSSProperties {
  if (kind === "worker")
    return { width: 7, height: 7, borderRadius: "50%", background: "#ffffff", border: `1.5px solid ${colour}` };
  if (kind === "front") return { width: 6, height: 6, borderRadius: 1, background: colour, transform: "rotate(45deg)" };
  return { width: 7, height: 7, borderRadius: "50%", background: colour };
}

function KindDot({ kind, colour, inline = false }: { kind: string; colour: string; inline?: boolean }) {
  const place: CSSProperties = inline
    ? { display: "inline-block", flex: "none" }
    : { position: "absolute", left: 8, top: -4, boxShadow: "0 0 0 2px #ffffff" };
  return <span aria-hidden="true" style={{ boxSizing: "border-box", ...place, ...kindShape(kind, colour) }} />;
}

function head(p: Point, dir: Route["head"]): string {
  const [x, y] = p;
  if (dir === "right") return `${x},${y} ${x - 6},${y - 4} ${x - 6},${y + 4}`;
  if (dir === "left") return `${x},${y} ${x + 6},${y - 4} ${x + 6},${y + 4}`;
  if (dir === "down") return `${x},${y} ${x - 4},${y - 6} ${x + 4},${y - 6}`;
  return `${x},${y} ${x - 4},${y + 6} ${x + 4},${y + 6}`;
}

const pts = (points: readonly Point[]) => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

export interface MapDrawingProps {
  model: ExplorerModel;
  shared: string | null;
  all: boolean;
  focus: MapFocus;
  onChoose: (id: string | null) => void;
  onHover: (id: string | null) => void;
  box: DrawingBox;
  /** The sentence beside the band of the parts read in part. */
  partialSentence?: string;
}

/**
 * On a rank, two components that call each other are one line with a head at each end (`two`), not two lines side by
 * side: the channel stays readable. Its count is the sum of both ways; it is a hypothesis only when both ways are.
 */
export function mergePairs(edges: readonly PairEdge[]): PairEdge[] {
  const byPair = new Map<string, PairEdge>();
  for (const e of edges) {
    const key = e.source < e.target ? `${e.source}\u0000${e.target}` : `${e.target}\u0000${e.source}`;
    const seen = byPair.get(key);
    if (seen === undefined) byPair.set(key, { ...e, two: false });
    else
      byPair.set(key, {
        ...seen,
        links: [...seen.links, ...e.links],
        count: seen.count + e.count,
        level:
          seen.level === "hypothesis" && e.level === "hypothesis"
            ? "hypothesis"
            : seen.level === "hypothesis"
              ? e.level
              : seen.level,
        two: true,
      });
  }
  return [...byPair.values()];
}

/** The direction of the segment from a to b, for an arrow head at b. */
function directionOf(a: Point, b: Point): Route["head"] {
  if (Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])) return b[0] > a[0] ? "right" : "left";
  return b[1] > a[1] ? "down" : "up";
}

/** The edges drawn: the strongest two of each box, or all; those of the hovered or chosen box always. */
export function drawnEdges(
  model: ExplorerModel,
  shared: string | null,
  all: boolean,
  focus: string | null,
): PairEdge[] {
  const own = model.edges.filter((e) => e.source !== shared && e.target !== shared);
  const base = all ? own : strongestEdges(own, STRONG);
  if (focus === null) return base;
  const keys = new Set(base.map((e) => `${e.source}\u0000${e.target}`));
  return [
    ...base,
    ...own.filter((e) => (e.source === focus || e.target === focus) && !keys.has(`${e.source}\u0000${e.target}`)),
  ];
}

export function MapDrawing({ model, shared, all, focus, onChoose, onHover, box, partialSentence }: MapDrawingProps) {
  const layout = useMemo(
    () => mapLayout(model, { width: box.width, height: box.height, shared }),
    [model, box.width, box.height, shared],
  );
  const f = focus.chosen ?? focus.hover;
  const edges = useMemo(() => drawnEdges(model, shared, all, f), [model, shared, all, f]);
  const routes = useMemo(() => routeEdges(layout, layout.mode === "rank" ? mergePairs(edges) : edges), [layout, edges]);
  const roleOf = roles(model, focus);
  const dimOp = focus.chosen !== null ? DIMMED : 0.45;
  const rank = layout.mode === "rank";
  const lit = (r: Route) => f !== null && (r.edge.source === f || r.edge.target === f);
  // the lit lines on top of the others
  const ordered = [...routes].sort((a, b) => Number(lit(a)) - Number(lit(b)));

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a click on the background clears the choice; every box is a button
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onChoose(null);
      }}
      style={{ position: "relative", width: layout.width, height: layout.height, minHeight: box.height - 4 }}
    >
      {layout.columns.map((c) => (
        <div
          key={c.floor}
          style={{
            position: "absolute",
            left: c.x,
            top: 8,
            fontSize: 11,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: SECONDARY,
            whiteSpace: "nowrap",
            opacity: focus.chosen !== null ? 0.5 : 1,
            pointerEvents: "none",
          }}
        >
          étage {c.floor} <span style={{ color: DISABLED }}>·</span> {c.count}
        </div>
      ))}
      {layout.partial !== null && (
        <div style={{ opacity: focus.chosen !== null ? 0.5 : 1, pointerEvents: "none" }}>
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: layout.columns[0]?.x ?? 0,
              top: layout.partial.y - 18,
              width: (layout.columns[layout.columns.length - 1]?.right ?? layout.width) - (layout.columns[0]?.x ?? 0),
              borderTop: "1px solid #eef1f6",
            }}
          />
          <div
            style={{
              position: "absolute",
              left: layout.columns[0]?.x ?? 0,
              top: layout.partial.y,
              fontSize: 11,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: SECONDARY,
              whiteSpace: "nowrap",
            }}
          >
            Sans étage <span style={{ color: DISABLED }}>·</span> lues en partie{" "}
            <span style={{ color: DISABLED }}>·</span> {layout.partial.ids.length}
          </div>
          {partialSentence !== undefined && (
            <div
              style={{
                position: "absolute",
                left: partialLeft(layout),
                top: layout.partial.y + 24,
                height: 44,
                maxWidth: 380,
                display: "flex",
                alignItems: "center",
                fontSize: 12,
                lineHeight: 1.45,
                color: SECONDARY,
              }}
            >
              {partialSentence}
            </div>
          )}
        </div>
      )}
      <svg
        aria-hidden="true"
        width={layout.width}
        height={layout.height}
        style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none", overflow: "visible" }}
      >
        {layout.shared?.stubs.map((s) => {
          const on = f !== null && (s.id === f || layout.shared?.id === f);
          const c = on ? (s.id === f ? CALLS : CALLED_BY) : STUB;
          return (
            <polyline
              key={`stub:${s.id}`}
              data-stub={s.id}
              points={pts(s.points)}
              fill="none"
              stroke={c}
              strokeWidth={edgeWidth(s.count)}
              opacity={f !== null && !on ? 0.3 : 1}
            />
          );
        })}
        {ordered.map((r) => {
          const mine = lit(r);
          const hyp = r.edge.level === "hypothesis";
          // the legend's colour, at rest too
          const c = hyp
            ? HYPOTHESIS_STROKE
            : mine
              ? r.edge.source === f
                ? CALLS
                : CALLED_BY
              : all
                ? REST
                : REST_STRONG;
          const w = mine
            ? (focus.chosen !== null ? 1.5 : 1.25) + Math.min(1.2, Math.log2(Math.max(1, r.edge.count)) * 0.3)
            : 1;
          const op = mine ? (focus.chosen !== null ? 1 : 0.85) : f !== null ? 0.3 : 1;
          const last = r.points[r.points.length - 1] as Point;
          return (
            <g key={`${r.edge.source}>${r.edge.target}`} data-edge={`${r.edge.source}>${r.edge.target}`} opacity={op}>
              <polyline
                points={pts(r.points)}
                fill="none"
                stroke={c}
                strokeWidth={w}
                strokeDasharray={hyp ? "4 3" : undefined}
                strokeLinejoin="round"
              />
              {(mine || (rank && r.edge.two)) && <polygon points={head(last, r.head)} fill={c} />}
              {rank && r.edge.two && r.points.length > 1 && (
                <polygon
                  points={head(r.points[0] as Point, directionOf(r.points[1] as Point, r.points[0] as Point))}
                  fill={c}
                />
              )}
            </g>
          );
        })}
      </svg>
      {layout.shared !== null && (
        <SharedBandBox
          layout={layout}
          role={roleOf(layout.shared.id)}
          dimOp={dimOp}
          onChoose={onChoose}
          onHover={onHover}
          chosen={focus.chosen === layout.shared.id}
        />
      )}
      {[...layout.boxes.values()].map((b) => {
        const app = model.byId.get(b.id);
        return (
          <MapBoxButton
            key={b.id}
            b={b}
            kind={app?.kind ?? ""}
            loop={layout.mode === "floors" && app?.loop !== null && app?.loop !== undefined}
            rank={layout.mode === "rank"}
            role={roleOf(b.id)}
            dimOp={dimOp}
            chosen={focus.chosen === b.id}
            onChoose={onChoose}
            onHover={onHover}
          />
        );
      })}
    </div>
  );
}

/** Where the sentence of the band of the parts read in part starts: right of its last box. */
function partialLeft(layout: MapLayout): number {
  const xs = (layout.partial?.ids ?? []).map((id) => {
    const b = layout.boxes.get(id);
    return b === undefined ? 0 : b.x + b.w;
  });
  return Math.max(0, ...xs) + 2 * layout.gutter;
}

function boxStyle(role: BoxRole, partial: boolean) {
  let border = `1px solid ${BORDER}`;
  let colour = INK;
  let dot = DOT;
  let shadow = "none";
  if (partial) {
    border = `1.5px dashed ${DISABLED}`;
    colour = BODY;
    dot = DISABLED;
  }
  if (role === "chosen") {
    border = `1.5px solid ${CHOSEN}`;
    shadow = "0 0 0 4px #e9041e14";
    dot = CHOSEN;
  } else if (role === "hover") {
    border = `1.5px solid ${INK}`;
    dot = INK;
  } else if (role === "calls") {
    border = `1.5px solid ${CALLS}`;
    dot = CALLS;
  } else if (role === "calledBy") {
    border = `1.5px solid ${CALLED_BY}`;
    dot = CALLED_BY;
  }
  return { border, colour, dot, shadow };
}

function MapBoxButton({
  b,
  kind,
  loop,
  rank,
  role,
  dimOp,
  chosen,
  onChoose,
  onHover,
}: {
  b: MapBox;
  kind: string;
  loop: boolean;
  rank: boolean;
  role: BoxRole;
  dimOp: number;
  chosen: boolean;
  onChoose: (id: string | null) => void;
  onHover: (id: string | null) => void;
}) {
  const s = boxStyle(role, b.partial);
  const where = b.partial ? "lue en partie" : rank ? "composant" : kindWord(kind);
  const narrow = b.w < RANK_W;
  const large = b.h >= 60 && !narrow;
  return (
    <button
      type="button"
      aria-label={`${b.id}, ${where}`}
      aria-pressed={chosen}
      onClick={() => onChoose(chosen ? null : b.id)}
      onMouseEnter={() => onHover(b.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(b.id)}
      onBlur={() => onHover(null)}
      style={{
        position: "absolute",
        left: b.x,
        top: b.y,
        width: b.w,
        height: b.h,
        boxSizing: "border-box",
        padding: rank && !narrow ? "0 12px" : "0 8px",
        display: "flex",
        alignItems: "center",
        border: s.border,
        borderRadius: 8,
        background: "#ffffff",
        color: s.colour,
        boxShadow: s.shadow,
        opacity: role === "dimmed" ? dimOp : 1,
        textAlign: "left",
        cursor: "pointer",
        transition: "opacity .3s, border-color .3s, box-shadow .3s",
      }}
    >
      {!rank && <KindDot kind={kind} colour={s.dot} />}
      {rank ? (
        <span style={{ fontSize: large ? 15.5 : 13, lineHeight: large ? "19px" : "16px", fontWeight: 400 }}>
          {b.id}
        </span>
      ) : (
        <span
          style={{ fontFamily: MONO, fontSize: 10, lineHeight: "13px", letterSpacing: "-0.25px", whiteSpace: "pre" }}
        >
          {wrapName(b.id).join("\n")}
        </span>
      )}
      {loop && <LoopBadge />}
    </button>
  );
}

function SharedBandBox({
  layout,
  role,
  dimOp,
  chosen,
  onChoose,
  onHover,
}: {
  layout: MapLayout;
  role: BoxRole;
  dimOp: number;
  chosen: boolean;
  onChoose: (id: string | null) => void;
  onHover: (id: string | null) => void;
}) {
  const band = layout.shared;
  if (band === null) return null;
  const s = boxStyle(role, false);
  return (
    <button
      type="button"
      aria-label={`${band.id}, composant partagé`}
      aria-pressed={chosen}
      onClick={() => onChoose(chosen ? null : band.id)}
      onMouseEnter={() => onHover(band.id)}
      onMouseLeave={() => onHover(null)}
      style={{
        position: "absolute",
        left: band.x,
        top: band.y,
        width: band.w,
        height: band.h,
        boxSizing: "border-box",
        padding: "0 16px",
        display: "flex",
        alignItems: "center",
        gap: 12,
        border: role === "rest" || role === "dimmed" ? `1.5px dashed ${DISABLED}` : s.border,
        borderRadius: 10,
        background: TINT,
        color: INK,
        boxShadow: s.shadow,
        opacity: role === "dimmed" ? dimOp : 1,
        textAlign: "left",
        cursor: "pointer",
        transition: "opacity .3s, border-color .3s",
      }}
    >
      <span style={{ fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color: SECONDARY }}>
        Composant partagé
      </span>
      <span style={{ fontSize: band.h >= 52 ? 16 : 14 }}>{band.id}</span>
      <span style={{ marginLeft: "auto", fontSize: 12, color: SECONDARY }}>
        appelé par {band.stubs.length} composants
      </span>
    </button>
  );
}

// ------------------------------------------------------------------------------------------------------------------
// The sheet of a chosen box

const FAMILY_WORDS: Record<string, [string, string]> = {
  appel: ["appel", "appels"],
  route: ["route", "routes"],
  file: ["file", "files"],
  utilise: ["usage", "usages"],
  échange: ["échange", "échanges"],
  code: ["lien de code", "liens de code"],
};

/** « 12 appels », « 2 routes », « 3 liens : appel · file ». */
export function linkWords(links: readonly string[], count: number): string {
  const fams = [...new Set(links.map(familyOf))];
  if (fams.length === 1) {
    const [one, many] = FAMILY_WORDS[fams[0] as string] ?? ["lien", "liens"];
    return `${count} ${count > 1 ? many : one}`;
  }
  return `${count} liens : ${fams.join(" · ")}`;
}

const nf = new Intl.NumberFormat("fr-FR");

function NeighbourList({
  label,
  rows,
  colour,
  mono,
  onChoose,
}: {
  label: string;
  mono: boolean;
  rows: ReturnType<typeof neighbours>["deps"];
  colour: string;
  onChoose: (id: string) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <Eyebrow>{label}</Eyebrow>
        {rows.length > 5 && <span style={{ fontSize: 12, color: SECONDARY }}>les 5 plus forts</span>}
      </div>
      {rows.length === 0 && <div style={{ fontSize: 12.5, color: SECONDARY }}>Aucune.</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {rows.slice(0, 5).map((r) => (
          <button
            key={r.id}
            type="button"
            className="kt-row"
            onClick={() => onChoose(r.id)}
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              width: "100%",
              boxSizing: "border-box",
              padding: "6px 8px",
              border: 0,
              borderRadius: 8,
              background: "transparent",
              color: INK,
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <span style={{ flex: "none", width: 3, alignSelf: "stretch", borderRadius: 2, background: colour }} />
            <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
              <span
                style={{
                  fontFamily: mono ? MONO : undefined,
                  fontSize: mono ? 11.5 : 13,
                  lineHeight: "15px",
                  overflowWrap: "anywhere",
                }}
              >
                {r.id}
              </span>
              <span style={{ fontSize: 12, lineHeight: "15px", color: SECONDARY }}>
                {linkWords(r.links, r.count).replace(/^\d+/, (n) => nf.format(Number(n)))}
                {r.level === "hypothesis" && (
                  <>
                    {" · "}
                    <span style={{ color: HYPOTHESIS_STROKE }}>hypothèse</span>
                  </>
                )}
              </span>
            </span>
          </button>
        ))}
      </div>
      {rows.length > 5 && (
        <div style={{ paddingLeft: 21, fontSize: 12, color: SECONDARY }}>
          + {rows.length - 5} {rows.length - 5 > 1 ? "autres" : "autre"}
        </div>
      )}
    </div>
  );
}

function Tile({ value, label, colour }: { value: number | string; label: string; colour: string }) {
  return (
    <div style={{ padding: "12px 14px", borderRadius: 12, background: TINT }}>
      <div style={{ fontSize: 30, fontWeight: 300, letterSpacing: "-0.02em", lineHeight: 1, color: colour }}>
        {value}
      </div>
      <div style={{ marginTop: 6, fontSize: 12, color: BODY }}>{label}</div>
    </div>
  );
}

export function MapSheet({
  model,
  id,
  components,
  documentOf,
  onChoose,
}: {
  model: ExplorerModel;
  id: string;
  /** A monolith: the boxes are its declared components. */
  components: boolean;
  documentOf?: (id: string) => string | null;
  onChoose: (id: string) => void;
}) {
  const app = model.byId.get(id);
  const n = neighbours(model, id);
  const doc = documentOf?.(id) ?? null;
  const kind = components ? "composant" : kindWord(app?.kind ?? "");
  const where = app?.partial ? "lue en partie" : components ? null : `étage ${app?.floor ?? 0}`;
  const explorer = components ? `/?${new URLSearchParams({ component: id })}` : explorerPath(id);
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingRight: 32 }}>
        <Eyebrow>{components ? "Composant choisi" : "Application choisie"}</Eyebrow>
        <div
          style={{
            marginTop: 4,
            fontFamily: components ? undefined : MONO,
            fontSize: components ? 18 : 15,
            lineHeight: "20px",
            color: INK,
            overflowWrap: "anywhere",
          }}
        >
          {id}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: SECONDARY }}>
          <span
            aria-hidden="true"
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              border: `1.5px solid ${CHOSEN}`,
              boxSizing: "border-box",
            }}
          />
          {[kind, where].filter((x) => x !== null && x !== "").join(" · ")}
        </div>
        {doc !== null && <div style={{ fontSize: 12, lineHeight: 1.45, color: BODY }}>Déclaré dans : {doc}</div>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <Tile value={app?.partial ? "?" : n.deps.length} label="appelle" colour={CALLS} />
        <Tile value={n.users.length} label={components ? "appelé par" : "appelée par"} colour={CALLED_BY} />
      </div>
      {app?.partial ? (
        <div style={{ fontSize: 12.5, lineHeight: 1.5, color: BODY }}>
          Ce qu'elle appelle n'est pas connu : ses points d'entrée et ses appels ne sont pas lus.
        </div>
      ) : (
        <NeighbourList label="Appelle" rows={n.deps} colour={CALLS} mono={!components} onChoose={onChoose} />
      )}
      <NeighbourList
        label={components ? "Appelé par" : "Appelée par"}
        rows={n.users}
        mono={!components}
        colour={CALLED_BY}
        onChoose={onChoose}
      />
      <Link to={explorer} style={{ marginTop: "auto", fontSize: 13, color: LINK_BLUE, textDecoration: "none" }}>
        Voir dans l'Explorateur →
      </Link>
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------
// The screen: the common page of a view around the drawing

export interface MapScreenProps {
  title: string;
  subject: ReactNode;
  sentence: ReactNode;
  /** Extra controls under « Liens » (a mission view's Exporter and Supprimer). */
  more?: ReactNode;
  provenance: string;
  model: ExplorerModel;
  shared: string | null;
  components: boolean;
  documentOf?: (id: string) => string | null;
  all: boolean;
  onAll: (all: boolean) => void;
  partialSentence?: string;
}

export function MapScreen(p: MapScreenProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const own = p.model.edges.filter((e) => e.source !== p.shared && e.target !== p.shared);
  const strong = strongestEdges(own, STRONG).length;
  const word = p.components ? "composant" : "application";
  const hasHyp = own.some((e) => e.level === "hypothesis");
  const partial = p.model.apps.some((a) => a.partial);
  const loops = p.model.loops.length;
  const layoutIsRank = p.components && p.shared !== null;
  // on a rank most boxes are linked both ways: every line at once hides them all, so all the links are those of one box
  const onRank = rankNeeded(p.model, p.shared);
  const all = p.all && !onRank;
  const footer = p.components
    ? "Un trait vers le socle s'élargit avec le nombre de liens de code ; les liens entre composants passent dans le couloir entre les rangées."
    : loops === 0
      ? "Une application n'appelle que des étages plus bas, donc plus à droite. Aucune boucle dans ce hub."
      : `Une application n'appelle que des étages plus bas, donc plus à droite, sauf dans une boucle : ses membres partagent un étage (↺).`;
  return (
    <ViewShell
      title={p.title}
      subject={p.subject}
      sentence={p.sentence}
      choices={
        <>
          {!onRank && (
            <Segmented
              label="Liens"
              onWhite
              wide
              options={[
                { value: "forts", label: "Forts" },
                { value: "tous", label: "Tous" },
              ]}
              value={all ? "tous" : "forts"}
              onChange={(v) => p.onAll(v === "tous")}
            />
          )}
          <div style={{ fontSize: 12, lineHeight: 1.45, color: SECONDARY }}>
            {all
              ? `Tous : les ${own.length} paires ${p.components ? "de composants reliés" : "d'applications reliées"}.`
              : `Forts : les deux liens les plus forts de chaque ${word}, ${strong} sur ${own.length}.`}
            {onRank &&
              strong < own.length &&
              ` Choisissez ${p.components ? "un composant" : "une application"} pour voir tous ses liens.`}
          </div>
          {p.more}
        </>
      }
      legend={
        <>
          <LegendLine style={`1px solid ${all ? REST : REST_STRONG}`}>
            {p.components ? "liens de code entre composants" : "lien lu : route, appel ou file"}
          </LegendLine>
          {hasHyp && <LegendLine style={`1.5px dashed ${HYPOTHESIS_STROKE}`}>lien tenu pour hypothèse</LegendLine>}
          <LegendLine style={`2px solid ${CALLS}`}>
            {p.components ? "ce qu'il appelle" : "ce qu'elle appelle"}
          </LegendLine>
          <LegendLine style={`2px solid ${CALLED_BY}`}>
            {p.components ? "ce qui l'appelle" : "ce qui l'appelle"}
          </LegendLine>
          {partial && (
            <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span
                style={{
                  flex: "none",
                  width: 20,
                  height: 12,
                  margin: "0 1px",
                  boxSizing: "border-box",
                  border: `1.5px dashed ${DISABLED}`,
                  borderRadius: 4,
                }}
              />
              lue en partie
            </span>
          )}
          {layoutIsRank && (
            <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span
                style={{
                  flex: "none",
                  width: 22,
                  height: 10,
                  borderRadius: 3,
                  border: `1.5px dashed ${DISABLED}`,
                  background: TINT,
                }}
              />
              composant partagé, en socle
            </span>
          )}
          {!p.components && <KindLegend model={p.model} />}
        </>
      }
      sheet={
        chosen === null ? null : (
          <MapSheet
            key={chosen}
            model={p.model}
            id={chosen}
            components={p.components}
            {...(p.documentOf === undefined ? {} : { documentOf: p.documentOf })}
            onChoose={(id) => setChosen(id)}
          />
        )
      }
      onCloseSheet={() => setChosen(null)}
      provenance={p.provenance}
      footer={footer}
    >
      {(box) => (
        <MapDrawing
          model={p.model}
          shared={p.shared}
          all={all}
          focus={{ chosen, hover }}
          onChoose={(id) => {
            setChosen(id);
            setHover(null);
          }}
          onHover={setHover}
          box={box}
          {...(p.partialSentence === undefined ? {} : { partialSentence: p.partialSentence })}
        />
      )}
    </ViewShell>
  );
}

function LegendLine({ style, children }: { style: string; children: ReactNode }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span style={{ flex: "none", width: 22, borderTop: style }} />
      {children}
    </span>
  );
}

function KindLegend({ model }: { model: ExplorerModel }) {
  const kinds = [...new Set(model.apps.map((a) => a.kind))].filter((k) => k !== "");
  if (kinds.length < 2) return null;
  return (
    <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14, paddingTop: 2 }}>
      {kinds.map((k) => (
        <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <KindDot kind={k} colour={DOT} inline />
          {kindWord(k)}
        </span>
      ))}
    </span>
  );
}
