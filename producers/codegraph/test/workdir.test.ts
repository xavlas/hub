import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runProducer } from "../src/cli.ts";
import { configFromEnv } from "../src/config.ts";
import {
  adoptIndex,
  CODEGRAPH_MAX_SOURCE_FILE_BYTES,
  codegraphEnv,
  prepareWorkdir,
  removeStaleCodegraphLocks,
  runCodegraph,
} from "../src/workdir.ts";
import { writeFakeCodegraph } from "./fake-codegraph.ts";
import { SyntheticIndex } from "./synthetic.ts";

const FIXTURE = fileURLToPath(new URL("fixtures/pilot-excerpt.db", import.meta.url));
const hasRsync = spawnSync("rsync", ["--version"]).status === 0;

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-work-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(tmp, { recursive: true, force: true });
});

function write(path: string, text = "x"): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

const COPY_TOOLS = [
  { tool: "rsync", skip: !hasRsync },
  { tool: "node", skip: false },
] as const;

describe.each(COPY_TOOLS)("prepareWorkdir with $tool", ({ tool, skip }) => {
  if (skip) return;
  it("copies the codebase without .git and .codegraph, deletes stale files and keeps the work index", async () => {
    const codebase = join(tmp, "codebase");
    write(join(codebase, "a.cpp"));
    write(join(codebase, "sub dir", "b.java"));
    write(join(codebase, ".git", "HEAD"));
    write(join(codebase, ".codegraph", "codegraph.db"), "host index");
    const workdir = join(tmp, "work");
    write(join(workdir, "pilot", "stale.cpp"));
    write(join(workdir, "pilot", ".codegraph", "codegraph.db"), "work index");
    expect(await prepareWorkdir(configFromEnv({ CODEBASE: codebase, WORKDIR: workdir, COPY_TOOL: tool }))).toBe(4);
    const dir = join(workdir, "pilot");
    expect(existsSync(join(dir, "a.cpp"))).toBe(true);
    expect(existsSync(join(dir, "sub dir", "b.java"))).toBe(true);
    expect(existsSync(join(dir, ".git"))).toBe(false);
    expect(existsSync(join(dir, "stale.cpp"))).toBe(false);
    expect(readFileSync(join(dir, ".codegraph", "codegraph.db"), "utf8")).toBe("work index");
    expect(readFileSync(join(codebase, ".codegraph", "codegraph.db"), "utf8")).toBe("host index");
  });
});

describe.each(COPY_TOOLS)("prepareWorkdir change count with $tool", ({ tool, skip }) => {
  if (skip) return;
  it("counts no change on a second copy, and keeps the copy pending when it changed or was pending", async () => {
    const codebase = join(tmp, "codebase");
    write(join(codebase, "a.cpp"));
    const workdir = join(tmp, "work");
    const c = configFromEnv({ CODEBASE: codebase, WORKDIR: workdir, COPY_TOOL: tool });
    const pending = join(workdir, "pilot.copy-pending");
    expect(await prepareWorkdir(c)).toBe(1);
    expect(existsSync(pending)).toBe(true);
    // CodeGraph creates .codegraph in the copy, which updates the copy's root directory: not a change of the code.
    write(join(workdir, "pilot", ".codegraph", "codegraph.db"), "work index");
    expect(await prepareWorkdir(c)).toBe(0);
    expect(existsSync(pending)).toBe(true);
    rmSync(pending);
    expect(await prepareWorkdir(c)).toBe(0);
    expect(existsSync(pending)).toBe(false);
    write(join(codebase, "b.cpp"));
    expect(await prepareWorkdir(c)).toBe(1);
    expect(existsSync(pending)).toBe(true);
  });
});

