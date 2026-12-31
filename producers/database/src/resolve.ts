// Pass 2: from the facts of every file to the nodes and links of database@1.1.0, written to the store's nodes, links
// and occ tables. Chooses the defining file of each object, gives package members their keys, resolves every name
// found in code or scripts against the objects read, and declares gaps (missing_source, undefined_object) instead of
// inventing anything. The name tables used here (objects, columns, members) are the only schema-sized structures in
// memory; the facts are read from disk row by row.
import type { AttrValue } from "@kanopai/server/contract";
import { writtenName } from "./ddl.ts";
import type { ObjectKind } from "./facts.ts";
import { includePaths } from "./includes.ts";
import { ScriptOrder } from "./order.ts";
import { PSEUDO_COLUMNS } from "./pseudo.ts";
import { at, type Gone, replay } from "./replay.ts";
import type { Store } from "./store.ts";

export interface ResolveOptions {
  owner: string;
  /** DDL root relative to the repository root, with "/" separators (Bases/Dev). */
  schemaDir: string;
  /**
   * "tsql": the deliveries are replayed in release order. The last definition of an object wins and the file of the
   * last change to a table is its defining file; the columns of a table are those the last release leaves.
   */
  dialect?: "oracle" | "tsql";
  /** T-SQL: the operator stated the order of the deliveries (SCHEMA_PATTERNS), so that it settles a removal too. */
  ordered?: boolean;
}

type Attrs = Record<string, AttrValue>;
type NodeType = ObjectKind | "schema" | "column" | "sql_file" | "undefined_object";

export const NODE_ORDER: Record<string, number> = {
  schema: 0,
  sql_file: 1,
  table: 2,
  view: 2,
  materialized_view: 2,
  sequence: 2,
  synonym: 2,
  index: 2,
  object_type: 2,
  trigger: 2,
  procedure: 2,
  function: 2,
  package: 2,
  package_body: 2,
  scheduler_job: 2,
  column: 3,
  undefined_object: 4,
};

/** Kinds sharing the main Oracle namespace, in the order a name is tried when the context says nothing. */
const MAIN_KINDS: readonly ObjectKind[] = [
  "table",
  "materialized_view",
  "view",
  "sequence",
  "package",
  "procedure",
  "function",
  "object_type",
  "synonym",
];
const RELATIONS: readonly ObjectKind[] = ["table", "materialized_view", "view"];
/** Kinds whose missing definition can be a node of its own (no required attribute but the name). */
const GAP_KINDS = new Set<string>(["table", "view", "materialized_view", "sequence", "package"]);

