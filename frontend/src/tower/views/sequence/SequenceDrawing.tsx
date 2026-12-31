// The drawing of a sequence (W/parts/Sequence.* and SequenceMono.*): the participants across the top, kept in view
// while the calls scroll; one row per call in the order of the code, its number at the left of the arrow, its label
// above it; the bars of the participants that are answering. A chosen call is red, what led to it blue, what it
// calls in turn teal, the rest dims.
import type { ReactNode } from "react";
import { BODY, BORDER, INK, MONO, SECONDARY, TINT } from "../../ui/text.tsx";
import { CALLED_BY, CALLS, CHOSEN, HYPOTHESIS_DASH, HYPOTHESIS_STROKE } from "../shell/look.ts";
import type { DrawingBox } from "../shell/ViewShell.tsx";
import { placeGroupLabels } from "./header.ts";
import { chainOf, type Message, type Participant, type Sequence } from "./sequence.ts";

const ARROW = "#5a6b8c";
const SHARED_ARROW = "#aab3c7";
const BAR_FILL = "#eef1f7";
const BAR_EDGE = "#aab3c7";
const LIFELINE = "#dde3ee";
const DIM = 0.22;

export interface Geometry {
  pitch: number;
  row: number;
  head: number;
  width: number;
  /** Height of the calls' part, all rows. */
  height: number;
  /** Height of the drawing shown: the header and a whole number of rows. */
  view: number;
  x: Map<string, number>;
  /** Pill width at the applications or components level. */
  pill: number;
  pillH: number;
  /** Pills on two staggered rows, each as wide as two columns: always for applications, for components when many. */
  staggered: boolean;
  /** The columns hold in the card's width: no sideways scrolling. */
  fits: boolean;
}

/** Space above the first row, so that its label clears the header's border. */
const PAD_TOP = 4;
/** The card's full-screen button sits over the drawing's top right corner: nothing is named under it. */
const BUTTON = 30;
const SCROLLBAR = 8;

/** Split a name into lines of at most n characters, at hyphens, capitals or dots; never cut a word. */
export function wrapCode(name: string, n: number): string[] {
  if (name.length <= n) return [name];
  const pieces = name.split(/(?<=[-.\s])|(?=[A-Z][a-z])/).filter((p) => p !== "");
  const lines: string[] = [];
  let cur = "";
  for (const p of pieces) {
    if (cur !== "" && cur.length + p.length > n) {
      lines.push(cur);
      cur = p;
    } else cur += p;
  }
  if (cur !== "") lines.push(cur);
  return lines.map((l) => l.trim());
}

/**
 * Columns and rows fitted to the card: the columns share its width down to the artboard's (52 px for applications,
 * 42 for classes, as narrow as the card allows), the rows its height down to the artboard's 22 px; only below that does
 * the drawing scroll, by whole rows, its header in place.
 */
export function geometry(seq: Sequence, box: DrawingBox): Geometry {
  const H = box.height;
  const g = geometryFor(seq, box.width, H);
  // when the rows scroll, their scrollbar takes its width: lay the columns out for what is left
  return g.view - g.head - 2 < g.height ? geometryFor(seq, box.width - SCROLLBAR, H) : g;
}

