// The cells of a view row (ViewCell): a scalar, a list, a map, or the reference of an element. What the table shows,
// how it sorts them, and the references a row holds.
import type { ViewCell, ViewElementRef } from "@kanopai/server/contract";

export function isRef(c: ViewCell): c is ViewElementRef {
  return (
    c !== null &&
    typeof c === "object" &&
    !Array.isArray(c) &&
    (c.kind === "node" || c.kind === "link") &&
    typeof c.id === "string" &&
    "source_id" in c
  );
}

/** The element references a cell holds, in order: itself, the items of a list, the values of a map. */
export function refsOf(c: ViewCell): ViewElementRef[] {
  if (c === null || typeof c !== "object") return [];
  if (Array.isArray(c)) return c.flatMap(refsOf);
  if (isRef(c)) return [c];
  return Object.values(c).flatMap(refsOf);
}

/** A cell as plain text, for sorting: an element by its label, a list by its items, a map as compact JSON. */
export function cellText(c: ViewCell): string {
  if (c === null) return "";
  if (typeof c !== "object") return String(c);
  if (Array.isArray(c)) return c.map(cellText).join(", ");
  return isRef(c) ? c.label : JSON.stringify(c);
}

// Numeric collation so that TOY_2 comes before TOY_10, which codes and table names ask for.
const collator = new Intl.Collator("fr", { numeric: true });

export type SortDirection = "asc" | "desc";

const asNumber = (c: ViewCell): number | null =>
  typeof c === "number" ? c : typeof c === "boolean" ? Number(c) : null;

/** Numbers by value (before text), text with the French collation, an element by its label. Nulls are not compared. */
export function compareCells(a: ViewCell, b: ViewCell): number {
  const x = asNumber(a);
  const y = asNumber(b);
  if (x !== null && y !== null) return x - y;
  if (x !== null) return -1;
  if (y !== null) return 1;
  return collator.compare(cellText(a), cellText(b));
}

/** The rows ordered by one column, ascending or descending, the rows without a value (null) last either way. */
export function sortRows<R>(rows: readonly R[], cell: (row: R) => ViewCell, direction: SortDirection): R[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = cell(a);
    const y = cell(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return sign * compareCells(x, y);
  });
}

/** An item list needs keys, and an item has none of its own: its text, numbered among the equal ones. */
export function keyed<T>(items: readonly T[], text: (item: T) => string): { key: string; item: T }[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = text(item);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { key: `${base}#${n}`, item };
  });
}
