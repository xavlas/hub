// C++ access classes: the SQL is assembled in a shared template, so no literal of the business code names the table.
// The access class does: one of its methods (GetTable) returns the name as a literal. This reader resolves the type of
// the object each call is made on (fields, locals, parameters, return types, across headers) and gives:
//   - access class -> table, from the literal its table method returns;
//   - method -> table, with the operation, for a call on an access object, and for a search whose table is an argument.
// One table is a reading of the code; several possible ones are all kept as guesses; none is counted, never invented.
import {
  type CppClass,
  type CppFileModel,
  type CppFunction,
  closing,
  opening,
  readCpp,
  splitArgs,
  typeName,
} from "./cpp-model.ts";
import { lineAt } from "./source.ts";
import { sqlNames } from "./sql.ts";

export interface CppAccessSettings {
  /** Methods whose body returns the table name as a literal. */
  tableMethods: readonly string[];
  /** Base classes of the access classes that have no table method (searches and joins). */
  accessBases: readonly string[];
  /** Name of the macros that stand for an access object, "{class}" being its class; "" reads their #define only. */
  staticUse: string;
  /** Operation of an inherited method, by its name: "Select*=select", the first match wins. */
  operations: readonly { pattern: string; operation: string }[];
  /** Methods that take the table (the FROM clause) as an argument, and classes whose constructor does. */
  searchMethods: readonly string[];
}

export const DEFAULT_CPP_ACCESS: CppAccessSettings = {
  tableMethods: ["GetTable"],
  accessBases: [],
  staticUse: "",
  operations: [
    { pattern: "Select*", operation: "select" },
    { pattern: "Exist*", operation: "select" },
    { pattern: "Fetch*", operation: "select" },
    { pattern: "Lock*", operation: "lock" },
    { pattern: "Insert*", operation: "insert" },
    { pattern: "Update*", operation: "update" },
    { pattern: "Delete*", operation: "delete" },
  ],
  searchMethods: ["Search*", "Find*", "Rechercher*", "Count*"],
};

export interface CppTable {
  name: string;
  path: string;
  line: number;
}

/** An access class and the tables its table method can return. */
export interface CppClassTable {
  cls: CppClass;
  /** The function that returns the name, and the class that defines it (an ancestor when it is inherited). */
  method: CppFunction;
  tables: CppTable[];
}

export interface CppAccess {
  fn: CppFunction;
  line: number;
  table: string;
  operation: string;
  guess: boolean;
  why?: string;
  /** What was read, for the evidence's note. */
  statement: string;
}

export interface CppAccessResult {
  classes: CppClassTable[];
  accesses: CppAccess[];
  stats: {
    classes: number;
    functions: number;
    access_classes: number;
    access_classes_with_table: number;
    calls: number;
    /** Calls and searches that gave no table, by reason. */
    unread: Record<string, number>;
  };
}

interface Typed {
  classes: CppClass[];
  /** The object may be of a derived class: a pointer or a reference. */
  poly: boolean;
  /** Classes the code builds for the object, when it says so. */
  built: CppClass[];
}

interface Part {
  name: string;
  call: boolean;
  /** Offsets of the arguments of a call. */
  args: { start: number; end: number } | null;
  cast: string | null;
  start: number;
}

interface Tables {
  alternatives: string[][];
  appended: string[];
  /** Some path gives a value this reader could not read. */
  partial: boolean;
  why: "parameter" | "unread" | null;
}

const wild = (p: string) => new RegExp(`^${p.replace(/[.+^$()|[\]\\{}?]/g, "\\$&").replace(/\*/g, ".*")}$`);
const COPY = /^(?:strcpy|strcpy_s|strncpy|_tcscpy|_tcscpy_s|lstrcpy[AW]?|wcscpy)$/;
const APPEND = /^(?:strcat|strcat_s|strncat|_tcscat|_tcscat_s|lstrcat[AW]?|wcscat)$/;
const PRINT = /^(?:sprintf|sprintf_s|_stprintf|_stprintf_s|snprintf|_snprintf|wsprintf[AW]?|swprintf)$/;
const MAX_DEPTH = 4;

function bump(m: Record<string, number>, k: string): void {
  m[k] = (m[k] ?? 0) + 1;
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const l = m.get(k);
  if (l) l.push(v);
  else m.set(k, [v]);
}

const dirOf = (p: string) => p.slice(0, p.lastIndexOf("/") + 1);

/** Whether the block that holds `from` is still open at `to`. */
function visible(code: string, from: number, to: number): boolean {
  let depth = 0;
  for (let i = from; i < to; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth < 0) return false;
  }
  return true;
}

/** Whether a statement always runs before `to`: its block is still open, and no if, else, loop or case guards it. */
function dominates(code: string, from: number, to: number, floor: number): boolean {
  if (!visible(code, from, to)) return false;
  let s = from;
  while (s > floor && !/[;{}]/.test(code[s - 1] as string)) s--;
  const head = code.slice(s, from);
  let depth = 0;
  for (const c of head) {
    if (c === "(") depth++;
    else if (c === ")") depth--;
    if (depth < 0) return false;
  }
  return !/\b(?:if|else|for|while|case|default)\b|\?/.test(head);
}

class Reader {
  readonly result: CppAccessResult = {
    classes: [],
    accesses: [],
    stats: {
      classes: 0,
      functions: 0,
      access_classes: 0,
      access_classes_with_table: 0,
      calls: 0,
      unread: {},
    },
  };
  private readonly files: CppFileModel[];
  private readonly settings: CppAccessSettings;
  private readonly isRelation: (name: string) => boolean;
  private readonly classes = new Map<string, CppClass[]>();
  private readonly functions = new Map<string, CppFunction[]>();
  private readonly byClass = new Map<string, CppFunction[]>();
  private readonly derived = new Map<string, CppClass[]>();
  private readonly constants = new Map<string, Set<string>>();
  private readonly aliases = new Map<string, string>();
  private readonly models = new Map<string, CppFileModel>();
  private readonly access = new Map<CppClass, boolean>();
  private readonly tables = new Map<CppClass, CppClassTable | null>();
  private readonly summaries = new Map<CppClass, Map<CppFunction, Set<string>>>();
  private readonly operationOf: { re: RegExp; operation: string }[];
  private readonly searches: RegExp[];
  private readonly staticUse: RegExp | null;