function geometryFor(seq: Sequence, W: number, H: number): Geometry {
  const n = Math.max(1, seq.participants.length);
  const count = seq.messages.length;
  const components = seq.level === "components";
  const classes = seq.level === "classes";
  const span = Math.max(1, n - 1);
  const min = components ? 72 : classes ? 40 : 52;
  const max = components ? 220 : 150;
  const fit = (padL: number, padR: number) => Math.max(min, Math.min(max, (W - padL - padR) / span));
  let padL = 26;
  let padR = 26;
  let pitch = fit(padL, padR);
  let pill = 0;
  const pillW = (p: number) =>
    !components ? Math.min(2 * p - 8, 96) : p < STAGGER_UNDER ? 2 * p - 12 : Math.min(p - 12, 180);
  if (classes) {
    // the last class's name is centred on its lifeline: the right margin holds half of it
    const lastHalf = (p: number) => {
      const last = seq.participants[n - 1];
      if (last === undefined) return 0;
      const lines = last.kind === "class" ? wrapCode(last.label, tagChars(p)) : [last.label];
      return tagW(lines) / 2 + 2;
    };
    padL = 24;
    for (let k = 0; k < 2; k++) {
      padR = Math.max(20, pitch / 2, lastHalf(pitch));
      pitch = fit(padL, padR);
    }
  } else {
    for (let k = 0; k < 2; k++) {
      pill = pillW(pitch);
      padL = Math.max(26, pill / 2 + 4);
      padR = padL;
      pitch = fit(padL, padR);
    }
    pill = Math.min(pill, pillW(pitch));
  }
  const centre = n === 1 ? W / 2 : padL;
  const x = new Map(seq.participants.map((p, i) => [p.key, centre + pitch * i]));
  // rounded: a fraction of a pixel past the card must not turn on a scrollbar
  const width = Math.max(W, Math.ceil(padL + pitch * span + padR - 0.5));
  const staggered = !classes && (!components || pitch < STAGGER_UNDER);
  const pillLines = Math.max(1, ...seq.participants.map((p) => pillText(p, pill).length));
  const pillH = components ? 30 + pillLines * 16 : pillLines * 12 + 10;
  const head = classes
    ? tagTop(seq, pitch, x, width - BUTTON) + TAG_STEP + 2 * TAG_LINE + 6
    : staggered
      ? 4 + 2 * pillH + 4 + (components ? 8 : 4)
      : 24 + pillH + 10;
  const avail = H - head - 2 - PAD_TOP - 2 - (width > W ? SCROLLBAR : 0);
  const [rowMin, rowMax] = components ? [36, 62] : [22, 30];
  // under the last row: its activation bar (which reaches 2 px past the row) and half a row of lifeline
  const tail = (r: number) => Math.ceil(r / 2);
  const row = Math.max(rowMin, Math.min(rowMax, Math.floor(avail / (Math.max(1, count) + 0.5))));
  const height = PAD_TOP + row * count + 2 + tail(row);
  const shown = row * count + tail(row) <= avail ? count : Math.max(1, Math.floor(avail / row));
  const view = head + 2 + (shown === count ? height : PAD_TOP + shown * row) + (width > W ? SCROLLBAR : 0);
  return { pitch, row, head, width, height, view, x, pill, pillH, staggered, fits: width <= W };
}

/** Components closer than this put their pills on two rows: a name keeps the width of two columns. */
const STAGGER_UNDER = 140;

/** A pill's lines: the whole name, cut after a hyphen or a space; a word wider than the pill is cut to fit in it. */
function pillText(p: Participant, w: number): string[] {
  if (p.kind === "request") return [p.label];
  if (p.kind !== "component" && !p.shared) return wrapCode(p.label, Math.max(8, Math.floor((w - 8) / 6.4)));
  const n = Math.max(8, Math.floor((w - 18) / 7));
  return wrapCode(p.label, n).flatMap((l) => l.match(new RegExp(`.{1,${n}}`, "gu")) ?? [l]);
}

export interface PillBox {
  p: Participant;
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
}

/** The pills of the applications or components level: two staggered rows end on the lower one, clear of the button. */
export function pillBoxes(seq: Sequence, g: Geometry): PillBox[] {
  const n = seq.participants.length;
  return seq.participants.map((p, i) => ({
    p,
    x: (g.x.get(p.key) ?? 0) - g.pill / 2,
    y: !g.staggered ? 24 : 4 + ((n - 1 - i) % 2 === 0 ? g.pillH + 4 : 0),
    w: g.pill,
    h: g.pillH,
    lines: pillText(p, g.pill),
  }));
}

type Tone = "rest" | "chosen" | "up" | "down" | "dim";

function toneColour(tone: Tone, base: string): string {
  if (tone === "chosen") return CHOSEN;
  if (tone === "up") return CALLED_BY;
  if (tone === "down") return CALLS;
  return base;
}

export interface SequenceDrawingProps {
  seq: Sequence;
  chosen: number | null;
  onChoose: (n: number | null) => void;
  box: DrawingBox;
}