const NAME_RE = /^[A-Za-z][A-Za-z0-9_$#]*$/;
/** Names of Oracle itself: dictionary views, supplied packages. */
const ORACLE_SUPPLIED =
  /^(DBMS_|UTL_|OWA_|APEX_|CTX_|SDO_|ORD_|XDB_|DBA_|ALL_|USER_|V\$|GV\$|SYS_|HTP$|HTF$|STANDARD$|DICTIONARY$|DICT$|SYS$|SYSTEM$|PLITBLM$|OWA$)/;
const LANGUAGE = new Set(["DUAL"]);
/** Sybase and SQL Server catalog tables and views, and their supplied procedures: the server's own, not the schema's. */
const TSQL_SYSTEM_TABLE =
  /^(SYSOBJECTS|SYSCOLUMNS|SYSINDEXES|SYSCOMMENTS|SYSUSERS|SYSTYPES|SYSDATABASES|SYSPROCESSES|SYSCONSTRAINTS|SYSKEYS|SYSDEPENDS|SYSPROTECTS|SYSREFERENCES|SYSSEGMENTS|SYSLOGINS|SYSCONFIGURES|SYSLOCKS|SYSSERVERS|SYSALTERNATES|SYSLANGUAGES|SYSMESSAGES)$/;
const TSQL_SYSTEM_PROC = /^(SP_|XP_)/;
/** The attributes of a column that a MODIFY restating the type replaces as a block. */
const TYPE_ATTRS = ["data_type", "data_length", "data_precision", "data_scale", "length_semantics", "type_text"];

export interface ResolveStats {
  objects: number;
  /** Defining statements that lost to another file (touches with operation create). */
  duplicates: number;
  invalidNames: string[];
  references: { resolved: number; ignored: number; undefined: number };
  touches: number;
  /** T-SQL: occurrences of EXEC (<expression>), SQL built at run time (gaps of form dynamic_sql). */
  dynamicSql: number;
  /** T-SQL: occurrences of a procedure run through a variable (gaps of form dynamic_call). */
  dynamicCalls: number;
  /** T-SQL: tables an ALTER TABLE names that no file read creates (undefined objects with defined_by alter_only). */
  alterOnly: number;
  /** Renames applied to everything known to come before them. */
  renames: number;
  /** What the scripts took out of the schema, and the removals whose order is not known (ambiguity gaps). */
  removed: {
    objects: number;
    columns: number;
    constraints: number;
    doubts: number;
    /** Statements of scripts on an object or column that is gone, and that nothing else names: not linked. */
    unlinked: number;
  };
}

interface Target {
  key: string;
  type: NodeType;
  /** Relation name, for column resolution. */
  name: string;
}

function getOrSet<K, V extends Map<unknown, unknown>>(m: Map<K, V>, k: K): V {
  let v = m.get(k);
  if (v === undefined) {
    v = new Map() as V;
    m.set(k, v);
  }
  return v;
}

function keyOf(kind: ObjectKind, name: string): string {
  return `${kind === "type_body" ? "object_type" : kind}:${name}`;
}

function parseJson<T>(text: string | null): T | null {
  if (text === null) return null;
  return JSON.parse(text) as T;
}

function put(attrs: Attrs, name: string, v: AttrValue | null | undefined): void {
  if (v === null || v === undefined || v === "") return;
  if (Array.isArray(v) && v.length === 0) return;
  attrs[name] = v;
}

function sitesOf(file: string, lines: string): string {
  return lines
    .split(",")
    .filter((l) => l !== "")
    .map((l) => `${file}:${l}`)
    .join(",");
}

export function resolve(store: Store, o: ResolveOptions): ResolveStats {
  const db = store.db;
  const owner = o.owner;
  const tsql = o.dialect === "tsql";
  const stats: ResolveStats = {
    objects: 0,
    duplicates: 0,
    invalidNames: [],
    references: { resolved: 0, ignored: 0, undefined: 0 },
    touches: 0,
    dynamicSql: 0,
    dynamicCalls: 0,
    alterOnly: 0,
    renames: 0,
    removed: { objects: 0, columns: 0, constraints: 0, doubts: 0, unlinked: 0 },
  };
  const insNode = db.prepare("INSERT OR IGNORE INTO nodes VALUES (?, ?, ?, ?, ?, ?)");
  const insLink = db.prepare("INSERT OR IGNORE INTO links VALUES (?, ?, ?, ?, ?)");
  const insOcc = db.prepare("INSERT INTO occ VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  const node = (key: string, type: NodeType, attrs: Attrs, gap: { reason: string; detail: string } | null = null) =>
    insNode.run(key, type, NODE_ORDER[type] ?? 9, JSON.stringify(attrs), gap?.reason ?? null, gap?.detail ?? null);
  const link = (type: string, source: string, target: string, attrs: Attrs = {}, evidence = "ddl") =>
    insLink.run(type, source, target, JSON.stringify(attrs), evidence);
  const schemaKey = `schema:${owner}`;
  interface IncludeRow {
    file: string;
    as_written: string;
    line: number;
  }
  db.exec("BEGIN");
  const pathOf = includePaths(db, o.schemaDir);
  const order = new ScriptOrder(
    o.schemaDir,
    (db.prepare("SELECT file, as_written, line FROM raw_includes").all() as unknown as IncludeRow[]).map((i) => ({
      from: i.file,
      to: pathOf(i.file, i.as_written).path,
      line: i.line,
    })),
    tsql && o.ordered
      ? new Map(
          (db.prepare("SELECT path, ord FROM files").all() as { path: string; ord: number }[]).map((f) => [
            f.path,
            f.ord,
          ]),
        )
      : null,
  );
  const gone = replay(db, order, tsql);
  stats.renames = gone.renames;
  stats.removed = {
    objects: [...gone.objects.values()].filter((g) => g.created && g.to === null).length,
    columns: [...gone.columns.values()].filter((g) => g.created && g.to === null).length,
    constraints: gone.constraints,
    doubts: gone.doubts.length,
    unlinked: 0,
  };
  /** Why a name that code still uses has no definition: the script that dropped or renamed it. */
  const goneText = (g: Gone): string => `${g.to === null ? "dropped" : `renamed ${g.to}`} by ${at(g.site)}`;

  // --- winners --------------------------------------------------------------------------------------------------
  interface Def {
    id: number;
    kind: ObjectKind;
    name: string;
    file: string;
    file_ord: number;
    line: number;
    end_line: number;
    statement: string;
    attrs: string;
    gap_detail: string | null;
    dead: number;
  }
  const winners = new Map<string, Def>(); // key -> winning def
  const defKey = new Map<number, string>(); // winning def id -> node key
  const typeBodies = new Map<string, Def>(); // object type name -> winning TYPE BODY
  const main = new Map<string, Map<ObjectKind, string>>(); // NAME -> kind -> key
  const publicSynonyms = new Map<string, string>();
  const dupTouches: { file: string; key: string; type: ObjectKind; line: number }[] = [];
  // Oracle: the file of the kind folder named after the object, else the first in path order. T-SQL: the deliveries
  // replay in release order, so the last definition wins (a later CREATE replaces an earlier one).
  const indexTable = new Map<string, string>(); // T-SQL: index name -> table of the latest index of that name
  for (const d of db
    .prepare(
      `SELECT id, kind, name, file, file_ord, line, end_line, statement, attrs, gap_detail, dead FROM defs ORDER BY dead, kind, name, ${
        tsql ? "file_ord DESC, line DESC" : "rank, file_ord, line"
      }`,
    )
    .iterate() as Iterable<Def>) {
    if (tsql && d.kind === "index") {
      // An index name is unique per table in T-SQL, not per database: another table's index of the same name is
      // kept under NAME_TABLE rather than lost.
      const table = String(parseJson<Attrs>(d.attrs)?.table_name ?? "");
      const seen = indexTable.get(d.name);
      if (seen === undefined) indexTable.set(d.name, table);
      else if (seen !== table) d.name = `${d.name}_${table}`;
    }
    const bare = d.name.startsWith("PUBLIC.") ? d.name.slice(7) : d.name;
    if (!NAME_RE.test(bare)) {
      if (stats.invalidNames.length < 20) stats.invalidNames.push(`${d.kind} "${d.name}" in ${d.file}:${d.line}`);
      continue;
    }
    const key = d.kind === "type_body" ? `type_body:${d.name}` : keyOf(d.kind, d.name);
    const w = winners.get(key);
    if (d.dead === 1 && w === undefined) continue; // removed, and created again by no file
    if (w !== undefined) {
      if (w.file !== d.file && d.kind !== "type_body")
        dupTouches.push({ file: d.file, key, type: d.kind, line: d.line });
      continue;
    }
    winners.set(key, d);
    if (d.kind === "type_body") {
      typeBodies.set(d.name, d);
      continue;
    }
    defKey.set(d.id, key);
    if (d.kind === "synonym" && d.name.startsWith("PUBLIC.")) publicSynonyms.set(bare, key);
    else if (d.kind !== "index" && d.kind !== "trigger" && d.kind !== "package_body" && d.kind !== "scheduler_job") {
      const m = getOrSet(main, d.name);
      m.set(d.kind, key);
    }
  }
  stats.duplicates = dupTouches.length;

  // --- columns of relations ---------------------------------------------------------------------------------------
  const columnKeys = new Map<string, Map<string, string>>(); // relation key -> column -> column key
  const nodesMade = new Set<string>();
  const addColumnKey = (relKey: string, rel: string, col: string): string => {
    const m = getOrSet(columnKeys, relKey);
    const k = `column:${rel}.${col}`;
    m.set(col, k);
    return k;
  };

  // --- schema nodes -----------------------------------------------------------------------------------------------
  node(schemaKey, "schema", { name: owner, is_public: false });
  if (publicSynonyms.size > 0) node("schema:PUBLIC", "schema", { name: "PUBLIC", is_public: true });

  // --- file nodes -------------------------------------------------------------------------------------------------
  const filesByLower = new Map<string, string>();
  for (const f of db.prepare("SELECT * FROM files ORDER BY ord").iterate() as Iterable<
    Record<string, string | number | null>
  >) {
    const attrs: Attrs = { path: f.path as string };
    put(attrs, "folder", f.folder as string | null);
    put(attrs, "encoding", f.encoding as string | null);
    put(attrs, "content_hash", f.content_hash as string | null);
    put(attrs, "size", f.size as number | null);
    put(attrs, "statements", f.statements as number | null);
    put(attrs, "unparsed_statements", f.unparsed as number | null);
    put(attrs, "skipped_statements", f.skipped as number | null);
    put(attrs, "sqlplus_commands", f.sqlplus as number | null);
    put(attrs, "header_dbms", f.header_dbms as string | null);
    const gap = f.gap_reason === null ? null : { reason: f.gap_reason as string, detail: f.gap_detail as string };
    node(`file:${f.path}`, "sql_file", attrs, gap);
    filesByLower.set((f.path as string).toLowerCase(), f.path as string);
  }

  // --- comments ---------------------------------------------------------------------------------------------------
  // The comment of the defining file wins; otherwise the last one in path order.
  const commentOf = db.prepare(
    `SELECT text FROM comments WHERE target = ? AND rel = ? AND col IS ? ORDER BY (file = ?) DESC, file_ord DESC, line DESC LIMIT 1`,
  );
  const comment = (target: "table" | "column", rel: string, col: string | null, file: string | null) =>
    (commentOf.get(target, rel, col, file ?? "") as { text: string } | undefined)?.text ?? null;

  // --- object nodes -----------------------------------------------------------------------------------------------
  const consOf = db.prepare(
    "SELECT * FROM cons WHERE (def_id = ? OR (def_id IS NULL AND rel = ?)) ORDER BY def_id IS NULL, file_ord, line",
  );
  const colsOf = db.prepare("SELECT * FROM cols WHERE def_id = ? ORDER BY position");
  const altersOf = db.prepare(
    "SELECT * FROM cols WHERE def_id IS NULL AND rel = ? AND defined_by = 'alter_table' ORDER BY file_ord, line",
  );
  const pkColumns = new Map<string, string[]>(); // table name -> primary key columns
  interface ColRow {
    def_id: number | null;
    rel: string;
    name: string;
    position: number | null;
    defined_by: string;
    statement: string;
    file: string;
    file_ord: number;
    line: number;
    attrs: string;
  }
  // T-SQL: the columns a table has after the last release, by replaying its creations, ADD COLUMN, DROP COLUMN and
  // MODIFY in delivery order. A table created in no file read is replayed from its additions alone.
  const createsOf = db.prepare(
    "SELECT id, file_ord, line FROM defs WHERE kind = 'table' AND name = ? AND dead = 0 ORDER BY file_ord, line",
  );
  const changesOf = db.prepare("SELECT * FROM col_changes WHERE rel = ?");
  const foldColumns = (rel: string, withCreates: boolean): ColRow[] => {
    const events: { ord: number; line: number; rank: number; run: () => void }[] = [];
    const state = new Map<string, ColRow>();
    if (withCreates)
      for (const cd of createsOf.iterate(rel) as Iterable<{ id: number; file_ord: number; line: number }>)
        events.push({
          ord: cd.file_ord,
          line: cd.line,
          rank: 0,
          run: () => {
            state.clear();
            for (const c of colsOf.iterate(cd.id) as Iterable<ColRow>) state.set(c.name, c);
          },
        });
    for (const a of altersOf.iterate(rel) as Iterable<ColRow>)
      events.push({ ord: a.file_ord, line: a.line, rank: 1, run: () => void state.set(a.name, a) });
    for (const ch of changesOf.iterate(rel) as Iterable<{
      name: string;
      action: string;
      attrs: string;
      statement: string;
      file: string;
      file_ord: number;
      line: number;
    }>)
      events.push({
        ord: ch.file_ord,
        line: ch.line,
        rank: 2,
        run: () => {
          const row = state.get(ch.name);
          if (row === undefined) return;
          if (ch.action === "drop") {
            state.delete(ch.name);
            return;
          }
          const merged = parseJson<Attrs>(row.attrs) ?? {};
          const change = parseJson<Attrs>(ch.attrs) ?? {};
          if (change.data_type !== undefined) for (const k of TYPE_ATTRS) delete merged[k];
          state.set(ch.name, {
            ...row,
            attrs: JSON.stringify({ ...merged, ...change }),
            file: ch.file,
            file_ord: ch.file_ord,
            line: ch.line,
            statement: ch.statement,
          });
        },
      });
    events.sort((x, y) => x.ord - y.ord || x.line - y.line || x.rank - y.rank);
    for (const e of events) e.run();
    return [...state.values()];
  };
  // T-SQL: the file of the last change to a table (its CREATE, an ADD, DROP or MODIFY of a column, an added
  // constraint) is the file that defines it.
  const lastChange = db.prepare(
    `SELECT file, file_ord, line, statement FROM (
       SELECT file, file_ord, line, statement FROM cols WHERE def_id IS NULL AND rel = :t AND defined_by = 'alter_table'
       UNION ALL SELECT file, file_ord, line, statement FROM col_changes WHERE rel = :t
       UNION ALL SELECT file, file_ord, line, 'alter table add' AS statement FROM cons WHERE def_id IS NULL AND rel = :t
     ) ORDER BY file_ord DESC, line DESC LIMIT 1`,
  );
  if (tsql) {
    for (const [key, d] of winners) {
      if (d.kind !== "table") continue;
      const last = lastChange.get({ t: d.name }) as
        | { file: string; file_ord: number; line: number; statement: string }
        | undefined;
      if (last === undefined || last.file_ord < d.file_ord || (last.file_ord === d.file_ord && last.line <= d.line))
        continue;
      if (last.file !== d.file) dupTouches.push({ file: d.file, key, type: "table", line: d.line });
      d.file = last.file;
      d.file_ord = last.file_ord;
      d.line = last.line;
      d.statement = last.statement;
    }
    stats.duplicates = dupTouches.length;
  }
  const columnNode = (relKey: string, relType: string, rel: string, c: ColRow, pk: Set<string>) => {
    if (!NAME_RE.test(c.name)) return;
    const key = addColumnKey(relKey, rel, c.name);
    if (nodesMade.has(key)) return;
    nodesMade.add(key);
    const attrs: Attrs = {
      ...(parseJson<Attrs>(c.attrs) ?? {}),
      name: c.name,
      table_name: rel,
      qualified_name: `${rel}.${c.name}`,
    };
    delete attrs.identity;
    if (relType === "table") {
      const inPk = pk.has(c.name);
      attrs.in_primary_key = inPk;
      attrs.nullable = inPk ? false : attrs.nullable !== false;
    }
    put(attrs, "position", c.position);
    attrs.defined_by = c.defined_by;
    attrs.source_file = c.file;
    attrs.start_line = c.line;
    put(attrs, "comment", comment("column", rel, c.name, c.file));
    node(key, "column", attrs);
    link("contains", relKey, key);
    link("defines", `file:${c.file}`, key, { statement: c.statement, start_line: c.line });
  };

  const objectAttrs = (d: Def): Attrs => {
    const attrs: Attrs = {
      ...(parseJson<Attrs>(d.attrs) ?? {}),
      name: d.name.startsWith("PUBLIC.") ? d.name.slice(7) : d.name,
    };
    attrs.source_file = d.file;
    attrs.start_line = d.line;
    return attrs;
  };

  for (const [key, d] of winners) {
    if (d.kind === "type_body") continue;
    stats.objects++;
    const attrs = objectAttrs(d);
    let gap: { reason: string; detail: string } | null = null;
    if (d.kind === "table") {
      const pk = { name: null as string | null, cols: [] as string[] };
      const uniques: string[] = [];
      const checks: string[] = [];
      for (const k of consOf.iterate(d.id, d.name) as Iterable<Record<string, string | null>>) {
        const cols = parseJson<string[]>(k.columns ?? null) ?? [];
        if (k.type === "primary" && pk.cols.length === 0) {
          pk.name = k.name ?? null;
          pk.cols = cols;
        } else if (k.type === "unique") uniques.push(`${k.name ?? "-"}(${cols.join(",")})`);
        else if (k.type === "check") checks.push(`${k.name ?? "-"}: ${k.condition ?? ""}`);
      }
      put(attrs, "primary_key_name", pk.name);
      put(attrs, "primary_key_columns", pk.cols);
      put(attrs, "unique_constraints", uniques);
      put(attrs, "check_constraints", checks);
      if (pk.cols.length > 0) pkColumns.set(d.name, pk.cols);
    }
    if (d.kind === "table" || d.kind === "view" || d.kind === "materialized_view") {
      put(attrs, "comment", comment("table", d.name, null, d.file));
    }
    if (d.kind === "package") attrs.has_body = winners.has(`package_body:${d.name}`);
    if (d.kind === "object_type") attrs.has_body = typeBodies.has(d.name);
    if (d.kind === "package_body" && d.gap_detail !== null) gap = { reason: "parse_failure", detail: d.gap_detail };
    node(key, d.kind, attrs, gap);
    const container = d.kind === "synonym" && d.name.startsWith("PUBLIC.") ? "schema:PUBLIC" : schemaKey;
    link("contains", container, key);
    link("defines", `file:${d.file}`, key, { statement: d.statement, start_line: d.line });
    nodesMade.add(key);
  }

  // Columns: the column list of the defining CREATE, then ALTER TABLE ADD columns the CREATE lacks.
  for (const [key, d] of winners) {
    if (d.kind !== "table" && d.kind !== "view" && d.kind !== "materialized_view") continue;
    const pk = new Set(pkColumns.get(d.name) ?? []);
    if (tsql && d.kind === "table") {
      for (const c of foldColumns(d.name, true)) columnNode(key, d.kind, d.name, c, pk);
      continue;
    }
    for (const c of colsOf.iterate(d.id) as Iterable<ColRow>) columnNode(key, d.kind, d.name, c, pk);
    if (d.kind === "table")
      for (const c of altersOf.iterate(d.name) as Iterable<ColRow>) columnNode(key, d.kind, d.name, c, pk);
  }

  // --- lookups ----------------------------------------------------------------------------------------------------
  const lookup = (name: string, kinds: readonly ObjectKind[]): Target | null => {
    const m = main.get(name);
    if (m === undefined) return null;
    for (const k of kinds) {
      const key = m.get(k);
      if (key !== undefined) return { key, type: k, name };
    }
    return null;
  };
  const relationOf = (key: string): string => key.slice(key.indexOf(":") + 1);

  // Gap nodes: a missing definition of a certain kind, or an undefined name.
  const undefinedNames = new Map<
    string,
    {
      name: string;
      reason: string;
      kinds: Set<string>;
      columns: Set<string>;
      occurrences: number;
      sources: Set<string>;
    }
  >();
  const undefinedTarget = (
    name: string,
    kinds: readonly string[],
    column: string | null,
    occurrences: number,
    source: string,
  ): Target => {
    const parsed = writtenName(name);
    const external = parsed.link !== null || parsed.parts.length > 1 || ORACLE_SUPPLIED.test(parsed.parts[0] as string);
    const key = `undefined:${name}`;
    let u = undefinedNames.get(key);
    if (u === undefined) {
      u = {
        name,
        reason: external ? "external_dependency" : "unresolved_target",
        kinds: new Set(),
        columns: new Set(),
        occurrences: 0,
        sources: new Set(),
      };
      undefinedNames.set(key, u);
    }
    for (const k of kinds) u.kinds.add(k);
    if (column !== null) u.columns.add(column);
    u.occurrences += occurrences;
    if (source !== "") u.sources.add(source);
    return { key, type: "undefined_object", name };
  };
  // T-SQL: tables an ALTER TABLE names that no file read creates. They are undefined objects that carry the columns
  // the alterations touch (defined_by alter_only), not tables with a missing_source gap.
  const alterOnly = new Set<string>();
  const lost = (g: Gone | undefined, verb: string): string =>
    g === undefined ? `no file read ${verb} it` : `it was ${goneText(g)} and no file read ${verb} it after that`;
  const missingObject = (kind: ObjectKind, name: string, why: string): Target => {
    if (tsql && kind === "table" && alterOnly.has(name)) return undefinedTarget(name, ["table"], null, 0, "");
    const key = keyOf(kind, name);
    if (!nodesMade.has(key)) {
      nodesMade.add(key);
      node(
        key,
        kind,
        { name },
        { reason: "missing_source", detail: `${why}, but ${lost(gone.objects.get(key), "creates")}` },
      );
      link("contains", schemaKey, key);
      const m = getOrSet(main, name);
      if (!m.has(kind)) m.set(kind, key);
    }
    return { key, type: kind, name };
  };
  /** An object that is gone and that code still names: the gap says which script took it out. */
  const goneTarget = (
    name: string,
    kinds: readonly ObjectKind[],
    column: string | null,
    occurrences: number,
    source: string,
  ): Target | null => {
    const kind = kinds.find((k) => gone.objects.has(keyOf(k, name)));
    if (kind === undefined) return null;
    if (GAP_KINDS.has(kind)) return missingObject(kind, name, `${source} names ${kind} ${name}`);
    return undefinedTarget(name, [kind], column, occurrences, source);
  };
  /** The column of a relation; a column a table lacks becomes a missing_source column; views give null. */
  const columnOf = (rel: Target, col: string, why: string): string | null => {
    if (!NAME_RE.test(col)) return null;
    const known = columnKeys.get(rel.key)?.get(col);
    if (known !== undefined) return known;
    if (rel.type !== "table" || PSEUDO_COLUMNS.has(col)) return null;
    const key = addColumnKey(rel.key, rel.name, col);
    if (!nodesMade.has(key)) {
      nodesMade.add(key);
      const attrs: Attrs = {
        name: col,
        table_name: rel.name,
        qualified_name: `${rel.name}.${col}`,
        defined_by: "none",
      };
      put(attrs, "comment", comment("column", rel.name, col, null));
      node(key, "column", attrs, {
        reason: "missing_source",
        detail: `${why}, but ${lost(gone.columns.get(`${rel.name}.${col}`), "defines")}`,
      });
      link("contains", rel.key, key);
    }
    return key;
  };

  /** A name in a relation position (FROM, INTO, ...), as written. */
  const resolveRelation = (written: string): Target | "language" | null => {
    const q = writtenName(written);
    let parts = q.parts;
    if (parts.length > 1 && parts[0] === owner) parts = parts.slice(1);
    if (q.link !== null || parts.length > 1) {
      if (parts.length === 2 && parts[0] === "SYS" && LANGUAGE.has(parts[1] as string)) return "language";
      if (parts.length === 2 && parts[0] === "PUBLIC") {
        const k = publicSynonyms.get(parts[1] as string);
        if (k !== undefined) return { key: k, type: "synonym", name: parts[1] as string };
      }
      return null;
    }
    const name = parts[0] as string;
    if (LANGUAGE.has(name)) return "language";
    const own = lookup(name, [...RELATIONS, "synonym", "function"]);
    if (own !== null) return own;
    if (tsql && TSQL_SYSTEM_TABLE.test(name)) return "language";
    const pub = publicSynonyms.get(name);
    if (pub !== undefined) return { key: pub, type: "synonym", name };
    return null;
  };

  // ALTER TABLE ADD on a table created in no file read: the table is a missing_source gap, its added columns are
  // defined (by the ALTER).
  if (tsql) {
    // T-SQL: any ALTER TABLE on a table no file read creates (columns added, dropped or modified, or a constraint).
    const altered = db
      .prepare(
        `SELECT name FROM raw_touches WHERE operation = 'alter' AND kind_hint = 'table'
         UNION SELECT rel FROM cols WHERE def_id IS NULL AND defined_by = 'alter_table'
         UNION SELECT rel FROM col_changes ORDER BY 1`,
      )
      .all() as { name: string }[];
    for (const { name } of altered) {
      const q = writtenName(name);
      if (q.link !== null || q.parts.length !== 1 || !NAME_RE.test(name) || lookup(name, RELATIONS) !== null) continue;
      if (gone.objects.has(`table:${name}`)) continue;
      alterOnly.add(name);
    }
    stats.alterOnly = alterOnly.size;
    const alteredColumns = db.prepare(
      `SELECT name FROM cols WHERE def_id IS NULL AND defined_by = 'alter_table' AND rel = :t
       UNION SELECT name FROM col_changes WHERE rel = :t ORDER BY 1`,
    );
    for (const name of alterOnly)
      for (const c of alteredColumns.all({ t: name }) as { name: string }[])
        undefinedTarget(name, ["table"], c.name, 0, "");
  } else {
    for (const r of db
      .prepare("SELECT DISTINCT rel FROM cols WHERE def_id IS NULL AND defined_by = 'alter_table' ORDER BY rel")
      .iterate() as Iterable<{ rel: string }>) {
      if (!NAME_RE.test(r.rel) || lookup(r.rel, RELATIONS) !== null || gone.objects.has(`table:${r.rel}`)) continue;
      const t = missingObject("table", r.rel, `ALTER TABLE ${r.rel} ADD adds columns to ${r.rel}`);
      for (const c of altersOf.iterate(r.rel) as Iterable<ColRow>) columnNode(t.key, "table", r.rel, c, new Set());
    }
  }

  // --- touches (tool) ---------------------------------------------------------------------------------------------
  const definerOf = (key: string): string | null => {
    const w = winners.get(key);
    return w === undefined ? null : w.file;
  };
  type RawTouch = {
    file: string;
    operation: string;
    kind_hint: string | null;
    name: string;
    col: string | null;
    n: number;
    first_line: number;
    lines: string;
  };
  const touchTarget = (t: RawTouch): Target | null => {
    const q = writtenName(t.name);
    const local = q.link === null && q.parts.length === 1;
    const name = q.parts[q.parts.length - 1] as string;
    if (t.kind_hint !== null) {
      const kind = t.kind_hint as ObjectKind;
      if (kind === "synonym" && t.name.startsWith("PUBLIC.")) {
        const k = publicSynonyms.get(t.name.slice(7));
        return k === undefined
          ? undefinedTarget(t.name, ["synonym"], null, t.n, `file:${t.file}`)
          : { key: k, type: "synonym", name };
      }
      if (!local) return undefinedTarget(t.name, [kind], t.col, t.n, `file:${t.file}`);
      if (kind === "type_body")
        return lookup(name, ["object_type"]) ?? undefinedTarget(name, ["object_type"], null, t.n, `file:${t.file}`);
      const key = keyOf(kind, name);
      if (winners.has(key) || nodesMade.has(key)) return { key, type: kind, name };
      if (kind === "table" && t.operation === "alter") {
        const rel = lookup(name, RELATIONS);
        if (rel !== null) return rel;
      }
      if (tsql && kind === "table" && alterOnly.has(name))
        return undefinedTarget(name, ["table"], t.col, t.n, `file:${t.file}`);
      if (GAP_KINDS.has(kind)) return missingObject(kind, name, `${t.file} runs ${t.operation} on ${kind} ${name}`);
      return undefinedTarget(name, [kind], t.col, t.n, `file:${t.file}`);
    }
    if (!local) return undefinedTarget(t.name, ["table", "view", "synonym"], t.col, t.n, `file:${t.file}`);
    const found =
      lookup(name, MAIN_KINDS) ??
      (publicSynonyms.has(name)
        ? { key: publicSynonyms.get(name) as string, type: "synonym" as NodeType, name }
        : null);
    if (found !== null) return found;
    if (t.operation === "comment") return missingObject("table", name, `${t.file} comments on ${name}`);
    return undefinedTarget(name, ["table", "view", "synonym"], t.col, t.n, `file:${t.file}`);
  };
  /**
   * The key of an object or column a script names and that is gone, or null. What scripts did to it is history: it is
   * linked at the end, to the new name after a rename, or to the gap when code still names it.
   */
  const goneTouch = (t: RawTouch): string | null => {
    const kinds =
      t.kind_hint !== null
        ? [t.kind_hint as ObjectKind]
        : lookup(t.name, MAIN_KINDS) === null && !publicSynonyms.has(t.name)
          ? MAIN_KINDS
          : [];
    const kind = kinds.find((k) => gone.objects.has(keyOf(k, t.name)));
    if (kind !== undefined) return keyOf(kind, t.name);
    return t.col !== null && gone.columns.has(`${t.name}.${t.col}`) ? `column:${t.name}.${t.col}` : null;
  };
  const history: (RawTouch & { key: string })[] = [];
  // Statements that say what kind of object they name go first, so that a missing table is the same node for every
  // statement and every reference that names it.
  for (const t of db
    .prepare("SELECT * FROM raw_touches ORDER BY (kind_hint IS NULL AND operation <> 'comment'), file_ord, first_line")
    .iterate() as Iterable<RawTouch>) {
    if (!NAME_RE.test(writtenName(t.name).parts.at(-1) ?? "")) continue;
    const lostKey = goneTouch(t);
    if (lostKey !== null) {
      history.push({ ...t, key: lostKey });
      continue;
    }
    const obj = touchTarget(t);
    if (obj === null) continue;
    let target = obj.key;
    if (t.col !== null && obj.type !== "undefined_object") {
      const k = RELATIONS.includes(obj.type as ObjectKind)
        ? columnOf(obj, t.col, `${t.file} runs ${t.operation} on ${obj.name}.${t.col}`)
        : null;
      if (k !== null) target = k;
    }
    // COMMENT and ALTER in the file that defines the object are part of its definition, not touches.
    if ((t.operation === "comment" || t.operation === "alter") && definerOf(obj.key) === t.file) continue;
    stats.touches += t.n;
    insOcc.run("touches", `file:${t.file}`, target, t.operation, t.n, t.first_line, sitesOf(t.file, t.lines), "ddl");
  }
  for (const d of dupTouches) {
    const target = d.key;
    insOcc.run("touches", `file:${d.file}`, target, "create", 1, d.line, `${d.file}:${d.line}`, "ddl");
  }

  // --- structural links -------------------------------------------------------------------------------------------
  // Package members: the spec in declaration order, then the body; a body member matches the spec member of the
  // same kind, name and signature (or the only one of that kind and name).
  const memberKey = new Map<number, string>();
  const membersOf = db.prepare("SELECT * FROM members WHERE def_id = ? ORDER BY line, id");
  const memberNames = new Map<string, Map<string, Map<string, string>>>(); // package -> name -> kind -> first key
  for (const [, d] of winners) {
    if (d.kind !== "package" && d.kind !== "package_body") continue;
    if (d.kind === "package_body" && winners.has(`package:${d.name}`)) continue; // handled with its spec
    const spec = d.kind === "package" ? d : null;
    const body = d.kind === "package_body" ? d : (winners.get(`package_body:${d.name}`) ?? null);
    const pkg = d.name;
    type M = {
      id: number;
      kind: "procedure" | "function";
      name: string;
      line: number;
      end_line: number;
      parameters: string;
      signature: string;
      return_type: string | null;
    };
    const specMembers = spec ? ([...membersOf.iterate(spec.id)] as unknown as M[]) : [];
    const bodyMembers = body ? ([...membersOf.iterate(body.id)] as unknown as M[]) : [];
    const ordinals = new Map<string, number>();
    const nextKey = (m: M): { key: string; ordinal: number } => {
      const base = `${m.kind}|${m.name}`;
      const n = ordinals.get(base) ?? 0;
      ordinals.set(base, n + 1);
      return { key: `${m.kind}:${pkg}.${m.name}${n > 0 ? `~${n}` : ""}`, ordinal: n };
    };
    const matched = new Map<number, M>(); // spec member id -> body member
    const used = new Set<number>();
    for (const b of bodyMembers) {
      const same = specMembers.filter((s) => s.kind === b.kind && s.name === b.name && !matched.has(s.id));
      let s = same.find((x) => x.signature === b.signature);
      if (s === undefined) {
        const allSpec = specMembers.filter((x) => x.kind === b.kind && x.name === b.name);
        const allBody = bodyMembers.filter((x) => x.kind === b.kind && x.name === b.name);
        if (allSpec.length === 1 && allBody.length === 1 && same.length === 1) s = same[0];
      }
      if (s !== undefined) {
        matched.set(s.id, b);
        used.add(b.id);
      }
    }
    const emitMember = (m: M, visibility: "public" | "private", def: Def, bodyOf: M | undefined) => {
      const { key, ordinal } = nextKey(m);
      const attrs: Attrs = {
        name: m.name,
        package_name: pkg,
        qualified_name: `${pkg}.${m.name}`,
        signature: m.signature,
        visibility,
        source_file: def.file,
        start_line: m.line,
        end_line: (bodyOf ?? m).end_line,
      };
      if (ordinal > 0) attrs.key_ordinal = ordinal;
      put(attrs, "parameters", parseJson<string[]>(m.parameters));
      if (visibility === "public") attrs.defined_in_body = bodyOf !== undefined;
      if (m.kind === "function") attrs.return_type = m.return_type ?? "";
      node(key, m.kind, attrs);
      nodesMade.add(key);
      memberKey.set(m.id, key);
      if (bodyOf !== undefined) memberKey.set(bodyOf.id, key);
      const container = visibility === "public" ? `package:${pkg}` : `package_body:${pkg}`;
      link("contains", container, key);
      link("defines", `file:${def.file}`, key, { statement: def.statement, start_line: m.line });
      const names = getOrSet(memberNames, pkg);
      const kinds = getOrSet(names, m.name);
      if (!kinds.has(m.kind)) kinds.set(m.kind, key);
    };
    if (spec) for (const s of specMembers) emitMember(s, "public", spec, matched.get(s.id));
    if (body) for (const b of bodyMembers) if (!used.has(b.id)) emitMember(b, "private", body, undefined);
    if (body) {
      const target = spec
        ? { key: `package:${pkg}` }
        : missingObject("package", pkg, `package body ${pkg} implements a package ${pkg}`);
      link("implements_package", `package_body:${pkg}`, target.key);
    }
  }

  // Indexes, triggers, synonyms.
  const indexCols = db.prepare("SELECT * FROM index_cols WHERE def_id = ? ORDER BY position");
  for (const [key, d] of winners) {
    const attrs = parseJson<Attrs>(d.attrs) ?? {};
    if (d.kind === "index") {
      const tableName = String(attrs.table_name ?? "");
      if (!NAME_RE.test(tableName)) {
        link("indexes", key, undefinedTarget(tableName, ["table"], null, 1, key).key);
        continue;
      }
      const rel =
        lookup(tableName, ["table", "materialized_view"]) ??
        missingObject("table", tableName, `index ${d.name} is on ${tableName}`);
      link("indexes", key, rel.key);
      for (const c of indexCols.iterate(d.id) as Iterable<{
        position: number;
        col: string | null;
        descending: number;
      }>) {
        if (c.col === null) continue;
        const colKey = columnOf(rel, c.col, `index ${d.name} covers ${tableName}.${c.col}`);
        if (colKey === null) continue;
        const a: Attrs = { position: c.position };
        if (c.descending) a.descending = true;
        link("indexes_column", key, colKey, a);
      }
    } else if (d.kind === "trigger") {
      const tableName = attrs.table_name === undefined ? null : String(attrs.table_name);
      if (tableName === null) {
        link("trigger_on", key, schemaKey);
        continue;
      }
      const q = writtenName(tableName);
      if (q.parts.length > 1 || q.link !== null) {
        link("trigger_on", key, undefinedTarget(tableName, ["table", "view"], null, 1, key).key);
        continue;
      }
      const viewFirst = attrs.timing === "instead_of";
      const rel =
        lookup(tableName, viewFirst ? ["view", "table", "materialized_view"] : RELATIONS) ??
        missingObject(viewFirst ? "view" : "table", tableName, `trigger ${d.name} fires on ${tableName}`);
      link("trigger_on", key, rel.key);
    } else if (d.kind === "synonym") {
      const q = writtenName(String(attrs.target_name ?? ""));
      let parts = q.parts;
      if (parts.length > 1 && parts[0] === owner) parts = parts.slice(1);
      let target: Target | null = null;
      if (q.link === null && parts.length === 1) target = lookup(parts[0] as string, MAIN_KINDS);
      if (target === null || target.key === key) {
        const name = q.link === null && parts.length === 1 ? (parts[0] as string) : String(attrs.target_name);
        target =
          goneTarget(name, MAIN_KINDS, null, 1, key) ??
          undefinedTarget(
            name,
            ["table", "view", "sequence", "procedure", "function", "package", "synonym"],
            null,
            1,
            key,
          );
      }
      link("synonym_for", key, target.key);
    }
  }

  // Foreign keys (tool) and the naming convention of pilot (inference).
  const fkPairs = new Set<string>();
  const tableTarget = (name: string, why: string): Target | null => {
    if (!NAME_RE.test(name)) return null;
    return lookup(name, ["table"]) ?? missingObject("table", name, why);
  };
  for (const k of db
    .prepare(
      `SELECT c.* FROM cons c WHERE c.type = 'foreign' AND (c.def_id IS NULL OR c.def_id IN (SELECT id FROM defs WHERE kind = 'table'))
       ORDER BY c.file_ord, c.line`,
    )
    .iterate() as Iterable<Record<string, string | number | null>>) {
    if (k.def_id !== null && !defKey.has(k.def_id as number)) continue; // a CREATE that lost to another file
    const src = tableTarget(String(k.rel), `a foreign key of ${k.file} names ${k.rel}`);
    const dst = tableTarget(String(k.ref_table), `foreign key ${k.name ?? ""} of ${k.rel} references ${k.ref_table}`);
    if (src === null || dst === null) continue;
    const cols = parseJson<string[]>(k.columns as string | null) ?? [];
    let refCols = parseJson<string[]>(k.ref_columns as string | null) ?? [];
    if (refCols.length === 0) refCols = pkColumns.get(dst.name) ?? [];
    if (refCols.length !== cols.length) continue;
    cols.forEach((col, n) => {
      const a = columnOf(src, col, `foreign key ${k.name ?? ""} of ${src.name} names ${src.name}.${col}`);
      const b = columnOf(dst, refCols[n] as string, `foreign key ${k.name ?? ""} references ${dst.name}.${refCols[n]}`);
      if (a === null || b === null) return;
      const attrs: Attrs = { basis: "foreign_key" };
      put(attrs, "constraint_name", k.name as string | null);
      put(attrs, "on_delete", k.on_delete as string | null);
      link("column_references", a, b, attrs);
      fkPairs.add(`${a}>${b}`);
    });
  }
  // The column has exactly the name of the single-column primary key of one other table (ISSU_IDEN -> ISSU).
  const byPkName = new Map<string, string[]>();
  for (const [table, cols] of pkColumns) {
    if (cols.length !== 1) continue;
    const list = byPkName.get(cols[0] as string) ?? [];
    list.push(table);
    byPkName.set(cols[0] as string, list);
  }
  const conventionTarget = (col: string): string | null => {
    const tables = byPkName.get(col);
    if (tables === undefined) return null;
    if (tables.length === 1) return tables[0] as string;
    const owners = tables.filter((t) => col.startsWith(`${t}_`));
    return owners.length === 1 ? (owners[0] as string) : null;
  };
  for (const [relKey, cols] of columnKeys) {
    if (!relKey.startsWith("table:")) continue;
    const rel = relationOf(relKey);
    for (const [col, colKey] of cols) {
      const table = conventionTarget(col);
      if (table === null || table === rel) continue;
      const targetKey = columnKeys.get(`table:${table}`)?.get(col);
      if (targetKey === undefined || fkPairs.has(`${colKey}>${targetKey}`)) continue;
      link("column_references", colKey, targetKey, { basis: "naming_convention" }, "names");
    }
  }

  // Includes: START, @ and @@.
  for (const r of db
    .prepare("SELECT * FROM raw_includes ORDER BY rowid")
    .iterate() as unknown as Iterable<IncludeRow>) {
    const p = pathOf(r.file, r.as_written);
    const key = `file:${p.path}`;
    if (!p.exists && !nodesMade.has(key)) {
      nodesMade.add(key);
      node(
        key,
        "sql_file",
        { path: p.path },
        {
          reason: "missing_source",
          detail: `started by ${r.file}:${r.line} as "${r.as_written}", but the file does not exist under ${o.schemaDir}`,
        },
      );
    }
    const attrs: Attrs = { as_written: r.as_written, first_line: r.line };
    if (p.byName) attrs.resolved_by = "unique file name under the DDL root";
    link("includes", `file:${r.file}`, key, attrs);
  }

  // --- names in code (references, inference) -------------------------------------------------------------------------
  // A TYPE BODY speaks for its type; a body whose type was not read names an undefined object type.
  for (const [name, tb] of typeBodies) {
    const typeKey = `object_type:${name}`;
    const spec = winners.get(typeKey);
    if (spec === undefined) {
      undefinedTarget(name, ["object_type"], null, 1, `file:${tb.file}`);
      continue;
    }
    defKey.set(tb.id, typeKey);
    if (spec.file !== tb.file) dupTouches.push({ file: tb.file, key: typeKey, type: "object_type", line: tb.line });
  }
  const sourceKey = (kind: string, id: number, file: string): string | null => {
    if (kind === "file") return `file:${file}`;
    if (kind === "member") return memberKey.get(id) ?? null;
    return defKey.get(id) ?? null;
  };
  const memberTarget = (pkg: string, name: string): Target => {
    const kinds = memberNames.get(pkg)?.get(name);
    if (kinds !== undefined && kinds.size === 1) {
      const [kind, key] = [...kinds][0] as [string, string];
      return { key, type: kind as NodeType, name };
    }
    return { key: `package:${pkg}`, type: "package", name: pkg };
  };
  type Raw = {
    src_kind: string;
    src_id: number;
    form: string;
    a: string;
    b: string | null;
    c: string | null;
    usage: string;
    call: number;
    file: string;
    n: number;
    first_line: number;
    lines: string;
  };
  const dynamicCalls = new Map<string, { variable: string; source: string; occurrences: number }>();
  const dynamicSqls = new Map<string, { source: string; occurrences: number }>();
  /** T-SQL: "DBO.T" names the schema's own T, so an undefined T is one node whichever way it is written. */
  const unowned = (written: string): string => {
    if (!tsql) return written;
    const q = writtenName(written);
    return q.link === null && q.parts.length === 2 && q.parts[0] === owner ? (q.parts[1] as string) : written;
  };
  /**
   * The gap of an object that is gone and that this name means. A script's own query on it is history, linked only
   * when code names it too (code comes first below): null target.
   */
  const goneRef = (written: string, kinds: readonly ObjectKind[], col: string | null, r: Raw, source: string) => {
    const name = unowned(written);
    const kind = kinds.find((k) => gone.objects.has(keyOf(k, name)));
    if (kind === undefined) return null;
    const usage = r.call ? "call" : r.usage;
    if (r.src_kind === "file" && !nodesMade.has(keyOf(kind, name)) && !undefinedNames.has(`undefined:${name}`))
      return { target: null, usage, undefined: false };
    const t = goneTarget(name, [kind], col, r.n, source) as Target;
    return { target: t.key, usage, undefined: true };
  };
  const NAMED_RELATIONS: readonly ObjectKind[] = [...RELATIONS, "synonym"];
  const refTarget = (r: Raw, source: string): { target: string | null; usage: string; undefined: boolean } => {
    const none = { target: null, usage: r.usage, undefined: false };
    const found = (t: Target, usage = r.usage) => ({ target: t.key, usage, undefined: t.type === "undefined_object" });
    // Only a statement that needs the column to exist (a %TYPE, an INSERT column list, an UPDATE SET list) may make a
    // column the DDL lacks a missing_source node; any other TABLE.NAME of code names the relation (a local record
    // named like a table reads the same).
    const structural = r.form === "type_ref" || (r.form === "column" && (r.usage === "insert" || r.usage === "update"));
    const column = (rel: Target, col: string) => {
      if (rel.type === "synonym" || rel.type === "function" || rel.type === "undefined_object") return found(rel);
      const k = structural
        ? columnOf(rel, col, `${source} names ${rel.name}.${col}`)
        : (columnKeys.get(rel.key)?.get(col) ?? null);
      return k === null ? found(rel) : { target: k, usage: r.usage, undefined: false };
    };
    switch (r.form) {
      case "rel": {
        const rel = resolveRelation(r.a);
        if (rel === "language") return none;
        if (rel !== null) return found(rel);
        return (
          goneRef(r.a, NAMED_RELATIONS, null, r, source) ??
          found(undefinedTarget(unowned(r.a), ["table", "view", "synonym"], null, r.n, source))
        );
      }
      case "column": {
        const rel = resolveRelation(r.a);
        if (rel === "language") return none;
        if (rel === null)
          return (
            goneRef(r.a, NAMED_RELATIONS, r.b, r, source) ??
            found(undefinedTarget(unowned(r.a), ["table", "view"], r.b, r.n, source))
          );
        return column(rel, r.b as string);
      }
      case "implicit_column": {
        const rel = resolveRelation(r.a);
        if (rel === null || rel === "language") return none;
        const k = columnKeys.get(rel.key)?.get(r.b as string);
        return k === undefined ? none : { target: k, usage: r.usage, undefined: false };
      }
      case "type_ref":
      case "dotted": {
        let a = r.a;
        let b = r.b;
        let c = r.c;
        if (a === owner && b !== null) {
          a = b;
          b = c;
          c = null;
        }
        if (b === null) {
          const t = lookup(a, MAIN_KINDS);
          return t === null ? none : found(t, r.usage === "select" ? "other" : r.usage);
        }
        const rel = lookup(a, RELATIONS);
        if (rel !== null) return r.call ? none : column(rel, b);
        const pkg = lookup(a, ["package"]);
        if (pkg !== null)
          return found(memberTarget(a, b), r.form === "type_ref" ? "type_ref" : r.call ? "call" : "other");
        const seq = lookup(a, ["sequence"]);
        if (seq !== null) return b === "NEXTVAL" || b === "CURRVAL" ? found(seq, "nextval") : none;
        const other = lookup(a, ["object_type", "synonym"]);
        if (other !== null) return found(other, r.call ? "call" : "other");
        const pub = publicSynonyms.get(a);
        if (pub !== undefined) return found({ key: pub, type: "synonym", name: a }, r.call ? "call" : "other");
        const lostOne = goneRef(
          a,
          r.form === "type_ref" ? MAIN_KINDS : ["package", "sequence", "object_type"],
          b,
          r,
          source,
        );
        if (lostOne !== null) return lostOne;
        if (ORACLE_SUPPLIED.test(a))
          return found(undefinedTarget(a, ["package"], null, r.n, source), r.call ? "call" : "other");
        if (r.form === "type_ref") return found(undefinedTarget(a, ["table", "view"], b, r.n, source));
        return none;
      }
      case "rowtype": {
        const rel = resolveRelation(r.a);
        if (rel === null) return goneRef(r.a, NAMED_RELATIONS, null, { ...r, usage: "rowtype_ref" }, source) ?? none;
        return rel === "language" ? none : found(rel, "rowtype_ref");
      }
      case "call": {
        const t = lookup(r.a, ["procedure", "function", "object_type", "synonym"]);
        if (t !== null) return found(t, "call");
        const pub = publicSynonyms.get(r.a);
        if (pub !== undefined) return found({ key: pub, type: "synonym", name: r.a }, "call");
        const lostOne = goneRef(
          r.a,
          ["procedure", "function", "object_type", "synonym"],
          null,
          { ...r, call: 1 },
          source,
        );
        if (lostOne !== null) return lostOne;
        // A procedure call statement whose routine the DDL lacks (a stub relaying to a versioned body, a routine of
        // another schema): a declared gap, so that the chain of calls stays visible. A call inside an expression is a
        // built-in or a local function and names nothing.
        if (tsql && TSQL_SYSTEM_PROC.test(r.a)) return none; // sp_help, xp_cmdshell: the server's own procedures
        return r.call ? found(undefinedTarget(r.a, ["procedure", "function"], null, r.n, source), "call") : none;
      }
      case "dynamic_call": {
        // EXECUTE @proc: the callee is held in a variable, so no file read tells which procedure runs. The gap is
        // per calling object and variable; the call stays visible and the kernel's reasons have no dynamic_call.
        const key = `undefined:dynamic_call:${source}:@${r.a}`;
        const known = dynamicCalls.get(key);
        if (known === undefined) dynamicCalls.set(key, { variable: r.a, source, occurrences: r.n });
        else known.occurrences += r.n;
        stats.dynamicCalls += r.n;
        return found({ key, type: "undefined_object", name: `@${r.a}` }, "call");
      }
      case "dynamic_sql": {
        // EXEC (<expression>): the SQL is built at run time. One gap per calling object, apart from dynamic_call.
        const key = `undefined:dynamic_sql:${source}`;
        const known = dynamicSqls.get(key);
        if (known === undefined) dynamicSqls.set(key, { source, occurrences: r.n });
        else known.occurrences += r.n;
        stats.dynamicSql += r.n;
        return found({ key, type: "undefined_object", name: "exec(...)" }, "other");
      }
      case "type_name": {
        const t = lookup(r.a, ["object_type"]);
        if (t === null) return goneRef(r.a, ["object_type"], null, { ...r, usage: "other" }, source) ?? none;
        return found(t, "other");
      }
      default:
        return none;
    }
  };
  // Structural names first, so that a missing column they declare is the target of every other name of it. The code of
  // the schema before the queries of the scripts, which alone do not bring back an object that is gone.
  for (const r of db
    .prepare(
      "SELECT * FROM raw_refs ORDER BY (form = 'type_ref' OR (form = 'column' AND usage IN ('insert', 'update'))) DESC, src_kind = 'file', rowid",
    )
    .iterate() as Iterable<Raw>) {
    const source = sourceKey(r.src_kind, r.src_id, r.file);
    if (source === null) continue;
    const t = refTarget(r, source);
    if (t.target === null || t.target === source) {
      stats.references.ignored += r.n;
      continue;
    }
    if (t.undefined) stats.references.undefined += r.n;
    else stats.references.resolved += r.n;
    insOcc.run("references", source, t.target, t.usage, r.n, r.first_line, sitesOf(r.file, r.lines), "names");
  }

  // Derived view columns (inference): a select item names a column the DDL defines, or one that a structural
  // statement declares (a missing_source column); a select list alone never makes a column.
  for (const r of db.prepare("SELECT * FROM raw_derived").iterate() as Iterable<Record<string, string | number>>) {
    const viewKey = defKey.get(r.def_id as number);
    if (viewKey === undefined) continue;
    const colKey = columnKeys.get(viewKey)?.get(String(r.col));
    if (colKey === undefined) continue;
    const rel = resolveRelation(String(r.rel));
    if (rel === "language") continue;
    let target: string | null;
    if (rel === null)
      target = (
        goneTarget(String(r.rel), NAMED_RELATIONS, String(r.src_col), 1, viewKey) ??
        undefinedTarget(String(r.rel), ["table", "view"], String(r.src_col), 1, viewKey)
      ).key;
    else if (rel.type === "synonym" || rel.type === "function") target = null;
    else target = columnKeys.get(rel.key)?.get(String(r.src_col)) ?? null;
    if (target === null || target === colKey) continue;
    link("derived_column", colKey, target, { expression: String(r.expression).slice(0, 1000) }, "names");
  }

  // --- what scripts did to what is gone, and the removals in doubt ---------------------------------------------------
  for (const t of history) {
    const g = gone.objects.get(t.key) ?? gone.columns.get(t.key.slice("column:".length));
    const kind = t.key.slice(0, t.key.indexOf(":"));
    const renamed = g?.to ? (kind === "column" ? `column:${t.name}.${g.to}` : `${kind}:${g.to}`) : null;
    const target = [renamed, t.key, `undefined:${t.name}`].find(
      (k) => k !== null && (nodesMade.has(k) || undefinedNames.has(k)),
    );
    if (target === undefined) {
      stats.removed.unlinked += t.n;
      continue;
    }
    stats.touches += t.n;
    insOcc.run("touches", `file:${t.file}`, target, t.operation, t.n, t.first_line, sitesOf(t.file, t.lines), "ddl");
  }
  const insGap = db.prepare(
    "INSERT INTO link_gaps VALUES ('touches', ?, ?, 'ambiguity', ?) ON CONFLICT DO UPDATE SET detail = substr(detail || '; ' || excluded.detail, 1, 1000)",
  );
  const touched = db.prepare("SELECT 1 FROM occ WHERE type = 'touches' AND source = ? AND target = ?");
  for (const d of gone.doubts) {
    const source = `file:${d.file}`;
    const target = d.target === "column" ? `column:${d.name}.${d.item}` : keyOf(d.kind, d.name);
    // A DROP built at run time is no statement of the script: only its doubt links the script to the object.
    if (d.target === "object" && touched.get(source, target) === undefined)
      insOcc.run("touches", source, target, "drop", 1, d.line, `${d.file}:${d.line}`, "ddl");
    insGap.run(source, target, d.detail);
  }

  // --- undefined names --------------------------------------------------------------------------------------------
  for (const [key, u] of undefinedNames) {
    const attrs: Attrs = { name: u.name, occurrences: u.occurrences, referencing_objects: u.sources.size };
    put(attrs, "expected_kinds", [...u.kinds].sort());
    put(attrs, "referenced_columns", [...u.columns].sort());
    let detail =
      u.reason === "external_dependency"
        ? tsql
          ? `${u.name} belongs to another database, server or owner: outside the schema read`
          : `${u.name} belongs to another owner, a database link or Oracle itself: outside the schema read`
        : `${u.name} is named by ${u.sources.size === 1 ? "one object or file" : `${u.sources.size} objects or files`}, but no file read defines it`;
    const g = [...u.kinds].map((k) => gone.objects.get(`${k}:${u.name}`)).find((x) => x !== undefined);
    if (g !== undefined)
      detail = `${u.name} was ${goneText(g)} and no file read creates it after that; ${u.sources.size === 1 ? "one object or file still names" : `${u.sources.size} objects or files still name`} it`;
    if (tsql && alterOnly.has(u.name) && key === `undefined:${u.name}`) {
      attrs.defined_by = "alter_only";
      attrs.expected_kinds = ["table"];
      detail = `${u.name} is altered by ${u.sources.size === 1 ? "one file" : `${u.sources.size} files`} (alter_only: its columns are those the alterations name), but no file read creates it`;
    }
    node(key, "undefined_object", attrs, { reason: u.reason, detail });
  }
  for (const [key, d] of dynamicSqls) {
    node(
      key,
      "undefined_object",
      { name: "exec(...)", occurrences: d.occurrences, referencing_objects: 1, form: "dynamic_sql" },
      {
        reason: "unresolved_target",
        detail: `dynamic_sql: ${d.source} runs SQL built at run time (EXEC of an expression), which no file read shows`,
      },
    );
  }
  for (const [key, d] of dynamicCalls) {
    node(
      key,
      "undefined_object",
      {
        name: `@${d.variable}`,
        occurrences: d.occurrences,
        referencing_objects: 1,
        expected_kinds: ["function", "procedure"],
        form: "dynamic_call",
      },
      {
        reason: "unresolved_target",
        detail: `dynamic_call: ${d.source} runs the procedure held in the variable @${d.variable}, which is known only at run time`,
      },
    );
  }
  db.exec("COMMIT");
  return stats;
}
