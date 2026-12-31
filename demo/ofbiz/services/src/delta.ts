// The delta of transaction_engine@1.0.0 for the services of one OFBiz application: header, nodes, unresolved
// references, links. Every item cites the file and line it was read at (tool evidence, citation "path:line").
import type {
  DeltaItem,
  EvidenceInput,
  Ref,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
} from "@kanopai/server/contract";
import type { End, ScanResult, ScanStats } from "./scan.ts";

export const ONTOLOGY_REF = "transaction_engine@1.0.0";
export const TOOL_NAME = "kanopai-demo-ofbiz-services";
export const TOOL_VERSION = "0.1.0";

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

export function buildHeader(h: {
  app: string;
  repo: string;
  technicalGraph: string;
  runId: string;
  stats: ScanStats;
  nodes: Record<string, number>;
  unresolved: number;
  onBehalfOf: string | null;
}): SubmissionHeader {
  const s = h.stats;
  return {
    graph: `transaction_engine/${h.app}`,
    ontology: ONTOLOGY_REF,
    title:
      `Services of ${h.app} read in the service definitions and service ECAs of OFBiz (${h.nodes.transaction ?? 0} services, ` +
      `${h.nodes.check ?? 0} checks, ${h.nodes.action ?? 0} ECA actions; ${h.unresolved} unresolved references)`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    perimeter: {
      covers:
        `The service-resource type model and eca files of the component(s) ${s.components.join(", ")} of repository:${h.repo} ` +
        "(service definitions, with their implements, permission-service and required-permissions), and the ECA rules " +
        `of every component of the repository that trigger one of these services; Java classes resolved in ${h.technicalGraph}`,
      excludes: [
        "service-resource type group and mca (service groups and mail condition actions), entity ECAs and entity-resource files",
        "the bodies of the services: Java, Groovy and minilang code is linked or counted, not read; a service another service calls from code is not a link",
        "Groovy scripts: the technical graph holds them as files and the ontology links classes, so a service run by a script is a declared gap (unsupported_format) whose script path is the attribute script_file of the service and of its link; a Groovy class is linked",
        "engines other than java and groovy (entity-auto, group, simple, interface, http, soap, jms...) have no code link: counted by engine",
        "the parameters of a service (attribute, override) and its auto-attributes beyond their entity name",
        "the steps of an engine=group service: its invoked services are an attribute, not next_step links",
        "ECA conditions are kept as text; condition-service targets are not followed",
        "the rules of an ECA whose trigger service is defined in another component: they belong to the graph of that component",
      ],
      depth:
        "services as transactions with one invoke step, their checks, the ECA actions they trigger, their implementing class",
      coverage: "complete",
    },
    replace_scope: "graph",
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: h.runId },
    ...(h.onBehalfOf === null ? {} : { on_behalf_of: { person: h.onBehalfOf } }),
  };
}

export interface DeltaCounts {
  items: number;
  nodes: Record<string, number>;
  links: Record<string, number>;
  linkGaps: Record<string, number>;
}

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

function ref(e: End, technicalGraph: string): Ref {
  return e.graph === "technical" ? { key: e.key, graph: technicalGraph } : { key: e.key };
}

export function buildItems(
  scan: Pick<ScanResult, "nodes" | "links" | "gaps">,
  technicalGraph: string,
  uri: string,
): { items: DeltaItem[]; counts: DeltaCounts } {
  const evidence = (cite: { file: string; line: number }): EvidenceInput[] => [
    { family: "tool", target: { uri }, citation: `${cite.file}:${cite.line}` },
  ];
  const counts: DeltaCounts = { items: 0, nodes: {}, links: {}, linkGaps: {} };
  const items: DeltaItem[] = [];
  const nodes: UpsertNodeItem[] = [
    ...[...scan.nodes]
      .sort((a, b) => (a.key < b.key ? -1 : 1))
      .map<UpsertNodeItem>((n) => ({
        op: "upsert_node",
        key: n.key,
        type: n.kind,
        label: n.label,
        attributes: n.attributes,
        evidence: evidence(n.cite),
      })),
    ...[...scan.gaps]
      .sort((a, b) => (a.key < b.key ? -1 : 1))
      .map<UpsertNodeItem>((g) => ({
        op: "upsert_node",
        key: g.key,
        type: "unresolved_reference",
        label: g.name,
        attributes: {
          name: g.name,
          expected_kind: g.expected,
          searched: g.searched,
          occurrences: g.occurrences,
          hint: g.hint,
        },
        gap: { reason: g.reason, detail: g.hint },
        evidence: evidence(g.cite),
      })),
  ];
  for (const n of nodes) {
    items.push(n);
    bump(counts.nodes, n.type);
  }
  const order = ["has_step", "next_step", "has_check", "has_action", "code_implements"];
  const links = [...scan.links].sort(
    (a, b) =>
      order.indexOf(a.type) - order.indexOf(b.type) ||
      (a.source.key < b.source.key ? -1 : a.source.key > b.source.key ? 1 : 0) ||
      (a.target.key < b.target.key ? -1 : a.target.key > b.target.key ? 1 : 0),
  );
  for (const l of links) {
    const item: UpsertLinkItem = {
      op: "upsert_link",
      type: l.type,
      source: ref(l.source, technicalGraph),
      target: ref(l.target, technicalGraph),
      attributes: l.attributes,
      evidence: evidence(l.cite),
      ...(l.gap ? { gap: l.gap } : {}),
    };
    items.push(item);
    bump(counts.links, l.type);
    if (l.gap) bump(counts.linkGaps, `${l.type} ${l.gap.reason}`);
  }
  counts.items = items.length;
  return { items, counts };
}
