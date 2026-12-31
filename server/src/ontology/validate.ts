// Local validation (docs/DESIGN.md sections 3.1, 5.1 to 5.3): header checks, item checks, endpoint checks.
// Nothing here reads the database; endpoint existence and types come from the instruction (M4).
import {
  AGENT_VERDICTS,
  ANCHORS_GRAPH_ID,
  type DeltaItem,
  EVIDENCE_FAMILIES,
  type EvidenceSpec,
  GAP_REASONS,
  LIMITS,
  PRINCIPAL_KINDS,
  type Principal,
  RESERVED_PROPERTIES,
  type RelationClass,
  type Role,
  type SubmissionHeader,
  type ValidationError,
  type ValidationWarning,
} from "../contract/index.ts";
import { hasRole, KanopaiError, parseAnchorId } from "../core/index.ts";
import { NAME_RE } from "./grammar.ts";
import { suggestAttribute } from "./hashes.ts";
import {
  ANCHORS_ONTOLOGY,
  GRAPH_ID_RE,
  GRAPH_SUFFIX_RE,
  parseOntologyRef,
  scopePattern,
  UNRESOLVED_ANCHOR,
} from "./loader.ts";
import type { AttributeDef, Catalog, EndpointSpec, LinkTypeDef, NodeTypeDef, Ontology } from "./types.ts";

export interface ItemContext {
  ontology: Ontology;
  catalog: Catalog;
  graphId: string;
  seq: number | null;
  index: number | null;
  evidenceCatalog: Readonly<Record<string, EvidenceSpec>>;
  principal: Principal;
  /** True when the principal has role importer and the header has imported_from. */
  importing: boolean;
}

const RESERVED = new Set<string>(RESERVED_PROPERTIES);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;
const MAX_LIST_IN_MESSAGE = 12;

const patterns = new Map<string, RegExp>();
/** validateItem runs once per item (661k for pilot): compile each natural key pattern once. */
function patternOf(source: string): RegExp {
  let re = patterns.get(source);
  if (!re) {
    re = new RegExp(source, "u");
    patterns.set(source, re);
  }
  return re;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function names(list: Iterable<string>): string {
  const all = [...list];
  return all.length > MAX_LIST_IN_MESSAGE
    ? `${all.slice(0, MAX_LIST_IN_MESSAGE).join(", ")}, ... (${all.length})`
    : all.join(", ");
}

export function linkClass(o: Ontology, linkType: string): RelationClass {
  const lt = o.link_types[linkType];
  if (!lt) {
    throw new KanopaiError(
      "VALIDATION_FAILED",
      `unknown link type "${linkType}" in ontology ${o.ref}`,
      "get_ontology lists the link types and their relation class.",
    );
  }
  return lt.class;
}

/** The id the scope gives to a graph of the ontology: id_pattern filled, without a many_per_scope suffix. */
export function graphIdFor(o: Ontology, scope: readonly string[]): string {
  const byType = new Map<string, string>();
  for (const a of scope) {
    const p = parseAnchorId(a);
    if (p) byType.set(p.type, p.slug);
  }
  return scopePattern(o.graph.id_pattern).replace(/\{([^}]*)\}/g, (_m, type: string) => {
    const slug = byType.get(type);
    if (slug === undefined) {
      throw new KanopaiError(
        "INVALID_ARGUMENT",
        `the scope has no anchor of type ${type}, needed by the graph id pattern "${o.graph.id_pattern}"`,
        `A graph of ${o.name} is scoped on one anchor of each type: ${o.graph.scope_anchor_types.join(", ") || "none"}.`,
      );
    }
    return slug;
  });
}

/**
 * Whether a graph of the scope whose id is scopeId (graphIdFor) may be named graphId: that id, or for an ontology of
 * cardinality many_per_scope that id followed by "-<suffix>" ("database/toyapp-audit" for "database/toyapp").
 */
export function graphIdFits(o: Ontology, scopeId: string, graphId: string): boolean {
  if (graphId === scopeId) return true;
  return (
    o.graph.cardinality === "many_per_scope" &&
    graphId.startsWith(`${scopeId}-`) &&
    GRAPH_SUFFIX_RE.test(graphId.slice(scopeId.length + 1))
  );
}

/** How the graph ids of a scope are written, for messages: "database/toyapp" or "database/toyapp[-<suffix>]". */
export function graphIdShape(o: Ontology, scopeId: string): string {
  return o.graph.cardinality === "many_per_scope" ? `${scopeId}[-<suffix>]` : scopeId;
}

// ---------------------------------------------------------------------------------------------------------------
// Header

