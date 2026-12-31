// Hub against the fake hub: the graphs, the activity, what waits (grant, and the hub's refusal shown as it says it; a
// reading to sort; questions to ask), the keys (referent only: create and replace with the value shown once, revoke);
// plus the rules of hub/model.ts and hub/readings.ts without a DOM. Every key here is invented.
import type { PendingDecision } from "@kanopai/server/contract";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HubGraph, KeyView } from "../../../src/tower/api/types.ts";
import { codeReadAt } from "../../../src/tower/context.tsx";
import { exclusionsOf } from "../../../src/tower/hub/exclusions.ts";
import {
  activityRows,
  grantable,
  healthLine,
  keyRows,
  leftOut,
  ownRights,
  pendingRows,
  questionFields,
  sortRequest,
  validKeyName,
  waiting,
  waitLine,
} from "../../../src/tower/hub/model.ts";
import { graphRows, kindsOf, readingOf, sourceOf, unknownNodes, writtenAt } from "../../../src/tower/hub/readings.ts";
import { type FakeMcp, FakeToolError, type Handler, startFakeMcp } from "../../fake-mcp.ts";
import { connectTo, renderApp } from "../../render.tsx";
import { type FakeTower, fakeTower, hubGraph, hubStatus, keys, NOW } from "../fake-tower.ts";

/** A key created on screen. */
const hubKey = (name: string, over: Partial<KeyView> = {}): KeyView => ({
  name,
  source: "hub",
  rights: "read",
  referent: false,
  display_name: null,
  created_at: NOW,
  created_by: "operator",
  last_used_at: null,
  revoked_at: null,
  ...over,
});

const item = (over: Partial<PendingDecision>): PendingDecision => ({
  id: "x",
  nature: "governance_decision",
  audience: ["governance"],
  score: { total: 0, direct_dependants: 0, chain_dependants: 0, path_bonus: 0, truncated: false, explanation: "" },
  element: null,
  concerns: null,
  lot: null,
  submission: null,
  proposal: null,
  reason: "a reason",
  suggested_action: "",
  ...over,
});

const REVIEW = item({
  id: "sub-1",
  submission: {
    id: "sub-1",
    graph_id: "web_ui/shop",
    title: "Relire web_ui sous la version 1.4.0",
    author: "agent",
    on_behalf_of: null,
    review_reasons: [],
    created_at: "2026-12-18T14:00:00.000Z",
    item_count: 3,
  },
});
const MATERIAL = item({
  id: "lot:data_access/shop:material_to_provide:ddl",
  nature: "material_to_provide",
  reason: "Le schéma des tables manque",
  element: {
    id: "e1",
    kind: "node",
    graph_id: "data_access/shop",
    type: "table",
    natural_key: "t",
    label: "t",
    status: "gap",
  } as PendingDecision["element"],
});

const lot = (id: string, status: "gap" | "hypothesis", n: number) =>
  item({
    id,
    nature: "agent_work",
    lot: {
      graph_id: "web_ui/shop",
      kind: "both",
      type: null,
      status,
      gap_reason: null,
      state: null,
      count: n,
      samples: [],
      unfold: { operation: "find_elements", arguments: {}, cursor: null },
    },
  });
const GAPS = lot("lot-1", "gap", 12);
const DEDUCED = lot("lot-2", "hypothesis", 30);
const QUESTION_TEXT =
  "Ce qui manque : le script des tables d'archive\nQui l'utilise : deux écrans\net un traitement\nÀ qui le demander : l'équipe de la base";
const QUESTION = item({
  id: "q1",
  nature: "question_to_ask",
  element: {
    id: "q1",
    kind: "node",
    graph_id: "workshop/shop",
    type: "question",
    natural_key: "q",
    label: QUESTION_TEXT,
    status: "asserted",
  } as PendingDecision["element"],
});

