// Who writes or reads one table (VIEWS-BRIEF 8.4, "Par domaine"), pure: the rows of view:table_use read into one row
// per component, the screens on one side and the batch jobs on the other, and the sentence above them. What reaches the
// table only through a program shared by many jobs is kept apart: it is in no count but its own. What reaches it through
// a program common to a few jobs is counted, and every count says how many of those are to be confirmed.
import type { ViewCell } from "@kanopai/server/contract";
import { rowsOf, type ViewResult } from "../../api/mcp.ts";
import { CITED, DATABASE_CODE } from "../../words.ts";
import { isRef } from "../cells.ts";
import { codeName, componentOf, type DeclaredComponent, fileOfKey } from "../components.ts";

/** One thing a screen offers, or an entry point no screen leads to. */
export interface Act {
  key: string;
  label: string;
  /** What the code calls it, when it has no label of its own. */
  id: string | null;
  writes: boolean;
  /** A write only a shared program would do. */
  mayWrite: boolean;
  confirmed: boolean;
  /** Counted but to be confirmed: how many jobs launch the program its path goes through; null when it is certain. */
  launchers: number | null;
  level: string;
  operations: string[];
  code: string | null;
  file: string | null;
}

export interface UseItem {
  kind: "screen" | "entry" | "job" | "table";
  key: string;
  /** The hub's id of the element. */
  id: string;
  title: string;
  /** A second name shown in grey: the class of a screen without a title, the code of a job. */
  sub: string | null;
  /** Its component, or its application on a platform of applications; null when nothing says it. */
  domain: string | null;
  writes: boolean;
  confirmed: boolean;
  /** As in Act: set when nothing it does the way it is counted (it writes, or it reads) is certain. */
  launchers: number | null;
  file: string | null;
  /** The program of its own a job launches. */
  program: string | null;
  /** The job this one asks for, when only that one touches the table: its key, then its name. */
  through: string | null;
  acts: Act[];
}

export interface UseRow {
  domain: string | null;
  left: UseItem[];
  jobs: UseItem[];
}

/** « 3 écrans », « 1 requête », « Aucun traitement ». */
export interface Noun {
  one: string;
  many: string;
  feminine: boolean;
}
const SCREEN: Noun = { one: "écran", many: "écrans", feminine: false };
export const JOB: Noun = { one: "traitement", many: "traitements", feminine: false };
const REQUEST: Noun = { one: "requête", many: "requêtes", feminine: true };
const ACTION: Noun = { one: "action", many: "actions", feminine: true };
const ENTRY: Noun = { one: "point d'entrée", many: "points d'entrée", feminine: false };

export const counted = (n: number, w: Noun): string => `${n} ${n > 1 ? w.many : w.one}`;

export interface TableUse {
  rows: UseRow[];
  /** What the left side counts: screens, or the entry points themselves when no screen leads to any. */
  noun: Noun;
  /** What a screen offers: buttons are actions, the rest requests. */
  offered: Noun;
  /** Reached through a shared program only; loose holds the entry points no screen leads to. */
  doubtful: { left: UseItem[]; loose: UseItem[]; jobs: UseItem[] };
  /** Confirmed entry points no screen leads to, when the others have one. */
  loose: UseItem[];
  /** The hub gave fewer rows than it holds: every count is a minimum. */
  cut: boolean;
}

const str = (c: ViewCell | undefined): string | null => (typeof c === "string" && c !== "" ? c : null);
const num = (c: ViewCell | undefined): number | null => (typeof c === "number" ? c : null);
const byTitle = (a: UseItem, b: UseItem) =>
  Number(b.writes) - Number(a.writes) || a.title.localeCompare(b.title, "fr") || a.key.localeCompare(b.key);

const OPENING = new Set(["WM_INITDIALOG", "WM_CREATE"]);

/** « Save (OrderDlg::OnSave) » → « Save »: the method behind a button is not its name. */
export function actLabel(button: string | null, label: string, kind: string | null): Pick<Act, "label" | "id"> {
  if (button !== null) return { label: button, id: null };
  if (kind !== "windows_command") return { label, id: null };
  const id = label.replace(/ \([^()]*\)$/, "");
  if (OPENING.has(id)) return { label: "Ouverture de l'écran", id };
  return { label: "Action sans libellé", id };
}

/** « ACC_CLOSE (Month-end closing) » → « Month-end closing », ACC_CLOSE in grey; a job named by a number takes its service's name. */
export function jobTitle(label: string, program: string | null): Pick<UseItem, "title" | "sub"> {
  const m = /^(\S+) \((.+)\)$/.exec(label);
  if (m !== null) return { title: m[2] as string, sub: m[1] as string };
  if (program !== null && !program.includes("#")) return { title: codeName(program), sub: label };
  return { title: label, sub: null };
}

