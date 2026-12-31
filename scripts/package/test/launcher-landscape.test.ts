// kanopai app add --from (docs/AGENTIC-SETUP-DESIGN.md sections 2, 3 and 5): the survey's applications.json checked,
// turned into one anchors submission and one landscape submission, the map every reader receives, and the lines of
// kanopai status --parts. The fixture is written here: two services, one batch, one library, one faulty part.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeltaItem, SubmissionHeader } from "../../../server/src/contract/index.ts";
import { applicationOf, dependsOn, parseApplicationPaths } from "../../../server/src/contract/index.ts";
import { parsePrincipals } from "../../../server/src/core/index.ts";
import { loadCatalog, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import {
  APPLICATION_PATHS_MAX,
  applicationPathsText,
  componentText,
  DATA_TECHNOLOGIES,
  diffLine,
  keyVariables,
  type LandscapePart,
  landscapeOntology,
  landscapeRepositories,
  linkKey,
  main,
  missingKeys,
  partMissing,
  partsStatusLines,
  planFromSurvey,
  repositoryLocator,
  START_TECHNOLOGIES,
  sharedRepositoryCalls,
  surveyAnchorItems,
  surveyLandscapeItems,
  surveyPlanLines,
  UNREAD_DATA_TECHNOLOGIES,
  UNREAD_START_TECHNOLOGIES,
  UNREAD_WEB_TECHNOLOGIES,
  USAGE,
  WEB_TECHNOLOGIES,
} from "../template/bin/kanopai.ts";

const CATALOG = new URL("../../../catalog", import.meta.url).pathname;
const principals = readFileSync(new URL("../template/config/principals.yaml", import.meta.url), "utf8");

const app = (slug: string, kind: string, paths: string[], extra: Record<string, unknown> = {}) => ({
  slug,
  name: slug.replace(/-/g, " "),
  kind,
  macro: "shop",
  repository: "shop",
  paths,
  technologies: ["java"],
  evidence: [{ file: `${paths[0]}pom.xml`, kind: "build" }],
  built: "yes",
  deployed: "yes",
  components: [],
  status: "proposed",
  aliases: [],
  notes: "",
  ...extra,
});

function survey(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: "kanopai-survey/1",
    kanopai_version_described: "0.26",
    surveyed_on: "2026-12-17",
    pass: "first",
    repositories: [{ id: "shop", location: "shop", revision: "4f2a9c1", git: true }],
    macro_applications: [{ slug: "shop", name: "Shop", applications: ["order-service", "stock-sync", "user-service"] }],
    applications: [
      app("order-service", "service", ["order-service/"], { technologies: ["java", "jpa", "spring-mvc"] }),
      app("stock-sync", "batch", ["order-service/src/main/java/shop/stock/"]),
      app("user-service", "service", ["user-service/"]),
      app("ghost-service", "service", ["ghost/"]),
    ],
    libraries: [
      {
        slug: "shop-common",
        name: "Common model",
        repository: "shop",
        paths: ["common/"],
        technologies: ["java"],
        used_by: ["order-service", "user-service"],
        evidence: [{ file: "common/pom.xml", kind: "build" }],
      },
    ],
    infrastructure: [],
    cited_absent: [],
    unexplained_markers: [],
    technologies: [],
    links: [],
    estimate: { lines: [], workflow_hours: [0, 0], tokens: null, left_out: [], assumptions: [], would_move_it: [] },
    assumptions: [],
    not_opened: [],
    ...overrides,
  };
}

let tmp: string;
let file: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-landscape-"));
  for (const dir of ["order-service/src/main/java/shop/stock", "user-service", "common"])
    mkdirSync(join(tmp, "shop", dir), { recursive: true });
  mkdirSync(join(tmp, "out"));
  file = join(tmp, "out", "applications.json");
  writeFileSync(file, JSON.stringify(survey(), null, 2));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const plan = () => planFromSurvey(readFileSync(file, "utf8"), repositoryLocator(file, tmp));

