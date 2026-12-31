// JPA entities of the Java server (PlServeurWS .../entity/*.java): @Entity or @Embeddable classes, their @Table, and
// the fields with @Column, @JoinColumn, @Id or no annotation (JPA maps every persistent field), and generators.
import { lineAt, readSource } from "./source.ts";
import { local, parseXml, type XmlElement } from "./xml.ts";

export interface JpaField {
  name: string;
  line: number;
  /** Column name written in @Column or @JoinColumn; null when JPA takes the default (the field name). */
  column: string | null;
  annotation: "Column" | "JoinColumn" | "Id" | "default";
  sequence: string | null;
  /** @EmbeddedId or @Embedded: the columns are those of the embeddable class. */
  embeddedType: string | null;
}

export interface JpaClass {
  name: string;
  /** The package of the file; null when it declares none. */
  pkg: string | null;
  line: number;
  kind: "entity" | "embeddable";
  /** @Table(name=...) as written, null when the table name is the entity's default. */
  table: string | null;
  /** @Entity(name=...) as written: the entity name, which is the default table name. */
  entityName: string | null;
  tableSchema: string | null;
  fields: JpaField[];
  /** The fields that hold another entity (@ManyToOne, @OneToOne, @OneToMany, @ManyToMany) and its type name. */
  associations: { name: string; target: string }[];
}

export function isJpaSource(text: string): boolean {
  return /@(Entity|Embeddable)\b/.test(text);
}

function annotationArg(args: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(args);
  return m ? (m[1] as string) : null;
}

