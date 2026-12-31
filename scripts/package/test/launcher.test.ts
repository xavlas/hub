import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { platformSpec } from "../platforms.ts";
import {
  changedSeedViews,
  ENV_DEFAULTS,
  ensureLinks,
  generateEnv,
  KEYS_HINT,
  keyVariables,
  LARGE_MACHINE_BYTES,
  layout,
  MANAGED_NEO4J_SETTINGS,
  memoryLine,
  memorySizes,
  missingSeedViews,
  movedSourceRoot,
  neo4jJavaArgs,
  operatorKeyNotice,
  ownRepositoryPartItems,
  PRODUCERS,
  parseEnv,
  platformRepository,
  portError,
  portMessage,
  randomSecret,
  renderNeo4jConf,
  revisedSeedViews,
  serverEnv,
  setEnvValue,
  storedMemory,
  subApplicationItems,
  submitExcludeDirs,
  USAGE,
} from "../template/bin/kanopai.ts";

const TEMPLATE = new URL("../template/", import.meta.url);
const principals = readFileSync(new URL("config/principals.yaml", TEMPLATE), "utf8");
const neo4jTemplate = readFileSync(new URL("config/neo4j.conf", TEMPLATE), "utf8");

const KEY_VARS = [
  "KANOPAI_KEY_STEWARD",
  "KANOPAI_KEY_STEWARD2",
  "KANOPAI_KEY_OPERATOR",
  "KANOPAI_KEY_CODEGRAPH",
  "KANOPAI_KEY_DDL",
  "KANOPAI_KEY_SCAN",
  "KANOPAI_KEY_FUNCTIONAL",
  "KANOPAI_KEY_ELEVATION",
  "KANOPAI_KEY_PROCESS",
  "KANOPAI_KEY_WEBUI",
  "KANOPAI_KEY_TX",
  "KANOPAI_KEY_BATCH",
  "KANOPAI_KEY_LANDSCAPE",
  "KANOPAI_KEY_AGENT",
  "KANOPAI_KEY_READER",
];

describe("the shipped principals", () => {
  it("name no application and give one key variable per principal", () => {
    expect(keyVariables(principals)).toEqual(KEY_VARS);
    expect(principals).not.toMatch(/pilot/i);
    for (const id of ["steward", "steward-2", "operator", "codegraph", "agent", "reader"])
      expect(principals).toContain(`- id: ${id}\n`);
  });

  it("cover every producer the launcher runs with a key of the file", () => {
    for (const p of Object.values(PRODUCERS)) if (p.key) expect(KEY_VARS).toContain(p.key);
  });

  it("let the chain command submit chain/<app> with the elevation key, and the agent from its own terminal", () => {
    expect(PRODUCERS.elevation?.key).toBe("KANOPAI_KEY_ELEVATION");
    const block = (id: string) => principals.split("\n  - id: ").find((b) => b.startsWith(`${id}\n`)) ?? "";
    expect(block("elevation")).toContain("api_key_env: KANOPAI_KEY_ELEVATION");
    expect(block("elevation")).toContain('write: { graphs: ["chain/*"], anchors: ["application:*"] }');
    expect(block("agent")).toContain('"chain/*"');
  });
});

