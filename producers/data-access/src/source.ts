// Lexical reading of C, C++, Pro*C and Java sources: comments blanked (newlines kept, so offsets and lines survive),
// string literals collected and grouped when adjacent (C concatenation), EXEC SQL statements, and the functions a
// file defines at top level. A reader, not a compiler: what it cannot follow is counted, never guessed.

export type Language = "c" | "cpp" | "proc" | "java";

export interface Literal {
  /** Value with escapes and line splices resolved. */
  value: string;
  start: number;
  end: number;
  line: number;
  endLine: number;
  raw: boolean;
}

/** Adjacent literals ("a" "b", or Java "a" + "b") form one text; offsets map back to source lines. */
export interface LiteralGroup {
  value: string;
  start: number;
  end: number;
  line: number;
  endLine: number;
  /** Value offset at which each piece starts, with the source line of that offset. */
  pieces: { offset: number; line: number; text: string }[];
  /** A non-literal operand is concatenated with "+" before or after the group (Java, std::string). */
  concatenated: boolean;
  /** The first literal is an annotation argument (Java @NamedQuery, @Table...). */
  inAnnotation: boolean;
}

export interface SourceText {
  text: string;
  /** Same length as text: comments replaced by spaces, newlines kept. */
  code: string;
  literals: Literal[];
  lineStarts: number[];
}

export interface ExecSql {
  /** Text after "EXEC SQL" up to the terminating ";" (or END-EXEC), comments blanked. */
  text: string;
  start: number;
  end: number;
  line: number;
  endLine: number;
  /** First word, upper case (SELECT, DECLARE, EXECUTE, ...). */
  verb: string;
}

export interface FunctionDef {
  name: string;
  line: number;
  endLine: number;
}

function lineStartsOf(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

/** 1-based line of an offset. */
export function lineAt(src: Pick<SourceText, "lineStarts">, offset: number): number {
  const s = src.lineStarts;
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((s[mid] as number) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", "0": "\0", "\\": "\\", "'": "'", '"': '"' };

/**
 * Blanks comments and collects string literals. C++ raw strings R"d(...)d" are read when the language allows them;
 * a backslash-newline inside a literal is a line splice (removed from the value).
 */
export function readSource(text: string, language: Language): SourceText {
  const n = text.length;
  const code = text.split("");
  const literals: Literal[] = [];
  const lineStarts = lineStartsOf(text);
  const raws = language === "cpp" || language === "proc";
  let i = 0;
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (code[k] !== "\n") code[k] = " ";
  };
  while (i < n) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") {
      let j = text.indexOf("\n", i);
      if (j < 0) j = n;
      // A line comment continues on the next line after a backslash (C), rare but real in old code.
      while (j < n && text[j - 1] === "\\") {
        const k = text.indexOf("\n", j + 1);
        j = k < 0 ? n : k;
      }
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      const j = close < 0 ? n : close + 2;
      blank(i, j);
      i = j;
      continue;
    }
    if (raws && c === "R" && text[i + 1] === '"' && !/[A-Za-z0-9_]/.test(text[i - 1] ?? "")) {
      const open = text.indexOf("(", i + 2);
      const delim = open < 0 ? "" : text.slice(i + 2, open);
      if (open >= 0 && delim.length <= 16 && !/[\s\\)]/.test(delim)) {
        const closeMark = `)${delim}"`;
        const close = text.indexOf(closeMark, open + 1);
        const end = close < 0 ? n : close + closeMark.length;
        literals.push({
          value: text.slice(open + 1, close < 0 ? n : close),
          start: i,
          end,
          line: lineAt({ lineStarts }, i),
          endLine: lineAt({ lineStarts }, end - 1),
          raw: true,
        });
        i = end;
        continue;
      }
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let value = "";
      while (j < n && text[j] !== c) {
        const ch = text[j] as string;
        if (ch === "\\" && j + 1 < n) {
          const next = text[j + 1] as string;
          if (next === "\n") {
            j += 2;
            continue;
          }
          if (next === "\r" && text[j + 2] === "\n") {
            j += 3;
            continue;
          }
          value += ESCAPES[next] ?? next;
          j += 2;
          continue;
        }
        // An unterminated literal ends at the end of its line (the compiler would refuse it; we keep reading).
        if (ch === "\n") break;
        value += ch;
        j++;
      }
      const end = j < n && text[j] === c ? j + 1 : j;
      if (c === '"') {
        literals.push({
          value,
          start: i,
          end,
          line: lineAt({ lineStarts }, i),
          endLine: lineAt({ lineStarts }, Math.max(i, end - 1)),
          raw: false,
        });
      }
      i = end;
      continue;
    }
    i++;
  }
  return { text, code: code.join(""), literals, lineStarts };
}