  constructor(files: CppFileModel[], settings: CppAccessSettings, isRelation: (name: string) => boolean) {
    this.files = files;
    this.settings = settings;
    this.isRelation = isRelation;
    this.operationOf = settings.operations.map((o) => ({ re: wild(o.pattern), operation: o.operation }));
    this.searches = settings.searchMethods.map(wild);
    this.staticUse =
      settings.staticUse === ""
        ? null
        : new RegExp(
            `^${settings.staticUse
              .split("{class}")
              .map((s) => s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&"))
              .join("(\\w+?)")}$`,
          );
    for (const f of files) {
      this.models.set(f.unit.path, f);
      for (const c of f.classes) {
        push(this.classes, c.name, c);
        for (const b of c.bases) push(this.derived, b, c);
      }
      for (const fn of f.functions) {
        if (fn.cls === null) continue;
        push(this.functions, `${fn.cls}::${fn.name}`, fn);
        push(this.byClass, fn.cls, fn);
      }
      for (const [n, v] of f.constants) {
        const s = this.constants.get(n) ?? new Set();
        s.add(v);
        this.constants.set(n, s);
      }
      for (const [n, t] of f.aliases) if (!this.aliases.has(n)) this.aliases.set(n, t);
      this.result.stats.classes += f.classes.length;
      this.result.stats.functions += f.functions.length;
    }
  }

  /** The classes a name designates from a file: the one of its directory, else all of them. */
  private lookup(name: string | null, from: string, depth = 0): CppClass[] {
    if (name === null) return [];
    const found = this.classes.get(name) ?? [];
    if (found.length === 0) {
      const alias = this.aliases.get(name);
      return alias !== undefined && depth < 3 ? this.lookup(typeName(alias), from, depth + 1) : [];
    }
    if (found.length === 1) return found;
    const same = found.filter((c) => c.path === from);
    if (same.length > 0) return same;
    const near = found.filter((c) => dirOf(c.path) === dirOf(from));
    return near.length > 0 ? near : found;
  }

  /** A class, then its bases, nearest first. */
  private lineage(cls: CppClass): CppClass[] {
    const out = [cls];
    for (let i = 0; i < out.length && out.length < 32; i++) {
      const c = out[i] as CppClass;
      for (const b of c.bases) for (const x of this.lookup(b, c.path)) if (!out.includes(x)) out.push(x);
    }
    return out;
  }

  private isAccess(cls: CppClass): boolean {
    let a = this.access.get(cls);
    if (a === undefined) {
      a = this.lineage(cls).some(
        (c) =>
          this.settings.tableMethods.some((m) => c.methods.has(m)) ||
          this.settings.accessBases.includes(c.name) ||
          c.bases.some((b) => this.settings.accessBases.includes(b)),
      );
      this.access.set(cls, a);
    }
    return a;
  }

  /** The definitions of a method written for a class itself, those of its directory first. */
  private definitions(cls: CppClass, name: string): CppFunction[] {
    const found = this.functions.get(`${cls.name}::${name}`) ?? [];
    const near = found.filter((f) => dirOf(f.unit.path) === dirOf(cls.path));
    return near.length > 0 ? near : found;
  }