/** What view:table_use knows of each entry point and job: confirmed or not, and what its confirmed path does. */
export interface Known {
  confirmed: boolean;
  writes: boolean;
  operations: string[] | null;
  launchers: number | null;
}
export type Certainty = ReadonlyMap<string, Known>;

export function certaintyOf(result: Pick<ViewResult, "columns" | "rows">): Certainty {
  const out = new Map<string, Known>();
  for (const r of rowsOf(result))
    if (r.element !== undefined && isRef(r.element))
      out.set(r.element.natural_key, {
        confirmed: r.confirmed === true,
        writes: r.writes === true,
        operations: Array.isArray(r.operations) ? r.operations.filter((o): o is string => typeof o === "string") : null,
        launchers: num(r.launchers),
      });
  return out;
}

/** The rows of view:table_use; null when a required column is missing. */
export function readTableUse(
  result: Pick<ViewResult, "columns" | "rows"> & { truncated?: boolean },
  components: readonly DeclaredComponent[] | null,
): TableUse | null {
  for (const c of ["layer", "element", "screen", "confirmed", "writes"]) if (!result.columns.includes(c)) return null;
  const rows = rowsOf(result);
  const domainOf = (file: string | null, part: string | null): string | null =>
    components !== null && components.length > 0 ? componentOf(file, components) : part;
  const screens = new Map<string, UseItem>();
  const entries = new Map<string, UseItem>();
  const jobs: UseItem[] = [];
  const kinds = new Set<string | null>();
  for (const r of rows) {
    const e = r.element;
    if (e === undefined || !isRef(e)) continue;
    const part = str(r.part);
    const file = str(r.file);
    const code = str(r.code);
    const operations = Array.isArray(r.operations) ? r.operations.filter((o) => typeof o === "string") : [];
    const name = e.label || e.natural_key;
    const confirmed = r.confirmed === true;
    const common = {
      key: e.natural_key,
      writes: r.writes === true,
      mayWrite: r.may_write === true && r.writes !== true,
      confirmed,
      launchers: num(r.launchers),
      level: str(r.level) ?? "asserted",
      operations: operations as string[],
      code,
      file,
    };
    if (r.layer === "job") {
      const program = str(r.program);
      const place = str(r.place);
      jobs.push({
        kind: "job",
        key: common.key,
        id: e.id,
        ...jobTitle(name, program),
        domain: place === null ? null : domainOf(fileOfKey(place), part),
        writes: common.writes,
        confirmed,
        launchers: common.launchers,
        file,
        program,
        through: str(r.through),
        acts: [{ ...common, label: name, id: null }],
      });
      continue;
    }
    const kind = str(r.kind);
    kinds.add(kind);
    const act: Act = { ...common, ...actLabel(str(r.button), name, kind) };
    const s = r.screen;
    const own = s !== undefined && s !== null && isRef(s) ? s : null;
    const into = own === null ? entries : screens;
    // the same key can name two elements of two graphs
    const id = own?.id ?? e.id;
    let item = into.get(id);
    if (item === undefined) {
      const screenFile = str(r.screen_file);
      const cls = str(r.screen_class);
      const title =
        own === null
          ? act.label
          : (str(r.screen_title) ??
            (r.screen_kind === "menu" ? "Menu principal" : cls !== null ? "Écran sans titre" : own.label));
      item = {
        kind: own === null ? "entry" : "screen",
        key: id,
        id,
        title,
        sub: own === null ? act.id : str(r.screen_title) === null ? cls : null,
        domain:
          domainOf(own === null ? file : screenFile, part) ??
          domainOf(code === null ? null : fileOfKey(code), part) ??
          null,
        writes: false,
        confirmed: false,
        launchers: null,
        file: own === null ? file : screenFile,
        program: null,
        through: null,
        acts: [],
      };
      into.set(id, item);
    }
    item.acts.push(act);
    item.confirmed ||= confirmed;
    item.writes ||= confirmed && act.writes;
  }
  const jobNames = new Map(jobs.map((j) => [j.key, j.title]));
  for (const j of jobs)
    if (j.through !== null) j.through = jobNames.get(j.through) ?? j.through.slice(j.through.lastIndexOf("#") + 1);
  for (const i of [...screens.values(), ...entries.values()]) {
    i.launchers = launchersOf(i);
  }
  for (const i of screens.values())
    i.acts.sort(
      (a, b) =>
        Number(b.confirmed) - Number(a.confirmed) ||
        Number(b.writes) - Number(a.writes) ||
        a.label.localeCompare(b.label, "fr"),
    );
  const offered = kinds.size === 0 || !kinds.has("windows_command") ? REQUEST : kinds.size === 1 ? ACTION : ENTRY;
  const byScreen = screens.size > 0 || entries.size === 0;
  const left = [...(byScreen ? screens : entries).values()];
  const total = rows[0]?.total;

  const of = new Map<string | null, UseRow>();
  const at = (domain: string | null): UseRow => {
    let row = of.get(domain);
    if (row === undefined) {
      row = { domain, left: [], jobs: [] };
      of.set(domain, row);
    }
    return row;
  };
  for (const i of left) if (i.confirmed) at(i.domain).left.push(i);
  for (const i of jobs) if (i.confirmed) at(i.domain).jobs.push(i);
  for (const row of of.values()) {
    row.left.sort(byTitle);
    row.jobs.sort(byTitle);
    nameTwins(row.left);
  }
  const doubtful = {
    left: left.filter((i) => !i.confirmed).sort(byTitle),
    loose: byScreen ? [...entries.values()].filter((i) => !i.confirmed).sort(byTitle) : [],
    jobs: jobs.filter((i) => !i.confirmed).sort(byTitle),
  };
  return {
    rows: [...of.values()].sort(
      (a, b) =>
        Number(a.domain === null) - Number(b.domain === null) ||
        writersOf(b) - writersOf(a) ||
        b.left.length + b.jobs.length - (a.left.length + a.jobs.length) ||
        String(a.domain).localeCompare(String(b.domain), "fr"),
    ),
    noun: byScreen ? SCREEN : offered,
    offered,
    doubtful,
    loose: byScreen ? [...entries.values()].filter((i) => i.confirmed).sort(byTitle) : [],
    cut: result.truncated === true || (typeof total === "number" && rows.length < total),
  };
}

