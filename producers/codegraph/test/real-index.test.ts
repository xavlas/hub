// The adapter on real CodeGraph 1.6.2 indexes: the committed 33-file excerpt of pilot (a synthetic mini-codebase, always), and a full index
// when CODEGRAPH_TEST_DB points to one (streaming and memory).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configFromEnv } from "../src/config.ts";
import { type CodegraphIndex, openIndex } from "../src/index-db.ts";
import { buildHeader, items } from "../src/mapping.ts";
import { checkItems, loadTechnical } from "./technical-ontology.ts";

const FIXTURE = new URL("fixtures/pilot-excerpt.db", import.meta.url);
const sha = (path: string | URL) => createHash("sha256").update(readFileSync(path)).digest("hex");

describe("pilot excerpt (real CodeGraph 1.6.2 index, 33 files)", () => {
  let dir: string;
  let idx: CodegraphIndex;
  let all: DeltaItem[];
  const fixtureHash = sha(FIXTURE);
  const config = () => configFromEnv({ WORKDIR: dir });

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "kanopai-real-"));
    copyFileSync(FIXTURE, join(dir, "codegraph.db"));
    idx = openIndex(join(dir, "codegraph.db"), join(dir, "scratch.db"));
    all = [...items(idx, config())];
  });
  afterAll(() => {
    idx?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("passes the version guard and reads the metadata", () => {
    expect(idx.meta).toMatchObject({
      version: "1.6.2",
      schema: 11,
      extraction: "27",
      index_state: "complete",
      files_discovered: 33,
      files_accounted: 33,
      coverage: "complete",
      counts: { files: 33, nodes: 349, edges: 493, unresolved: 376 },
    });
    expect(idx.meta.snapshot).toMatch(/^[0-9a-f]{64}$/);
  });

  it("emits files, symbols, gap nodes, links and gap links in that order", () => {
    const phase = (i: DeltaItem) => {
      if (i.op === "upsert_node") return i.type === "file" ? 0 : i.type === "unresolved_reference" ? 2 : 1;
      if (i.op === "upsert_link") return i.type.startsWith("unresolved_") ? 4 : 3;
      return 9;
    };
    const phases = all.map(phase);
    expect(phases).toEqual([...phases].sort((a, b) => a - b));
    const count = (p: number) => phases.filter((x) => x === p).length;
    expect(count(0)).toBe(33);
    expect(count(1)).toBe(349 - 33);
    expect(count(2)).toBe(233);
    expect(count(3)).toBe(478);
    expect(count(4)).toBe(357);
    expect(all.length).toBe(33 + 316 + 233 + 478 + 357);
  });

  it("produces items that technical@1.0.0 accepts, with every endpoint emitted", async () => {
    expect(checkItems(await loadTechnical(), all)).toEqual([]);
  });

  it("would notice a mapping mistake (the check is not vacuous)", async () => {
    const broken = structuredClone(all);
    const method = broken.find((i) => i.op === "upsert_node" && i.type === "method");
    const link = broken.find((i) => i.op === "upsert_link" && i.type === "calls");
    if (method?.op !== "upsert_node" || link?.op !== "upsert_link") throw new Error("fixture lacks a method or a call");
    method.attributes = { ...method.attributes, qualifed_name: "x", start_line: 1.5 };
    method.gap = { reason: "other" };
    link.target = { key: "method:nowhere#X" };
    const problems = checkItems(await loadTechnical(), broken);
    expect(problems).toEqual([
      `node ${method.key}: start_line is not an integer`,
      `node ${method.key}: undeclared attribute qualifed_name`,
      `node ${method.key}: gap on a type with gap: never`,
      expect.stringMatching(/^link calls\(.*->method:nowhere#X\): target is not an emitted node$/),
    ]);
  });

  it("keeps the facts of the excerpt: a parse failure, weak evidence, both gap reasons, contained symbols", () => {
    const gaps = all.flatMap((i) => (i.op === "upsert_node" && i.gap ? [`${i.type}:${i.gap.reason}`] : []));
    expect(gaps.filter((g) => g === "file:parse_failure")).toHaveLength(1);
    expect(gaps.filter((g) => g === "unresolved_reference:external_dependency").length).toBeGreaterThan(200);
    expect(gaps.filter((g) => g === "unresolved_reference:unresolved_target").length).toBeGreaterThan(10);
    const weak = all.filter(
      (i) => i.op === "upsert_link" && i.evidence.some((e) => "ref" in e && e.ref === "run_weak"),
    );
    expect(weak).toHaveLength(1);
    const contained = new Set(
      all.flatMap((i) => (i.op === "upsert_link" && i.type === "contains" && "key" in i.target ? [i.target.key] : [])),
    );
    const symbols = all.filter((i) => i.op === "upsert_node" && i.type !== "file" && i.type !== "unresolved_reference");
    expect(symbols.filter((s) => s.op === "upsert_node" && !contained.has(s.key))).toEqual([]);
  });

  it("is deterministic and never writes to the index", () => {
    expect(JSON.stringify([...items(idx, config())])).toBe(JSON.stringify(all));
    expect(sha(join(dir, "codegraph.db"))).toBe(fixtureHash);
    expect(readdirSync(dir).sort()).toEqual(["codegraph.db", "scratch.db"]);
  });

  it("builds a header for technical/pilot", () => {
    const h = buildHeader(idx, config());
    expect(h.graph).toBe("technical/pilot");
    expect(h.perimeter?.covers).toContain("33 files");
    expect(h.evidence_catalog?.run?.note).toContain("33 files, 349 nodes, 493 edges, 376 unresolved references");
  });
});

/** The V8 flags of the producer-codegraph service, read from the compose file so the test runs what the stack runs. */
async function producerNodeOptions(): Promise<string[]> {
  const root = new URL("../../../", import.meta.url);
  const require = createRequire(new URL("server/package.json", root));
  const yaml = (await import(require.resolve("yaml"))) as { parse(text: string): unknown };
  const compose = yaml.parse(readFileSync(new URL("compose/podman-compose.yml", root), "utf8")) as {
    services: Record<string, { environment?: Record<string, string> }>;
  };
  const options = compose.services["producer-codegraph"]?.environment?.NODE_OPTIONS ?? "";
  return options.split(/\s+/).filter((o) => o !== "");
}

describe("producer-codegraph service", () => {
  it("bounds the V8 heap and young generation of the adapter", async () => {
    const options = await producerNodeOptions();
    expect(options.some((o) => o.startsWith("--max-old-space-size="))).toBe(true);
    expect(options.some((o) => o.startsWith("--max-semi-space-size="))).toBe(true);
  });
});

// Set CODEGRAPH_TEST_DB to a full 1.6.2 index (for example the codegraph.db of a large private codebase built by 1.6.2).
// The adapter runs in a process of its own with the producer container's V8 flags; its share is the RSS growth.
describe.skipIf(!process.env.CODEGRAPH_TEST_DB)("full index from CODEGRAPH_TEST_DB", () => {
  it("streams every item in bounded chunks with the adapter under 300 MB RSS", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kanopai-stream-"));
    try {
      const probe = fileURLToPath(new URL("stream-probe.ts", import.meta.url));
      const run = spawnSync(
        process.execPath,
        [...(await producerNodeOptions()), probe, process.env.CODEGRAPH_TEST_DB as string, join(dir, "scratch.db")],
        { encoding: "utf8" },
      );
      expect(run.status, run.stderr).toBe(0);
      const r = JSON.parse(run.stdout.trim().split("\n").at(-1) as string) as {
        total: number;
        largest: number;
        baseline: number;
        maxRss: number;
        ms: number;
      };
      const mb = (n: number) => (n / 1e6).toFixed(0);
      console.log(
        `${r.total} items in ${r.ms} ms, largest chunk ${r.largest}, RSS ${mb(r.baseline)} -> ${mb(r.maxRss)} MB`,
      );
      expect(r.total).toBeGreaterThan(0);
      expect(r.largest).toBeLessThanOrEqual(5000);
      expect(r.maxRss - r.baseline).toBeLessThan(300 * 1024 * 1024);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 600_000);
});
