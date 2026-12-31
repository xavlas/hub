// What one screen, batch job or entry point touches (the finished form « reach »), pure: rows of the documented columns
// read into the choices of the picker, then into one row per domain, the tables it can write on one side and those it
// can only read on the other. The rules are those of « Ce qu'un changement touche » read the other way (change/use.ts).
import type { ViewCell } from "@kanopai/server/contract";
import { rowsOf, type ViewResult } from "../../api/mcp.ts";
import { isRef } from "../cells.ts";
import type { CodeGroup } from "../change/layers.ts";
import { classOf } from "../change/layers.ts";
import {
  type Act,
  actLabel,
  can,
  counted,
  jobTitle,
  launchersOf,
  type UseItem,
  type UseRow,
  unsure,
} from "../change/use.ts";
import { componentOf, type DeclaredComponent, fileOfKey } from "../components.ts";

type Rows = Pick<ViewResult, "columns" | "rows"> & { truncated?: boolean };

/** The columns that say a view is drawn this way, whatever its name. */
export const REACH_COLUMNS = ["layer", "element", "data", "confirmed", "writes", "path"] as const;
export const isReach = (columns: readonly string[]): boolean => REACH_COLUMNS.every((c) => columns.includes(c));

const str = (c: ViewCell | undefined): string | null => (typeof c === "string" && c !== "" ? c : null);
const num = (c: ViewCell | undefined): number | null => (typeof c === "number" ? c : null);
const strings = (c: ViewCell | undefined): string[] =>
  Array.isArray(c) ? c.filter((x): x is string => typeof x === "string") : [];

export type SubjectKind = "screen" | "job" | "entry";
/** A person starts from what they see: screens first, then jobs, then the entry points no screen leads to. */
export const KINDS: readonly SubjectKind[] = ["screen", "job", "entry"];
export interface Subject {
  id: string;
  kind: SubjectKind;
  title: string;
  /** A second name: the class of a screen, the code of a job. */
  sub: string | null;
  file: string | null;
  /** The menu of a window: it leads to the other screens, so it comes after them. */
  menu: boolean;
  /** Tables it reaches, null when the view does not say. */
  tables: number | null;
}

const KIND_OF: Readonly<Record<string, SubjectKind>> = { template: "screen", start_point: "job" };

/** The rows of layer « choice »: what the view can be opened on, by kind, those that reach the most tables first. */
export function readSubjects(result: Rows): Subject[] {
  const out: Subject[] = [];
  for (const r of rowsOf(result)) {
    const e = r.element;
    if (r.layer !== "choice" || e === undefined || !isRef(e)) continue;
    const kind = KIND_OF[e.type] ?? "entry";
    const label = e.label || e.natural_key;
    const cls = str(r.class);
    const title = str(r.title);
    const named =
      kind === "job"
        ? jobTitle(label, null)
        : kind === "screen"
          ? {
              title: title ?? (r.widget === "menu" ? "Menu principal" : cls !== null ? "Écran sans titre" : label),
              sub: cls,
            }
          : { title: label, sub: null };
    out.push({ id: e.id, kind, ...named, file: str(r.file), menu: r.widget === "menu", tables: num(r.count) });
  }
  return out.sort(
    (a, b) =>
      KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
      Number(a.menu) - Number(b.menu) ||
      (b.tables ?? 0) - (a.tables ?? 0) ||
      a.title.localeCompare(b.title, "fr") ||
      a.id.localeCompare(b.id),
  );
}

export const NOUN: Readonly<Record<SubjectKind, { this: string; one: string; tab: string }>> = {
  screen: { this: "Cet écran", one: "écran", tab: "Écrans" },
  job: { this: "Ce traitement", one: "traitement", tab: "Traitements" },
  entry: { this: "Ce point d'entrée", one: "point d'entrée", tab: "Autres" },
};

export const TABLE = { one: "table", many: "tables", feminine: true };
export const ACTION = { one: "action", many: "actions", feminine: true };

/** One way from an entry point of the subject to a table. */
export interface Link {
  act: string;
  table: string;
  writes: boolean;
  confirmed: boolean;
  launchers: number | null;
  level: string;
  /** Natural keys, from the entry point to the table. */
  path: string[];
  /** The domains of the code on the path, in its order. */
  domains: string[];
}

export interface TouchedTable extends UseItem {
  kind: "table";
}

