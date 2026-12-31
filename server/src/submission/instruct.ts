// Instruction (DESIGN.md 5.4): one queue job, read-only on Neo4j, streaming over the staged parts. It writes the plan
// that apply executes and the report the reviewer reads, and returns the structural diff (5.5).

import { rename, rm } from "node:fs/promises";
import type {
  Arbitration,
  AttrValue,
  AtypicalEndpoint,
  CompletenessResult,
  Confidence,
  DeltaItem,
  EvidenceFamily,
  EvidenceInput,
  EvidenceSpec,
  GapReason,
  GraphDiff,
  Impact,
  LinkState,
  LinkStateCause,
  Perimeter,
  Principal,
  ProbableDuplicate,
  Ref,
  RelationClass,
  RetiredCause,
  RetiredRow,
  Role,
  Status,
  StatusTransitionRow,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
  ValidationError,
  ValidationWarning,
} from "../contract/index.ts";
import { ANCHORS_GRAPH_ID, LIMITS, RELATION_CLASSES } from "../contract/index.ts";
import type { EvidenceFact, StateInput } from "../core/index.ts";
import {
  anchorNodeId,
  arbitrationOf,
  arbitrationProps,
  canBeRealized,
  canonicalJson,
  canWriteGraph,
  classOfLinkId,
  codeChangedOnly,
  defaultLinkKey,
  deriveState,
  effectiveFamily,
  endpointStateAfter,
  eventId,
  evidenceId,
  familyAllowed,
  hasContraryEvidence,
  isKanopaiError,
  isNodeId,
  isRealizer,
  KanopaiError,
  linkId,
  linkRealizes,
  maxConfidence,
  nodeId,
  parseAnchorId,
  realizedBy,
  refToId,
  storedArbitration,
  supportFamily,
  worstLinkState,
} from "../core/index.ts";
import type { Catalog, ConstraintDef, Ontology } from "../ontology/index.ts";
import {
  CompletenessEvaluator,
  checkEndpoint,
  completenessCypher,
  contentHash,
  endpointShape,
  fallbackKeyHashes,
  formHash,
  labelKey,
  labelOf,
  linkClass,
  UNRESOLVED_ANCHOR_TYPE,
  volatileAttributes,
} from "../ontology/index.ts";
import type { GraphRecord, NodeBrief, Store, StoredElement, SubmissionRecord } from "../store/index.ts";
import {
  contradictsFacts,
  countForeignLinks,
  findEvidenceTargeting,
  findProbableDuplicates,
  fragileFacts,
  getGraphs,
  hubSeq,
  lookupElements,
  lookupNodeBriefs,
  runRead,
  streamForeignLinks,
  streamScopeIds,
} from "../store/index.ts";
import type { Action } from "./diff.ts";
import { assembleDiff, DiffCounters } from "./diff.ts";
import type {
  EventPlanLine,
  GraphPlan,
  LinkPlanLine,
  NodePlanLine,
  PlanFrom,
  RetirePlanLine,
  SetPlanLine,
} from "./plan.ts";
import { AT, clean } from "./plan.ts";
import type { EndpointFacts, EvidenceDetails } from "./queries.ts";
import {
  contradictedExcluding,
  endpointFacts,
  evidenceDetails,
  gapReasons,
  ownLinksTouching,
  priorSharedEvidence,
  probeLinks,
  realizedTargets,
  realizerLinks,
} from "./queries.ts";
import { computeReview, diffHash } from "./review.ts";
import type { StagingMeta, SubmissionDir } from "./staging.ts";
import { NdjsonWriter, PLAN_FILES, REPORT_FILES, readNdjson, WriterSet, writeJsonAtomic } from "./staging.ts";

export interface InstructionEnv {
  store: Store;
  catalog: Catalog;
  principalOf: (id: string) => Principal | undefined;
  lookupBatch: number;
  now: () => Date;
  log: (message: string, data?: Record<string, unknown>) => void;
}

export interface InstructionInput {
  record: SubmissionRecord;
  header: SubmissionHeader;
  dir: SubmissionDir;
  principal: Principal;
  meta: StagingMeta;
}

export interface InstructionOutcome {
  diff: GraphDiff;
  hash: string;
  errorCount: number;
  warningCount: number;
  impactedGraphs: string[];
  sharedEvidenceIds: string[];
  owner: string;
  graphCreated: boolean;
  seq: number;
}

interface Staged {
  seq: number;
  index: number;
  item: DeltaItem;
}

type DepReason = "fragile" | "contradicts" | "evidence" | "link_state" | "realized";
interface Dep {
  kind: "node" | "link";
  reasons: Set<DepReason>;
  /** add_evidence: evidence ids appended to a non-staged element. */
  added: string[];
}

interface ResolvedEvidence {
  id: string;
  fresh: boolean;
  shared: boolean;
  fact: EvidenceFact;
  overrules: string[];
}

/** What pass 3 computed for an element, read by the realisation of the nodes computed after it. */
type DerivedNow = {
  status: Status;
  confidence: Confidence;
  support_family: EvidenceFamily | null;
  graph_id: string;
  natural_key: string;
};

/** A verdict of a second agentic pass to record on an element, or null to clear the one it holds (decision 24.1). */
type VerdictChange = { verdict: string; note: string | null; by: string } | null;

const NO_VERDICT = { agent_verdict: null, agent_verdict_note: null, agent_verdict_at: null, agent_verdict_by: null };

interface LinkOverride {
  set: Record<string, unknown>;
  link_state: LinkState;
  partial_floor: boolean;
}

/** The gap reason whose nodes never resolve evidence: their source is declared absent. */
const NO_SOURCE = "missing_source";
const STATUS_CODES: readonly (Status | null)[] = [
  null,
  "gap",
  "contradiction",
  "to_confirm",
  "asserted",
  "hypothesis",
  "refuted",
];
const AMBIGUOUS = "\u0000ambiguous";
const TYPE_SLOTS = 4096;
const ANCHOR_SLOTS = 16384;
const DERIVED_KEYS = [
  "confidence",
  "status",
  "support_family",
  "contradicted",
  "contrary_evidence",
  "was_confirmed",
  "fragile",
  "partial_floor",
  "realized_by",
  "realized_link_level",
  "arbitration_evidence_id",
  "arbitration_polarity",
] as const;
const ORIGIN_KEYS = [
  "origin_submission",
  "origin_principal",
  "origin_team",
  "origin_person",
  "origin_tool",
  "origin_tool_version",
  "origin_graph_version",
  "origin_imported_from",
  "origin_imported_by",
  "created_at",
] as const;
const EVENT_JSON_MAX = 8192;

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const bool = (v: unknown): boolean => v === true;

export function underAnchorScope(
  anchorRef: string | null | undefined,
  replace: readonly string[],
  graphScope: readonly string[],
): boolean {
  if (anchorRef) return replace.includes(anchorRef);
  return graphScope.some((a) => replace.includes(a));
}

/** Rows of a staged submission, in seq then index order. */
export async function* stagedItems(dir: SubmissionDir, seqs: readonly number[]): AsyncGenerator<Staged> {
  for (const seq of seqs) {
    let index = 0;
    for await (const item of readNdjson<DeltaItem>(dir.partFile(seq, "ndjson"))) yield { seq, index: index++, item };
  }
}

function err(
  s: Pick<Staged, "seq" | "index"> | null,
  key: string | null,
  code: string,
  path: string,
  message: string,
  hint: string,
): ValidationError {
  return { seq: s?.seq ?? null, index: s?.index ?? null, key, code, path, message, hint };
}

function itemKey(item: DeltaItem): string | null {
  if (item.op === "upsert_node") return item.key;
  if (item.op === "upsert_link") return item.key ?? null;
  return null;
}

function truncatedJson(value: Record<string, unknown>): string {
  const text = canonicalJson(value);
  if (text.length <= EVENT_JSON_MAX) return text;
  return canonicalJson({ truncated: true, attributes: Object.keys(value).sort() });
}

/**
 * The anchor type an unresolved_anchor node stands for (section 3.2), read from its natural key, whose pattern is
 * "unresolved_anchor:<anchor type>:<slug>". Its attribute of the same name is not stored: anchor_type is a kernel
 * property of anchor nodes only (2.2).
 */
export function unresolvedAnchorType(type: string, naturalKey: string): string | null {
  if (type !== UNRESOLVED_ANCHOR_TYPE.name) return null;
  const parts = naturalKey.split(":");
  return parts.length >= 3 && parts[0] === UNRESOLVED_ANCHOR_TYPE.name ? (parts[1] ?? null) : null;
}

/** Every non-reserved property is an ontology attribute (section 2.2). */
function attributesOf(props: Record<string, unknown>, reserved: ReadonlySet<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) if (!reserved.has(k) && !k.startsWith("_")) out[k] = v;
  return out;
}

/** Item attributes stored as properties: a reserved name never overwrites a kernel property. */
function storedAttributes(
  attrs: Readonly<Record<string, AttrValue>>,
  reserved: ReadonlySet<string>,
): Record<string, AttrValue> {
  const out: Record<string, AttrValue> = {};
  for (const [k, v] of Object.entries(attrs)) if (!reserved.has(k)) out[k] = v;
  return out;
}

/** Who an evidence is checked against, and recorded as depositing it. */
interface EvidencePrincipal {
  allowed: (f: EvidenceFamily) => boolean;
  id: string;
  team: string;
}

export class Instruction {
  private readonly env: InstructionEnv;
  private readonly rec: SubmissionRecord;
  private readonly header: SubmissionHeader;
  private readonly dir: SubmissionDir;
  private readonly p: Principal;
  private readonly meta: StagingMeta;
  private readonly sid: string;
  private readonly G: string;
  private o!: Ontology;
  private graph: GraphRecord | null = null;
  private isNew = true;
  private graphScope: string[] = [];
  private replace: "graph" | string[] | null = null;
  private fullReplace = false;
  private keepContributions = false;
  /** Contributions the replace skipped; one retired later (its endpoint went) is no longer counted as kept. */
  private readonly kept = new Set<string>();
  private coverage: "complete" | "partial" = "complete";
  private coverageChanged = false;
  /** The header perimeter this submission writes; undefined when it leaves the graph's perimeter as it is. */
  private perimeter: Perimeter | undefined;
  private versionBefore = 0;
  private versionChange = false;
  private foreignCount = 0;
  private seq = 0;
  private owner = "";
  private readonly reserved: ReadonlySet<string>;

  private readonly stagedIds = new Set<string>();
  private readonly nodeTypes = new Map<string, number>();
  private readonly typeTable: string[] = [];
  private readonly typeIndex = new Map<string, number>();
  private readonly anchorTable: string[] = [""];
  private readonly anchorIndex = new Map<string, number>();
  private readonly declared = new Map<string, string>();
  /** Shared evidence of this principal's earlier submissions to the graph: a replace re-states, it does not add. */
  private supersededShared = new Set<string>();
  /** Facts of held evidence of the current batch's elements, loaded under a replace scope only. */
  private heldFacts = new Map<string, EvidenceFact>();
  /** Nodes declared gaps of reason missing_source (staged here or stored): evidence never resolves to them. */
  private readonly noSource = new Set<string>();
  /** Who deposited the held inline evidence of the current batch (shared evidence is absent). */
  private heldInlineBy = new Map<string, string | null>();
  private readonly stagedUnresolved = new Map<string, string>();
  private readonly removeItems: { s: Staged; id: string }[] = [];
  private readonly removeIds = new Set<string>();
  private readonly skip = new Set<string>();
  private readonly anchorsSeen = new Set<string>();
  private readonly graphCache = new Map<string, GraphRecord | null>();
  private readonly anchorRefs = new Map<string, string | null>();

  private readonly createdFallback = new Map<string, string>();
  private readonly formChanged = new Set<string>();
  /** Updated nodes whose fingerprint attribute changed between two non-empty values (KERNEL-FRESHNESS point 1). */
  private readonly codeChanged = new Set<string>();
  private readonly revived = new Map<string, boolean>();
  private readonly retiredNodes = new Set<string>();
  private readonly retiredFlaggedLinks = new Set<string>();
  private readonly retiredLinks = new Set<string>();
  private readonly contradictsStaged = new Map<string, Set<string>>();
  private readonly contradictsExcluded = new Map<string, Set<string>>();
  private readonly partialLinksByNode = new Map<string, Set<string>>();
  private readonly overrideLinksByNode = new Map<string, Set<string>>();
  private readonly deps = new Map<string, Dep>();
  private readonly sharedFacts = new Map<string, EvidenceFact>();
  private readonly sharedUsed = new Map<string, string>();
  private readonly overruleRequests = new Map<string, { by: string; holder: string }>();
  private readonly evidenceOverride = new Map<string, { family?: EvidenceFamily; overruled?: boolean }>();
  private readonly linkOverride = new Map<string, LinkOverride>();
  /** Staged nodes a realisation can lift, or that held one: pass 3 settles their realisation (decision 24.1). */
  private readonly realizable = new Set<string>();
  /** Existing nodes whose realising power changes here (or that are retired): the nodes they realise are re-derived. */
  private readonly realizerFlips = new Set<string>();
  /** Nodes whose realising power changed in pass 3 itself. */
  private readonly realizerFlipsInPass3 = new Set<string>();
  private readonly derivedNow = new Map<string, DerivedNow>();
  private readonly verdicts = new Map<string, VerdictChange>();
  private readonly impacted = new Set<string>();
  private readonly correctedIds = new Set<string>();
  private readonly correctedEvents: EventPlanLine[] = [];
  private readonly correctedTransitions: StatusTransitionRow[] = [];
  private readonly atypicalReport = new Map<string, Map<string, { count: number; sample: string[] }>>();
  private readonly c = new DiffCounters();
  private plan!: WriterSet;
  private report!: WriterSet;
  private errors!: WriterSet;
  private completeness!: CompletenessEvaluator;
  private duplicateRows: Parameters<typeof findProbableDuplicates>[1][number][] = [];
  private readonly createdDuplicateKeys = new Map<string, { id: string; key: string; label: string }>();

  constructor(env: InstructionEnv, input: InstructionInput, reserved: ReadonlySet<string>) {
    this.env = env;
    this.rec = input.record;
    this.header = input.header;
    this.dir = input.dir;
    this.p = input.principal;
    this.meta = input.meta;
    this.sid = input.record.id;
    this.G = input.header.graph;
    this.reserved = reserved;
  }

