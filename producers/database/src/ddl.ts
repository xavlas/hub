// Statement-level parsers for the pilot subset of Oracle DDL (PILOT-BRIEF 2, "SQL reading"): CREATE TABLE,
// COMMENT ON, CREATE [OR REPLACE] [MATERIALIZED] VIEW, SEQUENCE, INDEX, SYNONYM, TYPE [BODY], TRIGGER, PROCEDURE,
// FUNCTION, PACKAGE [BODY], ALTER TABLE, DROP, TRUNCATE, RENAME, GRANT, top-level DML and anonymous blocks
// (with DBMS_SCHEDULER jobs). Each parser reads what it understands and reports what it did not: it never guesses.
import { Cursor, identValue, isKeywordName, localName, type QName, qnameText, RESERVED } from "./cursor.ts";
import type { Attrs, FactSink, ObjectKind, RawRef, RefSource, RemovalDef, TouchDef } from "./facts.ts";
import { Lexer, type Token } from "./lexer.ts";
import {
  bodyStructure,
  type MemberSpan,
  normType,
  parameterTexts,
  type RoutineHeader,
  routineHeader,
  signatureOf,
  specMembers,
} from "./plsql.ts";
import { scanRefs } from "./refs.ts";
import type { SqlPlusCommand, Statement } from "./split.ts";

export interface FileContext {
  /** Path relative to the repository root. */
  path: string;
  text: string;
  /** Schema owner, upper case (PILDBA). */
  owner: string;
  sink: FactSink;
}

export interface StatementOutcome {
  status: "parsed" | "skipped" | "unparsed";
  /** An INSERT statement (T-SQL deliveries): skipped, and counted apart. */
  insert?: boolean;
  /** T-SQL: the kind of a statement that is counted without being read for structure (grant, set, cursor, ...). */
  kind?: string;
  /** Why the statement was not (fully) understood. */
  issue?: string;
}

const MAX_QUERY = 20_000;
const MAX_COMMENT = 4000;
const MAX_ACTION = 4000;

const PARSED: StatementOutcome = { status: "parsed" };
const SKIPPED: StatementOutcome = { status: "skipped" };
const unparsed = (issue: string): StatementOutcome => ({ status: "unparsed", issue });

/** Statements outside the subset that are recognized and counted, not failures. */
const SKIPPED_HEADS = new Set([
  "COMMIT",
  "ROLLBACK",
  "SAVEPOINT",
  "ANALYZE",
  "EXPLAIN",
  "AUDIT",
  "NOAUDIT",
  "PURGE",
  "FLASHBACK",
  "REVOKE",
  "ASSOCIATE",
  "DISASSOCIATE",
  "SHUTDOWN",
  "STARTUP",
]);

const SKIPPED_CREATE = new Set([
  "USER",
  "ROLE",
  "PROFILE",
  "TABLESPACE",
  "TEMPORARY",
  "UNDO",
  "DIRECTORY",
  "DATABASE",
  "CONTEXT",
  "CLUSTER",
  "JAVA",
  "LIBRARY",
  "OUTLINE",
  "DIMENSION",
  "OPERATOR",
  "INDEXTYPE",
  "SCHEMA",
  "CONTROLFILE",
  "PFILE",
  "SPFILE",
  "RESTORE",
  "EDITION",
  "LOCKDOWN",
  "AUDIT",
  "FLASHBACK",
  "ROLLBACK",
]);

const DROP_KINDS: Record<string, ObjectKind> = {
  TABLE: "table",
  VIEW: "view",
  INDEX: "index",
  SEQUENCE: "sequence",
  SYNONYM: "synonym",
  TRIGGER: "trigger",
  PROCEDURE: "procedure",
  FUNCTION: "function",
  PACKAGE: "package",
  TYPE: "object_type",
};

// ---------------------------------------------------------------------------------------------------------------
// Entry points

const HEADS = new Set([
  "CREATE",
  "ALTER",
  "COMMENT",
  "DROP",
  "TRUNCATE",
  "RENAME",
  "GRANT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "MERGE",
  "SELECT",
  "WITH",
  "LOCK",
  "CALL",
  "DECLARE",
  "BEGIN",
  "SET",
  ...SKIPPED_HEADS,
]);

export function readStatement(st: Statement, f: FileContext): StatementOutcome {
  const head = st.tokens[0];
  if (head === undefined) return SKIPPED;
  if (head.type === "word" && HEADS.has(head.value)) return dispatch(st, f);
  // Text that is not SQL before a statement (a comment without "--", a "//" note): the statement that starts a
  // later line is read, and the statement still counts as not understood.
  const at = st.tokens.findIndex((t, k) => k > 0 && t.nl && t.type === "word" && HEADS.has(t.value));
  const issue = `starts with ${JSON.stringify(head.value)}: text before the statement is not SQL`;
  if (at < 0) return unparsed(head.type === "word" ? `statement ${head.value} is not part of the subset` : issue);
  const rest = st.tokens.slice(at);
  dispatch({ ...st, tokens: rest, line: (rest[0] as Token).line }, f);
  return unparsed(`${issue} (read from line ${(rest[0] as Token).line})`);
}

