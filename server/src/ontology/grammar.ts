// Zod schema of an expanded ontology document (docs/DESIGN.md section 3.1). Shape only: the cross-references
// (groups, endpoints, form, constraints...) are checked by the loader, which reports them with their own paths.
import { z } from "zod";
import { ANCHOR_TYPES, AUDIENCES, EVIDENCE_FAMILIES, RELATION_CLASSES } from "../contract/index.ts";

export const NAME_RE = /^[a-z][a-z0-9_]*$/;
export const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export const ATTRIBUTE_TYPES = [
  "string",
  "text",
  "integer",
  "number",
  "boolean",
  "date",
  "enum",
  "string[]",
  "integer[]",
] as const;
const GAP_RULES = ["never", "allowed", "always"] as const;

export const attributeSchema = z.strictObject({
  type: z.enum(ATTRIBUTE_TYPES),
  required: z.boolean().default(false),
  volatile: z.boolean().default(false),
  values: z.array(z.string()).min(1).optional(),
  max_length: z.number().int().positive().optional(),
  description: z.string().optional(),
});

const attributes = z.record(z.string(), attributeSchema).default({});

export const nodeTypeSchema = z.strictObject({
  description: z.string().min(1),
  natural_key: z.strictObject({
    template: z.string().min(1),
    example: z.string().min(1),
    pattern: z.string().min(1).optional(),
  }),
  label_attribute: z.string().optional(),
  anchor: z.enum(["inherit", "required", "optional", "self"]),
  anchor_types: z.array(z.enum(ANCHOR_TYPES)).default([]),
  gap: z.enum(GAP_RULES),
  resolves_evidence: z.array(z.enum(EVIDENCE_FAMILIES)).default([]),
  writers: z.array(z.string()).default([]),
  duplicate_check: z.boolean().default(false),
  form: z.array(z.string()).default([]),
  fingerprint: z.string().optional(),
  fallback_keys: z.array(z.array(z.string()).min(1)).default([]),
  locator: z.array(z.string()).default([]),
  attributes,
});

export const linkTypeSchema = z.strictObject({
  class: z.enum(RELATION_CLASSES),
  description: z.string().min(1),
  source: z.array(z.string()).min(1),
  target: z.array(z.string()).min(1),
  gap: z.enum(GAP_RULES),
  typical: z.array(z.string()).default([]),
  writers: z.array(z.string()).default([]),
  locator: z.array(z.string()).default([]),
  attributes,
});

const constraintBase = { id: z.string(), description: z.string().min(1) };
const nodeTypes = z.array(z.string()).min(1);
export const constraintSchema = z.discriminatedUnion(
  "kind",
  [
    z.strictObject({
      ...constraintBase,
      kind: z.literal("node_has_link_of_class"),
      node_types: nodeTypes,
      class: z.enum(RELATION_CLASSES),
      direction: z.enum(["out", "in", "any"]),
    }),
    z.strictObject({
      ...constraintBase,
      kind: z.literal("node_has_anchor_ref"),
      node_types: nodeTypes,
      anchor_type: z.enum(ANCHOR_TYPES),
    }),
    z.strictObject({
      ...constraintBase,
      kind: z.literal("link_target_resolved_or_gap"),
      link_types: z.array(z.string()).min(1),
    }),
    z.strictObject({
      ...constraintBase,
      kind: z.literal("node_has_attribute"),
      node_types: nodeTypes,
      attribute: z.string(),
    }),
  ],
  {
    error:
      "kind must be one of node_has_link_of_class, node_has_anchor_ref, link_target_resolved_or_gap, node_has_attribute",
  },
);

/** One audience or a list of one or two distinct audiences (FOUNDATIONS-BRIEF 1.ter). */
export const audienceSchema = z.union([
  z.enum(AUDIENCES),
  z
    .array(z.enum(AUDIENCES))
    .min(1)
    .max(2)
    .refine((list) => new Set(list).size === list.length, "audience values must be distinct"),
]);

/** The document without its entries: node types, link types and constraints are checked one by one. */
export const documentHeaderSchema = z.strictObject({
  kanopai_ontology: z.literal(1),
  ontology: z.string().regex(NAME_RE, "must match ^[a-z][a-z0-9_]*$"),
  version: z.string().regex(SEMVER_RE, "must be a version MAJOR.MINOR.PATCH"),
  status: z.enum(["published", "deprecated"]),
  description: z.string().min(1),
  proposal: z.string().startsWith("proposal:").optional(),
  audience: audienceSchema.optional(),
  graph: z.strictObject({
    scope_anchor_types: z.array(z.enum(ANCHOR_TYPES)),
    cardinality: z.enum(["single", "one_per_scope", "many_per_scope", "many"]),
    id_pattern: z.string().min(1),
    default_owner: z.enum(["submitter_team", "role:steward"]),
    always_review: z.boolean(),
    replace: z.enum(["graph", "anchors", "none"]),
  }),
  type_groups: z.record(z.string(), z.array(z.string())).default({}),
  node_types: z.record(z.string(), z.unknown()),
  link_types: z.record(z.string(), z.unknown()).default({}),
  constraints: z.array(z.unknown()).default([]),
});

export type NodeTypeDocument = z.output<typeof nodeTypeSchema>;
export type LinkTypeDocument = z.output<typeof linkTypeSchema>;
export type AttributeDocument = z.output<typeof attributeSchema>;

/** Zod issues as `path: message` pairs; an unknown key gets its own path. */
export function zodIssues(error: z.ZodError): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  for (const issue of error.issues) {
    const base = issue.path.map(String).join(".");
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) out.push({ path: base ? `${base}.${key}` : key, message: "unknown key" });
    } else {
      out.push({ path: base || "(document)", message: issue.message });
    }
  }
  return out;
}
