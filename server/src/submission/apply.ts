// Apply (DESIGN.md 5.8): executes the plan in batches of writeBatch rows, one write transaction each, recording
// progress in the same transaction so a restart resumes at the first unfinished batch. Every write is idempotent.
import type { RelationClass } from "../contract/index.ts";
import { RELATION_CLASSES } from "../contract/index.ts";
import { eventId } from "../core/index.ts";
import type { EventRow, GraphRecord, Store, SubmissionRecord } from "../store/index.ts";
import {
  applyBatch,
  finishApply,
  recountGraph,
  retireLinks,
  retireNodes,
  setLinkProps,
  setNodeProps,
  startApply,
  updateEvidence,
  writeEvents,
  writeEvidence,
  writeLinks,
  writeNodes,
} from "../store/index.ts";
import type {
  EventPlanLine,
  EvidencePlanLine,
  EvidenceUpdatePlanLine,
  GraphPlan,
  LinkPlanLine,
  NodePlanLine,
  NotificationPlan,
  RetirePlanLine,
  SetPlanLine,
} from "./plan.ts";
import { AT, clean, stamp } from "./plan.ts";
import type { SubmissionDir } from "./staging.ts";
import { exists, PLAN_FILES, readBatches, readJson, writeJsonAtomic } from "./staging.ts";

export const APPLY_STEPS: readonly string[] = [
  "start",
  "evidence",
  "nodes",
  ...RELATION_CLASSES.map((c) => `links-${c}`),
  "retire",
  "post-nodes",
  ...RELATION_CLASSES.map((c) => `post-links-${c}`),
  "evidence-updates",
  "events",
  "notify",
  "finish",
];

export interface ApplyEnv {
  store: Store;
  writeBatch: number;
  now: () => Date;
  /** Test hook: called before each batch transaction (crash simulation). */
  beforeBatch?: (step: string, offset: number) => void;
}

/** The notifications written at apply (section 5.10), deterministic so a resumed apply writes each once. */
export function applyNotifications(rec: SubmissionRecord, plan: GraphPlan, versionAfter: number): NotificationPlan[] {
  const out: NotificationPlan[] = [];
  if (rec.review_mode === "auto") {
    out.push({
      topic: "auto_approved",
      audience: plan.owner,
      message: `Submission ${rec.id} "${rec.title}" on ${rec.graph_id} broke nothing and was approved automatically (graph version ${versionAfter}).`,
    });
  }
  out.push({
    topic: "applied",
    audience: plan.submitter,
    message: `Submission ${rec.id} on ${rec.graph_id} was applied (graph version ${versionAfter}).`,
  });
  for (const g of plan.impacted) {
    out.push({
      topic: "impacted_by",
      audience: g.owner,
      graph_id: g.graph_id,
      message: `Submission ${rec.id} on ${rec.graph_id} changed elements of your graph ${g.graph_id}; get_submission_diff("${rec.id}", "impacts") lists them.`,
    });
  }
  return out;
}

export function notificationRow(
  rec: Pick<SubmissionRecord, "id" | "graph_id" | "principal">,
  n: NotificationPlan,
  at: string,
  graphId: string = rec.graph_id,
): EventRow {
  const occurrence = n.occurrence === undefined ? "" : `:${n.occurrence}`;
  const id = eventId(rec.id, rec.id, "notification", `${n.topic}:${n.audience}:${graphId}${occurrence}`);
  return {
    id,
    props: clean({
      id,
      element_id: rec.id,
      element_kind: "submission",
      graph_id: graphId,
      submission_id: rec.id,
      at,
      kind: "notification",
      reason: n.message,
      principal: rec.principal,
      audience: n.audience,
      topic: n.topic,
    }),
  };
}

function stampGraph(g: GraphRecord, at: string): GraphRecord {
  return { ...g, created_at: g.created_at === AT ? at : g.created_at };
}

/** The apply timestamp is fixed at the first start, so a resumed apply stamps every row alike. */
async function applyAt(dir: SubmissionDir, now: () => Date): Promise<string> {
  const file = dir.planFile("apply-at.json");
  if (await exists(file)) return (await readJson<{ at: string }>(file)).at;
  const at = now().toISOString();
  await writeJsonAtomic(file, { at });
  return at;
}

