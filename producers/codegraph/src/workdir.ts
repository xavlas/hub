// The index command's work: copy the codebase into the work volume, run CodeGraph (DESIGN.md 8.1, 8.2).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join, sep } from "node:path";
import { type AdapterConfig, paths } from "./config.ts";
import { applyExportMacros, EXPORT_MACROS_VERSION } from "./export-macros.ts";
import { asOpenIndex, type OpenIndex, openIndex, UnsupportedIndexError } from "./index-db.ts";
import { type RunInfo, readRunInfo } from "./mapping.ts";
import { PROC_BRIDGE_VERSION, readProcManifest, SHADOW_SUFFIX, writeShadows } from "./proc-bridge.ts";

/**
 * Measured settings (DESIGN.md 8.1): a full index of pilot peaks at 1.8 GB RSS with them, 2.6 to 3.8 GB without.
 * They apply when the variable is unset, so an operator can still override one explicitly.
 */
export const CODEGRAPH_ENV: Readonly<Record<string, string>> = {
  DO_NOT_TRACK: "1",
  CODEGRAPH_NO_DAEMON: "1",
  CODEGRAPH_NO_WATCH: "1",
  CODEGRAPH_PARSE_WORKERS: "2",
  CODEGRAPH_RESOLVE_WORKERS: "1",
  NODE_OPTIONS: "--max-old-space-size=1024",
};

export function codegraphEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined) out[k] = v;
  for (const [k, v] of Object.entries(CODEGRAPH_ENV)) if (out[k] === undefined || out[k] === "") out[k] = v;
  return out;
}

/** Runs a command with inherited stdio, or with stdout captured and returned when capture is set. */
function run(
  command: string,
  args: readonly string[],
  options: { env?: Record<string, string>; capture?: boolean } = {},
): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      stdio: ["inherit", options.capture ? "pipe" : "inherit", "inherit"],
      env: options.env ?? process.env,
    });
    let out = "";
    child.stdout?.setEncoding("utf8").on("data", (d: string) => {
      out += d;
    });
    child.on("error", (e) => reject(new Error(`cannot run ${command}: ${e.message}`)));
    child.on("close", (code, signal) => {
      if (code === 0) resolvePromise(out);
      else
        reject(
          new Error(`${command} ${args.join(" ")} failed with ${signal ? `signal ${signal}` : `exit code ${code}`}`),
        );
    });
  });
}

/**
 * rsync of codebase into workdir/<app>, excluding .codegraph and .git, then the Pro*C bridge (proc-bridge.ts): the
 * shadow files of the .pc files, or their removal with PROC_BRIDGE=0. rsync leaves the shadow files alone (excluded,
 * so --delete spares them) and the bridge rewrites only the ones that differ. Last, export macros are blanked in the
 * C++ files of the copy (export-macros.ts), except with ADOPT_INDEX, whose index was built on the files as they are.
 * Returns the number of paths created, updated or deleted, shadow and blanked files included; directory attribute updates alone do not count (creating .codegraph
 * touches the copy's root).
 * The copy is marked pending (paths().copyPending) from before rsync until an index of it completes, so an
 * interrupted copy or index always leads to a re-index. The run facts of the last index stay in place meanwhile:
 * the submit command may be reading them (DESIGN.md 10.1).
 */
