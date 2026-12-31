// The repository as the reader sees it: its files, the components declared by ofbiz-component.xml (their web
// applications and service definition files), the `component://<component>/<path>` locations, the Java classes by
// their path, and the service definitions. Nothing here is read from the hub: it is the files of CODEBASE.
import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { decode, type Encoding } from "@kanopai/producer-database/sql";
import { childrenNamed, parseXml, type XmlElement } from "./xml.ts";

export interface Webapp {
  name: string;
  /** The URL prefix the container mounts the web application at, "" for the root. */
  mountPoint: string;
  /** Repository path of the web application directory. */
  dir: string;
  /** Line of the <webapp> element in ofbiz-component.xml. */
  line: number;
}

export interface ServiceResource {
  /** Repository path of the service definition file. */
  path: string;
  line: number;
}

export interface Component {
  name: string;
  /** Repository path of the component directory. */
  dir: string;
  /** Repository path of its ofbiz-component.xml. */
  file: string;
  /** The application anchor slug of the component: ofbiz-<component> under applications/, ofbiz-framework under framework/. */
  app: string | null;
  webapps: Webapp[];
  serviceResources: ServiceResource[];
}

export interface ServiceDef {
  name: string;
  engine: string;
  location: string;
  invoke: string;
  /** The entity an entity-auto service works on. */
  entity: string;
  file: string;
  line: number;
}

export type Located =
  | { kind: "ok"; path: string; component: Component }
  | { kind: "unknown_component"; component: string }
  | { kind: "not_a_component_location" };

const DEFAULT_EXCLUDE = ["node_modules", "build", "dist", ".git", ".codegraph", ".svn"];

export function walk(root: string, exclude: readonly string[] = DEFAULT_EXCLUDE): string[] {
  const skip = new Set(exclude);
  const out: string[] = [];
  const visit = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const abs = join(dir, e.name);
      if (e.isDirectory()) visit(abs);
      else if (e.isFile()) out.push(relative(root, abs).split(sep).join("/"));
    }
  };
  visit(root);
  return out.sort();
}

export function applicationOf(dir: string, name: string): string | null {
  if (dir.startsWith("applications/")) return `ofbiz-${name}`;
  if (dir.startsWith("framework/")) return "ofbiz-framework";
  return null;
}

const trimSlashes = (s: string) => s.replace(/^\/+|\/+$/g, "");

/** The mount point as the URLs of the web application start with it: "/ordermgr", and "" for the root "/". */
export const mountOf = (mount: string) => {
  const m = trimSlashes(mount.trim());
  return m === "" ? "" : `/${m}`;
};

export class Codebase {
  readonly root: string;
  readonly files: string[];
  readonly fileSet: Set<string>;
  readonly components: Component[] = [];
  readonly byName = new Map<string, Component>();
  /** Fully qualified Java class name -> repository path, from the path under src/main/java. */
  readonly javaClasses = new Map<string, string>();
  private readonly services = new Map<string, ServiceDef>();
  private servicesRead = false;
  readonly stats = { serviceFilesMissing: 0, duplicateServices: 0, componentFilesUnreadable: 0 };

  constructor(root: string, exclude: readonly string[] = DEFAULT_EXCLUDE) {
    this.root = root;
    this.files = walk(root, exclude);
    this.fileSet = new Set(this.files);
    for (const f of this.files) {
      if (f === "ofbiz-component.xml" || f.endsWith("/ofbiz-component.xml")) this.readComponent(f);
      else if (f.endsWith(".java")) {
        const m = /(?:^|\/)src\/(?:main\/)?java\/(.+)\.java$/.exec(f);
        if (m) this.javaClasses.set((m[1] as string).replace(/\//g, "."), f);
      }
    }
    this.components.sort((a, b) => (a.dir < b.dir ? -1 : 1));
  }

  read(path: string): { text: string; encoding: Encoding } {
    return decode(readFileSync(join(this.root, path)));
  }

  text(path: string): string {
    return this.read(path).text;
  }

  private readComponent(file: string): void {
    const dir = posix.dirname(file) === "." ? "" : posix.dirname(file);
    let root: XmlElement | null = null;
    try {
      root = parseXml(this.text(file));
    } catch {
      root = null;
    }
    if (root === null || root.name !== "ofbiz-component") {
      this.stats.componentFilesUnreadable++;
      return;
    }
    const name = root.attrs.name ?? posix.basename(dir);
    // Test data and the skeleton of a new component declare components that are not part of the repository's system.
    if (name.includes("@") || /(^|\/)src\/test\//.test(file)) {
      this.stats.componentFilesUnreadable++;
      return;
    }
    const under = (loc: string) => posix.normalize(dir === "" ? loc : `${dir}/${loc}`);
    const component: Component = {
      name,
      dir,
      file,
      app: applicationOf(dir, name),
      webapps: childrenNamed(root, "webapp").map((w) => ({
        name: w.attrs.name ?? "",
        mountPoint: mountOf(w.attrs["mount-point"] ?? "/"),
        dir: under(trimSlashes(w.attrs.location ?? `webapp/${w.attrs.name ?? ""}`)),
        line: w.line,
      })),
      serviceResources: childrenNamed(root, "service-resource")
        .filter((r) => r.attrs.type === "model" && r.attrs.location)
        .map((r) => ({ path: under(r.attrs.location as string), line: r.line })),
    };
    this.components.push(component);
    if (!this.byName.has(name)) this.byName.set(name, component);
  }

  /** The component whose directory holds a repository path (the deepest). */
  ownerOf(path: string): Component | null {
    let best: Component | null = null;
    for (const c of this.components) {
      if (c.dir === "" || path.startsWith(`${c.dir}/`)) {
        if (best === null || c.dir.length > best.dir.length) best = c;
      }
    }
    return best;
  }

  /** `component://<component>/<path>` as a repository path. The `#name` suffix and the query are not part of it. */
  locate(location: string): Located {
    const m = /^component:\/\/([^/]+)\/(.*)$/.exec(location.trim());
    if (!m) return { kind: "not_a_component_location" };
    const component = this.byName.get(m[1] as string);
    if (component === undefined) return { kind: "unknown_component", component: m[1] as string };
    const rest = (m[2] as string).replace(/[?#].*$/, "");
    return { kind: "ok", path: posix.normalize(component.dir === "" ? rest : `${component.dir}/${rest}`), component };
  }

  /** Every service of every service-resource of every component, by name; the first definition of a name wins. */
  serviceDefs(): Map<string, ServiceDef> {
    if (this.servicesRead) return this.services;
    this.servicesRead = true;
    for (const c of this.components) {
      for (const r of c.serviceResources) {
        if (!this.fileSet.has(r.path)) {
          this.stats.serviceFilesMissing++;
          continue;
        }
        let root: XmlElement | null = null;
        try {
          root = parseXml(this.text(r.path));
        } catch {
          root = null;
        }
        if (root === null) continue;
        for (const s of childrenNamed(root, "service")) {
          const name = s.attrs.name;
          if (!name) continue;
          if (this.services.has(name)) {
            this.stats.duplicateServices++;
            continue;
          }
          this.services.set(name, {
            name,
            engine: s.attrs.engine ?? "",
            location: s.attrs.location ?? "",
            invoke: s.attrs.invoke ?? "",
            entity: s.attrs["default-entity-name"] ?? "",
            file: r.path,
            line: s.line,
          });
        }
      }
    }
    return this.services;
  }
}
