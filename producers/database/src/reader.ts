// Pass 1: reads the DDL root one file at a time (sorted by path), splits each file into statements and SQL*Plus
// commands, parses them and writes the facts to the store. A file the parser does not fully understand keeps what
// was read and gets a parse_failure gap; a file that is not SQL is an unsupported_format gap.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative, sep } from "node:path";
import { readCommand, readStatement } from "./ddl.ts";
import { splitScript, splitTsql } from "./split.ts";
import type { Store } from "./store.ts";
import { decode, sha256 } from "./text.ts";
import { readTsqlStatement } from "./tsql.ts";

/** Extensions read as SQL*Plus scripts; anything else is recorded as unsupported_format. */
export const SQL_EXTENSIONS: ReadonlySet<string> = new Set([
  ".sql",
  ".tab",
  ".trg",
  ".pks",
  ".pkb",
  ".prc",
  ".fnc",
  ".vw",
  ".seq",
  ".syn",
  ".typ",
  ".idx",
]);

const MAX_ISSUES_IN_DETAIL = 5;

export interface ReadOptions {
  /** Repository root: file keys are relative to it. */
  codebase: string;
  /** DDL root relative to the repository root (pilot: Bases/Dev). */
  schemaDir: string;
  /** Schema owner, upper case. */
  owner: string;
  /** "tsql" reads the files in delivery order, split at go lines; default "oracle". */
  dialect?: "oracle" | "tsql";
  /** Regular expression on the path relative to schemaDir: only the files that match are read. */
  pattern?: string | null;
  /** Ordered patterns on the same path: the files of the first are read first, then those of the second, and so on. */
  patterns?: readonly string[];
}

export interface ReadStats {
  dialect: "oracle" | "tsql";
  files: number;
  sqlFiles: number;
  /** true: SCHEMA_PATTERN or SCHEMA_PATTERNS chose the files; those it left out are not in `files`. */
  chosen: boolean;
  statements: number;
  unparsed: number;
  skipped: number;
  /** INSERT statements of T-SQL deliveries: skipped, and counted apart (they are included in `skipped`). */
  inserts: number;
  /**
   * T-SQL: statements recognized and not read for structure, by kind (grant, revoke, setuser, print, raiserror, set,
   * use, cursor, ...), plus the kinds whose effect is applied anyway (truncate, if_exists_drop).
   */
  kinds: Record<string, number>;
  sqlplus: number;
  failedFiles: number;
  unsupportedFiles: number;
  /** sha256 over "path:sha256" of every file, in path order: the content snapshot of the run. */
  snapshot: string;
}

function toPosix(p: string): string {
  return sep === "/" ? p : p.split(sep).join("/");
}

/** Every file under dir, as absolute paths sorted by their path relative to the root (code-unit order). */
export function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out.push(p);
    }
  };
  walk(dir);
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Compares two paths segment by segment, digit runs by value: 2014-2 comes before 2014-10 (release directories). */
export function deliveryOrder(a: string, b: string): number {
  const pa = a.split("/");
  const pb = b.split("/");
  for (let k = 0; k < Math.min(pa.length, pb.length); k++) {
    const x = pa[k] as string;
    const y = pb[k] as string;
    if (x === y) continue;
    const ta = x.match(/\d+|\D+/g) ?? [];
    const tb = y.match(/\d+|\D+/g) ?? [];
    for (let i = 0; i < Math.min(ta.length, tb.length); i++) {
      const u = ta[i] as string;
      const v = tb[i] as string;
      if (u === v) continue;
      if (/^\d/.test(u) && /^\d/.test(v)) {
        const d = Number(u) - Number(v);
        if (d !== 0) return d;
      }
      return u < v ? -1 : 1;
    }
    if (ta.length !== tb.length) return ta.length - tb.length;
    return x < y ? -1 : 1;
  }
  return pa.length - pb.length;
}

/** The DBMS a pilot file header names ("Nom de SGBD : ORACLE Version 7.x"), as written. */
export function headerDbms(text: string): string | null {
  const head = text.slice(0, 2000);
  const m = /Nom de SGBD\s*:\s*([^\r\n]*?)\s*$/im.exec(head);
  return m?.[1] ? m[1] : null;
}

