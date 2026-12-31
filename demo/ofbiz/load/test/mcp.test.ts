import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type FakeMcp, startFakeMcp } from "../../../../producers/database/test/fake-mcp.ts";
import {
  approve,
  exitCodeOf,
  keyVariable,
  loadHub,
  mcpCall,
  parseArgs,
  parseDelta,
  parseEnv,
  parseToolArguments,
  submitFile,
  UsageError,
} from "../mcp.ts";

describe("argument parsing", () => {
  it("reads hub dir, principal, tool and the rest", () => {
    const a = parseArgs(["/hub", "steward", "find_anchors", '{"text":"x"}']);
    expect(a).toMatchObject({ hubDir: "/hub", principal: "steward", tool: "find_anchors", rest: ['{"text":"x"}'] });
    expect(parseArgs(["/hub", "steward-2", "approve", "sub_1"]).rest).toEqual(["sub_1"]);
  });

  it("refuses missing or malformed arguments", () => {
    expect(() => parseArgs(["/hub", "steward"])).toThrow(UsageError);
    expect(() => parseArgs(["/hub", "Steward!", "whoami"])).toThrow(/principal/);
    expect(() => parseArgs(["/hub", "steward", "submit"])).toThrow(UsageError);
    expect(() => parseArgs(["/hub", "steward", "approve", "a", "b"])).toThrow(UsageError);
    expect(() => parseArgs(["/hub", "steward", "whoami", "{}", "{}"])).toThrow(UsageError);
  });

  it("parses the JSON arguments of a tool", () => {
    expect(parseToolArguments(undefined)).toEqual({});
    expect(parseToolArguments('{"a":1}')).toEqual({ a: 1 });
    expect(() => parseToolArguments("{nope")).toThrow(/not JSON/);
    expect(() => parseToolArguments("[1]")).toThrow(/object/);
  });

  it("maps a principal to its key variable", () => {
    const yaml = [
      "principals:",
      "  - id: steward-2",
      "    api_key_env: KANOPAI_KEY_STEWARD2",
      "  - id: operator",
      "    api_key_env: KANOPAI_KEY_OPERATOR",
    ].join("\n");
    expect(keyVariable("operator", yaml)).toBe("KANOPAI_KEY_OPERATOR");
    expect(keyVariable("steward-2", yaml)).toBe("KANOPAI_KEY_STEWARD2");
    expect(keyVariable("steward-2", null)).toBe("KANOPAI_KEY_STEWARD2");
    expect(keyVariable("KANOPAI_KEY_X", yaml)).toBe("KANOPAI_KEY_X");
  });

  it("parses an env file and a delta", () => {
    expect(parseEnv('# c\nA=1\nB="two"\n')).toEqual({ A: "1", B: "two" });
    expect(parseDelta('{"header":{"graph":"g"}}\n{"op":"x"}\n').items).toEqual([{ op: "x" }]);
    expect(() => parseDelta('{"op":"x"}')).toThrow(/header/);
  });

  it("maps statuses to exit codes", () => {
    expect(exitCodeOf("submit", "applied")).toBe(0);
    expect(exitCodeOf("submit", "pending_review")).toBe(3);
    expect(exitCodeOf("approve", "pending_review")).toBe(1);
    expect(exitCodeOf("whoami", undefined)).toBe(0);
  });
});

describe("against a fake hub", () => {
  let dir: string;
  let fake: FakeMcp | undefined;
  const KEY = "steward-secret-key";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "kanopai-demo-load-"));
    mkdirSync(join(dir, "config"));
  });
  afterEach(async () => {
    await fake?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function writeEnv(url: string): void {
    const port = new URL(url).port;
    writeFileSync(
      join(dir, "config", "kanopai.env"),
      `KANOPAI_BIND_ADDRESS=127.0.0.1\nKANOPAI_PORT=${port}\nKANOPAI_KEY_STEWARD=${KEY}\nKANOPAI_KEY_STEWARD2=other\n`,
    );
  }

  it("calls a tool with the key read from the env file", async () => {
    fake = await startFakeMcp(KEY, { whoami: () => ({ id: "steward" }) });
    writeEnv(fake.url);
    expect(await mcpCall(loadHub(dir, "steward"), "whoami", {})).toEqual({ id: "steward" });
    expect(fake.calls[0]?.authorization).toBe(`Bearer ${KEY}`);
  });

  it("refuses a hub without the principal's key", async () => {
    fake = await startFakeMcp(KEY, {});
    writeEnv(fake.url);
    expect(() => loadHub(dir, "nobody")).toThrow(/KANOPAI_KEY_NOBODY is not set/);
  });

  it("opens, appends from seq 0, closes and polls a submission", async () => {
    let polls = 0;
    fake = await startFakeMcp(KEY, {
      submission_open: () => ({ submission_id: "s1" }),
      submission_append: () => ({}),
      submission_close: () => ({}),
      get_submission: () => ({ status: ++polls < 2 ? "instructing" : "applied" }),
    });
    writeEnv(fake.url);
    const file = join(dir, "d.ndjson");
    writeFileSync(file, `{"header":{"graph":"anchors"}}\n{"op":"a"}\n{"op":"b"}\n`);
    const out = await submitFile(loadHub(dir, "steward"), file);
    expect(out).toMatchObject({ submission_id: "s1", items: 2, status: "applied" });
    const tools = fake.calls.map((c) => c.tool);
    expect(tools.slice(0, 3)).toEqual(["submission_open", "submission_append", "submission_close"]);
    expect(fake.calls[1]?.args).toMatchObject({ seq: 0, submission_id: "s1" });
  });

  it("approves with the diff_hash of the pending submission", async () => {
    let status = "pending_review";
    fake = await startFakeMcp(KEY, {
      get_submission: () => ({ status, diff_hash: "h1" }),
      review_submission: () => {
        status = "applied";
        return {};
      },
    });
    writeEnv(fake.url);
    const out = await approve(loadHub(dir, "steward"), "s1");
    expect(out.status).toBe("applied");
    expect(fake.calls.find((c) => c.tool === "review_submission")?.args).toMatchObject({
      decision: "approve",
      diff_hash: "h1",
    });
  });
});
