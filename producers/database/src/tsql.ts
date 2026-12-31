// The T-SQL dialect (DIALECT=tsql, docs/FIELD-ADAPT-BRIEF.md decision 1): statement parsers for the Transact-SQL of
// Sybase ASE and SQL Server delivery scripts. The facts go to the same sink as the Oracle reader's and the resolution
// is shared; what differs is the reading: CREATE TABLE and ALTER TABLE ADD | DROP | MODIFY (replayed in delivery
// order by the resolution), CREATE INDEX, VIEW, SYNONYM, PROCEDURE and FUNCTION with their EXECUTE calls, and the
// statements of a delivery that carry data (INSERT) or session state (SET, USE, PRINT), which are skipped. Temp tables
// (#name) are not objects of the schema. Like the Oracle parsers, each one reads what it understands and reports what
// it did not.
import { Cursor, identValue, localName } from "./cursor.ts";
import {
  createSynonym,
  createView,
  dataType,
  emitConstraint,
  type FileContext,
  nameList,
  ownName,
  type ParsedConstraint,
  put,
  type StatementOutcome,
  statementText,
} from "./ddl.ts";
import type { Attrs, FactSink, ObjectKind, RawRef, RefSource } from "./facts.ts";
import type { Token } from "./lexer.ts";
import { normType, type Param, signatureOf } from "./plsql.ts";
import { scanRefs } from "./refs.ts";
import type { Statement } from "./split.ts";

const PARSED: StatementOutcome = { status: "parsed" };
const SKIPPED: StatementOutcome = { status: "skipped" };
const unparsed = (issue: string): StatementOutcome => ({ status: "unparsed", issue });

/** Statements of a delivery that carry data, session state or flow control: recognized, counted, not read. */
const SKIPPED_HEADS = new Set([
  "UPDATE",
  "DELETE",
  "SELECT",
  "SET",
  "USE",
  "PRINT",
  "DECLARE",
  "GRANT",
  "REVOKE",
  "DENY",
  "DBCC",
  "COMMIT",
  "ROLLBACK",
  "SAVE",
  "RAISERROR",
  "RETURN",
  "WAITFOR",
  "GOTO",
  "CHECKPOINT",
  "SETUSER",
  "BULK",
  "KILL",
  "DISK",
  "LOAD",
  "DUMP",
  "BACKUP",
  "RESTORE",
  "FETCH",
  "OPEN",
  "CLOSE",
  "DEALLOCATE",
  "END",
  "BREAK",
  "CONTINUE",
  "READTEXT",
  "WRITETEXT",
  "UPDATETEXT",
  "LABEL",
]);

/** CREATE of something that is no object of the subset: counted as skipped. */
const SKIPPED_CREATE = new Set([
  "TRIGGER",
  "DEFAULT",
  "RULE",
  "TYPE",
  "DATABASE",
  "USER",
  "LOGIN",
  "ROLE",
  "SCHEMA",
  "STATISTICS",
  "PARTITION",
  "SEQUENCE",
  "ASSEMBLY",
  "AGGREGATE",
  "XML",
  "SPATIAL",
  "FULLTEXT",
]);

const DROP_KINDS: Record<string, ObjectKind> = {
  TABLE: "table",
  VIEW: "view",
  PROC: "procedure",
  PROCEDURE: "procedure",
  FUNCTION: "function",
  INDEX: "index",
  SYNONYM: "synonym",
  TRIGGER: "trigger",
};

/** Statement starts a conditional block is cut at when it looks for the DDL it holds. */
const BLOCK_STARTS = new Set([
  "CREATE",
  "ALTER",
  "DROP",
  "TRUNCATE",
  "EXEC",
  "EXECUTE",
  "INSERT",
  "UPDATE",
  "DELETE",
  "SELECT",
  "PRINT",
  "DECLARE",
  "IF",
  "ELSE",
  "END",
  "BEGIN",
  "WHILE",
  "SET",
  "GRANT",
  "REVOKE",
  "RETURN",
  "COMMIT",
  "ROLLBACK",
  "RAISERROR",
  "WAITFOR",
]);
const BLOCK_DDL = new Set(["CREATE", "ALTER", "DROP", "TRUNCATE", "EXEC", "EXECUTE"]);
const TABLE_HINTS = new Set([
  "NOLOCK",
  "HOLDLOCK",
  "READPAST",
  "UPDLOCK",
  "ROWLOCK",
  "PAGLOCK",
  "TABLOCK",
  "TABLOCKX",
  "XLOCK",
  "INDEX",
  "READUNCOMMITTED",
  "READCOMMITTED",
  "REPEATABLEREAD",
  "SERIALIZABLE",
  "NOWAIT",
  "FORCESEEK",
]);
const SIZED_TYPES = new Set(["VARCHAR", "NVARCHAR", "CHAR", "NCHAR", "UNICHAR", "UNIVARCHAR", "BINARY", "VARBINARY"]);
/** Option words that end a DEFAULT expression inside a column definition. */
const COLUMN_STOP = new Set([
  "NOT",
  "NULL",
  "CONSTRAINT",
  "PRIMARY",
  "UNIQUE",
  "CHECK",
  "REFERENCES",
  "IDENTITY",
  "COLLATE",
  "ROWGUIDCOL",
  "SPARSE",
  "FILESTREAM",
]);

// ---------------------------------------------------------------------------------------------------------------
// Tokens

const word = (t: Token | undefined): string => (t !== undefined && t.type === "word" ? t.value : "");
const isOp = (t: Token | undefined, v: string): boolean => t !== undefined && t.type === "op" && t.value === v;

