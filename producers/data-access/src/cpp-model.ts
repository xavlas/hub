// Light structural reading of C++ for the access classes (cpp-access.ts): the classes with their bases, fields and
// methods, the functions with their parameters and body, the string constants and the aliases. Not a compiler: it reads
// declarations by their shape, skips what it cannot place, and never evaluates the preprocessor (both branches of an
// #if are read; "#if 0" is not).
import { type Literal, lineAt, literalAt, readSource } from "./source.ts";

export interface CppUnit {
  path: string;
  /** Same length as the file: comments, literal contents and preprocessor lines blanked (quotes kept). */
  code: string;
  literals: Literal[];
  lineStarts: number[];
}

export interface CppField {
  type: string;
  /** Text of the initializer, when the declaration has one. */
  init: string;
}

export interface CppClass {
  name: string;
  path: string;
  line: number;
  bases: string[];
  fields: Map<string, CppField>;
  /** Method name -> return types as declared. */
  methods: Map<string, string[]>;
}

export interface CppParam {
  name: string;
  type: string;
  optional: boolean;
}

export interface CppFunction {
  unit: CppUnit;
  cls: string | null;
  name: string;
  ret: string;
  params: CppParam[];
  line: number;
  /** Offsets of the body, braces excluded. */
  start: number;
  end: number;
}

export interface CppFileModel {
  unit: CppUnit;
  classes: CppClass[];
  functions: CppFunction[];
  /** #define NAME "value", constexpr const char* NAME = "value". */
  constants: Map<string, string>;
  /** Macro or typedef name -> type it stands for. */
  aliases: Map<string, string>;
  /** Variables at file level: name -> type. */
  globals: Map<string, string>;
}

const TYPE_NOISE =
  /\b(?:const|static|mutable|volatile|inline|extern|virtual|typename|struct|class|constexpr|explicit|friend|thread_local)\b/g;
const TRANSPARENT = /^(?:shared_ptr|unique_ptr|weak_ptr|auto_ptr|vector|list|deque|set|array|optional|atomic)$/;

/** Splits on commas outside (), <>, [] and {}; returns the pieces with their offset. */
export function splitArgs(code: string, start: number, end: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let depth = 0;
  let from = start;
  for (let i = start; i < end; i++) {
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      // A comma inside template arguments: as many "<" as ">" are expected before it (-> is not a closing one).
      const piece = code.slice(from, i).replace(/->/g, "  ");
      if (/\w\s*<[^()]*$/.test(piece) && count(piece, "<") > count(piece, ">")) continue;
      out.push({ start: from, end: i });
      from = i + 1;
    }
  }
  if (code.slice(from, end).trim() !== "" || out.length > 0) out.push({ start: from, end });
  return out;
}

function count(s: string, c: string): number {
  let n = 0;
  for (const x of s) if (x === c) n++;
  return n;
}

/** Offset of the bracket that closes the one at `open`, or -1. */
export function closing(code: string, open: number, limit = code.length): number {
  const o = code[open];
  const c = o === "(" ? ")" : o === "[" ? "]" : o === "{" ? "}" : ">";
  let depth = 0;
  for (let i = open; i < limit; i++) {
    if (code[i] === o) depth++;
    else if (code[i] === c && !(c === ">" && code[i - 1] === "-") && --depth === 0) return i;
  }
  return -1;
}

/** Offset of the bracket that opens the one at `close`, or -1. */
export function opening(code: string, close: number): number {
  const c = code[close];
  const o = c === ")" ? "(" : c === "]" ? "[" : c === "}" ? "{" : "<";
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    if (code[i] === c && !(c === ">" && code[i - 1] === "-")) depth++;
    else if (code[i] === o && --depth === 0) return i;
  }
  return -1;
}

/** The class a declared type names: qualifiers, pointers, smart pointers and simple containers removed. */
export function typeName(raw: string): string | null {
  let t = raw.replace(TYPE_NOISE, " ").replace(/[&*]/g, " ").trim();
  for (let i = 0; i < 4; i++) {
    const m = /^(?:\w+\s*::\s*)*(\w+)\s*<([\s\S]*)>$/.exec(t);
    if (!m) break;
    if (!TRANSPARENT.test(m[1] as string)) return m[1] as string;
    const arg = splitArgs(m[2] as string, 0, (m[2] as string).length)[0];
    t = arg ? (m[2] as string).slice(arg.start, arg.end).replace(TYPE_NOISE, " ").replace(/[&*]/g, " ").trim() : "";
  }
  return /^(?:\w+\s*::\s*)*([A-Za-z_]\w*)$/.exec(t)?.[1] ?? null;
}

