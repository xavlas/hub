// The delta of batch@1.0.0 (catalog/batch/1.0.0.yaml): start points, channels, the unresolved_reference gaps, and
// the findings merged into one link per (type, source, target).
import type {
  AttrValue,
  DeltaItem,
  EvidenceInput,
  Ref,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
} from "@kanopai/server/contract";
import type { Channel, End, Finding, Gap, LinkType, ScanResult, ScanStats, StartPoint } from "./scan.ts";

export const ONTOLOGY_REF = "batch@1.0.0";
export const TOOL_NAME = "kanopai-batch";
export const TOOL_VERSION = "0.1.0";
const MAX_LIST = 8;

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);

export function buildHeader(h: {
  app: string;
  repo: string;
  technicalGraph: string;
  serviceGraphs: readonly string[];
  runId: string;
  rev: string;
  stats: ScanStats;
  onBehalfOf: string | null;
}): SubmissionHeader {
  const uri = `kanopai-batch:${h.runId}?rev=${h.rev}`;
  const s = h.stats;
  return {
    graph: `batch/${h.app}`,
    ontology: ONTOLOGY_REF,
    title:
      `Start points and message channels of ${h.app} (${sum(s.starts)} start points, ${sum(s.channels)} channels; ` +
      `${sum(s.gaps)} gaps)`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    perimeter: {
      covers:
        `The Java files, the XML files that name jobs or triggers, the Spring configuration files, the Kubernetes ` +
        `manifests, the crontab files and the shell and Windows scripts of repository:${h.repo}` +
        (Object.keys(s.jobQueue).length > 0
          ? ", with the job queue table of the profile: its job table, its scripts and the C++ code that requests a job"
          : "") +
        `; code resolved in ` +
        `${h.technicalGraph}` +
        (h.serviceGraphs.length > 0 ? `, services in ${h.serviceGraphs.join(", ")}` : ""),
      excludes: [
        "test code (EXCLUDE_DIRS), Kotlin, Groovy and Scala sources",
        "Spring Batch job definitions (a job launched by a runner or a schedule is read through that start)",
        "plain Kafka or JMS consumer loops outside a listener annotation, and AMQP bindings declared as beans",
        "Quartz triggers built in code or stored in the scheduler's database (the job is a start point with a gap)",
        "brokers, schedulers and orchestrators configured outside the repository",
      ],
      depth: "start points, channels, and the code each one runs, sends from or listens with",
      coverage: "complete",
    },
    replace_scope: "graph",
    keep_contributions: true,
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: h.runId },
    evidence_catalog: {
      run: {
        family: "tool",
        target: { uri },
        note: `Batch reader ${TOOL_VERSION}: a deterministic read of ${s.files.java} Java files, ${s.files.xml_read} XML files and ${s.files.settings} configuration files.`,
      },
      guess: {
        family: "inference",
        target: { uri: `${uri}#guess` },
        note: "A sender recognised by the name of its variable only, a name read from the default of a placeholder, or a job request with several possible identifiers or no save after it.",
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

const gapKey = (g: Gap) => `unresolved:${g.expected}:${g.name}`;
const endKey = (e: End) =>
  e.graph === "gap"
    ? gapKey(e.gap)
    : e.graph === "own"
      ? e.key
      : `${e.graph === "technical" ? "t" : e.serviceGraph}|${e.key}`;

function ref(e: End, technicalGraph: string): Ref {
  if (e.graph === "technical") return { key: e.key, graph: technicalGraph };
  if (e.graph === "service") return { key: e.key, graph: e.serviceGraph };
  if (e.graph === "gap") return { key: gapKey(e.gap) };
  return { key: e.key };
}

interface Agg {
  type: LinkType;
  source: End;
  target: End;
  findings: Finding[];
}

function startItem(s: StartPoint): UpsertNodeItem {
  const attributes: Record<string, AttrValue> = {
    name: s.name,
    trigger: s.trigger,
    framework: s.framework,
    path: s.path,
    first_line: s.line,
    ...(s.at.application ? { application: s.at.application } : {}),
    ...(s.at.library ? { library: s.at.library } : {}),
    ...(s.schedule ? { schedule: s.schedule } : {}),
    ...(s.channelNames && s.channelNames.length > 0 ? { channel_name: s.channelNames.join(",") } : {}),
    ...(s.command ? { command: s.command } : {}),
    ...(s.service ? { service: s.service } : {}),
  };
  return {
    op: "upsert_node",
    key: s.key,
    type: "start_point",
    label: s.label ?? s.name,
    attributes,
    ...(s.gap ? { gap: { reason: s.gap.reason, detail: s.gap.detail } } : {}),
    evidence: [{ ref: s.guess ? "guess" : "run" }],
  };
}

function channelItem(c: Channel): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: c.key,
    type: "channel",
    label: c.name,
    attributes: {
      name: c.name,
      broker: c.broker,
      kind: c.kind,
      ...(c.declaredIn.length > 0 ? { declared_in: c.declaredIn } : {}),
      ...(c.nameSource ? { name_source: c.nameSource } : {}),
    },
    evidence: [{ ref: c.guess ? "guess" : "run" }],
  };
}

function attributesOf(a: Agg): Record<string, AttrValue> {
  const f = a.findings;
  const first = Math.min(...f.map((x) => x.line));
  if (a.type === "code_implements") return { first_line: first };
  if (a.type === "listens_to") return {};
  const at = f[0]?.at ?? {};
  return {
    mechanisms: [...new Set(f.map((x) => x.mechanism ?? "other"))].sort(),
    occurrences: f.length,
    first_line: first,
    sites: [...new Set(f.map((x) => `${x.path}:${x.line}`))].slice(0, MAX_LIST),
    ...(at.application ? { application: at.application } : {}),
    ...(at.library ? { library: at.library } : {}),
  };
}

const ORDER: LinkType[] = ["code_implements", "listens_to", "publishes_to"];

export function buildItems(
  scan: Pick<ScanResult, "starts" | "channels" | "findings" | "loneGaps">,
  technicalGraph: string,
): { items: DeltaItem[]; counts: DeltaCounts } {
  const counts: DeltaCounts = { items: 0, nodes: {}, links: {}, linkGaps: {}, levels: {} };
  const items: DeltaItem[] = [];
  for (const s of [...scan.starts].sort((a, b) => (a.key < b.key ? -1 : 1))) items.push(startItem(s));
  for (const c of [...scan.channels].sort((a, b) => (a.key < b.key ? -1 : 1))) items.push(channelItem(c));

  const byKey = new Map<string, Agg>();
  for (const f of scan.findings) {
    const k = `${f.type}|${endKey(f.source)}|${endKey(f.target)}`;
    const a = byKey.get(k) ?? { type: f.type, source: f.source, target: f.target, findings: [] };
    a.findings.push(f);
    byKey.set(k, a);
  }
  const aggs = [...byKey.values()];

  const gaps = new Map<string, { gap: Gap; occurrences: number }>();
  for (const g of scan.loneGaps) {
    const e = gaps.get(gapKey(g)) ?? { gap: g, occurrences: 0 };
    e.occurrences++;
    gaps.set(gapKey(g), e);
  }
  for (const a of aggs)
    for (const e of [a.source, a.target])
      if (e.graph === "gap") {
        const g = gaps.get(gapKey(e.gap)) ?? { gap: e.gap, occurrences: 0 };
        g.occurrences += a.findings.length;
        gaps.set(gapKey(e.gap), g);
      }
  for (const [key, { gap, occurrences }] of [...gaps.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)))
    items.push({
      op: "upsert_node",
      key,
      type: "unresolved_reference",
      label: gap.name,
      attributes: { name: gap.name, expected_kind: gap.expected, searched: gap.searched, occurrences, hint: gap.hint },
      gap: { reason: gap.reason, detail: gap.hint },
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
    const via = (a.findings.find((f) => f.via && f.guess !== exact) ?? a.findings.find((f) => f.via))?.via;
    if (via && via.length > 0)
      evidence.push({
        family: exact ? "configuration" : "inference",
        target: { uri: `file:${(via.at(-1) as string).replace(/:\d+$/, "")}` },
        citation: via.at(-1) as string,
        note: `started through ${via.join(" > ")}`,
      });
    const item: UpsertLinkItem = {
      op: "upsert_link",
      type: a.type,
      source: ref(a.source, technicalGraph),
      target: ref(a.target, technicalGraph),
      attributes: attributesOf(a),
      evidence,
    };
    const gap = a.target.graph === "gap" ? a.target.gap : a.source.graph === "gap" ? a.source.gap : null;
    if (gap) item.gap = { reason: gap.reason, detail: gap.hint };
    items.push(item);
    bump(counts.links, a.type);
    if (item.gap) bump(counts.linkGaps, `${a.type} ${item.gap.reason}`);
    bump(counts.levels, exact ? "asserted" : "hypothesis");
  }
  counts.items = items.length;
  return { items, counts };
}
