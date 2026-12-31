// parse: read the DDL root, resolve, and write the delta as NDJSON (first line {"header": ...}, then one item per
// line). The file is the dry run, the record of what is submitted, and the input of submit.
import { spawnSync } from "node:child_process";
import { closeSync, createReadStream, mkdirSync, openSync, realpathSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import type { DeltaItem, SubmissionHeader } from "@kanopai/server/contract";
import { buildHeader, countItem, type DeltaCounts, emptyCounts, items, runIdOf } from "./delta.ts";
import { type ReadStats, readSchema } from "./reader.ts";
import { type ResolveStats, resolve } from "./resolve.ts";
import { Store } from "./store.ts";

export interface ParseInput {
  app: string;
  /** Default database/<app>. */
  graph?: string;
  repo: string;
  codebase: string;
  schemaDir: string;
  owner: string;
  /** Default oracle. */
  dialect?: "oracle" | "tsql";
  /** Regular expression on the path relative to schemaDir: only the files that match are read. */
  pattern?: string | null;
  /** Ordered patterns (SCHEMA_PATTERNS): the files of the first are read first. Wins over `pattern`. */
  patterns?: readonly string[];
  /** Scratch SQLite file, or null for an in-memory store (tests). */
  scratch: string | null;
  deltaFile: string;
  onBehalfOf: string | null;
  now?: Date;
}

export interface ParseResult {
  header: SubmissionHeader;
  counts: DeltaCounts;
  read: ReadStats;
  resolve: ResolveStats;
  deltaFile: string;
}

export class DeltaFileError extends Error {
  override name = "DeltaFileError";
}

/**
 * The commit of the repository when CODEBASE is the root of a git work tree; otherwise the content snapshot. A
 * codebase that only sits inside another work tree (codebasetest/ is git-ignored inside this repository) has no
 * commit of its own: the enclosing repository's HEAD would name the wrong code.
 */
export function revisionOf(codebase: string, snapshot: string): string {
  const git = (...args: string[]) => {
    const r = spawnSync("git", ["-C", codebase, ...args], { encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : "";
  };
  const top = git("rev-parse", "--show-toplevel");
  let same = false;
  try {
    same = top !== "" && realpathSync(top) === realpathSync(codebase);
  } catch {
    same = false;
  }
  const sha = same ? git("rev-parse", "--verify", "HEAD") : "";
  return /^[0-9a-f]{40}$/.test(sha) ? sha : `sha256:${snapshot}`;
}

export function parseSchema(p: ParseInput, log: (m: string) => void = () => {}): ParseResult {
  const store = new Store(p.scratch);
  try {
    const started = Date.now();
    const dialect = p.dialect ?? "oracle";
    const read = readSchema(
      {
        codebase: p.codebase,
        schemaDir: p.schemaDir,
        owner: p.owner,
        dialect,
        pattern: p.pattern ?? null,
        patterns: p.patterns ?? [],
      },
      store,
      log,
    );
    log(
      `read ${read.files} files under ${p.schemaDir} in ${((Date.now() - started) / 1000).toFixed(1)} s: ${read.statements} statements, ` +
        `${read.unparsed} not understood in ${read.failedFiles} files, ${read.skipped} outside the subset` +
        (dialect === "tsql" ? ` (${read.inserts} INSERT)` : `, ${read.sqlplus} SQL*Plus commands`),
    );
    const res = resolve(store, {
      owner: p.owner,
      schemaDir: p.schemaDir,
      dialect,
      ordered: (p.patterns ?? []).length > 0,
    });
    const header = buildHeader({
      app: p.app,
      graph: p.graph ?? `database/${p.app}`,
      repo: p.repo,
      owner: p.owner,
      schemaDir: p.schemaDir,
      stats: read,
      dialect,
      runId: runIdOf(read.snapshot, p.now ?? new Date()),
      rev: revisionOf(p.codebase, read.snapshot),
      onBehalfOf: p.onBehalfOf,
    });
    const counts = emptyCounts();
    mkdirSync(dirname(p.deltaFile), { recursive: true });
    const tmp = join(dirname(p.deltaFile), `.${Date.now()}.${process.pid}.tmp`);
    const fd = openSync(tmp, "w");
    try {
      writeSync(fd, `${JSON.stringify({ header })}\n`);
      let buffer: string[] = [];
      for (const item of items(store)) {
        countItem(counts, item);
        buffer.push(JSON.stringify(item));
        if (buffer.length >= 1000) {
          writeSync(fd, `${buffer.join("\n")}\n`);
          buffer = [];
        }
      }
      if (buffer.length > 0) writeSync(fd, `${buffer.join("\n")}\n`);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, p.deltaFile);
    return { header, counts, read, resolve: res, deltaFile: p.deltaFile };
  } finally {
    store.close();
  }
}

/** Reads a delta file back: its header, then its items one at a time. */
export async function openDelta(path: string): Promise<{ header: SubmissionHeader; items: AsyncGenerator<DeltaItem> }> {
  const lines = createInterface({
    input: createReadStream(path, { encoding: "utf8" }),
    crlfDelay: Number.POSITIVE_INFINITY,
  })[Symbol.asyncIterator]();
  const first = await lines.next();
  let header: SubmissionHeader | undefined;
  try {
    header = first.done ? undefined : (JSON.parse(first.value) as { header?: SubmissionHeader }).header;
  } catch {
    header = undefined;
  }
  if (header === undefined) {
    lines.return?.();
    throw new DeltaFileError(`${path} is not a delta file: its first line must be {"header": ...}`);
  }
  async function* rest(): AsyncGenerator<DeltaItem> {
    let n = 1;
    for (let l = await lines.next(); !l.done; l = await lines.next()) {
      n++;
      if (l.value.trim() === "") continue;
      try {
        yield JSON.parse(l.value) as DeltaItem;
      } catch {
        throw new DeltaFileError(`${path}:${n}: not a JSON item`);
      }
    }
  }
  return { header, items: rest() };
}

/** The counts printed by parse: items by type and gap reason (the dry-run summary). */
export function countLines(r: Pick<ParseResult, "counts" | "read" | "resolve" | "deltaFile">): string[] {
  const fmt = (m: Record<string, number>) =>
    Object.entries(m)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${k} ${v}`)
      .join(", ") || "none";
  const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
  const c = r.counts;
  const x = r.resolve.removed;
  return [
    `delta ${r.deltaFile}: ${c.items} items (${sum(c.nodes)} nodes, ${sum(c.links)} links)`,
    `nodes by type: ${fmt(c.nodes)}`,
    `links by type: ${fmt(c.links)}`,
    `gaps by reason: ${fmt(c.gaps)}`,
    `  node gaps: ${fmt(c.nodeGaps)}`,
    `  link gaps: ${fmt(c.linkGaps)}`,
    `evidence: ${fmt(c.evidence)}`,
    `files: ${r.read.files} (${r.read.sqlFiles} SQL, ${r.read.unsupportedFiles} not SQL, ${r.read.failedFiles} with statements not understood)`,
    r.read.dialect === "tsql"
      ? `statements: ${r.read.statements} (${r.read.unparsed} not understood, ${r.read.skipped} outside the subset, of which ${r.read.inserts} INSERT)`
      : `statements: ${r.read.statements} (${r.read.unparsed} not understood, ${r.read.skipped} outside the subset), ${r.read.sqlplus} SQL*Plus commands`,
    ...(r.read.dialect === "tsql"
      ? [
          `statements by kind, counted and not read for structure: ${fmt(r.read.kinds)}`,
          `run-time SQL: ${r.resolve.dynamicSql} exec(<expression>) (dynamic_sql gaps), apart from ${r.resolve.dynamicCalls} procedures run through a variable (dynamic_call gaps)`,
          `${r.resolve.renames} sp_rename applied, ${r.resolve.alterOnly} tables altered and created by no file read (alter_only)`,
        ]
      : []),
    `objects: ${r.resolve.objects} defined, ${r.resolve.duplicates} further CREATE of an object defined elsewhere (touches create)`,
    `scripts replayed: ${r.resolve.renames} renames, ${x.objects} objects, ${x.columns} columns and ${x.constraints} constraints removed, ${x.doubts} removals in doubt (ambiguity gaps), ${x.unlinked} statements on what is gone not linked`,
    `names in code: ${r.resolve.references.resolved} occurrences resolved, ${r.resolve.references.undefined} to undefined objects, ${r.resolve.references.ignored} not schema names (variables, built-ins)`,
  ];
}