export function SequenceDrawing({ seq, chosen, onChoose, box }: SequenceDrawingProps) {
  const g = geometry(seq, box);
  const chain = chosen === null ? null : chainOf(seq, chosen);
  const up = new Set(chain?.up ?? []);
  const down = new Set(chain?.down ?? []);
  const toneOf = (n: number): Tone =>
    chosen === null ? "rest" : n === chosen ? "chosen" : up.has(n) ? "up" : down.has(n) ? "down" : "dim";
  const ay = (i: number) => PAD_TOP + i * g.row + g.row - 8;
  const lit = (i: number) => {
    const t = toneOf(i + 1);
    return t !== "dim";
  };

  return (
    <div
      className="kt-scroll"
      style={{
        position: "relative",
        width: box.width,
        height: g.view,
        overflowX: g.fits ? "hidden" : "auto",
        overflowY: "auto",
      }}
    >
      <Header seq={seq} g={g} />
      <div style={{ position: "relative", width: g.width, height: g.height }}>
        {seq.participants.map((p) => (
          <div
            key={p.key}
            aria-hidden="true"
            style={{
              position: "absolute",
              left: g.x.get(p.key),
              top: 0,
              height: g.height,
              borderLeft: `1px ${p.shared ? "dashed" : "solid"} ${LIFELINE}`,
            }}
          />
        ))}
        {seq.messages.map((m, i) => (
          <button
            key={m.n}
            type="button"
            className="kt-row"
            aria-label={`Appel ${m.n} : ${m.label.pre}${m.label.verb}${m.label.rest}`}
            aria-pressed={chosen === m.n}
            onClick={() => onChoose(chosen === m.n ? null : m.n)}
            style={{
              position: "absolute",
              left: 0,
              top: PAD_TOP + i * g.row,
              width: g.width,
              height: g.row,
              padding: 0,
              border: 0,
              borderRadius: 0,
              background: chosen === m.n ? "rgba(233,4,30,0.045)" : "transparent",
              cursor: "pointer",
            }}
          />
        ))}
        <svg
          aria-hidden="true"
          width={g.width}
          height={g.height}
          style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none", overflow: "visible" }}
        >
          {seq.activations.map((a) => {
            const x = (g.x.get(a.participant) ?? 0) - 4 + a.nest * 4;
            const y0 = Math.max(0, ay(a.from) - 6);
            const y1 = ay(a.to) + 10;
            const on = chosen === null || lit(a.from);
            return (
              <rect
                key={`${a.participant}:${a.from}:${a.nest}`}
                x={x}
                y={y0}
                width={8}
                height={Math.max(8, y1 - y0)}
                rx={2}
                fill={BAR_FILL}
                stroke={BAR_EDGE}
                opacity={on ? 1 : 0.4}
              />
            );
          })}
          {seq.messages.map((m, i) => (
            <Arrow key={m.n} m={m} y={ay(i)} g={g} tone={toneOf(m.n)} />
          ))}
        </svg>
        {seq.messages.map((m, i) => (
          <Label key={m.n} m={m} y={ay(i)} g={g} tone={toneOf(m.n)} components={seq.level === "components"} />
        ))}
      </div>
    </div>
  );
}

function Arrow({ m, y, g, tone }: { m: Message; y: number; g: Geometry; tone: Tone }) {
  const xa = g.x.get(m.from) ?? 0;
  const xb = g.x.get(m.to) ?? 0;
  const base = m.hypothesis ? HYPOTHESIS_STROKE : m.shared ? SHARED_ARROW : ARROW;
  const c = toneColour(tone, base);
  const dash = m.hypothesis ? HYPOTHESIS_DASH : m.outside ? "2 3" : undefined;
  const w = tone === "rest" || tone === "dim" ? 1 : 1.5;
  const op = tone === "dim" ? DIM : 1;
  if (m.self || xa === xb) {
    const x = xa + 4;
    return (
      <g opacity={op}>
        <polyline
          points={`${x},${y - 9} ${x + 24},${y - 9} ${x + 24},${y} ${x + 6},${y}`}
          fill="none"
          stroke={c}
          strokeWidth={w}
          strokeDasharray={dash}
        />
        <polygon points={`${x},${y} ${x + 7},${y - 3.5} ${x + 7},${y + 3.5}`} fill={c} />
      </g>
    );
  }
  const right = xb > xa;
  // the arrow leaves the edge of the caller's bar and stops at the callee's
  const x0 = xa + (right ? 4 : -4);
  const x1 = xb + (right ? -4 : 4);
  const head = right
    ? `${x1},${y} ${x1 - 7},${y - 3.5} ${x1 - 7},${y + 3.5}`
    : `${x1},${y} ${x1 + 7},${y - 3.5} ${x1 + 7},${y + 3.5}`;
  return (
    <g opacity={op}>
      <line x1={x0} y1={y} x2={right ? x1 - 6 : x1 + 6} y2={y} stroke={c} strokeWidth={w} strokeDasharray={dash} />
      <polygon points={head} fill={c} />
    </g>
  );
}

