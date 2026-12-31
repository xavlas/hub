// Between the facts and the resolution: what the scripts take out of the schema (DROP, RENAME, ALTER TABLE ... DROP).
// The facts of what is gone leave the store; a removal whose order with the creation is not known removes nothing and
// is returned as a doubt. The rules and their reasons: docs/READER-REPLAY-BRIEF.md.
import type { AttrValue } from "@kanopai/server/contract";
import type { ObjectKind } from "./facts.ts";
import type { ScriptOrder, Site } from "./order.ts";
import type { Store } from "./store.ts";

type Db = Store["db"];

export interface Gone {
  site: Site;
  /** The new name, when it was renamed. */
  to: string | null;
  /** A file read did create it: it is counted as removed, and not only named by a DROP. */
  created: boolean;
}

export interface Doubt {
  /** The script whose removal is in doubt. */
  file: string;
  line: number;
  target: "object" | "column" | "constraint";
  kind: ObjectKind;
  name: string;
  item: string | null;
  detail: string;
}

export interface ReplayResult {
  /** Statements of rename applied. */
  renames: number;
  /** "<kind>:<NAME>" of the objects that are not in the schema any more. */
  objects: Map<string, Gone>;
  /** "<TABLE>.<COLUMN>" of the columns that are not in their table any more. */
  columns: Map<string, Gone>;
  constraints: number;
  doubts: Doubt[];
}

interface Removal {
  target: Doubt["target"];
  kind: ObjectKind | null;
  name: string;
  item: string | null;
  to_name: string | null;
  parent: string | null;
  sure: number;
  file: string;
  line: number;
}

interface Created extends Site {
  id: number;
}

/** Kinds that share the namespace RENAME a TO b works in. */
const RENAMED: readonly ObjectKind[] = ["table", "view", "materialized_view", "sequence", "synonym"];

const RENAMED_SQL = [...RENAMED, "procedure", "function"].map((k) => `'${k}'`).join(", ");

export const at = (s: Site): string => `${s.file}:${s.line}`;