describe("hub model", () => {
  it("grants only a submission under review and a proposal awaiting a decision", () => {
    expect(grantable(REVIEW)).toEqual({ kind: "submission", id: "sub-1" });
    expect(grantable(MATERIAL)).toBeNull();
    const proposal = { state: "s", title: "t", proposed_name: "n" };
    expect(grantable(item({ id: "p1", proposal: { ...proposal, awaiting: "decision" } }))).toEqual({
      kind: "proposal",
      id: "p1",
    });
    expect(grantable(item({ id: "p2", proposal: { ...proposal, awaiting: "instruction" } }))).toBeNull();
  });

  it("words the pending rows and the health line", () => {
    const s = hubStatus();
    s.pending.items = [REVIEW, MATERIAL];
    expect(pendingRows(s, new Date(NOW))[0]).toEqual({
      id: "sub-1",
      nature: "décision",
      what: "Relire web_ui sous la version 1.4.0",
      graph: "web_ui/shop",
      since: "il y a 2 h",
      grant: { kind: "submission", id: "sub-1" },
    });
    expect(healthLine(s)).toBe("hub v0.28.0 · neo4j ok");
    expect(healthLine({ ...s, version: "v0.27-23-g9ad4696" })).toBe("hub v0.27-23-g9ad4696 · neo4j ok");
  });

  it("puts first what is granted, then the questions, then the reading to sort", () => {
    const s = hubStatus();
    const title = (items: PendingDecision[]) => {
      s.pending = { total: items.length, by_nature: {}, items };
      return waitLine(waiting(s));
    };
    expect(title([])).toBe("rien en attente");
    expect(title([GAPS, DEDUCED])).toBe("2 lots à trier");
    expect(title([GAPS])).toBe("1 lot à trier");
    expect(title([GAPS, QUESTION])).toBe("1 question à poser");
    expect(title([GAPS, QUESTION, REVIEW])).toBe("1 accord à donner");
    s.pending = { total: 9, by_nature: {}, items: [GAPS, DEDUCED, MATERIAL] };
    expect(waiting(s)).toMatchObject({
      toSort: { gaps: 12, deduced: 30, graphs: [{ id: "web_ui/shop", name: "Écrans", gaps: 12, deduced: 30 }] },
      others: [{ id: MATERIAL.id }],
      hidden: 6,
    });
  });

  it("reads the labelled lines of a question, and gives none for a text without labels", () => {
    expect(questionFields(QUESTION_TEXT)).toEqual([
      { label: "Ce qui manque", value: "le script des tables d'archive" },
      { label: "Qui l'utilise", value: "deux écrans et un traitement" },
      { label: "À qui le demander", value: "l'équipe de la base" },
    ]);
    expect(questionFields("Qui valide une commande ?")).toEqual([]);
    // the request asks for the very labels the screen reads
    expect(questionFields(sortRequest("Shop"))).toHaveLength(5);
  });

  it("groups the same write of a day", () => {
    const s = hubStatus();
    s.graphs = [hubGraph("views", "view")];
    const sub = s.recent_submissions[0] as (typeof s.recent_submissions)[number];
    const at = (id: string, applied_at: string) => ({ ...sub, id, applied_at });
    const rows = activityRows(
      [at("a", "2026-12-18T11:15:00.000Z"), at("b", "2026-12-18T12:15:00.000Z"), at("c", "2026-12-17T12:15:00.000Z")],
      s,
      new Date(NOW),
    );
    expect(rows.map((r) => r.what)).toEqual(["Vues mises à jour, 2 fois", "Vues mises à jour"]);
  });

  it("orders the keys and offers changes on created ones only", () => {
    const revoked = hubKey("ancien", { revoked_at: NOW });
    const rows = keyRows([...keys(), hubKey("lecteur", { replaced_at: NOW }), revoked], new Date(NOW));
    expect(rows.people).toMatchObject([
      {
        name: "operator",
        rights: "lit, écrit et accorde, gère les clés",
        created: "à l'installation",
        editable: false,
      },
    ]);
    expect(rows.created).toMatchObject([
      { name: "lecteur", created: "le 18 déc., par operator ; remplacée le 18 déc.", editable: true },
    ]);
    expect(rows.tools).toMatchObject([{ name: "agent", rights: "lit et propose des écritures", editable: false }]);
    expect(rows.revoked).toMatchObject([{ name: "ancien", last: "révoquée le 18 déc.", editable: false }]);
  });

  it("words the rights of the caller's own key as the hub ranks them", () => {
    const p = { id: "x", team: "t", roles: [], evidence_families: [], acts_for: [] };
    const none = { graphs: [], anchors: [] };
    expect(ownRights({ ...p, kind: "tool", write: none })).toBe("lit les graphes");
    expect(ownRights({ ...p, kind: "tool", write: { graphs: ["*"], anchors: [] } })).toBe(
      "lit et propose des écritures",
    );
    expect(ownRights({ ...p, kind: "person", write: none })).toBe("lit, écrit et accorde");
  });

  it("checks a key name as the hub does", () => {
    expect(validKeyName("ci-reader_2")).toBe(true);
    expect(validKeyName("2ci")).toBe(false);
    expect(validKeyName("Ci")).toBe(false);
    expect(validKeyName("a".repeat(41))).toBe(false);
  });
});

