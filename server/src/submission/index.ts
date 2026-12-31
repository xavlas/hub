// M4 submission: staging, instruction, diff, review, apply, queue, resume, governance, catalog sync, seed.
import type {
  AppendResult,
  DeltaItem,
  DiffSection,
  GraphDiff,
  Page,
  Principal,
  ReviewReason,
  SubmissionHeader,
  SubmissionSummary,
  ToolInputs,
  ToolOutputs,
  ValidationReport,
} from "../contract/index.ts";
import type { PrincipalRegistry } from "../core/index.ts";
import type { Catalog } from "../ontology/index.ts";
import type { Store } from "../store/index.ts";
import { createSubmissionServiceWith } from "./create.ts";
import { computeReview as computeReviewRule, diffHash as hashOfDiff } from "./review.ts";

export interface SubmissionServiceDeps {
  store: Store;
  catalog: Catalog;
  principals: PrincipalRegistry;
  /** $KANOPAI_DATA; submissions live under <dataDir>/submissions/<id>/. */
  dataDir: string;
  now?: () => Date;
  /** Rows per apply transaction, default LIMITS.writeBatch. */
  writeBatch?: number;
  /** Ids per lookup query, default LIMITS.lookupBatch. */
  lookupBatch?: number;
  log?: (message: string, data?: Record<string, unknown>) => void;
}
export interface SubmissionService {
  open(p: Principal, h: SubmissionHeader): Promise<ToolOutputs["submission_open"]>;
  append(p: Principal, submissionId: string, seq: number, items: DeltaItem[]): Promise<AppendResult>;
  close(p: Principal, submissionId: string): Promise<SubmissionSummary>;
  /** open + append + close; waits for the instruction up to waitMs (default LIMITS.submitWaitMs). */
  submit(p: Principal, h: SubmissionHeader, items: DeltaItem[], waitMs?: number): Promise<ToolOutputs["submit"]>;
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
  propose(p: Principal, i: ToolInputs["propose"]): Promise<ToolOutputs["propose"]>;
  recordInstruction(
    p: Principal,
    i: ToolInputs["record_proposal_instruction"],
  ): Promise<ToolOutputs["record_proposal_instruction"]>;
  decideProposal(p: Principal, i: ToolInputs["decide_proposal"]): Promise<ToolOutputs["decide_proposal"]>;
  /** Startup: one ontology_release per loaded catalog file whose sha256 is not recorded yet (section 5.11). */
  syncCatalog(): Promise<{ submitted: number }>;
  /** Dev seed (section 5.11): submits the missing anchors of the file, approved by the reviewer steward when given. */
  seed(
    file: string,
    principalId: string,
    reviewerId?: string,
  ): Promise<{ submission_id: string | null; anchors: number }>;
  /** Startup: re-instructs instructing submissions, resumes approved and applying ones. */
  resume(): Promise<void>;
  /** Resolves when the queue is empty (tests, CLI). */
  idle(): Promise<void>;
  /** Resolves when the queue has finished with this submission (instructed, or applied once granted), or after waitMs. */
  waitDone(submissionId: string, waitMs: number | null): Promise<void>;
  queueLength(): number;
}

export function createSubmissionService(d: SubmissionServiceDeps): SubmissionService {
  return createSubmissionServiceWith(d);
}
/** The auto-approval rule of section 5.6, pure. */
export function computeReview(i: {
  validation_errors: number;
  always_review: boolean;
  unknown_anchors: number;
  breaks_elsewhere: number;
  introduced_contradictions: number;
  removes_other_contributors: number;
  ontology_version_change: boolean;
}): { required: boolean; reasons: ReviewReason[] } {
  return computeReviewRule(i);
}
/** sha256 of the canonical diff without submission_id, instructed_at_seq and review (section 5.5). */
export function diffHash(d: GraphDiff): string {
  return hashOfDiff(d);
}
