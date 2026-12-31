// What an OFBiz entity model file says, as plain data with the line of every declaration: <entity>, <view-entity> and
// <extend-entity> with their fields, primary keys, relations and key-maps. Nothing is resolved here: a relation names
// an entity that may be defined in another file, another component, or nowhere.
import { childrenOf, parseXml, type XmlElement } from "./xml.ts";

export interface FieldDef {
  name: string;
  type: string;
  colName: string | null;
  line: number;
  path: string;
  /** Component that declares the field: the entity's own, or the one whose extend-entity adds it. */
  component: string;
  /** Declared by an extend-entity rather than by the entity itself. */
  extension: boolean;
}

export interface KeyMap {
  field: string;
  /** The related field; the field's own name when the key-map leaves it out, as OFBiz reads it. */
  rel: string;
  line: number;
}

export interface RelationDef {
  /** "one" (foreign key), "one-nofk" (declared, no constraint), "many" (the reverse side), or what was written. */
  kind: string;
  relEntity: string;
  fkName: string | null;
  title: string | null;
  keyMaps: KeyMap[];
  line: number;
  path: string;
  component: string;
}

export interface EntityDef {
  name: string;
  packageName: string | null;
  title: string | null;
  tableName: string | null;
  component: string;
  path: string;
  line: number;
  fields: FieldDef[];
  /** Primary key fields in declaration order. */
  primaryKey: string[];
  relations: RelationDef[];
  /** Components whose extend-entity added something, in the order they were folded. */
  extendedBy: string[];
}

export interface AliasDef {
  alias: string;
  name: string;
  field: string;
  func: string | null;
  /** The alias is a computed expression (complex-alias), not a column of a member. */
  complex: boolean;
  line: number;
}

export interface AliasAllDef {
  alias: string;
  prefix: string | null;
  exclude: string[];
  line: number;
}

export interface ViewLinkDef {
  alias: string;
  relAlias: string;
  optional: boolean;
  keyMaps: KeyMap[];
  line: number;
}

export interface ViewDef {
  name: string;
  packageName: string | null;
  title: string | null;
  component: string;
  path: string;
  line: number;
  members: { alias: string; entity: string; line: number }[];
  /** The explicit aliases and the alias-all, in document order. */
  aliases: (({ kind: "alias" } & AliasDef) | ({ kind: "all" } & AliasAllDef))[];
  links: ViewLinkDef[];
  /** Relations declared on the view entity: counted, not read. */
  relationsSkipped: number;
}

export interface ExtendDef {
  entity: string;
  component: string;
  path: string;
  line: number;
  fields: FieldDef[];
  primaryKey: string[];
  relations: RelationDef[];
}

export interface ModelFile {
  path: string;
  component: string;
  entities: EntityDef[];
  views: ViewDef[];
  extensions: ExtendDef[];
}

const attr = (el: XmlElement, name: string): string | null => {
  const v = el.attrs[name];
  return v === undefined || v === "" ? null : v;
};

function fieldsOf(el: XmlElement, path: string, component: string, extension: boolean): FieldDef[] {
  return childrenOf(el, "field").flatMap((f) => {
    const name = attr(f, "name");
    return name === null
      ? []
      : [{ name, type: attr(f, "type") ?? "", colName: attr(f, "col-name"), line: f.line, path, component, extension }];
  });
}

const primaryKeyOf = (el: XmlElement): string[] =>
  childrenOf(el, "prim-key").flatMap((p) => {
    const f = attr(p, "field");
    return f === null ? [] : [f];
  });

function keyMapsOf(el: XmlElement): KeyMap[] {
  return childrenOf(el, "key-map").flatMap((k) => {
    const field = attr(k, "field-name");
    return field === null ? [] : [{ field, rel: attr(k, "rel-field-name") ?? field, line: k.line }];
  });
}

function relationsOf(el: XmlElement, path: string, component: string): RelationDef[] {
  return childrenOf(el, "relation").flatMap((r) => {
    const relEntity = attr(r, "rel-entity-name");
    if (relEntity === null) return [];
    return [
      {
        kind: attr(r, "type") ?? "one",
        relEntity,
        fkName: attr(r, "fk-name"),
        title: attr(r, "title"),
        keyMaps: keyMapsOf(r),
        line: r.line,
        path,
        component,
      },
    ];
  });
}

function viewOf(el: XmlElement, name: string, path: string, component: string): ViewDef {
  const aliases: ViewDef["aliases"] = [];
  for (const c of el.children) {
    if (c.name === "alias") {
      const aliasName = attr(c, "name");
      if (aliasName === null) continue;
      aliases.push({
        kind: "alias",
        alias: attr(c, "entity-alias") ?? "",
        name: aliasName,
        field: attr(c, "field") ?? aliasName,
        func: attr(c, "function"),
        complex: childrenOf(c, "complex-alias").length > 0,
        line: c.line,
      });
    } else if (c.name === "alias-all") {
      aliases.push({
        kind: "all",
        alias: attr(c, "entity-alias") ?? "",
        prefix: attr(c, "prefix"),
        exclude: childrenOf(c, "exclude").flatMap((x) => {
          const f = attr(x, "field");
          return f === null ? [] : [f];
        }),
        line: c.line,
      });
    }
  }
  return {
    name,
    packageName: attr(el, "package-name"),
    title: attr(el, "title"),
    component,
    path,
    line: el.line,
    members: childrenOf(el, "member-entity").flatMap((m) => {
      const entity = attr(m, "entity-name");
      return entity === null ? [] : [{ alias: attr(m, "entity-alias") ?? "", entity, line: m.line }];
    }),
    aliases,
    links: childrenOf(el, "view-link").map((l) => ({
      alias: attr(l, "entity-alias") ?? "",
      relAlias: attr(l, "rel-entity-alias") ?? "",
      optional: l.attrs["rel-optional"] === "true",
      keyMaps: keyMapsOf(l),
      line: l.line,
    })),
    relationsSkipped: childrenOf(el, "relation").length,
  };
}

/** The declarations of one entity model file. A file with no <entitymodel> root holds nothing. */
export function readModelFile(text: string, path: string, component: string): ModelFile {
  const out: ModelFile = { path, component, entities: [], views: [], extensions: [] };
  const root = parseXml(text).children.find((c) => c.name === "entitymodel");
  if (root === undefined) return out;
  for (const el of root.children) {
    const name = attr(el, "entity-name");
    if (name === null) continue;
    if (el.name === "entity") {
      out.entities.push({
        name,
        packageName: attr(el, "package-name"),
        title: attr(el, "title"),
        tableName: attr(el, "table-name"),
        component,
        path,
        line: el.line,
        fields: fieldsOf(el, path, component, false),
        primaryKey: primaryKeyOf(el),
        relations: relationsOf(el, path, component),
        extendedBy: [],
      });
    } else if (el.name === "view-entity") {
      out.views.push(viewOf(el, name, path, component));
    } else if (el.name === "extend-entity") {
      out.extensions.push({
        entity: name,
        component,
        path,
        line: el.line,
        fields: fieldsOf(el, path, component, true),
        primaryKey: primaryKeyOf(el),
        relations: relationsOf(el, path, component),
      });
    }
  }
  return out;
}
