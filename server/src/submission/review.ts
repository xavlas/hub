// The auto-approval rule (DESIGN.md 5.6) and the diff hash the reviewer approves (5.5, 5.7). Pure.
import type { GraphDiff, Impact, ProbableDuplicate, ReviewReason, ValidationError } from "../contract/index.ts";
import { canonicalJson, sha256Hex } from "../core/index.ts";

export interface ReviewInput {
  validation_errors: number;
  always_review: boolean;
  unknown_anchors: number;
  breaks_elsewhere: number;
  introduced_contradictions: number;
  removes_other_contributors: number;
  ontology_version_change: boolean;
}

/** Reasons are listed in the order of REVIEW_REASONS; review is not required exactly when there is none. */
export function computeReview(i: ReviewInput): { required: boolean; reasons: ReviewReason[] } {
  const reasons: ReviewReason[] = [];
  if (i.validation_errors > 0) reasons.push("validation_errors");
  if (i.always_review) reasons.push("always_review");
  if (i.unknown_anchors > 0) reasons.push("unknown_anchors");
  if (i.breaks_elsewhere > 0) reasons.push("breaks_elsewhere");
  if (i.introduced_contradictions > 0) reasons.push("introduces_contradiction");
  if (i.removes_other_contributors > 0) reasons.push("removes_other_contributors");
  if (i.ontology_version_change) reasons.push("ontology_version_change");
  return { required: reasons.length > 0, reasons };
}

const byString =
  <T>(key: (t: T) => string) =>
  (a: T, b: T): number => {
    const ka = key(a);
    const kb = key(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  };

export const impactKey = (i: Impact): string => `${i.link_id}\u0000${i.endpoint}`;
export const duplicateKey = (d: ProbableDuplicate): string => `${d.key}\u0000${d.existing_id}`;
export const errorKey = (e: ValidationError): string =>
  `${String(e.seq ?? -1).padStart(10, "0")}\u0000${String(e.index ?? -1).padStart(10, "0")}\u0000${e.code}\u0000${e.path}`;

/**
 * The hashed part of a diff: without submission_id, instructed_at_seq and review, with every sample sorted, so the
 * hash depends on the content only (the same instruction over the same state gives the same hash).
 */
export function hashedDiff(d: GraphDiff): unknown {
  const { submission_id: _s, instructed_at_seq: _q, review: _r, ...rest } = d;
  return {
    ...rest,
    unknown_anchors: [...d.unknown_anchors].sort(),
    breaks_elsewhere: { ...d.breaks_elsewhere, sample: [...d.breaks_elsewhere.sample].sort(byString(impactKey)) },
    probable_duplicates: {
      ...d.probable_duplicates,
      sample: [...d.probable_duplicates.sample].sort(byString(duplicateKey)),
    },
    completeness: [...d.completeness]
      .map((c) => ({ ...c, sample: [...c.sample].sort() }))
      .sort(byString((c) => c.constraint)),
    validation: { ...d.validation, sample: [...d.validation.sample].sort(byString(errorKey)) },
  };
}

export function diffHash(d: GraphDiff): string {
  return sha256Hex(canonicalJson(hashedDiff(d)));
}