/**
 * What the scanner of names (written for PL/SQL) needs to read T-SQL: "db..table" reads as "db.table", table hints
 * (WITH (NOLOCK)) are dropped, and "INSERT t" (INTO is optional) gets its INTO.
 */
export function normalize(toks: readonly Token[]): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i] as Token;
    if (isOp(t, ".") && isOp(toks[i + 1], ".")) {
      i++; // db..table: the owner is left out
      out.push(t);
      continue;
    }
    if (t.type === "word" && t.value === "WITH" && isOp(toks[i + 1], "(") && TABLE_HINTS.has(word(toks[i + 2]))) {
      let depth = 0;
      let j = i + 1;
      for (; j < toks.length; j++) {
        if (isOp(toks[j], "(")) depth++;
        else if (isOp(toks[j], ")") && --depth === 0) break;
      }
      i = j;
      continue;
    }
    out.push(t);
    const next = toks[i + 1];
    if (t.type === "word" && t.value === "INSERT" && next !== undefined && identValue(next) !== null) {
      const n = word(next);
      if (n !== "INTO" && n !== "EXEC" && n !== "EXECUTE" && n !== "SELECT" && n !== "VALUES") {
        out.push({ type: "word", value: "INTO", start: t.end, end: t.end, line: t.line, nl: false });
      }
    }
  }
  return out;
}

/** Words that start a statement of a body when they begin a line; T-SQL needs no ";" between statements. */
const BODY_STARTS = new Set([
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "EXEC",
  "EXECUTE",
  "DECLARE",
  "SET",
  "IF",
  "WHILE",
  "PRINT",
  "RETURN",
  "DROP",
  "CREATE",
  "ALTER",
  "TRUNCATE",
  "COMMIT",
  "ROLLBACK",
  "RAISERROR",
  "FETCH",
  "OPEN",
  "CLOSE",
  "DEALLOCATE",
  "WAITFOR",
]);

/**
 * Puts a ";" between the statements of a body that has none, so that the scanner of names (which ends a statement
 * at ";") reads each one with its own relations: a line-first statement word at parenthesis depth 0 starts a new
 * statement, except where it continues the one before (INSERT ... SELECT, UPDATE ... SET, UNION SELECT).
 */
export function separateStatements(toks: readonly Token[]): Token[] {
  const out: Token[] = [];
  let depth = 0;
  let head = "";
  for (const t of toks) {
    if (isOp(t, "(")) depth++;
    else if (isOp(t, ")")) depth--;
    const prev = out.at(-1);
    const p = prev?.type === "word" || prev?.type === "op" ? prev.value : "";
    const starts =
      t.nl &&
      t.type === "word" &&
      depth <= 0 &&
      BODY_STARTS.has(t.value) &&
      head !== "" &&
      p !== ";" &&
      !(
        t.value === "SELECT" &&
        (head === "INSERT" || head === "DECLARE" || ["UNION", "ALL", "INTO", "AS", "FOR", "IN", "EXISTS"].includes(p))
      ) &&
      !(t.value === "SET" && (head === "UPDATE" || head === "DECLARE")) &&
      !(t.value === "UPDATE" && p === "FOR") &&
      !(t.value === "DELETE" && p === "ON") &&
      !(t.value === "INSERT" && p === "ON");
    if (starts) {
      out.push({ type: "op", value: ";", start: t.start, end: t.start, line: t.line, nl: false });
      head = "";
    }
    if (isOp(t, ";")) head = "";
    else if (head === "" && t.type === "word") head = t.value;
    out.push(t);
  }
  return out;
}

export interface ExecCall {
  /** The procedure name parts, upper case (DBO.P is ["DBO", "P"]); null for a call through a variable. */
  parts: string[] | null;
  /** The variable that holds the procedure name (EXEC @proc), without "@". */
  variable: string | null;
  /** exec (<expression>): SQL built at run time. */
  dynamicSql?: true;
  line: number;
}

/** The EXEC / EXECUTE [@r =] <proc> calls of a token list, and the tokens without them (the arguments stay). */
export function extractCalls(toks: readonly Token[]): { calls: ExecCall[]; kept: Token[] } {
  const calls: ExecCall[] = [];
  const kept: Token[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i] as Token;
    const isExec = t.type === "word" && (t.value === "EXEC" || t.value === "EXECUTE");
    if (!isExec || word(toks[i + 1]) === "AS" || word(toks[i - 1]) === "WITH") {
      kept.push(t);
      continue;
    }
    let j = i + 1;
    if (toks[j]?.type === "var" && isOp(toks[j + 1], "=")) j += 2; // EXEC @r = proc
    const first = toks[j];
    if (first?.type === "var") {
      calls.push({ parts: null, variable: first.value, line: t.line });
      i = j;
      continue;
    }
    if (isOp(first, "(") || first?.type === "string") {
      // EXEC (@sql), EXEC ('...' + @x): SQL built at run time. It names nothing here: a gap of its own kind.
      calls.push({ parts: null, variable: null, dynamicSql: true, line: t.line });
      i = j - 1;
      continue;
    }
    if (identValue(first) === null || (first?.type === "word" && first.value.startsWith("#"))) {
      continue; // the word is dropped, not read as a call
    }
    const parts = [identValue(first) as string];
    j++;
    while (isOp(toks[j], ".") && identValue(toks[j + 1]) !== null) {
      parts.push(identValue(toks[j + 1]) as string);
      j += 2;
    }
    calls.push({ parts, variable: null, line: t.line });
    i = j - 1;
  }
  return { calls, kept };
}

