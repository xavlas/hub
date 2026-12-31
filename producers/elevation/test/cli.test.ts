// The CLI refuses what it cannot run before touching the hub.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXIT, runCli } from "../src/cli.ts";

let out: string[];
beforeEach(() => {
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
});
afterEach(() => vi.restoreAllMocks());

describe("runCli", () => {
  it("prints the usage", async () => {
    expect(await runCli(["--help"], {})).toBe(EXIT.ok);
    expect(out.join("\n")).toContain("usage: kanopai-elevation <scan|submit|run>");
  });

  it("refuses an unknown command and a missing key", async () => {
    expect(await runCli(["elevate"], {})).toBe(EXIT.failure);
    expect(out.join("\n")).toContain('unknown command "elevate"');
    expect(await runCli(["scan"], {})).toBe(EXIT.failure);
    expect(out.join("\n")).toContain("KANOPAI_API_KEY is required by the scan command");
  });

  it("exits 4 when the delta file to submit is missing", async () => {
    expect(await runCli(["submit", "/nonexistent/elevation.ndjson"], { KANOPAI_API_KEY: "k" })).toBe(EXIT.missingInput);
  });
});
