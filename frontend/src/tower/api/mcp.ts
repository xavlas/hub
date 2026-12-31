// The MCP reads and writes the tower screens make, typed on what the views return: the map of a platform
// (view:parts_map), the components of a monolith (view:part_components) and the unfolding of one application or
// component into types and methods, then granting or refusing what waits on Hub.
import { LIMITS, type ToolOutputs, type ViewCell } from "@kanopai/server/contract";
import { call } from "../../mcp/client.ts";

export type ViewResult = ToolOutputs["run_view"];
export type ViewParameters = Record<string, string | number | boolean>;

export async function runView(
  view: string,
  parameters: ViewParameters = {},
  opts: { limit?: number; cursor?: string; signal?: AbortSignal } = {},
): Promise<ViewResult> {
  const key = view.startsWith("view:") ? view : `view:${view}`;
  return call(
    "run_view",
    {
      view: key,
      parameters,
      ...(opts.limit === undefined ? {} : { limit: opts.limit }),
      ...(opts.cursor === undefined ? {} : { cursor: opts.cursor }),
    },
    opts.signal ? { signal: opts.signal } : {},
  );
}

/**
 * Every row of a view, page after page: run_view gives `limit` rows at most and a next_cursor. The hub stops at its last
 * offset, so a very long list can still be cut: truncated then stays true. A page refused refuses the whole read.
 */
export async function runWholeView(
  view: string,
  parameters: ViewParameters = {},
  signal?: AbortSignal,
): Promise<ViewResult> {
  const opts = { limit: LIMITS.viewRows, ...(signal ? { signal } : {}) };
  let page = await runView(view, parameters, opts);
  const rows = [...page.rows];
  for (let next = page.next_cursor, offset = rows.length; next !== null; next = page.next_cursor) {
    if (offset > LIMITS.viewOffsetMax) break;
    page = await runView(view, parameters, { ...opts, cursor: next });
    rows.push(...page.rows);
    offset += page.rows.length;
  }
  return {
    ...page,
    rows,
    truncated: page.next_cursor !== null || rows.length >= LIMITS.viewOffsetMax + LIMITS.viewRows,
  };
}

/** The rows of a view as records keyed by column name. */
export function rowsOf(result: Pick<ViewResult, "columns" | "rows">): Record<string, ViewCell>[] {
  return result.rows.map((row) => Object.fromEntries(result.columns.map((c, i) => [c, row[i] ?? null])));
}

const str = (v: ViewCell | undefined): string | null => (typeof v === "string" ? v : null);
const num = (v: ViewCell | undefined): number => (typeof v === "number" ? v : 0);

export type LinkType = "calls_remote" | "calls_ajax" | "routes_to" | "queue" | "uses_library" | "talks_to" | "code";
export type Level = "hypothesis" | "asserted" | "confirmed";

/** A node of the map: a part (kind service, front, batch… or library) or an external system. */
export interface MapPart {
  slug: string;
  label: string;
  kind: string;
  /** Links drawn to and from it. */
  count: number;
}

/** One edge per ordered pair of parts, link type and level, with the number of links it sums up. */
export interface MapLink {
  source: string;
  target: string;
  link: LinkType;
  level: Level;
  count: number;
}

export interface PartsMap {
  parts: MapPart[];
  links: MapLink[];
  /** The not_drawn row's label (parts and links beyond the 200 nodes of a map), null when everything is drawn. */
  notDrawn: string | null;
  /** The landscape declares no part for this platform. */
  noParts: boolean;
}

export function readPartsMap(result: Pick<ViewResult, "columns" | "rows">): PartsMap {
  const map: PartsMap = { parts: [], links: [], notDrawn: null, noParts: false };
  for (const r of rowsOf(result)) {
    const source = str(r.source);
    const kind = str(r.kind) ?? "";
    if (source === null) continue;
    const target = str(r.target);
    if (target !== null) {
      map.links.push({
        source,
        target,
        link: (str(r.link) ?? "calls_remote") as LinkType,
        level: (str(r.level) ?? "asserted") as Level,
        count: num(r.count),
      });
    } else if (kind === "not_drawn") map.notDrawn = str(r.label);
    else if (kind === "no_parts") map.noParts = true;
    else map.parts.push({ slug: source, label: str(r.label) ?? source, kind, count: num(r.count) });
  }
  return map;
}

