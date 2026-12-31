// A light reader of Groovy source: the classes, and the methods of a class or the top-level defs of a script, with
// their first and last lines. CodeGraph 1.6.2 reads no Groovy; this is not a Groovy parser. It blanks the comments and
// the strings, counts braces, and reads a declaration from the statement in front of a "{": "class X", "def name(",
// "static def name(", a typed method "String name(". What it does not read is not guessed: a closure bound to a name
// (def f = { ... }), a method with no body (an interface's), the members of an anonymous class, a field.

export type SymbolKind = "class" | "interface" | "enum" | "trait" | "method" | "function";

export interface GroovySymbol {
  kind: SymbolKind;
  name: string;
  /** "<package>::<Class>[::<method>]" as the technical graph writes Java; a script's def has no class. */
  qualifiedName: string;
  /** Index in `symbols` of the class that holds a method or a nested class; null for a symbol of the file. */
  parent: number | null;
  startLine: number;
  endLine: number;
  /** The declaration as written, white space collapsed. */
  signature: string;
  returnType: string | null;
  visibility: "public" | "protected" | "private" | null;
  isStatic: boolean;
}

export interface GroovyFile {
  package: string | null;
  symbols: GroovySymbol[];
  lines: number;
  /** Braces that never closed or never opened: the reader's line ranges of the symbols near them are approximate. */
  unbalanced: number;
}

// -----------------------------------------------------------------------------------------------------------------
// Comments and strings

const SLASHY_AFTER = new Set(["", "(", ",", "=", "~", "!", "&", "|", "{", ";", ":", "?", "["]);

