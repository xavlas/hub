// Catalog loader (docs/DESIGN.md sections 3.1 and 3.2): YAML with merge keys, x- keys dropped, zod shape check per
// entry, cross-reference checks, injection of unresolved_anchor, and the Catalog API.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseDocument, stringify } from "yaml";
import type { z } from "zod";
import { ANCHOR_TYPES, type EvidenceFamily, RESERVED_PROPERTIES, ROLES } from "../contract/index.ts";
import { KanopaiError, sha256Hex } from "../core/index.ts";
import { audienceList } from "./audience.ts";
import {
  type AttributeDocument,
  constraintSchema,
  documentHeaderSchema,
  type LinkTypeDocument,
  linkTypeSchema,
  NAME_RE,
  type NodeTypeDocument,
  nodeTypeSchema,
  SEMVER_RE,
  zodIssues,
} from "./grammar.ts";
import type {
  AttributeDef,
  Catalog,
  ConstraintDef,
  EndpointSpec,
  Issue,
  LinkTypeDef,
  NodeTypeDef,
  Ontology,
} from "./types.ts";

export const ANCHORS_ONTOLOGY = "anchors";
export const UNRESOLVED_ANCHOR = "unresolved_anchor";
export const GRAPH_ID_RE = /^[a-z][a-z0-9_-]*(\/[a-z0-9][a-z0-9._-]*)?$/;
/** What a many_per_scope graph id may add after the id its scope gives: "audit" in "database/toyapp-audit". */
export const GRAPH_SUFFIX_RE = /^[a-z0-9][a-z0-9-]*$/;
const RESERVED = new Set<string>(RESERVED_PROPERTIES);
const PLACEHOLDER_RE = /\{([^}]*)\}/g;
/** The documented suffix that ends the id pattern of a many_per_scope ontology: "database/{application}[-{schema}]". */
const SUFFIX_TAIL_RE = /\[-\{([^}]*)\}\]$/;

/** The id pattern a scope fills, without the suffix of a many_per_scope ontology. */
export function scopePattern(idPattern: string): string {
  return idPattern.replace(SUFFIX_TAIL_RE, "");
}

function attr(type: AttributeDef["type"], extra: Partial<AttributeDef> = {}): AttributeDef {
  return { type, required: false, volatile: false, ...extra };
}

/** Section 3.2: injected into every ontology except anchors. */
export const UNRESOLVED_ANCHOR_TYPE: NodeTypeDef = Object.freeze({
  name: UNRESOLVED_ANCHOR,
  description:
    "A pivot object that has no anchor yet (VISION 4.4). Always a gap; the list of these gaps is the list of anchors to create.",
  natural_key: {
    template: "unresolved_anchor:{anchor_type}:{slug}",
    example: "unresolved_anchor:application:billing",
    pattern: `^unresolved_anchor:(${ANCHOR_TYPES.join("|")}):[a-z0-9][a-z0-9._-]{0,62}$`,
  },
  label_attribute: "name",
  anchor: "inherit",
  anchor_types: [],
  gap: "always",
  resolves_evidence: [],
  writers: [],
  duplicate_check: false,
  form: [],
  fallback_keys: [],
  locator: [],
  attributes: {
    anchor_type: attr("enum", { values: [...ANCHOR_TYPES], required: true }),
    name: attr("string", { required: true }),
    hint: attr("text", { description: "What the producer knows about the object." }),
  },
  builtin: true,
});

/** The YAML form of section 3.2, added to the expanded document so agents see the type. */
const UNRESOLVED_ANCHOR_DOCUMENT = {
  description: UNRESOLVED_ANCHOR_TYPE.description,
  anchor: "inherit",
  gap: "always",
  label_attribute: "name",
  natural_key: UNRESOLVED_ANCHOR_TYPE.natural_key,
  form: [],
  fallback_keys: [],
  locator: [],
  attributes: {
    anchor_type: { type: "enum", values: [...ANCHOR_TYPES], required: true },
    name: { type: "string", required: true },
    hint: { type: "text", description: "What the producer knows about the object." },
  },
};

