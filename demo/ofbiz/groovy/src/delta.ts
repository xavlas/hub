// The delta of technical@1.2.0 for the Groovy files of an OFBiz checkout: file nodes, class nodes, method and function
// nodes, contains links. A pure delta: no replace_scope, no perimeter, so that it adds to the graph CodeGraph wrote and
// leaves its perimeter as it is. Every item cites the file and line it was read at (tool evidence).
import { createHash } from "node:crypto";
import type {
  DeltaItem,
  EvidenceInput,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
} from "@kanopai/server/contract";
import type { ScanResult, ScanStats } from "./scan.ts";

export const ONTOLOGY_REF = "technical@1.2.0";
export const TOOL_NAME = "kanopai-demo-ofbiz-groovy";
export const TOOL_VERSION = "0.1.0";
export const LANGUAGE = "groovy";

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

export function buildHeader(h: {
  app: string;
  repo: string;
  technicalGraph: string;
  runId: string;
  stats: ScanStats;
  onBehalfOf: string | null;
}): SubmissionHeader {
  const s = h.stats;
  return {
    graph: h.technicalGraph,
    ontology: ONTOLOGY_REF,
    title:
      `Groovy files of ${h.app} read by a light reader, added to ${h.technicalGraph} (${s.files} files, ` +
      `${s.classes} classes, ${s.methods} methods, ${s.functions} functions)`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: h.runId },
    ...(h.onBehalfOf === null ? {} : { on_behalf_of: { person: h.onBehalfOf } }),
  };
}

export interface DeltaCounts {
  items: number;
  nodes: Record<string, number>;
  links: Record<string, number>;
}

function bump(m: Record<string, number>, k: string): void {
  m[k] = (m[k] ?? 0) + 1;
}

/** CodeGraph's own id format, "<kind>:<sha256 of file:kind:name:start line>", so that the required attribute is held. */
const idOf = (path: string, kind: string, name: string, line: number) =>
  `${kind}:${createHash("sha256").update(`${path}:${kind}:${name}:${line}`).digest("hex")}`;

export function buildItems(
  scan: Pick<ScanResult, "files" | "symbols" | "contains">,
  uri: string,
): { items: DeltaItem[]; counts: DeltaCounts } {
  const counts: DeltaCounts = { items: 0, nodes: {}, links: {} };
  const items: DeltaItem[] = [];
  const evidence = (path: string, line: number): EvidenceInput[] => [
    { family: "tool", target: { uri }, citation: `${path}:${line}` },
  ];
  for (const f of [...scan.files].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const node: UpsertNodeItem = {
      op: "upsert_node",
      key: f.key,
      type: "file",
      label: f.path,
      attributes: {
        path: f.path,
        language: LANGUAGE,
        content_hash: f.contentHash,
        size: f.size,
        node_count: f.symbols,
      },
      evidence: evidence(f.path, 1),
    };
    items.push(node);
    bump(counts.nodes, "file");
  }
  for (const s of [...scan.symbols].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const node: UpsertNodeItem = {
      op: "upsert_node",
      key: s.key,
      type: s.kind,
      label: s.qualifiedName,
      attributes: {
        name: s.name,
        qualified_name: s.qualifiedName,
        file_path: s.filePath,
        language: LANGUAGE,
        start_line: s.startLine,
        end_line: s.endLine,
        codegraph_id: idOf(s.filePath, s.kind, s.name, s.startLine),
        signature: s.signature,
        ...(s.keyOrdinal === null ? {} : { key_ordinal: s.keyOrdinal }),
        ...(s.returnType === null ? {} : { return_type: s.returnType }),
        ...(s.visibility === null ? {} : { visibility: s.visibility }),
        ...(s.isStatic ? { is_static: true } : {}),
      },
      evidence: evidence(s.filePath, s.startLine),
    };
    items.push(node);
    bump(counts.nodes, s.kind);
  }
  for (const c of [...scan.contains].sort((a, b) =>
    a.source < b.source ? -1 : a.source > b.source ? 1 : a.target < b.target ? -1 : 1,
  )) {
    const link: UpsertLinkItem = {
      op: "upsert_link",
      type: "contains",
      source: { key: c.source },
      target: { key: c.target },
      attributes: { occurrences: 1, strong_occurrences: 1, first_line: c.line },
      evidence: evidence(c.path, c.line),
    };
    items.push(link);
    bump(counts.links, "contains");
  }
  counts.items = items.length;
  return { items, counts };
}
