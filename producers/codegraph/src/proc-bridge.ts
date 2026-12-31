// Pro*C bridge (docs/PROC-BRIEF.md): CodeGraph 1.6.2 does not read .pc files, so the index command writes next to
// every X.pc of the work copy a shadow X.pc.kanopai.cxx that CodeGraph parses as C++, with the same line count and
// every embedded statement blanked in place. The reading side (index-db.ts) maps the shadow paths back to X.pc.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Bumped whenever the shadow text of a given .pc changes, so a new bridge always re-indexes. */
export const PROC_BRIDGE_VERSION = "1";

/**
 * Suffix of a shadow file. Not ".cpp": pilot's .gitignore ignores "*PC[a-zA-Z0-9]*.cpp" (the C++ files the
 * proc precompiler generates) and CodeGraph honours it, so a PCx.pc.cpp would never be indexed. CodeGraph maps
 * ".cxx" to C++; the .pc sources are Pro*C++ (references, Class::member calls), so C++ is the right grammar.
 */
export const SHADOW_SUFFIX = ".kanopai.cxx";

const PC_EXTENSION = ".pc";

export function shadowPathOf(pcPath: string): string {
  return `${pcPath}${SHADOW_SUFFIX}`;
}

/** The .pc path a shadow path stands for, or null when the path is not a shadow. */
export function originalPathOf(path: string): string | null {
  if (!path.endsWith(SHADOW_SUFFIX)) return null;
  const original = path.slice(0, -SHADOW_SUFFIX.length);
  return original.endsWith(PC_EXTENSION) ? original : null;
}

const SHADOW_TAIL = `${PC_EXTENSION}${SHADOW_SUFFIX}`;

/** SQL: true when the path in column is a shadow path (same rule as originalPathOf). */
export function isShadowSql(column: string): string {
  return `(substr(${column}, -${SHADOW_TAIL.length}) = '${SHADOW_TAIL}')`;
}

/**
 * SQL: the path in column with a shadow path mapped back to its .pc (same rule as originalPathOf). The adapter reads
 * the files and nodes rows through it (paths, and the names of file nodes) and joins on the raw columns, so the
 * indexes of the CodeGraph database still serve the joins. Edges carry no path in schema 11: they follow their nodes.
 */
export function originalPathSql(column: string): string {
  return `(CASE WHEN ${isShadowSql(column)} THEN substr(${column}, 1, length(${column}) - ${SHADOW_SUFFIX.length}) ELSE ${column} END)`;
}

/** A blanked statement: lines are 1-based and inclusive, in the .pc and in its shadow alike. */
export interface NeutralisedStatement {
  start_line: number;
  end_line: number;
  /** "EXEC SQL SELECT", "EXEC SQL EXECUTE BEGIN", "EXEC ORACLE OPTION", ... (upper case). */
  head: string;
  /** False when the end of the file came before the terminating ";". */
  terminated: boolean;
}

export interface ShadowResult {
  /** The shadow text, in the same one-byte encoding as the input (the bridge reads and writes latin1). */
  text: string;
  statements: NeutralisedStatement[];
  /** VARCHAR or varchar host variable declarations, typed by the prelude. */
  varchar: number;
  /** 1-based line where the VARCHAR prelude was put, or null when the file declares none. */
  prelude_line: number | null;
}

const EXEC_TARGET = /^\s+(SQL|ORACLE|TOOLS|IAF)\b/i;
const WORD_START = /[A-Za-z_]/;
const WORD = /[A-Za-z0-9_$]/;

function wordAt(s: string, i: number): string {
  let j = i;
  while (j < s.length && WORD.test(s.charAt(j))) j++;
  return s.slice(i, j);
}

/** Index of the next "\n" at or after i, or s.length. */
function endOfLine(s: string, i: number): number {
  const j = s.indexOf("\n", i);
  return j === -1 ? s.length : j;
}

/** The words after "EXEC <target>", up to three, upper case, for the head of a statement. */
function headWords(s: string, from: number): string[] {
  const words: string[] = [];
  let i = from;
  while (words.length < 3) {
    while (i < s.length && /\s/.test(s.charAt(i))) i++;
    if (i >= s.length || !WORD_START.test(s.charAt(i))) break;
    const w = wordAt(s, i);
    words.push(w.toUpperCase());
    i += w.length;
  }
  return words;
}

/**
 * End (exclusive) of the embedded statement whose text after "EXEC <target>" starts at from: the ";" that is outside
 * SQL string literals, quoted identifiers and comments, after END-EXEC for a PL/SQL block. -1 when the file ends first.
 */