describe("the seed views at start", () => {
  const seed = readFileSync(new URL("../../../compose/config/seed-views.ndjson", import.meta.url), "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .slice(1)
    .map((l) => JSON.parse(l) as { key: string });

  it("are all applied on a new hub, and only the new ones on a hub started before them", () => {
    expect(missingSeedViews(seed, new Set())).toHaveLength(seed.length);
    const before = new Set(seed.slice(0, 16).map((v) => v.key));
    expect(missingSeedViews(seed, before).map((v) => v.key)).toEqual([
      "view:code_reach_up",
      "view:chain_coverage",
      "view:rules_coverage",
      "view:entry_point_chain",
      "view:table_writers",
      "view:to_review",
      "view:parts_status",
      "view:parts_map",
      "view:part_components",
      "view:part_types",
      "view:type_methods",
      "view:remote_sequence",
      "view:code_sequence",
      "view:sequence_entries",
      "view:process_flow",
      "view:tables_reached",
      "view:table_reach",
      "view:table_use",
      "view:screen_reach",
      "view:map_elements",
      "view:map_links",
      "view:map_members",
      "view:map_search",
      "view:map_thread",
      "view:map_points",
    ]);
    expect(missingSeedViews(seed, new Set(seed.map((v) => v.key)))).toEqual([]);
  });

  it("are revised when the launcher wrote the hub's text, kept when a person changed it, twice the same", () => {
    const shipped = [
      { key: "view:a", attributes: { name: "A", cypher: "RETURN 2" } },
      { key: "view:b", attributes: { name: "B", cypher: "RETURN 2" } },
      { key: "view:c", attributes: { name: "C", cypher: "RETURN 1" } },
      { key: "view:d", attributes: { name: "D", cypher: "RETURN 2" } },
    ];
    const held = new Map([
      ["view:a", { retired: false, attributes: { name: "A", cypher: "RETURN 1", language: "en" } }],
      ["view:b", { retired: false, attributes: { name: "B", cypher: "RETURN 1" } }],
      ["view:c", { retired: false, attributes: { name: "C", cypher: "RETURN 1" } }],
      ["view:d", { retired: true, attributes: { name: "D", cypher: "RETURN 1" } }],
    ]);
    const changed = changedSeedViews(shipped, held);
    expect(changed.map((v) => v.key)).toEqual(["view:a", "view:b"]);
    const writers = new Map([
      ["view:a", { submission: "s-seed-1", principal: "operator" }],
      ["view:b", { submission: "s-person", principal: "operator" }],
    ]);
    const plan = revisedSeedViews(changed, writers, new Set(["s-seed-1", "s-seed-2"]));
    expect(plan.revised.map((v) => v.key)).toEqual(["view:a"]);
    expect(plan.kept).toEqual([{ key: "view:b", by: "operator" }]);
    // The second start finds the revised text in the hub: nothing to submit, the person's view still named.
    held.set("view:a", { retired: false, attributes: { name: "A", cypher: "RETURN 2", language: "en" } });
    const again = changedSeedViews(shipped, held);
    expect(again.map((v) => v.key)).toEqual(["view:b"]);
    expect(revisedSeedViews(again, writers, new Set(["s-seed-1"])).revised).toEqual([]);
  });
});

describe("KANOPAI_SOURCE_ROOT after an update by copying data/", () => {
  it("moves to this folder's work copy when it lay in another package folder", () => {
    const here = (p: string) => p === join("/opt/kanopai-0.27", "data", "work", "shop");
    expect(movedSourceRoot("/opt/kanopai-0.26/data/work/shop", "/opt/kanopai-0.27", here)).toBe(
      join("/opt/kanopai-0.27", "data", "work", "shop"),
    );
    expect(movedSourceRoot("C:\\kanopai-0.26\\data\\work\\shop\\", "/opt/kanopai-0.27", here)).toBe(
      join("/opt/kanopai-0.27", "data", "work", "shop"),
    );
    expect(movedSourceRoot("/opt/kanopai-0.27/data/work/shop", "/opt/kanopai-0.27", here)).toBeNull();
    expect(movedSourceRoot("/opt/kanopai-0.26/data/work/billing", "/opt/kanopai-0.27", here)).toBeNull();
    expect(movedSourceRoot("/home/me/code/shop", "/opt/kanopai-0.27", here)).toBeNull();
  });
});

describe("config/kanopai.env", () => {
  it("is generated with random keys and passwords, never a dev key", () => {
    const text = generateEnv(KEY_VARS, { now: new Date("2026-10-19T00:00:00Z") });
    const kv = parseEnv(text);
    const secrets = [...KEY_VARS, "NEO4J_PASSWORD", "KANOPAI_READER_PASSWORD"].map((k) => kv[k] as string);
    for (const s of secrets) expect(s).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Set(secrets).size).toBe(secrets.length);
    expect(text).not.toMatch(/dev-[a-z0-9-]*-key|kanopai-dev/);
    expect(kv).toMatchObject(ENV_DEFAULTS);
    expect(generateEnv(KEY_VARS)).not.toBe(generateEnv(KEY_VARS));
  });

  it("never starts a secret with a dash, which neo4j-admin would read as an option", () => {
    // One base64url secret in 64 starts with "-": 2,000 draws miss it with a probability below 1e-13.
    for (let i = 0; i < 2000; i++) expect(randomSecret().startsWith("-")).toBe(false);
  });

  it("takes port overrides and keeps hand edits and comments when a value is set", () => {
    let text = generateEnv(["KANOPAI_KEY_A"], { secret: () => "s", overrides: { KANOPAI_PORT: "3001" } });
    expect(parseEnv(text).KANOPAI_PORT).toBe("3001");
    text = setEnvValue(text, "KANOPAI_APP", "billing");
    text = setEnvValue(text, "EXTRA", "1");
    const kv = parseEnv(text);
    expect(kv.KANOPAI_APP).toBe("billing");
    expect(kv.EXTRA).toBe("1");
    expect(text).toContain("# Ports and listen address.");
    expect(parseEnv('A="quoted value"\n# B=no\n  C = x  \r\nbad line\n')).toEqual({ A: "quoted value", C: "x" });
  });
});