export interface SubjectReach {
  /** left: the tables it can write; jobs: those it can only read. */
  rows: UseRow[];
  tables: TouchedTable[];
  /** Reached through a shared program only: in no count but their own. */
  doubtful: TouchedTable[];
  links: Link[];
  acts: {
    key: string;
    label: string;
    id: string | null;
    writes: boolean;
    launchers: number | null;
    file: string | null;
  }[];
  cut: boolean;
}

const byName = (a: UseItem, b: UseItem) => a.title.localeCompare(b.title, "fr") || a.key.localeCompare(b.key);
export const OUTSIDE = "Sans domaine";

/** The rows of one subject; null when a column of the form is missing. */
export function readSubjectReach(result: Rows, components: readonly DeclaredComponent[] | null): SubjectReach | null {
  if (!isReach(result.columns)) return null;
  const monolith = components !== null && components.length > 0;
  const domainOf = (key: string | undefined, part: string | null): string | null =>
    monolith ? componentOf(key === undefined ? null : fileOfKey(key), components) : part;
  const tables = new Map<string, TouchedTable & { rank: number }>();
  const links: Link[] = [];
  const acts = new Map<string, SubjectReach["acts"][number] & { ways: Act[] }>();
  for (const r of rowsOf(result)) {
    const [e, d] = [r.element, r.data];
    if (r.layer === "choice" || e === undefined || !isRef(e) || d === undefined || !isRef(d)) continue;
    const path = strings(r.path);
    const code = path.filter((k) => fileOfKey(k) !== null);
    const part = str(r.part);
    const label = e.label || e.natural_key;
    const named =
      r.layer === "job"
        ? { label: jobTitle(label, null).title, id: null }
        : actLabel(str(r.button), label, str(r.kind));
    const act: Act = {
      key: e.id,
      ...named,
      writes: r.writes === true,
      mayWrite: r.may_write === true && r.writes !== true,
      confirmed: r.confirmed === true,
      launchers: num(r.launchers),
      level: str(r.level) ?? "asserted",
      operations: strings(r.operations),
      code: code[code.length - 1] ?? str(r.code),
      file: str(r.file),
    };
    let table = tables.get(d.id);
    if (table === undefined) {
      const name = d.natural_key.slice(d.natural_key.indexOf(":") + 1);
      table = {
        kind: "table",
        key: d.id,
        id: d.id,
        title: name,
        sub: d.type === "table" ? null : "vue",
        domain: null,
        writes: false,
        confirmed: false,
        launchers: null,
        file: null,
        program: str(r.program),
        through: str(r.through),
        acts: [],
        rank: Number.POSITIVE_INFINITY,
      };
      tables.set(d.id, table);
    }
    table.acts.push(act);
    table.confirmed ||= act.confirmed;
    table.writes ||= act.confirmed && act.writes;
    // the domain of a table is that of the code that touches it: a certain write first, then the shortest path
    const rank =
      (act.confirmed ? 0 : 1000) +
      (act.confirmed && act.writes ? 0 : 400) +
      (act.launchers === null ? 0 : 200) +
      path.length;
    if (rank < table.rank) {
      table.rank = rank;
      table.domain = domainOf(code[code.length - 1], str(r.place) ?? part);
    }
    const domains = [...new Set(code.map((k) => domainOf(k, str(r.place) ?? part) ?? OUTSIDE))];
    links.push({
      act: e.id,
      table: d.id,
      writes: act.writes,
      confirmed: act.confirmed,
      launchers: act.launchers,
      level: act.level,
      path,
      domains,
    });
    let own = acts.get(e.id);
    if (own === undefined) {
      own = { key: e.id, ...named, writes: false, launchers: null, file: act.file, ways: [] };
      acts.set(e.id, own);
    }
    if (act.confirmed) own.ways.push(act);
  }
  const all: TouchedTable[] = [...tables.values()].map(({ rank: _, ...t }) => ({
    ...t,
    launchers: launchersOf(t),
    acts: [...t.acts].sort(
      (a, b) =>
        Number(b.confirmed) - Number(a.confirmed) ||
        Number(b.writes) - Number(a.writes) ||
        a.label.localeCompare(b.label, "fr"),
    ),
  }));
  const of = new Map<string | null, UseRow>();
  const sure = all.filter((t) => t.confirmed).sort(byName);
  for (const t of sure) {
    let row = of.get(t.domain);
    if (row === undefined) {
      row = { domain: t.domain, left: [], jobs: [] };
      of.set(t.domain, row);
    }
    row[t.writes ? "left" : "jobs"].push(t);
  }
  return {
    rows: [...of.values()].sort(
      (a, b) =>
        Number(a.domain === null) - Number(b.domain === null) ||
        b.left.length - a.left.length ||
        b.jobs.length - a.jobs.length ||
        String(a.domain).localeCompare(String(b.domain), "fr"),
    ),
    tables: sure,
    doubtful: all.filter((t) => !t.confirmed).sort(byName),
    links,
    acts: [...acts.values()]
      .filter((a) => a.ways.length > 0)
      .map(({ ways, ...a }) => {
        const w = ways.some((x) => x.writes);
        return { ...a, writes: w, launchers: launchersOf({ acts: ways, writes: w }) };
      })
      .sort((a, b) => Number(b.writes) - Number(a.writes) || a.label.localeCompare(b.label, "fr")),
    cut: result.truncated === true,
  };
}

