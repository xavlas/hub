// Spring Data repositories of a Java file (Java profile, data_access 1.4.0): the interfaces that extend a Spring Data
// base (CrudRepository, JpaRepository...) directly or through a base interface of the code, the methods they declare
// (a derived query such as findByAccountId, a @Query in JPQL or native SQL), and, in any file, the calls on a variable
// whose declared type is a repository. A reader of the text, not a compiler: the scanner resolves the entity of each
// repository through the mappings it already reads, and the callers through the technical graph.
import { type LiteralGroup, lineAt, literalGroups, readSource } from "./source.ts";

/** The Spring Data base interfaces, and the store each one is for. MongoDB documents are no tables: not read. */
export const SPRING_BASES: Readonly<Record<string, "jpa" | "mongo">> = {
  Repository: "jpa",
  CrudRepository: "jpa",
  ListCrudRepository: "jpa",
  PagingAndSortingRepository: "jpa",
  ListPagingAndSortingRepository: "jpa",
  JpaRepository: "jpa",
  JpaRepositoryImplementation: "jpa",
  MongoRepository: "mongo",
  ReactiveMongoRepository: "mongo",
};

export interface RepositoryMethod {
  name: string;
  line: number;
  /** @Query: the statement, native or not, and the literal it is read from. */
  query: { text: string; native: boolean; group: LiteralGroup } | null;
  /** A default method: its body calls other methods, it names no table itself. */
  hasBody: boolean;
}

export interface ExtendedType {
  /** Simple name as written (com.x.BaseRepo -> BaseRepo). */
  name: string;
  /** Type arguments as written, trimmed. */
  args: string[];
}

export interface RepositoryInterface {
  name: string;
  line: number;
  typeParams: string[];
  extends: ExtendedType[];
  methods: RepositoryMethod[];
}

export interface JavaFileNames {
  pkg: string | null;
  /** Simple name -> fully qualified name, from the single-type imports. */
  imports: Map<string, string>;
  wildcards: string[];
}

export interface RepositoryFile extends JavaFileNames {
  interfaces: RepositoryInterface[];
}

/** A call on a variable of a repository type: `orderRepository.save(order)`. */
export interface RepositoryCall {
  /** The repository type as written in the declaration (or guessed from the variable name). */
  type: string;
  variable: string;
  method: string;
  line: number;
  /** No declaration of the variable in the file: its type is guessed from its name (orderRepository -> OrderRepository). */
  guessed: boolean;
}

export function namesOf(code: string): JavaFileNames {
  const out: JavaFileNames = {
    pkg: /\bpackage\s+([\w.]+)\s*;/.exec(code)?.[1] ?? null,
    imports: new Map(),
    wildcards: [],
  };
  for (const m of code.matchAll(/\bimport\s+(static\s+)?([\w.]+?)(\.\*)?\s*;/g)) {
    if (m[1]) continue;
    const name = m[2] as string;
    if (m[3]) out.wildcards.push(name);
    else out.imports.set(name.slice(name.lastIndexOf(".") + 1), name);
  }
  return out;
}

/** Comments and the inside of string literals blanked: parentheses and braces in text are not code. */
function masked(src: ReturnType<typeof readSource>): string {
  const chars = src.code.split("");
  for (const l of src.literals) for (let k = l.start + 1; k < l.end - 1; k++) if (chars[k] !== "\n") chars[k] = " ";
  return chars.join("");
}

/** Splits at top-level commas (not inside <>, (), {}). */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === "<" || c === "(" || c === "{" || c === "[") depth++;
    else if (c === ">" || c === ")" || c === "}" || c === "]") depth--;
    else if (c === "," && depth === 0) {
      out.push(s.slice(from, k).trim());
      from = k + 1;
    }
  }
  const last = s.slice(from).trim();
  if (last !== "") out.push(last);
  return out;
}

export function typeOf(written: string): ExtendedType {
  const t = written.replace(/@\w+(\.\w+)*\s*/g, "").trim();
  const lt = t.indexOf("<");
  const raw = lt < 0 ? t : t.slice(0, lt);
  const name = raw.trim().slice(raw.trim().lastIndexOf(".") + 1);
  const args = lt < 0 ? [] : splitTop(t.slice(lt + 1, t.lastIndexOf(">")));
  return { name, args };
}

function closing(code: string, open: number, o: string, c: string): number {
  let depth = 0;
  for (let k = open; k < code.length; k++) {
    if (code[k] === o) depth++;
    else if (code[k] === c && --depth === 0) return k;
  }
  return -1;
}

