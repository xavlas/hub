// Tokenizer for Oracle SQL, PL/SQL and SQL*Plus scripts. It knows comments, strings (with '' and q'[...]'), quoted
// identifiers, bind variables, substitution variables and the SQL*Plus "/" line that runs the buffer. Everything else
// is a word, a number or an operator: the tokenizer never fails, so a file always yields tokens.

export type TokenType = "word" | "qident" | "string" | "number" | "op" | "bind" | "subst" | "slash" | "var";

/** "oracle" reads SQL*Plus scripts; "tsql" reads Transact-SQL (Sybase ASE, SQL Server): [names], @variables, #temp tables. */
export type LexerDialect = "oracle" | "tsql";

export interface Token {
  type: TokenType;
  /**
   * word: upper case; qident: as written (case kept; upper case in T-SQL); string: content with '' unescaped;
   * bind/subst/var: name, upper (var is a T-SQL @variable, without the "@").
   */
  value: string;
  start: number;
  end: number;
  /** 1-based line of the first character. */
  line: number;
  /** A newline lies between the previous token and this one, or this is the first token of the text. */
  nl: boolean;
}

const TWO_CHAR_OPS = new Set([":=", "=>", "||", "<=", ">=", "<>", "!=", "^=", "~=", "..", "**", "<<", ">>"]);
const Q_CLOSE: Record<string, string> = { "[": "]", "{": "}", "(": ")", "<": ">" };

function isIdentStart(c: number): boolean {
  return (
    (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 0xc0 && c <= 0x24f && c !== 0xd7 && c !== 0xf7) // Latin letters
  );
}

function isIdentPart(c: number): boolean {
  return isIdentStart(c) || (c >= 48 && c <= 57) || c === 95 || c === 36 || c === 35; // digits _ $ #
}

function isDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

export class Lexer {
  readonly text: string;
  pos = 0;
  line = 1;
  private sawNewline = true;
  private readonly tsql: boolean;

  constructor(text: string, dialect: LexerDialect = "oracle") {
    this.text = text;
    this.tsql = dialect === "tsql";
  }

  /** Skips whitespace and comments; true when the next token starts a line. */
  skipTrivia(): void {
    const t = this.text;
    const n = t.length;
    while (this.pos < n) {
      const c = t.charCodeAt(this.pos);
      if (c === 10) {
        this.line++;
        this.sawNewline = true;
        this.pos++;
      } else if (c === 32 || c === 9 || c === 13 || c === 12 || c === 11 || c === 0xa0 || c === 0xfeff || c === 0) {
        this.pos++;
      } else if (c === 45 && t.charCodeAt(this.pos + 1) === 45) {
        const eol = t.indexOf("\n", this.pos);
        this.pos = eol < 0 ? n : eol;
      } else if (c === 47 && t.charCodeAt(this.pos + 1) === 42) {
        const close = t.indexOf("*/", this.pos + 2);
        const stop = close < 0 ? n : close + 2;
        this.countLines(this.pos, stop);
        this.pos = stop;
      } else {
        return;
      }
    }
  }

  private countLines(from: number, to: number): void {
    const t = this.text;
    for (let i = t.indexOf("\n", from); i >= 0 && i < to; i = t.indexOf("\n", i + 1)) {
      this.line++;
      this.sawNewline = true;
    }
  }

  /** At a token start: is this token the first one of its line? */
  get atLineStart(): boolean {
    return this.sawNewline;
  }

  /** The rest of the current line from the current position, without the newline. */
  restOfLine(): string {
    const eol = this.text.indexOf("\n", this.pos);
    return this.text.slice(this.pos, eol < 0 ? this.text.length : eol).replace(/\r$/, "");
  }

  /** Moves past the end of the current line (a SQL*Plus command line). */
  skipLine(): void {
    const eol = this.text.indexOf("\n", this.pos);
    if (eol < 0) {
      this.pos = this.text.length;
      return;
    }
    this.pos = eol + 1;
    this.line++;
    this.sawNewline = true;
  }