/** The source with the comments and the contents of the strings replaced by spaces; every newline stays. */
export function blank(src: string): string {
  const out: string[] = [];
  const n = src.length;
  let i = 0;
  let prev = "";
  const space = (s: string) => out.push(s.replace(/[^\n]/g, " "));
  while (i < n) {
    const c = src[i] as string;
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      let j = src.indexOf("\n", i);
      if (j < 0) j = n;
      space(src.slice(i, j));
      i = j;
      continue;
    }
    if (c === "/" && d === "*") {
      const j = src.indexOf("*/", i + 2);
      const end = j < 0 ? n : j + 2;
      space(src.slice(i, end));
      i = end;
      continue;
    }
    if ((c === "'" || c === '"') && src.startsWith(c.repeat(3), i)) {
      const j = src.indexOf(c.repeat(3), i + 3);
      const end = j < 0 ? n : j + 3;
      space(src.slice(i, end));
      i = end;
      prev = c;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      let braces = 0;
      while (j < n) {
        const x = src[j] as string;
        if (x === "\\") {
          j += 2;
          continue;
        }
        if (c === '"' && x === "$" && src[j + 1] === "{") {
          braces++;
          j += 2;
          continue;
        }
        if (braces > 0) {
          if (x === '"' || x === "'") {
            // A string inside ${...}: its braces are not the expression's.
            j++;
            while (j < n && src[j] !== x && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
            j++;
            continue;
          }
          if (x === "{") braces++;
          else if (x === "}") braces--;
          j++;
          continue;
        }
        if (x === c || x === "\n") break;
        j++;
      }
      const end = src[j] === c ? j + 1 : j;
      space(src.slice(i, end));
      i = end;
      prev = c;
      continue;
    }
    if (c === "/" && SLASHY_AFTER.has(prev)) {
      // A slashy string, when it closes on the same line; else a division the reader does not care about.
      let j = i + 1;
      while (j < n && src[j] !== "/" && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      if (src[j] === "/" && j > i + 1) {
        space(src.slice(i, j + 1));
        i = j + 1;
        prev = '"';
        continue;
      }
    }
    out.push(c);
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out.join("");
}

// -----------------------------------------------------------------------------------------------------------------
// Declarations

const MODIFIER = /^(public|protected|private|static|final|abstract|synchronized|native|transient|strictfp|default)\s+/;
const ANNOTATION = /^@[\w.]+(?:\s*\([^()]*\))?\s*/;
const TYPE = String.raw`[\w.$]+(?:\s*<[^()<>]*(?:<[^()<>]*>[^()<>]*)*>)?(?:\s*\[\s*\])*`;
const TYPED_NAME = new RegExp(String.raw`^(${TYPE})\s+(\w+)\s*\(`);
const BARE_NAME = /^(\w+)\s*\(/;
const NOT_A_TYPE = new Set([
  "return",
  "new",
  "throw",
  "else",
  "assert",
  "case",
  "import",
  "package",
  "in",
  "instanceof",
]);
const NOT_A_NAME = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "synchronized",
  "try",
  "else",
  "return",
  "new",
  "super",
  "this",
  "assert",
  "throw",
]);

interface Declaration {
  kind: SymbolKind;
  name: string;
  signature: string;
  returnType: string | null;
  visibility: "public" | "protected" | "private" | null;
  isStatic: boolean;
}

/** The index of the parenthesis that closes the one at `open`, or -1. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return i;
  }
  return -1;
}

/** What the statement in front of a "{" declares in a class body or at the top of a script; null for anything else. */
export function declarationOf(statement: string, inClass: string | null): Declaration | null {
  let t = statement.replace(/\s+/g, " ").trim();
  const mods: string[] = [];
  for (;;) {
    const a = ANNOTATION.exec(t);
    if (a) {
      t = t.slice(a[0].length);
      continue;
    }
    const m = MODIFIER.exec(t);
    if (!m) break;
    mods.push(m[1] as string);
    t = t.slice(m[0].length);
  }
  const visibility = (["public", "protected", "private"] as const).find((v) => mods.includes(v)) ?? null;
  const isStatic = mods.includes("static");
  const kindOf = /^(class|interface|enum|trait)\s+(\w+)/.exec(t);
  if (kindOf) {
    return {
      kind: kindOf[1] as SymbolKind,
      name: kindOf[2] as string,
      signature: statement.replace(/\s+/g, " ").trim(),
      returnType: null,
      visibility,
      isStatic,
    };
  }
  let name: string;
  let returnType: string | null = null;
  let afterName: number;
  const typed = TYPED_NAME.exec(t);
  const bare = BARE_NAME.exec(t);
  if (typed && !NOT_A_TYPE.has(typed[1] as string)) {
    name = typed[2] as string;
    returnType = typed[1] === "def" ? null : (typed[1] as string);
    afterName = typed[0].length - 1;
  } else if (bare && mods.length > 0) {
    name = bare[1] as string;
    afterName = bare[0].length - 1;
  } else return null;
  if (NOT_A_NAME.has(name) || name === inClass) return null;
  const end = closing(t, afterName);
  if (end < 0 || !/^\s*(throws [\w.$, ]+)?\s*$/.test(t.slice(end + 1))) return null;
  return {
    kind: inClass === null ? "function" : "method",
    name,
    signature: t,
    returnType,
    visibility,
    isStatic,
  };
}

interface Frame {
  /** "script": the top of the file; "class": a class body; "block": anything else, whose content is not read. */
  kind: "script" | "class" | "block";
  symbol: number | null;
  className: string | null;
  qualifiedName: string | null;
  statement: string;
  statementLine: number;
  /** The last complete statement of the line before, for a brace on a line of its own. */
  previous: { text: string; line: number } | null;
  paren: number;
}

const frame = (kind: Frame["kind"], symbol: number | null, className: string | null, qn: string | null): Frame => ({
  kind,
  symbol,
  className,
  qualifiedName: qn,
  statement: "",
  statementLine: 0,
  previous: null,
  paren: 0,
});

export function readGroovy(source: string): GroovyFile {
  const text = blank(source);
  const pkg = /^\s*package\s+([\w.]+)/m.exec(text)?.[1] ?? null;
  const symbols: GroovySymbol[] = [];
  const stack: Frame[] = [frame("script", null, null, null)];
  let unbalanced = 0;
  let line = 1;
  const top = () => stack[stack.length - 1] as Frame;
  const endStatement = (f: Frame) => {
    f.statement = "";
    f.previous = null;
  };
  const closeStatementAtNewline = (f: Frame) => {
    if (f.paren > 0 || f.statement.trim() === "") return;
    // A header continued on the next line (class A / extends B) is one statement.
    if (f.previous && /^(extends|implements|throws)\b/.test(f.statement.trim())) f.previous.text += ` ${f.statement}`;
    else f.previous = { text: f.statement, line: f.statementLine };
    f.statement = "";
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    const f = top();
    if (c === "\n") {
      closeStatementAtNewline(f);
      if (f.paren > 0) f.statement += " ";
      line++;
      continue;
    }
    if (c === "{") {
      let child = frame("block", null, null, null);
      if ((f.kind === "script" || f.kind === "class") && f.paren === 0) {
        let stmt = f.statement.trim();
        let start = f.statementLine;
        if (stmt === "" && f.previous) {
          stmt = f.previous.text.trim();
          start = f.previous.line;
        } else if (f.previous && /^(extends|implements)\b/.test(stmt)) {
          stmt = `${f.previous.text.trim()} ${stmt}`;
          start = f.previous.line;
        }
        const d = stmt === "" ? null : declarationOf(stmt, f.className);
        if (d !== null) {
          const container = f.qualifiedName;
          const base = pkg === null ? d.name : `${pkg}::${d.name}`;
          const qualifiedName =
            d.kind === "method" ? `${container}::${d.name}` : container === null ? base : `${container}::${d.name}`;
          symbols.push({
            kind: d.kind,
            name: d.name,
            qualifiedName,
            parent: f.symbol,
            startLine: start,
            endLine: line,
            signature: d.signature.slice(0, 300),
            returnType: d.returnType,
            visibility: d.visibility,
            isStatic: d.isStatic,
          });
          const index = symbols.length - 1;
          child =
            d.kind === "method" || d.kind === "function"
              ? frame("block", index, null, null)
              : frame("class", index, d.name, qualifiedName);
        }
      }
      endStatement(f);
      stack.push(child);
      continue;
    }
    if (c === "}") {
      if (stack.length === 1) {
        unbalanced++;
        continue;
      }
      const closed = stack.pop() as Frame;
      if (closed.symbol !== null) (symbols[closed.symbol] as GroovySymbol).endLine = line;
      endStatement(top());
      continue;
    }
    if (c === ";" && f.paren === 0) {
      endStatement(f);
      continue;
    }
    if (c === "(" || c === "[") f.paren++;
    else if ((c === ")" || c === "]") && f.paren > 0) f.paren--;
    if (f.statement === "" && /\s/.test(c)) continue;
    if (f.statement === "") f.statementLine = line;
    f.statement += c;
  }
  // Frames still open at the end of the file: their symbols end on the last line.
  for (let k = stack.length - 1; k > 0; k--) {
    unbalanced++;
    const s = (stack[k] as Frame).symbol;
    if (s !== null) (symbols[s] as GroovySymbol).endLine = line;
  }
  return { package: pkg, symbols, lines: source.split("\n").length - (source.endsWith("\n") ? 1 : 0), unbalanced };
}
