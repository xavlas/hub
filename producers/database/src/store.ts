// Scratch SQLite store of the producer (as the CodeGraph adapter keeps its key table): the facts of every file read,
// then the resolved nodes and links, streamed out as delta items. Only the current file's aggregation maps and the
// name tables of the resolution live in memory; statements, bodies and items stay on disk.
import { rmSync } from "node:fs";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import type {
  ColumnChange,
  ColumnDef,
  CommentDef,
  ConstraintDef,
  DerivedDef,
  FactSink,
  IncludeDef,
  IndexColumnDef,
  MemberDef,
  ObjectDef,
  ObjectKind,
  RawRef,
  RemovalDef,
  RenameDef,
  TouchDef,
} from "./facts.ts";

const MAX_SITES = 8;

const SCHEMA = `
CREATE TABLE files(path TEXT PRIMARY KEY, ord INTEGER, folder TEXT, encoding TEXT, content_hash TEXT, size INTEGER,
  statements INTEGER, unparsed INTEGER, skipped INTEGER, sqlplus INTEGER, header_dbms TEXT, gap_reason TEXT,
  gap_detail TEXT);
CREATE TABLE defs(id INTEGER PRIMARY KEY, kind TEXT, name TEXT, file TEXT, file_ord INTEGER, line INTEGER,
  end_line INTEGER, statement TEXT, attrs TEXT, gap_detail TEXT, rank INTEGER, dead INTEGER DEFAULT 0);
CREATE INDEX defs_kind_name ON defs(kind, name);
CREATE TABLE cols(id INTEGER PRIMARY KEY, def_id INTEGER, rel TEXT, name TEXT, position INTEGER, defined_by TEXT,
  statement TEXT, file TEXT, file_ord INTEGER, line INTEGER, attrs TEXT);
CREATE INDEX cols_def ON cols(def_id);
CREATE INDEX cols_rel ON cols(rel, name);
CREATE TABLE col_changes(rel TEXT, name TEXT, action TEXT, attrs TEXT, statement TEXT, file TEXT, file_ord INTEGER,
  line INTEGER);
CREATE INDEX col_changes_rel ON col_changes(rel);
CREATE TABLE renames(file_ord INTEGER, line INTEGER, kind TEXT, tbl TEXT, old_name TEXT, new_name TEXT);
CREATE TABLE removals(id INTEGER PRIMARY KEY, target TEXT, kind TEXT, name TEXT, item TEXT, to_name TEXT, parent TEXT,
  sure INTEGER, file TEXT, file_ord INTEGER, line INTEGER);
CREATE TABLE cons(id INTEGER PRIMARY KEY, def_id INTEGER, rel TEXT, type TEXT, name TEXT, columns TEXT,
  ref_table TEXT, ref_columns TEXT, on_delete TEXT, condition TEXT, file TEXT, file_ord INTEGER, line INTEGER);
CREATE INDEX cons_def ON cons(def_id);
CREATE INDEX cons_rel ON cons(rel);
CREATE TABLE comments(id INTEGER PRIMARY KEY, target TEXT, rel TEXT, col TEXT, text TEXT, file TEXT,
  file_ord INTEGER, line INTEGER);
CREATE INDEX comments_target ON comments(target, rel, col);
CREATE TABLE members(id INTEGER PRIMARY KEY, def_id INTEGER, package TEXT, kind TEXT, name TEXT, in_spec INTEGER,
  line INTEGER, end_line INTEGER, parameters TEXT, signature TEXT, return_type TEXT);
CREATE INDEX members_def ON members(def_id);
CREATE TABLE index_cols(def_id INTEGER, position INTEGER, col TEXT, expression TEXT, descending INTEGER);
CREATE INDEX index_cols_def ON index_cols(def_id);
CREATE TABLE raw_refs(src_kind TEXT, src_id INTEGER, form TEXT, a TEXT, b TEXT, c TEXT, usage TEXT, call INTEGER,
  file TEXT, n INTEGER, first_line INTEGER, lines TEXT);
CREATE TABLE raw_touches(file TEXT, file_ord INTEGER, operation TEXT, kind_hint TEXT, name TEXT, col TEXT,
  n INTEGER, first_line INTEGER, lines TEXT);
CREATE TABLE raw_includes(file TEXT, as_written TEXT, line INTEGER);
CREATE TABLE raw_derived(def_id INTEGER, col TEXT, rel TEXT, src_col TEXT, expression TEXT);
CREATE TABLE nodes(key TEXT PRIMARY KEY, type TEXT, ord INTEGER, attrs TEXT, gap_reason TEXT, gap_detail TEXT);
CREATE TABLE links(type TEXT, source TEXT, target TEXT, attrs TEXT, evidence TEXT, PRIMARY KEY(type, source, target));
CREATE TABLE occ(type TEXT, source TEXT, target TEXT, word TEXT, n INTEGER, first_line INTEGER, sites TEXT,
  evidence TEXT);
CREATE INDEX occ_link ON occ(type, source, target);
CREATE TABLE link_gaps(type TEXT, source TEXT, target TEXT, reason TEXT, detail TEXT, PRIMARY KEY(type, source, target));
`;

