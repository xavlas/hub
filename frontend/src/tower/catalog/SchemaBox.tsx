// The centre of the catalogue: the versions of the chosen ontology on one line, what the chosen version brings, and its
// schema (placement.ts) with the marks of what is new. Calm at rest: hairlines, slate and white, the marks in blue;
// hovering or choosing a type lights it in red, what it points to in teal, what points to it in blue, the rest dimmed.

import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { BODY, BORDER, DISABLED, HYPOTHESIS, INK, LINK_BLUE, MONO, SECONDARY, TINT } from "../ui/text.tsx";
import { CALLED_BY, CALLS, CHOSEN, DIMMED } from "../views/shell/look.ts";
import { statusWord } from "../words.ts";
import { LABEL_LINE, litBy, type PlacedBox, type PlacedEdge, placeSchema } from "./placement.ts";
import { POSITIONS } from "./positions.ts";
import {
  diffDetail,
  diffSentence,
  type Marks,
  marksOf,
  type OntologySchema,
  removedOf,
  type VersionDiff,
} from "./versions.ts";

export interface Selection {
  kind: "type" | "link";
  id: string;
}

const LINE = "#8a94ad";
const BOX_BORDER = "#c5cde0";
const FALLBACK_DOTS = "#b9c3da";
const NEW_BG = "#eaf1fa";
const NEW_BORDER = "#b8cfe8";
/** A drawing wider than its card is reduced to fit, down to this; below, the card scrolls. */
const MIN_SCALE = 0.75;
const ATTR_LINE = 17;

/** An ontology with a single type of its own lists that type's attributes inside its box. */
function expandedType(doc: OntologySchema): string | null {
  const own = doc.types.filter((t) => !/^unresolved_/.test(t.name));
  return own.length === 1 ? (own[0]?.name ?? null) : null;
}

export function SchemaCentre({
  audience,
  docs,
  doc,
  before,
  diff,
  compare,
  onCompare,
  followed,
  onPickVersion,
  selection,
  onSelect,
}: {
  audience: readonly string[];
  docs: readonly OntologySchema[];
  doc: OntologySchema;
  before: OntologySchema | null;
  diff: VersionDiff;
  compare: boolean;
  onCompare: (on: boolean) => void;
  followed: ReadonlySet<string>;
  onPickVersion: (version: string) => void;
  selection: Selection | null;
  onSelect: (s: Selection | null) => void;
}) {
  const marks = marksOf(compare ? diff : null);
  const removed = compare ? removedOf(diff) : [];
  const [tall, setTall] = useState(false);
  return (
    <section
      aria-label="Versions et schéma de l'ontologie"
      style={{
        position: "relative",
        width: "100%",
        ...(tall ? { minHeight: "100%" } : { height: "100%" }),
        boxSizing: "border-box",
        padding: "18px 20px 14px",
        borderRadius: 16,
        background: TINT,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div style={{ minHeight: 32, flex: "none", display: "flex", alignItems: "center", gap: 12 }}>
        <h2
          style={{
            margin: 0,
            fontFamily: MONO,
            fontSize: 22,
            fontWeight: 400,
            letterSpacing: "-0.01em",
            lineHeight: "32px",
            color: INK,
          }}
        >
          {doc.name}
        </h2>
        {audience.map((a) => (
          <span
            key={a}
            style={{
              padding: "2px 10px",
              borderRadius: 999,
              background: "#ffffff",
              border: `1px solid ${BORDER}`,
              fontSize: 12,
              lineHeight: "16px",
              color: BODY,
            }}
          >
            {a}
          </span>
        ))}
        <Switch on={compare} disabled={before === null} onChange={onCompare}>
          Comparer à la précédente
        </Switch>
      </div>
      <VersionRail docs={docs} chosen={doc.version} followed={followed} onPick={onPickVersion} />
      <div style={{ flex: "none", marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 14, rowGap: 2 }}>
          <span style={{ fontSize: 17, fontWeight: 400, letterSpacing: "-0.005em", color: INK }}>
            Ce que <span style={{ fontFamily: MONO, fontSize: 15 }}>{doc.version}</span> apporte
          </span>
          <span style={{ fontSize: 13, color: LINK_BLUE }}>{diffSentence(diff)}</span>
        </div>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: BODY }}>{diffDetail(diff, doc)}</div>
      </div>
      <Schema
        doc={doc}
        marks={marks}
        removed={removed}
        first={before === null || !compare}
        selection={selection}
        onSelect={onSelect}
        onTall={setTall}
      />
      <Legend doc={doc} />
    </section>
  );
}

