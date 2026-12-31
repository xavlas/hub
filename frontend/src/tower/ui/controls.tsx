// Rows, tags, badges, chips, buttons and the segmented control of the tower mockups (parts/README.md), with their exact
// values. Hover lives in the kt-* classes of tower.css. Every button is type="button": nothing in the tower submits.
import type { CSSProperties, ReactNode } from "react";
import { levelWord, linkWord } from "../words.ts";
import { BODY, BORDER, DISABLED, HYPOTHESIS, INK, MONO, ON_NAVY, SECONDARY, TINT } from "./text.tsx";

/** « appel · hypothèse »: the level word only when it is a hypothesis; one link word per kind, joined by « · ». */
export function LinkMeta({
  links,
  level,
  navy = false,
}: {
  links: readonly string[];
  level?: string | null;
  navy?: boolean;
}) {
  const words = [...new Set(links.map(linkWord))].join(" · ");
  return (
    <span style={{ fontSize: 12, color: navy ? ON_NAVY.mono : SECONDARY }}>
      {words}
      {level === "hypothesis" && (
        <>
          {" · "}
          <span style={{ color: navy ? ON_NAVY.hypothesis : HYPOTHESIS }}>{levelWord(level)}</span>
        </>
      )}
    </span>
  );
}

/** A row of a list: a mono slug at left (ellipsis), a 12 px secondary part at right. */
export function Row({
  label,
  right,
  mono = true,
  onClick,
  title,
  current = false,
}: {
  label: ReactNode;
  right?: ReactNode;
  mono?: boolean;
  onClick?: () => void;
  title?: string;
  /** Forces the hover background: the row open in a sheet. */
  current?: boolean;
}) {
  return (
    <button
      type="button"
      className="kt-row"
      onClick={onClick}
      title={title}
      aria-current={current ? "true" : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        boxSizing: "border-box",
        padding: "8px 10px",
        border: 0,
        borderRadius: 8,
        fontSize: 13,
        color: INK,
        textAlign: "left",
        cursor: onClick === undefined ? "default" : "pointer",
      }}
    >
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          ...(mono ? { fontFamily: MONO, fontSize: 12 } : {}),
        }}
      >
        {label}
      </span>
      {right !== undefined &&
        (typeof right === "string" ? <span style={{ fontSize: 12, color: SECONDARY }}>{right}</span> : right)}
    </button>
  );
}

/** A passive word: kind, form, level, coverage. `partial` draws « partiel » in the lu-en-partie encoding. */
export function Tag({
  children,
  partial = false,
  navy = false,
}: {
  children: ReactNode;
  partial?: boolean;
  navy?: boolean;
}) {
  const style: CSSProperties = navy
    ? partial
      ? { padding: "2px 10px", borderRadius: 999, border: `1px dashed ${ON_NAVY.eyebrow}`, color: ON_NAVY.gap }
      : { padding: "3px 10px", borderRadius: 999, background: "#2a3460", color: ON_NAVY.text, border: 0 }
    : {
        padding: "2px 10px",
        borderRadius: 999,
        background: "#ffffff",
        border: partial ? `1px dashed ${DISABLED}` : `1px solid ${BORDER}`,
        color: partial ? "#b4233a" : BODY,
      };
  return <span style={{ fontSize: 12, lineHeight: "16px", whiteSpace: "nowrap", ...style }}>{children}</span>;
}

