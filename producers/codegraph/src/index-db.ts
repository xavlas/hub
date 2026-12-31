// Reading a CodeGraph index: scratch database, read-only ATTACH, version guard, key tables (DESIGN.md 8.1 to 8.3).
import { createHash } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { type ApplicationPaths, partDependsOn, partOf } from "@kanopai/server/contract";
import { EDGE_KINDS, REFERENCE_KINDS, SUPPORTED, SYMBOL_KINDS } from "./config.ts";
import { isShadowSql, originalPathSql } from "./proc-bridge.ts";
import { buildPrograms, FOREIGN_CUT_SQL, type ProgramCounts } from "./programs.ts";

export interface IndexMeta {
  version: string;
  schema: number;
  extraction: string;
  index_state: string;
  files_discovered: number;
  files_accounted: number;
  snapshot: string;
  coverage: "complete" | "partial";
  counts: { files: number; nodes: number; edges: number; unresolved: number };
  /** Files CodeGraph read through the Pro*C bridge: shadow files, reported under their .pc path. */
  proc_files: number;
}

/** What SUBMIT_EXCLUDE_DIRS dropped from the submission (all zero when nothing is excluded). */
export interface ExcludedCounts {
  /** The entries as normalised: a bare name matches a directory segment, a path a prefix of the codebase root. */
  dirs: string[];
  files: number;
  symbols: number;
  /** Edges with at least one end in a dropped file. */
  edges: number;
  /** Of those, edges from a kept symbol to a dropped one: submitted as unresolved references (missing_source). */
  edges_to_dropped: number;
  /** Unresolved references of dropped symbols, not submitted. */
  unresolved: number;
}

/** What APPLICATION_PATHS did to the read (all zero, parts 0, when no map was given). */
export interface PartCounts {
  parts: number;
  /** Files of the index under some part. */
  files_in_parts: number;
  /** Edge rows between two parts that do not depend on each other, submitted as unresolved references. */
  cut_edges: number;
}

export interface CodegraphIndex {
  readonly meta: IndexMeta;
  close(): void;
}

type Found = { version: string | null; schema: number | null; extraction: string | null; index_state: string | null };

/** The index is not the one the adapter supports, or is not consistent enough to be read without guessing (exit 4). */
export class UnsupportedIndexError extends Error {
  readonly found: Found;
  constructor(message: string, found: UnsupportedIndexError["found"]) {
    super(message);
    this.name = "UnsupportedIndexError";
    this.found = found;
  }
}

/** Two CodeGraph symbols compose the same natural key (exit 4, DESIGN.md 8.3). */
export class KeyCollisionError extends Error {
  readonly keys: { key: string; count: number }[];
  constructor(keys: { key: string; count: number }[]) {
    super(
      `natural key collision in the CodeGraph index: ${keys.map((k) => `${k.key} (${k.count} symbols)`).join(", ")}; ` +
        "the adapter never merges two symbols into one element",
    );
    this.name = "KeyCollisionError";
    this.keys = keys;
  }
}

/** The handle returned by openIndex; items() and buildHeader() read the scratch database through it. */
export class OpenIndex implements CodegraphIndex {
  readonly meta: IndexMeta;
  readonly db: DatabaseSync;
  /** Identifies the CodeGraph run: snapshot prefix and the time CodeGraph marked the index complete. */
  readonly runId: string;
  /** Rows the joins on the key table drop (edges or references whose symbol is missing); expected 0. */
  readonly dangling: { edges: number; unresolved: number };
  readonly excluded: ExcludedCounts;
  readonly partCounts: PartCounts;
  readonly programCounts: ProgramCounts;
  #open = true;

  constructor(
    db: DatabaseSync,
    meta: IndexMeta,
    runId: string,
    dangling: { edges: number; unresolved: number },
    excluded: ExcludedCounts,
    partCounts: PartCounts,
    programCounts: ProgramCounts,
  ) {
    this.db = db;
    this.meta = meta;
    this.runId = runId;
    this.dangling = dangling;
    this.excluded = excluded;
    this.partCounts = partCounts;
    this.programCounts = programCounts;
  }

