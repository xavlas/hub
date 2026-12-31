// End-to-end smoke test on pilot against the running compose (DESIGN.md 12.4), and its measurement file.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { GraphDiff, SubmissionSummary, ToolOutputs } from "@kanopai/server/contract";
import { REL_TYPE, RELATION_CLASSES } from "@kanopai/server/contract";
import neo4j from "neo4j-driver";
import { createClient, type McpCallClient, ToolCallError } from "./client.ts";
import { sleep } from "./submit.ts";

export interface SmokeCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface SmokeOptions {
  mcpUrl: string;
  apiKey: string;
  boltUrl: string;
  boltUser: string;
  boltPassword: string;
  reindex: boolean;
  composeFile: string;
  out: string;
}

/** What the smoke test talks to; runSmoke wires the real ones, tests inject fakes. */
export interface SmokeDeps {
  connect(url: string, apiKey: string): Promise<McpCallClient>;
  bolt<T>(cypher: string, params: Record<string, unknown>): Promise<T[]>;
  runCommand(command: string, args: readonly string[]): Promise<number>;
  /** Key used by check 11 when the read key may not validate against technical/pilot. */
  writerKey: string;
  appliedWaitMs: number;
  pollMs: number;
}

const APP = "pilot";
const GRAPH = `technical/${APP}`;
const ANCHOR = `application:${APP}`;
const OBSERVATIONS = "## Observations";
const NOT_APPLIED: ReadonlySet<string> = new Set(["invalid", "pending_review", "rejected", "withdrawn", "failed"]);

type Submission = SubmissionSummary & { diff: GraphDiff | null };
/** Every field optional, one level down: what a measurement file may meet in a malformed diff. */
type Loose<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] };

class CheckFailed extends Error {}

function expect(condition: boolean, message: string): asserts condition {
  if (!condition) throw new CheckFailed(message);
}

async function listSubmissions(client: McpCallClient, status?: "applied"): Promise<SubmissionSummary[]> {
  const out: SubmissionSummary[] = [];
  let cursor: string | undefined;
  do {
    const page: ToolOutputs["list_submissions"] = await client.call("list_submissions", {
      graph_id: GRAPH,
      ...(status ? { status } : {}),
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    out.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor !== undefined && out.length < 2000);
  return out.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function seconds(from: string | null, to: string | null): number | null {
  if (from === null || to === null) return null;
  return (Date.parse(to) - Date.parse(from)) / 1000;
}

function fmt(s: number | null): string {
  return s === null || Number.isNaN(s) ? "n/a" : `${s.toFixed(1)} s`;
}

function runCommand(command: string, args: readonly string[]): Promise<number> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", (e) => {
      console.error(`cannot run ${command}: ${e.message}`);
      resolvePromise(127);
    });
    child.on("exit", (code) => resolvePromise(code ?? 1));
  });
}

interface Facts {
  first: Submission | null;
  nodeCount: number | null;
  methodId: string | null;
  indexNote: string | null;
  reindex: { submission: Submission | null; seconds: number; exitCode: number } | null;
  linksByConfidence: Record<string, number> | null;
  applied: SubmissionSummary[];
}

