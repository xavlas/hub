// Stand-in for M1 core in M5 unit tests (core is a stub in the M5 worktree): ids as documented in section 5.1,
// KanopaiError, and an explain() spy so tests can check that views take their explanation from core.
import { createHash } from "node:crypto";
import { vi } from "vitest";
import type {
  AnchorType,
  Confidence,
  ErrorCode,
  Explanation,
  Ref,
  RelationClass,
  Status,
} from "../../../src/contract/index.ts";
import { ANCHOR_TYPES, DEFAULT_HINTS, RELATION_CLASSES } from "../../../src/contract/index.ts";

export class KanopaiError extends Error {
  readonly code: ErrorCode;
  readonly hint: string;
  readonly details: unknown;
  constructor(code: ErrorCode, message: string, hint?: string, details?: unknown) {
    super(message);
    this.code = code;
    this.hint = hint ?? DEFAULT_HINTS[code];
    this.details = details;
  }
}

export function isKanopaiError(e: unknown): e is KanopaiError {
  return e instanceof KanopaiError;
}

const hex = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);

export function nodeId(graphId: string, key: string): string {
  return `n-${hex(`${graphId}\u0000${key}`)}`;
}

export function linkId(graphId: string, cls: RelationClass, key: string): string {
  return `l-${cls}-${hex(`${graphId}\u0000${key}`)}`;
}

export function anchorNodeId(anchorId: string): string {
  return nodeId("anchors", anchorId);
}

export function isNodeId(id: string): boolean {
  return /^n-[0-9a-f]{24}$/.test(id);
}

export function classOfLinkId(id: string): RelationClass | null {
  const m = /^l-([a-z_]+)-[0-9a-f]{24}$/.exec(id);
  const cls = m?.[1];
  return cls && (RELATION_CLASSES as readonly string[]).includes(cls) ? (cls as RelationClass) : null;
}

export function parseAnchorId(anchorId: string): { type: AnchorType; slug: string } | null {
  const m = /^([a-z_]+):([a-z0-9][a-z0-9._-]{0,62})$/.exec(anchorId);
  if (!m || !(ANCHOR_TYPES as readonly string[]).includes(m[1] as string)) return null;
  return { type: m[1] as AnchorType, slug: m[2] as string };
}

export function refToId(
  ref: Ref,
  submissionGraph: string,
  linkClassOf: (graphId: string, linkType: string) => RelationClass,
): string {
  if ("id" in ref) return ref.id;
  if ("anchor" in ref) return anchorNodeId(ref.anchor);
  const graph = ref.graph ?? submissionGraph;
  if (ref.link_type) return linkId(graph, linkClassOf(graph, ref.link_type), ref.key);
  return nodeId(graph, ref.key);
}

export const explain = vi.fn(
  (i: { support_family: Explanation["level_basis"]; status: Status; confidence: Confidence }): Explanation => ({
    level_basis: i.support_family,
    caps: [],
    status_rule: `fake:${i.status}`,
    next_step: null,
  }),
);

// Pure property mapping: the real one, so views and the kernel read the same stored arbitration.
/** The real rule: views compute the code_changed input of explain() with it. */
export { codeChangedOnly, storedArbitration } from "../../../src/core/meta.ts";
