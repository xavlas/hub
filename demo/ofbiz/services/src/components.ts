// The components of an OFBiz checkout: every directory of applications/, framework/ and plugins/ that holds an
// ofbiz-component.xml, with the resources it declares and the location syntax (component://<name>/<path>) the service
// files use. Demo-only: nothing of this reaches the field zip.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { decode } from "@kanopai/producer-database/sql";
import { parseXml } from "@kanopai/producer-transaction-engine";

export type Xml = NonNullable<ReturnType<typeof parseXml>>;

export const local = (name: string): string => name.slice(name.indexOf(":") + 1);
export const childrenNamed = (el: Xml, name: string): Xml[] => el.children.filter((c) => local(c.name) === name);

export interface ComponentResource {
  /** model, eca, group, mca... as the component file writes it. */
  type: string;
  /** As written, relative to the component directory. */
  location: string;
  line: number;
}

export interface Component {
  name: string;
  /** applications, framework or plugins. */
  root: string;
  /** Absolute directory. */
  dir: string;
  /** Directory relative to the checkout root, with "/" separators. */
  rel: string;
  serviceResources: ComponentResource[];
}

const ROOTS = ["applications", "framework", "plugins"];

export function discoverComponents(codebase: string): Component[] {
  const out: Component[] = [];
  for (const root of ROOTS) {
    const base = join(codebase, root);
    if (!existsSync(base)) continue;
    for (const e of readdirSync(base, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const dir = join(base, e.name);
      const file = join(dir, "ofbiz-component.xml");
      if (!e.isDirectory() || !existsSync(file)) continue;
      const xml = parseXml(decode(readFileSync(file)).text);
      if (xml === null || local(xml.name) !== "ofbiz-component") continue;
      out.push({
        name: xml.attrs.name ?? e.name,
        root,
        dir,
        rel: relative(codebase, dir).split(sep).join("/"),
        serviceResources: childrenNamed(xml, "service-resource").map((r) => ({
          type: r.attrs.type ?? "",
          location: r.attrs.location ?? "",
          line: r.line,
        })),
      });
    }
  }
  return out;
}

/**
 * The components a run reads. COMPONENTS, when given, names them. Otherwise the application slug decides: "ofbiz-framework"
 * is every component of framework/, "ofbiz-<name>" the component of that name (the anchors of the demonstrator).
 */
export function selectComponents(all: readonly Component[], app: string, names: readonly string[] | null): Component[] {
  if (names !== null) {
    const missing = names.filter((n) => !all.some((c) => c.name === n));
    if (missing.length > 0) {
      throw new Error(
        `COMPONENTS names ${missing.join(", ")}: no such component (known: ${all.map((c) => c.name).join(", ")})`,
      );
    }
    return all.filter((c) => names.includes(c.name));
  }
  const suffix = app.startsWith("ofbiz-") ? app.slice("ofbiz-".length) : app;
  const picked =
    suffix === "framework" ? all.filter((c) => c.root === "framework") : all.filter((c) => c.name === suffix);
  if (picked.length === 0) {
    throw new Error(
      `no component for APP=${app}: name them with COMPONENTS (known: ${all.map((c) => c.name).join(", ")})`,
    );
  }
  return picked;
}

/** A path of a service file: component://<name>/<path>, or relative to the component that writes it. Repository-relative. */
export function locate(location: string, from: Component, all: readonly Component[]): string | null {
  const m = /^component:\/\/([^/]+)\/(.*)$/.exec(location);
  if (m === null) return null;
  const target = (m[1] as string) === from.name ? from : all.find((c) => c.name === m[1]);
  return target === undefined ? null : `${target.rel}/${m[2] as string}`;
}
