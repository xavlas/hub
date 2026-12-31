// A job queue kept in database tables: the code sets a job identifier on a request object and saves it in a queue
// table; a launcher joins the queue with a job table (identifier, label, command) and runs the command, a program or a
// shell script that runs programs. Reads the three sides from the sources: the INSERT statements of the job table, the
// scripts, and the code that names an identifier. The names are the application's (job-profile.ts).
import { CppCode, type CppFunction, type CppValue, isCpp, splitCppArgs } from "./cpp.ts";
import { closing } from "./java.ts";
import type { JobQueueProfile, RequestSetter } from "./job-profile.ts";
import { type Launch, ShellReader, type Step } from "./shell.ts";

export interface JobRow {
  id: string;
  label: string;
  /** Null when the table gives none: an identifier used for something else, a right for instance. */
  command: string | null;
  path: string;
  line: number;
}

export interface EntryPoint {
  path: string;
  line: number;
  name: string;
}

/** What a start ends in: the entry function of a program, or what is missing and why. */
export type Ending =
  | { program: string; entry: EntryPoint; via: Step[]; guess: boolean }
  | { missing: string; why: "script" | "program" | "entry" | "computed" | "no_program"; via: Step[] };

export interface Job {
  id: string;
  label: string;
  commands: string[];
  path: string;
  line: number;
  rows: Step[];
  endings: Ending[];
  requested: boolean;
}

export interface JobRequest {
  id: string;
  path: string;
  line: number;
  label: string;
  setter: string;
  guess: boolean;
}

export interface UnreadRequest {
  expr: string;
  hint: string;
  path: string;
  line: number;
  label: string;
  setter: string;
}

export interface StartupCommand {
  name: string;
  command: string;
  path: string;
  line: number;
  endings: Ending[];
}

export interface JobQueueResult {
  jobs: Job[];
  startup: StartupCommand[];
  requests: JobRequest[];
  unread: UnreadRequest[];
  /** Files the profile names and the repository does not hold. */
  missingFiles: string[];
  /** Programs with an entry point that neither a job nor the start-up scripts reach. */
  neverStarted: string[];
  counts: Record<string, number>;
}

const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const stem = (p: string) => baseName(p).replace(/\.[^.]*$/, "");
const under = (p: string, dir: string) => dir === "" || p.startsWith(`${dir}/`);
const quoteRe = (s: string) => s.replace(/\W/g, "\\$&");
const labelOf = (fn: CppFunction | null) => (fn ? `${fn.owner ? `${fn.owner}::` : ""}${fn.name}` : "(file)");

// ---- the job table ------------------------------------------------------------------------------------------------

/** SQL comments blanked, strings kept: the offsets and the lines do not move. */
function stripSql(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\/|^[ \t]*(?:rem|prompt)\b[^\n]*/gim, (m) =>
    m.startsWith("'") ? m : m.replace(/[^\n]/g, " "),
  );
}