export function validateHeader(h: SubmissionHeader, catalog: Catalog, principal: Principal): ValidationError[] {
  const errors: ValidationError[] = [];
  const add = (code: string, path: string, message: string, hint: string) =>
    errors.push({ seq: null, index: null, key: null, code, path, message, hint });

  const graphOk = typeof h.graph === "string" && GRAPH_ID_RE.test(h.graph);
  if (!graphOk) {
    add(
      "invalid_graph_id",
      "header.graph",
      `"${String(h.graph)}" is not a graph id`,
      'A graph id is like "technical/pilot": ^[a-z][a-z0-9_-]*(/[a-z0-9][a-z0-9._-]*)?$.',
    );
  }
  if (typeof h.title !== "string" || h.title.trim() === "") {
    add("invalid_title", "header.title", "the submission has no title", "Give a short title saying what is submitted.");
  }

  let o: Ontology | null = null;
  try {
    const { name, version } = parseOntologyRef(String(h.ontology));
    if (catalog.has(name, version)) o = catalog.get(name, version);
    else {
      add(
        "unknown_ontology",
        "header.ontology",
        `${h.ontology} is not in the catalog`,
        "get_catalog lists the ontologies and versions; propose a new one with propose.",
      );
    }
  } catch {
    add(
      "unknown_ontology",
      "header.ontology",
      `"${String(h.ontology)}" is not an ontology reference`,
      'Write "<ontology>@<version>", for example "technical@1.0.0".',
    );
  }

  if (h.scope !== undefined) {
    if (!Array.isArray(h.scope)) {
      add("invalid_scope", "header.scope", "scope is a list of anchor ids", 'For example ["application:pilot"].');
    } else {
      h.scope.forEach((a, i) => {
        if (typeof a !== "string" || !parseAnchorId(a)) {
          add(
            "invalid_scope",
            `header.scope.${i}`,
            `"${String(a)}" is not an anchor id`,
            'Write "<anchor_type>:<slug>".',
          );
        }
      });
    }
  }

  if (o) {
    const g = o.graph;
    if (g.cardinality === "single" && graphOk && h.graph !== g.id_pattern) {
      add(
        "graph_id_mismatch",
        "header.graph",
        `ontology ${o.name} has exactly one graph, "${g.id_pattern}"`,
        `Submit to graph "${g.id_pattern}".`,
      );
    }
    if (Array.isArray(h.scope) && h.scope.every((a) => typeof a === "string" && parseAnchorId(a))) {
      const types = h.scope.map((a) => parseAnchorId(a)?.type);
      const expected = [...g.scope_anchor_types].sort();
      if ([...types].sort().join(",") !== expected.join(",")) {
        add(
          "invalid_scope",
          "header.scope",
          `the scope of a ${o.name} graph holds exactly one anchor of each type: ${expected.join(", ") || "none"}`,
          "get_ontology shows graph.scope_anchor_types.",
        );
      } else if ((g.cardinality === "one_per_scope" || g.cardinality === "many_per_scope") && graphOk) {
        const id = graphIdFor(o, h.scope);
        if (!graphIdFits(o, id, h.graph)) {
          add(
            "graph_id_mismatch",
            "header.graph",
            `a ${o.name} graph with this scope has id "${graphIdShape(o, id)}", not "${h.graph}"`,
            g.cardinality === "many_per_scope"
              ? `The graph id follows the pattern "${g.id_pattern}"; a suffix matches ${GRAPH_SUFFIX_RE.source}.`
              : `The graph id follows the pattern "${g.id_pattern}".`,
          );
        }
      }
    }
    const rs = h.replace_scope;
    if (rs !== undefined) {
      if (g.replace === "none") {
        add(
          "replace_not_allowed",
          "header.replace_scope",
          `graphs of ${o.name} are never replaced; submit a pure delta`,
          "Remove replace_scope; use remove items to retire elements.",
        );
      } else if (rs === "graph") {
        // allowed for both "graph" and "anchors"
      } else if (!Array.isArray(rs) || rs.length === 0) {
        add(
          "invalid_replace_scope",
          "header.replace_scope",
          'replace_scope is "graph" or a non-empty list of anchor ids',
          'Use "graph" to replace everything you submitted to this graph.',
        );
      } else if (g.replace === "graph") {
        add(
          "replace_not_allowed",
          "header.replace_scope",
          `graphs of ${o.name} are replaced as a whole only`,
          'Use replace_scope: "graph".',
        );
      } else {
        rs.forEach((a, i) => {
          if (typeof a !== "string" || !parseAnchorId(a)) {
            add(
              "invalid_replace_scope",
              `header.replace_scope.${i}`,
              `"${String(a)}" is not an anchor id`,
              'Write "<anchor_type>:<slug>".',
            );
          }
        });
      }
    }
  }
  if (h.keep_contributions !== undefined) {
    if (typeof h.keep_contributions !== "boolean") {
      add(
        "invalid_keep_contributions",
        "header.keep_contributions",
        "keep_contributions is true or false",
        "Write keep_contributions: true, or omit it.",
      );
    } else if (h.replace_scope === undefined) {
      add(
        "keep_contributions_without_replace",
        "header.keep_contributions",
        "keep_contributions only applies to a replace",
        'Add replace_scope ("graph" or anchor ids), or omit keep_contributions.',
      );
    }
  }

  if (h.evidence_catalog !== undefined) {
    if (!isRecord(h.evidence_catalog)) {
      add(
        "invalid_evidence",
        "header.evidence_catalog",
        "evidence_catalog maps keys to evidence",
        "See describe_contract.",
      );
    } else {
      const importing = h.imported_from !== undefined && hasRole(principal, "importer");
      for (const [k, spec] of Object.entries(h.evidence_catalog)) {
        const base = `header.evidence_catalog.${k}`;
        const problem = evidenceSpecProblem(spec, importing);
        if (problem)
          add("invalid_evidence", problem.path ? `${base}.${problem.path}` : base, problem.message, EVIDENCE_HINT);
        else if (!isRecord(spec.target) || !("uri" in spec.target)) {
          add("shared_evidence_element_target", `${base}.target`, SHARED_ELEMENT_MESSAGE, SHARED_ELEMENT_HINT);
        }
      }
    }
  }

  if (h.imported_from !== undefined && !hasRole(principal, "importer")) {
    add(
      "importer_required",
      "header.imported_from",
      "only principals with role importer may submit an import",
      "Run kanopai import with an importer key, or drop imported_from.",
    );
  } else if (isRecord(h.imported_from) && h.imported_from.owner !== undefined) {
    const owner = h.imported_from.owner;
    if (typeof owner !== "string" || owner.trim() === "") {
      add(
        "invalid_owner",
        "header.imported_from.owner",
        "owner is the non-empty owner of the graph on the source instance",
        "Use the owner written by kanopai export.",
      );
    }
  }
  return errors;
}