/** The folder each kind of object lives in under the DDL root (pilot keeps views in Tables). */
const KIND_FOLDER: Record<ObjectKind, string> = {
  table: "Tables",
  view: "Tables",
  materialized_view: "Vue_materialisee",
  sequence: "Sequences",
  synonym: "Synonymes",
  index: "Index",
  object_type: "Types",
  type_body: "Types",
  trigger: "Triggers",
  procedure: "Procedures",
  function: "Procedures",
  package: "Packages",
  package_body: "Packages",
  scheduler_job: "Scheduler",
};

export interface FileFacts {
  path: string;
  ord: number;
  folder: string;
  baseName: string;
}

export interface FileRow {
  path: string;
  folder: string | null;
  encoding: string | null;
  content_hash: string | null;
  size: number | null;
  statements: number | null;
  unparsed: number | null;
  skipped: number | null;
  sqlplus: number | null;
  header_dbms: string | null;
  gap_reason: string | null;
  gap_detail: string | null;
}

interface Agg {
  n: number;
  first: number;
  lines: number[];
}

function bump(map: Map<string, Agg>, key: string, line: number): void {
  const a = map.get(key);
  if (a === undefined) {
    map.set(key, { n: 1, first: line, lines: [line] });
    return;
  }
  a.n++;
  if (line < a.first) a.first = line;
  if (a.lines.length < MAX_SITES && !a.lines.includes(line)) a.lines.push(line);
}

export class Store implements FactSink {
  readonly db: DatabaseSync;
  private readonly file: string | null;
  private cur: FileFacts | null = null;
  private refs = new Map<string, Agg>();
  private touches = new Map<string, Agg>();
  private readonly st: Record<string, StatementSync>;

