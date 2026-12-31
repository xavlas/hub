// What the C++ rules of programs.ts read in the text: the classes with their bases, members and methods, and the
// declared type of a variable. A light reading, not a compiler: what it does not recognise is unknown, never guessed.

/** A declared type, reduced to what a call through it needs. */
export interface VarType {
  /** Short name of the type: CItem for `const ns::CItem*`. */
  name: string;
  /** Declared as a pointer or an array. */
  pointer: boolean;
  /** The template argument of `name<arg>` when there is exactly one. */
  arg?: VarType;
}

export interface CppClass {
  name: string;
  /** Line of the name of the class, from 1. */
  line: number;
  bases: { name: string; line: number; col: number }[];
  members: Map<string, VarType>;
  /** The methods the body declares, with the type they return (null when unknown or when overloads differ). */
  methods: Map<string, VarType | null>;
  /** The class defines operator->: a call through it reaches its template argument. */
  arrow: boolean;
}

export interface CppFile {
  classes: CppClass[];
  /** typedef and using: another name of a type. */
  aliases: Map<string, VarType>;
  /** Variables declared outside every function and class. */
  globals: Map<string, VarType>;
}

const SMART_POINTER = /^(unique|shared|auto|scoped)_ptr$/;
const SEQUENCE = /^(vector|array|deque|list)$/;
const NOT_A_TYPE = new Set(
  (
    "return delete new else throw case goto using typedef typename template operator public private protected friend " +
    "class struct enum union namespace if while for do switch sizeof this break continue default extern inline virtual " +
    "explicit static const constexpr mutable volatile register signed unsigned auto co_return and or not"
  ).split(" "),
);
const QUALIFIERS =
  /\b(?:const|static|mutable|volatile|constexpr|extern|register|inline|virtual|typename|struct|class|friend|explicit)\b/g;

export const shortName = (name: string): string => name.replace(/<.*$/s, "").split("::").at(-1)?.trim() ?? "";

/** The text with its comments, literals and preprocessor lines blanked: every other character keeps its place. */
export function blank(text: string): string {
  const spaces = (s: string) => s.replace(/[^\n]/g, " ");
  return text.replace(
    /\/\*[\s\S]*?(?:\*\/|$)|\b(?:u8|[uUL])?R"([^\s()\\]{0,16})\([\s\S]*?\)\1"|\/\/(?:\\\r?\n|[^\n])*|"(?:\\[\s\S]|[^"\\\n])*"|(?<![0-9a-fA-F])'(?:\\[\s\S]|[^'\\\n])*'|^[ \t]*#(?:\\\r?\n|[^\n])*/gm,
    (m: string) => (m[0] === '"' || m[0] === "'" ? `${m[0]}${spaces(m.slice(1, -1))}${m[0]}` : spaces(m)),
  );
}

/** The index after the bracket that closes the one at `open`, or -1. */
export function closing(code: string, open: number): number {
  const close = { "(": ")", "{": "}", "[": "]", "<": ">" }[code[open] as string];
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === code[open]) depth++;
    else if (code[i] === close && --depth === 0) return i + 1;
  }
  return -1;
}

const TYPE = String.raw`((?:::)?[A-Za-z_]\w*(?:\s*::\s*[A-Za-z_]\w*)*)\s*(<[^;{}()]*>)?`;
const DECLARATION = new RegExp(String.raw`^\s*${TYPE}((?:\s*[*&])+\s*|\s+)([A-Za-z_]\w*)\s*(\[|=|,|$|\(|\{|:(?!:))`);

/** `const ns::Box<CItem>*` as a type, null when it is not one. */
export function readType(text: string): VarType | null {
  const m = new RegExp(String.raw`^\s*${TYPE}\s*([*&\s]*)$`).exec(text.replace(QUALIFIERS, " "));
  if (m === null) return null;
  return typeOf(m[1] as string, m[2], (m[3] as string).includes("*"));
}