function statementEnd(s: string, from: number, plsql: boolean): number {
  let i = from;
  let pastBlock = !plsql;
  while (i < s.length) {
    const c = s.charAt(i);
    const next = s.charAt(i + 1);
    if (c === "'" || c === '"') {
      // A quote closes on its line, as in producers/data-access: a stray apostrophe must not swallow the file.
      const close = s.indexOf(c, i + 1);
      const eol = endOfLine(s, i + 1);
      i = close === -1 || close > eol ? eol : close + 1;
    } else if (c === "/" && next === "*") {
      const close = s.indexOf("*/", i + 2);
      if (close === -1) return -1;
      i = close + 2;
    } else if ((c === "-" && next === "-") || (c === "/" && next === "/")) {
      i = endOfLine(s, i);
    } else if (
      !pastBlock &&
      (c === "E" || c === "e") &&
      !WORD.test(s.charAt(i - 1)) &&
      s.slice(i, i + 8).toUpperCase() === "END-EXEC"
    ) {
      pastBlock = true;
      i += 8;
    } else if (c === ";" && pastBlock) {
      return i + 1;
    } else {
      i++;
    }
  }
  return -1;
}

/** Blanks s[start, end) in out, keeping line breaks; puts ";" at start when the statement sits in a block. */
function blank(out: string[], start: number, end: number, statementMark: boolean): void {
  for (let i = start; i < end; i++) {
    const c = out[i] as string;
    if (c !== "\n" && c !== "\r") out[i] = " ";
  }
  if (statementMark) out[start] = ";";
}

function lineOf(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((lineStarts[mid] as number) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/**
 * The shadow of one .pc text (decoded as latin1, so one character per byte). Deterministic and line-preserving:
 * - every "EXEC SQL|ORACLE|TOOLS|IAF ... ;" outside C comments, strings and preprocessor lines is blanked character
 *   by character (line breaks kept); inside braces its first character becomes ";", an empty statement, so
 *   "if (x) EXEC SQL COMMIT; else ..." still parses; at file scope it becomes blank space;
 * - a PL/SQL block "EXEC SQL EXECUTE BEGIN|DECLARE ... END-EXEC;" ends at the ";" after END-EXEC;
 * - when the file declares VARCHAR host variables, the prelude typedef is put at the start of the first line that
 *   starts at file scope outside comments and preprocessor directives (line 1 unless line 1 is a directive), on
 *   that same line, so no line is added;
 * - everything else, sqlca, oraca and sqlstm uses included (valid C++ over the structs <sqlca.h> declares), is kept.
 */
export function shadowSource(source: string): ShadowResult {
  const s = source;
  const out = s.split("");
  const statements: { start: number; end: number; head: string; terminated: boolean }[] = [];
  const lineStarts = [0];
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) lineStarts.push(i + 1);

  let depth = 0;
  let atLineStart = true;
  let preludeAt: number | null = null;
  const varcharSpellings = new Set<string>();
  let varchar = 0;
  let i = 0;
  while (i < s.length) {
    const c = s.charAt(i);
    if (c === "\n") {
      atLineStart = true;
      i++;
      continue;
    }
    if (atLineStart) {
      if (c === " " || c === "\t" || c === "\r" || c === "\f" || c === "\v") {
        i++;
        continue;
      }
      atLineStart = false;
      if (c === "#") {
        // A preprocessor directive runs to the end of the line, and further when the line ends with a backslash.
        let j = endOfLine(s, i);
        while (j < s.length && (s.charAt(j - 1) === "\\" || (s.charAt(j - 1) === "\r" && s.charAt(j - 2) === "\\")))
          j = endOfLine(s, j + 1);
        i = j;
        continue;
      }
      if (preludeAt === null && depth === 0) preludeAt = lineStarts[lineOf(lineStarts, i) - 1] as number;
    }
    const next = s.charAt(i + 1);
    if (c === "/" && next === "/") {
      i = endOfLine(s, i);
    } else if (c === "/" && next === "*") {
      const close = s.indexOf("*/", i + 2);
      i = close === -1 ? s.length : close + 2;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < s.length && s.charAt(j) !== c && s.charAt(j) !== "\n") j += s.charAt(j) === "\\" ? 2 : 1;
      // An unterminated literal stops before the line break, which the loop must still see as a line start.
      i = s.charAt(j) === c ? j + 1 : j;
    } else if (c === "{") {
      depth++;
      i++;
    } else if (c === "}") {
      depth = Math.max(0, depth - 1);
      i++;
    } else if (WORD_START.test(c)) {
      const word = wordAt(s, i);
      const target = word.toUpperCase() === "EXEC" ? EXEC_TARGET.exec(s.slice(i + 4, i + 16)) : null;
      if (target) {
        const afterTarget = i + 4 + target[0].length;
        const words = headWords(s, afterTarget);
        const plsql =
          (target[1] as string).toUpperCase() === "SQL" &&
          words[0] === "EXECUTE" &&
          (words[1] === "BEGIN" || words[1] === "DECLARE");
        const end = statementEnd(s, afterTarget, plsql);
        const stop = end === -1 ? s.length : end;
        const head = ["EXEC", (target[1] as string).toUpperCase(), ...words.slice(0, plsql ? 2 : 1)].join(" ");
        statements.push({ start: i, end: stop, head, terminated: end !== -1 });
        blank(out, i, stop, depth > 0);
        i = stop;
        continue;
      }
      if (word === "VARCHAR" || word === "varchar") {
        varchar++;
        varcharSpellings.add(word);
      }
      i += word.length;
    } else {
      i++;
    }
  }

  let prelude = "";
  if (varchar > 0) {
    const names = [...varcharSpellings].sort();
    prelude = `typedef struct { unsigned short len; unsigned char arr[1]; } ${names[0]}; `;
    if (names.length > 1) prelude += `typedef ${names[0]} ${names[1]}; `;
  }
  const at = varchar > 0 ? (preludeAt ?? 0) : 0;
  const text = varchar > 0 ? out.slice(0, at).join("") + prelude + out.slice(at).join("") : out.join("");
  return {
    text,
    statements: statements.map((st) => ({
      start_line: lineOf(lineStarts, st.start),
      end_line: lineOf(lineStarts, Math.max(st.start, st.end - 1)),
      head: st.head,
      terminated: st.terminated,
    })),
    varchar,
    prelude_line: varchar > 0 ? lineOf(lineStarts, at) : null,
  };
}