describe("kanopai app add --from: the check", () => {
  it("keeps the two services, the batch and the library, and names the faulty part without stopping the others", () => {
    const p = plan();
    expect(p.platform).toEqual({ slug: "shop", name: "Shop" });
    expect(p.parts.map((x) => `${x.kind}:${x.slug}`)).toEqual([
      "service:order-service",
      "library:shop-common",
      "batch:stock-sync",
      "service:user-service",
    ]);
    expect(p.faults).toEqual([{ slug: "ghost-service", message: "no path exists in repository shop (ghost)" }]);
    expect(p.repositories).toEqual([{ id: "shop", location: "shop", mode: "platform", application: "shop" }]);
    const lines = surveyPlanLines(p);
    expect(lines.at(-2)).toBe("error: ghost-service: no path exists in repository shop (ghost)");
    expect(lines.at(-1)).toMatch(/^1 error\(s\): this line is left out.*run the same command again/);
  });

  it("refuses the whole file only when it cannot be read as one platform", () => {
    expect(() => planFromSurvey("{")).toThrow(/not valid JSON/);
    expect(() => planFromSurvey(JSON.stringify(survey({ format: "other/1" })))).toThrow(/expected "kanopai-survey\/1"/);
    const two = survey({
      macro_applications: [
        { slug: "a", name: "A" },
        { slug: "b", name: "B" },
      ],
    });
    expect(() => planFromSurvey(JSON.stringify(two))).toThrow(/2 macro applications: one file declares one platform/);
  });

  it("names a bad kind, a path in two parts and a used_by naming no application, each on its own line", () => {
    const s = survey();
    const apps = s.applications as Record<string, unknown>[];
    apps.push(app("twin", "service", ["user-service"]), app("odd", "daemon", ["odd/"]));
    (s.libraries as { used_by: string[] }[])[0]?.used_by.push("nobody");
    const p = planFromSurvey(JSON.stringify(s), repositoryLocator(file, tmp));
    expect(p.faults.map((f) => f.slug).sort()).toEqual(["ghost-service", "odd", "shop-common", "twin"]);
    expect(p.faults.find((f) => f.slug === "twin")?.message).toBe('path "user-service" is already in user-service');
    expect(p.parts.map((x) => x.slug)).toEqual(["order-service", "stock-sync", "user-service"]);
  });

  it("applies the consultant's corrections: a discarded line, a merge, a new name, Windows paths", () => {
    const s = survey();
    const apps = s.applications as Record<string, unknown>[];
    apps[3] = app("ghost-service", "service", ["ghost/"], { status: "discarded" });
    apps[1] = app("stock-sync", "batch", ["order-service\\src\\main\\java\\shop\\stock\\"], {
      merged_into: "order-service",
    });
    apps[2] = app("user-service", "service", [".\\user-service\\"], { name: "Users", status: "confirmed" });
    const p = planFromSurvey(JSON.stringify(s), repositoryLocator(file, tmp));
    expect(p.faults).toEqual([]);
    expect(p.discarded).toEqual(["ghost-service"]);
    const order = p.parts.find((x) => x.slug === "order-service");
    expect(order?.paths).toEqual(["order-service", "order-service/src/main/java/shop/stock"]);
    expect(order?.mergedFrom).toEqual(["stock-sync"]);
    expect(p.parts.find((x) => x.slug === "user-service")).toMatchObject({
      name: "Users",
      paths: ["user-service"],
      status: "confirmed",
    });
  });

  it("does not check the paths of a repository it cannot find here, and says so", () => {
    const p = planFromSurvey(readFileSync(file, "utf8"));
    expect(p.faults).toEqual([]);
    expect(p.warnings[0]).toMatch(/repository shop: location "shop" not found on this machine, paths not checked/);
  });

  it("warns about the lines the consultant never confirmed", () => {
    expect(planFromSurvey(readFileSync(file, "utf8")).warnings).toContainEqual(
      expect.stringMatching(
        /^4 lines are still proposed, never confirmed .*\(order-service, stock-sync, user-service, ghost-service\)/,
      ),
    );
    const confirmed = survey({
      applications: [app("order-service", "service", ["order-service/"], { status: "confirmed" })],
    });
    expect(planFromSurvey(JSON.stringify(confirmed)).warnings.join("\n")).not.toMatch(/proposed/);
  });

  it("--check prints the plan, writes nothing and needs no hub", async () => {
    const out: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => out.push(line));
    // The location "shop" is found next to the output folder, where the survey ran.
    expect(await main(["app", "add", "--from", file, "--check"], join(tmp, "nowhere"))).toBe(1);
    expect(out[0]).toBe("platform application:shop (Shop): 3 applications, 1 libraries");
    expect(out.some((l) => l.startsWith("error: ghost-service"))).toBe(true);
    expect(USAGE).toContain("app add --from <applications.json> [--check]");
    expect(USAGE).toContain("status [--parts]");
  });
});

