// The blocks of the tower mockups (parts/README.md), with their exact values: stat tiles, the graph frame and its
// legend, the white side sheet, the navy panel and its cards, source chips, view, ontology and floor cards, bands.
// The mockups place them at fixed x in a 1344 px box; here the side columns keep their widths and the centre takes
// what is left (Columns), so a wider or narrower window changes only the centre.
import type { CSSProperties, MouseEvent, ReactNode, Ref } from "react";
import { Link } from "react-router";
import { presentationWord } from "../words.ts";
import { CountBadge, Tag } from "./controls.tsx";
import { ALERT, BODY, BORDER, DISABLED, Eyebrow, INK, MONO, NAVY, ON_NAVY, SECONDARY, TINT } from "./text.tsx";

/**
 * Column widths and gaps of each screen, from the mockups' content box (README "The content box"): a number is a fixed
 * width, "fill" takes the rest.
 */
export const COLUMNS = {
  explorer: { widths: ["fill", 404], gaps: [16] },
  hub: { widths: ["fill", 356], gaps: [28] },
  catalog: { widths: [296, "fill", 312], gaps: [16, 16] },
  gallery: { widths: [316, "fill"], gaps: [24] },
} as const;

/** The content box as a row of columns, full height. */
export function Columns({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div style={{ display: "flex", height: "100%", minHeight: 0, ...style }}>{children}</div>;
}

/** One column: `width` fixed, or "fill"; `gap` before it. Scrolls on its own when `scroll`. */
export function Column({
  width,
  gap = 0,
  scroll = false,
  children,
  style,
}: {
  width: number | "fill";
  gap?: number;
  scroll?: boolean;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div
      className={scroll ? "kt-scroll" : undefined}
      style={{
        position: "relative",
        ...(width === "fill" ? { flex: 1, minWidth: 0 } : { flex: "none", width }),
        marginLeft: gap,
        height: "100%",
        minHeight: 0,
        boxSizing: "border-box",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>{children}</div>;
}

/** « 46 applications »; red when `alert` and above zero. */
export function StatTile({
  value,
  label,
  alert = false,
}: {
  value: number | string;
  label: ReactNode;
  alert?: boolean;
}) {
  const red = alert && typeof value === "number" && value > 0;
  return (
    <div style={{ padding: "12px 14px", borderRadius: 12, background: TINT }}>
      <div style={{ fontSize: 30, fontWeight: 300, letterSpacing: "-0.02em", lineHeight: 1, color: red ? ALERT : INK }}>
        {value}
      </div>
      <div style={{ marginTop: 6, fontSize: 12, color: BODY }}>{label}</div>
    </div>
  );
}

/**
 * The tinted frame of a graph: header (eyebrow at left, controls at right), canvas, legend line. The canvas is
 * position:relative; draw in it with absolute positions. `corner` sits in its top-right corner (the recentre button).
 */
export function GraphFrame({
  eyebrow,
  heading,
  note,
  controls,
  corner,
  legend,
  help,
  children,
  canvasRef,
  onCanvasClick,
  style,
}: {
  eyebrow?: ReactNode;
  /** Instead of the eyebrow, in its own type. */
  heading?: ReactNode;
  /** A line under the header: what the drawing leaves out, and why. */
  note?: ReactNode;
  controls?: ReactNode;
  corner?: ReactNode;
  legend?: ReactNode;
  help?: ReactNode;
  children: ReactNode;
  canvasRef?: Ref<HTMLDivElement>;
  onCanvasClick?: (e: MouseEvent<HTMLDivElement>) => void;
  style?: CSSProperties;
}) {
  return (
    <section
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        padding: "14px 18px 12px",
        borderRadius: 16,
        background: TINT,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        ...style,
      }}
    >
      <div style={{ minHeight: 26, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        {heading ?? <Eyebrow>{eyebrow}</Eyebrow>}
        {controls !== undefined && (
          // The controls wrap onto a second line instead of running under the sheet next to the frame.
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "flex-end",
              alignItems: "center",
              gap: 6,
              minWidth: 0,
            }}
          >
            {controls}
          </div>
        )}
      </div>
      {note !== undefined && <div style={{ fontSize: 12.5, lineHeight: "16px", color: SECONDARY }}>{note}</div>}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: a background click clears the choice; the keyboard reaches each node */}
      <div
        ref={canvasRef}
        onClick={onCanvasClick}
        style={{ position: "relative", flex: 1, minHeight: 0, overflow: "hidden", cursor: "grab" }}
      >
        {children}
        {corner !== undefined && <div style={{ position: "absolute", top: 0, right: 0 }}>{corner}</div>}
      </div>
      {(legend !== undefined || help !== undefined) && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 18,
            fontSize: 12,
            lineHeight: "16px",
            color: BODY,
            whiteSpace: "nowrap",
          }}
        >
          {legend}
          {/* the help gives way to the legend: cut with « … » rather than running out of the frame */}
          {help !== undefined && (
            <span
              style={{
                marginLeft: "auto",
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                color: SECONDARY,
              }}
            >
              {help}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

export type LegendMark = "node" | "asserted" | "hypothesis" | "confirmed" | "gap" | "route" | "loop" | "looped";

/** One item of a graph legend: list only what is on screen. */
export function LegendItem({ mark, children }: { mark: LegendMark; children: ReactNode }) {
  const swatch: Record<LegendMark, CSSProperties> = {
    node: { width: 9, height: 9, borderRadius: "50%", background: "#5a6b8c" },
    asserted: { width: 18, height: 2, background: "#8a94ad" },
    hypothesis: {
      width: 18,
      height: 2,
      background: "repeating-linear-gradient(90deg, #be4d00 0 5px, transparent 5px 9px)",
    },
    confirmed: { width: 18, height: 2.6, background: INK },
    gap: {
      width: 9,
      height: 9,
      boxSizing: "border-box",
      borderRadius: "50%",
      border: `1.5px dashed ${ALERT}`,
      background: "#ffffff",
    },
    route: { width: 18, height: 1, background: "#cfd6e4" },
    loop: { width: 18, height: 2, background: ALERT },
    looped: {
      width: 11,
      height: 11,
      boxSizing: "border-box",
      borderRadius: "50%",
      border: `1.8px solid ${ALERT}`,
      background: "#5a6b8c",
      backgroundClip: "content-box",
      padding: 1,
    },
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span aria-hidden="true" style={swatch[mark]} />
      {children}
    </span>
  );
}

/** The white sheet at the right of the Explorer; give it a React key to replay its entrance on a new choice. */
export function SideSheet({ children, label, style }: { children: ReactNode; label?: string; style?: CSSProperties }) {
  return (
    <aside
      className="kt-sheet kt-scroll"
      aria-label={label}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        padding: "18px 20px",
        display: "flex",
        flexDirection: "column",
        gap: 18,
        background: "#ffffff",
        border: `1px solid ${BORDER}`,
        borderRadius: 16,
        ...style,
      }}
    >
      {children}
    </aside>
  );
}

/** Eyebrow, 22 px title, mono subtitle. */
export function SheetHead({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <div style={{ fontSize: 22, fontWeight: 400, letterSpacing: "-0.01em", lineHeight: 1.2, color: INK }}>
        {title}
      </div>
      {subtitle !== undefined && <div style={{ fontFamily: MONO, fontSize: 12, color: SECONDARY }}>{subtitle}</div>}
    </div>
  );
}

/** The navy panel at the right of the floors view, Catalogue and Hub. */
export function NavyPanel({ children, label, style }: { children: ReactNode; label?: string; style?: CSSProperties }) {
  return (
    <aside
      className="kt-scroll-navy"
      aria-label={label}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        padding: "20px 20px 24px",
        display: "flex",
        flexDirection: "column",
        gap: 18,
        borderRadius: 16,
        background: NAVY,
        color: "#ffffff",
        ...style,
      }}
    >
      {children}
    </aside>
  );
}

const linkCardStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: 6,
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  border: 0,
  borderRadius: 10,
  color: "#ffffff",
  textAlign: "left",
  cursor: "pointer",
  textDecoration: "none",
};

/**
 * A card of the navy panel: a button, a link to another screen (`to`), or a plain box (`static`, the key cards of
 * Hub). Its first line is usually a mono slug with LinkMeta at right (NavyCardLine).
 */
export function NavyCard({
  children,
  onClick,
  to,
  label,
}: {
  children: ReactNode;
  onClick?: () => void;
  to?: string;
  label?: string;
}) {
  if (to !== undefined) {
    return (
      <Link className="kt-row-navy" to={to} aria-label={label} style={linkCardStyle}>
        {children}
      </Link>
    );
  }
  if (onClick !== undefined) {
    return (
      <button type="button" className="kt-row-navy" onClick={onClick} aria-label={label} style={linkCardStyle}>
        {children}
      </button>
    );
  }
  return <div style={{ ...linkCardStyle, background: "#1c2547", cursor: "default" }}>{children}</div>;
}

/** Mono slug at left, a right part (LinkMeta navy) at right. */
export function NavyCardLine({ slug, right }: { slug: ReactNode; right?: ReactNode }) {
  return (
    <span style={{ display: "flex", width: "100%", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
      <span style={{ fontFamily: MONO, fontSize: 12, color: "#ffffff" }}>{slug}</span>
      {right}
    </span>
  );
}

/** « PreserveServiceImpl.java:118 »: two at most; the rest is not drawn. */
export function SourceChips({ sources, navy = false }: { sources: readonly string[]; navy?: boolean }) {
  const shown = sources.slice(0, 2);
  if (shown.length === 0) return null;
  if (navy) {
    return (
      <span style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {shown.map((s) => (
          <span
            key={s}
            style={{
              padding: "2px 6px",
              borderRadius: 4,
              background: "#0e1430",
              fontFamily: MONO,
              fontSize: 11,
              color: ON_NAVY.mono,
            }}
          >
            {s}
          </span>
        ))}
      </span>
    );
  }
  return (
    <div
      style={{ display: "flex", flexDirection: "column", gap: 3, paddingLeft: 10, borderLeft: `2px solid ${BORDER}` }}
    >
      {shown.map((s) => (
        <span key={s} style={{ fontFamily: MONO, fontSize: 10.5, color: SECONDARY }}>
          {s}
        </span>
      ))}
    </div>
  );
}

const pickStyle = (active: boolean): CSSProperties => ({
  display: "flex",
  flexDirection: "column",
  gap: 6,
  boxSizing: "border-box",
  padding: "10px 12px",
  // at rest the kt-pick class draws the border, so that its hover wins
  ...(active ? { border: `1px solid ${INK}` } : {}),
  borderRadius: 12,
  background: active ? INK : "#ffffff",
  color: active ? "#ffffff" : INK,
  textAlign: "left",
  cursor: "pointer",
  textDecoration: "none",
});

/** A view of the gallery: title, « agent · 11 h 15 », its form. */
export function ViewCard({
  title,
  meta,
  presentation,
  active = false,
  onClick,
  to,
  style,
}: {
  title: ReactNode;
  meta: ReactNode;
  presentation: string;
  active?: boolean;
  onClick?: () => void;
  to?: string;
  style?: CSSProperties;
}) {
  const body = (
    <>
      <span style={{ fontSize: 13.5, fontWeight: 500, lineHeight: 1.3 }}>{title}</span>
      <span style={{ fontSize: 11, color: active ? DISABLED : SECONDARY }}>{meta}</span>
      <span>
        <Tag navy={active}>{presentationWord(presentation)}</Tag>
      </span>
    </>
  );
  if (to !== undefined) {
    return (
      <Link
        to={to}
        className={active ? undefined : "kt-pick"}
        aria-current={active ? "true" : undefined}
        style={{ ...pickStyle(active), ...style }}
      >
        {body}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={active ? undefined : "kt-pick"}
      aria-pressed={active}
      onClick={onClick}
      style={{ ...pickStyle(active), ...style }}
    >
      {body}
    </button>
  );
}

/** An ontology of the catalog: mono name, « 1 graphe »; grey without a graph. */
export function OntologyCard({
  name,
  graphs,
  active = false,
  onClick,
  style,
}: {
  name: string;
  graphs: number;
  active?: boolean;
  onClick: () => void;
  style?: CSSProperties;
}) {
  const none = graphs === 0;
  return (
    <button
      type="button"
      className={active ? undefined : "kt-pick"}
      aria-pressed={active}
      onClick={onClick}
      style={{ ...pickStyle(active), ...(none && !active ? { color: DISABLED } : {}), ...style }}
    >
      <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 500 }}>{name}</span>
      {!none && (
        <span>
          <CountBadge navy={active}>{graphs > 1 ? `${graphs} graphes` : "1 graphe"}</CountBadge>
        </span>
      )}
    </button>
  );
}

/** The red ↺ on a floor card that sits in a loop. */
export function LoopBadge() {
  return (
    <span
      role="img"
      aria-label="dans une boucle"
      style={{
        position: "absolute",
        top: -9,
        right: 12,
        width: 20,
        height: 20,
        borderRadius: "50%",
        background: ALERT,
        color: "#ffffff",
        fontSize: 12,
        lineHeight: "20px",
        textAlign: "center",
        boxShadow: "0 0 0 2px #ffffff",
      }}
    >
      ↺
    </span>
  );
}
