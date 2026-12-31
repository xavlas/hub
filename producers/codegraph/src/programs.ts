// The targets CodeGraph cannot have right in C and C++ (README, "Calls and inheritance in C and C++"). CodeGraph 1.6.2
// resolves by names over the whole repository, and records the type of every member of a class as "extends". Three facts
// settle it, without a name of any application: the project files say which files are linked together, the declaration
// of a class says its bases, and the declaration of a variable says the class whose methods a call through it reaches.
// An edge is moved to the right target when there is exactly one, kept as a hypothesis when nothing says it is right,
// and becomes an unresolved reference when something says it is wrong.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  blank,
  type CppClass,
  elementOf,
  type Local,
  pointed,
  reached,
  readCall,
  readExpression,
  readFile,
  readLocals,
  type Step,
  shortName,
  standard,
  type VarType,
} from "./cpp.ts";
import { originalPathSql, utf8Hash } from "./proc-bridge.ts";

export interface ProgramCounts {
  /** Directories holding a project file: executables, and libraries (static or dynamic). */
  executables: number;
  libraries: number;
  /** C and C++ calls moved to the right target, and calls that became unresolved references. */
  moved_edges: number;
  unresolved_edges: number;
  /** Calls whose target the declared type confirms, calls kept as a hypothesis, calls CodeGraph had not resolved. */
  proven_calls: number;
  doubtful_calls: number;
  found_calls: number;
  /** Bases resolved to a class, bases left unresolved, and "extends" that only name the type of a member. */
  bases: number;
  unresolved_bases: number;
  member_types: number;
}

/** What one project file declares. */
export interface Project {
  library: boolean;
  /** Paths as written, relative to the project file, with "/" separators. */
  files: string[];
  includeDirs: string[];
}

const PROJECT_FILE = /(\.(vcxproj|vcproj|dsp)|^CMakeLists\.txt)$/i;
const SOURCE_FILE = /\.(c|cc|cpp|cxx|c\+\+|h|hh|hpp|hxx|h\+\+|inl|ipp|tpp|pc)$/i;
const slashes = (p: string) => p.trim().replaceAll("\\", "/");
const all = (text: string, re: RegExp) => [...text.matchAll(re)].map((m) => m[1] as string);

/** Reads a CMakeLists.txt or a Visual Studio project (.vcxproj, .vcproj, .dsp); null when it builds nothing. */
export function readProject(name: string, text: string): Project | null {
  let kinds: string[];
  let files: string[];
  let dirs: string[];
  if (/CMakeLists\.txt$/i.test(name)) {
    const code = text.replace(/#[^\n]*/g, "");
    kinds = all(code, /\badd_(executable|library)\s*\(/gi).map((k) => (/^e/i.test(k) ? "Application" : "Library"));
    // the lists of files are often in variables: every source file the script names is taken as one of the target's
    files = all(code, /([^\s"();]+)/g).filter((f) => SOURCE_FILE.test(f) && !f.includes("$"));
    dirs = [];
  } else if (/\.vcxproj$/i.test(name)) {
    kinds = all(text, /<ConfigurationType>\s*(\w+)/g);
    files = all(text, /<Cl(?:Compile|Include)\s+Include="([^"]+)"/g);
    dirs = all(text, /<AdditionalIncludeDirectories>([^<]*)</g);
  } else if (/\.vcproj$/i.test(name)) {
    const words: Record<string, string> = { "1": "Application", "2": "DynamicLibrary", "4": "StaticLibrary" };
    kinds = all(text, /ConfigurationType="(\d+)"/g).map((k) => words[k] ?? "Utility");
    files = all(text, /RelativePath="([^"]+)"/g);
    dirs = all(text, /AdditionalIncludeDirectories="([^"]*)"/g);
  } else {
    kinds = all(text, /^# TARGTYPE "[^"]*" (0x\w+)/gm).map((k) =>
      /0[13]$/.test(k) ? "Application" : /0[24]$/.test(k) ? "Library" : "Utility",
    );
    files = all(text, /^SOURCE="?([^"\r\n]+)/gm);
    dirs = all(text, /\/I "?([^"\s]+)"?/g);
  }
  const library = kinds.some((k) => k.endsWith("Library"));
  if (!library && !kinds.includes("Application")) return null;
  return {
    library,
    files: files.map(slashes),
    includeDirs: [...new Set(dirs.flatMap((d) => d.split(/[;,]/)).map(slashes))].filter(
      (d) => d !== "" && !/^[/%$]|^\w:|[$%]\(/.test(d),
    ),
  };
}

/** Which programs each file belongs to; a program is a directory holding project files. */
export class Programs {
  readonly library = new Map<string, boolean>();
  readonly owners = new Map<string, Set<string>>();
  /** The classes and the other names of types the files declare, by short name. */
  readonly classes = new Map<string, DeclaredClass[]>();
  readonly aliases = new Map<string, { file: string; type: VarType }[]>();
  readonly globals = new Map<string, Map<string, VarType>>();
  /** The files of the repository each file includes. */
  readonly includes = new Map<string, Set<string>>();
  readonly #closures = new Map<string, Set<string>>();

