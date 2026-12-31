// runProducer end to end on the toy OFBiz checkout against a fake MCP server: parse, submit, and the exit codes of the
// other producers (0, 3 pending_review, 4 input, 5 anchors, 1 configuration).
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SubmissionStatus } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeMcp, startFakeMcp } from "../../../../producers/web-ui/test/fake-mcp.ts";
import { runProducer } from "../src/cli.ts";
import { type HubState, ofbizHub } from "./hub.ts";
import { TOY_ROOT } from "./toy.ts";

const KEY = "test-services-key";

let dir: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofbiz-services-cli-"));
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
): Promise<HubState> {
  const { state, handlers } = ofbizHub(opts);
  fake = await startFakeMcp(KEY, handlers);
  return state;
}

const env = (extra: Record<string, string> = {}): Record<string, string> => ({
  APP: "ofbiz-toy",
  CODEBASE: TOY_ROOT,
  WORKDIR: dir,
  DELTA_FILE: join(dir, "delta.ndjson"),
  KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
  KANOPAI_API_KEY: KEY,
  ON_BEHALF_OF: "operator",
  POLL_SECONDS: "0.01",
  ANCHOR_WAIT_SECONDS: "2",
  CHUNK_SIZE: "30",
  ...extra,
});

describe("kanopai-demo-ofbiz-services", () => {
  it("parse writes the delta and prints its counts; run submits it in chunks and exits 0", async () => {
    const state = await server();
    expect(await runProducer(["parse"], env())).toBe(0);
    const lines = readFileSync(join(dir, "delta.ndjson"), "utf8").trim().split("\n");
    const header = JSON.parse(lines[0] as string).header;
    expect(header).toMatchObject({
      graph: "transaction_engine/ofbiz-toy",
      scope: ["application:ofbiz-toy", "repository:ofbiz"],
    });
    expect(out).toContainEqual("nodes: action 2, check 4, step 8, transaction 8, unresolved_reference 3");
    expect(out).toContainEqual(expect.stringContaining("groovy_script_service 1"));
    expect(out).toContainEqual(expect.stringContaining("ECA: 3 rules in the repository, 2 on these services"));
    expect(await runProducer(["run"], env())).toBe(0);
    expect(state.appended).toHaveLength(lines.length - 1);
    expect(fake?.calls.filter((c) => c.tool === "submission_append").length).toBeGreaterThan(1);
    expect(out).toContainEqual(expect.stringContaining("submission s-1 applied"));
  });

  it("exits 3 when the submission waits for a review", async () => {
    await server({ final: "pending_review" });
    expect(await runProducer(["run"], env())).toBe(3);
  });

  it("exits 4 without the technical graph, 5 without anchors, 1 without APP or a key", async () => {
    await server({ graphs: [] });
    expect(await runProducer(["parse"], env())).toBe(4);
    expect(out).toContainEqual(expect.stringContaining("does not exist on the hub"));
    await fake?.close();
    await server({ anchors: [] });
    expect(await runProducer(["run"], env({ ANCHOR_WAIT_SECONDS: "0" }))).toBe(5);
    expect(out).toContainEqual(expect.stringContaining("anchors application:ofbiz-toy, repository:ofbiz do not exist"));
    expect(await runProducer(["parse"], env({ APP: "" }))).toBe(1);
    expect(await runProducer(["parse"], env({ KANOPAI_API_KEY: "" }))).toBe(1);
    expect(await runProducer(["submit", join(dir, "absent.ndjson")], env())).toBe(4);
  });

  it("prints the usage for no command or an unknown one", async () => {
    expect(await runProducer([], {})).toBe(1);
    expect(await runProducer(["frobnicate"], {})).toBe(1);
    expect(await runProducer(["--help"], {})).toBe(0);
    expect(out.join("\n")).toContain("usage: kanopai-demo-ofbiz-services");
  });
});
