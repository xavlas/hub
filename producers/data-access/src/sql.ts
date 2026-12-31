// Names in one SQL text (an EXEC SQL statement, or the value of a string literal group), read by the DDL producer's
// own tokenizer and name scanner (@kanopai/producer-database/sql), so that the code and the schema are read alike.
import { type FactSink, type RawRef, scanRefs, tokenize } from "@kanopai/producer-database/sql";

export interface SqlName {
  form: RawRef["form"];
  a: string;
  b: string | null;
  c: string | null;
  usage: string;
  /** 1-based line inside the text. */
  line: number;
  call: boolean;
}

/** Statement openers: a text that starts with one of them is a statement, anything else is a fragment. */
const OPENER = /^\s*\(?\s*(SELECT|WITH|INSERT|UPDATE|DELETE|MERGE|LOCK)\b/i;

/** A text holds SQL when it has the shape of a statement or of a FROM / JOIN fragment. */
const SQL_SHAPES = [
  /\bSELECT\b[\s\S]*?\bFROM\s+[A-Za-z_"(]/i,
  /\bINSERT\s+INTO\s+[A-Za-z_"]/i,
  /\bUPDATE\s+[A-Za-z_"][\w$#."]*(\s+[A-Za-z_]\w*)?\s+SET\b/i,
  // DELETE without FROM (Oracle, T-SQL) only when a WHERE follows the table and its alias: a message such as
  // "Delete success" or "DELETE USER SUCCESS" is not a statement.
  /\bDELETE\s+FROM\s+[A-Za-z_"]/i,
  /\bDELETE\s+[A-Za-z_"][\w$#."]*(\s+(?!WHERE\b)[A-Za-z_]\w*)?\s+WHERE\b/i,
  /\bMERGE\s+INTO\s+[A-Za-z_"]/i,
  /^\s*(FROM|(INNER\s+|LEFT\s+(OUTER\s+)?|RIGHT\s+(OUTER\s+)?|FULL\s+(OUTER\s+)?|CROSS\s+)?JOIN)\s+[A-Za-z_"]/i,
];

export function looksLikeSql(text: string): boolean {
  return SQL_SHAPES.some((r) => r.test(text));
}

export function isStatement(text: string): boolean {
  return OPENER.test(text);
}

/** The text stops where SQL must go on (WHERE, AND, a comma...): the program appends the rest at run time. */
export function endsOpen(text: string): boolean {
  return /(\b(WHERE|AND|OR|FROM|SET|IN|ON|JOIN|BY|VALUES|INTO|NOT|SELECT|HAVING|UNION)|[,(=<>+|])\s*$/i.test(text);
}

/** printf conversions (%s, %d, %ld, %.2f, ...): the text is completed at run time. */
export function hasPlaceholder(text: string): boolean {
  return /%[-+ #0]*\d*(\.\d+)?(l|ll|h|z)?[sdifuxXcegp]/.test(text);
}

const NOOP = () => 0;

/**
 * The names of a SQL text. A fragment is read inside a pseudo "SELECT 1 " so that its FROM, JOIN and subqueries are
 * in a statement context; that prefix names no relation, so it adds no name. An EXEC SQL statement is never a
 * fragment (FOR :n INSERT ..., DECLARE c CURSOR FOR SELECT ...).
 */
export function sqlNames(text: string, fragment = !isStatement(text)): SqlName[] {
  const body = fragment ? `SELECT 1 ${text}` : text;
  const toks = tokenize(body);
  const out: SqlName[] = [];
  const sink: FactSink = {
    def: NOOP,
    column: NOOP,
    constraint: NOOP,
    comment: NOOP,
    member: NOOP,
    indexColumn: NOOP,
    ref: (r) =>
      void out.push({ form: r.form, a: r.a, b: r.b, c: r.c, usage: r.usage, line: r.line, call: r.call === true }),
    touch: NOOP,
    include: NOOP,
    derived: NOOP,
  };
  scanRefs(toks, 0, toks.length, sink, { sourceAt: () => ({ file: true }) });
  return out;
}

/** The routine a JDBC call escape or a CALL statement names: {call PKG.PROC(?)}, {? = call FN(?)}, CALL X(...). */
export function procedureCall(text: string): string | null {
  const m = /^\s*\{?\s*(?:\?\s*=\s*)?call\s+([A-Za-z_][\w$#]*(?:\.[A-Za-z_][\w$#]*){0,2})\s*(?:\(|\}|$)/i.exec(text);
  return m ? (m[1] as string) : null;
}
