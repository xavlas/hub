// The 32 MCP tools of sections 6.4 and 6.5: schemas, agent-oriented descriptions, annotations and handlers.
// Reads go to M5 (reader driver), submission reads and writes to M4. Every handler closes over the principal
// authenticated by the HTTP layer; nothing in a request can change who is writing.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import { LIMITS, type Principal, type ToolError, type ToolInputs, type ToolName } from "../contract/index.ts";
import { canWriteGraph } from "../core/index.ts";
import { CONTAINED_MAX } from "../read/containment.ts";
import { VIEWS_GRAPH } from "../read/run-view.ts";
import { describeContract } from "./contract-description.ts";
import { McpToolError, toolErrorOf } from "./errors.ts";
import { errorData, log } from "./log.ts";
import { INPUTS, OUTPUTS } from "./schemas.ts";
import type { AppContext } from "./types.ts";

/** Exactly the 32 tools of sections 6.4 and 6.5, in that order. */
export const TOOL_NAMES = [
  "describe_contract",
  "whoami",
  "get_catalog",
  "get_ontology",
  "list_graphs",
  "get_graph",
  "find_anchors",
  "anchor_neighbourhood",
  "traverse",
  "find_elements",
  "get_element",
  "get_evidence",
  "get_history",
  "list_gaps",
  "list_pending_decisions",
  "run_view",
  "get_completeness",
  "search_existing",
  "list_submissions",
  "get_submission",
  "get_submission_diff",
  "list_notifications",
  "validate_delta",
  "submit",
  "submission_open",
  "submission_append",
  "submission_close",
  "withdraw_submission",
  "review_submission",
  "propose",
  "record_proposal_instruction",
  "decide_proposal",
] as const satisfies readonly ToolName[];

export const SERVER_INSTRUCTIONS =
  "KanopAI is the shared context of an information system: graphs of elements and links, attached to anchors, each claim with its evidence, level and status. Start with describe_contract (vocabulary, limits, conventions) and get_catalog (ontologies). Reads are bounded: give a graph, an anchor or an element. Writes go through submissions that the kernel instructs; poll get_submission. When you do not know, declare a gap instead of inventing.";

interface ToolSpec<N extends ToolName> {
  title: string;
  description: string;
  readOnly: boolean;
  idempotent: boolean;
  run(ctx: AppContext, p: Principal, args: ToolInputs[N]): unknown;
}

function checkItems(items: readonly unknown[], max: number): void {
  if (items.length > max) {
    throw new McpToolError(
      "LIMIT_EXCEEDED",
      `${items.length} items in one call; at most ${max} are accepted`,
      `Split the items into calls of at most ${max}; for more, use submission_open, submission_append and submission_close.`,
      { items: items.length, max },
    );
  }
}

