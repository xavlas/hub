// M1 core: ids and hashing, meta-ontology engine, principals and rights, errors. Pure: no I/O except loadPrincipals.
// Interface: docs/DESIGN.md section 11.2 (M1); other modules import the core through this file only.
export { canonicalJson, sha256Hex, stableHash } from "./canonical.ts";
export { isKanopaiError, KanopaiError, toToolError } from "./errors.ts";
export {
  anchorNodeId,
  canonRef,
  classOfLinkId,
  defaultLinkKey,
  eventId,
  evidenceId,
  isNodeId,
  linkId,
  newGovernanceKey,
  newSubmissionId,
  nodeId,
  parseAnchorId,
  refToId,
} from "./ids.ts";
export type { DerivedState, EvidenceFact, Resolution, StateInput } from "./meta.ts";
export {
  arbitrationOf,
  arbitrationProps,
  canBeRealized,
  codeChangedOnly,
  computeConfidence,
  deriveState,
  deriveStatus,
  downOne,
  effectiveFamily,
  endpointStateAfter,
  explain,
  hasContraryEvidence,
  isRealizationUnverified,
  isRealizer,
  levelBasis,
  linkRealizes,
  maxConfidence,
  minConfidence,
  NEXT_STEPS,
  rank,
  realizedBy,
  storedArbitration,
  supportFamily,
  worstLinkState,
} from "./meta.ts";
export type { PrincipalRegistry } from "./principals.ts";
export {
  canReview,
  canWriteGraph,
  familyAllowed,
  globMatch,
  hasRole,
  loadPrincipals,
  mayActFor,
  parsePrincipals,
  SYSTEM_PRINCIPAL,
} from "./principals.ts";
