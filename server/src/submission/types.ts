// Internal types of the submission module.
import type {
  AppendResult,
  DeltaItem,
  DiffSection,
  Page,
  Principal,
  SubmissionHeader,
  SubmissionSummary,
  ToolInputs,
  ToolOutputs,
  ValidationReport,
} from "../contract/index.ts";
import type { PrincipalRegistry } from "../core/index.ts";
import type { Catalog } from "../ontology/index.ts";
import type { Store, SubmissionRecord } from "../store/index.ts";
import type { SubmissionServiceDeps } from "./index.ts";
import type { OpenOptions } from "./service.ts";

export interface InternalDeps extends SubmissionServiceDeps {
  /** Test hook called before every apply transaction: throwing simulates a crash in the middle of apply. */
  beforeBatch?: (step: string, offset: number) => void;
}

/** What governance, catalog sync and the seed build on: the service plus kernel-built submissions. */
export interface ServiceCore {
  store: Store;
  catalog: Catalog;
  principals: PrincipalRegistry;
  principalOf(id: string): Principal | undefined;
  now: () => Date;
  log: (message: string, data?: Record<string, unknown>) => void;
  lookupBatch: number;
  open(p: Principal, h: SubmissionHeader, opts?: OpenOptions): Promise<ToolOutputs["submission_open"]>;
  append(p: Principal, submissionId: string, seq: number, items: DeltaItem[]): Promise<AppendResult>;
  close(p: Principal, submissionId: string): Promise<SubmissionSummary>;
  /** open + append + close, then waits up to waitMs (null: until the queue is done with it). */
  submitWith(
    p: Principal,
    h: SubmissionHeader,
    items: DeltaItem[],
    waitMs: number | null,
    opts?: OpenOptions,
  ): Promise<ToolOutputs["submit"]>;
  waitDone(submissionId: string, waitMs: number | null): Promise<void>;
  validateDelta(p: Principal, h: SubmissionHeader, items: DeltaItem[]): Promise<ValidationReport>;
  get(submissionId: string): Promise<ToolOutputs["get_submission"]>;
  list(f: ToolInputs["list_submissions"], caller: Principal): Promise<Page<SubmissionSummary>>;
  diffSection(
    submissionId: string,
    section: DiffSection,
    cursor?: string,
    limit?: number,
  ): Promise<ToolOutputs["get_submission_diff"]>;
  review(
    p: Principal,
    submissionId: string,
    decision: "approve" | "reject",
    comment: string,
    diffHash?: string,
  ): Promise<SubmissionSummary>;
  withdraw(p: Principal, submissionId: string): Promise<SubmissionSummary>;
  resume(): Promise<void>;
  idle(): Promise<void>;
  queueLength(): number;
  mustGet(submissionId: string): Promise<SubmissionRecord>;
}