/** "application:<slug>" for a platform slug or key. */
export const applicationKey = (platform: string): string =>
  platform.startsWith("application:") ? platform : `application:${platform}`;

export async function partsMap(platform: string, signal?: AbortSignal): Promise<PartsMap> {
  const r = await runView(
    "parts_map",
    { application: applicationKey(platform) },
    { limit: 1000, ...(signal ? { signal } : {}) },
  );
  return readPartsMap(r);
}

/** A component of one application, as the survey declared it: its paths and the client document it comes from. */
export interface ComponentInfo {
  name: string;
  paths: string[];
  document: string | null;
}

/** The map of a monolith's components (view:part_components), in the shape of a platform's map. */
export interface ComponentsMap extends PartsMap {
  components: ComponentInfo[];
  /** Code links with an end under no component (the not_drawn row). */
  outside: number;
}

export function readComponentsMap(result: Pick<ViewResult, "columns" | "rows">): ComponentsMap {
  const base = readPartsMap(result);
  const components: ComponentInfo[] = [];
  let outside = 0;
  for (const r of rowsOf(result)) {
    const source = str(r.source);
    if (source === null || str(r.target) !== null) continue;
    if (r.kind === "not_drawn") outside = num(r.count);
    else if (r.kind !== "no_components")
      components.push({
        name: source,
        paths: Array.isArray(r.paths) ? r.paths.filter((x): x is string => typeof x === "string") : [],
        document: str(r.document),
      });
  }
  return { ...base, parts: base.parts.filter((p) => p.kind !== "no_components"), components, outside };
}

/** The components of one application of a platform and the code links between them (Explorer, a monolith). */
export async function partComponents(platform: string, part: string, signal?: AbortSignal): Promise<ComponentsMap> {
  const r = await runView(
    "part_components",
    { application: applicationKey(platform), part },
    { limit: 1000, ...(signal ? { signal } : {}) },
  );
  return readComponentsMap(r);
}

/**
 * The components an application declares, read on its own card of the landscape: view:part_components also counts every
 * code link between them, which takes seconds on a large application.
 */
export async function declaredComponents(
  platform: string,
  part: string,
  signal?: AbortSignal,
): Promise<ComponentInfo[]> {
  const graph = `landscape/${applicationKey(platform).slice("application:".length)}`;
  const card = await call("get_element", { ref: { key: `part:${part}`, graph } }, signal ? { signal } : {});
  const lines = card.attributes.components;
  // « name|document|path|path… », as view:part_components reads it
  return (Array.isArray(lines) ? lines : []).flatMap((l) => {
    const [name, document, ...paths] = String(l).split("|");
    return name && paths.length > 0 ? [{ name, document: document || null, paths }] : [];
  });
}

/** What Hub sends as the person's go when nothing else is typed: a solo hub requires a comment. */
export const GRANT_COMMENT = "Accordé depuis la tour";
export const REFUSE_COMMENT = "Refusé depuis la tour";

/**
 * Grants or refuses a submission that waits for a review, on the diff the hub holds now (get_submission gives its
 * hash, so a submission changed in between is refused by the hub instead of granted blind).
 */
export async function reviewSubmission(
  submissionId: string,
  decision: "approve" | "reject",
  comment: string = decision === "approve" ? GRANT_COMMENT : REFUSE_COMMENT,
): Promise<ToolOutputs["review_submission"]> {
  const s = await call("get_submission", { submission_id: submissionId });
  return call("review_submission", {
    submission_id: submissionId,
    decision,
    comment,
    ...(s.diff_hash === null ? {} : { diff_hash: s.diff_hash }),
  });
}

/** Approves or rejects a proposal that waits for a governance decision. */
export async function decideProposal(
  proposalId: string,
  outcome: "approved" | "rejected",
  rationale: string = outcome === "approved" ? GRANT_COMMENT : REFUSE_COMMENT,
): Promise<ToolOutputs["decide_proposal"]> {
  return call("decide_proposal", { proposal: { id: proposalId }, outcome, rationale });
}
