// Structure of PL/SQL units: routine headers (name, parameters, return type, signature) and the extent of each
// subprogram of a package body, a type body or a standalone routine, found by matching BEGIN, IF, LOOP and CASE with
// their END. Only the subprograms declared at the unit level are members; local subprograms belong to their member.
import { identValue, isKeywordName } from "./cursor.ts";
import type { Token } from "./lexer.ts";

export interface Param {
  name: string;
  mode: "IN" | "OUT" | "IN OUT";
  type: string;
}

export interface RoutineHeader {
  kind: "procedure" | "function";
  name: string;
  /** OWNER of OWNER.NAME in a CREATE statement. */
  owner: string | null;
  params: Param[];
  returnType: string | null;
  /** Index of the PROCEDURE or FUNCTION token. */
  start: number;
  /** Index of the IS, AS or ";" that ends the header (or `to` when none was found). */
  headerEnd: number;
  /** The header ends with ";": a declaration (package spec, forward declaration), not a definition. */
  declaration: boolean;
  line: number;
}

export interface MemberSpan extends RoutineHeader {
  /** Index after the ";" that ends the subprogram. */
  end: number;
  endLine: number;
}

const ROUTINE_MODIFIERS = new Set([
  "DETERMINISTIC",
  "PIPELINED",
  "PARALLEL_ENABLE",
  "RESULT_CACHE",
  "AUTHID",
  "AGGREGATE",
  "ACCESSIBLE",
  "SHARING",
  "DEFAULT",
]);

/** A type or expression as written, normalized: upper case words, no space around ".", "%" and parentheses. */
export function normType(toks: readonly Token[], from: number, to: number): string {
  const out: string[] = [];
  for (let k = from; k < to; k++) {
    const t = toks[k] as Token;
    out.push(t.type === "string" ? `'${t.value.replace(/'/g, "''")}'` : t.type === "qident" ? `"${t.value}"` : t.value);
  }
  return out
    .join(" ")
    .replace(/\s*([.%()])\s*/g, "$1")
    .replace(/\s*,\s*/g, ", ")
    .trim();
}

function isWord(t: Token | undefined, v: string): boolean {
  return t !== undefined && t.type === "word" && t.value === v;
}

function isOp(t: Token | undefined, v: string): boolean {
  return t !== undefined && t.type === "op" && t.value === v;
}

function matching(toks: readonly Token[], at: number, to: number): number {
  let depth = 0;
  for (let j = at; j < to; j++) {
    const t = toks[j] as Token;
    if (t.type !== "op") continue;
    if (t.value === "(") depth++;
    else if (t.value === ")" && --depth === 0) return j;
  }
  return to;
}

/** Parameters between "(" at `open` and its ")" at `close`. */
export function parseParams(toks: readonly Token[], open: number, close: number): Param[] {
  const params: Param[] = [];
  let start = open + 1;
  let depth = 0;
  const flush = (end: number) => {
    let k = start;
    const name = identValue(toks[k]);
    if (name === null || k >= end) return;
    k++;
    let mode: Param["mode"] = "IN";
    if (isWord(toks[k], "IN") && isWord(toks[k + 1], "OUT")) {
      mode = "IN OUT";
      k += 2;
    } else if (isWord(toks[k], "IN")) k++;
    else if (isWord(toks[k], "OUT")) {
      mode = "OUT";
      k++;
    }
    if (isWord(toks[k], "NOCOPY")) k++;
    let typeEnd = k;
    while (typeEnd < end && !isWord(toks[typeEnd], "DEFAULT") && !isOp(toks[typeEnd], ":=")) typeEnd++;
    params.push({ name, mode, type: normType(toks, k, typeEnd) });
  };
  for (let j = open + 1; j < close; j++) {
    const t = toks[j] as Token;
    if (t.type !== "op") continue;
    if (t.value === "(") depth++;
    else if (t.value === ")") depth--;
    else if (t.value === "," && depth === 0) {
      flush(j);
      start = j + 1;
    }
  }
  flush(close);
  return params;
}

/** The header of the routine whose PROCEDURE or FUNCTION token is at `at`. */
export function routineHeader(toks: readonly Token[], at: number, to: number): RoutineHeader | null {
  const kw = toks[at] as Token;
  const kind = kw.value === "FUNCTION" ? "function" : "procedure";
  let k = at + 1;
  let name = identValue(toks[k]);
  if (name === null || isKeywordName(toks[k])) return null;
  k++;
  let owner: string | null = null;
  // A qualified name (OWNER.ROUTINE) only occurs in CREATE statements.
  if (isOp(toks[k], ".") && identValue(toks[k + 1]) !== null) {
    owner = name;
    name = identValue(toks[k + 1]) as string;
    k += 2;
  }
  let params: Param[] = [];
  if (isOp(toks[k], "(")) {
    const close = matching(toks, k, to);
    params = parseParams(toks, k, close);
    k = close + 1;
  }
  let returnType: string | null = null;
  if (kind === "function" && isWord(toks[k], "RETURN")) {
    const start = k + 1;
    k = start;
    while (
      k < to &&
      !isWord(toks[k], "IS") &&
      !isWord(toks[k], "AS") &&
      !isOp(toks[k], ";") &&
      !(toks[k]?.type === "word" && ROUTINE_MODIFIERS.has((toks[k] as Token).value))
    ) {
      k++;
    }
    returnType = normType(toks, start, k);
  }
  while (k < to && !isWord(toks[k], "IS") && !isWord(toks[k], "AS") && !isOp(toks[k], ";")) {
    if (isOp(toks[k], "(")) k = matching(toks, k, to);
    k++;
  }
  return {
    kind,
    name,
    owner,
    params,
    returnType,
    start: at,
    headerEnd: k,
    declaration: k < to && isOp(toks[k], ";"),
    line: kw.line,
  };
}

