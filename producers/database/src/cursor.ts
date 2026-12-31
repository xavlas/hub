// Token cursor and name helpers shared by the statement parsers and the reference scanner.
import type { Token } from "./lexer.ts";

/** Words that never name a schema object or an alias. */
export const RESERVED: ReadonlySet<string> = new Set(
  (
    "ACCESS ADD ALL ALTER AND ANY AS ASC AUDIT BEGIN BETWEEN BODY BULK BY CASE CHECK CLOSE CLUSTER COLLECT COLUMN " +
    "COMMENT COMMIT COMPRESS CONNECT CONSTANT CONSTRAINT CREATE CROSS CURRENT CURSOR DECLARE DEFAULT DELETE DESC " +
    "DISTINCT DROP ELSE ELSIF END EXCEPTION EXCLUSIVE EXECUTE EXISTS EXIT FETCH FILE FOR FORALL FROM FULL FUNCTION " +
    "GOTO GRANT GROUP HAVING IDENTIFIED IF IMMEDIATE IN INCREMENT INDEX INNER INSERT INTERSECT INTO IS JOIN LEFT " +
    "LIKE LIMIT LOCK LOOP MATCHED MAXEXTENTS MERGE MINUS MODE MODIFY NATURAL NOAUDIT NOCOMPRESS NOCOPY NOT NOWAIT " +
    "NULL NULLS OF OFFLINE ON ONLINE ONLY OPEN OPTION OR ORDER OUT OUTER OVER PACKAGE PARTITION PCTFREE PIVOT PRAGMA " +
    "PRIOR PROCEDURE PUBLIC RAISE RAW RENAME RESOURCE RETURN RETURNING REVOKE RIGHT ROLLBACK ROW ROWS SAVEPOINT " +
    "SELECT SET SHARE SIZE SOME START SUBTYPE SYNONYM TABLE THEN TO TRIGGER UID UNION UNIQUE UNPIVOT UPDATE " +
    "USING VALIDATE VALUES VIEW WHEN WHENEVER WHERE WHILE WITH SAMPLE MODEL SIBLINGS FIRST LAST"
  ).split(" "),
);

/** Words that introduce an object in DDL: never the name of the object they introduce (CREATE PROCEDURE PROCEDURE X). */
export const OBJECT_KEYWORDS: ReadonlySet<string> = new Set(
  "PROCEDURE FUNCTION PACKAGE BODY TRIGGER TYPE TABLE VIEW INDEX SEQUENCE SYNONYM".split(" "),
);

/** An unquoted object keyword at a name position: the script is defective, the statement has no name. */
export function isKeywordName(t: Token | undefined): boolean {
  return t !== undefined && t.type === "word" && OBJECT_KEYWORDS.has(t.value);
}

/** The value of a word or quoted identifier token, null for anything else. */
export function identValue(t: Token | undefined): string | null {
  if (t === undefined) return null;
  return t.type === "word" || t.type === "qident" ? t.value : null;
}

export interface QName {
  parts: string[];
  link: string | null;
}

export function qnameText(q: QName): string {
  return q.parts.join(".") + (q.link === null ? "" : `@${q.link}`);
}

export class Cursor {
  readonly toks: readonly Token[];
  readonly text: string;
  readonly end: number;
  i: number;

  constructor(toks: readonly Token[], text: string, start = 0, end = toks.length) {
    this.toks = toks;
    this.text = text;
    this.i = start;
    this.end = end;
  }

  get done(): boolean {
    return this.i >= this.end;
  }

  peek(k = 0): Token | undefined {
    const j = this.i + k;
    return j < this.end ? this.toks[j] : undefined;
  }

  isWord(v: string, k = 0): boolean {
    const t = this.peek(k);
    return t !== undefined && t.type === "word" && t.value === v;
  }

  isOp(v: string, k = 0): boolean {
    const t = this.peek(k);
    return t !== undefined && t.type === "op" && t.value === v;
  }

  /** True when the next words are exactly these (not consumed). */
  words(...vs: string[]): boolean {
    return vs.every((v, k) => this.isWord(v, k));
  }

  /** Consumes the words when they come next. */
  accept(...vs: string[]): boolean {
    if (!this.words(...vs)) return false;
    this.i += vs.length;
    return true;
  }

  acceptOp(v: string): boolean {
    if (!this.isOp(v)) return false;
    this.i++;
    return true;
  }

  next(): Token | undefined {
    const t = this.peek();
    if (t !== undefined) this.i++;
    return t;
  }

  /** At "(": index of the matching ")" (or the end); does not move. */
  matching(at = this.i): number {
    let depth = 0;
    for (let j = at; j < this.end; j++) {
      const t = this.toks[j] as Token;
      if (t.type !== "op") continue;
      if (t.value === "(") depth++;
      else if (t.value === ")") {
        depth--;
        if (depth === 0) return j;
      }
    }
    return this.end;
  }

  /** At "(": moves after the matching ")". */
  skipParens(): void {
    this.i = Math.min(this.end, this.matching() + 1);
  }

  /** Raw text of tokens [from, to). */
  textOf(from: number, to: number): string {
    if (to <= from) return "";
    const a = this.toks[from] as Token;
    const b = this.toks[Math.min(to, this.end) - 1] as Token;
    return this.text.slice(a.start, b.end);
  }

  /** Reads NAME[.NAME]*[@LINK[.PART]*]; null when no name comes next. */
  name(): QName | null {
    const first = identValue(this.peek());
    if (first === null) return null;
    const parts = [first];
    this.i++;
    while (this.isOp(".") && identValue(this.peek(1)) !== null) {
      parts.push(identValue(this.peek(1)) as string);
      this.i += 2;
    }
    let link: string | null = null;
    if (this.isOp("@") && identValue(this.peek(1)) !== null) {
      const linkParts = [identValue(this.peek(1)) as string];
      this.i += 2;
      while (this.isOp(".") && identValue(this.peek(1)) !== null) {
        linkParts.push(identValue(this.peek(1)) as string);
        this.i += 2;
      }
      link = linkParts.join(".");
    }
    // NAME&VAR or NAME_&1: the name is built by a SQL*Plus substitution variable and is not known.
    const after = this.peek();
    const last = this.toks[this.i - 1] as Token;
    if (after?.type === "subst" && after.start === last.end) return null;
    return { parts, link };
  }

  /** Splits [from, to) on commas at parenthesis depth 0: [start, end) of each item. */
  items(from: number, to: number): [number, number][] {
    const out: [number, number][] = [];
    let depth = 0;
    let start = from;
    for (let j = from; j < to; j++) {
      const t = this.toks[j] as Token;
      if (t.type !== "op") continue;
      if (t.value === "(") depth++;
      else if (t.value === ")") depth--;
      else if (t.value === "," && depth === 0) {
        out.push([start, j]);
        start = j + 1;
      }
    }
    if (start < to) out.push([start, to]);
    return out;
  }
}

/** Drops the schema owner qualifier: PILDBA.CNTRY is CNTRY. Other owners and database links stay in the name. */
export function localName(q: QName, owner: string): { name: string; foreign: boolean } {
  const parts = q.parts.length > 1 && q.parts[0] === owner ? q.parts.slice(1) : q.parts;
  const foreign = q.link !== null || parts.length > 1;
  return { name: qnameText({ parts, link: q.link }), foreign };
}