function Label({ m, y, g, tone, components }: { m: Message; y: number; g: Geometry; tone: Tone; components: boolean }) {
  const xa = g.x.get(m.from) ?? 0;
  const xb = g.x.get(m.to) ?? 0;
  const self = m.self || xa === xb;
  // a label that would run past the drawing's right edge ends there instead
  const text = `${m.label.pre}${m.label.verb}${m.label.rest}${m.label.tail}${m.hypothesis ? " · hypothèse" : ""}`;
  const est = text.length * (components ? 6.9 : 6.62) + 10;
  const start = self ? xa + 34 : Math.min(xa, xb) + 10;
  // when it would run past the right edge: a call to itself puts its label left of its lifeline, another call ends
  // its label at the edge; the number then sits just left of the label, never under it
  const clamped = start + est > g.width - 4;
  const left = !clamped ? start : Math.max(30, self ? xa - 8 - est : g.width - est - 4);
  const badge = !clamped ? (self ? xa - 30 : Math.min(xa, xb) - 30) : left - 26;
  const op = tone === "dim" ? DIM : 1;
  const verbColour = tone === "rest" || tone === "dim" ? (m.shared ? SECONDARY : INK) : toneColour(tone, INK);

  return (
    <>
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          left: badge,
          top: y - 7,
          minWidth: 20,
          height: 14,
          padding: "0 3px",
          boxSizing: "border-box",
          borderRadius: 999,
          background: tone === "chosen" ? CHOSEN : TINT,
          color: tone === "chosen" ? "#ffffff" : BODY,
          fontSize: 10,
          lineHeight: "14px",
          textAlign: "center",
          opacity: op,
          pointerEvents: "none",
        }}
      >
        {m.n}
      </span>
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          left,
          top: y - 17,
          padding: "0 4px",
          borderRadius: 3,
          background: "rgba(255,255,255,0.94)",
          fontFamily: components && !self ? undefined : MONO,
          fontSize: components ? 12.5 : 11,
          lineHeight: "14px",
          whiteSpace: "nowrap",
          opacity: op,
          pointerEvents: "none",
        }}
      >
        {m.label.pre !== "" && <span style={{ color: SECONDARY, fontFamily: "inherit" }}>{m.label.pre}</span>}
        <span style={{ color: verbColour, fontWeight: tone === "chosen" ? 500 : 400 }}>{m.label.verb}</span>
        <span style={{ color: m.shared ? SECONDARY : BODY }}>{m.label.rest}</span>
        {m.label.tail !== "" && (
          <span style={{ fontFamily: "Ubuntu, system-ui, sans-serif", color: SECONDARY }}>{m.label.tail}</span>
        )}
        {m.hypothesis && (
          <span style={{ fontFamily: "Ubuntu, system-ui, sans-serif", color: HYPOTHESIS_STROKE }}> · hypothèse</span>
        )}
      </span>
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------
// The participants

function Header({ seq, g }: { seq: Sequence; g: Geometry }) {
  return (
    <div
      style={{
        position: "sticky",
        top: 0,
        zIndex: 2,
        width: g.width,
        height: g.head,
        background: "#ffffff",
        borderBottom: `1px solid ${BORDER}`,
        marginBottom: 2,
      }}
    >
      {seq.level === "classes" ? <ClassHeader seq={seq} g={g} /> : <PillHeader seq={seq} g={g} />}
    </div>
  );
}