/** The values between two parentheses: a string, null, or undefined for an expression the reader does not compute. */
function sqlValues(sql: string, open: number): { values: (string | null | undefined)[]; end: number } {
  const values: (string | null | undefined)[] = [];
  let depth = 0;
  let from = open + 1;
  let i = open;
  const push = (to: number) => {
    const v = sql.slice(from, to).trim();
    if (/^'(?:[^']|'')*'$/.test(v)) values.push(v.slice(1, -1).replaceAll("''", "'"));
    else if (/^null$/i.test(v)) values.push(null);
    else {
      const parts = v.split(/\|\|(?=(?:[^']*'[^']*')*[^']*$)/).map((x) => x.trim());
      values.push(
        parts.length > 1 && parts.every((x) => /^'(?:[^']|'')*'$/.test(x))
          ? parts.map((x) => x.slice(1, -1).replaceAll("''", "'")).join("")
          : undefined,
      );
    }
  };
  for (; i < sql.length; i++) {
    const c = sql[i];
    if (c === "'") {
      do i = sql.indexOf("'", i + 1);
      while (i >= 0 && sql[i + 1] === "'" && ++i);
      if (i < 0) return { values, end: sql.length };
    } else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) {
      push(i);
      return { values, end: i };
    } else if (c === "," && depth === 1) {
      push(i);
      from = i + 1;
    }
  }
  return { values, end: i };
}

export function readJobRows(
  path: string,
  source: string,
  p: JobQueueProfile,
): { rows: JobRow[]; unread: number; updates: number } {
  const sql = stripSql(source);
  const rows: JobRow[] = [];
  let unread = 0;
  const table = `(?:"?\\w+"?\\s*\\.\\s*)?"?${quoteRe(p.jobTable)}"?`;
  const insert = new RegExp(`\\binsert\\s+into\\s+${table}\\s*(\\([^()]*\\))?\\s*values\\s*\\(`, "gi");
  for (const m of sql.matchAll(insert)) {
    const columns = (m[1] ? m[1].slice(1, -1).split(",") : p.columnOrder).map((c) =>
      c.trim().replaceAll('"', "").toUpperCase(),
    );
    const { values } = sqlValues(sql, m.index + m[0].length - 1);
    const get = (column: string) => {
      const k = columns.indexOf(column.toUpperCase());
      return k < 0 ? null : values[k];
    };
    const id = get(p.idColumn);
    const command = get(p.commandColumn);
    if (typeof id !== "string" || id.trim() === "" || command === undefined) {
      unread++;
      continue;
    }
    const empty = command === null || command.trim() === "" || /^null$/i.test(command.trim());
    rows.push({
      id: id.trim(),
      label: (get(p.labelColumn) ?? "").trim(),
      command: empty ? null : command.trim(),
      path,
      line: sql.slice(0, m.index).split("\n").length,
    });
  }
  const updates = [...sql.matchAll(new RegExp(`\\b(?:update|merge\\s+into)\\s+${table}\\b`, "gi"))].length;
  return { rows, unread, updates };
}

// ---- the programs -------------------------------------------------------------------------------------------------

interface Program {
  name: string;
  entries: EntryPoint[];
}

/** The programs of the repository: the CMake executables, else the files with an entry point, by their name. */
export class Programs {
  private readonly byName = new Map<string, Program>();
  private readonly byLower = new Map<string, Program[]>();

  constructor(files: readonly string[], read: (path: string) => string, code: CppCode, entryPoints: readonly string[]) {
    const entries = new Map<string, EntryPoint>();
    const names = new Set(entryPoints);
    const re = new RegExp(`\\b(?:${entryPoints.map(quoteRe).join("|")})\\s*\\(`);
    for (const path of code.paths) {
      if (!re.test(read(path))) continue;
      const f = code.file(path);
      const fn = f.functions.find((x) => names.has(x.name) && x.owner === "");
      if (fn) entries.set(path, { path, line: f.lineAt(fn.at), name: fn.name });
    }
    const claimed = new Set<string>();
    const targets: { name: string; dir: string; sources: string[] }[] = [];
    for (const path of files.filter((p) => baseName(p).toLowerCase() === "cmakelists.txt")) {
      const text = read(path).replace(/#[^\n]*/g, "");
      const variables = new Map(
        [...text.matchAll(/\bset\s*\(\s*(\w+)\s+"?([^")\s]+)"?\s*\)/gi)].map((m) => [m[1] as string, m[2] as string]),
      );
      const value = (s: string) => s.replace(/\$\{(\w+)\}/g, (whole, v: string) => variables.get(v) ?? whole);
      for (const m of text.matchAll(/\badd_executable\s*\(\s*"?([^\s")]+)"?([^)]*)\)/gi)) {
        const name = value(m[1] as string);
        if (name.includes("${")) continue;
        const dir = dirOf(path);
        const sources = value(m[2] as string)
          .split(/[\s"]+/)
          .filter((s) => isCpp(s))
          .map((s) => (dir ? `${dir}/${s}` : s).toLowerCase());
        targets.push({ name, dir, sources });
      }
    }
    const dirs = new Set(targets.map((t) => t.dir));
    for (const t of targets) {
      // The files of the target's folder, without those of a target declared deeper.
      let own = [...entries.values()].filter(
        (e) => under(e.path, t.dir) && ![...dirs].some((d) => d !== t.dir && under(d, t.dir) && under(e.path, d)),
      );
      for (const pick of [
        (e: EntryPoint) => t.sources.includes(e.path.toLowerCase()),
        (e: EntryPoint) => stem(e.path).toLowerCase() === t.name.toLowerCase(),
      ]) {
        const picked = own.filter(pick);
        if (picked.length > 0) own = picked;
      }
      for (const e of own) claimed.add(e.path);
      this.add({ name: t.name, entries: own });
    }
    for (const e of entries.values())
      if (!claimed.has(e.path) && !this.find(stem(e.path))) this.add({ name: stem(e.path), entries: [e] });
  }

  private add(p: Program): void {
    const known = this.byName.get(p.name);
    if (known) {
      for (const e of p.entries) if (!known.entries.some((x) => x.path === e.path)) known.entries.push(e);
      return;
    }
    this.byName.set(p.name, p);
    const lower = p.name.toLowerCase();
    this.byLower.set(lower, [...(this.byLower.get(lower) ?? []), p]);
  }

  /** By exact name, else without the case when one program only has it (scripts written for another file system). */
  find(name: string): Program | null {
    const exact = this.byName.get(name);
    if (exact) return exact;
    const loose = this.byLower.get(name.toLowerCase()) ?? [];
    return loose.length === 1 ? (loose[0] as Program) : null;
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  withEntry(): string[] {
    return [...this.byName.values()].filter((p) => p.entries.length > 0).map((p) => p.name);
  }
}

// ---- the whole mechanism ------------------------------------------------------------------------------------------

export function readJobQueue(
  p: JobQueueProfile,
  files: readonly string[],
  read: (path: string) => string,
): JobQueueResult {
  const counts: Record<string, number> = {};
  const bump = (k: string, n = 1) => {
    if (n > 0) counts[k] = (counts[k] ?? 0) + n;
  };
  const known = new Set(files);
  const missingFiles = [...p.jobScripts, ...p.startupScripts].filter((f) => !known.has(f));
  const code = new CppCode(files.filter(isCpp), read);
  const programs = new Programs(files, read, code, p.entryPoints);
  const scripts = new Map<string, string[]>();
  for (const f of files)
    if (/\.(sh|ksh|bash)$/i.test(f) && (p.shellDirs.length === 0 || p.shellDirs.some((d) => under(f, d))))
      scripts.set(baseName(f), [...(scripts.get(baseName(f)) ?? []), f]);
  const shell = new ShellReader({
    scripts: (name) => scripts.get(name) ?? [],
    read,
    isProgram: (name) => programs.has(name),
    binVariable: p.binVariable,
  });
  const reached = new Set<string>();

  const endingsOf = (launches: readonly Launch[]): Ending[] => {
    const out = new Map<string, Ending>();
    const put = (key: string, e: Ending) => {
      const before = out.get(key);
      if (before === undefined || ("guess" in before && "guess" in e && before.guess && !e.guess)) out.set(key, e);
    };
    const missing = (name: string, why: "script" | "program" | "entry" | "computed" | "no_program", via: Step[]) =>
      put(`${why}|${name}`, { missing: name, why, via });
    for (const l of launches) {
      if (l.kind === "missing_script") missing(l.name, "script", l.via);
      else if (l.kind === "unread") missing(`${baseName(l.via.at(-1)?.path ?? "")}: ${l.name}`, "computed", l.via);
      else if (l.kind === "program") {
        const program = programs.find(l.name);
        if (program === null) missing(l.name, "program", l.via);
        else if (program.entries.length === 0) missing(program.name, "entry", l.via);
        else {
          reached.add(program.name);
          for (const entry of program.entries)
            put(`${program.name}|${entry.path}`, {
              program: program.name,
              entry,
              via: l.via,
              guess: l.guess || program.entries.length > 1,
            });
        }
      }
    }
    if (out.size === 0)
      for (const l of launches) if (l.kind === "script" && l.via.length === 1) missing(l.name, "no_program", l.via);
    return [...out.values()];
  };

  // The requests: which code names which identifier.
  const requests: JobRequest[] = [];
  const unread: UnreadRequest[] = [];
  const setters = new Map<string, RequestSetter>(p.requests.map((r) => [r.setter, r]));
  const call = new RegExp(
    `(?:([A-Za-z_]\\w*)(?:\\s*\\[[^\\]]*\\])?\\s*(?:\\.|->)\\s*)?\\b(${[...setters.keys()].map(quoteRe).join("|")})\\s*\\(`,
    "g",
  );
  for (const path of code.holding([...setters.keys()])) {
    const f = code.file(path);
    for (const m of f.masked.matchAll(call)) {
      const fn = f.functions.find((x) => x.open < m.index && m.index < x.close);
      if (fn === undefined) continue;
      const setter = setters.get(m[2] as string) as RequestSetter;
      const receiver = m[1];
      const body = f.masked.slice(fn.at, fn.close);
      if (receiver !== undefined && receiver !== "this" && setter.classes.length > 0) {
        const types = [...body.matchAll(new RegExp(`\\b([A-Za-z_]\\w*)[\\s*&]+${receiver}\\s*[;(=,)\\[]`, "g"))]
          .map((x) => x[1] as string)
          .filter((x) => !/^(?:return|delete|new|auto|else|case|const|throw)$/.test(x));
        if (types.length > 0 && !types.some((x) => setter.classes.includes(x))) {
          bump("calls of a setter on another class");
          continue;
        }
      }
      bump("request sites");
      const open = m.index + m[0].length - 1;
      const close = closing(f.masked, open);
      const args = splitCppArgs(f.text.slice(open + 1, close), f.masked.slice(open + 1, close));
      const saved =
        p.saves.length === 0 ||
        new RegExp(
          `${receiver && receiver !== "this" ? `\\b${receiver}\\b(?:\\s*\\[[^\\]]*\\])?\\s*(?:\\.|->)\\s*` : "\\b"}(?:${p.saves.map(quoteRe).join("|")})\\s*\\(`,
        ).test(f.masked.slice(close, fn.close));
      if (!saved) bump("request sites with no save after them");
      const r = code.resolve(args[setter.argument] ?? "", f, m.index);
      const how = (v: CppValue | undefined) => (r.unread.length > 0 && v ? "partly read" : (v?.how ?? "not read"));
      bump(`request sites by ${how(r.values[0])}`);
      for (const v of r.values)
        requests.push({
          id: v.value,
          path: v.path,
          line: code.file(v.path).lineAt(v.at),
          label: labelOf(v.fn),
          setter: setter.setter,
          guess: v.guess || !saved,
        });
      for (const u of r.unread)
        unread.push({
          expr: `${setter.setter}(${u.expr})`,
          hint: u.hint,
          path: u.path,
          line: code.file(u.path).lineAt(u.at),
          label: labelOf(u.fn),
          setter: setter.setter,
        });
    }
  }
  bump("calls of a forwarding method on another class", code.otherCalls);
  const asked = new Set(requests.map((r) => r.id.trim()));
  bump("distinct identifiers requested", asked.size);

  // The jobs: one per identifier of the table.
  const byId = new Map<string, JobRow[]>();
  for (const path of p.jobScripts.filter((f) => known.has(f))) {
    const r = readJobRows(path, read(path), p);
    bump("job rows read", r.rows.length);
    bump("job rows not read", r.unread);
    bump("updates of the job table not read", r.updates);
    for (const row of r.rows) byId.set(row.id, [...(byId.get(row.id) ?? []), row]);
  }
  bump("identifiers in the job table", byId.size);
  const jobs: Job[] = [];
  for (const [id, rows] of byId) {
    const withCommand = rows.filter((r) => r.command !== null);
    if (withCommand.length === 0 && !asked.has(id)) {
      bump("identifiers without a command, never requested (no start point)");
      continue;
    }
    const first = (withCommand[0] ?? rows[0]) as JobRow;
    const commands = [...new Set(withCommand.map((r) => r.command as string))];
    const endings = commands.flatMap((c): Ending[] => {
      const row = withCommand.find((r) => r.command === c) as JobRow;
      const launches = shell.command(c, row);
      const found = endingsOf(launches);
      if (found.length === 0) return [{ missing: c, why: "program", via: [{ path: row.path, line: row.line }] }];
      // Two rows with two commands: which one the database keeps is not known.
      return commands.length > 1 ? found.map((e) => ("entry" in e ? { ...e, guess: true } : e)) : found;
    });
    const label = rows.map((r) => r.label).find((l) => l !== "") ?? "";
    jobs.push({
      id,
      label,
      commands,
      path: first.path,
      line: first.line,
      rows: rows.map((r) => ({ path: r.path, line: r.line })),
      endings,
      requested: asked.has(id),
    });
  }

  // The start-up scripts: one start per command they launch.
  const startup: StartupCommand[] = [];
  for (const path of p.startupScripts.filter((f) => known.has(f))) {
    const groups = new Map<number, Launch[]>();
    for (const l of shell.script(path)) {
      const line = l.via[0]?.line ?? 1;
      groups.set(line, [...(groups.get(line) ?? []), l]);
    }
    for (const [line, launches] of groups) {
      const direct = launches.find((l) => l.via.length === 1) ?? launches[0];
      startup.push({
        name: `${baseName(path)} ${direct?.name ?? ""}`.trim(),
        command: (read(path).split(/\r?\n/)[line - 1] ?? "").trim(),
        path,
        line,
        endings: endingsOf(launches),
      });
    }
  }
  const neverStarted = programs
    .withEntry()
    .filter((n) => !reached.has(n))
    .sort();
  bump("programs with an entry point", programs.withEntry().length);
  bump("programs reached", reached.size);
  bump("programs nothing read starts", neverStarted.length);
  bump("requested identifiers absent from the job table", [...asked].filter((id) => !byId.has(id)).length);
  return { jobs, startup, requests, unread, missingFiles, neverStarted, counts };
}
