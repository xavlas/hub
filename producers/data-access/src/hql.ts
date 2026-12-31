// HQL and JPQL, read for the entities a statement names: "from X", "update X", "delete from X", "insert into X" and
// "join a.b" (an association of an entity already named). A reader of the statement text, not a parser: the entities
// are resolved to tables by the scanner through the mappings, and what the text does not say is left alone.

export type HqlWrite = "insert" | "update" | "delete";

export type HqlOp =
  | { kind: "entity"; name: string; alias: string | null; write: HqlWrite | null }
  | { kind: "join"; path: string[]; alias: string | null };

/** Words that cannot be the alias of an entity: the next clause starts there. */
const CLAUSE = new Set([
  "where",
  "join",
  "inner",
  "left",
  "right",
  "outer",
  "full",
  "cross",
  "on",
  "with",
  "order",
  "group",
  "having",
  "set",
  "fetch",
  "select",
  "from",
  "union",
  "and",
  "or",
  "not",
  "in",
  "using",
  "limit",
  "values",
  "versioned",
  "into",
  "update",
  "delete",
  "insert",
  "all",
  "any",
  "exists",
  "like",
  "between",
  "is",
  "null",
  "as",
  "elements",
  "indices",
]);

/** Functions whose argument list holds a "from" that is not a from clause: extract(year from d), trim(both from x). */
const FUNCTIONS_WITH_FROM = new Set(["extract", "trim", "substring", "position", "overlay"]);

const isPath = (t: string) => /^[A-Za-z_][\w$]*(\.[A-Za-z_][\w$]*)*$/.test(t);
const startsUpper = (s: string) => /^[A-Z]/.test(s);

/** The entity names of a path such as "Order" or "com.shop.Order": the last segment is the class. */
const looksLikeEntity = (path: string) => {
  const last = path.slice(path.lastIndexOf(".") + 1);
  return !path.includes(".") || startsUpper(last);
};

export function hqlVerb(statement: string): "select" | "insert" | "update" | "delete" | null {
  const m = /^\s*(select|from|update|delete|insert)\b/i.exec(statement);
  if (m === null) return null;
  const verb = (m[1] as string).toLowerCase();
  return verb === "from" ? "select" : (verb as "select" | "insert" | "update" | "delete");
}

/** The entity and join operations of a statement, in order; empty when it is not HQL. */
export function readHql(statement: string): HqlOp[] {
  if (hqlVerb(statement) === null) return [];
  const text = statement.replace(/'(?:[^']|'')*'/g, " ");
  const tokens = text.match(/[A-Za-z_][\w$.]*|[(),]/g) ?? [];
  const ops: HqlOp[] = [];
  const aliases = new Set<string>();
  const open: string[] = [];
  const low = (i: number) => (tokens[i] ?? "").toLowerCase();

  /** An entity (or a path) at `i` with its alias; the index after them. */
  const named = (i: number): { path: string; alias: string | null; next: number } | null => {
    const path = tokens[i];
    // A capitalized word is an entity even when a keyword is spelled the same (the entity Order, not "order by").
    if (path === undefined || !isPath(path) || (CLAUSE.has(path.toLowerCase()) && !/^[A-Z][a-z]/.test(path))) {
      return null;
    }
    let next = i + 1;
    if (low(next) === "as") next++;
    const word = tokens[next];
    const alias =
      word !== undefined && isPath(word) && !word.includes(".") && !CLAUSE.has(word.toLowerCase()) ? word : null;
    return { path, alias, next: alias === null ? i + 1 : next + 1 };
  };

  const entity = (i: number, write: HqlWrite | null): number => {
    const e = named(i);
    if (e === null) return i;
    const first = e.path.split(".")[0] as string;
    if (aliases.has(first) && e.path.includes(".")) return i;
    if (!looksLikeEntity(e.path)) return i;
    ops.push({ kind: "entity", name: e.path, alias: e.alias, write });
    if (e.alias !== null) aliases.add(e.alias);
    return e.next;
  };

  for (let i = 0; i < tokens.length; ) {
    const t = low(i);
    if (tokens[i] === "(") {
      open.push(low(i - 1));
      i++;
    } else if (tokens[i] === ")") {
      open.pop();
      i++;
    } else if (t === "from") {
      if (FUNCTIONS_WITH_FROM.has(open[open.length - 1] ?? "")) {
        i++;
        continue;
      }
      // from A a, B b
      let j = entity(i + 1, null);
      while (j > i + 1 && tokens[j] === ",") {
        const next = entity(j + 1, null);
        if (next === j + 1) break;
        j = next;
      }
      i = Math.max(j, i + 1);
    } else if (t === "update") {
      i = Math.max(entity(low(i + 1) === "versioned" ? i + 2 : i + 1, "update"), i + 1);
    } else if (t === "delete") {
      i = Math.max(entity(low(i + 1) === "from" ? i + 2 : i + 1, "delete"), i + 1);
    } else if (t === "insert" && low(i + 1) === "into") {
      i = Math.max(entity(i + 2, "insert"), i + 1);
    } else if (t === "join") {
      const at = low(i + 1) === "fetch" ? i + 2 : i + 1;
      const e = named(at);
      if (e === null) {
        i++;
        continue;
      }
      const path = e.path.split(".");
      if (path.length > 1 && aliases.has(path[0] as string)) {
        ops.push({ kind: "join", path, alias: e.alias });
        if (e.alias !== null) aliases.add(e.alias);
        i = e.next;
      } else {
        i = Math.max(entity(at, null), i + 1);
      }
    } else i++;
  }
  return ops;
}
