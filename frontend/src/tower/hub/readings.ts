// The graphs of Hub in the words of a consultant: what each one holds, what its reader read out of what was present,
// what it set aside. A reader says it in the sentences of its perimeter (producers/*/src/delta.ts): the numbers are
// taken from those exact sentences, and any other sentence gives « non communiqué », never a guess.
import type { GraphView, SubmissionSummary } from "@kanopai/server/contract";
import type { HubGraph } from "../api/types.ts";
import { graphStyle } from "../explorer/graphs.ts";
import { clock, day, number, plural } from "../words.ts";
import { type Exclusion, exclusionsOf, lostAccesses } from "./exclusions.ts";

export const NOT_SAID = "non communiqué";

/** Names that differ from the Explorer's: here a graph is named after what was read. */
const NAMES: Readonly<Record<string, string>> = { batch: "Traitements", chain: "De l'action à la table" };

/** The graphs the hub needs to work, each with its line. */
const INTERNAL: Readonly<Record<string, readonly [string, string]>> = {
  anchors: ["Repères", "les applications et les dépôts de code auxquels les autres graphes se rattachent"],
  landscape: ["Paysage", "les parties de la plateforme : applications, bibliothèques, systèmes externes"],
  governance: ["Modèles", "les versions publiées des modèles de graphes, et les décisions prises sur eux"],
  view: ["Vues", "les vues enregistrées, livrées ou écrites pour la mission"],
  workshop: ["Ateliers", "les questions posées aux experts et leurs réponses"],
};
const ORDER = ["technical", "database", "data_access", "batch", "web_ui", "transaction_engine", "chain"];

export function graphName(ontology: string): string {
  return INTERNAL[ontology]?.[0] ?? NAMES[ontology] ?? graphStyle(ontology, []).name;
}

export interface Reading {
  /** « 3 fichiers sur 4 ». */
  read: string;
  /** What was set aside or not read; empty when the reader gave no number. */
  aside: string;
  /** What a setting may have left out with no number recorded. */
  uncounted?: string;
}

const numbers = (text: string, rule: RegExp): number[] | null => {
  const m = rule.exec(text);
  return m === null ? null : m.slice(1).map(Number);
};

const files = (n: number) => plural(n, "fichier");

/** The readers that leave out the files a setting names (folders, patterns, Pro*C) without recording how many. */
const FILTERED: ReadonlySet<string> = new Set([
  "technical",
  "database",
  "data_access",
  "batch",
  "web_ui",
  "transaction_engine",
]);

export function readingOf(g: Pick<HubGraph, "ontology" | "covers" | "excludes">): Reading {
  const r = said(g);
  if (!FILTERED.has(g.ontology)) return r;
  const other = /fichier|exclu|autre/.test(r.aside) ? "d'autres" : "des";
  return { ...r, uncounted: `un réglage peut écarter ${other} fichiers, non comptés ici` };
}