  tableOf(cls: CppClass): CppClassTable | null {
    const known = this.tables.get(cls);
    if (known !== undefined) return known;
    let out: CppClassTable | null = null;
    search: for (const c of this.lineage(cls)) {
      for (const m of this.settings.tableMethods) {
        const defs = this.definitions(c, m);
        if (defs.length === 0) continue;
        const tables: CppTable[] = [];
        for (const fn of defs) {
          for (const r of fn.unit.code.slice(fn.start, fn.end).matchAll(/\breturn\b([^;]*);/g)) {
            const at = fn.start + (r.index as number) + "return".length;
            for (const text of this.texts(fn, at, at + (r[1] as string).length)) {
              const names = this.relationsIn(text.value, false);
              const name = names[0] ?? text.value.trim().toUpperCase();
              if (/^[A-Z][\w$#.]*$/.test(name) && !tables.some((t) => t.name === name))
                tables.push({ name, path: fn.unit.path, line: lineAt(fn.unit, at) });
            }
          }
        }
        if (tables.length > 0) out = { cls, method: defs[0] as CppFunction, tables };
        // The nearest definition is the one that runs, whether its name can be read or not.
        break search;
      }
    }
    this.tables.set(cls, out);
    return out;
  }

  /** The string literals and string constants of a range, in order. */
  private texts(fn: CppFunction, start: number, end: number): { value: string; at: number }[] {
    const out: { value: string; at: number }[] = [];
    const lits = fn.unit.literals;
    let lo = 0;
    let hi = lits.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((lits[mid] as { start: number }).start < start) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < lits.length && (lits[i] as { start: number }).start < end; i++) {
      const l = lits[i] as { start: number; value: string };
      out.push({ value: l.value, at: l.start });
    }
    for (const m of fn.unit.code.slice(start, end).matchAll(/\b[A-Za-z_]\w*\b/g)) {
      const own = this.models.get(fn.unit.path)?.constants.get(m[0]);
      const values = own !== undefined ? [own] : [...(this.constants.get(m[0]) ?? [])];
      if (values.length === 1) out.push({ value: values[0] as string, at: start + (m.index as number) });
    }
    return out.sort((a, b) => a.at - b.at);
  }

  /** The relations of a FROM clause ("ITEM", " ITEM I, STOCK S "); known: only when the schema has the first one. */
  private relationsIn(text: string, known: boolean): string[] {
    const t = text.trim().replace(/^,\s*/, "");
    if (!/^[A-Za-z_"(]/.test(t) || /^\(?\s*(?:select|insert|update|delete|begin|where|and|or|order)\b/i.test(t))
      return [];
    const names = sqlNames(`SELECT 1 FROM ${t}`, false)
      .filter((n) => n.form === "rel")
      .map((n) => n.a);
    if (!known) return [...new Set(names)];
    return names.length > 0 && this.isRelation(names[0] as string)
      ? [...new Set(names.filter((n) => this.isRelation(n)))]
      : [];
  }

  /** The parts of the expression that ends before `end` ("a->b(x).c"), first one first; null when it is not a chain. */
  private chain(code: string, end: number, floor: number): Part[] | null {
    const parts: Part[] = [];
    let i = end;
    const back = () => {
      while (i > floor && /\s/.test(code[i - 1] as string)) i--;
    };
    for (;;) {
      back();
      while (code[i - 1] === "]") {
        i = opening(code, i - 1);
        if (i < floor) return null;
        back();
      }
      let args: Part["args"] = null;
      let cast: string | null = null;
      if (code[i - 1] === ")") {
        const open = opening(code, i - 1);
        if (open < floor) return null;
        args = { start: open + 1, end: i - 1 };
        i = open;
        back();
        if (code[i - 1] === ">") {
          const lt = opening(code, i - 1);
          if (lt < floor) return null;
          cast = code.slice(lt + 1, i - 1);
          i = lt;
          back();
        }
      }
      const m = /[A-Za-z_]\w*$/.exec(code.slice(Math.max(floor, i - 120), i));
      if (!m || (args !== null && /^(?:if|while|for|switch|return)$/.test(m[0]))) {
        // A parenthesis around an object: (*p), ((DBItem*)p).
        if (args === null || cast !== null || parts.length > 8) return null;
        const inner = code.slice(args.start, args.end).trim();
        const c = /^\(\s*([\w:]+)\s*\*?\s*&?\s*\)/.exec(inner);
        if (c) parts.unshift({ name: "", call: false, args: null, cast: c[1] as string, start: i });
        else {
          const p = this.chain(code, args.end, args.start);
          if (!p) return null;
          parts.unshift(...p);
        }
        return parts;
      }
      i -= m[0].length;
      parts.unshift({ name: m[0], call: args !== null, args, cast, start: i });
      back();
      if (code[i - 1] === "." || (code[i - 1] === ">" && code[i - 2] === "-")) {
        i -= code[i - 1] === "." ? 1 : 2;
        continue;
      }
      if (code[i - 1] === ":" && code[i - 2] === ":") {
        const q = /([A-Za-z_]\w*)\s*$/.exec(code.slice(Math.max(floor, i - 122), i - 2));
        if (q) (parts[0] as Part).name = `${q[1]}::${(parts[0] as Part).name}`;
      }
      return parts;
    }
  }

  private typed(raw: string, from: string, built: CppClass[] = []): Typed | null {
    const classes = this.lookup(typeName(raw), from);
    if (classes.length === 0) return null;
    const alias = this.aliases.get(typeName(raw) ?? "") ?? "";
    return { classes, poly: /[*&]|_ptr\b/.test(raw + alias), built };
  }

  /** The class an expression builds: new X, make_shared<X>, X(...). */
  private builtIn(text: string, from: string): CppClass[] {
    const out: CppClass[] = [];
    for (const m of text.matchAll(/\bnew\s*\(?\s*([\w:]+)|\bmake_(?:shared|unique)\s*<\s*([\w:]+)/g))
      for (const c of this.lookup(typeName((m[1] ?? m[2]) as string), from)) if (!out.includes(c)) out.push(c);
    return out;
  }

  /** What a function assigns to a variable by building it. */
  private builtFor(fn: CppFunction, name: string): CppClass[] {
    const code = fn.unit.code;
    const out: CppClass[] = [];
    const re = new RegExp(`\\b${name}\\s*(?:=(?!=)|\\.\\s*reset\\s*\\(|\\()([^;]*);`, "g");
    for (const m of code.slice(fn.start, fn.end).matchAll(re))
      for (const c of this.builtIn(m[1] as string, fn.unit.path)) if (!out.includes(c)) out.push(c);
    return out;
  }

  /** The declaration of a local variable that is visible at an offset. */
  private local(fn: CppFunction, name: string, at: number, depth: number): Typed | null {
    const code = fn.unit.code;
    const body = code.slice(fn.start, at);
    const re = new RegExp(
      `(?:^|[;{}(,]|\\bconst\\b|\\bstatic\\b|\\belse\\b|\\))\\s*((?:[A-Za-z_][\\w]*\\s*::\\s*)*[A-Za-z_]\\w*(?:\\s*<[^;{}()]*>)?)(\\s*[*&]+\\s*|\\s+)(?:const\\s+)?${name}\\b(?=\\s*(?:[;=({,)\\[]|:(?!:)))`,
      "g",
    );
    let found: Typed | null = null;
    for (let m = re.exec(body); m !== null; m = re.exec(body)) {
      re.lastIndex = m.index + 1;
      const type = m[1] as string;
      if (/^(?:return|new|delete|else|throw|case|goto|const|static)$/.test(type)) continue;
      const pos = fn.start + m.index + m[0].length;
      // A declaration opens its own statement: "f(a, b" or "x = (T) y" are not one.
      const lead = m[0].trimStart()[0];
      if (lead === "," && !/^\s*[*&]/.test(m[2] as string) && this.lookup(typeName(type), fn.unit.path).length === 0)
        continue;
      if (!visible(code, pos, at)) continue;
      if (typeName(type) === "auto" || /^auto\b/.test(type)) {
        const rest = /^\s*(=|:|\()\s*([^;]*?)\s*(?:;|$)/.exec(code.slice(pos, Math.min(pos + 600, at)));
        if (!rest) continue;
        const built = this.builtIn(rest[2] as string, fn.unit.path);
        if (built.length > 0) {
          found = { classes: built, poly: false, built };
          continue;
        }
        const eq = pos + rest[0].indexOf(rest[1] as string) + 1;
        let stop = eq + (rest[2] as string).length;
        if (rest[1] === ":") {
          const open = code.lastIndexOf("(", pos);
          stop = closing(code, open);
        } else {
          const semi = code.indexOf(";", eq);
          stop = semi < 0 ? stop : semi;
        }
        const parts = this.chain(code, stop, eq);
        found = parts && depth < MAX_DEPTH ? this.typeOf(fn, parts, eq, depth + 1) : null;
        continue;
      }
      found = this.typed(`${type}${m[2]}`, fn.unit.path, this.builtFor(fn, name));
    }
    return found;
  }

  private field(owner: CppClass, name: string): Typed | null {
    for (const c of this.lineage(owner)) {
      const f = c.fields.get(name);
      if (!f) continue;
      const built = this.builtIn(f.init, c.path);
      const t = this.typed(f.type, c.path, built);
      if (t?.poly) {
        for (const fn of this.byClass.get(c.name) ?? [])
          for (const b of this.builtFor(fn, name)) if (!built.includes(b)) built.push(b);
      }
      return t;
    }
    return null;
  }

  /** What a method returns: the access fields its return statements name, else its declared type. */
  private returned(owner: CppClass, name: string, depth: number): Typed | null {
    for (const c of this.lineage(owner)) {
      const defs = this.definitions(c, name);
      const ret = c.methods.get(name)?.find((r) => typeName(r) !== null) ?? defs[0]?.ret;
      if (ret === undefined) continue;
      const declared = this.typed(ret, c.path);
      if (declared === null) return null;
      const built: CppClass[] = [];
      if (depth < MAX_DEPTH && declared.classes.some((x) => this.isAccess(x))) {
        for (const fn of defs) {
          for (const r of fn.unit.code.slice(fn.start, fn.end).matchAll(/\breturn\b([^;]*);/g)) {
            for (const id of (r[1] as string).matchAll(/\b[A-Za-z_]\w*\b/g)) {
              const at = fn.start + (r.index as number);
              const t = this.local(fn, id[0], at, depth + 1) ?? this.field(c, id[0]);
              if (!t?.classes.some((x) => this.isAccess(x))) continue;
              for (const x of t.built.length > 0 ? t.built : t.classes) if (!built.includes(x)) built.push(x);
            }
          }
        }
      }
      return { ...declared, built };
    }
    return null;
  }

  private owners(fn: CppFunction): CppClass[] {
    return fn.cls === null ? [] : this.lookup(fn.cls, fn.unit.path);
  }

  private merge(list: (Typed | null)[]): Typed | null {
    const all = list.filter((t): t is Typed => t !== null);
    if (all.length < 2) return all[0] ?? null;
    return {
      classes: [...new Set(all.flatMap((t) => t.classes))],
      poly: all.some((t) => t.poly),
      built: [...new Set(all.flatMap((t) => t.built))],
    };
  }

  /** The type of an object expression at an offset of a function. */
  private typeOf(fn: CppFunction, parts: readonly Part[], at: number, depth = 0): Typed | null {
    const path = fn.unit.path;
    let cur: Typed | null = null;
    parts.forEach((p, i) => {
      if (i > 0) {
        if (cur === null) return;
        if (p.call && /^(?:get|lock|at|front|back|value|load)$/.test(p.name)) return;
        const owners: CppClass[] = cur.classes;
        cur = this.merge(owners.map((o) => (p.call ? this.returned(o, p.name, depth + 1) : this.field(o, p.name))));
        return;
      }
      if (p.cast !== null) {
        cur = this.typed(p.cast, path);
        return;
      }
      if (p.name === "this") {
        const classes = this.owners(fn);
        cur = classes.length > 0 ? { classes, poly: false, built: [] } : null;
        return;
      }
      const sep = p.name.indexOf("::");
      if (sep > 0) {
        const owners = this.lookup(p.name.slice(0, sep), path);
        const member = p.name.slice(sep + 2);
        cur = this.merge(owners.map((o) => (p.call ? this.returned(o, member, depth + 1) : this.field(o, member))));
        return;
      }
      if (p.call) {
        const own = this.merge(this.owners(fn).map((o) => this.returned(o, p.name, depth + 1)));
        cur = own ?? (this.classes.has(p.name) ? this.typed(p.name, path) : null);
        return;
      }
      const local = this.local(fn, p.name, at, depth);
      if (local) {
        cur = local;
        return;
      }
      const param = fn.params.find((x) => x.name === p.name);
      if (param) {
        cur = this.typed(param.type, path, this.builtFor(fn, p.name));
        return;
      }
      cur = this.merge(this.owners(fn).map((o) => this.field(o, p.name)));
      if (cur) return;
      const global = this.models.get(path)?.globals.get(p.name);
      if (global !== undefined) {
        cur = this.typed(global, path);
        return;
      }
      const macro = this.aliases.get(p.name) ?? this.staticUse?.exec(p.name)?.[1];
      if (macro !== undefined) cur = this.typed(macro, path);
    });
    return cur;
  }

  /** The access classes an object may be of: what the code builds for it, else its type and what derives from it. */
  private candidates(t: Typed): CppClass[] {
    if (t.built.length > 0) return t.built.filter((c) => this.isAccess(c));
    const out = t.classes.filter((c) => this.isAccess(c));
    if (!t.poly) return out;
    for (let i = 0; i < out.length && out.length < 32; i++) {
      const c = out[i] as CppClass;
      for (const d of this.derived.get(c.name) ?? []) if (!out.includes(d) && this.lineage(d).includes(c)) out.push(d);
    }
    return out;
  }

  private operationByName(name: string): string | null {
    return this.operationOf.find((o) => o.re.test(name))?.operation ?? null;
  }

  private isSearch(name: string): boolean {
    return this.searches.some((r) => r.test(name));
  }

  /**
   * What a method of an access class does to the class's own table. A method the class (or an ancestor that has a
   * table) writes is read in its body; an inherited one says it by its name, else by the body of the template.
   */
  private operations(cls: CppClass, name: string, args: number, seen: ReadonlySet<CppFunction>): Set<string> {
    const lineage = this.lineage(cls);
    for (const c of lineage) {
      const all = this.definitions(c, name);
      if (all.length === 0) continue;
      const fits = all.filter((f) => args <= f.params.length && args >= f.params.filter((p) => !p.optional).length);
      const generic = this.tableOf(c) === null;
      if (generic || fits.length === 0) {
        const op = this.operationByName(name);
        // A template method whose body never comes near the table (a sequence, a system view) is not an access to it.
        if (op !== null && (fits.length === 0 || fits.some((f) => this.nearTable(f)))) return new Set([op]);
        if (fits.length === 0) continue;
      }
      return new Set(fits.flatMap((f) => [...this.summary(cls, f, seen)]));
    }
    const op = this.operationByName(name);
    return op !== null && lineage.some((c) => c.methods.has(name) || c.bases.some((b) => !this.classes.has(b)))
      ? new Set([op])
      : new Set();
  }

  private nearTable(fn: CppFunction): boolean {
    const re = /\b([A-Za-z_]\w*)\s*(?:<[\w:\s,*]*>\s*)?\(/g;
    for (const m of fn.unit.code.slice(fn.start, fn.end).matchAll(re)) {
      const name = m[1] as string;
      if (this.settings.tableMethods.includes(name) || this.operationByName(name) !== null || this.isSearch(name))
        return true;
    }
    return false;
  }

  /** The operations a body of an access class makes on the class's own table. */
  private summary(cls: CppClass, fn: CppFunction, seen: ReadonlySet<CppFunction>): Set<string> {
    // Per class: the same body speaks of another table when a derived class names its own.
    const known = this.summaries.get(cls)?.get(fn);
    if (known) return known;
    if (seen.has(fn)) return new Set();
    const inside = new Set([...seen, fn]);
    const out = new Set<string>();
    for (const a of this.ownAccesses(cls, fn, inside)) out.add(a.operation);
    const own = this.tableOf(cls)?.tables.map((t) => t.name) ?? [];
    for (const l of this.texts(fn, fn.start, fn.end)) {
      if (!/\b(?:from|join|into|update|delete)\b/i.test(l.value)) continue;
      for (const n of sqlNames(l.value)) if (n.form === "rel" && own.includes(n.a)) out.add(this.usage(n.usage));
    }
    if (seen.size === 0) this.summaries.set(cls, (this.summaries.get(cls) ?? new Map()).set(fn, out));
    return out;
  }

  private usage(u: string): string {
    return u === "insert" || u === "update" || u === "delete" || u === "merge" || u === "lock" ? u : "select";
  }

  /** In a method of an access class: SQL written around the table method, and calls to its own access methods. */
  private ownAccesses(
    cls: CppClass,
    fn: CppFunction,
    seen: ReadonlySet<CppFunction>,
  ): { at: number; operation: string; text: string }[] {
    const code = fn.unit.code;
    const out: { at: number; operation: string; text: string }[] = [];
    const re = /(?:(\.|->|::)\s*)?\b([A-Za-z_]\w*)\s*(?:<[\w:\s,*]*>\s*)?\(/g;
    re.lastIndex = fn.start;
    for (let m = re.exec(code); m !== null && m.index < fn.end; m = re.exec(code)) {
      const name = m[2] as string;
      const table = this.settings.tableMethods.includes(name);
      if (!table && this.operationByName(name) === null && !this.functions.has(`${cls.name}::${name}`)) continue;
      const before = code.slice(Math.max(fn.start, m.index - 60), m.index);
      if (m[1] === "::") {
        const q = /([A-Za-z_]\w*)\s*(?:<[^<>;]*>\s*)?$/.exec(before)?.[1];
        if (!this.lineage(cls).some((c) => c.name === q) && !cls.bases.includes(q ?? "")) continue;
      } else if (m[1] && !/\bthis\s*$/.test(before)) continue;
      else if (!m[1] && /[\w>*&]\s+$/.test(before) && !/\b(?:return|else)\s+$/.test(before)) continue;
      if (table) {
        const from = Math.max(code.lastIndexOf(";", m.index), code.lastIndexOf("{", m.index), fn.start);
        const verb = this.texts(fn, from, m.index).at(-1)?.value ?? "";
        const v = /\b(update|delete(?:\s+from)?|insert\s+into|merge\s+into|from|join|lock\s+table)\s*"?$/i.exec(
          verb.trimEnd(),
        );
        const op = v ? /^(update|delete|insert|merge|lock)/i.exec(v[1] as string)?.[1]?.toLowerCase() : undefined;
        // "delete from " ends with "from": the first alternative that matches at the leftmost position is the verb.
        if (v) out.push({ at: m.index, operation: op ?? "select", text: `${verb.trim().slice(-40)} ${name}()` });
        else {
          // The table handed over, alone, to a search or to a query object.
          const to = this.takesTable(code, m.index, fn.start);
          if (to) out.push({ at: m.index, operation: to.operation, text: `${to.name}(${name}())` });
          else if (seen.size === 1) bump(this.result.stats.unread, "own_table_use_not_read");
        }
        continue;
      }
      const open = m.index + m[0].length - 1;
      const close = closing(code, open, fn.end);
      if (close < 0) continue;
      const n = splitArgs(code, open + 1, close).length;
      for (const operation of this.operations(cls, name, n, seen))
        out.push({ at: m.index, operation, text: `${name}()` });
    }
    return out;
  }

  /** The search, the query object or the named operation a table is an argument of, and what it does to it. */
  private takesTable(code: string, at: number, floor: number): { name: string; operation: string } | null {
    const call = this.enclosingCall(code, at, floor);
    if (!call) return null;
    const cls = this.builtBy(code, call.at, floor);
    for (const name of cls === null ? [call.name] : [cls, call.name]) {
      const operation = this.operationByName(name) ?? (this.isSearch(name) ? "select" : null);
      if (operation !== null) return { name, operation };
    }
    return null;
  }

  /** The class of the variable whose name starts at an offset, when it is a query object: "CQuery oQuery(". */
  private builtBy(code: string, at: number, floor: number): string | null {
    const cls = /([A-Za-z_]\w*)\s*$/.exec(code.slice(Math.max(floor, at - 120), at))?.[1];
    return cls !== undefined && this.isSearch(cls) ? cls : null;
  }

  /** The tables a FROM argument may hold at an offset of a function. */
  private tablesOf(fn: CppFunction, start: number, end: number, depth: number): Tables | null {
    const code = fn.unit.code;
    const raw = code.slice(start, end);
    const literals = this.texts(fn, start, end);
    const written = literals.map((l) => this.relationsIn(l.value, true)).filter((n) => n.length > 0);
    // The table method of a typed access object, alone or in a concatenation.
    const method = new RegExp(`(?:\\.|->)\\s*(?:${this.settings.tableMethods.join("|")})\\s*\\(`).exec(raw);
    const parts = method ? this.chain(code, start + method.index, start) : null;
    const object = parts ? this.typeOf(fn, parts, start) : null;
    const named = [
      ...new Set(
        (object ? this.candidates(object) : []).flatMap((c) => this.tableOf(c)?.tables.map((t) => t.name) ?? []),
      ),
    ];
    if (named.length > 0)
      return { alternatives: named.map((n) => [n]), appended: written.flat(), partial: false, why: null };
    if (written.length > 0) {
      const choice = /\?/.test(raw);
      const alternatives = choice ? written : [[...new Set(written.flat())]];
      // "p ? p : "BRANCH"": the other branch holds a table that is not written here.
      return { alternatives, appended: [], partial: choice && written.length < 2, why: null };
    }
    if (literals.length > 0) return null;
    const cast = raw.replace(/^\s*(?:\(\s*(?:const\s+)?\w+\s*\*?\s*\)|const_cast\s*<[^<>]*>\s*\()\s*/, (x) =>
      " ".repeat(x.length),
    );
    const id =
      /^\s*&?\s*([A-Za-z_]\w*)\s*(?:(?:\.|->)\s*(?:GetBuffer|GetString|c_str|data|str)\s*\([^()]*\)\s*)?\)?\s*$/.exec(
        cast,
      );
    return id ? this.definitionsOf(fn, id[1] as string, start, depth) : null;
  }

  /** What a variable may hold at an offset: the assignments and buffer writes that reach it, nearest first. */
  private definitionsOf(fn: CppFunction, name: string, at: number, depth: number): Tables | null {
    if (depth > MAX_DEPTH) return null;
    const code = fn.unit.code;
    interface Event {
      at: number;
      kind: "set" | "add" | "callee";
      value: Tables | null;
      empty: boolean;
    }
    const events: Event[] = [];
    const re = new RegExp(`\\b${name}\\b`, "g");
    re.lastIndex = fn.start;
    for (let m = re.exec(code); m !== null && m.index < at; m = re.exec(code)) {
      const end = m.index + name.length;
      if (/(?:\.|->|::)\s*$/.test(code.slice(Math.max(fn.start, m.index - 4), m.index))) continue;
      const tail = code.slice(end, end + 60);
      const assign = /^\s*(?:\[[^\]]*\]\s*)?(\+?=)(?!=)/.exec(tail);
      if (/^\s*\.\s*(?:Empty|clear)\s*\(/.test(tail)) {
        events.push({ at: m.index, kind: "set", value: null, empty: true });
        continue;
      }
      const format = /^\s*\.\s*(Format|append|Append|assign)\s*\(/.exec(tail);
      const init = /^\s*[({](?=\s*(?:_T\s*\(\s*)?")/.exec(tail);
      const text = (from: number, to: number) => this.texts(fn, from, to).map((t) => t.value.trim());
      const add = (kind: Event["kind"], from: number, to: number) =>
        events.push({
          at: m.index,
          kind,
          value: this.tablesOf(fn, from, to, depth + 1),
          empty: text(from, to).every((t) => t === "") && /^[\s"]*$|_T\s*\(\s*"/.test(code.slice(from, to)),
        });
      if (assign) {
        const from = end + assign[0].length;
        const semi = code.indexOf(";", from);
        add(assign[1] === "=" ? "set" : "add", from, semi < 0 ? fn.end : semi);
        continue;
      }
      if (format || init) {
        const open = end + (format ?? (init as RegExpExecArray))[0].length - 1;
        const close = closing(code, open, fn.end);
        const first = close < 0 ? undefined : splitArgs(code, open + 1, close)[0];
        if (first) add(/^[aA]ppend$/.test(format?.[1] ?? "") ? "add" : "set", first.start, first.end);
        continue;
      }
      // The variable is a whole argument of a call: a buffer write, or a method that fills it.
      const call = this.enclosingCall(code, m.index, fn.start);
      if (!call) continue;
      const close = closing(code, call.open, fn.end);
      if (close < 0) continue;
      const args = splitArgs(code, call.open + 1, close);
      const pos = args.findIndex((a) => a.start <= m.index && m.index < a.end);
      const arg = args[pos];
      if (!arg || !new RegExp(`^\\s*&?\\s*${name}\\s*$`).test(code.slice(arg.start, arg.end))) continue;
      const second = args
        .slice(pos + 1)
        .find((a) => !/^\s*(?:sizeof\b|\d+\s*$|_countof\b)/.test(code.slice(a.start, a.end)));
      if (pos === 0 && second && (COPY.test(call.name) || PRINT.test(call.name) || APPEND.test(call.name))) {
        // The values printed into a "%s" may name the tables: the whole list is read.
        const last = PRINT.test(call.name) ? (args.at(-1) ?? second) : second;
        add(APPEND.test(call.name) ? "add" : "set", second.start, last.end);
        continue;
      }
      const holder = call.member ? this.chain(code, call.at, fn.start) : null;
      const owners = call.member
        ? ((holder ? this.typeOf(fn, holder, call.at, depth + 1) : null)?.classes ?? [])
        : this.owners(fn);
      for (const callee of owners.flatMap((o) => this.lineage(o).flatMap((c) => this.definitions(c, call.name)))) {
        const p = callee.params[pos];
        if (!p || p.name === "" || args.length > callee.params.length || callee === fn) continue;
        if (!/[&*]/.test(p.type) || /\bconst\b/.test(p.type)) continue;
        const value = this.definitionsOf(callee, p.name, callee.end, depth + 1);
        if (value && value.why !== "parameter") events.push({ at: m.index, kind: "callee", value, empty: false });
        break;
      }
    }
    const out: Tables = { alternatives: [], appended: [], partial: false, why: null };
    let closed = false;
    for (const e of events.reverse()) {
      if (e.kind === "add") {
        if (e.value) out.appended.push(...e.value.alternatives.flat(), ...e.value.appended);
        continue;
      }
      if (e.value) {
        for (const a of e.value.alternatives)
          if (!out.alternatives.some((x) => x.join() === a.join())) out.alternatives.push(a);
        out.appended.push(...e.value.appended);
        // A value with no table of its own is the caller's argument, or was not read.
        out.partial ||= e.value.partial || (e.value.alternatives.length === 0 && e.value.appended.length === 0);
      } else if (!e.empty) out.partial = true;
      if (dominates(code, e.at, at, fn.start)) {
        closed = true;
        break;
      }
    }
    if (!closed && fn.params.some((p) => p.name === name)) {
      if (out.alternatives.length === 0 && out.appended.length === 0) return { ...out, why: "parameter" };
      out.partial = true;
    }
    if (out.alternatives.length === 0 && out.appended.length === 0) return { ...out, why: "unread" };
    return out;
  }

  private enclosingCall(
    code: string,
    at: number,
    floor: number,
  ): { name: string; open: number; at: number; member: boolean } | null {
    let depth = 0;
    for (let i = at - 1; i >= floor; i--) {
      const c = code[i];
      if (c === ")") depth++;
      else if (c === "}") {
        // A list among the arguments: "CQuery oQuery({ "a", "b" }, sTable)".
        i = opening(code, i);
        if (i < floor) return null;
      } else if (c === ";" || c === "{") return null;
      else if (c === "(" && depth-- === 0) {
        const from = Math.max(floor, i - 120);
        const m = /(\.|->|::)?\s*\b([A-Za-z_]\w*)\s*(?:<[\w:\s,*]*>\s*)?$/.exec(code.slice(from, i));
        if (!m) return null;
        const self = /\bthis\s*->\s*\w+\s*$/.test(code.slice(from, i));
        return {
          name: m[2] as string,
          open: i,
          at: from + m.index,
          member: m[1] !== undefined && m[1] !== "::" && !self,
        };
      }
    }
    return null;
  }

  private emitClasses(
    fn: CppFunction,
    at: number,
    found: CppClass[],
    operation: string,
    text: string,
    why?: string,
  ): void {
    const tables = new Map<string, { t: CppTable; cls: CppClass }>();
    let missing = 0;
    for (const cls of found) {
      const ct = this.tableOf(cls);
      if (ct === null) missing++;
      for (const t of ct?.tables ?? []) if (!tables.has(t.name)) tables.set(t.name, { t, cls });
    }
    if (tables.size === 0) {
      bump(this.result.stats.unread, "access_class_without_table");
      return;
    }
    const several = tables.size > 1 || missing > 0;
    const note = why ?? (several ? `the object is chosen at run time: ${[...tables.keys()].join(" or ")}` : undefined);
    for (const { t, cls } of tables.values()) {
      this.result.accesses.push({
        fn,
        line: lineAt(fn.unit, at),
        table: t.name,
        operation,
        guess: note !== undefined,
        ...(note ? { why: note } : {}),
        statement: `${text}; ${cls.name} names its table in ${t.path}:${t.line}`,
      });
    }
  }

  private emitTables(fn: CppFunction, at: number, t: Tables, text: string): void {
    const choice = t.alternatives.length > 1 || t.partial;
    const names = new Set([...t.alternatives.flat(), ...t.appended]);
    const why = choice ? `the table of the search is chosen at run time: ${[...names].join(", ")}` : undefined;
    for (const table of names) {
      this.result.accesses.push({
        fn,
        line: lineAt(fn.unit, at),
        table,
        operation: "select",
        guess: choice,
        ...(why ? { why } : {}),
        statement: text,
      });
    }
  }

  /** A class that inherits this method as it is and names another table: the method alone does not say which is touched. */
  private heirWithTable(cls: CppClass, fn: CppFunction): CppClass | undefined {
    const own = new Set(this.tableOf(cls)?.tables.map((t) => t.name));
    const heirs = [...(this.derived.get(cls.name) ?? [])].filter((d) => this.lineage(d).includes(cls));
    for (let i = 0; i < heirs.length && i < 32; i++) {
      const d = heirs[i] as CppClass;
      if (this.definitions(d, fn.name).length > 0) continue;
      if (this.tableOf(d)?.tables.some((t) => !own.has(t.name))) return d;
      for (const x of this.derived.get(d.name) ?? [])
        if (!heirs.includes(x) && this.lineage(x).includes(d)) heirs.push(x);
    }
    return undefined;
  }

  /** How many arguments of a query object's constructor come before its first text, the table: the columns are not one. */
  private columnsBefore(cls: string, from: string): number {
    const built = this.lookup(cls, from).flatMap((c) => this.definitions(c, c.name));
    const at = built.map((f) => f.params.findIndex((p) => /string|char/i.test(p.type))).filter((i) => i >= 0);
    return at.length > 0 ? Math.min(...at) : 0;
  }

  private body(fn: CppFunction, names: ReadonlySet<string>): void {
    const code = fn.unit.code;
    const unread = this.result.stats.unread;
    const own = this.owners(fn).filter((c) => this.isAccess(c));
    if (this.settings.tableMethods.includes(fn.name)) return;
    for (const cls of own) {
      if (this.tableOf(cls) === null) continue;
      const heir = this.heirWithTable(cls, fn);
      const why =
        heir === undefined
          ? undefined
          : `run on the object of the call, which may be a ${heir.name} with a table of its own: the calls of ${fn.name}() say which`;
      for (const a of this.ownAccesses(cls, fn, new Set([fn])))
        this.emitClasses(fn, a.at, [cls], a.operation, a.text, why);
    }
    const re = /(?:(\.|->|::)\s*)?\b([A-Za-z_]\w*)\s*(?:<[\w:\s,*]*>\s*)?\(/g;
    re.lastIndex = fn.start;
    for (let m = re.exec(code); m !== null && m.index < fn.end; m = re.exec(code)) {
      const query = m[1] ? null : this.builtBy(code, m.index, fn.start);
      const name = query ?? (m[2] as string);
      if (!names.has(name) && this.operationByName(name) === null && !this.isSearch(name)) continue;
      if (this.settings.tableMethods.includes(name)) continue;
      const open = m.index + m[0].length - 1;
      const close = closing(code, open, fn.end);
      if (close < 0) continue;
      const args = splitArgs(code, open + 1, close);
      const member = m[1] === "." || m[1] === "->";
      let receiver: Typed | null = null;
      let shown = "";
      if (member) {
        const parts = this.chain(code, m.index, fn.start);
        if (parts) {
          if (parts.length === 1 && parts[0]?.name === "this") receiver = null;
          else receiver = this.typeOf(fn, parts, m.index);
          shown = code
            .slice((parts[0] as Part).start, m.index)
            .replace(/\s+/g, " ")
            .slice(-80);
        }
      } else if (m[1] === "::") {
        const q = /([A-Za-z_]\w*)\s*$/.exec(code.slice(Math.max(fn.start, m.index - 80), m.index))?.[1];
        const classes = this.lookup(q ?? null, fn.unit.path);
        // Base::Method() in an access class is a call on itself, read above.
        if (classes.length > 0 && !own.some((o) => classes.some((c) => this.lineage(o).includes(c))))
          receiver = { classes, poly: false, built: [] };
        shown = q ?? "";
      }
      const found = receiver ? this.candidates(receiver) : [];
      const text = `${shown}${m[1] ?? ""}${name}()`;
      if (this.isSearch(name)) {
        // A declaration ("DBItem oFind(") or the search itself, without an argument that can name a table.
        let tables: Tables | null = null;
        for (const a of args.slice(this.columnsBefore(name, fn.unit.path))) {
          if (/^\s*\{/.test(code.slice(a.start, a.end))) continue;
          const t = this.tablesOf(fn, a.start, a.end, 0);
          if (t === null) continue;
          if (t.alternatives.length > 0 || t.appended.length > 0) {
            tables = t;
            break;
          }
          if (tables === null || t.why === "parameter") tables = t;
        }
        if (tables && (tables.alternatives.length > 0 || tables.appended.length > 0)) {
          this.result.stats.calls++;
          this.emitTables(fn, m.index, tables, text);
          continue;
        }
        if (found.length === 0) {
          if (tables)
            bump(unread, tables.why === "parameter" ? "search_table_is_a_parameter" : "search_table_not_read");
          continue;
        }
        const written = found.some((c) =>
          this.lineage(c).some((x) => this.tableOf(x) !== null && this.definitions(x, name).length > 0),
        );
        if (!written) {
          this.result.stats.calls++;
          this.emitClasses(
            fn,
            m.index,
            found,
            "select",
            text,
            "the table of the search is an argument this method does not name: the access class's own table is assumed",
          );
          continue;
        }
      }
      if (found.length === 0) {
        if (member && receiver === null && !/\bthis\s*$/.test(shown) && this.operationByName(name) !== null)
          bump(unread, "receiver_type_unknown");
        continue;
      }
      const byOperation = new Map<string, CppClass[]>();
      for (const c of found)
        for (const op of this.operations(c, name, args.length, new Set())) push(byOperation, op, c);
      if (byOperation.size === 0) {
        bump(unread, "method_without_access");
        continue;
      }
      this.result.stats.calls++;
      // A class whose own version of the method leaves its table alone is not a candidate; the object may still be one.
      for (const [op, classes] of byOperation) {
        const other = found.find((c) => !classes.includes(c) && this.tableOf(c) !== null);
        const why = other && `the object may also be a ${other.name}, for which ${name}() does not touch this table`;
        this.emitClasses(fn, m.index, classes, op, text, why);
      }
    }
  }

  run(): CppAccessResult {
    // The methods an access class or one of its bases declares: the only calls worth typing the receiver of.
    const names = new Set<string>();
    const stats = this.result.stats;
    for (const list of this.classes.values()) {
      for (const c of list) {
        if (!this.isAccess(c)) continue;
        stats.access_classes++;
        for (const x of this.lineage(c)) for (const m of x.methods.keys()) names.add(m);
        const t = this.tableOf(c);
        if (t === null) continue;
        stats.access_classes_with_table++;
        this.result.classes.push(t);
      }
    }
    for (const f of this.files) for (const fn of f.functions) this.body(fn, names);
    return this.result;
  }
}

/** The accesses of a set of C++ files; isRelation says whether the schema has a table or view of that name. */
export function readCppAccess(
  files: readonly { path: string; text: string }[],
  settings: CppAccessSettings,
  isRelation: (name: string) => boolean,
): CppAccessResult {
  return cppAccessOf(
    files.map((f) => readCpp(f.path, f.text)),
    settings,
    isRelation,
  );
}

export function cppAccessOf(
  models: CppFileModel[],
  settings: CppAccessSettings,
  isRelation: (name: string) => boolean,
): CppAccessResult {
  return new Reader(models, settings, isRelation).run();
}
