import type {
  AnchorType,
  Audience,
  Confidence,
  GapReason,
  PendingNature,
  PendingTriage,
  RealizationBasis,
  RelationClass,
  Status,
  VerdictFilter,
} from "../contract/index.ts";
import {
  ANCHOR_TYPES,
  AUDIENCES,
  CONFIDENCE_LEVELS,
  GAP_REASONS,
  LIMITS,
  PENDING_NATURES,
  PENDING_TRIAGES,
  REALIZATION_BASES,
  REL_TYPE,
  RELATION_CLASSES,
  STATUSES,
  VERDICT_FILTERS,
} from "../contract/index.ts";
import { KanopaiError } from "../core/index.ts";

/** Page size: default min(LIMITS.pageDefault, max); above max is LIMIT_EXCEEDED, never silently clamped. */
export function pageLimit(limit: number | undefined, max: number, fallback?: number): number {
  if (limit === undefined || limit === null) return fallback ?? Math.min(LIMITS.pageDefault, max);
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1) {
    throw new KanopaiError("INVALID_ARGUMENT", `limit must be an integer between 1 and ${max}`);
  }
  if (limit > max) {
    throw new KanopaiError("LIMIT_EXCEEDED", `limit ${limit} exceeds the maximum ${max} of this operation`, undefined, {
      limit,
      max,
    });
  }
  return limit;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      `unknown ${what} ${JSON.stringify(value)}`,
      `Use one of: ${allowed.join(", ")}.`,
    );
  }
  return value as T;
}

export function relationClass(value: unknown): RelationClass {
  return oneOf(value, RELATION_CLASSES, "relation class");
}

/** Validated, de-duplicated classes; null when absent and not required. */
export function relationClasses(values: unknown, required: boolean): RelationClass[] | null {
  if (values === undefined || values === null || (Array.isArray(values) && values.length === 0)) {
    if (required) throw new KanopaiError("INVALID_ARGUMENT", "classes must list at least one relation class");
    return null;
  }
  if (!Array.isArray(values)) throw new KanopaiError("INVALID_ARGUMENT", "classes must be a list of relation classes");
  return [...new Set(values.map(relationClass))];
}

/** Relationship type alternation built only from validated classes ("DEPENDS_ON|IMPLEMENTS"). */
export function relTypes(classes: readonly RelationClass[]): string {
  return classes.map((c) => REL_TYPE[relationClass(c)]).join("|");
}

export function statusValue(value: unknown): Status {
  return oneOf(value, STATUSES, "status");
}

export function confidenceValue(value: unknown): Confidence {
  return oneOf(value, CONFIDENCE_LEVELS, "confidence level");
}

export function gapReasonValue(value: unknown): GapReason {
  return oneOf(value, GAP_REASONS, "gap reason");
}

export function pendingNatureValue(value: unknown): PendingNature {
  return oneOf(value, PENDING_NATURES, "nature");
}

export function pendingTriageValue(value: unknown): PendingTriage {
  return oneOf(value, PENDING_TRIAGES, "triage");
}

/** The verdict filter of list_gaps and find_elements; "any" (the default) filters nothing. */
export function verdictFilterValue(value: unknown): VerdictFilter {
  if (value === undefined || value === null) return "any";
  return oneOf(value, VERDICT_FILTERS, "verdict filter");
}

/** The level_basis filter of find_elements (DECISIONS 25.7): null filters nothing. */
export function realizationBasisValue(value: unknown): RealizationBasis | null {
  if (value === undefined || value === null) return null;
  return oneOf(value, REALIZATION_BASES, "level_basis filter");
}

export function audienceValue(value: unknown): Audience {
  return oneOf(value, AUDIENCES, "audience");
}

export function anchorTypeValue(value: unknown): AnchorType {
  return oneOf(value, ANCHOR_TYPES, "anchor type");
}

export function directionValue(value: unknown, fallback?: "in" | "out" | "both"): "in" | "out" | "both" {
  if ((value === undefined || value === null) && fallback) return fallback;
  return oneOf(value, ["in", "out", "both"] as const, "direction");
}

export function requiredString(value: unknown, name: string): string {
  if (typeof value !== "string" || value === "") throw new KanopaiError("INVALID_ARGUMENT", `${name} is required`);
  return value;
}

export function optionalString(value: unknown, name: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value === "") {
    throw new KanopaiError("INVALID_ARGUMENT", `${name} must be a non-empty string`);
  }
  return value;
}

/** De-duplicated list of non-empty strings; null when absent. */
export function stringList(value: unknown, name: string, max?: number): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string" || v === "")) {
    throw new KanopaiError("INVALID_ARGUMENT", `${name} must be a list of non-empty strings`);
  }
  const list = [...new Set(value as string[])];
  if (max !== undefined && list.length > max) {
    throw new KanopaiError("LIMIT_EXCEEDED", `${name} lists ${list.length} values, the maximum is ${max}`);
  }
  return list;
}

const LUCENE_SPECIAL = /[\\+\-!():^[\]"{}~*?|&/]/g;

/**
 * Fulltext query from free text: each term is escaped and matched exactly or as a prefix
 * ("pil" finds "pilot"). Lower case keeps AND, OR and NOT from being read as operators.
 */
export function luceneQuery(text: string | null | undefined): string | null {
  if (text === undefined || text === null) return null;
  const terms = text
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(LUCENE_SPECIAL, (c) => `\\${c}`))
    .filter((t) => t !== "");
  if (terms.length === 0) return null;
  return terms.map((t) => `${t} ${t}*`).join(" ");
}

/**
 * A luceneQuery on label and natural_key of index node_scoped_search, restricted to these partitions, so the
 * index returns only their hits instead of the whole hub's. Fulltext fields are tokenized, so a phrase can also
 * match a longer value: callers keep their exact Cypher predicates on the partitions.
 */
export function luceneWithin(lucene: string, partitions: readonly ["graph_id" | "anchor_ref", string][]): string {
  const phrase = (v: string) => `"${v.replace(/["\\]/g, (c) => `\\${c}`)}"`;
  const scope = partitions.map(([field, value]) => `${field}:${phrase(value)}`).join(" OR ");
  return `(label:(${lucene}) OR natural_key:(${lucene})) AND (${scope})`;
}
