import { randomBytes } from "node:crypto";
import type { AnchorType, EventKind, EvidenceSpec, Ref, RelationClass } from "../contract/index.ts";
import { ANCHOR_TYPES, ANCHORS_GRAPH_ID, RELATION_CLASSES } from "../contract/index.ts";
import { sha256Hex, stableHash } from "./canonical.ts";
import { isKanopaiError, KanopaiError } from "./errors.ts";

const NODE_ID = /^n-[0-9a-f]{24}$/;
const LINK_ID = /^l-([a-z_]+)-[0-9a-f]{24}$/;
// Same slug syntax as the natural_key patterns of catalog/anchors/1.0.0.yaml.
const ANCHOR_ID = /^([a-z_]+):([a-z0-9][a-z0-9._-]{0,62})$/;

function keyHash(graphId: string, key: string): string {
  return sha256Hex(`${graphId}\u0000${key}`).slice(0, 24);
}

/** "n-" + first 24 hex of sha256(graphId + "\u0000" + key). */
export function nodeId(graphId: string, key: string): string {
  return `n-${keyHash(graphId, key)}`;
}

/** "l-" + cls + "-" + first 24 hex of sha256(graphId + "\u0000" + key). */
export function linkId(graphId: string, cls: RelationClass, key: string): string {
  return `l-${cls}-${keyHash(graphId, key)}`;
}

/** nodeId("anchors", anchorId). */
export function anchorNodeId(anchorId: string): string {
  return nodeId(ANCHORS_GRAPH_ID, anchorId);
}

export function isNodeId(id: string): boolean {
  return NODE_ID.test(id);
}

export function classOfLinkId(id: string): RelationClass | null {
  const m = LINK_ID.exec(id);
  const cls = m?.[1];
  return cls !== undefined && (RELATION_CLASSES as readonly string[]).includes(cls) ? (cls as RelationClass) : null;
}

/** "application:pilot" -> { type: "application", slug: "pilot" }; null when malformed. */
export function parseAnchorId(anchorId: string): { type: AnchorType; slug: string } | null {
  const m = ANCHOR_ID.exec(anchorId);
  if (!m) return null;
  const [, type, slug] = m as unknown as [string, string, string];
  if (!(ANCHOR_TYPES as readonly string[]).includes(type)) return null;
  return { type: type as AnchorType, slug };
}

type KeyRef = { key: string; graph?: string; link_type?: string };

function refForm(ref: Ref): "key" | "anchor" | "id" {
  const r = ref as Partial<Record<string, unknown>> | null;
  if (r !== null && typeof r === "object") {
    if (typeof r.id === "string") return "id";
    if (typeof r.anchor === "string") return "anchor";
    if (typeof r.key === "string") return "key";
  }
  throw new KanopaiError("INVALID_ARGUMENT", "A ref must be {key, graph?, link_type?}, {anchor} or {id}.");
}

/** Key for the same graph, "<graph>::<key>" for another graph, "@<anchor id>" for an anchor, "#<id>" for an id. */
export function canonRef(ref: Ref, submissionGraph: string): string {
  switch (refForm(ref)) {
    case "id":
      return `#${(ref as { id: string }).id}`;
    case "anchor":
      return `@${(ref as { anchor: string }).anchor}`;
    default: {
      const r = ref as KeyRef;
      return r.graph === undefined || r.graph === submissionGraph ? r.key : `${r.graph}::${r.key}`;
    }
  }
}

/** `<type>(<canon(source)>-><canon(target)>)` (section 5.1). */
export function defaultLinkKey(type: string, source: Ref, target: Ref, submissionGraph: string): string {
  return `${type}(${canonRef(source, submissionGraph)}->${canonRef(target, submissionGraph)})`;
}

/** Kernel id of a ref; a link ref by key needs link_type, whose class is given by linkClassOf. Throws KanopaiError INVALID_ARGUMENT. */
export function refToId(
  ref: Ref,
  submissionGraph: string,
  linkClassOf: (graphId: string, linkType: string) => RelationClass,
): string {
  switch (refForm(ref)) {
    case "id": {
      const id = (ref as { id: string }).id;
      if (!isNodeId(id) && classOfLinkId(id) === null) {
        throw new KanopaiError("INVALID_ARGUMENT", `"${id}" is not a kernel id (n-<24 hex> or l-<class>-<24 hex>).`);
      }
      return id;
    }
    case "anchor": {
      const anchor = (ref as { anchor: string }).anchor;
      if (parseAnchorId(anchor) === null) {
        throw new KanopaiError(
          "INVALID_ARGUMENT",
          `"${anchor}" is not an anchor id ("<anchor_type>:<slug>", e.g. "application:pilot").`,
        );
      }
      return anchorNodeId(anchor);
    }
    default: {
      const r = ref as KeyRef;
      if (r.key === "") throw new KanopaiError("INVALID_ARGUMENT", "A ref by key needs a non-empty key.");
      const graphId = r.graph ?? submissionGraph;
      if (r.link_type === undefined) return nodeId(graphId, r.key);
      let cls: RelationClass;
      try {
        cls = linkClassOf(graphId, r.link_type);
      } catch (e) {
        if (isKanopaiError(e)) throw e;
        throw new KanopaiError("INVALID_ARGUMENT", `Unknown link type "${r.link_type}" for graph "${graphId}".`);
      }
      return linkId(graphId, cls, r.key);
    }
  }
}

// Polarity defaults to supports and overrules is a set, so specs that say the same thing hash the same.
function normalizeSpec(spec: EvidenceSpec): EvidenceSpec {
  const out: EvidenceSpec = { ...spec, polarity: spec.polarity ?? "supports" };
  // Who deposited it on the source instance does not make it another evidence: a re-import keeps the same ids.
  delete out.deposited_by;
  if (spec.overrules === undefined || spec.overrules.length === 0) delete out.overrules;
  else out.overrules = [...new Set(spec.overrules)].sort();
  return out;
}

/** "e-" + 24 hex: shared evidence by (submission, catalog key); inline evidence by (holder id, canonical spec). */
export function evidenceId(
  scope: { submissionId: string; ref: string } | { holderId: string; spec: EvidenceSpec },
): string {
  if ("submissionId" in scope) return `e-${stableHash({ shared: [scope.submissionId, scope.ref] })}`;
  return `e-${stableHash({ inline: [scope.holderId, normalizeSpec(scope.spec)] })}`;
}

/** "v-" + 24 hex of (submission, element, kind, discriminator). */
export function eventId(submissionId: string, elementId: string, kind: EventKind, discriminator?: string): string {
  return `v-${stableHash([submissionId, elementId, kind, discriminator ?? null])}`;
}

function stamp(now: Date): string {
  // 2026-10-13T15:30:12.345Z -> 20261013T153012Z
  return `${now.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
}

// 64 random bits: ids minted in the same second must not collide, since a collision would hand one caller's
// submission (or governance node) to another.
function suffix(): string {
  return randomBytes(8).toString("hex");
}

/** "s-YYYYMMDDTHHMMSSZ-<16 hex>", sortable by creation time. */
export function newSubmissionId(now: Date = new Date()): string {
  return `s-${stamp(now)}-${suffix()}`;
}

/** "<prefix>:YYYYMMDDTHHMMSSZ-<16 hex>". */
export function newGovernanceKey(
  prefix: "proposal" | "instruction" | "decision" | "commitment",
  now: Date = new Date(),
): string {
  return `${prefix}:${stamp(now)}-${suffix()}`;
}