export const TOOL_SPECS: { [N in ToolName]: ToolSpec<N> } = {
  describe_contract: {
    title: "Describe the KanopAI contract",
    description:
      "Returns the meta-ontology and the rules every producer and reader follows: the ten relation classes with their Neo4j relationship types, evidence families with the level each can reach and how each is verified, levels, statuses with their conditions, link states, gap reasons, completeness kinds, the nine questions of the write contract with the operations answering each, limits, error codes with hints, conventions (refs, pagination, partition, retired elements, applying graphs) and the read-layer access. Call it first; then get_catalog.",
    readOnly: true,
    idempotent: true,
    run: (ctx) => describeContract(ctx.config),
  },
  whoami: {
    title: "Who am I",
    description:
      "Returns the authenticated principal: kind (person, team, tool), team, roles (steward, importer), the evidence families it may declare (which caps the level of what it writes), write rights (graph and anchor globs) and acts_for (the persons or teams it may write on behalf of). No key material. Use it before writing; FORBIDDEN errors point here.",
    readOnly: true,
    idempotent: true,
    run: (_ctx, p) => ({
      principal: {
        id: p.id,
        kind: p.kind,
        team: p.team,
        ...(p.display_name === undefined ? {} : { display_name: p.display_name }),
        roles: [...p.roles],
        evidence_families: [...p.evidence_families],
        write: { graphs: [...p.write.graphs], anchors: [...p.write.anchors] },
        acts_for: [...p.acts_for],
      },
    }),
  },
  get_catalog: {
    title: "Get the ontology catalog",
    description:
      "Lists the published ontologies (name, version, ref such as technical@1.0.0, status, description) with their node types (natural key template and example) and link types (relation class), plus the relation classes, evidence families, anchor types, statuses and levels. Answers 'in which graph and with which ontology do I write'. Next: get_ontology for the full rules of one ontology, list_graphs for the graphs that use it.",
    readOnly: true,
    idempotent: true,
    run: (ctx) => ctx.read.catalog(),
  },
  get_ontology: {
    title: "Get one ontology",
    description:
      "Returns one ontology (latest published version unless version is given) with its sha256: the expanded document as JSON (format json, default) or YAML text (format yaml), with graph rules (scope anchor types, cardinality, replace rule, review), node types (natural key, attributes, anchor rule, gap rule, evidence it resolves), link types (class, allowed endpoints) and completeness constraints. Read it before writing to a graph of that ontology; validate_delta checks a batch against it.",
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.ontology(a),
  },
  list_graphs: {
    title: "List graphs",
    description: `Lists graphs (id, ontology, owner, scope anchors, perimeter, version, state, counts by status, type, class and gap reason), optionally filtered by an anchor of their scope or by ontology. At most ${LIMITS.graphsPageMax} per page; follow next_cursor. Next: get_graph, find_elements or list_gaps on a graph id.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.listGraphs(a),
  },
  get_graph: {
    title: "Get one graph",
    description:
      "Returns one graph by id (owner, contributors, scope, perimeter and coverage, version, state, counts) with its 10 most recent submissions. state 'applying' means a submission is being written into it. Next: find_elements, list_gaps or get_completeness on this graph.",
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.getGraph(a),
  },
  find_anchors: {
    title: "Find anchors",
    description: `Searches the anchor registry (graph anchors: applications, repositories, external systems, projects, workshops, teams) by anchor_type and/or text (fulltext on label and natural key, plus exact case-insensitive match on aliases). At most ${LIMITS.graphsPageMax} per page. Use it before creating an anchor or attaching to one; next: anchor_neighbourhood.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.findAnchors(a),
  },
  anchor_neighbourhood: {
    title: "Anchor neighbourhood",
    description: `Everything one hop around an anchor: the anchor itself, the graphs scoped on it, counts of the nodes anchored on it by graph and type, and a page of the links touching it (filtered by relation classes, direction in/out/both, graphs), each with the element at the other end. At most ${LIMITS.pageMax} links per page. The usual entry point for a question about an application; next: traverse or find_elements.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.anchorNeighbourhood(a),
  },
  traverse: {
    title: "Traverse by relation class",
    description: `Breadth-first traversal from one node along the given relation classes and direction, depth 1 to ${LIMITS.traverseDepth}, within the given graphs (at most ${LIMITS.traverseGraphs}; default the start's graph and anchors). limit counts the nodes reached (default ${LIMITS.traverseNodesDefault}, at most ${LIMITS.traverseNodes}); at most ${LIMITS.traverseLinks} links are read over all hops. include_link_types keeps only these link types, exclude_link_types drops these (for example the unresolved and imports links of a technical graph); link_types is the former name of include_link_types. Links leaving the allowed graphs are not followed and are counted in frontier by graph, so you know what lies beyond; hops gives, per hop, the new nodes, the links returned and the links counted in frontier; truncated tells you a budget was hit (counts are then lower bounds). Example: classes [depends_on], direction out, depth 2 answers 'what does this method need'.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.traverse(a),
  },
  find_elements: {
    title: "Find elements of a graph",
    description: `Lists the nodes (default) or links of one graph, filtered by type (links: type or class required), status, level, anchor_ref, label substring, attributes ({name: value}, equality on scalar ontology attributes, at most ${LIMITS.attributeFilters}); nodes also by natural_key_prefix and file_path_prefix (file_path of a symbol, path of a file); retired elements only with include_retired; verdict (none, unresolvable, resolved, any: the default) keeps the elements by their verdict of a second agentic pass, none being what a run starts on. Index-backed: graph, type, status, anchor_ref and natural_key_prefix; label_contains, file_path_prefix and attributes are evaluated on the rows of that index, so give type with them on a large graph. Example: type method, natural_key_prefix 'method:src/a.cpp#' lists the methods of one file; type file, file_path_prefix 'src/batch/' the files of a directory. graph_id is required: without it the answer is PARTITION_REQUIRED. At most ${LIMITS.pageMax} per page, ordered by id (by natural key with natural_key_prefix). Each element comes with its status, level and the explanation of both; next: get_element, get_evidence, traverse.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => {
      if (a.graph_id === undefined || a.graph_id === "") {
        throw new McpToolError("PARTITION_REQUIRED", "find_elements needs graph_id");
      }
      return ctx.read.findElements(a);
    },
  },
  get_element: {
    title: "Get one element",
    description:
      "Returns one node or link by ref ({id}, {key, graph, link_type?} or {anchor}) with its type, class, natural key, status, level and their explanation (what the level is based on, what caps it, the next step to raise it), link and endpoint states, gap, attributes, evidence count and origin. include_links_summary adds the count of its links by class, direction and graph (up to 10,000 links counted). Next: get_evidence ('on what is this based?') or get_history.",
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.getElement(a),
  },
  get_evidence: {
    title: "Get the evidence of an element",
    description: `Answers 'on what is this based?': the element's locator (for code: file_path, start_line, end_line), its supporting, contradicting and overruled evidence (declared and effective family, resolution, target, citation, origin), and the last submission that reaffirmed it. At most ${LIMITS.evidencePageMax} evidence per page.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.getEvidence(a),
  },
  get_history: {
    title: "Get the history of an element",
    description: `Lists what happened to one element, oldest first: its creation (from its origin), then every change of attributes, status, level or link state, retirement, revival and evidence added or re-resolved, each with the submission and principal. At most ${LIMITS.historyPageMax} entries per page.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.getHistory(a),
  },
  list_gaps: {
    title: "List gaps and contradictions",
    description: `The work list of what is not known: elements whose status is gap, contradiction or to_confirm (default) in exactly one graph (graph_id) or under one anchor (anchor_id: the graphs scoped on it and the nodes anchored on it), filtered by gap_reasons, type, kind (nodes first, then links) and verdict (none, unresolvable, resolved, any: the default; none is what a second agentic pass starts on). Each element carries its verdict and its note when it has one. Also returns the counts by status and by gap reason. Without graph_id or anchor_id the answer is PARTITION_REQUIRED. At most ${LIMITS.pageMax} per page.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => {
      const hasGraph = a.graph_id !== undefined && a.graph_id !== "";
      const hasAnchor = a.anchor_id !== undefined && a.anchor_id !== "";
      if (!hasGraph && !hasAnchor)
        throw new McpToolError("PARTITION_REQUIRED", "list_gaps needs graph_id or anchor_id");
      if (hasGraph && hasAnchor) {
        throw new McpToolError(
          "INVALID_ARGUMENT",
          "list_gaps takes exactly one of graph_id and anchor_id",
          "Give either graph_id or anchor_id, not both.",
        );
      }
      return ctx.read.listGaps(a);
    },
  },
  list_pending_decisions: {
    title: "List pending decisions",
    description: `The queue of what awaits a person or an agent on exactly one graph (graph_id) or one anchor (anchor_id), sorted by nature (question_to_ask, material_to_provide, agent_work, governance_decision), then per-element items before lots, then by unblock score. Each item has one or two audiences (business, technical, governance), a score with its composition (dependants still below asserted at one then two hops, a bonus when it completes a task -> code -> table path; a lot scores its count), the element or a lot (graph x status or gap reason, with up to ${LIMITS.pendingSamples} samples and unfold: the operation, arguments and cursor that list the rest), a one-line reason and a suggested action, written in the hub's language (KANOPAI_LANGUAGE, en or fr; system terms stay in English). Every item has a triage (human, agent_resolvable, reader_to_add, out_of_perimeter); an agent_resolvable item carries resolve, the skill kanopai-write and its arguments for a second agentic pass; out_of_perimeter items (libraries and platform code) are hidden unless the triage filter names them. Also returns the counts by nature, audience and triage (the whole queue). Without graph_id or anchor_id the answer is PARTITION_REQUIRED. On an application anchor the queue aggregates the applications it contains, at most ${CONTAINED_MAX}; past that, truncated is true and contained_left_out says how many the queue leaves out. At most ${LIMITS.pendingPageMax} per page.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => {
      const hasGraph = a.graph_id !== undefined && a.graph_id !== "";
      const hasAnchor = a.anchor_id !== undefined && a.anchor_id !== "";
      if (!hasGraph && !hasAnchor)
        throw new McpToolError("PARTITION_REQUIRED", "list_pending_decisions needs graph_id or anchor_id");
      if (hasGraph && hasAnchor) {
        throw new McpToolError(
          "INVALID_ARGUMENT",
          "list_pending_decisions takes exactly one of graph_id and anchor_id",
          "Give either graph_id or anchor_id, not both.",
        );
      }
      return ctx.read.listPendingDecisions(a);
    },
  },
  run_view: {
    title: "Run a stored view",
    description: `Runs a stored view of graph views (ontology view@1.1.0): a reviewed, read-only Cypher query with typed parameters and a presentation (table, paths, map, diagram, bpmn). Give view (its id or "view:<slug>"), or draft {cypher, parameters, presentation} to try a view before you submit it (same checks and limits, nothing stored; it needs a key that may propose to graph views), and parameters (every declared one, with its type: string, integer, boolean, anchor, graph; bound as $name, never interpolated). Before running, the server reads the query plan (EXPLAIN) and refuses a writing operator, LOAD CSV or a procedure call (FORBIDDEN) and a plan that does not start from an index seek on the partition (PARTITION_REQUIRED); details.refusal names the check. It runs on the read-layer account in a read transaction, ${LIMITS.viewTimeoutMs / 1000} s at most (LIMIT_EXCEEDED after), ${LIMITS.viewRows} rows per page. Returns columns and rows (scalars, lists, maps, element references {id, kind, graph_id, type, natural_key, label, status}); paths and map views also return elements (at most ${LIMITS.viewNodes} nodes and the links between them), bpmn views the process_ids to draw; a diagram view (rows source, target, label, count, kind) is a table the frontend draws as a graph. find_elements {graph_id: "views", type: "view"} lists the views; new views come through a submission to graph views that a person reviews (skill kanopai-view).`,
    readOnly: true,
    idempotent: true,
    run: (ctx, p, a) => {
      if (a.draft !== undefined && !canWriteGraph(p, { id: VIEWS_GRAPH, scope: [] }, [])) {
        throw new McpToolError(
          "FORBIDDEN",
          "this key reads the stored views; it may not try a draft",
          "A draft is a query nobody has reviewed: trying one needs a key that may propose to graph views.",
          { refusal: "draft_right" },
        );
      }
      return ctx.read.runView(a);
    },
  },
  get_completeness: {
    title: "Get completeness of a graph",
    description: `Evaluates the completeness constraints of the graph's ontology on its current content: for each constraint, the number of violations and up to ${LIMITS.completenessSamples} sample natural keys. Completeness measures; it never blocks a submission.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.completeness(a),
  },
  search_existing: {
    title: "Search what already exists under an anchor",
    description: `The 'search before create' obligation: lists the active nodes anchored on anchor_id or in a graph scoped on it, filtered by ontology, type or types (at most ${LIMITS.searchTypes}) and text (fulltext), with id, graph, natural key, label, aliases and status. Call it before creating a node to reuse an existing natural key instead of creating a duplicate. At most ${LIMITS.pageMax} per page.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.read.searchExisting(a),
  },
  list_submissions: {
    title: "List submissions",
    description: `Lists submissions, newest first, filtered by target graph, by impacted graph (submissions whose diff breaks something in that graph), status, your own (mine: true) or creation date (since). At most ${LIMITS.submissionsPageMax} per page. Next: get_submission.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, p, a) => ctx.submissions.list(a, p),
  },
  get_submission: {
    title: "Get one submission and its diff",
    description:
      "Returns a submission's status (open, instructing, invalid, pending_review, approved, applying, applied, rejected, withdrawn, failed), queue position, review decision and reasons, diff_hash and its structural graph diff once instructed: totals by type, class and anchor, status transitions here and elsewhere, gaps introduced and resolved, links of other graphs made derived or orphaned, unknown anchors, completeness, validation sample. Poll it after submit or submission_close; approve with review_submission and this diff_hash. Full sections: get_submission_diff.",
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.submissions.get(a.submission_id),
  },
  get_submission_diff: {
    title: "Page through one section of a submission diff",
    description: `Pages through the full rows behind one section of a submission's diff: impacts (links of other graphs that change state), validation_errors, warnings, probable_duplicates, atypical_endpoints, retired, status_transitions. At most ${LIMITS.diffSectionPageMax} rows per page.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, _p, a) => ctx.submissions.diffSection(a.submission_id, a.section, a.cursor, a.limit),
  },
  list_notifications: {
    title: "List my notifications",
    description: `Your inbox, newest first: submissions auto-approved on your graphs, reviews requested from you, your submissions applied, rejected or re-instructed, and submissions elsewhere that impacted your graphs. Addressed to your principal id or your team. At most ${LIMITS.notificationsPageMax} per page.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, p, a) => ctx.read.listNotifications(a, p),
  },
  validate_delta: {
    title: "Validate a delta without submitting",
    description: `Checks a header and up to ${LIMITS.validateItems} items exactly as a submission would (ontology types and attributes, gap rules, evidence present, endpoints that exist, anchors, write rights) and reports errors and warnings with hints, the endpoints resolved and the effective family of each evidence. Creates nothing. Use it while adapting a producer; then submit.`,
    readOnly: true,
    idempotent: true,
    run: (ctx, p, a) => {
      checkItems(a.items, LIMITS.validateItems);
      return ctx.submissions.validateDelta(p, a.header, a.items);
    },
  },
  submit: {
    title: "Submit a delta",
    description: `Opens, fills and closes a submission in one call (at most ${LIMITS.appendItems} items) and waits up to ${LIMITS.submitWaitMs / 1000} s for the instruction: returns the submission with its diff, or status instructing (poll get_submission). A submission that breaks nothing elsewhere, introduces no contradiction and asks for no anchor is applied automatically; otherwise it waits for the graph owner's review. Any validation error makes it invalid (VALIDATION_FAILED with the first errors): run validate_delta first. Header: graph, ontology, title, scope (for a new graph), replace_scope ('graph' or anchor ids, to replace what is not re-submitted), on_behalf_of, tool, evidence_catalog (shared evidence).`,
    readOnly: false,
    idempotent: false,
    run: (ctx, p, a) => {
      checkItems(a.items, LIMITS.appendItems);
      return ctx.submissions.submit(p, a.header, a.items);
    },
  },
  submission_open: {
    title: "Open a large submission",
    description: `Opens a submission for a large delta (up to ${LIMITS.submissionItems} items) and returns its id and append limits. Then call submission_append with seq 0, 1, 2, ... and submission_close. expected_base_version fails fast with CONFLICT when the graph moved.`,
    readOnly: false,
    idempotent: false,
    run: (ctx, p, a) => ctx.submissions.open(p, a.header),
  },
  submission_append: {
    title: "Append items to an open submission",
    description: `Appends up to ${LIMITS.appendItems} items (and ${LIMITS.appendBytes / (1024 * 1024)} MB) to your open submission under sequence number seq (0 first). Each item is validated at once: errors and warnings come back immediately (at most ${LIMITS.appendFeedback} of each, with totals). Resending the same seq with the same items is a safe retry; the same seq with other items is CONFLICT.`,
    readOnly: false,
    idempotent: true,
    run: (ctx, p, a) => {
      checkItems(a.items, LIMITS.appendItems);
      return ctx.submissions.append(p, a.submission_id, a.seq, a.items);
    },
  },
  submission_close: {
    title: "Close a submission",
    description:
      "Closes your open submission and queues it for instruction; returns it with status instructing and its queue position. Poll get_submission for the diff and the review decision.",
    readOnly: false,
    idempotent: false,
    run: (ctx, p, a) => ctx.submissions.close(p, a.submission_id),
  },
  withdraw_submission: {
    title: "Withdraw a submission",
    description:
      "Withdraws your own submission before it is applied (open, instructing or pending_review); it stays recorded with its diff. Only the submitter may withdraw (FORBIDDEN otherwise).",
    readOnly: false,
    idempotent: true,
    run: (ctx, p, a) => ctx.submissions.withdraw(p, a.submission_id),
  },
  review_submission: {
    title: "Review a submission",
    description:
      "Approves or rejects a submission waiting for review (pending_review), with a comment. Approval requires the diff_hash of the diff you read (get_submission): a newer diff gives STALE_DIFF; a diff with unknown anchors gives UNKNOWN_ANCHORS (create the anchors first). Allowed for the graph owner (a person or team) and for stewards; tools never review.",
    readOnly: false,
    idempotent: false,
    run: (ctx, p, a) => {
      if (a.decision === "approve" && (a.diff_hash === undefined || a.diff_hash === "")) {
        throw new McpToolError(
          "INVALID_ARGUMENT",
          "approving needs the diff_hash of the diff you reviewed",
          "Read get_submission and pass its diff_hash.",
        );
      }
      return ctx.submissions.review(p, a.submission_id, a.decision, a.comment, a.diff_hash);
    },
  },
  propose: {
    title: "Propose a new graph type",
    description:
      "Records a proposal for an ontology the catalog does not have (VISION 7.3): why, what is missing today, the proposed name and a draft ontology YAML, the anchor types, interfaces, producers and evidence families it would use, optionally the ontology it enriches and the anchors it concerns. The proposal is recorded in graph governance even when the draft has issues, which are returned. A steward decides with decide_proposal.",
    readOnly: false,
    idempotent: false,
    run: (ctx, p, a) => ctx.submissions.propose(p, a),
  },
  record_proposal_instruction: {
    title: "Record the instruction of a proposal",
    description:
      "Records the result of instructing a proposal: verdict (new_graph_type, enrichment_of_existing, duplicate, insufficient), summary, and optionally the ontology to enrich or a suggested ontology draft. The proposal becomes instructed. To correct an instruction, record a new one with supersedes naming the instruction it replaces: only the current instruction counts. NOT_FOUND for an unknown proposal, INVALID_STATE when it is already decided or already has a current instruction and supersedes is missing, INVALID_ARGUMENT when supersedes is not the current instruction of this proposal.",
    readOnly: false,
    idempotent: false,
    run: (ctx, p, a) => ctx.submissions.recordInstruction(p, a),
  },
  decide_proposal: {
    title: "Decide a proposal",
    description:
      "Stewards only. Decides a proposal: approved (requires a commitment: the producer, team, principal ids and evidence families committed to fill the new graph type), rejected, or converted_to_enrichment, with a rationale. It rests on the current instruction of the proposal only. INVALID_ARGUMENT when a committed principal is not in the principals file or may not deposit a committed evidence family. Returns the manual next step (publishing the ontology file in the catalog).",
    readOnly: false,
    idempotent: false,
    run: (ctx, p, a) => ctx.submissions.decideProposal(p, a),
  },
};