/** Removes the annotations of a member declaration, with their (balanced) arguments. */
function withoutAnnotations(stmt: string): string {
  let out = "";
  let k = 0;
  while (k < stmt.length) {
    const m = /^@[\w.]+\s*/.exec(stmt.slice(k));
    if (m && (k === 0 || /[\s;]/.test(stmt[k - 1] as string))) {
      k += m[0].length;
      if (stmt[k] === "(") {
        const end = closing(stmt, k, "(", ")");
        k = end < 0 ? stmt.length : end + 1;
      }
      out += " ";
      continue;
    }
    out += stmt[k];
    k++;
  }
  return out;
}

/** Interfaces of a Java file that extend at least one type, with the methods they declare. */
export function readRepositoryFile(text: string): RepositoryFile {
  const src = readSource(text, "java");
  const code = masked(src);
  const out: RepositoryFile = { ...namesOf(code), interfaces: [] };
  if (!/\binterface\b/.test(code)) return out;
  const groups = literalGroups(src, "java");
  const re = /\binterface\s+(\w+)\s*(<[^{]*?>)?\s*extends\s+([^{]+)\{/g;
  for (let m = re.exec(code); m !== null; m = re.exec(code)) {
    const open = m.index + m[0].length - 1;
    const close = closing(code, open, "{", "}");
    if (close < 0) continue;
    const typeParams = m[2] ? splitTop((m[2] as string).slice(1, -1)).map((p) => /^\s*(\w+)/.exec(p)?.[1] ?? p) : [];
    const iface: RepositoryInterface = {
      name: m[1] as string,
      line: lineAt(src, m.index),
      typeParams,
      extends: splitTop(m[3] as string).map(typeOf),
      methods: [],
    };
    // Members at depth 1 of the body: a statement ends with ";" or with the "}" of a default method's body.
    let from = open + 1;
    let k = from;
    while (k < close) {
      const c = code[k];
      if (c === "(") {
        k = closing(code, k, "(", ")") + 1 || close;
        continue;
      }
      if (c === ";" || c === "{") {
        const hasBody = c === "{";
        const end = hasBody ? closing(code, k, "{", "}") : k;
        const stmt = code.slice(from, k);
        const decl = withoutAnnotations(stmt);
        const name = /([A-Za-z_]\w*)\s*\($/.exec(decl.slice(0, decl.indexOf("(") + 1))?.[1];
        const head = decl.slice(0, Math.max(0, decl.indexOf("(")));
        if (name !== undefined && !head.includes("=") && !/\b(class|interface|enum|record)\b/.test(decl)) {
          const nameAt = from + stmt.search(new RegExp(`\\b${name}\\s*\\(`));
          iface.methods.push({ name, line: lineAt(src, nameAt), query: queryOf(stmt, from, groups), hasBody });
        }
        k = (end < 0 ? close : end) + 1;
        from = k;
        continue;
      }
      k++;
    }
    out.interfaces.push(iface);
    re.lastIndex = close;
  }
  return out;
}

function queryOf(stmt: string, offset: number, groups: readonly LiteralGroup[]): RepositoryMethod["query"] {
  const at = /@(?:[\w.]+\.)?Query\s*\(/.exec(stmt);
  if (!at) return null;
  const open = at.index + at[0].length - 1;
  const close = closing(stmt, open, "(", ")");
  if (close < 0) return null;
  const args = stmt.slice(open + 1, close);
  // value = "...", or the first positional literal; nativeQuery = true makes it SQL.
  const group = groups.find((g) => g.start > offset + open && g.start < offset + close);
  if (group === undefined) return null;
  return { text: group.value, native: /\bnativeQuery\s*=\s*true\b/.test(args), group };
}

/** The operation a repository method performs, by its name (Spring's CRUD methods and the derived query prefixes). */
const CRUD: Readonly<Record<string, readonly string[]>> = {
  findById: ["select"],
  findAll: ["select"],
  findAllById: ["select"],
  findOne: ["select"],
  existsById: ["select"],
  exists: ["select"],
  count: ["select"],
  getById: ["select"],
  getOne: ["select"],
  getReferenceById: ["select"],
  save: ["insert", "update"],
  saveAll: ["insert", "update"],
  saveAndFlush: ["insert", "update"],
  saveAllAndFlush: ["insert", "update"],
  insert: ["insert"],
  delete: ["delete"],
  deleteById: ["delete"],
  deleteAll: ["delete"],
  deleteAllById: ["delete"],
  deleteInBatch: ["delete"],
  deleteAllInBatch: ["delete"],
  deleteAllByIdInBatch: ["delete"],
};

const DERIVED = /^(find|read|get|query|search|stream|count|exists|delete|remove)(\w*?)By([A-Z]\w*)?$/;

/** Keywords that end a property of a derived query (findByAgeGreaterThan -> age). Longest first. */
const OPERATORS = [
  "IsNotContaining",
  "NotContaining",
  "IsContaining",
  "Containing",
  "IsStartingWith",
  "StartingWith",
  "StartsWith",
  "IsEndingWith",
  "EndingWith",
  "EndsWith",
  "IsGreaterThanEqual",
  "GreaterThanEqual",
  "IsGreaterThan",
  "GreaterThan",
  "IsLessThanEqual",
  "LessThanEqual",
  "IsLessThan",
  "LessThan",
  "IsBetween",
  "Between",
  "IsNotNull",
  "NotNull",
  "IsNull",
  "Null",
  "IsNotEmpty",
  "NotEmpty",
  "IsEmpty",
  "Empty",
  "IsNotLike",
  "NotLike",
  "IsLike",
  "Like",
  "IsNotIn",
  "NotIn",
  "IsIn",
  "In",
  "IsBefore",
  "Before",
  "IsAfter",
  "After",
  "IsTrue",
  "True",
  "IsFalse",
  "False",
  "Exists",
  "Matches",
  "Regex",
  "Near",
  "Within",
  "IsNot",
  "Not",
  "Equals",
  "Is",
];

export interface MethodMeaning {
  operations: readonly string[];
  /** Entity properties a derived query filters on (findByAccountId -> accountId); empty for a CRUD method. */
  properties: string[];
  derived: boolean;
}

/** What a repository method does, by its name; null when the name follows no Spring rule (a custom fragment). */
export function meaningOf(method: string): MethodMeaning | null {
  const crud = CRUD[method];
  if (crud !== undefined) return { operations: crud, properties: [], derived: false };
  const m = DERIVED.exec(method);
  if (!m) return null;
  const verb = m[1] as string;
  const operations = verb === "delete" || verb === "remove" ? ["delete"] : ["select"];
  let criteria = (m[3] ?? "").replace(/OrderBy\w*$/, "").replace(/AllIgnoreCase$/, "");
  criteria = criteria.replace(/IgnoreCase(?=And|Or|$)/g, "").replace(/IgnoringCase(?=And|Or|$)/g, "");
  const properties: string[] = [];
  for (let part of criteria.split(/(?:And|Or)(?=[A-Z])/)) {
    for (const op of OPERATORS) {
      if (part.length > op.length && part.endsWith(op)) {
        part = part.slice(0, -op.length);
        break;
      }
    }
    if (part !== "") properties.push(`${part[0]?.toLowerCase()}${part.slice(1)}`);
  }
  return { operations, properties, derived: true };
}

/** The variable name Spring code usually gives a repository: OrderRepository -> orderRepository. */
export function variableNameOf(type: string): string {
  return `${type[0]?.toLowerCase()}${type.slice(1)}`;
}

/**
 * Calls on variables whose declared type is one of `types` (fields, parameters, locals of the file), and calls on a
 * variable named after one of them that the file does not declare (a field of a base class): `guessed`.
 */
export function readRepositoryCalls(text: string, types: ReadonlySet<string>): RepositoryCall[] {
  const src = readSource(text, "java");
  const code = masked(src);
  const declared = new Map<string, string>();
  const names = [...types].filter((t) => new RegExp(`\\b(?:${t}|${variableNameOf(t)})\\b`).test(code));
  if (names.length === 0) return [];
  const decl = new RegExp(`\\b(${names.join("|")})\\s*(?:<[^<>;{}]*>)?\\s+([A-Za-z_]\\w*)\\s*(?=[;=,)])`, "g");
  for (const m of code.matchAll(decl)) declared.set(m[2] as string, m[1] as string);
  const byName = new Map(names.map((t) => [variableNameOf(t), t]));
  const out: RepositoryCall[] = [];
  for (const m of code.matchAll(/\b([A-Za-z_]\w*)\s*\.\s*([A-Za-z_]\w*)\s*\(/g)) {
    const variable = m[1] as string;
    const type = declared.get(variable) ?? byName.get(variable);
    if (type === undefined) continue;
    // `this.orderRepository.save(` reads as orderRepository.save; `x.orderRepository.save(` is another object's field.
    const before = code.slice(Math.max(0, (m.index as number) - 20), m.index as number);
    if (/\.\s*$/.test(before) && !/\bthis\s*\.\s*$/.test(before)) continue;
    out.push({
      type,
      variable,
      method: m[2] as string,
      line: lineAt(src, (m.index as number) + (m[0] as string).indexOf(m[2] as string)),
      guessed: !declared.has(variable),
    });
  }
  return out;
}
