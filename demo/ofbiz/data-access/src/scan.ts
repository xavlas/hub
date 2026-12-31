// scan: reads the Java and Groovy files of the repository (src/test excluded) and its widget and service definition files,
// finds the entity accesses, and resolves both ends through the hub's indexes: the source in the technical graph (the
// method of a Java access, the file of a Groovy script or an XML file), the target in the database graph (a table or a
// view of the entity model; an unknown entity is an unresolved_object).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import {
  type DatabaseIndex,
  type DbNode,
  innermost,
  pool,
  type TechnicalIndex,
} from "@kanopai/producer-data-access/hub";
import { type Call, readCalls } from "./calls.ts";
import { blankComments } from "./strip.ts";
import { readServiceAccesses, readWidgetActions } from "./xml.ts";

export type FileKind = "java" | "groovy" | "widget" | "service";

export type Source =
  | { kind: "technical"; key: string; type: string }
  | { kind: "unindexed"; key: string; path: string; language: "java" | "groovy" };

export type Target =
  | { kind: "db"; key: string; type: string; graph: string; gap: boolean }
  | { kind: "unresolved"; name: string };

export interface Finding {
  path: string;
  file: FileKind;
  call: Call;
  source: Source;
  target: Target;
}

export interface UnindexedFile {
  path: string;
  language: "java" | "groovy";
  contentHash: string;
  statements: number;
}

export interface ScanStats {
  files: { walked: number; java: number; groovy: number; widget: number; service: number; with_accesses: number };
  /** Accesses read, by "<form> <usage>", before any resolution. */
  forms: Record<string, number>;
  /** Calls of an access form whose entity is not a string literal, by form (a variable, or a value: store...). */
  without_literal: Record<string, number>;
  not_entity_names: number;
  unreadable_xml: number;
  sources: { method: number; file: number; unindexed: number; not_written: number };
  /** XML accesses (widget actions, services) not written: the XML file has no node in the technical graph. */
  not_written: Record<string, number>;
  targets: { resolved: number; unresolved: number };
}

export interface ScanInput {
  codebase: string;
  exclude: readonly string[];
  technical: TechnicalIndex;
  database: DatabaseIndex;
  /** Technical lookups in flight at once. */
  width?: number;
  log?: (m: string) => void;
}

export interface ScanResult {
  findings: Finding[];
  unindexed: Map<string, UnindexedFile>;
  stats: ScanStats;
  /** Hash of the paths and bytes read: the revision when the codebase is not a git work tree. */
  snapshot: string;
}

const SKIP_DIRS = new Set([".git", "node_modules", "build", ".gradle", ".codegraph", "dist", "target", "out"]);

/** Paths relative to the root, "/" separated, in order: Java, Groovy, and the XML of widget and servicedef directories. */
export function walk(root: string, exclude: readonly string[]): { path: string; kind: FileKind }[] {
  const out: { path: string; kind: FileKind }[] = [];
  const visit = (rel: string) => {
    for (const e of readdirSync(join(root, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = rel === "" ? e.name : `${rel}/${e.name}`;
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || path === "src/test" || path.endsWith("/src/test")) continue;
        if (exclude.some((x) => path === x || path.startsWith(`${x}/`))) continue;
        visit(path);
        continue;
      }
      const ext = extname(e.name).toLowerCase();
      if (ext === ".java") out.push({ path, kind: "java" });
      else if (ext === ".groovy") out.push({ path, kind: "groovy" });
      else if (ext === ".xml") {
        const dirs = path.split("/").slice(0, -1);
        if (dirs.includes("widget")) out.push({ path, kind: "widget" });
        else if (dirs.includes("servicedef")) out.push({ path, kind: "service" });
      }
    }
  };
  visit("");
  return out;
}

interface Reading {
  path: string;
  kind: FileKind;
  calls: Call[];
  hash: string;
}

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

export function emptyStats(): ScanStats {
  return {
    files: { walked: 0, java: 0, groovy: 0, widget: 0, service: 0, with_accesses: 0 },
    forms: {},
    without_literal: {},
    not_entity_names: 0,
    unreadable_xml: 0,
    sources: { method: 0, file: 0, unindexed: 0, not_written: 0 },
    not_written: {},
    targets: { resolved: 0, unresolved: 0 },
  };
}

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

/** The table or the view of an entity: by its name, else by the name in any case (a model that keys upper-case names). */
export class EntityLookup {
  private readonly database: DatabaseIndex;
  private byUpper: Map<string, DbNode> | null = null;