describe("kanopai app add --from: what is submitted", () => {
  const evidence = [{ ref: "launcher" }];

  it("one anchors submission: the platform, its repository, one application per application part, never a library", () => {
    const items = surveyAnchorItems(plan(), { nodes: new Set(), links: new Set() }, evidence) as {
      op: string;
      key?: string;
      type: string;
      source?: { key: string };
      target?: { key: string };
    }[];
    expect(items.filter((i) => i.op === "upsert_node").map((i) => i.key)).toEqual([
      "application:shop",
      "repository:shop",
      "application:order-service",
      "application:stock-sync",
      "application:user-service",
    ]);
    const links = items
      .filter((i) => i.op === "upsert_link")
      .map((i) => linkKey(i.type, i.source?.key ?? "", i.target?.key ?? ""));
    expect(links).toContain("application_has_repository|application:shop|repository:shop");
    expect(links).toContain("application_contains|application:shop|application:stock-sync");
    expect(links).toContain("application_has_repository|application:stock-sync|repository:shop");
    expect(links).toHaveLength(7);
  });

  it("run twice, submits nothing to anchors: everything is held", () => {
    const first = surveyAnchorItems(plan(), { nodes: new Set(), links: new Set() }, evidence) as {
      op: string;
      key?: string;
      type: string;
      source?: { key: string };
      target?: { key: string };
    }[];
    const nodes = new Set(first.filter((i) => i.op === "upsert_node").map((i) => i.key as string));
    const links = new Set(
      first.filter((i) => i.op === "upsert_link").map((i) => linkKey(i.type, i.source?.key ?? "", i.target?.key ?? "")),
    );
    expect(surveyAnchorItems(plan(), { nodes, links }, evidence)).toEqual([]);
  });

  it("the anchors pass the kernel's validation of anchors@1.1.0, and the landscape that of landscape@1.0.0", () => {
    const catalog = loadCatalog(CATALOG);
    const env = Object.fromEntries(keyVariables(principals).map((v, i) => [v, `key-${i}`]));
    const reg = parsePrincipals(principals, env);
    const check = (
      header: SubmissionHeader,
      items: unknown[],
      principal: string,
      ontology: [string, string],
      evidenceCatalog: SubmissionHeader["evidence_catalog"],
    ) => {
      const p = reg.get(principal);
      if (!p) throw new Error(principal);
      expect(validateHeader(header, catalog, p)).toEqual([]);
      const errors = items.flatMap(
        (item, index) =>
          validateItem(item as DeltaItem, {
            ontology: catalog.get(...ontology),
            catalog,
            graphId: header.graph,
            seq: 0,
            index,
            evidenceCatalog: evidenceCatalog ?? {},
            principal: p,
            importing: false,
          }).errors,
      );
      expect(errors).toEqual([]);
    };
    const launcher = {
      launcher: { family: "human" as const, target: { uri: "kanopai:launcher/app-add-from" }, note: "test" },
    };
    check(
      { graph: "anchors", ontology: "anchors@1.1.0", title: "t", scope: [], evidence_catalog: launcher },
      surveyAnchorItems(plan(), { nodes: new Set(), links: new Set() }, evidence),
      "steward",
      ["anchors", "1.1.0"],
      launcher,
    );
    const survey_ = {
      survey: { family: "tool" as const, target: { uri: "kanopai-survey:applications.json?sha256=0" }, note: "t" },
      survey_used_by: {
        family: "inference" as const,
        target: { uri: "kanopai-survey:applications.json?sha256=0#used_by" },
        note: "t",
      },
    };
    check(
      {
        graph: "landscape/shop",
        ontology: "landscape@1.0.0",
        title: "t",
        scope: ["application:shop"],
        replace_scope: "graph",
        keep_contributions: true,
        evidence_catalog: survey_,
      },
      surveyLandscapeItems(plan()),
      "landscape",
      ["landscape", "1.0.0"],
      survey_,
    );
  });

  it("the landscape: every part, the library without anchor, uses_library from each user", () => {
    const items = surveyLandscapeItems(plan()) as {
      op: string;
      key?: string;
      anchor_ref?: string;
      type: string;
      source?: { key: string };
      target?: { key: string };
      attributes?: Record<string, unknown>;
    }[];
    const nodes = items.filter((i) => i.op === "upsert_node");
    expect(nodes.map((i) => [i.key, i.anchor_ref ?? null])).toEqual([
      ["part:order-service", "application:order-service"],
      ["part:shop-common", null],
      ["part:stock-sync", "application:stock-sync"],
      ["part:user-service", "application:user-service"],
    ]);
    expect(nodes[1]?.attributes).toMatchObject({ kind: "library", paths: ["common"], repository: "shop" });
    expect(items.filter((i) => i.op === "upsert_link").map((i) => `${i.source?.key}->${i.target?.key}`)).toEqual([
      "part:order-service->part:shop-common",
      "part:user-service->part:shop-common",
    ]);
  });
});

