// A light reading of one Java file, enough for the batch reader: comments blanked, string contents masked so that
// braces and parentheses can be counted, the types with their body range, the imports, and the String constants. Not
// a parser: generics, lambdas and anonymous classes are only skipped over.

export interface JavaType {
  name: string;
  /** Outer.Inner for a nested type. */
  qualified: string;
  kind: "class" | "interface" | "enum" | "record";
  /** Offset of the declaration keyword, and of the braces of the body. */
  at: number;
  open: number;
  close: number;
  /** The text between the name and the body: extends and implements clauses. */
  header: string;
}

export interface JavaFile {
  path: string;
  /** The source with comments blanked (strings kept). */
  text: string;
  /** text with the contents of string and char literals blanked: structure only. */
  masked: string;
  pkg: string;
  /** Simple name -> fully qualified name, from single-type imports. */
  imports: Map<string, string>;
  /** Packages imported with .* */
  wildcards: string[];
  /** Static imports: member -> class FQCN, and classes imported with .* */
  staticMembers: Map<string, string>;
  staticWildcards: string[];
  types: JavaType[];
  /** FQCN of a type -> its String constants (name -> expression as written). */
  constants: Map<string, Map<string, string>>;
  lineAt(offset: number): number;
}

const blankRun = (s: string) => s.replace(/[^\n]/g, " ");

/** Comments blanked; returns the text and the masked text, both of the source's length. C++ has no text blocks. */
export function strip(source: string, textBlocks = true): { text: string; masked: string } {
  const text: string[] = [];
  const masked: string[] = [];
  let i = 0;
  const n = source.length;
  while (i < n) {
    const c = source[i] as string;
    const d = source[i + 1];
    if (c === "/" && d === "/") {
      let j = source.indexOf("\n", i);
      if (j < 0) j = n;
      const b = blankRun(source.slice(i, j));
      text.push(b);
      masked.push(b);
      i = j;
    } else if (c === "/" && d === "*") {
      let j = source.indexOf("*/", i + 2);
      j = j < 0 ? n : j + 2;
      const b = blankRun(source.slice(i, j));
      text.push(b);
      masked.push(b);
      i = j;
    } else if (textBlocks && c === '"' && source.startsWith('"""', i)) {
      let j = source.indexOf('"""', i + 3);
      j = j < 0 ? n : j + 3;
      text.push(source.slice(i, j));
      masked.push(`"""${blankRun(source.slice(i + 3, j - 3))}"""`);
      i = j;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && source[j] !== c && source[j] !== "\n") j += source[j] === "\\" ? 2 : 1;
      j = Math.min(j + 1, n);
      text.push(source.slice(i, j));
      masked.push(c + " ".repeat(Math.max(0, j - i - 2)) + (j - i >= 2 ? c : ""));
      i = j;
    } else {
      let j = i + 1;
      while (j < n && !"/\"'".includes(source[j] as string)) j++;
      const s = source.slice(i, j);
      text.push(s);
      masked.push(s);
      i = j;
    }
  }
  return { text: text.join(""), masked: masked.join("") };
}

/** Offset of the bracket that closes the one at `open` ("(" "{" "["), counted on masked text; -1 if none. */
export function closing(masked: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  const o = masked[open] as string;
  const c = pairs[o];
  if (c === undefined) return -1;
  let depth = 0;
  for (let i = open; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === o) depth++;
    else if (ch === c && --depth === 0) return i;
  }
  return -1;
}