export function readSchema(o: ReadOptions, store: Store, log: (m: string) => void = () => {}): ReadStats {
  const root = join(o.codebase, o.schemaDir);
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`SCHEMA_DIR ${root} is not a directory`);
  }
  const tsql = o.dialect === "tsql";
  const sources = o.patterns !== undefined && o.patterns.length > 0 ? o.patterns : o.pattern ? [o.pattern] : [];
  const patterns = sources.map((p) => new RegExp(p));
  const order = tsql
    ? (a: string, b: string) => deliveryOrder(toPosix(relative(root, a)), toPosix(relative(root, b)))
    : null;
  const all = listFiles(root);
  let files = all;
  if (patterns.length > 0) {
    // The files of the first pattern come first, each in the dialect's order, then those of the next pattern that no
    // earlier one took; a file no pattern matches is not read.
    files = [];
    const taken = new Set<string>();
    for (const re of patterns) {
      const part = all.filter((abs) => !taken.has(abs) && re.test(toPosix(relative(root, abs))));
      if (order !== null) part.sort(order);
      for (const abs of part) taken.add(abs);
      files.push(...part);
    }
  } else if (order !== null) files = [...all].sort(order);
  const stats: ReadStats = {
    dialect: tsql ? "tsql" : "oracle",
    files: files.length,
    sqlFiles: 0,
    chosen: patterns.length > 0,
    statements: 0,
    unparsed: 0,
    skipped: 0,
    inserts: 0,
    kinds: {},
    sqlplus: 0,
    failedFiles: 0,
    unsupportedFiles: 0,
    snapshot: "",
  };
  const snapshot: string[] = [];
  const started = Date.now();
  store.begin();
  if (files.length > 0 && !files.some((abs) => SQL_EXTENSIONS.has(extname(abs).toLowerCase()))) {
    // A folder with no DDL at all (a code base that declares its tables elsewhere): one gap for the folder, with the
    // count by extension, instead of one per file.
    const byExt = new Map<string, number>();
    for (const abs of files) {
      const ext = extname(abs).toLowerCase() || "(none)";
      byExt.set(ext, (byExt.get(ext) ?? 0) + 1);
      snapshot.push(`${toPosix(relative(o.codebase, abs))}:${sha256(readFileSync(abs))}`);
    }
    const counts = [...byExt].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([e, n]) => `${e} ${n}`);
    stats.unsupportedFiles = files.length;
    store.writeFile(
      {
        path: `${toPosix(relative(o.codebase, root)) || "."}/`,
        folder: null,
        encoding: null,
        content_hash: null,
        size: null,
        statements: null,
        unparsed: null,
        skipped: null,
        sqlplus: null,
        header_dbms: null,
        gap_reason: "unsupported_format",
        gap_detail: `no SQL*Plus script in this folder: ${files.length} files not read (${counts.join(", ")}); read extensions: ${[...SQL_EXTENSIONS].join(", ")}`,
      },
      0,
    );
    store.commit();
    stats.snapshot = sha256(snapshot.join("\n"));
    return stats;
  }
  files.forEach((abs, ord) => {
    const path = toPosix(relative(o.codebase, abs));
    const folder = toPosix(relative(root, abs)).split("/")[0] ?? "";
    const bytes = readFileSync(abs);
    const hash = sha256(bytes);
    snapshot.push(`${path}:${hash}`);
    const ext = extname(abs).toLowerCase();
    const base = basename(abs, extname(abs));
    const row = {
      path,
      folder: folder.includes(".") ? null : folder,
      encoding: null as string | null,
      content_hash: hash,
      size: bytes.length,
      statements: null as number | null,
      unparsed: null as number | null,
      skipped: null as number | null,
      sqlplus: null as number | null,
      header_dbms: null as string | null,
      gap_reason: null as string | null,
      gap_detail: null as string | null,
    };
    if (!SQL_EXTENSIONS.has(ext)) {
      stats.unsupportedFiles++;
      row.gap_reason = "unsupported_format";
      row.gap_detail = `not read: extension "${ext || "(none)"}" is not a SQL*Plus script (${[...SQL_EXTENSIONS].join(", ")})`;
      store.writeFile(row, ord);
      return;
    }
    stats.sqlFiles++;
    const { text, encoding } = decode(bytes);
    row.encoding = encoding;
    row.header_dbms = headerDbms(text);
    store.startFile({ path, ord, folder, baseName: base });
    const ctx = { path, text, owner: o.owner, sink: store };
    let statements = 0;
    let unparsed = 0;
    let skipped = 0;
    let sqlplus = 0;
    const issues: string[] = [];
    try {
      for (const u of tsql ? splitTsql(text) : splitScript(text)) {
        if (u.kind === "sqlplus") {
          sqlplus++;
          readCommand(u, ctx);
          continue;
        }
        statements++;
        const r = tsql ? readTsqlStatement(u, ctx) : readStatement(u, ctx);
        if (r.insert) stats.inserts++;
        if (r.kind !== undefined) stats.kinds[r.kind] = (stats.kinds[r.kind] ?? 0) + 1;
        if (r.status === "skipped") skipped++;
        else if (r.status === "unparsed") {
          unparsed++;
          if (issues.length < MAX_ISSUES_IN_DETAIL) issues.push(`line ${u.line}: ${r.issue ?? "not understood"}`);
        }
      }
    } catch (e) {
      // The splitter and parsers do not throw by design; a failure here makes the whole file a parse failure.
      unparsed++;
      issues.push(`file not read to its end: ${e instanceof Error ? e.message : String(e)}`);
    }
    row.statements = statements;
    row.unparsed = unparsed;
    row.skipped = skipped;
    row.sqlplus = sqlplus;
    if (unparsed > 0) {
      stats.failedFiles++;
      row.gap_reason = "parse_failure";
      row.gap_detail = `${unparsed} of ${statements} statements not understood; ${issues.join("; ")}`.slice(0, 2000);
    }
    stats.statements += statements;
    stats.unparsed += unparsed;
    stats.skipped += skipped;
    stats.sqlplus += sqlplus;
    store.endFile(row);
    if ((ord + 1) % 250 === 0) {
      store.commit();
      store.begin();
      log(`read ${ord + 1}/${files.length} files (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    }
  });
  store.commit();
  stats.snapshot = sha256(snapshot.join("\n"));
  return stats;
}