interface Directive {
  at: number;
  kind: "if" | "else" | "endif";
}

/** Blanks literal contents, char literals, preprocessor lines and "#if 0" blocks; lists the conditional directives. */
function mask(code: string, literals: readonly Literal[]): { code: string; directives: Directive[] } {
  const parts: string[] = [];
  let at = 0;
  for (const l of literals) {
    parts.push(code.slice(at, l.start));
    const body = code.slice(l.start, l.end);
    parts.push(body.length < 2 ? " ".repeat(body.length) : `"${body.slice(1, -1).replace(/[^\n]/g, " ")}"`);
    at = l.end;
  }
  parts.push(code.slice(at));
  const text = parts.join("").replace(/'(?:\\[^\n]{1,3}|[^'\\\n])'/g, (m) => `'${" ".repeat(m.length - 2)}'`);
  const directives: Directive[] = [];
  const out: string[] = [];
  let zero = 0;
  let from = 0;
  const re = /^[ \t]*#[ \t]*(\w*)((?:[^\n\\]|\\(?!\r?\n))*(?:\\\r?\n(?:[^\n\\]|\\(?!\r?\n))*)*)/gm;
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    const between = text.slice(from, m.index);
    out.push(zero > 0 ? blank(between) : between, blank(m[0]));
    from = m.index + m[0].length;
    const word = m[1] as string;
    if (word.startsWith("if")) {
      if (zero > 0) zero++;
      else if (word === "if" && /^\s*0\s*$/.test(m[2] as string)) zero = 1;
      else directives.push({ at: m.index, kind: "if" });
    } else if (word === "endif") {
      if (zero > 0) zero--;
      else directives.push({ at: m.index, kind: "endif" });
      // The "#else" of an "#if 0" is read as plain code, and its #endif has no "if" to close (ignored by blocks()).
    } else if (word === "else" || word === "elif") {
      if (zero === 1) zero = 0;
      else if (zero === 0) directives.push({ at: m.index, kind: "else" });
    }
  }
  const rest = text.slice(from);
  out.push(zero > 0 ? blank(rest) : rest);
  return { code: out.join(""), directives };
}

/** Closing offset of each "{": the branches of an #if start from the same nesting. */
function blocks(code: string, directives: readonly Directive[]): Map<number, number> {
  const out = new Map<number, number>();
  let stack: number[] = [];
  const saved: number[][] = [];
  let d = 0;
  const re = /[{}]/g;
  for (let m = re.exec(code); m !== null; m = re.exec(code)) {
    for (; d < directives.length && (directives[d] as Directive).at < m.index; d++) {
      const kind = (directives[d] as Directive).kind;
      if (kind === "if") saved.push([...stack]);
      else if (kind === "else") stack = [...(saved[saved.length - 1] ?? stack)];
      else saved.pop();
    }
    if (m[0] === "{") stack.push(m.index);
    else {
      const open = stack.pop();
      if (open !== undefined) out.set(open, m.index);
    }
  }
  return out;
}

const CLASS_HEAD =
  /\b(?:class|struct)\s+(?:(?:\w+\s*\([^()]*\)|\w+)\s+)*?([A-Za-z_]\w*)\s*(?:<[^{};]*>)?\s*(?:final\s*)?(?::(?!:)([\s\S]*))?$/;
const AFTER_PARAMS =
  /^\s*(?:(?:const|noexcept|override|final|volatile|mutable|&{1,2}|throw\s*\([^()]*\))\s*)*(?:->[\w\s:<>*&,]+)?$/;
const FUNCTION_NAME = /((?:[A-Za-z_]\w*\s*(?:<[^<>()]*>)?\s*::\s*)*)(~?\s*[A-Za-z_]\w*)\s*$/;
const NOT_A_FUNCTION = new Set(["if", "for", "while", "switch", "catch", "return", "sizeof", "do", "else"]);

function basesOf(text: string): string[] {
  const out: string[] = [];
  for (const p of splitArgs(text, 0, text.length)) {
    const name = typeName(
      text
        .slice(p.start, p.end)
        .replace(/\b(?:public|protected|private|virtual)\b/g, " ")
        .trim(),
    );
    if (name) out.push(name);
  }
  return out;
}