  close(): void {
    if (!this.#open) return;
    this.#open = false;
    this.db.close();
  }
}

export function asOpenIndex(idx: CodegraphIndex): OpenIndex {
  if (!(idx instanceof OpenIndex)) throw new TypeError("expected an index returned by openIndex()");
  return idx;
}

function removeDatabase(path: string): void {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(`${path}${suffix}`, { force: true });
}

function scalar<T>(db: DatabaseSync, sql: string): T | null {
  const row = db.prepare(sql).get() as Record<string, unknown> | undefined;
  if (row === undefined) return null;
  const value = Object.values(row)[0];
  return value === undefined || value === null ? null : (value as T);
}

function tableExists(db: DatabaseSync, name: string): boolean {
  return scalar<number>(db, `SELECT COUNT(*) FROM cg.sqlite_master WHERE type = 'table' AND name = '${name}'`) === 1;
}

function readFound(db: DatabaseSync): Found & { discovered: string | null; accounted: string | null } {
  const found = {
    version: null,
    schema: null,
    extraction: null,
    index_state: null,
    discovered: null,
    accounted: null,
  } as Found & {
    discovered: string | null;
    accounted: string | null;
  };
  if (tableExists(db, "schema_versions")) {
    found.schema = scalar<number>(db, "SELECT MAX(version) FROM cg.schema_versions");
  }
  if (tableExists(db, "project_metadata")) {
    const rows = db.prepare("SELECT key, value FROM cg.project_metadata").all() as { key: string; value: string }[];
    const m = new Map(rows.map((r) => [r.key, r.value]));
    found.version = m.get("indexed_with_version") ?? null;
    found.extraction = m.get("indexed_with_extraction_version") ?? null;
    found.index_state = m.get("index_state") ?? null;
    found.discovered = m.get("index_files_discovered") ?? null;
    found.accounted = m.get("index_files_accounted") ?? null;
  }
  return found;
}

function checkSupported(found: Found): void {
  const problems: string[] = [];
  if (found.version !== SUPPORTED.version) problems.push(`indexed_with_version ${found.version ?? "absent"}`);
  if (found.schema !== SUPPORTED.schema) problems.push(`schema version ${found.schema ?? "absent"}`);
  if (found.extraction !== SUPPORTED.extraction) problems.push(`extraction version ${found.extraction ?? "absent"}`);
  if (found.index_state !== "complete") problems.push(`index_state ${found.index_state ?? "absent"}`);
  if (problems.length > 0) {
    throw new UnsupportedIndexError(
      `unsupported CodeGraph index (${problems.join(", ")}): this adapter reads only CodeGraph ${SUPPORTED.version} ` +
        `indexes (schema ${SUPPORTED.schema}, extraction ${SUPPORTED.extraction}, index_state complete); ` +
        `re-index with @colbymchenry/codegraph@${SUPPORTED.version}`,
      found,
    );
  }
}

/** Kinds the technical ontology does not declare: the adapter refuses them instead of guessing a type. */
function checkKinds(db: DatabaseSync, found: Found): void {
  const unknown: string[] = [];
  const collect = (label: string, sql: string, known: ReadonlySet<string>) => {
    for (const row of db.prepare(sql).all() as { kind: string }[]) {
      if (!known.has(row.kind)) unknown.push(`${label} ${JSON.stringify(row.kind)}`);
    }
  };
  collect("node kind", "SELECT DISTINCT kind FROM cg.nodes WHERE kind <> 'file'", SYMBOL_KINDS);
  collect("edge kind", "SELECT DISTINCT kind FROM cg.edges", EDGE_KINDS);
  collect(
    "reference_kind",
    "SELECT DISTINCT reference_kind AS kind FROM cg.unresolved_refs WHERE status = 'failed'",
    REFERENCE_KINDS,
  );
  const orphanFiles = scalar<number>(
    db,
    "SELECT COUNT(*) FROM cg.nodes n WHERE n.kind = 'file' AND NOT EXISTS (SELECT 1 FROM cg.files f WHERE f.path = n.file_path)",
  );
  if (orphanFiles) unknown.push(`${orphanFiles} file nodes without a files row`);
  if (unknown.length > 0) {
    throw new UnsupportedIndexError(
      `the CodeGraph index holds what technical@1.0.0 does not declare: ${unknown.join(", ")}; the adapter never guesses a type`,
      found,
    );
  }
}

/** sha256 over "<path>:<content_hash>\n" of every kept file (a shadow under its .pc path), ordered by path (no .git). */
function snapshotOf(db: DatabaseSync): string {
  const hash = createHash("sha256");
  // Files dropped by SUBMIT_EXCLUDE_DIRS are not part of what is submitted: another exclusion is another snapshot.
  const sql = `SELECT ${originalPathSql("path")} AS path, content_hash FROM cg.files
    WHERE path NOT IN (SELECT path FROM dropped_files) ORDER BY 1`;
  for (const row of db.prepare(sql).iterate() as Iterable<{
    path: string;
    content_hash: string;
  }>) {
    hash.update(`${row.path}:${row.content_hash}\n`);
  }
  return hash.digest("hex");
}

// The symbols of a Pro*C shadow file are keyed under the .pc path (proc-bridge.ts).
const KEY_TABLE = `
CREATE TABLE k AS
SELECT id, kind,
  CASE WHEN kind = 'file' THEN 'file:' || file_path
       ELSE kind || ':' || file_path || '#' || qualified_name || CASE WHEN rn > 1 THEN '~' || (rn - 1) ELSE '' END
  END AS key,
  CASE WHEN kind <> 'file' AND rn > 1 THEN rn - 1 END AS ordinal
FROM (SELECT id, kind, file_path, qualified_name,
             ROW_NUMBER() OVER (PARTITION BY kind, file_path, qualified_name ORDER BY start_line, start_column, id) AS rn
      FROM (SELECT id, kind, ${originalPathSql("file_path")} AS file_path, qualified_name, start_line, start_column
            FROM cg.nodes));
CREATE UNIQUE INDEX k_id ON k(id);
`;

/*
 * Unresolved names, one row per reference_name. declared_in_repository: some symbol of the repository has the
 * name's tail as its short name. Import and export nodes are excluded: their name is the text of the reference
 * itself (an "#include <vector>" node is named "vector"), not a declaration, so counting them would class the
 * standard headers as unresolved_target instead of external_dependency (154 names on pilot).
 */
const NAME_TABLES = `
CREATE TABLE declared AS
SELECT DISTINCT CASE WHEN kind = 'file' THEN ${originalPathSql("name")} ELSE name END AS name
FROM cg.nodes WHERE kind NOT IN ('import', 'export');
CREATE UNIQUE INDEX declared_name ON declared(name);
CREATE TABLE names AS
SELECT g.reference_name, g.name_tail, g.kinds, g.languages, g.occurrences, g.referencing_symbols,
       EXISTS (SELECT 1 FROM declared d WHERE d.name = g.name_tail) AS declared_in_repository
FROM (SELECT reference_name, MIN(name_tail) AS name_tail, group_concat(DISTINCT reference_kind) AS kinds,
             group_concat(DISTINCT language) AS languages, COUNT(*) AS occurrences,
             COUNT(DISTINCT from_node_id) AS referencing_symbols
      FROM (SELECT reference_name, name_tail, COALESCE(rt.kind, reference_kind) AS reference_kind, language, from_node_id
            FROM cg.unresolved_refs LEFT JOIN retyped_refs rt ON rt.ref_id = id
            WHERE status = 'failed' AND from_node_id NOT IN (SELECT id FROM dropped_ids)
              AND id NOT IN (SELECT ref_id FROM settled_refs)
            UNION ALL
            SELECT reference_name, reference_name, kind, language, source FROM cut_edges)
      GROUP BY reference_name) AS g;
CREATE UNIQUE INDEX names_name ON names(reference_name);
`;

/**
 * A bare name matches any directory segment of the path (the file name itself is not a directory); an entry with a "/"
 * matches a path under that directory, relative to the codebase root.
 */
export function pathIsExcluded(path: string, dirs: readonly string[]): boolean {
  const segments = path.split("/");
  const directories = segments.slice(0, -1);
  // An entry with a slash is a path from the root, or a run of directories anywhere in the path (src/test matches
  // applications/order/src/test/...): a monorepo has its test directories under every module.
  return dirs.some((d) =>
    d.includes("/") ? path.startsWith(`${d}/`) || `/${path}`.includes(`/${d}/`) : directories.includes(d),
  );
}

/**
 * SUBMIT_EXCLUDE_DIRS: the dropped files (raw and reported path) and the ids of their nodes, then what a kept symbol
 * points at in them (excluded_edges, one row per source, kind and dropped file) and the dropped files as reference names.
 */
function buildExcluded(db: DatabaseSync, dirs: readonly string[]): ExcludedCounts {
  db.exec(`CREATE TABLE dropped_files (path TEXT PRIMARY KEY, orig TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE dropped_ids (id TEXT PRIMARY KEY, file_path TEXT NOT NULL) WITHOUT ROWID;`);
  if (dirs.length > 0) {
    const insert = db.prepare("INSERT INTO dropped_files VALUES (?, ?)");
    const files = db.prepare(`SELECT path, ${originalPathSql("path")} AS orig FROM cg.files`).all() as {
      path: string;
      orig: string;
    }[];
    for (const f of files) if (pathIsExcluded(f.orig, dirs)) insert.run(f.path, f.orig);
    db.exec(
      "INSERT INTO dropped_ids SELECT n.id, n.file_path FROM cg.nodes n WHERE n.file_path IN (SELECT path FROM dropped_files)",
    );
  }
  db.exec(`
CREATE TABLE excluded_edges AS
SELECT ks.key AS source_key, e.kind AS kind, d.orig AS dropped_path, COUNT(*) AS occurrences, MIN(e.line) AS first_line,
       group_concat(CASE WHEN e.col IS NULL THEN CAST(e.line AS TEXT) ELSE e.line || ':' || e.col END, ','
                    ORDER BY e.line, e.col) AS sites_all
FROM cg.edges e
JOIN k ks ON ks.id = e.source
JOIN dropped_ids di ON di.id = e.target
JOIN dropped_files d ON d.path = di.file_path
WHERE e.source NOT IN (SELECT id FROM dropped_ids)
GROUP BY ks.key, e.kind, d.orig;
CREATE TABLE excluded_names AS
SELECT dropped_path AS reference_name, group_concat(DISTINCT kind) AS kinds, SUM(occurrences) AS occurrences,
       COUNT(DISTINCT source_key) AS referencing_symbols
FROM excluded_edges GROUP BY dropped_path;`);
  const count = (sql: string) => scalar<number>(db, sql) ?? 0;
  return {
    dirs: [...dirs],
    files: count("SELECT COUNT(*) FROM dropped_files"),
    symbols: count("SELECT COUNT(*) FROM dropped_ids di JOIN k ON k.id = di.id WHERE k.kind <> 'file'"),
    edges: count(
      "SELECT COUNT(*) FROM cg.edges WHERE source IN (SELECT id FROM dropped_ids) OR target IN (SELECT id FROM dropped_ids)",
    ),
    edges_to_dropped: count(
      "SELECT COUNT(*) FROM cg.edges WHERE target IN (SELECT id FROM dropped_ids) AND source NOT IN (SELECT id FROM dropped_ids)",
    ),
    unresolved: count(
      "SELECT COUNT(*) FROM cg.unresolved_refs WHERE status = 'failed' AND from_node_id IN (SELECT id FROM dropped_ids)",
    ),
  };
}

/**
 * APPLICATION_PATHS: the part of every file of the index (file_part), the pairs of parts that do not depend on each
 * other (cut_pairs), and the edges between such parts (cut_edges), which items() submits as the unresolved references
 * a build of the source's part alone would have had, named after the target's short name. Empty tables without a map.
 */
function buildParts(db: DatabaseSync, map: ApplicationPaths): PartCounts {
  db.exec(`CREATE TABLE file_part (path TEXT PRIMARY KEY, part INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE cut_pairs (src INTEGER NOT NULL, dst INTEGER NOT NULL, PRIMARY KEY (src, dst)) WITHOUT ROWID;`);
  if (map.parts.length > 0) {
    // One transaction: row by row, the 3,000 inserts of Train Ticket took 0.6 s.
    db.exec("BEGIN");
    const index = new Map(map.parts.map((p, i) => [p, i]));
    const insertFile = db.prepare("INSERT INTO file_part VALUES (?, ?)");
    const files = db.prepare(`SELECT path, ${originalPathSql("path")} AS orig FROM cg.files`).all() as {
      path: string;
      orig: string;
    }[];
    for (const f of files) {
      const part = partOf(f.orig, map);
      if (part !== undefined) insertFile.run(f.path, index.get(part) as number);
    }
    const insertPair = db.prepare("INSERT INTO cut_pairs VALUES (?, ?)");
    map.parts.forEach((source, i) => {
      map.parts.forEach((target, j) => {
        if (!partDependsOn(source, target)) insertPair.run(i, j);
      });
    });
    db.exec("COMMIT");
  }
  db.exec(`
CREATE TABLE cut_edges AS
SELECT e.id AS edge_id, e.source, e.kind, e.line, e.col, kt.key AS target_key, ns.language,
       CASE WHEN nt.kind = 'file' THEN ${originalPathSql("nt.name")} ELSE nt.name END AS reference_name,
       NULL AS why
FROM cg.edges e
CROSS JOIN cg.nodes ns ON ns.id = e.source
CROSS JOIN file_part fs ON fs.path = ns.file_path
CROSS JOIN cg.nodes nt ON nt.id = e.target
CROSS JOIN file_part ft ON ft.path = nt.file_path
CROSS JOIN cut_pairs c ON c.src = fs.part AND c.dst = ft.part
CROSS JOIN k kt ON kt.id = e.target
WHERE (SELECT COUNT(*) FROM cut_pairs) > 0 -- without a map, no scan of the edges
  AND e.source NOT IN (SELECT id FROM dropped_ids) AND e.target NOT IN (SELECT id FROM dropped_ids)
  AND e.source IN (SELECT id FROM k);
CREATE UNIQUE INDEX cut_edges_id ON cut_edges(edge_id);`);
  const count = (sql: string) => scalar<number>(db, sql) ?? 0;
  return {
    parts: map.parts.length,
    files_in_parts: count("SELECT COUNT(*) FROM file_part"),
    cut_edges: count("SELECT COUNT(*) FROM cut_edges"),
  };
}

function buildKeyTable(db: DatabaseSync): void {
  db.exec(KEY_TABLE);
  try {
    db.exec("CREATE UNIQUE INDEX k_key ON k(key)");
  } catch (e) {
    const dups = db
      .prepare("SELECT key, COUNT(*) AS count FROM k GROUP BY key HAVING COUNT(*) > 1 ORDER BY key LIMIT 10")
      .all() as { key: string; count: number }[];
    if (dups.length > 0) throw new KeyCollisionError(dups);
    throw e;
  }
}

/**
 * Creates the scratch database, attaches the index read-only, checks SUPPORTED, builds the key tables of section 8.3.
 * excludeDirs (SUBMIT_EXCLUDE_DIRS, already parsed) only affects what items() submits; the index itself is read whole.
 * sourceDir is the copy CodeGraph indexed: with it, the C and C++ calls to another program are corrected (programs.ts).
 */
export function openIndex(
  dbPath: string,
  scratchPath: string,
  excludeDirs: readonly string[] = [],
  applicationPaths: ApplicationPaths = { parts: [] },
  sourceDir: string | null = null,
): CodegraphIndex {
  const absolute = resolve(dbPath);
  if (!existsSync(absolute)) {
    throw new Error(`no CodeGraph index at ${absolute}: run the index command first`);
  }
  removeDatabase(scratchPath);
  const db = new DatabaseSync(scratchPath);
  try {
    // The scratch database is rebuilt on every run, so it needs no journal. A 16 MiB cache (DESIGN.md 8.2 says 64)
    // also bounds each GROUP BY sorter, which spills to temp files: on the full pilot index the adapter peaks
    // about 110 MB lower for the same speed.
    db.exec(
      "PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA temp_store = FILE; PRAGMA cache_size = -16384;",
    );
    db.prepare("ATTACH DATABASE ? AS cg").run(`${pathToFileURL(absolute).href}?mode=ro`);
    const found = readFound(db);
    checkSupported(found);
    checkKinds(db, found);
    buildKeyTable(db);
    const excluded = buildExcluded(db, excludeDirs);
    const partCounts = buildParts(db, applicationPaths);
    const programCounts = buildPrograms(db, sourceDir);
    db.exec(FOREIGN_CUT_SQL);
    db.exec(NAME_TABLES);

    const discovered = Number(found.discovered ?? Number.NaN);
    const accounted = Number(found.accounted ?? Number.NaN);
    const snapshot = snapshotOf(db);
    const completedAt =
      scalar<number>(db, "SELECT updated_at FROM cg.project_metadata WHERE key = 'index_state'") ?? Date.now();
    const meta: IndexMeta = {
      version: found.version as string,
      schema: found.schema as number,
      extraction: found.extraction as string,
      index_state: found.index_state as string,
      files_discovered: discovered,
      files_accounted: accounted,
      snapshot,
      coverage: Number.isFinite(discovered) && discovered === accounted ? "complete" : "partial",
      counts: {
        files: scalar<number>(db, "SELECT COUNT(*) FROM cg.files") ?? 0,
        nodes: scalar<number>(db, "SELECT COUNT(*) FROM cg.nodes") ?? 0,
        edges: scalar<number>(db, "SELECT COUNT(*) FROM cg.edges") ?? 0,
        unresolved: scalar<number>(db, "SELECT COUNT(*) FROM cg.unresolved_refs WHERE status = 'failed'") ?? 0,
      },
      proc_files: scalar<number>(db, `SELECT COUNT(*) FROM cg.files WHERE ${isShadowSql("path")}`) ?? 0,
    };
    const dangling = {
      edges:
        scalar<number>(
          db,
          "SELECT COUNT(*) FROM cg.edges e WHERE NOT EXISTS (SELECT 1 FROM k WHERE k.id = e.source) OR NOT EXISTS (SELECT 1 FROM k WHERE k.id = e.target)",
        ) ?? 0,
      unresolved:
        scalar<number>(
          db,
          "SELECT COUNT(*) FROM cg.unresolved_refs u WHERE u.status = 'failed' AND NOT EXISTS (SELECT 1 FROM k WHERE k.id = u.from_node_id)",
        ) ?? 0,
    };
    const runId = `${snapshot.slice(0, 16)}-${new Date(completedAt).toISOString().replace(/[-:]|\.\d+/g, "")}`;
    return new OpenIndex(db, meta, runId, dangling, excluded, partCounts, programCounts);
  } catch (e) {
    db.close();
    throw e;
  }
}