/** What the bridge did to one .pc, as the manifest records it. */
export interface ShadowFacts {
  /** CodeGraph's files.content_hash of the shadow: sha256 of the file decoded as UTF-8. */
  content_hash: string;
  statements: number;
  plsql_blocks: number;
  unterminated: number;
  varchar: number;
}

/** WORKDIR/<app>.proc-bridge.json: the bridge run that produced the shadow files of the copy. */
export interface ProcBridgeManifest {
  version: string;
  files: Record<string, ShadowFacts>;
}

export interface ShadowRun {
  /** .pc files of the copy. */
  files: number;
  statements: number;
  /** Shadow files created, rewritten or removed: changes of the copy CodeGraph must see. */
  changes: number;
  manifest: ProcBridgeManifest | null;
}

/** Files of dir, relative with "/" separators, skipping the directories rsync excludes from the copy. */
function walk(dir: string, out: string[] = [], base = dir): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === ".codegraph" || e.name === ".git") continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, out, base);
    else if (e.isFile()) out.push(relative(base, full).split(sep).join("/"));
  }
  return out;
}

/** CodeGraph's files.content_hash: sha256 of the file decoded as UTF-8. */
export function utf8Hash(bytes: Buffer): string {
  return createHash("sha256").update(bytes.toString("utf8")).digest("hex");
}

/**
 * Brings the shadow files of the copy at dir in line with its .pc files: writes the shadow of each .pc whose shadow
 * is missing or differs, removes shadows whose .pc is gone, or every shadow when the bridge is disabled. Never
 * touches a .pc. Writes or removes the manifest at manifestPath accordingly.
 */
export function writeShadows(dir: string, manifestPath: string, enabled: boolean): ShadowRun {
  const all = walk(dir);
  const pcs = enabled ? all.filter((p) => p.endsWith(PC_EXTENSION)).sort() : [];
  const wanted = new Set(pcs.map(shadowPathOf));
  let changes = 0;
  for (const p of all) {
    if (originalPathOf(p) !== null && !wanted.has(p)) {
      rmSync(join(dir, p), { force: true });
      changes++;
    }
  }
  if (!enabled) {
    rmSync(manifestPath, { force: true });
    return { files: 0, statements: 0, changes, manifest: null };
  }
  const manifest: ProcBridgeManifest = { version: PROC_BRIDGE_VERSION, files: {} };
  let statements = 0;
  for (const pc of pcs) {
    const shadow = shadowSource(readFileSync(join(dir, pc), "latin1"));
    const bytes = Buffer.from(shadow.text, "latin1");
    const target = join(dir, shadowPathOf(pc));
    if (!existsSync(target) || !readFileSync(target).equals(bytes)) {
      writeFileSync(target, bytes);
      changes++;
    }
    statements += shadow.statements.length;
    manifest.files[pc] = {
      content_hash: utf8Hash(bytes),
      statements: shadow.statements.length,
      plsql_blocks: shadow.statements.filter((st) => st.head.startsWith("EXEC SQL EXECUTE ")).length,
      unterminated: shadow.statements.filter((st) => !st.terminated).length,
      varchar: shadow.varchar,
    };
  }
  const tmp = `${manifestPath}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(manifest)}\n`);
  renameSync(tmp, manifestPath);
  return { files: pcs.length, statements, changes, manifest };
}

/** The manifest of the last bridge run, or null when there is none or it cannot be read. */
export function readProcManifest(manifestPath: string): ProcBridgeManifest | null {
  try {
    const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as Partial<ProcBridgeManifest>;
    if (typeof raw.version !== "string" || typeof raw.files !== "object" || raw.files === null) return null;
    return raw as ProcBridgeManifest;
  } catch {
    return null;
  }
}
