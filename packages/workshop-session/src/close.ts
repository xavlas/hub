// The closure of a session: the batch of buildBatch sent in order through an injected MCP call, with the resume rules
// of a closure that stopped (docs/DECISIONS.md 11.7, producers/workshop/README.md "What close sends").
import { type BatchOptions, buildBatch, evidenceHeader, readBatchContext } from "./batch.ts";
import type { Session } from "./session.ts";
import {
  DEFAULT_SEND,
  type McpCall,
  SETTLED,
  type SendHooks,
  type SendSettings,
  sendSubmission,
  waitForSubmission,
} from "./submit.ts";

/**
 * closed: every submission applied, the session is closed. valid: a dry run found the whole batch valid. stopped_*:
 * the batch stopped at that submission (pending_review: it waits for the steward; invalid: validate_delta refused it;
 * failed: any other status, or rejected/withdrawn just sent). already_closed: nothing was done.
 */
export type CloseOutcome = "closed" | "valid" | "pending_review" | "invalid" | "failed" | "already_closed";

export interface CloseHooks extends SendHooks {
  /** Called after every change of the session (a submission recorded, a status re-read, the closure): persist it. */
  save?: (s: Session) => void | Promise<void>;
}

export interface CloseInput {
  options: BatchOptions;
  dryRun?: boolean;
  settings?: Partial<SendSettings>;
  /** The time of the closure (closed_at); now when absent. */
  now?: () => string;
}

/**
 * Sends the batch in order and stops at the first submission that is invalid, fails or waits for review (product
 * owner, 2026-10-16: the human evidence of the "yes" answers never reaches the other graphs before the steward has
 * decided on the session that carries them). Every submission sent is recorded in session.batch, so a closure run
 * again resumes: a submission recorded applied is skipped; one recorded pending_review is re-read with
 * get_submission (applied: the batch goes on; still waiting: it stops again; rejected or anything else: it is sent
 * again, once the consultant has corrected the answers). The session is closed only once every submission is applied.
 * The batch is built from what readBatchContext reads first (the re-asked question nodes, the evidence an arbitration
 * overrules). The session is mutated in place.
 */
export async function closeSession(
  s: Session,
  call: McpCall,
  input: CloseInput,
  hooks: CloseHooks = {},
): Promise<CloseOutcome> {
  if (s.state === "closed") return "already_closed";
  const log = hooks.log ?? (() => undefined);
  const save = async () => {
    await hooks.save?.(s);
  };
  const dryRun = input.dryRun === true;
  const settings: SendSettings = { ...DEFAULT_SEND, ...input.settings };
  const batch = buildBatch(s, input.options, await readBatchContext(s, call, input.options));
  const sends = [batch.workshop];
  for (const part of batch.evidence) {
    const g = await call("get_graph", { graph_id: part.graph });
    sends.push({
      header: evidenceHeader(s, part, `${g.ontology}@${g.ontology_version}`, input.options.onBehalfOf),
      items: part.items,
    });
  }
  log(
    `closing ${s.id}: ${sends.length} submission${sends.length === 1 ? "" : "s"} (${sends.map((x) => x.header.graph).join(", ")})`,
  );
  let outcome: CloseOutcome = dryRun ? "valid" : "closed";
  for (const send of sends) {
    const graph = send.header.graph;
    const prior = s.batch.find((b) => b.graph === graph);
    if (prior && (prior.status === "applied" || prior.status === "pending_review")) {
      let status = prior.status;
      if (status === "pending_review") {
        let current = await call("get_submission", { submission_id: prior.submission_id });
        if (!SETTLED.has(current.status)) {
          // Approved a moment ago: the hub is still applying it. Waiting is right; sending it again would apply the
          // same items twice under a second submission id.
          log(`-- ${graph}: ${prior.submission_id} is ${current.status}; waiting for it to settle`);
          current = await waitForSubmission(call, prior.submission_id, settings.timeoutSeconds, settings.pollSeconds);
        }
        status = current.status;
        if (status !== prior.status) {
          s.batch = s.batch.map((b) => (b === prior ? { ...b, status } : b));
          await save();
        }
      }
      if (status === "applied") {
        log(`-- ${graph}: already applied as ${prior.submission_id}`);
        continue;
      }
      if (status === "pending_review") {
        log(`-- ${graph}: ${prior.submission_id} still waits for review`);
        outcome = "pending_review";
        break;
      }
      log(`-- ${graph}: ${prior.submission_id} was ${status}; the submission is sent again`);
    }
    const r = await sendSubmission(call, send, settings, dryRun, hooks);
    if (r.id !== null) {
      s.batch = [
        ...s.batch.filter((b) => b.graph !== graph),
        { graph, submission_id: r.id, status: r.status, review_reasons: r.reasons },
      ];
      await save();
    }
    if (r.status === "invalid" || r.status === "pending_review") {
      outcome = r.status;
      break;
    }
    if (r.status !== "applied" && r.status !== "valid") {
      outcome = "failed";
      break;
    }
  }
  if (outcome === "closed") {
    s.state = "closed";
    s.closed_at = input.now?.() ?? new Date().toISOString();
    await save();
  }
  return outcome;
}
