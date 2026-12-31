// The entity accesses of one Java or Groovy source (comments already blanked): the call forms of Apache OFBiz that name
// an entity by a string literal. A reader of call shapes, not a compiler: a call whose entity is a variable, or that
// takes a value (store, createOrStore, getRelated...), is counted by form and never guessed.
import { lineAt, lineStartsOf } from "./strip.ts";

export type Language = "java" | "groovy";
/** shape: the entity's fields are the parameters of a service (auto-attributes), no statement runs. */
export type Usage = "read" | "write" | "shape";
export type Operation = "select" | "insert" | "update" | "delete";

export interface Call {
  /** The call form: EntityQuery.from, from, findOne, makeValue... */
  form: string;
  entity: string;
  usage: Usage;
  operations: Operation[];
  /** The line of the entity literal. */
  line: number;
  /** The call as written, on one line. */
  statement: string;
}

export interface CallsOfFile {
  calls: Call[];
  /** Calls of an access form whose entity is not a string literal (a variable, a concatenation, a value), by form. */
  withoutLiteral: Record<string, number>;
  /** A literal that is not an entity name (OFBiz entities are in PascalCase). */
  notEntityNames: number;
}

/** Delegator methods whose first argument is the entity name. */
const NAMED: Record<string, { usage: "read" | "write"; operation: Operation }> = {
  find: { usage: "read", operation: "select" },
  findAll: { usage: "read", operation: "select" },
  findByAnd: { usage: "read", operation: "select" },
  findCountByCondition: { usage: "read", operation: "select" },
  findList: { usage: "read", operation: "select" },
  findOne: { usage: "read", operation: "select" },
  makeValue: { usage: "write", operation: "insert" },
  makeValidValue: { usage: "write", operation: "insert" },
  makeValueSingle: { usage: "write", operation: "insert" },
  create: { usage: "write", operation: "insert" },
  createSingle: { usage: "write", operation: "insert" },
  storeByCondition: { usage: "write", operation: "update" },
  removeAll: { usage: "write", operation: "delete" },
  removeByAnd: { usage: "write", operation: "delete" },
  removeByCondition: { usage: "write", operation: "delete" },
};

/** Delegator methods that take a value or a relation title: the entity is not named, so no link is made. */
const BY_VALUE = new Set([
  "store",
  "storeAll",
  "createOrStore",
  "removeValue",
  "removeByPrimaryKey",
  "createSetNextSeqId",
  "getRelated",
  "getRelatedOne",
]);

export const ENTITY_NAME = /^[A-Z][A-Za-z0-9]*$/;
const MAX_STATEMENT = 300;

function isIdent(c: string | undefined): boolean {
  return c !== undefined && /[\w$]/.test(c);
}

function skipSpace(code: string, i: number): number {
  while (i < code.length && /\s/.test(code[i] as string)) i++;
  return i;
}

/** The offset after the quoted string that starts at i, or -1 when it does not end on its line. */
function endOfString(code: string, i: number): number {
  const q = code[i] as string;
  let j = i + 1;
  while (j < code.length && code[j] !== q && code[j] !== "\n") j += code[j] === "\\" ? 2 : 1;
  return code[j] === q ? j + 1 : -1;
}

/** The offset after the parenthesis that closes the one at `open`, strings skipped; -1 when it never closes. */
function closeOf(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const c = code[i] as string;
    if (c === '"' || c === "'") {
      const e = endOfString(code, i);
      if (e < 0) continue;
      i = e - 1;
    } else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i + 1;
  }
  return -1;
}

/** The receiver expression before a dot: identifiers, dots and balanced calls ("dctx.getDelegator()"). */
function receiverBefore(code: string, dot: number): number {
  let i = dot;
  for (;;) {
    let j = i;
    while (j > 0 && /\s/.test(code[j - 1] as string)) j--;
    if (code[j - 1] === ")") {
      let depth = 0;
      let k = j - 1;
      for (; k >= 0; k--) {
        if (code[k] === ")") depth++;
        else if (code[k] === "(" && --depth === 0) break;
      }
      if (k < 0) return i;
      j = k;
      while (j > 0 && /\s/.test(code[j - 1] as string)) j--;
    }
    let s = j;
    while (s > 0 && isIdent(code[s - 1])) s--;
    if (s === j) return i;
    i = s;
    let d = s;
    while (d > 0 && /\s/.test(code[d - 1] as string)) d--;
    if (code[d - 1] !== ".") return i;
    i = d - 1;
  }
}

interface Segment {
  name: string;
  /** Offset of the "(" and offset after the ")". */
  open: number;
  end: number;
}

/** The segments ".name(args)" that follow `from`, until the chain stops. */
function chainFrom(code: string, from: number): Segment[] {
  const segments: Segment[] = [];
  let i = from;
  for (;;) {
    const d = skipSpace(code, i);
    if (code[d] !== ".") break;
    let s = skipSpace(code, d + 1);
    const nameStart = s;
    while (isIdent(code[s])) s++;
    const name = code.slice(nameStart, s);
    const open = skipSpace(code, s);
    if (name === "" || code[open] !== "(") break;
    const end = closeOf(code, open);
    if (end < 0) break;
    segments.push({ name, open, end });
    i = end;
  }
  return segments;
}

