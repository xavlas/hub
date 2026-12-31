// Classes that extend a stored-procedure base class (Spring's StoredProcedure, or a helper of the application that
// extends it, directly or through intermediate classes of the scanned code): the procedure is named by the
// constructor (super(ds, "NAME")), by setSql("NAME"), by a String constant of the file that either passes, or by the
// override of a name method (PROCEDURE_NAME_METHODS, getProcedureName by default) that returns a literal, a constant
// or a concatenation. A reader of the declaration, not a compiler: a name that comes from a parameter or from a
// constant of another class is counted by the scanner, never guessed.
import { lineAt, readSource } from "./source.ts";

export const DEFAULT_PROCEDURE_BASE_CLASSES = ["org.springframework.jdbc.object.StoredProcedure"];
export const DEFAULT_PROCEDURE_NAME_METHODS = ["getProcedureName"];
/** How many extends steps from a class to a procedure base class are followed. */
export const MAX_EXTENDS_DEPTH = 5;

export interface ProcedureClass {
  /** Simple name of the class. */
  name: string;
  /** Line of the class declaration. */
  line: number;
  /** The procedure name as written (not upper-cased); null when no literal or file constant gives one. */
  procedure: string | null;
  /** Line where the name is written, else the class line. */
  procedureLine: number;
}

/** A class that extends another one, with the names it gives a procedure; the base need not be a procedure base. */
export interface ClassDecl {
  /** Simple name of the class. */
  name: string;
  line: number;
  /** Simple name of the class it extends. */
  extends: string;
  abstract: boolean;
  /** A literal or constant passed to super(...) or setSql(...) (setSql wins). */
  named: { value: string; line: number } | null;
  /**
   * What the override of a name method returns. `prefix`: the return is a concatenation with a part that is not a
   * literal, and `value` is the literal part it starts with (a prefix of the name).
   */
  method: { value: string; line: number; prefix: boolean } | null;
}

const simpleName = (fqn: string) => fqn.slice(fqn.lastIndexOf(".") + 1);

/** Index of the end of a string literal that starts at `from` (a quote). */
function endOfString(code: string, from: number): number {
  let j = from + 1;
  while (j < code.length && code[j] !== '"') j += code[j] === "\\" ? 2 : 1;
  return j;
}

/** The text between the parenthesis that opens at `open` and its match. */
function balanced(code: string, open: number): string | null {
  let depth = 0;
  for (let k = open; k < code.length; k++) {
    const ch = code[k];
    if (ch === '"') k = endOfString(code, k);
    else if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) return code.slice(open + 1, k);
  }
  return null;
}

/** The arguments of a call, split at top-level commas, with the offset of each in the text. */
function splitArgs(inner: string): { text: string; at: number }[] {
  const out: { text: string; at: number }[] = [];
  let depth = 0;
  let from = 0;
  for (let k = 0; k <= inner.length; k++) {
    const ch = inner[k];
    if (ch === '"') k = endOfString(inner, k);
    else if (ch === "(" || ch === "{") depth++;
    else if (ch === ")" || ch === "}") depth--;
    else if ((ch === "," && depth === 0) || k === inner.length) {
      const raw = inner.slice(from, k);
      out.push({ text: raw.trim(), at: from + (raw.length - raw.trimStart().length) });
      from = k + 1;
    }
  }
  return out;
}

/** The terms of a "+" concatenation, split outside strings and parentheses. */
function concatTerms(expr: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let k = 0; k <= expr.length; k++) {
    const ch = expr[k];
    if (ch === '"') k = endOfString(expr, k);
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if ((ch === "+" && depth === 0) || k === expr.length) {
      out.push(expr.slice(from, k).trim());
      from = k + 1;
    }
  }
  return out;
}

/** Offsets of the body of the class whose `{` is at `open`. */
function classBody(code: string, open: number): { start: number; end: number } {
  let depth = 0;
  for (let k = open; k < code.length; k++) {
    const ch = code[k];
    if (ch === '"') k = endOfString(code, k);
    else if (ch === "'") k += code[k + 1] === "\\" ? 3 : 2;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return { start: open + 1, end: k };
  }
  return { start: open + 1, end: code.length };
}

/** String constants declared in a piece of code; a name given two values is ambiguous and maps to "". */
function stringConstants(code: string): Map<string, string> {
  const constants = new Map<string, string>();
  for (const m of code.matchAll(/\bString\s+(\w+)\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/g)) {
    const had = constants.get(m[1] as string);
    constants.set(m[1] as string, had === undefined || had === m[2] ? (m[2] as string) : "");
  }
  return constants;
}

const blankStrings = (s: string) => s.replace(/"(?:[^"\\\n]|\\.)*"/g, (m) => `"${" ".repeat(m.length - 2)}"`);

/**
 * Every class of the text that extends another one (the base is named by its simple name), with the procedure name
 * it gives: through super(...) and setSql(...), and through the override of one of `methods` when its body is a
 * single return.
 */