/** « 1 graphe ». */
export function CountBadge({ children, navy = false }: { children: ReactNode; navy?: boolean }) {
  return (
    <span
      style={{
        padding: "1px 8px",
        borderRadius: 999,
        background: navy ? "#2a3460" : TINT,
        fontSize: 11,
        lineHeight: "16px",
        color: navy ? ON_NAVY.text : BODY,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </span>
  );
}

/** A filter that shows or hides a kind of link: « appel 101 »; off is struck through. */
export function FilterChip({
  label,
  count,
  on,
  onToggle,
}: {
  label: ReactNode;
  count?: ReactNode;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      style={{
        padding: "5px 12px",
        borderRadius: 999,
        fontSize: 13,
        lineHeight: "16px",
        cursor: "pointer",
        ...(on
          ? { border: `1px solid ${TINT}`, background: TINT, color: INK }
          : {
              border: `1px dashed ${BORDER}`,
              background: "transparent",
              color: SECONDARY,
              textDecoration: "line-through",
            }),
      }}
    >
      {label}
      {count !== undefined && <span style={{ color: SECONDARY }}> {count}</span>}
    </button>
  );
}

interface ButtonProps {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
  style?: CSSProperties;
  "aria-label"?: string;
}

/** The discreet action on white (« Exporter », « Copier »); `small` inside a row. */
export function GhostButton({
  children,
  onClick,
  disabled,
  title,
  style,
  small = false,
  ...rest
}: ButtonProps & { small?: boolean }) {
  return (
    <button
      type="button"
      className="kt-ghost"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={rest["aria-label"]}
      style={{
        padding: small ? "4px 12px" : "7px 14px",
        borderRadius: 999,
        background: "#ffffff",
        color: disabled ? DISABLED : INK,
        fontSize: small ? 12 : 13,
        lineHeight: "16px",
        cursor: disabled ? "default" : "pointer",
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {children}
    </button>
  );
}

/** The ghost button of a navy panel, pinned at its bottom (« ← Toutes les vues », « Créer une clé »). */
export function GhostNavyButton({
  children,
  onClick,
  disabled,
  title,
  style,
  pinned = true,
  ...rest
}: ButtonProps & { pinned?: boolean }) {
  return (
    <button
      type="button"
      className="kt-ghost-navy"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={rest["aria-label"]}
      style={{
        ...(pinned ? { marginTop: "auto", alignSelf: "flex-start" } : {}),
        padding: "9px 14px",
        borderRadius: 999,
        background: "transparent",
        color: ON_NAVY.text,
        fontSize: 13,
        lineHeight: "16px",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.5 : 1,
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {children}
    </button>
  );
}

export interface SegmentOption<T extends string | number> {
  value: T;
  label: ReactNode;
  /** Why this choice says nothing here: it is greyed, and a click tells the reason (onRefused). */
  refused?: string | null;
}

/** « Profondeur 1 2 3 », « Largeur 5 10 20 Tous », « Regrouper Aucun Genre Étages Boucles ». */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  onRefused,
  disabled = false,
  faint = false,
  onWhite = false,
  wide = false,
}: {
  label: string;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  onRefused?: (reason: string) => void;
  disabled?: boolean;
  /** Has no effect here, each option saying why: grey, but still read and hovered. */
  faint?: boolean;
  /** On a white column: tinted container without border. */
  onWhite?: boolean;
  /** Word segments (Regrouper): 7 px side padding. */
  wide?: boolean;
}) {
  return (
    <fieldset
      aria-label={label}
      style={{
        margin: 0,
        minWidth: 0,
        display: "inline-flex",
        alignItems: "center",
        padding: 3,
        gap: 2,
        borderRadius: 999,
        ...(onWhite ? { background: TINT, border: 0 } : { background: "#ffffff", border: `1px solid ${BORDER}` }),
        opacity: disabled || faint ? 0.5 : 1,
      }}
    >
      <span style={{ padding: "0 4px 0 6px", fontSize: 12, color: SECONDARY }}>{label}</span>
      {options.map((o) => {
        const on = o.value === value;
        const refused = o.refused ?? null;
        return (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={on}
            aria-disabled={refused !== null || undefined}
            title={refused ?? undefined}
            disabled={disabled}
            onClick={() => (refused === null ? onChange(o.value) : onRefused?.(refused))}
            style={{
              minWidth: 24,
              padding: wide ? "4px 7px" : "4px 6px",
              border: 0,
              borderRadius: 999,
              background: on ? INK : "transparent",
              color: on ? "#ffffff" : refused === null ? BODY : DISABLED,
              fontSize: 12,
              lineHeight: "14px",
              cursor: disabled ? "default" : "pointer",
              transition: "background .25s,color .25s",
            }}
          >
            {o.label}
          </button>
        );
      })}
    </fieldset>
  );
}

/** A 28 px round button with a 14 px icon; the recentre button by default. */
export function IconButton({
  label,
  onClick,
  children = <RecentreIcon />,
  style,
}: {
  label: string;
  onClick: () => void;
  children?: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{
        width: 28,
        height: 28,
        padding: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: "50%",
        border: `1px solid ${BORDER}`,
        background: "#ffffff",
        color: BODY,
        cursor: "pointer",
        ...style,
      }}
    >
      {children}
    </button>
  );
}

export function RecentreIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1.5 5V1.5H5M9 1.5h3.5V5M12.5 9v3.5H9M5 12.5H1.5V9" />
    </svg>
  );
}