function typeOf(name: string, args: string | undefined, pointer: boolean): VarType | null {
  const short = shortName(name.replace(/\s+/g, ""));
  if (NOT_A_TYPE.has(short)) return null;
  const type: VarType = { name: short, pointer };
  if (
    args !== undefined &&
    !args.replace(/<.*>/s, (inner) => inner.slice(1, -1).replace(/<[^<>]*>/g, "")).includes(",")
  ) {
    const arg = readType(args.slice(1, -1));
    if (arg !== null) type.arg = arg;
  }
  return type;
}

/** The variables one statement declares: `CItem *a = f(), b;`. */
function declared(statement: string): { name: string; type: VarType; call: boolean }[] {
  const code = statement.replace(QUALIFIERS, (q) => " ".repeat(q.length));
  const m = DECLARATION.exec(code);
  if (m === null) return [];
  const after = m[5] as string;
  const pointer = (m[3] as string).includes("*") || after === "[";
  let type = typeOf(m[1] as string, m[2], pointer);
  if (type === null && /^\s*auto\b/.test(code)) type = deduced(code);
  if (type === null) return [];
  const out = [{ name: m[4] as string, type, call: after === "(" }];
  if (after === "(") return out;
  // the other names of the statement, at the depth of the first one
  let depth = 0;
  for (let i = m[0].length - after.length; i < code.length; i++) {
    const c = code[i] as string;
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      const next = /^\s*([*&\s]*)([A-Za-z_]\w*)\s*(\[)?/.exec(code.slice(i + 1));
      if (next === null) break;
      const p = (next[1] as string).includes("*") || next[3] !== undefined;
      out.push({ name: next[2] as string, type: { ...type, pointer: p }, call: false });
    }
  }
  return out;
}

