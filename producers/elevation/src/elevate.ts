// The elevation proper: for every data link of the elevated graph that targets a database table, view, column or
// sequence (or a name the database graph lacks), and for every implemented-by link, look for the use in the code
// reachable from the executable of the subject the link belongs to (a functional treatment, a process task: the link
// profile of the graph's ontology, config.ts), and turn what was found into add_evidence items.
//
// - Found: code evidence on the link, target the node that holds the use (a technical node, a Pro*C unindexed_file
//   of data_access, or a database trigger), citation "path:line", note with the traversal depth and path. It
//   resolves, so the link rises to asserted.
// - Not found after the bounded search: nothing is deposited. An absence is not a contradiction; the link stays a
//   hypothesis and the report says what was searched.
// - Contradiction: only when the agent judged a candidate (the code of the same executable uses the same data from
//   another relation, or runs another treatment) and wrote it in the judgments file; the evidence is contrary code
//   evidence on the candidate's own node and citation, with the agent's note.
import type { DeltaItem, ElementView, EvidenceSpec } from "@kanopai/server/contract";
import type { Use } from "./access.ts";
import type { LinkProfile } from "./config.ts";
import { pathNames, type Reach, type Reached } from "./reach.ts";
import {
  columnMatcher,
  findInSymbols,
  findSharedColumn,
  type Matcher,
  relationMatcher,
  type Schema,
  type SourceFiles,
  type TextHit,
  variantMatcher,
} from "./search.ts";

/** Database node types whose use the code can show. */
export const DATA_TYPES = new Set(["table", "view", "materialized_view", "column", "sequence", "synonym"]);
const GAP_KINDS = new Set(["table", "view", "column", "sequence"]);
const ENTRY_POINTS = new Set(["main", "_tmain", "wmain", "WinMain", "_tWinMain", "InitInstance"]);

export type Outcome = "raised" | "absent" | "gap" | "no_executable" | "no_code" | "contradicted";

export interface Row {
  link: string;
  link_type: string;
  source: string;
  source_type: string;
  target: string;
  target_graph: string;
  target_type: string;
  /** Subjects (treatments, tasks) whose executable was searched (or would have been). */
  treatments: string[];
  outcome: Outcome;
  /** Why: the kind of use found, or why nothing was searched. */
  reason: string;
  executable?: string;
  holder?: string;
  holder_graph?: string;
  /** Hops from the executable's file nodes to the reached technical node that leads to the use. */
  depth?: number;
  citation?: string;
  path?: string;
}

export interface Candidate {
  link: string;
  link_type: string;
  executable: string;
  holder: { key: string; graph: string };
  citation: string;
  depth: number;
  facts: string;
}

export interface Judgment {
  link: string;
  /** Key of the candidate's holder to cite; the first candidate of the link when absent. */
  holder?: string;
  note: string;
}

export interface Executable {
  /** The subject (treatment, task) the executable is searched for. */
  subject: string;
  dir: string;
  /** Start of the traversal: the main file of an executable, or the technical node (a method, a function) itself. */
  main: string;
  reach: Reach;
  uses: Map<string, Use[]>;
}

export interface ElevationInput {
  graph: string;
  profile: LinkProfile;
  technicalGraph: string;
  /** Every database graph of the application: a link target or source in one of them is database code or data. */
  databaseGraphs: readonly string[];
  nodes: readonly ElementView[];
  links: readonly ElementView[];
  executables: ReadonlyMap<string, Executable>;
  sources: SourceFiles;
  schema: Schema;
  judgments: readonly Judgment[];
}

export interface ElevationResult {
  rows: Row[];
  items: DeltaItem[];
  candidates: Candidate[];
  unusedJudgments: string[];
}

/** "Executables_server/XPILCA05/" for "Executables_server/XPILCA05/Xpilca05/XPilca05.cpp". */
export function executableDir(path: string): string {
  const parts = path.split("/");
  if (/^Executables_/.test(parts[0] ?? "") && parts.length > 2) return `${parts[0]}/${parts[1]}/`;
  return `${parts.slice(0, -1).join("/")}/`;
}