export async function prepareWorkdir(c: AdapterConfig, log: (m: string) => void = () => undefined): Promise<number> {
  if (!existsSync(c.codebase) || !statSync(c.codebase).isDirectory()) {
    throw new Error(`CODEBASE ${c.codebase} is not a directory: mount the codebase read-only there`);
  }
  const { dir, copyPending } = paths(c);
  mkdirSync(dir, { recursive: true });
  const pendingBefore = existsSync(copyPending);
  writeFileSync(copyPending, `${new Date().toISOString()}\n`);
  const copied = c.copyTool === "node" ? copyTree(c.codebase, dir) : await rsyncTree(c.codebase, dir);
  const shadows = writeShadows(dir, paths(c).procManifest, c.procBridge);
  log(
    c.procBridge
      ? `Pro*C bridge ${PROC_BRIDGE_VERSION}: ${shadows.files} .pc files, ${shadows.statements} embedded statements ` +
          `blanked, ${shadows.changes} shadow files written or removed`
      : `PROC_BRIDGE=0: Pro*C bridge disabled, ${shadows.changes} shadow files removed`,
  );
  const blank = c.exportMacros && !c.adoptIndex;
  const macros = applyExportMacros(
    c.codebase,
    dir,
    paths(c).macroManifest,
    blank ? { pattern: c.exportMacroPattern } : null,
  );
  if (macros.files > 0 || macros.changes > 0) {
    log(
      blank
        ? `export macros ${EXPORT_MACROS_VERSION}: ${macros.declarations} class or struct declarations blanked in ` +
            `${macros.files} files of the copy, ${macros.changes} files written`
        : `${c.adoptIndex ? "ADOPT_INDEX=1" : "EXPORT_MACROS=0"}: export macros left in place, ` +
            `${macros.changes} files restored`,
    );
  }
  const changes = copied + shadows.changes + macros.changes;
  if (changes === 0 && !pendingBefore) rmSync(copyPending, { force: true });
  return changes;
}

/** Names rsync excludes and --delete spares: the index, the VCS metadata and the Pro*C shadow files. */
function excluded(name: string): boolean {
  return name === ".codegraph" || name === ".git" || name.endsWith(SHADOW_SUFFIX);
}

async function rsyncTree(codebase: string, dir: string): Promise<number> {
  // --delete keeps the copy identical to the codebase; excluded paths are protected, so the index survives.
  const itemized = await run(
    "rsync",
    [
      "-a",
      "--delete",
      "--itemize-changes",
      "--exclude",
      ".codegraph",
      "--exclude",
      ".git",
      "--exclude",
      `*${SHADOW_SUFFIX}`,
      `${codebase.replace(/\/+$/, "")}/`,
      `${dir}/`,
    ],
    { capture: true },
  );
  return itemized.split("\n").filter((l) => l !== "" && !l.startsWith(".d")).length;
}

/**
 * The rsync quick check in Node, for the field zip and Windows (no rsync there): a file is copied when its size or
 * modification time (to the second) differs, with its time kept; paths absent from the codebase are deleted; the
 * excluded names are neither copied nor deleted. Symbolic links are skipped. Counts what rsync itemizes: created
 * directories, copied files, deleted paths.
 */
export function copyTree(src: string, dest: string): number {
  let changes = 0;
  const seen = new Set<string>();
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    if (excluded(entry.name)) continue;
    const from = join(src, entry.name);
    const to = join(dest, entry.name);
    if (entry.isDirectory()) {
      seen.add(entry.name);
      const target = existsSync(to) ? lstatSync(to) : null;
      if (target && !target.isDirectory()) rmSync(to, { recursive: true, force: true });
      if (!target?.isDirectory()) {
        mkdirSync(to);
        changes++;
      }
      changes += copyTree(from, to);
    } else if (entry.isFile()) {
      seen.add(entry.name);
      const s = statSync(from);
      const target = existsSync(to) ? lstatSync(to) : null;
      if (
        target?.isFile() &&
        target.size === s.size &&
        Math.floor(target.mtimeMs / 1000) === Math.floor(s.mtimeMs / 1000)
      )
        continue;
      if (target && !target.isFile()) rmSync(to, { recursive: true, force: true });
      copyFileSync(from, to);
      utimesSync(to, s.atime, s.mtime);
      changes++;
    }
  }
  for (const name of readdirSync(dest)) {
    if (seen.has(name) || excluded(name)) continue;
    rmSync(join(dest, name), { recursive: true, force: true });
    changes++;
  }
  return changes;
}

/** CodeGraph 1.6.2 lock files in .codegraph/: its index lock and the pid files of a rebuild, a writer, a daemon. */
export const CODEGRAPH_LOCK_FILES: readonly string[] = ["codegraph.lock", "rebuild.pid", "writer.pid", "daemon.pid"];

/**
 * Removes the CodeGraph lock files a killed run left in the copy; returns their names and contents. CodeGraph tests
 * a lock by the liveness of the pid it records, but that pid belongs to the PID namespace of a previous container:
 * in a new one the same small pid is often alive (CodeGraph's own process), and every index fails with "Another index
 * rebuild is already in progress". Only the index command runs CodeGraph on the work copy, and it has not started
 * CodeGraph yet, so any lock found here is stale.
 */
