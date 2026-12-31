// Reads an OFBiz checkout: the components (ofbiz-component.xml under applications/, framework/ and plugins/), the
// entity-resource files of type model they declare, and the logical-to-SQL field types of one fieldtype file.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { type EntityDef, type ExtendDef, readModelFile, type ViewDef } from "./model.ts";
import { childrenOf, parseXml } from "./xml.ts";

/** The folders whose direct children are components, in reading order. */
export const COMPONENT_ROOTS = ["applications", "framework", "plugins"] as const;
export const DEFAULT_FIELD_TYPE_FILE = "framework/entity/fieldtype/fieldtypepostgres.xml";

export interface ComponentDef {
  name: string;
  /** Directory relative to the checkout root, "/" separators. */
  dir: string;
  resources: { path: string; line: number; present: boolean }[];
}

export interface SqlType {
  /** As the field type file writes it: VARCHAR(20), NUMERIC(18,2). */
  text: string;
  base: string;
  length?: number;
  precision?: number;
  scale?: number;
}

export interface Model {
  components: ComponentDef[];
  entities: Map<string, EntityDef>;
  views: Map<string, ViewDef>;
  extensions: ExtendDef[];
  fieldTypes: Map<string, SqlType>;
  fieldTypeFile: string;
  fieldTypeFileFound: boolean;
  /** Entity or view names declared twice: the first declaration is kept. */
  duplicates: { name: string; path: string; line: number }[];
  /** sha256 over the files read, in reading order: what the run read, not what git says. */
  snapshot: string;
  stats: { modelFilesRead: number; modelFilesMissing: number; bytes: number };
}

const posix = (p: string) => p.split("\\").join("/");

function listDirs(path: string): string[] {
  try {
    return readdirSync(path)
      .filter((n) => !n.startsWith("."))
      .filter((n) => statSync(join(path, n)).isDirectory())
      .sort();
  } catch {
    return [];
  }
}

export function discoverComponents(root: string, read: (rel: string) => string): ComponentDef[] {
  const out: ComponentDef[] = [];
  for (const top of COMPONENT_ROOTS) {
    for (const d of listDirs(join(root, top))) {
      const dir = `${top}/${d}`;
      const file = join(root, dir, "ofbiz-component.xml");
      if (!existsSync(file)) continue;
      const el = parseXml(read(`${dir}/ofbiz-component.xml`)).children.find((c) => c.name === "ofbiz-component");
      if (el === undefined) continue;
      const resources = childrenOf(el, "entity-resource")
        .filter((r) => r.attrs.type === "model" && (r.attrs.location ?? "") !== "")
        .map((r) => {
          const path = posix(`${dir}/${r.attrs.location as string}`);
          return { path, line: r.line, present: existsSync(join(root, path)) };
        });
      out.push({ name: el.attrs.name ?? d, dir, resources });
    }
  }
  return out;
}

const SQL_TYPE = /^\s*([A-Za-z][A-Za-z0-9_ ]*?)\s*(?:\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\))?\s*$/;

export function parseSqlType(text: string): SqlType {
  const m = SQL_TYPE.exec(text);
  if (m === null) return { text, base: text.toUpperCase() };
  const base = (m[1] as string).toUpperCase();
  const type: SqlType = { text: text.trim(), base };
  if (m[2] !== undefined && m[3] !== undefined) {
    type.precision = Number(m[2]);
    type.scale = Number(m[3]);
  } else if (m[2] !== undefined) {
    type.length = Number(m[2]);
  }
  return type;
}

export function readFieldTypes(text: string): Map<string, SqlType> {
  const out = new Map<string, SqlType>();
  const root = parseXml(text).children.find((c) => c.name === "fieldtypemodel");
  for (const d of root ? childrenOf(root, "field-type-def") : []) {
    const type = d.attrs.type;
    const sql = d.attrs["sql-type"];
    if (type !== undefined && sql !== undefined) out.set(type, parseSqlType(sql));
  }
  return out;
}

export class OfbizRootError extends Error {
  override name = "OfbizRootError";
}

/** Reads the whole entity model of a checkout. `fieldTypeFile` is relative to the root, or absolute. */
export function readOfbiz(rootDir: string, fieldTypeFile = DEFAULT_FIELD_TYPE_FILE): Model {
  const root = resolve(rootDir);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new OfbizRootError(`CODEBASE=${rootDir} is not a directory`);
  }
  const hash = createHash("sha256");
  let bytes = 0;
  const read = (rel: string): string => {
    const text = readFileSync(join(root, rel), "utf8");
    hash.update(`${rel}\0${text.length}\0${text}\0`);
    bytes += Buffer.byteLength(text);
    return text;
  };
  const components = discoverComponents(root, read);
  const model: Model = {
    components,
    entities: new Map(),
    views: new Map(),
    extensions: [],
    fieldTypes: new Map(),
    fieldTypeFile: "",
    fieldTypeFileFound: false,
    duplicates: [],
    snapshot: "",
    stats: { modelFilesRead: 0, modelFilesMissing: 0, bytes: 0 },
  };
  const seen = new Set<string>();
  for (const c of components) {
    for (const r of c.resources) {
      if (!r.present) {
        model.stats.modelFilesMissing++;
        continue;
      }
      // Two components may name the same file; it is read once, under the first component that names it.
      if (seen.has(r.path)) continue;
      seen.add(r.path);
      model.stats.modelFilesRead++;
      const file = readModelFile(read(r.path), r.path, c.name);
      for (const e of [...file.entities, ...file.views]) {
        if (model.entities.has(e.name) || model.views.has(e.name)) {
          model.duplicates.push({ name: e.name, path: e.path, line: e.line });
        }
      }
      for (const e of file.entities)
        if (!model.entities.has(e.name) && !model.views.has(e.name)) model.entities.set(e.name, e);
      for (const v of file.views)
        if (!model.entities.has(v.name) && !model.views.has(v.name)) model.views.set(v.name, v);
      model.extensions.push(...file.extensions);
    }
  }
  const ftAbs = isAbsolute(fieldTypeFile) ? fieldTypeFile : join(root, fieldTypeFile);
  model.fieldTypeFile = isAbsolute(fieldTypeFile) ? posix(fieldTypeFile) : posix(relative(root, ftAbs));
  if (existsSync(ftAbs)) {
    const text = readFileSync(ftAbs, "utf8");
    hash.update(`${model.fieldTypeFile}\0${text}\0`);
    model.fieldTypes = readFieldTypes(text);
    model.fieldTypeFileFound = true;
  }
  model.snapshot = hash.digest("hex");
  model.stats.bytes = bytes;
  return model;
}