function paramsOf(code: string, start: number, end: number): CppParam[] {
  const out: CppParam[] = [];
  for (const p of splitArgs(code, start, end)) {
    const raw = code.slice(p.start, p.end);
    const eq = raw.search(/=/);
    const text = (eq < 0 ? raw : raw.slice(0, eq)).trim();
    if (text === "" || text === "void") continue;
    const m = /^([\s\S]*?[\s*&>])([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)*$/.exec(text);
    out.push({ name: m?.[2] ?? "", type: (m?.[1] ?? text).trim(), optional: eq >= 0 });
  }
  return out;
}

interface Head {
  cls: string | null;
  name: string;
  ret: string;
  open: number;
  close: number;
}

/** The function a text before "{" or ";" declares: the parameter list is the one the body or an initializer follows. */
function functionHead(code: string, start: number, end: number): Head | null {
  const groups: { open: number; close: number }[] = [];
  for (let i = start; i < end; i++) {
    if (code[i] !== "(") continue;
    const close = closing(code, i, end);
    if (close < 0) return null;
    groups.push({ open: i, close });
    i = close;
  }
  const after = (g: { close: number }) => code.slice(g.close + 1, end);
  const chosen =
    groups.find((g) => /^\s*(?:noexcept\s*)?:(?!:)/.test(after(g))) ??
    [...groups].reverse().find((g) => AFTER_PARAMS.test(after(g).replace(/=\s*(?:0|default|delete)\s*$/, "")));
  if (!chosen) return null;
  const before = code.slice(Math.max(start, chosen.open - 400), chosen.open);
  const m = FUNCTION_NAME.exec(before);
  if (!m) return null;
  const name = (m[2] as string).replace(/\s+/g, "");
  if (NOT_A_FUNCTION.has(name)) return null;
  const scopes = (m[1] as string)
    .replace(/<[^<>]*>/g, "")
    .split("::")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  const ret =
    /([\w:]+(?:\s*<[\s\S]*>)?[\s*&]*)$/.exec(before.slice(0, m.index).replace(/[\s\S]*[;{})]/, ""))?.[1] ?? "";
  return { cls: scopes[scopes.length - 1] ?? null, name, ret: ret.trim(), open: chosen.open, close: chosen.close };
}