/** Subject key -> main file key, from the implemented-by links whose source is a technical file node. */
export function mainFiles(
  links: readonly ElementView[],
  technicalGraph: string,
  implementedBy: readonly string[] = ["code_implements"],
  subject = "treatment",
): Map<string, string> {
  const out = new Map<string, string>();
  for (const l of links) {
    if (!implementedBy.includes(l.type) || l.status === "gap" || !l.source || !l.target) continue;
    if (l.source.graph_id !== technicalGraph || l.source.type !== "file" || l.target.type !== subject) continue;
    out.set(l.target.natural_key, l.source.natural_key);
  }
  return out;
}

/** Where the traversal for one subject starts. */
export interface Start {
  /** Technical node key: a file (the executable's main file) or a method or function. */
  key: string;
  type: string;
  label: string;
  /** How it was found, for the report. */
  basis: string;
}

/** The key of a node of another graph in the realized map. */
export const qualified = (graph: string, key: string) => `${graph}::${key}`;

/**
 * Subject key -> start of its executable. An implemented-by link from a technical file comes first (the executable
 * itself), then a realized-by link from a node whose own implemented-by link has a main file (`realized`, keyed by
 * `qualified`: a functional treatment and its code_implements), then an implemented-by link from another technical
 * node (a method, a Pro*C function), which is the start itself. Ties go to the smallest key.
 */
export function executableStarts(
  links: readonly ElementView[],
  technicalGraph: string,
  profile: LinkProfile,
  realized: ReadonlyMap<string, string>,
): Map<string, Start> {
  const best = new Map<string, { rank: number; start: Start }>();
  const offer = (subject: string, rank: number, start: Start) => {
    const b = best.get(subject);
    if (b === undefined || rank < b.rank || (rank === b.rank && start.key < b.start.key))
      best.set(subject, { rank, start });
  };
  for (const l of links) {
    if (l.status === "gap" || !l.source || !l.target || l.target.type !== profile.subject) continue;
    const src = l.source;
    if (profile.implementedBy.includes(l.type) && src.graph_id === technicalGraph) {
      const start = { key: src.natural_key, type: src.type, label: src.label, basis: `${l.type} from ${src.type}` };
      offer(l.target.natural_key, src.type === "file" ? 0 : 2, start);
    } else if (profile.realizedBy.includes(l.type)) {
      const main = realized.get(qualified(src.graph_id, src.natural_key));
      if (main !== undefined)
        offer(l.target.natural_key, 1, {
          key: main,
          type: "file",
          label: main.slice("file:".length),
          basis: `${l.type} from ${src.natural_key}`,
        });
    }
  }
  return new Map([...best].map(([k, v]) => [k, v.start]));
}

/** The file part of a technical key: "file:<path>", "method:<path>#Class::m". */
export function fileOfKey(key: string): string {
  const body = key.slice(key.indexOf(":") + 1);
  const hash = body.indexOf("#");
  return hash < 0 ? body : body.slice(0, hash);
}

function short(key: string): string {
  const hash = key.indexOf("#");
  if (hash >= 0) return key.slice(hash + 1);
  return key.slice(key.lastIndexOf("/") + 1);
}

function nameOf(key: string): { relation: string; column: string | null } {
  const body = key.slice(key.indexOf(":") + 1);
  const dot = body.indexOf(".");
  return dot < 0 ? { relation: body, column: null } : { relation: body.slice(0, dot), column: body.slice(dot + 1) };
}

function label(key: string): string {
  const n = nameOf(key);
  return n.column ? `${n.relation}.${n.column}` : n.relation;
}

const linkTypeOf = (key: string | undefined) => key?.slice(0, key.indexOf("(")) ?? "";