describe("neo4j.conf", () => {
  const places = {
    data: "C:\\kanopai\\data\\neo4j\\data",
    logs: "/k/data/logs/neo4j",
    run: "/k/data/neo4j/run",
    import: "/k/data/neo4j/import",
    bind: "127.0.0.1",
    boltPort: "7688",
    httpPort: "7475",
  };

  it("keeps the template's memory settings and writes the directories, ports and listen address", () => {
    const conf = renderNeo4jConf(`${neo4jTemplate}\nserver.bolt.listen_address=:9999\n`, places);
    expect(conf).toContain("server.memory.heap.max_size=1g");
    expect(conf).toContain("server.memory.pagecache.size=512m");
    expect(conf).toContain("db.memory.transaction.total.max=512m");
    expect(conf).toContain("server.directories.data=C:/kanopai/data/neo4j/data");
    expect(conf).toContain("server.default_listen_address=127.0.0.1");
    expect(conf).toContain("server.bolt.listen_address=:7688");
    expect(conf).toContain("server.http.listen_address=:7475");
    expect(conf).not.toContain(":9999");
    for (const s of MANAGED_NEO4J_SETTINGS)
      expect(conf.split("\n").filter((l) => l.startsWith(`${s}=`))).toHaveLength(1);
  });

  it("gives the java command line of Neo4j's bootloader (neo4j console --dry-run)", () => {
    const conf = renderNeo4jConf(neo4jTemplate, places);
    const args = neo4jJavaArgs(conf, "/k/runtime/neo4j", "/k/data/neo4j/conf", ":");
    expect(args.slice(0, 2)).toEqual(["-cp", "/k/runtime/neo4j/plugins/*:/k/data/neo4j/conf/*:/k/runtime/neo4j/lib/*"]);
    expect(args).toContain("-XX:+UseG1GC");
    expect(args).toContain("-XX:+ExitOnOutOfMemoryError");
    expect(args).toContain("--add-opens=java.base/java.nio=ALL-UNNAMED");
    const tailArgs = args.slice(args.indexOf("-Dfile.encoding=UTF-8"));
    expect(tailArgs).toEqual([
      "-Dfile.encoding=UTF-8",
      "-Xms512m",
      "-Xmx1g",
      "org.neo4j.server.CommunityEntryPoint",
      "--home-dir=/k/runtime/neo4j",
      "--config-dir=/k/data/neo4j/conf",
      "--console-mode",
    ]);
  });
});