const DECLARATION =
  /^((?:[A-Za-z_][\w:]*\s+)*?[A-Za-z_][\w:]*(?:\s*<[\s\S]*>)?[\s*&]+)([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)*((?:=|\{|\()[\s\S]*)?$/;

function declare(into: Map<string, CppField>, text: string): void {
  const clean = text
    .replace(/^\s*(?:(?:(?:public|protected|private|signals)\s*:(?!:)|[A-Z][A-Z0-9_]*\s*\([^()]*\))\s*)+/, "")
    .trim();
  if (/^(?:typedef|using|friend|return|template|goto|case|delete|throw|enum)\b/.test(clean)) return;
  const pieces = splitArgs(clean, 0, clean.length).map((p) => clean.slice(p.start, p.end));
  const m = DECLARATION.exec((pieces[0] ?? "").trim());
  if (!m) return;
  into.set(m[2] as string, { type: (m[1] as string).trim(), init: m[3] ?? "" });
  for (const more of pieces.slice(1)) {
    const n = /^[\s*&]*([A-Za-z_]\w*)/.exec(more)?.[1];
    if (n) into.set(n, { type: (m[1] as string).trim(), init: "" });
  }
}

export function readCpp(path: string, text: string): CppFileModel {
  const src = readSource(text, "cpp");
  const { code, directives } = mask(src.code, src.literals);
  const unit: CppUnit = { path, code, literals: src.literals, lineStarts: src.lineStarts };
  const model: CppFileModel = {
    unit,
    classes: [],
    functions: [],
    constants: new Map(),
    aliases: new Map(),
    globals: new Map(),
  };
  // Macros are read before their lines are blanked: a string constant, or a macro that declares an object of a class
  // and names it again (#define DBItemStaticUse DBItem oItem; oItem), which stands for that object.
  for (const m of src.code.matchAll(/^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+(.*)$/gm)) {
    const body = (m[2] as string).trim();
    if (/^(?:_T\s*\(\s*)?"[^"]*"\s*\)?$/.test(body)) {
      const lit = literalAt(src, m.index + m[0].indexOf('"', m[0].indexOf(m[1] as string)));
      if (lit) model.constants.set(m[1] as string, lit.value);
      continue;
    }
    const use = /^([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*;\s*([A-Za-z_]\w*)\s*;?$/.exec(body);
    if (use && use[2] === use[3]) model.aliases.set(m[1] as string, use[1] as string);
  }
  for (const m of code.matchAll(
    /\bconst\s+(?:char|std::string|CString)\b[\s*]*(?:const\s+)?(\w+)\s*(?:\[\s*\])?\s*=\s*"/g,
  )) {
    const lit = literalAt(src, m.index + m[0].length - 1);
    if (lit) model.constants.set(m[1] as string, lit.value);
  }
  for (const m of code.matchAll(
    /\btypedef\s+([\w:]+(?:\s*<[^;{}]*>)?[\s*&]+)(\w+)\s*;|\busing\s+(\w+)\s*=\s*([^;{}]+);/g,
  ))
    model.aliases.set((m[2] ?? m[3]) as string, ((m[1] ?? m[4]) as string).trim());

  const closes = blocks(code, directives);
  const scope = (start: number, end: number, cls: CppClass | null): void => {
    let from = start;
    const statement = (to: number) => {
      const t = code.slice(from, to);
      if (t.trim() === "") return;
      if (cls !== null && t.includes("(")) {
        const h = functionHead(code, from, to);
        if (h) {
          cls.methods.set(h.name, [...(cls.methods.get(h.name) ?? []), h.ret]);
          return;
        }
      }
      if (cls !== null) declare(cls.fields, t);
      else if (t.length < 400) {
        const vars = new Map<string, CppField>();
        declare(vars, t);
        for (const [n, f] of vars) if (!f.init.startsWith("(") || t.includes('"')) model.globals.set(n, f.type);
      }
    };
    for (let i = start; i < end; i++) {
      const c = code[i];
      if (c === ";") {
        statement(i);
        from = i + 1;
      } else if (c === "(") {
        const close = closing(code, i, end);
        if (close > 0) i = close;
      } else if (c === "}") from = i + 1;
      else if (c === "{") {
        const close = closes.get(i) ?? -1;
        // The other branch of an #if opened this body: what follows is read from here.
        if (close < 0 || close > end) {
          continue;
        }
        const head = code.slice(from, i);
        const flat = head.replace(/\btemplate\s*<[^{};]*?>\s*(?=class|struct|[\w:]+[\s*&]+[\w:]+)/g, (x) =>
          " ".repeat(x.length),
        );
        if (/\bnamespace\b[\w\s:]*$/.test(head) || /\bextern\s*"\s*"\s*$/.test(head)) {
          scope(i + 1, close, null);
          i = close;
          from = close + 1;
          continue;
        }
        if (/\benum\b[^()]*$/.test(head)) {
          i = close;
          continue;
        }
        const k = /\b(?:class|struct|union)\b[^();=]*$/.exec(
          flat.replace(/\b\w+\s*\([^()]*\)/g, (x) => "_".repeat(x.length)),
        );
        const m = k ? CLASS_HEAD.exec(k[0]) : null;
        if (k && m) {
          const info: CppClass = {
            name: m[1] as string,
            path,
            line: lineAt(src, from + k.index + m.index),
            bases: basesOf(m[2] ?? ""),
            fields: new Map(),
            methods: new Map(),
          };
          model.classes.push(info);
          scope(i + 1, close, info);
          i = close;
          // Declarators after the body (typedef struct {...} X;) are not read.
          const semi = code.indexOf(";", close);
          from = close + 1;
          if (semi > 0 && /^[\s\w*,]*$/.test(code.slice(close + 1, semi))) {
            i = semi;
            from = semi + 1;
          }
          continue;
        }
        // A brace initializer: of a variable (= {, name{) or in a constructor's initializer list.
        if (!head.includes("(") || /=\s*$/.test(head) || /\)\s*:(?!:)[\s\S]*[\w>]\s*$/.test(head)) {
          i = close;
          continue;
        }
        const h = functionHead(code, from, i);
        if (h) {
          model.functions.push({
            unit,
            cls: h.cls ?? cls?.name ?? null,
            name: h.name,
            ret: h.ret,
            params: paramsOf(code, h.open + 1, h.close),
            line: lineAt(src, h.open),
            start: i + 1,
            end: close,
          });
          if (cls !== null) cls.methods.set(h.name, [...(cls.methods.get(h.name) ?? []), h.ret]);
        }
        i = close;
        from = close + 1;
      }
    }
  };
  scope(0, code.length, null);
  return model;
}