// ---------------------------------------------------------------------------------------------------------------
// Items

const EVIDENCE_HINT =
  "Evidence is {family, target: {element: ref} | {uri}, polarity?, citation?, note?, overrules?} or {ref: <evidence_catalog key>}; an add_evidence of family inference by a tool principal may add verdict (unresolvable | resolved) and verdict_note.";
const SHARED_ELEMENT_MESSAGE = "shared evidence (evidence_catalog) must target a {uri}, not an element";
const SHARED_ELEMENT_HINT = "Put evidence that targets an element inline on the item.";

const EVIDENCE_FIELDS = [
  "family",
  "polarity",
  "target",
  "citation",
  "note",
  "overrules",
  "deposited_by",
  "verdict",
  "verdict_note",
];

/**
 * Where a verdict of a second agentic pass may stand (TRIAGE-MAPS-BRIEF decision 3): on an add_evidence, from a tool
 * principal, in an evidence of family inference. null where it may not (shared evidence of the catalog, upserts).
 */
type VerdictPlace = { op: string; principal: Principal } | null;

function verdictProblem(v: Record<string, unknown>, place: VerdictPlace): { path: string; message: string } | null {
  if (v.verdict === undefined) {
    return v.verdict_note === undefined ? null : { path: "verdict_note", message: "verdict_note goes with a verdict" };
  }
  if (!(AGENT_VERDICTS as readonly unknown[]).includes(v.verdict))
    return { path: "verdict", message: `verdict is one of ${AGENT_VERDICTS.join(", ")}` };
  if (v.verdict_note !== undefined && typeof v.verdict_note !== "string")
    return { path: "verdict_note", message: "verdict_note is a string" };
  if (place === null || place.op !== "add_evidence")
    return { path: "verdict", message: "a verdict is carried by an inline evidence of an add_evidence item only" };
  if (place.principal.kind !== "tool")
    return { path: "verdict", message: "a verdict is the record of an agent's pass: a tool principal deposits it" };
  if (v.family !== "inference")
    return { path: "verdict", message: "a verdict is carried by an evidence of family inference" };
  return null;
}

