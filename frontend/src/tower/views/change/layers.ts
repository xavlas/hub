// What a change touches (VIEWS-BRIEF 8.4, "Ce qu'un changement touche"), pure: the rows of view:table_reach read into
// four layers (screens and requests, code grouped by component, batch jobs, data), the band of four figures, and what
// a choice lights. Then the placement of the drawing, after the mockup (W/parts/Changement.logic.js): four columns,
// one bus per gutter, a line from each element to the layer it reaches.
import type { ViewCell, ViewElementRef } from "@kanopai/server/contract";
import { rowsOf, type ViewResult } from "../../api/mcp.ts";
import { isRef } from "../cells.ts";
import { componentOf, type DeclaredComponent, fileOfKey } from "../components.ts";
import type { Certainty } from "./use.ts";

export type ReachLayer = "screen" | "entry" | "access" | "caller" | "table";

export interface ReachRow {
  layer: ReachLayer;
  element: ViewElementRef;
  file: string | null;
  part: string | null;
  below: string | null;
  /** The entry points a screen leads to. */
  leads?: string[];
  hops: number | null;
  operations: string[] | null;
  writes: boolean;
  level: string | null;
  /** The rows the layer holds, cut or not; null when the hub cannot say, undefined on a hub whose view has no total. */
  total?: number | null;
  /** What kind of entry point it is, as web_ui records it; null elsewhere and on a hub whose view does not say. */
  kind?: string | null;
  /** Counted but to be confirmed: how many jobs launch the program on its path (view:table_use). */
  launchers?: number | null;
}

const LAYERS: ReadonlySet<string> = new Set(["screen", "entry", "access", "caller", "table"]);
const str = (c: ViewCell | undefined): string | null => (typeof c === "string" && c !== "" ? c : null);
/** A list of names; a single one on a hub whose view gives a screen one entry point only. */
const strings = (c: ViewCell | undefined): string[] =>
  (Array.isArray(c) ? c : [c]).filter((x): x is string => typeof x === "string" && x !== "");

/** The rows of view:table_reach, or of any view with the same columns; null when a required column is missing. */
export function readReachRows(result: Pick<ViewResult, "columns" | "rows">): ReachRow[] | null {
  for (const c of ["layer", "element", "below", "writes"]) if (!result.columns.includes(c)) return null;
  const out: ReachRow[] = [];
  for (const r of rowsOf(result)) {
    const layer = str(r.layer);
    const element = r.element;
    if (layer === null || !LAYERS.has(layer) || element === undefined || !isRef(element)) continue;
    out.push({
      layer: layer as ReachLayer,
      element,
      file: str(r.file),
      part: str(r.part),
      below: str(r.below),
      ...(layer === "screen" ? { leads: strings(r.below) } : {}),
      hops: typeof r.hops === "number" ? r.hops : null,
      operations: Array.isArray(r.operations) ? r.operations.filter((o): o is string => typeof o === "string") : null,
      writes: r.writes === true,
      level: str(r.level),
      ...(result.columns.includes("total") ? { total: typeof r.total === "number" ? r.total : null } : {}),
      kind: str(r.kind),
    });
  }
  return out;
}

/** What the entry points of this table are called on screen, in the singular, the plural and as a title. */
export interface EntryWords {
  one: string;
  many: string;
  title: string;
  /** What a screen does with them, after the word. */
  sent: string;
}

const REQUESTS: EntryWords = { one: "requête", many: "requêtes", title: "Requêtes", sent: "qu'il envoie" };
const ACTIONS: EntryWords = { one: "action", many: "actions", title: "Actions", sent: "qu'il propose" };
const ENTRIES: EntryWords = {
  one: "point d'entrée",
  many: "points d'entrée",
  title: "Points d'entrée",
  sent: "qu'il appelle",
};

/** A button or a menu command of a desktop screen sends no HTTP request, every other kind of entry point does. */
export function entryWords(kinds: readonly (string | null | undefined)[]): EntryWords {
  const commands = kinds.filter((k) => k === "windows_command").length;
  if (commands === 0) return REQUESTS;
  return commands === kinds.length ? ACTIONS : ENTRIES;
}

/** « pkg::Class::method » or a method key → its class. */
export function classOf(key: string): string {
  if (key.startsWith("file:")) return key.slice(key.lastIndexOf("/") + 1).replace(/^file:/, "");
  const tail = key.includes("#") ? key.slice(key.indexOf("#") + 1) : key;
  const parts = tail.split("::");
  return parts.length >= 2 ? (parts[parts.length - 2] as string) : tail;
}

