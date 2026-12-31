import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import {
  CatalogError,
  catalogFromFiles,
  loadCatalog,
  parseOntology,
  UNRESOLVED_ANCHOR_TYPE,
} from "../../src/ontology/index.ts";
import { at, CATALOG_DIR, demoDocument, yamlOf } from "./helpers.ts";

vi.mock(import("../../src/core/index.ts"), async (importOriginal) => {
  const { coreWithFallback } = await import("./core-shim.ts");
  return coreWithFallback(await importOriginal());
});

function catalogFiles() {
  return ["anchors", "governance", "technical"].map((name) => {
    const file = join(CATALOG_DIR, name, "1.0.0.yaml");
    return { file, text: readFileSync(file, "utf8") };
  });
}

function keysDeep(v: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(v)) for (const x of v) keysDeep(x, out);
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      keysDeep(x, out);
    }
  }
  return out;
}

describe("shipped catalog", () => {
  const catalog = loadCatalog(CATALOG_DIR);

  it("loads the shipped ontologies with their node and link types", () => {
    expect(catalog.list().map((o) => o.ref)).toEqual([
      "anchors@1.0.0",
      "anchors@1.1.0",
      "batch@1.0.0",
      "chain@1.0.0",
      "chain@1.1.0",
      "data_access@1.0.0",
      "data_access@1.1.0",
      "data_access@1.2.0",
      "data_access@1.3.0",
      "data_access@1.4.0",
      "database@1.0.0",
      "database@1.1.0",
      "functional@1.0.0",
      "functional@1.1.0",
      "governance@1.0.0",
      "governance@1.1.0",
      "initiative@1.0.0",
      "initiative@1.1.0",
      "landscape@1.0.0",
      "landscape@1.1.0",
      "process@1.0.0",
      "process@1.1.0",
      "process@1.2.0",
      "technical@1.0.0",
      "technical@1.1.0",
      "technical@1.2.0",
      "transaction_engine@1.0.0",
      "view@1.0.0",
      "view@1.1.0",
      "web_ui@1.0.0",
      "web_ui@1.1.0",
      "web_ui@1.2.0",
      "web_ui@1.3.0",
      "web_ui@1.4.0",
      "web_ui@1.5.0",
      "workshop@1.0.0",
      "workshop@1.1.0",
    ]);
    const anchors = catalog.get("anchors", "1.0.0");
    expect(Object.keys(anchors.node_types)).toHaveLength(6);
    expect(Object.keys(anchors.link_types)).toHaveLength(6);
    const technical = catalog.get("technical");
    expect(Object.values(technical.node_types).filter((t) => !t.builtin)).toHaveLength(24);
    expect(Object.keys(technical.node_types)).toHaveLength(25);
    expect(Object.keys(technical.link_types)).toHaveLength(27);
    const governance = catalog.get("governance");
    expect(Object.values(governance.node_types).filter((t) => !t.builtin)).toHaveLength(5);
    expect(Object.keys(governance.link_types)).toHaveLength(7);
    expect(catalog.get("governance", "1.0.0").link_types.supersedes).toBeUndefined();
    expect(governance.link_types.supersedes?.class).toBe("derives_from");
    const database = catalog.get("database", "1.0.0");
    expect(database.proposal).toMatch(/^proposal:/);
    expect(Object.values(database.node_types).filter((t) => !t.builtin)).toHaveLength(17);
    expect(Object.keys(database.link_types)).toHaveLength(13);
    expect(catalog.typeResolves("database", "trigger", "code")).toBe(true);
    expect(catalog.typeResolves("database", "column", "code")).toBe(false);
    // 1.0.0 came from the proposal; 1.1.0 revises it (declares, unindexed_file resolves code) and is the latest.
    const dataAccess10 = catalog.get("data_access", "1.0.0");
    expect(dataAccess10).toMatchObject({ status: "deprecated", proposal: expect.stringMatching(/^proposal:/) });
    const dataAccess11 = catalog.get("data_access", "1.1.0");
    expect(dataAccess11).toMatchObject({ status: "published", proposal: null });
    expect(Object.values(dataAccess11.node_types).filter((t) => !t.builtin)).toHaveLength(2);
    expect(Object.keys(dataAccess11.link_types)).toHaveLength(4);
    // 1.2.0 adds the JSON descriptors of the data layer and keeps every 1.1.0 type as it was.
    const dataAccess = catalog.get("data_access", "1.2.0");
    expect(dataAccess).toMatchObject({ version: "1.2.0", status: "published", proposal: null });
    expect(Object.values(dataAccess.node_types).filter((t) => !t.builtin)).toHaveLength(3);
    expect(Object.keys(dataAccess.link_types)).toHaveLength(6);
    for (const t of Object.keys(dataAccess11.node_types))
      expect(dataAccess.node_types[t]).toEqual(dataAccess11.node_types[t]);
    for (const t of Object.keys(dataAccess11.link_types))
      expect(dataAccess.link_types[t]).toEqual(dataAccess11.link_types[t]);
    const binding = dataAccess.link_types.descriptor_binding;
    expect(binding).toMatchObject({ class: "depends_on", gap: "allowed" });
    expect(binding?.attributes.pc_fonction?.required).toBe(true);
    expect(dataAccess.link_types.descriptor_declares?.class).toBe("concerns");
    expect(dataAccess.node_types.descriptor?.gap).toBe("never");
    expect(catalog.typeResolves("data_access", "unindexed_file", "code")).toBe(true);
    const functional = catalog.get("functional", "1.0.0");
    expect(functional.proposal).toMatch(/^proposal:/);
    expect(Object.values(functional.node_types).filter((t) => !t.builtin)).toHaveLength(9);
    expect(Object.keys(functional.link_types)).toHaveLength(10);
    expect(catalog.typeResolves("functional", "document", "document")).toBe(true);
  });

  it("publishes process from its proposal draft, with the BPMN subset and its constraints", () => {
    const draft = readFileSync(join(CATALOG_DIR, "..", "docs", "proposals", "process.yaml"), "utf8");
    const published = readFileSync(join(CATALOG_DIR, "process", "1.0.0.yaml"), "utf8");
    expect(published.replace(/^proposal: .*\n/m, "")).toBe(draft);
    const process = catalog.get("process", "1.0.0");
    expect(process.proposal).toMatch(/^proposal:/);
    expect(process.graph).toMatchObject({ id_pattern: "process/{application}", replace: "graph" });
    expect(
      Object.values(process.node_types)
        .filter((t) => !t.builtin)
        .map((t) => t.name)
        .sort(),
    ).toEqual(["data_object", "event", "gateway", "lane", "process", "task", "unresolved_reference"]);
    expect(Object.fromEntries(Object.entries(process.link_types).map(([n, l]) => [n, l.class]))).toEqual({
      process_contains: "contains",
      lane_member: "contains",
      starts_with: "precedes",
      ends: "precedes",
      sequence_flow: "precedes",
      message_flow: "depends_on",
      uses_data: "depends_on",
      realizes: "implements",
      implemented_by: "implements",
    });
    expect(process.node_types.event?.attributes.kind?.values).toEqual(["start", "end", "intermediate"]);
    expect(process.node_types.event?.attributes.trigger?.values).toEqual(["none", "message", "timer"]);
    expect(process.node_types.gateway?.attributes.kind?.values).toEqual(["exclusive", "parallel"]);
    expect(process.node_types.task?.duplicate_check).toBe(true);
    expect(process.node_types.task?.attributes.process?.required).toBe(true);
    expect(process.node_types.unresolved_reference?.gap).toBe("always");
    expect(process.constraints.map((c) => c.id)).toEqual([
      "flow_nodes_are_in_a_lane",
      "lanes_are_in_a_process",
      "processes_have_a_start",
      "processes_have_an_end",
      "tasks_and_gateways_have_an_incoming_flow",
      "tasks_and_gateways_have_an_outgoing_flow",
      "sequence_flows_resolved",
      "tasks_are_sourced",
      "cited_targets_resolved_or_gap",
    ]);
  });

  it("publishes workshop from its proposal draft: sessions, questions, answers and notes", () => {
    const draft = readFileSync(join(CATALOG_DIR, "..", "docs", "proposals", "workshop.yaml"), "utf8");
    const published = readFileSync(join(CATALOG_DIR, "workshop", "1.0.0.yaml"), "utf8");
    expect(published.replace(/^proposal: .*\n/m, "")).toBe(draft);
    const workshop = catalog.get("workshop", "1.0.0");
    expect(workshop.audience).toEqual(["business", "governance"]);
    expect(workshop.graph).toMatchObject({
      id_pattern: "workshop/{application}",
      cardinality: "one_per_scope",
      replace: "none",
      always_review: false,
      default_owner: "submitter_team",
    });
    expect(
      Object.values(workshop.node_types)
        .filter((t) => !t.builtin)
        .map((t) => t.name)
        .sort(),
    ).toEqual(["answer", "note", "question", "session"]);
    expect(Object.fromEntries(Object.entries(workshop.link_types).map(([n, l]) => [n, l.class]))).toEqual({
      contains: "contains",
      concerns: "concerns",
      decides: "decides",
      contradicts: "contradicts",
    });
    expect(workshop.node_types.answer?.attributes.verdict?.values).toEqual(["yes", "no", "unknown", "free"]);
    expect(workshop.node_types.question?.attributes.state?.values).toEqual([
      "to_do",
      "answered",
      "contradiction",
      "expert_to_find",
    ]);
    expect(workshop.node_types.note?.attributes.state?.values).toEqual(["open", "handled"]);
    expect(workshop.node_types.session?.attributes.state?.values).toEqual(["open", "closed"]);
    expect(
      workshop.link_types.contradicts?.target.map((e) => (e.scope === "any_graph" ? e.ontology : "")).sort(),
    ).toEqual(["data_access", "database", "functional", "process", "technical"]);
  });

  it("publishes view from its proposal draft: one global, always reviewed graph of stored views", () => {
    const draft = readFileSync(join(CATALOG_DIR, "..", "docs", "proposals", "view.yaml"), "utf8");
    const published = readFileSync(join(CATALOG_DIR, "view", "1.0.0.yaml"), "utf8");
    expect(published.replace(/^proposal: .*\n/m, "")).toBe(draft);
    const view = catalog.get("view", "1.0.0");
    expect(view.audience).toEqual(["technical", "governance"]);
    expect(view.graph).toMatchObject({
      id_pattern: "views",
      cardinality: "single",
      scope_anchor_types: [],
      replace: "none",
      always_review: true,
      default_owner: "role:steward",
    });
    const t = view.node_types.view;
    expect(t?.anchor).toBe("optional");
    expect(t?.anchor_types).toEqual(["application"]);
    expect(t?.attributes.presentation?.values).toEqual(["table", "paths", "map", "bpmn"]);
    expect(t?.attributes.scope?.values).toEqual(["anchor", "graph", "hub"]);
    expect(t?.attributes.parameters?.type).toBe("string[]");
    expect(Object.keys(view.link_types)).toEqual([]);
  });

  // The field chantier (docs/FIELD-BRIEF.md): three new ontologies and two minor versions, each published as a copy of
  // its draft of docs/proposals until the proposal path runs on a hub and adds the proposal line.
  const draftOf = (file: string) => readFileSync(join(CATALOG_DIR, "..", "docs", "proposals", file), "utf8");
  const publishedOf = (name: string, version: string) =>
    readFileSync(join(CATALOG_DIR, name, `${version}.yaml`), "utf8").replace(/^proposal: .*\n/m, "");
  const classes = (o: { link_types: Record<string, { class: string }> }) =>
    Object.fromEntries(Object.entries(o.link_types).map(([n, l]) => [n, l.class]));
  const own = (o: { node_types: Record<string, { builtin: boolean; name: string }> }) =>
    Object.values(o.node_types)
      .filter((t) => !t.builtin)
      .map((t) => t.name)
      .sort();
  const anyGraph = (specs: readonly { scope: string; ontology?: string; types?: unknown }[] | undefined) =>
    (specs ?? [])
      .filter((s) => s.scope === "any_graph")
      .map((s) => `${s.ontology}/${s.types === "*" ? "*" : [...(s.types as Set<string>)].sort().join("|")}`)
      .sort();

  it("publishes web_ui from its draft: templates, entry points, and links to the technical graph", () => {
    expect(publishedOf("web_ui", "1.0.0")).toBe(draftOf("web_ui.yaml"));
    const web = catalog.get("web_ui", "1.0.0");
    expect(web.graph).toMatchObject({
      scope_anchor_types: ["application", "repository"],
      id_pattern: "web_ui/{application}",
      cardinality: "one_per_scope",
      replace: "graph",
    });
    expect(web.audience).toEqual(["technical"]);
    expect(own(web)).toEqual(["entry_point", "template", "unresolved_reference"]);
    expect(classes(web)).toEqual({
      includes: "contains",
      navigates: "depends_on",
      submits_to: "depends_on",
      calls_ajax: "depends_on",
      calls_code: "depends_on",
      renders: "depends_on",
      dispatches: "contains",
      code_implements: "implements",
    });
    expect(catalog.typeResolves("web_ui", "template", "code")).toBe(true);
    expect(web.node_types.template?.attributes.engine?.values).toEqual(["jsp", "freemarker", "velocity", "vue"]);
    expect(web.node_types.entry_point?.attributes.kind?.values).toEqual([
      "servlet",
      "servlet_dispatch",
      "spring_route",
    ]);
    // Never a duplicate of the technical graph: routes, components and code are technical endpoints.
    expect(anyGraph(web.link_types.navigates?.target)).toEqual(["technical/route"]);
    expect(anyGraph(web.link_types.includes?.target)).toEqual(["technical/component"]);
    expect(anyGraph(web.link_types.code_implements?.source)).toEqual(["technical/class", "technical/method"]);
    expect(
      new RegExp(web.node_types.entry_point?.natural_key.pattern ?? "").test("entry_point:ANY:/order.do?task=save"),
    ).toBe(true);
  });

  it("publishes transaction_engine from its draft: transactions, steps, checks, actions and their classes", () => {
    expect(publishedOf("transaction_engine", "1.0.0")).toBe(draftOf("transaction_engine.yaml"));
    const tx = catalog.get("transaction_engine");
    expect(tx.graph).toMatchObject({ id_pattern: "transaction_engine/{application}", replace: "graph" });
    expect(tx.audience).toEqual(["technical", "business"]);
    expect(own(tx)).toEqual(["action", "check", "step", "transaction", "unresolved_reference"]);
    expect(classes(tx)).toEqual({
      has_step: "contains",
      next_step: "precedes",
      has_check: "contains",
      has_action: "contains",
      code_implements: "implements",
      uses_code: "depends_on",
      runs_transaction: "depends_on",
    });
    for (const t of ["transaction", "step", "check", "action"])
      expect(catalog.typeResolves("transaction_engine", t, "configuration"), t).toBe(true);
    expect(tx.link_types.has_step?.attributes.order).toMatchObject({
      type: "integer",
      required: true,
      volatile: false,
    });
  });

  it("publishes initiative from its draft: a project's brief, needs, impacts and gates", () => {
    expect(publishedOf("initiative", "1.0.0")).toBe(draftOf("initiative.yaml"));
    const ini = catalog.get("initiative", "1.0.0");
    expect(ini.graph).toMatchObject({ scope_anchor_types: ["project"], id_pattern: "initiative/{project}" });
    expect(ini.audience).toEqual(["business", "governance"]);
    expect(own(ini)).toEqual(["brief", "gate", "impact", "initiative", "need", "unresolved_reference"]);
    expect(catalog.typeResolves("initiative", "brief", "document")).toBe(true);
    expect(ini.node_types.impact).toMatchObject({ anchor: "optional", anchor_types: ["application"] });
    expect(ini.link_types.impact_on?.class).toBe("concerns");
    expect(anyGraph(ini.link_types.impact_on?.target)).toEqual([
      "anchors/application",
      "anchors/external_system",
      "data_access/*",
      "database/*",
      "functional/*",
      "process/*",
      "technical/*",
      "transaction_engine/*",
      "web_ui/*",
    ]);
    expect(anyGraph(ini.link_types.discussed_in?.target)).toEqual([
      "workshop/answer",
      "workshop/question",
      "workshop/session",
    ]);
  });

  it("publishes process 1.1.0 from its draft: 1.0.0 plus the target flag and three links", () => {
    expect(publishedOf("process", "1.1.0")).toBe(draftOf("process-1.1.0.yaml"));
    const v10 = catalog.get("process", "1.0.0");
    const v11 = catalog.get("process", "1.1.0");
    expect(v11.version).toBe("1.1.0");
    for (const t of Object.keys(v10.link_types)) expect(v11.link_types[t], t).toEqual(v10.link_types[t]);
    for (const t of Object.keys(v10.node_types))
      if (t !== "process") expect(v11.node_types[t], t).toEqual(v10.node_types[t]);
    expect(v11.node_types.process?.attributes.target?.type).toBe("boolean");
    expect(v11.constraints).toEqual(v10.constraints);
    expect(Object.keys(v11.link_types).filter((t) => !(t in v10.link_types))).toEqual([
      "ui_realizes",
      "engine_realizes",
      "derives_from",
    ]);
    expect(classes(v11)).toMatchObject({
      ui_realizes: "implements",
      engine_realizes: "implements",
      derives_from: "derives_from",
    });
    expect(anyGraph(v11.link_types.ui_realizes?.source)).toEqual([
      "technical/component",
      "technical/route",
      "web_ui/entry_point",
      "web_ui/template",
    ]);
  });

  it("publishes process 1.2.0 from its draft: 1.1.0 with gateways and events realised by the code and the engine", () => {
    expect(publishedOf("process", "1.2.0")).toBe(draftOf("process-1.2.0.yaml"));
    const v11 = catalog.get("process", "1.1.0");
    const v12 = catalog.get("process");
    expect(v12).toMatchObject({ version: "1.2.0", status: "published" });
    expect(v12.graph).toEqual(v11.graph);
    expect(v12.constraints).toEqual(v11.constraints);
    expect(Object.keys(v12.node_types)).toEqual(Object.keys(v11.node_types));
    for (const t of Object.keys(v11.node_types)) expect(v12.node_types[t], t).toEqual(v11.node_types[t]);
    expect(Object.keys(v12.link_types)).toEqual(Object.keys(v11.link_types));
    const widened = ["implemented_by", "engine_realizes"];
    for (const t of Object.keys(v11.link_types))
      if (!widened.includes(t)) expect(v12.link_types[t], t).toEqual(v11.link_types[t]);
    const targets = (o: typeof v12, t: string) =>
      (o.link_types[t]?.target ?? []).flatMap((s) => (s.types === "*" ? ["*"] : [...(s.types as Set<string>)])).sort();
    for (const t of widened) {
      const before = v11.link_types[t];
      const after = v12.link_types[t];
      expect(after?.class, t).toBe("implements");
      expect(after?.source, t).toEqual(before?.source);
      expect(after?.gap, t).toBe(before?.gap);
      expect(targets(v12, t), t).toEqual(["event", "gateway", "task"]);
    }
    expect(targets(v11, "implemented_by")).toEqual(["task"]);
    expect(targets(v11, "engine_realizes")).toEqual(["gateway", "task"]);
    // a lane is an actor a person confirms; a screen realises a task only
    expect(targets(v12, "ui_realizes")).toEqual(["task"]);
    for (const t of widened) expect(targets(v12, t), t).not.toContain("lane");
    expect(v12.link_types.implemented_by?.typical?.has("method->gateway")).toBe(true);
    expect(v12.link_types.engine_realizes?.typical?.has("action->event")).toBe(true);
  });

  it("publishes workshop 1.1.0 from its draft: 1.0.0 with screens, transactions and initiatives as targets", () => {
    expect(publishedOf("workshop", "1.1.0")).toBe(draftOf("workshop-1.1.0.yaml"));
    const v10 = catalog.get("workshop", "1.0.0");
    const v11 = catalog.get("workshop");
    expect(v11.version).toBe("1.1.0");
    expect(v11.graph).toEqual(v10.graph);
    expect(v11.audience).toEqual(v10.audience);
    expect(v11.constraints).toEqual(v10.constraints);
    expect(Object.keys(v11.node_types)).toEqual(Object.keys(v10.node_types));
    for (const t of Object.keys(v10.node_types)) expect(v11.node_types[t], t).toEqual(v10.node_types[t]);
    expect(Object.keys(v11.link_types)).toEqual(Object.keys(v10.link_types));
    expect(v11.link_types.contains).toEqual(v10.link_types.contains);
    const added = ["initiative/*", "transaction_engine/*", "web_ui/*"];
    for (const t of ["concerns", "decides", "contradicts"]) {
      const before = anyGraph(v10.link_types[t]?.target);
      expect(anyGraph(v11.link_types[t]?.target), t).toEqual([...before, ...added].sort());
      expect(v11.link_types[t]?.class, t).toBe(v10.link_types[t]?.class);
    }
    const typical = v11.link_types.concerns?.typical ?? new Set<string>();
    for (const shape of v10.link_types.concerns?.typical ?? []) expect(typical.has(shape), shape).toBe(true);
    // Typical shapes are expanded to type names: question->process/gateway is "question->gateway".
    for (const target of ["gateway", "template", "entry_point", "check", "impact"])
      for (const source of ["question", "note"]) expect(typical.has(`${source}->${target}`), target).toBe(true);
  });

  it("publishes database 1.1.0 from its draft: 1.0.0 with one graph per schema of an application", () => {
    expect(publishedOf("database", "1.1.0")).toBe(draftOf("database-1.1.0.yaml"));
    const v10 = catalog.get("database", "1.0.0");
    const v11 = catalog.get("database");
    expect(v11).toMatchObject({ version: "1.1.0", status: "published" });
    expect(v11.proposal).toMatch(/^proposal:\d{8}T\d{6}Z-[0-9a-f]+$/);
    expect(v10.status).toBe("published");
    expect(v11.graph).toEqual({
      ...v10.graph,
      cardinality: "many_per_scope",
      id_pattern: "database/{application}[-{schema}]",
    });
    expect(v11.audience).toEqual(v10.audience);
    expect(v11.type_groups).toEqual(v10.type_groups);
    expect(v11.constraints).toEqual(v10.constraints);
    expect(Object.keys(v11.node_types)).toEqual(Object.keys(v10.node_types));
    for (const t of Object.keys(v10.node_types)) expect(v11.node_types[t], t).toEqual(v10.node_types[t]);
    expect(Object.keys(v11.link_types)).toEqual(Object.keys(v10.link_types));
    for (const t of Object.keys(v10.link_types)) expect(v11.link_types[t], t).toEqual(v10.link_types[t]);
    expect(v11.description).toContain("database/<application>-<schema>");
  });

  it("publishes initiative 1.1.0 from its draft: 1.0.0 plus anchoring points, epics and user stories", () => {
    expect(publishedOf("initiative", "1.1.0")).toBe(draftOf("initiative-1.1.0.yaml"));
    const v10 = catalog.get("initiative", "1.0.0");
    const v11 = catalog.get("initiative");
    expect(v11).toMatchObject({ version: "1.1.0", status: "published" });
    expect(v11.graph).toEqual(v10.graph);
    expect(v11.audience).toEqual(v10.audience);
    for (const t of Object.keys(v10.node_types)) expect(v11.node_types[t], t).toEqual(v10.node_types[t]);
    expect(own(v11)).toEqual([...own(v10), "anchoring_point", "epic", "user_story"].sort());
    // Three links of 1.0.0 widen for the new types (found by the FDV rehearsal): contains (anchoring points and
    // epics are parts), discussed_in (a point, an epic or a story is discussed too), examines (a design gate examines
    // epics and anchoring points). Every other link type is unchanged.
    const widened = new Set(["contains", "discussed_in", "examines"]);
    for (const t of Object.keys(v10.link_types))
      if (!widened.has(t)) expect(v11.link_types[t], t).toEqual(v10.link_types[t]);
    const sameGraphTypes = (ends: unknown) =>
      (ends as { scope: string; types: Set<string> }[])
        .flatMap((e) => (e.scope === "same_graph" ? [...e.types] : []))
        .sort();
    expect(sameGraphTypes(v11.link_types.discussed_in?.source)).toEqual(
      [...sameGraphTypes(v10.link_types.discussed_in?.source), "anchoring_point", "epic", "user_story"].sort(),
    );
    expect(sameGraphTypes(v11.link_types.examines?.target)).toEqual(
      [...sameGraphTypes(v10.link_types.examines?.target), "anchoring_point", "epic"].sort(),
    );
    expect(Object.keys(v11.link_types).filter((t) => !(t in v10.link_types))).toEqual([
      "anchors_on",
      "equivalent_to",
      "concerns_step",
      "groups",
      "breaks_down",
      "delivers",
    ]);
    expect(v11.link_types.contains?.class).toBe("contains");
    // The part group now holds anchoring points and epics, so the first constraint lists them too.
    expect(v11.constraints.slice(0, v10.constraints.length).map((c) => c.id)).toEqual(v10.constraints.map((c) => c.id));
    expect(v11.constraints[0]?.node_types).toEqual([
      ...(v10.constraints[0]?.node_types ?? []),
      "anchoring_point",
      "epic",
    ]);
    expect(v11.constraints.slice(v10.constraints.length).map((c) => c.id)).toEqual([
      "anchoring_points_are_located",
      "user_stories_are_in_an_epic",
    ]);
    const point = v11.node_types.anchoring_point;
    expect(point).toMatchObject({ anchor: "optional", anchor_types: ["application"], gap: "never" });
    expect(point?.attributes.kind?.values).toEqual(["service", "procedure", "rule", "table", "interface"]);
    expect(point?.attributes.coverage?.values).toEqual(["full", "partial", "none", "unknown"]);
    expect(point?.attributes.scenario?.values).toEqual([
      "port_to_front",
      "existing_service",
      "extend_service",
      "new_service",
      "new_procedure",
      "unknown",
    ]);
    expect(v11.node_types.epic?.attributes.order?.type).toBe("integer");
    expect(v11.node_types.user_story?.attributes.complexity?.values).toEqual(["S", "M", "C", "VC", "unknown"]);
    expect(anyGraph(v11.link_types.anchors_on?.target)).toEqual([
      "database/*",
      "technical/*",
      "transaction_engine/*",
      "web_ui/*",
    ]);
    expect(anyGraph(v11.link_types.equivalent_to?.target)).toEqual(["technical/*"]);
    expect(anyGraph(v11.link_types.concerns_step?.target)).toEqual(["process/task"]);
    expect(anyGraph(v11.link_types.groups?.target)).toEqual(["process/task"]);
    expect(anyGraph(v11.link_types.delivers?.target)).toEqual([
      "process/task",
      "transaction_engine/*",
      "web_ui/entry_point",
      "web_ui/template",
    ]);
  });

  it("publishes web_ui 1.1.0 from its draft: 1.0.0 with two more kinds of entry point, the CXF endpoints", () => {
    expect(publishedOf("web_ui", "1.1.0")).toBe(draftOf("web_ui-1.1.0.yaml"));
    const v10 = catalog.get("web_ui", "1.0.0");
    const v11 = catalog.get("web_ui", "1.1.0");
    expect(v11).toMatchObject({ version: "1.1.0", status: "published" });
    expect(own(v11)).toEqual(own(v10));
    expect(classes(v11)).toEqual(classes(v10));
    expect(v11.node_types.entry_point?.attributes.kind?.values).toEqual([
      ...(v10.node_types.entry_point?.attributes.kind?.values ?? []),
      "jaxrs_route",
      "soap_operation",
    ]);
    const key = new RegExp(v11.node_types.entry_point?.natural_key.pattern ?? "");
    expect(key.test("entry_point:GET:/ws/orders/{id}/status")).toBe(true);
    expect(key.test("entry_point:POST:/ws/BillingPort#notifyCancellation")).toBe(true);
  });

  it("publishes web_ui 1.2.0 from its draft: 1.1.0 with widgets, controller requests and two link endpoints", () => {
    expect(publishedOf("web_ui", "1.2.0")).toBe(draftOf("web_ui-1.2.0.yaml"));
    const v11 = catalog.get("web_ui", "1.1.0");
    const v12 = catalog.get("web_ui", "1.2.0");
    expect(v12).toMatchObject({ version: "1.2.0", status: "published" });
    expect(own(v12)).toEqual(own(v11));
    expect(classes(v12)).toEqual(classes(v11));
    expect(v12.node_types.template?.attributes.engine?.values).toEqual([
      ...(v11.node_types.template?.attributes.engine?.values ?? []),
      "widget",
    ]);
    expect(v12.node_types.template?.attributes.widget_kind?.values).toEqual(["screen", "form", "grid", "menu"]);
    expect(v12.node_types.template?.attributes.widget_kind?.required).toBeFalsy();
    expect(v12.node_types.entry_point?.attributes.kind?.values).toEqual([
      ...(v11.node_types.entry_point?.attributes.kind?.values ?? []),
      "controller_request",
    ]);
    const key = new RegExp(v12.node_types.template?.natural_key.pattern ?? "");
    expect(key.test("template:applications/shop/widget/shop/ShopScreens.xml#Main")).toBe(true);
    expect(
      new RegExp(v12.node_types.entry_point?.natural_key.pattern ?? "").test("entry_point:ANY:/shop/control/main"),
    ).toBe(true);
  });

  it("publishes anchors 1.1.0 from its draft: 1.0.0 and the link application_contains from an application to an application", () => {
    expect(publishedOf("anchors", "1.1.0")).toBe(draftOf("anchors-1.1.0.yaml"));
    const v10 = catalog.get("anchors", "1.0.0");
    const v11 = catalog.get("anchors");
    expect(v11).toMatchObject({ version: "1.1.0", status: "published" });
    expect(Object.keys(v11.node_types)).toEqual(Object.keys(v10.node_types));
    expect(Object.keys(v11.link_types)).toEqual(
      Object.keys(v10.link_types).flatMap((k) =>
        k === "application_has_repository" ? [k, "application_contains"] : [k],
      ),
    );
    for (const k of Object.keys(v10.link_types)) expect(v11.link_types[k], k).toEqual(v10.link_types[k]);
    expect(v11.constraints).toEqual(v10.constraints);
    expect(v11.graph).toEqual(v10.graph);
    const contains = v11.link_types.application_contains;
    expect(contains).toMatchObject({ class: "contains", gap: "never" });
    expect(contains?.source).toEqual([{ scope: "same_graph", types: new Set(["application"]) }]);
    expect(contains?.target).toEqual([{ scope: "same_graph", types: new Set(["application"]) }]);
  });

  it("publishes view 1.1.0 from its draft: 1.0.0 and the presentation diagram, every type and rule otherwise unchanged", () => {
    expect(publishedOf("view", "1.1.0")).toBe(draftOf("view-1.1.0.yaml"));
    const v10 = catalog.get("view", "1.0.0");
    const v11 = catalog.get("view");
    expect(v11).toMatchObject({ version: "1.1.0", status: "published" });
    expect(Object.keys(v11.node_types)).toEqual(Object.keys(v10.node_types));
    expect(Object.keys(v11.link_types)).toEqual(Object.keys(v10.link_types));
    expect(v11.constraints).toEqual(v10.constraints);
    expect(v11.graph).toEqual(v10.graph);
    const a10 = v10.node_types.view?.attributes ?? {};
    const a11 = v11.node_types.view?.attributes ?? {};
    expect(Object.keys(a11)).toEqual(Object.keys(a10));
    for (const k of Object.keys(a10)) {
      if (k === "presentation" || k === "cypher") continue;
      expect(a11[k], k).toEqual(a10[k]);
    }
    expect(a10.presentation?.values).toEqual(["table", "paths", "map", "bpmn"]);
    expect(a11.presentation?.values).toEqual(["table", "paths", "map", "diagram", "bpmn"]);
    expect(a11.presentation?.required).toBe(true);
    expect(a11.presentation?.description).toMatch(/source, target, label, count, kind/);
    expect({ ...v11.node_types.view, attributes: undefined, description: undefined }).toEqual({
      ...v10.node_types.view,
      attributes: undefined,
      description: undefined,
    });
  });

  it("publishes data_access 1.3.0 from its draft: Hibernate mappings and hosts, every other type unchanged", () => {
    expect(publishedOf("data_access", "1.3.0")).toBe(draftOf("data_access-1.3.0.yaml"));
    const v12 = catalog.get("data_access", "1.2.0");
    const v13 = catalog.get("data_access", "1.3.0");
    expect(v13.version).toBe("1.3.0");
    const changed = ["descriptor", "row_mapping", "embedded_sql"];
    for (const t of Object.keys(v12.node_types))
      if (!changed.includes(t)) expect(v13.node_types[t], t).toEqual(v12.node_types[t]);
    for (const t of Object.keys(v12.link_types))
      if (!changed.includes(t)) expect(v13.link_types[t], t).toEqual(v12.link_types[t]);
    expect(Object.keys(v13.node_types)).toEqual(Object.keys(v12.node_types));
    expect(Object.keys(v13.link_types)).toEqual(Object.keys(v12.link_types));
    const pattern = new RegExp(v13.node_types.descriptor?.natural_key.pattern ?? "");
    expect(pattern.test("file:src/main/resources/toyapp/Order.hbm.xml")).toBe(true);
    expect(pattern.test("file:JSON/Allowance.json")).toBe(true);
    expect(v13.node_types.descriptor?.attributes.bindings?.required).toBe(false);
    expect(v13.link_types.row_mapping?.attributes.mechanism?.values).toContain("hibernate_mapping");
    expect(v13.link_types.embedded_sql?.attributes.host?.values).toContain("hibernate");
  });

  it("expands merge keys and drops x- keys in the served document", () => {
    for (const o of catalog.list()) {
      const keys = keysDeep(o.expanded);
      expect(keys.has("<<")).toBe(false);
      expect([...keys].filter((k) => k.startsWith("x-"))).toEqual([]);
      const reparsed = parse(catalog.expandedYaml(o.name, o.version));
      expect(reparsed).toEqual(o.expanded);
      expect(catalog.expandedYaml(o.name, o.version)).not.toMatch(/[&*]a\d|<<:/);
    }
    const method = catalog.get("technical").node_types.method;
    expect(method?.label_attribute).toBe("qualified_name");
    expect(method?.attributes.start_line).toEqual(
      expect.objectContaining({ type: "integer", required: true, volatile: true }),
    );
    expect(method?.form).toContain("signature");
    expect(method?.description).toMatch(/out-of-line/);
  });

  it("declares the body fingerprint of technical 1.1.0 only", () => {
    const v11 = catalog.get("technical", "1.1.0");
    expect(v11.node_types.method?.fingerprint).toBe("body_hash");
    expect(v11.node_types.class?.fingerprint).toBe("body_hash");
    expect(v11.node_types.file?.fingerprint).toBe("content_hash");
    expect(v11.node_types.method?.attributes.body_hash).toEqual(
      expect.objectContaining({ type: "string", required: false, volatile: true }),
    );
    expect(v11.node_types.unresolved_reference?.fingerprint).toBeUndefined();
    expect(catalog.get("technical", "1.0.0").node_types.method?.fingerprint).toBeUndefined();
    expect(catalog.get("technical", "1.0.0").node_types.method?.attributes.body_hash).toBeUndefined();
  });

  it("injects unresolved_anchor everywhere except anchors", () => {
    expect(catalog.get("anchors").node_types.unresolved_anchor).toBeUndefined();
    for (const name of ["technical", "governance"]) {
      const o = catalog.get(name);
      expect(o.node_types.unresolved_anchor).toBe(UNRESOLVED_ANCHOR_TYPE);
      expect((o.expanded as { node_types: Record<string, unknown> }).node_types.unresolved_anchor).toBeDefined();
    }
    expect(UNRESOLVED_ANCHOR_TYPE.builtin).toBe(true);
    expect(UNRESOLVED_ANCHOR_TYPE.gap).toBe("always");
  });

  it("resolves endpoints, groups and typical shapes", () => {
    const technical = catalog.get("technical");
    const calls = technical.link_types.calls;
    expect(calls?.class).toBe("depends_on");
    expect(calls?.source).toHaveLength(1);
    const spec = calls?.source[0];
    expect(spec?.scope).toBe("same_graph");
    if (spec?.scope === "same_graph") {
      expect(spec.types.size).toBe(23);
      expect(spec.types.has("file")).toBe(true);
    }
    expect(calls?.typical.has("method->function")).toBe(true);
    expect(calls?.typical.has("file->method")).toBe(true);
    expect(technical.link_types.references?.typical.size).toBe(0);
    expect(technical.type_groups.code).toHaveLength(23);
    const concerns = catalog.get("governance").link_types.proposal_concerns;
    expect(concerns?.target).toEqual([{ scope: "any_graph", ontology: "anchors", types: "*" }]);
    expect(technical.constraints.find((c) => c.id === "symbols_are_contained")?.node_types).toHaveLength(22);
  });

  it("answers get, has, parseRef, resolvability", () => {
    expect(catalog.has("technical")).toBe(true);
    expect(catalog.has("technical", "9.9.9")).toBe(false);
    expect(() => catalog.get("no_such_ontology")).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
    expect(() => catalog.get("technical", "2.0.0")).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
    expect(catalog.parseRef("technical@1.0.0")).toEqual({ name: "technical", version: "1.0.0" });
    for (const bad of ["technical", "technical@1.0", "Technical@1.0.0", "@1.0.0"]) {
      expect(() => catalog.parseRef(bad)).toThrow(expect.objectContaining({ code: "INVALID_ARGUMENT" }));
    }
    expect(catalog.isResolvable("code")).toBe(true);
    expect(catalog.isResolvable("configuration")).toBe(true);
    expect(catalog.isResolvable("contract")).toBe(false);
    expect(catalog.isResolvable("document")).toBe(true);
    expect(catalog.typeResolves("technical", "method", "code")).toBe(true);
    expect(catalog.typeResolves("technical@1.0.0", "file", "configuration")).toBe(true);
    expect(catalog.typeResolves("technical", "method", "configuration")).toBe(false);
    expect(catalog.typeResolves("technical", "unresolved_reference", "code")).toBe(false);
    expect(catalog.typeResolves("nope", "method", "code")).toBe(false);
    expect(() => catalog.expandedYaml("technical", "2.0.0")).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
  });

  it("keeps the source, its sha256 and the file", () => {
    const o = catalog.get("anchors", "1.0.0");
    expect(o.source).toBe(readFileSync(join(CATALOG_DIR, "anchors", "1.0.0.yaml"), "utf8"));
    expect(o.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(o.file).toBe(join(CATALOG_DIR, "anchors", "1.0.0.yaml"));
    expect(o.graph).toEqual({
      scope_anchor_types: [],
      cardinality: "single",
      id_pattern: "anchors",
      default_owner: "role:steward",
      always_review: true,
      replace: "none",
    });
  });
});

describe("catalog versions", () => {
  const v = (version: string, status: string) => {
    const doc = demoDocument();
    doc.version = version;
    doc.status = status;
    return { file: `catalog/demo/${version}.yaml`, text: yamlOf(doc) };
  };

  it("serves the latest published version when none is given", () => {
    const catalog = catalogFromFiles([
      ...catalogFiles(),
      v("1.0.0", "published"),
      v("1.10.0", "published"),
      v("2.0.0", "deprecated"),
    ]);
    expect(catalog.get("demo").version).toBe("1.10.0");
    expect(catalog.get("demo", "2.0.0").status).toBe("deprecated");
    expect(
      catalog
        .list()
        .filter((o) => o.name === "demo")
        .map((o) => o.version),
    ).toEqual(["1.0.0", "1.10.0", "2.0.0"]);
  });

  it("resolves cross-ontology endpoints after all files are parsed", () => {
    const catalog = catalogFromFiles([v("1.0.0", "published"), ...catalogFiles()]);
    const spec = catalog.get("demo").link_types.implements_rule?.source[0];
    expect(spec?.scope).toBe("any_graph");
    if (spec?.scope === "any_graph" && spec.types !== "*") {
      expect([...spec.types].sort()).toEqual(["component", "function", "method", "route"]);
    }
  });

  it("parseOntology leaves other ontologies for the catalog to resolve", () => {
    const o = parseOntology(v("1.0.0", "published").text, "catalog/demo/1.0.0.yaml");
    expect(o.ref).toBe("demo@1.0.0");
    expect(o.link_types.about?.target).toEqual([
      { scope: "any_graph", ontology: "anchors", types: new Set(["application"]) },
    ]);
  });

  it("reports every issue of every file in one CatalogError", () => {
    const broken = demoDocument();
    at(broken, "node_types.rule").form = ["nope"];
    at(broken, "link_types.shows").class = "calls";
    const other = { ...demoDocument(), ontology: "other" };
    let error: unknown;
    try {
      catalogFromFiles([
        ...catalogFiles(),
        { file: "catalog/demo/1.0.0.yaml", text: yamlOf(broken) },
        { file: "catalog/other/1.0.0.yaml", text: yamlOf({ ...other, foo: 1 }) },
      ]);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(CatalogError);
    const issues = (error as CatalogError).issues;
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ file: "catalog/demo/1.0.0.yaml", path: "node_types.rule.form.0" }),
        expect.objectContaining({ file: "catalog/demo/1.0.0.yaml", path: "link_types.shows.class" }),
        expect.objectContaining({ file: "catalog/other/1.0.0.yaml", path: "foo" }),
      ]),
    );
    expect((error as CatalogError).message).toContain("catalog/demo/1.0.0.yaml: node_types.rule.form.0: ");
  });

  it("loadCatalog reports a missing directory", () => {
    expect(() => loadCatalog(join(CATALOG_DIR, "missing"))).toThrow(CatalogError);
  });
});
