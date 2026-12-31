// A light reader of Java sources, shared by producers/web-ui and producers/transaction-engine: the package, the
// imports, the top-level types with their annotations, fields, string constants and methods (name, lines,
// annotations, body), and the string literals with their lines. A reader, not a compiler: comments are blanked,
// string literals are kept, and what it cannot follow (nested types, lambdas as members) is left out, never guessed.
// Its lines are 1-based, as CodeGraph's; a method starts at its first annotation or modifier, as tree-sitter's
// method_declaration does.

export interface JavaAnnotation {
  /** Simple or qualified name, without "@". */
  name: string;
  /** The text between the parentheses, strings intact; "" when there are none. */
  args: string;
  line: number;
}

export interface JavaLiteral {
  value: string;
  /** Offset of the opening quote in the file text. */
  offset: number;
  line: number;
}

export interface JavaMethod {
  name: string;
  /** Line of the name. */
  line: number;
  /** First line of the declaration (its first annotation or modifier). */
  startLine: number;
  endLine: number;
  annotations: JavaAnnotation[];
  /** Modifier keywords of the declaration (public, static, abstract, default...), in the order written. */
  modifiers: string[];
  /** Simple name of the return type, without generics, arrays or package ("" for a constructor, "void"). */
  returnType: string;
  /** The body between its braces, strings intact and comments blanked; "" for an abstract method. */
  body: string;
  /** Offset of the body's first character in the file text. */
  bodyOffset: number;
}

export interface JavaField {
  name: string;
  type: string;
  line: number;
  isStatic: boolean;
  isFinal: boolean;
  /** The value when the initializer is one string literal. */
  stringValue: string | null;
}

export type JavaTypeKind = "class" | "interface" | "enum" | "record" | "annotation";

export interface JavaType {
  name: string;
  kind: JavaTypeKind;
  /** Line of the name. */
  line: number;
  startLine: number;
  endLine: number;
  annotations: JavaAnnotation[];
  extendsName: string | null;
  implementsNames: string[];
  fields: JavaField[];
  methods: JavaMethod[];
}

export interface JavaFile {
  pkg: string | null;
  imports: string[];
  types: JavaType[];
  literals: JavaLiteral[];
  /** Comments blanked (newlines kept), strings intact: offsets are those of the file text. */
  code: string;
  lineStarts: number[];
}

const CONTROL = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "synchronized",
  "return",
  "new",
  "else",
  "try",
  "do",
]);
const KIND_WORDS: Record<string, JavaTypeKind> = {
  class: "class",
  interface: "interface",
  enum: "enum",
  record: "record",
  "@interface": "annotation",
};