function evidenceSpecProblem(
  v: unknown,
  importing: boolean,
  place: VerdictPlace = null,
): { path: string; message: string } | null {
  if (!isRecord(v)) return { path: "", message: "evidence is an object" };
  for (const k of Object.keys(v)) {
    if (!EVIDENCE_FIELDS.includes(k)) {
      return { path: k, message: `unknown evidence field "${k}"` };
    }
  }
  if (v.deposited_by !== undefined) {
    if (!importing) {
      return {
        path: "deposited_by",
        message: "only an import (role importer, header.imported_from) may carry deposited_by",
      };
    }
    const d = v.deposited_by;
    if (!isRecord(d) || typeof d.principal !== "string" || typeof d.team !== "string" || Object.keys(d).length !== 2) {
      return { path: "deposited_by", message: "deposited_by is {principal, team}" };
    }
  }
  if (!(EVIDENCE_FAMILIES as readonly unknown[]).includes(v.family)) {
    return { path: "family", message: `family must be one of ${EVIDENCE_FAMILIES.join(", ")}` };
  }
  if (v.polarity !== undefined && v.polarity !== "supports" && v.polarity !== "contradicts") {
    return { path: "polarity", message: 'polarity is "supports" or "contradicts"' };
  }
  const t = v.target;
  if (!isRecord(t)) return { path: "target", message: "target is {element: ref} or {uri, section?}" };
  if ("element" in t) {
    if (Object.keys(t).length !== 1) return { path: "target", message: "an element target has only the field element" };
    const p = refProblem(t.element);
    if (p) return { path: "target.element", message: p };
  } else if ("uri" in t) {
    if (typeof t.uri !== "string" || t.uri === "") return { path: "target.uri", message: "uri is a non-empty string" };
    if (t.section !== undefined && typeof t.section !== "string")
      return { path: "target.section", message: "section is a string" };
    if (Object.keys(t).some((k) => k !== "uri" && k !== "section")) {
      return { path: "target", message: "a uri target has only the fields uri and section" };
    }
  } else {
    return { path: "target", message: "target is {element: ref} or {uri, section?}" };
  }
  for (const k of ["citation", "note"] as const) {
    if (v[k] !== undefined && typeof v[k] !== "string") return { path: k, message: `${k} is a string` };
  }
  if (v.overrules !== undefined && (!Array.isArray(v.overrules) || v.overrules.some((x) => typeof x !== "string"))) {
    return { path: "overrules", message: "overrules is a list of evidence ids" };
  }
  return verdictProblem(v, place);
}

/** Shape of a Ref (section 5.1); null when well formed. */
function refProblem(ref: unknown): string | null {
  if (!isRecord(ref)) return "a ref is {key, graph?, link_type?}, {anchor} or {id}";
  const keys = Object.keys(ref);
  if ("id" in ref) {
    if (keys.length !== 1 || typeof ref.id !== "string" || ref.id === "") return "an id ref is {id: <kernel id>} alone";
    return null;
  }
  if ("anchor" in ref) {
    if (keys.length !== 1 || typeof ref.anchor !== "string") return "an anchor ref is {anchor: <anchor id>} alone";
    return parseAnchorId(ref.anchor) ? null : `"${ref.anchor}" is not an anchor id ("<anchor_type>:<slug>")`;
  }
  if ("key" in ref) {
    if (keys.some((k) => k !== "key" && k !== "graph" && k !== "link_type"))
      return "a key ref is {key, graph?, link_type?}";
    if (typeof ref.key !== "string" || ref.key === "") return "key is a non-empty string";
    if (ref.key.length > LIMITS.naturalKeyLength) return `key is longer than ${LIMITS.naturalKeyLength} characters`;
    if (ref.graph !== undefined && (typeof ref.graph !== "string" || !GRAPH_ID_RE.test(ref.graph))) {
      return `"${String(ref.graph)}" is not a graph id`;
    }
    if (ref.link_type !== undefined && (typeof ref.link_type !== "string" || !NAME_RE.test(ref.link_type))) {
      return "link_type is a link type name";
    }
    return null;
  }
  return "a ref is {key, graph?, link_type?}, {anchor} or {id}";
}

type Add = (code: string, path: string, message: string, hint: string) => void;

function checkValue(def: AttributeDef, v: unknown): { code: string; message: string } | null {
  const tooLong = (s: string, max: number | undefined) =>
    max !== undefined && s.length > max ? { code: "too_long", message: `longer than ${max} characters` } : null;
  const wrong = { code: "invalid_attribute_type", message: `expected ${def.type}` };
  switch (def.type) {
    case "string":
      return typeof v === "string" ? tooLong(v, def.max_length) : wrong;
    case "text":
      return typeof v === "string" ? tooLong(v, def.max_length ?? LIMITS.textLength) : wrong;
    case "integer":
      return Number.isSafeInteger(v) ? null : wrong;
    case "number":
      return typeof v === "number" && Number.isFinite(v) ? null : wrong;
    case "boolean":
      return typeof v === "boolean" ? null : wrong;
    case "date":
      return typeof v === "string" && ISO_DATE_RE.test(v) && !Number.isNaN(Date.parse(v))
        ? null
        : { code: "invalid_attribute_type", message: "expected an ISO 8601 date or date-time string" };
    case "enum":
      if (typeof v !== "string") return wrong;
      return def.values?.includes(v)
        ? null
        : { code: "value_not_allowed", message: `"${v}" is not one of ${(def.values ?? []).join(", ")}` };
    case "string[]":
      if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) return wrong;
      for (const s of v as string[]) {
        const p = tooLong(s, def.max_length);
        if (p) return p;
      }
      return null;
    case "integer[]":
      return Array.isArray(v) && v.every((x) => Number.isSafeInteger(x)) ? null : wrong;
  }
}