const SPACE = /\s/;

function prevNonSpace(code: string, from: number): number {
  let k = from;
  while (k >= 0 && SPACE.test(code[k] as string)) k--;
  return k;
}

function nextNonSpace(code: string, from: number): number {
  let k = from;
  while (k < code.length && SPACE.test(code[k] as string)) k++;
  return k;
}

/** Groups literals separated only by whitespace (C) or by "+" (Java, C++ std::string concatenation). */
export function literalGroups(src: SourceText, language: Language): LiteralGroup[] {
  const groups: LiteralGroup[] = [];
  const code = src.code;
  let cur: LiteralGroup | null = null;
  const plusBefore = (at: number): boolean => code[prevNonSpace(code, at - 1)] === "+";
  const plusAfter = (at: number): boolean => code[nextNonSpace(code, at)] === "+";
  for (const lit of src.literals) {
    if (cur !== null) {
      const between = code.slice(cur.end, lit.start);
      const adjacent = /^\s*$/.test(between) || /^\s*\+\s*$/.test(between);
      if (adjacent) {
        cur.pieces.push({ offset: cur.value.length, line: lit.line, text: lit.value });
        cur.value += lit.value;
        cur.end = lit.end;
        cur.endLine = lit.endLine;
        continue;
      }
      cur.concatenated ||= plusAfter(cur.end);
      groups.push(cur);
    }
    const lineStart = src.lineStarts[lit.line - 1] ?? 0;
    const head = code.slice(lineStart, lit.start).trim();
    cur = {
      value: lit.value,
      start: lit.start,
      end: lit.end,
      line: lit.line,
      endLine: lit.endLine,
      pieces: [{ offset: 0, line: lit.line, text: lit.value }],
      concatenated: plusBefore(lit.start),
      inAnnotation: language === "java" && head.startsWith("@"),
    };
  }
  if (cur !== null) {
    cur.concatenated ||= plusAfter(cur.end);
    groups.push(cur);
  }
  return groups;
}

/** Source line of an offset inside a group's value (newlines inside raw strings counted). */
export function groupLine(g: LiteralGroup, offset: number): number {
  let piece = g.pieces[0] as LiteralGroup["pieces"][number];
  for (const p of g.pieces) {
    if (p.offset <= offset) piece = p;
    else break;
  }
  const within = piece.text.slice(0, Math.max(0, offset - piece.offset));
  let nl = 0;
  for (let k = within.indexOf("\n"); k >= 0; k = within.indexOf("\n", k + 1)) nl++;
  return piece.line + nl;
}

/** Index of the first ";" at or after `from`, outside SQL '...' and C "..." quotes. */
function statementEnd(code: string, from: number): number {
  let k = from;
  while (k < code.length) {
    const ch = code[k];
    if (ch === "'" || ch === '"') {
      // Quotes close on their line: an apostrophe of a SQL "--" comment must not swallow the statement.
      const close = code.indexOf(ch, k + 1);
      const eol = code.indexOf("\n", k + 1);
      k = close < 0 || (eol >= 0 && eol < close) ? (eol < 0 ? code.length : eol) : close + 1;
      continue;
    }
    if (ch === ";") return k;
    k++;
  }
  return code.length;
}

const EXEC_SQL = /\bEXEC\s+SQL\b/gi;

/** The literal that contains an offset (literals are in source order). */
export function literalAt(src: Pick<SourceText, "literals">, at: number): Literal | null {
  const l = src.literals;
  let lo = 0;
  let hi = l.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const x = l[mid] as Literal;
    if (at < x.start) hi = mid - 1;
    else if (at >= x.end) lo = mid + 1;
    else return x;
  }
  return null;
}