/** `= new T(...)` and `= std::make_unique<T>(...)` say their type. */
export function deduced(code: string): VarType | null {
  const made = /=\s*new\s+((?:\w+\s*::\s*)*\w+)/.exec(code);
  if (made !== null) return { name: shortName((made[1] as string).replace(/\s+/g, "")), pointer: true };
  const smart = /=\s*(?:std\s*::\s*)?make_(unique|shared)\s*<([^;(){}]*)>\s*\(/.exec(code);
  const arg = smart === null ? null : readType(smart[2] as string);
  return arg === null ? null : { name: `${smart?.[1]}_ptr`, pointer: false, arg };
}

export interface Local {
  name: string;
  /** Null: declared here, with a type this reading does not know. It still hides a member of the same name. */
  type: VarType | null;
  /** What an auto is set to, or what it runs over: its type is the one of this expression, or of its elements. */
  init?: string;
  each?: boolean;
  /** Where the name is visible, as offsets of the text. */
  from: number;
  to: number;
}

/** The parameters and variables a function declares; code is its blanked text. */
export function readLocals(code: string): Local[] {
  const out: Local[] = [];
  const open: { locals: Local[] }[] = [{ locals: [] }];
  const add = (piece: string, from: number) => {
    const scope = open.at(-1) as (typeof open)[number];
    const found: Pick<Local, "name" | "type" | "init" | "each">[] = declared(piece);
    if (found.length === 0) {
      const auto = /^\s*(?:const\s+)?auto\b[\s*&]*([A-Za-z_]\w*)\s*(=|:(?!:))?/.exec(piece);
      if (auto !== null)
        found.push({
          name: auto[1] as string,
          type: null,
          ...(auto[2] === undefined ? {} : { init: piece.slice(auto[0].length), each: auto[2] === ":" }),
        });
    }
    for (const d of found) {
      const local: Local = { ...d, from, to: code.length };
      out.push(local);
      scope.locals.push(local);
    }
  };
  let start = 0;
  let body = false;
  for (let i = 0; i < code.length; i++) {
    const c = code[i] as string;
    if (c === "(") {
      const head = code.slice(start, i);
      const loop = /\b(?:for|if|while|switch|catch)\s*$/.test(head);
      if (body && /\]\s*$/.test(head)) {
        // the parameters of a lambda: visible in its block only
        const end = closing(code, i);
        const block = end < 0 ? null : /^[^;{}()]*\{/.exec(code.slice(end, end + 200));
        if (block !== null) {
          const to = closing(code, end + block[0].length - 1);
          for (const p of split(code.slice(i + 1, end - 1)))
            for (const d of declared(p.text))
              out.push({ name: d.name, type: d.type, from: end, to: to < 0 ? code.length : to });
          add(code.slice(start, i), start);
          i = end + block[0].length - 2;
          start = i + 1;
          continue;
        }
      }
      if (!body || loop) {
        // the parameters of the function, and what a for or a catch declares: visible in the block that follows
        const end = closing(code, i);
        if (end < 0) break;
        let from = i + 1;
        let depth = 0;
        for (let j = i + 1; j < end; j++) {
          const d = code[j] as string;
          if ((d === "," && !loop && depth === 0) || (d === ";" && depth === 0) || j === end - 1) {
            add(code.slice(from, j), from);
            from = j + 1;
          } else if ("(<[{".includes(d)) depth++;
          else if (")>]}".includes(d) && code[j - 1] !== "-") depth--;
        }
        i = end - 1;
        start = end;
      } else {
        // the arguments of a call or of a constructor: skipped, except the blocks of a lambda
        const end = closing(code, i);
        if (end < 0) break;
        if (code.slice(i, end).includes("{")) {
          // the block of a lambda is read; what the statement declares is known before its arguments
          add(code.slice(start, i + 1), start);
          start = i + 1;
        } else i = end - 1;
      }
    } else if (c === "{") {
      if (body) {
        const head = code.slice(start, i);
        if (/=\s*$|^\s*[\w:<>*&\s]+\s+\w+\s*$/.test(head) && !/\b(?:else|do|try)\s*$/.test(head)) {
          // an initialiser, not a block
          const end = closing(code, i);
          if (end < 0) break;
          i = end - 1;
          continue;
        }
      }
      body = true;
      open.push({ locals: [] });
      start = i + 1;
    } else if (c === "}") {
      const scope = open.length > 1 ? open.pop() : undefined;
      for (const l of scope?.locals ?? []) l.to = i;
      start = i + 1;
    } else if (c === ";") {
      if (body) add(code.slice(start, i), start);
      start = i + 1;
    } else if (
      c === ":" &&
      body &&
      code[i + 1] !== ":" &&
      code[i - 1] !== ":" &&
      /^\s*(?:case\b[^?]*|default|\w+)\s*$/.test(code.slice(start, i))
    )
      start = i + 1;
  }
  return out;
}

const CLASS_HEAD =
  /(?:^|(?<=[;{}>]))[ \t\r\n]*(?:template[^;{}]*>\s*)?(?:typedef\s+)?(?:class|struct)\s+([\w:() \t\r\n]*?(?:<[^;{}]*>)?)(?:\s+final)?\s*(?<!:)(?::(?!:)([^;{}()]*))?\{/gm;

/** The classes, aliases and globals of a file; code is its blanked text. */
export function readFile(code: string): CppFile {
  const classes: CppClass[] = [];
  const bodies: [number, number][] = [];
  const lineAt = lineIndex(code);
  for (const m of code.matchAll(CLASS_HEAD)) {
    const name = shortName(
      (m[1] as string)
        .trim()
        .replace(/<[\s\S]*$/, "")
        .split(/\s+/)
        .at(-1) ?? "",
    );
    if (name === "") continue;
    const open = m.index + m[0].length - 1;
    const end = closing(code, open);
    const body = end < 0 ? "" : code.slice(open + 1, end - 1);
    const nameAt = m.index + m[0].indexOf(m[1] as string);
    const c: CppClass = {
      name,
      line: lineAt(nameAt).line,
      bases: [],
      members: new Map(),
      methods: new Map(),
      arrow: false,
    };
    if (m[2] !== undefined) {
      const at = open - m[2].length;
      for (const b of split(m[2])) {
        const w = /^(?:\s*\b(?:public|protected|private|virtual|typename)\b)*\s*((?:::)?\w+(?:\s*::\s*\w+)*)/.exec(
          b.text,
        );
        if (w === null) continue;
        const where = lineAt(at + b.at + w[0].length - (w[1] as string).length);
        c.bases.push({ name: shortName((w[1] as string).replace(/\s+/g, "")), ...where });
      }
    }
    c.arrow = /\boperator\s*->(?!\*)/.test(body);
    readBody(body, c);
    classes.push(c);
    if (end > 0) bodies.push([open, end]);
  }
  const aliases = new Map<string, VarType>();
  for (const m of code.matchAll(/\btypedef\s+([^;{}()]+?)([*&\s]+)(\w+)\s*;/g)) {
    const type = readType(`${m[1]}${m[2]}`);
    if (type !== null && type.name !== m[3]) aliases.set(m[3] as string, type);
  }
  for (const m of code.matchAll(/\busing\s+(\w+)\s*=\s*([^;{}()]+);/g)) {
    const type = readType(m[2] as string);
    if (type !== null && type.name !== m[1]) aliases.set(m[1] as string, type);
  }
  const globals = new Map<string, VarType>();
  for (const s of statements(code)) for (const d of declared(s)) if (!d.call) globals.set(d.name, d.type);
  return { classes, aliases, globals };
}

/** The statements at the first level of a text; a block is replaced by nothing and ends its statement. */
function* statements(code: string): Generator<string> {
  let start = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i] as string;
    if (c === ";") {
      yield code.slice(start, i);
      start = i + 1;
    } else if (c === "{") {
      const head = code.slice(start, i);
      const end = closing(code, i);
      if (end < 0) return;
      // namespace N { ... } and extern "C" { ... } hold the same level
      if (/\bnamespace\b[^=()]*$|\bextern\s*"[^"]*"\s*$/.test(head)) yield* statements(code.slice(i + 1, end - 1));
      else yield head;
      i = end - 1;
      start = end;
    }
  }
}