/** Free enrichment: a scalar or a homogeneous list of strings or numbers (Neo4j stores no maps). */
function freeValueProblem(v: unknown): string | null {
  if (typeof v === "string") return v.length > LIMITS.textLength ? `longer than ${LIMITS.textLength} characters` : null;
  if (typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) ? null : "numbers must be finite";
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === "string") || v.every((x) => typeof x === "number" && Number.isFinite(x)))
      return null;
    return "a list holds only strings or only numbers";
  }
  return "values are scalars or homogeneous lists of scalars (no objects, no null)";
}

function checkAttributes(
  defs: Record<string, AttributeDef>,
  attributes: unknown,
  typeName: string,
  add: Add,
  warn: (path: string, message: string, hint: string) => void,
): void {
  if (attributes !== undefined && !isRecord(attributes)) {
    add("invalid_attributes", "attributes", "attributes is an object", "Write attributes as {name: value}.");
    return;
  }
  const given = attributes ?? {};
  for (const [name, def] of Object.entries(defs)) {
    if (def.required && (given[name] === undefined || given[name] === null)) {
      add(
        "missing_attribute",
        `attributes.${name}`,
        `required attribute "${name}" of ${typeName} is missing`,
        "get_ontology lists the required attributes.",
      );
    }
  }
  const declared = Object.keys(defs);
  for (const [name, v] of Object.entries(given)) {
    const path = `attributes.${name}`;
    const def = defs[name];
    if (def) {
      if (v === undefined || v === null) continue;
      const p = checkValue(def, v);
      if (p) add(p.code, path, `${name}: ${p.message}`, `See the attribute ${name} of ${typeName} in get_ontology.`);
      continue;
    }
    if (!NAME_RE.test(name)) {
      add("invalid_attribute_name", path, `"${name}" must match ^[a-z][a-z0-9_]*$`, "Rename the attribute.");
      continue;
    }
    if (RESERVED.has(name)) {
      add(
        "reserved_attribute",
        path,
        `"${name}" is written by the kernel`,
        "Rename the attribute; describe_contract lists the reserved names.",
      );
      continue;
    }
    const problem = freeValueProblem(v);
    if (problem) {
      add("invalid_attribute_value", path, `${name}: ${problem}`, "Flatten objects into several attributes.");
      continue;
    }
    const near = suggestAttribute(name, declared);
    if (near) {
      warn(path, `"${name}" is not declared on ${typeName} but is close to "${near}"`, `did you mean "${near}"?`);
    }
  }
}

function checkGap(rule: NodeTypeDef["gap"], gap: unknown, typeName: string, add: Add): void {
  if (gap === undefined) {
    if (rule === "always")
      add("gap_required", "gap", `${typeName} is always a declared gap`, "Add gap: {reason, detail?}.");
    return;
  }
  if (rule === "never") {
    add(
      "gap_not_allowed",
      "gap",
      `${typeName} cannot be a gap`,
      "Declare the gap on a type whose ontology allows it, or drop gap.",
    );
    return;
  }
  if (!isRecord(gap) || !(GAP_REASONS as readonly unknown[]).includes(gap.reason)) {
    add(
      "invalid_gap",
      "gap.reason",
      `gap.reason must be one of ${GAP_REASONS.join(", ")}`,
      "describe_contract lists the gap reasons.",
    );
  } else if (gap.detail !== undefined && typeof gap.detail !== "string") {
    add("invalid_gap", "gap.detail", "gap.detail is a string", "Describe what is missing in a sentence.");
  } else if (Object.keys(gap).some((k) => k !== "reason" && k !== "detail")) {
    add("invalid_gap", "gap", "a gap is {reason, detail?}", "Remove the other fields.");
  }
}

// An import carries origin, not roles: the importer itself needs the role (section 9 exempts imports from nothing else).
function checkWriters(writers: readonly string[], typeName: string, ctx: ItemContext, add: Add): void {
  if (writers.length === 0) return;
  if (writers.some((w) => hasRole(ctx.principal, w.slice("role:".length) as Role))) return;
  add(
    "forbidden_type",
    "type",
    `only principals with ${writers.join(" or ")} may write ${typeName}`,
    "whoami shows your roles; ask a steward.",
  );
}

function checkEvidence(evidence: unknown, ctx: ItemContext, add: Add, required: boolean, op: string): void {
  if (!Array.isArray(evidence) || evidence.length === 0) {
    if (required || evidence !== undefined) {
      add("evidence_required", "evidence", "every item carries at least one evidence", EVIDENCE_HINT);
    }
    return;
  }
  evidence.forEach((e, i) => {
    const path = `evidence.${i}`;
    if (isRecord(e) && "ref" in e) {
      if (Object.keys(e).length !== 1 || typeof e.ref !== "string") {
        add("invalid_evidence", path, "a catalog reference is {ref: <key>} alone", EVIDENCE_HINT);
        return;
      }
      const spec = ctx.evidenceCatalog[e.ref];
      if (!spec) {
        add(
          "unknown_evidence_ref",
          `${path}.ref`,
          `"${e.ref}" is not a key of header.evidence_catalog`,
          "Declare the evidence in header.evidence_catalog, or put it inline.",
        );
      } else if (!isRecord(spec.target) || !("uri" in spec.target)) {
        add("shared_evidence_element_target", `${path}.ref`, SHARED_ELEMENT_MESSAGE, SHARED_ELEMENT_HINT);
      }
      return;
    }
    const p = evidenceSpecProblem(e, ctx.importing, { op, principal: ctx.principal });
    if (p) add("invalid_evidence", p.path ? `${path}.${p.path}` : path, p.message, EVIDENCE_HINT);
  });
}