/** Where a shared column is tied to the cited relation, when that is not the occurrence itself. */
function tie(u: Use, cited: string): string {
  if (u.relationLine === undefined || u.citation.endsWith(`:${u.relationLine}`)) return "";
  return ` and, at line ${u.relationLine}, ${nameOf(cited).relation} (the relation or a variable of its type)`;
}

function howText(u: Use, cited: string): string {
  const named = label(u.carriedFrom ?? u.viaColumn ?? u.target);
  const via =
    u.how === "embedded_sql"
      ? `an embedded SQL statement there names ${named}`
      : u.how === "row_mapping"
        ? `its row mapping names ${named}`
        : u.how === "header_constant"
          ? `its header constant names ${named}`
          : u.how === "proc_function"
            ? `it calls the Pro*C function ${u.fn ?? "?"}, whose embedded SQL names ${named}`
            : `its body names ${u.matched ? `"${u.matched}"` : named}${tie(u, cited)}`;
  const source =
    u.how === "text"
      ? " (bounded text search; no data_access link from this code)"
      : ` (${linkTypeOf(u.links[0])} link of data_access)`;
  const ops = u.operations && u.operations.length > 0 ? `, operations ${u.operations.join(", ")}` : "";
  const carried = u.carriedFrom
    ? `; ${label(u.carriedFrom)} leads to ${label(u.viaColumn ?? u.target)} in the database graph (${linkTypeOf(u.links.at(-1))})`
    : "";
  const column = u.viaColumn ? `, a column of ${label(cited)}` : "";
  return `${via}${source}${ops}${carried}${column}`;
}

/** The functional rows a link speaks for: the treatments whose executable must show the use. */
class Subjects {
  private readonly ofRequirement = new Map<string, Set<string>>();
  private readonly ofChange = new Map<string, Set<string>>();
  /** Requirement or change key -> type of its subject when it is not a treatment (screen, webservice, table...). */
  private readonly otherSubject = new Map<string, string>();

  private readonly subject: string;

  constructor(links: readonly ElementView[], subject: string) {
    this.subject = subject;
    for (const l of links) {
      if (l.type !== "concerns" || l.attributes.role !== "subject" || !l.source || !l.target) continue;
      const m =
        l.source.type === "requirement" ? this.ofRequirement : l.source.type === "change" ? this.ofChange : null;
      if (m === null) continue;
      if (l.target.type === subject) {
        const set = m.get(l.source.natural_key) ?? new Set<string>();
        set.add(l.target.natural_key);
        m.set(l.source.natural_key, set);
      } else if (!this.otherSubject.has(l.source.natural_key)) {
        this.otherSubject.set(
          l.source.natural_key,
          l.target.graph_id.startsWith("database/") ? `data model ${l.target.type}` : l.target.type,
        );
      }
    }
  }

  treatments(source: { type: string; natural_key: string }): string[] {
    if (source.type === this.subject) return [source.natural_key];
    const set =
      source.type === "requirement"
        ? this.ofRequirement.get(source.natural_key)
        : source.type === "change"
          ? this.ofChange.get(source.natural_key)
          : undefined;
    return set ? [...set].sort() : [];
  }

  why(source: { type: string; natural_key: string }): string {
    if (
      source.type === "screen" ||
      source.type === "webservice" ||
      source.type === "business_rule" ||
      source.type === "data_object"
    )
      return `source is a ${source.type}`;
    const other = this.otherSubject.get(source.natural_key);
    return other ? `${source.type} of a ${other}` : `${source.type} without a subject`;
  }
}

function textUseOf(hit: TextHit, target: string, targetType: string, technicalGraph: string): Use {
  return {
    target,
    targetType,
    holder: { key: hit.symbol.key, graph: technicalGraph, type: hit.symbol.type },
    depth: hit.symbol.depth,
    reached: hit.symbol.key,
    how: "text",
    citation: `${hit.symbol.file}:${hit.line}`,
    links: [],
    matched: hit.matched,
    ...(hit.relationLine === undefined ? {} : { relationLine: hit.relationLine }),
  };
}

