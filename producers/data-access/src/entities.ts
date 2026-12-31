// Entity accesses of a Java file (Java profile): the calls that reach an entity without writing SQL. Hibernate
// sessions and JPA entity managers name the entity by its class (createCriteria(Order.class), get(Order.class, id),
// save(new Order())), or by an HQL/JPQL string ("from Order o join o.lines l"). The reader finds the calls and the
// entity names as written; the scanner resolves them to tables through the mappings. A reader of the text, not a
// compiler: an entity held in a variable has no type here, so a call on it is not read.
import { type HqlOp, hqlVerb, readHql } from "./hql.ts";
import { type LiteralGroup, lineAt, literalGroups, readSource } from "./source.ts";

export type AccessOperation = "select" | "insert" | "update" | "delete";

export type EntityCall =
  | {
      kind: "entity";
      /** The class as written: Order, or com.shop.Order. */
      entity: string;
      operation: AccessOperation;
      call: string;
      line: number;
      statement: string;
    }
  | {
      kind: "hql";
      ops: HqlOp[];
      /** The entity class given as the type of the query, when not already named by the statement. */
      typed: string | null;
      /** The statement is assembled with "+": only the literal parts are read. */
      concatenated: boolean;
      call: string;
      line: number;
      statement: string;
    };

export interface EntityAccessFile {
  pkg: string | null;
  /** Simple name -> fully qualified name, from the single-type imports. */
  imports: Map<string, string>;
  /** Packages imported with ".*". */
  wildcards: string[];
  calls: EntityCall[];
  /** Offsets of the string literals read as HQL (the SQL reader leaves them alone). */
  hqlLiterals: Set<number>;
}

/** Files that can hold such calls: they mention a Hibernate session, a JPA entity manager or Spring's support for them. */
const PERSISTENCE =
  /\b(?:org\.hibernate|org\.springframework\.orm|javax\.persistence|jakarta\.persistence)\b|\b(?:Session|SessionFactory|EntityManager|HibernateTemplate|HibernateDaoSupport|DetachedCriteria)\b|\bgetSession\s*\(/;

const CLASS_CALLS: Record<string, AccessOperation> = {
  createCriteria: "select",
  forClass: "select",
  get: "select",
  load: "select",
  find: "select",
  getReference: "select",
  loadAll: "select",
  refresh: "select",
  createQuery: "select",
  save: "insert",
  persist: "insert",
  update: "update",
  merge: "update",
  saveOrUpdate: "update",
  delete: "delete",
  remove: "delete",
};
/** Calls whose first argument may be an HQL string. */
const HQL_CALLS = new Set(["createQuery", "find", "iterate", "bulkUpdate"]);
const CALL = new RegExp(
  `\\b(${[...Object.keys(CLASS_CALLS), "iterate", "bulkUpdate", "createNamedQuery"].join("|")})\\s*\\(`,
  "g",
);

/** Classes of java.lang and java.util that are never entities, named without an import. */
const PLAIN = new Set([
  "String",
  "Object",
  "Long",
  "Integer",
  "Short",
  "Byte",
  "Double",
  "Float",
  "Boolean",
  "Character",
  "Number",
  "Class",
  "Void",
  "StringBuilder",
  "StringBuffer",
  "Thread",
  "Exception",
  "RuntimeException",
  "Throwable",
  "ArrayList",
  "LinkedList",
  "HashMap",
  "LinkedHashMap",
  "TreeMap",
  "HashSet",
  "LinkedHashSet",
  "TreeSet",
  "List",
  "Map",
  "Set",
  "Collection",
  "Date",
  "Calendar",
  "Locale",
  "Optional",
  "Tuple",
]);

const NOT_ENTITY_PACKAGES =
  /^(?:java|javax\.(?!persistence)|jakarta\.(?!persistence)|org\.hibernate|org\.springframework)\./;

/** The text between the parenthesis that opens at `open` and its match, in text where strings are blanked. */
function balanced(masked: string, open: number): number {
  let depth = 0;
  for (let k = open; k < masked.length; k++) {
    const ch = masked[k];
    if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) return k;
  }
  return -1;
}

/** The arguments of a call, split at top-level commas, with the offset of each inside `inner`. */
function args(inner: string): { text: string; at: number }[] {
  const out: { text: string; at: number }[] = [];
  let depth = 0;
  let from = 0;
  for (let k = 0; k <= inner.length; k++) {
    const ch = inner[k];
    if (ch === "(" || ch === "{" || ch === "[") depth++;
    else if (ch === ")" || ch === "}" || ch === "]") depth--;
    else if ((ch === "," && depth === 0) || k === inner.length) {
      const raw = inner.slice(from, k);
      out.push({ text: raw.trim(), at: from + (raw.length - raw.trimStart().length) });
      from = k + 1;
    }
  }
  return out;
}