describe("what a graph says it read", () => {
  // the sentences of producers/*/src/delta.ts and mapping.ts, with invented numbers
  const of = (ontology: string, covers: string | null, excludes: string[] = []) =>
    readingOf({ ontology, covers, excludes });
  const plain = (r: { read: string; aside: string }) => [r.read, r.aside].map((x) => x.replace(/\s/g, " "));

  it("takes the numbers its reader wrote", () => {
    const code = "Every file of repository:shop that CodeGraph 1.6.2 discovers (1200 files)";
    expect(plain(of("technical", `${code}, except the 200 files under old, lib`))).toEqual([
      "1 000 fichiers sur 1 200",
      "200 exclus",
    ]);
    expect(plain(of("technical", code))).toEqual(["1 200 fichiers sur 1 200", ""]);
    expect(
      plain(
        of(
          "database",
          "Every file under db of repository:shop (12 files, 11 read as SQL*Plus scripts), schema owner S",
        ),
      ),
    ).toEqual(["11 fichiers sur 12 retenus par le lecteur", "1 autre, sans script reconnu"]);
    const kept =
      "The files under db of repository:shop that SCHEMA_PATTERN keeps (12 files, 12 read as SQL*Plus scripts)";
    expect(plain(of("database", kept))).toEqual(["12 fichiers sur 12 retenus par réglage", ""]);
    expect(
      plain(
        of("data_access", "x; the 9 C++ access classes (7 name their table) and the methods that call them; y", [
          "Pro*C files (3 .pc files left out, PROC_BRIDGE=0)",
          "C++ accesses whose object or table is not read: method_without_access 40, receiver_type_unknown 4, search_table_not_read 2, access_class_without_table 3, cpp_function_without_technical_node 5",
        ]),
      ),
    ).toEqual([
      "table connue pour 7 classes d'accès sur 9",
      "9 accès possibles, table non lue, 3 fichiers Pro*C non lus",
    ]);
    expect(
      plain(of("web_ui", "x (5 dialogs and 1 menus of 2 resource files, 9 message handlers of 3 message maps)")),
    ).toEqual(["5 fenêtres et 1 menu, total non communiqué", ""]);
  });

  it("says in French what its reader does not read, and keeps a sentence it does not know", () => {
    const said = (o: string, x: string[]) => exclusionsOf(o, x).map((e) => e.text.replace(/\s/g, " "));
    expect(said("technical", [".git", ".codegraph", "old", "lib"])).toEqual(["les dossiers old, lib"]);
    expect(said("technical", [".git", ".codegraph"])).toEqual([]);
    expect(said("database", ["files outside db/main (client variants are separate graphs)"])).toEqual([
      "les fichiers hors de db/main ; les variantes par client ont leur propre graphe",
    ]);
    expect(
      said("data_access", [
        "C++ accesses whose object or table is not read: method_without_access 1200, search_table_not_read 2",
      ]),
    ).toEqual([
      "appels à une classe d'accès sans lecture ni écriture reconnue : 1 200",
      "recherches dont la table n'est pas lisible : 2",
    ]);
    expect(exclusionsOf("web_ui", ["the admin screens"])).toEqual([{ text: "the admin screens", french: false }]);
  });

  it("says which nodes the reader did not recognise, without alarm when a graph is made of links", () => {
    const base = { links: 5, by_status: {}, by_class: {}, by_gap_reason: {} };
    expect(unknownNodes({ ...base, nodes: 9, by_type: { file: 6, unresolved_reference: 3, calls: 5 } })?.words).toBe(
      "dont 3 cités, non\u00a0reconnus",
    );
    const all = unknownNodes({ ...base, nodes: 4, by_type: { unresolved_object: 3, unindexed_file: 1, reads: 5 } });
    expect(all?.words).toBe("tous cités, non\u00a0reconnus");
    expect(all?.meaning).toContain("relie deux autres graphes");
    expect(unknownNodes({ ...base, nodes: 6, by_type: { file: 6 } })).toBeNull();
  });

  it("tells apart the points nobody is asked to sort, external references aside", () => {
    const s = hubStatus();
    s.pending = { total: 2, by_nature: {}, items: [GAPS, DEDUCED] };
    const counts = {
      nodes: 1,
      links: 1,
      by_type: {},
      by_class: {},
      by_status: { gap: 100, hypothesis: 34 },
      by_gap_reason: { external_dependency: 60, unresolved_target: 40 },
      unresolvable: { total: 5, by_status: { gap: 5 }, by_gap_reason: { external_dependency: 2 } },
    };
    const graphs = [{ id: "web_ui/shop", name: "Écrans" }];
    const views = new Map([["web_ui/shop", { counts }]]);
    // 100 gaps, less 5 settled, 12 to sort and 58 external; 34 deduced, less 30 to sort
    expect(leftOut(s, graphs, views)).toEqual([
      { id: "web_ui/shop", name: "Écrans", gaps: 25, deduced: 4, external: 58 },
    ]);
    s.pending.total = 3;
    expect(leftOut(s, graphs, views)).toEqual([]);
  });

  it("dates the code by its own graph, on an older hub too", () => {
    const s = hubStatus();
    const [, screens] = s.graphs as [HubGraph, HubGraph];
    expect(codeReadAt(s)).toBe("2026-12-18T14:00:00.000Z");
    const code = (at: string) => ({ ...screens, id: "technical/shop", ontology: "technical", last_write_at: at });
    expect(codeReadAt({ ...s, graphs: [screens, code("2026-12-18T10:00:00.000Z")] })).toBe("2026-12-18T10:00:00.000Z");
    // a verdict written after the reading does not move it
    expect(codeReadAt({ ...s, graphs: [code("2026-12-18T15:00:00.000Z")] })).toBe("2026-12-18T14:00:00.000Z");
  });

  it("never guesses", () => {
    for (const o of ["technical", "database", "data_access", "web_ui", "batch", "process"])
      expect(of(o, "everything")).toMatchObject({ read: "non communiqué", aside: "" });
    // a setting that leaves files out records no number: it is said, except where no file is chosen
    expect(of("web_ui", "everything").uncounted).toBe("un réglage peut écarter des fichiers, non comptés ici");
    const db = "Every file under db (12 files, 11 read as SQL*Plus scripts)";
    expect(of("database", db).uncounted).toBe("un réglage peut écarter d'autres fichiers, non comptés ici");
    expect(of("chain", "everything").uncounted).toBeUndefined();
    expect(of("technical", null).read).toBe("non communiqué");
    expect(sourceOf(null)).toBe("non communiqué");
    expect(sourceOf({ name: "kanopai-ddl", version: "0.1.0" })).toBe("Lecteur KanopAI 0.1.0");
  });

  it("names the filled graphs, puts the internal ones apart and leaves out another platform's", () => {
    const [landscape, screens] = hubStatus().graphs as [HubGraph, HubGraph];
    const other = { ...screens, id: "web_ui/other" };
    const { filled, internal } = graphRows([landscape, screens, other], ["other"], new Date(NOW));
    expect(filled.map((g) => g.name)).toEqual(["Écrans"]);
    expect(internal.map((g) => g.name)).toEqual(["Paysage"]);
    expect(graphRows([screens, other]).filled.map((g) => g.name)).toEqual(["Écrans · other", "Écrans · shop"]);
  });

  it("dates a write and splits the kinds", () => {
    const now = new Date(2026, 11, 18, 17, 0);
    expect(writtenAt(new Date(2026, 11, 18, 14, 27).toISOString(), now)).toBe("aujourd'hui, 14 h 27");
    expect(writtenAt(new Date(2026, 11, 17, 23, 5).toISOString(), now)).toBe("hier, 23 h 05");
    const counts = { nodes: 3, links: 5, by_status: {}, by_class: {}, by_gap_reason: {} };
    expect(kindsOf({ ...counts, by_type: { a: 1, calls: 5, b: 2, c: 0 } }, new Set(["calls"]))).toEqual({
      nodes: [
        ["b", 2],
        ["a", 1],
      ],
      links: [["calls", 5]],
    });
  });
});

