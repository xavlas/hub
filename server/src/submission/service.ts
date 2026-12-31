// The submission service (DESIGN.md 5): open, append, close, submit, review, withdraw, the queue jobs, resume.
import { Buffer } from "node:buffer";
import type {
  AppendResult,
  DeltaItem,
  DiffSection,
  GraphDiff,
  Page,
  Principal,
  SubmissionHeader,
  SubmissionStatus,
  SubmissionSummary,
  ToolInputs,
  ToolOutputs,
  ValidationError,
  ValidationWarning,
} from "../contract/index.ts";
import { LIMITS, RESERVED_PROPERTIES } from "../contract/index.ts";
import {
  anchorNodeId,
  canonicalJson,
  canReview,
  canWriteGraph,
  hasRole,
  isKanopaiError,
  KanopaiError,
  mayActFor,
  newSubmissionId,
  parseAnchorId,
  SYSTEM_PRINCIPAL,
  sha256Hex,
} from "../core/index.ts";
import type { Ontology } from "../ontology/index.ts";
import { graphIdFits, graphIdFor, graphIdShape, validateHeader, validateItem } from "../ontology/index.ts";
import type { SubmissionRecord } from "../store/index.ts";
import {
  getGraph,
  getSubmission,
  graphsWithScope,
  hubSeq,
  listSubmissionRecords,
  lookupNodeBriefs,
  patchSubmission,
  saveSubmission,
  submissionsByStatus,
  toSubmissionSummary,
  writeEvents,
  writeTx,
} from "../store/index.ts";
import { applyPlan, notificationRow } from "./apply.ts";
import { Q_RELEASE_GRAPH } from "./cypher.ts";
import type { InstructionOutcome } from "./instruct.ts";
import { Instruction } from "./instruct.ts";
import type { GraphPlan } from "./plan.ts";
import { JobQueue, KeyedMutex } from "./queue.ts";
import type { StagingMeta } from "./staging.ts";
import {
  exists,
  PLAN_FILES,
  REPORT_FILES,
  readJson,
  readNdjson,
  readPage,
  SubmissionDir,
  writeJsonAtomic,
  writeNdjsonAtomic,
  writeTextAtomic,
} from "./staging.ts";
import type { InternalDeps, ServiceCore } from "./types.ts";
import { mayWriteGraph, validateDelta } from "./validate.ts";

const TERMINAL: readonly SubmissionStatus[] = ["invalid", "applied", "rejected", "withdrawn", "failed"];
const RESERVED = new Set<string>(RESERVED_PROPERTIES);

export function fail(
  code: ConstructorParameters<typeof KanopaiError>[0],
  message: string,
  details?: unknown,
  hint?: string,
): never {
  throw new KanopaiError(code, message, hint, details);
}

function encodeCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decodeCursor<T>(cursor: string | undefined): T | null {
  if (!cursor) return null;
  try {
    return JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as T;
  } catch {
    return fail("INVALID_ARGUMENT", "malformed cursor");
  }
}

function clampLimit(limit: number | undefined, max: number): number {
  if (limit === undefined) return Math.min(LIMITS.pageDefault, max);
  if (!Number.isInteger(limit) || limit < 1)
    return fail("INVALID_ARGUMENT", `limit must be an integer between 1 and ${max}`);
  return Math.min(limit, max);
}

/** Neo4j driver errors that a retry can cure. */
export function isTransient(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const x = e as { code?: unknown; retriable?: unknown };
  if (x.retriable === true) return true;
  const code = typeof x.code === "string" ? x.code : "";
  return code.startsWith("Neo.TransientError") || code === "ServiceUnavailable" || code === "SessionExpired";
}

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((x) => Number.parseInt(x, 10));
  const pb = b.split(".").map((x) => Number.parseInt(x, 10));
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

export interface OpenOptions {
  /** Kernel-built governance submissions (section 5.11). */
  exemptRights?: boolean;
  /** A pre-generated id, when the items must cite it (propose). */
  id?: string;
  /**
   * The solo reviewer's go (DESIGN.md 5.7): the submission is a decision he took on his explicit go, recorded as
   * review_mode "delegated_go" when it is approved automatically (decide_proposal).
   */
  delegatedGo?: string;
}

