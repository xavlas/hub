import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type CliIo, hashKey, runCliWith, USAGE } from "../../src/mcp/cli.ts";

function io(): CliIo & { outLines: string[]; errLines: string[] } {
  const outLines: string[] = [];
  const errLines: string[] = [];
  return {
    outLines,
    errLines,
    out: (l) => outLines.push(l),
    err: (l) => errLines.push(l),
    stopSignal: () => Promise.resolve(),
  };
}

describe("kanopai CLI", () => {
  it("hash-key prints the sha256 of the key for api_key_sha256", async () => {
    const t = io();
    expect(await runCliWith(["hash-key", "dev-agent-key"], {}, t)).toBe(0);
    expect(t.outLines).toEqual([createHash("sha256").update("dev-agent-key").digest("hex")]);
    expect(hashKey("dev-agent-key")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("prints the usage for help, and fails with 2 without a command or with an unknown one", async () => {
    const help = io();
    expect(await runCliWith(["--help"], {}, help)).toBe(0);
    expect(help.outLines).toEqual([USAGE]);
    const none = io();
    expect(await runCliWith([], {}, none)).toBe(2);
    const unknown = io();
    expect(await runCliWith(["frobnicate"], {}, unknown)).toBe(2);
    expect(unknown.errLines[0]).toMatch(/unknown command frobnicate/);
    for (const cmd of ["serve", "schema", "doctor", "export", "import", "hash-key"]) expect(USAGE).toContain(cmd);
  });

  it("checks the arguments of export, import and hash-key before touching anything", async () => {
    const cases: [string[], RegExp][] = [
      [["export", "--graph", "g"], /--out/],
      [["export", "--out", "x.gz"], /--graph <id>\.\.\. or --anchor/],
      [["export", "--graph", "g", "--anchor", "a", "--out", "x.gz"], /--graph <id>\.\.\. or --anchor/],
      [["export", "--colour", "red"], /colour/],
      [["import", "--url", "http://x/mcp", "--key-env", "K"], /exactly one/],
      [["import", "f.gz", "--url", "http://x/mcp"], /--key-env/],
      [
        ["import", "f.gz", "--url", "http://x/mcp", "--key-env", "KANOPAI_TEST_UNSET_KEY"],
        /KANOPAI_TEST_UNSET_KEY is not set/,
      ],
      [["hash-key"], /exactly one/],
    ];
    for (const [argv, message] of cases) {
      const t = io();
      expect(await runCliWith(argv, {}, t), argv.join(" ")).toBe(2);
      expect(t.errLines[0], argv.join(" ")).toMatch(message);
    }
  });

  it("reports a configuration error with exit code 1", async () => {
    const t = io();
    expect(await runCliWith(["doctor"], { KANOPAI_PORT: "nope" }, t)).toBe(1);
    expect(t.errLines[0]).toMatch(/KANOPAI_PORT/);
  });
});
