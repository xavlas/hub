// Assembles the submission service from its core and the governance operations.
import { LIMITS } from "../contract/index.ts";
import { governanceOps } from "./governance.ts";
import type { SubmissionService } from "./index.ts";
import { createCore } from "./service.ts";
import type { InternalDeps } from "./types.ts";

/** createSubmissionService with the internal test hooks of InternalDeps. */
export function createSubmissionServiceWith(d: InternalDeps): SubmissionService {
  const core = createCore(d);
  const gov = governanceOps(core);
  return {
    open: (p, h) => core.open(p, h),
    append: core.append,
    close: core.close,
    submit: (p, h, items, waitMs) => core.submitWith(p, h, items, waitMs ?? LIMITS.submitWaitMs),
    validateDelta: core.validateDelta,
    get: core.get,
    list: core.list,
    diffSection: core.diffSection,
    review: core.review,
    withdraw: core.withdraw,
    propose: gov.propose,
    recordInstruction: gov.recordInstruction,
    decideProposal: gov.decideProposal,
    syncCatalog: gov.syncCatalog,
    seed: gov.seed,
    resume: core.resume,
    idle: core.idle,
    waitDone: core.waitDone,
    queueLength: core.queueLength,
  };
}
