// A tiny in-memory interpreter for the queries M5 sends, so unit tests can exercise paging, the BFS and the
// view wiring without Neo4j. It recognizes each query by its shape and evaluates the documented predicates;
// the real Cypher is checked against Neo4j by the integration tests (read.itest.ts).
import type { Handler } from "./store.ts";

type Props = Record<string, unknown>;
export interface FakeLink {
  props: Props;
  rel: string;
  source: string;
  target: string;
}
export interface FakeData {
  graphs: Props[];
  nodes: Props[];
  links: FakeLink[];
  evidence: Props[];
  events: Props[];
  submissions: Props[];
}

export function emptyData(): FakeData {
  return { graphs: [], nodes: [], links: [], evidence: [], events: [], submissions: [] };
}

const num = (v: unknown): number => (typeof v === "number" ? v : Number((v as { toNumber(): number }).toNumber()));
const byId = (a: Props, b: Props) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
const byKey = (a: Props, b: Props) =>
  String(a.natural_key) < String(b.natural_key) ? -1 : String(a.natural_key) > String(b.natural_key) ? 1 : 0;

/** Element predicates of the read queries, for alias "n" (nodes) or "r" (links). */
function matches(q: string, a: "n" | "r", p: Props, params: Record<string, unknown>): boolean {
  const has = (s: string) => q.includes(s.replaceAll("@", a));
  if (has("@.graph_id = $graph") && p.graph_id !== params.graph) return false;
  if (has("@.anchor_ref = $anchor") && p.anchor_ref !== params.anchor) return false;
  if (has("@.anchor_ref = $anchorRef") && p.anchor_ref !== params.anchorRef) return false;
  if (has("NOT @.graph_id IN $scoped") && (params.scoped as string[]).includes(String(p.graph_id))) return false;
  if (has("@.retired = false") && p.retired !== false) return false;
  if (has("@.retired = true") && p.retired !== true) return false;
  if (has("@.status IN $statuses") && !(params.statuses as string[]).includes(String(p.status))) return false;
  if (has("@.status = $status") && p.status !== params.status) return false;
  if (has("@.confidence = $confidence") && p.confidence !== params.confidence) return false;
  if (has("@.type = $type") && p.type !== params.type) return false;
  if (has("@.link_type = $type") && p.link_type !== params.type) return false;
  if (has("@.gap_reason IN $reasons") && !(params.reasons as string[]).includes(String(p.gap_reason))) return false;
  if (has("@.ontology = $ontology") && p.ontology !== params.ontology) return false;
  if (has("coalesce(@.agent_verdict, '') <> 'unresolvable'") && p.agent_verdict === "unresolvable") return false;
  if (
    has("NOT coalesce(@.agent_verdict, '') IN ['unresolvable', 'resolved']") &&
    (p.agent_verdict === "unresolvable" || p.agent_verdict === "resolved")
  )
    return false;
  if (has("coalesce(@.agent_verdict, '') = ''") && typeof p.agent_verdict === "string" && p.agent_verdict !== "")
    return false;
  if (has("@.agent_verdict = 'unresolvable'") && p.agent_verdict !== "unresolvable") return false;
  if (has("@.agent_verdict = 'resolved'") && p.agent_verdict !== "resolved") return false;
  if (has("@.realized_link_level = 'hypothesis'") && p.realized_link_level !== "hypothesis") return false;
  if (has("coalesce(@.realized_by, '') <> ''") && (typeof p.realized_by !== "string" || p.realized_by === "")) {
    return false;
  }
  if (has("coalesce(@.realized_link_level, '') <> 'hypothesis'") && p.realized_link_level === "hypothesis")
    return false;
  if (has("toLower(@.label) CONTAINS $label") && !String(p.label).toLowerCase().includes(String(params.label))) {
    return false;
  }
  if (has("@.id > $after") && !(String(p.id) > String(params.after))) return false;
  if (has("@.id IN $ids") && !(params.ids as string[]).includes(String(p.id))) return false;
  if (has("@.type IN $types") && !(params.types as string[]).includes(String(p.type))) return false;
  if (has("NOT @.type IN $listed") && (params.listed as string[]).includes(String(p.type))) return false;
  const key = String(p.natural_key);
  if (has("@.natural_key >= $from") && !(key >= String(params.from))) return false;
  if (has("@.natural_key < $to") && !(key < String(params.to))) return false;
  if (has("@.natural_key STARTS WITH $keyPrefix") && !key.startsWith(String(params.keyPrefix))) return false;
  const path = (v: unknown) => (typeof v === "string" ? v : null);
  const prefix = String(params.filePath);
  if (has("coalesce(@.file_path, @.path) STARTS WITH $filePath")) {
    if (!(path(p.file_path) ?? path(p.path) ?? "").startsWith(prefix)) return false;
  } else if (has("@.file_path STARTS WITH $filePath") && !(path(p.file_path) ?? "").startsWith(prefix)) {
    return false;
  } else if (has("@.path STARTS WITH $filePath") && !(path(p.path) ?? "").startsWith(prefix)) {
    return false;
  }
  for (let k = 0; has(`@[$attr${k}] = $value${k}`); k++) {
    if (p[String(params[`attr${k}`])] !== params[`value${k}`]) return false;
  }
  return true;
}

