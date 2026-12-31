// The startup sequence of section 10.1 with the other modules mocked: order, failure handling, stop.
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serve } from "../../src/mcp/index.ts";
import { setLogSink } from "../../src/mcp/log.ts";
import { type Call, CONFIG, fakeCatalog, fakeRead, fakeRegistry, fakeStore, fakeSubmissions } from "./fakes.ts";

const steps: string[] = [];
const calls: Call[] = [];
const state = { syncFails: false, schemaFails: false };
const readLanguages: (string | undefined)[] = [];

vi.mock("../../src/core/index.ts", () => ({
  loadPrincipals: (file: string) => {
    steps.push(`principals ${file}`);
    return fakeRegistry();
  },
}));
vi.mock("../../src/ontology/index.ts", () => ({
  loadCatalog: (dir: string) => {
    steps.push(`catalog ${dir}`);
    return fakeCatalog();
  },
  loadAudienceTable: (file: string) => {
    steps.push(`audiences ${file}`);
    return {};
  },
}));
vi.mock("../../src/store/index.ts", () => ({
  connect: async () => {
    steps.push("connect");
    const store = fakeStore();
    return {
      ...store,
      close: async () => {
        steps.push("store closed");
      },
    };
  },
  ensureSchema: async () => {
    steps.push("schema");
    if (state.schemaFails) throw new Error("schema failed");
    return { constraints: ["c"], indexes: ["i"] };
  },
  ensureReaderUser: async (_s: unknown, user: string) => {
    steps.push(`reader ${user}`);
    return "created";
  },
  ensureHub: async () => {
    steps.push("hub");
  },
}));
vi.mock("../../src/read/index.ts", () => ({
  createReadApi: (d: { language?: string }) => {
    readLanguages.push(d.language);
    return fakeRead(calls);
  },
}));
vi.mock("../../src/submission/index.ts", () => ({
  createSubmissionService: (d: { dataDir: string }) => {
    steps.push(`submissions ${d.dataDir}`);
    return fakeSubmissions(calls, {
      resume: async () => {
        steps.push("resume");
      },
      syncCatalog: async () => {
        steps.push("sync");
        if (state.syncFails) throw new Error("sync failed");
        return { submitted: 3 };
      },
      seed: async (file, principal) => {
        steps.push(`seed ${String(file)} ${String(principal)}`);
        return { submission_id: "s-seed", anchors: 2 };
      },
    });
  },
}));

let dir: string;
const logs: string[] = [];
let restore: (l: string) => void;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "kanopai-serve-"));
  restore = setLogSink((l) => logs.push(l));
});
afterAll(async () => {
  setLogSink(restore);
  await rm(dir, { recursive: true, force: true });
});
beforeEach(() => {
  steps.length = 0;
  logs.length = 0;
  state.syncFails = false;
  state.schemaFails = false;
});

describe("serve", () => {
  it("runs the startup sequence in order, listens, then syncs the catalog and seeds", async () => {
    const cfg = { ...CONFIG, dataDir: join(dir, "data"), seedFile: "/config/seed.yaml", seedPrincipal: "steward" };
    const running = await serve(cfg);
    const port = (running.server.address() as AddressInfo).port;
    expect(steps).toEqual([
      "principals unused.yaml",
      "catalog catalog",
      "audiences unused-audiences.yaml",
      "connect",
      "schema",
      "reader kanopai_reader",
      "hub",
      `submissions ${cfg.dataDir}`,
      "resume",
      "sync",
      "seed /config/seed.yaml steward",
    ]);
    expect(logs.findIndex((l) => l.includes('"listening"'))).toBeLessThan(
      logs.findIndex((l) => l.includes("catalog synced")),
    );
    expect(logs.some((l) => l.includes("no self-approval"))).toBe(true);
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    expect(health.status).toBe(200);
    expect(running.ctx.config).toBe(cfg);
    await running.stop();
    await running.stop();
    expect(steps.filter((s) => s === "store closed")).toHaveLength(1);
    expect(running.server.listening).toBe(false);
  });

  it("gives the read API the language of the configuration and logs it", async () => {
    const running = await serve({ ...CONFIG, dataDir: join(dir, "data-fr"), language: "fr" });
    expect(readLanguages.at(-1)).toBe("fr");
    expect(logs.some((l) => l.includes('"configuration loaded"') && l.includes('"language":"fr"'))).toBe(true);
    await running.stop();
    const english = await serve({ ...CONFIG, dataDir: join(dir, "data-en") });
    expect(readLanguages.at(-1)).toBeUndefined();
    await english.stop();
  });

  it("keeps serving when the catalog sync fails, and skips the seed without a seed file", async () => {
    state.syncFails = true;
    const running = await serve({ ...CONFIG, dataDir: join(dir, "data2") });
    expect(steps.at(-1)).toBe("sync");
    expect(logs.some((l) => l.includes("catalog sync failed"))).toBe(true);
    expect(running.server.listening).toBe(true);
    await running.stop();
  });

  it("closes the store and fails when a startup step fails", async () => {
    state.schemaFails = true;
    await expect(serve({ ...CONFIG, dataDir: join(dir, "data3") })).rejects.toThrow(/schema failed/);
    expect(steps.at(-1)).toBe("store closed");
  });
});