/** A column named after its relation (PAYT_MONT in PAYT) is its own; ISSUER_ID or CNTRY_IDEN in PAYT are shared. */
const ownColumn = (relation: string, column: string) => column.startsWith(`${relation}_`);

const regexMatcher =
  (re: RegExp): Matcher =>
  (line) =>
    re.exec(line)?.[0] ?? null;

/** Text search for a data claim in the reached methods and functions of one executable. */
function textUse(
  x: Executable,
  sources: SourceFiles,
  schema: Schema,
  target: string,
  targetType: string,
  technicalGraph: string,
): Use | null {
  const { relation, column } = nameOf(target);
  const symbols = [...x.reach.nodes.values()];
  let hits: TextHit[];
  if (targetType === "column" && column !== null) {
    hits = ownColumn(relation, column)
      ? findInSymbols(sources, symbols, columnMatcher(relation, column, schema))
      : findSharedColumn(sources, symbols, relation, column, schema);
  } else if (targetType === "sequence") {
    hits = findInSymbols(
      sources,
      symbols,
      regexMatcher(new RegExp(`(?<![A-Za-z0-9_])${relation}(?![A-Za-z0-9_])`, "i")),
    );
  } else {
    hits = findInSymbols(sources, symbols, relationMatcher(relation));
  }
  const hit = hits[0];
  return hit ? textUseOf(hit, target, targetType, technicalGraph) : null;
}

/** The shallowest use of a data claim by one executable: a link-backed use first, then the text search. */
export function useOf(
  x: Executable,
  sources: SourceFiles,
  schema: Schema,
  target: string,
  targetType: string,
  technicalGraph: string,
): Use | null {
  const exact = x.uses.get(target)?.[0];
  let best: Use | null = exact ?? null;
  if (targetType === "table" || targetType === "view" || targetType === "materialized_view") {
    const { relation } = nameOf(target);
    for (const [k, list] of x.uses) {
      if (!k.startsWith(`column:${relation}.`)) continue;
      const u = list[0];
      if (u && (best === null || u.depth < best.depth)) best = { ...u, target, targetType, viaColumn: k };
    }
  }
  if (best !== null) return best;
  return textUse(x, sources, schema, target, targetType, technicalGraph);
}

function evidence(u: Use, note: string, polarity: "supports" | "contradicts" = "supports"): EvidenceSpec {
  return {
    family: "code",
    ...(polarity === "contradicts" ? { polarity } : {}),
    target: { element: { key: u.holder.key, graph: u.holder.graph } },
    citation: u.citation,
    note,
  };
}

function addEvidence(link: ElementView, ev: EvidenceSpec): DeltaItem {
  return { op: "add_evidence", ref: { key: link.natural_key, link_type: link.type }, evidence: [ev] };
}

function baseRow(l: ElementView, treatments: string[]): Omit<Row, "outcome" | "reason"> {
  return {
    link: l.natural_key,
    link_type: l.type,
    source: l.source?.natural_key ?? "",
    source_type: l.source?.type ?? "",
    target: l.target?.natural_key ?? "",
    target_graph: l.target?.graph_id ?? "",
    target_type: l.target?.type ?? "",
    treatments,
  };
}

/**
 * What the code of the same executable uses instead of an absent column, as contradiction candidates for the agent
 * to judge (never deposited without a judgment): another column of the same relation whose name ends with the cited
 * one (PAYT.BANK_CNTRY_IDEN for PAYT.CNTRY_IDEN), found by a data_access link or in the reached code; or, for a column
 * named after its relation, the same column read from another relation.
 */