export function replay(db: Db, order: ScriptOrder, tsql: boolean): ReplayResult {
  const out: ReplayResult = { renames: 0, objects: new Map(), columns: new Map(), constraints: 0, doubts: [] };
  out.renames = applyRenames(db, order, tsql);

  /** The removal is known to come after the creation, and the creating file does not state what the object is today. */
  const ends = (c: Site, r: Removal): boolean =>
    r.sure === 1 &&
    order.compare(c, r) === "before" &&
    (c.file === r.file || (!order.isDefinitionFile(c) && !order.installedWithout(c, r)));

  /** Splits the creations into those a removal ends and those that stay, and gives the removals left in doubt. */
  const judge = (creations: readonly Created[], removals: readonly Removal[]) => {
    const ended = creations.filter((c) => removals.some((r) => ends(c, r)));
    const kept = creations.filter((c) => !ended.includes(c));
    const doubts = kept.length === 0 ? [] : removals.filter((r) => !kept.some((c) => order.compare(r, c) === "before"));
    return { ended, kept, doubts };
  };
  const last = (removals: readonly Removal[]): Removal =>
    removals.reduce((a, b) => (order.compare(a, b) === "before" ? b : a));
  const doubt = (r: Removal, kind: ObjectKind, kept: readonly Created[]) => {
    const what = r.target === "object" ? `${kind} ${r.name}` : `${r.target} ${r.item} of table ${r.name}`;
    const act = r.to_name === null ? "drop" : "rename";
    const c = kept[0] as Created;
    const why = !r.sure
      ? "the statement is built at run time or under a condition"
      : order.isDefinitionFile(c)
        ? "that file is named after the object and states what it is today"
        : "no version number, common script or folder order says which comes last";
    out.doubts.push({
      file: r.file,
      line: r.line,
      target: r.target,
      kind,
      name: r.name,
      item: r.item,
      detail: `${act} of ${what} at ${at(r)}, while ${at(c)} creates it: ${why}; it is kept`,
    });
  };

  const removals = db
    .prepare(
      "SELECT target, kind, name, item, to_name, parent, sure, file, line FROM removals ORDER BY file_ord, line, id",
    )
    .all() as unknown as Removal[];
  const kill = db.prepare("UPDATE defs SET dead = 1 WHERE id = ?");
  const end = (c: Created) => kill.run(c.id);

  // --- objects ----------------------------------------------------------------------------------------------------
  const defsOf = db.prepare(
    `SELECT id, file, line, upper(name) AS object, json_extract(attrs, '$.table_name') AS parent FROM defs
     WHERE kind = ? AND name = ? AND dead = 0 ORDER BY rank, file_ord, line`,
  );
  const creationsOf = (kind: string, name: string) =>
    defsOf.all(kind, name) as unknown as (Created & { parent: string | null })[];
  const additionsOf = db.prepare(
    "SELECT id, file, line FROM cols WHERE def_id IS NULL AND defined_by = 'alter_table' AND rel = ? ORDER BY file_ord, line",
  );
  const byObject = new Map<string, { kind: ObjectKind; name: string; removals: Removal[] }>();
  const about = (kind: ObjectKind, r: Removal) => {
    const key = `${kind}:${r.name}`;
    const e = byObject.get(key) ?? { kind, name: r.name, removals: [] };
    e.removals.push(r);
    byObject.set(key, e);
  };
  for (const r of removals) {
    if (r.target !== "object") continue;
    if (r.kind === null) for (const k of RENAMED) about(k, r);
    else about(r.kind, r);
    if (r.kind === "package") about("package_body", r);
    if (r.kind === "object_type") about("type_body", r);
  }
  const dependents = db.prepare(
    `SELECT id, kind, name, file, line, upper(name) AS object FROM defs
     WHERE kind IN ('index', 'trigger') AND dead = 0 AND json_extract(attrs, '$.table_name') = ? ORDER BY file_ord, line`,
  );
  const gone = (key: string, r: Removal, created: boolean) => {
    if (!out.objects.has(key)) out.objects.set(key, { site: r, to: r.to_name, created });
  };
  for (const [key, e] of byObject) {
    const all = creationsOf(e.kind, e.name);
    if (all.length === 0) {
      // Named by a DROP and created by no file read. A table that a script still alters is one the files lack.
      const sure = e.removals.filter((x) => x.sure === 1);
      if (sure.length === 0) continue;
      const r = last(sure);
      const altered =
        e.kind === "table" &&
        (additionsOf.all(e.name) as unknown as Created[]).some((c) => !e.removals.some((x) => ends(c, x)));
      // RENAME a TO b does not say the kind: the object now named b does.
      const known = r.kind === e.kind || (r.to_name !== null && creationsOf(e.kind, r.to_name).length > 0);
      if (known && !altered) gone(key, r, false);
      continue;
    }
    // A T-SQL index name is unique per table: a DROP INDEX speaks of the index of its table.
    const tables = new Set(all.map((c) => c.parent));
    const parts = tsql && e.kind === "index" && tables.size > 1 ? [...tables] : [null];
    let kept = 0;
    for (const table of parts) {
      const creations = table === null ? all : all.filter((c) => c.parent === table);
      const mine = e.removals
        .filter((r) => r.parent === null || creations.some((c) => c.parent === r.parent))
        .map((r) => (table !== null && r.parent === null ? { ...r, sure: 0 } : r));
      const j = judge(creations, mine);
      j.ended.forEach(end);
      kept += j.kept.length;
      for (const r of j.doubts) doubt(r, e.kind, j.kept);
      if (!["table", "view", "materialized_view"].includes(e.kind) || j.ended.length === 0) continue;
      // What the table held goes with it: its indexes, its triggers, and what was added to it before.
      const drops = mine.filter((r) => r.to_name === null);
      for (const d of dependents.all(e.name) as unknown as (Created & { kind: ObjectKind; name: string })[]) {
        const r = j.kept.length === 0 ? drops.at(-1) : drops.find((x) => ends(d, x));
        if (r === undefined) continue;
        end(d);
        if (creationsOf(d.kind, d.name).length === 0) gone(`${d.kind}:${d.name}`, r, true);
      }
      if (e.kind !== "table") continue;
      for (const t of ["cols", "cons"]) {
        const del = db.prepare(`DELETE FROM ${t} WHERE id = ?`);
        const rows = db.prepare(`SELECT id, file, line FROM ${t} WHERE def_id IS NULL AND rel = ?`).all(e.name);
        for (const a of rows as unknown as Created[])
          if (j.kept.length === 0 || drops.some((x) => ends(a, x))) del.run(a.id);
      }
    }
    if (kept === 0) gone(key, last(e.removals), true);
  }

  // --- columns and constraints of the tables that stay -------------------------------------------------------------
  const winner = db.prepare(
    `SELECT id, file, line FROM defs WHERE kind = 'table' AND name = ? AND dead = 0 ORDER BY ${
      tsql ? "file_ord DESC, line DESC" : "rank, file_ord, line"
    } LIMIT 1`,
  );
  const items = new Map<string, Removal[]>();
  for (const r of removals)
    if (r.target !== "object" && r.item !== null) {
      const key = JSON.stringify([r.target, r.name, r.item]);
      items.set(key, [...(items.get(key) ?? []), r]);
    }
  const columnsOf = db.prepare(
    `SELECT id, file, line, CASE WHEN def_id IS NULL THEN NULL ELSE rel END AS object FROM cols
     WHERE rel = :rel AND name = :item AND (def_id = :def OR (def_id IS NULL AND defined_by = 'alter_table'))`,
  );
  const constraintsOf = db.prepare(
    `SELECT id, file, line, CASE WHEN def_id IS NULL THEN NULL ELSE rel END AS object FROM cons
     WHERE rel = :rel AND (def_id = :def OR def_id IS NULL)
       AND (name = :item OR (:item = 'PRIMARY KEY' AND type = 'primary')
         OR (type = 'unique' AND :item = 'UNIQUE(' || (SELECT group_concat(value, ',') FROM json_each(columns)) || ')'))`,
  );
  for (const [key, list] of items) {
    const [target, rel, item] = JSON.parse(key) as [Doubt["target"], string, string];
    if (tsql && target === "column") continue; // folded with the additions and the MODIFYs (resolve.ts)
    const def = (winner.get(rel) as { id: number } | undefined)?.id ?? -1;
    const rows = (target === "column" ? columnsOf : constraintsOf).all({ rel, item, def }) as unknown as (Created & {
      object: string | null;
    })[];
    const creations = rows.map(({ object, ...c }) => (object === null ? c : { ...c, object }));
    const j = judge(creations, list);
    const del = db.prepare(`DELETE FROM ${target === "column" ? "cols" : "cons"} WHERE id = ?`);
    for (const c of j.ended) del.run(c.id);
    for (const r of j.doubts) doubt(r, "table", j.kept);
    if (target === "constraint") out.constraints += j.ended.length;
    else if (j.kept.length === 0) {
      const r = last(list);
      out.columns.set(`${rel}.${item}`, { site: r, to: r.to_name, created: creations.length > 0 });
    }
  }
  return out;
}

