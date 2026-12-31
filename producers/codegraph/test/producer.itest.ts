// Integration (DESIGN.md 12.2): the producer against a real KanopAI server on the test Neo4j. With a CodeGraph 1.6.2
// binary (CODEGRAPH_BIN or codegraph on PATH), it indexes a copy of the synthetic mini-codebase fixtures/pilot-src;
// otherwise it submits the committed 33-file index built from the same files.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve } from "../../../server/src/mcp/index.ts";
import { resetDb, testStore, testStoreConfig } from "../../../server/test/neo4j/harness.ts";
import { runProducer } from "../src/cli.ts";
import { createClient, type McpCallClient } from "../src/client.ts";
import { configFromEnv, paths } from "../src/config.ts";
import { openIndex } from "../src/index-db.ts";
import { items } from "../src/mapping.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const FIXTURE = fileURLToPath(new URL("fixtures/pilot-excerpt.db", import.meta.url));
const EXCERPT_SOURCE = fileURLToPath(new URL("fixtures/pilot-src", import.meta.url));
const KEYS = {
  KANOPAI_KEY_STEWARD: "itest-steward-key",
  KANOPAI_KEY_STEWARD2: "itest-steward2-key",
  KANOPAI_KEY_OPERATOR: "itest-operator-key",
  KANOPAI_KEY_CODEGRAPH: "itest-codegraph-key",
  KANOPAI_KEY_AGENT: "itest-agent-key",
  KANOPAI_KEY_READER: "itest-reader-key",
};

function codegraph162(): boolean {
  const r = spawnSync(process.env.CODEGRAPH_BIN ?? "codegraph", ["--version"], { encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() === "1.6.2";
}

/** Copies the first `limit` files (by path) of a directory, so the excerpt is the same on every run. */
function copyExcerpt(from: string, to: string, limit: number): number {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        if (name !== ".git" && name !== ".codegraph") walk(p);
      } else files.push(p);
    }
  };
  walk(from);
  for (const f of files.sort().slice(0, limit)) {
    const target = join(to, relative(from, f));
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(f, target);
  }
  return Math.min(limit, files.length);
}

describe("CodeGraph producer against a real server", () => {
  let tmp: string;
  let stop: (() => Promise<void>) | null = null;
  let url: string;
  let env: Record<string, string>;
  let indexed: boolean;
  const saved: Record<string, string | undefined> = {};

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), "kanopai-producer-itest-"));
    const store = await testStore();
    try {
      await resetDb(store);
    } finally {
      // The server opens its own drivers from testStoreConfig().
      await store.close();
    }
    for (const [k, v] of Object.entries(KEYS)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    const started = await serve({
      port: 0,
      instance: "itest",
      readLayerUrl: testStoreConfig().uri,
      readerUser: testStoreConfig().readerUser,
      version: "itest",
      catalogDir: join(ROOT, "catalog"),
      dataDir: join(tmp, "data"),
      principalsFile: join(ROOT, "compose", "config", "principals.yaml"),
      audiencesFile: join(ROOT, "compose", "config", "audiences.yaml"),
      seedFile: join(ROOT, "compose", "config", "seed-anchors.yaml"),
      seedPrincipal: "steward",
      seedReviewer: "steward-2",
      store: testStoreConfig(),
    });
    stop = started.stop;
    url = `http://127.0.0.1:${(started.server.address() as AddressInfo).port}/mcp`;
    await started.ctx.submissions.idle();
    indexed = codegraph162() && existsSync(EXCERPT_SOURCE);
    env = {
      WORKDIR: join(tmp, "work"),
      KANOPAI_MCP_URL: url,
      KANOPAI_API_KEY: KEYS.KANOPAI_KEY_CODEGRAPH,
      ON_BEHALF_OF: "operator",
      POLL_SECONDS: "1",
      ANCHOR_WAIT_SECONDS: "120",
      SUBMISSION_TIMEOUT_SECONDS: "600",
    };
    if (indexed) {
      const codebase = join(tmp, "codebase");
      copyExcerpt(EXCERPT_SOURCE, codebase, 200);
      env.CODEBASE = codebase;
    } else {
      const p = paths(configFromEnv(env));
      mkdirSync(dirname(p.db), { recursive: true });
      copyFileSync(FIXTURE, p.db);
    }
  }, 600_000);

  afterAll(async () => {
    await stop?.();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(tmp, { recursive: true, force: true });
  });

  async function reader(): Promise<McpCallClient> {
    return createClient(url, KEYS.KANOPAI_KEY_READER);
  }

  function expectedNodes(): number {
    const c = configFromEnv(env);
    const idx = openIndex(paths(c).db, join(tmp, "count.kanopai.db"));
    try {
      let n = 0;
      for (const i of items(idx, c)) if (i.op === "upsert_node") n++;
      return n;
    } finally {
      idx.close();
    }
  }

  it("submits technical/pilot, which is applied without review", async () => {
    expect(await runProducer([indexed ? "run" : "submit"], env)).toBe(0);
    const client = await reader();
    try {
      const graph = await client.call("get_graph", { graph_id: "technical/pilot" });
      expect(graph.counts.nodes).toBe(expectedNodes());
      expect(graph.scope.sort()).toEqual(["application:pilot", "repository:pilot"]);
      const applied = await client.call("list_submissions", { graph_id: "technical/pilot", status: "applied" });
      expect(applied.items).toHaveLength(1);
      expect(applied.items[0]?.review.mode).toBe("auto");
      expect(applied.items[0]?.on_behalf_of).toEqual({ person: "operator" });
      expect(applied.items[0]?.tool?.name).toBe("codegraph");
      const methods = await client.call("find_elements", { graph_id: "technical/pilot", type: "method", limit: 5 });
      expect(methods.items.length).toBeGreaterThan(0);
      for (const m of methods.items) {
        expect(m.confidence).toBe("asserted");
        expect(m.explanation.level_basis).toBe("tool");
        // The origin names the authenticated tool principal; the declared run stays on the submission.
        expect(m.origin.tool).toBe("codegraph-pilot");
      }
      const gaps = await client.call("list_gaps", { graph_id: "technical/pilot", limit: 20 });
      expect(gaps.items.items.length).toBeGreaterThan(0);
      expect(Object.keys(gaps.counts.by_gap_reason)).toContain("external_dependency");
    } finally {
      await client.close();
    }
  }, 600_000);

  it("re-submits the same index as a pure reaffirmation", async () => {
    expect(await runProducer(["submit"], env)).toBe(0);
    const client = await reader();
    try {
      const applied = await client.call("list_submissions", { graph_id: "technical/pilot", status: "applied" });
      expect(applied.items).toHaveLength(2);
      const latest = [...applied.items].sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1);
      const s = await client.call("get_submission", { submission_id: latest?.id as string });
      const d = s.diff;
      expect(d).not.toBeNull();
      expect(s.review.mode).toBe("auto");
      expect(d?.totals.nodes).toMatchObject({ created: 0, updated: 0, retired: 0, reaffirmed: expectedNodes() });
      expect(d?.totals.links).toMatchObject({ created: 0, updated: 0, retired: 0 });
      expect(d?.breaks_elsewhere.total).toBe(0);
    } finally {
      await client.close();
    }
  }, 600_000);
});
