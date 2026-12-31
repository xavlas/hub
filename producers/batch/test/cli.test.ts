// The CLI's help and its configuration errors (the parse itself is covered by scan.test.ts with in-memory indexes).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXIT, runProducer } from "../src/cli.ts";
import { configFromEnv } from "../src/config.ts";

let out: string[];
beforeEach(() => {
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
});
afterEach(() => vi.restoreAllMocks());

describe("batch CLI", () => {
  it("prints its usage", async () => {
    expect(await runProducer(["--help"], {})).toBe(EXIT.applied);
    expect(out.join("\n")).toMatch(/SERVICE_GRAPHS/);
  });

  it("refuses a run without APP, a wrong graph id or a wrong map of parts", async () => {
    expect(await runProducer(["parse"], {})).toBe(EXIT.failure);
    expect(await runProducer(["parse"], { APP: "shop", SERVICE_GRAPHS: "nope" })).toBe(EXIT.failure);
    expect(await runProducer(["parse"], { APP: "shop", APPLICATION_PATHS: "{" })).toBe(EXIT.failure);
    expect(out.join("\n")).toMatch(/APPLICATION_PATHS/);
  });

  it("leaves test code out by default and reads the service graphs and the map", () => {
    const c = configFromEnv({
      APP: "shop",
      SERVICE_GRAPHS: "transaction_engine/a, transaction_engine/b",
      APPLICATION_PATHS: '{"applications":{"orders":["orders/"]}}',
    });
    expect(c.exclude).toContain("src/test");
    expect(c.serviceGraphs).toEqual(["transaction_engine/a", "transaction_engine/b"]);
    expect(c.parts.parts.map((p) => p.slug)).toEqual(["orders"]);
    expect(c.deltaFile).toMatch(/batch-shop\.ndjson$/);
  });
});