interface RenameRow {
  file: string;
  file_ord: number;
  line: number;
  kind: "object" | "index" | "trigger" | "column";
  tbl: string | null;
  old_name: string;
  new_name: string;
}

/** The renames in the order they run; those whose order is not known keep the order of the files. */
function inOrder(rows: readonly RenameRow[], order: ScriptOrder): RenameRow[] {
  const left = [...rows];
  const out: RenameRow[] = [];
  while (left.length > 0) {
    const k = left.findIndex((r) => !left.some((x) => x !== r && order.compare(x, r) === "before"));
    out.push(...left.splice(Math.max(k, 0), 1));
  }
  return out;
}

/**
 * The object or column is renamed in every fact known to come before the statement (the later ones already use the new
 * name), so that the replay ends with the names the last script leaves. T-SQL: before in delivery order. A definition
 * file keeps the name it states.
 */
function applyRenames(db: Db, order: ScriptOrder, tsql: boolean): number {
  const read = db
    .prepare("SELECT r.*, f.path AS file FROM renames r JOIN files f ON f.ord = r.file_ord ORDER BY r.file_ord, r.line")
    .all() as unknown as RenameRow[];
  if (read.length === 0) return 0;
  const rows = tsql ? read : inOrder(read, order);
  const paths = new Map<number, string>();
  for (const f of db.prepare("SELECT ord, path FROM files").all() as { ord: number; path: string }[])
    paths.set(f.ord, f.path);
  let current = rows[0] as RenameRow;
  db.function("known_before", (ord, line, object) => {
    if (tsql) return (Number(ord) - current.file_ord || Number(line) - current.line) < 0 ? 1 : 0;
    const c: Site = { file: paths.get(Number(ord)) as string, line: Number(line) };
    if (object !== null) c.object = String(object).toUpperCase();
    if (order.compare(c, current) !== "before") return 0;
    return c.file === current.file || (!order.isDefinitionFile(c) && !order.installedWithout(c, current)) ? 1 : 0;
  });
  const run = (sql: string, p: Record<string, string | number>) => {
    const used = Object.fromEntries(Object.entries(p).filter(([k]) => new RegExp(`:${k}\\b`).test(sql)));
    return db.prepare(sql).run(used);
  };
  const swap = (json: string | null, from: string, to: string): string | null =>
    json === null ? null : JSON.stringify((JSON.parse(json) as string[]).map((x) => (x === from ? to : x)));
  /** object: SQL of the name of the object the row defines, "NULL" for a row that only alters or names it. */
  const before = (object: string, line = "line") => `known_before(file_ord, ${line}, ${object})`;
  const ofDef = "CASE WHEN def_id IS NULL THEN NULL ELSE rel END";
  for (const r of rows) {
    current = r;
    const p = { old: r.old_name, new: r.new_name, t: r.tbl ?? "" };
    if (r.kind === "index" || r.kind === "trigger") {
      run(`UPDATE defs SET name = :new WHERE name = :old AND kind = '${r.kind}' AND ${before("name")}`, p);
      continue;
    }
    if (r.kind === "object") {
      // What had the new name before the rename is gone, or the rename would have failed.
      run(`UPDATE defs SET dead = 1 WHERE name = :new AND kind IN (${RENAMED_SQL}) AND ${before("name")}`, p);
      for (const table of ["cols", "cons"])
        run(`DELETE FROM ${table} WHERE def_id IS NULL AND rel = :new AND ${before("NULL")}`, p);
      run(`DELETE FROM col_changes WHERE rel = :new AND ${before("NULL")}`, p);
      run(`DELETE FROM removals WHERE name = :new AND ${before("NULL")}`, p);
      run(
        `UPDATE defs SET name = :new WHERE name = :old AND dead = 0 AND kind IN (${RENAMED_SQL}) AND ${before("name")}`,
        p,
      );
      for (const table of ["cols", "cons"])
        run(`UPDATE ${table} SET rel = :new WHERE rel = :old AND ${before(ofDef)}`, p);
      run(`UPDATE col_changes SET rel = :new WHERE rel = :old AND ${before("NULL")}`, p);
      run(`UPDATE cons SET ref_table = :new WHERE ref_table = :old AND ${before("NULL")}`, p);
      run(`UPDATE comments SET rel = :new WHERE rel = :old AND ${before("NULL")}`, p);
      run(`UPDATE removals SET name = :new WHERE name = :old AND ${before("NULL")}`, p);
      run(`UPDATE raw_touches SET name = :new WHERE name = :old AND ${before("NULL", "first_line")}`, p);
      run(
        `UPDATE defs SET attrs = json_set(attrs, '$.table_name', :new) WHERE kind = 'index' AND json_extract(attrs, '$.table_name') = :old AND ${before("NULL")}`,
        p,
      );
      continue;
    }
    run(`UPDATE cols SET name = :new WHERE rel = :t AND name = :old AND ${before(ofDef)}`, p);
    run(`UPDATE col_changes SET name = :new WHERE rel = :t AND name = :old AND ${before("NULL")}`, p);
    run(
      `UPDATE removals SET item = :new WHERE target = 'column' AND name = :t AND item = :old AND ${before("NULL")}`,
      p,
    );
    run(`UPDATE comments SET col = :new WHERE rel = :t AND col = :old AND ${before("NULL")}`, p);
    run(
      `UPDATE index_cols SET col = :new WHERE col = :old AND def_id IN (SELECT id FROM defs WHERE kind = 'index' AND json_extract(attrs, '$.table_name') = :t AND ${before("NULL")})`,
      p,
    );
    for (const k of db
      .prepare(
        `SELECT id, columns, ref_columns, rel, ref_table FROM cons WHERE (rel = :t OR ref_table = :t) AND ${before("NULL")}`,
      )
      .all({ t: p.t }) as {
      id: number;
      columns: string | null;
      ref_columns: string | null;
      rel: string;
      ref_table: string | null;
    }[]) {
      db.prepare("UPDATE cons SET columns = ?, ref_columns = ? WHERE id = ?").run(
        k.rel === p.t ? swap(k.columns, p.old, p.new) : k.columns,
        k.ref_table === p.t ? swap(k.ref_columns, p.old, p.new) : k.ref_columns,
        k.id,
      );
    }
    for (const d of db
      .prepare(
        `SELECT id, attrs FROM defs WHERE kind = 'index' AND json_extract(attrs, '$.table_name') = :t AND ${before("NULL")}`,
      )
      .all({ t: p.t }) as { id: number; attrs: string }[]) {
      const attrs = JSON.parse(d.attrs) as Record<string, AttrValue>;
      if (Array.isArray(attrs.columns))
        attrs.columns = JSON.parse(swap(JSON.stringify(attrs.columns), p.old, p.new) as string);
      db.prepare("UPDATE defs SET attrs = ? WHERE id = ?").run(JSON.stringify(attrs), d.id);
    }
  }
  return rows.length;
}