export function removeStaleCodegraphLocks(c: AdapterConfig): string[] {
  const dir = join(paths(c).dir, ".codegraph");
  const removed: string[] = [];
  for (const name of CODEGRAPH_LOCK_FILES) {
    const file = join(dir, name);
    if (!existsSync(file)) continue;
    removed.push(`${name} (${readFileSync(file, "utf8").trim().slice(0, 120)})`);
    rmSync(file, { force: true });
  }
  return removed;
}

/** True when the index at the work path passes the checks of DESIGN.md 8.1 and builds its key table. */
function reusable(c: AdapterConfig): boolean {
  if (!existsSync(paths(c).db)) return false;
  try {
    withCheckedIndex(c, () => undefined);
    return true;
  } catch {
    return false;
  }
}

/**
 * Runs f on the index opened with the index command's own scratch file, then deletes that file. The submit command
 * owns paths().scratch, and podman-compose can run both commands at once (DESIGN.md 10.1).
 */
export function withCheckedIndex<T>(c: AdapterConfig, f: (idx: OpenIndex) => T): T {
  const p = paths(c);
  try {
    const idx = asOpenIndex(openIndex(p.db, p.checkScratch));
    try {
      return f(idx);
    } finally {
      idx.close();
    }
  } finally {
    rmSync(p.checkScratch, { force: true });
  }
}

function writeRunInfo(c: AdapterConfig, info: RunInfo): void {
  writeFileSync(paths(c).runInfo, `${JSON.stringify(info)}\n`);
}

/**
 * codegraph init -y or index -q with the environment of section 8.1. "reused" when REUSE_INDEX applies;
 * "unchanged" when prepareWorkdir changed nothing in a copy whose last index completed and passes the checks:
 * CodeGraph is deterministic, so running it again would rebuild the same index (DESIGN.md 10.1).
 */
export async function runCodegraph(c: AdapterConfig, copyChanges = 1): Promise<"indexed" | "reused" | "unchanged"> {
  const p = paths(c);
  if (c.reuseIndex && reusable(c)) return "reused";
  if (copyChanges === 0 && !existsSync(p.copyPending) && readRunInfo(c) !== null && reusable(c)) return "unchanged";
  rmSync(p.runInfo, { force: true });
  const bin = process.env.CODEGRAPH_BIN ?? "codegraph";
  const command = existsSync(`${p.dir}/.codegraph`) ? "index" : "init";
  const args = command === "init" ? ["init", "-y", p.dir] : ["index", "-q", p.dir];
  const started = Date.now();
  // A .js CODEGRAPH_BIN (the npm shim of the field zip) runs on this Node: Node 24 cannot spawn a .cmd on Windows.
  if (bin.endsWith(".js")) await run(process.execPath, [bin, ...args], { env: codegraphEnv(process.env) });
  else await run(bin, args, { env: codegraphEnv(process.env) });
  writeRunInfo(c, { command, duration_ms: Date.now() - started, finished_at: new Date().toISOString() });
  rmSync(p.copyPending, { force: true });
  return "indexed";
}

export type AdoptResult = { adopted: true; files: number; warnings: string[] } | { adopted: false; reason: string };

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * CodeGraph 1.6.2's MAX_SOURCE_FILE_SIZE_BYTES (dist/file-limits). Over it, CodeGraph never reads a file and stores a
 * stamp of its size as content_hash, not the hash of its bytes: such a file is unchanged when its size is.
 */
export const CODEGRAPH_MAX_SOURCE_FILE_BYTES = 1024 * 1024;

function walkFiles(root: string, rel = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    if (entry.name === ".codegraph" || entry.name === ".git") continue;
    const next = rel === "" ? entry.name : `${rel}/${entry.name}`;
    if (entry.isDirectory()) out.push(...walkFiles(root, next));
    else if (entry.isFile()) out.push(next);
  }
  return out;
}

function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

