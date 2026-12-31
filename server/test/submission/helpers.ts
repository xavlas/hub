// Shared fixtures of the submission tests (unit and integration): principals, catalog, items, service factory.
import { readdirSync, readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type {
  DeltaItem,
  EvidenceSpec,
  Principal,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
} from "../../src/contract/index.ts";
import type { PrincipalRegistry } from "../../src/core/index.ts";
import type { Catalog } from "../../src/ontology/index.ts";
import { catalogFromFiles } from "../../src/ontology/index.ts";
import type { Store } from "../../src/store/index.ts";
import { createSubmissionServiceWith } from "../../src/submission/create.ts";
import type { SubmissionService } from "../../src/submission/index.ts";
import type { InternalDeps } from "../../src/submission/types.ts";

export const ROOT = resolve(import.meta.dirname, "../../..");

function yamlFiles(dir: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  for (const name of readdirSync(dir).sort()) {
    let entries: string[];
    try {
      entries = readdirSync(join(dir, name));
    } catch {
      continue;
    }
    for (const f of entries.filter((x) => x.endsWith(".yaml")).sort()) {
      const file = join(dir, name, f);
      out.push({ file, text: readFileSync(file, "utf8") });
    }
  }
  return out;
}

function catalogFiles(): ReturnType<typeof yamlFiles> {
  return [...yamlFiles(join(ROOT, "catalog")), ...yamlFiles(join(ROOT, "server/test/catalog"))];
}

/** How many ontology versions a first catalog sync submits: one per file, whatever the catalog holds. */
export const CATALOG_VERSIONS = catalogFiles().length;

/** The shipped catalog plus the fixture ontologies of server/test/catalog. */
export function testCatalog(): Catalog {
  return catalogFromFiles(catalogFiles());
}

const principal = (p: Partial<Principal> & Pick<Principal, "id" | "kind" | "team">): Principal => ({
  roles: [],
  evidence_families:
    p.kind === "tool" ? ["tool", "inference"] : ["code", "configuration", "contract", "document", "human", "inference"],
  write: { graphs: [], anchors: [] },
  acts_for: [],
  ...p,
});

/** The dev principals of DESIGN.md 10.4, plus a CodeGraph producer for the demo application. */
export const P = {
  steward: principal({
    id: "steward",
    kind: "person",
    team: "platform",
    roles: ["steward", "importer"],
    write: { graphs: ["*"], anchors: ["*"] },
  }),
  /** A second steward, so that a steward's submission can be reviewed by someone else (no self-approval, 5.7). */
  steward2: principal({
    id: "steward2",
    kind: "person",
    team: "platform-2",
    roles: ["steward"],
    write: { graphs: ["*"], anchors: ["*"] },
  }),
  operator: principal({
    id: "operator",
    kind: "person",
    team: "team-demo",
    write: { graphs: ["*"], anchors: ["application:demo", "repository:demo"] },
  }),
  codegraph: principal({
    id: "codegraph-demo",
    kind: "tool",
    team: "team-demo",
    evidence_families: ["tool", "inference"],
    write: { graphs: ["technical/demo"], anchors: ["application:demo", "repository:demo"] },
    acts_for: ["operator", "team-demo"],
  }),
  agent: principal({
    id: "agent",
    kind: "tool",
    team: "platform",
    evidence_families: ["inference", "document", "code", "configuration", "contract"],
    write: {
      graphs: ["landscape/*", "functional/*", "process/*", "vocabulary/*", "workshop/*", "migration/*", "initiative/*"],
      anchors: ["*"],
    },
    acts_for: ["operator"],
  }),
  reader: principal({ id: "reader", kind: "tool", team: "platform", evidence_families: ["inference"] }),
};

export function registry(list: readonly Principal[] = Object.values(P)): PrincipalRegistry {
  const byId = new Map(list.map((p) => [p.id, p]));
  return { authenticate: () => null, get: (id) => byId.get(id), all: () => list };
}

export function tempDataDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "kanopai-m4-"));
}

/** A clock that moves one second per reading, so submission ids sort by creation. */
export function clock(start = "2026-10-13T08:00:00.000Z"): () => Date {
  let t = Date.parse(start);
  return () => {
    t += 1000;
    return new Date(t);
  };
}