function readBody(body: string, c: CppClass): void {
  for (const raw of statements(body)) {
    const s = raw.replace(/\b(?:public|protected|private|signals|slots)\s*:/g, " ");
    const paren = s.indexOf("(");
    const equals = s.indexOf("=");
    if (paren >= 0 && (equals < 0 || paren < equals)) {
      // every name before a first-level parenthesis: a macro without a semicolon may stand before the method
      for (let i = paren; i >= 0 && i < s.length; ) {
        const m = /([~A-Za-z_]\w*)\s*$/.exec(s.slice(0, i));
        if (m !== null) {
          const returned = readType(s.slice(0, m.index).replace(/^[\s\S]*[)]/, ""));
          const known = c.methods.get(m[1] as string);
          const same = known === undefined || (known !== null && returned !== null && sameType(known, returned));
          c.methods.set(m[1] as string, same ? returned : null);
        }
        const end = closing(s, i);
        i = end < 0 ? -1 : s.indexOf("(", end);
        // a macro without a semicolon may also stand before a member
        if (i < 0 && end > 0) addMembers(s.slice(end), c);
      }
    } else addMembers(s, c);
  }
}
function addMembers(statement: string, c: CppClass): void {
  for (const d of declared(statement))
    if (!d.call && !/^(override|final|noexcept)$/.test(d.name)) c.members.set(d.name, d.type);
}
const sameType = (a: VarType, b: VarType) => a.name === b.name && a.pointer === b.pointer;

/** The parts of a list, cut at the commas of its first level. */
function split(list: string): { text: string; at: number }[] {
  const out: { text: string; at: number }[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i <= list.length; i++) {
    const c = list[i];
    if (c === "<") depth++;
    else if (c === ">") depth--;
    else if (c === undefined || (c === "," && depth === 0)) {
      out.push({ text: list.slice(from, i), at: from });
      from = i + 1;
    }
  }
  return out;
}

export function lineIndex(text: string): (offset: number) => { line: number; col: number } {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((starts[mid] as number) <= offset) low = mid;
      else high = mid - 1;
    }
    return { line: low + 1, col: offset - (starts[low] as number) };
  };
}