  /** paths: every C and C++ file of the index, as CodeGraph read it. */
  constructor(root: string, paths: readonly string[], read: (path: string) => string | null) {
    const byLower = new Map(paths.map((p) => [p.toLowerCase(), p]));
    const at = (dir: string, rel: string) => byLower.get(posix.normalize(posix.join(dir, rel)).toLowerCase());
    const include = new Map<string, Set<string>>();
    const waiting: { path: string; program: string }[] = [];
    const included = new Map<string, string[]>();
    for (const path of paths) {
      const text = read(path) ?? "";
      included.set(path, all(text, /^[ \t]*#[ \t]*include[ \t]*["<]([^">\r\n]+)[">]/gm).map(slashes));
      const facts = readFile(blank(text));
      for (const c of facts.classes) push(this.classes, c.name, { ...c, file: path });
      for (const [name, type] of facts.aliases) push(this.aliases, name, { file: path, type });
      if (facts.globals.size > 0) this.globals.set(path, facts.globals);
    }
    const own = (path: string, program: string) => {
      let of = this.owners.get(path);
      if (of === undefined) {
        of = new Set();
        this.owners.set(path, of);
      }
      if (of.has(program)) return;
      of.add(program);
      waiting.push({ path, program });
    };
    for (const file of projectFiles(root)) {
      const project = readProject(file, readFileSync(join(root, file), "latin1"));
      if (project === null) continue;
      const dir = posix.dirname(file);
      // two project files of one directory build the same sources for two tools or two configurations
      this.library.set(dir, (this.library.get(dir) ?? false) || project.library);
      const dirs = include.get(dir) ?? new Set();
      for (const d of project.includeDirs) dirs.add(d);
      include.set(dir, dirs);
      for (const f of project.files) {
        const path = at(dir, f) ?? at(dir, `${f}.kanopai.cxx`);
        if (path !== undefined) own(path, dir);
      }
    }
    // a file no project lists belongs to the closest directory above it that holds a project
    for (const path of paths) {
      if (this.owners.has(path)) continue;
      for (let d = posix.dirname(path); d !== "."; d = posix.dirname(d))
        if (this.library.has(d)) {
          own(path, d);
          break;
        }
    }
    // a header a program includes is compiled into it, wherever it lies
    for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
      const { path, program } = next;
      for (const n of included.get(path) ?? []) {
        let found = at(posix.dirname(path), n);
        for (const d of include.get(program) ?? []) found ??= at(posix.join(program, d), n);
        if (found === undefined) continue;
        this.#include(path, found);
        own(found, program);
      }
    }
    for (const path of paths)
      if (!this.owners.has(path))
        for (const n of included.get(path) ?? []) {
          const found = at(posix.dirname(path), n);
          if (found !== undefined) this.#include(path, found);
        }
  }

  #include(from: string, to: string): void {
    const of = this.includes.get(from);
    if (of === undefined) this.includes.set(from, new Set([to]));
    else of.add(to);
  }

  /** The file and every file it includes, directly or not. */
  closure(path: string): Set<string> {
    let all = this.#closures.get(path);
    if (all === undefined) {
      all = new Set([path]);
      for (const p of all) for (const n of this.includes.get(p) ?? []) all.add(n);
      if (this.#closures.size >= 64) this.#closures.delete(this.#closures.keys().next().value as string);
      this.#closures.set(path, all);
    }
    return all;
  }

  /** What a file sees of several declarations: its own, then what it includes, then its programs', a library's, the rest. */
  nearest<T extends { file: string }>(list: readonly T[], from: string): T[] {
    if (list.length === 0) return [];
    const own = list.filter((d) => d.file === from);
    if (own.length > 0) return own;
    const seen = this.closure(from);
    const included = list.filter((d) => seen.has(d.file));
    if (included.length > 0) return included;
    for (const level of [2, 1, null]) {
      const near = list.filter((d) => this.reach(from, d.file) === level);
      if (near.length > 0) return near;
    }
    return [];
  }

  /** The class a name means in a file, through typedefs; except leaves out a class that names itself as its base. */
  classOf(name: string, from: string, except?: DeclaredClass): Resolved {
    let at = from;
    let short = name;
    for (let hop = 0; hop < 5; hop++) {
      const near = this.nearest(
        (this.classes.get(short) ?? []).filter((c) => c !== except),
        at,
      );
      if (near.length === 1) return near[0] as DeclaredClass;
      if (near.length > 1) return "several";
      const alias = this.nearest(this.aliases.get(short) ?? [], at);
      if (alias.length === 0) return "none";
      const { type, file } = alias[0] as { type: VarType; file: string };
      if (alias.some((a) => a.type.name !== type.name)) return "several";
      short = type.name;
      at = file;
    }
    return "none";
  }

  /** 2: in one program of the source. 1: in a library. 0: in other executables only. null: no project file says. */
  reach(source: string, target: string): 0 | 1 | 2 | null {
    const from = this.owners.get(source);
    const to = this.owners.get(target);
    if (to === undefined) return null;
    let library = false;
    for (const p of to) {
      if (from?.has(p)) return 2;
      library ||= this.library.get(p) === true;
    }
    return library ? 1 : from === undefined ? null : 0;
  }
}

function projectFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name !== ".git" && e.name !== ".codegraph" && e.name !== "node_modules") walk(posix.join(rel, e.name));
      } else if (e.isFile() && PROJECT_FILE.test(e.name) && dirname(posix.join(rel, e.name)) !== ".")
        out.push(posix.join(rel, e.name));
    }
  };
  walk("");
  return out.sort();
}

