// Governance operations, catalog releases and the dev seed (DESIGN.md 5.11): kernel-built submissions to graph
// governance (and anchors for the seed), with the caller as principal.
import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import type {
  AttrValue,
  DeltaItem,
  EvidenceFamily,
  EvidenceSpec,
  GapDeclaration,
  Principal,
  Ref,
  SubmissionHeader,
  ToolInputs,
  ToolOutputs,
} from "../contract/index.ts";
import {
  ANCHOR_TYPES,
  ANCHORS_GRAPH_ID,
  EVIDENCE_FAMILIES,
  GOVERNANCE_GRAPH_ID,
  LIMITS,
  RESERVED_PROPERTIES,
} from "../contract/index.ts";
import {
  defaultLinkKey,
  familyAllowed,
  hasRole,
  isKanopaiError,
  KanopaiError,
  linkId,
  newGovernanceKey,
  newSubmissionId,
  nodeId,
  parseAnchorId,
  refToId,
  SYSTEM_PRINCIPAL,
} from "../core/index.ts";
import type { Ontology } from "../ontology/index.ts";
import { checkDraft, linkClass } from "../ontology/index.ts";
import type { StoredElement, SubmissionRecord } from "../store/index.ts";
import { getGraph, lookupElements, streamScopeIds, submissionsByStatus } from "../store/index.ts";
import { clean } from "./plan.ts";
import type { ServiceCore } from "./types.ts";

const RESERVED = new Set<string>(RESERVED_PROPERTIES);
const DECIDED = new Set(["approved", "rejected", "converted_to_enrichment", "withdrawn"]);
const NAME = /^[a-z][a-z0-9_]*$/;
const MIGRATION_EVIDENCE = "migration";
const releaseKey = (name: string, version: string) => `ontology:${name}@${version}`;

export interface GovernanceOps {
  propose(p: Principal, i: ToolInputs["propose"]): Promise<ToolOutputs["propose"]>;
  recordInstruction(
    p: Principal,
    i: ToolInputs["record_proposal_instruction"],
  ): Promise<ToolOutputs["record_proposal_instruction"]>;
  decideProposal(p: Principal, i: ToolInputs["decide_proposal"]): Promise<ToolOutputs["decide_proposal"]>;
  syncCatalog(): Promise<{ submitted: number }>;
  seed(
    file: string,
    principalId: string,
    reviewerId?: string,
  ): Promise<{ submission_id: string | null; anchors: number }>;
}

function invalid(message: string, details?: unknown): never {
  throw new KanopaiError("INVALID_ARGUMENT", message, undefined, details);
}

function attributesOf(props: Record<string, unknown>): Record<string, AttrValue> {
  const out: Record<string, AttrValue> = {};
  for (const [k, v] of Object.entries(props)) if (!RESERVED.has(k) && !k.startsWith("_")) out[k] = v as AttrValue;
  return out;
}