function checkOrigin(origin: unknown, ctx: ItemContext, add: Add): void {
  if (origin === undefined) return;
  if (!ctx.importing) {
    add(
      "origin_not_allowed",
      "origin",
      "only an import (role importer, header.imported_from) may carry origin",
      "Drop origin: the kernel records your own origin.",
    );
    return;
  }
  const ok =
    isRecord(origin) &&
    ["principal", "team", "submission_id", "at", "instance"].every((k) => typeof origin[k] === "string") &&
    (PRINCIPAL_KINDS as readonly unknown[]).includes(origin.principal_kind) &&
    ["person", "tool", "tool_version"].every((k) => origin[k] === undefined || typeof origin[k] === "string");
  if (!ok) {
    add(
      "invalid_origin",
      "origin",
      "origin is {principal, principal_kind, team, person?, tool?, tool_version?, submission_id, at, instance}",
      "Use the origin written by kanopai export.",
    );
  }
}

function checkKey(key: unknown, add: Add, path = "key"): key is string {
  if (typeof key !== "string" || key.trim() === "") {
    add(
      "invalid_key",
      path,
      "a natural key is a non-empty string",
      "get_ontology shows the natural key template of each type.",
    );
    return false;
  }
  if (key.length > LIMITS.naturalKeyLength) {
    add(
      "key_too_long",
      path,
      `a natural key has at most ${LIMITS.naturalKeyLength} characters`,
      "Shorten the key, for example with a hash suffix.",
    );
    return false;
  }
  return true;
}

function unknownType(kind: "node" | "link", type: unknown, o: Ontology, add: Add): void {
  const known = Object.keys(kind === "node" ? o.node_types : o.link_types);
  const near = typeof type === "string" ? suggestAttribute(type, known) : null;
  add(
    "unknown_type",
    "type",
    `"${String(type)}" is not a ${kind} type of ${o.ref}`,
    near
      ? `did you mean "${near}"? get_ontology lists the ${kind} types.`
      : `Known ${kind} types: ${names(known)}. If none fits, propose an enrichment or a new ontology (propose).`,
  );
}

function checkNode(
  item: Record<string, unknown>,
  ctx: ItemContext,
  add: Add,
  warn: Parameters<typeof checkAttributes>[4],
) {
  const o = ctx.ontology;
  const keyOk = checkKey(item.key, add);
  const t = typeof item.type === "string" ? o.node_types[item.type] : undefined;
  if (!t) {
    unknownType("node", item.type, o, add);
  } else {
    const key = item.key as string;
    const patternOk = !keyOk || !t.natural_key.pattern || patternOf(t.natural_key.pattern).test(key);
    if (!patternOk) {
      add(
        "key_pattern_mismatch",
        "key",
        `"${key}" does not match ${t.natural_key.pattern}`,
        `Natural keys of ${t.name} look like "${t.natural_key.example}".`,
      );
    }
    if (keyOk && patternOk && t.anchor === "self" && parseAnchorId(key)?.type !== t.anchor_types[0]) {
      add(
        "invalid_key",
        "key",
        `"${key}" is not an anchor id of type ${t.anchor_types[0]}`,
        `Write "${t.natural_key.example}".`,
      );
    }
    checkWriters(t.writers, t.name, ctx, add);
    checkAnchorRef(t, item.anchor_ref, add);
    checkGap(t.gap, item.gap, t.name, add);
    checkAttributes(t.attributes, item.attributes, t.name, add, warn);
  }
  if (item.label !== undefined && typeof item.label !== "string") {
    add("invalid_label", "label", "label is a string", "Drop label to use the type's label attribute.");
  }
  if (item.previous_keys !== undefined) {
    if (!Array.isArray(item.previous_keys)) {
      add(
        "invalid_previous_keys",
        "previous_keys",
        "previous_keys is a list of natural keys",
        "List the keys this node had before a rename.",
      );
    } else {
      item.previous_keys.forEach((k, i) => {
        if (checkKey(k, add, `previous_keys.${i}`) && k === item.key) {
          add("invalid_previous_keys", `previous_keys.${i}`, "a node cannot be its own previous key", "Remove it.");
        }
      });
    }
  }
}

