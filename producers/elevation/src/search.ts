// The bounded text search of the elevation: only inside the line ranges of the methods and functions the traversal
// reached (never the whole repository), comments removed, for a column or relation name the data_access graph has no
// link for from that code. Pilot sources are ISO-8859-1; a byte read as latin1 never fails.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Reached } from "./reach.ts";

/** Blanks comments (C, C++, Java, Pro*C), keeping string literals, which is where embedded SQL lives. */
export function codeLines(text: string): string[] {
  const out: string[] = [];
  let block = false;
  for (const raw of text.split(/\r?\n/)) {
    let line = "";
    let quote: string | null = null;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i] as string;
      const nx = raw[i + 1];
      if (block) {
        if (ch === "*" && nx === "/") {
          block = false;
          i++;
        }
        line += " ";
        continue;
      }
      if (quote !== null) {
        line += ch;
        if (ch === "\\") {
          line += nx ?? "";
          i++;
        } else if (ch === quote) quote = null;
        continue;
      }
      if (ch === "/" && nx === "/") break;
      if (ch === "/" && nx === "*") {
        block = true;
        i++;
        line += " ";
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      line += ch;
    }
    out.push(line);
  }
  return out;
}

export class SourceFiles {
  private readonly root: string;
  private readonly cache = new Map<string, string[] | null>();
  files = 0;
  bytes = 0;
  lines = 0;
  missing: string[] = [];

  constructor(root: string) {
    this.root = root;
  }

  /**
   * Code lines of a file (index 0 is line 1), or null when the file is not on disk. A probe (a header that may not
   * exist next to a caller) is not counted as missing.
   */
  code(path: string, probe = false): string[] | null {
    if (this.cache.has(path)) return this.cache.get(path) ?? null;
    let lines: string[] | null = null;
    try {
      const bytes = readFileSync(join(this.root, path));
      lines = codeLines(bytes.toString("latin1"));
      this.files++;
      this.bytes += bytes.length;
    } catch {
      if (!probe) this.missing.push(path);
    }
    this.cache.set(path, lines);
    return lines;
  }
}

/** Finds a name in one line of code and returns the text matched, or null. */
export type Matcher = (line: string) => string | null;

/** What the database graph names, to read a qualified name in code: relations, columns, view columns' origins. */
export interface Schema {
  /** Table, view, materialized view and synonym names, upper case. */
  relations: ReadonlySet<string>;
  /** "TABLE.COLUMN", upper case. */
  columns: ReadonlySet<string>;
  /** "VIEW.COLUMN" -> the "TABLE.COLUMN" it is derived from (derived_column of the database graph). */
  derived: ReadonlyMap<string, readonly string[]>;
}

const IDENTIFIER = /[A-Za-z_][A-Za-z0-9_]*/g;
const fold = (s: string) => s.toLowerCase().replace(/_/g, "");

/**
 * Prefixes pilot code puts before a column name it mirrors, once underscores are dropped and case folded: the
 * accessors (GetBranchFlagTRGT2, SetPaytMont), the members (m_cBranchFlagTRGT2, m_nPaytMont), the length constants
 * (LGMAX_PAYT_MONT, DCMAX_PAYT_MONT). Local variables and other prefixes are not accepted.
 */
const COLUMN_PREFIXES = new Set([
  "",
  "get",
  "set",
  "is",
  "m",
  "mc",
  "mn",
  "md",
  "ms",
  "ml",
  "mb",
  "mi",
  "msz",
  "mdt",
  "lgmax",
  "dcmax",
]);
/**
 * Prefixes before a relation name it mirrors: SQL text (none), the business and database classes (CRateWhldPlan,
 * DBBranch), the row structures (SI_branch, SAI_branch, SC_branch), the NTUPLE_ enums, the TABLE_ and CONST_ constants, and
 * the objects that hold them (oBranch, pSIPayt, spMove).
 */
const RELATION_PREFIXES = [
  "",
  "c",
  "db",
  "si",
  "sai",
  "sc",
  "ntuple",
  "table",
  "const",
  "o",
  "p",
  "sp",
  "psi",
  "mo",
  "mp",
  "msp",
];
const RELATION_PREFIX_SET = new Set(RELATION_PREFIXES);

function mirrors(token: string, name: string, prefixes: ReadonlySet<string>): boolean {
  const f = fold(token);
  const n = fold(name);
  return f.endsWith(n) && prefixes.has(f.slice(0, f.length - n.length));
}