/** The sink of a T-SQL run: a name that starts with # is a temp table, never an object of the schema. */
function guarded(base: FactSink): FactSink {
  return {
    def: (d) => base.def(d),
    column: (x) => base.column(x),
    columnChange: (x) => base.columnChange?.(x),
    rename: (x) => base.rename?.(x),
    removal: (x) => base.removal?.(x),
    constraint: (x) => base.constraint(x),
    comment: (x) => base.comment(x),
    member: (m) => base.member(m),
    indexColumn: (x) => base.indexColumn(x),
    touch: (x) => base.touch(x),
    include: (x) => base.include(x),
    derived: (x) => base.derived(x),
    ref: (r) => {
      if (!r.a.startsWith("#")) base.ref(r);
    },
  };
}

/** Names found in T-SQL code: relations, columns and EXECUTE calls, as references of `sourceAt`. */
function scanCode(toks: readonly Token[], from: number, f: FileContext, sourceAt: (k: number) => RefSource): void {
  const { calls, kept: joined } = extractCalls(normalize(toks.slice(from)));
  const kept = separateStatements(joined);
  const source = sourceAt(0);
  for (const call of calls) {
    const base = { source, b: null, c: null, usage: "call", line: call.line };
    if (call.dynamicSql) {
      f.sink.ref({ ...base, usage: "other", form: "dynamic_sql", a: "EXEC" });
      continue;
    }
    if (call.variable !== null) {
      f.sink.ref({ ...base, form: "dynamic_call", a: call.variable });
      continue;
    }
    const parts = call.parts as string[];
    const local = parts.length > 1 && parts[0] === f.owner ? parts.slice(1) : parts;
    if (local[0]?.startsWith("#")) continue;
    f.sink.ref({ ...base, form: "call", a: local.join("."), call: true } satisfies RawRef);
  }
  scanRefs(kept, 0, kept.length, guarded(f.sink), { sourceAt: () => source });
}

// ---------------------------------------------------------------------------------------------------------------
// Entry point

