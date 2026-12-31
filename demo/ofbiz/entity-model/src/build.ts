// The delta of database@1.1.0 for an OFBiz entity model: an entity is a table, a field a column, a relation one
// column_references link per key-map, a view entity a view with its aliases as columns and a references link to each
// member entity (catalog/database/1.1.0.yaml). Keys keep the OFBiz names (table:OrderHeader, column:OrderHeader.orderId);
// the SQL names OFBiz derives from them are an attribute. What the model names and no file defines is a declared gap
// under the same key, with the name kept.
import type {
  AttrValue,
  DeltaItem,
  EvidenceInput,
  GapDeclaration,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
} from "@kanopai/server/contract";
import type { EntityDef, FieldDef, RelationDef, ViewDef } from "./model.ts";
import type { Model, SqlType } from "./reader.ts";

export const ONTOLOGY_REF = "database@1.1.0";
export const TOOL_NAME = "kanopai-ofbiz-entity-model";
export const TOOL_VERSION = "0.1.0";

/** What the ontology accepts in a key (catalog/database/1.1.0.yaml natural_key patterns). */
const NAME = /^[A-Za-z][A-Za-z0-9_$#]*$/;
const MAX_SITES = 8;
const MAX_JOINS = 100;

type Attrs = Record<string, AttrValue>;

export interface BuildInput {
  model: Model;
  app: string;
  repo: string;
  /** Name of the schema node: the owner the OFBiz tables are created under. */
  owner: string;
  graph: string;
  runId: string;
  rev: string;
  onBehalfOf: string | null;
}

export interface ModelCounts {
  components: number;
  componentsWithModel: number;
  modelFiles: number;
  modelFilesMissing: number;
  entities: number;
  fields: number;
  /** Fields added by an extend-entity (included in fields). */
  fieldsExtended: number;
  extendsApplied: number;
  extendsUnresolved: number;
  /** Fields an extend-entity declares that the entity already had: the entity's own is kept. */
  fieldsDuplicated: number;
  /** Fields whose logical type is not in the field type file: they keep the logical type. */
  typesUnmapped: Record<string, number>;
  fieldsTypeMapped: number;
  relationsOne: number;
  relationsOneNofk: number;
  /** Relations of type many: the reverse side of a one, not written. */
  relationsManySkipped: number;
  relationsOther: number;
  relationsUnreadable: number;
  /** column_references links written (one per key-map pair). */
  relationLinks: number;
  relationPairsDuplicated: number;
  views: number;
  viewColumns: number;
  viewColumnsFromAliasAll: number;
  viewReferences: number;
  derivedColumns: number;
  viewRelationsSkipped: number;
  aliasUnresolved: number;
  duplicateEntities: number;
  skippedNames: number;
  gapTables: number;
  gapColumns: number;
  items: number;
  nodes: Record<string, number>;
  links: Record<string, number>;
  /** Gap reasons of nodes and links together. */
  gaps: Record<string, number>;
}

export interface BuildResult {
  header: SubmissionHeader;
  items: DeltaItem[];
  counts: ModelCounts;
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** How OFBiz writes a Java name as a SQL name (ModelUtil.javaNameToDbName): orderHeader -> ORDER_HEADER. */
export function sqlNameOf(name: string): string {
  let out = "";
  for (let i = 0; i < name.length; i++) {
    const c = name.charAt(i);
    if (i > 0 && c >= "A" && c <= "Z") out += "_";
    out += c.toUpperCase();
  }
  return out;
}

const upperFirst = (s: string) => (s === "" ? s : s.charAt(0).toUpperCase() + s.slice(1));

function put(attrs: Attrs, name: string, value: AttrValue | null | undefined): void {
  if (value !== null && value !== undefined && value !== "") attrs[name] = value;
}

interface ViewColumn {
  name: string;
  /** Member entity and field the column selects, when it is a plain column reference. */
  base: { entity: string; field: string } | null;
  func: string | null;
  complex: boolean;
  logical: string | null;
  line: number;
  fromAll: boolean;
}

function emptyCounts(): ModelCounts {
  return {
    components: 0,
    componentsWithModel: 0,
    modelFiles: 0,
    modelFilesMissing: 0,
    entities: 0,
    fields: 0,
    fieldsExtended: 0,
    extendsApplied: 0,
    extendsUnresolved: 0,
    fieldsDuplicated: 0,
    typesUnmapped: {},
    fieldsTypeMapped: 0,
    relationsOne: 0,
    relationsOneNofk: 0,
    relationsManySkipped: 0,
    relationsOther: 0,
    relationsUnreadable: 0,
    relationLinks: 0,
    relationPairsDuplicated: 0,
    views: 0,
    viewColumns: 0,
    viewColumnsFromAliasAll: 0,
    viewReferences: 0,
    derivedColumns: 0,
    viewRelationsSkipped: 0,
    aliasUnresolved: 0,
    duplicateEntities: 0,
    skippedNames: 0,
    gapTables: 0,
    gapColumns: 0,
    items: 0,
    nodes: {},
    links: {},
    gaps: {},
  };
}

export function buildHeader(input: BuildInput, counts: ModelCounts): SubmissionHeader {
  const m = input.model;
  const partial = counts.modelFilesMissing > 0;
  const header: SubmissionHeader = {
    graph: input.graph,
    ontology: ONTOLOGY_REF,
    title: `OFBiz entity model of ${input.app}: ${counts.entities} entities and ${counts.views} view entities of ${counts.componentsWithModel} components (snapshot ${m.snapshot.slice(0, 12)})`,
    scope: [`application:${input.app}`, `repository:${input.repo}`],
    perimeter: {
      covers: `Every entity-resource of type model declared by the ${counts.components} ofbiz-component.xml files under applications/, framework/ and plugins/ of repository:${input.repo} (${counts.modelFiles} files read, ${counts.modelFilesMissing} declared and absent): entity, view-entity and extend-entity`,
      excludes: [
        "entity-resource of type data and eca (seed and demo data, entity ECA rules)",
        "relations of type many (joins on a shared field name: the foreign key, when there is one, is the one declared on the other entity) and the relations declared on view entities, counted and not written",
        "indexes, the description elements, entity-condition of view entities and function aliases' base columns",
        `the field types of databases other than the one ${m.fieldTypeFile} describes${m.fieldTypeFileFound ? "" : " (that file was not found: every field keeps its logical type)"}`,
        "what the Java and Groovy code adds at run time (the entity engine reads this model, nothing here is executed)",
      ],
      depth:
        "entities as tables with their fields as columns (logical type and SQL type), primary keys, one and one-nofk relations as column_references per key-map, extend-entity folded into the entity, view entities as views with their aliases as columns, a references link to each member entity and the view-links as an attribute",
      coverage: partial ? "partial" : "complete",
    },
    replace_scope: "graph",
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: input.runId },
  };
  if (input.onBehalfOf !== null) header.on_behalf_of = { person: input.onBehalfOf };
  return header;
}

export function buildDelta(input: BuildInput): BuildResult {
  const { model } = input;
  const counts = emptyCounts();
  counts.components = model.components.length;
  counts.componentsWithModel = model.components.filter((c) => c.resources.length > 0).length;
  counts.modelFiles = model.stats.modelFilesRead;
  counts.modelFilesMissing = model.stats.modelFilesMissing;
  counts.duplicateEntities = model.duplicates.length;

  const uri = `kanopai-ofbiz-entity-model:${input.runId}?rev=${input.rev}`;
  const nodes: UpsertNodeItem[] = [];
  const links: UpsertLinkItem[] = [];
  const linkKeys = new Set<string>();
  const nodeKeys = new Set<string>();
  const evidence = (cite: string, family: "tool" | "inference", note?: string): EvidenceInput[] => [
    { family, target: { uri }, citation: cite, ...(note ? { note } : {}) },
  ];

  const addNode = (key: string, type: string, attributes: Attrs, cite: string, gap?: GapDeclaration): void => {
    if (nodeKeys.has(key)) return;
    nodeKeys.add(key);
    const item: UpsertNodeItem = { op: "upsert_node", key, type, attributes, evidence: evidence(cite, "tool") };
    if (gap) item.gap = gap;
    nodes.push(item);
  };
  const addLink = (
    type: string,
    source: string,
    target: string,
    attributes: Attrs,
    cite: string,
    opts: { family?: "tool" | "inference"; note?: string; gap?: GapDeclaration } = {},
  ): boolean => {
    const key = `${type}|${source}|${target}`;
    if (linkKeys.has(key)) return false;
    linkKeys.add(key);
    const item: UpsertLinkItem = {
      op: "upsert_link",
      type,
      source: { key: source },
      target: { key: target },
      evidence: evidence(cite, opts.family ?? "tool", opts.note),
    };
    if (Object.keys(attributes).length > 0) item.attributes = attributes;
    if (opts.gap) item.gap = opts.gap;
    links.push(item);
    return true;
  };

  // Entities with the extend-entity folded in; the model's own objects stay untouched.
  const entities = new Map<string, EntityDef>();
  for (const [name, e] of model.entities) {
    if (!NAME.test(name)) {
      counts.skippedNames++;
      continue;
    }
    entities.set(name, {
      ...e,
      fields: [...e.fields],
      primaryKey: [...e.primaryKey],
      relations: [...e.relations],
      extendedBy: [],
    });
  }
  const views = new Map<string, ViewDef>();
  for (const [name, v] of model.views) {
    if (!NAME.test(name)) counts.skippedNames++;
    else views.set(name, v);
  }

  const gapTables = new Map<string, string>();
  /** Declares an entity the model names and no file defines; the first citation is its evidence. */
  const gapTable = (name: string, cite: string, why: string): string => {
    const key = `table:${name}`;
    if (!gapTables.has(name)) {
      gapTables.set(name, key);
      counts.gapTables++;
      addNode(key, "table", { name }, cite, {
        reason: "unresolved_target",
        detail: `${why}; no entity-resource read defines ${name}`,
      });
      addLink("contains", schemaKey, key, {}, cite);
    }
    return key;
  };

  const schemaKey = `schema:${input.owner}`;
  const firstFile = model.components.flatMap((c) => c.resources).find((r) => r.present)?.path ?? "ofbiz-component.xml";
  addNode(schemaKey, "schema", { name: input.owner, is_public: false }, `${firstFile}:1`);

  // --- extend-entity ----------------------------------------------------------------------------------------------
  for (const x of model.extensions) {
    const target = entities.get(x.entity);
    const cite = `${x.path}:${x.line}`;
    if (target === undefined) {
      counts.extendsUnresolved++;
      if (!views.has(x.entity) && NAME.test(x.entity)) {
        gapTable(x.entity, cite, `extend-entity ${x.entity} of component ${x.component} names an entity`);
      }
      continue;
    }
    counts.extendsApplied++;
    const known = new Set(target.fields.map((f) => f.name));
    for (const f of x.fields) {
      if (known.has(f.name)) {
        counts.fieldsDuplicated++;
        continue;
      }
      known.add(f.name);
      target.fields.push(f);
      counts.fieldsExtended++;
    }
    for (const p of x.primaryKey) if (!target.primaryKey.includes(p)) target.primaryKey.push(p);
    target.relations.push(...x.relations);
    if (!target.extendedBy.includes(x.component)) target.extendedBy.push(x.component);
  }

  // --- types -------------------------------------------------------------------------------------------------------
  const typeAttrs = (logical: string, count = true): Attrs => {
    const attrs: Attrs = {};
    put(attrs, "logical_type", logical);
    const sql: SqlType | undefined = model.fieldTypes.get(logical);
    if (sql === undefined) {
      if (count) counts.typesUnmapped[logical] = (counts.typesUnmapped[logical] ?? 0) + 1;
      put(attrs, "data_type", logical);
      return attrs;
    }
    if (count) counts.fieldsTypeMapped++;
    attrs.data_type = sql.base;
    if (sql.length !== undefined) attrs.data_length = sql.length;
    if (sql.precision !== undefined) attrs.data_precision = sql.precision;
    if (sql.scale !== undefined) attrs.data_scale = sql.scale;
    attrs.type_text = sql.text;
    return attrs;
  };

  // --- views: the columns, computed before any relation looks for one --------------------------------------------
  const columnsOfView = new Map<string, ViewColumn[]>();
  const computing = new Set<string>();
  const viewColumns = (name: string): ViewColumn[] => {
    const known = columnsOfView.get(name);
    if (known !== undefined) return known;
    const view = views.get(name);
    if (view === undefined || computing.has(name)) return [];
    computing.add(name);
    const memberOf = (alias: string) => view.members.find((m) => m.alias === alias);
    const logicalOf = (entity: string, field: string): string | null => {
      const e = entities.get(entity);
      if (e !== undefined) return e.fields.find((f) => f.name === field)?.type ?? null;
      return viewColumns(entity).find((c) => c.name === field)?.logical ?? null;
    };
    const explicit = new Set<string>();
    for (const a of view.aliases) if (a.kind === "alias") explicit.add(a.name);
    const out: ViewColumn[] = [];
    const seen = new Set<string>();
    for (const a of view.aliases) {
      if (a.kind === "alias") {
        if (seen.has(a.name)) continue;
        seen.add(a.name);
        const member = memberOf(a.alias);
        if (member === undefined && !a.complex) counts.aliasUnresolved++;
        out.push({
          name: a.name,
          base: member === undefined || a.complex ? null : { entity: member.entity, field: a.field },
          func: a.func,
          complex: a.complex,
          logical: member === undefined || a.complex || a.func !== null ? null : logicalOf(member.entity, a.field),
          line: a.line,
          fromAll: false,
        });
        continue;
      }
      const member = memberOf(a.alias);
      if (member === undefined) {
        counts.aliasUnresolved++;
        continue;
      }
      const source = entities.has(member.entity)
        ? (entities.get(member.entity) as EntityDef).fields.map((f) => ({
            field: f.name,
            logical: f.type as string | null,
          }))
        : views.has(member.entity)
          ? viewColumns(member.entity).map((c) => ({ field: c.name, logical: c.logical }))
          : [];
      for (const s of source) {
        if (a.exclude.includes(s.field)) continue;
        const columnName = a.prefix === null ? s.field : a.prefix + upperFirst(s.field);
        if (explicit.has(columnName) || seen.has(columnName)) continue;
        seen.add(columnName);
        out.push({
          name: columnName,
          base: { entity: member.entity, field: s.field },
          func: null,
          complex: false,
          logical: s.logical,
          line: a.line,
          fromAll: true,
        });
      }
    }
    computing.delete(name);
    columnsOfView.set(name, out);
    return out;
  };
  for (const name of views.keys()) viewColumns(name);

  // --- columns of a relation, gap columns for what a relation names and the relation lacks -------------------------
  const columnKeys = new Map<string, Map<string, string>>();
  const columnSet = (rel: string): Map<string, string> => {
    let s = columnKeys.get(rel);
    if (s === undefined) {
      s = new Map();
      columnKeys.set(rel, s);
    }
    return s;
  };
  /** The column key of rel.field; a column the relation lacks (or a relation nobody defines) is a declared gap. */
  const columnRef = (rel: string, field: string, cite: string, why: string): { key: string; gap: boolean } | null => {
    if (!NAME.test(field)) return null;
    const known = columnSet(rel).get(field);
    if (known !== undefined) return { key: known, gap: gapColumnKeys.has(known) };
    const relKey = entities.has(rel) ? `table:${rel}` : views.has(rel) ? `view:${rel}` : gapTable(rel, cite, why);
    const key = `column:${rel}.${field}`;
    columnSet(rel).set(field, key);
    gapColumnKeys.add(key);
    counts.gapColumns++;
    addNode(
      key,
      "column",
      { name: field, table_name: rel, qualified_name: `${rel}.${field}`, defined_by: "none" },
      cite,
      { reason: "unresolved_target", detail: `${why}; ${rel} has no field ${field}` },
    );
    addLink("contains", relKey, key, {}, cite);
    return { key, gap: true };
  };
  const gapColumnKeys = new Set<string>();

  // --- tables and their columns ---------------------------------------------------------------------------------
  for (const e of [...entities.values()].sort((a, b) => compare(a.name, b.name))) {
    counts.entities++;
    const key = `table:${e.name}`;
    const cite = `${e.path}:${e.line}`;
    const attrs: Attrs = { name: e.name, source_file: e.path, start_line: e.line };
    put(attrs, "package_name", e.packageName);
    put(attrs, "title", e.title);
    attrs.component = e.component;
    attrs.sql_name = e.tableName === null ? sqlNameOf(e.name) : e.tableName.toUpperCase();
    if (e.primaryKey.length > 0) attrs.primary_key_columns = e.primaryKey;
    if (e.extendedBy.length > 0) attrs.extended_by = e.extendedBy;
    addNode(key, "table", attrs, cite);
    addLink("contains", schemaKey, key, {}, cite);
    const pk = new Set(e.primaryKey);
    let position = 0;
    for (const f of e.fields as FieldDef[]) {
      if (!NAME.test(f.name) || columnSet(e.name).has(f.name)) {
        if (!NAME.test(f.name)) counts.skippedNames++;
        continue;
      }
      position++;
      counts.fields++;
      const colKey = `column:${e.name}.${f.name}`;
      columnSet(e.name).set(f.name, colKey);
      const fcite = `${f.path}:${f.line}`;
      const col: Attrs = {
        name: f.name,
        table_name: e.name,
        qualified_name: `${e.name}.${f.name}`,
        ...typeAttrs(f.type),
        nullable: !pk.has(f.name),
        in_primary_key: pk.has(f.name),
        position,
        defined_by: f.extension ? "alter_table" : "create_table",
        source_file: f.path,
        start_line: f.line,
      };
      col.sql_name = f.colName === null ? sqlNameOf(f.name) : f.colName.toUpperCase();
      if (f.extension) col.extended_by = f.component;
      addNode(colKey, "column", col, fcite);
      addLink("contains", key, colKey, {}, fcite);
    }
  }
  // A primary key naming no field is read as written; the column it should name is a gap.
  for (const e of entities.values()) {
    for (const p of e.primaryKey) {
      if (!columnSet(e.name).has(p)) {
        columnRef(e.name, p, `${e.path}:${e.line}`, `the primary key of ${e.name} names ${p}`);
      }
    }
  }

  // --- views ------------------------------------------------------------------------------------------------------
  const viewNames = [...views.keys()].sort(compare);
  const typeAttrsOfView = (logical: string | null): Attrs => (logical === null ? {} : typeAttrs(logical, false));
  for (const name of viewNames) {
    const v = views.get(name) as ViewDef;
    counts.views++;
    counts.viewRelationsSkipped += v.relationsSkipped;
    const key = `view:${name}`;
    const cite = `${v.path}:${v.line}`;
    const attrs: Attrs = { name, source_file: v.path, start_line: v.line };
    put(attrs, "package_name", v.packageName);
    put(attrs, "title", v.title);
    attrs.component = v.component;
    if (v.members.length > 0) attrs.members = v.members.map((m) => `${m.alias}:${m.entity}`);
    const joins = v.links.slice(0, MAX_JOINS).map((l) => {
      const pairs = l.keyMaps.map((k) => (k.field === k.rel ? k.field : `${k.field}=${k.rel}`)).join(",");
      return `${l.alias}->${l.relAlias}${l.optional ? " (optional)" : ""}: ${pairs}`;
    });
    if (joins.length > 0) attrs.joins = joins;
    addNode(key, "view", attrs, cite);
    addLink("contains", schemaKey, key, {}, cite);
    for (const [position, c] of (columnsOfView.get(name) as ViewColumn[]).entries()) {
      counts.viewColumns++;
      if (c.fromAll) counts.viewColumnsFromAliasAll++;
      const colKey = `column:${name}.${c.name}`;
      if (!NAME.test(c.name) || columnSet(name).has(c.name)) continue;
      columnSet(name).set(c.name, colKey);
      const ccite = `${v.path}:${c.line}`;
      const col: Attrs = {
        name: c.name,
        table_name: name,
        qualified_name: `${name}.${c.name}`,
        ...typeAttrsOfView(c.logical),
        position: position + 1,
        defined_by: "view_select",
        source_file: v.path,
        start_line: c.line,
      };
      put(col, "function", c.func);
      if (c.complex) col.complex = true;
      addNode(colKey, "column", col, ccite);
      addLink("contains", key, colKey, {}, ccite);
    }
  }
  for (const name of viewNames) {
    const v = views.get(name) as ViewDef;
    const key = `view:${name}`;
    // references: one link per member entity, with the member-entity lines as sites.
    const byMember = new Map<string, { n: number; first: number; sites: string[] }>();
    for (const m of v.members) {
      const r = byMember.get(m.entity) ?? { n: 0, first: m.line, sites: [] };
      r.n++;
      r.first = Math.min(r.first, m.line);
      if (r.sites.length < MAX_SITES) r.sites.push(`${v.path}:${m.line}`);
      byMember.set(m.entity, r);
    }
    for (const [entity, r] of [...byMember].sort(([a], [b]) => compare(a, b))) {
      if (!NAME.test(entity)) continue;
      const mcite = `${v.path}:${r.first}`;
      const targetKey = entities.has(entity)
        ? `table:${entity}`
        : views.has(entity)
          ? `view:${entity}`
          : gapTable(entity, mcite, `view entity ${name} names the member entity ${entity}`);
      const gap: GapDeclaration | undefined = gapTables.has(entity)
        ? { reason: "unresolved_target", detail: `the target ${targetKey} is a declared gap (unresolved_target)` }
        : undefined;
      if (
        addLink(
          "references",
          key,
          targetKey,
          { occurrences: r.n, first_line: r.first, sites: r.sites, usages: ["select"] },
          mcite,
          gap ? { gap } : {},
        )
      ) {
        counts.viewReferences++;
      }
    }
    // derived_column: a plain alias selects one column of a member.
    for (const c of columnsOfView.get(name) as ViewColumn[]) {
      if (c.base === null || c.func !== null || !NAME.test(c.name)) continue;
      const ccite = `${v.path}:${c.line}`;
      const base = columnRef(
        c.base.entity,
        c.base.field,
        ccite,
        `view entity ${name} selects ${c.base.entity}.${c.base.field}`,
      );
      if (base === null) continue;
      const gap: GapDeclaration | undefined = base.gap
        ? { reason: "unresolved_target", detail: `the target ${base.key} is a declared gap (unresolved_target)` }
        : undefined;
      const attrsOfLink: Attrs = { expression: c.fromAll ? c.base.field : `${c.base.entity}.${c.base.field}` };
      if (addLink("derived_column", `column:${name}.${c.name}`, base.key, attrsOfLink, ccite, gap ? { gap } : {})) {
        counts.derivedColumns++;
      }
    }
  }

  // --- relations: one column_references link per key-map ---------------------------------------------------------
  const rank = (r: RelationDef) => (r.kind === "one" ? 0 : 1);
  for (const e of [...entities.values()].sort((a, b) => compare(a.name, b.name))) {
    const relations = [...e.relations].sort((a, b) => rank(a) - rank(b));
    for (const r of relations) {
      if (r.kind === "many") {
        counts.relationsManySkipped++;
        continue;
      }
      if (r.kind !== "one" && r.kind !== "one-nofk") {
        counts.relationsOther++;
        continue;
      }
      if (r.kind === "one") counts.relationsOne++;
      else counts.relationsOneNofk++;
      if (!NAME.test(r.relEntity)) {
        counts.relationsUnreadable++;
        continue;
      }
      const related = entities.get(r.relEntity);
      const keyMaps =
        r.keyMaps.length > 0 ? r.keyMaps : (related?.primaryKey ?? []).map((f) => ({ field: f, rel: f, line: r.line }));
      if (keyMaps.length === 0) {
        counts.relationsUnreadable++;
        if (related === undefined && !views.has(r.relEntity)) {
          gapTable(
            r.relEntity,
            `${r.path}:${r.line}`,
            `relation of ${e.name} (component ${r.component}) names the entity ${r.relEntity}`,
          );
        }
        continue;
      }
      for (const km of keyMaps) {
        const cite = `${r.path}:${km.line}`;
        const why = `relation${r.fkName ? ` ${r.fkName}` : ""} of ${e.name} (component ${r.component}) names ${r.relEntity}.${km.rel}`;
        const src = columnRef(e.name, km.field, cite, `relation of ${e.name} names its own field ${km.field}`);
        const dst = columnRef(r.relEntity, km.rel, cite, why);
        if (src === null || dst === null) {
          counts.relationsUnreadable++;
          continue;
        }
        const attrs: Attrs = { basis: r.kind === "one" ? "foreign_key" : "naming_convention" };
        put(attrs, "constraint_name", r.fkName);
        attrs.relation_type = r.kind;
        put(attrs, "relation_title", r.title);
        const gapKey = dst.gap ? dst.key : src.gap ? src.key : null;
        const gap: GapDeclaration | undefined =
          gapKey === null
            ? undefined
            : { reason: "unresolved_target", detail: `the end ${gapKey} is a declared gap (unresolved_target)` };
        const written = addLink("column_references", src.key, dst.key, attrs, cite, {
          family: r.kind === "one" ? "tool" : "inference",
          note:
            r.kind === "one"
              ? `foreign key ${r.fkName ?? "(unnamed)"} declared by the relation of ${e.name} to ${r.relEntity}`
              : `relation declared in the entity model without a database constraint (one-nofk) from ${e.name} to ${r.relEntity}`,
          ...(gap ? { gap } : {}),
        });
        if (written) counts.relationLinks++;
        else counts.relationPairsDuplicated++;
      }
    }
  }

  const items: DeltaItem[] = [...nodes, ...links];
  const inc = (m: Record<string, number>, k: string) => {
    m[k] = (m[k] ?? 0) + 1;
  };
  for (const item of items) {
    counts.items++;
    if (item.op === "upsert_node") inc(counts.nodes, item.type);
    else if (item.op === "upsert_link") inc(counts.links, item.type);
    if ((item.op === "upsert_node" || item.op === "upsert_link") && item.gap) inc(counts.gaps, item.gap.reason);
  }
  return { header: buildHeader(input, counts), items, counts };
}

const fmt = (m: Record<string, number>): string =>
  Object.entries(m)
    .sort(([a], [b]) => compare(a, b))
    .map(([k, v]) => `${k} ${v}`)
    .join(", ") || "none";

/** The counts printed by a run (the dry-run summary and the line the measurements read). */
export function countLines(
  c: ModelCounts,
  extra: { snapshot: string; deltaFile: string; fieldTypeFile: string; fieldTypeFileFound: boolean },
): string[] {
  const unmapped = Object.values(c.typesUnmapped).reduce((a, b) => a + b, 0);
  return [
    `delta ${extra.deltaFile}: ${c.items} items (${Object.values(c.nodes).reduce((a, b) => a + b, 0)} nodes, ${Object.values(c.links).reduce((a, b) => a + b, 0)} links)`,
    `components: ${c.components} found, ${c.componentsWithModel} with an entity model; ${c.modelFiles} model files read, ${c.modelFilesMissing} declared and absent`,
    `entities: ${c.entities}; fields: ${c.fields} (${c.fieldsExtended} from extend-entity); extends: ${c.extendsApplied} applied, ${c.extendsUnresolved} unresolved, ${c.fieldsDuplicated} duplicate fields`,
    `relations: ${c.relationsOne} one, ${c.relationsOneNofk} one-nofk, ${c.relationsManySkipped} many not written, ${c.relationsOther} of another type, ${c.relationsUnreadable} unreadable; ${c.relationLinks} column_references links (${c.relationPairsDuplicated} duplicate pairs)`,
    `views: ${c.views}; view columns: ${c.viewColumns} (${c.viewColumnsFromAliasAll} from alias-all); references links: ${c.viewReferences}; derived_column links: ${c.derivedColumns}; relations on views not read: ${c.viewRelationsSkipped}; aliases of an unknown member: ${c.aliasUnresolved}`,
    `field types (${extra.fieldTypeFile}${extra.fieldTypeFileFound ? "" : ", NOT FOUND"}): ${c.fieldsTypeMapped} mapped, ${unmapped} kept as logical types (${fmt(c.typesUnmapped)})`,
    `gaps: ${c.gapTables} tables and ${c.gapColumns} columns declared; by reason: ${fmt(c.gaps)}`,
    `nodes by type: ${fmt(c.nodes)}`,
    `links by type: ${fmt(c.links)}`,
    `duplicate entity names (first kept): ${c.duplicateEntities}; names the ontology cannot key: ${c.skippedNames}`,
    `snapshot sha256:${extra.snapshot}`,
  ];
}
