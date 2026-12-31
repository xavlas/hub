// Stand-in for M2 ontology in M5 unit tests, plus a small fake catalog (technical and anchors).
import { vi } from "vitest";
import type { AttrValue, RelationClass } from "../../../src/contract/index.ts";
import type { Catalog, ConstraintDef, Ontology } from "../../../src/ontology/index.ts";
import { KanopaiError } from "./core.ts";

export { audienceOf } from "../../../src/ontology/audience.ts";

export const linkClass = vi.fn((o: Ontology, linkType: string): RelationClass => {
  const t = o.link_types[linkType];
  if (!t) throw new KanopaiError("VALIDATION_FAILED", `unknown link type ${linkType}`);
  return t.class;
});

export const locatorOf = vi.fn(
  (o: Ontology, kind: "node" | "link", type: string, attributes: Readonly<Record<string, unknown>>) => {
    const def = kind === "node" ? o.node_types[type] : o.link_types[type];
    const out: Record<string, AttrValue> = {};
    for (const a of def?.locator ?? []) if (attributes[a] !== undefined) out[a] = attributes[a] as AttrValue;
    return out;
  },
);

export const completenessCypher = vi.fn((c: ConstraintDef, _graphId: string, _sampleLimit: number) => ({
  count: `// count ${c.id}`,
  sample: `// sample ${c.id}`,
  params: { constraint: c.id },
}));

function ontology(partial: Partial<Ontology> & Pick<Ontology, "name" | "version">): Ontology {
  return {
    ref: `${partial.name}@${partial.version}`,
    status: "published",
    description: `${partial.name} ontology`,
    proposal: null,
    audience: [],
    graph: {
      scope_anchor_types: [],
      cardinality: "many",
      id_pattern: partial.name,
      default_owner: "submitter_team",
      always_review: false,
      replace: "graph",
    },
    type_groups: {},
    node_types: {},
    link_types: {},
    constraints: [],
    file: `catalog/${partial.name}/${partial.version}.yaml`,
    source: "",
    sha256: `sha-${partial.name}`,
    expanded: { ontology: partial.name },
    ...partial,
  } as Ontology;
}

const attr = (type: string) => ({ type, required: false, volatile: false });

const nodeType = (name: string, locator: string[] = [], attributes: Record<string, unknown> = {}) =>
  ({
    name,
    description: `${name} description`,
    natural_key: { template: `${name}:{x}`, example: `${name}:a` },
    anchor: "inherit",
    anchor_types: [],
    gap: "allowed",
    resolves_evidence: [],
    writers: [],
    duplicate_check: false,
    form: [],
    fallback_keys: [],
    locator,
    attributes,
    builtin: false,
  }) as unknown as Ontology["node_types"][string];

const linkType = (name: string, cls: RelationClass, attributes: Record<string, unknown> = {}) =>
  ({
    name,
    description: `${name} description`,
    class: cls,
    locator: [],
    attributes,
  }) as unknown as Ontology["link_types"][string];

export const TECHNICAL = ontology({
  name: "technical",
  version: "1.0.0",
  node_types: {
    method: nodeType("method", ["file_path", "start_line", "end_line"], {
      file_path: attr("string"),
      start_line: attr("integer"),
      is_static: attr("boolean"),
      decorators: attr("string[]"),
    }),
    file: nodeType("file", ["path"], { path: attr("string") }),
  },
  link_types: {
    calls: linkType("calls", "depends_on", { occurrences: attr("integer") }),
    contains: linkType("contains", "contains"),
  },
  constraints: [
    {
      id: "symbols_are_contained",
      kind: "node_has_link_of_class",
      description: "Every symbol is contained.",
      node_types: ["method"],
      link_types: [],
      class: "contains",
      direction: "in",
    },
  ],
});

export const ANCHORS = ontology({
  name: "anchors",
  version: "1.0.0",
  node_types: { application: nodeType("application") },
  link_types: { application_has_repository: linkType("application_has_repository", "contains") },
});

export const fakeCatalog: Catalog = {
  list: () => [ANCHORS, TECHNICAL],
  get(name, version) {
    const o = [ANCHORS, TECHNICAL].find((x) => x.name === name && (version === undefined || x.version === version));
    if (!o) throw new KanopaiError("NOT_FOUND", `unknown ontology ${name}`);
    return o;
  },
  has: (name, version) => [ANCHORS, TECHNICAL].some((x) => x.name === name && (!version || x.version === version)),
  parseRef(ref) {
    const [name, version] = ref.split("@");
    if (!name || !version) throw new KanopaiError("INVALID_ARGUMENT", `bad ref ${ref}`);
    return { name, version };
  },
  isResolvable: () => false,
  typeResolves: () => false,
  expandedYaml: (name) => `ontology: ${name}\n`,
};