const STATEMENT_MAX = 240;
const collapse = (s: string) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > STATEMENT_MAX ? `${one.slice(0, STATEMENT_MAX - 1)}…` : one;
};

export function readEntityAccesses(text: string): EntityAccessFile {
  const out: EntityAccessFile = { pkg: null, imports: new Map(), wildcards: [], calls: [], hqlLiterals: new Set() };
  if (!PERSISTENCE.test(text)) return out;
  const src = readSource(text, "java");
  const code = src.code;
  out.pkg = /\bpackage\s+([\w.]+)\s*;/.exec(code)?.[1] ?? null;
  for (const m of code.matchAll(/\bimport\s+(static\s+)?([\w.]+?)(\.\*)?\s*;/g)) {
    if (m[1]) continue;
    if (m[3]) out.wildcards.push(m[2] as string);
    else out.imports.set((m[2] as string).slice((m[2] as string).lastIndexOf(".") + 1), m[2] as string);
  }
  // Strings blanked between their quotes: calls and parentheses inside SQL or HQL text are not code.
  const chars = code.split("");
  for (const l of src.literals) for (let k = l.start + 1; k < l.end - 1; k++) if (chars[k] !== "\n") chars[k] = " ";
  const masked = chars.join("");
  const groups = literalGroups(src, "java");
  const byStart = new Map<number, LiteralGroup>(groups.map((g) => [g.start, g]));
  // String constants of the file: String Q = "from Order"; HQL kept in a field.
  const constants = new Map<string, LiteralGroup>();
  for (const g of groups) {
    const name = /\bString\s+(\w+)\s*=\s*$/.exec(masked.slice(Math.max(0, g.start - 80), g.start))?.[1];
    if (name !== undefined) constants.set(name, g);
  }
  const plain = (cls: string): boolean => {
    const simple = cls.slice(cls.lastIndexOf(".") + 1);
    const fqn = cls.includes(".") ? cls : out.imports.get(cls);
    if (fqn !== undefined && NOT_ENTITY_PACKAGES.test(fqn)) return true;
    return !cls.includes(".") && !out.imports.has(cls) && PLAIN.has(simple);
  };
  const entityOf = (arg: string): string | null => {
    const cls = /^((?:[A-Za-z_]\w*\s*\.\s*)*[A-Za-z_]\w*)\s*\.\s*class$/.exec(arg)?.[1];
    const inst = /^new\s+((?:[A-Za-z_]\w*\s*\.\s*)*[A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*\(/.exec(arg)?.[1];
    const name = (cls ?? inst)?.replace(/\s+/g, "") ?? null;
    return name === null || plain(name) ? null : name;
  };

  CALL.lastIndex = 0;
  for (let m = CALL.exec(masked); m !== null; m = CALL.exec(masked)) {
    const call = m[1] as string;
    const open = m.index + m[0].length - 1;
    // Not a declaration or a constructor: "new get(", "Order get(" are not calls on a session.
    if (/\bnew\s+$/.test(masked.slice(Math.max(0, m.index - 6), m.index))) continue;
    const close = balanced(masked, open);
    if (close < 0) continue;
    const inner = masked.slice(open + 1, close);
    const list = args(inner);
    const first = list[0];
    if (first === undefined) continue;
    const receiver = /([A-Za-z_]\w*(?:\([^()]*\))?\s*\.\s*)$/.exec(
      masked.slice(Math.max(0, m.index - 80), m.index),
    )?.[1];
    const from = m.index - (receiver?.length ?? 0);
    const statement = collapse(text.slice(from, close + 1));
    const line = lineAt(src, m.index);
    // The statement: a string literal, or a String constant of the file.
    let group: LiteralGroup | undefined;
    if (HQL_CALLS.has(call) || call === "createNamedQuery") {
      if (first.text.startsWith('"')) group = byStart.get(open + 1 + first.at);
      else if (/^\w+$/.test(first.text)) group = constants.get(first.text);
    }
    if (group !== undefined && call !== "createNamedQuery" && hqlVerb(group.value) !== null) {
      const ops = readHql(group.value);
      if (ops.length > 0) {
        const typed = call === "createQuery" && list[1] !== undefined ? entityOf(list[1].text) : null;
        out.calls.push({
          kind: "hql",
          ops,
          typed,
          concatenated: group.concatenated,
          call,
          line,
          statement: collapse(group.value),
        });
        out.hqlLiterals.add(group.start);
        continue;
      }
    }
    // A class literal or an instance as the first argument; createNamedQuery(name, Entity.class) as the second.
    const entity = call === "createNamedQuery" ? (list[1] ? entityOf(list[1].text) : null) : entityOf(first.text);
    if (entity === null) continue;
    out.calls.push({
      kind: "entity",
      entity,
      operation: call === "createNamedQuery" ? "select" : (CLASS_CALLS[call] ?? "select"),
      call,
      line,
      statement,
    });
  }
  return out;
}