  constructor(database: DatabaseIndex) {
    this.database = database;
  }

  target(name: string): Target {
    let node = this.database.get(`table:${name}`) ?? this.database.get(`view:${name}`);
    if (node === undefined) {
      if (this.byUpper === null) {
        this.byUpper = new Map();
        for (const n of this.database.nodes()) {
          if (n.type !== "table" && n.type !== "view") continue;
          const upper = n.key.slice(n.key.indexOf(":") + 1).toUpperCase();
          if (!this.byUpper.has(upper)) this.byUpper.set(upper, n);
        }
      }
      node = this.byUpper.get(name.toUpperCase());
    }
    return node === undefined
      ? { kind: "unresolved", name }
      : { kind: "db", key: node.key, type: node.type, graph: node.graph, gap: node.gap };
  }
}

export async function scanCodebase(input: ScanInput): Promise<ScanResult> {
  const log = input.log ?? (() => {});
  const stats = emptyStats();
  const files = walk(input.codebase, input.exclude);
  stats.files.walked = files.length;
  const readings: Reading[] = [];
  const hashes: string[] = [];
  for (const f of files) {
    stats.files[f.kind]++;
    const bytes = readFileSync(join(input.codebase, f.path));
    const text = bytes.toString("utf8");
    hashes.push(`${f.path}:${sha256(bytes)}`);
    let calls: Call[];
    if (f.kind === "java" || f.kind === "groovy") {
      const r = readCalls(blankComments(text), f.kind);
      for (const [form, n] of Object.entries(r.withoutLiteral)) bump(stats.without_literal, form, n);
      stats.not_entity_names += r.notEntityNames;
      calls = r.calls;
    } else {
      const r = f.kind === "widget" ? readWidgetActions(text) : readServiceAccesses(text);
      stats.unreadable_xml += r.unreadable;
      calls = r.calls;
    }
    if (calls.length === 0) continue;
    stats.files.with_accesses++;
    for (const c of calls) bump(stats.forms, `${c.form} ${c.usage}`);
    readings.push({ path: f.path, kind: f.kind, calls, hash: sha256(bytes) });
  }
  log(
    `read ${files.length} files (${stats.files.java} Java, ${stats.files.groovy} Groovy, ${stats.files.widget} widget, ${stats.files.service} service definition): ${stats.files.with_accesses} with entity accesses`,
  );

  const lookup = new EntityLookup(input.database);
  const unindexed = new Map<string, UnindexedFile>();
  const findings: Finding[] = [];
  const resolved = await pool(readings, input.width ?? 8, async (r) => {
    const out: { call: Call; source: Extract<Source, { kind: "technical" }> | null }[] = [];
    if (r.kind === "java") {
      const tech = await input.technical.symbols(r.path);
      for (const call of r.calls) {
        if (tech === null) out.push({ call, source: null });
        else {
          const m = innermost(tech, call.line, new Set(["method", "function"]));
          out.push({
            call,
            source: m
              ? { kind: "technical", key: m.key, type: m.type }
              : { kind: "technical", key: tech.key, type: "file" },
          });
        }
      }
    } else {
      const file = await input.technical.file(r.path);
      for (const call of r.calls)
        out.push({ call, source: file === null ? null : { kind: "technical", key: file.key, type: "file" } });
    }
    return out;
  });
  readings.forEach((r, i) => {
    for (const { call, source } of resolved[i] ?? []) {
      let s: Source;
      if (source === null) {
        if (r.kind === "widget" || r.kind === "service") {
          stats.sources.not_written++;
          bump(stats.not_written, `${call.form} ${call.usage}`);
          continue;
        }
        s = { kind: "unindexed", key: `file:${r.path}`, path: r.path, language: r.kind };
        stats.sources.unindexed++;
        const u = unindexed.get(r.path);
        if (u) u.statements++;
        else unindexed.set(r.path, { path: r.path, language: r.kind, contentHash: r.hash, statements: 1 });
      } else {
        s = source;
        stats.sources[source.type === "file" ? "file" : "method"]++;
      }
      const target = lookup.target(call.entity);
      stats.targets[target.kind === "db" ? "resolved" : "unresolved"]++;
      findings.push({ path: r.path, file: r.kind, call, source: s, target });
    }
  });
  return { findings, unindexed, stats, snapshot: sha256(hashes.join("\n")) };
}