/** Set when nothing the element does the way it is counted (it writes, or it reads) is certain. */
export function launchersOf(i: Pick<UseItem, "acts" | "writes">): number | null {
  const held = i.acts.filter((a) => a.confirmed && a.writes === i.writes);
  return held.length > 0 && held.every((a) => a.launchers !== null)
    ? Math.max(...held.map((a) => a.launchers ?? 0))
    : null;
}

/** Two screens of one domain with the same title are told apart by the first name of their file. */
export function nameTwins(items: UseItem[]): void {
  const seen = new Map<string, number>();
  for (const i of items) if (i.sub === null) seen.set(i.title, (seen.get(i.title) ?? 0) + 1);
  for (const i of items)
    if (i.sub === null && (seen.get(i.title) ?? 0) > 1) i.sub = i.key.slice(i.key.search(/[^/#|]*$/)) || null;
}

export const writes = (items: readonly UseItem[]): number => items.filter((i) => i.writes).length;
const writersOf = (r: UseRow): number => writes(r.left) + writes(r.jobs);

export const sum = (use: TableUse, side: "left" | "jobs", only = false): number =>
  use.rows.reduce((n, r) => n + (only ? writes(r[side]) : r[side].length), 0);

/** Those counted, but to be confirmed: their path goes through a program common to a few jobs. */
export const unsure = (items: readonly UseItem[]): number => items.filter((i) => i.launchers !== null).length;

/** « programme commun à 5 traitements, à confirmer » */
export const commonLine = (launchers: number): string => `programme commun à ${launchers} traitements, à confirmer`;

/** The hub follows the calls, not the conditions around them: what it counts can happen, it does not say it does. */
export const can = (n: number): string => (n > 1 ? "peuvent" : "peut");
export const accessOf = (writes: boolean): string => (writes ? "peut écrire" : "peut lire");

const none = (w: Noun): string => `${w.feminine ? "aucune" : "aucun"} ${w.one}`;

/** « , dont 5 traitements à confirmer » after a sentence that counts `all` things; "" when all are certain. */
export function toConfirm(all: number, sides: readonly { word: Noun; n: number }[]): string {
  const some = sides.filter((s) => s.n > 0);
  const n = some.reduce((t, s) => t + s.n, 0);
  if (n === 0) return "";
  if (n < all) return `, dont ${both(some.map((s) => counted(s.n, s.word)))} à confirmer`;
  return n === 1 ? ", à confirmer" : `, ${some.every((s) => s.word.feminine) ? "toutes" : "tous"} à confirmer`;
}
const both = (parts: string[]): string => parts.join(" et ");

/** Nothing certain writes to the table, as far as the hub sees. */
export const noWriter = (use: TableUse): boolean => use.rows.every((r) => writersOf(r) === 0);

/** Code of the database names the table: the rows of view:map_thread read on it, one step. */
export const citedBy = (rows: readonly Record<string, unknown>[]): boolean =>
  rows.some((r) => r.side === "into" && r.step === 1 && r.link === "references" && DATABASE_CODE.has(String(r.type)));

/** The sentence above the rows, in the parts the screen sets apart: who writes, where, who only reads. */
export function headline(use: TableUse, table: string, cited = false): { text: string; strong: boolean }[] {
  const sides = (["left", "jobs"] as const).map((side) => {
    const all = sum(use, side);
    const w = sum(use, side, true);
    const items = use.rows.flatMap((x) => x[side]);
    const wDoubt = unsure(items.filter((i) => i.writes));
    return { word: side === "left" ? use.noun : JOB, all, w, r: all - w, wDoubt, rDoubt: unsure(items) - wDoubt };
  });
  // a kind of access the application does not have is not a zero worth saying
  const known = sides.filter((s) => s.all > 0);
  const said = known.length > 0 ? known : sides;
  // a zero is what the hub sees, never a fact about the application: a path may go where it does not read
  const seen = `${use.cut ? "Dans ce qu'il a rendu, le hub ne voit" : "Le hub ne voit"} ${none(
    (said[0] as { word: Noun }).word,
  )}${said[1] === undefined ? "" : ` ni ${none(said[1].word)}`}`;
  const cites = cited ? [{ text: CITED, strong: false }] : [];
  if (known.length === 0) return [{ text: `${seen} atteindre ${table} de façon certaine.`, strong: true }, ...cites];

  const out: { text: string; strong: boolean }[] = [];
  const w = sides.reduce((n, s) => n + s.w, 0);
  const r = sides.reduce((n, s) => n + s.r, 0);
  const least = use.cut ? "Au moins " : "";
  if (w === 0) out.push({ text: `${seen} écrire dans ${table}.`, strong: true }, ...cites);
  else {
    const who = both(sides.filter((s) => s.w > 0).map((s) => counted(s.w, s.word)));
    const doubt = toConfirm(
      w,
      sides.map((s) => ({ word: s.word, n: s.wDoubt })),
    );
    const domains = use.rows.filter((x) => x.domain !== null);
    const where = domains.filter((x) => writersOf(x) > 0).length;
    const inside =
      domains.length < 2 || where === 0
        ? ""
        : where === domains.length
          ? `, dans les ${where} domaines concernés`
          : `, dans ${where} des ${domains.length} domaines concernés`;
    out.push({ text: `${least}${who} ${can(w)} écrire dans ${table}${doubt}${inside}.`, strong: true });
  }
  if (r > 0) {
    const who = both(
      sides
        .filter((s) => s.r > 0)
        .map((s) =>
          s.w > 0
            ? `${s.r} ${s.r > 1 ? "autres" : "autre"} ${s.r > 1 ? s.word.many : s.word.one}`
            : counted(s.r, s.word),
        ),
    );
    const doubt = toConfirm(
      r,
      sides.map((s) => ({ word: s.word, n: s.rDoubt })),
    );
    out.push({
      text: `${w === 0 ? least : ""}${who} ${can(r)} la lire${doubt}.`,
      strong: false,
    });
  }
  return out;
}

/** « 17, dont 3 peuvent écrire »: the label at the end of a bar. */
export function barLabel(all: number, w: number, noun: Noun): string {
  if (all === 0) return "";
  if (w === 0) return String(all);
  if (w === all) return all === 1 ? "1, peut écrire" : `${all}, ${noun.feminine ? "toutes" : "tous"} peuvent écrire`;
  return `${all}, dont ${w} ${can(w)} écrire`;
}

/** « 7 actions, 2 peuvent écrire »: what a screen does to the table, its confirmed entry points only. */
export function screenLine(i: UseItem, offered: Noun): string {
  const sure = i.acts.filter((a) => a.confirmed);
  const of = sure.length > 0 ? sure : i.acts;
  const w = sure.filter((a) => a.writes).length;
  return `${counted(of.length, offered)}${w === 0 ? "" : `, ${w} ${can(w)} écrire`}`;
}

/** « peut écrire », « peut lire · à confirmer »: one entry point, for the side panel. */
export function actWords(a: Act): { word: string; doubt: boolean } {
  return { word: accessOf(a.writes), doubt: !a.confirmed || a.launchers !== null || a.level === "hypothesis" };
}
