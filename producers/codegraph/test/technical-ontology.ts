// An independent check of produced items against catalog/technical/1.2.0.yaml (types, declared attributes and their
// types, required attributes, gap rules, endpoint types), so mapping mistakes show before the server's instruction.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { DeltaItem, Ref } from "@kanopai/server/contract";
import { PROC_FILE_ATTRIBUTES } from "../src/mapping.ts";

interface AttrDef {
  type: string;
  required?: boolean;
  max_length?: number;
  values?: string[];
}
interface NodeTypeDef {
  gap: "never" | "allowed" | "always";
  attributes?: Record<string, AttrDef>;
}
interface LinkTypeDef {
  class: string;
  source: string[];
  target: string[];
  gap: "never" | "allowed" | "always";
  attributes?: Record<string, AttrDef>;
}
interface OntologyDoc {
  type_groups: Record<string, string[]>;
  node_types: Record<string, NodeTypeDef>;
  link_types: Record<string, LinkTypeDef>;
}

const root = new URL("../../../", import.meta.url);

/** The free-enrichment attributes the adapter puts on Pro*C file nodes, checked with their intended types. */
const PROC_FILE_DEFS: Record<string, AttrDef> = Object.fromEntries(
  Object.entries(PROC_FILE_ATTRIBUTES).map(([name, type]) => [name, { type }]),
);

export async function loadTechnical(): Promise<OntologyDoc> {
  // yaml is a dependency of @kanopai/server, which the producer depends on.
  const require = createRequire(new URL("server/package.json", root));
  const yaml = (await import(require.resolve("yaml"))) as { parse(text: string, options: object): unknown };
  const text = readFileSync(new URL("catalog/technical/1.2.0.yaml", root), "utf8");
  return yaml.parse(text, { merge: true, uniqueKeys: true }) as OntologyDoc;
}

function expand(doc: OntologyDoc, endpoints: string[]): Set<string> {
  const out = new Set<string>();
  const visit = (e: string) => {
    if (e === "*") for (const t of Object.keys(doc.node_types)) out.add(t);
    else if (e.startsWith("@")) for (const m of doc.type_groups[e.slice(1)] ?? []) visit(m);
    else out.add(e);
  };
  for (const e of endpoints) visit(e);
  return out;
}

function checkValue(name: string, def: AttrDef, v: unknown): string | null {
  const isString = typeof v === "string";
  switch (def.type) {
    case "string":
    case "text":
    case "date":
      if (!isString) return `${name} is not a string`;
      if (def.max_length !== undefined && v.length > def.max_length) return `${name} longer than ${def.max_length}`;
      return null;
    case "enum":
      return isString && (def.values ?? []).includes(v) ? null : `${name} not in enum`;
    case "integer":
      return Number.isInteger(v) ? null : `${name} is not an integer`;
    case "number":
      return typeof v === "number" && Number.isFinite(v) ? null : `${name} is not a number`;
    case "boolean":
      return typeof v === "boolean" ? null : `${name} is not a boolean`;
    case "string[]":
      return Array.isArray(v) && v.every((x) => typeof x === "string") ? null : `${name} is not a string list`;
    case "integer[]":
      return Array.isArray(v) && v.every((x) => Number.isInteger(x)) ? null : `${name} is not an integer list`;
    default:
      return `${name} has unknown type ${def.type}`;
  }
}

function checkAttributes(where: string, defs: Record<string, AttrDef>, attrs: Record<string, unknown>): string[] {
  const problems: string[] = [];
  for (const [name, def] of Object.entries(defs)) {
    if (def.required && !(name in attrs)) problems.push(`${where}: missing required ${name}`);
  }
  for (const [name, value] of Object.entries(attrs)) {
    const def = defs[name];
    if (def === undefined) problems.push(`${where}: undeclared attribute ${name}`);
    else {
      const p = checkValue(name, def, value);
      if (p) problems.push(`${where}: ${p}`);
    }
  }
  return problems;
}

function gapProblem(where: string, rule: "never" | "allowed" | "always", hasGap: boolean): string | null {
  if (rule === "never" && hasGap) return `${where}: gap on a type with gap: never`;
  if (rule === "always" && !hasGap) return `${where}: no gap on a type with gap: always`;
  return null;
}

/** Problems of a whole stream: per-item checks plus endpoint resolution against the emitted nodes. */
export function checkItems(doc: OntologyDoc, all: readonly DeltaItem[]): string[] {
  const problems: string[] = [];
  const nodeTypes = new Map<string, string>();
  for (const item of all) {
    if (item.op !== "upsert_node") continue;
    const where = `node ${item.key}`;
    if (nodeTypes.has(item.key)) problems.push(`${where}: duplicate key`);
    nodeTypes.set(item.key, item.type);
    const def = doc.node_types[item.type];
    if (def === undefined) {
      problems.push(`${where}: unknown node type ${item.type}`);
      continue;
    }
    const defs = item.type === "file" ? { ...def.attributes, ...PROC_FILE_DEFS } : (def.attributes ?? {});
    problems.push(...checkAttributes(where, defs, item.attributes ?? {}));
    const g = gapProblem(where, def.gap, item.gap !== undefined);
    if (g) problems.push(g);
    if (item.evidence.length === 0) problems.push(`${where}: no evidence`);
    if (item.key.length > 2048) problems.push(`${where}: key longer than 2048`);
  }
  const linkKeys = new Set<string>();
  for (const item of all) {
    if (item.op !== "upsert_link") continue;
    const end = (r: Ref) => ("key" in r ? r.key : JSON.stringify(r));
    const key = `${item.type}(${end(item.source)}->${end(item.target)})`;
    const where = `link ${key}`;
    if (linkKeys.has(key)) problems.push(`${where}: duplicate key`);
    linkKeys.add(key);
    if (key.length > 2048) problems.push(`${where}: key longer than 2048`);
    const def = doc.link_types[item.type];
    if (def === undefined) {
      problems.push(`${where}: unknown link type ${item.type}`);
      continue;
    }
    problems.push(...checkAttributes(where, def.attributes ?? {}, item.attributes ?? {}));
    const g = gapProblem(where, def.gap, item.gap !== undefined);
    if (g) problems.push(g);
    if (item.evidence.length === 0) problems.push(`${where}: no evidence`);
    for (const [side, ref, allowed] of [
      ["source", item.source, expand(doc, def.source)],
      ["target", item.target, expand(doc, def.target)],
    ] as const) {
      const t = "key" in ref && ref.graph === undefined ? nodeTypes.get(ref.key) : undefined;
      if (t === undefined) problems.push(`${where}: ${side} is not an emitted node`);
      else if (!allowed.has(t)) problems.push(`${where}: ${side} type ${t} not allowed`);
    }
  }
  return problems;
}