export function readClassDeclarations(
  text: string,
  methods: readonly string[] = DEFAULT_PROCEDURE_NAME_METHODS,
): ClassDecl[] {
  if (!/\bextends\b/.test(text)) return [];
  const src = readSource(text, "java");
  const code = src.code;
  const fileConstants = stringConstants(code);
  const out: ClassDecl[] = [];
  const methodRe =
    methods.length === 0
      ? null
      : new RegExp(
          `\\bString\\s+(?:${methods.map((m) => m.replace(/\$/g, "\\$")).join("|")})\\s*\\(\\s*\\)\\s*(?:throws\\s+[\\w.,\\s]+)?\\{`,
          "g",
        );
  const classRe = /\bclass\s+(\w+)(?:\s*<[^{]*?>)?\s+extends\s+([\w.]+)[^{]*\{/g;
  for (let m = classRe.exec(code); m !== null; m = classRe.exec(code)) {
    const body = classBody(code, m.index + m[0].length - 1);
    const constants = stringConstants(code.slice(body.start, body.end));
    const literalValue = (arg: string): string | null => {
      const lit = /^"((?:[^"\\]|\\.)*)"$/.exec(arg);
      if (lit) return lit[1] as string;
      const id = /^(?:\w+\s*\.\s*)*(\w+)$/.exec(arg);
      if (!id) return null;
      const value = constants.get(id[1] as string) ?? fileConstants.get(id[1] as string);
      return value ? value : null;
    };
    let named: ClassDecl["named"] = null;
    // setSql runs after the constructor's super call: it wins when both name a procedure.
    for (const call of ["super", "setSql"]) {
      const re = new RegExp(`\\b${call}\\s*\\(`, "g");
      re.lastIndex = body.start;
      for (let c = re.exec(code); c !== null && c.index < body.end; c = re.exec(code)) {
        const inner = balanced(code, c.index + c[0].length - 1);
        if (inner === null) continue;
        const arg = splitArgs(inner).find((a) => literalValue(a.text) !== null);
        if (arg === undefined) continue;
        const value = (literalValue(arg.text) as string).trim();
        if (value !== "") named = { value, line: lineAt(src, c.index + c[0].length + arg.at) };
      }
    }
    let method: ClassDecl["method"] = null;
    if (methodRe !== null) {
      methodRe.lastIndex = body.start;
      const mm = methodRe.exec(code);
      if (mm !== null && mm.index < body.end) {
        const inside = classBody(code, mm.index + mm[0].length - 1);
        const inner = code.slice(inside.start, inside.end);
        const ret = /^\s*return\s+([\s\S]*?)\s*;\s*$/.exec(inner);
        const expr = ret?.[1] ?? "";
        if (ret && !/[;{}]/.test(blankStrings(expr))) {
          let value = "";
          let complete = true;
          for (const term of concatTerms(expr)) {
            const v = literalValue(term);
            if (v === null) {
              complete = false;
              break;
            }
            value += v;
          }
          const at = inside.start + inner.indexOf(expr);
          if (value.trim() !== "") method = { value: value.trim(), line: lineAt(src, at), prefix: !complete };
        }
      }
    }
    const lead = Math.max(
      code.lastIndexOf(";", m.index),
      code.lastIndexOf("}", m.index),
      code.lastIndexOf("{", m.index),
    );
    out.push({
      name: m[1] as string,
      line: lineAt(src, m.index),
      extends: simpleName(m[2] as string),
      abstract: /\babstract\b/.test(code.slice(lead + 1, m.index)),
      named,
      method,
    });
  }
  return out;
}

/** The classes that extend one of `bases` directly, with the name they give (a prefix is no name). */
export function readProcedureClasses(
  text: string,
  bases: readonly string[],
  methods: readonly string[] = DEFAULT_PROCEDURE_NAME_METHODS,
): ProcedureClass[] {
  const wanted = new Set(bases.map(simpleName));
  if (![...wanted].some((b) => text.includes(b))) return [];
  return readClassDeclarations(text, methods)
    .filter((c) => wanted.has(c.extends))
    .map((c) => {
      const name = c.named ?? (c.method !== null && !c.method.prefix ? c.method : null);
      return {
        name: c.name,
        line: c.line,
        procedure: name === null ? null : name.value,
        procedureLine: name === null ? c.line : name.line,
      };
    });
}

/**
 * The classes among `decls` that reach one of `bases` (matched by simple name) in at most MAX_EXTENDS_DEPTH extends
 * steps, each with its ancestors among `decls`, nearest first. Classes are linked by simple name: two classes of
 * different packages with the same name are both followed.
 */
export function procedureChains<T extends { decl: ClassDecl }>(
  decls: readonly T[],
  bases: readonly string[],
): Map<T, T[]> {
  const wanted = new Set(bases.map(simpleName));
  const byName = new Map<string, T[]>();
  for (const d of decls) byName.set(d.decl.name, [...(byName.get(d.decl.name) ?? []), d]);
  const out = new Map<T, T[]>();
  for (const d of decls) {
    const ancestors: T[] = [];
    const seen = new Set<T>([d]);
    let level: T[] = [d];
    let reached = false;
    for (let depth = 1; depth <= MAX_EXTENDS_DEPTH && level.length > 0; depth++) {
      const next: T[] = [];
      for (const c of level) {
        if (wanted.has(c.decl.extends)) reached = true;
        for (const p of byName.get(c.decl.extends) ?? []) {
          if (seen.has(p)) continue;
          seen.add(p);
          ancestors.push(p);
          next.push(p);
        }
      }
      level = next;
    }
    if (reached) out.set(d, ancestors);
  }
  return out;
}
