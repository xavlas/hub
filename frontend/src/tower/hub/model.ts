// What Hub draws besides its graphs (readings.ts), computed from GET /app/api/hub and GET /app/keys: what waits, the
// activity, the health line and the keys. Kept apart from the components so that the rules are tested without a DOM.
import type {
  GraphView,
  JudgedCounts,
  PendingDecision,
  SubmissionSummary,
  ToolOutputs,
} from "@kanopai/server/contract";
import type { HubStatus, KeyView } from "../api/types.ts";
import { day, natureWord, plural, rightsWord, since, when } from "../words.ts";
import { graphName } from "./readings.ts";

/** What a grant or a refusal goes through: a submission review or a proposal decision. Null: nothing to grant here. */
export type Grantable = { kind: "submission"; id: string } | { kind: "proposal"; id: string } | null;

export interface PendingRow {
  id: string;
  nature: string;
  what: string;
  graph: string | null;
  since: string | null;
  grant: Grantable;
}

/**
 * Only a submission that waits for a review and a proposal that waits for a decision can be granted from the screen;
 * the rest (a question, a piece to provide, a lot for the agent) is given to the agent, so its row carries no button.
 */
export function grantable(item: PendingDecision): Grantable {
  if (item.submission !== null) return { kind: "submission", id: item.submission.id };
  if (item.proposal !== null && item.proposal.awaiting === "decision") return { kind: "proposal", id: item.id };
  return null;
}

function graphOf(item: PendingDecision): string | null {
  return item.submission?.graph_id ?? item.element?.graph_id ?? item.lot?.graph_id ?? item.concerns?.graph_id ?? null;
}

export function pendingRows(status: HubStatus, now: Date = new Date()): PendingRow[] {
  return status.pending.items.map((item) => {
    const at = item.submission?.created_at ?? null;
    return {
      id: item.id,
      nature: natureWord(item.nature),
      what: item.submission?.title ?? item.proposal?.title ?? item.reason,
      graph: graphOf(item),
      since: at === null ? null : since(at, now),
      grant: grantable(item),
    };
  });
}

/** Lots of points a reader left, by graph: what the agent sorts. */
export interface ToSort {
  /** Points no reader could settle (gaps). */
  gaps: number;
  /** Links and elements a reader deduced instead of reading them (hypotheses). */
  deduced: number;
  graphs: { id: string; name: string; gaps: number; deduced: number }[];
  /** A lot gathers the points of one graph left for one reason; null when the hub does not list them all. */
  lots: number | null;
}

/** The lots the agent sorts, the same number in the status line and in Hub. */
export function lotsToSort(pending: HubStatus["pending"]): number | null {
  if (pending.items.length < pending.total) return null;
  return pending.items.filter((x) => x.lot !== null && x.lot.type === null).length;
}
export const lotWords = (n: number): string => (n > 1 ? "lots à trier" : "lot à trier");
/** « 12 lots à trier », as in the status line. */
export const toSortWords = ({ lots }: Pick<ToSort, "lots">): string =>
  lots === null ? "des lots à trier" : plural(lots, "lot à trier", "lots à trier");

export interface Waiting {
  /** What is granted or refused here. */
  grants: PendingRow[];
  questions: { id: string; what: string; element: { id: string; graph: string } | null }[];
  toSort: ToSort;
  /** Neither granted, asked nor sorted by lots: work left to the agent, one row each. */
  others: PendingRow[];
  /** Points the hub counts and does not list (it lists a hundred). */
  hidden: number;
}

export function waiting(status: HubStatus, now: Date = new Date()): Waiting {
  const rows = new Map(pendingRows(status, now).map((r) => [r.id, r]));
  const out: Waiting = {
    grants: [],
    questions: [],
    toSort: { gaps: 0, deduced: 0, graphs: [], lots: lotsToSort(status.pending) },
    others: [],
    hidden: Math.max(0, status.pending.total - status.pending.items.length),
  };
  for (const item of status.pending.items) {
    const row = rows.get(item.id) as PendingRow;
    if (row.grant !== null) out.grants.push(row);
    else if (item.lot !== null && item.lot.type === null) {
      const { graph_id: id, count: n, status: s } = item.lot;
      let g = out.toSort.graphs.find((x) => x.id === id);
      if (g === undefined) {
        g = { id, name: graphName(ontologyOf(status, id)), gaps: 0, deduced: 0 };
        out.toSort.graphs.push(g);
      }
      const what = s === "hypothesis" ? "deduced" : "gaps";
      g[what] += n;
      out.toSort[what] += n;
    } else if (item.nature === "question_to_ask")
      out.questions.push({
        id: item.id,
        what: item.element?.label || item.reason,
        element: item.element === null ? null : { id: item.element.id, graph: item.element.graph_id },
      });
    else out.others.push(row);
  }
  return out;
}