export function governanceOps(core: ServiceCore): GovernanceOps {
  const { store, catalog } = core;

  /** The governance graph keeps its ontology version; a new graph takes the latest published one. */
  async function header(
    graphId: string,
    ontologyName: string,
    title: string,
    evidence: Record<string, EvidenceSpec>,
  ): Promise<SubmissionHeader> {
    const graph = await getGraph(store, graphId);
    const ontology = graph ? `${ontologyName}@${graph.ontology_version}` : catalog.get(ontologyName).ref;
    return { graph: graphId, ontology, title, ...(graph ? {} : { scope: [] }), evidence_catalog: evidence };
  }

  function familyOf(p: Principal): EvidenceFamily {
    return p.kind === "person" ? "human" : "inference";
  }

  /** Kernel-built submission: the caller is the principal, graph write rights do not apply, writers rules do. */
  async function submit(
    p: Principal,
    h: SubmissionHeader,
    items: DeltaItem[],
    id: string,
    delegatedGo?: string,
  ): Promise<ToolOutputs["submit"]> {
    try {
      return await core.submitWith(p, h, items, LIMITS.submitWaitMs, {
        exemptRights: true,
        id,
        ...(delegatedGo === undefined ? {} : { delegatedGo }),
      });
    } catch (e) {
      if (isKanopaiError(e) && e.code === "VALIDATION_FAILED")
        throw new KanopaiError("INVALID_ARGUMENT", e.message, e.hint, e.details);
      throw e;
    }
  }

  async function proposalOf(ref: Ref): Promise<StoredElement> {
    let id: string;
    try {
      id = refToId(ref, GOVERNANCE_GRAPH_ID, (_g, linkType) => linkClass(catalog.get("governance"), linkType));
    } catch (e) {
      if (isKanopaiError(e)) throw new KanopaiError("NOT_FOUND", e.message, e.hint);
      throw e;
    }
    const found = (await lookupElements(store, [id])).get(id);
    if (found?.kind !== "node" || found.props.retired === true || found.props.type !== "proposal")
      throw new KanopaiError("NOT_FOUND", `proposal ${JSON.stringify(ref)} does not exist`);
    return found;
  }

  async function instructionOf(ref: Ref): Promise<StoredElement> {
    let id: string;
    try {
      id = refToId(ref, GOVERNANCE_GRAPH_ID, (_g, linkType) => linkClass(catalog.get("governance"), linkType));
    } catch (e) {
      if (isKanopaiError(e)) throw new KanopaiError("NOT_FOUND", e.message, e.hint);
      throw e;
    }
    const found = (await lookupElements(store, [id])).get(id);
    if (found?.kind !== "node" || found.props.retired === true || found.props.type !== "proposal_instruction")
      throw new KanopaiError("NOT_FOUND", `proposal instruction ${JSON.stringify(ref)} does not exist`);
    return found;
  }

  /**
   * The instructions that count for a proposal, oldest first (their keys sort by time): active, not marked
   * `current: false`, and not the target of a `supersedes` link. Instructions recorded under governance@1.0.0 have no
   * `current` attribute and count as current; a proposal that has several of them is read through its latest.
   */
  async function currentInstructions(proposal: StoredElement): Promise<StoredElement[]> {
    const linkIds: string[] = [];
    for await (const e of streamScopeIds(store, GOVERNANCE_GRAPH_ID, "graph", []))
      if (e.kind === "link" && (e.type === "instructs" || e.type === "supersedes")) linkIds.push(e.id);
    const links = [...(await lookupElements(store, linkIds)).values()].filter((l) => l.props.retired !== true);
    const instructing = links.filter((l) => l.props.link_type === "instructs" && l.target_id === proposal.id);
    const nodes = await lookupElements(
      store,
      instructing.map((l) => l.source_id as string),
    );
    const superseded = new Set(links.filter((l) => l.props.link_type === "supersedes").map((l) => l.target_id));
    return [...nodes.values()]
      .filter((n) => n.props.retired !== true && n.props.current !== false && !superseded.has(n.id))
      .sort((a, b) => (String(a.props.natural_key) < String(b.props.natural_key) ? -1 : 1));
  }

  /** The graph keeps the ontology version it was created or migrated at (section 5.11). */
  async function governanceSupports(linkType: string): Promise<boolean> {
    const graph = await getGraph(store, GOVERNANCE_GRAPH_ID);
    const o = graph ? catalog.get("governance", graph.ontology_version) : catalog.get("governance");
    return o.link_types[linkType] !== undefined;
  }

  /** A migration of the governance graph that no steward has reviewed yet (catalog sync, below). */
  async function pendingMigration(): Promise<SubmissionRecord | undefined> {
    const waiting = await submissionsByStatus(store, ["pending_review"]);
    return waiting.find(
      (r) => r.graph_id === GOVERNANCE_GRAPH_ID && r.review_reasons.includes("ontology_version_change"),
    );
  }

  /**
   * While the migration waits, a governance write would be retired when the steward approves it (the migration
   * re-states the graph as it was at startup and replaces it), so the operations wait for the review.
   */
  async function assertNotMigrating(): Promise<void> {
    const waiting = await pendingMigration();
    if (waiting)
      throw new KanopaiError(
        "INVALID_STATE",
        `graph governance is being migrated: submission ${waiting.id} waits for a steward's review`,
        "A steward approves or rejects it with review_submission (get_submission shows the diff); governance operations resume afterwards.",
      );
  }

  function resubmitInstruction(instruction: StoredElement, current: boolean): DeltaItem {
    return {
      op: "upsert_node",
      key: String(instruction.props.natural_key),
      type: "proposal_instruction",
      attributes: { ...attributesOf(instruction.props), current },
      evidence: [{ ref: "operation" }],
    };
  }

  function resubmitProposal(proposal: StoredElement, state: string): DeltaItem {
    return {
      op: "upsert_node",
      key: String(proposal.props.natural_key),
      type: "proposal",
      attributes: { ...attributesOf(proposal.props), state },
      evidence: [{ ref: "operation" }],
    };
  }

  async function propose(p: Principal, i: ToolInputs["propose"]): Promise<ToolOutputs["propose"]> {
    await assertNotMigrating();
    if (!NAME.test(i.proposed_name)) invalid("proposed_name must match ^[a-z][a-z0-9_]*$");
    for (const t of i.anchor_types)
      if (!(ANCHOR_TYPES as readonly string[]).includes(t)) invalid(`unknown anchor type ${t}`);
    for (const f of i.evidence_families)
      if (!(EVIDENCE_FAMILIES as readonly string[]).includes(f)) invalid(`unknown evidence family ${f}`);
    for (const a of i.anchors ?? []) if (!parseAnchorId(a)) invalid(`malformed anchor id ${a}`);
    if (i.ontology_draft.length > LIMITS.textLength) invalid(`ontology_draft exceeds ${LIMITS.textLength} characters`);
    const now = core.now();
    const sid = newSubmissionId(now);
    const key = newGovernanceKey("proposal", now);
    const draftIssues = checkDraft(i.ontology_draft, catalog);
    const h = await header(GOVERNANCE_GRAPH_ID, "governance", `Proposal: ${i.title}`, {
      operation: {
        family: familyOf(p),
        target: { uri: `kanopai://proposal/${sid}` },
        note: "Recorded through propose.",
      },
    });
    const attributes = clean({
      title: i.title,
      why: i.why,
      missing_today: i.missing_today,
      proposed_name: i.proposed_name,
      ontology_draft: i.ontology_draft,
      anchor_types: [...i.anchor_types],
      interfaces: i.interfaces,
      producers: i.producers,
      evidence_families: [...i.evidence_families],
      enriches: i.enriches,
      draft_issues: draftIssues.length > 0 ? draftIssues : null,
      state: "open",
    }) as Record<string, AttrValue>;
    const items: DeltaItem[] = [
      { op: "upsert_node", key, type: "proposal", attributes, evidence: [{ ref: "operation" }] },
    ];
    for (const a of [...new Set(i.anchors ?? [])].sort()) {
      items.push({
        op: "upsert_link",
        type: "proposal_concerns",
        source: { key },
        target: { anchor: a },
        evidence: [{ ref: "operation" }],
      });
    }
    await submit(p, h, items, sid);
    return {
      proposal_id: nodeId(GOVERNANCE_GRAPH_ID, key),
      proposal_key: key,
      submission_id: sid,
      draft_issues: draftIssues,
    };
  }

  async function recordInstruction(
    p: Principal,
    i: ToolInputs["record_proposal_instruction"],
  ): Promise<ToolOutputs["record_proposal_instruction"]> {
    await assertNotMigrating();
    const proposal = await proposalOf(i.proposal);
    if (DECIDED.has(String(proposal.props.state)))
      throw new KanopaiError(
        "INVALID_STATE",
        `proposal ${String(proposal.props.natural_key)} is already ${String(proposal.props.state)}`,
      );
    const current = await currentInstructions(proposal);
    const latest = current.at(-1);
    const supported = await governanceSupports("supersedes");
    let replaced: StoredElement | null = null;
    if (i.supersedes !== undefined) {
      if (!supported)
        throw new KanopaiError(
          "INVALID_STATE",
          "graph governance follows an ontology version without the supersedes link",
          "The catalog sync migrates it to the latest governance version at startup; a steward reviews that submission.",
        );
      replaced = await instructionOf(i.supersedes);
      if (!latest || replaced.id !== latest.id)
        throw new KanopaiError(
          "INVALID_ARGUMENT",
          `${String(replaced.props.natural_key)} is not the current instruction of proposal ${String(proposal.props.natural_key)}`,
          latest ? `Its current instruction is ${latest.id} (${String(latest.props.natural_key)}).` : undefined,
        );
    } else if (latest && supported) {
      throw new KanopaiError(
        "INVALID_STATE",
        `proposal ${String(proposal.props.natural_key)} already has the current instruction ${String(latest.props.natural_key)}`,
        `To correct it, record the new instruction with supersedes: {id: "${latest.id}"}.`,
      );
    }
    const now = core.now();
    const sid = newSubmissionId(now);
    const key = newGovernanceKey("instruction", now);
    const proposalKey = String(proposal.props.natural_key);
    const h = await header(GOVERNANCE_GRAPH_ID, "governance", `Instruction of ${proposalKey}`, {
      operation: {
        family: familyOf(p),
        target: { uri: `kanopai://proposal-instruction/${sid}` },
        note: "Recorded through record_proposal_instruction.",
      },
    });
    const attributes = clean({
      verdict: i.verdict,
      summary: i.summary,
      enrichment_target: i.enrichment_target,
      suggested_ontology: i.suggested_ontology,
      current: true,
    }) as Record<string, AttrValue>;
    const items: DeltaItem[] = [
      { op: "upsert_node", key, type: "proposal_instruction", attributes, evidence: [{ ref: "operation" }] },
      {
        op: "upsert_link",
        type: "instructs",
        source: { key },
        target: { key: proposalKey },
        evidence: [{ ref: "operation" }],
      },
    ];
    if (replaced) {
      items.push({
        op: "upsert_link",
        type: "supersedes",
        source: { key },
        target: { key: String(replaced.props.natural_key) },
        evidence: [{ ref: "operation" }],
      });
      // Exactly one instruction counts: any other one still current (recorded under 1.0.0) stops counting too.
      for (const old of current) items.push(resubmitInstruction(old, false));
    }
    items.push(resubmitProposal(proposal, "instructed"));
    await submit(p, h, items, sid);
    return { instruction_id: nodeId(GOVERNANCE_GRAPH_ID, key), submission_id: sid };
  }

  /**
   * The principals a commitment names (principal, then principals, without duplicates). Each must be in the
   * principals file and allowed to deposit every committed family: a commitment nobody can keep is no commitment.
   */
  function committedPrincipals(c: NonNullable<ToolInputs["decide_proposal"]["commitment"]>): string[] {
    const ids = [...new Set([...(c.principal ? [c.principal] : []), ...(c.principals ?? [])])];
    for (const id of ids) {
      const principal = core.principals.get(id);
      if (!principal)
        throw new KanopaiError(
          "INVALID_ARGUMENT",
          `committed principal ${id} is not in the principals file`,
          "Name a principal that exists (add it to the principals file first), or leave principal and principals out.",
        );
      const refused = c.evidence_families.filter((f) => !familyAllowed(principal, f));
      if (refused.length > 0)
        throw new KanopaiError(
          "INVALID_ARGUMENT",
          `committed principal ${id} may not deposit ${refused.join(", ")} evidence`,
          `Its evidence families are ${principal.evidence_families.join(", ") || "none"}: change the commitment or the principal's families.`,
        );
    }
    return ids;
  }

  async function decideProposal(
    p: Principal,
    i: ToolInputs["decide_proposal"],
  ): Promise<ToolOutputs["decide_proposal"]> {
    if (!hasRole(p, "steward")) throw new KanopaiError("FORBIDDEN", "only catalog stewards decide proposals");
    // Solo review mode (DESIGN.md 5.7): the solo reviewer decides on his explicit go, whose words are the rationale.
    const solo = core.principals.soloReviewer === p.id;
    if (solo && i.rationale.trim() === "")
      invalid(`${p.id} decides on his own go: the rationale must give the words of that go`);
    if (i.outcome === "approved" && !i.commitment)
      invalid(
        "approval needs a commitment: no ontology enters the catalog without a producer committed to fill it (VISION 7.3)",
      );
    const principals = i.commitment ? committedPrincipals(i.commitment) : [];
    await assertNotMigrating();
    const proposal = await proposalOf(i.proposal);
    if (DECIDED.has(String(proposal.props.state)))
      throw new KanopaiError(
        "INVALID_STATE",
        `proposal ${String(proposal.props.natural_key)} is already ${String(proposal.props.state)}`,
      );
    // The decision rests on the current instruction only: a superseded one no longer says what to enrich.
    const instruction = (await currentInstructions(proposal)).at(-1);
    const now = core.now();
    const sid = newSubmissionId(now);
    const key = newGovernanceKey("decision", now);
    const proposalKey = String(proposal.props.natural_key);
    const name = String(proposal.props.proposed_name ?? "<name>");
    const fromInstruction = instruction?.props.enrichment_target;
    const fromProposal = proposal.props.enriches;
    const enriches =
      typeof fromInstruction === "string" ? fromInstruction : typeof fromProposal === "string" ? fromProposal : null;
    const nextStep =
      i.outcome === "approved"
        ? `Publish catalog/${name}/1.0.0.yaml with "proposal: ${proposalKey}" and restart the server.`
        : i.outcome === "converted_to_enrichment"
          ? `Publish a new version of catalog/${enriches ?? "<ontology>"}/ with "proposal: ${proposalKey}" and restart the server.`
          : "None: the proposal is closed.";
    const h = await header(GOVERNANCE_GRAPH_ID, "governance", `Decision on ${proposalKey}: ${i.outcome}`, {
      operation: {
        family: familyOf(p),
        target: { uri: `kanopai://proposal-decision/${sid}` },
        note: "Recorded through decide_proposal.",
      },
    });
    const items: DeltaItem[] = [
      {
        op: "upsert_node",
        key,
        type: "decision",
        attributes: { outcome: i.outcome, rationale: i.rationale, next_step: nextStep },
        evidence: [{ ref: "operation" }],
      },
      {
        op: "upsert_link",
        type: "decides_proposal",
        source: { key },
        target: { key: proposalKey },
        evidence: [{ ref: "operation" }],
      },
    ];
    if (i.commitment) {
      const ckey = newGovernanceKey("commitment", now);
      items.push(
        {
          op: "upsert_node",
          key: ckey,
          type: "production_commitment",
          attributes: clean({
            producer: i.commitment.producer,
            team: i.commitment.team,
            principal: i.commitment.principal,
            principals: principals.length > 0 ? principals : undefined,
            evidence_families: [...i.commitment.evidence_families],
          }) as Record<string, AttrValue>,
          evidence: [{ ref: "operation" }],
        },
        {
          op: "upsert_link",
          type: "commits_to",
          source: { key: ckey },
          target: { key: proposalKey },
          evidence: [{ ref: "operation" }],
        },
      );
    }
    if (i.outcome === "converted_to_enrichment" && enriches && catalog.has(enriches)) {
      const release = `ontology:${enriches}@${catalog.get(enriches).version}`;
      const rid = nodeId(GOVERNANCE_GRAPH_ID, release);
      const found = (await lookupElements(store, [rid])).get(rid);
      if (found && found.props.retired !== true)
        items.push({
          op: "upsert_link",
          type: "enriches",
          source: { key: proposalKey },
          target: { key: release },
          evidence: [{ ref: "operation" }],
        });
    }
    items.push(resubmitProposal(proposal, i.outcome));
    await submit(p, h, items, sid, solo ? i.rationale : undefined);
    return { decision_id: nodeId(GOVERNANCE_GRAPH_ID, key), submission_id: sid, next_step: nextStep };
  }

  /** One ontology_release node per catalog file, with a released_from link when the file names its proposal. */
  function releaseItems(
    todo: readonly Ontology[],
    foundProposals: ReadonlyMap<string, StoredElement>,
  ): { items: DeltaItem[]; evidence: Record<string, EvidenceSpec> } {
    const evidence: Record<string, EvidenceSpec> = {};
    const items: DeltaItem[] = [];
    for (const o of todo) {
      const file = `${o.name}/${o.version}.yaml`;
      evidence[o.ref] = {
        family: "tool",
        target: { uri: `catalog:${file}?sha256=${o.sha256}` },
        note: "Catalog file loaded at startup.",
      };
      const key = releaseKey(o.name, o.version);
      items.push({
        op: "upsert_node",
        key,
        type: "ontology_release",
        attributes: {
          ref: o.ref,
          name: o.name,
          version: o.version,
          // "status" is a reserved property (the derived status); the governance ontology names it release_status.
          release_status: o.status,
          sha256: o.sha256,
          file: `catalog/${file}`,
          yaml: o.source,
        },
        evidence: [{ ref: o.ref }],
      });
      if (o.proposal) {
        const pf = foundProposals.get(nodeId(GOVERNANCE_GRAPH_ID, o.proposal));
        if (pf && pf.props.retired !== true)
          items.push({
            op: "upsert_link",
            type: "released_from",
            source: { key },
            target: { key: o.proposal },
            evidence: [{ ref: o.ref }],
          });
        else
          core.log("catalog sync: proposal of a catalog file not found, released_from skipped", {
            ontology: o.ref,
            proposal: o.proposal,
          });
      }
    }
    return { items, evidence };
  }

  /**
   * Every active element of the governance graph, re-stated as it is. A graph moves to a newer ontology version by
   * a replace submission (VISION 7.1, section 3.1), and a replace retires what it does not re-submit. Elements that
   * do not change are reaffirmed, not rewritten; links keep their key, so their ids do not change.
   */
  async function restateGovernance(): Promise<DeltaItem[]> {
    const nodeIds: string[] = [];
    const linkIds: string[] = [];
    for await (const e of streamScopeIds(store, GOVERNANCE_GRAPH_ID, "graph", []))
      (e.kind === "node" ? nodeIds : linkIds).push(e.id);
    const found = await lookupElements(store, [...nodeIds, ...linkIds]);
    const gapOf = (props: Record<string, unknown>): { gap?: GapDeclaration } =>
      props.declared_gap === true
        ? {
            gap: {
              reason: props.gap_reason as GapDeclaration["reason"],
              ...(typeof props.gap_detail === "string" ? { detail: props.gap_detail } : {}),
            },
          }
        : {};
    const items: DeltaItem[] = [];
    for (const id of nodeIds) {
      const n = found.get(id);
      if (n)
        items.push({
          op: "upsert_node",
          key: String(n.props.natural_key),
          type: String(n.props.type),
          attributes: attributesOf(n.props),
          ...gapOf(n.props),
          evidence: [{ ref: MIGRATION_EVIDENCE }],
        });
    }
    for (const id of linkIds) {
      const l = found.get(id);
      if (l?.source_id && l.target_id)
        items.push({
          op: "upsert_link",
          key: String(l.props.natural_key),
          type: String(l.props.link_type),
          source: { id: l.source_id },
          target: { id: l.target_id },
          attributes: attributesOf(l.props),
          ...gapOf(l.props),
          evidence: [{ ref: MIGRATION_EVIDENCE }],
        });
    }
    return items;
  }

  async function syncCatalog(): Promise<{ submitted: number }> {
    const releases = [...catalog.list()].sort((a, b) => (a.ref < b.ref ? -1 : 1));
    const ids = releases.map((o) => nodeId(GOVERNANCE_GRAPH_ID, releaseKey(o.name, o.version)));
    const existing = await lookupElements(store, ids);
    const todo = releases.filter((o, i) => {
      const found = existing.get(ids[i] as string);
      return !found || found.props.retired === true || found.props.sha256 !== o.sha256;
    });
    // A governance graph on an older ontology version migrates by a replace submission that a steward reviews
    // (ontology_version_change is never auto-approved); the releases to write travel in that same submission.
    const graph = await getGraph(store, GOVERNANCE_GRAPH_ID);
    const target = catalog.get("governance");
    const migrating = graph !== null && graph.ontology_version !== target.version;
    if (migrating) {
      const waiting = await pendingMigration();
      if (waiting) {
        core.log("catalog sync: the governance migration still waits for a steward's review", {
          submission: waiting.id,
        });
        return { submitted: 0 };
      }
    } else if (todo.length === 0) return { submitted: 0 };
    const proposals = todo.map((o) => o.proposal).filter((x): x is string => x !== null);
    const proposalIds = proposals.map((k) => nodeId(GOVERNANCE_GRAPH_ID, k));
    const foundProposals =
      proposalIds.length > 0 ? await lookupElements(store, proposalIds) : new Map<string, StoredElement>();
    const { items: releaseWrites, evidence } = releaseItems(todo, foundProposals);
    const title = `Catalog sync: ${todo.map((o) => o.ref).join(", ")}`;
    if (!migrating || graph === null) {
      const h = await header(GOVERNANCE_GRAPH_ID, "governance", title, evidence);
      const r = await core.submitWith(SYSTEM_PRINCIPAL, h, releaseWrites, null, { exemptRights: true });
      if (r.status !== "applied")
        core.log("catalog sync submission not applied", { submission: r.id, status: r.status });
      return { submitted: todo.length };
    }
    evidence[MIGRATION_EVIDENCE] = {
      family: "tool",
      target: { uri: `catalog:${target.name}/${target.version}.yaml?sha256=${target.sha256}` },
      note: `Governance graph re-stated by the catalog sync to migrate it from ${graph.ontology}@${graph.ontology_version} to ${target.ref}.`,
    };
    // What the releases write replaces what was re-stated for the same element, and a link is written once.
    const written = new Map<string, DeltaItem>();
    for (const it of [...(await restateGovernance()), ...releaseWrites]) {
      const k =
        it.op === "upsert_link"
          ? `l:${it.key ?? defaultLinkKey(it.type, it.source, it.target, GOVERNANCE_GRAPH_ID)}`
          : it.op === "upsert_node"
            ? `n:${it.key}`
            : null;
      if (k) written.set(k, it);
    }
    const h = {
      ...(await header(
        GOVERNANCE_GRAPH_ID,
        "governance",
        `Catalog sync: migrate graph governance from ${graph.ontology_version} to ${target.version}${todo.length > 0 ? `; ${title.slice("Catalog sync: ".length)}` : ""}`,
        evidence,
      )),
      ontology: target.ref,
      replace_scope: "graph" as const,
    };
    const r = await core.submitWith(SYSTEM_PRINCIPAL, h, [...written.values()], null, { exemptRights: true });
    core.log("catalog sync: the governance graph migrates once a steward approves the submission (review_submission)", {
      submission: r.id,
      status: r.status,
      from: graph.ontology_version,
      to: target.version,
    });
    return { submitted: todo.length };
  }

  async function seed(
    file: string,
    principalId: string,
    reviewerId?: string,
  ): Promise<{ submission_id: string | null; anchors: number }> {
    const p = core.principals.get(principalId);
    if (!p) invalid(`seed principal ${principalId} is not in the principals file`);
    if (!hasRole(p, "steward")) throw new KanopaiError("FORBIDDEN", `seed principal ${principalId} is not a steward`);
    const reviewer = reviewerId === undefined ? p : core.principals.get(reviewerId);
    if (!reviewer) invalid(`seed reviewer ${String(reviewerId)} is not in the principals file`);
    if (!hasRole(reviewer, "steward"))
      throw new KanopaiError("FORBIDDEN", `seed reviewer ${reviewer.id} is not a steward`);
    const doc = parse(await readFile(file, "utf8")) as {
      title?: string;
      evidence_catalog?: Record<string, EvidenceSpec>;
      items?: DeltaItem[];
    } | null;
    if (!doc || !Array.isArray(doc.items)) invalid(`seed file ${file} has no items list`);
    const anchors = catalog.get("anchors");
    const idOf = (it: DeltaItem): string | null => {
      if (it.op === "upsert_node") return nodeId(ANCHORS_GRAPH_ID, it.key);
      if (it.op === "upsert_link") {
        try {
          const cls = linkClass(anchors, it.type);
          return linkId(
            ANCHORS_GRAPH_ID,
            cls,
            it.key ?? defaultLinkKey(it.type, it.source, it.target, ANCHORS_GRAPH_ID),
          );
        } catch {
          return null;
        }
      }
      return null;
    };
    const items = doc.items ?? [];
    const ids = items.map(idOf);
    const existing = await lookupElements(
      store,
      ids.filter((x): x is string => x !== null),
    );
    const missing = items.filter((_, i) => {
      const id = ids[i];
      const found = id ? existing.get(id) : undefined;
      return !found || found.props.retired === true;
    });
    if (missing.length === 0) return { submission_id: null, anchors: 0 };
    core.log("seed: anchors are submitted by the seed steward; approval needs another steward (no self-approval, H2)", {
      file,
      principal: principalId,
      items: missing.length,
    });
    const h = await header(
      ANCHORS_GRAPH_ID,
      "anchors",
      doc.title ?? `Operator seed file ${file}`,
      doc.evidence_catalog ?? {},
    );
    const r = await core.submitWith(p, h, missing, null);
    // Approved again when another submission was applied in between and the diff changed (re-instruction, 5.7).
    let current: ToolOutputs["get_submission"] = r;
    for (let attempt = 0; attempt < 3 && current.status === "pending_review" && current.diff_hash; attempt++) {
      try {
        await core.review(reviewer, r.id, "approve", `operator seed file ${file}`, current.diff_hash);
      } catch (e) {
        if (!(e instanceof KanopaiError) || e.code !== "FORBIDDEN") throw e;
        // No self-approval (5.7): the seed principal cannot approve its own submission, another steward does.
        core.log("seed submission awaits the review of another steward", { submission: r.id, principal: principalId });
        return { submission_id: r.id, anchors: missing.filter((it) => it.op === "upsert_node").length };
      }
      await core.waitDone(r.id, null);
      current = await core.get(r.id);
    }
    if (current.status !== "applied")
      core.log("seed submission not applied", { submission: r.id, status: current.status });
    return { submission_id: r.id, anchors: missing.filter((it) => it.op === "upsert_node").length };
  }

  return { propose, recordInstruction, decideProposal, syncCatalog, seed };
}