function insteadOf(
  x: Executable,
  sources: SourceFiles,
  schema: Schema,
  target: string,
  technicalGraph: string,
  max = 3,
): Use[] {
  const { relation, column } = nameOf(target);
  if (column === null) return [];
  const out: Use[] = [];
  for (const [k, list] of x.uses) {
    if (!k.startsWith("column:")) continue;
    const n = nameOf(k);
    const variant = n.relation === relation && n.column !== column && (n.column ?? "").endsWith(`_${column}`);
    const moved = n.relation !== relation && n.column === column && ownColumn(relation, column);
    const u = list.find((y) => !y.carriedFrom);
    if (u && (variant || moved)) out.push(u);
  }
  const symbols = [...x.reach.nodes.values()];
  for (const hit of findInSymbols(
    sources,
    symbols,
    variantMatcher(relation, column, schema),
    relationMatcher(relation),
    max,
  )) {
    const named = `column:${relation}.${hit.matched.toUpperCase()}`;
    out.push(textUseOf(hit, named, "column", technicalGraph));
  }
  const seen = new Set<string>();
  return out
    .sort((a, b) => a.depth - b.depth)
    .filter((u) => !seen.has(u.holder.key) && seen.add(u.holder.key) !== undefined)
    .slice(0, max);
}

/** Relations the executable's own (specific) code uses, shallowest first, with the code that uses them. */
function relationsReached(x: Executable, specific: (u: Use) => boolean, max = 8): string[] {
  const out = new Map<string, Use>();
  for (const [k, list] of x.uses) {
    const u = list.find((y) => !y.carriedFrom && specific(y));
    if (!u) continue;
    const { relation } = nameOf(k);
    const d = out.get(relation);
    if (d === undefined || u.depth < d.depth) out.set(relation, u);
  }
  return [...out]
    .sort((a, b) => a[1].depth - b[1].depth || (a[0] < b[0] ? -1 : 1))
    .slice(0, max)
    .map(([r, u]) => `${r} (depth ${u.depth}, ${short(u.holder.key)})`);
}

/**
 * How many executables reach each technical node. Code reached by more than half of them (the batch framework, the
 * asynchronous job table JOBQ every batch updates) shows nothing about which treatment an executable implements.
 */
function shares(executables: ReadonlyMap<string, Executable>): (u: Use) => boolean {
  // Counted per start, not per subject: several process tasks share one executable.
  const distinct = new Map<string, Executable>();
  for (const x of executables.values()) distinct.set(x.main, x);
  const count = new Map<string, number>();
  for (const x of distinct.values()) for (const k of x.reach.nodes.keys()) count.set(k, (count.get(k) ?? 0) + 1);
  const limit = Math.max(1, Math.floor(distinct.size / 2));
  return (u) => (count.get(u.reached) ?? 0) <= limit;
}

