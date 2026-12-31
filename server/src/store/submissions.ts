// Submission records: the (:Submission) nodes of DESIGN.md 2.2.
import type { SubmissionStatus } from "../contract/index.ts";
import { readKernel, readLayer, run, writeTx } from "./driver.ts";
import { int, plainProps, toNeo4jProps, toPlain } from "./plain.ts";
import { submissionProps, toSubmissionRecord } from "./records.ts";
import type { Store, SubmissionRecord } from "./types.ts";

// CREATE, not MERGE: the submission_id constraint refuses a duplicate id instead of overwriting another record.
const SAVE = "CREATE (x:Submission) SET x = $props, x.id = $id";

/** Creates the record (fields set to null are absent on the node); a record with the same id already there fails. */
export async function saveSubmission(s: Store, r: SubmissionRecord): Promise<void> {
  const props = toNeo4jProps(submissionProps(r), `submission ${r.id}`);
  await writeTx(s, (tx) => run(tx, SAVE, { id: r.id, props }));
}

const PATCH =
  "MATCH (x:Submission) USING INDEX SEEK x:Submission(id) WHERE x.id = $id SET x += $set RETURN count(x) AS c";

/** Merges the given fields; null clears a field. The id never changes. */
export async function patchSubmission(s: Store, id: string, set: Partial<SubmissionRecord>): Promise<void> {
  const { id: _ignored, ...fields } = set;
  const props = toNeo4jProps(submissionProps(fields), `submission ${id}`);
  const records = await writeTx(s, (tx) => run(tx, PATCH, { id, set: props }));
  const c = toPlain(records[0]?.get("c"));
  if (c !== 1) throw new Error(`patchSubmission: submission ${id} does not exist`);
}

const GET = "MATCH (x:Submission) USING INDEX SEEK x:Submission(id) WHERE x.id = $id RETURN properties(x) AS props";

export async function getSubmission(s: Store, id: string): Promise<SubmissionRecord | null> {
  const records = await readKernel(s, (tx) => run(tx, GET, { id }));
  const first = records[0];
  return first === undefined ? null : toSubmissionRecord(plainProps(first.get("props")));
}

/** Above every submission id ("s-YYYYMMDDTHHMMSSZ-<hex>"), so a first page is still a range seek on the id index. */
const ID_CEILING = "￿";

/**
 * Submission records, newest first (descending id, ids sort by creation time); `after` is the last id of the
 * previous page and the next page holds the ids below it. Only the filters given appear in the query, and the index
 * is fixed by a hint: (graph_id, status) or status when a status is given, else the id range. Its only caller is
 * list_submissions, an MCP read, so it runs on the reader driver (DESIGN 6.1).
 */
export async function listSubmissionRecords(
  s: Store,
  f: {
    graph_id?: string;
    impacting_graph?: string;
    status?: string;
    principal?: string;
    since?: string;
    after?: string;
    limit: number;
  },
): Promise<SubmissionRecord[]> {
  const where = ["x.id < $before"];
  const params: Record<string, unknown> = { before: f.after ?? ID_CEILING, limit: int(Math.max(0, f.limit)) };
  if (f.graph_id !== undefined) {
    where.push("x.graph_id = $graph");
    params.graph = f.graph_id;
  }
  if (f.status !== undefined) {
    where.push("x.status = $status");
    params.status = f.status;
  }
  if (f.principal !== undefined) {
    where.push("x.principal = $principal");
    params.principal = f.principal;
  }
  if (f.since !== undefined) {
    where.push("x.created_at >= $since");
    params.since = f.since;
  }
  if (f.impacting_graph !== undefined) {
    where.push("$impacting IN x.impacted_graphs");
    params.impacting = f.impacting_graph;
  }
  let index = "x:Submission(id)";
  if (f.status !== undefined)
    index = f.graph_id !== undefined ? "x:Submission(graph_id, status)" : "x:Submission(status)";
  const query =
    `MATCH (x:Submission) USING INDEX SEEK ${index} WHERE ${where.join(" AND ")} ` +
    "RETURN properties(x) AS props ORDER BY x.id DESC LIMIT $limit";
  const records = await readLayer(s, (tx) => run(tx, query, params));
  return records.map((r) => toSubmissionRecord(plainProps(r.get("props"))));
}

const BY_STATUS =
  "MATCH (x:Submission) USING INDEX SEEK x:Submission(status) WHERE x.status IN $statuses RETURN properties(x) AS props ORDER BY x.id";

/** Oldest first: the order in which startup resumes them. */
export async function submissionsByStatus(
  s: Store,
  statuses: readonly SubmissionStatus[],
): Promise<SubmissionRecord[]> {
  if (statuses.length === 0) return [];
  const records = await readKernel(s, (tx) => run(tx, BY_STATUS, { statuses: [...statuses] }));
  return records.map((r) => toSubmissionRecord(plainProps(r.get("props"))));
}

const LAST_REPLACE =
  "MATCH (x:Submission) USING INDEX SEEK x:Submission(graph_id, status) WHERE x.graph_id = $g AND x.status = 'applied' " +
  "AND (x.replace_mode = 'graph' OR (x.replace_mode = 'anchors' AND any(a IN x.replace_scope WHERE a IN $anchors))) " +
  "RETURN properties(x) AS props ORDER BY x.applied_at DESC, x.id DESC LIMIT 1";

/**
 * Latest applied submission of the graph whose replace scope covers one of these anchors (or the whole graph).
 * Its only caller is get_evidence (last_reaffirmed), an MCP read, so it runs on the reader driver (DESIGN 6.1).
 */
export async function lastReplaceSubmission(
  s: Store,
  graphId: string,
  anchors: readonly string[],
): Promise<SubmissionRecord | null> {
  const records = await readLayer(s, (tx) => run(tx, LAST_REPLACE, { g: graphId, anchors: [...anchors] }));
  const first = records[0];
  return first === undefined ? null : toSubmissionRecord(plainProps(first.get("props")));
}