export function fakeDb(data: FakeData): Handler {
  const node = (id: string) => data.nodes.find((n) => n.id === id);
  return (hinted, params) => {
    // Index hints do not change what a query returns.
    const q = hinted.replace(/ USING INDEX SEEK \w+:\w+\([\w, ]+\)/g, "");
    const limit = params.limit === undefined ? Number.POSITIVE_INFINITY : num(params.limit);

    if (q.includes("MATCH (g:Graph) WHERE g.id IN $ids AND g.state = 'applying'")) {
      return data.graphs
        .filter((g) => (params.ids as string[]).includes(String(g.id)) && g.state === "applying")
        .map((g) => ({ id: g.id }));
    }
    if (q.includes("MATCH (g:Graph) WHERE g.id IN $ids")) {
      return data.graphs.filter((g) => (params.ids as string[]).includes(String(g.id))).map((g) => ({ g }));
    }
    if (q.includes("$anchor IN g.scope") && q.includes("g.id >= ''")) {
      return data.graphs
        .filter((g) => (g.scope as string[]).includes(String(params.anchor)))
        .sort(byId)
        .map((g) => ({ g }));
    }
    if (q.startsWith("MATCH (g:Graph) WHERE g.id > $after")) {
      return data.graphs
        .filter((g) => String(g.id) > String(params.after))
        .filter((g) => !q.includes("$anchor IN g.scope") || (g.scope as string[]).includes(String(params.anchor)))
        .filter((g) => !q.includes("g.ontology = $ontology") || g.ontology === params.ontology)
        .sort(byId)
        .slice(0, limit)
        .map((g) => ({ g }));
    }
    if (q.startsWith("MATCH (n:Node {id: $id}) RETURN properties(n) AS n")) {
      const n = node(String(params.id));
      return n ? [{ n }] : [];
    }
    if (/^MATCH \(s\)-\[r:\w+ \{id: \$id\}\]->\(t\)/.test(q)) {
      const l = data.links.find((x) => x.props.id === params.id);
      return l ? [{ link: l.props, source: node(l.source), target: node(l.target) }] : [];
    }
    if (q.startsWith("MATCH (n:Node) WHERE n.anchor_ref = $anchor AND n.retired = false\nRETURN n.graph_id")) {
      const counts = new Map<string, number>();
      for (const n of data.nodes) {
        if (n.anchor_ref !== params.anchor || n.retired !== false) continue;
        const key = `${n.graph_id}\u0000${n.type}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return [...counts.entries()].sort().map(([k, count]) => {
        const [graph_id, type] = k.split("\u0000");
        return { graph_id, type, count };
      });
    }
    if (q.startsWith("MATCH (n:Node) WHERE") && q.endsWith("RETURN count(n) AS count")) {
      return [{ count: data.nodes.filter((n) => matches(q, "n", n, params)).length }];
    }
    if (q.startsWith("MATCH (n:Node) WHERE")) {
      return data.nodes
        .filter((n) => matches(q, "n", n, params))
        .filter(
          (n) =>
            !q.includes("any(a IN coalesce(n.aliases, [])") ||
            ((n.aliases as string[] | undefined) ?? []).some((a) => a.toLowerCase() === params.alias),
        )
        .sort(q.includes("ORDER BY n.graph_id, n.natural_key") ? byKey : byId)
        .slice(0, q.includes("LIMIT $cap") ? num(params.cap) : limit)
        .map((n) => ({ n }));
    }
    if (q.includes("db.index.fulltext.queryNodes")) {
      // search_existing scopes its query (luceneWithin): the text terms are the label group.
      const text = /^\(label:\((.*?)\) OR natural_key:/.exec(String(params.q))?.[1] ?? String(params.q);
      const terms = text
        .split(" ")
        .filter((t) => !t.endsWith("*"))
        .map((t) => t.replaceAll("\\", ""));
      return data.nodes
        .filter((n) => terms.some((t) => `${n.label} ${n.natural_key}`.toLowerCase().includes(t)))
        .filter((n) => n.retired === false)
        .filter((n) => !q.includes("n.graph_id = $graph") || n.graph_id === params.graph)
        .filter(
          (n) =>
            !q.includes("n.anchor_ref = $anchor OR n.graph_id IN $scoped") ||
            n.anchor_ref === params.anchor ||
            (params.scoped as string[]).includes(String(n.graph_id)),
        )
        .sort(byId)
        .slice(params.skip === undefined ? 0 : num(params.skip))
        .slice(0, limit)
        .map((n) => ({ n }));
    }
    const segment = /^MATCH \(s\)-\[r:(\w+)\]->\(t\) WHERE/.exec(q);
    if (segment) {
      return data.links
        .filter((l) => l.rel === segment[1] && matches(q, "r", l.props, params))
        .sort((a, b) => byId(a.props, b.props))
        .slice(0, limit)
        .map((l) => ({ link: l.props, rel: l.rel, source: node(l.source), target: node(l.target) }));
    }
    if (q.startsWith("UNWIND $frontier AS fid")) {
      const types = /\[r:([A-Z_|]+)\]/.exec(q)?.[1]?.split("|") ?? [];
      const out = q.includes("})-[r:") && q.includes("]->(b)");
      const inbound = q.includes("})<-[r:");
      const rows: Props[] = [];
      for (const fid of params.frontier as string[]) {
        for (const l of data.links) {
          if (!types.includes(l.rel) || l.props.retired !== false) continue;
          if (params.include && !(params.include as string[]).includes(String(l.props.link_type))) continue;
          if (params.exclude && (params.exclude as string[]).includes(String(l.props.link_type))) continue;
          const other =
            (out || !inbound) && l.source === fid ? l.target : (inbound || !out) && l.target === fid ? l.source : null;
          if (other === null) continue;
          rows.push({
            from_id: fid,
            link: l.props,
            rel: l.rel,
            source_id: l.source,
            target_id: l.target,
            other: node(other),
          });
        }
      }
      return rows.slice(0, num(params.budget));
    }
    if (q.startsWith("MATCH (a:Node {id: $id})")) {
      const rows = data.links
        .filter((l) => l.source === params.id || l.target === params.id)
        .filter((l) => l.props.retired === false && String(l.props.id) > String(params.after))
        .filter((l) => !params.graphs || (params.graphs as string[]).includes(String(l.props.graph_id)))
        .sort((a, b) => byId(a.props, b.props));
      return rows.slice(0, limit).map((l) => ({
        link: l.props,
        rel: l.rel,
        source_id: l.source,
        target_id: l.target,
        other: node(l.source === params.id ? l.target : l.source),
      }));
    }
    if (q.startsWith("MATCH (e:Evidence) WHERE e.id IN $ids")) {
      return data.evidence.filter((e) => (params.ids as string[]).includes(String(e.id))).map((e) => ({ e }));
    }
    if (q.startsWith("MATCH (ev:Event) WHERE ev.element_id = $id AND ev.at > $at\n  AND ev.kind = 'revived'")) {
      return data.events
        .filter((e) => e.element_id === params.id && e.kind === "revived" && String(e.at) > String(params.at))
        .slice(0, 1)
        .map((e) => ({ id: e.id }));
    }
    if (q.startsWith("MATCH (ev:Event) WHERE ev.element_id = $id")) {
      return data.events
        .filter((e) => e.element_id === params.id)
        .filter((e) => !q.includes("ev.kind <> 'notification'") || e.kind !== "notification")
        .filter(
          (e) => String(e.at) > String(params.at) || (e.at === params.at && String(e.id) > String(params.afterId)),
        )
        .sort((a, b) => (String(a.at) + String(a.id) < String(b.at) + String(b.id) ? -1 : 1))
        .slice(0, limit)
        .map((ev) => ({ ev }));
    }
    if (q.startsWith("MATCH (ev:Event) WHERE ev.audience IN $audiences")) {
      return data.events
        .filter((e) => e.kind === "notification" && (params.audiences as string[]).includes(String(e.audience)))
        .filter((e) => String(e.at) >= String(params.since))
        .filter(
          (e) =>
            params.beforeAt === null ||
            String(e.at) < String(params.beforeAt) ||
            (e.at === params.beforeAt && String(e.id) < String(params.beforeId)),
        )
        .sort((a, b) => (String(a.at) + String(a.id) < String(b.at) + String(b.id) ? 1 : -1))
        .slice(0, limit)
        .map((ev) => ({ ev }));
    }
    if (q.startsWith("MATCH (s:Submission) WHERE s.graph_id IN $graphs AND s.status = 'pending_review'")) {
      return data.submissions
        .filter((s) => (params.graphs as string[]).includes(String(s.graph_id)) && s.status === "pending_review")
        .sort(byId)
        .slice(0, limit)
        .map((s) => ({ s: { ...s, diff_json: null } }));
    }
    if (q.startsWith("MATCH (s:Submission) WHERE s.graph_id = $graph")) {
      return data.submissions
        .filter((s) => s.graph_id === params.graph)
        .sort((a, b) => -byId(a, b))
        .slice(0, limit)
        .map((s) => ({ s: { ...s, diff_json: null } }));
    }
    return undefined;
  };
}