function Switch({
  on,
  disabled,
  onChange,
  children,
}: {
  on: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
  children: string;
}) {
  const lit = on && !disabled;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={lit}
      disabled={disabled}
      title={disabled ? "Première version : rien avant elle." : undefined}
      onClick={() => onChange(!on)}
      style={{
        marginLeft: "auto",
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        padding: 0,
        border: 0,
        background: "transparent",
        fontFamily: "inherit",
        fontSize: 13,
        lineHeight: "16px",
        color: disabled ? SECONDARY : INK,
        cursor: disabled ? "default" : "pointer",
        whiteSpace: "nowrap",
      }}
    >
      {children}
      <span
        aria-hidden="true"
        style={{
          position: "relative",
          width: 30,
          height: 18,
          borderRadius: 999,
          background: lit ? INK : BOX_BORDER,
          transition: "background .2s",
        }}
      >
        <span
          style={{
            position: "absolute",
            left: lit ? 14 : 2,
            top: 2,
            width: 14,
            height: 14,
            borderRadius: "50%",
            background: "#ffffff",
            transition: "left .2s",
          }}
        />
      </span>
    </button>
  );
}

function VersionRail({
  docs,
  chosen,
  followed,
  onPick,
}: {
  docs: readonly OntologySchema[];
  chosen: string;
  followed: ReadonlySet<string>;
  onPick: (version: string) => void;
}) {
  const many = docs.length > 1;
  return (
    <div
      style={{
        position: "relative",
        flex: "none",
        marginTop: 14,
        minHeight: 62,
        display: "flex",
        justifyContent: many ? "space-between" : "flex-start",
        maxWidth: many ? 76 + (docs.length - 1) * 148 : undefined,
      }}
    >
      {many && (
        <div
          aria-hidden="true"
          style={{ position: "absolute", left: 38, right: 38, top: 14, height: 1, background: BOX_BORDER }}
        />
      )}
      {docs.map((d) => {
        const on = d.version === chosen;
        const deprecated = d.status !== "published";
        return (
          <div
            key={d.version}
            style={{
              position: "relative",
              width: 76,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 4,
            }}
          >
            <button
              type="button"
              className={on ? undefined : "kt-pick"}
              aria-pressed={on}
              onClick={() => onPick(d.version)}
              style={{
                width: 76,
                height: 28,
                boxSizing: "border-box",
                padding: 0,
                border: on ? `1px solid ${INK}` : deprecated ? `1px dashed ${DISABLED}` : `1px solid ${BORDER}`,
                borderRadius: 999,
                background: on ? INK : "#ffffff",
                color: on ? "#ffffff" : deprecated ? SECONDARY : INK,
                fontFamily: MONO,
                fontSize: 12.5,
                fontWeight: on ? 500 : 400,
                lineHeight: "26px",
                cursor: "pointer",
              }}
            >
              {d.version}
            </button>
            <span
              style={{
                fontFamily: MONO,
                fontSize: 10.5,
                lineHeight: "13px",
                color: deprecated ? HYPOTHESIS : SECONDARY,
              }}
            >
              {statusWord(d.status)}
            </span>
            {followed.has(d.version) && (
              <span style={{ fontSize: 11, lineHeight: "13px", color: LINK_BLUE, whiteSpace: "nowrap" }}>
                suivie ici
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Under the card: the legend (10 + 16 px) and the bottom padding of the centre (14 px). */
const BELOW_CARD = 40;

/**
 * The room the card has: its width, and the height left to it in the centre column when the page is not scrolled.
 * The column's height is read rather than the card's, so that a card grown to its schema does not feed its own size.
 */
function useCardRoom() {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    const column = el?.parentElement?.parentElement;
    if (el === null || column === null || column === undefined || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const w = el.clientWidth;
      const h = column.clientHeight - el.offsetTop - BELOW_CARD;
      if (w > 0 && h > 0) setRoom((r) => (r !== null && r.w === w && r.h === h ? r : { w, h }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(column);
    measure();
    return () => ro.disconnect();
  }, []);
  return { ref, room };
}

type Lit = ReturnType<typeof litBy> | null;

function Schema({
  doc,
  marks,
  removed,
  first,
  selection,
  onSelect,
  onTall,
}: {
  doc: OntologySchema;
  marks: Marks;
  removed: string[];
  first: boolean;
  selection: Selection | null;
  onSelect: (s: Selection | null) => void;
  onTall: (tall: boolean) => void;
}) {
  const { ref, room } = useCardRoom();
  const [hover, setHover] = useState<Selection | null>(null);
  const expanded = expandedType(doc);
  const layout = useMemo(() => {
    const t = expanded === null ? undefined : doc.types.find((x) => x.name === expanded);
    const heights = t === undefined ? {} : { [t.name]: 72 + t.attributes.length * ATTR_LINE };
    return placeSchema(doc, POSITIONS[doc.name] ?? {}, heights);
  }, [doc, expanded]);
  const focus = hover ?? selection;
  const lit: Lit = focus?.kind === "type" ? litBy(layout, focus.id) : null;
  const linkLit = focus?.kind === "link" ? focus.id : null;

  const footerH = 30;
  const availW = room === null ? layout.width : room.w;
  const availH = room === null ? layout.height : room.h - footerH - 2;
  const fit = Math.min(1, availW / Math.max(1, layout.width), availH / Math.max(1, layout.height));
  const scale = Math.max(MIN_SCALE, fit);
  const drawnW = layout.width * scale;
  const drawnH = layout.height * scale;
  // A schema taller than the room left gives the card its own height: the centre column scrolls, never the card.
  const tall = drawnH > availH + 1;
  useEffect(() => onTall(tall), [tall, onTall]);

  const boxRole = (id: string): "rest" | "chosen" | "out" | "in" | "dim" => {
    if (lit !== null) return lit.boxes.get(id) ?? "dim";
    if (linkLit !== null) {
      const ends = layout.edges.filter((e) => e.links.includes(linkLit)).flatMap((e) => [e.source, e.target]);
      return ends.includes(id) ? "rest" : "dim";
    }
    return "rest";
  };
  const edgeRole = (e: PlacedEdge): "rest" | "chosen" | "out" | "in" | "dim" => {
    if (lit !== null) return e.dotted ? "dim" : (lit.edges.get(e.id) ?? "dim");
    if (linkLit !== null) return e.links.includes(linkLit) ? "chosen" : "dim";
    return "rest";
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: leaving the card only ends a hover; the boxes are the buttons
    <div
      ref={ref}
      data-testid="schema-box"
      className="kt-scroll"
      onMouseLeave={() => setHover(null)}
      style={{
        position: "relative",
        ...(tall ? { flex: "none", height: drawnH + footerH + 2 } : { flex: 1, minHeight: 0 }),
        marginTop: 10,
        boxSizing: "border-box",
        border: `1px solid ${BORDER}`,
        borderRadius: 12,
        background: "#ffffff",
        overflowX: "auto",
        overflowY: "hidden",
      }}
    >
      {layout.boxes.length === 0 ? (
        <div style={{ padding: 20, fontSize: 13, color: BODY }}>Cette version ne déclare aucun type.</div>
      ) : (
        // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: a click on the empty card lets go of the choice; Escape does it from the keyboard
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) onSelect(null);
          }}
          style={{
            position: "relative",
            width: drawnW,
            height: tall ? drawnH : Math.max(drawnH, availH),
            margin: "0 auto",
          }}
        >
          <div
            style={{
              position: "absolute",
              left: 0,
              top: tall ? 0 : Math.max(0, (availH - drawnH) / 2),
              width: layout.width,
              height: layout.height,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
            }}
          >
            <svg
              aria-hidden="true"
              width={layout.width}
              height={layout.height}
              style={{ position: "absolute", left: 0, top: 0, overflow: "visible", pointerEvents: "none" }}
            >
              {layout.edges.map((e) => (
                <EdgeLine
                  key={e.id}
                  edge={e}
                  role={edgeRole(e)}
                  isNew={!first && e.links.length > 0 && e.links.every((l) => marks.newLinks.has(l))}
                />
              ))}
            </svg>
            {layout.boxes.map((b) => (
              <TypeBox
                key={b.id}
                box={b}
                doc={doc}
                marks={marks}
                expanded={b.id === expanded}
                role={boxRole(b.id)}
                pressed={selection?.kind === "type" && selection.id === b.id}
                onHover={(on) => setHover(on ? { kind: "type", id: b.id } : null)}
                onClick={() =>
                  onSelect(selection?.kind === "type" && selection.id === b.id ? null : { kind: "type", id: b.id })
                }
              />
            ))}
            {layout.edges.map((e) =>
              e.label === null ? null : (
                <EdgeNames
                  key={`n-${e.id}`}
                  edge={e}
                  marks={marks}
                  role={edgeRole(e)}
                  chosenLink={linkLit}
                  onHover={(l) => setHover(l === null ? null : { kind: "link", id: l })}
                  onClick={(l) =>
                    onSelect(selection?.kind === "link" && selection.id === l ? null : { kind: "link", id: l })
                  }
                />
              ),
            )}
          </div>
        </div>
      )}
      <div
        style={{
          position: "sticky",
          left: 0,
          bottom: 0,
          height: footerH,
          boxSizing: "border-box",
          padding: "0 20px",
          display: "flex",
          alignItems: "center",
          gap: 10,
          fontSize: 12,
          color: SECONDARY,
          background: "#ffffff",
          whiteSpace: "nowrap",
          overflow: "hidden",
        }}
      >
        {layout.undrawn.length > 0 && <span>{layout.undrawn.length} liens vers la cible de repli, non tracés ·</span>}
        {first ? null : removed.length === 0 ? (
          <span>Rien de retiré par cette version.</span>
        ) : (
          <>
            retiré :
            {removed.map((r) => (
              <span key={r} style={{ fontFamily: MONO, textDecoration: "line-through" }}>
                {r}
              </span>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

const ROLE_COLOUR = { chosen: CHOSEN, out: CALLS, in: CALLED_BY } as const;

function EdgeLine({
  edge,
  role,
  isNew,
}: {
  edge: PlacedEdge;
  role: "rest" | "chosen" | "out" | "in" | "dim";
  isNew: boolean;
}) {
  const pts = edge.points;
  if (pts.length < 2) return null;
  const colour =
    role === "rest" || role === "dim"
      ? edge.dotted
        ? FALLBACK_DOTS
        : isNew && role === "rest"
          ? LINK_BLUE
          : LINE
      : ROLE_COLOUR[role];
  const width = role === "rest" || role === "dim" ? 1 : 1.5;
  const opacity = role === "dim" ? DIMMED : 1;
  const tip = pts[pts.length - 1] as [number, number];
  const prev = pts[pts.length - 2] as [number, number];
  const angle = Math.atan2(tip[1] - prev[1], tip[0] - prev[0]);
  // the line stops 6 px short of the tip so it does not show through the head
  const body = edge.dotted
    ? pts
    : [...pts.slice(0, -1), [tip[0] - Math.cos(angle) * 6, tip[1] - Math.sin(angle) * 6] as [number, number]];
  const back = (dx: number, dy: number) =>
    `${tip[0] + dx * Math.cos(angle) - dy * Math.sin(angle)},${tip[1] + dx * Math.sin(angle) + dy * Math.cos(angle)}`;
  return (
    <g style={{ opacity, transition: "opacity .25s" }}>
      <polyline
        points={body.map((p) => p.join(",")).join(" ")}
        fill="none"
        stroke={colour}
        strokeWidth={width}
        strokeDasharray={edge.dotted ? "2 3" : undefined}
        style={{ transition: "stroke .25s" }}
      />
      {!edge.dotted && <polygon points={`${tip[0]},${tip[1]} ${back(-7, -2.8)} ${back(-7, 2.8)}`} fill={colour} />}
    </g>
  );
}

function EdgeNames({
  edge,
  marks,
  role,
  chosenLink,
  onHover,
  onClick,
}: {
  edge: PlacedEdge;
  marks: Marks;
  role: "rest" | "chosen" | "out" | "in" | "dim";
  chosenLink: string | null;
  onHover: (link: string | null) => void;
  onClick: (link: string) => void;
}) {
  const l = edge.label;
  if (l === null) return null;
  return (
    <div
      style={{
        position: "absolute",
        left: l.x,
        top: l.y,
        width: l.w,
        display: "flex",
        flexDirection: "column",
        alignItems: l.align === "center" ? "center" : l.align === "right" ? "flex-end" : "flex-start",
      }}
    >
      {edge.links.map((name) => {
        const isNew = marks.newLinks.has(name);
        const modified = !isNew && (marks.modified.has(name) || marks.added.has(name));
        const own = chosenLink === null ? role : chosenLink === name ? "chosen" : "dim";
        const colour = own === "chosen" ? CHOSEN : own === "rest" || own === "dim" ? (isNew ? LINK_BLUE : BODY) : INK;
        return (
          <button
            key={name}
            type="button"
            onClick={() => onClick(name)}
            onMouseEnter={() => onHover(name)}
            onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(name)}
            onBlur={() => onHover(null)}
            style={{
              height: LABEL_LINE,
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: 0,
              border: 0,
              background: "transparent",
              fontFamily: MONO,
              fontSize: 11,
              lineHeight: `${LABEL_LINE}px`,
              fontWeight: own === "chosen" ? 500 : 400,
              color: colour,
              // a halo in the card's white, so that a line passing behind a name never cuts its letters
              textShadow: "0 0 2px #ffffff, 0 0 2px #ffffff, 0 0 3px #ffffff, 0 0 4px #ffffff",
              whiteSpace: "nowrap",
              opacity: own === "dim" ? 0.3 : 1,
              cursor: "pointer",
              transition: "opacity .25s, color .25s",
            }}
          >
            {name}
            {modified && (
              <span
                role="img"
                aria-label="modifié"
                style={{ width: 5, height: 5, borderRadius: "50%", background: LINK_BLUE }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

function TypeBox({
  box,
  doc,
  marks,
  expanded,
  role,
  pressed,
  onHover,
  onClick,
}: {
  box: PlacedBox;
  doc: OntologySchema;
  marks: Marks;
  expanded: boolean;
  role: "rest" | "chosen" | "out" | "in" | "dim";
  pressed: boolean;
  onHover: (on: boolean) => void;
  onClick: () => void;
}) {
  const other = box.kind === "other";
  const type = doc.types.find((t) => t.name === box.id);
  const n = type?.attributes.length ?? 0;
  const isNew = marks.newTypes.has(box.id);
  const added = marks.added.get(box.id) ?? [];
  const modified = !isNew && added.length === 0 && marks.modified.has(box.id);
  let border = other
    ? `1px dashed ${FALLBACK_DOTS}`
    : box.kind === "fallback"
      ? `1px dashed ${BOX_BORDER}`
      : isNew
        ? `1.5px solid ${LINK_BLUE}`
        : `1px solid ${BOX_BORDER}`;
  if (role === "chosen") border = `1.5px solid ${CHOSEN}`;
  else if (role === "out" && !other) border = `1.5px solid ${CALLS}`;
  else if (role === "in" && !other) border = `1.5px solid ${CALLED_BY}`;
  const tag = isNew
    ? "nouveau"
    : added.length > 0
      ? `+ ${added.length} ${added.length > 1 ? "attributs" : "attribut"}`
      : modified
        ? "modifié"
        : null;
  const sub = other
    ? "autre ontologie"
    : `${n} ${n > 1 ? "attributs" : "attribut"}${box.kind === "fallback" ? " · cible de repli" : ""}`;
  const style: CSSProperties = {
    position: "absolute",
    left: box.x,
    top: box.y,
    width: box.w,
    height: box.h,
    boxSizing: "border-box",
    padding: "0 14px",
    display: "flex",
    flexDirection: "column",
    // a compact box starts its name low enough that the tag on its top edge never covers it
    justifyContent: expanded || box.compact ? "flex-start" : "center",
    alignItems: "stretch",
    gap: box.compact ? 2 : 4,
    paddingTop: expanded ? 12 : box.compact ? 11 : 0,
    border,
    borderRadius: 10,
    background: other ? "#fafbfd" : "#ffffff",
    color: other ? BODY : INK,
    textAlign: "left",
    opacity: role === "dim" ? DIMMED : 1,
    transition: "opacity .25s, border-color .25s",
  };
  const content = (
    <>
      <span style={{ fontFamily: MONO, fontSize: 13, lineHeight: "16px", overflowWrap: "anywhere" }}>{box.label}</span>
      <span style={{ fontFamily: "inherit", fontSize: 12, lineHeight: "14px", color: SECONDARY }}>{sub}</span>
      {expanded && type !== undefined && (
        <span
          style={{
            display: "flex",
            flexDirection: "column",
            marginTop: 4,
            paddingTop: 6,
            borderTop: "1px solid #e6eaf2",
          }}
        >
          {type.attributes.map((a) => {
            const nw = added.includes(a.name);
            return (
              <span
                key={a.name}
                style={{
                  height: ATTR_LINE,
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontFamily: MONO,
                  fontSize: 11.5,
                  lineHeight: `${ATTR_LINE}px`,
                  color: nw ? LINK_BLUE : BODY,
                }}
              >
                {a.name}
                {nw && <span style={{ fontFamily: "Ubuntu, sans-serif", fontSize: 11 }}>nouveau</span>}
              </span>
            );
          })}
        </span>
      )}
    </>
  );
  return (
    <>
      {other ? (
        <div style={style}>{content}</div>
      ) : (
        <button
          type="button"
          aria-pressed={pressed}
          aria-label={box.label}
          onClick={onClick}
          onMouseEnter={() => onHover(true)}
          onMouseLeave={() => onHover(false)}
          onFocus={() => onHover(true)}
          onBlur={() => onHover(false)}
          style={{ ...style, fontFamily: "inherit", cursor: "pointer" }}
        >
          {content}
        </button>
      )}
      {tag !== null && (
        <span
          style={{
            position: "absolute",
            left: box.x + box.w - 12,
            top: box.y - 10,
            transform: "translateX(-100%)",
            padding: "1px 8px",
            borderRadius: 999,
            background: NEW_BG,
            border: `1px solid ${NEW_BORDER}`,
            fontSize: 11,
            lineHeight: "16px",
            color: LINK_BLUE,
            whiteSpace: "nowrap",
            opacity: role === "dim" ? DIMMED : 1,
            pointerEvents: "none",
          }}
        >
          {tag}
        </span>
      )}
    </>
  );
}

function Legend({ doc }: { doc: OntologySchema }) {
  const hasOther = doc.links.some((l) =>
    [...l.sources, ...l.targets].some((r) => r.includes("/") && !r.startsWith(`${doc.name}/`)),
  );
  const hasFallback = doc.types.some((t) => /^unresolved_/.test(t.name));
  const swatch = (s: CSSProperties) => (
    <span
      aria-hidden="true"
      style={{ width: 22, height: 12, boxSizing: "border-box", borderRadius: 4, background: "#ffffff", ...s }}
    />
  );
  const item = { display: "inline-flex", alignItems: "center", gap: 6 } as const;
  return (
    <div
      style={{
        flex: "none",
        height: 16,
        marginTop: 10,
        display: "flex",
        alignItems: "center",
        gap: 18,
        fontSize: 12,
        lineHeight: "16px",
        color: BODY,
        whiteSpace: "nowrap",
      }}
    >
      <span style={item}>{swatch({ border: `1px solid ${BOX_BORDER}` })}type</span>
      {hasOther && (
        <span style={item}>
          {swatch({ border: `1px dashed ${FALLBACK_DOTS}`, background: "#fafbfd" })}autre ontologie
        </span>
      )}
      {hasFallback && <span style={item}>{swatch({ border: `1px dashed ${BOX_BORDER}` })}cible de repli</span>}
      <span style={item}>
        {swatch({ border: `1.5px solid ${LINK_BLUE}` })}
        <span style={{ color: LINK_BLUE }}>nouveau</span>
      </span>
      <span style={item}>
        <span aria-hidden="true" style={{ width: 5, height: 5, borderRadius: "50%", background: LINK_BLUE }} />
        modifié
      </span>
      {doc.links.length > 0 && <span style={{ marginLeft: "auto", color: SECONDARY }}>un lien est tracé une fois</span>}
    </div>
  );
}