export async function service(store: Store, extra: Partial<InternalDeps> = {}): Promise<SubmissionService> {
  return createSubmissionServiceWith({
    store,
    catalog: testCatalog(),
    principals: registry(),
    dataDir: await tempDataDir(),
    now: clock(),
    ...extra,
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Items

export const RUN: Record<string, EvidenceSpec> = { run: { family: "tool", target: { uri: "codegraph://demo/run" } } };

export function anchorsHeader(title = "Anchors of the demo application"): SubmissionHeader {
  return {
    graph: "anchors",
    ontology: "anchors@1.0.0",
    title,
    scope: [],
    evidence_catalog: { seed: { family: "human", target: { uri: "file:///config/seed-anchors.yaml" } } },
  };
}

export function anchorItems(app = "demo"): DeltaItem[] {
  return [
    {
      op: "upsert_node",
      key: `application:${app}`,
      type: "application",
      attributes: { name: app, aliases: [app] },
      evidence: [{ ref: "seed" }],
    },
    {
      op: "upsert_node",
      key: `repository:${app}`,
      type: "repository",
      attributes: { name: app },
      evidence: [{ ref: "seed" }],
    },
    {
      op: "upsert_link",
      type: "application_has_repository",
      source: { key: `application:${app}` },
      target: { key: `repository:${app}` },
      evidence: [{ ref: "seed" }],
    },
  ];
}

export function technicalHeader(title: string, replace = true): SubmissionHeader {
  return {
    graph: "technical/demo",
    ontology: "technical@1.0.0",
    title,
    scope: ["application:demo", "repository:demo"],
    perimeter: { covers: "the whole demo repository", coverage: "complete" },
    ...(replace ? { replace_scope: "graph" as const } : {}),
    tool: { name: "codegraph", version: "1.6.2" },
    evidence_catalog: RUN,
  };
}

export const fileKey = (path: string) => `file:${path}`;
export const methodKey = (path: string, qn: string) => `method:${path}#${qn}`;

export function file(path: string): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: fileKey(path),
    type: "file",
    attributes: { path, language: "cpp", content_hash: `sha-${path}` },
    evidence: [{ ref: "run" }],
  };
}

export function method(path: string, qn: string, line: number): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: methodKey(path, qn),
    type: "method",
    attributes: {
      name: qn.split("::").pop() ?? qn,
      qualified_name: qn,
      file_path: path,
      language: "cpp",
      start_line: line,
      end_line: line + 4,
      codegraph_id: `method:${path}:${qn}:${line}`,
    },
    evidence: [{ ref: "run" }],
  };
}

export function contains(path: string, qn: string): UpsertLinkItem {
  return {
    op: "upsert_link",
    type: "contains",
    source: { key: fileKey(path) },
    target: { key: methodKey(path, qn) },
    attributes: { occurrences: 1, strong_occurrences: 1 },
    evidence: [{ ref: "run" }],
  };
}

/** Methods with their files and containment links. */
export function technicalItems(methods: readonly [path: string, qn: string, line: number][]): DeltaItem[] {
  const files = [...new Set(methods.map((m) => m[0]))].sort();
  return [
    ...files.map(file),
    ...methods.map(([p, q, l]) => method(p, q, l)),
    ...methods.map(([p, q]) => contains(p, q)),
  ];
}

export function functionalHeader(title: string, replace = false): SubmissionHeader {
  return {
    graph: "functional/demo",
    ontology: "fixture_functional@1.0.0",
    title,
    scope: ["application:demo"],
    ...(replace ? { replace_scope: "graph" as const } : {}),
    evidence_catalog: { analysis: { family: "inference", target: { uri: "kanopai://skill/functional-analysis" } } },
  };
}

export function rule(id: string): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: `rule:${id}`,
    type: "rule",
    attributes: { name: `Rule ${id}` },
    evidence: [{ ref: "analysis" }],
  };
}

export function implementsRule(path: string, qn: string, ruleId: string): UpsertLinkItem {
  return {
    op: "upsert_link",
    type: "implements_rule",
    source: { key: methodKey(path, qn), graph: "technical/demo" },
    target: { key: `rule:${ruleId}` },
    evidence: [{ ref: "analysis" }],
  };
}

export function inventoryHeader(title: string, replace?: string[]): SubmissionHeader {
  return {
    graph: "inventory/demo",
    ontology: "fixture_inventory@1.0.0",
    title,
    scope: ["application:demo"],
    ...(replace ? { replace_scope: replace } : {}),
    evidence_catalog: { doc: { family: "document", target: { uri: "kanopai://doc/inventory" } } },
  };
}

export function component(name: string, anchorRef?: string): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: `component:${name}`,
    type: "component",
    ...(anchorRef ? { anchor_ref: anchorRef } : {}),
    attributes: { name },
    evidence: [{ ref: "doc" }],
  };
}

export function uses(from: string, to: string): UpsertLinkItem {
  return {
    op: "upsert_link",
    type: "uses",
    source: { key: `component:${from}` },
    target: { key: `component:${to}` },
    evidence: [{ ref: "doc" }],
  };
}
