// Eyebrows, section headers and page titles of the tower mockups (parts/README.md), with their exact values.
import type { CSSProperties, ReactNode } from "react";

export const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

/** The colours of the tower, by role (SPEC 3.1). */
export const INK = "#121a38";
export const BODY = "#4a5675";
export const SECONDARY = "#6b7590";
export const DISABLED = "#b9c3da";
export const LINK_BLUE = "#0058ab";
export const ALERT = "#e9041e";
export const HYPOTHESIS = "#be4d00";
export const BORDER = "#dde3ee";
export const TINT = "#f4f6fa";
export const NAVY = "#121a38";
export const ON_NAVY = { text: "#dfe5f3", mono: "#c8d2ea", eyebrow: "#b9c3da", hypothesis: "#f0a46b", gap: "#ff8a98" };

/** A slug, a file:line, a version, a graph or ontology id: always mono. */
export function Mono({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <span style={{ fontFamily: MONO, ...style }}>{children}</span>;
}

/** « LU DANS LE HUB · VIEW:PARTS_MAP »; 12 px for band titles. */
export function Eyebrow({
  children,
  navy = false,
  size = 11,
  style,
}: {
  children: ReactNode;
  navy?: boolean;
  size?: 11 | 12;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        fontSize: size,
        letterSpacing: "0.14em",
        textTransform: "uppercase",
        color: navy ? ON_NAVY.eyebrow : SECONDARY,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** Eyebrow at left, its count at right. */
export function SectionHeader({ label, count, navy = false }: { label: ReactNode; count?: ReactNode; navy?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
      <span
        style={{
          fontSize: 11,
          letterSpacing: "0.14em",
          textTransform: "uppercase",
          color: navy ? ON_NAVY.eyebrow : SECONDARY,
        }}
      >
        {label}
      </span>
      {count !== undefined && <span style={{ fontSize: 12, color: navy ? ON_NAVY.eyebrow : SECONDARY }}>{count}</span>}
    </div>
  );
}

/** A section: its header with the count, then its rows (gap 2). */
export function Section({
  label,
  count,
  navy = false,
  children,
  style,
}: {
  label: ReactNode;
  count?: ReactNode;
  navy?: boolean;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8, ...style }}>
      <SectionHeader label={label} count={count} navy={navy} />
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>{children}</div>
    </section>
  );
}

/** « Les vues » with its blue second line; 30 px on Catalogue. */
export function PageTitle({ children, em, size = 38 }: { children: ReactNode; em?: ReactNode; size?: 38 | 30 }) {
  return (
    <h1
      style={{
        margin: 0,
        fontSize: size,
        fontWeight: 300,
        letterSpacing: "-0.025em",
        lineHeight: size === 30 ? 1.12 : 1.1,
        color: INK,
      }}
    >
      {children}
      {em !== undefined && (
        <>
          <br />
          <em style={{ fontWeight: 300, color: LINK_BLUE }}>{em}</em>
        </>
      )}
    </h1>
  );
}

/** Title of a navy panel, 24/300. */
export function NavyTitle({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 24, fontWeight: 300, lineHeight: 1.15, color: "#ffffff" }}>{children}</div>;
}

/** The one quiet line under a title (« Une vue se demande à l'agent. »). */
export function Quiet({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 12, color: SECONDARY }}>{children}</div>;
}