/** What a reader left and nobody is asked to sort, by graph. */
export interface LeftOut {
  id: string;
  name: string;
  gaps: number;
  deduced: number;
  /** Targets outside the code that was read, libraries above all: nothing to do. */
  external: number;
}

/** The points of each filled graph that are neither in the lots to sort nor settled by a verdict. */
export function leftOut(
  status: HubStatus,
  graphs: readonly { id: string; name: string }[],
  views: ReadonlyMap<string, Pick<GraphView, "counts">>,
): LeftOut[] {
  // the lots the hub counts and does not list would be taken for points left out
  if (status.pending.total > status.pending.items.length) return [];
  return graphs.flatMap(({ id, name }) => {
    const c = views.get(id)?.counts;
    if (c === undefined) return [];
    const settled = [c.unresolvable, c.resolved].filter((j): j is JudgedCounts => j !== undefined);
    const lots = status.pending.items.flatMap((i) => (i.lot?.graph_id === id ? [i.lot] : []));
    const rest = (of: (x: JudgedCounts | GraphView["counts"]) => number | undefined, listed: typeof lots): number =>
      Math.max(
        0,
        (of(c) ?? 0) - settled.reduce((sum, j) => sum + (of(j) ?? 0), 0) - listed.reduce((sum, l) => sum + l.count, 0),
      );
    const external = rest(
      (x) => x.by_gap_reason.external_dependency,
      lots.filter((l) => l.gap_reason === "external_dependency"),
    );
    const gaps =
      rest(
        (x) => x.by_status.gap,
        lots.filter((l) => l.status === "gap"),
      ) - external;
    const deduced = rest(
      (x) => x.by_status.hypothesis,
      lots.filter((l) => l.status === "hypothesis"),
    );
    return gaps + external + deduced > 0 ? [{ id, name, gaps: Math.max(0, gaps), deduced, external }] : [];
  });
}

const ontologyOf = (status: HubStatus, id: string): string =>
  status.graphs.find((g) => g.id === id)?.ontology ?? id.split("/")[0] ?? id;

/** The second half of the title: the first thing asked of the reader. */
export function waitLine(w: Waiting): string {
  if (w.grants.length > 0) return plural(w.grants.length, "accord à donner", "accords à donner");
  if (w.questions.length > 0) return plural(w.questions.length, "question à poser", "questions à poser");
  if (w.toSort.graphs.length > 0) return toSortWords(w.toSort);
  return w.others.length > 0
    ? plural(w.others.length, "point pour votre agent", "points pour votre agent")
    : "rien en attente";
}

/** The five things a question tells, one line each in its text; the labels the agent is asked to write. */
export const QUESTION_LABELS = [
  "Ce qui manque",
  "Qui l'utilise",
  "Ce que ça empêche",
  "Quoi fournir",
  "À qui le demander",
] as const;

/** The labelled lines of a question's text; empty when it has none, the text is then shown whole. */
export function questionFields(text: string): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  for (const line of text.replace(/’/g, "'").split("\n")) {
    const label = QUESTION_LABELS.find((l) => line.trimStart().toLowerCase().startsWith(`${l.toLowerCase()} :`));
    if (label !== undefined) out.push({ label, value: line.slice(line.indexOf(":") + 1).trim() });
    else if (out.length > 0 && line.trim() !== "") (out.at(-1) as { value: string }).value += ` ${line.trim()}`;
  }
  return out;
}

/** What « Copier la demande » gives the agent. */
export function sortRequest(platform: string): string {
  return [
    `Trie la dernière lecture de ${platform} dans le hub KanopAI.`,
    "Prends les points en attente graphe par graphe, en commençant par les éléments les plus utilisés.",
    "Quand un point est normal (bibliothèque du système, code hors du périmètre), écarte-le avec un verdict et une note qui dit pourquoi.",
    "Quand il manque vraiment quelque chose, écris une question dans l'atelier de l'application, avec une ligne par rubrique :",
    ...QUESTION_LABELS.map((l) => `${l} : …`),
    "N'accorde rien à ma place. Termine en disant combien de points sont écartés, combien de questions sont à poser, et ce qui reste à trier.",
  ].join("\n");
}