/** The string literal that is the whole first argument of the call whose "(" is at `open`, with its offset. */
function firstLiteral(code: string, open: number): { value: string; at: number } | null {
  const at = skipSpace(code, open + 1);
  const q = code[at];
  if (q !== '"' && q !== "'") return null;
  if (code.startsWith((q as string).repeat(3), at)) return null;
  const end = endOfString(code, at);
  if (end < 0) return null;
  const after = skipSpace(code, end);
  if (code[after] !== "," && code[after] !== ")") return null;
  return { value: code.slice(at + 1, end - 1), at };
}

export function oneLine(code: string, from: number, to: number): string {
  const s = code.slice(from, to).replace(/\s+/g, " ").trim();
  return s.length > MAX_STATEMENT ? `${s.slice(0, MAX_STATEMENT - 3)}...` : s;
}

export function readCalls(code: string, language: Language): CallsOfFile {
  const starts = lineStartsOf(code);
  const out: CallsOfFile = { calls: [], withoutLiteral: {}, notEntityNames: 0 };
  const seen = new Set<number>();
  const bump = (form: string) => {
    out.withoutLiteral[form] = (out.withoutLiteral[form] ?? 0) + 1;
  };
  const add = (
    form: string,
    name: string,
    at: number,
    usage: Usage,
    operation: Operation | null,
    from: number,
    to: number,
  ) => {
    if (seen.has(at)) return;
    seen.add(at);
    if (!ENTITY_NAME.test(name)) {
      out.notEntityNames++;
      return;
    }
    out.calls.push({
      form,
      entity: name,
      usage,
      operations: operation === null ? [] : [operation],
      line: lineAt(starts, at),
      statement: oneLine(code, from, to),
    });
  };

  // EntityQuery.use(delegator)[.select(...)].from("Entity")...queryList(); in Groovy the script's own from("Entity")
  // and select(...).from("Entity") start the same chain.
  const chainStart = (form: string, from: number, afterStart: number) => {
    const segments = chainFrom(code, afterStart);
    const first = segments.find((s) => s.name === "from");
    const last = segments[segments.length - 1];
    if (first === undefined || last === undefined) return;
    const lit = firstLiteral(code, first.open);
    if (lit === null) bump(form);
    else add(form, lit.value, lit.at, "read", "select", from, last.end);
  };
  for (const m of code.matchAll(/\bEntityQuery\s*\.\s*use\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = closeOf(code, open);
    if (end >= 0) chainStart("EntityQuery.from", m.index, end);
  }
  if (language === "groovy") {
    for (const m of code.matchAll(/(?<![\w$.])(?:from|select)\s*\(/g)) {
      let b = m.index;
      while (b > 0 && /\s/.test(code[b - 1] as string)) b--;
      if (code[b - 1] === ".") continue;
      const open = m.index + m[0].length - 1;
      const end = closeOf(code, open);
      if (end < 0) continue;
      if (m[0].startsWith("from")) {
        const lit = firstLiteral(code, open);
        const last = chainFrom(code, end).at(-1);
        if (lit === null) bump("from");
        else add("from", lit.value, lit.at, "read", "select", m.index, last?.end ?? end);
      } else chainStart("from", m.index, end);
    }
  }

  const callOf = (method: string, start: number, open: number) => {
    const spec = NAMED[method];
    const lit = spec === undefined ? null : firstLiteral(code, open);
    if (spec === undefined || lit === null) {
      bump(method);
      return;
    }
    const end = closeOf(code, open);
    add(method, lit.value, lit.at, spec.usage, spec.operation, start, end < 0 ? open + 1 : end);
  };

  // delegator.findOne("Entity", ...), delegator.makeValue("Entity"), delegator.create("Entity", ...)...
  const methods = [...Object.keys(NAMED), ...BY_VALUE].join("|");
  for (const m of code.matchAll(new RegExp(`\\.\\s*(${methods})\\s*\\(`, "g"))) {
    const start = receiverBefore(code, m.index);
    if (!/elegator/i.test(code.slice(start, m.index))) continue;
    callOf(m[1] as string, start, m.index + m[0].length - 1);
  }
  // A Groovy script holds the delegator in its binding: makeValue("Entity") is a call of it.
  if (language === "groovy") {
    for (const m of code.matchAll(/(?<![\w$.])(makeValue|makeValidValue)\s*\(/g)) {
      let b = m.index;
      while (b > 0 && /\s/.test(code[b - 1] as string)) b--;
      if (code[b - 1] !== ".") callOf(m[1] as string, m.index, m.index + m[0].length - 1);
    }
  }

  out.calls.sort((a, b) => a.line - b.line);
  return out;
}