function measurementFile(opts: SmokeOptions, checks: SmokeCheck[], facts: Facts, ok: boolean): string {
  const lines: string[] = [];
  const s = facts.first;
  lines.push("# Smoke test on pilot", "");
  lines.push(
    `Written by \`pnpm smoke\` (producers/codegraph/src/smoke.ts, DESIGN.md 12.4) on ${new Date().toISOString()} ` +
      `against ${opts.mcpUrl} and ${opts.boltUrl}. Result: **${ok ? "passed" : "failed"}**.`,
    "",
  );
  lines.push("## Checks", "", "| # | Check | Result | Detail |", "|---|---|---|---|");
  checks.forEach((c, i) => {
    lines.push(
      `| ${i + 1} | ${c.name} | ${c.ok ? "ok" : "FAIL"} | ${c.detail.replaceAll("|", "\\|").replaceAll("\n", " ")} |`,
    );
  });
  lines.push("", "## Durations of the first applied submission", "", "| Phase | Duration |", "|---|---|");
  const indexSeconds = facts.indexNote?.match(/in ([\d.]+) s/)?.[1];
  lines.push(`| CodeGraph index (producer run facts) | ${indexSeconds ? `${indexSeconds} s` : "n/a"} |`);
  lines.push(`| Upload (open to close) | ${fmt(s ? seconds(s.created_at, s.closed_at) : null)} |`);
  lines.push(`| Instruction (close to instructed) | ${fmt(s ? seconds(s.closed_at, s.instructed_at) : null)} |`);
  lines.push(`| Apply (instructed to applied) | ${fmt(s ? seconds(s.instructed_at, s.applied_at) : null)} |`);
  if (facts.reindex)
    lines.push(`| Re-submission of the same index (step 12, end to end) | ${fmt(facts.reindex.seconds)} |`);
  if (facts.applied.length > 0) {
    lines.push(
      "",
      "## Applied submissions of technical/pilot",
      "",
      "| Submission | Graph version | Items | Upload | Instruction | Apply |",
      "|---|---|---|---|---|---|",
    );
    for (const a of facts.applied) {
      lines.push(
        `| \`${a.id}\` | ${a.graph_version_after ?? "n/a"} | ${a.item_count} | ${fmt(seconds(a.created_at, a.closed_at))} | ` +
          `${fmt(seconds(a.closed_at, a.instructed_at))} | ${fmt(seconds(a.instructed_at, a.applied_at))} |`,
      );
    }
  }
  // The diff is read defensively: the measurement file is written even when a check found it malformed.
  const d = s?.diff as Loose<GraphDiff> | null | undefined;
  if (s && d) {
    lines.push("", "## Counts of the first applied submission", "");
    lines.push(`- Submission \`${s.id}\`, ${s.item_count} items, graph version ${s.graph_version_after ?? "n/a"}.`);
    lines.push(`- Nodes: ${JSON.stringify(d.totals?.nodes)}.`);
    lines.push(`- Links: ${JSON.stringify(d.totals?.links)}.`);
    lines.push(`- Evidence: ${JSON.stringify(d.totals?.evidence)}.`);
    lines.push(`- Gaps by reason: ${JSON.stringify(d.gaps_by_reason)}.`);
    lines.push(`- By class: ${JSON.stringify(d.by_class)}.`);
    lines.push(
      `- Atypical endpoints: ${d.atypical_endpoints?.count ?? "n/a"}; probable duplicates: ${d.probable_duplicates?.count ?? "n/a"}.`,
    );
    const completeness = (d.completeness ?? []).map((c) => `${c?.constraint} ${c?.violations}`).join(", ");
    lines.push(`- Completeness: ${completeness || "n/a"}.`);
    lines.push(`- Graph node count after the run: ${facts.nodeCount ?? "n/a"}.`);
  }
  if (facts.linksByConfidence) {
    const h = facts.linksByConfidence.hypothesis ?? 0;
    lines.push(
      `- Active links by confidence (read layer): ${JSON.stringify(facts.linksByConfidence)}; ${h} links at hypothesis.`,
    );
  }
  if (facts.indexNote) lines.push("", `Run evidence note: ${facts.indexNote}`);
  const r = facts.reindex;
  lines.push("", "## Re-submission of the same index (step 12)", "");
  if (r === null) {
    lines.push("Not run (set KANOPAI_SMOKE_REINDEX=1).");
  } else if (r.submission?.diff) {
    const rd = r.submission.diff as Loose<GraphDiff>;
    lines.push(
      `- \`podman-compose run --rm --no-deps producer-codegraph\` exit code ${r.exitCode}; submission \`${r.submission.id}\` ${r.submission.status}, review mode ${r.submission.review.mode}.`,
    );
    lines.push(`- Nodes: ${JSON.stringify(rd.totals?.nodes)}; links: ${JSON.stringify(rd.totals?.links)}.`);
    lines.push(
      `- link_states_elsewhere: ${JSON.stringify(rd.link_states_elsewhere)}; breaks elsewhere: ${rd.breaks_elsewhere?.total ?? "n/a"}.`,
    );
  } else {
    lines.push(
      `- \`podman-compose run --rm --no-deps producer-codegraph\` exit code ${r.exitCode}; no new applied submission found.`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

/** The hand-written "## Observations" section of a previous measurement file, kept when the file is rewritten. */
function keptObservations(path: string): string {
  if (!existsSync(path)) return "";
  const previous = readFileSync(path, "utf8");
  const at = previous.indexOf(`\n${OBSERVATIONS}`);
  return at < 0 ? "" : `\n${previous.slice(at + 1)}`;
}

export async function runSmoke(opts: SmokeOptions): Promise<{ ok: boolean; checks: SmokeCheck[] }> {
  const driver = neo4j.driver(opts.boltUrl, neo4j.auth.basic(opts.boltUser, opts.boltPassword), {
    disableLosslessIntegers: true,
  });
  try {
    return await runSmokeWith(opts, {
      connect: createClient,
      async bolt<T>(cypher: string, params: Record<string, unknown>): Promise<T[]> {
        const session = driver.session({ defaultAccessMode: neo4j.session.READ });
        try {
          const res = await session.run(cypher, params);
          return res.records.map((r) => r.toObject() as T);
        } finally {
          await session.close();
        }
      },
      runCommand,
      writerKey: process.env.KANOPAI_SMOKE_WRITER_KEY ?? "dev-codegraph-key",
      appliedWaitMs: 30 * 60 * 1000,
      pollMs: 10_000,
    });
  } finally {
    // An open driver keeps its connection pool alive, and with it the process.
    await driver.close();
  }
}

export async function runSmokeWith(
  opts: SmokeOptions,
  deps: SmokeDeps,
): Promise<{ ok: boolean; checks: SmokeCheck[] }> {
  const checks: SmokeCheck[] = [];
  const facts: Facts = {
    first: null,
    nodeCount: null,
    methodId: null,
    indexNote: null,
    reindex: null,
    linksByConfidence: null,
    applied: [],
  };
  const record = (name: string, ok: boolean, detail: string) => {
    checks.push({ name, ok, detail });
    console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
  };
  const check = async (name: string, fn: () => Promise<string>) => {
    try {
      record(name, true, await fn());
    } catch (e) {
      record(name, false, e instanceof Error ? e.message : String(e));
    }
  };

  let client: McpCallClient | null = null;
  const { bolt } = deps;

  try {
    await check("connect to the MCP", async () => {
      client = await deps.connect(opts.mcpUrl, opts.apiKey);
      const me = await client.call("whoami", {});
      return `principal ${me.principal.id} (${me.principal.kind})`;
    });
    const mcp = client as McpCallClient | null;
    if (mcp === null) return { ok: false, checks };

    await check("1. an applied submission of technical/pilot", async () => {
      const deadline = Date.now() + deps.appliedWaitMs;
      for (;;) {
        const applied = await listSubmissions(mcp, "applied");
        facts.applied = applied;
        if (applied.length > 0) {
          facts.first = await mcp.call("get_submission", { submission_id: (applied[0] as SubmissionSummary).id });
          return `${facts.first.id} applied at ${facts.first.applied_at}`;
        }
        const latest = (await listSubmissions(mcp)).at(-1);
        expect(
          latest === undefined || !NOT_APPLIED.has(latest.status),
          `latest submission ${latest?.id} is ${latest?.status}`,
        );
        expect(Date.now() < deadline, "no applied submission after 30 min");
        console.log(`waiting for an applied submission (latest: ${latest ? `${latest.id} ${latest.status}` : "none"})`);
        await sleep(deps.pollMs);
      }
    });

    await check("2. catalog and contract", async () => {
      const cat = await mcp.call("get_catalog", {});
      const names = cat.ontologies.map((o) => o.name);
      for (const n of ["anchors", "technical", "governance"])
        expect(names.includes(n), `get_catalog lacks ${n}: ${names.join(", ")}`);
      const contract = await mcp.call("describe_contract", {});
      const classes = contract.relation_classes.map((c) => c.name);
      expect(
        classes.length === RELATION_CLASSES.length && RELATION_CLASSES.every((c) => classes.includes(c)),
        `describe_contract lists ${classes.join(", ")}`,
      );
      return `ontologies ${names.join(", ")}; ${classes.length} relation classes`;
    });

    await check("3. find_anchors and the anchor neighbourhood of application:pilot", async () => {
      const found = await mcp.call("find_anchors", { anchor_type: "application", text: APP, limit: 20 });
      const keys = found.items.map((a) => a.natural_key);
      expect(keys.includes(ANCHOR), `find_anchors returned ${keys.join(", ") || "nothing"}`);
      const n = await mcp.call("anchor_neighbourhood", { anchor_id: ANCHOR, limit: 200 });
      const graphs = n.graphs_in_scope.map((g) => g.id);
      expect(graphs.includes(GRAPH), `graphs_in_scope: ${graphs.join(", ") || "none"}`);
      const types = n.links.items.map((l) => l.link.type);
      expect(types.includes("application_has_repository"), `links: ${[...new Set(types)].join(", ") || "none"}`);
      return `find_anchors: ${keys.join(", ")}; graphs in scope ${graphs.join(", ")}; ${n.links.items.length} links on the first page`;
    });

    await check("4. graph counts", async () => {
      const g = await mcp.call("get_graph", { graph_id: GRAPH });
      facts.nodeCount = g.counts.nodes;
      const created = facts.first?.diff?.totals.nodes.created;
      expect(created !== undefined, "no diff for the first applied submission");
      expect(g.counts.nodes === created, `counts.nodes ${g.counts.nodes} differs from created ${created}`);
      expect(g.counts.nodes > 100_000, `counts.nodes ${g.counts.nodes} is not above 100,000`);
      for (const r of ["external_dependency", "unresolved_target", "parse_failure"] as const) {
        expect(
          (g.counts.by_gap_reason[r] ?? 0) > 0,
          `counts.by_gap_reason lacks ${r}: ${JSON.stringify(g.counts.by_gap_reason)}`,
        );
      }
      return `${g.counts.nodes} nodes, ${g.counts.links} links; gaps ${JSON.stringify(g.counts.by_gap_reason)}`;
    });

    await check("5. methods are asserted on tool evidence", async () => {
      const page = await mcp.call("find_elements", { graph_id: GRAPH, type: "method", limit: 5 });
      expect(page.items.length === 5, `${page.items.length} methods returned`);
      for (const m of page.items) {
        expect(m.confidence === "asserted", `${m.natural_key} is ${m.confidence}`);
        expect(m.explanation.level_basis === "tool", `${m.natural_key} level basis ${m.explanation.level_basis}`);
      }
      return `5 methods asserted, level basis tool (e.g. ${page.items[0]?.natural_key})`;
    });

    await check("6. traverse depends_on from the most dependent method", async () => {
      const rows = await bolt<{ id: string; key: string; c: number }>(
        `MATCH (n:Node) WHERE n.graph_id = $g AND n.type = 'method' AND n.retired = false
         MATCH (n)-[r:DEPENDS_ON]->() WHERE r.retired = false
         RETURN n.id AS id, n.natural_key AS key, count(r) AS c ORDER BY c DESC, id LIMIT 1`,
        { g: GRAPH },
      );
      const top = rows[0];
      expect(top !== undefined, "no method with an outgoing DEPENDS_ON link");
      facts.methodId = top.id;
      const t = await mcp.call("traverse", {
        start: { id: top.id },
        classes: ["depends_on"],
        direction: "out",
        depth: 2,
      });
      expect(t.links.length >= 1, "traverse returned no link");
      const other = t.links.filter((l) => l.class !== "depends_on");
      expect(other.length === 0, `${other.length} links of another class`);
      return `${top.key} (${top.c} DEPENDS_ON): ${t.nodes.length} nodes, ${t.links.length} links, truncated ${t.truncated}`;
    });

    await check("7. unresolved_target gaps", async () => {
      const g = await mcp.call("list_gaps", { graph_id: GRAPH, gap_reasons: ["unresolved_target"], limit: 20 });
      expect(g.items.items.length > 0, "list_gaps returned no unresolved_target gap");
      expect(Object.keys(g.counts.by_gap_reason).length > 0, "counts.by_gap_reason is empty");
      return `${g.items.items.length} gaps on the first page; counts ${JSON.stringify(g.counts.by_gap_reason)}`;
    });

    const method = (): string => {
      expect(facts.methodId !== null, "no method picked by check 6");
      return facts.methodId;
    };

    await check("8. evidence of the method", async () => {
      const ev = await mcp.call("get_evidence", { ref: { id: method() } });
      const tool = ev.supports.find((e) => e.family === "tool");
      expect(tool !== undefined, `supports: ${ev.supports.map((e) => e.family).join(", ") || "none"}`);
      facts.indexNote = tool.note;
      expect("file_path" in ev.locator && "start_line" in ev.locator, `locator ${JSON.stringify(ev.locator)}`);
      return `tool evidence ${tool.id}; locator ${JSON.stringify(ev.locator)}`;
    });

    await check("9. history of the method", async () => {
      const h = await mcp.call("get_history", { ref: { id: method() } });
      expect(h.items[0]?.kind === "created", `first entry ${h.items[0]?.kind ?? "none"}`);
      return `${h.items.length} entries, first created by ${h.items[0]?.principal}`;
    });

    await check("10. completeness", async () => {
      const c = await mcp.call("get_completeness", { graph_id: GRAPH });
      expect(c.results.length === 3, `${c.results.length} results`);
      const contained = c.results.find((r) => r.constraint === "symbols_are_contained");
      expect(contained?.violations === 0, `symbols_are_contained: ${contained?.violations ?? "absent"} violations`);
      return c.results.map((r) => `${r.constraint} ${r.violations}`).join(", ");
    });

    await check("11. validate_delta refuses an unknown type", async () => {
      const args = {
        header: { graph: GRAPH, ontology: "technical@1.0.0", title: "smoke test: unknown type" },
        items: [
          {
            op: "upsert_node" as const,
            key: "smoke:unknown",
            type: "smoke_unknown_type",
            evidence: [{ family: "inference" as const, target: { uri: "kanopai://smoke" } }],
          },
        ],
      };
      let report: ToolOutputs["validate_delta"];
      let via = "";
      try {
        report = await mcp.call("validate_delta", args);
      } catch (e) {
        // A read-only key may not validate against a graph it cannot write; the producer's key can.
        if (!(e instanceof ToolCallError && e.code === "FORBIDDEN")) throw e;
        const writer = await deps.connect(opts.mcpUrl, deps.writerKey);
        try {
          report = await writer.call("validate_delta", args);
          via = " (with KANOPAI_SMOKE_WRITER_KEY: the read key is FORBIDDEN)";
        } finally {
          await writer.close();
        }
      }
      expect(report.valid === false, "valid is true");
      const err = report.errors.find((e) => e.code === "unknown_type");
      expect(err !== undefined, `errors: ${report.errors.map((e) => e.code).join(", ") || "none"}`);
      expect(err.hint.length > 0, "unknown_type has no hint");
      return `unknown_type: ${err.hint}${via}`;
    });

    if (opts.reindex) {
      await check("12. re-submission of the same index", async () => {
        const before = new Set((await listSubmissions(mcp, "applied")).map((s) => s.id));
        const started = Date.now();
        // --no-deps: without it, podman-compose 1.6.0 also "starts" the transitive dependencies, which re-runs the
        // exited codegraph-index next to Neo4j (both memory peaks at once) while this run reads the index.
        const exitCode = await deps.runCommand("podman-compose", [
          "-f",
          opts.composeFile,
          "run",
          "--rm",
          "--no-deps",
          "producer-codegraph",
        ]);
        const elapsed = (Date.now() - started) / 1000;
        const fresh = (await listSubmissions(mcp, "applied")).filter((s) => !before.has(s.id)).at(-1);
        const submission = fresh ? await mcp.call("get_submission", { submission_id: fresh.id }) : null;
        facts.reindex = { submission, seconds: elapsed, exitCode };
        facts.applied = await listSubmissions(mcp, "applied");
        expect(exitCode === 0, `podman-compose run exited ${exitCode}`);
        expect(submission?.diff != null, "no new applied submission with a diff");
        const d = submission.diff as GraphDiff;
        expect(submission.review.mode === "auto", `review mode ${submission.review.mode}`);
        expect(
          d.totals.nodes.reaffirmed === facts.nodeCount,
          `reaffirmed ${d.totals.nodes.reaffirmed}, nodes ${facts.nodeCount}`,
        );
        for (const kind of ["nodes", "links"] as const) {
          const t = d.totals[kind];
          expect(t.created === 0 && t.updated === 0 && t.retired === 0, `${kind}: ${JSON.stringify(t)}`);
        }
        expect(d.breaks_elsewhere.total === 0, `breaks elsewhere ${d.breaks_elsewhere.total}`);
        return `${submission.id} applied in ${elapsed.toFixed(1)} s, ${d.totals.nodes.reaffirmed} nodes reaffirmed; link states elsewhere ${JSON.stringify(d.link_states_elsewhere)}`;
      });
    }

    await check("13. read layer counts the nodes and links", async () => {
      const rows = await bolt<{ c: number }>(
        "MATCH (n:Node) WHERE n.graph_id = $g AND n.retired = false RETURN count(n) AS c",
        { g: GRAPH },
      );
      const c = rows[0]?.c ?? 0;
      expect(c > 100_000, `${c} nodes`);
      // One query per relationship type, each on its link_scope index: the read layer starts from a graph id.
      const byConfidence: Record<string, number> = {};
      for (const type of Object.values(REL_TYPE)) {
        const links = await bolt<{ confidence: string; c: number }>(
          `MATCH ()-[r:${type}]->() USING INDEX SEEK r:${type}(graph_id, retired)
           WHERE r.graph_id = $g AND r.retired = false RETURN r.confidence AS confidence, count(r) AS c`,
          { g: GRAPH },
        );
        for (const l of links) byConfidence[l.confidence] = (byConfidence[l.confidence] ?? 0) + l.c;
      }
      facts.linksByConfidence = byConfidence;
      return `${c} active nodes in ${GRAPH} as ${opts.boltUser}; active links by confidence ${JSON.stringify(byConfidence)}`;
    });
  } finally {
    const open = client as McpCallClient | null;
    if (open !== null) await open.close().catch(() => undefined);
    const ok = checks.length > 0 && checks.every((c) => c.ok);
    try {
      mkdirSync(dirname(opts.out), { recursive: true });
      writeFileSync(opts.out, measurementFile(opts, checks, facts, ok) + keptObservations(opts.out));
      console.log(`measurements written to ${opts.out}`);
    } catch (e) {
      console.error(`cannot write ${opts.out}: ${(e as Error).message}`);
    }
  }
  return { ok: checks.length > 0 && checks.every((c) => c.ok), checks };
}