/** « , dont 3 à confirmer » */
export function doubtWords(n: number, all: number): string {
  return n === 0 ? "" : n < all ? `, dont ${n} à confirmer` : all === 1 ? ", à confirmer" : ", toutes à confirmer";
}

/** « Cet écran peut écrire dans 12 tables, dont 3 à confirmer. Il peut en lire 45 autres. » */
export function reachHeadline(
  reach: SubjectReach,
  kind: SubjectKind,
  own = false,
): { text: string; strong: boolean }[] {
  // a view of the mission may keep some of the tables only: its numbers are said to be the view's
  const said = NOUN[kind].this;
  const who = own ? `Dans cette vue, ${said.toLowerCase()}` : said;
  const w = reach.tables.filter((t) => t.writes);
  const r = reach.tables.filter((t) => !t.writes);
  const sees = `${reach.cut ? "Dans ce qu'il a rendu, le hub" : own ? "Dans cette vue, le hub" : "Le hub"} ne voit ${said.toLowerCase()}`;
  const least = reach.cut ? "au moins " : "";
  if (w.length + r.length === 0) return [{ text: `${sees} atteindre aucune table de façon certaine.`, strong: true }];
  const read = `${r.length}${w.length > 0 ? ` ${r.length > 1 ? "autres" : "autre"}` : ""}${doubtWords(unsure(r), r.length)}`;
  return [
    {
      text:
        w.length === 0
          ? `${sees} écrire dans aucune table.`
          : `${who} peut écrire dans ${least}${counted(w.length, TABLE)}${doubtWords(unsure(w), w.length)}.`,
      strong: true,
    },
    ...(r.length === 0 ? [] : [{ text: `Il peut en lire ${read}.`, strong: false }]),
  ];
}

/** A method is held by its class; a function of its own, by its file (a program). */
const holderOf = (key: string, file: string): string =>
  key.startsWith("function:") && !key.includes("::") ? file.slice(file.lastIndexOf("/") + 1) : classOf(key);

/** The code on the confirmed ways of the links given, one group per domain, its classes and how many methods each holds. */
export function groupsOf(links: readonly Link[], components: readonly DeclaredComponent[] | null): CodeGroup[] {
  const monolith = components !== null && components.length > 0;
  const groups = new Map<string, Map<string, Set<string>>>();
  for (const l of links) {
    if (!l.confirmed) continue;
    for (const k of l.path) {
      const file = fileOfKey(k);
      if (file === null) continue;
      const name = monolith ? (componentOf(file, components) ?? OUTSIDE) : (l.domains[0] ?? OUTSIDE);
      let classes = groups.get(name);
      if (classes === undefined) {
        classes = new Map();
        groups.set(name, classes);
      }
      const cls = holderOf(k, file);
      const methods = classes.get(cls) ?? new Set<string>();
      methods.add(k);
      classes.set(cls, methods);
    }
  }
  return [...groups]
    .map(([name, classes]) => ({
      name,
      methods: [...classes.values()].reduce((n, m) => n + m.size, 0),
      access: 0,
      members: new Set([...classes.values()].flatMap((m) => [...m])),
      reaches: new Set<string>(),
      classes: [...classes]
        .map(([c, m]) => ({ name: c, count: m.size }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    }))
    .sort(
      (a, b) =>
        Number(a.name === OUTSIDE) - Number(b.name === OUTSIDE) ||
        b.methods - a.methods ||
        a.name.localeCompare(b.name),
    );
}

export const canBe = (n: number): string => `${can(n)} être ${n > 1 ? "écrites" : "écrite"}`;
