// What the MFC reading needs from C++ sources, read without a compiler: classes with their base, their dialog
// identifier and their members, the methods with their bodies, the message maps, the string constants. Comments are
// blanked (same length, same lines). The two branches of an #if are both read; the braces of an #else are ignored so
// that a method opened in both branches stays balanced. Macros are not expanded.

export interface CppClass {
  name: string;
  file: string;
  line: number;
  base: string | null;
  /** The identifier given to IDD (enum { IDD = IDD_ITEM }, static const UINT IDD = IDD_ITEM). */
  idd: string | null;
  /** Data members by name -> declared type. */
  members: Map<string, string>;
}

export interface CppMethod {
  owner: string;
  name: string;
  file: string;
  line: number;
  /** The parameters as written. */
  params: string;
  /** Offsets of the body in the text of the file, braces excluded. */
  start: number;
  end: number;
  /** The first arguments of a constructor's initialisers: CBase(IDD_ITEM, pParent) -> IDD_ITEM. */
  initialisers: string[];
}

export interface MapEntry {
  /** ON_BN_CLICKED, ON_WM_TIMER... */
  macro: string;
  /** BN_CLICKED, COMMAND, WM_TIMER, TCN_SELCHANGE... */
  event: string;
  /** The control or command identifier; "" for a window message; "FIRST-LAST" for a range. */
  id: string;
  range: boolean;
  /** As written without "&": OnSave, CItemDlg::OnSave; "" for ON_WM_*, whose method MFC names. */
  handler: string;
  line: number;
}

export interface MessageMap {
  owner: string;
  base: string;
  file: string;
  entries: MapEntry[];
}

export interface CppFile {
  path: string;
  /** Comments blanked, strings kept. */
  code: string;
  /** Comments and the content of strings blanked. */
  bare: string;
  lineAt(offset: number): number;
  /** Base names of the included files, lower case. */
  includes: Set<string>;
  classes: CppClass[];
  methods: CppMethod[];
  maps: MessageMap[];
  constants: { name: string; value: string }[];
  /** #define NAME 1234: the values of the resource identifiers. */
  numbers: { name: string; value: number }[];
  /** extern CAboutDlg g_about; */
  globals: { name: string; type: string }[];
}

/** Same length as the source: comments blanked in both texts, the content of literals blanked in `bare`. */
export function blank(text: string): { code: string; bare: string } {
  const code = text.split("");
  const bare = text.split("");
  const wipe = (a: string[], from: number, to: number) => {
    for (let k = from; k < to; k++) if (a[k] !== "\n" && a[k] !== "\r") a[k] = " ";
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      let e = text.indexOf(text[i + 1] === "/" ? "\n" : "*/", i + 2);
      e = e < 0 ? text.length : text[i + 1] === "/" ? e : e + 2;
      wipe(code, i, e);
      wipe(bare, i, e);
      i = e;
    } else if (c === '"' || (c === "'" && !/[0-9A-Fa-f]/.test(text[i - 1] ?? ""))) {
      let e = i + 1;
      while (e < text.length && text[e] !== c && text[e] !== "\n") e += text[e] === "\\" ? 2 : 1;
      wipe(bare, i + 1, Math.min(e, text.length));
      i = e + 1;
    } else i++;
  }
  return { code: code.join(""), bare: bare.join("") };
}

/** `bare` with preprocessor lines, and the braces of #else and #elif branches, blanked: the text braces are counted in. */
function balanced(bare: string): string {
  const alternative: boolean[] = [];
  let continued = false;
  return bare
    .split("\n")
    .map((line) => {
      const d = continued ? null : /^\s*#\s*(\w+)/.exec(line);
      const directive = d !== null || continued;
      if (d) {
        if (/^if/.test(d[1] as string)) alternative.push(false);
        else if (/^el/.test(d[1] as string)) alternative[alternative.length - 1] = true;
        else if (d[1] === "endif") alternative.pop();
      }
      continued = directive && /\\\s*$/.test(line);
      if (directive) return " ".repeat(line.length);
      return alternative.includes(true) ? line.replace(/[{}]/g, " ") : line;
    })
    .join("\n");
}

function closing(text: string, open: number, pair: "()" | "{}"): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === pair[0]) depth++;
    else if (text[i] === pair[1] && --depth === 0) return i;
  }
  return -1;
}

const LITERAL = /^(?:(?:_T|TEXT|_TEXT|L)?\s*\(?\s*L?"(?:[^"\\\n]|\\.)*"\s*\)?\s*)+$/;