/** The EXEC SQL statements of a Pro*C file, outside comments and C strings. */
export function execSqlStatements(src: SourceText): ExecSql[] {
  const out: ExecSql[] = [];
  const code = src.code;
  const inLiteral = (at: number) => literalAt(src, at) !== null;
  EXEC_SQL.lastIndex = 0;
  for (let m = EXEC_SQL.exec(code); m !== null; m = EXEC_SQL.exec(code)) {
    if (inLiteral(m.index)) continue;
    const bodyStart = m.index + m[0].length;
    const verbMatch = /^\s*([A-Za-z_]+)/.exec(code.slice(bodyStart, bodyStart + 64));
    const verb = (verbMatch?.[1] ?? "").toUpperCase();
    let end: number;
    if (verb === "EXECUTE" && /^\s*EXECUTE\s+(BEGIN|DECLARE)\b/i.test(code.slice(bodyStart, bodyStart + 64))) {
      const endExec = /\bEND-EXEC\b/i.exec(code.slice(bodyStart));
      end = endExec === null ? statementEnd(code, bodyStart) : bodyStart + endExec.index;
    } else {
      end = statementEnd(code, bodyStart);
    }
    out.push({
      text: code.slice(bodyStart, end),
      start: m.index,
      end,
      line: lineAt(src, m.index),
      endLine: lineAt(src, Math.max(m.index, end - 1)),
      verb,
    });
    EXEC_SQL.lastIndex = Math.max(end, bodyStart);
  }
  return out;
}

const NOT_FUNCTIONS = new Set(["if", "for", "while", "switch", "catch", "sizeof", "return", "defined", "elif"]);

/**
 * Functions defined at brace depth 0 (or inside an extern "C" or namespace block): a "{" whose preceding code is
 * "name(...)" optionally followed by const, noexcept or an initializer list is not tracked (constructors are rare
 * in Pro*C). The body ends at the matching "}".
 */
export function topLevelFunctions(src: SourceText): FunctionDef[] {
  const code = src.code;
  const out: FunctionDef[] = [];
  const stack: { at: number; fn: FunctionDef | null; transparent: boolean }[] = [];
  const byStart = new Map(src.literals.map((l) => [l.start, l]));
  let k = 0;
  while (k < code.length) {
    const ch = code[k];
    if (ch === "'" || ch === '"') {
      const lit = byStart.get(k);
      if (lit) {
        k = lit.end;
        continue;
      }
      // A char literal: skip to its closing quote on the same line.
      const close = code.indexOf("'", k + 1);
      const eol = code.indexOf("\n", k + 1);
      k = ch === "'" && close >= 0 && (eol < 0 || close < eol) ? close + 1 : k + 1;
      continue;
    }
    if (ch === "#") {
      // Preprocessor lines never open a body.
      const lineStart = src.lineStarts[lineAt(src, k) - 1] ?? 0;
      if (code.slice(lineStart, k).trim() === "") {
        const eol = code.indexOf("\n", k);
        k = eol < 0 ? code.length : eol;
        continue;
      }
    }
    if (ch === "{") {
      const depth = stack.filter((s) => !s.transparent).length;
      let fn: FunctionDef | null = null;
      let transparent = false;
      const before = code.slice(Math.max(0, k - 400), k);
      if (/(\bnamespace\b[\w\s:]*|\bextern\s*"C"\s*)$/.test(before)) {
        transparent = true;
      } else if (depth === 0) {
        const p = prevNonSpace(code, k - 1);
        let close = p;
        const tail = code.slice(Math.max(0, p - 40), p + 1);
        const qual = /\)\s*(const|noexcept|throw\s*\(\s*\))?\s*$/.exec(tail);
        if (qual && code[p] !== ")") close = code.lastIndexOf(")", p);
        if (code[close] === ")") {
          let d = 0;
          let open = -1;
          for (let j = close; j >= 0; j--) {
            if (code[j] === ")") d++;
            else if (code[j] === "(") {
              d--;
              if (d === 0) {
                open = j;
                break;
              }
            }
          }
          if (open > 0) {
            const nameEnd = prevNonSpace(code, open - 1);
            const m = /([A-Za-z_~][\w]*(?:\s*::\s*~?[A-Za-z_]\w*)*)$/.exec(
              code.slice(Math.max(0, nameEnd - 200), nameEnd + 1),
            );
            const name = m?.[1]?.replace(/\s+/g, "");
            const last = name?.split("::").pop() ?? "";
            if (name && !NOT_FUNCTIONS.has(last)) fn = { name, line: lineAt(src, nameEnd), endLine: 0 };
          }
        }
      }
      stack.push({ at: k, fn, transparent });
      k++;
      continue;
    }
    if (ch === "}") {
      const top = stack.pop();
      if (top?.fn) {
        top.fn.endLine = lineAt(src, k);
        out.push(top.fn);
      }
      k++;
      continue;
    }
    k++;
  }
  // Bodies left open at the end of the file end there.
  for (const s of stack) {
    if (s.fn) {
      s.fn.endLine = src.lineStarts.length;
      out.push(s.fn);
    }
  }
  return out.sort((a, b) => a.line - b.line);
}