// A monolith (docs/AGENTIC-BRIEF.md section 8.5): one application whose components the survey declares, reduced from
// the OFBiz training survey (31 components there; five here, one from a client document).
function monolith(components: unknown[]): Record<string, unknown> {
  return survey({
    macro_applications: [{ slug: "erp", name: "ERP", applications: ["erp"] }],
    repositories: [{ id: "erp", location: "erp", revision: "a12cafc", git: true }],
    applications: [
      {
        ...app("erp", "server", ["applications/", "framework/", "themes/"]),
        macro: "erp",
        repository: "erp",
        status: "confirmed",
        components,
      },
    ],
    libraries: [],
  });
}

const OFBIZ_LIKE = [
  { name: "accounting", paths: ["applications/accounting/"], document: "Architecture v3, p. 12" },
  { name: "base", paths: ["framework/base/"] },
  { name: "entity", paths: ["framework/entity/"] },
  { name: "service", paths: ["framework/service"] },
  { name: "bluelight", paths: ["themes\\bluelight\\"] },
];

describe("kanopai app add --from: the components of a monolith (landscape@1.1.0)", () => {
  let erp: string;
  beforeEach(() => {
    for (const dir of [
      "applications/accounting",
      "framework/base",
      "framework/entity",
      "framework/service",
      "themes/bluelight",
    ])
      mkdirSync(join(tmp, "erp", dir), { recursive: true });
    erp = join(tmp, "out", "erp.json");
  });
  const planOf = (components: unknown[]) => {
    writeFileSync(erp, JSON.stringify(monolith(components)));
    return planFromSurvey(readFileSync(erp, "utf8"), repositoryLocator(erp, tmp));
  };

  it("carries each component onto the part, the application count unchanged: a monolith stays one application", () => {
    const p = planOf(OFBIZ_LIKE);
    expect(p.faults).toEqual([]);
    expect(p.parts.map((x) => x.slug)).toEqual(["erp"]);
    expect(p.parts[0]?.components).toEqual([
      { name: "accounting", paths: ["applications/accounting"], document: "Architecture v3, p. 12" },
      { name: "base", paths: ["framework/base"] },
      { name: "bluelight", paths: ["themes/bluelight"] },
      { name: "entity", paths: ["framework/entity"] },
      { name: "service", paths: ["framework/service"] },
    ]);
    const lines = surveyPlanLines(p);
    expect(lines[0]).toBe("platform application:erp (ERP): 1 applications, 0 libraries");
    expect(lines).toContain("  server  erp  applications, framework, themes  5 components");
    expect(lines).toContain("    component accounting  applications/accounting  (document: Architecture v3, p. 12)");
    expect(lines).toContain("    component base  framework/base");
    expect(lines.at(-1)).toBe("0 errors");
  });

  it("names a faulty component and leaves it out, the part and its other components applied", () => {
    const p = planOf([
      ...OFBIZ_LIKE,
      { name: "base", paths: ["framework/webapp/"] },
      { name: "outside", paths: ["plugins/ecommerce/"] },
      { name: "nowhere", paths: [] },
      { name: "a|b", paths: ["framework/"] },
      { name: "twice", paths: ["framework/entity"] },
      { name: "ghost", paths: ["framework/ghost"] },
      { paths: ["framework/widget"] },
    ]);
    expect(p.parts.map((x) => x.slug)).toEqual(["erp"]);
    expect(p.parts[0]?.components.map((c) => c.name)).toEqual(["accounting", "base", "bluelight", "entity", "service"]);
    expect(p.faults).toEqual([
      { slug: 'erp component "base"', message: "name used twice in this part" },
      { slug: 'erp component "outside"', message: 'path "plugins/ecommerce" is not under the paths of erp' },
      { slug: 'erp component "nowhere"', message: "no path" },
      { slug: 'erp component "a|b"', message: 'a name cannot hold "|"' },
      { slug: 'erp component "twice"', message: 'path "framework/entity" is already in entity' },
      { slug: 'erp component "ghost"', message: "no path exists (framework/ghost)" },
      { slug: "erp component #12", message: "no name" },
    ]);
    expect(surveyPlanLines(p)).toContain(
      'error: erp component "outside": path "plugins/ecommerce" is not under the paths of erp',
    );
  });

  it("writes the components on the part as name|document|paths, valid against landscape@1.1.0", () => {
    const p = planOf(OFBIZ_LIKE);
    const [node] = surveyLandscapeItems(p) as { key: string; attributes: Record<string, unknown> }[];
    expect(node?.key).toBe("part:erp");
    expect(node?.attributes.components).toEqual([
      "accounting|Architecture v3, p. 12|applications/accounting",
      "base||framework/base",
      "bluelight||themes/bluelight",
      "entity||framework/entity",
      "service||framework/service",
    ]);
    expect(componentText({ name: "web", paths: ["a", "b"] })).toBe("web||a|b");
    const catalog = loadCatalog(CATALOG);
    const env = Object.fromEntries(keyVariables(principals).map((v, i) => [v, `key-${i}`]));
    const principal = parsePrincipals(principals, env).get("landscape");
    if (!principal) throw new Error("landscape");
    const evidenceCatalog = {
      survey: { family: "tool" as const, target: { uri: "kanopai-survey:applications.json?sha256=0" }, note: "t" },
    };
    const errors = validateItem(node as unknown as DeltaItem, {
      ontology: catalog.get("landscape", "1.1.0"),
      catalog,
      graphId: "landscape/erp",
      seq: 0,
      index: 0,
      evidenceCatalog,
      principal,
      importing: false,
    }).errors;
    expect(errors).toEqual([]);
  });

  it("writes landscape@1.1.0 only when a part carries components or the graph is already in 1.1.0", () => {
    expect(landscapeOntology(planOf(OFBIZ_LIKE), null)).toBe("landscape@1.1.0");
    expect(landscapeOntology(planOf(OFBIZ_LIKE), "1.0.0")).toBe("landscape@1.1.0");
    expect(landscapeOntology(planOf([]), null)).toBe("landscape@1.0.0");
    expect(landscapeOntology(planOf([]), "1.0.0")).toBe("landscape@1.0.0");
    expect(landscapeOntology(planOf([]), "1.1.0")).toBe("landscape@1.1.0");
    // a re-run without components writes the part without the attribute: the replace removes the old list
    const [node] = surveyLandscapeItems(planOf([])) as { attributes: Record<string, unknown> }[];
    expect(node?.attributes).not.toHaveProperty("components");
  });

  it("gives a merged line's components to the part it is merged into", () => {
    const s = monolith([{ name: "base", paths: ["framework/base"] }]);
    (s.applications as Record<string, unknown>[]).push({
      ...app("erp-themes", "front", ["themes/bluelight/"]),
      macro: "erp",
      repository: "erp",
      merged_into: "erp",
      components: [{ name: "bluelight", paths: ["themes/bluelight"] }],
    });
    writeFileSync(erp, JSON.stringify(s));
    const p = planFromSurvey(readFileSync(erp, "utf8"), repositoryLocator(erp, tmp));
    expect(p.faults).toEqual([]);
    expect(p.parts[0]?.components.map((c) => c.name)).toEqual(["base", "bluelight"]);
  });
});