function checkAnchorRef(t: NodeTypeDef, ref: unknown, add: Add): void {
  if (ref === undefined) {
    if (t.anchor === "required") {
      add(
        "anchor_ref_required",
        "anchor_ref",
        `${t.name} carries an anchor_ref of type ${t.anchor_types.join(" or ")}`,
        "find_anchors finds the anchor; declare an unresolved_anchor gap when it does not exist.",
      );
    }
    return;
  }
  if (t.anchor !== "required" && t.anchor !== "optional") {
    add(
      "anchor_ref_not_allowed",
      "anchor_ref",
      `${t.name} takes no anchor_ref (anchor: ${t.anchor})`,
      t.anchor === "inherit" ? "It is anchored by the graph scope." : "An anchor carries no anchor_ref.",
    );
    return;
  }
  const p = typeof ref === "string" ? parseAnchorId(ref) : null;
  if (!p) {
    add(
      "invalid_anchor_ref",
      "anchor_ref",
      `"${String(ref)}" is not an anchor id`,
      'Write "<anchor_type>:<slug>", for example "application:pilot".',
    );
  } else if (!t.anchor_types.includes(p.type)) {
    add(
      "anchor_type_not_allowed",
      "anchor_ref",
      `${t.name} is anchored on ${t.anchor_types.join(" or ")}, not ${p.type}`,
      "get_ontology shows anchor_types.",
    );
  }
}

/** What the ref alone says about the endpoint scope; types are checked by checkEndpoint at instruction. */
function refScopeProblem(
  o: Ontology,
  lt: LinkTypeDef,
  end: "source" | "target",
  ref: Record<string, unknown>,
  graphId: string,
): string | null {
  const specs = lt[end];
  if ("id" in ref) return typeof ref.id === "string" && ref.id.startsWith("l-") ? "link" : null;
  if ("anchor" in ref) {
    const type = parseAnchorId(String(ref.anchor))?.type;
    const ok =
      specs.some(
        (s) =>
          s.scope === "any_graph" &&
          s.ontology === ANCHORS_ONTOLOGY &&
          (s.types === "*" || (type !== undefined && s.types.has(type))),
      ) ||
      (graphId === ANCHORS_GRAPH_ID &&
        specs.some((s) => s.scope === "same_graph" && type !== undefined && s.types.has(type)));
    return ok ? null : "scope";
  }
  if (ref.link_type !== undefined) return "link";
  const sameGraph = ref.graph === undefined || ref.graph === graphId;
  const ok = sameGraph
    ? specs.some(
        (s) =>
          s.scope === "same_graph" ||
          s.ontology === o.name ||
          (s.ontology === ANCHORS_ONTOLOGY && o.node_types[UNRESOLVED_ANCHOR] !== undefined),
      )
    : specs.some((s) => s.scope === "any_graph");
  return ok ? null : "scope";
}

function describeSpecs(specs: readonly EndpointSpec[]): string {
  return specs
    .map((s) => {
      const types = s.types === "*" ? "*" : names(s.types);
      return s.scope === "same_graph" ? `${types} (same graph)` : `${s.ontology}/${types} (any graph)`;
    })
    .join("; ");
}

function checkLink(
  item: Record<string, unknown>,
  ctx: ItemContext,
  add: Add,
  warn: Parameters<typeof checkAttributes>[4],
) {
  const o = ctx.ontology;
  if (item.key !== undefined) checkKey(item.key, add);
  const lt = typeof item.type === "string" ? o.link_types[item.type] : undefined;
  if (!lt) unknownType("link", item.type, o, add);
  for (const end of ["source", "target"] as const) {
    const ref = item[end];
    const p = refProblem(ref);
    if (p) {
      add("invalid_ref", end, p, "A ref is {key, graph?}, {anchor} or {id}.");
      continue;
    }
    if (!lt) continue;
    const scope = refScopeProblem(o, lt, end, ref as Record<string, unknown>, ctx.graphId);
    if (scope === "link") {
      add(
        "endpoint_is_link",
        end,
        "a link joins two nodes; it never targets a link",
        "Put what you want to say about a link on the link itself (evidence).",
      );
    } else if (scope === "scope") {
      add(
        "endpoint_not_allowed",
        end,
        `${end} of ${lt.name} must be ${describeSpecs(lt[end])}`,
        "A bare type is a node of the same graph; <ontology>/<type> is a node of any graph.",
      );
    }
  }
  if (lt) {
    checkWriters(lt.writers, lt.name, ctx, add);
    checkGap(lt.gap, item.gap, lt.name, add);
    checkAttributes(lt.attributes, item.attributes, lt.name, add, warn);
  }
  if (item.label !== undefined) add("invalid_label", "label", "links have no label", "Remove label.");
}