function dispatch(st: Statement, f: FileContext): StatementOutcome {
  const c = new Cursor(st.tokens, f.text);
  const head = c.peek() as Token;
  try {
    switch (head.value) {
      case "CREATE":
        return readCreate(c, st, f);
      case "ALTER":
        return readAlter(c, f);
      case "COMMENT":
        return readComment(c, f);
      case "DROP":
        return readDrop(c, f);
      case "TRUNCATE":
        return readTruncate(c, f);
      case "RENAME":
        return readRename(c, f);
      case "GRANT":
        return readGrant(c, f);
      case "INSERT":
      case "UPDATE":
      case "DELETE":
      case "MERGE":
        readDml(st.tokens, f);
        return PARSED;
      case "SELECT":
      case "WITH":
      case "LOCK":
      case "CALL":
        scanRefs(st.tokens, 0, st.tokens.length, f.sink, { sourceAt: fileSource });
        return PARSED;
      case "DECLARE":
      case "BEGIN":
        readBlock(st.tokens, 0, st.tokens.length, f, fileSource);
        readRunTimeDrops(st.tokens, f);
        return PARSED;
      case "SET":
        return SKIPPED; // SET TRANSACTION, SET ROLE, SET CONSTRAINTS
      default:
        if (SKIPPED_HEADS.has(head.value)) return SKIPPED;
        return unparsed(`statement ${head.value} is not part of the subset`);
    }
  } catch (e) {
    return unparsed(`parser error: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** SQL*Plus commands that name files or run PL/SQL: START, @, @@ (includes) and EXECUTE (a call). */
export function readCommand(cmd: SqlPlusCommand, f: FileContext): void {
  if (cmd.command === "START" || cmd.command === "@" || cmd.command === "@@") {
    const target = cmd.args.split(/\s+/)[0] ?? "";
    if (target !== "") f.sink.include({ asWritten: target, line: cmd.line });
    return;
  }
  if (cmd.command === "EXECUTE") {
    const toks = tokensAt(cmd.args, cmd.line);
    readBlock(toks, 0, toks.length, f, fileSource);
  }
}

const fileSource = (): RefSource => ({ file: true });

/** Tokens of a text found at `line` of the file (an EXECUTE argument, a scheduler action). */
function tokensAt(text: string, line: number): Token[] {
  const lx = new Lexer(text);
  const out: Token[] = [];
  for (let t = lx.next(); t !== null; t = lx.next()) out.push({ ...t, line: t.line - 1 + line });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Helpers

export function ownName(c: Cursor, f: FileContext): { name: string; foreign: boolean; q: QName } | null {
  if (isKeywordName(c.peek())) return null;
  const q = c.name();
  if (q === null) return null;
  return { ...localName(q, f.owner), q };
}

export function truncate(text: string, max: number): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return { text: text.slice(0, max), truncated: true };
}

export function put(attrs: Attrs, name: string, v: Attrs[string] | null | undefined): void {
  if (v === null || v === undefined || v === "") return;
  if (Array.isArray(v) && v.length === 0) return;
  attrs[name] = v;
}

/** Names of a parenthesized list at the cursor ("(A, B)"); moves after ")". */
export function nameList(c: Cursor): string[] {
  if (!c.isOp("(")) return [];
  const close = c.matching();
  const names: string[] = [];
  for (const [a] of c.items(c.i + 1, close)) {
    const v = identValue(c.toks[a]);
    if (v !== null) names.push(v);
  }
  c.i = close + 1;
  return names;
}

export function statementText(words: string[]): string {
  return words.join(" ").toLowerCase();
}

// ---------------------------------------------------------------------------------------------------------------
// CREATE

function readCreate(c: Cursor, st: Statement, f: FileContext): StatementOutcome {
  c.accept("CREATE");
  const words = ["create"];
  if (c.accept("OR", "REPLACE")) words.push("or", "replace");
  let pub = false;
  let unique = false;
  let bitmap = false;
  let temporary = false;
  let force = false;
  for (;;) {
    if (c.accept("EDITIONABLE") || c.accept("NONEDITIONABLE") || c.accept("EDITIONING")) continue;
    if (c.accept("NO", "FORCE") || c.accept("NOFORCE")) continue;
    if (c.accept("FORCE")) {
      force = true;
      continue;
    }
    if (c.accept("PUBLIC")) {
      pub = true;
      continue;
    }
    if (c.accept("UNIQUE")) {
      unique = true;
      continue;
    }
    if (c.accept("BITMAP")) {
      bitmap = true;
      continue;
    }
    if (c.accept("GLOBAL", "TEMPORARY") || c.accept("PRIVATE", "TEMPORARY")) {
      temporary = true;
      continue;
    }
    if (c.accept("SHARDED") || c.accept("DUPLICATED") || c.accept("MULTIVALUE")) continue;
    break;
  }
  const kw = c.peek()?.type === "word" ? (c.peek() as Token).value : "";
  if (kw === "MATERIALIZED" && c.isWord("VIEW", 1)) {
    if (c.isWord("LOG", 2)) return SKIPPED;
    c.i += 2;
    return createMaterializedView(c, st, f, [...words, "materialized", "view"]);
  }
  if (kw === "PACKAGE" || kw === "TYPE") {
    const body = c.isWord("BODY", 1);
    c.i += body ? 2 : 1;
    const w = [...words, kw.toLowerCase(), ...(body ? ["body"] : [])];
    if (kw === "PACKAGE") return body ? createPackageBody(c, st, f, w) : createPackage(c, st, f, w);
    return body ? createTypeBody(c, st, f, w) : createType(c, st, f, w);
  }
  if (SKIPPED_CREATE.has(kw) || (pub && kw === "DATABASE")) return SKIPPED;
  c.i++;
  const w = [...words, kw.toLowerCase()];
  switch (kw) {
    case "TABLE":
      return createTable(c, st, f, w, temporary);
    case "VIEW":
      return createView(c, st, f, w, force);
    case "SEQUENCE":
      return createSequence(c, st, f, w);
    case "INDEX":
      return createIndex(c, st, f, w, unique, bitmap);
    case "SYNONYM":
      return createSynonym(c, st, f, w, pub);
    case "TRIGGER":
      return createTrigger(c, st, f, w);
    case "PROCEDURE":
    case "FUNCTION":
      c.i--;
      return createRoutine(c, st, f, w);
    default:
      return unparsed(`CREATE ${kw || "?"} is not part of the subset`);
  }
}

// --- columns and constraints -------------------------------------------------------------------------------------

const COLUMN_STOP = new Set([
  "NOT",
  "NULL",
  "CONSTRAINT",
  "PRIMARY",
  "UNIQUE",
  "CHECK",
  "REFERENCES",
  "ENABLE",
  "DISABLE",
  "ENCRYPT",
  "VISIBLE",
  "INVISIBLE",
  "GENERATED",
  "COLLATE",
  "DEFAULT",
]);
const BUILTIN_TYPES = new Set(
  (
    "VARCHAR2 VARCHAR NVARCHAR2 CHAR NCHAR CHARACTER NUMBER NUMERIC DECIMAL DEC INTEGER INT SMALLINT FLOAT REAL " +
    "DOUBLE BINARY_FLOAT BINARY_DOUBLE DATE TIMESTAMP INTERVAL CLOB NCLOB BLOB BFILE LONG RAW ROWID UROWID XMLTYPE " +
    "BOOLEAN JSON"
  ).split(" "),
);
/** Oracle reserved words (V$RESERVED_WORDS, reserved = 'Y'): what cannot name a column without quotes. */
const ORACLE_RESERVED = new Set(
  (
    "ACCESS ADD ALL ALTER AND ANY AS ASC AUDIT BETWEEN BY CHAR CHECK CLUSTER COLUMN COMMENT COMPRESS CONNECT CREATE " +
    "CURRENT DATE DECIMAL DEFAULT DELETE DESC DISTINCT DROP ELSE EXCLUSIVE EXISTS FILE FLOAT FOR FROM GRANT GROUP " +
    "HAVING IDENTIFIED IMMEDIATE IN INCREMENT INDEX INITIAL INSERT INTEGER INTERSECT INTO IS LEVEL LIKE LOCK LONG " +
    "MAXEXTENTS MINUS MLSLABEL MODE MODIFY NOAUDIT NOCOMPRESS NOT NOWAIT NULL NUMBER OF OFFLINE ON ONLINE OPTION OR " +
    "ORDER PCTFREE PRIOR PRIVILEGES PUBLIC RAW RENAME RESOURCE REVOKE ROW ROWID ROWNUM ROWS SELECT SESSION SET SHARE " +
    "SIZE SMALLINT START SUCCESSFUL SYNONYM SYSDATE TABLE THEN TO TRIGGER UID UNION UNIQUE UPDATE USER VALIDATE " +
    "VALUES VARCHAR VARCHAR2 VIEW WHENEVER WHERE WITH"
  ).split(" "),
);
const CHAR_TYPES = new Set(["VARCHAR2", "VARCHAR", "NVARCHAR2", "CHAR", "NCHAR", "RAW", "CHARACTER", "UROWID"]);
const NUMBER_TYPES = new Set(["NUMBER", "NUMERIC", "DECIMAL", "DEC", "FLOAT"]);

export interface InlineConstraint {
  type: "primary" | "unique" | "check" | "foreign";
  name: string | null;
  /** Columns written after an inline PRIMARY KEY or UNIQUE: an out-of-line constraint whose comma is missing. */
  columns?: string[];
  refTable?: string;
  refColumns?: string[];
  onDelete?: string;
  condition?: string;
}

interface ParsedColumn {
  name: string;
  /** False when the name and type do not read as a column (a typo, a constraint without its keyword). */
  valid: boolean;
  line: number;
  attrs: Attrs;
  constraints: InlineConstraint[];
  issue: string | null;
}

/** The data type at the cursor; moves after it. */
export function dataType(c: Cursor, end: number): Attrs | null {
  const start = c.i;
  let base = identValue(c.peek());
  if (base === null) return null;
  c.i++;
  const two: Record<string, string> = { LONG: "RAW", DOUBLE: "PRECISION", CHARACTER: "VARYING" };
  const second = two[base];
  if (second !== undefined && c.isWord(second)) {
    base = `${base} ${second}`;
    c.i++;
  }
  while (c.isOp(".") && identValue(c.peek(1)) !== null) {
    base = `${base}.${identValue(c.peek(1))}`;
    c.i += 2;
  }
  const attrs: Attrs = { data_type: base };
  if (c.isOp("(")) {
    const close = Math.min(c.matching(), end);
    const args = c.items(c.i + 1, close).map(([a, b]) => c.toks.slice(a, b));
    const num = (ts: Token[] | undefined): number | null => {
      const t = ts?.[0];
      if (t === undefined) return null;
      const sign = t.type === "op" && t.value === "-" ? -1 : 1;
      const n = sign === -1 ? ts?.[1] : t;
      return n?.type === "number" && /^\d+$/.test(n.value) ? sign * Number(n.value) : null;
    };
    if (CHAR_TYPES.has(base)) {
      put(attrs, "data_length", num(args[0]));
      const sem = args[0]?.[1];
      if (sem?.type === "word" && (sem.value === "BYTE" || sem.value === "CHAR")) {
        attrs.length_semantics = sem.value === "BYTE" ? "byte" : "char";
      }
    } else if (NUMBER_TYPES.has(base)) {
      put(attrs, "data_precision", num(args[0]));
      put(attrs, "data_scale", num(args[1]));
    }
    c.i = close + 1;
  }
  if (base === "TIMESTAMP" || base === "INTERVAL") {
    // TIMESTAMP [(n)] WITH [LOCAL] TIME ZONE, INTERVAL YEAR [(n)] TO MONTH, INTERVAL DAY [(n)] TO SECOND [(n)]
    while (
      !c.done &&
      c.i < end &&
      (c.isWord("WITH") ||
        c.isWord("LOCAL") ||
        c.isWord("TIME") ||
        c.isWord("ZONE") ||
        c.isWord("YEAR") ||
        c.isWord("MONTH") ||
        c.isWord("DAY") ||
        c.isWord("SECOND") ||
        c.isWord("TO") ||
        c.isOp("("))
    ) {
      if (c.isOp("(")) c.skipParens();
      else c.i++;
    }
  }
  attrs.type_text = c.textOf(start, c.i);
  return attrs;
}

/** An inline or out-of-line constraint clause at the cursor (after an optional CONSTRAINT name). */
function constraintClause(c: Cursor, name: string | null, f: FileContext): InlineConstraint | null {
  if (c.accept("PRIMARY", "KEY"))
    return c.isOp("(") ? { type: "primary", name, columns: nameList(c) } : { type: "primary", name };
  if (c.accept("UNIQUE"))
    return c.isOp("(") ? { type: "unique", name, columns: nameList(c) } : { type: "unique", name };
  if (c.isWord("CHECK") && c.isOp("(", 1)) {
    c.i++;
    const close = c.matching();
    const condition = c.textOf(c.i + 1, close);
    c.i = close + 1;
    return { type: "check", name, condition };
  }
  if (c.accept("REFERENCES")) {
    const q = c.name();
    if (q === null) return null;
    const refTable = localName(q, f.owner).name;
    const refColumns = nameList(c);
    let onDelete: string | undefined;
    if (c.accept("ON", "DELETE")) {
      if (c.accept("CASCADE")) onDelete = "CASCADE";
      else if (c.accept("SET", "NULL")) onDelete = "SET NULL";
      else if (c.accept("NO", "ACTION")) onDelete = "NO ACTION";
    }
    return { type: "foreign", name, refTable, refColumns, onDelete };
  }
  return null;
}

/** Constraint state words that may follow a constraint: ENABLE, NOVALIDATE, USING INDEX ..., DEFERRABLE... */
function skipConstraintState(c: Cursor, end: number): void {
  for (;;) {
    if (c.i >= end) return;
    if (c.accept("USING", "INDEX")) {
      if (c.isOp("(")) c.skipParens();
      else {
        while (c.i < end && !c.isOp(",") && !c.isWord("ENABLE") && !c.isWord("DISABLE")) {
          if (c.isOp("(")) c.skipParens();
          else c.i++;
        }
      }
      continue;
    }
    if (
      c.accept("ENABLE") ||
      c.accept("DISABLE") ||
      c.accept("VALIDATE") ||
      c.accept("NOVALIDATE") ||
      c.accept("RELY") ||
      c.accept("NORELY") ||
      c.accept("DEFERRABLE") ||
      c.accept("NOT", "DEFERRABLE") ||
      c.accept("INITIALLY", "IMMEDIATE") ||
      c.accept("INITIALLY", "DEFERRED")
    ) {
      continue;
    }
    return;
  }
}

/** A column definition in [c.i, end). */
function columnDefinition(c: Cursor, end: number, f: FileContext): ParsedColumn | null {
  let name = identValue(c.peek());
  if (name === null) return null;
  const line = (c.peek() as Token).line;
  c.i++;
  const constraints: InlineConstraint[] = [];
  let issue: string | null = null;
  if (c.isOp(".") && identValue(c.peek(1)) !== null) {
    issue = `column ${name}.${identValue(c.peek(1))}: a column name cannot be qualified`;
    name = identValue(c.peek(1)) as string;
    c.i += 2;
  }
  let attrs: Attrs = {};
  const quoted = c.toks[c.i - 1]?.type === "qident";
  let valid = (quoted || !ORACLE_RESERVED.has(name)) && name !== "CONSTRAINTS";
  if (c.i < end) {
    const t = dataType(c, end);
    if (t === null) issue ??= `column ${name}: no data type`;
    else {
      attrs = t;
      const base = String(t.data_type).split(" ")[0] as string;
      const next = c.peek();
      const fits = c.i >= end || (next?.type === "word" && COLUMN_STOP.has(next.value)) || next?.type === "op";
      if (!BUILTIN_TYPES.has(base) && !base.includes(".") && !fits) {
        valid = false;
        issue ??= `column ${name}: "${base}" followed by ${JSON.stringify(next?.value)} is not a data type`;
      }
    }
  }
  if (!valid) issue ??= `"${name}" does not start a column definition`;
  let pendingName: string | null = null;
  while (c.i < end) {
    if (c.accept("DEFAULT")) {
      c.accept("ON", "NULL");
      const start = c.i;
      let depth = 0;
      while (c.i < end) {
        const t = c.peek() as Token;
        if (t.type === "op" && t.value === "(") depth++;
        else if (t.type === "op" && t.value === ")") depth--;
        else if (depth === 0 && c.i > start && t.type === "word" && COLUMN_STOP.has(t.value)) break;
        c.i++;
      }
      attrs.default_value = c.textOf(start, c.i).trim();
      continue;
    }
    if (c.accept("NOT", "NULL")) {
      attrs.nullable = false;
      skipConstraintState(c, end);
      continue;
    }
    if (c.accept("NULL")) {
      attrs.nullable = true;
      continue;
    }
    if (c.isWord("CONSTRAINT")) {
      pendingName = identValue(c.peek(1));
      c.i += 2;
      continue;
    }
    const k = constraintClause(c, pendingName, f);
    if (k !== null) {
      if (k.columns !== undefined)
        issue ??= `column ${name}: constraint ${k.name ?? k.type} after the column without a comma`;
      constraints.push(k);
      pendingName = null;
      skipConstraintState(c, end);
      continue;
    }
    if (c.accept("GENERATED")) {
      // GENERATED [ALWAYS | BY DEFAULT [ON NULL]] AS IDENTITY [(options)]
      while (c.i < end && !c.isWord("IDENTITY")) c.i++;
      c.accept("IDENTITY");
      if (c.isOp("(")) c.skipParens();
      attrs.identity = true;
      continue;
    }
    if (c.accept("SORT") || c.accept("VISIBLE") || c.accept("INVISIBLE") || c.accept("ENABLE") || c.accept("DISABLE")) {
      continue;
    }
    if (c.accept("ENCRYPT") || c.accept("COLLATE")) {
      while (c.i < end && !(c.peek()?.type === "word" && COLUMN_STOP.has((c.peek() as Token).value))) c.i++;
      continue;
    }
    issue ??= `column ${name}: unexpected ${JSON.stringify((c.peek() as Token).value)}`;
    if (c.isOp("(")) c.skipParens();
    else c.i++;
  }
  return { name, valid, line, attrs, constraints, issue };
}

export interface ParsedConstraint extends InlineConstraint {
  columns: string[];
  line: number;
}

/** An out-of-line constraint in [c.i, end): [CONSTRAINT name] PRIMARY KEY (...) | UNIQUE (...) | FOREIGN KEY ... */
function outOfLineConstraint(c: Cursor, end: number, f: FileContext): ParsedConstraint | null {
  const line = (c.peek() as Token).line;
  let name: string | null = null;
  if (c.accept("CONSTRAINT")) {
    name = identValue(c.peek());
    c.i++;
  }
  let columns: string[] = [];
  let k: InlineConstraint | null = null;
  if (c.accept("PRIMARY", "KEY")) {
    columns = nameList(c);
    k = { type: "primary", name };
  } else if (c.accept("UNIQUE")) {
    columns = nameList(c);
    k = { type: "unique", name };
  } else if (c.accept("FOREIGN", "KEY")) {
    columns = nameList(c);
    k = constraintClause(c, name, f);
    if (k?.type !== "foreign") return null;
  } else if (c.isWord("CHECK")) {
    k = constraintClause(c, name, f);
  }
  if (k === null) return null;
  skipConstraintState(c, end);
  return { ...k, columns, line };
}

function isConstraintStart(c: Cursor): boolean {
  return (
    c.isWord("CONSTRAINT") ||
    c.words("PRIMARY", "KEY") ||
    c.words("FOREIGN", "KEY") ||
    (c.isWord("UNIQUE") && c.isOp("(", 1)) ||
    (c.isWord("CHECK") && c.isOp("(", 1))
  );
}

export function emitConstraint(f: FileContext, defId: number | null, table: string, k: ParsedConstraint): void {
  f.sink.constraint({
    defId,
    table,
    type: k.type,
    name: k.name,
    columns: k.columns,
    ...(k.refTable === undefined ? {} : { refTable: k.refTable }),
    ...(k.refColumns === undefined ? {} : { refColumns: k.refColumns }),
    ...(k.onDelete === undefined ? {} : { onDelete: k.onDelete }),
    ...(k.condition === undefined ? {} : { condition: k.condition }),
    line: k.line,
  });
}

// --- CREATE TABLE -------------------------------------------------------------------------------------------------

function createTable(c: Cursor, st: Statement, f: FileContext, words: string[], temporary: boolean): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE TABLE without a name");
  if (n.foreign) return SKIPPED;
  const attrs: Attrs = {};
  if (temporary) attrs.temporary = true;
  const columns: ParsedColumn[] = [];
  const constraints: ParsedConstraint[] = [];
  const issues: string[] = [];
  if (c.accept("OF")) {
    attrs.object_table_of = identValue(c.peek()) ?? "";
    c.i = c.end;
  }
  if (c.isOp("(")) {
    const close = c.matching();
    for (const [a, b] of c.items(c.i + 1, close)) {
      const item = new Cursor(c.toks, c.text, a, b);
      if (isConstraintStart(item)) {
        const k = outOfLineConstraint(item, b, f);
        if (k === null) issues.push(`constraint at line ${(c.toks[a] as Token).line} not understood`);
        else constraints.push(k);
        continue;
      }
      if (item.words("NOT", "NULL")) {
        // "..., NOT NULL CONSTRAINT PK_X PRIMARY KEY (...)": a NOT NULL without its column.
        issues.push(`NOT NULL without a column at line ${(c.toks[a] as Token).line}`);
        item.i += 2;
        if (isConstraintStart(item)) {
          const k = outOfLineConstraint(item, b, f);
          if (k !== null) constraints.push(k);
          continue;
        }
      }
      const col = columnDefinition(item, b, f);
      if (col === null) {
        issues.push(`item at line ${(c.toks[a] as Token).line} not understood`);
        continue;
      }
      if (col.issue) issues.push(col.issue);
      const line = (c.toks[a] as Token).line;
      if (col.valid) columns.push(col);
      for (const k of col.constraints) {
        if (col.valid || k.columns !== undefined) constraints.push({ ...k, columns: k.columns ?? [col.name], line });
      }
    }
    c.i = close + 1;
  }
  // Table properties, then an optional AS query.
  let queryFrom = -1;
  while (!c.done) {
    if (c.accept("TABLESPACE")) {
      put(attrs, "tablespace", identValue(c.peek()));
      c.i++;
    } else if (c.accept("ORGANIZATION")) {
      const o = identValue(c.peek());
      if (o !== null) attrs.organization = o.toLowerCase();
      c.i++;
    } else if (c.isWord("AS") && (c.isWord("SELECT", 1) || c.isWord("WITH", 1) || c.isOp("(", 1))) {
      queryFrom = c.i + 1;
      attrs.created_as_select = true;
      break;
    } else if (c.isOp("(")) c.skipParens();
    else c.i++;
  }
  const defId = f.sink.def({
    kind: "table",
    name: n.name,
    line: st.line,
    endLine: st.endLine,
    statement: statementText(words),
    attrs,
  });
  columns.forEach((col, k) => {
    f.sink.column({
      defId,
      table: n.name,
      name: col.name,
      position: k + 1,
      definedBy: "create_table",
      statement: statementText(words),
      line: col.line,
      attrs: col.attrs,
    });
  });
  for (const k of constraints) emitConstraint(f, defId, n.name, k);
  if (queryFrom >= 0) scanRefs(c.toks, queryFrom, c.end, f.sink, { sourceAt: fileSource });
  return issues.length > 0 ? unparsed(issues.slice(0, 3).join("; ")) : PARSED;
}

// --- views ---------------------------------------------------------------------------------------------------------

interface SelectItem {
  name: string | null;
  star: boolean;
  qualifier: string | null;
  column: string | null;
  expression: string;
}

const QUERY_END = new Set([
  "WHERE",
  "GROUP",
  "ORDER",
  "HAVING",
  "UNION",
  "MINUS",
  "INTERSECT",
  "CONNECT",
  "START",
  "MODEL",
  "WINDOW",
  "FETCH",
  "OFFSET",
  "FOR",
]);
const JOIN_WORDS = new Set([
  "LEFT",
  "RIGHT",
  "FULL",
  "INNER",
  "OUTER",
  "CROSS",
  "NATURAL",
  "JOIN",
  "ON",
  "USING",
  "PARTITION",
]);

/** The first SELECT of a query [from, to): its select items and the aliases of its FROM clause. */
function firstSelect(
  c: Cursor,
  from: number,
  to: number,
): { items: SelectItem[]; aliases: Map<string, string | null>; relations: string[] } | null {
  const toks = c.toks;
  const w = (k: number) => (k < to && toks[k]?.type === "word" ? (toks[k] as Token).value : null);
  const o = (k: number) => (k < to && toks[k]?.type === "op" ? (toks[k] as Token).value : null);
  const after = (k: number) => new Cursor(toks, c.text, k, to).matching() + 1;
  let k = from;
  if (w(k) === "WITH") {
    k++;
    while (k < to) {
      k++; // CTE name
      if (o(k) === "(" && w(k + 1) !== "SELECT") k = after(k);
      if (w(k) === "AS") k++;
      if (o(k) === "(") k = after(k);
      if (o(k) !== ",") break;
      k++;
    }
  }
  while (o(k) === "(") k++;
  if (w(k) !== "SELECT") return null;
  let start = k + 1;
  while (w(start) === "DISTINCT" || w(start) === "UNIQUE" || w(start) === "ALL") start++;
  let depth = 0;
  let fromAt = -1;
  for (let j = start; j < to && fromAt < 0; j++) {
    const v = o(j);
    if (v === "(") depth++;
    else if (v === ")") {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && w(j) === "FROM") fromAt = j;
  }
  if (fromAt < 0) return null;
  const items = c.items(start, fromAt).map(([a, b]) => selectItem(c, a, b));
  // SELECT * FROM (subquery): the columns are those of the subquery.
  if (
    items.length === 1 &&
    items[0]?.star &&
    items[0].qualifier === null &&
    o(fromAt + 1) === "(" &&
    w(fromAt + 2) === "SELECT"
  ) {
    const inner = firstSelect(c, fromAt + 1, after(fromAt + 1) - 1);
    if (inner !== null) return inner;
  }
  const aliases = new Map<string, string | null>();
  const relations: string[] = [];
  const isAlias = (v: string | null) => v !== null && !RESERVED.has(v) && !JOIN_WORDS.has(v);
  let j = fromAt + 1;
  let expectName = true;
  while (j < to) {
    const v = o(j);
    const word = w(j);
    if (v === ")" || (word !== null && QUERY_END.has(word))) break;
    if (v === "(") {
      j = after(j);
      const alias = identValue(toks[j]);
      if (j < to && isAlias(alias)) {
        aliases.set(alias as string, null);
        j++;
      }
      expectName = false;
    } else if (v === "," || word === "JOIN") {
      expectName = true;
      j++;
    } else if (word === "ON") {
      j++;
      let d = 0;
      while (j < to) {
        const u = o(j);
        const uw = w(j);
        if (u === "(") d++;
        else if (u === ")") {
          if (d === 0) break;
          d--;
        } else if (
          d === 0 &&
          (u === "," ||
            (uw !== null &&
              (QUERY_END.has(uw) || ["LEFT", "RIGHT", "FULL", "INNER", "CROSS", "NATURAL", "JOIN"].includes(uw))))
        )
          break;
        j++;
      }
    } else if (word === "USING" && o(j + 1) === "(") {
      j = after(j + 1);
    } else if (expectName && identValue(toks[j]) !== null && !(word !== null && RESERVED.has(word))) {
      const sub = new Cursor(toks, c.text, j, to);
      const q = sub.name() as QName;
      j = sub.i;
      const rel = qnameText(q);
      relations.push(rel);
      aliases.set(q.parts[q.parts.length - 1] as string, rel);
      const alias = identValue(toks[j]);
      if (j < to && isAlias(alias)) {
        const known = aliases.get(alias as string);
        aliases.set(alias as string, known !== undefined && known !== rel ? null : rel);
        j++;
      }
      expectName = false;
    } else j++;
  }
  return { items, aliases, relations };
}

function selectItem(c: Cursor, a: number, b: number): SelectItem {
  const toks = c.toks;
  const expression = c.textOf(a, b).trim();
  let end = b;
  let name: string | null = null;
  const last = toks[b - 1] as Token;
  const before = toks[b - 2];
  const lastIdent = identValue(last);
  if (b - a >= 2 && lastIdent !== null && !(last.type === "word" && RESERVED.has(last.value))) {
    if (before?.type === "word" && before.value === "AS") {
      name = lastIdent;
      end = b - 2;
    } else if (before !== undefined && !(before.type === "op" && before.value !== ")")) {
      name = lastIdent;
      end = b - 1;
    }
  }
  // Plain column reference: COL, Q.COL, OWNER.Q.COL, or a star.
  const n = end - a;
  const tk = (k: number) => toks[a + k] as Token;
  let qualifier: string | null = null;
  let column: string | null = null;
  let star = false;
  if (n === 1 && tk(0).type === "op" && tk(0).value === "*") star = true;
  else if (n === 1 && identValue(tk(0)) !== null) column = identValue(tk(0));
  else if (n === 3 && identValue(tk(0)) !== null && tk(1).value === ".") {
    qualifier = identValue(tk(0));
    if (tk(2).type === "op" && tk(2).value === "*") star = true;
    else column = identValue(tk(2));
  } else if (n === 5 && identValue(tk(0)) !== null && tk(1).value === "." && tk(3).value === ".") {
    qualifier = `${identValue(tk(0))}.${identValue(tk(2))}`;
    column = identValue(tk(4));
  }
  if (column !== null && RESERVED.has(column) && toks[a]?.type === "word") column = null;
  return { name: name ?? column, star, qualifier, column, expression };
}

interface ViewColumnPlan {
  columns: string[];
  derived: { column: string; relation: string; sourceColumn: string; expression: string }[];
  complete: boolean;
}

function planViewColumns(
  c: Cursor,
  f: FileContext,
  explicit: string[],
  queryFrom: number,
  queryTo: number,
): ViewColumnPlan {
  const sel = firstSelect(c, queryFrom, queryTo);
  const items = sel?.items ?? [];
  const names = explicit.length > 0 ? explicit : items.map((it) => it.name);
  let complete = explicit.length > 0 || (sel !== null && items.every((it) => !it.star && it.name !== null));
  const plan: ViewColumnPlan = { columns: [], derived: [], complete };
  const seen = new Set<string>();
  names.forEach((name, k) => {
    if (name === null || seen.has(name)) {
      complete = false;
      return;
    }
    seen.add(name);
    plan.columns.push(name);
    const it = items[k];
    if (it === undefined || it.column === null || it.star || sel === null) return;
    let relation: string | null = null;
    if (it.qualifier !== null) {
      const viaAlias = sel.aliases.get(it.qualifier);
      relation = viaAlias === undefined ? it.qualifier : viaAlias;
    } else if (sel.relations.length === 1 && [...sel.aliases.values()].every((v) => v !== null)) {
      relation = sel.relations[0] as string;
    }
    if (relation === null) return;
    plan.derived.push({
      column: name,
      relation: localName(writtenName(relation), f.owner).name,
      sourceColumn: it.column,
      expression: it.expression,
    });
  });
  plan.complete = complete;
  return plan;
}

function emitViewColumns(
  f: FileContext,
  defId: number,
  view: string,
  plan: ViewColumnPlan,
  statement: string,
  line: number,
): void {
  plan.columns.forEach((name, k) => {
    f.sink.column({ defId, table: view, name, position: k + 1, definedBy: "view_select", statement, line, attrs: {} });
  });
  for (const d of plan.derived) f.sink.derived({ defId, ...d });
}

export function createView(
  c: Cursor,
  st: Statement,
  f: FileContext,
  words: string[],
  force: boolean,
): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE VIEW without a name");
  if (n.foreign) return SKIPPED;
  const explicit = nameList(c);
  while (!c.done && !c.isWord("AS")) c.i++;
  if (!c.accept("AS")) return unparsed(`view ${n.name}: no AS`);
  const queryFrom = c.i;
  let queryTo = c.end;
  for (let k = c.end - 1; k > queryFrom; k--) {
    const t = c.toks[k] as Token;
    if (
      t.type === "word" &&
      t.value === "WITH" &&
      (c.toks[k + 1]?.value === "READ" || c.toks[k + 1]?.value === "CHECK")
    ) {
      queryTo = k;
      break;
    }
  }
  const q = truncate(c.textOf(queryFrom, queryTo), MAX_QUERY);
  const attrs: Attrs = { query_text: q.text };
  if (q.truncated) attrs.query_truncated = true;
  if (force) attrs.force = true;
  const plan = planViewColumns(c, f, explicit, queryFrom, queryTo);
  if (!plan.complete) attrs.columns_complete = false;
  const statement = statementText(words);
  const defId = f.sink.def({ kind: "view", name: n.name, line: st.line, endLine: st.endLine, statement, attrs });
  emitViewColumns(f, defId, n.name, plan, statement, st.line);
  scanRefs(c.toks, queryFrom, queryTo, f.sink, { sourceAt: () => ({ def: defId }) });
  return PARSED;
}

function createMaterializedView(c: Cursor, st: Statement, f: FileContext, words: string[]): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE MATERIALIZED VIEW without a name");
  if (n.foreign) return SKIPPED;
  const explicit = nameList(c);
  const attrs: Attrs = {};
  const exprUntil = (stop: (cur: Cursor) => boolean): string => {
    const start = c.i;
    while (!c.done && !stop(c)) {
      if (c.isOp("(")) c.skipParens();
      else c.i++;
    }
    return c.textOf(start, c.i).trim();
  };
  const optionEnd = (cur: Cursor) =>
    cur.isWord("NEXT") ||
    cur.isWord("WITH") ||
    cur.isWord("AS") ||
    cur.isWord("ENABLE") ||
    cur.isWord("DISABLE") ||
    cur.isWord("USING") ||
    cur.isWord("FOR") ||
    cur.isWord("START");
  while (!c.done) {
    if (c.isWord("AS") && (c.isWord("SELECT", 1) || c.isWord("WITH", 1) || c.isOp("(", 1))) break;
    if (c.accept("BUILD")) {
      put(attrs, "build", identValue(c.peek()));
      c.i++;
    } else if (c.accept("NEVER", "REFRESH")) attrs.refresh_method = "NEVER";
    else if (c.accept("REFRESH")) {
      for (;;) {
        if (c.accept("FAST")) attrs.refresh_method = "FAST";
        else if (c.accept("COMPLETE")) attrs.refresh_method = "COMPLETE";
        else if (c.accept("FORCE")) attrs.refresh_method = "FORCE";
        else if (c.accept("ON", "DEMAND")) attrs.refresh_mode = "ON DEMAND";
        else if (c.accept("ON", "COMMIT")) attrs.refresh_mode = "ON COMMIT";
        else if (c.accept("ON", "STATEMENT")) attrs.refresh_mode = "ON STATEMENT";
        else if (c.accept("START", "WITH")) put(attrs, "refresh_start", exprUntil(optionEnd));
        else if (c.accept("NEXT")) put(attrs, "refresh_next", exprUntil(optionEnd));
        else if (c.accept("WITH", "PRIMARY", "KEY") || c.accept("WITH", "ROWID")) continue;
        else break;
      }
    } else if (c.isOp("(")) c.skipParens();
    else c.i++;
  }
  if (!c.accept("AS")) return unparsed(`materialized view ${n.name}: no AS query`);
  const queryFrom = c.i;
  const q = truncate(c.textOf(queryFrom, c.end), MAX_QUERY);
  attrs.query_text = q.text;
  if (q.truncated) attrs.query_truncated = true;
  const plan = planViewColumns(c, f, explicit, queryFrom, c.end);
  if (!plan.complete) attrs.columns_complete = false;
  const statement = statementText(words);
  const defId = f.sink.def({
    kind: "materialized_view",
    name: n.name,
    line: st.line,
    endLine: st.endLine,
    statement,
    attrs,
  });
  emitViewColumns(f, defId, n.name, plan, statement, st.line);
  scanRefs(c.toks, queryFrom, c.end, f.sink, { sourceAt: () => ({ def: defId }) });
  return PARSED;
}

// --- sequence, index, synonym ----------------------------------------------------------------------------------------

function signedNumber(c: Cursor): string | null {
  const neg = c.acceptOp("-");
  const t = c.peek();
  if (t?.type !== "number") return null;
  c.i++;
  return `${neg ? "-" : ""}${t.value}`;
}

function createSequence(c: Cursor, st: Statement, f: FileContext, words: string[]): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE SEQUENCE without a name");
  if (n.foreign) return SKIPPED;
  const attrs: Attrs = {};
  let issue: string | null = null;
  while (!c.done) {
    if (c.accept("START", "WITH")) put(attrs, "start_with", signedNumber(c));
    else if (c.accept("INCREMENT", "BY")) {
      const v = signedNumber(c);
      if (v !== null && Number.isSafeInteger(Number(v))) attrs.increment_by = Number(v);
    } else if (c.accept("MINVALUE")) put(attrs, "min_value", signedNumber(c));
    else if (c.accept("MAXVALUE")) put(attrs, "max_value", signedNumber(c));
    else if (c.accept("NOMINVALUE") || c.accept("NOMAXVALUE")) continue;
    else if (c.accept("CYCLE")) attrs.cycle = true;
    else if (c.accept("NOCYCLE")) attrs.cycle = false;
    else if (c.accept("NOCACHE")) attrs.cache = 0;
    else if (c.accept("CACHE")) {
      const v = signedNumber(c);
      if (v !== null && Number.isSafeInteger(Number(v))) attrs.cache = Number(v);
    } else if (c.accept("ORDER")) attrs.ordered = true;
    else if (c.accept("NOORDER")) attrs.ordered = false;
    else if (
      c.accept("KEEP") ||
      c.accept("NOKEEP") ||
      c.accept("SESSION") ||
      c.accept("GLOBAL") ||
      c.accept("SCALE") ||
      c.accept("NOSCALE")
    )
      continue;
    else {
      issue ??= `sequence ${n.name}: unexpected ${JSON.stringify((c.peek() as Token).value)}`;
      c.i++;
    }
  }
  f.sink.def({
    kind: "sequence",
    name: n.name,
    line: st.line,
    endLine: st.endLine,
    statement: statementText(words),
    attrs,
  });
  return issue === null ? PARSED : unparsed(issue);
}

function createIndex(
  c: Cursor,
  st: Statement,
  f: FileContext,
  words: string[],
  unique: boolean,
  bitmap: boolean,
): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE INDEX without a name");
  if (n.foreign) return SKIPPED;
  if (!c.accept("ON")) return unparsed(`index ${n.name}: no ON`);
  if (c.accept("CLUSTER")) return SKIPPED;
  const t = c.name();
  if (t === null) return unparsed(`index ${n.name}: no table`);
  const table = localName(t, f.owner).name;
  if (identValue(c.peek()) !== null && !c.isOp("(")) c.i++; // table alias
  if (!c.isOp("(")) return unparsed(`index ${n.name}: no column list`);
  const close = c.matching();
  const columns: string[] = [];
  const expressions: string[] = [];
  const cols: { position: number; column: string | null; expression: string | null; descending: boolean }[] = [];
  c.items(c.i + 1, close).forEach(([a, b], k) => {
    let end = b;
    let descending = false;
    const last = c.toks[b - 1] as Token;
    if (last.type === "word" && (last.value === "DESC" || last.value === "ASC")) {
      descending = last.value === "DESC";
      end = b - 1;
    }
    const single = end - a === 1 ? identValue(c.toks[a]) : null;
    if (single !== null) {
      columns.push(single);
      cols.push({ position: k + 1, column: single, expression: null, descending });
    } else {
      const e = c.textOf(a, end).trim();
      expressions.push(e);
      cols.push({ position: k + 1, column: null, expression: e, descending });
    }
  });
  c.i = close + 1;
  const attrs: Attrs = {
    table_name: table,
    unique,
    index_kind: bitmap ? "bitmap" : expressions.length > 0 ? "function_based" : "normal",
  };
  put(attrs, "columns", columns);
  put(attrs, "expressions", expressions);
  while (!c.done) {
    if (c.accept("TABLESPACE")) {
      put(attrs, "tablespace", identValue(c.peek()));
      c.i++;
    } else if (c.isOp("(")) c.skipParens();
    else c.i++;
  }
  const defId = f.sink.def({
    kind: "index",
    name: n.name,
    line: st.line,
    endLine: st.endLine,
    statement: statementText(words),
    attrs,
  });
  for (const col of cols) f.sink.indexColumn({ defId, ...col });
  return PARSED;
}

export function createSynonym(
  c: Cursor,
  st: Statement,
  f: FileContext,
  words: string[],
  pub: boolean,
): StatementOutcome {
  const q = c.name();
  if (q === null) return unparsed("CREATE SYNONYM without a name");
  const own = localName(q, f.owner);
  const isPublic = pub || (q.parts.length === 2 && q.parts[0] === "PUBLIC");
  const bare = q.parts[q.parts.length - 1] as string;
  if (!isPublic && own.foreign) return SKIPPED;
  if (!c.accept("FOR")) return unparsed(`synonym ${bare}: no FOR`);
  const t = c.name();
  if (t === null) return unparsed(`synonym ${bare}: no target`);
  const attrs: Attrs = { public: isPublic, target_name: qnameText(t) };
  if (t.link !== null) attrs.db_link = t.link;
  f.sink.def({
    kind: "synonym",
    name: isPublic ? `PUBLIC.${bare}` : bare,
    line: st.line,
    endLine: st.endLine,
    statement: statementText(words),
    attrs,
  });
  return PARSED;
}

// --- types -----------------------------------------------------------------------------------------------------------

const METHOD_START = new Set([
  "MEMBER",
  "STATIC",
  "MAP",
  "ORDER",
  "CONSTRUCTOR",
  "FINAL",
  "INSTANTIABLE",
  "OVERRIDING",
  "NOT",
  "PRAGMA",
]);

function createType(c: Cursor, st: Statement, f: FileContext, words: string[]): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE TYPE without a name");
  if (n.foreign) return SKIPPED;
  const attrs: Attrs = {};
  const statement = statementText(words);
  const typeNames: { name: string; at: number }[] = [];
  c.accept("FORCE");
  if (c.accept("OID")) c.i++;
  if (c.accept("AUTHID")) c.i++;
  if (c.done) attrs.type_kind = "incomplete";
  else if (c.accept("UNDER")) {
    attrs.type_kind = "object";
    const sup = c.name();
    if (sup !== null) typeNames.push({ name: qnameText(sup), at: c.i - 1 });
  } else if (c.accept("AS") || c.accept("IS")) {
    if (c.accept("OBJECT")) attrs.type_kind = "object";
    else if (c.accept("TABLE", "OF")) attrs.type_kind = "nested_table";
    else if (c.accept("VARRAY") || c.accept("VARYING", "ARRAY")) {
      attrs.type_kind = "varray";
      if (c.isOp("(")) c.skipParens();
      c.accept("OF");
    } else attrs.type_kind = "other";
    if (attrs.type_kind === "nested_table" || attrs.type_kind === "varray") {
      const start = c.i;
      const at = c.i;
      while (!c.done && !c.isWord("NOT") && !c.isWord("INDEX")) {
        if (c.isOp("(")) c.skipParens();
        else c.i++;
      }
      attrs.element_type = normType(c.toks, start, c.i);
      const e = identValue(c.toks[at]);
      if (e !== null) typeNames.push({ name: e, at });
    }
  } else attrs.type_kind = "other";
  if (attrs.type_kind === "object" && c.isOp("(")) {
    const close = c.matching();
    const names: string[] = [];
    for (const [a, b] of c.items(c.i + 1, close)) {
      const first = c.toks[a] as Token;
      if (first.type === "word" && METHOD_START.has(first.value)) continue;
      const v = identValue(first);
      if (v === null) continue;
      names.push(v);
      if (b - a >= 2 && identValue(c.toks[a + 1]) !== null)
        typeNames.push({ name: identValue(c.toks[a + 1]) as string, at: a + 1 });
    }
    put(attrs, "attribute_names", names);
    c.i = close + 1;
  }
  const defId = f.sink.def({ kind: "object_type", name: n.name, line: st.line, endLine: st.endLine, statement, attrs });
  for (const t of typeNames) {
    f.sink.ref({
      source: { def: defId },
      form: "type_name",
      a: t.name,
      b: null,
      c: null,
      usage: "other",
      line: (c.toks[t.at] as Token).line,
    });
  }
  return PARSED;
}

function createTypeBody(c: Cursor, st: Statement, f: FileContext, words: string[]): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE TYPE BODY without a name");
  if (n.foreign) return SKIPPED;
  if (!c.accept("IS") && !c.accept("AS")) return unparsed(`type body ${n.name}: no IS or AS`);
  const defId = f.sink.def({
    kind: "type_body",
    name: n.name,
    line: st.line,
    endLine: st.endLine,
    statement: statementText(words),
    attrs: {},
  });
  const s = bodyStructure(c.toks, c.i, c.end);
  scanRefs(c.toks, c.i, c.end, f.sink, { sourceAt: () => ({ def: defId }) });
  return s.unitEnd === null || s.mismatches > 0 ? unparsed(`type body ${n.name}: END not matched`) : PARSED;
}

// --- triggers --------------------------------------------------------------------------------------------------------

const DML_EVENTS = new Set(["INSERT", "UPDATE", "DELETE"]);

function createTrigger(c: Cursor, st: Statement, f: FileContext, words: string[]): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE TRIGGER without a name");
  if (n.foreign) return SKIPPED;
  const attrs: Attrs = {};
  let timing = "other";
  if (c.accept("BEFORE")) timing = "before";
  else if (c.accept("AFTER")) timing = "after";
  else if (c.accept("INSTEAD", "OF")) timing = "instead_of";
  else if (c.accept("FOR")) timing = "compound";
  const events: string[] = [];
  const updateColumns: string[] = [];
  while (!c.done && !c.isWord("ON")) {
    const t = c.peek() as Token;
    if (t.type === "word" && t.value === "OF" && events.at(-1) === "update") {
      c.i++;
      while (!c.done && !c.isWord("ON") && !c.isWord("OR")) {
        const v = identValue(c.peek());
        if (v !== null) updateColumns.push(v);
        c.i++;
      }
      continue;
    }
    if (t.type === "word" && t.value !== "OR") events.push(t.value.toLowerCase());
    c.i++;
  }
  if (!c.accept("ON")) return unparsed(`trigger ${n.name}: no ON`);
  let table: string | null = null;
  if (c.accept("SCHEMA")) attrs.on_level = "schema";
  else if (c.accept("DATABASE")) attrs.on_level = "database";
  else {
    if (c.accept("NESTED", "TABLE")) {
      c.i++;
      c.accept("OF");
    }
    const q = c.name();
    if (q === null) return unparsed(`trigger ${n.name}: no table`);
    table = localName(q, f.owner).name;
  }
  const binds = new Set(["NEW", "OLD"]);
  let bodyFrom = -1;
  while (!c.done) {
    if (c.accept("REFERENCING")) {
      while (c.isWord("NEW") || c.isWord("OLD") || c.isWord("PARENT")) {
        c.i++;
        c.accept("AS");
        const alias = identValue(c.peek());
        if (alias !== null) binds.add(alias);
        c.i++;
      }
    } else if (c.accept("FOR", "EACH", "ROW")) attrs.for_each_row = true;
    else if (c.isWord("WHEN") && c.isOp("(", 1)) {
      c.i++;
      const close = c.matching();
      attrs.when_condition = c.textOf(c.i + 1, close).trim();
      c.i = close + 1;
    } else if (c.isWord("DECLARE") || c.isWord("BEGIN") || c.isWord("CALL") || c.isWord("COMPOUND")) {
      bodyFrom = c.i;
      if (c.isWord("COMPOUND")) timing = "compound";
      break;
    } else c.i++;
  }
  attrs.timing = timing;
  attrs.events = events.filter((e) => e !== "of");
  put(attrs, "table_name", table);
  put(attrs, "update_columns", updateColumns);
  attrs.end_line = st.endLine;
  const defId = f.sink.def({
    kind: "trigger",
    name: n.name,
    line: st.line,
    endLine: st.endLine,
    statement: statementText(words),
    attrs,
  });
  if (bodyFrom < 0) return unparsed(`trigger ${n.name}: no body`);
  const isDml = events.some((e) => DML_EVENTS.has(e.toUpperCase()));
  scanRefs(c.toks, bodyFrom, c.end, f.sink, {
    sourceAt: () => ({ def: defId }),
    triggerTable: isDml ? table : null,
    bindNames: binds,
  });
  return PARSED;
}

// --- routines and packages -----------------------------------------------------------------------------------------

function routineAttrs(h: RoutineHeader, pkg: string | null, visibility: string): Attrs {
  const attrs: Attrs = {
    qualified_name: pkg === null ? h.name : `${pkg}.${h.name}`,
    signature: signatureOf(h),
    visibility,
  };
  put(attrs, "package_name", pkg);
  put(attrs, "parameters", parameterTexts(h));
  if (h.returnType !== null) attrs.return_type = h.returnType;
  return attrs;
}

function createRoutine(c: Cursor, st: Statement, f: FileContext, words: string[]): StatementOutcome {
  const at = c.i;
  const h = routineHeader(c.toks, at, c.end);
  if (h === null) {
    const kw = c.toks[at]?.value ?? "PROCEDURE";
    const next = c.toks[at + 1];
    return unparsed(
      isKeywordName(next)
        ? `CREATE ${kw} ${next?.value}: a keyword where the name of the ${kw.toLowerCase()} should be`
        : `CREATE ${kw} without a name`,
    );
  }
  if (h.owner !== null && h.owner !== f.owner) return SKIPPED;
  const attrs = routineAttrs(h, null, "standalone");
  const callSpec = c.toks[h.headerEnd + 1]?.value === "LANGUAGE" || c.toks[h.headerEnd + 1]?.value === "EXTERNAL";
  let issue: string | null = null;
  let endLine = st.endLine;
  if (!callSpec && !h.declaration) {
    const s = bodyStructure(c.toks, h.headerEnd + 1, c.end, h);
    const m = s.members[0];
    if (m === undefined || s.mismatches > 0) issue = `${h.kind} ${h.name}: END not matched`;
    if (m !== undefined) endLine = m.endLine;
  }
  attrs.end_line = endLine;
  const defId = f.sink.def({
    kind: h.kind,
    name: h.name,
    line: st.line,
    endLine,
    statement: statementText(words),
    attrs,
  });
  scanRefs(c.toks, at + 2, c.end, f.sink, { sourceAt: () => ({ def: defId }) });
  return issue === null ? PARSED : unparsed(issue);
}

function createPackage(c: Cursor, st: Statement, f: FileContext, words: string[]): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE PACKAGE without a name");
  if (n.foreign) return SKIPPED;
  while (!c.done && !c.isWord("IS") && !c.isWord("AS")) c.i++;
  if (c.done) return unparsed(`package ${n.name}: no IS or AS`);
  c.i++;
  const from = c.i;
  const defId = f.sink.def({
    kind: "package",
    name: n.name,
    line: st.line,
    endLine: st.endLine,
    statement: statementText(words),
    attrs: { end_line: st.endLine },
  });
  const members = specMembers(c.toks, from, c.end);
  const memberIds = members.map((h) =>
    f.sink.member({
      defId,
      package: n.name,
      kind: h.kind,
      name: h.name,
      inSpec: true,
      line: h.line,
      endLine: (c.toks[Math.min(h.headerEnd, c.end - 1)] as Token).line,
      parameters: parameterTexts(h),
      signature: signatureOf(h),
      returnType: h.returnType,
    }),
  );
  scanRefs(c.toks, from, c.end, f.sink, {
    sourceAt: (k) => {
      const m = members.findIndex((h) => k >= h.start && k <= h.headerEnd);
      return m < 0 ? { def: defId } : { member: memberIds[m] as number };
    },
  });
  return PARSED;
}

function createPackageBody(c: Cursor, st: Statement, f: FileContext, words: string[]): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE PACKAGE BODY without a name");
  if (n.foreign) return SKIPPED;
  while (!c.done && !c.isWord("IS") && !c.isWord("AS")) c.i++;
  if (c.done) return unparsed(`package body ${n.name}: no IS or AS`);
  c.i++;
  const from = c.i;
  const s = bodyStructure(c.toks, from, c.end);
  const followed = s.unitEnd !== null && s.mismatches === 0;
  const detail = `the parser could not follow the body of ${n.name} to its END (${s.mismatches} unmatched BEGIN, IF, LOOP or CASE); the members read before stay`;
  const defId = f.sink.def({
    kind: "package_body",
    name: n.name,
    line: st.line,
    endLine: st.endLine,
    statement: statementText(words),
    attrs: { end_line: st.endLine },
    ...(followed ? {} : { gap: { reason: "parse_failure", detail } }),
  });
  const members: MemberSpan[] = s.members;
  const memberIds = members.map((m) =>
    f.sink.member({
      defId,
      package: n.name,
      kind: m.kind,
      name: m.name,
      inSpec: false,
      line: m.line,
      endLine: m.endLine,
      parameters: parameterTexts(m),
      signature: signatureOf(m),
      returnType: m.returnType,
    }),
  );
  scanRefs(c.toks, from, c.end, f.sink, {
    sourceAt: (k) => {
      for (let j = 0; j < members.length; j++) {
        const m = members[j] as MemberSpan;
        if (k >= m.start && k < m.end) return { member: memberIds[j] as number };
      }
      return { def: defId };
    },
  });
  return followed ? PARSED : unparsed(`package body ${n.name}: END not matched`);
}

// --- anonymous blocks and DBMS_SCHEDULER -----------------------------------------------------------------------------

interface NamedArgs {
  values: Map<string, { text: string; string: string | null; word: string | null; at: number }>;
  positional: { text: string; string: string | null }[];
}

function callArgs(toks: readonly Token[], text: string, open: number, to: number): NamedArgs {
  const c = new Cursor(toks, text, open, to);
  const close = c.matching();
  const out: NamedArgs = { values: new Map(), positional: [] };
  for (const [a, b] of c.items(open + 1, close)) {
    const t0 = toks[a] as Token;
    const t1 = toks[a + 1];
    if (identValue(t0) !== null && t1?.type === "op" && t1.value === "=>") {
      const v = toks[a + 2];
      out.values.set(identValue(t0) as string, {
        text: c.textOf(a + 2, b).trim(),
        string: b - a === 3 && v?.type === "string" ? v.value : null,
        word: b - a === 3 && v?.type === "word" ? v.value : null,
        at: a + 2,
      });
    } else {
      out.positional.push({
        text: c.textOf(a, b).trim(),
        string: b - a === 1 && t0.type === "string" ? t0.value : null,
      });
    }
  }
  return out;
}

function readBlock(
  toks: readonly Token[],
  from: number,
  to: number,
  f: FileContext,
  sourceAt: (k: number) => RefSource,
): void {
  const programs = new Map<string, { type: string | null; action: string | null; at: number }>();
  const jobs: { args: NamedArgs; at: number }[] = [];
  for (let k = from; k + 3 < to; k++) {
    const t = toks[k] as Token;
    if (t.type !== "word" || t.value !== "DBMS_SCHEDULER" || toks[k + 1]?.value !== ".") continue;
    const fn = toks[k + 2]?.value;
    if (toks[k + 3]?.value !== "(") continue;
    if (fn === "CREATE_PROGRAM") {
      const a = callArgs(toks, f.text, k + 3, to);
      const name = a.values.get("PROGRAM_NAME")?.string ?? a.positional[0]?.string ?? null;
      if (name !== null) {
        programs.set(name.toUpperCase(), {
          type: a.values.get("PROGRAM_TYPE")?.string ?? a.positional[1]?.string ?? null,
          action: a.values.get("PROGRAM_ACTION")?.string ?? a.positional[2]?.string ?? null,
          at: k,
        });
      }
    } else if (fn === "CREATE_JOB") {
      jobs.push({ args: callArgs(toks, f.text, k + 3, to), at: k });
    }
  }
  for (const j of jobs) {
    const v = (name: string, pos: number) => j.args.values.get(name)?.string ?? j.args.positional[pos]?.string ?? null;
    const jobName = v("JOB_NAME", 0);
    if (jobName === null) continue;
    const programName = v("PROGRAM_NAME", -1)?.toUpperCase() ?? null;
    const program = programName === null ? undefined : programs.get(programName);
    const type = v("JOB_TYPE", 1) ?? program?.type ?? null;
    const action = v("JOB_ACTION", 2) ?? program?.action ?? null;
    const attrs: Attrs = {};
    put(attrs, "program_name", programName);
    put(attrs, "program_type", type?.toUpperCase());
    if (action !== null) attrs.action_text = truncate(action, MAX_ACTION).text;
    put(attrs, "repeat_interval", v("REPEAT_INTERVAL", -1));
    const enabled = j.args.values.get("ENABLED")?.word;
    if (enabled === "TRUE" || enabled === "FALSE") attrs.enabled = enabled === "TRUE";
    const line = (toks[j.at] as Token).line;
    const defId = f.sink.def({
      kind: "scheduler_job",
      name: jobName.toUpperCase(),
      line,
      endLine: line,
      statement: "dbms_scheduler.create_job",
      attrs,
    });
    if (action !== null) {
      const at = toks[program?.at ?? j.at] as Token;
      if ((type ?? "").toUpperCase() === "STORED_PROCEDURE") {
        const parts = action.trim().toUpperCase().split(".");
        const ref: Omit<RawRef, "source"> =
          parts.length === 1
            ? { form: "call", a: parts[0] as string, b: null, c: null, usage: "call", line: at.line }
            : {
                form: "dotted",
                a: parts[0] as string,
                b: parts[1] ?? null,
                c: parts[2] ?? null,
                usage: "call",
                line: at.line,
                call: true,
              };
        f.sink.ref({ ...ref, source: { def: defId } });
      } else if ((type ?? "PLSQL_BLOCK").toUpperCase() === "PLSQL_BLOCK") {
        const actionToks = tokensAt(action, at.line);
        scanRefs(actionToks, 0, actionToks.length, f.sink, { sourceAt: () => ({ def: defId }) });
      }
    }
  }
  scanRefs(toks, from, to, f.sink, { sourceAt });
}

// ---------------------------------------------------------------------------------------------------------------
// Scripts: ALTER, COMMENT, DROP, TRUNCATE, RENAME, GRANT, DML

function touch(f: FileContext, t: TouchDef): void {
  f.sink.touch(t);
}

/** Reports to the replay what a statement takes out of the schema (facts.ts, RemovalDef). */
function removal(
  f: FileContext,
  r: Pick<RemovalDef, "target" | "name" | "line"> & Partial<Pick<RemovalDef, "kind" | "item" | "to" | "sure">>,
): void {
  f.sink.removal?.({ kind: null, item: null, to: null, parent: null, sure: true, ...r });
}

/** EXECUTE IMMEDIATE 'DROP ...' with a literal, in a block a script runs: a removal that is not certain. */
function readRunTimeDrops(toks: readonly Token[], f: FileContext): void {
  for (let k = 0; k + 1 < toks.length; k++) {
    const t = toks[k] as Token;
    const s = toks[k + 1] as Token;
    if (t.type !== "word" || t.value !== "IMMEDIATE" || s.type !== "string") continue;
    const next = toks[k + 2];
    if (next?.type === "op" && next.value === "||") continue; // the name is built from variables
    const d = dropped(new Cursor(tokensAt(s.value, s.line), s.value), f);
    if (d === null || d.kind === null || d.name === null) continue;
    if (!d.foreign) removal(f, { target: "object", kind: d.kind, name: d.name, sure: false, line: s.line });
  }
}

function readAlter(c: Cursor, f: FileContext): StatementOutcome {
  c.accept("ALTER");
  if (!c.isWord("TABLE")) {
    const kindWord = (c.peek() as Token | undefined)?.value ?? "";
    let kind: ObjectKind | undefined = DROP_KINDS[kindWord];
    if (kindWord === "MATERIALIZED" && c.isWord("VIEW", 1)) {
      kind = "materialized_view";
      c.i++;
    }
    if (kind === undefined || kind === "table") return SKIPPED; // ALTER SESSION, SYSTEM, USER, ...
    c.i++;
    if (c.accept("BODY") && kind === "package") kind = "package_body";
    const q = c.name();
    if (q === null) return unparsed(`ALTER ${kindWord} without a name`);
    const own = localName(q, f.owner);
    const line = (c.toks[0] as Token).line;
    touch(f, { operation: "alter", kindHint: kind, name: own.name, column: null, line });
    if ((kind === "index" || kind === "trigger") && !own.foreign && c.accept("RENAME", "TO")) {
      const to = identValue(c.peek());
      if (to !== null) {
        f.sink.rename?.({ kind, table: null, from: own.name, to, line });
        removal(f, { target: "object", kind, name: own.name, to, line });
      }
    }
    return PARSED;
  }
  c.i++;
  const q = c.name();
  if (q === null) return unparsed("ALTER TABLE without a name");
  const own = localName(q, f.owner);
  const table = own.name;
  const line = (c.toks[0] as Token).line;
  touch(f, { operation: "alter", kindHint: "table", name: table, column: null, line });
  if (own.foreign) return PARSED;
  const issues: string[] = [];
  const actionStart = (cur: Cursor) =>
    cur.isWord("ADD") || cur.isWord("MODIFY") || cur.isWord("DROP") || cur.isWord("RENAME");
  const segmentEnd = (): number => {
    let depth = 0;
    for (let j = c.i; j < c.end; j++) {
      const t = c.toks[j] as Token;
      if (t.type === "op" && t.value === "(") depth++;
      else if (t.type === "op" && t.value === ")") depth--;
      else if (depth === 0 && j > c.i && t.type === "word" && ["ADD", "MODIFY", "DROP", "RENAME"].includes(t.value)) {
        // "ADD" inside "ADD CONSTRAINT ... " is a new action only at depth 0 and not after a comma list.
        return j;
      }
    }
    return c.end;
  };
  const addColumn = (from: number, to: number) => {
    const item = new Cursor(c.toks, c.text, from, to);
    if (isConstraintStart(item)) {
      const k = outOfLineConstraint(item, to, f);
      if (k === null) issues.push(`constraint at line ${(c.toks[from] as Token).line} not understood`);
      else emitConstraint(f, null, table, k);
      return;
    }
    const col = columnDefinition(item, to, f);
    if (col === null || !col.valid) {
      issues.push(col?.issue ?? `ADD at line ${(c.toks[from] as Token).line} not understood`);
      return;
    }
    if (col.issue) issues.push(col.issue);
    const colLine = (c.toks[from] as Token).line;
    f.sink.column({
      defId: null,
      table,
      name: col.name,
      position: null,
      definedBy: "alter_table",
      statement: "alter table add",
      line: colLine,
      attrs: col.attrs,
    });
    for (const k of col.constraints)
      emitConstraint(f, null, table, { ...k, columns: k.columns ?? [col.name], line: colLine });
  };
  while (!c.done) {
    if (!actionStart(c)) {
      c.i++;
      continue;
    }
    const verb = (c.next() as Token).value;
    const end = segmentEnd();
    if (verb === "ADD") {
      if (c.isOp("(")) {
        const close = c.matching();
        for (const [a, b] of c.items(c.i + 1, close)) addColumn(a, b);
        c.i = close + 1;
      } else {
        addColumn(c.i, end);
      }
    } else if (verb === "MODIFY" || verb === "DROP") {
      const op = verb === "MODIFY" ? "alter" : "drop";
      const at = (c.peek() ?? c.toks[0]) as Token;
      const constraint = c.accept("CONSTRAINT")
        ? identValue(c.peek())
        : c.accept("PRIMARY", "KEY")
          ? "PRIMARY KEY"
          : c.accept("UNIQUE")
            ? `UNIQUE(${nameList(c).join(",")})`
            : null;
      if (constraint !== null || c.accept("PARTITION")) {
        // a constraint or partition of the table: the table touch says it
        if (verb === "DROP" && constraint !== null)
          removal(f, { target: "constraint", name: table, item: constraint, line: at.line });
      } else if (c.isOp("(")) {
        const close = c.matching();
        for (const [a] of c.items(c.i + 1, close)) {
          const v = identValue(c.toks[a]);
          if (v !== null) {
            const at = (c.toks[a] as Token).line;
            touch(f, { operation: op, kindHint: "table", name: table, column: v, line: at });
            if (verb === "DROP") removal(f, { target: "column", name: table, item: v, line: at });
          }
        }
      } else {
        c.accept("COLUMN");
        const v = identValue(c.peek());
        if (v !== null) {
          touch(f, { operation: op, kindHint: "table", name: table, column: v, line: at.line });
          if (verb === "DROP") removal(f, { target: "column", name: table, item: v, line: at.line });
        }
      }
    } else if (verb === "RENAME") {
      if (c.accept("COLUMN")) {
        const at = c.next();
        const v = identValue(at);
        if (v !== null) {
          const from = (at as Token).line;
          touch(f, { operation: "rename", kindHint: "table", name: table, column: v, line: from });
          const to = c.accept("TO") ? identValue(c.peek()) : null;
          if (to !== null) {
            f.sink.rename?.({ kind: "column", table, from: v, to, line: from });
            removal(f, { target: "column", name: table, item: v, to, line: from });
          }
        }
      } else if (c.accept("TO")) {
        touch(f, { operation: "rename", kindHint: "table", name: table, column: null, line });
        const to = identValue(c.peek());
        if (to !== null) renamed(f, "table", table, to, line);
      }
    }
    c.i = Math.max(c.i, end);
  }
  return issues.length > 0 ? unparsed(issues.slice(0, 3).join("; ")) : PARSED;
}

function readComment(c: Cursor, f: FileContext): StatementOutcome {
  c.accept("COMMENT");
  if (!c.accept("ON")) return unparsed("COMMENT without ON");
  let target: "table" | "column" | null = null;
  if (c.accept("TABLE")) target = "table";
  else if (c.accept("COLUMN")) target = "column";
  else if (c.accept("MATERIALIZED", "VIEW")) target = "table";
  else return SKIPPED;
  const q = c.name();
  if (q === null) return unparsed("COMMENT ON without a name");
  if (!c.accept("IS")) return unparsed("COMMENT ON without IS");
  const s = c.peek();
  if (s?.type !== "string") return unparsed("COMMENT ON ... IS without a string");
  const line = (c.toks[0] as Token).line;
  const text = truncate(s.value, MAX_COMMENT).text;
  let table: string;
  let column: string | null = null;
  if (target === "column") {
    const parts = q.parts[0] === f.owner && q.parts.length === 3 ? q.parts.slice(1) : q.parts;
    if (parts.length !== 2) return unparsed(`COMMENT ON COLUMN ${qnameText(q)}: expected TABLE.COLUMN`);
    table = parts[0] as string;
    column = parts[1] as string;
  } else {
    const own = localName(q, f.owner);
    if (own.foreign) return SKIPPED;
    table = own.name;
  }
  f.sink.comment({ target, table, column, text, line });
  touch(f, { operation: "comment", kindHint: null, name: table, column, line });
  return PARSED;
}

function renamed(f: FileContext, kind: ObjectKind | null, from: string, to: string, line: number): void {
  f.sink.rename?.({ kind: "object", table: null, from, to, line });
  removal(f, { target: "object", kind, name: from, to, line });
}

/** The object a DROP names (kind null: outside the subset; name null: no name follows); null when it is no DROP. */
function dropped(
  c: Cursor,
  f: FileContext,
): { kindWord: string; kind: ObjectKind | null; name: string | null; foreign: boolean } | null {
  if (!c.accept("DROP")) return null;
  const pub = c.accept("PUBLIC");
  let kindWord = (c.peek() as Token | undefined)?.value ?? "";
  let kind: ObjectKind | undefined = DROP_KINDS[kindWord];
  if (kindWord === "MATERIALIZED" && c.isWord("VIEW", 1)) {
    if (c.isWord("LOG", 2)) return { kindWord, kind: null, name: null, foreign: false };
    kind = "materialized_view";
    c.i++;
    kindWord = "MATERIALIZED VIEW";
  }
  if (kind === undefined) return { kindWord, kind: null, name: null, foreign: false }; // DROP USER, ROLE, ...
  c.i++;
  if (c.accept("BODY")) {
    if (kind === "package") kind = "package_body";
    else if (kind === "object_type") kind = "type_body";
  }
  c.accept("IF", "EXISTS");
  const q = c.name();
  if (q === null) return { kindWord, kind, name: null, foreign: false };
  const own = localName(q, f.owner);
  if (pub && kind === "synonym")
    return { kindWord, kind, name: `PUBLIC.${q.parts[q.parts.length - 1]}`, foreign: q.link !== null };
  return { kindWord, kind, name: own.name, foreign: own.foreign };
}

function readDrop(c: Cursor, f: FileContext): StatementOutcome {
  const line = (c.toks[0] as Token).line;
  const d = dropped(c, f);
  if (d === null || d.kind === null) return SKIPPED;
  if (d.name === null) return unparsed(`DROP ${d.kindWord} without a name`);
  touch(f, { operation: "drop", kindHint: d.kind, name: d.name, column: null, line });
  if (!d.foreign) removal(f, { target: "object", kind: d.kind, name: d.name, line });
  return PARSED;
}

function readTruncate(c: Cursor, f: FileContext): StatementOutcome {
  c.accept("TRUNCATE");
  if (!c.accept("TABLE")) return SKIPPED;
  const q = c.name();
  if (q === null) return unparsed("TRUNCATE TABLE without a name");
  touch(f, {
    operation: "truncate",
    kindHint: "table",
    name: localName(q, f.owner).name,
    column: null,
    line: (c.toks[0] as Token).line,
  });
  return PARSED;
}

function readRename(c: Cursor, f: FileContext): StatementOutcome {
  c.accept("RENAME");
  const q = c.name();
  if (q === null || !c.isWord("TO")) return unparsed("RENAME without a name or TO");
  const own = localName(q, f.owner);
  const line = (c.toks[0] as Token).line;
  touch(f, { operation: "rename", kindHint: null, name: own.name, column: null, line });
  c.accept("TO");
  const to = identValue(c.peek());
  if (to !== null && !own.foreign) renamed(f, null, own.name, to, line);
  return PARSED;
}

function readGrant(c: Cursor, f: FileContext): StatementOutcome {
  let depth = 0;
  while (!c.done) {
    const t = c.peek() as Token;
    if (t.type === "op" && t.value === "(") depth++;
    else if (t.type === "op" && t.value === ")") depth--;
    else if (depth === 0 && t.type === "word" && (t.value === "ON" || t.value === "TO")) break;
    c.i++;
  }
  if (!c.accept("ON")) return SKIPPED; // system privileges and roles
  if (c.isWord("DIRECTORY") || c.isWord("JAVA") || c.isWord("EDITION") || c.isWord("MINING")) return SKIPPED;
  const q = c.name();
  if (q === null) return unparsed("GRANT ON without a name");
  touch(f, {
    operation: "grant",
    kindHint: null,
    name: localName(q, f.owner).name,
    column: null,
    line: (c.toks[0] as Token).line,
  });
  return PARSED;
}

/**
 * A top-level INSERT, UPDATE, DELETE or MERGE: its target and target columns are touches (read from the statement
 * head: tool evidence); the relations of its subqueries and expressions are references of the file (inference).
 */
function readDml(toks: readonly Token[], f: FileContext): void {
  const head = (toks[0] as Token).value;
  const targetUsage =
    head === "INSERT" ? "insert" : head === "UPDATE" ? "update" : head === "DELETE" ? "delete" : "merge";
  const base = f.sink;
  const sink: FactSink = {
    def: (d) => base.def(d),
    column: (x) => base.column(x),
    constraint: (x) => base.constraint(x),
    comment: (x) => base.comment(x),
    member: (m) => base.member(m),
    indexColumn: (x) => base.indexColumn(x),
    touch: (x) => base.touch(x),
    include: (x) => base.include(x),
    derived: (x) => base.derived(x),
    ref: (r) => {
      const targetColumn = r.form === "column" && (r.usage === "insert" || r.usage === "update") && head !== "DELETE";
      if (!(r.form === "rel" && r.usage === targetUsage) && !targetColumn) {
        base.ref(r);
        return;
      }
      const name = localName(writtenName(r.a), f.owner).name;
      base.touch({
        operation: r.form === "rel" ? targetUsage : r.usage,
        kindHint: null,
        name,
        column: targetColumn ? r.b : null,
        line: r.line,
      });
    },
  };
  scanRefs(toks, 0, toks.length, sink, { sourceAt: fileSource });
}

/** "OWNER.NAME@LINK" as written -> its parts. */
export function writtenName(name: string): QName {
  const at = name.indexOf("@");
  const main = at < 0 ? name : name.slice(0, at);
  return { parts: main.split("."), link: at < 0 ? null : name.slice(at + 1) };
}