function okResult(result: object): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(result) }],
    structuredContent: result as Record<string, unknown>,
  };
}

/**
 * Error result. It carries the ToolError in its text content only: the SDK client (1.30.1) validates the
 * structuredContent of error results too against the tool's output schema, which a {error} object never matches.
 */
export function errorResult(error: ToolError): CallToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ error }) }] };
}

/** Runs one tool for a principal: the handler, then the output check, then the MCP result. */
export async function runTool<N extends ToolName>(
  ctx: AppContext,
  principal: Principal,
  name: N,
  args: ToolInputs[N],
): Promise<CallToolResult> {
  const spec: ToolSpec<N> = TOOL_SPECS[name];
  if (!spec.readOnly && ctx.keys?.readOnly(principal.id))
    return errorResult({
      code: "FORBIDDEN",
      message: `key ${principal.id} reads only: ${name} is a write operation`,
      hint: "Ask the referent of the hub for a key that reads and proposes.",
    });
  let result: unknown;
  try {
    result = await spec.run(ctx, principal, args);
  } catch (e) {
    const error = toolErrorOf(e);
    if (error.code === "INTERNAL")
      log("error", "tool failed", { tool: name, principal: principal.id, ...errorData(e) });
    return errorResult(error);
  }
  // The SDK would reject a non-conforming result with an untyped message; checking here first logs the mismatch,
  // which is a contract defect between modules, and keeps the ToolError shape.
  const checked = (OUTPUTS[name] as z.ZodType).safeParse(result);
  if (!checked.success) {
    const issues = checked.error.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message }));
    log("error", "tool result does not match its output schema", { tool: name, issues });
    return errorResult({
      code: "INTERNAL",
      message: `The result of ${name} does not match its output schema`,
      hint: "This is a server defect; the server log has the details.",
      details: { issues },
    });
  }
  return okResult(result as object);
}

export function buildMcpServer(ctx: AppContext, principal: Principal): McpServer {
  const mcp = new McpServer(
    { name: "kanopai", title: "KanopAI", version: ctx.config.version },
    { instructions: SERVER_INSTRUCTIONS },
  );
  for (const name of TOOL_NAMES) {
    const spec = TOOL_SPECS[name];
    const input = INPUTS[name];
    const config = {
      title: spec.title,
      description: spec.description,
      outputSchema: OUTPUTS[name],
      annotations: {
        title: spec.title,
        readOnlyHint: spec.readOnly,
        destructiveHint: false,
        idempotentHint: spec.idempotent,
        openWorldHint: false,
      },
    };
    if (input === null) {
      mcp.registerTool(name, config, () => runTool(ctx, principal, name, {} as ToolInputs[typeof name]));
    } else {
      mcp.registerTool(name, { ...config, inputSchema: input }, (args: unknown) =>
        runTool(ctx, principal, name, args as ToolInputs[typeof name]),
      );
    }
  }
  return mcp;
}