/** The relation of the database graph an identifier mirrors (cntry, NTUPLE_PAYT, pSIPayt, oBranch), or null. */
export function relationOf(token: string, schema: Schema): string | null {
  const f = fold(token);
  let best: string | null = null;
  for (const r of schema.relations) {
    const n = fold(r);
    if (
      f.endsWith(n) &&
      RELATION_PREFIX_SET.has(f.slice(0, f.length - n.length)) &&
      (best === null || n.length > fold(best).length)
    )
      best = r;
  }
  return best;
}

/**
 * The identifier written before a name: "cntry" in "cntry.cntry_iden", "NTUPLE_PAYT" in "NTUPLE_PAYT::cntry_iden",
 * "pSI_vchk_ctrl_move" in "pSI_vchk_ctrl_move[i].share_id", "oBranch" in "oBranch.GetBranchFlagTRGT2()".
 */
export function qualifierBefore(line: string, index: number): string | null {
  let i = index;
  if (line[i - 1] === ".") i -= 1;
  else if (line[i - 1] === ">" && line[i - 2] === "-") i -= 2;
  else if (line[i - 1] === ":" && line[i - 2] === ":") i -= 2;
  else return null;
  let head = line.slice(0, i).trimEnd();
  for (let guard = 0; guard < 4 && /[\])]$/.test(head); guard++) {
    const close = head.at(-1) as string;
    const open = close === "]" ? "[" : "(";
    let depth = 0;
    let j = head.length - 1;
    for (; j >= 0; j--) {
      if (head[j] === close) depth++;
      else if (head[j] === open && --depth === 0) break;
    }
    head = head.slice(0, Math.max(0, j)).trimEnd();
  }
  const m = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(head);
  return m ? (m[1] as string) : null;
}

/** A qualifier that names another relation than the cited one, and no view column derived from the cited column. */
function otherRelation(qualifier: string | null, relation: string, column: string, schema: Schema): boolean {
  if (qualifier === null) return false;
  const q = relationOf(qualifier, schema);
  if (q === null || q === relation) return false;
  return !(schema.derived.get(`${q}.${column}`)?.includes(`${relation}.${column}`) ?? false);
}

/** A relation named in code: SQL text in any case, or an identifier that mirrors it (see RELATION_PREFIXES). */
export function relationMatcher(relation: string): Matcher {
  return (line) => {
    for (const m of line.matchAll(IDENTIFIER)) if (mirrors(m[0], relation, RELATION_PREFIX_SET)) return m[0];
    return null;
  };
}

/**
 * A column named after its relation (PAYT_MONT in PAYT) as code writes it: the name in any case (SQL text,
 * NTUPLE_<T>::<col> enum members, SI_<t> fields), or an identifier that mirrors it (COLUMN_PREFIXES); never inside a
 * longer name (PAYT_MONT_VIRT is not PAYT_MONT), never qualified by another relation ("vpayt.payt_mont" is the view's
 * column unless the database graph derives it from PAYT.PAYT_MONT).
 */
export function columnMatcher(relation: string, column: string, schema: Schema): Matcher {
  return (line) => {
    for (const m of line.matchAll(IDENTIFIER)) {
      if (!mirrors(m[0], column, COLUMN_PREFIXES)) continue;
      if (!otherRelation(qualifierBefore(line, m.index), relation, column, schema)) return m[0];
    }
    return null;
  };
}

/**
 * Another column of the same relation whose name ends with the cited one (BANK_CNTRY_IDEN for CNTRY_IDEN in PAYT): the
 * code may read that variant for the purpose the document gives to the cited column. Only names the database graph
 * defines on the relation.
 */
export function variantMatcher(relation: string, column: string, schema: Schema): Matcher {
  const suffix = `_${column}`;
  return (line) => {
    for (const m of line.matchAll(IDENTIFIER)) {
      const u = m[0].toUpperCase();
      if (!u.endsWith(suffix) || !schema.columns.has(`${relation}.${u}`)) continue;
      if (!otherRelation(qualifierBefore(line, m.index), relation, u, schema)) return m[0];
    }
    return null;
  };
}

export interface TextHit {
  symbol: Reached;
  line: number;
  /** The text matched, as the code writes it (cntry.cntry_indi_sepa, LGMAX_ECHE_TYPE, GetBranchFlagTRGT2). */
  matched: string;
  /** Line where the code ties the name to the cited relation, when the name alone does not (a shared column). */
  relationLine?: number;
}

const CALLABLE = new Set(["method", "function"]);

