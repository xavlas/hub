// What a shell script runs: a small reading of sh, ksh and bash that follows variables, branches, functions, sourced
// files and command substitutions, far enough to name the programs and the scripts it starts. Every branch is taken:
// the result is what a script may run, not what one execution runs. Nothing is executed.

type Part = { lit: string } | { name: string; op?: string } | { cmd: string; line: number };
interface Word {
  t: "word";
  parts: Part[];
  quoted: boolean;
  line: number;
}
interface Op {
  t: "op";
  v: string;
  line: number;
}
type Token = Word | Op;

/** A value no reading gives (an environment variable, the output of a command): kept in the text between two marks. */
const OPEN = "\u0001";
const CLOSE = "\u0002";
const unknown = (name: string) => `${OPEN}${name}${CLOSE}`;
const hasUnknown = (s: string) => s.includes(OPEN);
/** A value as it would be written in the script. */
export const written = (s: string) => s.replaceAll(OPEN, "${").replaceAll(CLOSE, "}");

const MAX_VALUES = 16;
const MAX_DEPTH = 12;

/** Offset after the ")" that closes "$(" opened before i, quotes and backslashes skipped. */
function closeParen(s: string, i: number): number {
  let depth = 1;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (c === "\\") k++;
    else if (c === "'") k = Math.max(k, s.indexOf("'", k + 1));
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return k;
  }
  return s.length;
}

/** Offset of the "}" that closes a "${" opened before i; braces nest (${a#"${a%%x*}"}). */
function closeBrace(s: string, i: number): number {
  let depth = 1;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "\\") k++;
    else if (s.startsWith("${", k)) {
      depth++;
      k++;
    } else if (s[k] === "}" && --depth === 0) return k;
  }
  return s.length;
}

