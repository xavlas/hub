// A controller XML file (site-conf): its request maps, with their event and responses, and its view maps; the
// controllers it includes are read too, since a web application answers every request of the controllers it includes
// (its own request map of a URI wins over an included one). The web.xml of the web application only supplies the
// context parameters, among them the location of the controller and the locations the screens name by variable.
import { posix } from "node:path";
import type { Codebase, Webapp } from "./codebase.ts";
import { childrenNamed, parseXml, type XmlElement } from "./xml.ts";

export interface Event {
  type: string;
  path: string;
  invoke: string;
  line: number;
}

export interface Response {
  name: string;
  type: string;
  value: string;
  line: number;
}

export interface RequestMap {
  uri: string;
  /** The controller file that declares it (an included one for an included request). */
  file: string;
  line: number;
  event: Event | null;
  responses: Response[];
}

export interface ViewMap {
  name: string;
  type: string;
  page: string;
  file: string;
  line: number;
}

export interface Controller {
  /** The web application's own controller file. */
  file: string;
  requests: Map<string, RequestMap>;
  views: Map<string, ViewMap>;
  stats: { included: number; includesMissing: number; includesCyclic: number };
}

const DEFAULT_CONTROLLER = "/WEB-INF/controller.xml";

/** The context parameters of the web application's WEB-INF/web.xml (name -> value); empty when it has none. */
export function contextParams(cb: Codebase, webapp: Webapp): Map<string, string> {
  const params = new Map<string, string>();
  const path = `${webapp.dir}/WEB-INF/web.xml`;
  if (!cb.fileSet.has(path)) return params;
  let root: XmlElement | null = null;
  try {
    root = parseXml(cb.text(path));
  } catch {
    return params;
  }
  if (root === null) return params;
  for (const p of childrenNamed(root, "context-param")) {
    const name = childrenNamed(p, "param-name")[0]?.text.trim();
    const value = childrenNamed(p, "param-value")[0]?.text.trim();
    if (name && value !== undefined) params.set(name, value);
  }
  return params;
}

/** The controller file of a web application: controllerConfigURL of its web.xml, else /WEB-INF/controller.xml. */
export function controllerPath(cb: Codebase, webapp: Webapp): string {
  const configured = contextParams(cb, webapp).get("controllerConfigURL") ?? DEFAULT_CONTROLLER;
  return posix.normalize(`${webapp.dir}/${configured.replace(/^\/+/, "")}`);
}

function readFile(cb: Codebase, path: string, into: Controller, visiting: Set<string>): void {
  if (visiting.has(path)) {
    into.stats.includesCyclic++;
    return;
  }
  visiting.add(path);
  let root: XmlElement | null = null;
  try {
    root = parseXml(cb.text(path));
  } catch {
    root = null;
  }
  if (root !== null) {
    // The included controllers first: what the file declares itself overrides them.
    for (const inc of childrenNamed(root, "include")) {
      const location = inc.attrs.location ?? "";
      const found = cb.locate(location);
      if (found.kind !== "ok" || !cb.fileSet.has(found.path)) {
        into.stats.includesMissing++;
        continue;
      }
      if (visiting.has(found.path)) {
        into.stats.includesCyclic++;
        continue;
      }
      into.stats.included++;
      readFile(cb, found.path, into, visiting);
    }
    for (const r of childrenNamed(root, "request-map")) {
      const uri = r.attrs.uri;
      if (!uri) continue;
      const ev = childrenNamed(r, "event")[0];
      into.requests.set(uri, {
        uri,
        file: path,
        line: r.line,
        event: ev
          ? { type: ev.attrs.type ?? "", path: ev.attrs.path ?? "", invoke: ev.attrs.invoke ?? "", line: ev.line }
          : null,
        responses: childrenNamed(r, "response").map((x) => ({
          name: x.attrs.name ?? "",
          type: x.attrs.type ?? "",
          value: x.attrs.value ?? "",
          line: x.line,
        })),
      });
    }
    for (const v of childrenNamed(root, "view-map")) {
      const name = v.attrs.name;
      if (!name) continue;
      into.views.set(name, { name, type: v.attrs.type ?? "", page: v.attrs.page ?? "", file: path, line: v.line });
    }
  }
  visiting.delete(path);
}

/** The controller of a web application, with the controllers it includes; null when it has no controller file. */
export function readController(cb: Codebase, webapp: Webapp): Controller | null {
  const file = controllerPath(cb, webapp);
  if (!cb.fileSet.has(file)) return null;
  const controller: Controller = {
    file,
    requests: new Map(),
    views: new Map(),
    stats: { included: 0, includesMissing: 0, includesCyclic: 0 },
  };
  readFile(cb, file, controller, new Set());
  return controller;
}
