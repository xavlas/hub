// Labels, hashes, volatile and locator attributes, did-you-mean (docs/DESIGN.md sections 2.2, 3.1, 4.7).
import type { AttrValue, UpsertLinkItem, UpsertNodeItem } from "../contract/index.ts";
import { defaultLinkKey, KanopaiError, stableHash } from "../core/index.ts";
import type { AttributeDef, LinkTypeDef, NodeTypeDef, Ontology } from "./types.ts";

function typeDef(o: Ontology, kind: "node" | "link", type: string): NodeTypeDef | LinkTypeDef {
  const def = kind === "node" ? o.node_types[type] : o.link_types[type];
  if (!def) {
    throw new KanopaiError(
      "VALIDATION_FAILED",
      `unknown ${kind} type "${type}" in ontology ${o.ref}`,
      `get_ontology lists the ${kind} types.`,
    );
  }
  return def;
}

/** Neo4j's text index refuses values over about 8 KiB: a label longer than this is cut, the key stays whole. */
export const MAX_LABEL_CHARS = 4000;

function capLabel(label: string): string {
  const chars = Array.from(label);
  return chars.length <= MAX_LABEL_CHARS ? label : `${chars.slice(0, MAX_LABEL_CHARS - 1).join("")}…`;
}

export function labelOf(o: Ontology, item: UpsertNodeItem | UpsertLinkItem): string {
  return capLabel(rawLabelOf(o, item));
}

function rawLabelOf(o: Ontology, item: UpsertNodeItem | UpsertLinkItem): string {
  if (item.op === "upsert_link") {
    // Without the submission graph, a ref that names its graph is written "<graph>::<key>" (section 5.1).
    return item.key ?? defaultLinkKey(item.type, item.source, item.target, "");
  }
  if (typeof item.label === "string" && item.label.trim() !== "") return item.label;
  const attr = o.node_types[item.type]?.label_attribute;
  const v = attr === undefined ? undefined : item.attributes?.[attr];
  if (typeof v === "string" && v.trim() !== "") return v;
  if (typeof v === "number") return String(v);
  return item.key;
}

/** NFKC, lower case, trimmed, single spaces. */
export function labelKey(label: string): string {
  return label.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");
}

export function formHash(
  o: Ontology,
  kind: "node" | "link",
  type: string,
  attributes: Readonly<Record<string, AttrValue>>,
  anchorRef?: string | null,
): string {
  const def = typeDef(o, kind, type);
  const form: Record<string, AttrValue> = {};
  for (const a of "form" in def ? def.form : []) {
    const v = attributes[a];
    if (v !== undefined && v !== null) form[a] = v;
  }
  return stableHash({ type, form, anchor_ref: anchorRef ?? null });
}

export function contentHash(
  item: UpsertNodeItem | UpsertLinkItem,
  endpoints?: { source_id: string; target_id: string },
): string {
  const common = {
    type: item.type,
    gap: item.gap ?? null,
    attributes: item.attributes ?? {},
  };
  if (item.op === "upsert_node") {
    return stableHash({
      ...common,
      label: item.label ?? null,
      anchor_ref: item.anchor_ref ?? null,
      previous_keys: [...(item.previous_keys ?? [])].sort(),
    });
  }
  return stableHash({ ...common, source_id: endpoints?.source_id ?? null, target_id: endpoints?.target_id ?? null });
}

/** One hash per declared fallback key, in order; "" when one of its attributes is absent. */
export function fallbackKeyHashes(
  o: Ontology,
  type: string,
  attributes: Readonly<Record<string, AttrValue>>,
): string[] {
  const def = typeDef(o, "node", type) as NodeTypeDef;
  return def.fallback_keys.map((key, key_index) => {
    const values = key.map((a) => attributes[a]);
    if (values.some((v) => v === undefined || v === null)) return "";
    return stableHash({ type, key_index, values });
  });
}

const volatileCache = new WeakMap<NodeTypeDef | LinkTypeDef, ReadonlySet<string>>();

export function volatileAttributes(o: Ontology, kind: "node" | "link", type: string): ReadonlySet<string> {
  const def = typeDef(o, kind, type);
  let set = volatileCache.get(def);
  if (!set) {
    set = new Set(
      Object.entries(def.attributes as Record<string, AttributeDef>)
        .filter(([, a]) => a.volatile)
        .map(([n]) => n),
    );
    volatileCache.set(def, set);
  }
  return set;
}

function isAttrValue(v: unknown): v is AttrValue {
  if (typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.every((x) => typeof x === "string") || v.every((x) => typeof x === "number");
  return false;
}

export function locatorOf(
  o: Ontology,
  kind: "node" | "link",
  type: string,
  attributes: Readonly<Record<string, unknown>>,
): Record<string, AttrValue> {
  const def = kind === "node" ? o.node_types[type] : o.link_types[type];
  const out: Record<string, AttrValue> = {};
  for (const a of def?.locator ?? []) {
    const v = attributes[a];
    if (isAttrValue(v)) out[a] = v;
  }
  return out;
}

/** Optimal string alignment distance (Damerau-Levenshtein with adjacent transpositions). */
function distance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[] = new Array(rows * cols).fill(0);
  const at = (i: number, j: number) => d[i * cols + j] ?? 0;
  for (let i = 0; i < rows; i++) d[i * cols] = i;
  for (let j = 0; j < cols; j++) d[j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, at(i - 2, j - 2) + 1);
      d[i * cols + j] = v;
    }
  }
  return at(a.length, b.length);
}

/** Did-you-mean: the closest known name within Damerau-Levenshtein distance 2, else null. */
export function suggestAttribute(name: string, known: readonly string[]): string | null {
  if (known.includes(name)) return null;
  let best: string | null = null;
  let bestDistance = 3;
  for (const k of known) {
    if (Math.abs(k.length - name.length) >= bestDistance) continue;
    const dist = distance(name, k);
    if (dist < bestDistance) {
      best = k;
      bestDistance = dist;
    }
  }
  return best;
}