  /** The next `count` tokens, without consuming them. */
  peek(count: number): Token[] {
    const saved = [this.pos, this.line, this.sawNewline] as const;
    const out: Token[] = [];
    for (let k = 0; k < count; k++) {
      const t = this.next();
      if (t === null) break;
      out.push(t);
    }
    [this.pos, this.line, this.sawNewline] = saved;
    return out;
  }

  next(): Token | null {
    this.skipTrivia();
    const t = this.text;
    const n = t.length;
    if (this.pos >= n) return null;
    const start = this.pos;
    const line = this.line;
    const nl = this.sawNewline;
    this.sawNewline = false;
    const c = t.charCodeAt(start);
    const tok = (type: TokenType, value: string, end: number): Token => {
      this.pos = end;
      return { type, value, start, end, line, nl };
    };

    // "/" alone on its line runs the SQL*Plus buffer.
    if (c === 47 && nl && !this.tsql) {
      let j = start + 1;
      while (j < n && (t.charCodeAt(j) === 32 || t.charCodeAt(j) === 9 || t.charCodeAt(j) === 13)) j++;
      if (j >= n || t.charCodeAt(j) === 10) return tok("slash", "/", j);
    }

    // Strings: '...', N'...', q'[...]', nq'[...]'.
    const lower = c | 0x20;
    if (c === 39) return this.string(start, start + 1, line, nl);
    if (this.tsql) {
      const named = this.tsqlToken(c, start, line, nl, tok);
      if (named !== null) return named;
    }
    if ((lower === 110 || lower === 113) && t.charCodeAt(start + 1) === 39 && !(this.tsql && lower === 113)) {
      return lower === 113 ? this.qString(start, start + 2, line, nl) : this.string(start, start + 2, line, nl);
    }
    if (!this.tsql && lower === 110 && (t.charCodeAt(start + 1) | 0x20) === 113 && t.charCodeAt(start + 2) === 39) {
      return this.qString(start, start + 3, line, nl);
    }

    if (isIdentStart(c)) {
      let j = start + 1;
      while (j < n && isIdentPart(t.charCodeAt(j))) j++;
      return tok("word", t.slice(start, j).toUpperCase(), j);
    }
    if (c === 34) {
      const close = t.indexOf('"', start + 1);
      const end = close < 0 ? n : close + 1;
      const value = t.slice(start + 1, close < 0 ? n : close);
      this.countLines(start, end);
      this.sawNewline = false;
      return tok("qident", value, end);
    }
    if (isDigit(c) || (c === 46 && isDigit(t.charCodeAt(start + 1)))) {
      let j = start;
      while (j < n && isDigit(t.charCodeAt(j))) j++;
      if (t.charCodeAt(j) === 46 && t.charCodeAt(j + 1) !== 46) {
        j++;
        while (j < n && isDigit(t.charCodeAt(j))) j++;
      }
      if ((t.charCodeAt(j) | 0x20) === 101) {
        let k = j + 1;
        if (t.charCodeAt(k) === 43 || t.charCodeAt(k) === 45) k++;
        if (isDigit(t.charCodeAt(k))) {
          j = k;
          while (j < n && isDigit(t.charCodeAt(j))) j++;
        }
      }
      const suffix = t.charCodeAt(j) | 0x20;
      if ((suffix === 102 || suffix === 100) && !isIdentPart(t.charCodeAt(j + 1))) j++;
      return tok("number", t.slice(start, j), j);
    }
    if (!this.tsql && c === 58 && isIdentPart(t.charCodeAt(start + 1))) {
      let j = start + 1;
      while (j < n && isIdentPart(t.charCodeAt(j))) j++;
      return tok("bind", t.slice(start + 1, j).toUpperCase(), j);
    }
    if (!this.tsql && c === 38) {
      let j = start + 1;
      if (t.charCodeAt(j) === 38) j++;
      const nameStart = j;
      while (j < n && isIdentPart(t.charCodeAt(j))) j++;
      if (j > nameStart) {
        if (t.charCodeAt(j) === 46) j++; // &name. ends the variable name
        return tok("subst", t.slice(nameStart, j).replace(/\.$/, "").toUpperCase(), j);
      }
    }
    const two = t.slice(start, start + 2);
    if (TWO_CHAR_OPS.has(two) && !(this.tsql && (two === ".." || two === ":="))) return tok("op", two, start + 2);
    return tok("op", t[start] as string, start + 1);
  }