interface DeclaredClass extends CppClass {
  file: string;
}
type Resolved = DeclaredClass | "none" | "several";

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

/** The short name of the class (or namespace) that holds a qualified name, null for a free symbol. */
const ownerOf = (qualified: string): string | null => {
  const parts = qualified.split("::");
  return parts.length > 1 ? shortName(parts.at(-2) as string) : null;
};

interface EdgeIn {
  id: number;
  source: string;
  target: string;
  line: number | null;
  col: number | null;
  source_kind: string;
  source_name: string;
  source_file: string;
  target_kind: string;
  target_short: string;
  target_name: string;
  target_file: string;
}
interface Definition {
  id: string;
  qualified_name: string;
  file: string;
}
interface RefIn {
  id: number;
  source: string;
  name: string;
  line: number;
  col: number;
  source_kind: string;
  source_name: string;
  source_file: string;
}
interface Source {
  source: string;
  source_kind: string;
  source_name: string;
  source_file: string;
}

const TABLES = `
CREATE TABLE moved_edges (edge_id INTEGER PRIMARY KEY, target TEXT NOT NULL);
CREATE TABLE foreign_edges (edge_id INTEGER PRIMARY KEY, why TEXT NOT NULL);
-- 1: what the code declares confirms the edge; 0: nothing does, it is a hypothesis
CREATE TABLE judged_edges (edge_id INTEGER PRIMARY KEY, proven INTEGER NOT NULL);
CREATE TABLE retyped_edges (edge_id INTEGER PRIMARY KEY, kind TEXT NOT NULL);
CREATE TABLE retyped_refs (ref_id INTEGER PRIMARY KEY, kind TEXT NOT NULL);
CREATE TABLE settled_refs (ref_id INTEGER PRIMARY KEY);
CREATE TABLE added_edges (source TEXT NOT NULL, target TEXT NOT NULL, kind TEXT NOT NULL, line INTEGER, col INTEGER,
                          metadata TEXT NOT NULL);
CREATE TABLE added_refs (source TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, line INTEGER, col INTEGER,
                         why TEXT NOT NULL);`;

/**
 * Judges the C and C++ calls and inheritance links (TABLES). Every table stays empty for an index without C or C++,
 * whose items are then what they were.
 */
export function buildPrograms(db: DatabaseSync, sourceDir: string | null): ProgramCounts {
  db.exec(TABLES);
  const counts: ProgramCounts = {
    executables: 0,
    libraries: 0,
    moved_edges: 0,
    unresolved_edges: 0,
    proven_calls: 0,
    doubtful_calls: 0,
    found_calls: 0,
    bases: 0,
    unresolved_bases: 0,
    member_types: 0,
  };
  if (sourceDir === null) return counts;
  const files = db.prepare("SELECT path, content_hash FROM cg.files WHERE language IN ('c', 'cpp')").all() as {
    path: string;
    content_hash: string;
  }[];
  if (files.length === 0) return counts;

  const hashes = new Map(files.map((f) => [f.path, f.content_hash]));
  /** The text CodeGraph read, or null when the copy no longer holds it. */
  const read = (path: string): string | null => {
    try {
      const bytes = readFileSync(join(sourceDir, path));
      return utf8Hash(bytes) === hashes.get(path) ? bytes.toString("utf8") : null;
    } catch {
      return null;
    }
  };
  const programs = new Programs(
    sourceDir,
    files.map((f) => f.path).filter((p) => SOURCE_FILE.test(p)),
    read,
  );
  for (const library of programs.library.values()) counts[library ? "libraries" : "executables"]++;
  db.exec("BEGIN");
  judgeBases(db, programs, counts);
  new Calls(db, programs, read).judge(counts);
  db.exec("COMMIT");
  return counts;
}

/** False for an edge between two parts of APPLICATION_PATHS that do not depend on each other: it is never added. */
function partsAllow(db: DatabaseSync): (from: string, to: string) => boolean {
  const cut = db.prepare(
    `SELECT 1 FROM file_part s JOIN file_part t JOIN cut_pairs c ON c.src = s.part AND c.dst = t.part
     WHERE s.path = ? AND t.path = ?`,
  );
  const none = db.prepare("SELECT 1 FROM cut_pairs LIMIT 1").get() === undefined;
  return (from, to) => none || cut.get(from, to) === undefined;
}