function callables(symbols: readonly Reached[]): Reached[] {
  return symbols
    .filter((s) => CALLABLE.has(s.type) && !s.gap && s.startLine > 0 && s.endLine >= s.startLine)
    .sort((a, b) => a.depth - b.depth || (a.key < b.key ? -1 : 1));
}

/**
 * The first line `pattern` matches inside the body of each reached method or function, shallowest symbol first, for
 * at most `limit` symbols. When `relation` is given, the same symbol must also name it.
 */
export function findInSymbols(
  files: SourceFiles,
  symbols: readonly Reached[],
  pattern: Matcher,
  relation?: Matcher,
  limit = 1,
): TextHit[] {
  const out: TextHit[] = [];
  for (const s of callables(symbols)) {
    const lines = files.code(s.file);
    if (lines === null) continue;
    let hit = -1;
    let rel = -1;
    let matched = "";
    for (let n = s.startLine; n <= Math.min(s.endLine, lines.length); n++) {
      const text = lines[n - 1] as string;
      files.lines++;
      if (hit < 0) {
        const m = pattern(text);
        if (m !== null) {
          hit = n;
          matched = m;
        }
      }
      if (relation && rel < 0 && relation(text) !== null) rel = n;
      if (hit >= 0 && (!relation || rel >= 0)) break;
    }
    if (hit >= 0 && (!relation || rel >= 0)) {
      out.push({ symbol: s, line: hit, matched, ...(relation ? { relationLine: rel } : {}) });
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** Lines around an unqualified shared column in which the cited relation must be named (one SQL statement). */
const STATEMENT_WINDOW = 8;

/**
 * A column whose name several relations share (ISSUER_ID, CNTRY_IDEN in PAYT, RATE_STAT in RATE_WHLD_PLAN) counts only
 * where the code ties it to the cited relation:
 * - qualified by the relation or by something that mirrors it (RATE_WHLD_PLAN.RATE_STAT, pSIRateWhldPlan.sec_id);
 * - qualified by a variable declared in the same method with a type that mirrors it (SC_eche rCle; rCle.sec_id);
 * - unqualified (SQL text) with the relation named within STATEMENT_WINDOW lines in the same method.
 * A qualifier that mirrors another relation (cntry.cntry_iden, pSI_vchk_ctrl_move[i].share_id) or an object of
 * another type (oPlanAllocation.GetSEC_ID()) rejects the occurrence.
 */
export function findSharedColumn(
  files: SourceFiles,
  symbols: readonly Reached[],
  relation: string,
  column: string,
  schema: Schema,
  limit = 1,
): TextHit[] {
  const out: TextHit[] = [];
  const named = relationMatcher(relation);
  for (const s of callables(symbols)) {
    const lines = files.code(s.file);
    if (lines === null) continue;
    const last = Math.min(s.endLine, lines.length);
    let found: TextHit | null = null;
    for (let n = s.startLine; n <= last && found === null; n++) {
      const text = lines[n - 1] as string;
      files.lines++;
      for (const m of text.matchAll(IDENTIFIER)) {
        // LGMAX_<col> and DCMAX_<col> size the column of the relation that owns the name, not of the cited one.
        if (!mirrors(m[0], column, COLUMN_PREFIXES) || /^(lgmax|dcmax)/i.test(m[0])) continue;
        const q = qualifierBefore(text, m.index);
        let tie = -1;
        if (q === null) {
          for (
            let k = Math.max(s.startLine, n - STATEMENT_WINDOW);
            k <= Math.min(last, n + STATEMENT_WINDOW) && tie < 0;
            k++
          )
            if (named(lines[k - 1] as string) !== null) tie = k;
        } else if (relationOf(q, schema) !== null) {
          if (!otherRelation(q, relation, column, schema)) tie = n;
        } else {
          const decl = new RegExp(
            `([A-Za-z_][A-Za-z0-9_]*)\\s*(?:<[^>]*>)?\\s*[*&]*\\s*\\b${q}\\b\\s*(?:[;=,)({\\[]|$)`,
          );
          for (let k = s.startLine; k <= n && tie < 0; k++) {
            const d = decl.exec(lines[k - 1] as string);
            if (d && mirrors(d[1] as string, relation, RELATION_PREFIX_SET)) tie = k;
          }
        }
        if (tie >= 0) {
          found = { symbol: s, line: n, matched: q === null ? m[0] : `${q}.${m[0]}`, relationLine: tie };
          break;
        }
      }
    }
    if (found !== null) {
      out.push(found);
      if (out.length >= limit) break;
    }
  }
  return out;
}