/** Annotations, then a class or field declaration, read statement by statement at class-body depth. */
export function readJpa(text: string): JpaClass[] {
  const src = readSource(text, "java");
  const code = src.code;
  const out: JpaClass[] = [];
  const pkg = /\bpackage\s+([\w.]+)\s*;/.exec(code)?.[1] ?? null;
  const classRe =
    /((?:@\w+(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*)+)(?:public\s+|protected\s+|private\s+|abstract\s+|final\s+|static\s+)*class\s+(\w+)[^{]*\{/g;
  for (let m = classRe.exec(code); m !== null; m = classRe.exec(code)) {
    const annotations = m[1] as string;
    const isEntity = /@Entity\b/.test(annotations);
    const isEmbeddable = /@Embeddable\b/.test(annotations);
    if (!isEntity && !isEmbeddable) continue;
    // The arguments of @Table without those of the annotations nested in it (@Index(name = ...), @UniqueConstraint).
    const tableArgs =
      /@Table\s*\(((?:[^()]|\([^()]*\))*)\)/.exec(annotations)?.[1]?.replace(/\([^()]*\)/g, "()") ?? null;
    const entityArgs = /@Entity\s*\(((?:[^()]|\([^()]*\))*)\)/.exec(annotations)?.[1] ?? null;
    const bodyStart = m.index + m[0].length;
    // The class body: up to the matching brace.
    let depth = 1;
    let k = bodyStart;
    while (k < code.length && depth > 0) {
      const ch = code[k];
      if (ch === '"') {
        const close = code.indexOf('"', k + 1);
        k = close < 0 ? code.length : close + 1;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      k++;
    }
    const body = code.slice(bodyStart, k - 1);
    const associations: JpaClass["associations"] = [];
    out.push({
      name: m[2] as string,
      pkg,
      line: lineAt(src, m.index + (m[0].indexOf("class ") >= 0 ? m[0].indexOf("class ") : 0)),
      kind: isEntity ? "entity" : "embeddable",
      table: tableArgs === null ? null : annotationArg(tableArgs, "name"),
      entityName: entityArgs === null ? null : annotationArg(entityArgs, "name"),
      tableSchema: tableArgs === null ? null : annotationArg(tableArgs, "schema"),
      fields: readFields(body, bodyStart, src, associations),
      associations,
    });
  }
  return out;
}

function readFields(
  body: string,
  offset: number,
  src: ReturnType<typeof readSource>,
  associations: JpaClass["associations"],
): JpaField[] {
  const fields: JpaField[] = [];
  let depth = 0;
  let stmtStart = 0;
  for (let k = 0; k < body.length; k++) {
    const ch = body[k];
    if (ch === '"') {
      const close = body.indexOf('"', k + 1);
      k = close < 0 ? body.length : close;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) stmtStart = -1; // a method or an initializer block: not a field
      depth++;
      continue;
    }
    if (ch === "}") {
      depth--;
      if (depth === 0) stmtStart = k + 1;
      continue;
    }
    if (ch === ";" && depth === 0) {
      if (stmtStart >= 0) {
        const stmt = body.slice(stmtStart, k);
        const f = readField(stmt, offset + stmtStart, src);
        if (f) fields.push(f);
        const a = readAssociation(stmt);
        if (a) associations.push(a);
      }
      stmtStart = k + 1;
    }
  }
  return fields;
}

function readField(stmt: string, offset: number, src: ReturnType<typeof readSource>): JpaField | null {
  const withoutAnnotations = stmt.replace(/@\w+(\s*\((?:[^()]|\([^()]*\))*\))?/g, " ");
  if (/\b(static|transient)\b/.test(withoutAnnotations) || /@Transient\b/.test(stmt)) return null;
  const decl = /([\w<>[\],.?\s]+?)\s+(\w+)\s*(=[^;]*)?$/.exec(withoutAnnotations.trim());
  if (!decl) return null;
  const name = decl[2] as string;
  const typeText = (decl[1] as string).trim().split(/\s+/).pop() ?? "";
  const nameAt = offset + stmt.lastIndexOf(name);
  const columnArgs = /@(Column|JoinColumn)\s*\(((?:[^()]|\([^()]*\))*)\)/.exec(stmt);
  const column = columnArgs ? annotationArg(columnArgs[2] as string, "name") : null;
  const sequenceArgs = /@SequenceGenerator\s*\(((?:[^()]|\([^()]*\))*)\)/.exec(stmt);
  const embedded = /@(EmbeddedId|Embedded)\b/.test(stmt);
  const annotation: JpaField["annotation"] = columnArgs
    ? (columnArgs[1] as "Column" | "JoinColumn")
    : /@Id\b/.test(stmt)
      ? "Id"
      : "default";
  // A relation without a join column (@OneToMany, @ManyToMany) is not a column of this table.
  if (!columnArgs && /@(OneToMany|ManyToMany|OneToOne|ManyToOne)\b/.test(stmt)) return null;
  return {
    name,
    line: lineAt(src, nameAt),
    column,
    annotation,
    sequence: sequenceArgs ? annotationArg(sequenceArgs[1] as string, "sequenceName") : null,
    embeddedType: embedded ? typeText.replace(/<.*$/, "") : null,
  };
}

/** A field annotated with a relation to another entity: its name and the name of the entity type it holds. */
function readAssociation(stmt: string): { name: string; target: string } | null {
  const relation = /@(?:ManyToOne|OneToOne|OneToMany|ManyToMany)\b\s*(\((?:[^()]|\([^()]*\))*\))?/.exec(stmt);
  if (!relation) return null;
  const withoutAnnotations = stmt.replace(/@\w+(\s*\((?:[^()]|\([^()]*\))*\))?/g, " ");
  const decl = /([\w<>[\],.?\s]+?)\s+(\w+)\s*(=[^;]*)?$/.exec(withoutAnnotations.trim());
  if (!decl || /\b(static|transient)\b/.test(withoutAnnotations)) return null;
  const explicit = /\btargetEntity\s*=\s*([\w.]+)\s*\.\s*class\b/.exec(relation[1] ?? "")?.[1];
  const typeText = (decl[1] as string).trim().split(/\s+/).pop() ?? "";
  // List<Line>, Set<Line>, Map<K, Line>: the last type argument; otherwise the field's own type.
  const generic = /<[^<>]*?([\w.]+)\s*>$/.exec(typeText)?.[1];
  const target = explicit ?? generic ?? typeText.replace(/<.*$/, "");
  return target === "" ? null : { name: decl[2] as string, target };
}

/** JPA's default column names for a field, best first: the name as written, then camelCase split with "_". */
export function defaultColumnNames(field: string): string[] {
  const upper = field.toUpperCase();
  const snake = field.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
  return snake === upper ? [upper] : [upper, snake];
}

export interface PersistenceUnit {
  name: string;
  /** Fully qualified names of the <class> elements. */
  classes: string[];
  /** <exclude-unlisted-classes> is true (or empty): only the listed classes belong to the unit. */
  excludeUnlisted: boolean;
}

export function isPersistenceXml(path: string): boolean {
  return /(^|\/)META-INF\/persistence\.xml$/i.test(path);
}

/** The persistence units of a persistence.xml: their name, their listed classes, and whether others are scanned. */
export function readPersistenceUnits(text: string): PersistenceUnit[] {
  const root = parseXml(text);
  if (!root) return [];
  const units: PersistenceUnit[] = [];
  const visit = (el: XmlElement) => {
    for (const c of el.children) {
      if (local(c.name) === "persistence-unit" && c.attrs.name) {
        const exclude = c.children.find((x) => local(x.name) === "exclude-unlisted-classes");
        units.push({
          name: c.attrs.name,
          classes: c.children.filter((x) => local(x.name) === "class").map((x) => x.text.trim()),
          excludeUnlisted: exclude !== undefined && exclude.text.trim().toLowerCase() !== "false",
        });
      } else visit(c);
    }
  };
  visit(root);
  return units;
}
