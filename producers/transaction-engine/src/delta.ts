// The delta of transaction_engine@1.0.0 (catalog/transaction_engine/1.0.0.yaml): the beans of the engine, findings
// merged into one link per (type, source, target) under the default link key, and the unresolved_reference gaps.
import type {
  AttrValue,
  DeltaItem,
  EvidenceInput,
  Ref,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
} from "@kanopai/server/contract";
import type { BeanNode, End, Finding, LinkType, ScanResult, ScanStats } from "./scan.ts";

export const ONTOLOGY_REF = "transaction_engine@1.0.0";
export const TOOL_NAME = "kanopai-transaction-engine";
export const TOOL_VERSION = "0.1.0";
const MAX_LIST = 8;

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

export function buildHeader(h: {
  app: string;
  repo: string;
  technicalGraph: string;
  runId: string;
  rev: string;
  stats: ScanStats;
  profile: string | null;
  onBehalfOf: string | null;
}): SubmissionHeader {
  const uri = `kanopai-tx:${h.runId}?rev=${h.rev}`;
  const n = h.stats.beans.nodes;
  return {
    graph: `transaction_engine/${h.app}`,
    ontology: ONTOLOGY_REF,
    title:
      `Transactions of ${h.app} read in its Spring XML files (${n.transaction ?? 0} transactions, ${n.step ?? 0} steps, ` +
      `${n.check ?? 0} checks, ${n.action ?? 0} actions; ${h.stats.gaps.beans + h.stats.gaps.classes} unresolved references)`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    perimeter: {
      covers:
        `The Spring bean files of repository:${h.repo} (XML files whose root element is beans), read with ` +
        `${h.profile === null ? "the default profile" : "a profile written on site"}, and the Java string literals that ` +
        `name a transaction; classes resolved in ${h.technicalGraph}`,
      excludes: [
        "transactions, steps, checks and actions defined in Java configuration (@Bean, @Configuration) or by annotations",
        "property placeholders and SpEL expressions, kept as written",
        "XML files whose root element is not beans, and beans imported from outside the repository",
        "the dynamic choice of a transaction at run time beyond a string literal",
      ],
      depth: "transactions, their ordered steps, the checks and actions of each step, the classes they name",
      coverage: "complete",
    },
    replace_scope: "graph",
    keep_contributions: true,
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: h.runId },
    evidence_catalog: {
      run: {
        family: "tool",
        target: { uri },
        note:
          `Transaction engine reader ${TOOL_VERSION}: a deterministic read of ${h.stats.files.bean_files} Spring bean ` +
          `files (${h.stats.beans.read} beans) and of the literals of ${h.stats.files.java} Java files.`,
      },
      guess: {
        family: "inference",
        target: { uri: `${uri}#guess` },
        note: "A string literal equal to a transaction's id or code that is not the argument of an engine call.",
      },
    },
    ...(h.onBehalfOf === null ? {} : { on_behalf_of: { person: h.onBehalfOf } }),
  };
}

export interface DeltaCounts {
  items: number;
  nodes: Record<string, number>;
  links: Record<string, number>;
  linkGaps: Record<string, number>;
  levels: Record<string, number>;
}

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

const gapKey = (e: Extract<End, { graph: "gap" }>) => `unresolved:${e.expected}:${e.name}`;
const endKey = (e: End) => (e.graph === "gap" ? gapKey(e) : `${e.graph}|${e.key}`);

function ref(e: End, technicalGraph: string): Ref {
  if (e.graph === "technical") return { key: e.key, graph: technicalGraph };
  if (e.graph === "gap") return { key: gapKey(e) };
  return { key: e.key };
}

interface Agg {
  type: LinkType;
  source: End;
  target: End;
  findings: Finding[];
}

function aggregate(findings: readonly Finding[]): Agg[] {
  const byKey = new Map<string, Agg>();
  for (const f of findings) {
    const k = `${f.type}|${endKey(f.source)}|${endKey(f.target)}`;
    const a = byKey.get(k) ?? { type: f.type, source: f.source, target: f.target, findings: [] };
    a.findings.push(f);
    byKey.set(k, a);
  }
  return [...byKey.values()];
}

const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => x !== undefined))].sort();

