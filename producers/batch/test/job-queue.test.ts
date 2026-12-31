// The job queue kept in tables, on a small C++ application written for it (test/fixtures/desk): a job table loaded by
// SQL, shell scripts that run programs, and dialogs that request jobs.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryTechnicalIndex } from "@kanopai/producer-data-access/hub";
import type { Principal, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { parseApplicationPaths } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { catalogFromFiles, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { ConfigError, configFromEnv } from "../src/config.ts";
import { readCpp } from "../src/cpp.ts";
import { buildHeader, buildItems } from "../src/delta.ts";
import { parseJobQueueProfile, readJobQueueProfile } from "../src/job-profile.ts";
import { readJobRows } from "../src/job-queue.ts";
import { scanCodebase, walk } from "../src/scan.ts";
import { MemoryServiceIndex } from "../src/services.ts";

const DESK = fileURLToPath(new URL("./fixtures/desk", import.meta.url));
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const PROFILE = join(DESK, "profile.json");
const profile = readJobQueueProfile(PROFILE);

/** A technical graph with the functions the reader itself finds: enough to check the ends of the links. */
const technical = new MemoryTechnicalIndex(
  "technical/desk",
  Object.fromEntries(
    walk(DESK, [])
      .filter((p) => p.endsWith(".cpp"))
      .map((path) => {
        const f = readCpp(path, readFileSync(join(DESK, path), "utf8"));
        const symbols = f.functions.map((x) => {
          const type = x.owner ? "method" : "function";
          const qualifiedName = x.owner ? `${x.owner}::${x.name}` : x.name;
          return {
            key: `${type}:${path}#${qualifiedName}`,
            type,
            name: x.name,
            qualifiedName,
            startLine: f.lineAt(x.at),
            endLine: f.lineAt(x.close),
          };
        });
        return [path, { symbols, truncated: false }];
      }),
  ),
);

async function read(jobQueue = profile) {
  const scan = await scanCodebase({
    codebase: DESK,
    exclude: [],
    technical,
    services: new MemoryServiceIndex([], {}),
    parts: parseApplicationPaths(undefined),
    jobQueue,
  });
  const { items } = buildItems(scan, "technical/desk");
  const links = items.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
  const key = (r: UpsertLinkItem["source"]) => ("key" in r ? r.key : "");
  const nodes = items.filter((i): i is UpsertNodeItem => i.op === "upsert_node");
  const job = (id: string) => `start_point:job:db/jobs.sql#${id}`;
  const ends = (start: string) =>
    links
      .filter((l) => l.type === "code_implements" && key(l.target) === start)
      .map((l) => key(l.source))
      .sort();
  const senders = (target: string) =>
    links
      .filter((l) => l.type === "publishes_to" && key(l.target) === target)
      .map((l) => [key(l.source).replace(/^.*#/, ""), "ref" in (l.evidence[0] ?? {}) ? l.evidence[0] : null])
      .map(([k, e]) => `${k} ${(e as { ref: string }).ref}`)
      .sort();
  return { scan, items, links, nodes, key, job, ends, senders };
}

const main = (name: string) => `function:server/${name}/${name}.cpp#main`;

describe("a job queue kept in tables", () => {
  it("reads one start point per job, with its label and command, and leaves out rights and comments", async () => {
    const { nodes, job } = await read();
    const jobs = nodes.filter((n) => n.type === "start_point" && n.attributes?.trigger === "job");
    expect(jobs.map((n) => n.attributes?.name)).toEqual([
      "BILLING_CLOSE",
      "LOST",
      "NO_COMMAND",
      "ORDER_EXPORT",
      "REPORT",
      "STOCK_COUNT",
    ]);
    const close = nodes.find((n) => n.key === job("BILLING_CLOSE"));
    expect(close?.label).toBe("BILLING_CLOSE (Billing: close the month (all shops), it's final)");
    expect(close?.attributes?.command).toBe("${BIN_DIR}/billing_close.sh");
    expect(close?.attributes?.first_line).toBe(2);
    expect(nodes.find((n) => n.key === job("NO_COMMAND"))?.gap?.reason).toBe("missing_source");
  });

  it("follows the scripts to the main function of each program: branches, variables, functions, nested scripts", async () => {
    const { ends, job, links, key } = await read();
    expect(ends(job("BILLING_CLOSE"))).toEqual([
      main("BillingClose"),
      main("OrderExport"),
      "unresolved:code:Notifier",
      "unresolved:code:notify.sh: ${2}.exe",
    ]);
    expect(ends(job("ORDER_EXPORT"))).toEqual([main("OrderExport")]);
    // The script writes the name in lower case: one program only has it.
    expect(ends(job("STOCK_COUNT"))).toEqual([main("StockCount")]);
    const link = links.find((l) => key(l.target) === job("STOCK_COUNT") && l.type === "code_implements");
    expect(link?.evidence[1]).toMatchObject({
      family: "configuration",
      note: "started through db/jobs.sql:5 > ops/bin/stock_count.sh:2 > ops/bin/common.sh:7",
    });
  });

  it("keeps the name of what is missing", async () => {
    const { ends, job, nodes } = await read();
    expect(ends(job("LOST"))).toEqual(["unresolved:code:lost.sh"]);
    expect(ends(job("REPORT"))).toEqual(["unresolved:code:report.sh"]);
    expect(nodes.find((n) => n.key === "unresolved:code:lost.sh")?.gap?.reason).toBe("missing_source");
    expect(nodes.find((n) => n.key === "unresolved:code:report.sh")?.gap?.reason).toBe("unsupported_format");
  });

  it("links the code that requests a job to it through the queue table", async () => {
    const { senders, links, key, job, nodes } = await read();
    const queue = (id: string) => `channel:other:JOB_REQUEST/${id}`;
    expect(senders(queue("ORDER_EXPORT"))).toEqual(["COrderDlg::OnExport run"]);
    expect(senders(queue("BILLING_CLOSE"))).toEqual(["COrderDlg::OnClose run"]);
    // Forwarded: the caller chooses the job.
    expect(senders(queue("STOCK_COUNT"))).toEqual(["COrderDlg::OnCount run"]);
    // Two possible values, and a request never saved: hypotheses.
    expect(senders(queue("LOST"))).toEqual(["COrderDlg::OnEither guess"]);
    expect(senders(queue("REPORT"))).toEqual(["COrderDlg::OnEither guess"]);
    expect(senders(queue("NO_COMMAND"))).toEqual(["COrderDlg::OnSearch guess"]);
    expect(senders("unresolved:channel:SetJobId(row->jobId)")).toEqual(["COrderDlg::OnRepeat run"]);
    expect(senders("unresolved:channel:JOB_REQUEST/NOT_IN_TABLE")).toEqual(["COrderDlg::OnSearch run"]);
    expect(nodes.some((n) => /COMMENTED|NOT_A_JOB/.test(n.key))).toBe(false);
    const listens = links.filter((l) => l.type === "listens_to" && key(l.source) === job("ORDER_EXPORT"));
    expect(listens.map((l) => key(l.target))).toEqual([queue("ORDER_EXPORT")]);
  });

  it("reads the start-up script and counts the programs nothing starts", async () => {
    const { ends, nodes, scan } = await read();
    const start = "start_point:command:ops/bin/startup.sh#startup.sh launcher.sh";
    expect(nodes.find((n) => n.key === start)?.attributes).toMatchObject({ schedule: "at start-up", first_line: 2 });
    expect(ends(start)).toEqual([main("JobLauncher")]);
    expect(scan.neverStarted).toEqual(["Orphan"]);
    expect(scan.stats.jobQueue).toMatchObject({ "programs with an entry point": 5, "programs reached": 4 });
  });

  it("reads nothing of it without a profile, and says which file of the profile is missing", async () => {
    const none = await scanCodebase({
      codebase: DESK,
      exclude: [],
      technical,
      services: new MemoryServiceIndex([], {}),
      parts: parseApplicationPaths(undefined),
    });
    expect(none.starts).toEqual([]);
    const { nodes } = await read({ ...profile, startupScripts: ["ops/bin/other.sh"] });
    expect(nodes.find((n) => n.key === "unresolved:file:ops/bin/other.sh")?.gap?.reason).toBe("missing_source");
  });

  it("writes a delta the kernel accepts for batch@1.0.0", async () => {
    const { scan, items } = await read();
    const files = readdirSync(join(ROOT, "catalog")).flatMap((name) =>
      readdirSync(join(ROOT, "catalog", name))
        .filter((f) => f.endsWith(".yaml"))
        .map((f) => join(ROOT, "catalog", name, f)),
    );
    const catalog = catalogFromFiles(files.map((file) => ({ file, text: readFileSync(file, "utf8") })));
    const principal: Principal = {
      id: "batch",
      kind: "tool",
      team: "team-shop",
      roles: [],
      evidence_families: ["code", "configuration", "tool", "inference"],
      write: { graphs: ["batch/desk"], anchors: ["application:desk", "repository:desk"] },
      acts_for: [],
    };
    const header = buildHeader({
      app: "desk",
      repo: "desk",
      technicalGraph: "technical/desk",
      serviceGraphs: [],
      runId: "r1",
      rev: "sha256:x",
      stats: scan.stats,
      onBehalfOf: null,
    });
    expect(validateHeader(header, catalog, principal)).toEqual([]);
    const ontology = catalog.get("batch", "1.0.0");
    const errors = items.flatMap(
      (item, index) =>
        validateItem(item, {
          ontology,
          catalog,
          graphId: header.graph,
          seq: 0,
          index,
          evidenceCatalog: header.evidence_catalog ?? {},
          principal,
          importing: false,
        }).errors,
    );
    expect(errors).toEqual([]);
  });
});

describe("the parts of the job queue reader", () => {
  it("reads job rows without a column list, with a schema, and counts what it cannot read", () => {
    const sql = [
      "INSERT INTO JOB (JOB_COMMAND, JOB_ID) VALUES ('a' || '.sh', 'A');",
      "INSERT INTO JOB VALUES (next_id(), 'computed', 'b.sh');",
      "UPDATE JOB SET JOB_COMMAND = 'c.sh' WHERE JOB_ID = 'A';",
    ].join("\n");
    const r = readJobRows("db/x.sql", sql, profile);
    expect(r.rows).toEqual([{ id: "A", label: "", command: "a.sh", path: "db/x.sql", line: 1 }]);
    expect([r.unread, r.updates]).toEqual([1, 1]);
  });

  it("finds a function after a message map, in both branches of an #if, and not in dead code", () => {
    const f = readCpp(
      "a.cpp",
      "MAP(A, B)\n  ON(X, Y)\nEND_MAP()\nvoid A::f(int a, const char* b)\n{\n#ifdef X\n if (a) {\n#else\n if (b) {\n#endif\n }\n}\n#if 0\nvoid g() { }\n#endif\nA::A() : x(1), y(2) { }\n",
    );
    expect(f.functions.map((x) => `${x.owner}::${x.name}(${x.params.join()})`)).toEqual(["A::f(a,b)", "A::A()"]);
  });

  it("refuses a profile it cannot read and says what is wrong", () => {
    expect(() => parseJobQueueProfile({ queue_table: "Q", requests: [], job_table: "J", job_scripts: ["a"] })).toThrow(
      /requests/,
    );
    expect(() => parseJobQueueProfile({ queues: "Q" })).toThrow(/unknown queues/);
    expect(() => configFromEnv({ APP: "desk", JOB_QUEUE_PROFILE: "/nowhere.json" })).toThrow(ConfigError);
    const c = configFromEnv({ APP: "desk", JOB_QUEUE_PROFILE: PROFILE });
    expect(c.jobQueue).toMatchObject({ binVariable: "BIN_DIR", idColumn: "JOB_ID", saves: ["Save"] });
  });
});