function lineStartsOf(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

/** 1-based line of an offset. */
export function lineOf(lineStarts: readonly number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((lineStarts[mid] as number) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", "0": "\0", s: " " };

/**
 * Comments blanked in `code`; in `masked` the insides of string and char literals are blanked too, so that braces
 * and semicolons in strings never count. Literal values are collected with their offsets.
 */
function lex(text: string): { code: string; masked: string; literals: { value: string; offset: number }[] } {
  const code = text.split("");
  const masked = text.split("");
  const literals: { value: string; offset: number }[] = [];
  const blank = (arr: string[], from: number, to: number) => {
    for (let k = from; k < to; k++) if (arr[k] !== "\n" && arr[k] !== "\r") arr[k] = " ";
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (c === "/" && n === "/") {
      const end = text.indexOf("\n", i);
      const stop = end < 0 ? text.length : end;
      blank(code, i, stop);
      blank(masked, i, stop);
      i = stop;
    } else if (c === "/" && n === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? text.length : end + 2;
      blank(code, i, stop);
      blank(masked, i, stop);
      i = stop;
    } else if (c === '"' && text.startsWith('"""', i)) {
      const end = text.indexOf('"""', i + 3);
      const stop = end < 0 ? text.length : end + 3;
      literals.push({ value: text.slice(i + 3, end < 0 ? text.length : end).replace(/^[ \t]*\r?\n/, ""), offset: i });
      blank(masked, i + 3, Math.max(i + 3, stop - 3));
      i = stop;
    } else if (c === '"' || c === "'") {
      let k = i + 1;
      let value = "";
      while (k < text.length && text[k] !== c && text[k] !== "\n") {
        if (text[k] === "\\" && k + 1 < text.length) {
          const e = text[k + 1] as string;
          value += ESCAPES[e] ?? e;
          k += 2;
        } else {
          value += text[k];
          k++;
        }
      }
      if (c === '"') literals.push({ value, offset: i });
      blank(masked, i + 1, k);
      i = k + 1;
    } else i++;
  }
  return { code: code.join(""), masked: masked.join(""), literals };
}

/** Offset of the brace that closes the one at `open`, in masked text; the text length when it is not closed. */
function closing(masked: string, open: number): number {
  let depth = 0;
  for (let k = open; k < masked.length; k++) {
    const c = masked[k];
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return k;
    }
  }
  return masked.length;
}

const ANNOTATION = /@([A-Za-z_][\w.]*)\s*(\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))?/g;

function annotationsIn(code: string, from: number, to: number, lineStarts: readonly number[]): JavaAnnotation[] {
  const out: JavaAnnotation[] = [];
  const text = code.slice(from, to);
  for (const m of text.matchAll(ANNOTATION)) {
    if (m[1] === "interface") continue;
    out.push({
      name: m[1] as string,
      args: m[2] ? (m[2] as string).slice(1, -1).trim() : "",
      line: lineOf(lineStarts, from + (m.index ?? 0)),
    });
  }
  return out;
}

/** The header without its annotations: what remains is modifiers, a type and a name (or a signature). */
function withoutAnnotations(header: string): string {
  return header.replace(ANNOTATION, (m) => " ".repeat(m.length));
}

function firstNonSpace(text: string, from: number, to: number): number {
  for (let k = from; k < to; k++) if (!/\s/.test(text[k] as string)) return k;
  return to;
}

const SIGNATURE = /([A-Za-z_$][\w$]*)\s*\(([^()]|\([^()]*\))*\)\s*(throws\s+[\w$.<>,\s]+)?\s*$/;

const MODIFIER_WORDS = new Set([
  "public",
  "protected",
  "private",
  "static",
  "final",
  "abstract",
  "default",
  "synchronized",
  "native",
  "strictfp",
]);

/** The modifiers and the return type of a method, from what precedes its name ("public static List<String> "). */
function headOf(prefix: string): { modifiers: string[]; returnType: string } {
  const modifiers: string[] = [];
  let rest = prefix
    .replace(/\b[a-z]+\b/g, (w) => {
      if (!MODIFIER_WORDS.has(w)) return w;
      modifiers.push(w);
      return " ";
    })
    .trim();
  if (rest.startsWith("<")) {
    // Type parameters of a generic method: "<T extends X<Y>> T".
    let depth = 0;
    for (let k = 0; k < rest.length; k++) {
      if (rest[k] === "<") depth++;
      else if (rest[k] === ">" && --depth === 0) {
        rest = rest.slice(k + 1).trim();
        break;
      }
    }
  }
  const base = rest
    .replace(/<[\s\S]*$/, "")
    .replace(/\[\s*\]/g, "")
    .trim();
  return { modifiers, returnType: base.slice(base.lastIndexOf(".") + 1) };
}

/** Members of a type body (between `open` and `close`, the body's braces). */
function readMembers(
  src: { code: string; masked: string; lineStarts: number[] },
  open: number,
  close: number,
  kind: JavaTypeKind,
): { fields: JavaField[]; methods: JavaMethod[] } {
  const { code, masked, lineStarts } = src;
  const fields: JavaField[] = [];
  const methods: JavaMethod[] = [];
  let start = open + 1;
  let k = open + 1;
  // Enum constants come first, up to the first ";" at member level: skipped.
  if (kind === "enum") {
    let depth = 0;
    for (; k < close; k++) {
      const c = masked[k];
      if (c === "(" || c === "{") depth++;
      else if (c === ")" || c === "}") depth--;
      else if (c === ";" && depth === 0) {
        k++;
        break;
      }
    }
    start = k;
  }
  while (k < close) {
    const c = masked[k];
    if (c === "{") {
      const end = closing(masked, k);
      const header = masked.slice(start, k);
      const bare = withoutAnnotations(header);
      const sig = SIGNATURE.exec(bare);
      const isType = /\b(class|interface|enum|record)\s+[A-Za-z_$]/.test(bare);
      const isField = /=\s*[^=]*$/.test(bare) && !sig;
      if (sig && !CONTROL.has(sig[1] as string) && !isType) {
        const nameOffset = start + (sig.index ?? 0);
        const declStart = firstNonSpace(masked, start, k);
        methods.push({
          name: sig[1] as string,
          line: lineOf(lineStarts, nameOffset),
          startLine: lineOf(lineStarts, declStart),
          endLine: lineOf(lineStarts, end),
          // Annotations of the method itself, not those of its parameters.
          annotations: annotationsIn(code, start, nameOffset, lineStarts),
          ...headOf(bare.slice(0, sig.index)),
          body: code.slice(k + 1, end),
          bodyOffset: k + 1,
        });
      } else if (isField) {
        // An initializer that opens a brace (an array initializer, an anonymous class): the field ends at ";".
        const semi = masked.indexOf(";", end);
        const stop = semi < 0 || semi > close ? end : semi;
        const f = readField(code.slice(start, stop), start, lineStarts);
        if (f) fields.push(f);
        k = stop + 1;
        start = k;
        continue;
      }
      k = end + 1;
      start = k;
      continue;
    }
    if (c === ";") {
      const header = masked.slice(start, k);
      const bare = withoutAnnotations(header);
      const sig = SIGNATURE.exec(bare);
      if (sig && !/=/.test(bare.slice(0, sig.index)) && !CONTROL.has(sig[1] as string)) {
        // A method without a body (an interface or abstract method).
        const declStart = firstNonSpace(masked, start, k);
        const nameOffset = start + (sig.index ?? 0);
        methods.push({
          name: sig[1] as string,
          line: lineOf(lineStarts, nameOffset),
          startLine: lineOf(lineStarts, declStart),
          endLine: lineOf(lineStarts, k),
          annotations: annotationsIn(code, start, nameOffset, lineStarts),
          ...headOf(bare.slice(0, sig.index)),
          body: "",
          bodyOffset: k,
        });
      } else if (bare.trim() !== "") {
        const f = readField(code.slice(start, k), start, lineStarts);
        if (f) fields.push(f);
      }
      k++;
      start = k;
      continue;
    }
    k++;
  }
  return { fields, methods };
}

function readField(stmt: string, offset: number, lineStarts: readonly number[]): JavaField | null {
  const bare = withoutAnnotations(stmt);
  const eq = bare.indexOf("=");
  const left = eq >= 0 ? bare.slice(0, eq) : bare;
  const m = /([\w$.<>[\],?\s]+?)\s+([A-Za-z_$][\w$]*)\s*$/.exec(left.trim());
  if (!m) return null;
  const type = (m[1] as string).trim().split(/\s+/).pop() ?? "";
  const name = m[2] as string;
  const init = eq >= 0 ? stmt.slice(eq + 1).trim() : "";
  const lit = /^"((?:[^"\\]|\\.)*)"$/.exec(init);
  const nameAt = offset + left.lastIndexOf(name);
  return {
    name,
    type,
    line: lineOf(lineStarts, nameAt),
    isStatic: /\bstatic\b/.test(left),
    isFinal: /\bfinal\b/.test(left),
    stringValue: lit ? (lit[1] as string).replace(/\\(.)/g, (_, e: string) => ESCAPES[e] ?? e) : null,
  };
}

