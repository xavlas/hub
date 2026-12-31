// M3 store: Neo4j drivers, schema, reader user, row types, apply writes, instruction lookups, submission records.
// Public entry of the module (DESIGN.md 11.2); other modules import only from here.
export {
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
} from "./apply.ts";
export {
  type BoundedRows,
  connect,
  explainLayer,
  type LayerValue,
  type PlanOperator,
  readKernel,
  readLayer,
  runLayerBounded,
  runRead,
  writeTx,
} from "./driver.ts";
export {
  contradictsFacts,
  countForeignLinks,
  findEvidenceTargeting,
  findProbableDuplicates,
  fragileFacts,
  getGraph,
  getGraphs,
  graphsScopedOn,
  graphsWithScope,
  loadEvidenceFacts,
  lookupElements,
  lookupNodeBriefs,
  streamForeignLinks,
  streamScopeIds,
} from "./lookups.ts";
export { toPlain } from "./plain.ts";
export { toSubmissionSummary } from "./records.ts";
export { ensureHub, ensureReaderUser, ensureSchema, hubSeq } from "./schema.ts";
export {
  getSubmission,
  lastReplaceSubmission,
  listSubmissionRecords,
  patchSubmission,
  saveSubmission,
  submissionsByStatus,
} from "./submissions.ts";
export type {
  ApplyProgress,
  EventRow,
  EvidenceRow,
  EvidenceUpdateRow,
  ForeignLink,
  GraphRecord,
  LinkRow,
  NodeBrief,
  NodeRow,
  SchemaReport,
  SetRow,
  Store,
  StoreConfig,
  StoredElement,
  SubmissionRecord,
} from "./types.ts";
