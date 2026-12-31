// The indicators of a platform sheet: a thick arc with rounded ends, a coloured part for what is shown and a dark grey
// part for the rest. Each one says in words what it counts, so the arc is never the only reading.
import { BODY, INK, MONO, SECONDARY } from "./text.tsx";

/** Part of the arc that is coloured: 0 draws the grey arc alone, 1 the coloured one alone. */
export interface GaugeItem {
  /** What the centre says: a count, or nothing. */
  value: string | null;
  /** What it counts, under the arc. */
  label: string;
  ratio: number;
}

const SIZE = 44;
const STROKE = 5;
const RADIUS = (SIZE - STROKE) / 2;
const CENTRE = SIZE / 2;
/** Three quarters of a circle, open at the bottom: starts at 135° and turns 270° clockwise. */
const START = 135;
const SWEEP = 270;
export const GAUGE_FILL = "#4a9eff";
export const GAUGE_TRACK = "#4a5675";

const point = (deg: number): string => {
  const a = (deg * Math.PI) / 180;
  return `${(CENTRE + RADIUS * Math.cos(a)).toFixed(2)} ${(CENTRE + RADIUS * Math.sin(a)).toFixed(2)}`;
};
const ARC = `M ${point(START)} A ${RADIUS} ${RADIUS} 0 1 1 ${point(START + SWEEP)}`;

export function Gauge({ value, label, ratio }: GaugeItem) {
  const part = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  return (
    <li style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, minWidth: 0, flex: "1 1 0" }}>
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
        <path d={ARC} fill="none" stroke={GAUGE_TRACK} strokeWidth={STROKE} strokeLinecap="round" />
        {part > 0 && (
          <path
            d={ARC}
            fill="none"
            stroke={GAUGE_FILL}
            strokeWidth={STROKE}
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={`${(part * 100).toFixed(2)} 100`}
          />
        )}
        {value !== null && (
          <text
            x={CENTRE}
            y={CENTRE + 3.5}
            textAnchor="middle"
            fontFamily={MONO}
            fontSize={value.length > 5 ? 8 : 10}
            fill={INK}
          >
            {value}
          </text>
        )}
      </svg>
      <span style={{ fontSize: 10, lineHeight: 1.2, color: BODY, textAlign: "center" }}>{label}</span>
    </li>
  );
}

/** A row of gauges; `summary` is the same thing said in a sentence, for a screen reader. */
export function Gauges({ items, summary }: { items: readonly GaugeItem[]; summary: string }) {
  return (
    <ul
      aria-label={summary}
      style={{ display: "flex", gap: 4, margin: 0, padding: 0, listStyle: "none", color: SECONDARY }}
    >
      {items.map((g) => (
        <Gauge key={g.label} {...g} />
      ))}
    </ul>
  );
}