export function readTsqlStatement(st: Statement, f: FileContext): StatementOutcome {
  const head = st.tokens[0];
  if (head === undefined) return SKIPPED;
  if (head.type !== "word") return unparsed(`statement starts with ${JSON.stringify(head.value)}, which is not SQL`);
  try {
    return dispatch({ ...st, tokens: normalize(st.tokens) }, f);
  } catch (e) {
    return unparsed(`parser error: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function dispatch(st: Statement, f: FileContext): StatementOutcome {
  const c = new Cursor(st.tokens, f.text);
  const head = word(c.peek());
  switch (head) {
    case "CREATE":
      return readCreate(c, st, f);
    case "ALTER":
      return readAlter(c, st, f);
    case "DROP":
      return readDrop(c, f);
    case "TRUNCATE":
      return readTruncate(c, f);
    case "INSERT":
      return { status: "skipped", insert: true, kind: "insert" };
    case "SP_RENAME":
      return readRename(st, f);
    case "EXEC":
    case "EXECUTE": {
      if (execTarget(st.tokens) === "SP_RENAME") return readRename(st, f);
      scanCode(st.tokens, 0, f, () => ({ file: true }));
      return PARSED;
    }
    case "IF":
    case "ELSE":
    case "WHILE":
    case "BEGIN":
      return readBlock(st, f);
    default:
      if (SKIPPED_HEADS.has(head)) return { status: "skipped", kind: skipKind(head, st.tokens) };
      return unparsed(`statement ${head || "?"} is not part of the subset`);
  }
}

/** The kind a skipped statement is counted under: its head, and "cursor" for the statements of a cursor. */
function skipKind(head: string, toks: readonly Token[]): string {
  if (head === "DECLARE") return toks.slice(1, 5).some((t) => word(t) === "CURSOR") ? "cursor" : "declare";
  if (head === "OPEN" || head === "FETCH" || head === "CLOSE" || head === "DEALLOCATE") return "cursor";
  return head.toLowerCase();
}

/** The procedure an EXEC statement runs, upper case, when it is named (EXEC [@r =] name): the last part of its name. */
function execTarget(toks: readonly Token[]): string {
  let j = 1;
  if (toks[j]?.type === "var" && isOp(toks[j + 1], "=")) j += 2;
  let name = word(toks[j]);
  while (isOp(toks[j + 1], ".") && toks[j + 2] !== undefined) {
    j += 2;
    name = word(toks[j]);
  }
  return name;
}

// ---------------------------------------------------------------------------------------------------------------
// sp_rename 'old', 'new' [, 'COLUMN']: with literal arguments, the object or the column is renamed from here on

/** A literal argument of sp_rename: one string, or an identifier written without quotes; null for anything else. */
function renameLiteral(arg: readonly Token[]): string[] | null {
  if (arg.length === 1 && (arg[0]?.type === "string" || arg[0]?.type === "qident")) {
    const text = (arg[0] as Token).value;
    const parts = text
      .replace(/[[\]"]/g, "")
      .split(".")
      .map((p) => p.trim().toUpperCase())
      .filter((p) => p !== "");
    return parts.length > 0 ? parts : null;
  }
  const parts: string[] = [];
  for (const [k, t] of arg.entries()) {
    if (k % 2 === 1) {
      if (!isOp(t, ".")) return null;
    } else if (t.type === "word" || t.type === "qident") parts.push(t.value);
    else return null;
  }
  return arg.length % 2 === 1 && parts.length > 0 ? parts : null;
}

function readRename(st: Statement, f: FileContext): StatementOutcome {
  const toks = st.tokens;
  const k = toks.findIndex((t, i) => i < 5 && word(t) === "SP_RENAME");
  const args: Token[][] = [[]];
  for (let i = k + 1; i < toks.length; i++) {
    const t = toks[i] as Token;
    if (isOp(t, ",")) args.push([]);
    else if (t.type === "var" && isOp(toks[i + 1], "="))
      i++; // @objname = 'x'
    else (args[args.length - 1] as Token[]).push(t);
  }
  const unresolved: StatementOutcome = { status: "skipped", kind: "sp_rename_not_applied" };
  const from = renameLiteral(args[0] ?? []);
  const to = renameLiteral(args[1] ?? []);
  if (from === null || to === null) return unresolved;
  const target = to[to.length - 1] as string;
  if (target.startsWith("#")) return unresolved;
  const third = args[2] === undefined ? "" : (renameLiteral(args[2]) ?? ["?"]).join(".");
  const line = (toks[0] as Token).line;
  const owned = (parts: string[]) => (parts.length > 1 && parts[0] === f.owner ? parts.slice(1) : parts);
  const columnForm =
    third === "COLUMN" || (third === "" && from.length >= 2 && !(from.length === 2 && from[0] === f.owner));
  if (columnForm) {
    const parts = owned(from);
    if (parts.length !== 2 || (parts[0] as string).startsWith("#")) return unresolved;
    const table = parts[0] as string;
    const column = parts[1] as string;
    f.sink.rename?.({ kind: "column", table, from: column, to: target, line });
    f.sink.touch({ operation: "rename", kindHint: "table", name: table, column: target, line });
    return { status: "parsed", kind: "sp_rename" };
  }
  if (third === "" || third === "OBJECT") {
    const parts = owned(from);
    if (parts.length !== 1 || (parts[0] as string).startsWith("#")) return unresolved;
    f.sink.rename?.({ kind: "object", table: null, from: parts[0] as string, to: target, line });
    f.sink.touch({ operation: "rename", kindHint: null, name: target, column: null, line });
    return { status: "parsed", kind: "sp_rename" };
  }
  return unresolved; // INDEX, USERDATATYPE, STATISTICS: not replayed
}

// ---------------------------------------------------------------------------------------------------------------
// Conditional blocks: an idempotent delivery wraps its DDL in IF NOT EXISTS (...) BEGIN ... END

function readBlock(st: Statement, f: FileContext): StatementOutcome {
  const toks = st.tokens;
  let depth = 0;
  const starts: number[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i] as Token;
    if (isOp(t, "(")) depth++;
    else if (isOp(t, ")")) depth--;
    else if (depth <= 0 && t.type === "word" && BLOCK_DDL.has(t.value) && (i === 0 || word(toks[i - 1]) !== "AS")) {
      if (t.value === "ALTER" && word(toks[i - 1]) === "WITH") continue;
      starts.push(i);
    }
  }
  if (starts.length === 0) return SKIPPED;
  const issues: string[] = [];
  // "if exists (...) drop ...": the guard is counted by kind, and the drop inside it is applied like any other, since
  // the object is not there after it. Under any other condition the drop may not have run.
  const conditional = ["IF", "ELSE", "WHILE"].includes(word(toks[0]));
  const guardedByExists = toks
    .slice(0, starts[0] as number)
    .some((t) => word(t) === "EXISTS" || word(t) === "OBJECT_ID");
  const inner: FileContext =
    conditional && !guardedByExists
      ? { ...f, sink: { ...guarded(f.sink), removal: (r) => f.sink.removal?.({ ...r, sure: false }) } }
      : f;
  for (const from of starts) {
    const head = word(toks[from]);
    let to = toks.length;
    let d = 0;
    for (let j = from + 1; j < toks.length; j++) {
      const t = toks[j] as Token;
      if (isOp(t, "(")) d++;
      else if (isOp(t, ")")) d--;
      else if (d <= 0 && t.type === "word" && BLOCK_STARTS.has(t.value) && (t.nl || isOp(toks[j - 1], ";"))) {
        if (head === "ALTER" && t.value === "DROP") continue;
        if (head === "UPDATE" && t.value === "SET") continue;
        to = j;
        break;
      }
    }
    let slice = toks.slice(from, to);
    while (slice.length > 1 && (isOp(slice.at(-1), ";") || ["END", "ELSE"].includes(word(slice.at(-1)))))
      slice = slice.slice(0, -1);
    const first = slice[0] as Token;
    const last = slice[slice.length - 1] as Token;
    const r = dispatch({ ...st, tokens: slice, line: first.line, endLine: last.line, end: "recovery" }, inner);
    if (r.status === "unparsed") issues.push(`line ${first.line}: ${r.issue ?? "not understood"}`);
  }
  const kind =
    word(toks[0]) === "IF" && guardedByExists && starts.some((i) => word(toks[i]) === "DROP")
      ? "if_exists_drop"
      : undefined;
  const out = issues.length > 0 ? unparsed(issues.slice(0, 3).join("; ")) : PARSED;
  return kind === undefined ? out : { ...out, kind };
}

// ---------------------------------------------------------------------------------------------------------------
// CREATE

function readCreate(c: Cursor, st: Statement, f: FileContext): StatementOutcome {
  c.accept("CREATE");
  const words = ["create"];
  if (c.accept("OR", "ALTER")) words.splice(0, 3, "create", "or", "alter");
  while (c.isWord("UNIQUE") || c.isWord("CLUSTERED") || c.isWord("NONCLUSTERED")) {
    if (c.isWord("UNIQUE")) words.push("unique");
    c.i++;
  }
  const kw = word(c.peek());
  const unique = words.includes("unique");
  if (SKIPPED_CREATE.has(kw)) return SKIPPED;
  c.i++;
  switch (kw) {
    case "TABLE":
      return createTable(c, st, f);
    case "INDEX":
      return createIndex(c, st, f, unique);
    case "VIEW": {
      return createView(c, st, { ...f, sink: guarded(f.sink) }, [...words, "view"], false);
    }
    case "SYNONYM":
      return createSynonym(c, st, f, [...words, "synonym"], false);
    case "PROC":
    case "PROCEDURE":
      return createRoutine(c, st, f, [...words, "procedure"], "procedure");
    case "FUNCTION":
      return createRoutine(c, st, f, [...words, "function"], "function");
    default:
      return unparsed(`CREATE ${kw || "?"} is not part of the subset`);
  }
}

// --- columns ------------------------------------------------------------------------------------------------------

interface TsqlColumn {
  name: string;
  line: number;
  attrs: Attrs;
  constraints: ParsedConstraint[];
  issue: string | null;
}

function sized(attrs: Attrs): void {
  const base = String(attrs.data_type ?? "");
  const m = /\(\s*(\d+)\s*\)/.exec(String(attrs.type_text ?? ""));
  if (SIZED_TYPES.has(base) && m !== null && attrs.data_length === undefined) attrs.data_length = Number(m[1]);
}

/** CLUSTERED, NONCLUSTERED and the storage clauses that follow a key constraint. */
function skipKeyOptions(c: Cursor, end: number): void {
  for (;;) {
    if (c.i >= end) return;
    if (c.accept("CLUSTERED") || c.accept("NONCLUSTERED") || c.accept("ASC") || c.accept("DESC")) continue;
    if ((c.isWord("WITH") || c.isWord("ON")) && c.i < end) {
      c.i++;
      if (c.isOp("(")) c.skipParens();
      else if (c.i < end) c.i++;
      continue;
    }
    return;
  }
}

function referenceClause(c: Cursor, name: string | null, columns: string[], f: FileContext, line: number) {
  const q = c.name();
  if (q === null) return null;
  const refTable = localName(q, f.owner).name;
  const refColumns = nameList(c);
  let onDelete: string | undefined;
  for (;;) {
    if (c.accept("ON", "DELETE")) {
      if (c.accept("CASCADE")) onDelete = "CASCADE";
      else if (c.accept("SET", "NULL")) onDelete = "SET NULL";
      else if (c.accept("NO", "ACTION")) onDelete = "NO ACTION";
    } else if (c.accept("ON", "UPDATE")) {
      if (!(c.accept("CASCADE") || c.accept("SET", "NULL") || c.accept("NO", "ACTION"))) break;
    } else if (!c.accept("NOT", "FOR", "REPLICATION")) break;
  }
  return { type: "foreign" as const, name, columns, refTable, refColumns, ...(onDelete ? { onDelete } : {}), line };
}

/** A column definition in [c.i, end): name type [IDENTITY] [NULL | NOT NULL] [DEFAULT x] [constraints]. */
function columnDefinition(c: Cursor, end: number, f: FileContext): TsqlColumn | null {
  const name = identValue(c.peek());
  if (name === null) return null;
  const line = (c.peek() as Token).line;
  c.i++;
  const constraints: ParsedConstraint[] = [];
  let issue: string | null = null;
  if (c.isWord("AS")) {
    c.i = end; // a computed column: its expression is not read
    return { name, line, attrs: {}, constraints, issue };
  }
  // MODIFY may restate the nullability alone ("MODIFY c NOT NULL"), so these words are not a type.
  const typeless = c.i >= end || c.isWord("NULL") || c.isWord("NOT") || c.isWord("DEFAULT") || c.isWord("IDENTITY");
  const attrs: Attrs = typeless ? {} : (dataType(c, end) ?? {});
  if (attrs.data_type === undefined && !typeless) issue = `column ${name}: no data type`;
  sized(attrs);
  let pending: string | null = null;
  while (c.i < end) {
    if (c.accept("IDENTITY")) {
      if (c.isOp("(")) c.skipParens();
      attrs.identity = true;
    } else if (c.accept("NOT", "NULL")) attrs.nullable = false;
    else if (c.accept("NULL")) attrs.nullable = true;
    else if (c.accept("DEFAULT")) {
      const start = c.i;
      let depth = 0;
      while (c.i < end) {
        const t = c.peek() as Token;
        if (isOp(t, "(")) depth++;
        else if (isOp(t, ")")) depth--;
        else if (depth === 0 && c.i > start && t.type === "word" && COLUMN_STOP.has(t.value)) break;
        c.i++;
      }
      attrs.default_value = c.textOf(start, c.i).trim();
    } else if (c.accept("CONSTRAINT")) {
      pending = identValue(c.peek());
      c.i++;
    } else if (c.accept("PRIMARY", "KEY")) {
      skipKeyOptions(c, end);
      constraints.push({ type: "primary", name: pending, columns: [name], line });
      pending = null;
    } else if (c.accept("UNIQUE")) {
      skipKeyOptions(c, end);
      constraints.push({ type: "unique", name: pending, columns: [name], line });
      pending = null;
    } else if (c.accept("REFERENCES")) {
      const k = referenceClause(c, pending, [name], f, line);
      if (k !== null) constraints.push(k);
      pending = null;
    } else if (c.isWord("CHECK") && c.isOp("(", 1)) {
      c.i++;
      const close = c.matching();
      constraints.push({ type: "check", name: pending, columns: [name], condition: c.textOf(c.i + 1, close), line });
      c.i = close + 1;
      pending = null;
    } else if (c.accept("COLLATE")) {
      c.i++;
    } else if (
      c.accept("ROWGUIDCOL") ||
      c.accept("SPARSE") ||
      c.accept("FILESTREAM") ||
      c.accept("NOT", "FOR", "REPLICATION")
    ) {
      // storage options
    } else if (c.isWord("ON") || c.isWord("WITH")) {
      c.i++;
      if (c.isOp("(")) c.skipParens();
      else c.i++;
    } else {
      issue ??= `column ${name}: unexpected ${JSON.stringify((c.peek() as Token).value)}`;
      if (c.isOp("(")) c.skipParens();
      else c.i++;
    }
  }
  return { name, line, attrs, constraints, issue };
}

/** [CONSTRAINT name] PRIMARY KEY | UNIQUE | FOREIGN KEY ... | CHECK (...) in [c.i, end). */
function tableConstraint(c: Cursor, end: number, f: FileContext): ParsedConstraint | null {
  const line = (c.peek() as Token).line;
  let name: string | null = null;
  if (c.accept("CONSTRAINT")) {
    name = identValue(c.peek());
    c.i++;
  }
  let k: ParsedConstraint | null = null;
  if (c.accept("PRIMARY", "KEY")) {
    skipKeyOptions(c, end);
    k = { type: "primary", name, columns: nameList(c), line };
  } else if (c.accept("UNIQUE")) {
    skipKeyOptions(c, end);
    k = { type: "unique", name, columns: nameList(c), line };
  } else if (c.accept("FOREIGN", "KEY")) {
    const columns = nameList(c);
    if (!c.accept("REFERENCES")) return null;
    k = referenceClause(c, name, columns, f, line);
  } else if (c.isWord("CHECK") && c.isOp("(", 1)) {
    c.i++;
    const close = c.matching();
    k = { type: "check", name, columns: [], condition: c.textOf(c.i + 1, close), line };
    c.i = close + 1;
  }
  if (k === null) return null;
  skipKeyOptions(c, end);
  return k;
}

function isConstraintStart(c: Cursor): boolean {
  return (
    c.isWord("CONSTRAINT") ||
    c.words("PRIMARY", "KEY") ||
    c.words("FOREIGN", "KEY") ||
    (c.isWord("UNIQUE") && (c.isOp("(", 1) || c.isWord("CLUSTERED", 1) || c.isWord("NONCLUSTERED", 1))) ||
    (c.isWord("CHECK") && c.isOp("(", 1))
  );
}

// --- CREATE TABLE ---------------------------------------------------------------------------------------------------

function createTable(c: Cursor, st: Statement, f: FileContext): StatementOutcome {
  if (c.peek()?.type === "word" && (c.peek() as Token).value.startsWith("#")) return SKIPPED; // a temp table
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE TABLE without a name");
  if (n.foreign) return SKIPPED;
  const columns: TsqlColumn[] = [];
  const constraints: ParsedConstraint[] = [];
  const issues: string[] = [];
  if (c.isOp("(")) {
    const close = c.matching();
    for (const [a, b] of c.items(c.i + 1, close)) {
      const item = new Cursor(c.toks, c.text, a, b);
      if (isConstraintStart(item)) {
        const k = tableConstraint(item, b, f);
        if (k === null) issues.push(`constraint at line ${(c.toks[a] as Token).line} not understood`);
        else constraints.push(k);
        continue;
      }
      const col = columnDefinition(item, b, f);
      if (col === null) {
        issues.push(`item at line ${(c.toks[a] as Token).line} not understood`);
        continue;
      }
      if (col.issue) issues.push(col.issue);
      columns.push(col);
      constraints.push(...col.constraints);
    }
    c.i = close + 1;
  } else {
    return unparsed(`CREATE TABLE ${n.name}: no column list`);
  }
  const statement = statementText(["create", "table"]);
  const defId = f.sink.def({
    kind: "table",
    name: n.name,
    line: st.line,
    endLine: st.endLine,
    statement,
    attrs: {},
  });
  columns.forEach((col, k) => {
    f.sink.column({
      defId,
      table: n.name,
      name: col.name,
      position: k + 1,
      definedBy: "create_table",
      statement,
      line: col.line,
      attrs: col.attrs,
    });
  });
  for (const k of constraints) emitConstraint(f, defId, n.name, k);
  return issues.length > 0 ? unparsed(issues.slice(0, 3).join("; ")) : PARSED;
}

// --- CREATE INDEX -----------------------------------------------------------------------------------------------------

function createIndex(c: Cursor, st: Statement, f: FileContext, unique: boolean): StatementOutcome {
  const n = ownName(c, f);
  if (n === null) return unparsed("CREATE INDEX without a name");
  if (n.foreign) return SKIPPED;
  if (!c.accept("ON")) return unparsed(`index ${n.name}: no ON`);
  const t = c.name();
  if (t === null) return unparsed(`index ${n.name}: no table`);
  if ((t.parts[t.parts.length - 1] as string).startsWith("#")) return SKIPPED;
  const table = localName(t, f.owner).name;
  if (!c.isOp("(")) return unparsed(`index ${n.name}: no column list`);
  const close = c.matching();
  const columns: string[] = [];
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
    if (single !== null) columns.push(single);
    cols.push({
      position: k + 1,
      column: single,
      expression: single === null ? c.textOf(a, end).trim() : null,
      descending,
    });
  });
  const expressions = cols.flatMap((x) => (x.expression === null ? [] : [x.expression]));
  const attrs: Attrs = {
    table_name: table,
    unique,
    index_kind: expressions.length > 0 ? "function_based" : "normal",
  };
  put(attrs, "columns", columns);
  put(attrs, "expressions", expressions);
  const defId = f.sink.def({
    kind: "index",
    name: n.name,
    line: st.line,
    endLine: st.endLine,
    statement: unique ? "create unique index" : "create index",
    attrs,
  });
  for (const col of cols) f.sink.indexColumn({ defId, ...col });
  return PARSED;
}

// --- CREATE | ALTER PROCEDURE | FUNCTION -----------------------------------------------------------------------------

/** Parameters "@name type [= default] [OUTPUT]" in [from, to). */
function parameters(c: Cursor, from: number, to: number): Param[] {
  const out: Param[] = [];
  for (const [a, b] of c.items(from, to)) {
    const v = c.toks[a];
    if (v?.type !== "var") continue;
    let end = b;
    let mode: Param["mode"] = "IN";
    for (let k = a + 1; k < b; k++) {
      if (isOp(c.toks[k], "=")) {
        end = Math.min(end, k);
      }
      const w = word(c.toks[k]);
      if (w === "OUTPUT" || w === "OUT") {
        mode = "OUT";
        end = Math.min(end, k);
      }
    }
    out.push({ name: `@${v.value}`, mode, type: normType(c.toks, a + 1, end) });
  }
  return out;
}

function createRoutine(
  c: Cursor,
  st: Statement,
  f: FileContext,
  words: string[],
  kind: "procedure" | "function",
): StatementOutcome {
  const q = c.name();
  if (q === null) return unparsed(`CREATE ${kind.toUpperCase()} without a name`);
  const name = q.parts[q.parts.length - 1] as string;
  if (name.startsWith("#")) return SKIPPED;
  const own = localName(q, f.owner);
  if (own.foreign) return SKIPPED;
  if (isOp(c.peek(), ";") && c.peek(1)?.type === "number") c.i += 2; // the procedure number of "name;1"
  // The header runs to the first AS (or, for a function, BEGIN or RETURN) outside parentheses.
  let headerEnd = c.end;
  let depth = 0;
  for (let j = c.i; j < c.end; j++) {
    const t = c.toks[j] as Token;
    if (isOp(t, "(")) depth++;
    else if (isOp(t, ")")) depth--;
    else if (depth === 0 && t.type === "word") {
      const isAs = t.value === "AS" && word(c.toks[j - 1]) !== "EXECUTE";
      if (isAs || (kind === "function" && (t.value === "BEGIN" || t.value === "RETURN"))) {
        headerEnd = j;
        break;
      }
    }
  }
  let params: Param[] = [];
  if (c.isOp("(")) {
    const close = c.matching();
    params = parameters(c, c.i + 1, close);
    c.i = close + 1;
  } else {
    let stop = c.i;
    while (stop < headerEnd && !["WITH", "FOR", "RETURNS"].includes(word(c.toks[stop]))) stop++;
    params = parameters(c, c.i, stop);
    c.i = stop;
  }
  let returnType: string | null = null;
  if (kind === "function") {
    const r = c.toks.findIndex((t, k) => k >= c.i && k < headerEnd && t.type === "word" && t.value === "RETURNS");
    if (r >= 0) {
      let end = r + 1;
      while (end < headerEnd && word(c.toks[end]) !== "WITH") end++;
      returnType = normType(c.toks, r + 1, end).slice(0, 500);
    }
  }
  const attrs: Attrs = {
    qualified_name: own.name,
    signature: signatureOf({ params, returnType }),
    visibility: "standalone",
  };
  put(
    attrs,
    "parameters",
    params.map((p) => `${p.name} ${p.mode} ${p.type}`),
  );
  if (returnType !== null) attrs.return_type = returnType;
  attrs.end_line = st.endLine;
  const defId = f.sink.def({
    kind,
    name: own.name,
    line: st.line,
    endLine: st.endLine,
    statement: statementText(words),
    attrs,
  });
  scanCode(c.toks, Math.min(headerEnd + 1, c.end), f, () => ({ def: defId }));
  return PARSED;
}

// ---------------------------------------------------------------------------------------------------------------
// ALTER

function readAlter(c: Cursor, st: Statement, f: FileContext): StatementOutcome {
  c.accept("ALTER");
  const kw = word(c.peek());
  if (kw === "TABLE") {
    c.i++;
    return alterTable(c, f);
  }
  if (kw === "PROC" || kw === "PROCEDURE") {
    c.i++;
    return createRoutine(c, st, f, ["alter", "procedure"], "procedure");
  }
  if (kw === "FUNCTION") {
    c.i++;
    return createRoutine(c, st, f, ["alter", "function"], "function");
  }
  if (kw === "VIEW") {
    c.i++;
    return createView(c, st, { ...f, sink: guarded(f.sink) }, ["alter", "view"], false);
  }
  return SKIPPED; // ALTER DATABASE, INDEX, TRIGGER, ...
}

const ACTIONS = new Set(["ADD", "DROP", "MODIFY", "ALTER", "REPLACE"]);

function alterTable(c: Cursor, f: FileContext): StatementOutcome {
  const q = c.name();
  if (q === null) return unparsed("ALTER TABLE without a name");
  const line = (c.toks[0] as Token).line;
  if ((q.parts[q.parts.length - 1] as string).startsWith("#")) return SKIPPED;
  const own = localName(q, f.owner);
  const table = own.name;
  f.sink.touch({ operation: "alter", kindHint: "table", name: table, column: null, line });
  if (own.foreign) return PARSED;
  const issues: string[] = [];
  const segmentEnd = (): number => {
    let depth = 0;
    for (let j = c.i; j < c.end; j++) {
      const t = c.toks[j] as Token;
      if (isOp(t, "(")) depth++;
      else if (isOp(t, ")")) depth--;
      else if (depth === 0 && j > c.i && t.type === "word" && ACTIONS.has(t.value) && word(c.toks[j - 1]) !== "WITH")
        return j;
    }
    return c.end;
  };
  const itemsOf = (end: number): [number, number][] => {
    if (c.isOp("(")) {
      const close = c.matching();
      const inner = c.items(c.i + 1, close);
      c.i = close + 1;
      return inner;
    }
    return c.items(c.i, end);
  };
  const add = (a: number, b: number) => {
    const item = new Cursor(c.toks, c.text, a, b);
    item.accept("COLUMN");
    if (isConstraintStart(item)) {
      const k = tableConstraint(item, b, f);
      if (k === null) issues.push(`constraint at line ${(c.toks[a] as Token).line} not understood`);
      else emitConstraint(f, null, table, k);
      return;
    }
    const col = columnDefinition(item, b, f);
    if (col === null) {
      issues.push(`ADD at line ${(c.toks[a] as Token).line} not understood`);
      return;
    }
    if (col.issue) issues.push(col.issue);
    f.sink.column({
      defId: null,
      table,
      name: col.name,
      position: null,
      definedBy: "alter_table",
      statement: "alter table add",
      line: col.line,
      attrs: col.attrs,
    });
    for (const k of col.constraints) emitConstraint(f, null, table, k);
  };
  const modify = (a: number, b: number) => {
    const item = new Cursor(c.toks, c.text, a, b);
    item.accept("COLUMN");
    const col = columnDefinition(item, b, f);
    if (col === null || col.issue) {
      issues.push(col?.issue ?? `MODIFY at line ${(c.toks[a] as Token).line} not understood`);
      return;
    }
    f.sink.columnChange?.({
      table,
      name: col.name,
      action: "modify",
      attrs: col.attrs,
      statement: "alter table modify",
      line: col.line,
    });
  };
  while (!c.done) {
    const verb = word(c.peek());
    if (!ACTIONS.has(verb) || word(c.peek(-1)) === "WITH") {
      c.i++;
      continue;
    }
    c.i++;
    const end = segmentEnd();
    if (verb === "ADD") {
      for (const [a, b] of itemsOf(end)) add(a, b);
    } else if (verb === "DROP") {
      const at = (c.peek() as Token | undefined)?.line ?? line;
      const constraint = c.accept("CONSTRAINT")
        ? identValue(c.peek())
        : c.accept("PRIMARY", "KEY")
          ? "PRIMARY KEY"
          : null;
      if (constraint !== null)
        f.sink.removal?.({
          target: "constraint",
          kind: null,
          name: table,
          item: constraint,
          to: null,
          parent: null,
          sure: true,
          line: at,
        });
      else if (!c.accept("PARTITION")) {
        c.accept("COLUMN");
        for (const [a, b] of itemsOf(end)) {
          const v = identValue(c.toks[a]);
          if (v !== null && b > a)
            f.sink.columnChange?.({
              table,
              name: v,
              action: "drop",
              attrs: {},
              statement: "alter table drop",
              line: (c.toks[a] as Token).line,
            });
        }
      }
    } else if (verb === "MODIFY" || (verb === "ALTER" && c.isWord("COLUMN"))) {
      c.accept("COLUMN");
      for (const [a, b] of itemsOf(end)) modify(a, b);
    }
    c.i = Math.max(c.i, end);
  }
  return issues.length > 0 ? unparsed(issues.slice(0, 3).join("; ")) : PARSED;
}

// ---------------------------------------------------------------------------------------------------------------
// DROP, TRUNCATE

function readDrop(c: Cursor, f: FileContext): StatementOutcome {
  c.accept("DROP");
  const kindWord = word(c.peek());
  const kind = DROP_KINDS[kindWord];
  if (kind === undefined) return SKIPPED; // DROP DATABASE, DEFAULT, RULE, ...
  c.i++;
  c.accept("IF", "EXISTS");
  const line = (c.toks[0] as Token).line;
  const names: { name: string; parent: string | null; foreign: boolean }[] = [];
  let named = false;
  for (;;) {
    const q = c.name();
    if (q === null) break;
    named = true;
    const last = q.parts[q.parts.length - 1] as string;
    if (!last.startsWith("#")) {
      // Sybase drops an index as table.index; the index is the last part of the name.
      const written = kind === "index" && q.link === null ? { parts: [last], link: null } : q;
      const parent = kind === "index" && q.link === null && q.parts.length > 1 ? (q.parts.at(-2) as string) : null;
      names.push({ ...localName(written, f.owner), parent });
    }
    if (!c.acceptOp(",")) break;
  }
  if (names.length === 0) return named ? SKIPPED : unparsed(`DROP ${kindWord} without a name`);
  // SQL Server writes the table after the index: DROP INDEX i ON t.
  const on = kind === "index" && c.accept("ON") ? (c.name()?.parts.at(-1) ?? null) : null;
  for (const { name, parent, foreign } of names) {
    f.sink.touch({ operation: "drop", kindHint: kind, name, column: null, line });
    if (!foreign)
      f.sink.removal?.({
        target: "object",
        kind,
        name,
        item: null,
        to: null,
        parent: parent ?? on,
        sure: true,
        line,
      });
  }
  return PARSED;
}

function readTruncate(c: Cursor, f: FileContext): StatementOutcome {
  c.accept("TRUNCATE");
  const counted = "truncate"; // counted by kind; the touch below is kept (it records which file empties which table)
  if (!c.accept("TABLE")) return { status: "skipped", kind: counted };
  const q = c.name();
  if (q === null) return unparsed("TRUNCATE TABLE without a name");
  if ((q.parts[q.parts.length - 1] as string).startsWith("#")) return { status: "skipped", kind: counted };
  f.sink.touch({
    operation: "truncate",
    kindHint: "table",
    name: localName(q, f.owner).name,
    column: null,
    line: (c.toks[0] as Token).line,
  });
  return { status: "parsed", kind: counted };
}