export function signatureOf(h: Pick<RoutineHeader, "params" | "returnType">): string {
  const p = `(${h.params.map((x) => `${x.mode} ${x.type}`).join(", ")})`;
  return h.returnType === null ? p : `${p} RETURN ${h.returnType}`;
}

export function parameterTexts(h: Pick<RoutineHeader, "params">): string[] {
  return h.params.map((x) => `${x.name} ${x.mode} ${x.type}`);
}

/** Routine declarations of a package spec at its top level (tokens [from, to) after IS/AS). */
export function specMembers(toks: readonly Token[], from: number, to: number): RoutineHeader[] {
  const out: RoutineHeader[] = [];
  let depth = 0;
  for (let k = from; k < to; k++) {
    const t = toks[k] as Token;
    if (t.type === "op") {
      if (t.value === "(") depth++;
      else if (t.value === ")") depth--;
      continue;
    }
    if (depth !== 0 || t.type !== "word" || (t.value !== "PROCEDURE" && t.value !== "FUNCTION")) continue;
    if (isOp(toks[k - 1], ".")) continue;
    const h = routineHeader(toks, k, to);
    if (h === null) continue;
    out.push(h);
    k = h.headerEnd;
  }
  return out;
}

interface Frame {
  kind: "BEGIN" | "IF" | "LOOP" | "CASE";
  owner: Pending | null;
}

interface Pending {
  header: RoutineHeader;
  level: number;
  topLevel: boolean;
}

export interface BodyStructure {
  members: MemberSpan[];
  /** Index of the END that closes the unit (package body, type body), or null when it was not found. */
  unitEnd: number | null;
  /** BEGIN/IF/LOOP/CASE and END did not match: the members after the mismatch may be wrong. */
  mismatches: number;
}

/**
 * Subprograms of a package body or type body (tokens [from, to) after IS/AS), or of a standalone routine when
 * `routine` is its header (the routine is then the only member).
 */
export function bodyStructure(
  toks: readonly Token[],
  from: number,
  to: number,
  routine: RoutineHeader | null = null,
): BodyStructure {
  const members: MemberSpan[] = [];
  const frames: Frame[] = [];
  const pending: Pending[] = routine ? [{ header: routine, level: 0, topLevel: true }] : [];
  let mismatches = 0;
  let k = from;
  while (k < to) {
    const t = toks[k] as Token;
    if (t.type !== "word" || isOp(toks[k - 1], ".")) {
      k++;
      continue;
    }
    const v = t.value;
    if (v === "PROCEDURE" || v === "FUNCTION") {
      const h = routineHeader(toks, k, to);
      if (h === null) {
        k++;
        continue;
      }
      const next = toks[h.headerEnd + 1];
      const callSpec = isWord(next, "LANGUAGE") || isWord(next, "EXTERNAL");
      if (!h.declaration && !callSpec) {
        pending.push({
          header: h,
          level: frames.length,
          topLevel: !routine && pending.length === 0 && frames.length === 0,
        });
      }
      k = h.headerEnd + 1;
      continue;
    }
    if (v === "BEGIN") {
      const p = pending[pending.length - 1];
      let owner: Pending | null = null;
      if (p && p.level === frames.length) {
        owner = p;
        pending.pop();
      }
      frames.push({ kind: "BEGIN", owner });
      k++;
      continue;
    }
    if ((v === "IF" || v === "LOOP" || v === "CASE") && !isWord(toks[k - 1], "END")) {
      frames.push({ kind: v, owner: null });
      k++;
      continue;
    }
    if (v === "END") {
      const next = toks[k + 1];
      const closes =
        next?.type === "word" && (next.value === "IF" || next.value === "LOOP" || next.value === "CASE")
          ? next.value
          : null;
      const frame = frames.pop();
      if (frame === undefined) {
        // END of the unit itself (package body, type body); a pending routine without BEGIN is malformed.
        if (pending.length > 0) mismatches++;
        return { members, unitEnd: k, mismatches };
      }
      if (closes !== null && frame.kind !== closes) mismatches++;
      if (closes === null && frame.kind !== "BEGIN" && frame.kind !== "CASE") mismatches++;
      let j = k + 1;
      while (j < to && !isOp(toks[j], ";")) j++;
      const owner = frame.owner;
      if (owner?.topLevel) {
        members.push({ ...owner.header, end: Math.min(j + 1, to), endLine: (toks[Math.min(j, to - 1)] as Token).line });
      }
      if (owner && routine !== null && owner.header === routine) return { members, unitEnd: j, mismatches };
      k = closes !== null ? k + 2 : k + 1;
      continue;
    }
    k++;
  }
  if (frames.length > 0 || pending.length > 0) mismatches++;
  return { members, unitEnd: null, mismatches };
}
