// A light reading of C and C++ files, enough to find who sets a job identifier and where a program starts: comments
// blanked, function bodies with their name and parameters, string constants, and the value of an expression followed
// through local variables, constants and the parameters of the function that forwards it. Not a parser: templates,
// macros that hide a function and overloads by type are not understood; what is not read is said by the caller.
import { closing, lineIndex, strip } from "./java.ts";

export interface CppFunction {
  /** Name without its class, and the class (or namespace) written before it. */
  name: string;
  owner: string;
  params: string[];
  /** Offset of the name, and of the braces of the body. */
  at: number;
  open: number;
  close: number;
}

export interface CppFile {
  path: string;
  /** The source with comments blanked (strings kept). */
  text: string;
  masked: string;
  /** masked without preprocessor lines nor #else branches: the braces that are left pair up. */
  structure: string;
  functions: CppFunction[];
  lineAt(offset: number): number;
}

export const isCpp = (p: string) => /\.(c|cc|cpp|cxx|h|hh|hpp|hxx)$/i.test(p);
const isHeader = (p: string) => /\.(h|hh|hpp|hxx)$/i.test(p);

const blank = (s: string) => s.replace(/[^\n]/g, " ");

/** Blanks preprocessor lines, and what a compiler skips: the branches after #else or #elif, and #if 0. */
function preprocessed(masked: string): { structure: string; dead: [number, number][] } {
  const out: string[] = [];
  const dead: [number, number][] = [];
  const stack: ("kept" | "zero" | "other")[] = [];
  let at = 0;
  let continued = false;
  for (const line of masked.split(/(?<=\n)/)) {
    const d: RegExpExecArray | null = continued ? null : /^\s*#\s*(\w+)\s*(.*)/.exec(line);
    const directive: boolean = d !== null || continued;
    const word = d?.[1] ?? "";
    if (/^if/.test(word)) stack.push(word === "if" && /^0\s*$/.test((d?.[2] ?? "").trim()) ? "zero" : "kept");
    else if (word === "else" || word === "elif") {
      const top = stack.pop();
      if (top !== undefined) stack.push(top === "zero" ? "kept" : "other");
    } else if (word === "endif") stack.pop();
    continued = directive && /\\\s*$/.test(line);
    if (stack.includes("zero")) dead.push([at, at + line.length]);
    out.push(directive || stack.some((s) => s !== "kept") ? blank(line) : line);
    at += line.length;
  }
  return { structure: out.join(""), dead };
}

const QUALIFIERS =
  /^\s*(?:(?:const|noexcept|override|final|volatile|throw\s*\([^)]*\)|->[\w:<>\s*&]+)\s*)*(?::(?!:)[\s\S]*)?$/;
const NOT_A_NAME = new Set(["if", "for", "while", "switch", "catch", "return", "sizeof", "defined", "__declspec"]);

/** Arguments split at the top level; unlike the Java one, "<" and ">" do not nest (a->b, a < b). */
export function splitCppArgs(text: string, masked: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i];
    if (c === "(" || c === "{" || c === "[") depth++;
    else if (c === ")" || c === "}" || c === "]") depth--;
    else if (c === "," && depth === 0) {
      out.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  const last = text.slice(from).trim();
  if (last !== "" || out.length > 0) out.push(last);
  return out;
}