/** The inheritance links, from the declarations of the classes. */
function judgeBases(db: DatabaseSync, programs: Programs, counts: ProgramCounts): void {
  const allow = partsAllow(db);
  const symbols = new Map<string, { id: string; line: number }[]>();
  const nodes = db.prepare(
    `SELECT id, name, file_path, start_line FROM cg.nodes WHERE kind IN ('class', 'struct') AND language IN ('c', 'cpp')
       AND id NOT IN (SELECT id FROM dropped_ids)`,
  );
  for (const n of nodes.iterate() as Iterable<{ id: string; name: string; file_path: string; start_line: number }>)
    push(symbols, `${n.file_path}#${shortName(n.name)}`, { id: n.id, line: n.start_line });
  const symbolOf = (c: DeclaredClass): string | null => {
    const same = symbols.get(`${c.file}#${c.name}`) ?? [];
    return (
      same.reduce<{ id: string; line: number } | null>(
        (best, n) => (best === null || Math.abs(n.line - c.line) < Math.abs(best.line - c.line) ? n : best),
        null,
      )?.id ?? null
    );
  };

  interface Extends {
    id: number;
    source: string;
    target: string;
    name: string;
    kind: string;
  }
  const edges = new Map<string, Extends[]>();
  for (const e of db
    .prepare(
      `SELECT e.id, e.source, e.target, t.name, t.kind FROM cg.edges e JOIN cg.nodes s ON s.id = e.source
         JOIN cg.nodes t ON t.id = e.target
       WHERE e.kind = 'extends' AND s.language IN ('c', 'cpp') AND s.id NOT IN (SELECT id FROM dropped_ids)`,
    )
    .iterate() as unknown as Iterable<Extends>)
    push(edges, e.source, e);
  const refs = new Map<string, { id: number; name: string }[]>();
  for (const r of db
    .prepare(
      `SELECT u.id, u.from_node_id AS source, u.reference_name AS name FROM cg.unresolved_refs u
         JOIN cg.nodes s ON s.id = u.from_node_id
       WHERE u.status = 'failed' AND u.reference_kind = 'extends' AND s.language IN ('c', 'cpp')`,
    )
    .iterate() as unknown as Iterable<{ id: number; source: string; name: string }>)
    push(refs, r.source, { id: r.id, name: shortName(r.name) });

  const judged = db.prepare("INSERT OR REPLACE INTO judged_edges VALUES (?, ?)");
  const move = db.prepare("INSERT OR REPLACE INTO moved_edges VALUES (?, ?)");
  const cut = db.prepare("INSERT OR REPLACE INTO foreign_edges VALUES (?, ?)");
  const settle = db.prepare("INSERT OR IGNORE INTO settled_refs VALUES (?)");
  const add = db.prepare("INSERT INTO added_edges VALUES (?, ?, 'extends', ?, ?, ?)");
  const addRef = db.prepare("INSERT INTO added_refs VALUES (?, ?, 'extends', ?, ?, ?)");
  const read = new Set<string>();
  for (const list of programs.classes.values())
    for (const c of list) {
      const source = symbolOf(c);
      if (source === null) continue;
      read.add(source);
      for (const b of c.bases) {
        const written = (edges.get(source) ?? []).filter((e) => shortName(e.name) === b.name);
        const failed = (refs.get(source) ?? []).filter((r) => r.name === b.name);
        const base = programs.classOf(b.name, c.file, c);
        let target = typeof base === "string" ? null : symbolOf(base);
        if (target !== null && typeof base !== "string" && !allow(c.file, base.file)) target = null;
        // a typedef of a type that is not in the sources: the name is all that is known of the base
        if (base === "none" && programs.nearest(programs.aliases.get(b.name) ?? [], c.file).length > 0)
          target = written.find((e) => e.kind === "type_alias")?.target ?? null;
        if (target === null) {
          counts.unresolved_bases++;
          for (const e of written) cut.run(e.id, base === "several" ? "several_bases" : "base_not_found");
          if (written.length === 0 && failed.length === 0)
            addRef.run(source, b.name, b.line, b.col, base === "several" ? "several_bases" : "base_not_found");
          continue;
        }
        counts.bases++;
        for (const r of failed) settle.run(r.id);
        const right = written.find((e) => e.target === target);
        for (const e of written) {
          judged.run(e.id, 1);
          if (e !== right && e.target !== target) move.run(e.id, target);
        }
        if (written.length === 0) add.run(source, target, b.line, b.col, '{"resolvedBy":"declaration"}');
      }
    }
  const names = new Map<string, Set<string>>();
  for (const list of programs.classes.values())
    for (const c of list) {
      const source = symbolOf(c);
      if (source !== null) for (const b of c.bases) names.set(source, (names.get(source) ?? new Set()).add(b.name));
    }
  const retypeEdge = db.prepare("INSERT INTO retyped_edges VALUES (?, 'references')");
  const retypeRef = db.prepare("INSERT INTO retyped_refs VALUES (?, 'references')");
  for (const [source, list] of edges)
    for (const e of list) {
      if (!read.has(source)) judged.run(e.id, 0);
      else if (!names.get(source)?.has(shortName(e.name))) {
        retypeEdge.run(e.id);
        counts.member_types++;
      }
    }
  for (const [source, list] of refs)
    if (read.has(source)) for (const r of list) if (!names.get(source)?.has(r.name)) retypeRef.run(r.id);
}