const TYPE_HEADER = /\b(class|interface|enum|record|@interface)\s+([A-Za-z_$][\w$]*)/;

/** Reads one Java source file. */
export function readJava(text: string): JavaFile {
  const { code, masked, literals: raw } = lex(text);
  const lineStarts = lineStartsOf(text);
  const pkg = /^\s*package\s+([\w.]+)\s*;/m.exec(masked)?.[1] ?? null;
  const imports: string[] = [];
  for (const m of masked.matchAll(/^\s*import\s+(static\s+)?([\w.]+(?:\.\*)?)\s*;/gm)) {
    if (!m[1]) imports.push(m[2] as string);
  }
  const types: JavaType[] = [];
  let start = 0;
  for (let k = 0; k < masked.length; k++) {
    const c = masked[k];
    if (c === ";") start = k + 1;
    else if (c === "{") {
      const end = closing(masked, k);
      const header = masked.slice(start, k);
      const bare = withoutAnnotations(header);
      const t = TYPE_HEADER.exec(bare);
      if (t) {
        const kind = KIND_WORDS[t[1] as string] as JavaTypeKind;
        const ext = /\bextends\s+([\w$.]+)/.exec(bare.slice(t.index))?.[1] ?? null;
        const impl = /\bimplements\s+([\w$.,\s<>]+)$/.exec(bare.slice(t.index).trim())?.[1] ?? "";
        const { fields, methods } = readMembers({ code, masked, lineStarts }, k, end, kind);
        types.push({
          name: t[2] as string,
          kind,
          line: lineOf(lineStarts, start + (t.index ?? 0) + (t[0] as string).lastIndexOf(t[2] as string)),
          startLine: lineOf(lineStarts, firstNonSpace(masked, start, k)),
          endLine: lineOf(lineStarts, end),
          annotations: annotationsIn(code, start, k, lineStarts),
          extendsName: kind === "interface" ? null : ext,
          implementsNames: impl
            .split(",")
            .map((s) => s.replace(/<.*$/, "").trim())
            .filter((s) => s !== ""),
          fields,
          methods,
        });
      }
      k = end;
      start = end + 1;
    }
  }
  return {
    pkg,
    imports,
    types,
    literals: raw.map((l) => ({ ...l, line: lineOf(lineStarts, l.offset) })),
    code,
    lineStarts,
  };
}