const paramNames = (list: string): string[] =>
  splitCppArgs(list, list)
    .filter((p) => p !== "void")
    .map((p) => /([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*(?:=[\s\S]*)?$/.exec(p)?.[1] ?? "");

/** The function a header declares: the last "name(...)" followed by qualifiers or an initialiser list only. */
function headerOf(header: string): { name: string; owner: string; params: string[]; at: number } | null {
  for (let i = header.indexOf("("); i >= 0; ) {
    const end = closing(header, i);
    if (end < 0) return null;
    const m = /([A-Za-z_]\w*(?:\s*::\s*~?[A-Za-z_]\w*)*|~[A-Za-z_]\w*)\s*$/.exec(header.slice(0, i));
    if (m && !NOT_A_NAME.has(m[1] as string) && QUALIFIERS.test(header.slice(end + 1))) {
      const parts = (m[1] as string).split("::").map((x) => x.trim());
      const name = parts.pop() as string;
      return { name, owner: parts.join("::"), params: paramNames(header.slice(i + 1, end)), at: m.index };
    }
    i = header.indexOf("(", end + 1);
  }
  return null;
}

function functionsOf(structure: string): CppFunction[] {
  const out: CppFunction[] = [];
  const re = /[;{}]/g;
  let start = 0;
  for (let m = re.exec(structure); m !== null; m = re.exec(structure)) {
    if (m[0] !== "{") {
      start = m.index + 1;
      continue;
    }
    const header = structure.slice(start, m.index);
    const f = headerOf(header);
    if (f === null && /\b(namespace|class|struct|union|extern)\b/.test(header) && !/=\s*$/.test(header)) {
      start = m.index + 1;
      continue;
    }
    let close = closing(structure, m.index);
    // Braces that do not pair (a macro, two branches of an #if): the body ends at the next brace of the first column.
    if (close < 0) {
      const next = structure.indexOf("\n}", m.index);
      close = next < 0 ? structure.length - 1 : next + 1;
    }
    if (f) out.push({ ...f, at: start + f.at, open: m.index, close });
    start = close + 1;
    re.lastIndex = start;
  }
  return out;
}

export function readCpp(path: string, source: string): CppFile {
  let { text, masked } = strip(source, false);
  const { structure, dead } = preprocessed(masked);
  for (const [a, b] of dead) {
    text = text.slice(0, a) + blank(text.slice(a, b)) + text.slice(b);
    masked = masked.slice(0, a) + blank(masked.slice(a, b)) + masked.slice(b);
  }
  return { path, text, masked, structure, functions: functionsOf(structure), lineAt: lineIndex(text) };
}

export const enclosing = (f: CppFile, at: number): CppFunction | null =>
  f.functions.find((x) => x.open < at && at < x.close) ?? null;

interface Constant {
  path: string;
  /** A string literal, or the name of another constant. */
  expr: string;
  define: boolean;
}

export interface CppValue {
  value: string;
  /** Where the value is chosen: the site itself, or the call that gives it to a function that forwards it. */
  path: string;
  at: number;
  fn: CppFunction | null;
  how: "literal" | "constant" | "variable" | "forwarded";
  /** One of several possible values, or a caller recognised by its name only. */
  guess: boolean;
}

export interface CppUnread {
  expr: string;
  hint: string;
  path: string;
  at: number;
  fn: CppFunction | null;
}

export interface CppReading {
  values: CppValue[];
  unread: CppUnread[];
}

const LITERAL = /^(?:L|u8|u|U)?"((?:[^"\\]|\\.)*)"$/s;
const WRAPPERS =
  /^(?:_T|TEXT|_TEXT|CString|CStringA|CStringW|_bstr_t|(?:std::)?w?string|(?:static|const|reinterpret)_cast\s*<[^>]*>)\s*\(/;
const MAX_FORWARDS = 3;
const MAX_CANDIDATES = 6;

/** Casts, string wrappers and conversions to a C string taken off an expression. */
function bare(expr: string): string {
  let e = expr.trim();
  for (;;) {
    const before = e;
    e = e.replace(/\s*\.\s*(?:c_str|data|GetString|GetBuffer)\s*\(\s*\d*\s*\)$/, "").trim();
    e = e.replace(/^\(\s*(?:const\s+)?[A-Za-z_][\w:]*\s*(?:const\s*)?[*&]*\s*\)\s*(?=[\w"(])/, "").trim();
    const { masked } = strip(e, false);
    if (e.startsWith("(") && closing(masked, 0) === e.length - 1) e = e.slice(1, -1).trim();
    const w = WRAPPERS.exec(e);
    if (w && closing(masked, w[0].length - 1) === e.length - 1 && e === before) e = e.slice(w[0].length, -1).trim();
    if (e === before) return e;
  }
}

/** The C and C++ files of the repository, read on demand, and what is followed across them. */
export class CppCode {
  readonly paths: readonly string[];
  private readonly read: (path: string) => string;
  private readonly files = new Map<string, CppFile>();
  private constants: Map<string, Constant[]> | null = null;
  /** Calls to a forwarding function left out: a method of the same name on an object of an unknown class. */
  otherCalls = 0;

  constructor(paths: readonly string[], read: (path: string) => string) {
    this.paths = paths;
    this.read = read;
  }

  file(path: string): CppFile {
    let f = this.files.get(path);
    if (f === undefined) {
      f = readCpp(path, this.read(path));
      this.files.set(path, f);
    }
    return f;
  }

  /** The files whose raw text holds one of the names as a word. */
  holding(names: readonly string[]): string[] {
    const re = new RegExp(`\\b(?:${names.map((n) => n.replace(/\W/g, "\\$&")).join("|")})\\b`);
    return this.paths.filter((p) => re.test(this.read(p)));
  }

  private constantIndex(): Map<string, Constant[]> {
    if (this.constants) return this.constants;
    const out = new Map<string, Constant[]>();
    const add = (name: string, c: Constant) => {
      const l = out.get(name);
      if (l) l.push(c);
      else out.set(name, [c]);
    };
    const define = /^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+(.+?)[ \t\r]*$/gm;
    const variable =
      /\b(?:const|constexpr)\b[^;=(){}"\n]*?\b([A-Za-z_]\w*)\s*(?:\[[^\]\n]*\])?\s*[=({]\s*((?:_T\s*\(\s*|TEXT\s*\(\s*|L)?"(?:[^"\\\n]|\\.)*")/g;
    for (const path of this.paths) {
      const raw = this.read(path);
      for (const m of raw.matchAll(define)) {
        const value = bare((m[2] as string).replace(/\s*(?:\/\/|\/\*)(?=[^"]*$).*$/, ""));
        if (LITERAL.test(value) || /^[A-Za-z_]\w*$/.test(value))
          add(m[1] as string, { path, expr: value, define: true });
      }
      for (const m of raw.matchAll(variable)) {
        const line = raw.slice(raw.lastIndexOf("\n", m.index) + 1, m.index);
        // A constant of another file is visible when a header or the file scope declares it.
        if (line.includes("//") || (!isHeader(path) && /^\s/.test(`${line}${m[0]}`))) continue;
        add(m[1] as string, {
          path,
          expr: bare(`${m[2]}${/^(?:_T|TEXT)/.test(m[2] as string) ? ")" : ""}`),
          define: false,
        });
      }
    }
    this.constants = out;
    return out;
  }

  private constant(name: string, near: string, depth = 0): string[] {
    const all = this.constantIndex().get(name) ?? [];
    if (all.length === 0 || depth > 4) return [];
    let kept = all.filter((c) => c.path === near);
    if (kept.length === 0) {
      const raw = this.read(near);
      const included = new Set(
        [...raw.matchAll(/^\s*#\s*include\s*["<]([^">]+)[">]/gm)].map((m) =>
          (m[1] as string).replace(/^.*[/\\]/, "").toLowerCase(),
        ),
      );
      kept = all.filter((c) => included.has(c.path.slice(c.path.lastIndexOf("/") + 1).toLowerCase()));
    }
    // A source file shares neither its #define nor, as a rule, its constants: the headers come first.
    if (kept.length === 0) kept = all.filter((c) => isHeader(c.path));
    if (kept.length === 0) kept = all.filter((c) => !c.define);
    const values = kept.flatMap((c) => {
      const literal = LITERAL.exec(c.expr);
      return literal ? [literal[1] as string] : this.constant(c.expr, c.path, depth + 1);
    });
    return [...new Set(values)];
  }

  /** The values an expression can take at an offset of a file. */
  resolve(expr: string, f: CppFile, at: number, depth = 0, seen: ReadonlySet<string> = new Set()): CppReading {
    const fn = enclosing(f, at);
    const e = bare(expr);
    const unread = (hint: string): CppReading => ({
      values: [],
      unread: [{ expr: e.replace(/\s+/g, " "), hint, path: f.path, at, fn }],
    });
    const found = (value: string, how: CppValue["how"], guess = false): CppValue => ({
      value,
      path: f.path,
      at,
      fn,
      how,
      guess,
    });
    const literal = LITERAL.exec(e);
    if (literal && !strip(e, false).masked.slice(1, -1).includes('"'))
      return { values: [found(literal[1] as string, "literal")], unread: [] };
    const { masked } = strip(e, false);
    const question = masked.indexOf("?");
    const colon = masked.lastIndexOf(":");
    if (question > 0 && colon > question && !masked.slice(question, colon).includes("::")) {
      const a = this.resolve(e.slice(question + 1, colon), f, at, depth, seen);
      const b = this.resolve(e.slice(colon + 1), f, at, depth, seen);
      return { values: [...a.values, ...b.values], unread: [...a.unread, ...b.unread] };
    }
    const name = /^(?:[A-Za-z_]\w*\s*::\s*)*([A-Za-z_]\w*)$/.exec(e)?.[1];
    if (name === undefined) return unread("an expression evaluated at run time");
    if (fn) {
      const local = this.assignments(name, f, fn, at);
      if (local.length > 0 && depth <= MAX_FORWARDS + 2) {
        const out: CppReading = { values: [], unread: [] };
        for (const a of local) {
          if (a.expr === null) {
            out.unread.push(...unread("a variable built at run time").unread);
            continue;
          }
          const r = this.resolve(a.expr, f, a.at, depth + 1, seen);
          for (const v of r.values)
            if (v.value !== "")
              out.values.push(v.how === "forwarded" ? v : { ...v, at, how: "variable", guess: v.guess });
          out.unread.push(...r.unread);
        }
        if (new Set(out.values.map((v) => v.value)).size + out.unread.length > 1)
          for (const v of out.values) v.guess = true;
        return out;
      }
      const forwarded = this.parameter(name, f, fn, at, depth, seen);
      if (forwarded) return forwarded;
    }
    const values = this.constant(name, f.path);
    if (values.length === 0) return unread("a name that is neither a constant nor a variable the reader follows");
    if (values.length > MAX_CANDIDATES) return unread("a constant with too many different values in the repository");
    return { values: values.map((v) => found(v, "constant", values.length > 1)), unread: [] };
  }

  /** What a local variable may hold at an offset: its last certain assignment, and the conditional ones after it. */
  private assignments(name: string, f: CppFile, fn: CppFunction, at: number): { expr: string | null; at: number }[] {
    const from = fn.open + 1;
    const body = f.masked.slice(from, at);
    /** The block that holds an offset is still open at the site, and no condition precedes the statement. */
    const open = (i: number) => {
      let level = 0;
      for (let k = i; k < body.length; k++) {
        if (body[k] === "{") level++;
        else if (body[k] === "}" && --level < 0) return false;
      }
      return true;
    };
    const conditional = (i: number) => {
      const start = Math.max(body.lastIndexOf(";", i - 1), body.lastIndexOf("{", i - 1), body.lastIndexOf("}", i - 1));
      return /^\s*(?:if|else|for|while|case|default)\b/.test(body.slice(start + 1, i));
    };
    const declared = [
      ...body.matchAll(
        new RegExp(`(?:[A-Za-z_][\\w:]*(?:<[^<>;]*>)?)[\\s*&]+${name}\\b\\s*(?:\\[[^\\]]*\\])?\\s*(?=[=({;,])`, "g"),
      ),
    ].filter((m) => !/^(?:return|delete|new|else|case|goto|throw)\b/.test(m[0]) && open(m.index));
    const declaration = declared.at(-1);
    if (declaration === undefined) return [];
    const begin = declaration.index + declaration[0].search(new RegExp(`\\b${name}\\b`));
    let out: { expr: string | null; at: number }[] = [];
    const add = (expr: string | null, i: number) => {
      if (open(i) && !conditional(i)) out = [];
      out.push({ expr, at: from + i });
    };
    const re = new RegExp(
      `\\b${name}\\b\\s*(?:\\[[^\\]]*\\])?\\s*(\\+?=(?!=)|[({])|\\b(\\w*(?:cpy|copy|printf|cat)\\w*)\\s*\\(\\s*${name}\\s*,`,
      "g",
    );
    for (const m of body.slice(begin).matchAll(re)) {
      const i = begin + m.index;
      const end = begin + m.index + m[0].length;
      if (m[2] !== undefined) {
        const o = f.masked.indexOf("(", from + i);
        const c = closing(f.masked, o);
        const args = splitCppArgs(f.text.slice(o + 1, c), f.masked.slice(o + 1, c));
        add(/cpy|copy/.test(m[2]) ? ((/_s$/.test(m[2]) ? args.at(-1) : args[1]) ?? null) : null, i);
      } else if (m[1] === "=" || m[1] === "+=") {
        if (/(?:\.|->)\s*$/.test(body.slice(0, i))) continue;
        const semi = f.masked.indexOf(";", from + end);
        const expr = f.text.slice(from + end, semi).trim();
        add(m[1] === "=" ? expr.replace(/^\{\s*([\s\S]*?)\s*\}$/, "$1") : null, i);
      } else if (m.index === 0) {
        const c = closing(f.masked, from + end - 1);
        add(f.text.slice(from + end, c).trim(), i);
      }
    }
    return out.filter((a) => a.expr !== "" && a.expr !== "0" && a.expr !== "NULL" && a.expr !== "nullptr");
  }

  /** The values the callers of a function give to one of its parameters, or null when the name is not a parameter. */
  private parameter(
    name: string,
    f: CppFile,
    fn: CppFunction,
    at: number,
    depth: number,
    seen: ReadonlySet<string>,
  ): CppReading | null {
    const out: CppReading = { values: [], unread: [] };
    const call = (g: CppFile, m: RegExpMatchArray, index: number, sure: boolean, keepUnread: boolean) => {
      const o = (m.index ?? 0) + m[0].length - 1;
      const c = closing(g.masked, o);
      const args = splitCppArgs(g.text.slice(o + 1, c), g.masked.slice(o + 1, c));
      if (args.length <= index) return;
      const r = this.resolve(args[index] as string, g, m.index ?? 0, depth + 1, new Set([...seen, key]));
      out.values.push(...r.values.map((v) => ({ ...v, how: "forwarded" as const, guess: v.guess || !sure })));
      if (keepUnread) out.unread.push(...r.unread);
    };
    const key = `${f.path}#${fn.owner}::${fn.name}#${fn.at}#${name}`;
    // A lambda kept in a variable of the function: its callers are in the same body.
    const lambdas = [
      ...f.masked.slice(fn.open, at).matchAll(/\b([A-Za-z_]\w*)\s*=\s*\[[^\]]*\]\s*\(([^()]*)\)[^{};]*\{/g),
    ].filter((m) => closing(f.masked, fn.open + m.index + m[0].length - 1) > at);
    for (const m of lambdas.reverse()) {
      const index = paramNames(m[2] as string).indexOf(name);
      if (index < 0) continue;
      const after = fn.open + m.index + m[0].length;
      for (const c of f.masked.slice(0, fn.close).matchAll(new RegExp(`\\b${m[1]}\\s*\\(`, "g")))
        if (c.index > after) call(f, c, index, true, true);
      return out;
    }
    const index = fn.params.indexOf(name);
    if (index < 0) return null;
    const none = (hint: string): CppReading => ({ values: [], unread: [{ expr: name, hint, path: f.path, at, fn }] });
    if (depth > MAX_FORWARDS || seen.has(key)) return none("forwarded through too many functions");
    const files = this.holding([fn.name]).map((p) => this.file(p));
    const definitions = files.flatMap((g) => g.functions.filter((x) => x.name === fn.name));
    const owners = new Set(definitions.map((d) => d.owner).filter((o) => o !== fn.owner));
    const overloaded = definitions.filter((d) => d.owner === fn.owner).length > 1;
    const re = new RegExp(
      `(?:([A-Za-z_]\\w*)\\s*(::)\\s*|([A-Za-z_]\\w*)(?:\\s*\\[[^\\]]*\\])?\\s*(?:\\.|->)\\s*)?\\b${fn.name}\\s*\\(`,
      "g",
    );
    for (const g of files)
      for (const m of g.masked.matchAll(re)) {
        const caller = enclosing(g, m.index);
        if (caller === null) continue;
        const receiver = m[3] === "this" ? undefined : m[3];
        const typed =
          receiver !== undefined &&
          fn.owner !== "" &&
          new RegExp(`\\b${fn.owner}\\b[\\s*&]+${receiver}\\b`).test(g.masked);
        const own = m[2] ? m[1] === fn.owner : receiver === undefined ? caller.owner === fn.owner : typed;
        if (!own && owners.size > 0) {
          this.otherCalls++;
          continue;
        }
        call(g, m, index, own || receiver === undefined || definitions.length === 1, !overloaded);
      }
    if (out.values.length + out.unread.length === 0) return none("a parameter that no call of the repository gives");
    return out;
  }
}