describe("memory sizes", () => {
  const GB = 1024 ** 3;
  const places = {
    data: "/k/d",
    logs: "/k/l",
    run: "/k/r",
    import: "/k/i",
    bind: "127.0.0.1",
    boltPort: "7687",
    httpPort: "7474",
  };

  it("has two tiers around 16 GB", () => {
    expect(memorySizes(LARGE_MACHINE_BYTES - 1).tier).toBe("small");
    expect(memorySizes(8 * GB)).toMatchObject({ heapInitial: "512m", heapMax: "1g", pageCache: "512m" });
    expect(memorySizes(LARGE_MACHINE_BYTES)).toEqual({
      tier: "large",
      heapInitial: "2g",
      heapMax: "2g",
      pageCache: "1g",
      serverNodeOptions: "--max-old-space-size=1536",
    });
    expect(memorySizes(32 * GB).tier).toBe("large");
  });

  it("writes the large tier over the template's settings, once each", () => {
    const conf = renderNeo4jConf(neo4jTemplate, { ...places, memory: memorySizes(32 * GB) });
    for (const [name, value] of [
      ["server.memory.heap.initial_size", "2g"],
      ["server.memory.heap.max_size", "2g"],
      ["server.memory.pagecache.size", "1g"],
    ] as const)
      expect(conf.split("\n").filter((l) => l.startsWith(`${name}=`))).toEqual([`${name}=${value}`]);
    expect(conf).toContain("db.memory.transaction.total.max=512m");
    const args = neo4jJavaArgs(conf, "/k/runtime/neo4j", "/k/data/neo4j/conf", ":");
    expect(args).toContain("-Xms2g");
    expect(args).toContain("-Xmx2g");
  });

  it("keeps the template's sizes for the small tier and without stored sizes", () => {
    const small = renderNeo4jConf(neo4jTemplate, { ...places, memory: memorySizes(8 * GB) });
    expect(small).toContain("server.memory.heap.max_size=1g");
    expect(small).toContain("server.memory.pagecache.size=512m");
    expect(renderNeo4jConf(neo4jTemplate, places)).toContain("server.memory.heap.max_size=1g");
  });

  it("is read back from kanopai.env, hand edits included, and feeds the server", () => {
    const m = memorySizes(32 * GB);
    let text = generateEnv(["KANOPAI_KEY_A"], { secret: () => "s" });
    expect(storedMemory(parseEnv(text))).toBeNull();
    for (const [k, v] of [
      ["KANOPAI_MEMORY_TIER", m.tier],
      ["NEO4J_HEAP_INITIAL", m.heapInitial],
      ["NEO4J_HEAP_MAX", m.heapMax],
      ["NEO4J_PAGECACHE", m.pageCache],
      ["KANOPAI_SERVER_NODE_OPTIONS", m.serverNodeOptions],
    ] as const)
      text = setEnvValue(text, k, v);
    expect(storedMemory(parseEnv(text))).toEqual(m);
    expect(memoryLine(m)).toBe("large machine, Neo4j heap 2g/2g, page cache 1g, server 1536 MB");
    const l = layout("/k", false);
    expect(serverEnv(l, parseEnv(text), "v0.13").NODE_OPTIONS).toBe("--max-old-space-size=1536");
    expect(serverEnv(l, { ...parseEnv(text), KANOPAI_SERVER_NODE_OPTIONS: "" }, "v0.13").NODE_OPTIONS).toBe(
      "--max-old-space-size=768",
    );
  });
});

describe("the server's environment", () => {
  it("derives every variable of the compose file from kanopai.env", () => {
    const l = layout("/k", false);
    const kv = parseEnv(generateEnv(KEY_VARS, { overrides: { NEO4J_BOLT_PORT: "7688", KANOPAI_PORT: "3001" } }));
    const env = serverEnv(l, kv, "v0.9");
    for (const k of KEY_VARS) expect(env[k]).toBe(kv[k]);
    expect(env).toMatchObject({
      NEO4J_URI: "bolt://127.0.0.1:7688",
      NEO4J_PASSWORD: kv.NEO4J_PASSWORD,
      KANOPAI_READER_PASSWORD: kv.KANOPAI_READER_PASSWORD,
      KANOPAI_READ_LAYER_URL: "bolt://localhost:7688",
      KANOPAI_PRINCIPALS: "/k/config/principals.yaml",
      KANOPAI_CATALOG: "/k/app/catalog",
      KANOPAI_FRONTEND_DIR: "/k/app/frontend/dist",
      KANOPAI_DATA: "/k/data/kanopai",
      KANOPAI_PORT: "3001",
      KANOPAI_HOST: "127.0.0.1",
      KANOPAI_REQUIRE_KEYS: "1",
      KANOPAI_SEED_PRINCIPAL: "steward",
      KANOPAI_SEED_REVIEWER: "steward-2",
      KANOPAI_VERSION: "v0.9",
    });
  });

  it("sets the language of the queue: fr by default, en when kanopai.env says so, fr for an older kanopai.env", () => {
    const l = layout("/k", false);
    const generated = parseEnv(generateEnv(KEY_VARS, { secret: () => "s" }));
    expect(generated.KANOPAI_LANGUAGE).toBe("fr");
    expect(serverEnv(l, generated, "v0.10").KANOPAI_LANGUAGE).toBe("fr");
    expect(serverEnv(l, { ...generated, KANOPAI_LANGUAGE: "en" }, "v0.10").KANOPAI_LANGUAGE).toBe("en");
    const { KANOPAI_LANGUAGE: _, ...older } = generated;
    expect(serverEnv(l, older, "v0.10").KANOPAI_LANGUAGE).toBe("fr");
  });

  it("passes the directories left out of the submission from kanopai.env to the submit command", () => {
    const generated = generateEnv(KEY_VARS, { secret: () => "s" });
    expect(generated).toContain("\nKANOPAI_SUBMIT_EXCLUDE_DIRS=\n");
    const kv = parseEnv(setEnvValue(generated, "KANOPAI_SUBMIT_EXCLUDE_DIRS", "test,tools,src/generated"));
    expect(submitExcludeDirs(kv, {})).toBe("test,tools,src/generated");
    expect(submitExcludeDirs(kv, { SUBMIT_EXCLUDE_DIRS: "out" })).toBe("out");
    expect(submitExcludeDirs(kv, { KANOPAI_SUBMIT_EXCLUDE_DIRS: "old-docs" })).toBe("old-docs");
    expect(submitExcludeDirs(parseEnv(generated), {})).toBe("");
    expect(submitExcludeDirs({}, {})).toBe("");
  });

  it("finds the runtimes where the build puts them", () => {
    for (const windows of [false, true]) {
      const spec = platformSpec(windows ? "win-x64" : "darwin-arm64");
      const l = layout("/k", windows);
      expect(l.java.replaceAll("\\", "/")).toBe(`/k/runtime/jre/${spec.javaBinary}`);
      expect(l.codegraphShim.replaceAll("\\", "/")).toBe(
        "/k/runtime/codegraph/node_modules/@colbymchenry/codegraph/npm-shim.js",
      );
    }
  });
});