  /** A scratch database at `file` (deleted first and on close), or in memory when file is null (tests). */
  constructor(file: string | null) {
    this.file = file;
    if (file !== null) rmSync(file, { force: true });
    this.db = new DatabaseSync(file ?? ":memory:");
    this.db.exec("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA temp_store = FILE;");
    this.db.exec(SCHEMA);
    const p = (sql: string) => this.db.prepare(sql);
    this.st = {
      file: p(`INSERT OR REPLACE INTO files VALUES (:path, :ord, :folder, :encoding, :content_hash, :size, :statements,
        :unparsed, :skipped, :sqlplus, :header_dbms, :gap_reason, :gap_detail)`),
      def: p(`INSERT INTO defs(kind, name, file, file_ord, line, end_line, statement, attrs, gap_detail, rank)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      col: p(`INSERT INTO cols(def_id, rel, name, position, defined_by, statement, file, file_ord, line, attrs)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      change: p("INSERT INTO col_changes VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
      removal: p(`INSERT INTO removals(target, kind, name, item, to_name, parent, sure, file, file_ord, line)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      rename: p("INSERT INTO renames VALUES (?, ?, ?, ?, ?, ?)"),
      cons: p(`INSERT INTO cons(def_id, rel, type, name, columns, ref_table, ref_columns, on_delete, condition, file,
        file_ord, line) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      comment: p("INSERT INTO comments(target, rel, col, text, file, file_ord, line) VALUES (?, ?, ?, ?, ?, ?, ?)"),
      member: p(`INSERT INTO members(def_id, package, kind, name, in_spec, line, end_line, parameters, signature,
        return_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      indexCol: p("INSERT INTO index_cols VALUES (?, ?, ?, ?, ?)"),
      ref: p("INSERT INTO raw_refs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
      touch: p("INSERT INTO raw_touches VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"),
      include: p("INSERT INTO raw_includes VALUES (?, ?, ?)"),
      derived: p("INSERT INTO raw_derived VALUES (?, ?, ?, ?, ?)"),
    };
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
    if (this.file !== null) rmSync(this.file, { force: true });
  }

  begin(): void {
    this.db.exec("BEGIN");
  }

  commit(): void {
    this.db.exec("COMMIT");
  }

  // --- per-file facts ---------------------------------------------------------------------------------------------

  startFile(f: FileFacts): void {
    this.cur = f;
    this.refs.clear();
    this.touches.clear();
  }

  private get f(): FileFacts {
    if (this.cur === null) throw new Error("no file started");
    return this.cur;
  }

  /** Flushes the aggregated references and touches of the current file. */
  endFile(row: FileRow): void {
    const f = this.f;
    for (const [key, a] of this.refs) {
      const [srcKind, srcId, form, x, y, z, usage, call] = JSON.parse(key) as [
        string,
        number,
        string,
        string,
        string | null,
        string | null,
        string,
        number,
      ];
      this.st.ref?.run(
        srcKind,
        srcId,
        form,
        x,
        y,
        z,
        usage,
        call,
        f.path,
        a.n,
        a.first,
        a.lines.sort((p, q) => p - q).join(","),
      );
    }
    for (const [key, a] of this.touches) {
      const [operation, kindHint, name, col] = JSON.parse(key) as [string, string | null, string, string | null];
      this.st.touch?.run(
        f.path,
        f.ord,
        operation,
        kindHint,
        name,
        col,
        a.n,
        a.first,
        a.lines.sort((p, q) => p - q).join(","),
      );
    }
    this.writeFile(row, f.ord);
    this.cur = null;
    this.refs.clear();
    this.touches.clear();
  }

  /** A file row (also for files that are not parsed). */
  writeFile(row: FileRow, ord: number): void {
    this.st.file?.run({ ...row, ord } as unknown as Record<string, string | number | null>);
  }

  def(d: ObjectDef): number {
    const f = this.f;
    const bare = d.name.startsWith("PUBLIC.") ? d.name.slice(7) : d.name;
    const rank = f.folder === KIND_FOLDER[d.kind] && f.baseName.toUpperCase() === bare.toUpperCase() ? 0 : 1;
    const r = this.st.def?.run(
      d.kind,
      d.name,
      f.path,
      f.ord,
      d.line,
      d.endLine,
      d.statement,
      JSON.stringify(d.attrs),
      d.gap?.detail ?? null,
      rank,
    );
    return Number(r?.lastInsertRowid);
  }

  column(c: ColumnDef): void {
    const f = this.f;
    this.st.col?.run(
      c.defId,
      c.table,
      c.name,
      c.position,
      c.definedBy,
      c.statement,
      f.path,
      f.ord,
      c.line,
      JSON.stringify(c.attrs),
    );
  }

  columnChange(c: ColumnChange): void {
    const f = this.f;
    this.st.change?.run(c.table, c.name, c.action, JSON.stringify(c.attrs), c.statement, f.path, f.ord, c.line);
  }

  rename(r: RenameDef): void {
    this.st.rename?.run(this.f.ord, r.line, r.kind, r.table, r.from, r.to);
  }

  removal(r: RemovalDef): void {
    const f = this.f;
    this.st.removal?.run(r.target, r.kind, r.name, r.item, r.to, r.parent, r.sure ? 1 : 0, f.path, f.ord, r.line);
  }

  constraint(c: ConstraintDef): void {
    const f = this.f;
    this.st.cons?.run(
      c.defId,
      c.table,
      c.type,
      c.name,
      JSON.stringify(c.columns),
      c.refTable ?? null,
      c.refColumns === undefined ? null : JSON.stringify(c.refColumns),
      c.onDelete ?? null,
      c.condition ?? null,
      f.path,
      f.ord,
      c.line,
    );
  }

  comment(c: CommentDef): void {
    const f = this.f;
    this.st.comment?.run(c.target, c.table, c.column, c.text, f.path, f.ord, c.line);
  }

  member(m: MemberDef): number {
    const r = this.st.member?.run(
      m.defId,
      m.package,
      m.kind,
      m.name,
      m.inSpec ? 1 : 0,
      m.line,
      m.endLine,
      JSON.stringify(m.parameters),
      m.signature,
      m.returnType,
    );
    return Number(r?.lastInsertRowid);
  }

  indexColumn(c: IndexColumnDef): void {
    this.st.indexCol?.run(c.defId, c.position, c.column, c.expression, c.descending ? 1 : 0);
  }

  ref(r: RawRef): void {
    const src: [string, number] =
      "def" in r.source ? ["def", r.source.def] : "member" in r.source ? ["member", r.source.member] : ["file", 0];
    bump(this.refs, JSON.stringify([...src, r.form, r.a, r.b, r.c, r.usage, r.call ? 1 : 0]), r.line);
  }

  touch(t: TouchDef): void {
    bump(this.touches, JSON.stringify([t.operation, t.kindHint, t.name, t.column]), t.line);
  }

  include(i: IncludeDef): void {
    this.st.include?.run(this.f.path, i.asWritten, i.line);
  }

  derived(d: DerivedDef): void {
    this.st.derived?.run(d.defId, d.column, d.relation, d.sourceColumn, d.expression);
  }
}