/** A type, and the file it is written in: its name is looked for from there. */
interface Typed {
  type: VarType;
  file: string;
}

const HEADER_FILE = /\.(?:h|hh|hpp|hxx|inl|ipp)$/i;

type Lookup = { found: Definition[] } | "declared" | "none" | "several";

class Calls {
  readonly db: DatabaseSync;
  readonly programs: Programs;
  readonly read: (path: string) => string | null;
  readonly #defined;
  readonly #definitions = new Map<string, Definition[]>();
  readonly #spans;
  #path: string | null = null;
  #code = "";
  #starts: number[] = [];
  #locals = new Map<string, { at: number; list: Local[] }>();

  constructor(db: DatabaseSync, programs: Programs, read: (path: string) => string | null) {
    this.db = db;
    this.programs = programs;
    this.read = read;
    this.#defined = db.prepare(
      `SELECT id, qualified_name, file_path AS file FROM cg.nodes
       WHERE name = ? AND kind = ? AND language IN ('c', 'cpp') AND id NOT IN (SELECT id FROM dropped_ids)
       ORDER BY file_path, start_line`,
    );
    this.#spans = db.prepare("SELECT start_line, start_column, end_line FROM cg.nodes WHERE id = ?");
  }

  judge(counts: ProgramCounts): void {
    const { db } = this;
    const move = db.prepare("INSERT INTO moved_edges VALUES (?, ?)");
    const cut = db.prepare("INSERT INTO foreign_edges VALUES (?, ?)");
    const judged = db.prepare("INSERT INTO judged_edges VALUES (?, ?)");
    // one at a time: a large repository has very many calls, and the launcher gives submit a small heap
    const edges = db
      .prepare(
        `SELECT e.id, e.source, e.target, e.line, e.col, s.kind AS source_kind, s.qualified_name AS source_name,
                s.file_path AS source_file, t.kind AS target_kind, t.name AS target_short,
                t.qualified_name AS target_name, t.file_path AS target_file
         FROM cg.edges e JOIN cg.nodes s ON s.id = e.source JOIN cg.nodes t ON t.id = e.target
         WHERE e.kind = 'calls' AND s.language IN ('c', 'cpp') AND t.language IN ('c', 'cpp')
           AND e.source NOT IN (SELECT id FROM dropped_ids) AND e.target NOT IN (SELECT id FROM dropped_ids)
         ORDER BY s.file_path, e.id`,
      )
      .iterate() as unknown as Iterable<EdgeIn>;
    for (const e of edges) {
      const v = this.#edge(e);
      if (v === null) continue;
      if ("cut" in v) {
        cut.run(e.id, v.cut);
        counts.unresolved_edges++;
        continue;
      }
      judged.run(e.id, v.proven ? 1 : 0);
      counts[v.proven ? "proven_calls" : "doubtful_calls"]++;
      if (v.target !== e.target) {
        move.run(e.id, v.target);
        counts.moved_edges++;
      }
    }

    // the calls CodeGraph left without a target, when a method of the repository has the name
    const allow = partsAllow(db);
    const add = db.prepare("INSERT INTO added_edges VALUES (?, ?, 'calls', ?, ?, ?)");
    const settle = db.prepare("INSERT INTO settled_refs VALUES (?)");
    const refs = db
      .prepare(
        `SELECT u.id, u.from_node_id AS source, u.name_tail AS name, u.line, u.col, s.kind AS source_kind,
                s.qualified_name AS source_name, s.file_path AS source_file
         FROM cg.unresolved_refs u JOIN cg.nodes s ON s.id = u.from_node_id
         WHERE u.status = 'failed' AND u.reference_kind = 'calls' AND s.language IN ('c', 'cpp')
           AND u.name_tail IN (SELECT name FROM cg.nodes WHERE kind = 'method' AND language IN ('c', 'cpp'))
           AND u.from_node_id NOT IN (SELECT id FROM dropped_ids)
         ORDER BY s.file_path, u.id`,
      )
      .iterate() as unknown as Iterable<RefIn>;
    for (const r of refs) {
      const call = this.#call(r, r.line, r.col, r.name);
      if (call === null) continue;
      const cls = this.#receiver(r, call);
      if (typeof cls === "string") continue;
      const one = this.#one(this.lookup(cls, r.name), r.source_file);
      if (one === null || !allow(r.source_file, one.file)) continue;
      add.run(r.source, one.id, r.line, r.col, '{"resolvedBy":"declared-type"}');
      settle.run(r.id);
      counts.found_calls++;
    }
  }

  /** Null: nothing to say, the edge stays what CodeGraph made it. */
  #edge(e: EdgeIn): { cut: string } | { target: string; proven: boolean } | null {
    const { programs } = this;
    const foreign = programs.reach(e.source_file, e.target_file) === 0;
    const owner = ownerOf(e.target_name) ?? "";
    // a constructor is called by the name of its class, from anywhere; a free function has no class
    const checked = e.target_kind === "method" && e.target_short !== owner;
    const namesake = () => {
      const target = this.#namesake(ownerOf(e.target_name), e.target_short, e.target_kind, e.source_file);
      return target === null ? { cut: "another_program" } : { target, proven: false };
    };
    if (!checked) {
      if (!foreign) return null;
      const v = namesake();
      // the class is written at the place of the call: the namesake of the program is the one meant
      return "cut" in v ? v : { ...v, proven: true };
    }
    const call = e.line === null || e.col === null ? null : this.#call(e, e.line, e.col, e.target_short);
    if (this.#code === "") return foreign ? namesake() : null;
    if (call === null) return foreign ? namesake() : { target: e.target, proven: false };
    const bare = call.steps.length === 0 && call.qualifier === null;
    const cls = this.#receiver(e, call);
    if (typeof cls === "string") {
      // `ns::Go()` names a namespace, not a class
      if (call.steps.length === 0 && call.qualifier === owner && cls === "none") return foreign ? namesake() : null;
      return foreign ? namesake() : { target: e.target, proven: false };
    }
    const seen = this.lookup(cls, e.target_short);
    // the overload CodeGraph chose is kept when it is one of the class's
    if (!foreign && typeof seen !== "string" && seen.found.some((d) => d.id === e.target))
      return { target: e.target, proven: true };
    const one = this.#one(seen, e.source_file);
    if (one !== null) return { target: one.id, proven: true };
    if (foreign) return { cut: "another_program" };
    if (bare && !this.#related(e, cls, owner)) return { cut: "not_a_base_class" };
    return { target: e.target, proven: false };
  }

  /** A call without a receiver may reach a class around the caller's, or a class that derives from it. */
  #related(e: Source, cls: DeclaredClass, owner: string): boolean {
    if (e.source_name.split("::").map(shortName).includes(owner)) return true;
    if (this.#lineage(cls).some((c) => c.name === owner)) return true;
    const target = this.programs.classOf(owner, e.source_file);
    return typeof target !== "string" && this.#lineage(target).some((c) => c.name === cls.name);
  }

  /** What is written at the place of a call, and nothing when the text no longer is what CodeGraph read. */
  #call(s: Source, line: number, col: number, method: string) {
    if (s.source_file !== this.#path) {
      this.#path = s.source_file;
      this.#code = blank(this.read(s.source_file) ?? "");
      this.#starts = [0];
      for (let i = this.#code.indexOf("\n"); i >= 0; i = this.#code.indexOf("\n", i + 1)) this.#starts.push(i + 1);
      this.#locals.clear();
    }
    const start = this.#starts[line - 1];
    if (start === undefined || this.#code === "") return null;
    this.#at = start + col;
    return readCall(this.#code.slice(this.#at, this.#at + 2000), method);
  }
  #at = 0;

  /** The class whose methods the call written at #at reaches. */
  #receiver(s: Source, call: NonNullable<ReturnType<typeof readCall>>): Resolved {
    if (call.qualifier !== null) return this.programs.classOf(call.qualifier, s.source_file);
    return this.#walk(s, call.steps, this.#at, 0).cls;
  }

  #own(s: Source): Resolved {
    const name = s.source_kind === "method" ? ownerOf(s.source_name) : null;
    return name === null ? "none" : this.programs.classOf(name, s.source_file);
  }

  /** The class the steps reach through their last operator, and the type of the last one before it. */
  #walk(s: Source, steps: readonly Step[], at: number, depth: number): { cls: Resolved; last: Typed | null } {
    const { programs } = this;
    const none = { cls: "none" as const, last: null };
    let cls: Resolved = this.#own(s);
    let last: Typed | null = null;
    for (const [i, step] of steps.entries()) {
      if (i === 0 && step.name === "this" && step.arrow) continue;
      let found: Typed | null = null;
      if (step.expr !== undefined) found = this.#typeOf(s, step.expr, at, depth + 1);
      else {
        const before = steps[i - 1];
        // what the standard library returns is not in the sources
        const known: VarType | null | undefined =
          last === null || before === undefined || !step.called ? undefined : standard(last.type, before, step.name);
        if (known === null) return none;
        if (known !== undefined && last !== null) found = { type: known, file: last.file };
        if (step.qualifier !== null) cls = programs.classOf(step.qualifier, s.source_file);
        if (i === 0 && !step.called) {
          const local = this.#local(s, step.name, at, depth);
          if (local === null) return none;
          found = local ?? null;
        }
        if (found === null && typeof cls !== "string") found = this.#member(cls, step.name, step.called);
        if (found === null && i === 0 && !step.called) found = this.#global(step.name, s.source_file);
      }
      if (found === null) return none;
      last = found;
      cls = this.#through(found, step);
      // the last step may be a container: its type is known, no class is reached
      const next = steps[i + 1];
      if (typeof cls === "string" && next !== undefined && !(next.called && standard(found.type, step, next.name)))
        return { cls, last: null };
    }
    return { cls, last };
  }

  /** The class `.` or `->` reaches after a step of the type. */
  #through(found: Typed, step: Step): Resolved {
    const { programs } = this;
    const name = reached(found.type, step);
    if (name !== null) return programs.classOf(name, found.file);
    // a typedef of a pointer or of a smart pointer hides the operator
    const alias = programs.nearest(programs.aliases.get(found.type.name) ?? [], found.file)[0];
    const through = alias === undefined || found.type.pointer ? null : reached(alias.type, step);
    if (through !== null && alias !== undefined) return programs.classOf(through, alias.file);
    return this.#arrow(alias ?? found, step);
  }

  /** The type of an expression written at `at`; null when this reading does not know it. */
  #typeOf(s: Source, text: string, at: number, depth: number): Typed | null {
    // an auto set from another one, and so on
    if (depth > 8) return null;
    const e = readExpression(text);
    if (e === null) return null;
    if (e.is === "type") return { type: e.type, file: s.source_file };
    if (e.is === "either") {
      const all = e.exprs.map((x) => this.#typeOf(s, x, at, depth + 1));
      const one = all[0] ?? null;
      return all.every((x) => x !== null && x.type.name === one?.type.name && x.type.arg?.name === one.type.arg?.name)
        ? one
        : null;
    }
    if (e.is === "of") {
      const of = this.#typeOf(s, e.expr, at, depth + 1);
      if (of === null) return null;
      const type = e.deref ? pointed(of.type) : of.type.pointer ? null : { ...of.type, pointer: true };
      return type === null ? null : { ...of, type };
    }
    const only = e.steps[0] as Step;
    if (e.steps.length === 1 && only.name === "this") {
      const own = this.#own(s);
      return typeof own === "string" ? null : { type: { name: own.name, pointer: true }, file: own.file };
    }
    const { last } = this.#walk(s, e.steps, at, depth);
    if (last === null) {
      // CItem(...): an object of the class, unless a method of the caller has the name
      if (e.steps.length !== 1 || !only.called || only.indexed || only.qualifier !== null) return null;
      const cls = this.programs.classOf(only.name, s.source_file);
      return typeof cls === "string" ? null : { type: { name: cls.name, pointer: false }, file: s.source_file };
    }
    if (!(e.steps.at(-1) as Step).indexed) return last;
    const type = last.type.pointer ? pointed(last.type) : elementOf(last.type);
    return type === null ? null : { ...last, type };
  }

  /** What a class of the repository that defines operator-> holds. */
  #arrow(of: { type: VarType; file: string }, step: Step): Resolved {
    if (!step.arrow || step.indexed || of.type.pointer || of.type.arg === undefined) return "none";
    const holder = this.programs.classOf(of.type.name, of.file);
    if (typeof holder === "string" || !this.#lineage(holder).some((c) => c.arrow)) return "none";
    return this.programs.classOf(of.type.arg.name, of.file);
  }

  /** Undefined: no such variable in the function. Null: one whose type is not known. */
  #local(s: Source, name: string, at: number, depth: number): Typed | null | undefined {
    if (s.source_kind === "file") return undefined;
    let of = this.#locals.get(s.source);
    if (of === undefined) {
      const n = this.#spans.get(s.source) as { start_line: number; start_column: number; end_line: number };
      const from = (this.#starts[n.start_line - 1] ?? 0) + n.start_column;
      of = { at: from, list: readLocals(this.#code.slice(from, this.#starts[n.end_line] ?? this.#code.length)) };
      this.#locals.set(s.source, of);
    }
    const here = at - of.at;
    let best: Local | undefined;
    for (const l of of.list) if (l.name === name && l.from <= here && here <= l.to) best = l;
    if (best === undefined) return undefined;
    if (best.type !== null) return { type: best.type, file: s.source_file };
    if (best.init === undefined) return null;
    // read where the variable is declared, so that it does not see itself
    const set = this.#typeOf(s, best.init, of.at + best.from - 1, depth + 1);
    if (set === null || !best.each) return set;
    const type = elementOf(set.type);
    return type === null ? null : { ...set, type };
  }

  #member(cls: DeclaredClass, name: string, called: boolean): { type: VarType; file: string } | null {
    for (const c of this.#lineage(cls)) {
      const type = called ? c.methods.get(name) : c.members.get(name);
      if (type !== undefined) return type === null ? null : { type, file: c.file };
    }
    return null;
  }

  #global(name: string, from: string): { type: VarType; file: string } | null {
    const own = this.programs.globals.get(from)?.get(name);
    if (own !== undefined) return { type: own, file: from };
    let found: { type: VarType; file: string } | null = null;
    for (const file of this.programs.closure(from)) {
      const type = this.programs.globals.get(file)?.get(name);
      if (type === undefined) continue;
      if (found !== null && (found.type.name !== type.name || found.type.pointer !== type.pointer)) return null;
      found ??= { type, file };
    }
    return found;
  }

  /** The class and its bases, nearest first; a base that is not one known class is left out. */
  #lineage(cls: DeclaredClass): DeclaredClass[] {
    const out = [cls];
    for (const c of out)
      for (const b of c.bases) {
        const base = this.programs.classOf(b.name, c.file, c);
        if (typeof base !== "string" && !out.includes(base)) out.push(base);
      }
    return out;
  }

  /** The method in the class, else in its bases, nearest first. */
  lookup(cls: DeclaredClass, method: string): Lookup {
    const seen = new Set([cls]);
    let level = [cls];
    while (level.length > 0) {
      const hits: Definition[][] = [];
      let declared = false;
      const next: DeclaredClass[] = [];
      for (const c of level) {
        const defined = this.#definedIn(c, method);
        if (defined.length > 0) hits.push(defined);
        else if (c.methods.has(method)) declared = true;
        for (const b of c.bases) {
          const base = this.programs.classOf(b.name, c.file, c);
          if (typeof base === "string" || seen.has(base)) continue;
          seen.add(base);
          next.push(base);
        }
      }
      if (hits.length + (declared ? 1 : 0) > 1) return "several";
      if (hits.length === 1) return { found: hits[0] as Definition[] };
      if (declared) return "declared";
      level = next;
    }
    return "none";
  }

  /** The definitions of a method of the class: in its file, in a file that includes it, else the nearest. */
  #definedIn(c: DeclaredClass, method: string): Definition[] {
    const all = this.#named(c.name, method, "method");
    if (all.length === 0) return all;
    const seeing = all.filter((d) => d.file === c.file || this.programs.closure(d.file).has(c.file));
    return seeing.length > 0 ? seeing : this.programs.nearest(all, c.file);
  }

  #named(owner: string | null, short: string, kind: string): Definition[] {
    const key = `${kind} ${owner}::${short}`;
    let found = this.#definitions.get(key);
    if (found === undefined) {
      found = (this.#defined.all(short, kind) as unknown as Definition[]).filter(
        (d) => ownerOf(d.qualified_name) === owner,
      );
      this.#definitions.set(key, found);
    }
    return found;
  }

  /** The one definition of a lookup; the programs of the caller settle a method that several files define. */
  #one(seen: Lookup, from: string): Definition | null {
    if (typeof seen === "string") return null;
    const files = (list: Definition[]) => new Set(list.map((d) => d.file)).size;
    // CodeGraph also notes some declarations of a header as methods: the body is in the source
    const bodies = seen.found.filter((d) => !HEADER_FILE.test(d.file));
    const all = bodies.length > 0 ? bodies : seen.found;
    const near = files(all) === 1 ? all : this.programs.nearest(all, from);
    const one = near[0];
    return one !== undefined && files(near) === 1 && this.programs.reach(from, one.file) !== 0 ? one : null;
  }

  /** The symbol of the same class and name in the programs of the caller, else in a library, else out of any project. */
  #namesake(owner: string | null, short: string, kind: string, from: string): string | null {
    const near = this.programs.nearest(this.#named(owner, short, kind), from);
    return new Set(near.map((d) => d.file)).size === 1 ? (near[0] as Definition).id : null;
  }
}

/** The edges cut above, in the shape of the edges cut between parts: named after the target's short name. */
export const FOREIGN_CUT_SQL = `
INSERT INTO cut_edges
SELECT e.id, e.source, e.kind, e.line, e.col, CASE f.why WHEN 'another_program' THEN kt.key END, ns.language,
       ${originalPathSql("nt.name")}, f.why || ': CodeGraph chose ' || kt.key
FROM foreign_edges f
CROSS JOIN cg.edges e ON e.id = f.edge_id
CROSS JOIN cg.nodes ns ON ns.id = e.source
CROSS JOIN cg.nodes nt ON nt.id = e.target
CROSS JOIN k kt ON kt.id = e.target
WHERE f.edge_id NOT IN (SELECT edge_id FROM cut_edges);
INSERT INTO cut_edges
SELECT -a.rowid, a.source, a.kind, a.line, a.col, NULL, ns.language, a.name, a.why
FROM added_refs a CROSS JOIN cg.nodes ns ON ns.id = a.source;
UPDATE cut_edges SET kind = (SELECT kind FROM retyped_edges r WHERE r.edge_id = cut_edges.edge_id)
WHERE edge_id IN (SELECT edge_id FROM retyped_edges);`;