export async function applyPlan(
  env: ApplyEnv,
  rec: SubmissionRecord,
  dir: SubmissionDir,
): Promise<{ version: number; seq: number }> {
  const plan = await readJson<GraphPlan>(dir.planFile(PLAN_FILES.graph));
  const at = await applyAt(dir, env.now);
  const sid = rec.id;
  const s = env.store;
  const resumeStep = rec.apply_step ?? null;
  let start = resumeStep === null ? 0 : APPLY_STEPS.indexOf(resumeStep);
  if (start < 0) start = 0;
  let result = { version: 0, seq: 0 };

  const batches = async <T>(
    step: string,
    file: string,
    offset: number,
    write: (tx: Parameters<Parameters<typeof applyBatch>[2]>[0], rows: T[]) => Promise<void>,
  ): Promise<void> => {
    let done = offset;
    for await (const rows of readBatches<T>(dir.planFile(file), env.writeBatch, offset)) {
      env.beforeBatch?.(step, done);
      done += rows.length;
      await applyBatch(s, { submissionId: sid, step, offset: done }, (tx) => write(tx, rows));
    }
  };

  for (let i = start; i < APPLY_STEPS.length; i++) {
    const step = APPLY_STEPS[i] as string;
    const offset = step === resumeStep ? (rec.apply_offset ?? 0) : 0;
    if (step === "start") {
      if (offset > 0) continue;
      env.beforeBatch?.(step, 0);
      await applyBatch(s, { submissionId: sid, step, offset: 1 }, (tx) =>
        startApply(tx, stampGraph(plan.graph, at), sid),
      );
    } else if (step === "evidence") {
      await batches<EvidencePlanLine>(step, PLAN_FILES.evidence, offset, (tx, rows) =>
        writeEvidence(
          tx,
          rows.map((r) => ({ id: r.id, props: stamp(r.props, at) })),
        ),
      );
    } else if (step === "nodes") {
      await batches<NodePlanLine>(step, PLAN_FILES.nodes, offset, (tx, rows) =>
        writeNodes(
          tx,
          rows.map((r) => ({ id: r.id, anchor: r.anchor, props: stamp(r.props, at) })),
        ),
      );
    } else if (step.startsWith("links-")) {
      const cls = step.slice("links-".length) as RelationClass;
      await batches<LinkPlanLine>(step, PLAN_FILES.links(cls), offset, (tx, rows) =>
        writeLinks(
          tx,
          cls,
          rows.map((r) => ({ id: r.id, source_id: r.source_id, target_id: r.target_id, props: stamp(r.props, at) })),
        ),
      );
    } else if (step === "retire") {
      await batches<RetirePlanLine>(step, PLAN_FILES.retire, offset, async (tx, rows) => {
        const nodes = rows.filter((r) => r.kind === "node");
        if (nodes.length > 0)
          await retireNodes(
            tx,
            nodes.map((r) => r.id),
            sid,
            at,
            nodes.map((r) => r.cause ?? null),
          );
        for (const cls of RELATION_CLASSES) {
          const links = rows.filter((r) => r.kind === "link" && r.class === cls);
          if (links.length > 0)
            await retireLinks(
              tx,
              cls,
              links.map((r) => r.id),
              sid,
              at,
              links.map((r) => r.cause ?? null),
            );
        }
      });
    } else if (step === "post-nodes") {
      await batches<SetPlanLine>(step, PLAN_FILES.postNodes, offset, (tx, rows) =>
        setNodeProps(
          tx,
          rows.map((r) => ({ id: r.id, set: stamp(r.set, at) })),
        ),
      );
    } else if (step.startsWith("post-links-")) {
      const cls = step.slice("post-links-".length) as RelationClass;
      await batches<SetPlanLine>(step, PLAN_FILES.postLinks(cls), offset, (tx, rows) =>
        setLinkProps(
          tx,
          cls,
          rows.map((r) => ({ id: r.id, set: stamp(r.set, at) })),
        ),
      );
    } else if (step === "evidence-updates") {
      await batches<EvidenceUpdatePlanLine>(step, PLAN_FILES.evidenceUpdates, offset, (tx, rows) =>
        updateEvidence(tx, rows),
      );
    } else if (step === "events") {
      await batches<EventPlanLine>(step, PLAN_FILES.events, offset, (tx, rows) =>
        writeEvents(
          tx,
          rows.map((r) => ({ id: r.id, props: stamp(r.props, at) })),
        ),
      );
    } else if (step === "notify") {
      if (offset > 0) continue;
      const versionAfter = (plan.graph.version ?? 0) + 1;
      const rows: EventRow[] = [];
      for (const n of applyNotifications(rec, plan, versionAfter)) rows.push(notificationRow(rec, n, at, n.graph_id));
      env.beforeBatch?.(step, 0);
      await applyBatch(s, { submissionId: sid, step, offset: rows.length }, (tx) => writeEvents(tx, rows));
    } else if (step === "finish") {
      const counts = await recountGraph(s, rec.graph_id);
      env.beforeBatch?.(step, 0);
      await applyBatch(s, { submissionId: sid, step, offset: 1 }, async (tx) => {
        result = await finishApply(tx, {
          graphId: rec.graph_id,
          graphSet: stamp(plan.set, at),
          counts,
          submissionId: sid,
          at,
        });
      });
    }
  }
  return result;
}