describe.skipIf(!hasRsync)("prepareWorkdir and the Pro*C bridge", () => {
  it("writes a shadow next to each .pc, keeps it across copies, and removes it with PROC_BRIDGE=0", async () => {
    const codebase = join(tmp, "codebase");
    write(join(codebase, "Lib", "PCA.pc"), "int PCAFetch()\n{\n  EXEC SQL COMMIT;\n  return 0;\n}\n");
    const workdir = join(tmp, "work");
    const c = configFromEnv({ CODEBASE: codebase, WORKDIR: workdir });
    const shadow = join(workdir, "pilot", "Lib", "PCA.pc.kanopai.cxx");
    const logs: string[] = [];
    // Lib/, Lib/PCA.pc and the shadow.
    expect(await prepareWorkdir(c, (m) => logs.push(m))).toBe(3);
    expect(readFileSync(shadow, "latin1")).toBe(`int PCAFetch()\n{\n  ;${" ".repeat(15)}\n  return 0;\n}\n`);
    expect(logs).toEqual([
      "Pro*C bridge 1: 1 .pc files, 1 embedded statements blanked, 1 shadow files written or removed",
    ]);
    expect(JSON.parse(readFileSync(join(workdir, "pilot.proc-bridge.json"), "utf8")).files).toHaveProperty(
      ["Lib/PCA.pc", "statements"],
      1,
    );
    expect(await prepareWorkdir(c)).toBe(0);
    expect(existsSync(shadow)).toBe(true);
    const off = configFromEnv({ CODEBASE: codebase, WORKDIR: workdir, PROC_BRIDGE: "0" });
    expect(await prepareWorkdir(off)).toBe(1);
    expect(existsSync(shadow)).toBe(false);
    expect(existsSync(join(workdir, "pilot.proc-bridge.json"))).toBe(false);
    expect(readFileSync(join(workdir, "pilot", "Lib", "PCA.pc"), "utf8")).toContain("EXEC SQL COMMIT;");
  });
});

describe("prepareWorkdir", () => {
  it("refuses a missing codebase", async () => {
    await expect(prepareWorkdir(configFromEnv({ CODEBASE: join(tmp, "nope"), WORKDIR: tmp }))).rejects.toThrow(
      /is not a directory/,
    );
  });
});