/** « hub v0.28.0 · neo4j ok ». No « sauvegardé » part: the hub records no backup (last_backup_at is always null). */
export function healthLine(status: HubStatus): string {
  // a zip names its version « v0.27-23-g9ad4696 », a checkout « 0.28.0 »
  const version = status.version.startsWith("v") ? status.version : `v${status.version}`;
  return `hub ${version} · neo4j ${status.neo4j ? "ok" : "injoignable"}`;
}

export interface ActivityRow {
  id: string;
  what: string;
  by: string;
  at: string;
}

function sentence(s: SubmissionSummary, ontology: string): string {
  const name = graphName(ontology);
  if (s.status === "pending_review") return `${name} : une écriture attend un accord`;
  if (s.status === "rejected") return `${name} : une écriture a été refusée`;
  if (["open", "instructing", "approved", "applying"].includes(s.status)) return `${name} : une écriture est en cours`;
  if (s.status !== "applied") return `${name} : une écriture n'a pas été appliquée`;
  if (ontology === "view") return "Vues mises à jour";
  if (ontology === "chain") return "Chemins de l'action à la table recalculés";
  if (ontology === "governance") return "Modèles de graphes mis à jour";
  return s.tool === null ? `${name} : graphe complété` : `${name} : nouvelle lecture`;
}

/** The writes as sentences, the latest first; the same sentence by the same person is one row with its number. */
export function activityRows(
  submissions: readonly SubmissionSummary[],
  status: Pick<HubStatus, "graphs">,
  now: Date = new Date(),
): ActivityRow[] {
  const groups = new Map<string, ActivityRow & { n: number; iso: string }>();
  for (const s of submissions) {
    const iso = s.applied_at ?? s.closed_at ?? s.created_at;
    const ontology = status.graphs.find((g) => g.id === s.graph_id)?.ontology ?? s.graph_id.split("/")[0] ?? "";
    const what = sentence(s, ontology);
    const by = s.on_behalf_of?.person ?? s.principal;
    const key = JSON.stringify([what, by, s.graph_id, day(iso, now)]);
    const g = groups.get(key);
    if (g === undefined) groups.set(key, { id: s.id, what, by, at: "", n: 1, iso });
    else {
      g.n += 1;
      if (iso > g.iso) g.iso = iso;
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.iso.localeCompare(a.iso))
    .map(({ n, iso, what, ...g }) => ({ ...g, what: n > 1 ? `${what}, ${n} fois` : what, at: when(iso, now) }));
}

export const isToday = (iso: string, now: Date = new Date()): boolean =>
  new Date(iso).toDateString() === now.toDateString();

export interface KeyRow {
  name: string;
  who: string | null;
  rights: string;
  /** « le 17 déc., par operator »; a key of the principals file was declared at the installation. */
  created: string;
  last: string;
  revoked: boolean;
  /** Only a key created on screen is changed on screen: the hub refuses a key of the principals file (409). */
  editable: boolean;
}

export interface KeyRows {
  people: KeyRow[];
  created: KeyRow[];
  tools: KeyRow[];
  revoked: KeyRow[];
}

export function keyRows(keys: readonly KeyView[], now: Date = new Date()): KeyRows {
  const out: KeyRows = { people: [], created: [], tools: [], revoked: [] };
  for (const k of keys) {
    const made =
      k.created_at === null ? "à l'installation" : `le ${day(k.created_at, now)}, par ${k.created_by ?? "?"}`;
    const row: KeyRow = {
      name: k.name,
      who: k.display_name,
      rights: k.referent ? `${rightsWord(k.rights)}, gère les clés` : rightsWord(k.rights),
      created: k.replaced_at ? `${made} ; remplacée le ${day(k.replaced_at, now)}` : made,
      last: k.last_used_at === null ? "jamais utilisée" : since(k.last_used_at, now),
      revoked: k.revoked_at !== null,
      editable: k.source === "hub" && k.revoked_at === null,
    };
    if (row.revoked) out.revoked.push({ ...row, last: `révoquée le ${day(k.revoked_at as string, now)}` });
    else out[k.source === "hub" ? "created" : k.rights === "grant" ? "people" : "tools"].push(row);
  }
  return out;
}

/** What a key that is not the referent's may know of itself, from whoami (server/src/mcp/keys.ts gives the same). */
export function ownRights(p: ToolOutputs["whoami"]["principal"]): string {
  if (p.kind !== "tool") return rightsWord("grant");
  return rightsWord(p.write.graphs.length > 0 ? "read_propose" : "read");
}

/** The hub's own rule (^[a-z][a-z0-9_-]*$, 40 at most), checked before sending so that a typo is said at once. */
export function validKeyName(name: string): boolean {
  return name.length <= 40 && /^[a-z][a-z0-9_-]*$/.test(name);
}