describe("the map the readers receive (APPLICATION_PATHS)", () => {
  const parts = (): LandscapePart[] =>
    plan().parts.map((p) => ({
      slug: p.slug,
      kind: p.kind,
      repository: p.repository,
      paths: p.paths,
      usedBy: p.usedBy,
    }));

  it("is read by the readers' own parser: the nested batch takes its files, the library is attributed apart", () => {
    const map = parseApplicationPaths(applicationPathsText(parts(), "shop"));
    expect(applicationOf("order-service/src/main/java/shop/Order.java", map)).toEqual({ application: "order-service" });
    expect(applicationOf("order-service/src/main/java/shop/stock/Sync.java", map)).toEqual({
      application: "stock-sync",
    });
    expect(applicationOf("common/src/Money.java", map)).toEqual({ library: "shop-common" });
    expect(applicationOf("docs/old.md", map)).toEqual({});
    expect(dependsOn("user-service/A.java", "order-service/B.java", map)).toBe(false);
    expect(dependsOn("user-service/A.java", "common/Money.java", map)).toBe(true);
  });

  it("the web-ui reader matches the calls inside a shared repository without being asked", () => {
    const map = applicationPathsText(parts(), "shop");
    const alone = JSON.stringify({ applications: { orders: ["src/"] }, libraries: {} });
    expect(sharedRepositoryCalls("web-ui", "shop", map, undefined)).toEqual({ REMOTE_GRAPHS: "web_ui/shop" });
    expect(sharedRepositoryCalls("web-ui", "shop", map, "web_ui/other")).toEqual({});
    expect(sharedRepositoryCalls("web-ui", "orders", alone, undefined)).toEqual({});
    expect(sharedRepositoryCalls("web-ui", "shop", undefined, undefined)).toEqual({});
    expect(sharedRepositoryCalls("batch", "shop", map, undefined)).toEqual({});
  });

  it("finds the repository of the reader's application by the same rule as the plan", () => {
    expect(landscapeRepositories("shop", parts())).toEqual([
      { id: "shop", location: "", mode: "platform", application: "shop" },
    ]);
  });

  it("several repositories: one application alone is loaded under it, a second shared one under its own name", () => {
    const s = survey({
      repositories: [
        { id: "core", location: "shop", revision: "1", git: true },
        { id: "front", location: "front", revision: "1", git: true },
        { id: "jobs", location: "jobs", revision: "1", git: true },
      ],
    });
    const apps = s.applications as Record<string, unknown>[];
    apps.splice(3, 1);
    for (const line of [...apps, ...(s.libraries as Record<string, unknown>[])]) line.repository = "core";
    apps.push(
      app("web", "front", ["./"], { repository: "front" }),
      app("job-a", "batch", ["a/"], { repository: "jobs" }),
      app("job-b", "batch", ["b/"], { repository: "jobs" }),
    );
    const p = planFromSurvey(JSON.stringify(s));
    expect(p.faults).toEqual([]);
    expect(p.repositories.map((r) => [r.id, r.mode, r.application])).toEqual([
      ["core", "platform", "shop"],
      ["front", "own", "web"],
      ["jobs", "named", "jobs"],
    ]);
    expect(p.limits.join("\n")).toMatch(/several repositories: make each one's application current/);
  });

  it("is refused above what a Windows environment variable holds, with what to do", () => {
    const long: LandscapePart[] = Array.from({ length: 600 }, (_, i) => ({
      slug: `part-${i}`,
      kind: "service",
      repository: "shop",
      paths: [`some/rather/long/folder/name/number/${i}/src/main/java/`],
      usedBy: [],
    }));
    expect(() => applicationPathsText(long, "shop")).toThrow(
      new RegExp(`over the ${APPLICATION_PATHS_MAX} an environment variable holds on Windows`),
    );
  });
});

describe("kanopai status --parts", () => {
  const columns = [
    "part",
    "kind",
    "technologies",
    "files",
    "symbols",
    "entry_points",
    "start_points",
    "data_links",
    "gaps",
  ];

  it("prints one line per part with what is loaded and what is missing", () => {
    const lines = partsStatusLines(columns, [
      ["order-service", "service", ["java", "jpa"], 40, 300, 12, 0, 0, 3],
      ["stock-sync", "batch", ["java"], 5, 20, 0, 0, 0, 0],
      ["user-service", "service", ["java"], 0, 0, 0, 0, 0, 0],
      { part: "shop-common", kind: "library", files: 8, symbols: 50, gaps: 1 },
    ]);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(
      /^order-service +service +files 40, symbols 300, entry points 12, .*gaps 3; missing: data links/,
    );
    expect(lines[1]).toMatch(/missing: start points \(batch reader\)$/);
    expect(lines[2]).toMatch(/missing: files \(check its paths/);
    expect(lines[3]).toMatch(/^shop-common .*missing: nothing$/);
    expect(partMissing({ kind: "front", files: 3, entry_points: 2, start_points: 0, data_links: 0 })).toEqual([]);
  });

  it("reports the missing starts of a service that consumes messages, by the survey's own technology ids", () => {
    const row = { kind: "service", files: 10, entry_points: 3, start_points: 0, data_links: 0 };
    expect(partMissing({ ...row, technologies: ["java", "messaging-rabbitmq"] })).toEqual([
      "start points (batch reader)",
    ]);
    expect(partMissing({ ...row, technologies: ["spring-data"] })).toEqual(["data links (data-access reader)"]);
    expect(partMissing({ ...row, technologies: ["java"] })).toEqual([]);
  });

  it("asks for a reader only where the part's technologies are read, and names what no reader reads", () => {
    const row = { kind: "service", files: 10, entry_points: 0, start_points: 0, data_links: 0 };
    expect(partMissing({ ...row, technologies: ["java", "spring-mvc"] })).toEqual(["entry points (web-ui reader)"]);
    expect(partMissing({ ...row, technologies: ["python", "python-web"] })).toEqual([
      "no reader for python-web: skill kanopai-read",
    ]);
    expect(partMissing({ ...row, technologies: ["go", "go-web", "mongodb"] })).toEqual([
      "no reader for go-web: skill kanopai-read",
      "no reader for mongodb: skill kanopai-read",
    ]);
    // A worker consumes messages and serves no route.
    expect(partMissing({ ...row, start_points: 2, technologies: ["java", "messaging-rabbitmq"] })).toEqual([]);
    expect(partMissing({ ...row, kind: "worker", start_points: 1 })).toEqual([]);
    expect(partMissing({ ...row, kind: "worker", start_points: 1, technologies: ["spring-mvc"] })).toEqual([]);
    // Without technologies, the kind alone says what is expected.
    expect(partMissing(row)).toEqual(["entry points (web-ui reader)"]);
  });

  it("uses only technology ids the survey writes (kanopai-reads.md section 3)", () => {
    const reads = readFileSync(
      new URL("../../../skills/kanopai-survey/references/kanopai-reads.md", import.meta.url),
      "utf8",
    );
    const section = reads.slice(reads.indexOf("## 3."), reads.indexOf("\n## 4."));
    const ids = new Set<string>();
    for (const line of section.split("\n").filter((l) => l.startsWith("| `")))
      for (const m of (line.split("|")[1] ?? "").matchAll(/`([a-z0-9:<>._-]+)`/g)) ids.add(m[1] as string);
    expect(ids.size).toBeGreaterThan(40);
    for (const id of [
      ...WEB_TECHNOLOGIES,
      ...START_TECHNOLOGIES,
      ...DATA_TECHNOLOGIES,
      ...UNREAD_WEB_TECHNOLOGIES,
      ...UNREAD_START_TECHNOLOGIES,
      ...UNREAD_DATA_TECHNOLOGIES,
    ])
      expect(ids, id).toContain(id);
  });

  it("says when a re-run changed nothing", () => {
    const zero = { created: 0, updated: 0, unchanged: 0, reaffirmed: 4, revived: 0, retired: 0 };
    expect(diffLine({ totals: { nodes: zero, links: zero } })).toBe("nothing changed");
    expect(diffLine({ totals: { nodes: { ...zero, created: 4 }, links: zero } })).toMatch(/^nodes 4 created/);
  });
});

describe("the keys of a hub started from an older zip", () => {
  it("are completed with the new principals' keys, the others untouched", () => {
    const vars = keyVariables(principals);
    expect(vars).toContain("KANOPAI_KEY_LANDSCAPE");
    expect(vars).toContain("KANOPAI_KEY_BATCH");
    const old = vars.filter((v) => v !== "KANOPAI_KEY_LANDSCAPE" && v !== "KANOPAI_KEY_BATCH").map((v) => `${v}=x`);
    expect(missingKeys(old.join("\n"), vars)).toEqual(["KANOPAI_KEY_BATCH", "KANOPAI_KEY_LANDSCAPE"]);
  });
});
