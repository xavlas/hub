// The tower's HTTP routes for the fake hub (startFakeMcp({ http: tower.http })), on a small platform "shop" with
// three applications: GET /app/api/hub, /app/api/catalog, /app/api/views (+ DELETE and /export), GET, POST and DELETE
// /app/keys, kept in memory as the hub keeps them, with its refusals. Also the rows view:parts_map, view:part_types
// and view:type_methods give on that platform, for a run_view handler. Change `state` to draw another case.
import type { SubmissionSummary, ViewCell } from "@kanopai/server/contract";
import type { CatalogEntry, HubStatus, KeyView, TowerView } from "../../src/tower/api/types.ts";
import type { HttpAnswer, HttpHandler } from "../fake-mcp.ts";

export const NOW = "2026-12-18T16:00:00.000Z";
export const PLATFORM = "application:shop";

const submission = (id: string, title: string, status: SubmissionSummary["status"], at: string): SubmissionSummary => ({
  id,
  graph_id: "views",
  status,
  title,
  principal: "agent",
  team: "core",
  on_behalf_of: null,
  tool: null,
  created_at: at,
  closed_at: at,
  instructed_at: null,
  applied_at: status === "applied" ? at : null,
  item_count: 1,
  error_count: 0,
  warning_count: 0,
  review: { required: null, reasons: [], mode: null, decided_by: null, decided_at: null, comment: null },
  diff_hash: "h1",
  graph_version_after: null,
  reinstructed_count: 0,
  queue_position: null,
  failure: null,
});

export function hubStatus(): HubStatus {
  return {
    version: "0.28.0",
    neo4j: true,
    queue_length: 0,
    last_backup_at: null,
    code_read_at: "2026-12-18T14:00:00.000Z",
    graphs: [
      {
        id: "landscape/shop",
        ontology: "landscape",
        ontology_version: "1.0.0",
        coverage: "complete",
        covers: null,
        excludes: [],
        declared_by: "operator",
        last_write_at: "2026-12-18T14:00:00.000Z",
        nodes: 3,
        links: 2,
      },
      {
        id: "web_ui/shop",
        ontology: "web_ui",
        ontology_version: "1.4.0",
        coverage: "partial",
        covers: "the order screens",
        excludes: ["the admin screens"],
        declared_by: "operator",
        last_write_at: "2026-12-18T14:00:00.000Z",
        nodes: 40,
        links: 51,
      },
    ],
    parts_read_in_part: [
      { platform: PLATFORM, part: "shop-admin", kind: "front", technologies: ["angular"], reason: "not_loaded" },
    ],
    parts_read_in_part_error: null,
    pending: { total: 2, by_nature: { governance_decision: 1, material_to_provide: 1 }, items: [] },
    recent_submissions: [submission("s1", "Map of the orders", "applied", "2026-12-18T11:15:00.000Z")],
  };
}

export function catalog(): CatalogEntry[] {
  return [
    {
      name: "landscape",
      version: "1.0.0",
      status: "published",
      versions: ["1.0.0"],
      description: "The parts of a platform.",
      audience: ["architect"],
      node_types: [{ name: "part", description: "An application or a library.", natural_key_example: "part:shop-api" }],
      link_types: [
        {
          name: "uses_library",
          class: "structural",
          description: "Uses a library.",
          sources: ["part"],
          targets: ["part"],
        },
      ],
      graphs: [{ id: "landscape/shop", coverage: "complete", last_write_at: "2026-12-18T14:00:00.000Z" }],
      examples: [
        {
          request: "Quelles applications utilisent la bibliothèque commune ?",
          needs: ["landscape"],
          answerable: true,
          missing: [],
        },
      ],
    },
    {
      name: "process",
      version: "1.0.0",
      status: "published",
      versions: ["1.0.0"],
      description: "Business processes.",
      audience: ["business"],
      node_types: [{ name: "task", description: "A task.", natural_key_example: "task:p:t" }],
      link_types: [],
      graphs: [],
      examples: [
        { request: "Quelles étapes suit une commande ?", needs: ["process"], answerable: false, missing: ["process"] },
      ],
    },
  ];
}