describe.skipIf(process.platform === "win32")("ensureLinks", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "kanopai-links-"));
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it("recreates the workspace links of app/links.json once", () => {
    mkdirSync(join(tmp, "server", "src", "contract"), { recursive: true });
    writeFileSync(join(tmp, "server", "src", "contract", "index.ts"), "export {};\n");
    writeFileSync(
      join(tmp, "links.json"),
      JSON.stringify([{ path: "producers/codegraph/node_modules/@kanopai/server", target: "server" }]),
    );
    expect(ensureLinks(tmp, false)).toBe(1);
    expect(ensureLinks(tmp, false)).toBe(0);
    const link = join(tmp, "producers", "codegraph", "node_modules", "@kanopai", "server");
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(realpathSync(join(link, "src", "contract", "index.ts"))).toBe(
      realpathSync(join(tmp, "server", "src", "contract", "index.ts")),
    );
  });

  it("replaces a link left pointing to an old place, as a Windows junction does after a move, and keeps a real folder", () => {
    mkdirSync(join(tmp, "packages", "kit"), { recursive: true });
    writeFileSync(join(tmp, "packages", "kit", "package.json"), "{}\n");
    mkdirSync(join(tmp, "old-place"));
    mkdirSync(join(tmp, "server", "node_modules", "@kanopai"), { recursive: true });
    mkdirSync(join(tmp, "web", "node_modules", "@kanopai", "kit"), { recursive: true });
    const stale = join(tmp, "server", "node_modules", "@kanopai", "kit");
    symlinkSync(join(tmp, "old-place"), stale, "dir");
    writeFileSync(
      join(tmp, "links.json"),
      JSON.stringify([
        { path: "server/node_modules/@kanopai/kit", target: "packages/kit" },
        { path: "web/node_modules/@kanopai/kit", target: "packages/kit" },
      ]),
    );
    expect(ensureLinks(tmp, false)).toBe(1);
    expect(realpathSync(join(stale, "package.json"))).toBe(realpathSync(join(tmp, "packages", "kit", "package.json")));
    expect(lstatSync(join(tmp, "web", "node_modules", "@kanopai", "kit")).isSymbolicLink()).toBe(false);
    expect(ensureLinks(tmp, false)).toBe(0);
  });
});