export function lexShell(source: string, firstLine = 1): Token[] {
  const s = source.replace(/\r\n?/g, "\n");
  const out: Token[] = [];
  const heredocs: string[] = [];
  let line = firstLine;
  let word: Word | null = null;
  let redirected = false;
  let i = 0;
  const part = (p: Part) => {
    word ??= { t: "word", parts: [], quoted: false, line };
    const last = word.parts.at(-1);
    if ("lit" in p && last && "lit" in last) last.lit += p.lit;
    else word.parts.push(p);
  };
  const end = () => {
    // The word after ">" or "<" is a file, not an argument.
    if (word && !redirected) out.push(word);
    if (word) redirected = false;
    word = null;
  };
  const op = (v: string) => {
    end();
    redirected = false;
    out.push({ t: "op", v, line });
  };
  /** "$..." or a backtick at i: adds the part, returns the offset after it. */
  const dollar = (k: number): number => {
    if (s[k] === "`") {
      let e = k + 1;
      while (e < s.length && s[e] !== "`") e += s[e] === "\\" ? 2 : 1;
      const cmd = s.slice(k + 1, e).replace(/\\([`$\\])/g, "$1");
      part({ cmd, line });
      line += cmd.split("\n").length - 1;
      return e + 1;
    }
    if (s.startsWith("$((", k)) {
      const e = closeParen(s, k + 2);
      part({ name: "(())" });
      return e + 1;
    }
    if (s[k + 1] === "(") {
      const e = closeParen(s, k + 2);
      const cmd = s.slice(k + 2, e);
      part({ cmd, line });
      line += cmd.split("\n").length - 1;
      return e + 1;
    }
    if (s.startsWith("${", k)) {
      const e = closeBrace(s, k + 2);
      const m = /^([A-Za-z_]\w*|\d+|[@*#?$!-])([\s\S]*)$/.exec(s.slice(k + 2, e));
      part(m ? { name: m[1] as string, ...(m[2] ? { op: m[2] } : {}) } : { name: "?" });
      line += s.slice(k, e).split("\n").length - 1;
      return e + 1;
    }
    const plain = /^\$([A-Za-z_]\w*|\d|[@*#?$!-])/.exec(s.slice(k, k + 120));
    if (plain) {
      part({ name: plain[1] as string });
      return k + plain[0].length;
    }
    part({ lit: "$" });
    return k + 1;
  };
  while (i < s.length) {
    const c = s[i] as string;
    if (c === "\\") {
      if (s[i + 1] === "\n") line++;
      else part({ lit: s[i + 1] ?? "" });
      i += 2;
    } else if (c === "'") {
      let e = s.indexOf("'", i + 1);
      if (e < 0) e = s.length;
      const lit = s.slice(i + 1, e);
      part({ lit });
      if (word) (word as Word).quoted = true;
      line += lit.split("\n").length - 1;
      i = e + 1;
    } else if (c === '"') {
      part({ lit: "" });
      if (word) (word as Word).quoted = true;
      i++;
      while (i < s.length && s[i] !== '"') {
        const d = s[i] as string;
        if (d === "\\") {
          part({ lit: s[i + 1] === "\n" ? "" : (s[i + 1] ?? "") });
          if (s[i + 1] === "\n") line++;
          i += 2;
        } else if (d === "$" || d === "`") i = dollar(i);
        else {
          if (d === "\n") line++;
          part({ lit: d });
          i++;
        }
      }
      i++;
    } else if (c === "$" || c === "`") i = dollar(i);
    else if (c === "#" && word === null) {
      while (i < s.length && s[i] !== "\n") i++;
    } else if (c === "\n") {
      op("\n");
      line++;
      i++;
      for (const delimiter of heredocs.splice(0)) {
        while (i < s.length) {
          let e = s.indexOf("\n", i);
          if (e < 0) e = s.length;
          const text = s.slice(i, e);
          const closed = new RegExp(`^\\s*${delimiter}(?!\\w)`).exec(text);
          // What follows the delimiter on its line (a quote, a parenthesis) still belongs to the command.
          i = closed ? i + closed[0].length : Math.min(e + 1, s.length);
          if (closed) break;
          line++;
        }
      }
    } else if (c === " " || c === "\t") {
      end();
      i++;
    } else if (c === "<" || c === ">") {
      const here = /^<<-?\s*(["'\\]?)(\w+)["']?/.exec(s.slice(i, i + 80));
      if (here && !s.startsWith("<<<", i)) {
        end();
        heredocs.push(here[2] as string);
        i += here[0].length;
        continue;
      }
      // "2>": the digit is the descriptor, not an argument.
      if (word && (word as Word).parts.every((p) => "lit" in p && /^\d$/.test(p.lit))) word = null;
      end();
      redirected = true;
      i++;
      while (s[i] === ">" || s[i] === "<" || s[i] === "&" || s[i] === "|") i++;
    } else if (";&|()".includes(c)) {
      const two = s.slice(i, i + 2);
      if (c === "(" && word && (word as Word).parts.length === 1 && /^\w+=$/.test(literal(word as Word) ?? "")) {
        const e = closeParen(s, i + 1);
        line += s.slice(i, e).split("\n").length - 1;
        part({ name: "()" });
        i = e + 1;
        continue;
      }
      const v = [";;", "&&", "||"].includes(two) ? two : c;
      op(v);
      i += v.length;
    } else {
      let e = i + 1;
      while (e < s.length && !" \t\n\\'\"$`<>;&|()".includes(s[e] as string)) e++;
      part({ lit: s.slice(i, e) });
      i = e;
    }
  }
  end();
  return out;
}

function literal(w: Token | undefined): string | null {
  if (w === undefined || w.t !== "word" || w.quoted || w.parts.length !== 1) return null;
  const p = w.parts[0] as Part;
  return "lit" in p ? p.lit : null;
}

export interface Step {
  path: string;
  line: number;
}

/** Something a script starts, with the chain of script lines that leads to it. */
export type Launch =
  | { kind: "program"; name: string; via: Step[]; guess: boolean }
  | { kind: "script"; name: string; path: string; via: Step[]; guess: boolean }
  | { kind: "missing_script"; name: string; via: Step[]; guess: boolean }
  | { kind: "unread"; name: string; via: Step[]; guess: boolean };

export interface ShellWorld {
  /** Paths of the scripts with this file name. */
  scripts(name: string): readonly string[];
  read(path: string): string;
  /** Is it the name (without extension) of a program of the repository? */
  isProgram(name: string): boolean;
  binVariable: string;
}

type Env = Map<string, string[]>;

interface Frame {
  /** The file read, and the script it runs in ($0), which differ in a sourced file. */
  path: string;
  zero: string;
  env: Env;
  exported: Set<string>;
  args: string[][] | null;
  functions: Map<string, { tokens: Token[]; path: string }>;
  via: Step[];
  guess: boolean;
}

const WRAPPERS = new Set(["nohup", "exec", "time", "command", "sudo", "nice", "env", "eval", "!", "setsid"]);
const SHELLS = new Set(["sh", "ksh", "bash", "/bin/sh", "/bin/ksh", "/bin/bash", "/usr/bin/ksh", "/usr/bin/bash"]);
const ASSIGNS = new Set(["export", "typeset", "local", "declare", "readonly"]);

const union = (a: Env, b: Env): Env => {
  const out: Env = new Map(a);
  for (const [k, v] of b) out.set(k, [...new Set([...(out.get(k) ?? []), ...v])].slice(0, MAX_VALUES));
  return out;
};

export class ShellReader {
  private readonly world: ShellWorld;
  private readonly lexed = new Map<string, Token[]>();
  private launches: Launch[] = [];
  private done = new Set<string>();

  constructor(world: ShellWorld) {
    this.world = world;
  }

  /** Everything a command line may start, directly or through the scripts it calls. */
  command(text: string, at: Step): Launch[] {
    this.launches = [];
    this.done = new Set();
    const frame = this.frame(at.path, null);
    this.list(lexShell(text, at.line), 0, new Set(), frame);
    return this.launches;
  }

  /** Everything a script may start; the first step of each chain is its own line. */
  script(path: string): Launch[] {
    this.launches = [];
    this.done = new Set();
    this.list(this.tokens(path), 0, new Set(), this.frame(path, null));
    return this.launches;
  }

  private frame(path: string, args: string[][] | null): Frame {
    return { path, zero: path, env: new Map(), exported: new Set(), args, functions: new Map(), via: [], guess: false };
  }

  private tokens(path: string): Token[] {
    let t = this.lexed.get(path);
    if (t === undefined) {
      t = lexShell(this.world.read(path));
      this.lexed.set(path, t);
    }
    return t;
  }

  // ---- values --------------------------------------------------------------------------------------------------

  private expand(w: Word, f: Frame): string[] {
    let out = [""];
    for (const p of w.parts) {
      const values = "lit" in p ? [p.lit] : "cmd" in p ? this.output(p.cmd, p.line, f) : this.variable(p.name, p.op, f);
      out = out.flatMap((a) => values.map((b) => a + b)).slice(0, MAX_VALUES);
    }
    return [...new Set(out)];
  }

  private variable(name: string, op: string | undefined, f: Frame): string[] {
    const base =
      name === "0"
        ? [f.zero]
        : /^\d+$/.test(name)
          ? (f.args?.[Number(name) - 1] ?? [unknown(name)])
          : (f.env.get(name) ?? [unknown(name)]);
    if (op === undefined) return base;
    const m = /^(:-|:=|-|%%|%|##|#)([\s\S]*)$/.exec(op);
    if (!m) return [unknown(name)];
    const [, kind, arg] = m as unknown as [string, string, string];
    if (kind.endsWith("-") || kind === ":=") {
      const known = base.filter((v) => !hasUnknown(v) && v !== "");
      return known.length > 0 ? known : /^[\w./]+$/.test(arg) ? [arg] : [unknown(name)];
    }
    return base.map((v) => {
      if (hasUnknown(v)) return unknown(name);
      if (kind === "##" && arg === "*/") return v.slice(v.lastIndexOf("/") + 1);
      if (kind[0] === "%" && /^\.(\*|\w+)$/.test(arg)) {
        const dot =
          arg === ".*"
            ? kind === "%%"
              ? v.indexOf(".")
              : v.lastIndexOf(".")
            : v.endsWith(arg)
              ? v.length - arg.length
              : -1;
        return dot < 0 ? v : v.slice(0, dot);
      }
      return unknown(name);
    });
  }

  /** The output of a substitution, for the few forms that build a program name: basename, echo, cut on a dot. */
  private output(cmd: string, line: number, f: Frame): string[] {
    const tokens = lexShell(cmd, line);
    const commands: Word[][] = [[]];
    for (const t of tokens) {
      if (t.t === "word") commands.at(-1)?.push(t);
      else if (t.v === "|") commands.push([]);
      else if (t.v !== "\n") return [unknown("(...)")];
    }
    let values: string[] | null = null;
    for (const words of commands) {
      const head = literal(words[0]);
      const rest = words.slice(1);
      if (values === null && head === "echo" && rest.length === 1) values = this.expand(rest[0] as Word, f);
      else if (values === null && head === "basename" && rest.length >= 1) {
        const suffix = rest[1] ? (this.expand(rest[1], f)[0] ?? "") : "";
        values = this.expand(rest[0] as Word, f).map((v) => {
          const b = v.slice(v.lastIndexOf("/") + 1);
          return suffix && b.endsWith(suffix) ? b.slice(0, -suffix.length) : b;
        });
      } else if (values !== null && head === "cut") {
        const options = rest.map((w) => this.expand(w, f)[0]).join("");
        if (options !== "-d.-f1") return [unknown("(...)")];
        values = values.map((v) => v.split(".")[0] as string);
      } else return [unknown("(...)")];
    }
    return values ?? [unknown("(...)")];
  }

  // ---- commands ------------------------------------------------------------------------------------------------

  /** Reads commands until a reserved word of `stop` in command position (or an operator of it); returns its index. */
  private list(t: readonly Token[], from: number, stop: ReadonlySet<string>, f: Frame): number {
    let i = from;
    while (i < t.length) {
      const k = t[i] as Token;
      if (k.t === "op") {
        if (stop.has(k.v)) return i;
        i = k.v === "(" ? this.list(t, i + 1, new Set([")"]), f) + 1 : i + 1;
        continue;
      }
      const w = literal(k);
      if (w !== null && stop.has(w)) return i;
      i = this.one(t, i, w, f);
    }
    return i;
  }

  private one(t: readonly Token[], i: number, w: string | null, f: Frame): number {
    if (w === "if") return this.conditional(t, i, f);
    if (w === "while" || w === "until") return this.loop(t, i + 1, f);
    if (w === "for" || w === "select") {
      const name = literal(t[i + 1]);
      let k = i + 2;
      const values: string[] = [];
      if (literal(t[k]) === "in")
        for (k++; k < t.length && t[k]?.t === "word"; k++) values.push(...this.expand(t[k] as Word, f));
      if (name) f.env.set(name, values.length > 0 ? values.slice(0, MAX_VALUES) : [unknown(name)]);
      return this.loop(t, k, f);
    }
    if (w === "case") return this.cases(t, i, f);
    if (w === "{") return this.list(t, i + 1, new Set(["}"]), f) + 1;
    const next = t[i + 1];
    const after = t[i + 2];
    const called = w !== null && next?.t === "op" && next.v === "(" && after?.t === "op" && after.v === ")";
    if (w === "function" || called) {
      const name = w === "function" ? literal(next) : w;
      let k = w === "function" ? i + 2 : i + 3;
      while (k < t.length && literal(t[k]) !== "{") k++;
      let depth = 0;
      let e = k;
      for (; e < t.length; e++) {
        const x = literal(t[e]);
        if (x === "{") depth++;
        else if (x === "}" && --depth === 0) break;
      }
      if (name) f.functions.set(name, { tokens: t.slice(k + 1, e), path: f.path });
      return e + 1;
    }
    // A reserved word without its opening: skipped, so that the reading goes on.
    if (w !== null && ["then", "else", "elif", "fi", "do", "done", "esac", "}"].includes(w)) return i + 1;
    let e = i;
    while (e < t.length && t[e]?.t === "word") e++;
    this.simple(t.slice(i, e) as Word[], f);
    return e;
  }

  private conditional(t: readonly Token[], from: number, f: Frame): number {
    let i = from;
    let merged: Env | null = null;
    for (;;) {
      i = this.list(t, i + 1, new Set(["then"]), f);
      const before: Env = new Map(f.env);
      i = this.list(t, i + 1, new Set(["elif", "else", "fi"]), f);
      merged = merged ? union(merged, f.env) : f.env;
      f.env = before;
      const w = literal(t[i]);
      if (w === "elif") continue;
      if (w === "else") {
        i = this.list(t, i + 1, new Set(["fi"]), f);
      }
      f.env = union(merged, f.env);
      return i + 1;
    }
  }

  private loop(t: readonly Token[], from: number, f: Frame): number {
    const start = this.list(t, from, new Set(["do"]), f);
    const before: Env = new Map(f.env);
    const end = this.list(t, start + 1, new Set(["done"]), f);
    f.env = union(before, f.env);
    return end + 1;
  }

  private cases(t: readonly Token[], from: number, f: Frame): number {
    let i = from;
    while (i < t.length && literal(t[i]) !== "in") i++;
    i++;
    const before: Env = new Map(f.env);
    let merged: Env = before;
    while (i < t.length) {
      while (i < t.length && t[i]?.t === "op" && (t[i] as Op).v !== "(") i++;
      if (literal(t[i]) === "esac") break;
      while (i < t.length && !(t[i]?.t === "op" && (t[i] as Op).v === ")")) i++;
      f.env = new Map(before);
      i = this.list(t, i + 1, new Set([";;", "esac"]), f);
      merged = union(merged, f.env);
    }
    f.env = merged;
    return i + 1;
  }

  private assign(w: Word, f: Frame, exported: boolean): boolean {
    const first = w.parts[0];
    if (first === undefined || !("lit" in first)) return false;
    const m = /^([A-Za-z_]\w*)=/.exec(first.lit);
    if (!m) return false;
    const name = m[1] as string;
    const rest: Word = { ...w, parts: [{ lit: first.lit.slice(m[0].length) }, ...w.parts.slice(1)] };
    f.env.set(name, this.expand(rest, f));
    if (exported) f.exported.add(name);
    return true;
  }

  private simple(words: readonly Word[], f: Frame): void {
    // The commands inside the substitutions run first, wherever they stand.
    for (const w of words)
      for (const p of w.parts)
        if ("cmd" in p) this.list(lexShell(p.cmd, p.line), 0, new Set(), { ...f, env: new Map(f.env) });
    let i = 0;
    while (i < words.length && this.assign(words[i] as Word, f, false)) i++;
    let sourced = false;
    for (; i < words.length; i++) {
      const w = literal(words[i]);
      if (w !== null && ASSIGNS.has(w)) {
        for (const x of words.slice(i + 1))
          if (!this.assign(x, f, w === "export") && w === "export") f.exported.add(literal(x) ?? "");
        return;
      }
      if (w === "." || w === "source") sourced = true;
      else if (w === null || !(WRAPPERS.has(w) || SHELLS.has(w))) break;
      while (i + 1 < words.length && /^-/.test(literal(words[i + 1]) ?? "")) i++;
    }
    const head = words[i];
    if (head === undefined) return;
    const args = words.slice(i + 1).map((w) => this.expand(w, f));
    for (const value of this.expand(head, f)) this.start(value, args, sourced, head.line, f);
  }

  private start(value: string, args: string[][], sourced: boolean, line: number, f: Frame): void {
    const via = [...f.via, { path: f.path, line }];
    const base = value.slice(value.lastIndexOf("/") + 1);
    const fn = f.functions.get(value);
    if (fn) {
      if (via.length > MAX_DEPTH) return;
      // The body shares the variables of its caller.
      const inner: Frame = { ...f, args, path: fn.path, via };
      this.list(fn.tokens, 0, new Set(), inner);
      f.env = inner.env;
      return;
    }
    const underBin = value.startsWith(`${unknown(this.world.binVariable)}/`);
    const program = /\.exe$/i.test(base);
    const script = sourced || /\.(sh|ksh|bash)$/i.test(base);
    if (hasUnknown(base)) {
      if ((program || script || underBin) && !sourced)
        this.launches.push({ kind: "unread", name: written(base), via, guess: f.guess });
      return;
    }
    const name = base.replace(/\.exe$/i, "");
    if (!script) {
      if (program || underBin || this.world.isProgram(name))
        this.launches.push({ kind: "program", name, via, guess: f.guess });
      return;
    }
    const paths = this.world.scripts(base);
    if (paths.length === 0) {
      // A profile sourced from the machine sets the environment: it is no start.
      if (!sourced) this.launches.push({ kind: "missing_script", name: base, via, guess: f.guess });
      return;
    }
    for (const path of paths) {
      const guess = f.guess || paths.length > 1;
      if (sourced) {
        if (via.length > MAX_DEPTH || f.via.some((s) => s.path === path) || path === f.path) continue;
        const inner: Frame = { ...f, path, via, guess, ...(args.length > 0 ? { args } : {}) };
        this.list(this.tokens(path), 0, new Set(), inner);
        f.env = inner.env;
        continue;
      }
      this.launches.push({ kind: "script", name: base, path, via, guess });
      const env: Env = new Map([...f.env].filter(([k]) => f.exported.has(k)));
      const key = JSON.stringify([via[0], path, args, [...env]]);
      if (via.length > MAX_DEPTH || via.some((s) => s.path === path) || this.done.has(key)) continue;
      this.done.add(key);
      const inner: Frame = { ...this.frame(path, args), env, exported: new Set(f.exported), via, guess };
      this.list(this.tokens(path), 0, new Set(), inner);
    }
  }
}
