// Hibernate mapping files (.hbm.xml) of a Java application: the classes they map to tables, and their id, property,
// many-to-one and key-property elements to columns (the column attribute, else a nested column element, else the
// property name in upper case, which is Hibernate's default and so a guess).
import { local, parseXml, type XmlElement } from "./xml.ts";

export interface HbmProperty {
  name: string;
  /** The column as written, upper case; for a defaulted one, the property name. */
  column: string;
  defaulted: boolean;
  line: number;
  /** The sequence a generator of an id names (generator class sequence, param sequence or sequence_name). */
  sequence?: string;
}

export interface HbmClass {
  /** Fully qualified class name. */
  name: string;
  /** The table as written, upper case; null when the class names none. */
  table: string | null;
  line: number;
  properties: HbmProperty[];
  /**
   * The table queries on this class read: its own, else (a plain subclass) its parent's. Different from `table`,
   * which stays null for a class that names none, so that the mapping links are unchanged.
   */
  entityTable: string | null;
  /** The associations to other mapped classes: many-to-one, one-to-one, and the elements of collections. */
  associations: { name: string; target: string }[];
}

export function isHbm(path: string): boolean {
  return path.toLowerCase().endsWith(".hbm.xml");
}

const COLLECTIONS = new Set(["set", "bag", "list", "map", "array", "idbag"]);
const ASSOCIATIONS = new Set(["many-to-one", "one-to-one"]);
const COLLECTION_ELEMENTS = new Set(["one-to-many", "many-to-many"]);

const MAPPED = new Set(["id", "property", "many-to-one", "key-property", "key-many-to-one", "version", "timestamp"]);

function columnOf(el: XmlElement): string | null {
  if (el.attrs.column) return el.attrs.column;
  const nested = el.children.find((c) => local(c.name) === "column");
  return nested?.attrs.name ?? null;
}

/** The mapping resources a hibernate.cfg.xml lists (`<mapping resource="a/B.hbm.xml"/>`), leading slashes dropped. */
export function readHibernateCfg(text: string): string[] {
  const root = parseXml(text);
  if (!root) return [];
  const out: string[] = [];
  const visit = (el: XmlElement) => {
    for (const c of el.children) {
      if (local(c.name) === "mapping" && c.attrs.resource) out.push(c.attrs.resource.trim().replace(/^\/+/, ""));
      visit(c);
    }
  };
  visit(root);
  return out;
}

export function readHbm(text: string): HbmClass[] {
  const root = parseXml(text);
  if (!root || local(root.name) !== "hibernate-mapping") return [];
  const pkg = root.attrs.package ?? null;
  const out: HbmClass[] = [];
  const classes = (el: XmlElement, parentTable: string | null) => {
    for (const c of el.children) {
      const n = local(c.name);
      if (n === "class" || n === "subclass" || n === "joined-subclass" || n === "union-subclass") {
        const written = c.attrs.name;
        if (!written) continue;
        const name = written.includes(".") || pkg === null ? written : `${pkg}.${written}`;
        const properties: HbmProperty[] = [];
        const props = (p: XmlElement) => {
          for (const x of p.children) {
            const xn = local(x.name);
            if (xn === "composite-id" || xn === "component") props(x);
            if (!MAPPED.has(xn) || !x.attrs.name) continue;
            const column = columnOf(x);
            const generator = x.children.find((g) => local(g.name) === "generator");
            const sequence = generator?.children
              .find((g) => local(g.name) === "param" && ["sequence", "sequence_name"].includes(g.attrs.name ?? ""))
              ?.text.trim();
            properties.push({
              name: x.attrs.name,
              column: (column ?? x.attrs.name).toUpperCase(),
              defaulted: column === null,
              line: x.line,
              ...(sequence ? { sequence: sequence.toUpperCase() } : {}),
            });
          }
        };
        props(c);
        const table = c.attrs.table ? c.attrs.table.toUpperCase() : null;
        const entityTable = table ?? (n === "subclass" ? parentTable : null);
        const qualified = (cls: string) => (cls.includes(".") || pkg === null ? cls : `${pkg}.${cls}`);
        const associations: HbmClass["associations"] = [];
        const links = (p: XmlElement) => {
          for (const x of p.children) {
            const xn = local(x.name);
            if (xn === "composite-id" || xn === "component") links(x);
            if (!x.attrs.name) continue;
            if (ASSOCIATIONS.has(xn) && x.attrs.class) {
              associations.push({ name: x.attrs.name, target: qualified(x.attrs.class) });
            } else if (COLLECTIONS.has(xn)) {
              const element = x.children.find((e) => COLLECTION_ELEMENTS.has(local(e.name)) && e.attrs.class);
              if (element) associations.push({ name: x.attrs.name, target: qualified(element.attrs.class as string) });
            }
          }
        };
        links(c);
        out.push({ name, table, line: c.line, properties, entityTable, associations });
        classes(c, entityTable);
      }
    }
  };
  classes(root, null);
  return out;
}