describe("runCodegraph", () => {
  it("runs a .js CODEGRAPH_BIN (the npm shim of the field zip) on the current Node, without an executable bit", async () => {
    const fake = writeFakeCodegraph(tmp, FIXTURE);
    const js = join(tmp, "shim.js");
    copyFileSync(fake.bin, js);
    chmodSync(js, 0o644);
    vi.stubEnv("CODEGRAPH_BIN", js);
    const c = configFromEnv({ WORKDIR: tmp });
    mkdirSync(join(tmp, "pilot"));
    expect(await runCodegraph(c)).toBe("indexed");
    expect(readFileSync(fake.log, "utf8")).toContain('"init","-y"');
  });

  it("runs init -y the first time, index -q afterwards, with the measured settings, and records the run", async () => {
    const fake = writeFakeCodegraph(tmp, FIXTURE);
    vi.stubEnv("CODEGRAPH_BIN", fake.bin);
    vi.stubEnv("NODE_OPTIONS", "");
    vi.stubEnv("CODEGRAPH_PARSE_WORKERS", "");
    vi.stubEnv("CODEGRAPH_RESOLVE_WORKERS", "3");
    const c = configFromEnv({ WORKDIR: tmp });
    mkdirSync(join(tmp, "pilot"));
    expect(await runCodegraph(c)).toBe("indexed");
    expect(await runCodegraph(c)).toBe("indexed");
    const calls = readFileSync(fake.log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    const dir = join(tmp, "pilot");
    expect(calls.map((x) => x.args)).toEqual([
      ["init", "-y", dir],
      ["index", "-q", dir],
    ]);
    expect(calls[0].env).toEqual({
      DO_NOT_TRACK: "1",
      CODEGRAPH_NO_DAEMON: "1",
      CODEGRAPH_NO_WATCH: "1",
      CODEGRAPH_PARSE_WORKERS: "2",
      CODEGRAPH_RESOLVE_WORKERS: "3",
      NODE_OPTIONS: "--max-old-space-size=1024",
    });
    const info = JSON.parse(readFileSync(join(tmp, "pilot.index.json"), "utf8"));
    expect(info).toMatchObject({ command: "index" });
    expect(typeof info.duration_ms).toBe("number");
  });

  it("reuses a valid index when REUSE_INDEX=1 and re-indexes an unsupported one", async () => {
    const fake = writeFakeCodegraph(tmp, FIXTURE);
    vi.stubEnv("CODEGRAPH_BIN", fake.bin);
    const db = join(tmp, "pilot", ".codegraph", "codegraph.db");
    mkdirSync(join(db, ".."), { recursive: true });
    writeFileSync(db, readFileSync(FIXTURE));
    const c = configFromEnv({ WORKDIR: tmp, REUSE_INDEX: "1" });
    expect(await runCodegraph(c)).toBe("reused");
    expect(existsSync(fake.log)).toBe(false);
    const old = new SyntheticIndex({ schema: 9, extraction: "25", version: "1.6.0" });
    writeFileSync(db, readFileSync(old.done()));
    old.remove();
    expect(await runCodegraph(c)).toBe("indexed");
    expect(readFileSync(fake.log, "utf8")).toContain('"index","-q"');
  });

  it("skips CodeGraph when the copy is unchanged since a complete index, and only then", async () => {
    const fake = writeFakeCodegraph(tmp, FIXTURE);
    vi.stubEnv("CODEGRAPH_BIN", fake.bin);
    const c = configFromEnv({ WORKDIR: tmp });
    mkdirSync(join(tmp, "pilot"));
    expect(await runCodegraph(c)).toBe("indexed");
    expect(await runCodegraph(c, 0)).toBe("unchanged");
    expect(existsSync(join(tmp, "pilot.index-check.db"))).toBe(false);
    expect(await runCodegraph(c, 2)).toBe("indexed");
    // A copy left pending (interrupted copy or index) or without run facts is indexed again.
    writeFileSync(join(tmp, "pilot.copy-pending"), "x");
    expect(await runCodegraph(c, 0)).toBe("indexed");
    expect(existsSync(join(tmp, "pilot.copy-pending"))).toBe(false);
    rmSync(join(tmp, "pilot.index.json"));
    expect(await runCodegraph(c, 0)).toBe("indexed");
    const old = new SyntheticIndex({ schema: 9, extraction: "25", version: "1.6.0" });
    writeFileSync(join(tmp, "pilot", ".codegraph", "codegraph.db"), readFileSync(old.done()));
    old.remove();
    expect(await runCodegraph(c, 0)).toBe("indexed");
    expect(readFileSync(fake.log, "utf8").trim().split("\n")).toHaveLength(5);
  });

  it("fails when CodeGraph fails", async () => {
    const fake = writeFakeCodegraph(tmp, FIXTURE, 2);
    vi.stubEnv("CODEGRAPH_BIN", fake.bin);
    await expect(runCodegraph(configFromEnv({ WORKDIR: tmp }))).rejects.toThrow(/exit code 2/);
  });
});

describe("removeStaleCodegraphLocks", () => {
  it("removes the lock files a killed CodeGraph run left in the copy, and nothing else", () => {
    const dir = join(tmp, "pilot", ".codegraph");
    write(join(dir, "codegraph.lock"), "20");
    write(join(dir, "rebuild.pid"), '{"pid":20,"mode":"rebuild","startedAt":1,"ready":false}');
    write(join(dir, "codegraph.db"), "index");
    const c = configFromEnv({ WORKDIR: tmp });
    expect(removeStaleCodegraphLocks(c)).toEqual([
      "codegraph.lock (20)",
      'rebuild.pid ({"pid":20,"mode":"rebuild","startedAt":1,"ready":false})',
    ]);
    expect(existsSync(join(dir, "codegraph.lock"))).toBe(false);
    expect(existsSync(join(dir, "rebuild.pid"))).toBe(false);
    expect(readFileSync(join(dir, "codegraph.db"), "utf8")).toBe("index");
    expect(removeStaleCodegraphLocks(c)).toEqual([]);
  });
});

describe("codegraphEnv", () => {
  it("fills the measured settings only where the environment leaves them unset", () => {
    const env = codegraphEnv({
      PATH: "/bin",
      NODE_OPTIONS: "--max-old-space-size=2048",
      DO_NOT_TRACK: "",
      UNSET: undefined,
    });
    expect(env).toMatchObject({
      PATH: "/bin",
      NODE_OPTIONS: "--max-old-space-size=2048",
      DO_NOT_TRACK: "1",
      CODEGRAPH_NO_DAEMON: "1",
    });
    expect(env).not.toHaveProperty("UNSET");
  });
});

describe("ADOPT_INDEX", () => {
  const SRC = fileURLToPath(new URL("fixtures/pilot-src", import.meta.url));

  /** A codebase holding the excerpt sources and the index CodeGraph built for them, and its prepared work copy. */
  async function adoptable(extra: Record<string, string> = {}) {
    const codebase = join(tmp, "codebase");
    cpSync(SRC, codebase, { recursive: true });
    mkdirSync(join(codebase, ".codegraph"));
    writeFileSync(join(codebase, ".codegraph", "codegraph.db"), readFileSync(FIXTURE));
    write(join(codebase, ".codegraph", "codegraph.lock"), "20");
    const c = configFromEnv({
      CODEBASE: codebase,
      WORKDIR: join(tmp, "work"),
      COPY_TOOL: "node",
      ADOPT_INDEX: "1",
      ...extra,
    });
    await prepareWorkdir(c);
    return { codebase, c };
  }

  it("copies the index without its lock files when it is valid and matches the copy", async () => {
    const { c } = await adoptable();
    const r = adoptIndex(c);
    expect(r).toEqual({ adopted: true, files: 33, warnings: [] });
    const dest = join(tmp, "work", "pilot", ".codegraph");
    expect(readFileSync(join(dest, "codegraph.db")).equals(readFileSync(FIXTURE))).toBe(true);
    expect(existsSync(join(dest, "codegraph.lock"))).toBe(false);
    expect(existsSync(join(tmp, "work", "pilot.adopt"))).toBe(false);
  });

  it("rejects an index whose file differs from the copy, and keeps the work copy's own index", async () => {
    const { c } = await adoptable();
    write(join(tmp, "work", "pilot", ".codegraph", "codegraph.db"), "work index");
    writeFileSync(join(tmp, "work", "pilot", "Libraries", "LibCatDll", "Catdll", "DBAllowance.h"), "changed");
    const r = adoptIndex(c);
    expect(r.adopted).toBe(false);
    expect(r).toMatchObject({ reason: expect.stringContaining("DBAllowance.h differs from the indexed file") });
    expect(readFileSync(join(tmp, "work", "pilot", ".codegraph", "codegraph.db"), "utf8")).toBe("work index");
    expect(existsSync(join(tmp, "work", "pilot.adopt"))).toBe(false);
  });

  it("compares a file over CodeGraph's size limit by its size, since the index stores a size stamp for it", async () => {
    const { codebase, c } = await adoptable();
    const big = "Libraries/Labels.xml";
    const size = CODEGRAPH_MAX_SOURCE_FILE_BYTES + 10;
    writeFileSync(join(tmp, "work", "pilot", big), "x".repeat(size));
    const db = new DatabaseSync(join(codebase, ".codegraph", "codegraph.db"));
    const row = db.prepare("SELECT * FROM files LIMIT 1").get() as Record<string, unknown>;
    const columns = Object.keys(row);
    const values: Record<string, unknown> = { ...row, path: big, size, content_hash: "size-stamp-not-a-sha256" };
    db.prepare(`INSERT INTO files (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(
      ...columns.map((k) => values[k] as string | number | null),
    );
    db.close();
    expect(adoptIndex(c)).toMatchObject({ adopted: true });
    writeFileSync(join(tmp, "work", "pilot", big), "x".repeat(size + 1));
    expect(adoptIndex(c)).toMatchObject({
      adopted: false,
      reason: expect.stringContaining("Labels.xml differs from the indexed file"),
    });
  });

  it("rejects an index of another CodeGraph version, a missing index and a file absent from the copy", async () => {
    const { codebase, c } = await adoptable();
    rmSync(join(tmp, "work", "pilot", "Libraries", "LibCatDll", "Catdll", "PCallow.h"));
    expect(adoptIndex(c)).toMatchObject({
      adopted: false,
      reason: expect.stringContaining("PCallow.h is not in the copy"),
    });
    const old = new SyntheticIndex({ schema: 9, extraction: "25", version: "1.6.0" });
    writeFileSync(join(codebase, ".codegraph", "codegraph.db"), readFileSync(old.done()));
    old.remove();
    expect(adoptIndex(c)).toMatchObject({
      adopted: false,
      reason: expect.stringContaining("unsupported CodeGraph index"),
    });
    rmSync(join(codebase, ".codegraph"), { recursive: true });
    expect(adoptIndex(c)).toMatchObject({ adopted: false, reason: expect.stringContaining("no ") });
  });

  it("warns about copy files of an indexed language that the index lacks, and rejects a missing Pro*C shadow", async () => {
    const { c } = await adoptable();
    write(join(tmp, "work", "pilot", "Libraries", "New.cpp"));
    const r = adoptIndex(c);
    expect(r).toMatchObject({ adopted: true, warnings: [expect.stringContaining("1 files of the copy")] });
    write(join(tmp, "work", "pilot.proc-bridge.json"), JSON.stringify({ version: "1", files: { "Lib/A.pc": {} } }));
    expect(adoptIndex(c)).toMatchObject({
      adopted: false,
      reason: expect.stringContaining("Lib/A.pc has a Pro*C shadow file the index lacks"),
    });
  });

  it("skips CodeGraph in the index command when the index is adopted, fails when it is not, and runs it without ADOPT_INDEX", async () => {
    const fake = writeFakeCodegraph(tmp, FIXTURE);
    vi.stubEnv("CODEGRAPH_BIN", fake.bin);
    const { codebase } = await adoptable();
    const env = { CODEBASE: codebase, WORKDIR: join(tmp, "work"), COPY_TOOL: "node", ADOPT_INDEX: "1" };
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(await runProducer(["index"], env)).toBe(0);
    expect(existsSync(fake.log)).toBe(false);
    expect(log.mock.calls.map((x) => x[0]).join("\n")).toContain("CodeGraph not run");
    const info = JSON.parse(readFileSync(join(tmp, "work", "pilot.index.json"), "utf8"));
    expect(info.command).toBe("adopted");
    expect(existsSync(join(tmp, "work", "pilot.copy-pending"))).toBe(false);
    writeFileSync(join(codebase, "Libraries", "LibCatDll", "Catdll", "DBAllowance.h"), "changed");
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await runProducer(["index"], env)).toBe(4);
    expect(existsSync(fake.log)).toBe(false);
    const message = err.mock.calls.map((x) => x[0]).join("\n");
    expect(message).toContain("index not adopted");
    expect(message).toContain("DBAllowance.h");
    expect(await runProducer(["index"], { ...env, ADOPT_INDEX: "0" })).toBe(0);
    expect(readFileSync(fake.log, "utf8")).toContain('"index","-q"');
    err.mockRestore();
    log.mockRestore();
  });
});