export function lineIndex(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

export function readJava(path: string, source: string): JavaFile {
  const { text, masked } = strip(source);
  const pkg = /\bpackage\s+([\w.]+)\s*;/.exec(masked)?.[1] ?? "";
  const imports = new Map<string, string>();
  const wildcards: string[] = [];
  const staticMembers = new Map<string, string>();
  const staticWildcards: string[] = [];
  for (const m of masked.matchAll(/\bimport\s+(static\s+)?([\w.]+)(\.\*)?\s*;/g)) {
    const name = m[2] as string;
    if (m[1]) {
      if (m[3]) staticWildcards.push(name);
      else staticMembers.set(name.slice(name.lastIndexOf(".") + 1), name.slice(0, name.lastIndexOf(".")));
    } else if (m[3]) wildcards.push(name);
    else imports.set(name.slice(name.lastIndexOf(".") + 1), name);
  }
  const types: JavaType[] = [];
  for (const m of masked.matchAll(/\b(class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/g)) {
    const before = masked.slice(0, m.index).trimEnd();
    if (before.endsWith(".") || before.endsWith("@")) continue;
    const open = masked.indexOf("{", m.index);
    if (open < 0) continue;
    const semi = masked.indexOf(";", m.index);
    if (semi >= 0 && semi < open && m[1] !== "record") continue;
    const close = closing(masked, open);
    types.push({
      name: m[2] as string,
      qualified: m[2] as string,
      kind: m[1] as JavaType["kind"],
      at: m.index ?? 0,
      open,
      close: close < 0 ? masked.length : close,
      header: masked.slice((m.index ?? 0) + m[0].length, open),
    });
  }
  for (const t of types) {
    const outer = types.filter((o) => o !== t && o.open < t.at && t.close <= o.close).sort((a, b) => a.open - b.open);
    t.qualified = [...outer.map((o) => o.name), t.name].join(".");
  }
  const constants = new Map<string, Map<string, string>>();
  for (const m of masked.matchAll(
    /((?:\b(?:public|private|protected|static|final)\s+)*)String\s+([A-Za-z_$][\w$]*)\s*=/g,
  )) {
    const at = m.index ?? 0;
    const owner = innermostType(types, at);
    if (owner === null) continue;
    const mods = m[1] ?? "";
    const isConstant = owner.kind === "interface" || (/\bstatic\b/.test(mods) && /\bfinal\b/.test(mods));
    if (!isConstant) continue;
    const start = at + m[0].length;
    const end = endOfExpression(masked, start);
    const fqcn = pkg === "" ? owner.qualified : `${pkg}.${owner.qualified}`;
    const table = constants.get(fqcn) ?? new Map<string, string>();
    table.set(m[2] as string, text.slice(start, end).trim());
    constants.set(fqcn, table);
  }
  return {
    path,
    text,
    masked,
    pkg,
    imports,
    wildcards,
    staticMembers,
    staticWildcards,
    types,
    constants,
    lineAt: lineIndex(text),
  };
}

/** End of an expression starting at `start`: the first top-level ";" or "," or closing bracket. */
function endOfExpression(masked: string, start: number): number {
  let depth = 0;
  for (let i = start; i < masked.length; i++) {
    const c = masked[i];
    if (c === "(" || c === "{" || c === "[") depth++;
    else if (c === ")" || c === "}" || c === "]") {
      if (depth === 0) return i;
      depth--;
    } else if ((c === ";" || c === ",") && depth === 0) return i;
  }
  return masked.length;
}

export function innermostType(types: readonly JavaType[], offset: number): JavaType | null {
  let best: JavaType | null = null;
  for (const t of types) if (t.open < offset && offset < t.close && (best === null || t.open > best.open)) best = t;
  return best;
}

/** The type declared at an offset (its keyword), for an annotation on a type. */
export function typeAt(types: readonly JavaType[], offset: number): JavaType | null {
  return types.find((t) => t.at === offset) ?? null;
}

/** Splits a list of arguments at top-level commas (text and masked of the same range). */
export function splitArgs(text: string, masked: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i];
    if (c === "(" || c === "{" || c === "[" || c === "<") depth++;
    else if (c === ")" || c === "}" || c === "]" || c === ">") depth--;
    else if (c === "," && depth === 0) {
      out.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  const last = text.slice(from).trim();
  if (last !== "" || out.length > 0) out.push(last);
  return out;
}

export interface Annotation {
  name: string;
  at: number;
  /** Offset just after the annotation (after its closing parenthesis when it has arguments). */
  end: number;
  /** name -> expression as written; a single unnamed argument is "value". */
  args: Map<string, string>;
  /** The raw argument text. */
  raw: string;
}

/** The annotations of the given simple names in the file, with their arguments. */
export function annotations(f: JavaFile, names: readonly string[]): Annotation[] {
  const out: Annotation[] = [];
  const re = new RegExp(`@(?:[\\w.]+\\.)?(${names.join("|")})\\b`, "g");
  for (const m of f.masked.matchAll(re)) {
    const at = m.index ?? 0;
    let end = at + m[0].length;
    const args = new Map<string, string>();
    let raw = "";
    const open = /^\s*\(/.exec(f.masked.slice(end));
    if (open) {
      const o = end + open[0].length - 1;
      const c = closing(f.masked, o);
      if (c > o) {
        raw = f.text.slice(o + 1, c);
        for (const a of splitArgs(raw, f.masked.slice(o + 1, c))) {
          const named = /^([A-Za-z_]\w*)\s*=(?!=)\s*([\s\S]*)$/.exec(a);
          if (named) args.set(named[1] as string, (named[2] as string).trim());
          else if (a !== "") args.set("value", a);
        }
        end = c + 1;
      }
    }
    out.push({ name: m[1] as string, at, end, args, raw });
  }
  return out;
}

export interface Target {
  kind: "method" | "type";
  name: string;
  /** Offset of the method name or of the type keyword. */
  at: number;
}

/** What an annotation that ends at `from` is put on: the next method or type declaration. */
export function annotatedTarget(f: JavaFile, from: number): Target | null {
  let i = from;
  const m = f.masked;
  for (;;) {
    while (i < m.length && /[\s,})\]]/.test(m[i] as string)) i++;
    if (m[i] !== "@") break;
    const a = /^@[\w.]+/.exec(m.slice(i));
    if (!a) break;
    i += a[0].length;
    const p = /^\s*\(/.exec(m.slice(i));
    if (p) {
      const c = closing(m, i + p[0].length - 1);
      if (c < 0) break;
      i = c + 1;
    }
  }
  const rest = m.slice(i, i + 2000);
  const decl = /^[\s\w<>[\],.?&$]*?\b(class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/d.exec(rest);
  const method = /^[\s\w<>[\],.?&$]*?\b([A-Za-z_$][\w$]*)\s*\(/d.exec(rest);
  if (decl?.indices && (!method || decl[0].length <= method[0].length))
    return { kind: "type", name: decl[2] as string, at: i + (decl.indices[1] as [number, number])[0] };
  if (method?.indices)
    return { kind: "method", name: method[1] as string, at: i + (method.indices[1] as [number, number])[0] };
  return null;
}

/** Methods of a type named `name`: offsets of the name, within the type's body. */
export function methodsNamed(f: JavaFile, t: JavaType, name: string): number[] {
  const out: number[] = [];
  const body = f.masked.slice(t.open, t.close);
  for (const m of body.matchAll(new RegExp(`\\b${name}\\s*\\(`, "g"))) {
    const at = t.open + (m.index ?? 0);
    const before = f.masked.slice(Math.max(0, at - 200), at);
    // A declaration, not a call: preceded by a type (an identifier or a closing generic/array), not by "." or "new".
    if (!/[\w>\]]\s+$/.test(before) || /(\.|\bnew|\breturn|=)\s*$/.test(before)) continue;
    // and followed by a body or a throws clause, not by ";" right after the parameters (a call statement)
    const close = closing(f.masked, f.masked.indexOf("(", at));
    const after = f.masked.slice(close + 1, close + 200);
    if (!/^\s*(throws\b[^;{]*)?\{/.test(after)) continue;
    if (innermostType(f.types, at) !== t) continue;
    out.push(at);
  }
  return out;
}

export function fqcnOf(f: JavaFile, t: JavaType): string {
  return f.pkg === "" ? t.qualified : `${f.pkg}.${t.qualified}`;
}

/** The fully qualified names a type name written in this file may stand for, most likely first. */
export function candidatesOf(f: JavaFile, written: string): string[] {
  const head = written.split(".")[0] as string;
  const tail = written.slice(head.length);
  const out: string[] = [];
  const own = f.types.find((t) => t.name === head);
  if (own) out.push(fqcnOf(f, own) + tail);
  const imported = f.imports.get(head);
  if (imported) out.push(imported + tail);
  out.push(f.pkg === "" ? written : `${f.pkg}.${written}`);
  for (const w of f.wildcards) out.push(`${w}.${written}`);
  out.push(written);
  return [...new Set(out)];
}