function PillHeader({ seq, g }: { seq: Sequence; g: Geometry }) {
  const components = seq.level === "components";
  return (
    <>
      {pillBoxes(seq, g).map((b) => (
        <Pill key={b.p.key} b={b} components={components} head={g.head} />
      ))}
    </>
  );
}

function Pill({ b, components, head }: { b: PillBox; components: boolean; head: number }) {
  const { p, y: top, w, lines } = b;
  const x = b.x + w / 2;
  return (
    <>
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left: x,
          top: top + 10,
          height: head - top - 10,
          borderLeft: `1px ${p.shared ? "dashed" : "solid"} ${LIFELINE}`,
        }}
      />
      <div
        title={p.label}
        style={{
          position: "absolute",
          left: x - w / 2,
          top,
          width: w,
          boxSizing: "border-box",
          padding: components ? "6px 8px" : "5px 4px",
          border: `1px ${p.shared ? "dashed" : "solid"} ${p.shared ? "#b9c3da" : BORDER}`,
          borderRadius: 10,
          background: p.shared ? TINT : "#ffffff",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          fontFamily: components || p.kind === "request" ? undefined : MONO,
          fontSize: components ? 13 : 10.5,
          lineHeight: components ? "16px" : "12px",
          color: INK,
        }}
      >
        {components && (
          <span
            style={{
              fontSize: 9.5,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: SECONDARY,
              marginBottom: 2,
            }}
          >
            {p.shared ? "partagé" : p.kind === "request" ? (p.tag ?? "requête") : "composant"}
          </span>
        )}
        {lines.map((l) => (
          <span key={l} style={{ whiteSpace: "nowrap" }}>
            {l}
          </span>
        ))}
      </div>
    </>
  );
}

interface Band {
  group: string;
  x0: number;
  x1: number;
  members: Participant[];
  lines: string[] | null;
  /** Its name starts lower when the band reaches under the full-screen button, or on the second level. */
  nameTop: number;
  /** Left edge and width of the name (centred on the band, wider than it when the band is narrow). */
  nameLeft: number;
  nameWidth: number;
  /** A name slid off its band points down to it. */
  tick: boolean;
}

const GROUP_LINE = 10;
const TAG_LINE = 11;
const TAG_STEP = 23;

/** `limit`: the right edge a group name may reach (the full-screen button sits beyond). */
function bandsOf(seq: Sequence, pitch: number, x: Map<string, number>, limit: number): Band[] {
  const out: Band[] = [];
  for (const p of seq.participants) {
    const group = p.group ?? p.label;
    const at = x.get(p.key) ?? 0;
    const last = out[out.length - 1];
    if (last !== undefined && last.group === group) {
      last.x1 = at;
      last.members.push(p);
    } else
      out.push({
        group,
        x0: at,
        x1: at,
        members: [p],
        lines: null,
        nameTop: 6,
        nameLeft: 0,
        nameWidth: 0,
        tick: false,
      });
  }
  const monolith = seq.participants.some((p) => p.kind === "request" || p.shared);
  const half = pitch / 2 - 3;
  if (!monolith) {
    // application names: two levels when the bands are narrower than the names
    const named = out.filter((b) => !(b.members.length === 1 && b.members[0]?.label === b.group));
    const labels = placeGroupLabels(named, pitch, { left: 2, right: limit + BUTTON - 2, button: limit });
    named.forEach((b, i) => {
      const l = labels[i];
      if (l === undefined) return;
      b.lines = l.lines;
      b.nameTop = 6 + l.level * (2 * GROUP_LINE + 3);
      b.nameLeft = l.left;
      b.nameWidth = l.width;
      // only when the name's middle has left its band's tint
      b.tick = Math.abs(l.left + l.width / 2 - l.centre) > (b.x1 - b.x0) / 2 + half;
    });
    return out;
  }
  for (const b of out) {
    if (b.members.length === 1 && b.members[0]?.label === b.group) continue;
    const room = b.x1 + half - (b.x0 - half) - 4;
    if (b.x1 + half > limit) b.nameTop = 24;
    b.lines = wrapCode(b.group, Math.max(5, Math.floor(room / 6.4)));
    b.nameLeft = b.x0 - half;
    b.nameWidth = b.x1 - b.x0 + 2 * half;
  }
  return out;
}