/** The string literals between two offsets of the file. */
export function literalsBetween(file: JavaFile, from: number, to: number): JavaLiteral[] {
  return file.literals.filter((l) => l.offset >= from && l.offset < to);
}

/** Fully qualified name of a top-level type of the file. */
export function fqnOf(file: Pick<JavaFile, "pkg">, typeName: string): string {
  return file.pkg ? `${file.pkg}.${typeName}` : typeName;
}

/** The CodeGraph 1.6.2 qualified name of a Java type or member: "<package>::<Type>[::<member>]". */
export function codegraphQualifiedName(pkg: string | null, typeName: string, member?: string): string {
  const base = pkg ? `${pkg}::${typeName}` : typeName;
  return member === undefined ? base : `${base}::${member}`;
}

/** The first string literal of an annotation's arguments, or of its value=/path= attribute; null if none. */
export function annotationValues(args: string, names: readonly string[] = ["value", "path"]): string[] {
  for (const name of names) {
    const m = new RegExp(`\\b${name}\\s*=\\s*(\\{[^}]*\\}|"(?:[^"\\\\]|\\\\.)*")`).exec(args);
    if (m) return stringsIn(m[1] as string);
  }
  // The single positional value: "x" or {"a", "b"} before any name=.
  const positional = /^\s*(\{[^}]*\}|"(?:[^"\\]|\\.)*")/.exec(args);
  return positional ? stringsIn(positional[1] as string) : [];
}

function stringsIn(text: string): string[] {
  return [...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1] as string);
}