const view = (slug: string, name: string, presentation: string, shipped: boolean, at: string): TowerView => ({
  key: `view:${slug}`,
  name,
  description: `${name}.`,
  presentation,
  scope: "platform",
  parameters: shipped ? ["application:string"] : [],
  language: "cypher",
  author: shipped ? "kanopai" : "agent",
  on_behalf_of: shipped ? null : "operator",
  created_at: at,
  updated_at: at,
  shipped,
});

export function views(): { mission: TowerView[]; shipped: TowerView[] } {
  return {
    mission: [view("dependency_floors", "Étages de dépendance", "diagram", false, "2026-12-18T11:15:00.000Z")],
    shipped: [view("parts_map", "Map of the parts of a platform", "diagram", true, "2026-12-01T09:00:00.000Z")],
  };
}

const fileKey = (name: string, rights: KeyView["rights"], referent = false): KeyView => ({
  name,
  source: "file",
  rights,
  referent,
  display_name: null,
  created_at: null,
  created_by: null,
  last_used_at: null,
  revoked_at: null,
});

export function keys(): KeyView[] {
  return [fileKey("operator", "grant", true), fileKey("agent", "read_propose")];
}

const error = (status: number, code: string, message: string): HttpAnswer => ({
  status,
  body: { error: { code, message, hint: `hint for ${code}` } },
});

export interface FakeTower {
  http: HttpHandler;
  state: {
    hub: HubStatus;
    ontologies: CatalogEntry[];
    views: { mission: TowerView[]; shipped: TowerView[] };
    keys: KeyView[];
    /** false: the caller is not the referent (manage false, writes refused). */
    referent: boolean;
    /** true: a hub from before the rule, which lists the keys to everyone and replaces none. */
    oldKeys: boolean;
    /** true: a view deletion waits for another person (202). */
    deletionWaits: boolean;
  };
}

export function fakeTower(): FakeTower {
  const state: FakeTower["state"] = {
    hub: hubStatus(),
    ontologies: catalog(),
    views: views(),
    keys: keys(),
    referent: true,
    oldKeys: false,
    deletionWaits: false,
  };
  const http: HttpHandler = ({ method, path, body }) => {
    if (path === "/app/api/hub" && method === "GET") return { status: 200, body: state.hub };
    if (path === "/app/api/catalog" && method === "GET") return { status: 200, body: { ontologies: state.ontologies } };
    if (path === "/app/api/views" && method === "GET") return { status: 200, body: state.views };
    const v = /^\/app\/api\/views\/([^/]+)(\/export)?$/.exec(path);
    if (v !== null) {
      const slug = decodeURIComponent(v[1] as string);
      const all = [...state.views.mission, ...state.views.shipped];
      const found = all.find((x) => x.key === `view:${slug}`);
      if (found === undefined) return error(404, "NOT_FOUND", `no view ${slug}`);
      if (v[2] !== undefined) {
        return method === "GET"
          ? { status: 200, text: `<!doctype html><title>${found.name}</title>`, type: "text/html" }
          : undefined;
      }
      if (method !== "DELETE") return undefined;
      if (found.shipped) return error(409, "INVALID_STATE", "a shipped view cannot be deleted");
      const s = submission("s-del", `Delete ${found.key}`, state.deletionWaits ? "pending_review" : "applied", NOW);
      if (state.deletionWaits) return { status: 202, body: { deleted: false, submission: s } };
      state.views.mission = state.views.mission.filter((x) => x !== found);
      return { status: 200, body: { deleted: true, submission: s } };
    }
    if (path === "/app/keys") {
      if (method === "GET") {
        if (state.oldKeys) return { status: 200, body: { manage: state.referent, keys: state.keys } };
        if (state.referent) return { status: 200, body: { keys: state.keys } };
        const message = "only the referent (operator) may list the keys";
        const details = { referent: "operator" };
        return { status: 403, body: { error: { code: "FORBIDDEN", message, hint: "Ask the referent.", details } } };
      }
      if (method !== "POST") return undefined;
      if (!state.referent) return error(403, "FORBIDDEN", "only the referent creates keys");
      const b = (body ?? {}) as { name?: unknown; rights?: unknown };
      if (typeof b.name !== "string" || !/^[a-z][a-z0-9_-]*$/.test(b.name) || b.name.length > 40)
        return error(400, "INVALID_ARGUMENT", "bad name");
      if (b.rights !== "read" && b.rights !== "read_propose") return error(400, "INVALID_ARGUMENT", "bad rights");
      if (b.name === "kanopai" || state.keys.some((k) => k.name === b.name))
        return error(409, "CONFLICT", `the name ${b.name} is taken`);
      const key: KeyView = {
        ...fileKey(b.name, b.rights),
        source: "hub",
        created_at: NOW,
        created_by: "operator",
      };
      state.keys.push(key);
      return { status: 201, body: { key, value: `kp_${"x".repeat(43)}` } };
    }
    const again = /^\/app\/keys\/([^/]+)\/replace$/.exec(path);
    if (again !== null && method === "POST") {
      const i = state.keys.findIndex((x) => x.name === again[1]);
      const key = { ...(state.keys[i] as KeyView), replaced_at: NOW, replaced_by: "operator" };
      state.keys[i] = key;
      return { status: 200, body: { key, value: `kp_${"y".repeat(43)}` } };
    }
    const k = /^\/app\/keys\/([^/]+)$/.exec(path);
    if (k !== null && method === "DELETE") {
      if (!state.referent) return error(403, "FORBIDDEN", "only the referent revokes keys");
      const name = decodeURIComponent(k[1] as string);
      const i = state.keys.findIndex((x) => x.name === name);
      if (i < 0) return error(404, "NOT_FOUND", `no key ${name}`);
      const key = state.keys[i] as KeyView;
      if (key.source === "file") return error(409, "INVALID_STATE", "a key of the principals file");
      const revoked = { ...key, revoked_at: key.revoked_at ?? NOW };
      state.keys[i] = revoked;
      return { status: 200, body: { key: revoked } };
    }
    return undefined;
  };
  return { http, state };
}