export function validateItem(
  item: DeltaItem,
  ctx: ItemContext,
): { errors: ValidationError[]; warnings: ValidationWarning[] } {
  const errors: ValidationError[] = [];
  const warnings: ValidationWarning[] = [];
  const raw = item as unknown;
  const it = isRecord(raw) ? raw : {};
  const key =
    typeof it.key === "string" ? it.key : isRecord(it.ref) && typeof it.ref.key === "string" ? it.ref.key : null;
  const base = { seq: ctx.seq, index: ctx.index, key };
  const add: Add = (code, path, message, hint) => errors.push({ ...base, code, path, message, hint });
  const warn = (path: string, message: string, hint: string) =>
    warnings.push({ ...base, code: "possible_typo", path, message, hint });

  switch (it.op) {
    case "upsert_node":
      checkNode(it, ctx, add, warn);
      checkEvidence(it.evidence, ctx, add, true, "upsert_node");
      checkOrigin(it.origin, ctx, add);
      break;
    case "upsert_link":
      checkLink(it, ctx, add, warn);
      checkEvidence(it.evidence, ctx, add, true, "upsert_link");
      checkOrigin(it.origin, ctx, add);
      break;
    case "remove":
    case "add_evidence": {
      const p = refProblem(it.ref);
      if (p) add("invalid_ref", "ref", p, "A ref is {key, graph?, link_type?}, {anchor} or {id}.");
      else {
        const ref = it.ref as Record<string, unknown>;
        const local = ref.graph === undefined || ref.graph === ctx.graphId;
        if (local && typeof ref.link_type === "string" && !ctx.ontology.link_types[ref.link_type]) {
          add(
            "unknown_type",
            "ref.link_type",
            `"${ref.link_type}" is not a link type of ${ctx.ontology.ref}`,
            "get_ontology lists the link types.",
          );
        }
      }
      if (it.op === "remove") {
        if (it.reason !== undefined && typeof it.reason !== "string")
          add("invalid_reason", "reason", "reason is a string", "Say why in a sentence.");
      } else {
        checkEvidence(it.evidence, ctx, add, true, "add_evidence");
      }
      break;
    }
    default:
      add(
        "unknown_op",
        "op",
        `"${String(it.op)}" is not an operation`,
        "op is upsert_node, upsert_link, remove or add_evidence.",
      );
  }
  return { errors, warnings };
}

// ---------------------------------------------------------------------------------------------------------------
// Endpoints

function endpointAllowed(
  specs: readonly EndpointSpec[],
  o: Ontology,
  endpoint: { graph_id: string; ontology: string; type: string; anchor_type?: string | null },
  submittingGraph: string,
): boolean {
  const ontology = endpoint.ontology.split("@")[0] ?? endpoint.ontology;
  const inGraph = endpoint.graph_id === submittingGraph;
  for (const s of specs) {
    if (s.scope === "same_graph") {
      if (inGraph && ontology === o.name && s.types.has(endpoint.type)) return true;
      continue;
    }
    if (ontology === s.ontology && (s.types === "*" || s.types.has(endpoint.type))) return true;
    // Section 3.2: an unresolved_anchor of the submitting graph stands for an anchor of its anchor_type.
    if (
      s.ontology === ANCHORS_ONTOLOGY &&
      inGraph &&
      ontology === o.name &&
      endpoint.type === UNRESOLVED_ANCHOR &&
      typeof endpoint.anchor_type === "string" &&
      (s.types === "*" || s.types.has(endpoint.anchor_type))
    ) {
      return true;
    }
  }
  return false;
}

export function checkEndpoint(
  o: Ontology,
  linkType: string,
  end: "source" | "target",
  endpoint: { graph_id: string; ontology: string; type: string; anchor_type?: string | null },
  submittingGraph: string,
): ValidationError | null {
  const base = { seq: null, index: null, key: null };
  const lt = o.link_types[linkType];
  if (!lt) {
    return {
      ...base,
      code: "unknown_type",
      path: "type",
      message: `"${linkType}" is not a link type of ${o.ref}`,
      hint: "get_ontology lists the link types.",
    };
  }
  if (endpointAllowed(lt[end], o, endpoint, submittingGraph)) return null;
  return {
    ...base,
    code: "endpoint_not_allowed",
    path: end,
    message: `${end} of ${linkType} cannot be a ${endpoint.ontology}/${endpoint.type} node of graph ${endpoint.graph_id}; allowed: ${describeSpecs(lt[end])}`,
    hint: "A bare type is a node of the same graph; <ontology>/<type> is a node of any graph; anchors/<type> also accepts an unresolved_anchor gap of your graph.",
  };
}

export function endpointShape(
  o: Ontology,
  linkType: string,
  sourceType: string,
  targetType: string,
): { shape: string; typical: boolean } {
  const lt = o.link_types[linkType];
  if (!lt) linkClass(o, linkType);
  const shape = `${sourceType}->${targetType}`;
  return { shape, typical: !lt || lt.typical.size === 0 || lt.typical.has(shape) };
}