function said(g: Pick<HubGraph, "ontology" | "covers" | "excludes">): Reading {
  const covers = g.covers ?? "";
  const excludes = g.excludes.join("\n");
  switch (g.ontology) {
    case "technical": {
      const found = numbers(covers, /discovers \((\d+) files\)/)?.[0];
      if (found === undefined) break;
      const aside = numbers(covers, /except the (\d+) files under/)?.[0] ?? 0;
      return {
        read: `${files(found - aside)} sur ${number(found)}`,
        aside: aside === 0 ? "" : plural(aside, "exclu"),
      };
    }
    case "database": {
      const n = numbers(covers, /\((\d+) files, (\d+) read as /);
      if (n === null) break;
      const [found = 0, read = 0] = n;
      // the count is made after SCHEMA_PATTERN; a reader from before said « every file » in both cases
      const kept = /that SCHEMA_PATTERN keeps/.test(covers) ? "retenus par réglage" : "retenus par le lecteur";
      return {
        read: `${files(read)} sur ${number(found)} ${kept}`,
        aside: found > read ? `${plural(found - read, "autre")}, sans script reconnu` : "",
      };
    }
    case "data_access": {
      const n = numbers(covers, /the (\d+) C\+\+ access classes \((\d+) name their table\)/);
      const left = numbers(excludes, /\((\d+) \.pc files left out/)?.[0] ?? 0;
      const unread = lostAccesses(g.excludes);
      const aside = [
        ...(unread > 0 ? [`${plural(unread, "accès possible", "accès possibles")}, table non lue`] : []),
        ...(left > 0 ? [`${plural(left, "fichier")} Pro*C non ${left > 1 ? "lus" : "lu"}`] : []),
      ].join(", ");
      if (n === null) return { read: NOT_SAID, aside };
      const [found = 0, named = 0] = n;
      return { read: `table connue pour ${plural(named, "classe")} d'accès sur ${number(found)}`, aside };
    }
    case "web_ui": {
      const n = numbers(covers, /\((\d+) dialogs and (\d+) menus of (\d+) resource files/);
      if (n === null) break;
      const [dialogs = 0, menus = 0] = n;
      const titles = numbers(excludes, /titles computed at run time \((\d+) seen\)/)?.[0] ?? 0;
      return {
        read: `${plural(dialogs, "fenêtre")} et ${plural(menus, "menu")}, total ${NOT_SAID}`,
        aside:
          titles === 0
            ? ""
            : `${plural(titles, "endroit")} où le code calcule un titre, non ${titles > 1 ? "lus" : "lu"}`,
      };
    }
    case "batch":
      return {
        read: NOT_SAID,
        aside: excludes.includes("schedulers and orchestrators configured outside")
          ? "planificateurs externes non lus"
          : "",
      };
    case "chain":
      return { read: "calculé depuis les autres graphes", aside: "" };
  }
  return { read: NOT_SAID, aside: "" };
}

/** « aujourd'hui, 14 h 27 », « hier, 9 h 05 », « 17 déc., 11 h 15 ». */
export function writtenAt(iso: string, now: Date = new Date()): string {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(new Date(iso))) / 86_400_000);
  return `${days === 0 ? "aujourd'hui" : days === 1 ? "hier" : day(iso, now)}, ${clock(iso)}`;
}

export type Tool = SubmissionSummary["tool"];

/** The reader of a graph and its version; its own name stays in the tooltip. */
export function sourceOf(tool: Tool | undefined): string {
  if (tool == null) return NOT_SAID;
  return `${tool.name === "codegraph" ? "CodeGraph" : tool.name.startsWith("kanopai-") ? "Lecteur KanopAI" : tool.name} ${tool.version}`;
}

export interface GraphRow extends Reading {
  id: string;
  ontology: string;
  /** "technical@1.0.0" */
  model: string;
  name: string;
  nodes: number;
  links: number;
  written: string;
  excludes: Exclusion[];
}

export interface GraphRows {
  filled: GraphRow[];
  internal: { id: string; name: string; line: string; nodes: number; links: number }[];
}

/**
 * The graphs of the platform on screen and the internal ones. A graph of another platform is left out; two graphs of
 * one kind (one per application) take the application's name.
 */
export function graphRows(
  graphs: readonly HubGraph[],
  /** The applications of the other platforms, by slug. */
  elsewhere: readonly string[] = [],
  now: Date = new Date(),
): GraphRows {
  const slugOf = (g: HubGraph) => g.id.split("/")[1] ?? null;
  const rank = (o: string) => (ORDER.includes(o) ? ORDER.indexOf(o) : ORDER.length);
  const mine = graphs.filter((g) => !elsewhere.includes(slugOf(g) ?? ""));
  const filled = mine
    .filter((g) => INTERNAL[g.ontology] === undefined && g.nodes + g.links > 0)
    .sort((a, b) => rank(a.ontology) - rank(b.ontology) || a.id.localeCompare(b.id));
  return {
    filled: filled.map((g) => {
      const twin = filled.some((x) => x !== g && x.ontology === g.ontology);
      return {
        id: g.id,
        ontology: g.ontology,
        model: `${g.ontology}@${g.ontology_version}`,
        name: twin ? `${graphName(g.ontology)} · ${g.id.split("/").slice(1).join("/")}` : graphName(g.ontology),
        nodes: g.nodes,
        links: g.links,
        written: writtenAt(g.last_write_at, now),
        excludes: exclusionsOf(g.ontology, g.excludes),
        ...readingOf(g),
      };
    }),
    internal: mine
      .filter((g) => INTERNAL[g.ontology] !== undefined)
      .map((g) => ({
        id: g.id,
        name: graphName(g.ontology),
        line: INTERNAL[g.ontology]?.[1] ?? "",
        nodes: g.nodes,
        links: g.links,
      })),
  };
}

/** The nodes that stand for what the code names and the reader did not recognise: absent, ambiguous or external. */
const UNKNOWN = ["unresolved_reference", "unresolved_object", "unindexed_file"];

export interface Unknown {
  n: number;
  /** Under the number of nodes. */
  words: string;
  /** What it means, when the row is opened. */
  meaning: string;
}

export function unknownNodes(counts: GraphView["counts"]): Unknown | null {
  const n = UNKNOWN.reduce((sum, k) => sum + (counts.by_type[k] ?? 0), 0);
  if (n === 0) return null;
  // a graph of links between two others (data_access) holds no node of its own but these
  return n === counts.nodes
    ? {
        n,
        words: "tous cités, non\u00a0reconnus",
        meaning:
          "Ce graphe relie deux autres graphes : ses liens portent l'information. Il n'a pour nœuds que les objets cités et non reconnus, parce qu'ils sont introuvables ou que plusieurs portent le même nom.",
      }
    : {
        n,
        words: `dont ${number(n)} cités, non\u00a0reconnus`,
        meaning:
          "Un nœud « cité, non reconnu » est un nom vu par le lecteur sans sa définition : il est hors du code lu (une bibliothèque, par exemple), ou le lecteur n'a pas su le retrouver.",
      };
}

/** The numbers of a graph by kind, the largest first; the catalogue tells a kind of link from a kind of node. */
export function kindsOf(
  counts: GraphView["counts"],
  linkTypes: ReadonlySet<string>,
): { nodes: [string, number][]; links: [string, number][] } {
  const all = Object.entries(counts.by_type)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  return { nodes: all.filter(([k]) => !linkTypes.has(k)), links: all.filter(([k]) => linkTypes.has(k)) };
}