/** One step of a receiver: a name, called or indexed or not, and the operator that follows it. */
export interface Step {
  name: string;
  /** The text of a first step that is no name: `(*it)`, `static_cast<CItem*>(p)`. */
  expr?: string;
  /** N for `N::Get()->`. */
  qualifier: string | null;
  called: boolean;
  indexed: boolean;
  arrow: boolean;
}

/**
 * The receiver of a call written at the start of code: `a->b.Go(` gives [a ->, b .] and the name Go; `N::Go(` gives the
 * qualifier. A cast or a parenthesis at the start is one step, whose text is read apart. Null when it is anything else.
 */
export function readCall(code: string, method: string): { steps: Step[]; qualifier: string | null } | null {
  const steps: Step[] = [];
  let i = 0;
  const first = primary(code);
  if (first > 0) {
    const arrow = /^\s*->/.test(code.slice(first, first + 20));
    const op = /^\s*(?:->|\.)/.exec(code.slice(first, first + 20));
    if (op === null) return null;
    steps.push({ name: "", expr: code.slice(0, first), qualifier: null, called: false, indexed: false, arrow });
    i = first + op[0].length;
  }
  for (;;) {
    const m = /^\s*((?:::)?[A-Za-z_]\w*(?:\s*::\s*~?[A-Za-z_]\w*)*)\s*/.exec(code.slice(i, i + 400));
    if (m === null) return null;
    const path = (m[1] as string).replace(/\s+/g, "").split("::");
    const name = path.at(-1) as string;
    i += m[0].length;
    let called = false;
    let indexed = false;
    if (name === method && code[i] === "<") {
      // Go<T>(
      const end = closing(code, i);
      if (end > 0 && /^\s*\(/.test(code.slice(end, end + 40))) i = code.indexOf("(", end);
    }
    for (;;) {
      const c = code[i];
      if (c !== "(" && c !== "[") break;
      if (c === "(" && name === method && !called) {
        // the call itself, unless its result is the receiver of the same name
        const end = closing(code, i);
        const next = end < 0 ? "" : code.slice(end).trimStart();
        if (!(next.startsWith(".") || next.startsWith("->")) || !restHas(next, method))
          return { steps, qualifier: path.length > 1 ? (path.at(-2) as string) : null };
      }
      const end = closing(code, i);
      if (end < 0) return null;
      if (c === "(") called = true;
      else indexed = true;
      i = end;
      while (/\s/.test(code[i] ?? "")) i++;
    }
    const arrow = code.startsWith("->", i);
    if (!arrow && code[i] !== ".") return null;
    if (path.length > 1 && (!called || steps.length > 0)) return null;
    steps.push({ name, qualifier: path.length > 1 ? (path.at(-2) as string) : null, called, indexed, arrow });
    i += arrow ? 2 : 1;
  }
}
/** The end of a cast or of a parenthesis at the start of the text, 0 when there is none. */
function primary(code: string): number {
  const cast = CAST.exec(code);
  if (cast === null) return /^\s*\(/.test(code) ? Math.max(0, closing(code, code.indexOf("("))) : 0;
  const type = closing(code, cast[0].length - 1);
  const open = type < 0 ? null : /^\s*\(/.exec(code.slice(type, type + 20));
  return open === null ? 0 : Math.max(0, closing(code, type + open[0].length - 1));
}
const CAST = /^\s*(?:std\s*::\s*)?(?:static|dynamic|const|reinterpret)_(pointer_)?cast\s*</;

/** What an expression is made of, one level at a time. */
export type Expression =
  | { is: "type"; type: VarType }
  | { is: "of"; expr: string; deref: boolean }
  | { is: "either"; exprs: string[] }
  | { is: "steps"; steps: Step[] };

/** `new T`, a cast, `*p`, `&v`, `c ? a : b`, or names from one to the next; null when it is anything else. */
export function readExpression(text: string): Expression | null {
  const code = text.trim();
  if (code.startsWith("(") && closing(code, 0) === code.length) return readExpression(code.slice(1, -1));
  const made = /^new\b/.test(code) || /^(?:std\s*::\s*)?make_(?:unique|shared)\s*</.test(code);
  if (made) {
    const type = deduced(`= ${code}`);
    return type === null ? null : { is: "type", type };
  }
  let depth = 0;
  let ask = -1;
  for (let i = 0; i < code.length; i++) {
    const c = code[i] as string;
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (depth > 0) continue;
    else if (c === "?") {
      if (ask >= 0) return null;
      ask = i;
    } else if (c === ":" && ask >= 0 && code[i - 1] !== ":" && code[i + 1] !== ":")
      return {
        is: "either",
        exprs: [code.slice(ask + 1, i), code.slice(i + 1)].filter((x) => !/^\s*(?:nullptr|NULL|0)\s*$/.test(x)),
      };
  }
  const cast = CAST.exec(code);
  if (cast !== null && primary(code) === code.length) {
    const arg = readType(code.slice(cast[0].length, closing(code, cast[0].length - 1) - 1));
    if (arg === null) return null;
    return { is: "type", type: cast[1] === undefined ? arg : { name: "shared_ptr", pointer: false, arg } };
  }
  if (code.startsWith("(")) {
    // (CItem*)p
    const end = closing(code, 0);
    const type = end < 0 ? null : readType(code.slice(1, end - 1));
    if (type?.pointer && /^\s*[\w(]/.test(code.slice(end))) return { is: "type", type };
  }
  if (/^[*&](?!&)/.test(code)) return { is: "of", expr: code.slice(1), deref: code[0] === "*" };
  // the text of the names, closed by a call of no name in the sources
  const read = readCall(`${code}.${END}()`, END);
  return read === null || read.steps.length === 0 ? null : { is: "steps", steps: read.steps };
}
const END = "__end";

const HOLDS = /^(vector|array|deque|list|set|multiset|unordered_set|initializer_list)$/;

/** What a pointer, a smart pointer or an iterator points to. */
export function pointed(t: VarType): VarType | null {
  if (t.pointer) return { ...t, pointer: false };
  return (SMART_POINTER.test(t.name) || t.name === ITERATOR) && t.arg !== undefined ? t.arg : null;
}
/** The elements of a container of the standard library. */
export const elementOf = (t: VarType): VarType | null => (!t.pointer && HOLDS.test(t.name) ? (t.arg ?? null) : null);
/** What the standard containers and smart pointers return; undefined for any other type. */
export function standard(t: VarType, step: Step, name: string): VarType | null | undefined {
  const of = step.indexed ? (t.pointer ? pointed(t) : elementOf(t)) : t;
  if (of === null) return undefined;
  const on = step.arrow ? pointed(of) : of;
  if (on === null || on.pointer) return undefined;
  if (SMART_POINTER.test(on.name)) return name === "get" && on.arg !== undefined ? { ...on.arg, pointer: true } : null;
  if (!HOLDS.test(on.name)) return undefined;
  if (/^(front|back|at)$/.test(name)) return on.arg ?? null;
  if (/^c?r?(begin|end)$|^find$/.test(name) && on.arg !== undefined)
    return { name: ITERATOR, pointer: false, arg: on.arg };
  return null;
}
/** No C++ name: the type of an iterator, which a declaration never gives. */
const ITERATOR = "<iterator>";

const restHas = (rest: string, method: string) => new RegExp(String.raw`^[^;]*(?:\.|->)\s*${method}\s*\(`).test(rest);

/** What `.` or `->` (after an index when there is one) reaches through a variable of the type; null when unknown. */
export function reached(type: VarType, step: Step): string | null {
  let t: VarType | undefined = type;
  if (step.indexed) {
    if (t.pointer) t = { ...t, pointer: false };
    else if (SEQUENCE.test(t.name)) t = t.arg;
    else return null;
    if (t === undefined) return null;
  }
  if (step.arrow) {
    if (t.pointer) return t.name;
    return pointed(t)?.pointer === false ? (pointed(t)?.name ?? null) : null;
  }
  return t.pointer ? null : t.name;
}
