// The two shapes of OFBiz service files: service definitions (<services><service ...>) and service ECAs
// (<service-eca><eca service event><condition/><action/></eca>). Plain readings of the XML, no resolution.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decode, sha256 } from "@kanopai/producer-database/sql";
import { parseXml } from "@kanopai/producer-transaction-engine";
import { type Component, childrenNamed, local, type Xml } from "./components.ts";

export interface Cited {
  /** Repository-relative path of the file that declares it. */
  file: string;
  line: number;
}

export interface Implements extends Cited {
  service: string;
  optional: boolean;
}

export interface PermissionService extends Cited {
  service: string;
  mainAction: string | null;
}

export interface RequiredPermission extends Cited {
  permission: string;
  action: string | null;
  joinType: string | null;
}

export interface ServiceDef extends Cited {
  name: string;
  component: string;
  engine: string;
  location: string | null;
  invoke: string | null;
  auth: boolean | null;
  useTransaction: boolean | null;
  description: string | null;
  implementsServices: Implements[];
  permissionServices: PermissionService[];
  requiredPermissions: RequiredPermission[];
  /** default-entity-name and the entity-name of the auto-attributes, sorted. */
  entities: string[];
  /** The services an engine="group" service invokes, in order. */
  invokes: string[];
}

export interface EcaAction extends Cited {
  service: string;
  mode: string | null;
  runAsUser: string | null;
  persist: boolean | null;
}

export interface EcaRule extends Cited {
  trigger: string;
  event: string;
  runOnError: boolean | null;
  runOnFailure: boolean | null;
  /** The conditions, each written as text. */
  conditions: string[];
  actions: EcaAction[];
  component: string;
}

export interface ReadFile<T> {
  items: T[];
  /** sha256 of the bytes, for the snapshot of the run. */
  hash: string;
}

const bool = (v: string | undefined): boolean | null => (v === "true" ? true : v === "false" ? false : null);
const squash = (s: string): string | null => {
  const t = s.replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
};

function readXml(codebase: string, file: string): { root: Xml | null; hash: string } {
  const bytes = readFileSync(join(codebase, file));
  return { root: parseXml(decode(bytes).text), hash: sha256(bytes) };
}

function readService(el: Xml, file: string, component: string): ServiceDef | null {
  const name = el.attrs.name;
  if (name === undefined || name === "") return null;
  const entities = new Set<string>();
  if (el.attrs["default-entity-name"]) entities.add(el.attrs["default-entity-name"]);
  const def: ServiceDef = {
    name,
    component,
    file,
    line: el.line,
    engine: el.attrs.engine ?? "unknown",
    location: el.attrs.location || null,
    invoke: el.attrs.invoke || null,
    auth: bool(el.attrs.auth),
    useTransaction: bool(el.attrs["use-transaction"]),
    description: null,
    implementsServices: [],
    permissionServices: [],
    requiredPermissions: [],
    entities: [],
    invokes: [],
  };
  for (const c of el.children) {
    switch (local(c.name)) {
      case "description":
        def.description = squash(c.text);
        break;
      case "implements":
        if (c.attrs.service)
          def.implementsServices.push({
            service: c.attrs.service,
            optional: c.attrs.optional === "true",
            file,
            line: c.line,
          });
        break;
      case "permission-service":
        if (c.attrs["service-name"])
          def.permissionServices.push({
            service: c.attrs["service-name"],
            mainAction: c.attrs["main-action"] ?? null,
            file,
            line: c.line,
          });
        break;
      case "required-permissions":
        for (const p of childrenNamed(c, "check-permission"))
          if (p.attrs.permission)
            def.requiredPermissions.push({
              permission: p.attrs.permission,
              action: p.attrs.action ?? null,
              joinType: c.attrs["join-type"] ?? null,
              file,
              line: p.line,
            });
        break;
      case "auto-attributes":
        if (c.attrs["entity-name"]) entities.add(c.attrs["entity-name"]);
        break;
      case "group":
        for (const i of childrenNamed(c, "invoke")) if (i.attrs.name) def.invokes.push(i.attrs.name);
        break;
    }
  }
  def.entities = [...entities].sort();
  return def;
}

/** The services of one service-resource type="model" file, in document order. */
export function readServiceFile(codebase: string, file: string, component: string): ReadFile<ServiceDef> {
  const { root, hash } = readXml(codebase, file);
  const items: ServiceDef[] = [];
  if (root !== null && local(root.name) === "services")
    for (const s of childrenNamed(root, "service")) {
      const def = readService(s, file, component);
      if (def !== null) items.push(def);
    }
  return { items, hash };
}

function conditionText(c: Xml): string {
  const field = c.attrs["field-name"] ?? "";
  switch (local(c.name)) {
    case "condition":
      return [field, c.attrs.operator, c.attrs.value].filter((x) => x !== undefined && x !== "").join(" ");
    case "condition-field":
      return `${field} ${c.attrs.operator ?? ""} field ${c.attrs["to-field-name"] ?? ""}`.replace(/\s+/g, " ").trim();
    case "condition-service":
      return `service ${c.attrs["service-name"] ?? ""}`.trim();
    default:
      return local(c.name);
  }
}

/** The rules of one service-resource type="eca" file, in document order. */
export function readEcaFile(codebase: string, file: string, component: string): ReadFile<EcaRule> {
  const { root, hash } = readXml(codebase, file);
  const items: EcaRule[] = [];
  if (root !== null && local(root.name) === "service-eca")
    for (const e of childrenNamed(root, "eca")) {
      if (!e.attrs.service) continue;
      items.push({
        trigger: e.attrs.service,
        event: e.attrs.event ?? "",
        runOnError: bool(e.attrs["run-on-error"]),
        runOnFailure: bool(e.attrs["run-on-failure"]),
        conditions: e.children.filter((c) => local(c.name).startsWith("condition")).map(conditionText),
        actions: childrenNamed(e, "action")
          .filter((a) => a.attrs.service)
          .map((a) => ({
            service: a.attrs.service as string,
            mode: a.attrs.mode ?? null,
            runAsUser: a.attrs["run-as-user"] ?? null,
            persist: bool(a.attrs.persist),
            file,
            line: a.line,
          })),
        file,
        line: e.line,
        component,
      });
    }
  return { items, hash };
}

/** The files of a component's service-resource lines of a type, as repository-relative paths. */
export function serviceFiles(c: Component, type: string): { file: string; line: number }[] {
  return c.serviceResources
    .filter((r) => r.type === type && r.location !== "")
    .map((r) => ({ file: `${c.rel}/${r.location}`, line: r.line }));
}