/** view:parts_map on the platform: three parts, a hypothesis call, a route, a library. */
export const PARTS_MAP: { columns: string[]; rows: ViewCell[][] } = {
  columns: ["source", "target", "label", "count", "kind", "link", "level"],
  rows: [
    ["shop-web", null, "shop-web", 2, "front", null, null],
    ["shop-api", null, "shop-api", 3, "service", null, null],
    ["shop-common", null, "shop-common", 1, "library", null, null],
    ["shop-web", "shop-api", "calls_ajax (hypothesis)", 4, "depends_on", "calls_ajax", "hypothesis"],
    ["shop-api", "shop-common", "uses_library", 1, "depends_on", "uses_library", "asserted"],
  ],
};

/** A shipped view of the hub by its slug (the showcase views, parts_map…). */
export function shippedView(slug: string): TowerView {
  return view(slug, slug, "table", true, "2026-12-01T09:00:00.000Z");
}

/** The delivered views the four showcase cards read. */
export const SHOWCASE_SLUGS = [
  "parts_map",
  "part_components",
  "sequence_entries",
  "remote_sequence",
  "code_sequence",
  "process_flow",
  "process_bpmn",
  "task_code_paths",
  "tables_reached",
  "table_reach",
  "table_use",
  "screen_reach",
] as const;

/** A graph of the hub status, of one ontology. */
export function hubGraph(id: string, ontology: string): HubStatus["graphs"][number] {
  return {
    id,
    ontology,
    ontology_version: "1.0.0",
    coverage: "partial",
    covers: null,
    excludes: [],
    declared_by: "operator",
    last_write_at: "2026-12-18T14:00:00.000Z",
    nodes: 10,
    links: 10,
  };
}

/** An element reference as run_view gives a node cell. */
export function nodeRef(type: string, naturalKey: string, label: string, graph = "process/shop"): ViewCell {
  return {
    id: `${graph}|${naturalKey}`,
    kind: "node",
    graph_id: graph,
    type,
    natural_key: naturalKey,
    label,
    status: null,
    source_id: null,
    target_id: null,
  };
}

