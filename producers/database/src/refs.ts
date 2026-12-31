// Names found inside code: PL/SQL bodies, view queries, trigger bodies, anonymous blocks, subqueries of scripts.
// A tolerant scanner, not a SQL parser: it reads relations in FROM, JOIN, INTO, UPDATE, MERGE and USING positions,
// the aliases they get, TABLE.COLUMN and alias.COLUMN pairs, INSERT column lists and UPDATE SET lists, %TYPE and
// %ROWTYPE, calls, and unqualified identifiers of statements that name one relation. Everything it emits is a raw
// reference, resolved against the objects of every file once all files are read (inference evidence).
import { identValue, RESERVED } from "./cursor.ts";
import type { FactSink, RawRef, RefSource } from "./facts.ts";
import type { Token } from "./lexer.ts";

export interface ScanOptions {
  /** Who owns a reference found at this token index. */
  sourceAt(index: number): RefSource;
  /** Table of a trigger: :NEW.X and :OLD.X are its columns. */
  triggerTable?: string | null;
  /** Correlation names of a trigger (NEW, OLD, or the REFERENCING aliases). */
  bindNames?: ReadonlySet<string>;
}

interface Dotted {
  parts: string[];
  line: number;
  source: RefSource;
  call: boolean;
  usage: string;
}

interface SqlContext {
  depth: number;
  head: string;
  /** Alias or relation name -> relation name; null for a subquery, a CTE, DUAL or an ambiguous alias. */
  aliases: Map<string, string | null>;
  relations: Set<string>;
  /** FROM items that are not named relations (subqueries, CTEs, collections). */
  anonymous: number;
  ctes: Set<string>;
  target: string | null;
  dotted: Dotted[];
  bare: Map<string, { line: number; source: RefSource }>;
  insertAll: boolean;
}

/** Words after which a name is declared, not referenced (PROCEDURE p, END p, CURSOR c, TYPE t, ...). */
const DECLARES = new Set([
  "PROCEDURE",
  "FUNCTION",
  "END",
  "CURSOR",
  "TYPE",
  "SUBTYPE",
  "PACKAGE",
  "BODY",
  "TRIGGER",
  "GOTO",
]);
/** Table functions of the SQL language that take the place of a relation. */
const TABLE_FUNCTIONS = new Set(["TABLE", "THE", "LATERAL", "ONLY", "XMLTABLE", "JSON_TABLE"]);

/** Statement starts after which a lone name followed by ";" is a procedure call. */
const CALL_STARTS = new Set([";", "BEGIN", "THEN", "ELSE", "LOOP", "EXCEPTION", "DECLARE"]);
const NOT_RELATIONS = new Set(["DUAL"]);
/** Tokens after which a PL/SQL declaration or a parameter starts (NAME TYPE, NAME IN TYPE, NAME CONSTANT ...). */
const DECLARATION_STARTS = new Set([";", "IS", "AS", "DECLARE", "(", ","]);
/** Words that may follow a declared name although they are reserved. */
const DECLARATION_WORDS = new Set(["CONSTANT", "IN", "OUT", "EXCEPTION"]);

const sourceId = (s: RefSource): string => ("def" in s ? `d${s.def}` : "member" in s ? `m${s.member}` : "f");

