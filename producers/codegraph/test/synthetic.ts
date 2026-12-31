// A synthetic CodeGraph index built in the test, with the 1.6.2 DDL of the tables the adapter reads
// (copied from a real 1.6.2 index: sqlite_master of schema version 11).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const DDL = `
CREATE TABLE schema_versions (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL,
    description TEXT
);
CREATE TABLE project_metadata (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE nodes (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    qualified_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    language TEXT NOT NULL,
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    start_column INTEGER NOT NULL,
    end_column INTEGER NOT NULL,
    docstring TEXT,
    signature TEXT,
    visibility TEXT,
    is_exported INTEGER DEFAULT 0,
    is_async INTEGER DEFAULT 0,
    is_static INTEGER DEFAULT 0,
    is_abstract INTEGER DEFAULT 0,
    decorators TEXT, -- JSON array
    type_parameters TEXT, -- JSON array
    return_type TEXT,
    updated_at INTEGER NOT NULL
);
CREATE TABLE edges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    target TEXT NOT NULL,
    kind TEXT NOT NULL,
    metadata TEXT, -- JSON object
    line INTEGER,
    col INTEGER,
    provenance TEXT DEFAULT NULL,
    FOREIGN KEY (source) REFERENCES nodes(id) ON DELETE CASCADE,
    FOREIGN KEY (target) REFERENCES nodes(id) ON DELETE CASCADE
);
CREATE TABLE files (
    path TEXT PRIMARY KEY,
    content_hash TEXT NOT NULL,
    language TEXT NOT NULL,
    size INTEGER NOT NULL,
    modified_at INTEGER NOT NULL,
    indexed_at INTEGER NOT NULL,
    node_count INTEGER DEFAULT 0,
    errors TEXT, -- JSON array
    generated INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE unresolved_refs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_node_id TEXT NOT NULL,
    reference_name TEXT NOT NULL,
    reference_kind TEXT NOT NULL,
    line INTEGER NOT NULL,
    col INTEGER NOT NULL,
    candidates TEXT, -- JSON array
    file_path TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'unknown',
    status TEXT NOT NULL DEFAULT 'pending',
    name_tail TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (from_node_id) REFERENCES nodes(id) ON DELETE CASCADE
);
`;

export interface MetaOptions {
  version?: string | null;
  schema?: number | null;
  extraction?: string | null;
  state?: string | null;
  discovered?: number;
  accounted?: number;
}

export interface NodeRow {
  id?: string;
  kind: string;
  name: string;
  qualified_name?: string;
  file_path: string;
  language?: string;
  start_line?: number;
  end_line?: number;
  start_column?: number;
  end_column?: number;
  docstring?: string | null;
  signature?: string | null;
  visibility?: string | null;
  is_exported?: number;
  is_async?: number;
  is_static?: number;
  is_abstract?: number;
  decorators?: string | null;
  type_parameters?: string | null;
  return_type?: string | null;
}

export class SyntheticIndex {
  readonly dir: string;
  readonly path: string;
  readonly db: DatabaseSync;
  #seq = 0;

  constructor(meta: MetaOptions = {}) {
    this.dir = mkdtempSync(join(tmpdir(), "kanopai-cg-"));
    this.path = join(this.dir, "codegraph.db");
    this.db = new DatabaseSync(this.path);
    this.db.exec(DDL);
    this.setMeta(meta);
  }

  setMeta(meta: MetaOptions): this {
    const m = {
      version: "1.6.2",
      schema: 11,
      extraction: "27",
      state: "complete",
      discovered: 0,
      accounted: 0,
      ...meta,
    };
    this.db.exec("DELETE FROM schema_versions; DELETE FROM project_metadata;");
    if (m.schema !== null) {
      this.db.prepare("INSERT INTO schema_versions VALUES (1, 1, 'Initial schema')").run();
      if (m.schema !== 1) this.db.prepare("INSERT INTO schema_versions VALUES (?, 2, 'migrations')").run(m.schema);
    }
    const put = this.db.prepare("INSERT INTO project_metadata VALUES (?, ?, 1791903933825)");
    if (m.version !== null) put.run("indexed_with_version", m.version);
    if (m.extraction !== null) put.run("indexed_with_extraction_version", m.extraction);
    if (m.state !== null) put.run("index_state", m.state);
    put.run("index_files_discovered", String(m.discovered));
    put.run("index_files_accounted", String(m.accounted));
    return this;
  }

  /** A files row and, unless noNode, its file node (id "file:<path>"). */
  file(
    path: string,
    opts: { errors?: unknown[] | null; noNode?: boolean; language?: string; generated?: number } = {},
  ): string {
    const language = opts.language ?? "cpp";
    this.db
      .prepare("INSERT INTO files VALUES (?, ?, ?, 100, 1, 2, 1, ?, ?)")
      .run(path, `hash-of-${path}`, language, opts.errors ? JSON.stringify(opts.errors) : null, opts.generated ?? 0);
    const id = `file:${path}`;
    if (!opts.noNode) {
      this.node({
        id,
        kind: "file",
        name: path.split("/").at(-1) as string,
        qualified_name: path,
        file_path: path,
        language,
      });
    }
    return id;
  }

  node(r: NodeRow): string {
    const id = r.id ?? `${r.kind}:${(++this.#seq).toString(16).padStart(32, "0")}`;
    this.db
      .prepare(
        `INSERT INTO nodes (id, kind, name, qualified_name, file_path, language, start_line, end_line, start_column,
           end_column, docstring, signature, visibility, is_exported, is_async, is_static, is_abstract, decorators,
           type_parameters, return_type, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(
        id,
        r.kind,
        r.name,
        r.qualified_name ?? r.name,
        r.file_path,
        r.language ?? "cpp",
        r.start_line ?? 1,
        r.end_line ?? (r.start_line ?? 1) + 1,
        r.start_column ?? 0,
        r.end_column ?? 1,
        r.docstring ?? null,
        r.signature ?? null,
        r.visibility ?? null,
        r.is_exported ?? 0,
        r.is_async ?? 0,
        r.is_static ?? 0,
        r.is_abstract ?? 0,
        r.decorators ?? null,
        r.type_parameters ?? null,
        r.return_type ?? null,
      );
    return id;
  }

  edge(
    source: string,
    target: string,
    kind: string,
    opts: {
      metadata?: Record<string, unknown> | null;
      line?: number | null;
      col?: number | null;
      provenance?: string | null;
    } = {},
  ): this {
    this.db
      .prepare("INSERT INTO edges (source, target, kind, metadata, line, col, provenance) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(
        source,
        target,
        kind,
        opts.metadata === undefined
          ? JSON.stringify({ confidence: 0.9, resolvedBy: "exact-match" })
          : opts.metadata === null
            ? null
            : JSON.stringify(opts.metadata),
        opts.line === undefined ? 1 : opts.line,
        opts.col === undefined ? 0 : opts.col,
        opts.provenance ?? null,
      );
    return this;
  }

  unresolved(
    from: string,
    name: string,
    kind: string,
    opts: {
      line?: number;
      col?: number;
      tail?: string;
      status?: string;
      candidates?: unknown[];
      language?: string;
    } = {},
  ): this {
    this.db
      .prepare(
        `INSERT INTO unresolved_refs (from_node_id, reference_name, reference_kind, line, col, candidates, file_path,
           language, status, name_tail) VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?)`,
      )
      .run(
        from,
        name,
        kind,
        opts.line ?? 1,
        opts.col ?? 0,
        opts.candidates ? JSON.stringify(opts.candidates) : null,
        opts.language ?? "cpp",
        opts.status ?? "failed",
        opts.tail ?? name.split(/::|\./).at(-1) ?? name,
      );
    return this;
  }

  /** Closes the database so the adapter reads a quiescent file. */
  done(): string {
    this.db.close();
    return this.path;
  }

  scratch(): string {
    return join(this.dir, "scratch.kanopai.db");
  }

  remove(): void {
    try {
      this.db.close();
    } catch {
      // already closed
    }
    rmSync(this.dir, { recursive: true, force: true });
  }
}