/** Where the class names start: under the tallest group name. */
function tagTop(seq: Sequence, pitch: number, x: Map<string, number>, limit: number): number {
  const lowest = Math.max(
    0,
    ...bandsOf(seq, pitch, x, limit).map((b) => b.nameTop + (b.lines?.length ?? 0) * GROUP_LINE),
  );
  return lowest + 5;
}

/** How many characters a class name may take on one line: two columns, the names being staggered. */
const tagChars = (pitch: number) => Math.max(8, Math.min(14, Math.floor((pitch * 2 - 8) / 6.2)));
const tagW = (lines: string[]) => Math.max(...lines.map((l) => l.length)) * 6.1 + 6;

function ClassHeader({ seq, g }: { seq: Sequence; g: Geometry }) {
  const limit = g.width - BUTTON;
  const bands = bandsOf(seq, g.pitch, g.x, limit);
  const monolith = seq.participants.some((p) => p.kind === "request" || p.shared);
  const top0 = tagTop(seq, g.pitch, g.x, limit);
  const n = tagChars(g.pitch);
  let k = 0;
  // bands first, so that no band covers the names of its neighbour
  const backs: ReactNode[] = [];
  const parts: ReactNode[] = [];
  for (const b of bands) {
    const half = g.pitch / 2 - 3;
    backs.push(
      <div
        key={`band:${b.group}:${b.x0}`}
        aria-hidden="true"
        style={{
          position: "absolute",
          left: b.x0 - half,
          top: 3,
          width: b.x1 - b.x0 + 2 * half,
          height: g.head - 6,
          borderRadius: 6,
          background: TINT,
        }}
      />,
    );
    if (b.lines !== null)
      parts.push(
        <div
          key={`name:${b.group}:${b.x0}`}
          title={b.group}
          style={{
            position: "absolute",
            left: b.nameLeft,
            top: b.nameTop,
            width: b.nameWidth,
            textAlign: "center",
            fontFamily: monolith ? undefined : MONO,
            fontSize: monolith ? 10.5 : 9.5,
            lineHeight: `${GROUP_LINE}px`,
            whiteSpace: "pre",
            color: BODY,
          }}
        >
          {b.lines.join("\n")}
        </div>,
      );
    if (b.lines !== null && b.tick)
      parts.push(
        <span
          key={`tick:${b.group}:${b.x0}`}
          aria-hidden="true"
          style={{
            position: "absolute",
            left: (b.x0 + b.x1) / 2,
            top: b.nameTop + b.lines.length * GROUP_LINE + 1,
            width: 1,
            height: Math.max(3, top0 - (b.nameTop + b.lines.length * GROUP_LINE) - 3),
            background: SECONDARY,
          }}
        />,
      );
    for (const p of b.members) {
      const x = g.x.get(p.key) ?? 0;
      const top = top0 + (k % 2) * TAG_STEP;
      const lines = p.kind === "class" ? wrapCode(p.label, n) : [p.label];
      parts.push(
        <div key={p.key} title={p.group === null ? p.label : `${p.group} · ${p.label}`}>
          <div
            style={{
              position: "absolute",
              // centred on its lifeline, kept inside the drawing
              left: Math.max(2, Math.min(g.width - tagW(lines) - 2, x - tagW(lines) / 2)),
              top,
              width: tagW(lines),
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              fontFamily: p.kind === "request" ? undefined : MONO,
              fontSize: 10,
              lineHeight: `${TAG_LINE}px`,
              whiteSpace: "nowrap",
              color: p.shared ? SECONDARY : INK,
            }}
          >
            {lines.map((l) => (
              <span key={l}>{l}</span>
            ))}
          </div>
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              left: x - 2,
              top: top + lines.length * TAG_LINE + 3,
              width: 5,
              height: 5,
              borderRadius: "50%",
              background: ARROW,
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: x,
              top: top + lines.length * TAG_LINE + 8,
              height: Math.max(0, g.head - top - lines.length * TAG_LINE - 8),
              borderLeft: `1px solid ${LIFELINE}`,
            }}
          />
        </div>,
      );
      k++;
    }
  }
  return (
    <>
      {backs}
      {parts}
    </>
  );
}