export function scanRefs(toks: readonly Token[], from: number, to: number, sink: FactSink, opt: ScanOptions): void {
  const stack: SqlContext[] = [];
  const parens: { fromItem: boolean }[] = [];
  let depth = 0;
  let expect: { usage: string; list: boolean; columns: boolean; target: boolean } | null = null;
  let afterRel: { list: boolean; name: string | null; alias: boolean; columnsFor: string | null } | null = null;
  let setList: { depth: number; relation: string | null; expectTarget: boolean } | null = null;
  let nextParenFromItem = false;

  const emit = (r: Omit<RawRef, "source">, at: number): void => sink.ref({ ...r, source: opt.sourceAt(at) });
  // Variables, records and parameters each unit declares: NAME.FIELD of a local is never TABLE.COLUMN, even when
  // the record is named like a table (titu cursortable%ROWTYPE; ... titu.NISSUIDEN).
  const locals = new Map<string, Set<string>>();
  const isLocal = (source: RefSource, name: string): boolean => locals.get(sourceId(source))?.has(name) === true;
  const declare = (k: number, name: string): void => {
    const id = sourceId(opt.sourceAt(k));
    let set = locals.get(id);
    if (set === undefined) {
      set = new Set();
      locals.set(id, set);
    }
    set.add(name);
  };
  const top = (): SqlContext | undefined => stack[stack.length - 1];
  const word = (k: number): string | null => {
    const t = toks[k];
    return k < to && t !== undefined && t.type === "word" ? t.value : null;
  };
  const op = (k: number): string | null => {
    const t = toks[k];
    return k < to && t !== undefined && t.type === "op" ? t.value : null;
  };
  const prevValue = (k: number): string => {
    const t = toks[k - 1];
    return k - 1 >= from && t !== undefined && (t.type === "word" || t.type === "op") ? t.value : "";
  };

  const lookupAlias = (name: string, closing?: SqlContext): string | null | undefined => {
    if (closing?.aliases.has(name)) return closing.aliases.get(name) as string | null;
    for (let s = stack.length - 1; s >= 0; s--) {
      const ctx = stack[s] as SqlContext;
      if (ctx.aliases.has(name)) return ctx.aliases.get(name) as string | null;
    }
    return undefined;
  };

  const close = (ctx: SqlContext): void => {
    for (const d of ctx.dotted) {
      const via = lookupAlias(d.parts[0] as string, ctx);
      const rest = d.parts.slice(1);
      if (via === null) continue; // an alias of a subquery, a CTE or DUAL: nothing to resolve
      if (via === undefined && isLocal(d.source, d.parts[0] as string)) continue;
      if (via !== undefined) {
        if (rest.length === 1) {
          sink.ref({
            source: d.source,
            form: "column",
            a: via,
            b: rest[0] as string,
            c: null,
            usage: d.usage,
            line: d.line,
          });
        }
        continue;
      }
      sink.ref({
        source: d.source,
        form: "dotted",
        a: d.parts[0] as string,
        b: d.parts[1] ?? null,
        c: d.parts[2] ?? null,
        usage: d.usage,
        line: d.line,
        call: d.call,
      });
    }
    if (ctx.relations.size === 1 && ctx.anonymous === 0) {
      const relation = [...ctx.relations][0] as string;
      for (const [name, at] of ctx.bare) {
        if (ctx.aliases.has(name) || name === relation) continue;
        sink.ref({
          source: at.source,
          form: "implicit_column",
          a: relation,
          b: name,
          c: null,
          usage: "select",
          line: at.line,
        });
      }
    }
  };
  const closeAbove = (d: number): void => {
    while (stack.length > 0 && (top() as SqlContext).depth > d) close(stack.pop() as SqlContext);
  };

  /** Reads NAME(.NAME)* from k; returns the parts and the index after them. */
  const chain = (k: number): { parts: string[]; next: number } => {
    const parts = [identValue(toks[k]) as string];
    let j = k + 1;
    while (j + 1 < to && op(j) === "." && identValue(toks[j + 1]) !== null) {
      parts.push(identValue(toks[j + 1]) as string);
      j += 2;
    }
    return { parts, next: j };
  };

  /** Reads a column list "(a, b.c, ...)" at k for relation rel; returns the index after ")". */
  const columnList = (k: number, rel: string | null, usage: string): number => {
    let j = k + 1;
    let d = 1;
    while (j < to && d > 0) {
      const t = toks[j] as Token;
      if (t.type === "op" && t.value === "(") d++;
      else if (t.type === "op" && t.value === ")") d--;
      else if (d === 1 && identValue(t) !== null && op(j - 1) !== ".") {
        const c = chain(j);
        const col = c.parts[c.parts.length - 1] as string;
        if (rel !== null && !(t.type === "word" && RESERVED.has(t.value))) {
          emit({ form: "column", a: rel, b: col, c: null, usage, line: t.line }, j);
        }
        j = c.next;
        continue;
      }
      j++;
    }
    return j;
  };

  let i = from;
  while (i < to) {
    const t = toks[i] as Token;
    const ctx = top();

    if (t.type === "op") {
      if (t.value === "(") {
        const next = word(i + 1);
        if (afterRel?.columnsFor && next !== "SELECT" && next !== "WITH") {
          i = columnList(i, afterRel.columnsFor, "insert");
          afterRel = null;
          continue;
        }
        if (setList?.expectTarget && depth === setList.depth) {
          i = columnList(i, setList.relation, "update");
          setList.expectTarget = false;
          continue;
        }
        const fromItem = nextParenFromItem || (expect !== null && (next === "SELECT" || next === "WITH"));
        parens.push({ fromItem });
        nextParenFromItem = false;
        if (fromItem && ctx) ctx.anonymous++;
        expect = null;
        afterRel = null;
        depth++;
        i++;
        continue;
      }
      if (t.value === ")") {
        const frame = parens.pop();
        depth--;
        closeAbove(depth);
        afterRel = frame?.fromItem ? { list: true, name: null, alias: true, columnsFor: null } : null;
        if (setList && depth < setList.depth) setList = null;
        i++;
        continue;
      }
      if (t.value === ";") {
        closeAbove(-1);
        expect = null;
        afterRel = null;
        setList = null;
        depth = 0;
        parens.length = 0;
        i++;
        continue;
      }
      if (t.value === ",") {
        if (afterRel?.list) expect = { usage: "select", list: true, columns: false, target: false };
        afterRel = null;
        if (setList && depth === setList.depth) setList.expectTarget = true;
        i++;
        continue;
      }
      afterRel = null;
      i++;
      continue;
    }

    if (t.type === "bind") {
      const names = opt.bindNames ?? new Set(["NEW", "OLD"]);
      if (opt.triggerTable && names.has(t.value) && op(i + 1) === "." && identValue(toks[i + 2]) !== null) {
        emit(
          {
            form: "column",
            a: opt.triggerTable,
            b: identValue(toks[i + 2]) as string,
            c: null,
            usage: "other",
            line: t.line,
          },
          i,
        );
        i += 3;
        continue;
      }
      i++;
      continue;
    }

    const value = identValue(t);
    if (value === null) {
      afterRel = null;
      i++;
      continue;
    }
    const isWord = t.type === "word";
    const reserved = isWord && RESERVED.has(value);

    // An alias right after a relation of a FROM list, an UPDATE or an INSERT target.
    if (afterRel?.alias && !reserved && op(i + 1) !== "." && op(i + 1) !== "(") {
      if (ctx) {
        const known = ctx.aliases.get(value);
        ctx.aliases.set(value, known !== undefined && known !== afterRel.name ? null : afterRel.name);
      }
      afterRel.alias = false;
      i++;
      continue;
    }
    afterRel = null;

    if (isWord) {
      const prev = prevValue(i);
      // Statement openers.
      const opener =
        value === "SELECT" ||
        value === "WITH" ||
        value === "INSERT" ||
        value === "MERGE" ||
        (value === "UPDATE" && prev !== "FOR" && prev !== "." && word(i + 1) !== "SET") ||
        (value === "DELETE" && prev !== "." && !(ctx?.head === "MERGE" && prev === "THEN"));
      if (opener && (ctx === undefined || ctx.depth < depth) && !(value === "INSERT" && ctx?.head === "MERGE")) {
        stack.push({
          depth,
          head: value,
          aliases: new Map(),
          relations: new Set(),
          anonymous: 0,
          ctes: new Set(),
          target: null,
          dotted: [],
          bare: new Map(),
          insertAll: value === "INSERT" && (word(i + 1) === "ALL" || word(i + 1) === "FIRST"),
        });
        if (value === "UPDATE") expect = { usage: "update", list: false, columns: false, target: true };
        if (value === "DELETE" && word(i + 1) !== "FROM")
          expect = { usage: "delete", list: false, columns: false, target: true };
        i++;
        continue;
      }
      const cur = top();
      const here = cur !== undefined && cur.depth === depth;
      if (here && cur) {
        if (value === "FROM") {
          const usage = cur.head === "DELETE" && prev === "DELETE" ? "delete" : "select";
          expect = { usage, list: true, columns: false, target: usage === "delete" };
          i++;
          continue;
        }
        if (value === "JOIN") {
          expect = { usage: "select", list: false, columns: false, target: false };
          i++;
          continue;
        }
        if (
          value === "INTO" &&
          (prev === "INSERT" || prev === "MERGE" || prev === "ALL" || prev === "FIRST" || cur.insertAll)
        ) {
          if (cur.head === "INSERT" || cur.head === "MERGE") {
            const usage = cur.head === "MERGE" ? "merge" : "insert";
            expect = { usage, list: false, columns: usage === "insert", target: true };
            i++;
            continue;
          }
        }
        if (value === "USING" && cur.head === "MERGE") {
          expect = { usage: "select", list: false, columns: false, target: false };
          i++;
          continue;
        }
        if (value === "SET" && (cur.head === "UPDATE" || cur.head === "MERGE")) {
          setList = { depth, relation: cur.target, expectTarget: true };
          i++;
          continue;
        }
        if (value === "INSERT" && cur.head === "MERGE" && op(i + 1) === "(") {
          i = columnList(i + 1, cur.target, "insert");
          continue;
        }
        if (value === "WHERE" || value === "RETURNING" || value === "WHEN") setList = null;
        if (cur.head === "WITH" && op(i + 1) !== "." && word(i + 1) === "AS" && op(i + 2) === "(") {
          cur.ctes.add(value);
          i++;
          continue;
        }
      }
      if (value === "TABLE" && prev === "LOCK") {
        expect = { usage: "lock", list: false, columns: false, target: false };
        i++;
        continue;
      }
    }

    if (expect) {
      if (TABLE_FUNCTIONS.has(value) && op(i + 1) === "(") {
        nextParenFromItem = true;
        expect = null;
        i++;
        continue;
      }
      if (!reserved) {
        const c = chain(i);
        let next = c.next;
        const after = toks[next];
        if (
          after !== undefined &&
          next < to &&
          after.type === "subst" &&
          after.start === (toks[next - 1] as Token).end
        ) {
          expect = null;
          i = next + 1;
          continue;
        }
        let link: string | null = null;
        if (op(next) === "@" && identValue(toks[next + 1]) !== null) {
          const l = chain(next + 1);
          link = l.parts.join(".");
          next = l.next;
        }
        const name = c.parts.join(".") + (link === null ? "" : `@${link}`);
        const local =
          c.parts.length === 1 && link === null && (stack.some((s) => s.ctes.has(name)) || NOT_RELATIONS.has(name));
        const target = top();
        if (local) {
          if (target) target.anonymous++;
          afterRel = { list: expect.list, name: null, alias: true, columnsFor: null };
        } else {
          emit({ form: "rel", a: name, b: null, c: null, usage: expect.usage, line: t.line }, i);
          if (target) {
            target.relations.add(name);
            target.aliases.set(c.parts[c.parts.length - 1] as string, name);
            if (expect.target) target.target = name;
          }
          afterRel = { list: expect.list, name, alias: true, columnsFor: expect.columns ? name : null };
        }
        expect = null;
        i = next;
        continue;
      }
      expect = null;
    }

    if (setList?.expectTarget && depth === setList.depth && !reserved) {
      const c = chain(i);
      if (op(c.next) === "=") {
        const relation =
          c.parts.length > 1 ? (lookupAlias(c.parts[0] as string) ?? c.parts[0] ?? null) : setList.relation;
        if (relation !== null) {
          emit(
            {
              form: "column",
              a: relation,
              b: c.parts[c.parts.length - 1] as string,
              c: null,
              usage: "update",
              line: t.line,
            },
            i,
          );
        }
        setList.expectTarget = false;
        i = c.next;
        continue;
      }
    }

    if (reserved) {
      i++;
      continue;
    }

    // A name in an expression or a statement.
    if ((op(i - 1) === "." && i - 1 >= from) || DECLARES.has(prevValue(i))) {
      i++;
      continue;
    }
    // A declaration outside SQL: a variable, record or parameter followed by its type or mode, or the record of a
    // cursor FOR loop.
    if (stack.length === 0 && op(i + 1) !== "." && op(i + 1) !== "(") {
      const next = toks[i + 1];
      const nextWord = word(i + 1);
      const typed =
        nextWord !== null ? !RESERVED.has(nextWord) || DECLARATION_WORDS.has(nextWord) : next?.type === "qident";
      const prev = prevValue(i);
      if ((typed && (i === from || DECLARATION_STARTS.has(prev))) || (prev === "FOR" && nextWord === "IN")) {
        declare(i, value);
        i++;
        continue;
      }
    }
    const c = chain(i);
    const subst = toks[c.next];
    if (
      subst !== undefined &&
      c.next < to &&
      subst.type === "subst" &&
      subst.start === (toks[c.next - 1] as Token).end
    ) {
      // NAME&VAR: a name built by a SQL*Plus substitution variable is not known.
      i = c.next + 1;
      continue;
    }
    const after = c.next;
    const pct = op(after) === "%" ? word(after + 1) : null;
    const called = op(after) === "(";
    const cur2 = top();
    if (c.parts.length === 1) {
      if (pct === "ROWTYPE")
        emit({ form: "rowtype", a: value, b: null, c: null, usage: "rowtype_ref", line: t.line }, i);
      else if (pct === "TYPE") {
        // variable%TYPE: a local name
      } else if (called || ((i === from || CALL_STARTS.has(prevValue(i))) && (op(after) === ";" || after >= to))) {
        // call: true marks a procedure call statement (NAME(...); or NAME; at the start of a statement), the only
        // bare call that may name a routine the DDL lacks; NAME( inside an expression is a function or a built-in.
        const statement = i === from || CALL_STARTS.has(prevValue(i));
        emit({ form: "call", a: value, b: null, c: null, usage: "call", line: t.line, call: statement }, i);
      } else if (cur2 && !cur2.bare.has(value)) {
        cur2.bare.set(value, { line: t.line, source: opt.sourceAt(i) });
      }
    } else if (pct === "TYPE" && isLocal(opt.sourceAt(i), c.parts[0] as string)) {
      // record.field%TYPE of a local record
    } else if (pct === "TYPE") {
      emit(
        {
          form: "type_ref",
          a: c.parts[0] as string,
          b: c.parts[1] ?? null,
          c: c.parts[2] ?? null,
          usage: "type_ref",
          line: t.line,
        },
        i,
      );
    } else if (pct === "ROWTYPE") {
      emit({ form: "rowtype", a: c.parts.join("."), b: null, c: null, usage: "rowtype_ref", line: t.line }, i);
    } else {
      const d: Dotted = {
        parts: c.parts,
        line: t.line,
        source: opt.sourceAt(i),
        call: called,
        usage: called ? "call" : "select",
      };
      if (cur2) cur2.dotted.push(d);
      else if (!isLocal(d.source, d.parts[0] as string)) {
        sink.ref({
          source: d.source,
          form: "dotted",
          a: d.parts[0] as string,
          b: d.parts[1] ?? null,
          c: d.parts[2] ?? null,
          usage: called ? "call" : "other",
          line: d.line,
          call: called,
        });
      }
    }
    i = pct !== null ? after + 2 : after;
  }
  closeAbove(-1);
}
