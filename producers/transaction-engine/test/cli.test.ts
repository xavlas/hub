// runProducer end to end on the toy fixture against a fake MCP server: parse, submit, and the exit codes of the
// other producers (0, 3 pending_review, 4 input, 5 anchors, 1 configuration).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeMcp, startFakeMcp } from "../../web-ui/test/fake-mcp.ts";
import { type ToyHubState, toyHub } from "../../web-ui/test/toy-hub.ts";
import { TOY_ROOT } from "../../web-ui/test/toy-technical.ts";
import { runProducer } from "../src/cli.ts";

const KEY = "test-tx-key";

let dir: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tx-cli-"));
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.close();
  fake = null;
  rmSync(dir, { recursive: true, force: true });
});

async function server(
  opts: { graphs?: string[]; anchors?: string[]; final?: SubmissionStatus } = {},
): Promise<ToyHubState> {
  const { state, handlers } = toyHub({ ...opts, graphOf: "transaction_engine/toyapp" });
  fake = await startFakeMcp(KEY, handlers);
  return state;
}

const env = (extra: Record<string, string> = {}): Record<string, string> => ({
  APP: "toyapp",
  CODEBASE: TOY_ROOT,
  // The wrapper-style graph is read by wrapper.test.ts with its own profile.
  EXCLUDE_DIRS: "node_modules,target,build,dist,.git,.codegraph,src/main/resources/engine/wrapper",
  WORKDIR: dir,
  DELTA_FILE: join(dir, "delta.ndjson"),
  KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
  KANOPAI_API_KEY: KEY,
  ON_BEHALF_OF: "operator",
  POLL_SECONDS: "0.01",
  ANCHOR_WAIT_SECONDS: "2",
  CHUNK_SIZE: "40",
  ...extra,
});

describe("kanopai-transaction-engine", () => {
  it("parse writes the delta and prints its counts; run submits it and exits 0", async () => {
    const state = await server();
    expect(await runProducer(["parse"], env())).toBe(0);
    const lines = readFileSync(join(dir, "delta.ndjson"), "utf8").trim().split("\n");
    expect(JSON.parse(lines[0] as string).header.graph).toBe("transaction_engine/toyapp");
    expect(out).toContainEqual("nodes: action 5, check 4, step 6, transaction 3, unresolved_reference 2");
    expect(await runProducer(["run"], env())).toBe(0);
    expect(state.appended).toHaveLength(66);
    expect(fake?.calls.filter((c) => c.tool === "submission_append")).toHaveLength(2);
  });

  it("exits 3 when the submission waits for a review", async () => {
    await server({ final: "pending_review" });
    expect(await runProducer(["run"], env())).toBe(3);
  });

  it("exits 4 without the technical graph or with an unreadable profile, 5 without anchors, 1 without APP", async () => {
    await server({ graphs: [] });
    expect(await runProducer(["parse"], env())).toBe(4);
    await fake?.close();
    await server({ anchors: [] });
    writeFileSync(join(dir, "bad.json"), "{ not json");
    expect(await runProducer(["parse"], env({ TX_PROFILE: join(dir, "bad.json") }))).toBe(4);
    expect(out).toContainEqual(expect.stringContaining("cannot read the profile"));
    expect(await runProducer(["parse"], env())).toBe(0);
    expect(await runProducer(["submit"], env({ ANCHOR_WAIT_SECONDS: "0" }))).toBe(5);
    expect(await runProducer(["parse"], { ...env(), APP: "" })).toBe(1);
    expect(await runProducer(["--help"], {})).toBe(0);
  });
});
