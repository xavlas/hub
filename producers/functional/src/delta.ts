// A delta file is NDJSON: the first line is {"header": SubmissionHeader}, then one DeltaItem per line (the format of
// producers/database and producers/data-access). An agent writes it; this CLI only reads, counts and submits it.
import { readFileSync } from "node:fs";
import type { DeltaItem, EvidenceInput, Ref, SubmissionHeader } from "@kanopai/server/contract";

export class DeltaFileError extends Error {
  override name = "DeltaFileError";
}

export interface Delta {
  header: SubmissionHeader;
  items: DeltaItem[];
}

const OPS = new Set(["upsert_node", "upsert_link", "remove", "add_evidence"]);

/** Reads the whole file: agent-written deltas hold thousands of items, not millions. */
export function readDelta(path: string): Delta {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    throw new DeltaFileError(`cannot read the delta file ${path}: ${(e as Error).message}`);
  }
  const lines = text.split(/\r?\n/);
  let header: SubmissionHeader | undefined;
  try {
    header = (JSON.parse(lines[0] ?? "") as { header?: SubmissionHeader }).header;
  } catch {
    header = undefined;
  }
  if (header === undefined || typeof header !== "object" || header === null) {
    throw new DeltaFileError(`${path} is not a delta file: its first line must be {"header": ...}`);
  }
  for (const f of ["graph", "ontology", "title"] as const) {
    if (typeof header[f] !== "string" || header[f] === "")
      throw new DeltaFileError(`${path}:1: header.${f} is required`);
  }
  const items: DeltaItem[] = [];
  for (let n = 1; n < lines.length; n++) {
    const line = lines[n] as string;
    if (line.trim() === "") continue;
    let item: unknown;
    try {
      item = JSON.parse(line);
    } catch {
      throw new DeltaFileError(`${path}:${n + 1}: not a JSON item`);
    }
    const op = (item as { op?: unknown } | null)?.op;
    if (typeof op !== "string" || !OPS.has(op))
      throw new DeltaFileError(`${path}:${n + 1}: op must be one of ${[...OPS].join(", ")}`);
    items.push(item as DeltaItem);
  }
  return { header, items };
}

export interface DeltaCounts {
  items: number;
  nodes: Record<string, number>;
  links: Record<string, number>;
  /** Links by the graph of their target: the submission's graph or the graph named by the target ref. */
  linkTargets: Record<string, number>;
  removes: number;
  addEvidence: number;
  gaps: Record<string, number>;
  /** Evidence by declared family and target kind ("document/element", "inference/uri", "tool/ref"). */
  evidence: Record<string, number>;
}

function add(m: Record<string, number>, k: string): void {
  m[k] = (m[k] ?? 0) + 1;
}

function graphOf(r: Ref, graph: string): string {
  if ("anchor" in r) return "anchors";
  if ("key" in r) return r.graph ?? graph;
  return "(kernel id)";
}

function evidenceKind(e: EvidenceInput): string {
  if ("ref" in e) return "shared/ref";
  return `${e.family}/${"element" in e.target ? "element" : "uri"}`;
}

export function countDelta(d: Delta): DeltaCounts {
  const c: DeltaCounts = {
    items: d.items.length,
    nodes: {},
    links: {},
    linkTargets: {},
    removes: 0,
    addEvidence: 0,
    gaps: {},
    evidence: {},
  };
  for (const it of d.items) {
    if (it.op === "remove") {
      c.removes++;
      continue;
    }
    if (it.op === "add_evidence") c.addEvidence++;
    else if (it.op === "upsert_node") add(c.nodes, it.type);
    else {
      add(c.links, it.type);
      add(c.linkTargets, graphOf(it.target, d.header.graph));
    }
    if (it.op !== "add_evidence" && it.gap)
      add(c.gaps, `${it.op === "upsert_node" ? "node" : "link"} ${it.gap.reason}`);
    for (const e of it.evidence ?? []) add(c.evidence, evidenceKind(e));
  }
  return c;
}

function fmt(m: Record<string, number>): string {
  const parts = Object.entries(m)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k} ${v}`);
  return parts.length > 0 ? parts.join(", ") : "none";
}

const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);

/** What the delta holds, printed before anything is sent. */
export function countLines(path: string, d: Delta): string[] {
  const c = countDelta(d);
  return [
    `delta ${path}: ${c.items} items for ${d.header.graph} (${d.header.ontology}): ${sum(c.nodes)} nodes, ` +
      `${sum(c.links)} links, ${c.addEvidence} add_evidence, ${c.removes} removes`,
    `nodes by type: ${fmt(c.nodes)}`,
    `links by type: ${fmt(c.links)}`,
    `links by target graph: ${fmt(c.linkTargets)}`,
    `declared gaps: ${fmt(c.gaps)}`,
    `evidence by family/target: ${fmt(c.evidence)}`,
  ];
}