function attributesOf(a: Agg): Record<string, AttrValue> {
  const f = a.findings;
  const first = f[0] as Finding;
  switch (a.type) {
    case "has_step":
    case "has_check":
    case "has_action":
      return { order: Math.min(...f.map((x) => x.order ?? 0)) };
    case "next_step": {
      const condition = f.find((x) => x.condition)?.condition;
      return { transactions: uniq(f.map((x) => x.transaction)), ...(condition ? { condition } : {}) };
    }
    case "code_implements":
      return { class_name: first.className ?? "" };
    case "uses_code": {
      const beans = uniq(f.map((x) => x.bean));
      return { properties: uniq(f.map((x) => x.property)), ...(beans.length > 0 ? { beans } : {}) };
    }
    case "runs_transaction": {
      const calls = uniq(f.map((x) => x.call));
      return {
        literals: uniq(f.map((x) => x.literal)),
        ...(calls.length > 0 ? { calls } : {}),
        occurrences: f.length,
        first_line: Math.min(...f.map((x) => x.line)),
        sites: [...new Set(f.map((x) => `${x.path}:${x.line}`))].slice(0, MAX_LIST),
      };
    }
    default:
      return {};
  }
}

function nodeItem(n: BeanNode): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: n.key,
    type: n.kind,
    label: n.label,
    attributes: {
      ...n.extra,
      ...(n.beanId ? { bean_id: n.beanId } : {}),
      class: n.className,
      declared_in: n.declaredIn,
      line: n.line,
      ...(n.name ? { name: n.name } : {}),
      ...(n.kind === "transaction" ? { steps: n.steps, ...(n.code ? { code: n.code } : {}) } : {}),
      ...(n.message ? { message: n.message } : {}),
      ...(n.operation ? { operation: n.operation } : {}),
    },
    evidence: [{ ref: "run" }],
  };
}

const ORDER: LinkType[] = [
  "has_step",
  "next_step",
  "has_check",
  "has_action",
  "code_implements",
  "uses_code",
  "runs_transaction",
];

export function buildItems(
  scan: Pick<ScanResult, "nodes" | "findings">,
  technicalGraph: string,
): {
  items: DeltaItem[];
  counts: DeltaCounts;
} {
  const counts: DeltaCounts = { items: 0, nodes: {}, links: {}, linkGaps: {}, levels: {} };
  const items: DeltaItem[] = [];
  for (const n of [...scan.nodes].sort((a, b) => (a.key < b.key ? -1 : 1))) items.push(nodeItem(n));
  const aggs = aggregate(scan.findings);
  const gaps = new Map<string, { end: Extract<End, { graph: "gap" }>; occurrences: number }>();
  for (const a of aggs)
    for (const e of [a.source, a.target])
      if (e.graph === "gap") {
        const g = gaps.get(gapKey(e)) ?? { end: e, occurrences: 0 };
        g.occurrences += a.findings.length;
        gaps.set(gapKey(e), g);
      }
  for (const [key, g] of [...gaps.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)))
    items.push({
      op: "upsert_node",
      key,
      type: "unresolved_reference",
      label: g.end.name,
      attributes: {
        name: g.end.name,
        expected_kind: g.end.expected,
        searched: g.end.searched,
        occurrences: g.occurrences,
        hint: g.end.hint,
      },
      gap: { reason: g.end.reason, detail: g.end.hint },
      evidence: [{ ref: "run" }],
    });
  for (const n of items as UpsertNodeItem[]) bump(counts.nodes, n.type);
  aggs.sort(
    (x, y) =>
      ORDER.indexOf(x.type) - ORDER.indexOf(y.type) ||
      (endKey(x.source) < endKey(y.source) ? -1 : endKey(x.source) > endKey(y.source) ? 1 : 0) ||
      (endKey(x.target) < endKey(y.target) ? -1 : 1),
  );
  for (const a of aggs) {
    const exact = a.findings.some((f) => !f.guess);
    const evidence: EvidenceInput[] = [{ ref: exact ? "run" : "guess" }];
    const item: UpsertLinkItem = {
      op: "upsert_link",
      type: a.type,
      source: ref(a.source, technicalGraph),
      target: ref(a.target, technicalGraph),
      attributes: attributesOf(a),
      evidence,
    };
    const gap = a.target.graph === "gap" ? a.target : a.source.graph === "gap" ? a.source : null;
    if (gap) item.gap = { reason: gap.reason, detail: gap.hint };
    items.push(item);
    bump(counts.links, a.type);
    if (item.gap) bump(counts.linkGaps, `${a.type} ${item.gap.reason}`);
    bump(counts.levels, exact ? "asserted" : "hypothesis");
  }
  counts.items = items.length;
  return { items, counts };
}