// The process of the OFBiz rehearsal hub (W/data/process-ofbiz.json): two lanes, three events, eight tasks, three
// gateways, fifteen flows, as view:process_flow returns it.
const P = "create-a-sales-order";
const PROCESS_ELEMENTS: [string, string, string, string | null, string | null, number, string][] = [
  // key, kind, label, sub, lane, methods, level
  ["manager", "lane", "Order manager user", "actor", null, 0, "hypothesis"],
  ["ordermgr", "lane", "Order manager application", "system", null, 0, "hypothesis"],
  [
    "opens",
    "event",
    "The manager has filled the cart and reaches the order confirmation",
    "start",
    "manager",
    0,
    "hypothesis",
  ],
  ["created", "event", "Order created", "end", "ordermgr", 0, "hypothesis"],
  ["rejected", "event", "Order rejected", "end", "ordermgr", 0, "hypothesis"],
  ["approve", "task", "Approve the order automatically", "service", "ordermgr", 1, "asserted"],
  ["check", "task", "Check the order against the denylist", "service", "ordermgr", 2, "asserted"],
  ["clear", "task", "Clear the cart and send the confirmation", "service", "ordermgr", 0, "hypothesis"],
  ["clear-po", "task", "Clear the cart of a purchase order", "service", "ordermgr", 0, "hypothesis"],
  ["create", "task", "Create the order", "service", "ordermgr", 2, "asserted"],
  ["pay", "task", "Process the payment", "service", "ordermgr", 2, "asserted"],
  ["reject", "task", "Reject the order and disable the customer login", "service", "ordermgr", 3, "asserted"],
  ["review", "task", "Review the order confirmation screen", "user", "manager", 0, "hypothesis"],
  ["approval", "gateway", "May the order be approved automatically?", "exclusive", "ordermgr", 1, "asserted"],
  ["denylist", "gateway", "Is the order on the denylist?", "exclusive", "ordermgr", 2, "asserted"],
  ["type", "gateway", "Which type of order was created?", "exclusive", "ordermgr", 1, "asserted"],
];
const PROCESS_FLOWS: [string, string, string | null][] = [
  ["opens", "review", null],
  ["review", "create", null],
  ["create", "type", null],
  ["type", "check", "sales order or work order"],
  ["check", "denylist", null],
  ["denylist", "reject", "a denylist entry matches"],
  ["denylist", "pay", "no entry matches"],
  ["pay", "approval", null],
  ["approval", "approve", "an approval condition of the payment processing holds"],
  ["approval", "clear", "none holds: the order stays created for a manager"],
  ["approve", "clear", null],
  ["type", "clear-po", "purchase order"],
  ["reject", "rejected", null],
  ["clear", "created", null],
  ["clear-po", "created", null],
];
const pkey = (kind: string, k: string) => `${kind}:${P}/${k}`;
const kindOf = new Map(PROCESS_ELEMENTS.map((e) => [e[0], e[1]]));
const DECIDED_BY: Record<string, string> = {
  approval:
    "technical/shop::method:applications/order/src/main/java/org/apache/ofbiz/order/shoppingcart/CheckOutHelper.java#org.apache.ofbiz.order.shoppingcart::CheckOutHelper::processPayment~3",
};

/** view:process_flow on that process. */
export const PROCESS_FLOW: { columns: string[]; rows: ViewCell[][] } = {
  columns: [
    "process",
    "element",
    "kind",
    "sub",
    "lane",
    "lane_order",
    "methods",
    "others",
    "flows",
    "realized_by",
    "level",
  ],
  rows: PROCESS_ELEMENTS.map(([k, kind, label, sub, lane, methods, level], i) => [
    nodeRef("process", `process:${P}`, "Create a sales order in the order manager"),
    nodeRef(kind, pkey(kind, k), label),
    kind,
    sub,
    lane === null ? null : pkey("lane", lane),
    kind === "lane" ? i + 1 : null,
    methods,
    0,
    PROCESS_FLOWS.filter((f) => f[0] === k).map(([, to, condition]) => ({
      target: pkey(kindOf.get(to) ?? "task", to),
      condition,
      level: "hypothesis",
    })),
    DECIDED_BY[k] ?? null,
    level,
  ]),
};
