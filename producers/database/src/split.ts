// Splits a script into SQL*Plus commands and statements, the way SQL*Plus reads it: a SQL statement ends at ";" or
// at a "/" line; a PL/SQL unit (CREATE PROCEDURE, FUNCTION, PACKAGE, TRIGGER, TYPE BODY, an anonymous block) ends at
// a "/" line only. SQL*Plus commands are recognized at the start of a statement and end with their line. Statements
// are yielded one at a time, so memory is bounded by the largest statement, not by the file.
import { Lexer, type Token } from "./lexer.ts";

export interface Statement {
  kind: "statement";
  tokens: Token[];
  line: number;
  endLine: number;
  plsql: boolean;
  /**
   * How it ended: ";", "/", a T-SQL "go" line, the end of the file, or a statement start found where a terminator
   * was missing.
   */
  end: "semicolon" | "slash" | "go" | "eof" | "recovery";
}

export interface SqlPlusCommand {
  kind: "sqlplus";
  /** Canonical command name in upper case: PROMPT, START, @, @@, SET, EXECUTE, ... */
  command: string;
  /** The rest of the line after the command word. */
  args: string;
  line: number;
}

export type ScriptUnit = Statement | SqlPlusCommand;

/** SQL*Plus commands and the shortest abbreviation SQL*Plus accepts. */
const SQLPLUS: readonly (readonly [string, number])[] = [
  ["ACCEPT", 3],
  ["APPEND", 1],
  ["ARCHIVE", 4],
  ["ATTRIBUTE", 4],
  ["BREAK", 3],
  ["BTITLE", 3],
  ["CHANGE", 1],
  ["CLEAR", 2],
  ["COLUMN", 3],
  ["COMPUTE", 4],
  ["CONNECT", 4],
  ["COPY", 4],
  ["DEFINE", 3],
  ["DEL", 3],
  ["DESCRIBE", 4],
  ["DISCONNECT", 4],
  ["EDIT", 2],
  ["EXECUTE", 4],
  ["EXIT", 4],
  ["GET", 3],
  ["HOST", 2],
  ["INPUT", 1],
  ["LIST", 1],
  ["PASSWORD", 5],
  ["PAUSE", 3],
  ["PRINT", 3],
  ["PROMPT", 3],
  ["QUIT", 4],
  ["RECOVER", 4],
  ["REMARK", 3],
  ["REPFOOTER", 4],
  ["REPHEADER", 4],
  ["RUN", 3],
  ["SAVE", 3],
  ["SET", 3],
  ["SHOW", 3],
  ["SHUTDOWN", 8],
  ["SPOOL", 3],
  ["START", 3],
  ["STARTUP", 7],
  ["STORE", 3],
  ["TIMING", 4],
  ["TTITLE", 3],
  ["UNDEFINE", 5],
  ["VARIABLE", 3],
  ["WHENEVER", 8],
  ["XQUERY", 6],
];

/** SET followed by these words is SQL, not the SQL*Plus SET command. */
const SQL_SET = new Set(["TRANSACTION", "ROLE", "CONSTRAINT", "CONSTRAINTS"]);

const PLSQL_CREATE = new Set(["PROCEDURE", "FUNCTION", "PACKAGE", "TRIGGER", "LIBRARY", "JAVA"]);