  private get store(): Store {
    return this.env.store;
  }
  private get catalog(): Catalog {
    return this.env.catalog;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Entry point

  async run(): Promise<InstructionOutcome> {
    await this.dir.resetPlan();
    this.plan = new WriterSet(this.dir.plan);
    this.report = new WriterSet(this.dir.report);
    this.errors = new WriterSet(this.dir.root);
    try {
      return await this.runPasses();
    } finally {
      await this.plan.closeAll();
      await this.report.closeAll();
      await this.errors.closeAll();
    }
  }

  private async runPasses(): Promise<InstructionOutcome> {
    const seqs = await this.dir.partSeqs();
    const appendErrors = await this.rebuildFeedback(seqs);
    this.seq = await hubSeq(this.store);
    await this.setup();
    if (appendErrors > 0) return this.finishInvalidEarly();

    await this.pass0(seqs);
    await this.pass1(seqs);
    await this.pass2(seqs);
    for (const name of [PLAN_FILES.evidence, PLAN_FILES.nodes]) await this.plan.get(name).close();
    for (const cls of this.linkClassesWritten) await this.plan.get(PLAN_FILES.links(cls)).close();
    await this.pass3();
    return this.finish();
  }

  // -------------------------------------------------------------------------------------------------------------
  // Setup: ontology, graph, scope, coverage, header checks that need the database

  private async setup(): Promise<void> {
    const { name, version } = this.catalog.parseRef(this.header.ontology);
    this.o = this.catalog.get(name, version);
    this.graph = await this.graphOf(this.G);
    this.isNew = this.graph === null;
    this.graphScope = this.graph?.scope ?? [...(this.header.scope ?? [])];
    this.replace = this.header.replace_scope ?? null;
    this.fullReplace = this.replace === "graph";
    this.keepContributions = this.replace !== null && this.header.keep_contributions === true;
    this.versionBefore = this.graph?.version ?? 0;
    // An evidence-only submission never redeclares the graph's perimeter (open refuses it; older staging ignores it).
    let perimeter = this.meta.evidence_only ? undefined : this.header.perimeter;
    if (perimeter !== undefined && this.keepsDeclaredPerimeter()) {
      const by = this.graph?.perimeter_by ?? "another contributor";
      await this.instructionWarning({
        seq: null,
        index: null,
        key: null,
        code: "ignored",
        path: "header.perimeter",
        message: `perimeter ignored: the graph keeps the partial perimeter declared by ${by}`,
        hint: "A limit declared by another contributor survives a re-read; a delta without replace_scope that declares the perimeter lifts or changes it.",
      });
      perimeter = undefined;
    }
    this.perimeter = perimeter;
    this.coverage = perimeter?.coverage ?? this.graph?.coverage ?? "complete";
    this.coverageChanged = this.graph !== null && this.coverage !== this.graph.coverage;
    this.versionChange = this.graph !== null && this.graph.ontology_version !== this.o.version;
    // An import that creates the graph keeps the owner the source declared: the importer's team is not the owner.
    const declaredOwner = this.importing ? this.header.imported_from?.owner : undefined;
    this.owner =
      this.graph?.owner ??
      declaredOwner ??
      (this.o.graph.default_owner === "role:steward" ? "role:steward" : this.p.team);
    this.foreignCount = this.isNew ? 0 : await countForeignLinks(this.store, this.G);
    if (!this.isNew && this.replace !== null)
      this.supersededShared = await priorSharedEvidence(this.store, this.G, this.p.id);
    this.completeness = new CompletenessEvaluator(this.o, this.G, this.fullReplace);
    for (const a of this.graphScope) this.anchorsSeen.add(a);

    const h = this.header;
    const fail = (code: string, path: string, message: string, hint: string) =>
      this.instructionError(err(null, null, code, path, message, hint));
    if (this.graph !== null) {
      if (this.graph.ontology !== this.o.name)
        await fail(
          "ontology_mismatch",
          "header.ontology",
          `graph ${this.G} follows ontology ${this.graph.ontology}, not ${this.o.name}`,
          "Submit with the graph's ontology (get_graph).",
        );
      if (this.versionChange && this.replace !== "graph")
        await fail(
          "ontology_version_change_requires_replace",
          "header.replace_scope",
          `graph ${this.G} is at ${this.graph.ontology}@${this.graph.ontology_version}; migrating to ${this.o.version} needs replace_scope "graph"`,
          'Re-submit the whole graph with replace_scope "graph".',
        );
      if (h.scope && !sameSet(h.scope, this.graph.scope))
        await fail(
          "scope_mismatch",
          "header.scope",
          `scope must equal the graph scope ${JSON.stringify(this.graph.scope)}`,
          "Omit scope, or give the graph's scope (get_graph).",
        );
      if (h.expected_base_version !== undefined && h.expected_base_version !== this.graph.version)
        await fail(
          "base_version_changed",
          "header.expected_base_version",
          `graph ${this.G} is at version ${this.graph.version}, expected ${h.expected_base_version}`,
          "Read the graph again, rebuild the delta and submit again.",
        );
    } else if (h.expected_base_version !== undefined && h.expected_base_version !== 0) {
      await fail(
        "base_version_changed",
        "header.expected_base_version",
        `graph ${this.G} does not exist (version 0), expected ${h.expected_base_version}`,
        "Omit expected_base_version for a new graph, or use 0.",
      );
    }
  }

  private async finishInvalidEarly(): Promise<InstructionOutcome> {
    const review = computeReview({
      validation_errors: this.c.errors,
      always_review: this.o.graph.always_review,
      unknown_anchors: 0,
      breaks_elsewhere: 0,
      introduced_contradictions: 0,
      removes_other_contributors: 0,
      ontology_version_change: this.versionChange,
    });
    const diff = assembleDiff(this.frame(), this.c, [], review);
    return this.outcome(diff);
  }

  /** errors.ndjson and warnings.ndjson are rebuilt from the parts, so a re-instruction never duplicates them. */
  private async rebuildFeedback(seqs: readonly number[]): Promise<number> {
    // The writers append: the files of an earlier instruction go first.
    await rm(this.dir.path("errors.ndjson"), { force: true });
    await rm(this.dir.path("warnings.ndjson"), { force: true });
    const errors = this.errors.get("errors.ndjson");
    const warnings = this.errors.get("warnings.ndjson");
    let n = 0;
    for (const seq of seqs) {
      for await (const e of readNdjson<ValidationError>(this.dir.partFile(seq, "errors.ndjson"))) {
        await errors.write(e);
        this.c.error(e);
        n++;
      }
      for await (const w of readNdjson<ValidationWarning>(this.dir.partFile(seq, "warnings.ndjson"))) {
        await warnings.write(w);
        this.c.warnings++;
      }
    }
    return n;
  }

  private async instructionError(e: ValidationError): Promise<void> {
    await this.errors.get("errors.ndjson").write(e);
    this.c.error(e);
  }

  private async instructionWarning(w: ValidationWarning): Promise<void> {
    await this.errors.get("warnings.ndjson").write(w);
    this.c.warnings++;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Small helpers

  /**
   * A re-read that keeps contributions does not overwrite a partial perimeter another contributor declared (decision
   * 32.21): that limit says what the reader cannot see. A graph from before perimeter_by keeps it when it has another
   * contributor.
   */
  private keepsDeclaredPerimeter(): boolean {
    const g = this.graph;
    if (g === null || !this.keepContributions || g.coverage !== "partial") return false;
    const by = g.perimeter_by ?? null;
    if (by !== null) return by !== this.p.id && g.contributors.includes(by);
    return g.contributors.some((c) => c !== this.p.id);
  }

  private async graphOf(id: string): Promise<GraphRecord | null> {
    if (this.graphCache.has(id)) return this.graphCache.get(id) ?? null;
    const m = await getGraphs(this.store, [id]);
    const g = m.get(id) ?? null;
    this.graphCache.set(id, g);
    return g;
  }

  private async prefetchGraphs(ids: Iterable<string>): Promise<void> {
    const missing = [...new Set(ids)].filter((id) => !this.graphCache.has(id));
    if (missing.length === 0) return;
    const m = await getGraphs(this.store, missing);
    for (const id of missing) this.graphCache.set(id, m.get(id) ?? null);
  }

  private coverageOf(graphId: string): "complete" | "partial" {
    if (graphId === this.G) return this.coverage;
    return this.graphCache.get(graphId)?.coverage ?? "complete";
  }

  private ownerOf(graphId: string): string {
    if (graphId === this.G) return this.owner;
    return this.graphCache.get(graphId)?.owner ?? "";
  }

  private linkClassOf = (graphId: string, linkType: string): RelationClass => {
    if (graphId === this.G) return linkClass(this.o, linkType);
    const g = this.graphCache.get(graphId);
    if (!g) throw new KanopaiError("NOT_FOUND", `unknown graph ${graphId}`);
    return linkClass(this.catalog.get(g.ontology, g.ontology_version), linkType);
  };

  private idOf(ref: Ref): string {
    return refToId(ref, this.G, this.linkClassOf);
  }

  private pack(type: string, anchor: string | null, status: Status | null): number {
    let t = this.typeIndex.get(type);
    if (t === undefined) {
      t = this.typeTable.length;
      this.typeTable.push(type);
      this.typeIndex.set(type, t);
    }
    let a = 0;
    if (anchor) {
      a = this.anchorIndex.get(anchor) ?? 0;
      if (a === 0 && this.anchorTable.length < ANCHOR_SLOTS) {
        a = this.anchorTable.length;
        this.anchorTable.push(anchor);
        this.anchorIndex.set(anchor, a);
      }
    }
    return (t % TYPE_SLOTS) + a * TYPE_SLOTS + STATUS_CODES.indexOf(status) * TYPE_SLOTS * ANCHOR_SLOTS;
  }

  private stagedNode(id: string): { type: string; anchor: string | null; status: Status | null } | null {
    const v = this.nodeTypes.get(id);
    if (v === undefined) return null;
    const t = v % TYPE_SLOTS;
    const a = Math.floor(v / TYPE_SLOTS) % ANCHOR_SLOTS;
    const s = Math.floor(v / (TYPE_SLOTS * ANCHOR_SLOTS));
    return {
      type: this.typeTable[t] ?? "",
      anchor: a === 0 ? null : (this.anchorTable[a] ?? null),
      status: STATUS_CODES[s] ?? null,
    };
  }

  private setStagedStatus(id: string, status: Status): void {
    const n = this.stagedNode(id);
    if (n) this.nodeTypes.set(id, this.pack(n.type, n.anchor, status));
  }

  private dep(id: string, kind: "node" | "link", reason: DepReason, added?: string[]): void {
    let d = this.deps.get(id);
    if (!d) {
      d = { kind, reasons: new Set(), added: [] };
      this.deps.set(id, d);
    }
    d.reasons.add(reason);
    if (added) d.added.push(...added);
  }

  private addTo(map: Map<string, Set<string>>, key: string, value: string): void {
    let s = map.get(key);
    if (!s) {
      s = new Set();
      map.set(key, s);
    }
    s.add(value);
  }

  /** Under the replace scope (section 5.1): every element for "graph", else by anchor_ref or by the graph scope. */
  private underReplace(anchorRef: string | null | undefined): boolean {
    if (this.replace === null) return false;
    if (this.replace === "graph") return true;
    return underAnchorScope(anchorRef, this.replace, this.graphScope);
  }

  /**
   * An existing element of this graph that this submission retires (not re-submitted under the replace scope).
   * Without anchorRef, the anchor_ref loaded by loadAnchorRefs is used (exact under an anchor-scoped replace).
   */
  private retiredBySubmission(id: string, graphId: string, origin: unknown, anchorRef?: string | null): boolean {
    if (graphId !== this.G || this.stagedIds.has(id)) return false;
    if (this.removeIds.has(id)) return true;
    if (this.isContribution(origin)) return false;
    return this.underReplace(anchorRef === undefined ? (this.anchorRefs.get(id) ?? null) : anchorRef);
  }

  /** Under keep_contributions, an element another principal posted: the replace keeps it (KERNEL-FRESHNESS point 2). */
  private isContribution(origin: unknown): boolean {
    return this.keepContributions && typeof origin === "string" && origin !== "" && origin !== this.p.id;
  }

  /**
   * Under an anchor-scoped replace, whether an existing node of this graph is retired depends on its anchor_ref,
   * which NodeBrief does not carry: load it for the referenced nodes of this graph (5.1).
   */
  private async loadAnchorRefs(briefs: ReadonlyMap<string, NodeBrief>): Promise<void> {
    if (!Array.isArray(this.replace)) return;
    const wanted = [...briefs.values()]
      .filter((b) => b.graph_id === this.G && !b.retired && !this.anchorRefs.has(b.id) && !this.stagedIds.has(b.id))
      .map((b) => b.id);
    if (wanted.length === 0) return;
    const found = await lookupElements(this.store, wanted);
    for (const id of wanted) this.anchorRefs.set(id, str(found.get(id)?.props.anchor_ref));
  }

  /**
   * Imported evidence is verified against the rights the original principal has on this instance (section 9): its
   * own evidence_families when the principals file knows it, else nothing above inference, so an import never
   * deposits what that principal could not have deposited here. id and team keep the source's provenance.
   */
  private importedPrincipal(id: string, team: string): EvidencePrincipal {
    const known = this.env.principalOf(id);
    if (known === undefined) return { allowed: (f) => f === "inference", id, team };
    return { allowed: (f) => familyAllowed(known, f), id, team };
  }

  private itemPrincipal(item: UpsertNodeItem | UpsertLinkItem): EvidencePrincipal {
    if (this.importing && item.origin) return this.importedPrincipal(item.origin.principal, item.origin.team);
    return { allowed: (f) => familyAllowed(this.p, f), id: this.p.id, team: this.p.team };
  }

  /** The principal an evidence is checked against: the one it declares when importing, else the item's. */
  private evidencePrincipal(spec: EvidenceSpec, itemPrincipal: EvidencePrincipal): EvidencePrincipal {
    const by = spec.deposited_by;
    return this.importing && by !== undefined ? this.importedPrincipal(by.principal, by.team) : itemPrincipal;
  }

  private get importing(): boolean {
    return this.header.imported_from !== undefined && this.p.roles.includes("importer");
  }

  private frame() {
    return {
      submission_id: this.sid,
      graph_id: this.G,
      graph_created: this.isNew,
      ontology: this.o ? this.o.ref : this.header.ontology,
      ontology_version_change: this.versionChange,
      replace_scope: this.replace,
      graph_version_before: this.versionBefore,
      instructed_at_seq: this.seq,
      items: this.rec.item_count,
    };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Pass 0: ids of every staged element, node types, declared derivations, removes, anchors referenced

  private readonly linkClassesWritten = new Set<RelationClass>();

  private async pass0(seqs: readonly number[]): Promise<void> {
    const pendingGraphs = new Set<string>();
    const linkItems: Staged[] = [];
    for await (const s of stagedItems(this.dir, seqs)) {
      const it = s.item;
      if (it.op === "upsert_node") {
        const id = nodeId(this.G, it.key);
        if (this.stagedIds.has(id)) {
          this.skip.add(`${s.seq}:${s.index}`);
          await this.instructionError(
            err(
              s,
              it.key,
              "duplicate_key",
              "key",
              `natural key ${it.key} is submitted twice`,
              "Submit each element once per submission.",
            ),
          );
          continue;
        }
        this.stagedIds.add(id);
        const anchor = this.o.node_types[it.type]?.anchor === "self" ? it.key : (it.anchor_ref ?? null);
        this.nodeTypes.set(id, this.pack(it.type, anchor, null));
        if (it.gap?.reason === NO_SOURCE) this.noSource.add(id);
        else this.noSource.delete(id);
        const stands = unresolvedAnchorType(it.type, it.key);
        if (stands) this.stagedUnresolved.set(id, stands);
        if (it.anchor_ref) this.anchorsSeen.add(it.anchor_ref);
        for (const pk of it.previous_keys ?? []) this.declared.set(nodeId(this.G, pk), id);
      } else if (it.op === "upsert_link") {
        for (const r of [it.source, it.target]) {
          if ("key" in r && r.graph && r.graph !== this.G) pendingGraphs.add(r.graph);
        }
        linkItems.push(s);
        if (linkItems.length >= this.env.lookupBatch) await this.pass0Links(linkItems.splice(0), pendingGraphs);
      } else if (it.op === "remove" || it.op === "add_evidence") {
        if ("key" in it.ref && it.ref.graph && it.ref.graph !== this.G) pendingGraphs.add(it.ref.graph);
        if (it.op === "remove") {
          await this.prefetchGraphs(pendingGraphs);
          try {
            const id = this.idOf(it.ref);
            this.removeItems.push({ s, id });
            this.removeIds.add(id);
          } catch (e) {
            this.skip.add(`${s.seq}:${s.index}`);
            await this.instructionError(refError(s, null, "ref", e));
          }
        }
      }
    }
    await this.pass0Links(linkItems, pendingGraphs);
    await this.prefetchGraphs(pendingGraphs);
  }

  private async pass0Links(items: Staged[], pendingGraphs: Set<string>): Promise<void> {
    await this.prefetchGraphs(pendingGraphs);
    for (const s of items) {
      const it = s.item as UpsertLinkItem;
      try {
        const cls = linkClass(this.o, it.type);
        const key = it.key ?? defaultLinkKey(it.type, it.source, it.target, this.G);
        const id = linkId(this.G, cls, key);
        if (this.stagedIds.has(id)) {
          this.skip.add(`${s.seq}:${s.index}`);
          await this.instructionError(
            err(
              s,
              key,
              "duplicate_key",
              "key",
              `link ${key} is submitted twice`,
              "Submit each element once per submission.",
            ),
          );
          continue;
        }
        this.stagedIds.add(id);
      } catch (e) {
        this.skip.add(`${s.seq}:${s.index}`);
        await this.instructionError(refError(s, it.key ?? null, "type", e));
      }
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Evidence (section 4.1, 4.2)

  private async resolveEvidence(
    s: Staged,
    holderId: string,
    holderKind: "node" | "link",
    inputs: readonly EvidenceInput[],
    held: ReadonlySet<string>,
    principal: EvidencePrincipal,
    briefs: ReadonlyMap<string, NodeBrief>,
  ): Promise<ResolvedEvidence[]> {
    const out: ResolvedEvidence[] = [];
    for (const input of inputs) {
      if ("ref" in input) {
        const spec = this.header.evidence_catalog?.[input.ref];
        if (!spec) continue;
        let id = this.sharedUsed.get(input.ref);
        if (id === undefined) {
          id = evidenceId({ submissionId: this.sid, ref: input.ref });
          this.sharedUsed.set(input.ref, id);
          const fact = await this.writeEvidenceRow(id, spec, null, null, this.evidencePrincipal(spec, principal), null);
          this.sharedFacts.set(id, fact);
        }
        const fact = this.sharedFacts.get(id) ?? { family: "inference", polarity: "supports", overruled: false };
        out.push({ id, fresh: !held.has(id), shared: true, fact, overrules: [] });
        continue;
      }
      const id = evidenceId({ holderId, spec: input });
      if (held.has(id)) {
        out.push({
          id,
          fresh: false,
          shared: false,
          fact: { family: input.family, polarity: input.polarity ?? "supports", overruled: false },
          overrules: [],
        });
        continue;
      }
      let targetId: string | null = null;
      if ("element" in input.target) {
        try {
          targetId = this.idOf(input.target.element);
        } catch (e) {
          await this.instructionError(refError(s, null, "evidence.target.element", e));
          continue;
        }
      }
      const fact = await this.writeEvidenceRow(
        id,
        input,
        targetId,
        { id: holderId, kind: holderKind },
        this.evidencePrincipal(input, principal),
        briefs,
      );
      out.push({ id, fresh: true, shared: false, fact, overrules: input.overrules ?? [] });
    }
    return out;
  }

  private resolution(
    spec: EvidenceSpec,
    targetId: string | null,
    briefs: ReadonlyMap<string, NodeBrief> | null,
  ): "resolved" | "unresolved" | "not_applicable" {
    const resolvable = this.catalog.isResolvable(spec.family);
    if (targetId === null) return resolvable ? "unresolved" : "not_applicable";
    if (!isNodeId(targetId)) return "unresolved";
    // A node whose source is declared absent was not read: nothing found there can be cited (VISION 6.2).
    if (this.noSource.has(targetId)) return "unresolved";
    const staged = this.stagedNode(targetId);
    if (staged) return this.catalog.typeResolves(this.o.name, staged.type, spec.family) ? "resolved" : "unresolved";
    const b = briefs?.get(targetId);
    if (!b || b.retired || this.retiredBySubmission(targetId, b.graph_id, b.origin_principal)) return "unresolved";
    return this.catalog.typeResolves(b.ontology, b.type, spec.family) ? "resolved" : "unresolved";
  }

  private async writeEvidenceRow(
    id: string,
    spec: EvidenceSpec,
    targetId: string | null,
    holder: { id: string; kind: "node" | "link" } | null,
    principal: EvidencePrincipal,
    briefs: ReadonlyMap<string, NodeBrief> | null,
  ): Promise<EvidenceFact> {
    const resolution = this.resolution(spec, targetId, briefs);
    const family = effectiveFamily({
      declared: spec.family,
      allowed: principal.allowed(spec.family),
      resolvable: this.catalog.isResolvable(spec.family),
      resolution,
    });
    const polarity = spec.polarity ?? "supports";
    const target = spec.target;
    const props = clean({
      id,
      graph_id: this.G,
      family,
      declared_family: spec.family,
      polarity,
      target_kind: "element" in target ? "element" : "uri",
      target_ref: canonicalJson(target),
      target_element_id: targetId,
      target_uri: "uri" in target ? target.uri : null,
      section: "uri" in target ? target.section : null,
      citation: spec.citation,
      note: spec.note,
      resolution,
      overrules: spec.overrules ?? [],
      verdict: spec.verdict,
      verdict_note: spec.verdict_note,
      shared: holder === null,
      holder_id: holder?.id,
      holder_kind: holder?.kind,
      submission_id: this.sid,
      principal: principal.id,
      team: principal.team,
      created_at: AT,
    });
    await this.plan.get(PLAN_FILES.evidence).write({ id, props });
    this.c.evidenceCreated++;
    // Overrules are honoured on inline evidence only (resolveEvidence), so only inline evidence can arbitrate by them.
    const overrules = holder !== null && (spec.overrules?.length ?? 0) > 0;
    return { family, polarity, overruled: false, id, overrules, principal: principal.id, at: AT };
  }

  /**
   * Facts of the stored summary plus the new evidence; overrules are settled in pass 3. When the element is re-stated
   * under a replace scope, the shared evidence of this principal's earlier runs no longer speaks for it (D09: a link
   * that lost its strong occurrences is inference now, whatever the previous run said): its support is computed from
   * the evidence it cites now plus the other evidence it holds, not from the stored summary.
   */
  private summarize(
    base: Record<string, unknown> | null,
    resolved: readonly ResolvedEvidence[],
    holderId: string,
    superseded: readonly string[] = [],
  ): {
    support_family: EvidenceFamily | null;
    contrary_evidence: boolean;
    arbitration: Arbitration | null;
    fresh: ResolvedEvidence[];
  } {
    const fresh = resolved.filter((r) => r.fresh);
    for (const r of fresh) {
      if (r.fact.polarity === "contradicts") this.c.contradictionIds.add(holderId);
      if (r.overrules.length > 0 && r.fact.family === "human") {
        for (const o of r.overrules) this.overruleRequests.set(o, { by: r.id, holder: holderId });
      }
    }
    if (superseded.length > 0) {
      // Fresh evidence as resolved now; every other held evidence (re-cited or not) with its stored, effective facts.
      const skip = new Set(superseded);
      const facts: EvidenceFact[] = fresh.map((r) => r.fact);
      const held = base && Array.isArray(base.evidence_ids) ? (base.evidence_ids as string[]) : [];
      const ordered: EvidenceFact[] = [];
      for (const id of held) {
        const f = skip.has(id) ? undefined : this.heldFacts.get(id);
        if (f) ordered.push(f);
      }
      facts.push(...ordered);
      return {
        support_family: supportFamily(facts),
        contrary_evidence: hasContraryEvidence(facts),
        arbitration: arbitrationOf([...ordered, ...fresh.map((r) => r.fact)]),
        fresh,
      };
    }
    const facts: EvidenceFact[] = fresh.map((r) => r.fact);
    const stored = str(base?.support_family) as EvidenceFamily | null;
    if (stored) facts.push({ family: stored, polarity: "supports", overruled: false });
    // The stored arbitration stands for the held human evidence; fresh human evidence makes pass 3 recompute it from
    // every held fact (arbitrationEvidence), since the stored summary cannot tell two disagreeing humans apart.
    const kept = base ? storedArbitration(base) : null;
    const prior: EvidenceFact[] = kept
      ? [
          {
            family: "human",
            polarity: kept.polarity,
            overruled: false,
            id: kept.evidence_id,
            overrules: true,
            principal: kept.by,
            at: kept.at,
          },
        ]
      : [];
    return {
      support_family: supportFamily(facts),
      contrary_evidence: bool(base?.contrary_evidence) || hasContraryEvidence(fresh.map((r) => r.fact)),
      arbitration: arbitrationOf([...prior, ...fresh.map((r) => r.fact)]),
      fresh,
    };
  }

  /**
   * Held evidence ids of an existing element that this replace supersedes: the shared evidence of this principal's
   * earlier runs, and the inline evidence this principal deposited on the element before and does not cite again. A
   * producer that re-states an element under its replace scope withdraws what it said of it before; the evidence of
   * other principals (human, elevation, contrary) still counts.
   */
  private supersededOf(
    exp: Record<string, unknown> | null,
    underReplace: boolean,
    principal: string,
    resolved: readonly ResolvedEvidence[],
  ): string[] {
    if (!exp || !underReplace || exp.retired === true) return [];
    const held = Array.isArray(exp.evidence_ids) ? (exp.evidence_ids as string[]) : [];
    const cited = new Set(resolved.map((r) => r.id));
    return held.filter((id) => {
      if (this.supersededShared.has(id)) return true;
      return this.heldInlineBy.get(id) === principal && !cited.has(id);
    });
  }

  /** Under a replace scope, loads the facts of the evidence held by the batch's elements (shared prior runs aside). */
  private async loadHeldFacts(existing: ReadonlyMap<string, StoredElement>): Promise<void> {
    this.heldFacts = new Map();
    this.heldInlineBy = new Map();
    if (this.replace === null) return;
    const wanted = new Set<string>();
    for (const ex of existing.values()) {
      if (ex.props.retired === true) continue;
      const held = Array.isArray(ex.props.evidence_ids) ? (ex.props.evidence_ids as string[]) : [];
      for (const id of held) if (!this.supersededShared.has(id)) wanted.add(id);
    }
    if (wanted.size === 0) return;
    for (const [id, d] of await evidenceDetails(this.store, [...wanted])) {
      this.heldFacts.set(id, storedFact(d));
      if (d.holder_id !== null) this.heldInlineBy.set(id, d.principal);
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Pass 1: nodes

  private async pass1(seqs: readonly number[]): Promise<void> {
    let batch: Staged[] = [];
    for await (const s of stagedItems(this.dir, seqs)) {
      if (s.item.op !== "upsert_node" || this.skip.has(`${s.seq}:${s.index}`)) continue;
      batch.push(s);
      if (batch.length >= this.env.lookupBatch) {
        await this.nodeBatch(batch);
        batch = [];
      }
    }
    if (batch.length > 0) await this.nodeBatch(batch);
    await this.flushDuplicates();
  }

  private async evidenceTargetBriefs(items: readonly Staged[]): Promise<Map<string, NodeBrief>> {
    const ids = new Set<string>();
    for (const s of items) {
      const it = s.item;
      if (it.op === "remove") continue;
      for (const e of it.evidence) {
        if ("ref" in e || !("element" in e.target)) continue;
        try {
          const id = this.idOf(e.target.element);
          if (isNodeId(id) && !this.nodeTypes.has(id)) ids.add(id);
        } catch {
          // reported when the evidence is resolved
        }
      }
    }
    if (ids.size === 0) return new Map();
    const briefs = await lookupNodeBriefs(this.store, [...ids]);
    const gaps = [...briefs.values()].filter((b) => b.status === "gap" && !this.stagedIds.has(b.id)).map((b) => b.id);
    if (gaps.length > 0)
      for (const [id, reason] of await gapReasons(this.store, gaps)) if (reason === NO_SOURCE) this.noSource.add(id);
    return briefs;
  }

  private async nodeBatch(batch: readonly Staged[]): Promise<void> {
    const ids = batch.map((s) => nodeId(this.G, (s.item as UpsertNodeItem).key));
    const existing = this.isNew ? new Map<string, StoredElement>() : await lookupElements(this.store, ids);
    await this.loadHeldFacts(existing);
    const briefs = await this.evidenceTargetBriefs(batch);
    await this.loadAnchorRefs(briefs);
    for (let i = 0; i < batch.length; i++) {
      const s = batch[i] as Staged;
      const id = ids[i] as string;
      try {
        await this.node(s, id, existing.get(id) ?? null, briefs);
      } catch (e) {
        if (!isKanopaiError(e)) throw e;
        await this.instructionError(refError(s, (s.item as UpsertNodeItem).key, "item", e));
      }
    }
  }

  private async node(
    s: Staged,
    id: string,
    ex: StoredElement | null,
    briefs: ReadonlyMap<string, NodeBrief>,
  ): Promise<void> {
    const it = s.item as UpsertNodeItem;
    const ntd = this.o.node_types[it.type];
    if (!ntd) return;
    const attrs = it.attributes ?? {};
    const exp = ex?.props ?? null;
    const active = exp !== null && exp.retired !== true;
    const held = new Set<string>(Array.isArray(exp?.evidence_ids) ? (exp?.evidence_ids as string[]) : []);
    const principal = this.itemPrincipal(it);
    const resolved = await this.resolveEvidence(s, id, "node", it.evidence, held, principal, briefs);
    const superseded = this.supersededOf(exp, this.underReplace(it.anchor_ref), principal.id, resolved);
    const ev = this.summarize(exp, resolved, id, superseded);
    const ch = contentHash(it);
    const fh = formHash(this.o, "node", it.type, attrs, it.anchor_ref ?? null);
    const selfAnchor = ntd.anchor === "self";
    const anchor = selfAnchor ? it.key : (it.anchor_ref ?? null);

    const input: StateInput = {
      kind: "node",
      support_family: ev.support_family,
      contrary_evidence: ev.contrary_evidence,
      contradicted_by_link: active ? bool(exp?.contradicted) && !bool(exp?.contrary_evidence) : false,
      declared_gap: it.gap !== undefined,
      gap_reason: it.gap?.reason ?? null,
      fragile: active ? bool(exp?.fragile) : false,
      partial_floor: active ? bool(exp?.partial_floor) : false,
      was_confirmed: exp ? bool(exp.was_confirmed) : false,
      arbitration: ev.arbitration,
      // The stored realisation stands until pass 3 settles it from the links (decision 24.1).
      realized_by: active ? str(exp?.realized_by) : null,
      realized_link_level: active ? (str(exp?.realized_link_level) as Confidence | null) : null,
    };
    const state = deriveState(input);

    if (canBeRealized(input) || input.realized_by) {
      this.realizable.add(id);
      this.dep(id, "node", "realized");
    }
    if (exp) {
      const before = active && isRealizer(storedPower(exp));
      if (before !== isRealizer({ confidence: state.confidence, support_family: ev.support_family }))
        this.realizerFlips.add(id);
    }
    if (exp && !active) {
      this.dep(id, "node", "fragile");
      this.dep(id, "node", "contradicts");
    }
    if (active && (bool(exp?.fragile) || bool(exp?.partial_floor))) this.dep(id, "node", "fragile");
    if (active && bool(exp?.contradicted)) this.dep(id, "node", "contradicts");
    if (ev.fresh.some(arbitrationEvidence)) this.dep(id, "node", "evidence");

    const evidenceIds = mergeIds(
      held,
      resolved.map((r) => r.id),
    );
    const props = clean({
      id,
      graph_id: this.G,
      natural_key: it.key,
      type: it.type,
      ontology: this.o.name,
      ontology_version: this.o.version,
      label: labelOf(this.o, it),
      label_key: ntd.duplicate_check ? labelKey(labelOf(this.o, it)) : null,
      anchor_ref: it.anchor_ref,
      anchor_type: selfAnchor ? it.type : null,
      ...this.stateProps(input, state),
      declared_gap: it.gap !== undefined,
      gap_reason: it.gap?.reason,
      gap_detail: it.gap?.detail,
      evidence_ids: evidenceIds,
      previous_keys: it.previous_keys && it.previous_keys.length > 0 ? it.previous_keys : null,
      ...this.originProps(it, exp),
      updated_in_submission: this.sid,
      updated_by: this.p.id,
      updated_at: AT,
      retired: false,
      ...storedAttributes(attrs, this.reserved),
      _content_hash: ch,
      _form_hash: fh,
    });

    let action: Action;
    if (!exp) action = "created";
    else if (!active) action = "revived";
    else if (exp._content_hash !== ch) action = "updated";
    else if (
      ev.fresh.some((r) => !r.shared) ||
      derivedChanged(exp, props) ||
      (ev.fresh.length > 0 && !this.underReplace(it.anchor_ref))
    )
      action = "updated";
    else action = this.underReplace(it.anchor_ref) ? "reaffirmed" : "unchanged";

    if (action === "created") {
      if (this.foreignCount > 0) {
        fallbackKeyHashes(this.o, it.type, attrs).forEach((h) => {
          if (h !== "") this.createdFallback.set(h, this.createdFallback.has(h) ? AMBIGUOUS : id);
        });
      }
      if (ntd.duplicate_check) await this.queueDuplicate(s, id, it, props);
    }
    if (action === "updated" && exp?._form_hash !== fh) this.formChanged.add(id);
    if (action === "updated" && ntd.fingerprint !== undefined) {
      const before = exp?.[ntd.fingerprint];
      const now = attrs[ntd.fingerprint];
      // An absent value on either side (a graph read without fingerprints, a file the reader could not read) never flags.
      if (typeof before === "string" && typeof now === "string" && before !== "" && now !== "" && before !== now)
        this.codeChanged.add(id);
    }
    if (action === "revived") this.revived.set(id, exp?._form_hash !== fh);
    if (action === "updated" && this.overwritesOther(exp, ch, principal.id)) this.c.removesOtherContributors++;

    const from: PlanFrom | null =
      active && exp ? { status: exp.status as Status, confidence: exp.confidence as Confidence } : null;
    this.c.action("node", it.type, null, anchor, action);
    this.completeness.observeNode(id, it);
    this.setStagedStatus(id, state.status);
    if (action === "unchanged" || action === "reaffirmed") return;

    const line: NodePlanLine = { id, anchor: selfAnchor, props, action, from };
    if (superseded.length > 0) line.superseded = superseded;
    await this.plan.get(PLAN_FILES.nodes).write(line);
    await this.stagedTransition(id, it.key, from, state.status, state.confidence, it.gap?.reason ?? null);
    if (action === "revived") await this.event(id, "node", "revived", { reason: "upsert" });
    if (action === "updated" && exp) await this.updateEvents(id, "node", it.type, exp, props, ev.fresh);
  }

  /**
   * An upsert carries the complete state (5.1), so changing the content of an element another principal created
   * replaces what that contributor deposited: the owner reviews it, as for a retirement (VISION 3.3, 5.2).
   */
  private overwritesOther(exp: Record<string, unknown> | null, contentHashValue: string, principalId: string): boolean {
    // Kernel-built governance operations move a proposal through its states by design (5.11).
    if (this.meta.exempt_rights || !exp || exp._content_hash === contentHashValue) return false;
    return String(exp.origin_principal ?? "") !== principalId;
  }

  private stateProps(input: StateInput, state: ReturnType<typeof deriveState>): Record<string, unknown> {
    return {
      confidence: state.confidence,
      status: state.status,
      support_family: input.support_family,
      contradicted: state.contradicted,
      contrary_evidence: input.contrary_evidence,
      was_confirmed: state.was_confirmed,
      fragile: input.fragile,
      partial_floor: input.partial_floor,
      realized_by: realizedBy(input),
      realized_link_level: realizedBy(input) !== null ? (input.realized_link_level ?? null) : null,
      ...arbitrationProps(state.arbitration),
    };
  }

  private originProps(
    item: UpsertNodeItem | UpsertLinkItem,
    exp: Record<string, unknown> | null,
  ): Record<string, unknown> {
    if (exp) {
      const out: Record<string, unknown> = {};
      for (const k of ORIGIN_KEYS) out[k] = exp[k];
      return out;
    }
    const o = this.importing ? item.origin : undefined;
    if (o) {
      return {
        origin_submission: o.submission_id,
        origin_principal: o.principal,
        origin_team: o.team,
        origin_person: o.person,
        origin_tool: o.tool,
        origin_tool_version: o.tool_version,
        origin_graph_version: this.versionBefore + 1,
        origin_imported_from: o.instance,
        origin_imported_by: this.p.id,
        created_at: o.at,
      };
    }
    return {
      origin_submission: this.sid,
      origin_principal: this.p.id,
      origin_team: this.p.team,
      origin_person: this.p.kind === "person" ? this.p.id : this.header.on_behalf_of?.person,
      // The tool is the authenticated tool principal, never a name the request declares (6.2); the version is what
      // that tool says of itself. header.tool stays on the Submission as the declared run.
      origin_tool: this.p.kind === "tool" ? this.p.id : null,
      origin_tool_version: this.p.kind === "tool" ? this.header.tool?.version : null,
      origin_graph_version: this.versionBefore + 1,
      created_at: AT,
    };
  }

  private async stagedTransition(
    id: string,
    key: string,
    from: PlanFrom | null,
    to: Status,
    confidence: Confidence,
    gapReason: GapReason | null,
  ): Promise<void> {
    this.c.transition(from?.status ?? null, to, false, id);
    if (to === "gap" && from?.status !== "gap") this.c.gap(gapReason);
    if (from && from.status !== to) {
      await this.report
        .get(REPORT_FILES.statusTransitions)
        .write(transitionRow(id, this.G, key, from.status, to, false));
      await this.event(id, isNodeId(id) ? "node" : "link", "status_changed", {
        from_status: from.status,
        to_status: to,
        reason: "upsert",
      });
    }
    if (from && from.confidence !== confidence) {
      await this.event(id, isNodeId(id) ? "node" : "link", "level_changed", {
        from_confidence: from.confidence,
        to_confidence: confidence,
        reason: "upsert",
      });
    }
  }

  private async updateEvents(
    id: string,
    kind: "node" | "link",
    type: string,
    exp: Record<string, unknown>,
    props: Record<string, unknown>,
    fresh: readonly ResolvedEvidence[],
  ): Promise<void> {
    const volatile = volatileAttributes(this.o, kind, type);
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const oldAttrs = attributesOf(exp, this.reserved);
    const newAttrs = attributesOf(props, this.reserved);
    for (const k of new Set([...Object.keys(oldAttrs), ...Object.keys(newAttrs)])) {
      if (volatile.has(k)) continue;
      if (canonicalJson(oldAttrs[k] ?? null) !== canonicalJson(newAttrs[k] ?? null)) {
        before[k] = oldAttrs[k] ?? null;
        after[k] = newAttrs[k] ?? null;
      }
    }
    if (exp.label !== props.label) {
      before.label = exp.label ?? null;
      after.label = props.label ?? null;
    }
    if (Object.keys(after).length > 0) {
      await this.event(id, kind, "updated", {
        reason: "upsert",
        before_json: truncatedJson(before),
        after_json: truncatedJson(after),
      });
    }
    if (fresh.some((r) => !r.shared)) await this.event(id, kind, "evidence_added", { reason: "upsert" });
  }

  private async event(
    elementId: string,
    kind: "node" | "link",
    eventKind:
      | "updated"
      | "status_changed"
      | "level_changed"
      | "link_state_changed"
      | "retired"
      | "revived"
      | "evidence_added"
      | "evidence_reresolved",
    fields: Record<string, unknown>,
    discriminator?: string,
    graphId: string = this.G,
  ): Promise<void> {
    const id = eventId(this.sid, elementId, eventKind, discriminator);
    const props = clean({
      id,
      element_id: elementId,
      element_kind: kind,
      graph_id: graphId,
      submission_id: this.sid,
      at: AT,
      kind: eventKind,
      principal: this.p.id,
      ...fields,
    });
    await this.plan.get(PLAN_FILES.events).write({ id, props });
  }

  private async queueDuplicate(
    s: Staged,
    id: string,
    it: UpsertNodeItem,
    props: Record<string, unknown>,
  ): Promise<void> {
    const label = String(props.label ?? it.key);
    const keys = new Set<string>([labelKey(label)]);
    const aliases = it.attributes?.aliases;
    if (Array.isArray(aliases)) for (const a of aliases) if (typeof a === "string") keys.add(labelKey(a));
    for (const k of keys) {
      const other = this.createdDuplicateKeys.get(`${it.type}\u0000${k}`);
      if (other && other.id !== id) {
        await this.duplicate({
          key: it.key,
          type: it.type,
          label,
          existing_id: other.id,
          existing_graph_id: this.G,
          existing_key: other.key,
          existing_label: other.label,
        });
      } else this.createdDuplicateKeys.set(`${it.type}\u0000${k}`, { id, key: it.key, label });
    }
    void s;
    this.duplicateRows.push({
      id,
      key: it.key,
      type: it.type,
      ontology: this.o.name,
      label,
      label_keys: [...keys],
      anchor_ref: it.anchor_ref ?? null,
      scope_graphs: [this.G],
    });
    if (this.duplicateRows.length >= this.env.lookupBatch) await this.flushDuplicates();
  }

  private async flushDuplicates(): Promise<void> {
    if (this.duplicateRows.length === 0) return;
    const rows = this.duplicateRows;
    this.duplicateRows = [];
    for (const d of await findProbableDuplicates(this.store, rows)) await this.duplicate(d);
  }

  private async duplicate(d: ProbableDuplicate): Promise<void> {
    this.c.duplicates++;
    this.c.duplicateSample.add(d);
    await this.report.get(REPORT_FILES.duplicates).write(d);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Pass 2: links and add_evidence

  private async pass2(seqs: readonly number[]): Promise<void> {
    let batch: Staged[] = [];
    for await (const s of stagedItems(this.dir, seqs)) {
      const op = s.item.op;
      if ((op !== "upsert_link" && op !== "add_evidence") || this.skip.has(`${s.seq}:${s.index}`)) continue;
      batch.push(s);
      if (batch.length >= this.env.lookupBatch) {
        await this.linkBatch(batch);
        batch = [];
      }
    }
    if (batch.length > 0) await this.linkBatch(batch);
    await this.writeAtypicalReport();
  }

  private async linkBatch(batch: readonly Staged[]): Promise<void> {
    const prepared: (
      | { s: Staged; id: string; cls: RelationClass; key: string; src: string; tgt: string }
      | { s: Staged; target: string }
      | null
    )[] = [];
    const endpointIds = new Set<string>();
    const elementIds = new Set<string>();
    for (const s of batch) {
      const it = s.item;
      try {
        if (it.op === "upsert_link") {
          const cls = linkClass(this.o, it.type);
          const key = it.key ?? defaultLinkKey(it.type, it.source, it.target, this.G);
          const id = linkId(this.G, cls, key);
          const src = this.idOf(it.source);
          const tgt = this.idOf(it.target);
          prepared.push({ s, id, cls, key, src, tgt });
          if (!this.isNew) elementIds.add(id);
          for (const e of [src, tgt]) if (isNodeId(e) && !this.nodeTypes.has(e)) endpointIds.add(e);
        } else if (it.op === "add_evidence") {
          const target = this.idOf(it.ref);
          prepared.push({ s, target });
          elementIds.add(target);
        } else prepared.push(null);
      } catch (e) {
        if (!isKanopaiError(e)) throw e;
        prepared.push(null);
        await this.instructionError(refError(s, itemKey(it), "ref", e));
      }
    }
    const existing =
      elementIds.size === 0 ? new Map<string, StoredElement>() : await lookupElements(this.store, [...elementIds]);
    await this.loadHeldFacts(existing);
    const briefs =
      endpointIds.size === 0 ? new Map<string, NodeBrief>() : await lookupNodeBriefs(this.store, [...endpointIds]);
    await this.prefetchGraphs([...briefs.values()].map((b) => b.graph_id));
    const evBriefs = await this.evidenceTargetBriefs(batch);
    for (const [k, v] of evBriefs) if (!briefs.has(k)) briefs.set(k, v);
    await this.loadAnchorRefs(briefs);
    for (const p of prepared) {
      if (p === null) continue;
      try {
        if ("target" in p) await this.addEvidence(p.s, p.target, existing.get(p.target) ?? null, briefs);
        else await this.link(p.s, p, existing.get(p.id) ?? null, briefs);
      } catch (e) {
        if (!isKanopaiError(e)) throw e;
        await this.instructionError(refError(p.s, itemKey(p.s.item), "item", e));
      }
    }
  }

  private endpoint(
    s: Staged,
    end: "source" | "target",
    ref: Ref,
    id: string,
    briefs: ReadonlyMap<string, NodeBrief>,
    key: string,
  ):
    | {
        ok: true;
        graph_id: string;
        ontology: string;
        type: string;
        status: Status | null;
        anchor_type: string | null;
        anchor: string | null;
      }
    | { ok: false; error: ValidationError | null } {
    if (!isNodeId(id))
      return {
        ok: false,
        error: err(
          s,
          key,
          "endpoint_is_link",
          end,
          `the ${end} designates a link`,
          "A link joins two nodes; contradict a link with add_evidence.",
        ),
      };
    const staged = this.stagedNode(id);
    if (staged) {
      return {
        ok: true,
        graph_id: this.G,
        ontology: this.o.name,
        type: staged.type,
        status: staged.status,
        anchor_type:
          this.o.node_types[staged.type]?.anchor === "self" ? staged.type : (this.stagedUnresolved.get(id) ?? null),
        anchor: staged.anchor,
      };
    }
    const b = briefs.get(id);
    if (b && !b.retired && !this.retiredBySubmission(id, b.graph_id, b.origin_principal)) {
      return {
        ok: true,
        graph_id: b.graph_id,
        ontology: b.ontology,
        type: b.type,
        status: b.status,
        anchor_type: unresolvedAnchorType(b.type, b.natural_key) ?? b.anchor_type,
        // Known under an anchor-scoped replace only (loadAnchorRefs); the scope decision is all it serves.
        anchor: this.anchorRefs.get(id) ?? null,
      };
    }
    if ("anchor" in ref) {
      const parsed = parseAnchorId(ref.anchor);
      if (parsed) {
        this.c.unknownAnchors.add(ref.anchor);
        return {
          ok: true,
          graph_id: ANCHORS_GRAPH_ID,
          ontology: "anchors",
          type: parsed.type,
          status: null,
          anchor_type: parsed.type,
          anchor: null,
        };
      }
    }
    const retired = b !== undefined;
    return {
      ok: false,
      error: err(
        s,
        key,
        "unknown_endpoint",
        end,
        retired
          ? `the ${end} ${canonicalJson(ref)} is retired${b?.retired ? "" : " by this submission"}`
          : `the ${end} ${canonicalJson(ref)} does not exist`,
        "Every endpoint must be submitted in the same submission or exist active (find_elements, search_existing).",
      ),
    };
  }

  private async link(
    s: Staged,
    p: { id: string; cls: RelationClass; key: string; src: string; tgt: string },
    ex: StoredElement | null,
    briefs: ReadonlyMap<string, NodeBrief>,
  ): Promise<void> {
    const it = s.item as UpsertLinkItem;
    const ltd = this.o.link_types[it.type];
    if (!ltd) return;
    const src = this.endpoint(s, "source", it.source, p.src, briefs, p.key);
    const tgt = this.endpoint(s, "target", it.target, p.tgt, briefs, p.key);
    let failed = false;
    for (const e of [src, tgt]) {
      if (!e.ok) {
        failed = true;
        if (e.error) await this.instructionError(e.error);
      }
    }
    if (!src.ok || !tgt.ok || failed) return;
    for (const [end, e] of [
      ["source", src],
      ["target", tgt],
    ] as const) {
      const ce = checkEndpoint(
        this.o,
        it.type,
        end,
        { graph_id: e.graph_id, ontology: e.ontology, type: e.type, anchor_type: e.anchor_type },
        this.G,
      );
      if (ce) {
        failed = true;
        await this.instructionError({ ...ce, seq: s.seq, index: s.index, key: p.key });
      }
    }
    const exp = ex?.props ?? null;
    if (ex && (ex.source_id !== p.src || ex.target_id !== p.tgt)) {
      failed = true;
      await this.instructionError(
        err(
          s,
          p.key,
          "link_endpoints_changed",
          "key",
          `link ${p.key} exists with other endpoints`,
          "Use another key, or remove the old link.",
        ),
      );
    }
    if (failed) return;

    const shape = endpointShape(this.o, it.type, src.type, tgt.type);
    if (!shape.typical) this.atypical(it.type, shape.shape, p.key);

    const active = exp !== null && exp.retired !== true;
    const held = new Set<string>(Array.isArray(exp?.evidence_ids) ? (exp?.evidence_ids as string[]) : []);
    const principal = this.itemPrincipal(it);
    const resolved = await this.resolveEvidence(s, p.id, "link", it.evidence, held, principal, briefs);
    // A link is under the replace scope by its source in this graph, else by its target in this graph (5.1).
    const scopeAnchor = src.graph_id === this.G ? src.anchor : tgt.graph_id === this.G ? tgt.anchor : null;
    const superseded = this.supersededOf(exp, this.underReplace(scopeAnchor), principal.id, resolved);
    const ev = this.summarize(exp, resolved, p.id, superseded);
    const attrs = it.attributes ?? {};
    const ch = contentHash(it, { source_id: p.src, target_id: p.tgt });
    const fh = formHash(this.o, "link", it.type, attrs, null);
    const crossSrc = src.graph_id !== this.G ? src.graph_id : null;
    const crossTgt = tgt.graph_id !== this.G ? tgt.graph_id : null;
    const partial =
      (crossSrc !== null && this.coverageOf(crossSrc) === "partial") ||
      (crossTgt !== null && this.coverageOf(crossTgt) === "partial");
    const keepCauses = active && exp?.link_state === "intact";
    const cause: LinkStateCause = exp ? "reaffirmed" : "created";
    const freshHumanContrary = ev.fresh.some((r) => r.fact.family === "human" && r.fact.polarity === "contradicts");
    const overruled = p.cls === "contradicts" ? bool(exp?.overruled) || freshHumanContrary : null;

    const input: StateInput = {
      kind: "link",
      support_family: ev.support_family,
      contrary_evidence: ev.contrary_evidence,
      contradicted_by_link: false,
      declared_gap: it.gap !== undefined,
      gap_reason: it.gap?.reason ?? null,
      link_state: "intact",
      fragile: false,
      partial_floor: partial,
      was_confirmed: exp ? bool(exp.was_confirmed) : false,
      arbitration: ev.arbitration,
    };
    const state = deriveState(input);
    if (ev.fresh.some(arbitrationEvidence)) this.dep(p.id, "link", "evidence");

    const props = clean({
      id: p.id,
      graph_id: this.G,
      natural_key: p.key,
      link_type: it.type,
      ontology: this.o.name,
      ontology_version: this.o.version,
      // labelOf has no submission graph; with the key computed here, a link's label is its natural key (2.2).
      label: labelOf(this.o, { ...it, key: p.key }),
      ...this.stateProps(input, state),
      declared_gap: it.gap !== undefined,
      gap_reason: it.gap?.reason,
      gap_detail: it.gap?.detail,
      link_state: "intact",
      source_state: "intact",
      target_state: "intact",
      source_state_cause: keepCauses ? exp?.source_state_cause : cause,
      target_state_cause: keepCauses ? exp?.target_state_cause : cause,
      cross_graph_source: crossSrc,
      cross_graph_target: crossTgt,
      overruled,
      evidence_ids: mergeIds(
        held,
        resolved.map((r) => r.id),
      ),
      ...this.originProps(it, exp),
      updated_in_submission: this.sid,
      updated_by: this.p.id,
      updated_at: AT,
      retired: false,
      ...attrs,
      _content_hash: ch,
      _form_hash: fh,
    });

    let action: Action;
    if (!exp) action = "created";
    else if (!active) action = "revived";
    else if (exp._content_hash !== ch) action = "updated";
    else if (
      ev.fresh.some((r) => !r.shared) ||
      derivedChanged(exp, props) ||
      exp.link_state !== "intact" ||
      exp.cross_graph_source !== props.cross_graph_source ||
      exp.cross_graph_target !== props.cross_graph_target ||
      (exp.overruled ?? null) !== (props.overruled ?? null) ||
      (ev.fresh.length > 0 && !this.underReplace(scopeAnchor))
    )
      action = "updated";
    else action = this.underReplace(scopeAnchor) ? "reaffirmed" : "unchanged";

    // Endpoints whose derived state depends on this link (one hop).
    const ownEnds = [
      [p.src, src.graph_id],
      [p.tgt, tgt.graph_id],
    ] as const;
    if (partial) {
      for (const [n, g] of ownEnds) {
        if (g !== this.G) continue;
        this.addTo(this.partialLinksByNode, n, p.id);
        this.dep(n, "node", "fragile");
      }
    }
    if (active && (exp?.link_state !== "intact" || bool(exp?.partial_floor))) {
      for (const [n, g] of ownEnds) if (g === this.G) this.dep(n, "node", "fragile");
    }
    if (p.cls === "contradicts") {
      for (const [n] of ownEnds) {
        this.addTo(this.contradictsExcluded, n, p.id);
        if (!overruled) this.addTo(this.contradictsStaged, n, p.id);
        this.dep(n, "node", "contradicts");
      }
      if (!overruled && (action === "created" || action === "revived" || bool(exp?.overruled)))
        this.c.contradictionIds.add(p.id);
    }

    if (action === "updated" && this.overwritesOther(exp, ch, principal.id)) this.c.removesOtherContributors++;
    const from: PlanFrom | null =
      active && exp ? { status: exp.status as Status, confidence: exp.confidence as Confidence } : null;
    this.c.action("link", it.type, p.cls, scopeAnchor, action);
    this.completeness.observeLink(p.id, it, { source_id: p.src, target_id: p.tgt, target_status: tgt.status });
    if (action === "unchanged" || action === "reaffirmed") return;
    // A staged target that a realisation can lift is settled in pass 3 anyway (pass 1).
    if (p.cls === "implements" && !this.stagedIds.has(p.tgt)) {
      const before = active && exp ? exp : null;
      if (
        linkRealizes(before?.status as Status) !== linkRealizes(state.status) ||
        verifiesRealization(before) !== verifiesRealization(state)
      )
        this.dep(p.tgt, "node", "realized");
    }

    const line: LinkPlanLine = { id: p.id, source_id: p.src, target_id: p.tgt, props, action, from };
    if (superseded.length > 0) line.superseded = superseded;
    this.linkClassesWritten.add(p.cls);
    await this.plan.get(PLAN_FILES.links(p.cls)).write(line);
    await this.stagedTransition(p.id, p.key, from, state.status, state.confidence, it.gap?.reason ?? null);
    if (action === "revived") await this.event(p.id, "link", "revived", { reason: "upsert" });
    if (action === "updated" && exp) {
      if (exp.link_state !== "intact") {
        await this.event(p.id, "link", "link_state_changed", {
          from_link_state: exp.link_state,
          to_link_state: "intact",
          reason: "reaffirmed",
        });
      }
      await this.updateEvents(p.id, "link", it.type, exp, props, ev.fresh);
    }
  }

  private async addEvidence(
    s: Staged,
    target: string,
    ex: StoredElement | null,
    briefs: ReadonlyMap<string, NodeBrief>,
  ): Promise<void> {
    const it = s.item;
    if (it.op !== "add_evidence") return;
    if (this.stagedIds.has(target)) {
      await this.instructionError(
        err(
          s,
          null,
          "add_evidence_on_staged",
          "ref",
          "the element is upserted by this submission",
          "Put the evidence in the upsert item.",
        ),
      );
      return;
    }
    const exp = ex?.props ?? null;
    if (
      !ex ||
      !exp ||
      exp.retired === true ||
      this.retiredBySubmission(target, String(exp.graph_id), exp.origin_principal, str(exp.anchor_ref))
    ) {
      await this.instructionError(
        err(
          s,
          null,
          "not_found",
          "ref",
          `element ${canonicalJson(it.ref)} does not exist or is not active`,
          "find_elements lists what exists.",
        ),
      );
      return;
    }
    if (exp.graph_id !== this.G) {
      await this.instructionError(
        err(
          s,
          null,
          "foreign_element",
          "ref",
          `element ${canonicalJson(it.ref)} belongs to graph ${String(exp.graph_id)}`,
          "Submit evidence to the element's own graph.",
        ),
      );
      return;
    }
    const held = new Set<string>(Array.isArray(exp.evidence_ids) ? (exp.evidence_ids as string[]) : []);
    const principal = { allowed: (f: EvidenceFamily) => familyAllowed(this.p, f), id: this.p.id, team: this.p.team };
    const resolved = await this.resolveEvidence(s, target, ex.kind, it.evidence, held, principal, briefs);
    const fresh = resolved.filter((r) => r.fresh);
    if (fresh.length === 0) return;
    this.noteVerdict(target, exp, it.evidence, fresh);
    for (const r of fresh) {
      if (r.fact.polarity === "contradicts") this.c.contradictionIds.add(target);
      if (r.overrules.length > 0 && r.fact.family === "human") {
        for (const o of r.overrules) this.overruleRequests.set(o, { by: r.id, holder: target });
      }
    }
    this.dep(
      target,
      ex.kind,
      "evidence",
      fresh.map((r) => r.id),
    );
    if (
      ex.kind === "link" &&
      ex.class === "contradicts" &&
      fresh.some((r) => r.fact.family === "human" && r.fact.polarity === "contradicts")
    ) {
      for (const n of [ex.source_id, ex.target_id]) {
        if (!n) continue;
        this.addTo(this.contradictsExcluded, n, target);
        this.dep(n, "node", "contradicts");
      }
    }
    await this.event(target, ex.kind, "evidence_added", { reason: "add_evidence" });
  }

  /**
   * Decision 24.1 (TRIAGE-MAPS-BRIEF decision 3): the newest verdict carried by the fresh evidence of an add_evidence
   * is recorded on the element; without one, a fresh supporting evidence clears the verdict the element holds.
   * Validation lets a verdict through only on an inference evidence of a tool principal.
   */
  private noteVerdict(
    target: string,
    exp: Record<string, unknown>,
    inputs: readonly EvidenceInput[],
    fresh: readonly ResolvedEvidence[],
  ): void {
    const freshIds = new Set(fresh.map((r) => r.id));
    let change: VerdictChange | undefined;
    for (const spec of inputs) {
      if ("ref" in spec || spec.verdict === undefined) continue;
      if (freshIds.has(evidenceId({ holderId: target, spec })))
        change = { verdict: spec.verdict, note: spec.verdict_note ?? null, by: this.p.id };
    }
    if (change === undefined && exp.agent_verdict && fresh.some((r) => r.fact.polarity === "supports")) change = null;
    if (change !== undefined) this.verdicts.set(target, change);
  }

  private atypical(linkType: string, shape: string, key: string): void {
    this.c.atypicalShape(linkType, shape);
    let byShape = this.atypicalReport.get(linkType);
    if (!byShape) {
      byShape = new Map();
      this.atypicalReport.set(linkType, byShape);
    }
    const row = byShape.get(shape) ?? { count: 0, sample: [] };
    row.count++;
    if (row.sample.length < 5) row.sample.push(key);
    byShape.set(shape, row);
  }

  private async writeAtypicalReport(): Promise<void> {
    const rows: AtypicalEndpoint[] = [];
    for (const [link_type, byShape] of this.atypicalReport)
      for (const [shape, r] of byShape)
        rows.push({ link_type, shape, count: r.count, sample_keys: [...r.sample].sort() });
    rows.sort((a, b) => b.count - a.count || (a.link_type + a.shape < b.link_type + b.shape ? -1 : 1));
    for (const r of rows) await this.report.get(REPORT_FILES.atypical).write(r);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Pass 3: retirements, links of other graphs, evidence re-resolution, dependents, anchors, completeness

  private async pass3(): Promise<void> {
    await this.retireScope();
    await this.retireExplicit();
    await this.cascadeOwnLinks();
    await this.foreignLinks();
    await this.reresolve();
    await this.settleOverrules();
    await this.dependents();
    await this.unknownAnchors();
  }

  private async retireScope(): Promise<void> {
    if (this.isNew || this.replace === null) return;
    let batch: { id: string; kind: "node" | "link"; natural_key: string; type: string; origin_principal: string }[] =
      [];
    for await (const row of streamScopeIds(this.store, this.G, this.replace, this.graphScope)) {
      if (this.stagedIds.has(row.id)) continue;
      if (this.isContribution(row.origin_principal)) {
        this.kept.add(row.id);
        this.c.keptContributions++;
        continue;
      }
      batch.push(row);
      if (batch.length >= this.env.lookupBatch) {
        await this.retireBatch(
          batch.map((r) => r.id),
          "replace_scope",
        );
        batch = [];
      }
    }
    if (batch.length > 0)
      await this.retireBatch(
        batch.map((r) => r.id),
        "replace_scope",
      );
  }

  private async retireExplicit(): Promise<void> {
    if (this.removeItems.length === 0) return;
    const todo = new Set<string>();
    const existing = await lookupElements(
      this.store,
      this.removeItems.map((r) => r.id),
    );
    for (const { s, id } of this.removeItems) {
      const ex = existing.get(id);
      if (this.stagedIds.has(id)) {
        await this.instructionError(
          err(
            s,
            null,
            "remove_conflicts_with_upsert",
            "ref",
            "the element is both upserted and removed",
            "Either upsert it or remove it.",
          ),
        );
      } else if (!ex || ex.props.retired === true || ex.props.graph_id !== this.G) {
        await this.instructionError(
          err(
            s,
            null,
            "not_found",
            "ref",
            `element ${id} does not exist, is not active, or is not in graph ${this.G}`,
            "find_elements lists what exists.",
          ),
        );
      } else if (!this.retiredNodes.has(id) && !this.retiredLinks.has(id)) {
        if (await this.mayRetire(s, ex)) todo.add(id);
      }
    }
    const ids = [...todo];
    for (let i = 0; i < ids.length; i += this.env.lookupBatch)
      await this.retireBatch(ids.slice(i, i + this.env.lookupBatch), "removed");
  }

  /**
   * Retiring an element is writing it (6.2): its anchor (anchor_ref, or the key of an anchor node) must match a
   * write.anchors glob, and a type with writers needs that role. The links that follow a retired endpoint are a
   * consequence and are not checked again.
   */
  private async mayRetire(s: Staged | null, ex: StoredElement): Promise<boolean> {
    const props = ex.props;
    const type = String(ex.kind === "node" ? props.type : props.link_type);
    const key = String(props.natural_key ?? "");
    const def = ex.kind === "node" ? this.o.node_types[type] : this.o.link_types[type];
    let ok = true;
    const writers = def?.writers ?? [];
    if (writers.length > 0 && !writers.some((w) => this.p.roles.includes(w.slice(5) as Role))) {
      ok = false;
      await this.instructionError(
        err(
          s,
          key,
          "forbidden_type",
          s ? "ref" : "header.replace_scope",
          `only principals with ${writers.join(" or ")} may retire ${type} ${key}`,
          "whoami shows your roles; ask a steward.",
        ),
      );
    }
    if (ex.kind === "node" && !this.meta.exempt_rights) {
      const anchor = str(props.anchor_ref) ?? (this.o.node_types[type]?.anchor === "self" ? key : null);
      if (anchor !== null && !canWriteGraph(this.p, { id: this.G, scope: this.graphScope }, [anchor])) {
        ok = false;
        await this.instructionError(
          err(
            s,
            key,
            "forbidden_anchor",
            s ? "ref" : "header.replace_scope",
            `principal ${this.p.id} may not write under ${anchor}, so it may not retire ${key}`,
            "whoami shows your write.anchors; ask the owner of the anchor.",
          ),
        );
      }
    }
    return ok;
  }

  /**
   * Links of this graph touching a node it retires go with it: a link never outlives its endpoint silently. Under a
   * full replace every link that is not re-submitted is retired already, except the contributions it keeps.
   */
  private async cascadeOwnLinks(): Promise<void> {
    if ((this.fullReplace && !this.keepContributions) || this.retiredNodes.size === 0) return;
    const nodes = [...this.retiredNodes];
    const cascade = new Set<string>();
    for (const cls of RELATION_CLASSES) {
      for (const id of await ownLinksTouching(this.store, this.G, cls, nodes)) {
        // A staged link with a retired endpoint was reported in pass 2 (unknown_endpoint).
        if (!this.retiredLinks.has(id) && !this.stagedIds.has(id)) cascade.add(id);
      }
    }
    const ids = [...cascade];
    for (let i = 0; i < ids.length; i += this.env.lookupBatch)
      await this.retireBatch(ids.slice(i, i + this.env.lookupBatch), "endpoint_removed");
  }

  private async retireBatch(ids: readonly string[], reason: RetiredCause): Promise<void> {
    const found = await lookupElements(this.store, ids);
    for (const id of ids) {
      const ex = found.get(id);
      if (!ex || ex.props.retired === true) continue;
      if (reason === "replace_scope" && !(await this.mayRetire(null, ex))) continue;
      if (this.kept.delete(id)) this.c.keptContributions--;
      const props = ex.props;
      const type = String(isNodeId(id) ? props.type : props.link_type);
      const line: RetirePlanLine = {
        id,
        kind: ex.kind,
        class: ex.kind === "link" ? (ex.class ?? classOfLinkId(id)) : null,
        cause: reason,
      };
      await this.plan.get(PLAN_FILES.retire).write(line);
      const row: RetiredRow = {
        element_id: id,
        kind: ex.kind,
        natural_key: String(props.natural_key ?? ""),
        type,
        origin_principal: String(props.origin_principal ?? ""),
      };
      await this.report.get(REPORT_FILES.retired).write(row);
      const status = props.status as Status | undefined;
      if (status) this.c.retiredByStatus[status] = (this.c.retiredByStatus[status] ?? 0) + 1;
      if (row.origin_principal !== this.p.id) this.c.removesOtherContributors++;
      const anchor =
        ex.kind === "node"
          ? (str(props.anchor_ref) ?? (this.o.node_types[type]?.anchor === "self" ? String(props.natural_key) : null))
          : null;
      this.c.action(ex.kind, type, ex.kind === "link" ? line.class : null, anchor, "retired");
      await this.event(id, ex.kind, "retired", { reason, from_status: status });
      this.completeness.observeRetired(id);
      if (ex.kind === "node") {
        this.retiredNodes.add(id);
        if (isRealizer(storedPower(props))) this.realizerFlips.add(id);
        continue;
      }
      this.retiredLinks.add(id);
      if (line.class === "implements" && linkRealizes(props.status as Status) && ex.target_id)
        this.dep(ex.target_id, "node", "realized");
      // A retired link of this graph changes the derived state of its endpoints in this graph.
      const flagged = props.link_state !== "intact" || bool(props.partial_floor);
      if (flagged) this.retiredFlaggedLinks.add(id);
      const ends: [string | null, boolean][] = [
        [ex.source_id, (props.cross_graph_source ?? null) === null],
        [ex.target_id, (props.cross_graph_target ?? null) === null],
      ];
      for (const [n, own] of ends) {
        if (!n) continue;
        if (flagged && own) this.dep(n, "node", "fragile");
        if (line.class === "contradicts" && !bool(props.overruled)) {
          this.addTo(this.contradictsExcluded, n, id);
          this.dep(n, "node", "contradicts");
        }
      }
    }
  }

  /**
   * Section 4.7: links of other graphs touching a retired, form-changed or revived node of this graph. They are
   * streamed once and classified in batches of lookupBatch, with only the endpoint facts the rule needs (5.4).
   */
  private async foreignLinks(): Promise<void> {
    if (this.foreignCount === 0) return;
    let batch: ForeignLinkLike[] = [];
    for await (const l of streamForeignLinks(this.store, this.G)) {
      const ends =
        l.end_in_graph === "both"
          ? [l.source_id, l.target_id]
          : [l.end_in_graph === "source" ? l.source_id : l.target_id];
      const partialChange = this.coverageChanged && this.partialFor(l) !== bool(l.props.partial_floor);
      if (!this.touches(ends, partialChange)) {
        this.c.linkStatesElsewhere.examined++;
        this.c.linkStatesElsewhere[(l.props.link_state as LinkState) ?? "intact"]++;
        continue;
      }
      batch.push(l);
      if (batch.length >= this.env.lookupBatch) {
        await this.foreignBatch(batch);
        batch = [];
      }
    }
    await this.foreignBatch(batch);
  }

  private async foreignBatch(affected: readonly ForeignLinkLike[]): Promise<void> {
    if (affected.length === 0) return;
    await this.prefetchGraphs(
      affected
        .flatMap((l) => [
          l.graph_id,
          String(l.props.cross_graph_source ?? ""),
          String(l.props.cross_graph_target ?? ""),
        ])
        .filter(Boolean),
    );
    // Only endpoints of this graph that the submission changes are read: their key, and for retired ones the
    // attributes of their fallback keys.
    const endpointIds = new Set<string>();
    for (const l of affected) {
      const ends =
        l.end_in_graph === "both"
          ? [l.source_id, l.target_id]
          : [l.end_in_graph === "source" ? l.source_id : l.target_id];
      for (const e of ends) if (this.touches([e], false)) endpointIds.add(e);
    }
    const endpoints = await endpointFacts(
      this.store,
      [...endpointIds],
      this.fallbackAttributes(),
      this.env.lookupBatch,
    );
    for (const l of affected) await this.classifyForeign(l, endpoints);
  }

  private fallbackAttributes(): string[] {
    const names = new Set<string>();
    for (const t of Object.values(this.o.node_types))
      for (const key of t.fallback_keys) for (const a of key) names.add(a);
    return [...names].sort();
  }

  /** Is this foreign link affected by the submission? */
  private touches(endIds: readonly string[], partialChange: boolean): boolean {
    if (partialChange) return true;
    return endIds.some(
      (e) => this.retiredNodes.has(e) || this.formChanged.has(e) || this.revived.has(e) || this.codeChanged.has(e),
    );
  }

  private partialFor(l: { graph_id: string; props: Record<string, unknown> }): boolean {
    const ends = [str(l.props.cross_graph_source), str(l.props.cross_graph_target)].filter(
      (g): g is string => g !== null,
    );
    return ends.some((g) => g !== l.graph_id && this.coverageOf(g) === "partial");
  }

  private async classifyForeign(l: ForeignLinkLike, endpoints: ReadonlyMap<string, EndpointFacts>): Promise<void> {
    const props = l.props;
    const set: Record<string, unknown> = {};
    const ends: ("source" | "target")[] = l.end_in_graph === "both" ? ["source", "target"] : [l.end_in_graph];
    const states: Record<"source" | "target", LinkState> = {
      source: (props.source_state as LinkState) ?? "intact",
      target: (props.target_state as LinkState) ?? "intact",
    };
    const impacts: Impact[] = [];
    for (const end of ends) {
      const e = end === "source" ? l.source_id : l.target_id;
      const retired = this.retiredNodes.has(e);
      const formChanged = this.formChanged.has(e);
      const revived = this.revived.has(e);
      const codeChanged = this.codeChanged.has(e);
      if (!retired && !formChanged && !revived && !codeChanged) continue;
      // A changed body never overrides an end already derived or orphaned: its stronger cause and its since stay.
      if (!retired && !formChanged && !revived && states[end] !== "intact") continue;
      let derivation: "declared" | "fallback" | null = null;
      let derivedTo: string | null = null;
      if (retired) {
        const declared = this.declared.get(e);
        if (declared) {
          derivation = "declared";
          derivedTo = declared;
        } else {
          const ep = endpoints.get(e);
          if (ep && this.o.node_types[ep.type]) {
            for (const h of fallbackKeyHashes(this.o, ep.type, ep.attributes)) {
              if (h === "") continue;
              const hit = this.createdFallback.get(h);
              if (hit && hit !== AMBIGUOUS) {
                derivation = "fallback";
                derivedTo = hit;
                break;
              }
            }
          }
        }
      }
      const after = endpointStateAfter({
        retired,
        revived,
        form_changed: formChanged || (revived && this.revived.get(e) === true),
        code_changed: codeChanged,
        derivation,
      });
      const before = states[end];
      states[end] = after.state;
      set[`${end}_state`] = after.state;
      set[`${end}_state_cause`] = after.cause;
      set[`${end}_derived_to`] = derivedTo;
      if (before !== after.state) {
        impacts.push({
          link_id: l.id,
          link_graph_id: l.graph_id,
          link_type: l.link_type,
          class: l.class,
          endpoint: end,
          from_state: before,
          to_state: after.state,
          cause: after.cause,
          endpoint_id: e,
          endpoint_key: endpoints.get(e)?.natural_key ?? "",
          derived_to: derivedTo,
          dependent_ids: [],
        });
      }
    }
    const oldState = (props.link_state as LinkState) ?? "intact";
    const linkState = worstLinkState(states.source, states.target);
    const partial = this.coverageChanged ? this.partialFor(l) : bool(props.partial_floor);
    set.link_state = linkState;
    set.partial_floor = partial;
    this.c.linkStatesElsewhere.examined++;
    this.c.linkStatesElsewhere[linkState]++;
    const changed = linkState !== oldState || partial !== bool(props.partial_floor) || impacts.length > 0;
    if (!changed) return;
    if (linkState !== oldState) {
      // The reading since which the link is not intact: the submission and the replaced graph's version after it.
      set.link_state_since = linkState === "intact" ? null : this.sid;
      set.link_state_since_version = linkState === "intact" ? null : this.versionBefore + 1;
    }
    const codeChangedOnly = impacts.length > 0 && impacts.every((imp) => imp.cause === "code_changed");

    const own: string[] = [];
    const sourceGraph = str(props.cross_graph_source) ?? l.graph_id;
    const targetGraph = str(props.cross_graph_target) ?? l.graph_id;
    if (sourceGraph === l.graph_id) own.push(l.source_id);
    if (targetGraph === l.graph_id) own.push(l.target_id);
    for (const n of own) {
      this.addTo(this.overrideLinksByNode, n, l.id);
      this.dep(n, "node", "fragile");
    }
    this.linkOverride.set(l.id, { set, link_state: linkState, partial_floor: partial });
    this.dep(l.id, "link", "link_state");
    this.impacted.add(l.graph_id);
    if (linkState !== oldState && (linkState === "derived" || linkState === "orphaned")) {
      // A body that changed under a link is "to review", not a break: it does not make the re-read reviewed.
      if (codeChangedOnly) this.c.toReview(l.graph_id, this.ownerOf(l.graph_id));
      else this.c.breaks(l.graph_id, this.ownerOf(l.graph_id), linkState);
    }
    for (const imp of impacts) {
      imp.dependent_ids = [...own].sort();
      if (imp.cause !== "code_changed") this.c.impactSample.add(imp);
      await this.report.get(REPORT_FILES.impacts).write(imp);
    }
    if (linkState !== oldState) {
      const derivedTo = (set.source_derived_to ?? set.target_derived_to ?? null) as string | null;
      await this.event(
        l.id,
        "link",
        "link_state_changed",
        {
          from_link_state: oldState,
          to_link_state: linkState,
          derived_to: derivedTo,
          reason: impacts[0]?.cause ?? "coverage_changed",
        },
        undefined,
        l.graph_id,
      );
    }
  }

  /** Section 4.2: evidence targeting retired nodes stops resolving; evidence targeting created or revived ones resolves. */
  private async reresolve(): Promise<void> {
    const down = [...this.retiredNodes];
    for (let i = 0; i < down.length; i += this.env.lookupBatch) {
      const rows = await findEvidenceTargeting(this.store, down.slice(i, i + this.env.lookupBatch));
      for (const r of rows) {
        if (r.resolution !== "resolved") continue;
        const family = effectiveFamily({
          declared: r.declared_family,
          allowed: true,
          resolvable: true,
          resolution: "unresolved",
        });
        await this.reresolved(
          r.evidence_id,
          r.holder_id,
          r.holder_graph_id,
          family,
          "unresolved",
          r.family,
          "target_retired",
        );
      }
    }
    // Upgrades: created and revived nodes, streamed from the plan.
    let batch: { id: string; type: string }[] = [];
    const flush = async () => {
      if (batch.length === 0) return;
      const types = new Map(batch.map((b) => [b.id, b.type]));
      batch = [];
      const rows = (await findEvidenceTargeting(this.store, [...types.keys()])).filter(
        (r) =>
          r.resolution !== "resolved" &&
          this.catalog.typeResolves(this.o.name, types.get(r.target_element_id) ?? "", r.declared_family),
      );
      const details = await evidenceDetails(
        this.store,
        rows.map((r) => r.evidence_id),
      );
      for (const r of rows) {
        const principalId = details.get(r.evidence_id)?.principal ?? null;
        const principal = principalId ? this.env.principalOf(principalId) : undefined;
        const allowed = principal ? familyAllowed(principal, r.declared_family) : false;
        const family = effectiveFamily({
          declared: r.declared_family,
          allowed,
          resolvable: true,
          resolution: "resolved",
        });
        await this.reresolved(
          r.evidence_id,
          r.holder_id,
          r.holder_graph_id,
          family,
          "resolved",
          r.family,
          "target_created",
        );
      }
    };
    for await (const line of readNdjson<NodePlanLine>(this.dir.planFile(PLAN_FILES.nodes))) {
      if (line.action !== "created" && line.action !== "revived") continue;
      if (line.props.gap_reason === NO_SOURCE) continue;
      batch.push({ id: line.id, type: String(line.props.type) });
      if (batch.length >= this.env.lookupBatch) await flush();
    }
    await flush();
  }

  private async reresolved(
    evidenceIdValue: string,
    holder: string,
    holderGraph: string,
    family: EvidenceFamily,
    resolution: "resolved" | "unresolved",
    oldFamily: EvidenceFamily,
    reason: string,
  ): Promise<void> {
    await this.plan.get(PLAN_FILES.evidenceUpdates).write({ id: evidenceIdValue, family, resolution });
    this.c.evidenceReresolved++;
    this.evidenceOverride.set(evidenceIdValue, { family });
    const kind = isNodeId(holder) ? "node" : "link";
    this.dep(holder, kind, "evidence");
    await this.event(
      holder,
      kind,
      "evidence_reresolved",
      { reason, before_json: canonicalJson({ family: oldFamily }), after_json: canonicalJson({ family, resolution }) },
      evidenceIdValue,
      holderGraph,
    );
    if (holderGraph !== this.G) {
      await this.prefetchGraphs([holderGraph]);
      this.impacted.add(holderGraph);
      if (resolution === "unresolved") this.c.breaks(holderGraph, this.ownerOf(holderGraph), "evidence_unresolved");
    }
  }

  /**
   * Section 4.6: overrules are honoured for inline evidence (one holder); shared evidence cannot be overruled. An
   * arbitration settles claims of the submission's own graph only, and overruling what another principal deposited
   * goes to the graph owner (VISION 5.2: it contradicts an existing claim), counted in removes_other_contributors.
   */
  private async settleOverrules(): Promise<void> {
    if (this.overruleRequests.size === 0) return;
    const ids = [...this.overruleRequests.keys()];
    const by = new Set([...this.overruleRequests.values()].map((r) => r.by));
    const details = await evidenceDetails(this.store, ids);
    const fresh = new Map<
      string,
      { family: EvidenceFamily; resolution: string; holder: string | null; graph: string | null }
    >();
    const principalOf = new Map<string, string>();
    for await (const line of readNdjson<{ id: string; props: Record<string, unknown> }>(
      this.dir.planFile(PLAN_FILES.evidence),
    )) {
      if (by.has(line.id)) principalOf.set(line.id, String(line.props.principal ?? this.p.id));
      if (this.overruleRequests.has(line.id))
        fresh.set(line.id, {
          family: line.props.family as EvidenceFamily,
          resolution: String(line.props.resolution),
          holder: str(line.props.holder_id),
          graph: str(line.props.graph_id),
        });
    }
    for (const [id, req] of this.overruleRequests) {
      const d = details.get(id);
      const f = fresh.get(id);
      const holder = d?.holder_id ?? f?.holder ?? null;
      if (!holder) {
        await this.instructionWarning({
          seq: null,
          index: null,
          key: null,
          code: "ignored",
          path: "evidence.overrules",
          message: `overrules ${id} ignored: ${d || f ? "shared evidence cannot be overruled" : "unknown evidence id"}`,
          hint: "Overrule inline evidence of an element (get_evidence lists ids).",
        });
        continue;
      }
      // Inline evidence is written by a submission to its holder's graph, so its graph_id is the holder's (4.1).
      const holderGraph = d?.graph_id ?? f?.graph ?? this.G;
      if (holderGraph !== this.G) {
        await this.instructionError(
          err(
            null,
            null,
            "overrule_foreign_evidence",
            "evidence.overrules",
            `evidence ${id} is held by an element of graph ${holderGraph}, not ${this.G}`,
            "An arbitration is submitted to the graph of the claim it settles.",
          ),
        );
        continue;
      }
      if (d && !d.overruled_by && d.principal !== (principalOf.get(req.by) ?? this.p.id))
        this.c.removesOtherContributors++;
      const family = (d?.family ?? f?.family ?? "inference") as EvidenceFamily;
      const resolution = (d?.resolution ?? f?.resolution ?? "not_applicable") as
        | "resolved"
        | "unresolved"
        | "not_applicable";
      await this.plan.get(PLAN_FILES.evidenceUpdates).write({ id, family, resolution, overruled_by: req.by });
      this.evidenceOverride.set(id, { ...this.evidenceOverride.get(id), overruled: true });
      const kind = isNodeId(holder) ? "node" : "link";
      this.dep(holder, kind, "evidence");
      await this.event(
        holder,
        kind,
        "evidence_reresolved",
        {
          reason: "overruled",
          before_json: canonicalJson({ overruled_by: null }),
          after_json: canonicalJson({ overruled_by: req.by }),
        },
        `overruled:${id}`,
      );
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Dependents (one hop): recompute the derived state of every element whose facts changed

  private async readPlanRows(ids: ReadonlySet<string>): Promise<Map<string, NodePlanLine | LinkPlanLine>> {
    const out = new Map<string, NodePlanLine | LinkPlanLine>();
    if (ids.size === 0) return out;
    for await (const line of readNdjson<NodePlanLine>(this.dir.planFile(PLAN_FILES.nodes)))
      if (ids.has(line.id)) out.set(line.id, line);
    for (const cls of this.linkClassesWritten) {
      for await (const line of readNdjson<LinkPlanLine>(this.dir.planFile(PLAN_FILES.links(cls))))
        if (ids.has(line.id)) out.set(line.id, line);
    }
    return out;
  }

  private async newInlineFacts(holders: ReadonlySet<string>): Promise<Map<string, EvidenceFact>> {
    const out = new Map<string, EvidenceFact>();
    if (holders.size === 0) return out;
    for await (const line of readNdjson<{ id: string; props: Record<string, unknown> }>(
      this.dir.planFile(PLAN_FILES.evidence),
    )) {
      const h = str(line.props.holder_id);
      if (h && holders.has(h))
        out.set(line.id, {
          family: line.props.family as EvidenceFamily,
          polarity: line.props.polarity as "supports" | "contradicts",
          overruled: false,
          id: line.id,
          overrules: Array.isArray(line.props.overrules) && line.props.overrules.length > 0,
          principal: str(line.props.principal) ?? "",
          at: str(line.props.created_at) ?? "",
        });
    }
    return out;
  }

  /**
   * Links first, then nodes: the realisation of a node reads the state its implements links and their sources take
   * here (decision 24.1). Nodes a realisation can lift go last, after the realisers they may read; the nodes realised by
   * a realiser whose power changed in this pass get one more round. Each element is computed once.
   */
  private async dependents(): Promise<void> {
    if (this.realizerFlips.size > 0) await this.depRealizedTargets([...this.realizerFlips]);
    if (this.deps.size === 0) return;
    const evidenceHolders = new Set([...this.deps].filter(([, d]) => d.reasons.has("evidence")).map(([id]) => id));
    const inline = await this.newInlineFacts(evidenceHolders);
    const done = new Set<string>();
    const round = async (ids: readonly string[]) => {
      const todo = ids.filter((id) => !done.has(id));
      if (todo.length === 0) return;
      for (const id of todo) done.add(id);
      const planRows = await this.readPlanRows(new Set(todo.filter((id) => this.stagedIds.has(id))));
      for (let i = 0; i < todo.length; i += this.env.lookupBatch)
        await this.dependentBatch(todo.slice(i, i + this.env.lookupBatch), planRows, inline);
    };
    const nodes = () =>
      [...this.deps.keys()]
        .filter((id) => isNodeId(id) && !done.has(id))
        .sort((a, b) => Number(this.realizable.has(a)) - Number(this.realizable.has(b)));
    await round([...this.deps.keys()].filter((id) => !isNodeId(id)));
    await round(nodes());
    if (this.realizerFlipsInPass3.size > 0) {
      await this.depRealizedTargets([...this.realizerFlipsInPass3]);
      await round(nodes());
    }
    await this.applyCorrections();
  }

  /** The nodes that the implements links of these nodes go to are re-derived (their realisation may change). */
  private async depRealizedTargets(ids: readonly string[]): Promise<void> {
    for (const t of await realizedTargets(this.store, ids))
      if (!this.retiredNodes.has(t)) this.dep(t, "node", "realized");
  }

  /**
   * Decision 24.1 (TRIAGE-MAPS-BRIEF decision 1): for each node, the realising element that lifts it, "<graph>::<key>":
   * the source of an active implements link to it that is neither a gap nor refuted, when that source is asserted or
   * confirmed on a tool or code basis. The states this submission gives links and sources count (plan, pass 3); a
   * realiser the node already names is kept while it holds, else the first by name. FRONTEND-ROUND4-BRIEF decision 1b:
   * with it, the best level among those realising links (hypothesis: the realisation is unverified), and the realiser
   * is chosen among the links of that best level.
   */
  private async realizations(
    ids: readonly string[],
    held: ReadonlyMap<string, string | null>,
  ): Promise<Map<string, { by: string; link_level: Confidence }>> {
    const out = new Map<string, { by: string; link_level: Confidence }>();
    if (ids.length === 0) return out;
    const want = new Set(ids);
    const links = new Map<string, { target: string; status: unknown; confidence: unknown; source: string }>();
    for (const r of await realizerLinks(this.store, ids))
      links.set(r.link_id, {
        target: r.target_id,
        status: r.link_status,
        confidence: r.link_confidence,
        source: r.source_id,
      });
    if (this.linkClassesWritten.has("implements")) {
      for await (const line of readNdjson<LinkPlanLine>(this.dir.planFile(PLAN_FILES.links("implements"))))
        if (want.has(line.target_id))
          links.set(line.id, {
            target: line.target_id,
            status: line.props.status,
            confidence: line.props.confidence,
            source: line.source_id,
          });
    }
    const levels = new Map<string, Confidence>();
    for (const [id, l] of links) {
      const now = this.derivedNow.get(id);
      const status = now?.status ?? (l.status as Status);
      if (this.retiredLinks.has(id) || !linkRealizes(status) || l.source === l.target) links.delete(id);
      else levels.set(id, now?.confidence ?? (str(l.confidence) as Confidence | null) ?? "hypothesis");
    }
    const sources = new Set([...links.values()].map((l) => l.source).filter((s) => !this.retiredNodes.has(s)));
    const pending = [...sources].filter((s) => !this.derivedNow.has(s));
    const fromPlan = await this.readPlanRows(new Set(pending.filter((s) => this.stagedIds.has(s))));
    const rest = pending.filter((s) => !fromPlan.has(s));
    const stored = rest.length === 0 ? new Map<string, StoredElement>() : await lookupElements(this.store, rest);
    const names = new Map<string, string>();
    for (const s of sources) {
      const p: Record<string, unknown> | undefined =
        this.derivedNow.get(s) ?? fromPlan.get(s)?.props ?? stored.get(s)?.props;
      if (!p || p.retired === true || !isRealizer(storedPower(p))) continue;
      names.set(s, `${String(p.graph_id)}::${String(p.natural_key)}`);
    }
    const byTarget = new Map<string, { name: string; level: Confidence }[]>();
    for (const [id, l] of links) {
      const name = names.get(l.source);
      if (name === undefined) continue;
      const list = byTarget.get(l.target) ?? [];
      list.push({ name, level: levels.get(id) ?? "hypothesis" });
      byTarget.set(l.target, list);
    }
    for (const [target, list] of byTarget) {
      const best = list.reduce<Confidence>((b, x) => maxConfidence(b, x.level), "hypothesis");
      const top = list.filter((x) => x.level === best).map((x) => x.name);
      const kept = held.get(target);
      out.set(target, { by: kept && top.includes(kept) ? kept : ([...top].sort()[0] as string), link_level: best });
    }
    return out;
  }

  private async dependentBatch(
    ids: readonly string[],
    planRows: ReadonlyMap<string, NodePlanLine | LinkPlanLine>,
    inline: ReadonlyMap<string, EvidenceFact>,
  ): Promise<void> {
    const dbIds = ids.filter((id) => !planRows.has(id));
    const stored = dbIds.length === 0 ? new Map<string, StoredElement>() : await lookupElements(this.store, dbIds);
    const nodeIds = ids.filter((id) => isNodeId(id));
    const fragile =
      nodeIds.length === 0
        ? new Map<string, { id: string; link_state: LinkState; partial_floor: boolean }[]>()
        : await fragileFacts(this.store, nodeIds);
    const plain = nodeIds.filter((id) => !this.contradictsExcluded.has(id));
    const contra = plain.length === 0 ? new Map<string, boolean>() : await contradictsFacts(this.store, plain);
    for (const id of nodeIds) {
      const excluded = this.contradictsExcluded.get(id);
      if (!excluded) continue;
      const still = await contradictedExcluding(this.store, [id], [...excluded]);
      contra.set(id, still.has(id));
    }
    // Evidence facts for the elements whose evidence changed.
    const needDb = new Set<string>();
    const evidenceOf = new Map<string, string[]>();
    for (const id of ids) {
      const d = this.deps.get(id);
      if (!d?.reasons.has("evidence")) continue;
      const base = planRows.get(id)?.props ?? stored.get(id)?.props;
      if (!base) continue;
      const superseded = new Set(planRows.get(id)?.superseded ?? []);
      const all = mergeIds(
        new Set(
          (Array.isArray(base.evidence_ids) ? (base.evidence_ids as string[]) : []).filter((e) => !superseded.has(e)),
        ),
        d.added,
      );
      evidenceOf.set(id, all);
      for (const e of all) if (!this.sharedFacts.has(e) && !inline.has(e)) needDb.add(e);
    }
    // Details rather than loadEvidenceFacts: an arbitration is recorded with its evidence id, principal and date.
    const dbFacts = new Map<string, EvidenceFact>();
    if (needDb.size > 0)
      for (const [e, details] of await evidenceDetails(this.store, [...needDb])) dbFacts.set(e, storedFact(details));
    const supportOf = (id: string, base: Record<string, unknown>): EvidenceFamily | null => {
      const evIds = evidenceOf.get(id);
      if (!evIds) return (str(base.support_family) as EvidenceFamily | null) ?? null;
      const facts: EvidenceFact[] = [];
      for (const e of evIds) {
        const f = this.sharedFacts.get(e) ?? inline.get(e) ?? dbFacts.get(e);
        if (!f) continue;
        const o = this.evidenceOverride.get(e);
        facts.push({ ...f, family: o?.family ?? f.family, overruled: o?.overruled ?? f.overruled });
      }
      return supportFamily(facts);
    };
    // Realisation of the nodes a realisation can lift, in one batched read (decision 24.1).
    const held = new Map<string, string | null>();
    for (const id of nodeIds) {
      const base = planRows.get(id)?.props ?? stored.get(id)?.props;
      if (!base || base.retired === true || this.retiredNodes.has(id)) continue;
      if (canBeRealized({ support_family: supportOf(id, base), declared_gap: bool(base.declared_gap) }))
        held.set(id, str(base.realized_by));
    }
    const realization = await this.realizations([...held.keys()], held);

    for (const id of ids) {
      const d = this.deps.get(id);
      if (!d) continue;
      const planLine = planRows.get(id);
      const ex = stored.get(id);
      const base = planLine?.props ?? ex?.props;
      if (!base || base.retired === true || this.retiredNodes.has(id) || this.retiredLinks.has(id)) continue;
      const graphId = String(base.graph_id);
      const kind: "node" | "link" = isNodeId(id) ? "node" : "link";

      let support = (str(base.support_family) as EvidenceFamily | null) ?? null;
      let contrary = bool(base.contrary_evidence);
      let overruled = base.overruled === undefined ? null : bool(base.overruled);
      let arbitration = storedArbitration(base);
      const evIds = evidenceOf.get(id);
      if (evIds) {
        const facts: EvidenceFact[] = [];
        for (const e of evIds) {
          const f = this.sharedFacts.get(e) ?? inline.get(e) ?? dbFacts.get(e);
          if (!f) continue;
          const o = this.evidenceOverride.get(e);
          facts.push({ ...f, family: o?.family ?? f.family, overruled: o?.overruled ?? f.overruled });
        }
        support = supportFamily(facts);
        contrary = hasContraryEvidence(facts);
        arbitration = arbitrationOf(facts);
        const linkClassValue = kind === "link" ? classOfLinkId(id) : null;
        if (linkClassValue === "contradicts")
          overruled =
            bool(base.overruled) ||
            facts.some((f) => !f.overruled && f.family === "human" && f.polarity === "contradicts");
      }

      const override = kind === "link" ? this.linkOverride.get(id) : undefined;
      let fragileValue = bool(base.fragile);
      let partialValue = bool(base.partial_floor);
      let contradictedByLink = false;
      if (kind === "node") {
        const projected = this.projectFragility(id, fragile.get(id) ?? []);
        fragileValue = projected.fragile;
        partialValue = projected.partial;
        contradictedByLink = (this.contradictsStaged.get(id)?.size ?? 0) > 0 || contra.get(id) === true;
      } else if (override) {
        partialValue = override.partial_floor;
      }
      const input: StateInput = {
        kind,
        support_family: support,
        contrary_evidence: contrary,
        contradicted_by_link: contradictedByLink,
        declared_gap: bool(base.declared_gap),
        gap_reason: (str(base.gap_reason) as GapReason | null) ?? null,
        link_state: kind === "link" ? (override?.link_state ?? (base.link_state as LinkState) ?? "intact") : undefined,
        code_changed: kind === "link" ? codeChangedOnly({ ...base, ...override?.set }) : undefined,
        fragile: kind === "node" ? fragileValue : false,
        partial_floor: partialValue,
        was_confirmed: bool(base.was_confirmed),
        arbitration,
        realized_by: kind === "node" ? (realization.get(id)?.by ?? null) : null,
        realized_link_level: kind === "node" ? (realization.get(id)?.link_level ?? null) : null,
      };
      const state = deriveState(input);
      const key = String(base.natural_key ?? "");
      this.derivedNow.set(id, {
        status: state.status,
        confidence: state.confidence,
        support_family: support,
        graph_id: graphId,
        natural_key: key,
      });
      if (kind === "link" && classOfLinkId(id) === "implements") {
        const target = (planLine as LinkPlanLine | undefined)?.target_id ?? ex?.target_id;
        if (
          target &&
          (linkRealizes(base.status as Status) !== linkRealizes(state.status) ||
            verifiesRealization(base) !== verifiesRealization(state))
        )
          this.dep(target, "node", "realized");
      }
      if (
        kind === "node" &&
        isRealizer(storedPower(base)) !== isRealizer({ confidence: state.confidence, support_family: support })
      )
        this.realizerFlipsInPass3.add(id);
      const next: Record<string, unknown> = { ...this.stateProps(input, state) };
      if (kind === "link") {
        Object.assign(next, override?.set ?? {});
        if (overruled !== null) next.overruled = overruled;
      }
      if (d.added.length > 0 && evIds) next.evidence_ids = evIds;
      const verdict = this.verdicts.get(id);
      if (verdict === null) Object.assign(next, NO_VERDICT);
      else if (verdict !== undefined)
        Object.assign(next, {
          agent_verdict: verdict.verdict,
          agent_verdict_note: verdict.note,
          agent_verdict_at: AT,
          agent_verdict_by: verdict.by,
        });
      const set: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(next))
        if (canonicalJson(v ?? null) !== canonicalJson(base[k] ?? null)) set[k] = v ?? null;
      if (Object.keys(set).length === 0) continue;
      set.updated_in_submission = this.sid;
      set.updated_by = this.p.id;
      set.updated_at = AT;
      const cls = kind === "link" ? classOfLinkId(id) : null;
      const post: SetPlanLine = { id, set };
      await this.plan.get(kind === "node" ? PLAN_FILES.postNodes : PLAN_FILES.postLinks(cls ?? "")).write(post);
      if (graphId !== this.G) this.impacted.add(graphId);

      const elsewhere = graphId !== this.G;
      if (planLine) {
        // A staged element recomputed here: its pass 1/2 counters and events are replaced.
        const from = planLine.from;
        const pass12 = base.status as Status;
        this.c.transition(from?.status ?? null, pass12, false, id, -1);
        this.c.transition(from?.status ?? null, state.status, false, id);
        this.setStagedStatus(id, state.status);
        if (from) {
          this.correctedIds.add(id);
          if (from.status !== state.status) {
            this.correctedTransitions.push(transitionRow(id, graphId, key, from.status, state.status, false));
            this.correctedEvents.push(
              this.eventLine(
                id,
                kind,
                "status_changed",
                { from_status: from.status, to_status: state.status, reason: "dependency" },
                graphId,
              ),
            );
          }
          if (from.confidence !== state.confidence)
            this.correctedEvents.push(
              this.eventLine(
                id,
                kind,
                "level_changed",
                { from_confidence: from.confidence, to_confidence: state.confidence, reason: "dependency" },
                graphId,
              ),
            );
        }
        continue;
      }
      const fromStatus = base.status as Status;
      const fromConfidence = base.confidence as Confidence;
      this.c.transition(fromStatus, state.status, elsewhere, id);
      if (this.stagedIds.has(id)) this.setStagedStatus(id, state.status);
      if (fromStatus !== state.status) {
        await this.report
          .get(REPORT_FILES.statusTransitions)
          .write(transitionRow(id, graphId, key, fromStatus, state.status, elsewhere));
        await this.event(
          id,
          kind,
          "status_changed",
          { from_status: fromStatus, to_status: state.status, reason: "dependency" },
          undefined,
          graphId,
        );
      }
      if (fromConfidence !== state.confidence)
        await this.event(
          id,
          kind,
          "level_changed",
          { from_confidence: fromConfidence, to_confidence: state.confidence, reason: "dependency" },
          undefined,
          graphId,
        );
    }
  }

  private projectFragility(
    nodeIdValue: string,
    facts: readonly { id: string; link_state: LinkState; partial_floor: boolean }[],
  ): { fragile: boolean; partial: boolean } {
    const candidates = new Map<string, { link_state: LinkState; partial_floor: boolean }>();
    for (const f of facts) candidates.set(f.id, { link_state: f.link_state, partial_floor: f.partial_floor });
    for (const l of this.overrideLinksByNode.get(nodeIdValue) ?? [])
      if (!candidates.has(l)) candidates.set(l, { link_state: "intact", partial_floor: false });
    const stagedPartial = this.partialLinksByNode.get(nodeIdValue);
    for (const l of stagedPartial ?? []) candidates.set(l, { link_state: "intact", partial_floor: true });
    let fragile = false;
    let partial = false;
    for (const [l, f] of candidates) {
      if (this.retiredFlaggedLinks.has(l)) continue;
      const o = this.linkOverride.get(l);
      const staged = this.stagedIds.has(l);
      const ls = o?.link_state ?? (staged ? "intact" : f.link_state);
      const pf = o?.partial_floor ?? (staged ? (stagedPartial?.has(l) ?? false) : f.partial_floor);
      if (ls !== "intact") fragile = true;
      if (pf) partial = true;
    }
    return { fragile, partial };
  }

  private eventLine(
    elementId: string,
    kind: "node" | "link",
    eventKind: "status_changed" | "level_changed",
    fields: Record<string, unknown>,
    graphId: string,
  ): EventPlanLine {
    const id = eventId(this.sid, elementId, eventKind);
    return {
      id,
      props: clean({
        id,
        element_id: elementId,
        element_kind: kind,
        graph_id: graphId,
        submission_id: this.sid,
        at: AT,
        kind: eventKind,
        principal: this.p.id,
        ...fields,
      }),
    };
  }

  /** Replaces the pass 1/2 status and level events and transition rows of staged elements recomputed in pass 3. */
  private async applyCorrections(): Promise<void> {
    if (this.correctedIds.size === 0) return;
    const dropEvents = new Set<string>();
    for (const id of this.correctedIds) {
      dropEvents.add(eventId(this.sid, id, "status_changed"));
      dropEvents.add(eventId(this.sid, id, "level_changed"));
    }
    await this.plan.get(PLAN_FILES.events).close();
    await rewriteFiltered(
      this.dir.planFile(PLAN_FILES.events),
      (row: EventPlanLine) => !dropEvents.has(row.id),
      this.correctedEvents,
    );
    await this.report.get(REPORT_FILES.statusTransitions).close();
    await rewriteFiltered(
      this.dir.reportFile(REPORT_FILES.statusTransitions),
      (row: StatusTransitionRow) => !this.correctedIds.has(row.element_id),
      this.correctedTransitions,
    );
  }

  private async unknownAnchors(): Promise<void> {
    const ids = [...this.anchorsSeen].filter((a) => !this.c.unknownAnchors.has(a));
    const toCheck: string[] = [];
    for (const a of ids) {
      if (this.G === ANCHORS_GRAPH_ID && this.stagedIds.has(anchorNodeId(a))) continue;
      toCheck.push(a);
    }
    for (let i = 0; i < toCheck.length; i += this.env.lookupBatch) {
      const chunk = toCheck.slice(i, i + this.env.lookupBatch);
      const briefs = await lookupNodeBriefs(
        this.store,
        chunk.map((a) => anchorNodeId(a)),
      );
      for (const a of chunk) {
        const b = briefs.get(anchorNodeId(a));
        if (!b || b.retired) this.c.unknownAnchors.add(a);
      }
    }
    if (this.G === ANCHORS_GRAPH_ID)
      for (const a of [...this.c.unknownAnchors])
        if (this.stagedIds.has(anchorNodeId(a))) this.c.unknownAnchors.delete(a);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Completeness, graph record, diff

  private async completenessResults(): Promise<CompletenessResult[]> {
    // Outside a full replace, links retired by this submission must not satisfy a constraint, however many they are.
    const retiredLinks = this.fullReplace ? [] : [...this.retiredLinks];
    const probe = async (constraint: ConstraintDef, ids: readonly string[]): Promise<Set<string>> => {
      if (constraint.kind !== "node_has_link_of_class" || !constraint.class) return new Set();
      const out = new Set<string>();
      for (let i = 0; i < ids.length; i += this.env.lookupBatch) {
        const hit = await probeLinks(
          this.store,
          { cls: constraint.class, direction: constraint.direction ?? "any", foreignOnly: this.fullReplace },
          this.G,
          ids.slice(i, i + this.env.lookupBatch),
          retiredLinks,
          this.env.lookupBatch,
        );
        for (const id of hit) out.add(id);
      }
      return out;
    };
    const results = await this.completeness.finish(probe, LIMITS.completenessSamples);
    if (this.isNew) return results;
    const out: CompletenessResult[] = [];
    for (const r of results) {
      if (r.violations_before !== null) {
        out.push(r);
        continue;
      }
      const def = this.o.constraints.find((c) => c.id === r.constraint);
      if (!def) {
        out.push(r);
        continue;
      }
      const q = completenessCypher(def, this.G, LIMITS.completenessSamples);
      const rows = await runRead(this.store, "kernel", q.count, q.params);
      const first = rows[0] ? Object.values(rows[0])[0] : undefined;
      const n = Number(first);
      out.push({ ...r, violations_before: Number.isFinite(n) ? n : null });
    }
    return out;
  }

  private async writeGraphPlan(): Promise<void> {
    const evidenceOnly = this.meta.evidence_only;
    const perimeter = this.perimeter ?? this.graph?.perimeter ?? null;
    const perimeterBy = this.perimeter !== undefined ? this.p.id : (this.graph?.perimeter_by ?? null);
    // A principal that only added evidence is not a contributor of the graph: its evidence carries its origin.
    const contributors = [
      ...new Set([...(this.graph?.contributors ?? []), ...(evidenceOnly ? [] : [this.p.id])]),
    ].sort();
    const graph: GraphRecord = this.graph ?? {
      id: this.G,
      name: this.G,
      ontology: this.o.name,
      ontology_version: this.o.version,
      owner: this.owner,
      contributors,
      scope: [...this.graphScope],
      perimeter,
      perimeter_by: perimeterBy,
      coverage: this.coverage,
      version: 0,
      version_at: null,
      created_at: AT,
      created_in_submission: this.sid,
      state: "applying",
      applying_submission: this.sid,
      last_replace_submission: null,
      last_replace_at: null,
      counts: { nodes: 0, links: 0, by_status: {}, by_type: {}, by_class: {}, by_gap_reason: {} },
    };
    const set = clean({
      contributors,
      ontology_version: this.o.version,
      coverage: this.coverage,
      perimeter_covers: perimeter?.covers,
      perimeter_excludes: perimeter?.excludes,
      perimeter_depth: perimeter?.depth,
      perimeter_by: perimeterBy,
      last_replace_submission: this.replace !== null ? this.sid : null,
      last_replace_at: this.replace !== null ? AT : null,
    });
    const impacted = [...this.impacted].filter((g) => g !== this.G).sort();
    await this.prefetchGraphs(impacted);
    const plan: GraphPlan = {
      graph,
      set,
      owner: this.owner,
      submitter: this.p.id,
      impacted: impacted.map((g) => ({ graph_id: g, owner: this.ownerOf(g) })),
    };
    await writeJsonAtomic(this.dir.planFile(PLAN_FILES.graph), plan);
  }

  private async finish(): Promise<InstructionOutcome> {
    const completeness = await this.completenessResults();
    await this.writeGraphPlan();
    for (const name of [PLAN_FILES.retire, PLAN_FILES.postNodes, PLAN_FILES.evidenceUpdates, PLAN_FILES.events])
      this.plan.get(name);
    for (const name of Object.values(REPORT_FILES)) this.report.get(name);
    const introduced = this.c.introduced();
    const review = computeReview({
      validation_errors: this.c.errors,
      always_review: this.o.graph.always_review,
      unknown_anchors: this.c.unknownAnchors.size,
      breaks_elsewhere: this.c.breaksTotal,
      // A refuted element was contradicted and a human settled it: the reviewer still reads that verdict.
      introduced_contradictions: (introduced.contradiction ?? 0) + (introduced.refuted ?? 0),
      removes_other_contributors: this.c.removesOtherContributors,
      ontology_version_change: this.versionChange,
    });
    const diff = assembleDiff(this.frame(), this.c, completeness, review);
    return this.outcome(diff);
  }

  private outcome(diff: GraphDiff): InstructionOutcome {
    return {
      diff,
      hash: diffHash(diff),
      errorCount: this.c.errors,
      warningCount: this.c.warnings,
      impactedGraphs: [...this.impacted].filter((g) => g !== this.G).sort(),
      sharedEvidenceIds: [...this.sharedUsed.values()].sort(),
      owner: this.owner,
      graphCreated: this.isNew,
      seq: this.seq,
    };
  }
}

// ---------------------------------------------------------------------------------------------------------------

interface ForeignLinkLike {
  id: string;
  class: RelationClass;
  graph_id: string;
  link_type: string;
  source_id: string;
  target_id: string;
  end_in_graph: "source" | "target" | "both";
  props: Record<string, unknown>;
}

function refError(s: Staged | null, key: string | null, path: string, e: unknown): ValidationError {
  const message = e instanceof Error ? e.message : String(e);
  const hint = isKanopaiError(e) ? e.hint : "Check the reference.";
  return err(
    s,
    key,
    isKanopaiError(e) && e.code === "NOT_FOUND" ? "unknown_graph" : "invalid_ref",
    path,
    message,
    hint,
  );
}

function mergeIds(held: ReadonlySet<string>, more: readonly string[]): string[] {
  const out = [...held];
  const seen = new Set(held);
  for (const id of more) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Facts of stored evidence; overrules are honoured on inline evidence only (resolveEvidence). */
function storedFact(d: EvidenceDetails): EvidenceFact {
  return {
    family: d.family,
    polarity: d.polarity ?? "supports",
    overruled: d.overruled_by !== null,
    id: d.id,
    overrules: d.holder_id !== null && d.overrules.length > 0,
    principal: d.principal ?? "",
    at: d.created_at ?? "",
  };
}

/** Fresh evidence that may change the element's arbitration: overrules, or a human verdict (arbitrationOf). */
function arbitrationEvidence(r: ResolvedEvidence): boolean {
  return r.overrules.length > 0 || r.fact.family === "human";
}

/**
 * A realising link that verifies the realisation (FRONTEND-ROUND4-BRIEF decision 1b): asserted or better. A change of
 * this between two states of an implements link re-derives its target.
 */
function verifiesRealization(p: { status?: unknown; confidence?: unknown } | null): boolean {
  if (p === null || !linkRealizes(p.status as Status)) return false;
  return p.confidence === "asserted" || p.confidence === "confirmed";
}

/** The facts of stored (or planned) properties that make an element a realiser (decision 24.1). */
function storedPower(p: Record<string, unknown>): { confidence: Confidence; support_family: EvidenceFamily | null } {
  return {
    confidence: (str(p.confidence) as Confidence | null) ?? "hypothesis",
    support_family: (str(p.support_family) as EvidenceFamily | null) ?? null,
  };
}

function derivedChanged(exp: Record<string, unknown>, props: Record<string, unknown>): boolean {
  return DERIVED_KEYS.some((k) => (exp[k] ?? null) !== (props[k] ?? null));
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

function transitionRow(
  id: string,
  graphId: string,
  key: string,
  from: Status | null,
  to: Status,
  elsewhere: boolean,
): StatusTransitionRow {
  return { element_id: id, graph_id: graphId, natural_key: key, from, to, elsewhere };
}

async function rewriteFiltered<T>(path: string, keep: (row: T) => boolean, append: readonly T[]): Promise<void> {
  const tmp = new NdjsonWriter(`${path}.rewrite`);
  for await (const row of readNdjson<T>(path)) if (keep(row)) await tmp.write(row);
  for (const row of append) await tmp.write(row);
  await tmp.close();
  await rename(`${path}.rewrite`, path);
}