/** The value of a C string literal, or of several side by side, with or without _T(); null for anything else. */
export function literalOf(expr: string): string | null {
  const e = expr.trim();
  if (!LITERAL.test(e)) return null;
  return [...e.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)]
    .map((m) => (m[1] as string).replace(/\\(.)/g, (_, c: string) => (/[nrt]/.test(c) ? " " : c)))
    .join("");
}

/** The arguments of a call, split at the commas outside parentheses and strings. */
export function splitArguments(code: string): string[] {
  const { bare } = blank(code);
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < bare.length; i++) {
    const c = bare[i] as string;
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      out.push(code.slice(from, i).trim());
      from = i + 1;
    }
  }
  const last = code.slice(from).trim();
  if (last !== "" || out.length > 0) out.push(last);
  return out;
}

function mapEntry(macro: string, args: string[], line: number): MapEntry {
  const handler = (args[args.length - 1] ?? "").replace(/^\s*(?:\([^)]*\)\s*)?&?\s*/, "").replace(/\s+/g, "");
  const e = (event: string, id: string, range = false): MapEntry => ({ macro, event, id, range, handler, line });
  const wm = /^ON_(WM_\w+)$/.exec(macro);
  if (wm) return { ...e(wm[1] as string, ""), handler: "" };
  const [a = "", b = "", c = ""] = args;
  const range = macro.includes("_RANGE");
  if (/^ON_(?:NOTIFY|CONTROL)_REFLECT/.test(macro)) return e(a, "");
  if (/^ON_(?:NOTIFY|CONTROL)(?:_|$)/.test(macro)) return e(a, range ? `${b}-${c}` : b, range);
  if (/^ON_(?:REGISTERED_)?(?:THREAD_)?MESSAGE$/.test(macro)) return e(a, "");
  if (macro.startsWith("ON_COMMAND")) return e("COMMAND", range ? `${a}-${b}` : a, range);
  if (macro.startsWith("ON_UPDATE_COMMAND_UI")) return e("UPDATE_COMMAND_UI", range ? `${a}-${b}` : a, range);
  return e(macro.slice(3), args.length > 1 ? a : "", false);
}