export function elevate(input: ElevationInput): ElevationResult {
  const rows: Row[] = [];
  const items: DeltaItem[] = [];
  const candidates: Candidate[] = [];
  const judged = new Map(input.judgments.map((j) => [j.link, j]));
  const used = new Set<string>();
  const p = input.profile;
  const subjects = new Subjects(input.links, p.subject);
  const gapKind = new Map<string, string>();
  for (const n of input.nodes)
    if (n.type === "unresolved_reference") gapKind.set(n.natural_key, String(n.attributes.expected_kind ?? ""));
  /** Per subject: data claims examined and raised, and raised by code specific to the executable. */
  const tally = new Map<string, { examined: number; raised: number; specific: number; example: string | null }>();
  const specific = shares(input.executables);
  // An implemented-by link from a file the agent judged contradicted disowns the executable's code for that subject:
  // none of the subject's data claims is raised from it.
  const disowned = new Set<string>();
  for (const l of input.links) {
    if (
      p.implementedBy.includes(l.type) &&
      l.target?.type === p.subject &&
      l.source?.type === "file" &&
      judged.has(l.natural_key)
    )
      disowned.add(l.target.natural_key);
  }

  const contradict = (l: ElementView, c: Candidate, row: Omit<Row, "outcome" | "reason">): boolean => {
    const j = judged.get(l.natural_key);
    if (!j || (j.holder !== undefined && j.holder !== c.holder.key)) return false;
    used.add(l.natural_key);
    items.push(
      addEvidence(l, {
        family: "code",
        polarity: "contradicts",
        target: { element: { key: c.holder.key, graph: c.holder.graph } },
        citation: c.citation,
        note: `Elevation, judged by the agent: ${j.note} Facts: ${c.facts}`,
      }),
    );
    rows.push({
      ...row,
      outcome: "contradicted",
      reason: "judged contradiction",
      executable: c.executable,
      holder: c.holder.key,
      holder_graph: c.holder.graph,
      depth: c.depth,
      citation: c.citation,
    });
    return true;
  };

  const data = input.links.filter((l) => {
    if (!p.usesData.includes(l.type) || !l.target) return false;
    if (input.databaseGraphs.includes(l.target.graph_id)) return DATA_TYPES.has(l.target.type);
    return l.target.type === "unresolved_reference" && GAP_KINDS.has(gapKind.get(l.target.natural_key) ?? "");
  });
  for (const l of data) {
    const src = l.source as NonNullable<ElementView["source"]>;
    const tgt = l.target as NonNullable<ElementView["target"]>;
    const treatments = subjects.treatments(src);
    const row = baseRow(l, treatments);
    if (l.status === "gap") {
      rows.push({
        ...row,
        outcome: "gap",
        reason:
          tgt.type === "unresolved_reference"
            ? `cited ${gapKind.get(tgt.natural_key)} not in ${input.databaseGraphs.join(", ")}`
            : "target is a gap of the database graph",
      });
      continue;
    }
    if (treatments.length === 0) {
      rows.push({ ...row, outcome: "no_executable", reason: subjects.why(src) });
      continue;
    }
    const xs = treatments.flatMap((t) => {
      const x = input.executables.get(t);
      return x ? [x] : [];
    });
    if (xs.length === 0) {
      rows.push({
        ...row,
        outcome: "no_code",
        reason: `no executable for the ${p.subject} (no ${[...p.implementedBy, ...p.realizedBy].join(" or ")} link to a technical node, or a declared gap)`,
      });
      continue;
    }
    let found: { x: Executable; u: Use } | null = null;
    for (const x of xs) {
      const u = useOf(x, input.sources, input.schema, tgt.natural_key, tgt.type, input.technicalGraph);
      if (u && (found === null || u.depth < found.u.depth)) found = { x, u };
    }
    for (const t of treatments) {
      const s = tally.get(t) ?? { examined: 0, raised: 0, specific: 0, example: null };
      s.examined++;
      if (found) {
        s.raised++;
        if (specific(found.u)) {
          s.specific++;
          if (s.example === null)
            s.example = `${label(tgt.natural_key)} at depth ${found.u.depth} in ${short(found.u.holder.key)}`;
        }
      }
      tally.set(t, s);
    }
    if (found && disowned.has(found.x.subject)) {
      rows.push({
        ...row,
        outcome: "absent",
        reason: `used by the executable of this name, which implements another ${p.subject} (judged ${p.implementedBy.join(" or ")})`,
        executable: found.x.dir,
      });
      continue;
    }
    if (found) {
      const { x, u } = found;
      const path = pathNames(x.reach, u.reached);
      const holder =
        u.holder.key === u.reached ? short(u.holder.key) : `${short(u.holder.key)} (from ${short(u.reached)})`;
      const note = `Elevation: ${x.dir} reaches ${holder} at depth ${u.depth} (${path}); ${howText(u, tgt.natural_key)}.`;
      items.push(addEvidence(l, evidence(u, note)));
      rows.push({
        ...row,
        outcome: "raised",
        reason: `${u.how}${u.carriedFrom ? ` via ${linkTypeOf(u.links.at(-1))}` : ""}${u.viaColumn ? " (a column of the relation)" : ""}`,
        executable: x.dir,
        holder: u.holder.key,
        holder_graph: u.holder.graph,
        depth: u.depth,
        citation: u.citation,
        path,
      });
      continue;
    }
    let contradicted = false;
    for (const x of xs) {
      for (const other of insteadOf(x, input.sources, input.schema, tgt.natural_key, input.technicalGraph, 5)) {
        const how =
          other.how === "text"
            ? `names "${other.matched}" at ${other.citation}`
            : `${linkTypeOf(other.links[0])} at ${other.citation}`;
        const c: Candidate = {
          link: l.natural_key,
          link_type: l.type,
          executable: x.dir,
          holder: { key: other.holder.key, graph: other.holder.graph },
          citation: other.citation,
          depth: other.depth,
          facts: `${label(tgt.natural_key)} is not used by the code reached from ${x.dir} (depth ${x.reach.depthReached}); ${short(other.holder.key)}, reached at depth ${other.depth} (${pathNames(x.reach, other.reached)}), uses ${label(other.target)} instead: it ${how}.`,
        };
        candidates.push(c);
        if (!contradicted) contradicted = contradict(l, c, row);
      }
    }
    if (!contradicted) {
      rows.push({
        ...row,
        outcome: "absent",
        reason: `not found within depth ${Math.max(...xs.map((x) => x.reach.depthReached))}`,
        executable: xs.map((x) => x.dir).join(", "),
      });
    }
  }

  for (const l of input.links) {
    if (!p.implementedBy.includes(l.type) || !l.source || !l.target) continue;
    const src = l.source;
    const treatments = l.target.type === p.subject ? [l.target.natural_key] : [];
    const row = baseRow(l, treatments);
    if (l.status === "gap") {
      rows.push({
        ...row,
        outcome: "gap",
        reason: `source is a gap (${src.natural_key.split(":")[1] ?? ""} not found)`,
      });
      continue;
    }
    if (input.databaseGraphs.includes(src.graph_id)) {
      const node = input.nodes.find((n) => n.id === src.id);
      const file = node ? String(node.attributes.source_file ?? "") : "";
      const line = node && typeof node.attributes.start_line === "number" ? `:${node.attributes.start_line}` : "";
      const on = node ? String(node.attributes.table_name ?? "") : "";
      if (!node || file === "") {
        rows.push({ ...row, outcome: "absent", reason: "database code node without a source file" });
        continue;
      }
      const u: Use = {
        target: src.natural_key,
        targetType: src.type,
        holder: { key: src.natural_key, graph: src.graph_id, type: src.type },
        depth: 0,
        reached: src.natural_key,
        how: "text",
        citation: `${file}${line}`,
        links: [],
      };
      items.push(
        addEvidence(
          l,
          evidence(
            u,
            `Elevation: the DDL defines ${src.label} in ${file}${on ? ` on table ${on}` : ""}; the rule names this ${src.type}.`,
          ),
        ),
      );
      rows.push({
        ...row,
        outcome: "raised",
        reason: `${src.type} defined in the DDL`,
        holder: src.natural_key,
        holder_graph: src.graph_id,
        depth: 0,
        citation: u.citation,
      });
      continue;
    }
    const x = treatments.length > 0 ? input.executables.get(treatments[0] as string) : undefined;
    if (!x) {
      rows.push({ ...row, outcome: "no_code", reason: `no executable for the ${p.subject}` });
      continue;
    }
    const fromNode = !x.main.startsWith("file:");
    if (src.type === "file" && src.natural_key !== x.main && executableDir(fileOfKey(src.natural_key)) !== x.dir) {
      rows.push({
        ...row,
        outcome: "absent",
        reason: `the executable searched for this ${p.subject} is ${x.dir} (${short(x.main)})`,
        executable: x.dir,
      });
      continue;
    }
    if (src.type !== "file" && src.natural_key !== x.main) {
      const r = x.reach.nodes.get(src.natural_key);
      if (!r) {
        rows.push({
          ...row,
          outcome: "absent",
          reason: `${short(src.natural_key)} not reached from ${x.dir} within depth ${x.reach.depthReached}`,
          executable: x.dir,
        });
        continue;
      }
      const u: Use = {
        target: src.natural_key,
        targetType: src.type,
        holder: { key: r.key, graph: input.technicalGraph, type: r.type },
        depth: r.depth,
        reached: r.key,
        how: "text",
        citation: `${r.file}:${r.startLine}`,
        links: [],
      };
      const path = pathNames(x.reach, r.key);
      items.push(
        addEvidence(
          l,
          evidence(
            u,
            `Elevation: ${x.dir} reaches ${short(r.key)} at depth ${r.depth} (${path}): the method the document names runs in this ${p.subject}'s executable.`,
          ),
        ),
      );
      rows.push({
        ...row,
        outcome: "raised",
        reason: "method reached",
        executable: x.dir,
        holder: r.key,
        holder_graph: input.technicalGraph,
        depth: r.depth,
        citation: u.citation,
        path,
      });
      continue;
    }
    // Started from a method or function: that node is the entry of the code searched.
    const entry = fromNode
      ? x.reach.nodes.get(x.main)
      : ([...x.reach.nodes.values()].find(
          (n) => n.file === x.main.slice("file:".length) && n.type === "function" && ENTRY_POINTS.has(n.name),
        ) as Reached | undefined);
    const t = tally.get(x.subject) ?? { examined: 0, raised: 0, specific: 0, example: null };
    const holder = entry ?? x.reach.nodes.get(x.main);
    const citation = holder ? `${holder.file}:${holder.startLine || 1}` : x.main.slice("file:".length);
    if (entry && t.specific > 0 && !judged.has(l.natural_key)) {
      const u: Use = {
        target: src.natural_key,
        targetType: "file",
        holder: { key: entry.key, graph: input.technicalGraph, type: entry.type },
        depth: entry.depth,
        reached: entry.key,
        how: "text",
        citation,
        links: [],
      };
      items.push(
        addEvidence(
          l,
          evidence(
            u,
            `Elevation: ${fromNode ? `${short(x.main)} is the code this ${l.type} link names` : `${entry.name} of ${short(x.main)} is the entry point of ${x.dir}`}; the code reached from it uses ${t.raised} of the ${t.examined} tables and columns the documents cite for ${x.subject}, ${t.specific} of them in code that at most half of the executables reach (for example ${t.example}).`,
          ),
        ),
      );
      rows.push({
        ...row,
        outcome: "raised",
        reason: fromNode
          ? "start node, cited data used by its own code"
          : "entry point, cited data used by its own code",
        executable: x.dir,
        holder: entry.key,
        holder_graph: input.technicalGraph,
        depth: entry.depth,
        citation,
      });
      continue;
    }
    if (holder && t.examined > 0 && t.specific === 0) {
      const c: Candidate = {
        link: l.natural_key,
        link_type: l.type,
        executable: x.dir,
        holder: { key: holder.key, graph: input.technicalGraph },
        citation,
        depth: holder.depth,
        facts: `the code reached from ${x.dir} uses ${t.raised} of the ${t.examined} tables and columns the documents cite for ${x.subject}, none of them in code specific to it (code that at most half of the executables reach); its own code uses ${relationsReached(x, specific).join(", ") || "no table"}.`,
      };
      candidates.push(c);
      if (contradict(l, c, row)) continue;
    }
    rows.push({
      ...row,
      outcome: "absent",
      reason: entry
        ? `entry point found, ${t.raised}/${t.examined} cited data used, ${t.specific} by its own code`
        : "no entry point in the main file",
      executable: x.dir,
    });
  }
  const unusedJudgments = input.judgments.filter((j) => !used.has(j.link)).map((j) => j.link);
  return { rows, items, candidates, unusedJudgments };
}