let hub: FakeMcp | undefined;
let tower: FakeTower;
afterEach(async () => {
  vi.useRealTimers();
  await hub?.close();
  hub = undefined;
});

const start = async (tools: Record<string, Handler> = {}) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
  tower = fakeTower();
  tower.state.hub.pending.items = [REVIEW, MATERIAL];
  hub = await startFakeMcp({
    http: tower.http,
    tools: {
      get_submission: () => ({ diff_hash: "h1" }),
      review_submission: (a) => ({ id: a.submission_id, status: "applied" }),
      ...tools,
    },
  });
  connectTo(hub);
};
const calls = (tool: string) => hub?.calls.filter((c) => c.tool === tool) ?? [];
const region = (name: string) => screen.findByRole("region", { name });

const READER = {
  principal: {
    id: "lecteur",
    kind: "tool",
    team: "platform",
    display_name: "Read-only agent",
    roles: [],
    evidence_families: [],
    write: { graphs: [], anchors: [] },
    acts_for: [],
  },
};

describe("the Hub screen", () => {
  it("shows the graphs, the internal ones folded, the activity and what waits", async () => {
    await start();
    const [inPart] = tower.state.hub.parts_read_in_part ?? [];
    if (inPart !== undefined) inPart.platform = "application:toyapp";
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/hub");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(/1 graphe rempli, 1 accord à donner/);
    const graphs = within(await region("Graphes"));
    const row = graphs.getByRole("button", { name: /Écrans/ });
    expect(row).toHaveTextContent("non communiqué");
    await user.click(row);
    expect(await graphs.findByText("the admin screens")).toBeInTheDocument();
    expect(graphs.getByText(/shop-admin/)).toBeInTheDocument();
    await user.click(graphs.getByRole("button", { name: /1 graphe interne/ }));
    expect(graphs.getByText("Paysage")).toBeInTheDocument();
    const waits = within(await region("En attente"));
    expect(waits.getAllByRole("button", { name: /^Accorder/ })).toHaveLength(1);
    await user.click(waits.getByRole("button", { name: /1 autre point suivi/ }));
    expect(waits.getByText(/Le schéma des tables manque/)).toBeInTheDocument();
    expect(await region("Activité du jour")).toBeInTheDocument();
  });

  it("gives the request for the agent before the sorting, then the questions, one open at a time", async () => {
    const text = QUESTION_TEXT;
    await start({ get_element: () => ({ id: "q1", label: text, attributes: { text } }) });
    tower.state.hub.pending.items = [GAPS, DEDUCED];
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const page = renderApp("/hub");
    const before = within(await region("En attente"));
    expect(before.getByText("2 lots à trier")).toBeInTheDocument();
    await user.click(before.getByRole("button", { name: "Copier la demande" }));
    expect(await navigator.clipboard.readText()).toContain("Ce que ça empêche : …");
    page.unmount();

    tower.state.hub.pending.items = [GAPS, QUESTION, { ...QUESTION, id: "q2" }];
    renderApp("/hub");
    const after = within(await region("En attente"));
    expect(after.getByText("2 questions à poser")).toBeInTheDocument();
    expect(await after.findByText("l'équipe de la base")).toBeInTheDocument();
    await user.click(after.getByRole("button", { name: "Copier la question" }));
    expect(await navigator.clipboard.readText()).toBe(text);
    const [first, second] = after.getAllByRole("button", { name: /archive/ }) as [HTMLElement, HTMLElement];
    await user.click(second);
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(after.getByText("1 lot à trier :")).toBeInTheDocument();
  });

  it("gives no request to a key that writes nothing, and keeps the numbers", async () => {
    await start({ whoami: () => READER });
    tower.state.hub.pending = { total: 2, by_nature: {}, items: [GAPS, DEDUCED] };
    renderApp("/hub");
    const waiting = within(await region("En attente"));
    expect(await waiting.findByText(/Tri à faire par une personne qui peut écrire dans le hub\./)).toBeInTheDocument();
    expect(waiting.queryByRole("button", { name: "Copier la demande" })).toBeNull();
    expect(waiting.queryByText(/votre agent/i)).toBeNull();
    expect(waiting.getByText(/12 points non résolus/)).toBeInTheDocument();
    // the same words and the same number as in the status line
    expect(waiting.getByText("2 lots à trier")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /^État du hub/ })).toHaveAccessibleName(/2 lots à trier/);
  });

  it("offers no decision to a key that only reads", async () => {
    await start({ whoami: () => READER });
    renderApp("/hub");
    const waiting = within(await region("En attente"));
    expect(await waiting.findByText("Votre clé ne peut pas en décider.")).toBeInTheDocument();
    expect(waiting.queryByRole("button", { name: /^(Accorder|Refuser)/ })).toBeNull();
  });

  it("grants a submission on the diff the hub holds, then reads the hub again", async () => {
    await start();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/hub");
    const waiting = within(await region("En attente"));
    tower.state.hub.pending.items = [MATERIAL];
    tower.state.hub.pending.total = 1;
    // the first click asks, and can be taken back; only the second one writes
    await user.click(await waiting.findByRole("button", { name: /^Accorder/ }));
    await user.click(waiting.getByRole("button", { name: "Annuler" }));
    expect(calls("review_submission")).toHaveLength(0);
    await user.click(waiting.getByRole("button", { name: /^Accorder/ }));
    await user.click(waiting.getByRole("button", { name: /^Confirmer l'accord/ }));
    await waitFor(() => expect(calls("review_submission")).toHaveLength(1));
    expect(calls("review_submission")[0]?.args).toMatchObject({
      submission_id: "sub-1",
      decision: "approve",
      diff_hash: "h1",
      comment: "Accordé depuis la tour",
    });
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("1 point pour votre agent"),
    );
  });

  it("shows the hub's refusal when the key wrote what it would grant", async () => {
    await start({
      review_submission: () => {
        throw new FakeToolError(
          "FORBIDDEN",
          "agent authored this submission: a person other than its author reviews it",
        );
      },
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/hub");
    const waiting = within(await region("En attente"));
    await user.click(await waiting.findByRole("button", { name: /^Accorder/ }));
    await user.click(waiting.getByRole("button", { name: /^Confirmer l'accord/ }));
    const alert = await waiting.findByRole("alert");
    expect(alert).toHaveTextContent("Cette clé n'y a pas droit.");
    expect(alert).toHaveTextContent("a person other than its author reviews it");
    expect(waiting.getByRole("button", { name: /^Accorder/ })).toBeEnabled();
  });

  it("says so when the hub holds nothing", async () => {
    await start();
    tower.state.hub.graphs = [];
    tower.state.hub.pending = { total: 0, by_nature: {}, items: [] };
    tower.state.hub.recent_submissions = [];
    renderApp("/hub");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("rien en attente");
    expect(await screen.findByText("Rien n'attend de décision.")).toBeInTheDocument();
    expect(screen.getByText(/Aucun graphe rempli/)).toBeInTheDocument();
  });

  const openKeys = async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/hub");
    await user.click(await screen.findByRole("button", { name: /Accès et technique/ }));
    return user;
  };

  it("creates a key and shows its value once", async () => {
    await start();
    const user = await openKeys();
    const panel = within(await region("Clés"));
    await user.click(await panel.findByRole("button", { name: "Créer une clé" }));
    await user.type(panel.getByRole("textbox", { name: "Nom de la clé" }), "ci-reader");
    await user.click(panel.getByRole("button", { name: "lit et propose" }));
    await user.click(panel.getByRole("button", { name: "Créer" }));
    expect(await panel.findByLabelText("Valeur de la clé")).toHaveValue(`kp_${"x".repeat(43)}`);
    expect(panel.getByText(/ne sera plus jamais/)).toBeInTheDocument();
    expect(tower.state.keys.at(-1)).toMatchObject({ name: "ci-reader", rights: "read_propose" });
    expect(await panel.findByRole("button", { name: "Révoquer ci-reader" })).toBeInTheDocument();
    await user.click(panel.getByRole("button", { name: "Fermer" }));
    expect(panel.queryByLabelText("Valeur de la clé")).toBeNull();
  });

  it("replaces or revokes a created key after a confirmation, and no key of the file", async () => {
    await start();
    tower.state.keys.push(hubKey("lecteur"));
    const user = await openKeys();
    const panel = within(await region("Clés"));
    expect(await panel.findAllByRole("button", { name: /^(Remplacer|Révoquer)/ })).toHaveLength(2);
    await user.click(panel.getByRole("button", { name: "Remplacer lecteur" }));
    expect(tower.state.keys.at(-1)?.replaced_at).toBeUndefined();
    await user.click(panel.getByRole("button", { name: "Confirmer le remplacement de lecteur" }));
    expect(await panel.findByLabelText("Valeur de la clé")).toHaveValue(`kp_${"y".repeat(43)}`);
    await user.click(await panel.findByRole("button", { name: "Révoquer lecteur" }));
    await user.click(panel.getByRole("button", { name: "Confirmer la révocation de lecteur" }));
    await user.click(await panel.findByRole("button", { name: /1 clé révoquée/ }));
    expect(tower.state.keys.at(-1)?.revoked_at).toBe(NOW);
  });

  it("tells any other key who manages the keys and its own rights, and lists none", async () => {
    await start();
    tower.state.referent = false;
    tower.state.keys.push(hubKey("lecteur"));
    await openKeys();
    expect(await screen.findByText(/gérées par operator/)).toBeInTheDocument();
    expect(await screen.findByText("Operator Toy")).toBeInTheDocument();
    expect(screen.queryByText("lecteur")).toBeNull();
    expect(screen.queryByRole("button", { name: "Créer une clé" })).toBeNull();
  });

  it("promises nothing an older hub does not do", async () => {
    await start();
    tower.state.oldKeys = true;
    tower.state.keys.push(hubKey("lecteur"));
    await openKeys();
    expect(await screen.findByRole("button", { name: "Révoquer lecteur" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Remplacer/ })).toBeNull();
    expect(screen.getByText(/prochaine mise à jour du hub/)).toBeInTheDocument();
  });

  it("does not say the list is reserved on an older hub, and does not draw it", async () => {
    await start();
    tower.state.oldKeys = true;
    tower.state.referent = false;
    tower.state.keys.push(hubKey("lecteur"));
    await openKeys();
    expect(await screen.findByText("Les clés de ce hub sont gérées par operator.")).toBeInTheDocument();
    expect(screen.queryByText("lecteur")).toBeNull();
  });
});
