// `kanopai doctor` (section 7): detects writes that bypassed the kernel, since the read layer is read-only by
// convention only. It reports elements whose last writing submission is not an applied one, elements without
// evidence, active elements without retired = false, and any label or relationship type outside section 2.
import { REL_TYPE, RELATION_CLASSES } from "../contract/index.ts";
import { runRead, type Store } from "../store/index.ts";

export type Runner = (query: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>[]>;

export const ALLOWED_LABELS: readonly string[] = ["Graph", "Node", "Anchor", "Evidence", "Event", "Submission", "_Hub"];
export const ALLOWED_REL_TYPES: readonly string[] = RELATION_CLASSES.map((c) => REL_TYPE[c]);
const SAMPLE = 5;

function n(v: unknown): number {
  return typeof v === "number" ? v : Number(v ?? 0);
}

function sampleOf(rows: Record<string, unknown>[]): string {
  const ids = rows.map((r) => String(r.id));
  return ids.length > 0 ? ` (sample: ${ids.join(", ")})` : "";
}

/** Grouped count by graph, then a bounded sample per group: collect() would hold every id in memory. */
async function groupedFinding(
  run: Runner,
  what: string,
  match: string,
  where: string,
  params: Record<string, unknown>,
  findings: string[],
): Promise<void> {
  const groups = await run(
    `${match} WHERE ${where} RETURN e.graph_id AS graph_id, count(*) AS count ORDER BY graph_id`,
    params,
  );
  for (const g of groups) {
    const count = n(g.count);
    if (count === 0) continue;
    const graphId = g.graph_id ?? null;
    const sample = await run(
      `${match} WHERE ${where} AND ${graphId === null ? "e.graph_id IS NULL" : "e.graph_id = $graphId"} RETURN e.id AS id ORDER BY id LIMIT ${SAMPLE}`,
      { ...params, graphId },
    );
    findings.push(`${count} ${what} in graph ${graphId === null ? "(none)" : String(graphId)}${sampleOf(sample)}`);
  }
}

export async function doctorWith(run: Runner): Promise<{ ok: boolean; findings: string[] }> {
  const findings: string[] = [];

  // Elements are legitimately written by applied submissions, and by the one being applied right now.
  const subs = await run("MATCH (s:Submission) WHERE s.status IN ['applied', 'applying'] RETURN collect(s.id) AS ids");
  const applied = (subs[0]?.ids as string[] | undefined) ?? [];
  const lastWriter = "NOT coalesce(e.updated_in_submission, e.origin_submission, '') IN $applied";
  const noEvidence = "(e.evidence_ids IS NULL OR size(e.evidence_ids) = 0)";
  const noRetired = "e.retired IS NULL";
  const nodes = "MATCH (e:Node)";
  const links = "MATCH ()-[e]->()";

  await groupedFinding(run, "nodes written outside an applied submission", nodes, lastWriter, { applied }, findings);
  await groupedFinding(run, "links written outside an applied submission", links, lastWriter, { applied }, findings);
  await groupedFinding(run, "nodes without evidence", nodes, noEvidence, {}, findings);
  await groupedFinding(run, "links without evidence", links, noEvidence, {}, findings);
  await groupedFinding(run, "nodes without the retired flag", nodes, noRetired, {}, findings);
  await groupedFinding(run, "links without the retired flag", links, noRetired, {}, findings);

  const labels = await run("CALL db.labels() YIELD label RETURN collect(label) AS labels");
  for (const label of (labels[0]?.labels as string[] | undefined) ?? []) {
    if (ALLOWED_LABELS.includes(label)) continue;
    const c = await run("MATCH (x) WHERE $label IN labels(x) RETURN count(x) AS count", { label });
    const count = n(c[0]?.count);
    if (count > 0) findings.push(`${count} nodes carry label ${label}, which is not part of the schema (section 2)`);
  }
  const unlabelled = await run("MATCH (x) WHERE size(labels(x)) = 0 RETURN count(x) AS count");
  const unlabelledCount = n(unlabelled[0]?.count);
  if (unlabelledCount > 0) findings.push(`${unlabelledCount} nodes carry no label`);

  const types = await run(
    "CALL db.relationshipTypes() YIELD relationshipType RETURN collect(relationshipType) AS types",
  );
  for (const type of (types[0]?.types as string[] | undefined) ?? []) {
    if (ALLOWED_REL_TYPES.includes(type)) continue;
    const c = await run("MATCH ()-[r]->() WHERE type(r) = $type RETURN count(r) AS count", { type });
    const count = n(c[0]?.count);
    if (count > 0) {
      findings.push(`${count} relationships of type ${type}, which is not one of the ten relation classes`);
    }
  }
  const dangling = await run(
    "MATCH (a)-[r]->(b) WHERE NOT a:Node OR NOT b:Node RETURN type(r) AS type, count(*) AS count ORDER BY type",
  );
  for (const d of dangling) {
    const count = n(d.count);
    if (count > 0) findings.push(`${count} relationships of type ${String(d.type)} do not join two Node`);
  }
  return { ok: findings.length === 0, findings };
}

export function doctor(store: Store): Promise<{ ok: boolean; findings: string[] }> {
  return doctorWith((query, params) => runRead(store, "kernel", query, params));
}