const CLASS =
  /\b(?:class|struct)\s+(?:(?:__declspec\s*\([^)]*\)|[A-Za-z_]\w*)\s+)*?([A-Za-z_]\w*)\s*(?:final\s*)?(?::(?!:)\s*([^{};()]+))?\{/g;

function classMembers(body: string): Map<string, string> {
  const members = new Map<string, string>();
  for (const m of body.matchAll(
    /(?:^|[;:{}])\s*(?:(?:static|const|mutable)\s+)*([A-Za-z_][\w:]*)(\s*<[^;<>]*>)?((?:\s+|\s*[*&]+\s*)[A-Za-z_][^;(){}<>]*)(?=;)/g,
  )) {
    const inner = /<\s*([A-Za-z_]\w*)/.exec(m[2] ?? "");
    const type = inner && /(?:_ptr|Ptr)$/.test(m[1] as string) ? (inner[1] as string) : (m[1] as string);
    for (const d of (m[3] as string).split(",")) {
      const name = /^[\s*&]*([A-Za-z_]\w*)/.exec(d)?.[1];
      if (name) members.set(name, type.slice(type.lastIndexOf(":") + 1));
    }
  }
  return members;
}

export function readCpp(path: string, text: string): CppFile {
  const { code, bare } = blank(text);
  const flat = balanced(bare);
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  const lineAt = (offset: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const file: CppFile = {
    path,
    code,
    bare,
    lineAt,
    includes: new Set(
      [...code.matchAll(/^[ \t]*#[ \t]*include[ \t]*[<"]([^>"\n]+)[>"]/gm)].map((m) =>
        (m[1] as string).replace(/^.*[\\/]/, "").toLowerCase(),
      ),
    ),
    classes: [],
    methods: [],
    maps: [],
    constants: [],
    numbers: [],
    globals: [],
  };

  const method = (owner: string, name: string, at: number, open: number): void => {
    const close = closing(flat, open, "()");
    if (close < 0) return;
    let i = close + 1;
    const tail = /^(?:\s|\bconst\b|\bnoexcept\b|\boverride\b|\bfinal\b|\bthrow\s*\([^)]*\))*/.exec(
      flat.slice(i, i + 400),
    );
    i += tail?.[0].length ?? 0;
    const initialisers: string[] = [];
    if (flat[i] === ":" && flat[i + 1] !== ":") {
      const from = i + 1;
      let depth = 0;
      for (i = from; i < flat.length; i++) {
        const c = flat[i];
        if (c === "(") depth++;
        else if (c === ")") depth--;
        else if (depth === 0 && (c === "{" || c === ";")) break;
      }
      for (const m of code.slice(from, i).matchAll(/[A-Za-z_]\w*\s*\(\s*([A-Za-z_][\w:]*)\s*[,)]/g))
        initialisers.push(m[1] as string);
    }
    if (flat[i] !== "{") return;
    const end = closing(flat, i, "{}");
    file.methods.push({
      owner,
      name,
      file: path,
      line: lineAt(at),
      params: code.slice(open + 1, close),
      start: i + 1,
      end: end < 0 ? text.length : end,
      initialisers,
    });
  };

  if (bare.includes("class") || bare.includes("struct")) {
    for (const m of flat.matchAll(CLASS)) {
      const before = flat.slice(Math.max(0, m.index - 8), m.index);
      if (/enum\s*$/.test(before)) continue;
      const open = m.index + m[0].length - 1;
      const end = closing(flat, open, "{}");
      if (end < 0) continue;
      const name = m[1] as string;
      const body = flat.slice(open + 1, end);
      const base = /^\s*(?:(?:public|protected|private|virtual)\s+)*([\w:]+)/.exec(m[2] ?? "")?.[1];
      file.classes.push({
        name,
        file: path,
        line: lineAt(m.index),
        base: base ? base.slice(base.lastIndexOf(":") + 1) : null,
        idd: /(?:\{|\bUINT|\bint)\s*IDD\s*=\s*([A-Za-z_]\w*|\d+)/.exec(body)?.[1] ?? null,
        members: classMembers(body),
      });
      for (const f of body.matchAll(/(?<![\w:.>~])([A-Za-z_]\w*)\s*\(/g)) {
        if (/^(?:if|for|while|switch|return|sizeof|catch)$/.test(f[1] as string)) continue;
        method(name, f[1] as string, open + 1 + f.index, open + f.index + f[0].length);
      }
    }
  }
  for (const m of flat.matchAll(/\b([A-Za-z_]\w*)\s*::\s*(~?[A-Za-z_]\w*)\s*\(/g))
    method(m[1] as string, m[2] as string, m.index, m.index + m[0].length - 1);

  for (const m of bare.matchAll(/\bBEGIN_(?:TEMPLATE_)?MESSAGE_MAP\s*\(([^)]*)\)([\s\S]*?)\bEND_MESSAGE_MAP\b/g)) {
    const args = (m[1] as string).split(",").map((s) => s.trim());
    const from = m.index + m[0].indexOf(")") + 1;
    const body = m[2] as string;
    const entries: MapEntry[] = [];
    for (const e of body.matchAll(/\b(ON_[A-Z][A-Z0-9_]*)\s*\(/g)) {
      const open = from + e.index + e[0].length - 1;
      const close = closing(bare, open, "()");
      if (close < 0) continue;
      entries.push(mapEntry(e[1] as string, splitArguments(code.slice(open + 1, close)), lineAt(from + e.index)));
    }
    file.maps.push({ owner: args[0] ?? "", base: args[args.length - 1] ?? "", file: path, entries });
  }

  for (const m of code.matchAll(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)[ \t]+(0[xX][0-9A-Fa-f]+|\d+)[ \t\r]*$/gm))
    file.numbers.push({ name: m[1] as string, value: Number(m[2]) });
  for (const m of bare.matchAll(/^[ \t]*extern\s+(?:\w+\s+)*?([A-Za-z_]\w*)(?:\s+|\s*\*\s*)([A-Za-z_]\w*)\s*;/gm))
    file.globals.push({ name: m[2] as string, type: m[1] as string });
  for (const m of code.matchAll(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)[ \t]+([^\n]*"[^\n]*)$/gm)) {
    const value = literalOf(m[2] as string);
    if (value !== null) file.constants.push({ name: m[1] as string, value });
  }
  for (const m of code.matchAll(
    /\bconst(?:expr)?\s+(?:static\s+)?(?:const\s+)?(?:char|wchar_t|TCHAR|CString|std::string|string|auto|LPCTSTR|LPCSTR)\s*\*?\s*(?:const\s+)?([A-Za-z_]\w*)\s*(?:\[\s*\])?\s*(?:=\s*|\()\s*((?:_T\s*\(\s*)?L?"(?:[^"\\\n]|\\.)*"\s*\)?)/g,
  )) {
    const value = literalOf((m[2] as string).replace(/^(L?".*")\s*\)$/s, "$1"));
    if (value !== null) file.constants.push({ name: m[1] as string, value });
  }
  return file;
}

const KEYWORD = /^(?:return|new|delete|else|case|goto|throw|typedef|using|const|static|if|while|do|sizeof|typename)$/;

/**
 * The classes the variable of a call may hold at `at`, an offset in the file: what was assigned with new since its
 * declaration or its previous use of the same kind, else its declared type. Empty when nothing says it here (a member,
 * a global): the caller looks further.
 */
export function localTypes(f: CppFile, m: CppMethod, name: string, at: number, previous: number): string[] {
  const body = f.bare.slice(m.start, at);
  let declared: { type: string; at: number } | null = null;
  const declaration = new RegExp(
    `(?<![\\w.>])([A-Za-z_][\\w:]*)(\\s*<[^;<>]*>)?(?:\\s+|\\s*[*&]+\\s*)(?:[*&]?\\s*\\w+\\s*(?:\\([^()]*\\)|=[^,;()]*)?\\s*,\\s*)*[*&]?\\s*\\b${name}\\s*(?=[;,=(\\[{])`,
    "g",
  );
  for (const d of body.matchAll(declaration)) {
    if (KEYWORD.test(d[1] as string)) continue;
    const inner = /<\s*([A-Za-z_]\w*)/.exec(d[2] ?? "")?.[1];
    const type = inner ?? (d[1] as string);
    declared = { type: type.slice(type.lastIndexOf(":") + 1), at: d.index };
  }
  const news = [...body.matchAll(new RegExp(`\\b${name}\\s*(?:=|\\()\\s*new\\s*\\(?\\s*([A-Za-z_]\\w*)`, "g"))].filter(
    (n) => n.index >= (declared?.at ?? 0),
  );
  const since = news.filter((n) => m.start + n.index >= previous);
  const kept = since.length > 0 ? since : news.slice(-1);
  if (kept.length > 0) return [...new Set(kept.map((n) => n[1] as string))];
  if (declared) return declared.type === "auto" ? [] : [declared.type];
  const p = new RegExp(`([A-Za-z_]\\w*)\\s*(?:[*&]+\\s*|\\s)${name}\\s*(?=,|$|=)`).exec(m.params);
  return p && !KEYWORD.test(p[1] as string) ? [p[1] as string] : [];
}

export interface CaseBlock {
  ids: string[];
  /** Offsets in the file. */
  start: number;
  end: number;
  line: number;
  /**
   * Ranges "first-last" of the lines of the switch that run for other commands only. The lines outside the switch, and
   * the blocks a case falls through to, run for this one too.
   */
  others: string[];
}

/** The last statement of a block leaves the switch; one under a condition may not. */
function leaves(text: string): boolean {
  let t = text.trim();
  if (t.startsWith("{") && t.endsWith("}")) t = t.slice(1, -1).trim();
  return /(?:^|[;{}])\s*(?:break|continue|return\b[^;{}]*|throw\b[^;{}]*|goto\s+\w+)\s*;$/.test(t);
}

function otherLines(f: CppFile, blocks: readonly CaseBlock[], open: number, end: number): void {
  const [first, last] = [f.lineAt(open), f.lineAt(end)];
  blocks.forEach((b, i) => {
    let to = i;
    while (to < blocks.length - 1) {
      const x = blocks[to] as CaseBlock;
      if (leaves(f.bare.slice(x.start, x.end))) break;
      to++;
    }
    const next = blocks[to + 1];
    const until = next ? Math.max(b.line, next.line - 1) : last;
    if (b.line > first) b.others.push(`${first}-${b.line - 1}`);
    if (until < last) b.others.push(`${until + 1}-${last}`);
  });
}

/** The cases of the switch statements of a method; labels that share one block are together. Nested switches apart. */
export function caseBlocks(f: CppFile, m: CppMethod): CaseBlock[] {
  const out: CaseBlock[] = [];
  const text = f.bare;
  for (const s of text.slice(m.start, m.end).matchAll(/\bswitch\s*\(/g)) {
    const close = closing(text, m.start + s.index + s[0].length - 1, "()");
    const open = close < 0 ? -1 : text.indexOf("{", close);
    if (open < 0 || open > m.end || text.slice(close + 1, open).trim() !== "") continue;
    const end = closing(text, open, "{}");
    if (end < 0) continue;
    let depth = 0;
    let current: CaseBlock | null = null;
    const from = out.length;
    for (let i = open; i < end; i++) {
      const c = text[i] as string;
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (depth === 1 && (c === "c" || c === "d") && !/\w/.test(text[i - 1] as string)) {
        const label = /^(?:case\s+([\w:]+)\s*|default\s*):(?!:)/.exec(text.slice(i, i + 200));
        if (!label) continue;
        const after = i + label[0].length;
        if (current && text.slice(current.start, i).trim() === "") current.start = after;
        else {
          if (current) current.end = i;
          current = { ids: [], start: after, end, line: f.lineAt(i), others: [] };
          out.push(current);
        }
        if (label[1]) current.ids.push(label[1]);
        i = after - 1;
      }
    }
    otherLines(f, out.slice(from), open, end);
  }
  return out;
}