export function createCore(d: InternalDeps): ServiceCore {
  const store = d.store;
  const catalog = d.catalog;
  const now = d.now ?? (() => new Date());
  const lookupBatch = d.lookupBatch ?? LIMITS.lookupBatch;
  const writeBatch = d.writeBatch ?? LIMITS.writeBatch;
  const log = d.log ?? (() => {});
  const mutex = new KeyedMutex();
  const dirOf = (id: string) => new SubmissionDir(d.dataDir, id);
  const principalOf = (id: string): Principal | undefined =>
    id === SYSTEM_PRINCIPAL.id ? SYSTEM_PRINCIPAL : d.principals.get(id);
  const iso = () => now().toISOString();

  const queue: JobQueue = new JobQueue(
    async (job) => {
      if (job.kind === "instruct") await instructJob(job.submissionId);
      else await applyJob(job.submissionId);
    },
    async (job, error) => {
      const rec = await getSubmission(store, job.submissionId);
      if (!rec || TERMINAL.includes(rec.status)) {
        await dirOf(job.submissionId).cleanupTerminal();
        return false;
      }
      if (isTransient(error) && job.attempt < 3) {
        log("submission job failed, retrying", { submission: job.submissionId, kind: job.kind, error: String(error) });
        return true;
      }
      const message = error instanceof Error ? error.message : String(error);
      log("submission job failed", { submission: job.submissionId, kind: job.kind, error: message });
      await patchSubmission(store, job.submissionId, { status: "failed", failure: `${job.kind}: ${message}` });
      if (rec.status === "applying") {
        // The elements already written stay (the apply is not atomic, D12); the failure is on the Submission.
        await writeTx(store, (tx) => tx.run(Q_RELEASE_GRAPH, { graphId: rec.graph_id, sid: rec.id }));
      }
      await dirOf(job.submissionId).cleanupTerminal();
      return false;
    },
  );

  async function mustGet(id: string): Promise<SubmissionRecord> {
    const rec = await getSubmission(store, id);
    if (!rec) return fail("NOT_FOUND", `submission ${id} does not exist`);
    return rec;
  }

  function summary(rec: SubmissionRecord): SubmissionSummary {
    return toSubmissionSummary(rec, queue.position(rec.id));
  }

  function ontologyOf(ref: string): Ontology {
    let parsed: { name: string; version: string };
    try {
      parsed = catalog.parseRef(ref);
      return catalog.get(parsed.name, parsed.version);
    } catch (e) {
      if (isKanopaiError(e)) return fail("INVALID_ARGUMENT", e.message, undefined, e.hint);
      throw e;
    }
  }

  async function notify(
    rec: Pick<SubmissionRecord, "id" | "graph_id" | "principal">,
    topic: "review_requested" | "rejected" | "reinstructed",
    audiences: readonly string[],
    message: string,
    occurrence?: string,
  ): Promise<void> {
    const rows = [...new Set(audiences.filter(Boolean))].map((audience) =>
      notificationRow(rec, { topic, audience, message, ...(occurrence ? { occurrence } : {}) }, iso()),
    );
    if (rows.length > 0) await writeTx(store, (tx) => writeEvents(tx, rows));
  }

  // -------------------------------------------------------------------------------------------------------------
  // open / append / close

  async function open(
    p: Principal,
    h: SubmissionHeader,
    opts: OpenOptions = {},
  ): Promise<ToolOutputs["submission_open"]> {
    const headerErrors = validateHeader(h, catalog, p);
    if (headerErrors.length > 0) {
      const first = headerErrors[0] as ValidationError;
      return fail(
        "INVALID_ARGUMENT",
        `invalid header: ${first.path}: ${first.message}`,
        { errors: headerErrors },
        first.hint,
      );
    }
    const o = ontologyOf(h.ontology);
    if (h.imported_from && !hasRole(p, "importer")) return fail("FORBIDDEN", "imported_from needs the importer role");
    if (!mayActFor(p, h.on_behalf_of)) return fail("FORBIDDEN", "on_behalf_of is not in the principal's acts_for");
    const graph = await getGraph(store, h.graph);
    let scope: string[];
    if (graph) {
      scope = graph.scope;
      if (graph.ontology !== o.name)
        return fail("INVALID_ARGUMENT", `graph ${h.graph} follows ontology ${graph.ontology}, not ${o.name}`);
      if (graph.ontology_version !== o.version) {
        if (compareSemver(o.version, graph.ontology_version) < 0 || o.status !== "published")
          return fail(
            "INVALID_ARGUMENT",
            `graph ${h.graph} is at ${graph.ontology}@${graph.ontology_version}; ${o.ref} is not a newer published version`,
          );
        if (h.replace_scope !== "graph")
          return fail(
            "INVALID_ARGUMENT",
            `migrating ${h.graph} to ${o.ref} needs replace_scope "graph"`,
            undefined,
            'Re-submit the whole graph with replace_scope "graph".',
          );
      }
      if (h.scope && !sameSet(h.scope, graph.scope))
        return fail("INVALID_ARGUMENT", `scope must equal the graph scope ${JSON.stringify(graph.scope)}`);
      if (h.expected_base_version !== undefined && h.expected_base_version !== graph.version)
        return fail(
          "CONFLICT",
          `graph ${h.graph} is at version ${graph.version}, expected ${h.expected_base_version}`,
          { version: graph.version },
        );
    } else {
      scope = [...(h.scope ?? [])];
      if (o.status !== "published")
        return fail("INVALID_ARGUMENT", `${o.ref} is deprecated: no new graph can follow it`);
      if (h.scope === undefined && o.graph.scope_anchor_types.length > 0)
        return fail(
          "INVALID_ARGUMENT",
          `graph ${h.graph} does not exist: scope is required (${o.graph.scope_anchor_types.join(", ")})`,
        );
      const types = scope.map((a) => parseAnchorId(a)?.type ?? null);
      const wanted = [...o.graph.scope_anchor_types].sort();
      if (types.includes(null) || !sameList([...(types as string[])].sort(), wanted))
        return fail("INVALID_ARGUMENT", `scope must hold exactly one anchor of each type ${JSON.stringify(wanted)}`);
      let expected: string;
      try {
        expected = graphIdFor(o, scope);
      } catch (e) {
        if (isKanopaiError(e)) return fail("INVALID_ARGUMENT", e.message, undefined, e.hint);
        throw e;
      }
      if (!graphIdFits(o, expected, h.graph))
        return fail(
          "INVALID_ARGUMENT",
          `a graph of ${o.name} with this scope has id ${graphIdShape(o, expected)}, not ${h.graph}`,
        );
      if (o.graph.cardinality === "one_per_scope" && (await graphsWithScope(store, o.name, scope)).length > 0)
        return fail("CONFLICT", `a graph of ${o.name} already exists with scope ${JSON.stringify(scope)}`);
      if (h.expected_base_version !== undefined && h.expected_base_version !== 0)
        return fail("CONFLICT", `graph ${h.graph} does not exist (version 0), expected ${h.expected_base_version}`, {
          version: 0,
        });
    }
    const replaceAnchors = Array.isArray(h.replace_scope) ? h.replace_scope : [];
    let evidenceOnly = false;
    if (!opts.exemptRights && !mayWriteGraph(p, { id: h.graph, scope }, replaceAnchors)) {
      if (!graph || h.replace_scope !== undefined)
        return fail("FORBIDDEN", `principal ${p.id} may not write graph ${h.graph}`);
      // Evidence-only is open to every principal (5.1): it adds evidence, it does not redeclare the graph.
      if (h.perimeter !== undefined)
        return fail(
          "FORBIDDEN",
          `principal ${p.id} may only add evidence to graph ${h.graph}: perimeter is the writers' declaration`,
          undefined,
          "Omit perimeter in an evidence-only submission.",
        );
      evidenceOnly = true;
    }
    const id = opts.id ?? newSubmissionId(now());
    const meta: StagingMeta = { exempt_rights: opts.exemptRights === true, evidence_only: evidenceOnly };
    await dirOf(id).create(h, meta);
    const rec: SubmissionRecord = {
      id,
      graph_id: h.graph,
      status: "open",
      principal: p.id,
      principal_kind: p.kind,
      team: p.team,
      on_behalf_of_person: p.kind === "person" ? null : (h.on_behalf_of?.person ?? null),
      on_behalf_of_team: h.on_behalf_of?.team ?? null,
      tool: h.tool?.name ?? null,
      tool_version: h.tool?.version ?? null,
      tool_run_id: h.tool?.run_id ?? null,
      title: h.title,
      ontology: o.name,
      ontology_version: o.version,
      replace_mode: h.replace_scope === "graph" ? "graph" : Array.isArray(h.replace_scope) ? "anchors" : "none",
      replace_scope: [...replaceAnchors],
      creates_graph: graph === null,
      keep_contributions: h.keep_contributions === true,
      expected_base_version: h.expected_base_version ?? null,
      base_version: graph?.version ?? null,
      imported_from: h.imported_from?.instance ?? null,
      created_at: iso(),
      closed_at: null,
      instructed_at: null,
      instructed_at_seq: null,
      review_required: null,
      review_reasons: [],
      review_mode: opts.delegatedGo === undefined ? null : "delegated_go",
      decided_by: opts.delegatedGo === undefined ? null : p.id,
      decided_at: null,
      decision_comment: opts.delegatedGo ?? null,
      approved_diff_hash: null,
      applied_at: null,
      graph_version_after: null,
      item_count: 0,
      error_count: 0,
      warning_count: 0,
      impacted_graphs: [],
      shared_evidence_ids: [],
      diff_json: null,
      diff_hash: null,
      reinstructed_count: 0,
      apply_step: null,
      apply_offset: null,
      failure: null,
    };
    await saveSubmission(store, rec);
    return {
      submission_id: id,
      limits: {
        append_items: LIMITS.appendItems,
        append_bytes: LIMITS.appendBytes,
        submission_items: LIMITS.submissionItems,
      },
    };
  }

  async function append(p: Principal, id: string, seq: number, items: DeltaItem[]): Promise<AppendResult> {
    return mutex.run(id, async () => {
      const rec = await mustGet(id);
      if (rec.principal !== p.id)
        return fail("FORBIDDEN", "only the principal that opened the submission may append to it");
      if (rec.status !== "open") return fail("INVALID_STATE", `submission ${id} is ${rec.status}, not open`);
      if (!Number.isInteger(seq) || seq < 0) return fail("INVALID_ARGUMENT", "seq must be an integer >= 0");
      if (!Array.isArray(items)) return fail("INVALID_ARGUMENT", "items must be a list");
      if (items.length > LIMITS.appendItems)
        return fail("LIMIT_EXCEEDED", `at most ${LIMITS.appendItems} items per append`);
      const canonical = canonicalJson(items);
      if (Buffer.byteLength(canonical, "utf8") > LIMITS.appendBytes)
        return fail("LIMIT_EXCEEDED", `at most ${LIMITS.appendBytes} bytes per append`);
      const hash = sha256Hex(canonical);
      const dir = dirOf(id);
      const shaFile = dir.partFile(seq, "sha256");
      if (await exists(shaFile)) {
        const previous = (await readJson<{ sha256: string }>(shaFile)).sha256;
        if (previous !== hash) return fail("CONFLICT", `seq ${seq} was already appended with other content`);
        return readJson<AppendResult>(dir.partFile(seq, "result.json"));
      }
      if (rec.item_count + items.length > LIMITS.submissionItems)
        return fail("LIMIT_EXCEEDED", `at most ${LIMITS.submissionItems} items per submission`);
      const header = await dir.header<SubmissionHeader>();
      const meta = await dir.meta();
      const o = ontologyOf(header.ontology);
      if (!meta.exempt_rights) {
        if (meta.evidence_only && items.some((it) => it.op !== "add_evidence"))
          return fail(
            "FORBIDDEN",
            `principal ${p.id} may only add evidence to graph ${header.graph}`,
            undefined,
            "Evidence-only submissions are open to every principal (add_evidence items).",
          );
        const touched = new Set<string>();
        for (const it of items) {
          if (it.op !== "upsert_node") continue;
          if (it.anchor_ref) touched.add(it.anchor_ref);
          if (o.node_types[it.type]?.anchor === "self") touched.add(it.key);
        }
        if (touched.size > 0) {
          const graph = await getGraph(store, header.graph);
          const scope = graph?.scope ?? header.scope ?? [];
          if (!canWriteGraph(p, { id: header.graph, scope }, [...touched]))
            return fail("FORBIDDEN", `principal ${p.id} may not write under some of these anchors`, {
              anchors: [...touched].sort(),
            });
        }
      }
      const importing = header.imported_from !== undefined && hasRole(p, "importer");
      const errors: ValidationError[] = [];
      const warnings: ValidationWarning[] = [];
      let rejected = 0;
      for (let index = 0; index < items.length; index++) {
        const item = items[index] as DeltaItem;
        const r = validateItem(item, {
          ontology: o,
          catalog,
          graphId: header.graph,
          seq,
          index,
          evidenceCatalog: header.evidence_catalog ?? {},
          principal: p,
          importing,
        });
        if (r.errors.length > 0) rejected++;
        for (const e of r.errors) errors.push({ ...e, seq, index });
        for (const w of r.warnings) warnings.push({ ...w, seq, index });
      }
      await writeTextAtomic(dir.partFile(seq, "ndjson"), items.map((it) => `${JSON.stringify(it)}\n`).join(""));
      await writeNdjsonAtomic(dir.partFile(seq, "errors.ndjson"), errors);
      await writeNdjsonAtomic(dir.partFile(seq, "warnings.ndjson"), warnings);
      const result: AppendResult = {
        seq,
        accepted: items.length - rejected,
        total_items: rec.item_count + items.length,
        errors: errors.slice(0, LIMITS.appendFeedback),
        error_count: errors.length,
        warnings: warnings.slice(0, LIMITS.appendFeedback),
        warning_count: warnings.length,
      };
      await writeJsonAtomic(dir.partFile(seq, "result.json"), result);
      await writeJsonAtomic(shaFile, { sha256: hash });
      await patchSubmission(store, id, {
        item_count: rec.item_count + items.length,
        error_count: rec.error_count + errors.length,
        warning_count: rec.warning_count + warnings.length,
      });
      return result;
    });
  }

  async function close(p: Principal, id: string): Promise<SubmissionSummary> {
    return mutex.run(id, async () => {
      const rec = await mustGet(id);
      if (rec.principal !== p.id)
        return fail("FORBIDDEN", "only the principal that opened the submission may close it");
      if (rec.status !== "open") return fail("INVALID_STATE", `submission ${id} is ${rec.status}, not open`);
      const seqs = await dirOf(id).partSeqs();
      const missing = seqs.findIndex((s, i) => s !== i);
      if (missing >= 0)
        return fail("INVALID_STATE", `part seq ${missing} is missing: seqs must run from 0 without holes`);
      const set = { status: "instructing" as const, closed_at: iso() };
      await patchSubmission(store, id, set);
      queue.push("instruct", id);
      return summary({ ...rec, ...set });
    });
  }

  async function waitDone(id: string, waitMs: number | null): Promise<void> {
    const done = queue.whenDone(id);
    if (waitMs === null) return done;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, waitMs);
    });
    await Promise.race([done, timeout]);
    if (timer) clearTimeout(timer);
  }

  async function errorsOf(id: string, max: number): Promise<ValidationError[]> {
    const dir = dirOf(id);
    const out: ValidationError[] = [];
    if (await exists(dir.path("errors.ndjson"))) {
      for await (const e of readNdjson<ValidationError>(dir.path("errors.ndjson"))) {
        out.push(e);
        if (out.length >= max) break;
      }
      return out;
    }
    for (const seq of await dir.partSeqs()) {
      for await (const e of readNdjson<ValidationError>(dir.partFile(seq, "errors.ndjson"))) {
        out.push(e);
        if (out.length >= max) return out;
      }
    }
    return out;
  }

  async function withDiff(rec: SubmissionRecord): Promise<SubmissionSummary & { diff: GraphDiff | null }> {
    return { ...summary(rec), diff: rec.diff_json ? (JSON.parse(rec.diff_json) as GraphDiff) : null };
  }

  async function submitWith(
    p: Principal,
    h: SubmissionHeader,
    items: DeltaItem[],
    waitMs: number | null,
    opts: OpenOptions = {},
  ): Promise<ToolOutputs["submit"]> {
    if (items.length > LIMITS.appendItems)
      return fail("LIMIT_EXCEEDED", `submit takes at most ${LIMITS.appendItems} items; use submission_open`);
    const { submission_id } = await open(p, h, opts);
    try {
      await append(p, submission_id, 0, items);
    } catch (e) {
      await patchSubmission(store, submission_id, {
        status: "withdrawn",
        failure: e instanceof Error ? e.message : String(e),
      });
      await dirOf(submission_id).cleanupTerminal();
      throw e;
    }
    await close(p, submission_id);
    await waitDone(submission_id, waitMs);
    const rec = await mustGet(submission_id);
    if (rec.status === "invalid") {
      return fail("VALIDATION_FAILED", `submission ${submission_id} is invalid: ${rec.error_count} error(s)`, {
        submission_id,
        error_count: rec.error_count,
        errors: await errorsOf(submission_id, LIMITS.appendFeedback),
      });
    }
    return withDiff(rec);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Jobs

  async function runInstruction(rec: SubmissionRecord): Promise<InstructionOutcome> {
    const dir = dirOf(rec.id);
    const principal = principalOf(rec.principal);
    if (!principal) throw new Error(`principal ${rec.principal} is not in the principals file any more`);
    const header = await dir.header<SubmissionHeader>();
    const meta = await dir.meta();
    const ins = new Instruction(
      { store, catalog, principalOf, lookupBatch, now, log },
      { record: rec, header, dir, principal, meta },
      RESERVED,
    );
    const started = Date.now();
    const outcome = await ins.run();
    log("instructed", {
      submission: rec.id,
      graph: rec.graph_id,
      ms: Date.now() - started,
      errors: outcome.errorCount,
    });
    return outcome;
  }

  function instructedFields(o: InstructionOutcome): Partial<SubmissionRecord> {
    return {
      instructed_at: iso(),
      instructed_at_seq: o.seq,
      diff_json: JSON.stringify(o.diff),
      diff_hash: o.hash,
      error_count: o.errorCount,
      warning_count: o.warningCount,
      impacted_graphs: o.impactedGraphs,
      shared_evidence_ids: o.sharedEvidenceIds,
      review_required: o.diff.review.required,
      review_reasons: o.diff.review.reasons,
    };
  }

  /**
   * Another submission is half-way through applying this graph (its transient retry is delayed): nothing is instructed
   * or applied against that state (5.9). The error is transient, so the job runs again after the holder's retry.
   */
  async function waitForGraph(rec: SubmissionRecord): Promise<void> {
    const g = await getGraph(store, rec.graph_id);
    const holderId = g?.state === "applying" ? g.applying_submission : null;
    if (!holderId || holderId === rec.id) return;
    const holder = await getSubmission(store, holderId);
    if (holder?.status !== "applying") return;
    throw Object.assign(new Error(`graph ${rec.graph_id} is being applied by submission ${holderId}`), {
      retriable: true,
    });
  }

  async function instructJob(id: string): Promise<void> {
    const rec = await getSubmission(store, id);
    // An auto-approved submission is applied by its instruct job: a retry after a transient apply failure resumes it.
    if (rec?.status === "applying") return doApply(id);
    if (rec?.status !== "instructing") return;
    await waitForGraph(rec);
    const outcome = await runInstruction(rec);
    const next = await mutex.run(id, async () => {
      const current = await getSubmission(store, id);
      if (current?.status !== "instructing") {
        await dirOf(id).cleanupTerminal();
        return "stop" as const;
      }
      const fields = instructedFields(outcome);
      if (outcome.errorCount > 0) {
        await patchSubmission(store, id, { ...fields, status: "invalid" });
        await dirOf(id).cleanupTerminal();
        return "stop" as const;
      }
      if (outcome.diff.review.required) {
        await patchSubmission(store, id, { ...fields, status: "pending_review" });
        await notify(
          current,
          "review_requested",
          [outcome.owner],
          `Submission ${id} "${current.title}" on ${current.graph_id} waits for your review: ${outcome.diff.review.reasons.join(", ")}.`,
          // A new request per instruction state; a resumed instruction of the same state requests once.
          `seq:${outcome.seq}`,
        );
        return "stop" as const;
      }
      // A decision taken on the solo reviewer's go keeps his name and his words (DESIGN.md 5.7).
      const delegated = current.review_mode === "delegated_go";
      await patchSubmission(store, id, {
        ...fields,
        status: "applying",
        review_mode: delegated ? "delegated_go" : "auto",
        decided_by: delegated ? current.decided_by : SYSTEM_PRINCIPAL.id,
        decided_at: iso(),
        approved_diff_hash: outcome.hash,
      });
      return "apply" as const;
    });
    if (next === "apply") await doApply(id);
  }

  async function applyJob(id: string): Promise<void> {
    const rec = await getSubmission(store, id);
    if (!rec) return;
    if (rec.status === "approved") {
      await waitForGraph(rec);
      if ((await hubSeq(store)) !== rec.instructed_at_seq) {
        // The hub moved since the reviewer saw the diff: instruct again against the current state (VISION 5.3).
        const outcome = await runInstruction(rec);
        const next = await mutex.run(id, async () => {
          const current = await getSubmission(store, id);
          if (current?.status !== "approved") {
            // Withdrawn while it was instructed again.
            await dirOf(id).cleanupTerminal();
            return "stop" as const;
          }
          const fields = instructedFields(outcome);
          if (outcome.errorCount > 0) {
            await patchSubmission(store, id, { ...fields, status: "invalid" });
            await dirOf(id).cleanupTerminal();
            return "stop" as const;
          }
          if (outcome.hash === current.approved_diff_hash) {
            await patchSubmission(store, id, { ...fields, status: "applying" });
            return "apply" as const;
          }
          await patchSubmission(store, id, {
            ...fields,
            status: "pending_review",
            reinstructed_count: current.reinstructed_count + 1,
            review_mode: null,
            decided_by: null,
            decided_at: null,
            approved_diff_hash: null,
          });
          await notify(
            current,
            "reinstructed",
            [current.decided_by ?? "", current.principal],
            `Submission ${id} on ${current.graph_id} was instructed again after other submissions were applied, and its diff changed: review the new diff_hash.`,
            `reinstructed:${current.reinstructed_count + 1}`,
          );
          return "stop" as const;
        });
        if (next === "apply") await doApply(id);
        return;
      }
      // Under the mutex, so a withdraw between the read above and this transition is not overwritten.
      const go = await mutex.run(id, async () => {
        const current = await getSubmission(store, id);
        if (current?.status !== "approved") return false;
        await patchSubmission(store, id, { status: "applying" });
        return true;
      });
      if (go) await doApply(id);
      return;
    }
    if (rec.status === "applying") await doApply(id);
  }

  async function doApply(id: string): Promise<void> {
    const rec = await mustGet(id);
    const started = Date.now();
    const result = await applyPlan({ store, writeBatch, now, beforeBatch: d.beforeBatch }, rec, dirOf(id));
    await patchSubmission(store, id, {
      status: "applied",
      applied_at: iso(),
      graph_version_after: result.version || (rec.base_version ?? 0) + 1,
    });
    log("applied", { submission: id, graph: rec.graph_id, ms: Date.now() - started, version: result.version });
    await dirOf(id).cleanupTerminal();
  }

  // -------------------------------------------------------------------------------------------------------------
  // Reads of submissions

  async function get(id: string): Promise<ToolOutputs["get_submission"]> {
    return withDiff(await mustGet(id));
  }

  async function list(f: ToolInputs["list_submissions"], caller: Principal): Promise<Page<SubmissionSummary>> {
    const limit = clampLimit(f.limit, LIMITS.submissionsPageMax);
    const after = decodeCursor<{ after: string }>(f.cursor)?.after;
    const recs = await listSubmissionRecords(store, {
      graph_id: f.graph_id,
      impacting_graph: f.impacting_graph,
      status: f.status,
      principal: f.mine ? caller.id : undefined,
      since: f.since,
      after,
      limit: limit + 1,
    });
    const items = recs.slice(0, limit).map(summary);
    const last = items[items.length - 1];
    return { items, next_cursor: recs.length > limit && last ? encodeCursor({ after: last.id }) : null };
  }

  async function diffSection(
    id: string,
    section: DiffSection,
    cursor?: string,
    limit?: number,
  ): Promise<ToolOutputs["get_submission_diff"]> {
    await mustGet(id);
    const n = clampLimit(limit, LIMITS.diffSectionPageMax);
    const offset = decodeCursor<{ offset: number }>(cursor)?.offset ?? 0;
    if (!Number.isInteger(offset) || offset < 0) return fail("INVALID_ARGUMENT", "malformed cursor");
    const dir = dirOf(id);
    const files: Record<DiffSection, string> = {
      impacts: dir.reportFile(REPORT_FILES.impacts),
      validation_errors: dir.path("errors.ndjson"),
      warnings: dir.path("warnings.ndjson"),
      probable_duplicates: dir.reportFile(REPORT_FILES.duplicates),
      atypical_endpoints: dir.reportFile(REPORT_FILES.atypical),
      retired: dir.reportFile(REPORT_FILES.retired),
      status_transitions: dir.reportFile(REPORT_FILES.statusTransitions),
    };
    const file = files[section];
    if (file === undefined) return fail("INVALID_ARGUMENT", `unknown section ${String(section)}`);
    let page: { rows: unknown[]; more: boolean };
    if ((section === "validation_errors" || section === "warnings") && !(await exists(file))) {
      // Open submission: the feedback is still per part.
      const rows: unknown[] = [];
      let index = 0;
      let more = false;
      outer: for (const seq of await dir.partSeqs()) {
        for await (const row of readNdjson(
          dir.partFile(seq, section === "warnings" ? "warnings.ndjson" : "errors.ndjson"),
        )) {
          if (index++ < offset) continue;
          if (rows.length === n) {
            more = true;
            break outer;
          }
          rows.push(row);
        }
      }
      page = { rows, more };
    } else page = await readPage(file, offset, n);
    return {
      items: page.rows as ToolOutputs["get_submission_diff"]["items"],
      next_cursor: page.more ? encodeCursor({ offset: offset + n }) : null,
    };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Review and withdraw

  async function wouldBeOwner(rec: SubmissionRecord): Promise<string> {
    const graph = await getGraph(store, rec.graph_id);
    if (graph) return graph.owner;
    const planFile = dirOf(rec.id).planFile(PLAN_FILES.graph);
    if (await exists(planFile)) return (await readJson<GraphPlan>(planFile)).owner;
    const o = catalog.get(rec.ontology, rec.ontology_version);
    return o.graph.default_owner === "role:steward" ? "role:steward" : rec.team;
  }

  async function review(
    p: Principal,
    id: string,
    decision: "approve" | "reject",
    comment: string,
    hash?: string,
  ): Promise<SubmissionSummary> {
    const queued = await mutex.run(id, async () => {
      const rec = await mustGet(id);
      if (rec.status !== "pending_review")
        return fail("INVALID_STATE", `submission ${id} is ${rec.status}, not pending_review`);
      if (p.kind === "tool") return fail("FORBIDDEN", "tools never review submissions");
      // No self-approval (DESIGN.md 5.7): stewards included. A tool that may act for the reviewer or the reviewer's
      // team speaks for them even when it left on_behalf_of out, so its acts_for counts too.
      const submitter = principalOf(rec.principal);
      const actsForReviewer =
        submitter !== undefined &&
        submitter.kind !== "person" &&
        (submitter.acts_for.includes(p.id) || submitter.acts_for.includes(p.team));
      const own =
        rec.principal === p.id ||
        rec.on_behalf_of_person === p.id ||
        (rec.on_behalf_of_team !== null && rec.on_behalf_of_team === p.team) ||
        actsForReviewer;
      // Solo review mode (DESIGN.md 5.7): on a single workstation the declared person decides his own work and his
      // agent's, on his explicit go, whose words are the decision comment.
      const delegated = own && d.principals.soloReviewer === p.id;
      if (delegated && comment.trim() === "")
        return fail(
          "INVALID_ARGUMENT",
          `${p.id} reviews ${id} on his own go: the decision comment must give the words of that go`,
          undefined,
          'Pass the consultant\'s go in his own words, for example kanopai review <id> approve --go "<words>".',
        );
      if (own && !delegated)
        return fail(
          "FORBIDDEN",
          `${p.id} cannot review submission ${id}: it was made by or on behalf of ${p.id} or its team`,
          undefined,
          `Another person who can review ${rec.graph_id} must decide: its owner, or a steward.`,
        );
      const owner = await wouldBeOwner(rec);
      if (!canReview(p, { id: rec.graph_id, owner }))
        return fail("FORBIDDEN", `only the owner of ${rec.graph_id} (${owner}) or a steward reviews it`);
      const decided = {
        review_mode: delegated ? ("delegated_go" as const) : ("human" as const),
        decided_by: p.id,
        decided_at: iso(),
        decision_comment: comment,
      };
      if (decision === "approve") {
        if (!hash) return fail("INVALID_ARGUMENT", "approve needs the diff_hash you reviewed");
        if (hash !== rec.diff_hash)
          return fail("STALE_DIFF", `the diff of ${id} changed since you reviewed it`, summary(rec));
        const diff = rec.diff_json ? (JSON.parse(rec.diff_json) as GraphDiff) : null;
        if (diff && diff.unknown_anchors.length > 0) {
          const briefs = await lookupNodeBriefs(
            store,
            diff.unknown_anchors.map((a) => anchorNodeId(a)),
          );
          const missing = diff.unknown_anchors.filter((a) => {
            const b = briefs.get(anchorNodeId(a));
            return !b || b.retired;
          });
          if (missing.length > 0)
            return fail("UNKNOWN_ANCHORS", `submission ${id} references anchors that do not exist`, {
              unknown_anchors: missing,
            });
          // The owner created the anchors (VISION 10): the diff the reviewer saw is stale, instruct it again.
          await patchSubmission(store, id, { status: "instructing" });
          queue.push("instruct", id);
          return fail(
            "STALE_DIFF",
            `the anchors of ${id} exist now: it is instructed again, review its new diff`,
            summary({ ...rec, status: "instructing" }),
          );
        }
        const set = { ...decided, status: "approved" as const, approved_diff_hash: hash };
        await patchSubmission(store, id, set);
        queue.push("apply", id);
        return summary({ ...rec, ...set });
      }
      const set = { ...decided, status: "rejected" as const };
      await patchSubmission(store, id, set);
      await notify(
        rec,
        "rejected",
        [rec.principal],
        `Submission ${id} on ${rec.graph_id} was rejected by ${p.id}: ${comment}`,
      );
      await dirOf(id).cleanupTerminal();
      return summary({ ...rec, ...set });
    });
    return queued;
  }

  async function withdraw(p: Principal, id: string): Promise<SubmissionSummary> {
    return mutex.run(id, async () => {
      const rec = await mustGet(id);
      if (rec.principal !== p.id) return fail("FORBIDDEN", "only the submitter withdraws a submission");
      if (!["open", "instructing", "pending_review", "approved"].includes(rec.status))
        return fail("INVALID_STATE", `submission ${id} is ${rec.status}: it can no longer be withdrawn`);
      await patchSubmission(store, id, { status: "withdrawn" });
      if (queue.position(id) !== 0) await dirOf(id).cleanupTerminal();
      return summary({ ...rec, status: "withdrawn" });
    });
  }

  async function resume(): Promise<void> {
    const recs = await submissionsByStatus(store, ["instructing", "approved", "applying"]);
    // An interrupted apply finishes first, so nothing is instructed or applied against its half-written graph (5.9);
    // the others keep the order in which they entered the queue: closing for instructing, approval for approved.
    const entered = (r: SubmissionRecord) => (r.status === "approved" ? r.decided_at : r.closed_at) ?? r.created_at;
    const rank = (r: SubmissionRecord) => (r.status === "applying" ? 0 : 1);
    const ordered = [...recs].sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (entered(a) < entered(b) ? -1 : entered(a) > entered(b) ? 1 : 0) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    for (const r of ordered) {
      if (queue.has(r.id)) continue;
      queue.push(r.status === "instructing" ? "instruct" : "apply", r.id);
    }
  }

  return {
    store,
    catalog,
    principals: d.principals,
    principalOf,
    now,
    log,
    lookupBatch,
    open,
    append,
    close,
    submitWith,
    waitDone,
    validateDelta: (p, h, items) => validateDelta({ store, catalog, lookupBatch }, p, h, items),
    get,
    list,
    diffSection,
    review,
    withdraw,
    resume,
    idle: () => queue.idle(),
    queueLength: () => queue.length(),
    mustGet,
  };
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