/** The canonical SQL*Plus command a line starts with, or null when the line is SQL. */
export function sqlPlusCommand(line: string): { command: string; args: string } | null {
  const m = /^\s*(@@|@|!|\$|[A-Za-z]+)(.*)$/s.exec(line);
  if (!m) return null;
  const head = m[1] as string;
  const rest = (m[2] as string).trim();
  if (head === "@" || head === "@@") return { command: head, args: rest };
  if (head === "!" || head === "$") return { command: "HOST", args: rest };
  // A command word ends at a space; "set_x := 1" or "start_date" are not commands.
  if (rest !== "" && !/^\s/.test(m[2] as string) && !/^[;'"]/.test(m[2] as string)) return null;
  const word = head.toUpperCase();
  for (const [name, min] of SQLPLUS) {
    if (word.length >= min && name.startsWith(word)) {
      if (name === "SET" && SQL_SET.has((rest.split(/\s+/)[0] ?? "").toUpperCase())) return null;
      return { command: name, args: rest.replace(/;\s*$/, "") };
    }
  }
  return null;
}

type Mode = "undecided" | "sql" | "plsql" | "type_spec";

/** Decides whether the statement started by these tokens is PL/SQL, once enough tokens are known. */
function modeOf(tokens: readonly Token[], final: boolean): Mode {
  const words: string[] = [];
  for (const t of tokens) {
    if (t.type !== "word") break;
    words.push(t.value);
    if (words.length >= 6) break;
  }
  const first = words[0];
  if (first === "DECLARE" || first === "BEGIN") return "plsql";
  if (first !== "CREATE") return tokens.length > 0 ? "sql" : "undecided";
  const known = final || tokens.length > words.length;
  let i = 1;
  if (words[i] === "OR") {
    if (words[i + 1] === undefined && !known) return "undecided";
    if (words[i + 1] === "REPLACE") i += 2;
  }
  if (words[i] === "EDITIONABLE" || words[i] === "NONEDITIONABLE") i++;
  const kind = words[i];
  if (kind === undefined) return known ? "sql" : "undecided";
  if (PLSQL_CREATE.has(kind)) return "plsql";
  if (kind === "TYPE") {
    const next = words[i + 1];
    if (next === undefined) return known ? "type_spec" : "undecided";
    return next === "BODY" ? "plsql" : "type_spec";
  }
  return "sql";
}

/** Keywords that start a statement when they begin a line at parenthesis depth 0 and a ";" was forgotten. */
function startsStatement(tok: Token, head: string, prev: Token | undefined): boolean {
  if (!tok.nl || tok.type !== "word" || prev === undefined) return false;
  const p = prev.type === "word" ? prev.value : prev.type === "op" ? prev.value : "";
  if (p === "," || p === "GRANT" || p === "REVOKE" || p === "OR" || p === "ON" || p === "OF") return false;
  switch (tok.value) {
    case "CREATE":
      return head !== "GRANT" && head !== "REVOKE";
    case "COMMENT":
      return true;
    case "INSERT":
      return head !== "MERGE" && !["THEN", "ALL", "FIRST", "ELSE", "INSTEAD"].includes(p);
    case "ALTER":
    case "TRUNCATE":
    case "RENAME":
      return head !== "GRANT" && head !== "REVOKE" && head !== "ALTER";
    case "DROP":
      return head !== "ALTER" && head !== "GRANT" && head !== "REVOKE";
    case "UPDATE":
    case "DELETE":
      return (
        !["MERGE", "GRANT", "REVOKE", "SELECT", "WITH", "ALTER", "CREATE"].includes(head) &&
        !["FOR", "THEN", "ELSE", "BEFORE", "AFTER"].includes(p)
      );
    default:
      return false;
  }
}

/** A PL/SQL unit ends without "/" when CREATE starts a line right after "END [name];". */
function plsqlEndsBefore(tok: Token, tokens: readonly Token[]): boolean {
  if (!tok.nl || tok.type !== "word" || tok.value !== "CREATE") return false;
  const n = tokens.length;
  const last = tokens[n - 1];
  if (last?.type !== "op" || last.value !== ";") return false;
  const a = tokens[n - 2];
  const b = tokens[n - 3];
  if (a?.type === "word" && a.value === "END") return true;
  return (a?.type === "word" || a?.type === "qident") && b?.type === "word" && b.value === "END";
}

export function* splitScript(text: string): Generator<ScriptUnit> {
  const lx = new Lexer(text);
  let tokens: Token[] = [];
  let mode: Mode = "undecided";
  let depth = 0;
  const flush = (end: Statement["end"], endLine: number): Statement | null => {
    if (tokens.length === 0) return null;
    if (mode === "undecided") mode = modeOf(tokens, true);
    const first = tokens[0] as Token;
    const st: Statement = { kind: "statement", tokens, line: first.line, endLine, plsql: mode === "plsql", end };
    tokens = [];
    mode = "undecided";
    depth = 0;
    return st;
  };
  for (;;) {
    if (tokens.length === 0) {
      lx.skipTrivia();
      if (lx.pos >= lx.text.length) break;
      if (lx.atLineStart) {
        const cmd = sqlPlusCommand(lx.restOfLine());
        if (cmd) {
          const line = lx.line;
          lx.skipLine();
          yield { kind: "sqlplus", command: cmd.command, args: cmd.args, line };
          continue;
        }
      }
    }
    const tok = lx.next();
    if (tok === null) break;
    if (tokens.length === 0) {
      // A "/" after a ";" runs the same buffer again; an empty ";" does nothing.
      if (tok.type === "slash" || (tok.type === "op" && tok.value === ";")) continue;
    }
    if (tok.type === "slash") {
      const st = flush("slash", tok.line);
      if (st) yield st;
      continue;
    }
    if (mode === "undecided" && tokens.length > 0) mode = modeOf(tokens, false);
    if (tokens.length > 0 && depth <= 0) {
      const head = tokens[0]?.type === "word" ? (tokens[0] as Token).value : "";
      const recover =
        mode === "plsql"
          ? plsqlEndsBefore(tok, tokens)
          : mode !== "undecided" && startsStatement(tok, head, tokens.at(-1));
      if (recover) {
        const st = flush("recovery", tok.line);
        if (st) yield st;
      }
    }
    if (tok.type === "op") {
      if (tok.value === "(") depth++;
      else if (tok.value === ")") depth--;
      else if (tok.value === ";") {
        if (mode === "undecided") mode = modeOf(tokens, true);
        if (mode === "sql" || (mode === "type_spec" && depth <= 0)) {
          const st = flush("semicolon", tok.line);
          if (st) yield st;
          continue;
        }
      }
    }
    tokens.push(tok);
  }
  const st = flush("eof", lx.line);
  if (st) yield st;
}

// ---------------------------------------------------------------------------------------------------------------
// Transact-SQL (Sybase ASE, SQL Server): a batch ends at a "go" line; inside a batch a statement ends at ";" or where
// the next statement visibly starts. The body of a procedure, function, trigger or view runs to the end of its batch,
// whatever it contains; so does a conditional block (IF, WHILE, BEGIN), whose DDL the reader finds by itself.

/** A "go" line: GO alone, optionally followed by a repeat count and a comment. */
const GO_REST = /^\s*(\d+\s*)?(--.*)?$/;
const ROUTINE_KINDS = new Set(["PROC", "PROCEDURE", "FUNCTION", "TRIGGER", "VIEW", "RULE", "DEFAULT"]);
const BLOCK_HEADS = new Set(["IF", "WHILE", "BEGIN", "ELSE"]);
/** Words that start a statement when they begin a line outside parentheses and no terminator came before. */
const ALWAYS_STARTS = new Set([
  "CREATE",
  "ALTER",
  "TRUNCATE",
  "EXEC",
  "EXECUTE",
  "PRINT",
  "DECLARE",
  "IF",
  "WHILE",
  "GRANT",
  "REVOKE",
  "USE",
  "RETURN",
  "COMMIT",
  "ROLLBACK",
  "RAISERROR",
  "WAITFOR",
  "INSERT",
  "SETUSER",
  "OPEN",
  "FETCH",
  "CLOSE",
  "DEALLOCATE",
]);

/** What CREATE | ALTER can only start at the top of a batch: it ends the routine or block before it. */
const BATCH_FIRST_KINDS = new Set(["PROC", "PROCEDURE", "FUNCTION", "TRIGGER", "VIEW", "RULE", "DEFAULT"]);
/** BEGIN followed by one of these opens a transaction, not a block: no END closes it. */
const BEGIN_NOT_A_BLOCK = new Set(["TRAN", "TRANSACTION", "DISTRIBUTED"]);

const word = (t: Token | undefined): string => (t !== undefined && t.type === "word" ? t.value : "");
const isTempName = (t: Token | undefined): boolean => t?.type === "word" && t.value.startsWith("#");

/**
 * True when `tok`, first on its line inside a routine (or an IF / WHILE block) of a batch that has no "go", starts the
 * next statement of the script instead of continuing the body. A procedure, function, trigger or view can only be the
 * first statement of a batch, so such a CREATE | ALTER always ends what precedes it; in a routine, GRANT, REVOKE,
 * SETUSER and USE do too, and so do a permanent table or procedure DROP, CREATE TABLE or ALTER TABLE; once a body
 * wrapped in BEGIN ... END has ended, any statement keyword of the script does.
 */
function endsBody(tok: Token, ahead: readonly Token[], routine: boolean, wrappedEnded: boolean): boolean {
  if (!tok.nl || tok.type !== "word") return false;
  const a = word(ahead[0]);
  switch (tok.value) {
    case "CREATE":
    case "ALTER": {
      const kind = a === "OR" && word(ahead[1]) === "ALTER" ? word(ahead[2]) : a;
      if (BATCH_FIRST_KINDS.has(kind)) return true;
      if (routine && a === "TABLE" && !isTempName(ahead[1])) return true;
      return wrappedEnded;
    }
    case "DROP":
      return (
        routine &&
        (wrappedEnded ||
          (["PROC", "PROCEDURE", "FUNCTION", "VIEW", "TABLE", "INDEX"].includes(a) && !isTempName(ahead[1])))
      );
    case "GRANT":
    case "REVOKE":
    case "SETUSER":
    case "USE":
      return routine;
    case "INSERT":
    case "EXEC":
    case "EXECUTE":
      return routine && wrappedEnded;
    default:
      return false;
  }
}

function isRoutineStart(tokens: readonly Token[]): boolean {
  const word = (k: number) => (tokens[k]?.type === "word" ? (tokens[k] as Token).value : "");
  if (word(0) !== "CREATE" && word(0) !== "ALTER") return false;
  let k = 1;
  if (word(1) === "OR" && word(2) === "ALTER") k = 3;
  return ROUTINE_KINDS.has(word(k));
}

/** True when `tok`, first on its line, starts a new statement after the tokens of one that has no terminator. */
function tsqlStartsStatement(tok: Token, tokens: readonly Token[]): boolean {
  if (!tok.nl || tok.type !== "word") return false;
  const head = tokens[0]?.type === "word" ? (tokens[0] as Token).value : "";
  const prev = tokens.at(-1);
  const p = prev?.type === "word" || prev?.type === "op" ? (prev as Token).value : "";
  if (BLOCK_HEADS.has(head) || p === "," || p === "(") return false;
  switch (tok.value) {
    case "DROP":
      return head !== "ALTER" && head !== "GRANT" && head !== "REVOKE";
    case "UPDATE":
      return !["GRANT", "REVOKE", "CREATE", "DECLARE"].includes(head) && p !== "FOR" && p !== "ON";
    case "DELETE":
      return !["GRANT", "REVOKE", "CREATE", "DECLARE"].includes(head) && p !== "ON";
    case "SELECT":
      return (
        !["INSERT", "DECLARE", "CREATE"].includes(head) && !["UNION", "ALL", "INTO", "AS", "FOR", "IN"].includes(p)
      );
    case "SET":
      return head !== "UPDATE" && head !== "DECLARE";
    case "INSERT":
      return head !== "GRANT" && head !== "REVOKE";
    case "CREATE":
      return head !== "GRANT" && head !== "REVOKE";
    default:
      if (!ALWAYS_STARTS.has(tok.value)) return false;
      // A GRANT or REVOKE line after a finished one starts another (grants come in series); the other words can be
      // privileges of the one being read (EXECUTE) and stay with it.
      if (head === "GRANT" || head === "REVOKE")
        return (tok.value === "GRANT" || tok.value === "REVOKE") && !["WITH", "FOR", "OPTION"].includes(p);
      return true;
  }
}

export function* splitTsql(text: string): Generator<Statement> {
  const lx = new Lexer(text, "tsql");
  let tokens: Token[] = [];
  let depth = 0;
  let routine = false;
  let block = false;
  // The BEGIN / CASE nesting of a routine body, to know when a body wrapped in BEGIN ... END has ended.
  let nest: ("B" | "C")[] = [];
  let wrapped = false;
  let wrappedEnded = false;
  const flush = (end: Statement["end"], endLine: number): Statement | null => {
    if (tokens.length === 0) return null;
    const first = tokens[0] as Token;
    const st: Statement = { kind: "statement", tokens, line: first.line, endLine, plsql: routine, end };
    tokens = [];
    depth = 0;
    routine = false;
    block = false;
    nest = [];
    wrapped = false;
    wrappedEnded = false;
    return st;
  };
  const track = (tok: Token): void => {
    if (tok.type !== "word") return;
    const prev = tokens.at(-1);
    if (tok.value === "BEGIN") {
      if (nest.length === 0) wrapped = word(prev) === "AS";
      nest.push("B");
      wrappedEnded = false;
    } else if (BEGIN_NOT_A_BLOCK.has(tok.value) && word(prev) === "BEGIN") {
      nest.pop();
    } else if (tok.value === "CASE") {
      nest.push("C");
    } else if (tok.value === "END") {
      const top = nest.pop();
      if (nest.length === 0 && top === "B" && wrapped) wrappedEnded = true;
    }
  };
  for (;;) {
    const tok = lx.next();
    if (tok === null) break;
    if (tok.nl && tok.type === "word" && tok.value === "GO" && GO_REST.test(lx.restOfLine())) {
      const st = flush("go", tok.line);
      if (st) yield st;
      lx.skipLine();
      continue;
    }
    if (tokens.length === 0 && tok.type === "op" && tok.value === ";") continue;
    if (tokens.length > 0 && tokens.length <= 4 && !routine && !block) {
      routine = isRoutineStart(tokens);
    }
    if (tokens.length === 1 && tokens[0]?.type === "word") block = BLOCK_HEADS.has((tokens[0] as Token).value);
    if ((routine || block) && tokens.length > 0 && depth <= 0 && tok.nl && tok.type === "word") {
      // No "go": a script can hold several procedures, or a procedure followed by its GRANT.
      if (endsBody(tok, lx.peek(3), routine, wrappedEnded)) {
        const st = flush("recovery", tok.line);
        if (st) yield st;
      }
    }
    if (!routine && !block && tokens.length > 0 && depth <= 0) {
      if (tok.type === "op" && tok.value === ";") {
        const st = flush("semicolon", tok.line);
        if (st) yield st;
        continue;
      }
      if (tsqlStartsStatement(tok, tokens)) {
        const st = flush("recovery", tok.line);
        if (st) yield st;
      }
    }
    if (tok.type === "op") {
      if (tok.value === "(") depth++;
      else if (tok.value === ")") depth--;
    }
    if (routine) track(tok);
    tokens.push(tok);
  }
  const st = flush("eof", lx.line);
  if (st) yield st;
}