describe("kanopai app add --in", () => {
  const evidence = [{ ref: "launcher" }];

  it("creates the application, links it to the platform's repository and has the platform contain it", () => {
    const items = subApplicationItems("order", "platform", "repository:platform", false, evidence);
    expect(items).toEqual([
      expect.objectContaining({ op: "upsert_node", key: "application:order", type: "application" }),
      {
        op: "upsert_link",
        type: "application_has_repository",
        source: { key: "application:order" },
        target: { key: "repository:platform" },
        evidence,
      },
      {
        op: "upsert_link",
        type: "application_contains",
        source: { key: "application:platform" },
        target: { key: "application:order" },
        evidence,
      },
    ]);
  });

  it("creates no repository, and no node again for an application that exists", () => {
    const items = subApplicationItems("order", "platform", "repository:platform", true, evidence) as { op: string }[];
    expect(items.map((i) => i.op)).toEqual(["upsert_link", "upsert_link"]);
  });

  it("reads the platform's repository from the nodes it reaches", () => {
    const nodes = [
      { type: "application", natural_key: "application:platform" },
      { type: "repository", natural_key: "repository:platform" },
    ];
    expect(platformRepository("platform", nodes)).toBe("repository:platform");
  });

  it("fails clearly when the platform has no repository, or several", () => {
    expect(() =>
      platformRepository("platform", [{ type: "application", natural_key: "application:platform" }]),
    ).toThrow(/application:platform has no repository.*kanopai app add platform/);
    const two = ["repository:a", "repository:b"].map((natural_key) => ({ type: "repository", natural_key }));
    expect(() => platformRepository("platform", two)).toThrow(/several repositories \(repository:a, repository:b\)/);
  });
});

describe("kanopai app add --in --own-repo", () => {
  const evidence = [{ ref: "launcher" }];

  it("creates the part and its own repository, links them and has the platform contain the part", () => {
    const items = ownRepositoryPartItems("front", "shop", { app: false, repo: false }, evidence);
    expect(items).toEqual([
      expect.objectContaining({ op: "upsert_node", key: "application:front", type: "application" }),
      { op: "upsert_node", key: "repository:front", type: "repository", attributes: { name: "front" }, evidence },
      {
        op: "upsert_link",
        type: "application_has_repository",
        source: { key: "application:front" },
        target: { key: "repository:front" },
        evidence,
      },
      {
        op: "upsert_link",
        type: "application_contains",
        source: { key: "application:shop" },
        target: { key: "application:front" },
        evidence,
      },
    ]);
  });

  it("adds only the links for a part declared before on its own, and never touches the platform's repository", () => {
    const items = ownRepositoryPartItems("front", "shop", { app: true, repo: true }, evidence) as {
      op: string;
      target?: { key: string };
    }[];
    expect(items.map((i) => i.op)).toEqual(["upsert_link", "upsert_link"]);
    expect(items.some((i) => i.target?.key === "repository:shop")).toBe(false);
  });

  it("says the option in the usage text, next to --in", () => {
    expect(USAGE).toContain("app add <name> [--in <platform> [--own-repo]]");
  });
});

describe("the operator key and the ports at start", () => {
  it("prints the operator key with its file, and points to kanopai keys --show", () => {
    expect(operatorKeyNotice("abc123")).toContain("\n  abc123");
    expect(operatorKeyNotice("abc123")).toContain("config/kanopai.env");
    const piped = operatorKeyNotice("abc123", false, "/hub/config/kanopai.env");
    expect(piped).not.toContain("abc123");
    expect(piped).toContain("/hub/config/kanopai.env");
    expect(KEYS_HINT).toContain("kanopai keys --show");
  });

  it("reports EADDRINUSE as in use and any other error with its code", () => {
    expect(portMessage("127.0.0.1", 3000, "EADDRINUSE", "change the port")).toBe(
      "port 127.0.0.1:3000 is in use: change the port",
    );
    expect(portMessage("127.0.0.1", 3000, "EPERM", "change the port")).toBe("cannot listen on 127.0.0.1:3000 (EPERM)");
    expect(portMessage("0.0.0.0", "80", "EACCES", "x")).toBe("cannot listen on 0.0.0.0:80 (EACCES)");
  });

  it("finds a held port in use and a free one free", async () => {
    const held = createServer();
    await new Promise<void>((ok) => held.listen(0, "127.0.0.1", ok));
    const port = (held.address() as { port: number }).port;
    try {
      expect(await portError("127.0.0.1", port)).toBe("EADDRINUSE");
    } finally {
      await new Promise((ok) => held.close(ok));
    }
    expect(await portError("127.0.0.1", port)).toBeNull();
  });
});