export interface Entry {
  key: string;
  label: string;
  file: string | null;
  /** The method implementing it. */
  method: string | null;
  writes: boolean;
  operations: string[];
  hops: number | null;
  level: string;
  /** As in ReachRow; null when it is certain. */
  launchers: number | null;
}

export interface Screen {
  key: string;
  label: string;
  file: string | null;
  /** The entry points it leads to. */
  entries: string[];
  level: string;
}

export interface CodeGroup {
  name: string;
  /** Methods and other pieces of code that access the table or call into what does. */
  methods: number;
  access: number;
  classes: { name: string; count: number }[];
  members: ReadonlySet<string>;
  /** The groups its callers reach. */
  reaches: ReadonlySet<string>;
}

export interface ChangeLayers {
  table: { key: string; name: string; file: string | null; level: string };
  screens: Screen[];
  requests: Entry[];
  /** What to call them. */
  words: EntryWords;
  jobs: Entry[];
  /** What the counts of the code count: methods, when all of it is methods. */
  code: { one: string; many: string };
  groups: CodeGroup[];
  referencedBy: string[];
  references: string[];
  /** The layers whose list the hub cut: their counts are a minimum. */
  cut: ReadonlySet<ReachLayer>;
  figures: {
    requests: number;
    writers: number;
    access: number;
    /** The group holding everything that accesses the table, when there is one. */
    accessIn: string | null;
    jobs: number;
    jobWriters: number;
    /** Among the writers, those to be confirmed. */
    unsureWriters: number;
    unsureJobWriters: number;
    referencing: number;
  };
}

/**
 * The group a code element belongs to: its component on a monolith, its application on a platform of applications.
 * Code with neither is not unknown: its file sits outside the paths the survey declared (tests, tools, an installer).
 */
function groupOf(r: ReachRow, components: readonly DeclaredComponent[] | null): string {
  if (components !== null && components.length > 0)
    return componentOf(r.file ?? fileOfKey(r.element.natural_key), components) ?? "hors des composants déclarés";
  return r.part ?? "hors des applications déclarées";
}

/** Rows per layer at which a view without a total column stopped. */
const OLD_LAYER_LIMIT = 300;

/** The layers the hub did not give whole: fewer rows than their total, or a total it does not know. */
export function cutLayers(rows: readonly ReachRow[], truncated = false): Set<ReachLayer> {
  const cut = new Set<ReachLayer>();
  const count = new Map<ReachLayer, number>();
  for (const r of rows) count.set(r.layer, (count.get(r.layer) ?? 0) + 1);
  for (const r of rows) {
    const n = count.get(r.layer) ?? 0;
    if (r.total === undefined ? r.layer !== "caller" && n >= OLD_LAYER_LIMIT : r.total === null || n < r.total)
      cut.add(r.layer);
  }
  // callers come last, so a list cut at its end has lost some of them, even when none is left to carry their total
  if (truncated) cut.add("caller");
  return cut;
}

/** What only a shared program leads to the table, taken out of the drawing and listed apart. */
export interface Doubtful {
  screens: string[];
  entries: string[];
  jobs: string[];
}

/**
 * The rows without what is not confirmed, totals included (the list is not cut for that), and what each confirmed
 * entry point does by its own path: the same rule as « Par domaine ».
 */
export function confirmedRows(
  rows: readonly ReachRow[],
  certainty: Certainty,
): { rows: ReachRow[]; doubtful: Doubtful } {
  const doubtful: Doubtful = { screens: [], entries: [], jobs: [] };
  const sure = (key: string) => certainty.get(key)?.confirmed !== false;
  const kept: ReachRow[] = [];
  for (const r of rows) {
    const { natural_key: key, label } = r.element;
    if (r.layer === "entry") {
      const known = certainty.get(key);
      if (!sure(key)) (r.element.type === "start_point" ? doubtful.jobs : doubtful.entries).push(label || key);
      else
        kept.push(
          known === undefined
            ? r
            : { ...r, writes: known.writes, operations: known.operations, launchers: known.launchers },
        );
    } else if (r.layer === "screen") {
      const leads = (r.leads ?? (r.below === null ? [] : [r.below])).filter(sure);
      if (leads.length === 0) doubtful.screens.push(label || key);
      else kept.push({ ...r, leads });
    } else kept.push(r);
  }
  const out = { entry: doubtful.entries.length + doubtful.jobs.length, screen: doubtful.screens.length };
  const less = (r: ReachRow): ReachRow =>
    (r.layer === "entry" || r.layer === "screen") && typeof r.total === "number"
      ? { ...r, total: r.total - out[r.layer] }
      : r;
  return { rows: kept.map(less), doubtful };
}