/**
 * ADOPT_INDEX=1: takes the codebase's own .codegraph/ as the index of the work copy. The index is copied to a staging
 * directory first, so a rejected index never replaces the work copy's own. It is adopted only when it passes the
 * checks of DESIGN.md 8.1 (CodeGraph 1.6.2, schema 11, extraction 27, complete) and its file list matches the copy:
 * every file it holds exists in the copy with the same size and the same sha256 as its content_hash, and, when the
 * Pro*C bridge wrote shadow files, the index holds them too (an index built without the bridge lacks the .pc
 * functions). Files of the copy that carry an extension of the indexed languages but are absent from the index only
 * give a warning: CodeGraph ignores some files on purpose (ignore rules, generated files). A bad index never throws:
 * the reason is returned and the caller indexes as usual.
 */
export function adoptIndex(c: AdapterConfig): AdoptResult {
  const p = paths(c);
  const source = join(c.codebase, ".codegraph");
  if (!existsSync(join(source, "codegraph.db"))) return { adopted: false, reason: `no ${source}/codegraph.db` };
  rmSync(p.adoptStaging, { recursive: true, force: true });
  cpSync(source, p.adoptStaging, {
    recursive: true,
    preserveTimestamps: true,
    filter: (src) => !CODEGRAPH_LOCK_FILES.includes(src.slice(src.lastIndexOf(sep) + 1)),
  });
  const reject = (reason: string): AdoptResult => {
    rmSync(p.adoptStaging, { recursive: true, force: true });
    return { adopted: false, reason };
  };
  let rows: { path: string; content_hash: string; size: number }[];
  try {
    const idx = asOpenIndex(openIndex(join(p.adoptStaging, "codegraph.db"), p.checkScratch));
    try {
      rows = idx.db.prepare("SELECT path, content_hash, size FROM cg.files").all() as typeof rows;
    } finally {
      idx.close();
    }
  } catch (e) {
    rmSync(p.checkScratch, { force: true });
    if (e instanceof UnsupportedIndexError) return reject(e.message);
    return reject(`the codebase's index cannot be read (${(e as Error).message})`);
  }
  rmSync(p.checkScratch, { force: true });
  const indexed = new Set(rows.map((r) => r.path));
  const problems: string[] = [];
  for (const r of rows) {
    const file = join(p.dir, r.path);
    if (!existsSync(file) || !statSync(file).isFile()) problems.push(`${r.path} is not in the copy`);
    else if (
      statSync(file).size !== r.size ||
      (r.size <= CODEGRAPH_MAX_SOURCE_FILE_BYTES && sha256File(file) !== r.content_hash)
    ) {
      problems.push(`${r.path} differs from the indexed file`);
    }
  }
  if (c.procBridge) {
    for (const pc of Object.keys(readProcManifest(p.procManifest)?.files ?? {})) {
      if (!indexed.has(`${pc}${SHADOW_SUFFIX}`)) problems.push(`${pc} has a Pro*C shadow file the index lacks`);
    }
  }
  if (problems.length > 0) {
    const shown = problems.slice(0, 5).join("; ");
    return reject(
      `the file list of the index does not match the copy (${problems.length} differences: ${shown}` +
        `${problems.length > 5 ? "; ..." : ""})`,
    );
  }
  const extensions = new Set(rows.map((r) => extensionOf(r.path)).filter((e) => e !== ""));
  const missing = walkFiles(p.dir).filter((f) => !indexed.has(f) && extensions.has(extensionOf(f)));
  const warnings =
    missing.length > 0
      ? [
          `${missing.length} files of the copy have an extension of the indexed languages and are not in the index ` +
            `(ignored or added since): ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", ..." : ""}`,
        ]
      : [];
  const dest = join(p.dir, ".codegraph");
  rmSync(dest, { recursive: true, force: true });
  renameSync(p.adoptStaging, dest);
  return { adopted: true, files: rows.length, warnings };
}

/** Records an adopted index like an index run: run facts written, the pending mark removed. */
export function recordAdoption(c: AdapterConfig, durationMs: number): void {
  writeRunInfo(c, { command: "adopted", duration_ms: durationMs, finished_at: new Date().toISOString() });
  rmSync(paths(c).copyPending, { force: true });
}