export class CatalogError extends Error {
  readonly issues: Issue[];
  constructor(issues: Issue[]) {
    super(`invalid ontology catalog:\n${issues.map((i) => `${i.file}: ${i.path}: ${i.message}`).join("\n")}`);
    this.name = "CatalogError";
    this.issues = issues;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Endpoints

/** Endpoint and typical strings as written, kept so the catalog can resolve other ontologies after parsing. */
interface RawLinkRefs {
  source: string[];
  target: string[];
  typical: string[];
}
const rawRefs = new WeakMap<Ontology, Record<string, RawLinkRefs>>();

type Lookup = (name: string) => Ontology | undefined;

interface Side {
  spec: EndpointSpec;
  /** Node type names designated, for typical shapes; null when they cannot be known yet. */
  names: string[] | null;
}

function allTypes(o: Ontology): string[] {
  return Object.keys(o.node_types);
}

/** Resolves one endpoint string; returns an error message, or null to defer (unknown ontology, lenient mode). */
function resolveSide(raw: string, o: Ontology, lookup: Lookup, strict: boolean): Side | string | null {
  const slash = raw.indexOf("/");
  if (slash < 0) {
    const names = namesIn(raw, o);
    if (typeof names === "string") return names;
    return { spec: { scope: "same_graph", types: new Set(names) }, names };
  }
  const ontologyName = raw.slice(0, slash);
  const rest = raw.slice(slash + 1);
  if (!NAME_RE.test(ontologyName)) return `"${raw}": the ontology name must match ^[a-z][a-z0-9_]*$`;
  const target = ontologyName === o.name ? o : lookup(ontologyName);
  if (!target) {
    if (strict) return `"${raw}": unknown ontology "${ontologyName}"`;
    return null;
  }
  if (rest === "*") return { spec: { scope: "any_graph", ontology: target.name, types: "*" }, names: allTypes(target) };
  const names = namesIn(rest, target);
  if (typeof names === "string") return `${names} in ontology "${target.name}"`;
  return { spec: { scope: "any_graph", ontology: target.name, types: new Set(names) }, names };
}

function namesIn(ref: string, o: Ontology): string[] | string {
  if (ref === "*") return allTypes(o);
  if (ref.startsWith("@")) {
    const group = o.type_groups[ref.slice(1)];
    return group ? [...group] : `unknown type group "${ref}"`;
  }
  return o.node_types[ref] ? [ref] : `unknown node type "${ref}"`;
}

function deferredSpec(raw: string): EndpointSpec {
  const slash = raw.indexOf("/");
  const rest = raw.slice(slash + 1);
  return { scope: "any_graph", ontology: raw.slice(0, slash), types: rest === "*" ? "*" : new Set([rest]) };
}

/** (Re)computes source, target and typical of every link type. */
function resolveLinks(o: Ontology, lookup: Lookup, strict: boolean, issues: Issue[]): void {
  const refs = rawRefs.get(o) ?? {};
  for (const [name, lt] of Object.entries(o.link_types)) {
    const raw = refs[name];
    if (!raw) continue;
    const base = `link_types.${name}`;
    const sides = (end: "source" | "target"): EndpointSpec[] => {
      const specs: EndpointSpec[] = [];
      raw[end].forEach((r, i) => {
        const side = resolveSide(r, o, lookup, strict);
        if (typeof side === "string") issues.push({ file: o.file, path: `${base}.${end}.${i}`, message: side });
        else specs.push(side ? side.spec : deferredSpec(r));
      });
      return specs;
    };
    lt.source = sides("source");
    lt.target = sides("target");
    const typical = new Set<string>();
    raw.typical.forEach((shape, i) => {
      const parts = shape.split("->");
      const path = `${base}.typical.${i}`;
      if (parts.length !== 2) {
        issues.push({ file: o.file, path, message: `"${shape}" must be "<endpoint>-><endpoint>"` });
        return;
      }
      const [s, t] = parts.map((p) => resolveSide(p.trim(), o, lookup, strict));
      if (typeof s === "string" || typeof t === "string") {
        issues.push({ file: o.file, path, message: typeof s === "string" ? s : (t as string) });
        return;
      }
      if (!s?.names || !t?.names) return;
      for (const a of s.names) for (const b of t.names) typical.add(`${a}->${b}`);
    });
    lt.typical = typical;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Parsing one file

interface ParseResult {
  ontology: Ontology | null;
  issues: Issue[];
}

function shape<T>(schema: z.ZodType<T>, value: unknown, path: string, file: string, issues: Issue[]): T | null {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  for (const i of zodIssues(r.error)) {
    issues.push({
      file,
      path: i.path === "(document)" ? path || i.path : path ? `${path}.${i.path}` : i.path,
      message: i.message,
    });
  }
  return null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function findMergeKey(v: unknown, path: string): string | null {
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const p = findMergeKey(v[i], `${path}.${i}`);
      if (p) return p;
    }
  } else if (isRecord(v)) {
    for (const [k, x] of Object.entries(v)) {
      const p = k === "<<" ? `${path}.<<` : findMergeKey(x, `${path}.${k}`);
      if (p) return p.replace(/^\./, "");
    }
  }
  return null;
}

/** `catalog/<name>/<version>.yaml` -> { name, version }; null for a file not under such a path. */
function fileCoordinates(file: string): { name: string; version: string } | null {
  if (!file.endsWith(".yaml")) return null;
  const dir = basename(dirname(file));
  if (!dir || dir === ".") return null;
  return { name: dir, version: basename(file, ".yaml") };
}

export function parseFile(text: string, file: string, checkPath: boolean): ParseResult {
  const issues: Issue[] = [];
  const add = (path: string, message: string) => issues.push({ file, path, message });
  const doc = parseDocument(text, { merge: true, uniqueKeys: true, prettyErrors: true });
  for (const e of [...doc.errors, ...doc.warnings]) {
    const pos = e.linePos?.[0];
    const message = (e.message.split("\n")[0] ?? e.message).replace(/ at line \d+, column \d+:?$/, "");
    add(pos ? `line ${pos.line}, column ${pos.col}` : "(yaml)", message);
  }
  if (issues.length > 0) return { ontology: null, issues };
  let js: unknown;
  try {
    js = doc.toJS({ maxAliasCount: 1000 });
  } catch (e) {
    add("(yaml)", e instanceof Error ? e.message : String(e));
    return { ontology: null, issues };
  }
  if (!isRecord(js)) {
    add("(document)", "an ontology file is a YAML mapping");
    return { ontology: null, issues };
  }
  const expanded: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(js)) if (!k.startsWith("x-")) expanded[k] = v;
  // Aliases share objects; a JSON copy gives the served document plain, independent values.
  const plain = JSON.parse(JSON.stringify(expanded)) as Record<string, unknown>;
  const merge = findMergeKey(plain, "");
  if (merge) add(merge, "unresolved merge key");

  const header = shape(documentHeaderSchema, plain, "", file, issues);
  const nodeDocs = new Map<string, NodeTypeDocument>();
  const linkDocs = new Map<string, LinkTypeDocument>();
  if (isRecord(plain.node_types)) {
    for (const [name, v] of Object.entries(plain.node_types)) {
      const d = shape(nodeTypeSchema, v, `node_types.${name}`, file, issues);
      if (d) nodeDocs.set(name, d);
    }
  }
  if (isRecord(plain.link_types)) {
    for (const [name, v] of Object.entries(plain.link_types)) {
      const d = shape(linkTypeSchema, v, `link_types.${name}`, file, issues);
      if (d) linkDocs.set(name, d);
    }
  }
  const constraintDocs: { index: number; doc: z.output<typeof constraintSchema> }[] = [];
  if (Array.isArray(plain.constraints)) {
    plain.constraints.forEach((v, index) => {
      const d = shape(constraintSchema, v, `constraints.${index}`, file, issues);
      if (d) constraintDocs.push({ index, doc: d });
    });
  }
  if (!header) return { ontology: null, issues };

  if (checkPath) {
    const at = fileCoordinates(file);
    if (at && at.name !== header.ontology)
      add("ontology", `"${header.ontology}" must equal the directory name "${at.name}"`);
    if (at && at.version !== header.version)
      add("version", `"${header.version}" must equal the file name "${at.version}"`);
  }
  const isAnchors = header.ontology === ANCHORS_ONTOLOGY;

  // graph rules
  const g = header.graph;
  if (new Set(g.scope_anchor_types).size !== g.scope_anchor_types.length) {
    add("graph.scope_anchor_types", "an anchor type is listed twice");
  }
  const tail = SUFFIX_TAIL_RE.exec(g.id_pattern);
  if (g.cardinality === "many_per_scope") {
    if (!tail) {
      add("graph.id_pattern", 'cardinality many_per_scope requires a pattern ending with the suffix "[-{<name>}]"');
    } else if (!NAME_RE.test(tail[1] ?? "")) {
      add("graph.id_pattern", `suffix placeholder "{${tail[1]}}" must match ^[a-z][a-z0-9_]*$`);
    }
  } else if (tail) {
    add("graph.id_pattern", `the suffix "${tail[0]}" requires cardinality many_per_scope`);
  }
  const scoped = scopePattern(g.id_pattern);
  const placeholders = [...scoped.matchAll(PLACEHOLDER_RE)].map((m) => m[1] ?? "");
  for (const p of placeholders) {
    if (!(g.scope_anchor_types as string[]).includes(p)) {
      add("graph.id_pattern", `placeholder "{${p}}" is not one of scope_anchor_types`);
    }
  }
  if (!GRAPH_ID_RE.test(scoped.replace(PLACEHOLDER_RE, "x"))) {
    add("graph.id_pattern", `"${g.id_pattern}" does not give a graph id matching ${GRAPH_ID_RE.source}`);
  }
  if (g.cardinality === "single") {
    if (g.scope_anchor_types.length > 0) add("graph.scope_anchor_types", "cardinality single requires []");
    if (placeholders.length > 0) add("graph.id_pattern", "cardinality single requires a pattern without placeholders");
  }

  // names
  const checkName = (path: string, name: string) => {
    if (!NAME_RE.test(name)) add(path, `"${name}" must match ^[a-z][a-z0-9_]*$`);
  };
  for (const name of nodeDocs.keys()) {
    checkName(`node_types.${name}`, name);
    if (name === UNRESOLVED_ANCHOR)
      add(`node_types.${name}`, "reserved node type, injected by the kernel (section 3.2)");
  }
  for (const name of linkDocs.keys()) checkName(`link_types.${name}`, name);
  if (isRecord(plain.node_types) && Object.keys(plain.node_types).length === 0) {
    add("node_types", "an ontology declares at least one node type");
  }

  const nodeTypes: Record<string, NodeTypeDef> = {};
  for (const [name, d] of nodeDocs) nodeTypes[name] = buildNodeType(name, d, isAnchors, `node_types.${name}`, add);
  if (!isAnchors) nodeTypes[UNRESOLVED_ANCHOR] = UNRESOLVED_ANCHOR_TYPE;

  // groups (after node types: members are node types or groups)
  const groups = expandGroups(header.type_groups, nodeTypes, add);

  const linkTypes: Record<string, LinkTypeDef> = {};
  const refs: Record<string, RawLinkRefs> = {};
  for (const [name, d] of linkDocs) {
    const base = `link_types.${name}`;
    const attributes = buildAttributes(d.attributes, `${base}.attributes`, add);
    checkAttrList(d.locator, attributes, `${base}.locator`, add);
    checkWriters(d.writers, `${base}.writers`, add);
    linkTypes[name] = {
      name,
      description: d.description,
      class: d.class,
      source: [],
      target: [],
      gap: d.gap,
      typical: new Set(),
      writers: d.writers,
      locator: d.locator,
      attributes,
    };
    refs[name] = { source: d.source, target: d.target, typical: d.typical };
  }

  const rawLinkNames = new Set(isRecord(plain.link_types) ? Object.keys(plain.link_types) : []);
  const constraints: ConstraintDef[] = [];
  const ids = new Set<string>();
  for (const { index, doc } of constraintDocs) {
    const base = `constraints.${index}`;
    if (!NAME_RE.test(doc.id)) add(`${base}.id`, `"${doc.id}" must match ^[a-z][a-z0-9_]*$`);
    if (ids.has(doc.id)) add(`${base}.id`, `duplicate constraint id "${doc.id}"`);
    ids.add(doc.id);
    const c: ConstraintDef = {
      id: doc.id,
      kind: doc.kind,
      description: doc.description,
      node_types: [],
      link_types: [],
    };
    if (doc.kind === "link_target_resolved_or_gap") {
      doc.link_types.forEach((lt, i) => {
        if (!rawLinkNames.has(lt)) add(`${base}.link_types.${i}`, `unknown link type "${lt}"`);
      });
      c.link_types = [...new Set(doc.link_types)];
    } else {
      const types = new Set<string>();
      doc.node_types.forEach((t, i) => {
        const names = namesInLocal(t, nodeTypes, groups);
        if (typeof names === "string") add(`${base}.node_types.${i}`, names);
        else for (const n of names) types.add(n);
      });
      c.node_types = [...types];
      if (doc.kind === "node_has_link_of_class") {
        c.class = doc.class;
        c.direction = doc.direction;
      } else if (doc.kind === "node_has_anchor_ref") {
        c.anchor_type = doc.anchor_type;
      } else {
        c.attribute = doc.attribute;
        for (const t of c.node_types) {
          if (nodeTypes[t] && !nodeTypes[t].attributes[doc.attribute]) {
            add(`${base}.attribute`, `"${doc.attribute}" is not an attribute of node type "${t}"`);
          }
        }
      }
    }
    constraints.push(c);
  }

  const servedNodeTypes = isRecord(plain.node_types) ? { ...plain.node_types } : {};
  if (!isAnchors) servedNodeTypes[UNRESOLVED_ANCHOR] = UNRESOLVED_ANCHOR_DOCUMENT;
  const ontology: Ontology = {
    name: header.ontology,
    version: header.version,
    ref: `${header.ontology}@${header.version}`,
    status: header.status,
    description: header.description,
    proposal: header.proposal ?? null,
    audience: audienceList(header.audience),
    graph: { ...g },
    type_groups: groups,
    node_types: nodeTypes,
    link_types: linkTypes,
    constraints,
    file,
    source: text,
    sha256: sha256Hex(text),
    expanded: { ...plain, node_types: servedNodeTypes },
  };
  rawRefs.set(ontology, refs);
  resolveLinks(ontology, () => undefined, false, issues);
  return { ontology, issues };
}

function namesInLocal(ref: string, nodeTypes: Record<string, NodeTypeDef>, groups: Record<string, string[]>) {
  if (ref.startsWith("@")) {
    const g = groups[ref.slice(1)];
    return g ?? `unknown type group "${ref}"`;
  }
  return nodeTypes[ref] ? [ref] : `unknown node type "${ref}"`;
}

function expandGroups(
  raw: Record<string, string[]>,
  nodeTypes: Record<string, NodeTypeDef>,
  add: (path: string, message: string) => void,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const visiting = new Set<string>();
  const expand = (name: string): string[] => {
    const done = out[name];
    if (done) return done;
    if (visiting.has(name)) {
      add(`type_groups.${name}`, `group "@${name}" contains itself`);
      return [];
    }
    visiting.add(name);
    const members = new Set<string>();
    (raw[name] ?? []).forEach((m, i) => {
      if (m.startsWith("@")) {
        const inner = m.slice(1);
        if (raw[inner] === undefined) add(`type_groups.${name}.${i}`, `unknown type group "${m}"`);
        else for (const t of expand(inner)) members.add(t);
      } else if (nodeTypes[m]) {
        members.add(m);
      } else {
        add(`type_groups.${name}.${i}`, `unknown node type "${m}"`);
      }
    });
    visiting.delete(name);
    out[name] = [...members];
    return out[name];
  };
  for (const name of Object.keys(raw)) {
    if (!NAME_RE.test(name)) add(`type_groups.${name}`, `"${name}" must match ^[a-z][a-z0-9_]*$`);
    expand(name);
  }
  return out;
}

function buildAttributes(
  docs: Record<string, AttributeDocument>,
  base: string,
  add: (path: string, message: string) => void,
): Record<string, AttributeDef> {
  const out: Record<string, AttributeDef> = {};
  for (const [name, d] of Object.entries(docs)) {
    const path = `${base}.${name}`;
    if (!NAME_RE.test(name)) add(path, `"${name}" must match ^[a-z][a-z0-9_]*$`);
    if (RESERVED.has(name)) add(path, `"${name}" is a reserved property name`);
    if (d.type === "enum" && !d.values) add(`${path}.values`, "an enum attribute lists its values");
    if (d.type !== "enum" && d.values) add(`${path}.values`, "values is only allowed on enum attributes");
    if (d.values && new Set(d.values).size !== d.values.length) add(`${path}.values`, "a value is listed twice");
    if (d.max_length !== undefined && !["string", "text", "string[]"].includes(d.type)) {
      add(`${path}.max_length`, "max_length is only allowed on string, text and string[] attributes");
    }
    const def: AttributeDef = { type: d.type, required: d.required, volatile: d.volatile };
    if (d.values) def.values = d.values;
    if (d.max_length !== undefined) def.max_length = d.max_length;
    if (d.description !== undefined) def.description = d.description;
    out[name] = def;
  }
  return out;
}

function checkAttrList(
  list: readonly string[],
  attributes: Record<string, AttributeDef>,
  path: string,
  add: (path: string, message: string) => void,
) {
  list.forEach((a, i) => {
    if (!attributes[a]) add(`${path}.${i}`, `"${a}" is not a declared attribute`);
  });
}

function checkWriters(writers: readonly string[], path: string, add: (path: string, message: string) => void) {
  writers.forEach((w, i) => {
    const role = w.startsWith("role:") ? w.slice(5) : null;
    if (!role || !(ROLES as readonly string[]).includes(role)) {
      add(`${path}.${i}`, `"${w}" must be "role:<role>" with a role among ${ROLES.join(", ")}`);
    }
  });
}

function buildNodeType(
  name: string,
  d: NodeTypeDocument,
  isAnchors: boolean,
  base: string,
  add: (path: string, message: string) => void,
): NodeTypeDef {
  const attributes = buildAttributes(d.attributes, `${base}.attributes`, add);
  if (d.anchor === "self") {
    if (!isAnchors) add(`${base}.anchor`, "anchor: self is only allowed in the anchors ontology");
    if (d.anchor_types.length !== 1)
      add(`${base}.anchor_types`, "anchor: self lists exactly the anchor type this node is");
  } else if (d.anchor === "inherit") {
    if (d.anchor_types.length > 0) add(`${base}.anchor_types`, "anchor: inherit takes no anchor_types");
  } else if (d.anchor_types.length === 0) {
    add(`${base}.anchor_types`, `anchor: ${d.anchor} lists the allowed anchor_ref types`);
  }
  if (d.label_attribute !== undefined && !attributes[d.label_attribute]) {
    add(`${base}.label_attribute`, `"${d.label_attribute}" is not a declared attribute`);
  }
  checkAttrList(d.form, attributes, `${base}.form`, add);
  if (d.fingerprint !== undefined && attributes[d.fingerprint]?.type !== "string") {
    add(`${base}.fingerprint`, `"${d.fingerprint}" is not a declared string attribute`);
  }
  checkAttrList(d.locator, attributes, `${base}.locator`, add);
  if (d.fallback_keys.length > 3) add(`${base}.fallback_keys`, "at most 3 fallback keys");
  d.fallback_keys.forEach((k, i) => {
    checkAttrList(k, attributes, `${base}.fallback_keys.${i}`, add);
  });
  checkWriters(d.writers, `${base}.writers`, add);
  const pattern = d.natural_key.pattern;
  if (pattern !== undefined) {
    let re: RegExp | null = null;
    try {
      re = new RegExp(pattern, "u");
    } catch (e) {
      add(`${base}.natural_key.pattern`, `invalid regular expression: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (re && !re.test(d.natural_key.example)) {
      add(`${base}.natural_key.example`, `"${d.natural_key.example}" does not match the pattern`);
    }
  }
  const def: NodeTypeDef = {
    name,
    description: d.description,
    natural_key: { ...d.natural_key },
    anchor: d.anchor,
    anchor_types: d.anchor_types,
    gap: d.gap,
    resolves_evidence: d.resolves_evidence,
    writers: d.writers,
    duplicate_check: d.duplicate_check,
    form: d.form,
    fallback_keys: d.fallback_keys,
    locator: d.locator,
    attributes,
    builtin: false,
  };
  if (d.label_attribute !== undefined) def.label_attribute = d.label_attribute;
  if (d.fingerprint !== undefined) def.fingerprint = d.fingerprint;
  return def;
}

// ---------------------------------------------------------------------------------------------------------------
// Catalog

function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Latest published version of a name, else the latest deprecated one (deprecated versions stay loadable). */
function latest(versions: readonly Ontology[]): Ontology | undefined {
  const sorted = [...versions].sort((a, b) => compareVersions(b.version, a.version));
  return sorted.find((o) => o.status === "published") ?? sorted[0];
}

export function parseOntologyRef(ref: string): { name: string; version: string } {
  const at = ref.indexOf("@");
  const name = ref.slice(0, at);
  const version = ref.slice(at + 1);
  if (at < 0 || !NAME_RE.test(name) || !SEMVER_RE.test(version)) {
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      `"${ref}" is not an ontology reference`,
      'Write "<ontology>@<version>", for example "technical@1.0.0"; get_catalog lists them.',
    );
  }
  return { name, version };
}

class CatalogImpl implements Catalog {
  readonly #all: readonly Ontology[];
  readonly #byName = new Map<string, Ontology[]>();
  readonly #resolvable = new Set<EvidenceFamily>();

  constructor(ontologies: readonly Ontology[]) {
    this.#all = [...ontologies].sort((a, b) =>
      a.name === b.name ? compareVersions(a.version, b.version) : a.name < b.name ? -1 : 1,
    );
    for (const o of this.#all) {
      const list = this.#byName.get(o.name) ?? [];
      list.push(o);
      this.#byName.set(o.name, list);
      for (const t of Object.values(o.node_types)) for (const f of t.resolves_evidence) this.#resolvable.add(f);
    }
  }

  list(): readonly Ontology[] {
    return this.#all;
  }

  #find(name: string, version?: string): Ontology | undefined {
    const versions = this.#byName.get(name);
    if (!versions) return undefined;
    return version === undefined ? latest(versions) : versions.find((o) => o.version === version);
  }

  get(name: string, version?: string): Ontology {
    const o = this.#find(name, version);
    if (!o) {
      throw new KanopaiError(
        "NOT_FOUND",
        version === undefined
          ? `no ontology "${name}" in the catalog`
          : `no ontology "${name}@${version}" in the catalog`,
        "get_catalog lists the ontologies and versions of the catalog.",
      );
    }
    return o;
  }

  has(name: string, version?: string): boolean {
    return this.#find(name, version) !== undefined;
  }

  parseRef(ref: string): { name: string; version: string } {
    return parseOntologyRef(ref);
  }

  isResolvable(f: EvidenceFamily): boolean {
    return this.#resolvable.has(f);
  }

  /** `ontology` is a name (latest version) or "<name>@<version>". */
  typeResolves(ontology: string, nodeType: string, f: EvidenceFamily): boolean {
    const at = ontology.indexOf("@");
    const o = at < 0 ? this.#find(ontology) : this.#find(ontology.slice(0, at), ontology.slice(at + 1));
    return o?.node_types[nodeType]?.resolves_evidence.includes(f) ?? false;
  }

  expandedYaml(name: string, version: string): string {
    return stringify(this.get(name, version).expanded, { aliasDuplicateObjects: false, lineWidth: 0 });
  }

  /** For cross-ontology references: the latest version of a name. */
  lookup(name: string): Ontology | undefined {
    return this.#find(name);
  }
}

export function catalogFromFiles(files: readonly { file: string; text: string }[]): Catalog {
  const issues: Issue[] = [];
  const parsed: Ontology[] = [];
  const sorted = [...files].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  for (const f of sorted) {
    const r = parseFile(f.text, f.file, true);
    issues.push(...r.issues);
    if (r.ontology) parsed.push(r.ontology);
  }
  const seen = new Map<string, string>();
  for (const o of parsed) {
    const other = seen.get(o.ref);
    if (other) issues.push({ file: o.file, path: "version", message: `${o.ref} is also defined in ${other}` });
    seen.set(o.ref, o.file);
  }
  const catalog = new CatalogImpl(parsed);
  for (const o of parsed) resolveLinks(o, (n) => catalog.lookup(n), true, issues);
  if (issues.length > 0) throw new CatalogError(dedupe(issues));
  return catalog;
}

/** The per-file pass and the catalog pass both resolve same-ontology endpoints. */
function dedupe(issues: Issue[]): Issue[] {
  const seen = new Set<string>();
  return issues.filter((i) => {
    const k = `${i.file}\u0000${i.path}\u0000${i.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function loadCatalog(dir: string): Catalog {
  const files: { file: string; text: string }[] = [];
  const issues: Issue[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir).sort();
  } catch (e) {
    throw new CatalogError([{ file: dir, path: "(directory)", message: e instanceof Error ? e.message : String(e) }]);
  }
  for (const name of entries) {
    const sub = join(dir, name);
    if (!statSync(sub).isDirectory() || name.startsWith(".")) continue;
    for (const f of readdirSync(sub).sort()) {
      if (f.startsWith(".")) continue;
      const file = join(sub, f);
      if (!f.endsWith(".yaml")) {
        issues.push({ file, path: "(file)", message: "catalog files are named <version>.yaml" });
        continue;
      }
      files.push({ file, text: readFileSync(file, "utf8") });
    }
  }
  try {
    const catalog = catalogFromFiles(files);
    if (issues.length > 0) throw new CatalogError(issues);
    return catalog;
  } catch (e) {
    if (e instanceof CatalogError) throw new CatalogError([...issues, ...e.issues]);
    throw e;
  }
}

export function parseOntology(yamlText: string, file: string): Ontology {
  const r = parseFile(yamlText, file, true);
  if (!r.ontology || r.issues.length > 0) throw new CatalogError(r.issues);
  return r.ontology;
}

export function checkDraft(yamlText: string, catalog: Catalog): string[] {
  const r = parseFile(yamlText, "draft", false);
  const issues = [...r.issues];
  if (r.ontology) {
    const o = r.ontology;
    const lookup: Lookup = (n) => (catalog.has(n) ? catalog.get(n) : undefined);
    resolveLinks(o, lookup, true, issues);
    if (catalog.has(o.name, o.version)) {
      issues.push({ file: "draft", path: "version", message: `${o.ref} is already in the catalog` });
    }
  }
  return dedupe(issues).map((i) => `${i.path}: ${i.message}`);
}