const byLabel = <T extends { label: string }>(a: T, b: T) => a.label.localeCompare(b.label);

export function changeLayers(
  rows: readonly ReachRow[],
  components: readonly DeclaredComponent[] | null,
  tableName = "",
  truncated = false,
): ChangeLayers {
  const toEntry = (r: ReachRow): Entry => ({
    key: r.element.natural_key,
    label: r.element.label || r.element.natural_key,
    file: r.file,
    method: r.below,
    writes: r.writes,
    operations: r.operations ?? [],
    hops: r.hops,
    level: r.level ?? "asserted",
    launchers: r.launchers ?? null,
  });
  const entries = rows.filter((r) => r.layer === "entry");
  const requests = entries
    .filter((r) => r.element.type !== "start_point")
    .map(toEntry)
    .sort(byLabel);
  const jobs = entries
    .filter((r) => r.element.type === "start_point")
    .map(toEntry)
    .sort((a, b) => Number(b.writes) - Number(a.writes) || byLabel(a, b));
  const screens = rows
    .filter((r) => r.layer === "screen")
    .map((r) => ({
      key: r.element.natural_key,
      label: r.element.label || r.element.natural_key,
      file: r.file,
      entries: r.leads ?? (r.below === null ? [] : [r.below]),
      level: r.level ?? "asserted",
    }))
    .sort(byLabel);

  const groupNames = new Map<string, string>();
  const access = rows.filter((r) => r.layer === "access");
  const callers = rows.filter((r) => r.layer === "caller");
  const accessKeys = new Set(access.map((r) => r.element.natural_key));
  const g = new Map<string, { access: Set<string>; all: Set<string>; reaches: Set<string> }>();
  const add = (r: ReachRow) => {
    const key = r.element.natural_key;
    const name = groupOf(r, components);
    groupNames.set(key, name);
    const e = g.get(name) ?? { access: new Set<string>(), all: new Set<string>(), reaches: new Set<string>() };
    e.all.add(key);
    if (r.layer === "access") e.access.add(key);
    g.set(name, e);
  };
  for (const r of access) add(r);
  for (const r of callers) if (!accessKeys.has(r.element.natural_key)) add(r);
  for (const r of callers) {
    const from = groupNames.get(r.element.natural_key);
    const to = r.below === null ? undefined : groupNames.get(r.below);
    if (from !== undefined && to !== undefined && from !== to) g.get(from)?.reaches.add(to);
  }
  const groups: CodeGroup[] = [...g.entries()]
    .map(([name, e]) => {
      const counts = new Map<string, number>();
      for (const k of e.all) counts.set(classOf(k), (counts.get(classOf(k)) ?? 0) + 1);
      return {
        name,
        methods: e.all.size,
        access: e.access.size,
        classes: [...counts.entries()]
          .map(([n, count]) => ({ name: n, count }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
        members: e.all,
        reaches: e.reaches,
      };
    })
    .sort((a, b) => b.access - a.access || b.methods - a.methods || a.name.localeCompare(b.name));

  const tables = rows.filter((r) => r.layer === "table");
  const name = (r: ReachRow) => r.element.label || r.element.natural_key.replace(/^[a-z_]+:/, "");
  const referencedBy = tables.filter((r) => r.below !== "references").map(name);
  const references = tables.filter((r) => r.below === "references").map(name);
  const accessGroups = groups.filter((x) => x.access > 0);

  return {
    table: { key: `table:${tableName}`, name: tableName, file: null, level: "asserted" },
    screens,
    requests,
    words: entryWords(rows.filter((r) => r.layer === "entry" && r.element.type === "entry_point").map((r) => r.kind)),
    jobs,
    // the readers also give a file, a class or a function that touches the table: they are no methods
    code: [...access, ...callers].every((r) => r.element.type === "method")
      ? { one: "méthode", many: "méthodes" }
      : { one: "élément du code", many: "éléments du code" },
    groups,
    referencedBy,
    references,
    cut: cutLayers(rows, truncated),
    figures: {
      requests: requests.length,
      writers: requests.filter((r) => r.writes).length,
      access: access.length,
      accessIn: accessGroups.length === 1 ? (accessGroups[0]?.name ?? null) : null,
      jobs: jobs.length,
      jobWriters: jobs.filter((j) => j.writes).length,
      unsureWriters: requests.filter((r) => r.writes && r.launchers !== null).length,
      unsureJobWriters: jobs.filter((j) => j.writes && j.launchers !== null).length,
      referencing: referencedBy.length,
    },
  };
}

export type Chosen =
  | { kind: "group"; key: string }
  | { kind: "request"; key: string }
  | { kind: "screen"; key: string }
  | { kind: "job"; key: string }
  | { kind: "table"; key: string };

/** « up »: leads to the choice (blue); « down »: what the choice reaches (teal). */
export type ChangeRole = "rest" | "chosen" | "up" | "down" | "dim";

export const itemId = (kind: Chosen["kind"], key: string): string => `${kind}:${key}`;

/** The groups an entry goes through: the group of its method, and the groups that method's callers chain reaches. */
export function groupsOfEntry(layers: ChangeLayers, entry: Entry): Set<string> {
  const out = new Set<string>();
  if (entry.method === null) return out;
  for (const gr of layers.groups) {
    if (!gr.members.has(entry.method)) continue;
    out.add(gr.name);
    for (const r of gr.reaches) out.add(r);
  }
  return out;
}

/** The role of every item once something is chosen, keyed by itemId; what is not listed is dimmed. */
export function litBy(layers: ChangeLayers, chosen: Chosen | null): Map<string, ChangeRole> {
  const roles = new Map<string, ChangeRole>();
  const all = [
    ...layers.screens.map((s) => itemId("screen", s.key)),
    ...layers.requests.map((r) => itemId("request", r.key)),
    ...layers.jobs.map((j) => itemId("job", j.key)),
    ...layers.groups.map((g) => itemId("group", g.name)),
    itemId("table", layers.table.key),
  ];
  if (chosen === null) {
    for (const id of all) roles.set(id, "rest");
    return roles;
  }
  for (const id of all) roles.set(id, "dim");
  const set = (id: string, r: ChangeRole) => {
    if (roles.get(id) !== "chosen") roles.set(id, r);
  };
  roles.set(itemId(chosen.kind, chosen.key), "chosen");
  const tableId = itemId("table", layers.table.key);
  const entryGroups = new Map<string, Set<string>>();
  for (const e of [...layers.requests, ...layers.jobs]) entryGroups.set(e.key, groupsOfEntry(layers, e));
  const lightEntryDown = (e: Entry) => {
    for (const gname of entryGroups.get(e.key) ?? []) set(itemId("group", gname), "down");
    set(tableId, "down");
  };

  if (chosen.kind === "table") {
    for (const id of all) set(id, "up");
    return roles;
  }
  if (chosen.kind === "group") {
    const g = layers.groups.find((x) => x.name === chosen.key);
    if (g === undefined) return roles;
    for (const e of layers.requests)
      if (entryGroups.get(e.key)?.has(g.name)) {
        set(itemId("request", e.key), "up");
        for (const s of layers.screens) if (s.entries.includes(e.key)) set(itemId("screen", s.key), "up");
      }
    for (const j of layers.jobs) if (entryGroups.get(j.key)?.has(g.name)) set(itemId("job", j.key), "up");
    for (const other of layers.groups) {
      if (other.reaches.has(g.name)) set(itemId("group", other.name), "up");
      if (g.reaches.has(other.name)) set(itemId("group", other.name), "down");
    }
    set(tableId, "down");
    return roles;
  }
  if (chosen.kind === "request" || chosen.kind === "job") {
    const e = (chosen.kind === "request" ? layers.requests : layers.jobs).find((x) => x.key === chosen.key);
    if (e === undefined) return roles;
    if (chosen.kind === "request")
      for (const s of layers.screens) if (s.entries.includes(e.key)) set(itemId("screen", s.key), "up");
    lightEntryDown(e);
    return roles;
  }
  const s = layers.screens.find((x) => x.key === chosen.key);
  for (const e of layers.requests)
    if (s?.entries.includes(e.key)) {
      set(itemId("request", e.key), "down");
      lightEntryDown(e);
    }
  return roles;
}

/** The common head of the requests (« /ordermgr/control/ »), written once above their list; "" when none. */
export function commonPrefix(labels: readonly string[]): string {
  if (labels.length < 2) return "";
  let p = labels[0] ?? "";
  for (const l of labels) while (!l.startsWith(p)) p = p.slice(0, -1);
  const cut = p.lastIndexOf("/");
  return cut > 0 ? p.slice(0, cut + 1) : "";
}