  /**
   * The tokens only Transact-SQL has: [bracketed names] (]] escapes ]), "double quotes" as strings (the Sybase default
   * when QUOTED_IDENTIFIER is off), @variables and @@globals, #temp and ##global names.
   */
  private tsqlToken(
    c: number,
    start: number,
    line: number,
    nl: boolean,
    tok: (type: TokenType, value: string, end: number) => Token,
  ): Token | null {
    const t = this.text;
    const n = t.length;
    if (c === 91) {
      let j = start + 1;
      let value = "";
      for (;;) {
        const close = t.indexOf("]", j);
        if (close < 0) {
          value += t.slice(j);
          j = n;
          break;
        }
        value += t.slice(j, close);
        if (t.charCodeAt(close + 1) === 93) {
          value += "]";
          j = close + 2;
          continue;
        }
        j = close + 1;
        break;
      }
      this.countLines(start, j);
      this.sawNewline = false;
      this.pos = j;
      return { type: "qident", value: value.toUpperCase(), start, end: j, line, nl };
    }
    if (c === 34) {
      const token = this.string(start, start + 1, line, nl, '"');
      return token;
    }
    if (c === 64) {
      let j = start + 1;
      if (t.charCodeAt(j) === 64) j++;
      const nameStart = j;
      while (j < n && isIdentPart(t.charCodeAt(j))) j++;
      if (j > nameStart)
        return tok(
          "var",
          t
            .slice(start + 1, j)
            .replace(/^@/, "")
            .toUpperCase(),
          j,
        );
      return null;
    }
    if (c === 35) {
      let j = start + 1;
      if (t.charCodeAt(j) === 35) j++;
      const nameStart = j;
      while (j < n && isIdentPart(t.charCodeAt(j))) j++;
      if (j > nameStart) return tok("word", t.slice(start, j).toUpperCase(), j);
    }
    return null;
  }

  private string(start: number, contentStart: number, line: number, nl: boolean, quote = "'"): Token {
    const t = this.text;
    const q = quote.charCodeAt(0);
    let j = contentStart;
    let value = "";
    for (;;) {
      const close = t.indexOf(quote, j);
      if (close < 0) {
        value += t.slice(j);
        j = t.length;
        break;
      }
      value += t.slice(j, close);
      if (t.charCodeAt(close + 1) === q) {
        value += quote;
        j = close + 2;
        continue;
      }
      j = close + 1;
      break;
    }
    this.countLines(start, j);
    this.sawNewline = false;
    this.pos = j;
    return { type: "string", value, start, end: j, line, nl };
  }

  private qString(start: number, delimAt: number, line: number, nl: boolean): Token {
    const t = this.text;
    const open = t[delimAt] ?? "'";
    const close = `${Q_CLOSE[open] ?? open}'`;
    const at = t.indexOf(close, delimAt + 1);
    const end = at < 0 ? t.length : at + 2;
    const value = t.slice(delimAt + 1, at < 0 ? t.length : at);
    this.countLines(start, end);
    this.sawNewline = false;
    this.pos = end;
    return { type: "string", value, start, end, line, nl };
  }
}

/** All tokens of a text (tests and small inputs; the reader streams statements instead). */
export function tokenize(text: string, dialect: LexerDialect = "oracle"): Token[] {
  const lx = new Lexer(text, dialect);
  const out: Token[] = [];
  for (let t = lx.next(); t !== null; t = lx.next()) out.push(t);
  return out;
}
