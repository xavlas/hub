// What the writer of a journey reads in the hub before building (search before create): the version of the two
// graphs, the rules each cited method already implements (with the line their code_implements evidence cites), and
// the last writer of every element the deltas would restate. Read calls only.
import type { ElementView, Ref } from "@kanopai/server/contract";
import { LIMITS, RELATION_CLASSES, type RelationClass } from "@kanopai/server/contract";
import { type McpCallClient, ToolCallError } from "./client.ts";
import {
  type ExistingRule,
  type HubFacts,
  type Journey,
  linkId,
  methodScope,
  parseCitation,
  resolveRules,
  ruleKey,
} from "./journey.ts";

// The hub refuses a page above its maximum: a larger value fails the whole read as soon as the graph exists.
const PAGE = LIMITS.pageMax;

async function orNull<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ToolCallError && e.code === "NOT_FOUND") return null;
    throw e;
  }
}

const at = (graph: string, key: string) => `${graph}::${key}`;
const endpoint = (e: ElementView, side: "source" | "target") => {
  const x = e[side];
  return x ? at(x.graph_id, x.natural_key) : "";
};

async function allPages(
  client: McpCallClient,
  args: { graph_id: string; kind?: "node" | "link"; natural_key_prefix?: string; class?: RelationClass },
): Promise<ElementView[]> {
  const out: ElementView[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.call("find_elements", { ...args, limit: PAGE, ...(cursor ? { cursor } : {}) });
    out.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return out;
}

async function citedLine(client: McpCallClient, link: ElementView): Promise<{ path: string; line: number } | null> {
  const ev = await orNull(client.call("get_evidence", { ref: { id: link.id }, limit: 50 }));
  for (const e of ev?.supports ?? []) {
    const c = parseCitation(e.citation);
    if (c) return c;
  }
  return null;
}

// The element records the authenticated principal (the agent, a producer), never the tool name a run declares: that
// name is on the submission. Without it the writer took its own earlier runs for another writer's and restated nothing.
function lastWriter(client: McpCallClient): (e: ElementView) => Promise<string | null> {
  const toolOf = new Map<string, string>();
  return async (e) => {
    if (e.origin.tool === null) return null;
    const sid = e.origin.submission_id;
    let name = toolOf.get(sid);
    if (name === undefined) {
      const s = await orNull(client.call("get_submission", { submission_id: sid }));
      name = s?.tool?.name ?? e.origin.tool;
      toolOf.set(sid, name);
    }
    return name;
  };
}

export async function readHubFacts(client: McpCallClient, j: Journey): Promise<HubFacts> {
  const writerOf = lastWriter(client);
  const F = j.functional_graph;
  const P = j.process_graph;
  const T = j.technical_graph;
  const functional = await orNull(client.call("get_graph", { graph_id: F }));
  const process = await orNull(client.call("get_graph", { graph_id: P }));
  const writtenBy = new Map<string, string | null>();
  const methods = new Map<string, ExistingRule[] | null>();
  // A method removed from the code is still in the technical graph, retired: found by key, refused as an endpoint.
  const retiredMethods = new Set<string>();

  for (const method of new Set(j.rules.map((r) => r.method))) {
    const start: Ref = { key: method, graph: T };
    if (functional === null) {
      const m = await orNull(client.call("get_element", { ref: start }));
      if (m?.retired) retiredMethods.add(method);
      methods.set(method, m === null ? null : []);
      continue;
    }
    const t = await orNull(
      client.call("traverse", {
        start,
        classes: ["implements"],
        direction: "out",
        depth: 1,
        graphs: [F],
        include_link_types: ["code_implements"],
      }),
    );
    if (t === null) {
      methods.set(method, null);
      continue;
    }
    if (t.start.retired) retiredMethods.add(method);
    const rules: ExistingRule[] = [];
    for (const l of t.links) {
      writtenBy.set(linkId("code_implements", endpoint(l, "source"), endpoint(l, "target")), await writerOf(l));
      const rule = t.nodes.find((n) => n.id === l.target?.id && n.type === "business_rule" && !n.retired);
      if (!rule) continue;
      writtenBy.set(at(F, rule.natural_key), await writerOf(rule));
      const c = await citedLine(client, l);
      rules.push({
        key: rule.natural_key,
        title: typeof rule.attributes.title === "string" ? rule.attributes.title : rule.label,
        path: c?.path ?? null,
        line: c?.line ?? null,
        tool: await writerOf(rule),
        codeChanged: l.state_causes?.source === "code_changed",
      });
    }
    methods.set(method, rules);
  }

  if (functional !== null) {
    // A rule the method lookup did not find may still exist under the key the writer would give it.
    const keys = new Set(resolveRules(j, methods, retiredMethods).map((r) => r.key));
    for (const r of j.rules) keys.add(ruleKey(methodScope(r.method), r.title));
    for (const key of keys) {
      if (writtenBy.has(at(F, key))) continue;
      const e = await orNull(client.call("get_element", { ref: { key, graph: F } }));
      if (e !== null && !e.retired) writtenBy.set(at(F, key), await writerOf(e));
    }
  }

  const processKeys: string[] = [];
  if (process !== null) {
    const p = j.process;
    const head = await orNull(client.call("get_element", { ref: { key: `process:${p}`, graph: P } }));
    if (head !== null && !head.retired) {
      writtenBy.set(at(P, head.natural_key), await writerOf(head));
      processKeys.push(head.natural_key);
    }
    for (const type of ["lane", "task", "event", "gateway", "data_object"]) {
      for (const n of await allPages(client, { graph_id: P, kind: "node", natural_key_prefix: `${type}:${p}/` })) {
        if (n.retired) continue;
        writtenBy.set(at(P, n.natural_key), await writerOf(n));
        processKeys.push(n.natural_key);
      }
    }
    const inProcess = (k: string) => k === at(P, `process:${p}`) || (k.startsWith(`${P}::`) && k.includes(`:${p}/`));
    // The hub reads links one relation class at a time: a link query without type or class is refused.
    for (const cls of RELATION_CLASSES) {
      for (const l of await allPages(client, { graph_id: P, kind: "link", class: cls })) {
        const s = endpoint(l, "source");
        const t = endpoint(l, "target");
        if (!l.retired && (inProcess(s) || inProcess(t))) writtenBy.set(linkId(l.type, s, t), await writerOf(l));
      }
    }
  }

  return {
    functionalVersion: functional?.ontology_version ?? null,
    processVersion: process?.ontology_version ?? null,
    methods,
    retiredMethods,
    writers: writtenBy,
    processKeys,
  };
}
