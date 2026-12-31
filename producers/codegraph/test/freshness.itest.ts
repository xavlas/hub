// Acceptance test of docs/KERNEL-FRESHNESS-BRIEF.md (lot K1), against a real server on the test Neo4j. A temporary copy
// of fixtures/toy-webapp is read into technical/<app> at technical@1.1.0 with body_hash computed by symbolFingerprint on
// the copy's text, the three rules of the order journey are linked to their verify methods, the agent contributes to the
// reader's graph, the copy changes (one operator, one line shift, one deleted method) and the reader re-reads it.
// The test runs its own principals: the agent writes technical/* here, as lot K2 grants it in the shipped files.
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  DeltaItem,
  ElementView,
  EvidenceSpec,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
  ViewElementRef,
} from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve } from "../../../server/src/mcp/index.ts";
import { resetDb, testStore, testStoreConfig } from "../../../server/test/neo4j/harness.ts";
import { createClient, type McpCallClient } from "../src/client.ts";
import { symbolFingerprint } from "../src/fingerprint.ts";
import { submitStream, waitForSubmission } from "../src/submit.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const FIXTURE = join(ROOT, "fixtures", "toy-webapp");
const KEYS = {
  KANOPAI_KEY_STEWARD: "itest-fresh-steward",
  KANOPAI_KEY_STEWARD2: "itest-fresh-steward2",
  KANOPAI_KEY_OPERATOR: "itest-fresh-operator",
  KANOPAI_KEY_CODEGRAPH: "itest-fresh-codegraph",
  KANOPAI_KEY_AGENT: "itest-fresh-agent",
  KANOPAI_KEY_READER: "itest-fresh-reader",
};
const PRINCIPALS = `principals:
  - { id: steward, kind: person, team: platform, display_name: Steward, roles: [steward, importer], api_key_env: KANOPAI_KEY_STEWARD, write: { graphs: ["*"], anchors: ["*"] } }
  - { id: steward-2, kind: person, team: platform, display_name: Second steward, roles: [steward], api_key_env: KANOPAI_KEY_STEWARD2, write: { graphs: ["*"], anchors: ["*"] } }
  - { id: operator, kind: person, team: project, display_name: Operator, roles: [], api_key_env: KANOPAI_KEY_OPERATOR, write: { graphs: ["*"], anchors: ["*"] } }
  - { id: codegraph-toyapp, kind: tool, team: project, display_name: CodeGraph reader, roles: [], api_key_env: KANOPAI_KEY_CODEGRAPH, evidence_families: [tool, inference], write: { graphs: ["technical/*"], anchors: ["*"] }, acts_for: [operator, project] }
  - { id: agent, kind: tool, team: platform, display_name: Analysis agent, roles: [], api_key_env: KANOPAI_KEY_AGENT, evidence_families: [inference, document, code, configuration, contract], write: { graphs: ["functional/*", "technical/*"], anchors: ["*"] }, acts_for: [operator] }
  - { id: reader, kind: tool, team: platform, display_name: Reader, roles: [], api_key_env: KANOPAI_KEY_READER, evidence_families: [inference], write: { graphs: [], anchors: [] } }
`;
/** One application per scenario: the main one and the two controls each start from an empty graph. */
const APPS = ["toyapp", "toykeepless", "toyold"] as const;
const SEED = `title: Anchors of the freshness itest
evidence_catalog:
  seed: { family: human, target: { uri: "file:///itest/freshness-seed.yaml" } }
items:
${APPS.map(
  (
    a,
  ) => `  - { op: upsert_node, key: "application:${a}", type: application, attributes: { name: ${a} }, evidence: [{ ref: seed }] }
  - { op: upsert_node, key: "repository:${a}", type: repository, attributes: { name: ${a} }, evidence: [{ ref: seed }] }
  - { op: upsert_link, type: application_has_repository, source: { key: "application:${a}" }, target: { key: "repository:${a}" }, evidence: [{ ref: seed }] }`,
).join("\n")}
`;

const CHECKS = "src/main/java/com/toyapp/engine/checks";
const PKG = "com.toyapp.engine.checks";
const SERVICE = "src/main/java/com/toyapp/service/OrderService.java";
const CLASSES = ["AmountPositiveCheck", "CustomerActiveCheck", "CreditLimitCheck"] as const;
type Check = (typeof CLASSES)[number];
const pathOf = (c: Check) => `${CHECKS}/${c}.java`;
const classKey = (c: Check) => `class:${pathOf(c)}#${PKG}::${c}`;
const verifyKey = (c: Check) => `method:${pathOf(c)}#${PKG}::${c}::verify`;
const CREATE_KEY = `method:${SERVICE}#com.toyapp.service::OrderService::create`;
const RULES: Record<Check, { title: string; condition: string; effect: string; needle: string }> = {
  AmountPositiveCheck: {
    title: "The amount of an order is strictly positive",
    condition: "the order amount is zero or negative",
    effect: "the order is refused with the message order.amount.positive",
    needle: "BigDecimal.ZERO",
  },
  CustomerActiveCheck: {
    title: "The customer of an order is active",
    condition: "the customer of the order is not active",
    effect: "the order is refused with the message customer.inactive",
    needle: "customers.isActive",
  },
  CreditLimitCheck: {
    title: "A credit limit is set",
    condition: "the credit limit configured for the check is zero or less",
    effect: "the order is refused with the message customer.credit.limit",
    needle: "limit <= 0",
  },
};
/** norm(x) of the functional catalog, enough for ASCII titles. */
const norm = (x: string) =>
  x
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
/** rule:{norm(scope)}:{norm(title)}, scope the method holding the condition as Class.method. */
const ruleKey = (c: Check) => `rule:${norm(`${c}.verify`)}:${norm(RULES[c].title)}`;

// ---------------------------------------------------------------------------------------------------------------
// Reading the copy: lines found in the text, never hard-coded

const lines = (text: string) => text.replaceAll("\r", "").split("\n");
/** 1-based line of the first line matching `re` at or after `from`. */
function lineOf(text: string, re: RegExp, from = 1): number {
  const i = lines(text).findIndex((l, n) => n + 1 >= from && re.test(l));
  if (i < 0) throw new Error(`no line matches ${re}`);
  return i + 1;
}
/** Lines of a member declared by `decl`, up to its closing brace at the same indentation. */
function memberLines(text: string, decl: RegExp): [number, number] {
  const start = lineOf(text, decl);
  const indent = /^\s*/.exec(lines(text)[start - 1] as string)?.[0] ?? "";
  return [start, lineOf(text, new RegExp(`^${indent}}\\s*$`), start + 1)];
}

interface Copy {
  read(path: string): string;
  write(path: string, text: string): void;
}

function copyAt(dir: string): Copy {
  return {
    read: (path) => readFileSync(join(dir, path), "utf8"),
    write: (path, text) => writeFileSync(join(dir, path), text),
  };
}

function fileNode(copy: Copy, path: string): UpsertNodeItem {
  const text = copy.read(path);
  return {
    op: "upsert_node",
    key: `file:${path}`,
    type: "file",
    attributes: { path, language: "java", content_hash: createHash("sha256").update(text, "utf8").digest("hex") },
    evidence: [{ ref: "run" }],
  };
}

function symbol(
  copy: Copy,
  kind: "class" | "method",
  path: string,
  qn: string,
  span: [number, number],
  fingerprints: boolean,
): UpsertNodeItem {
  const text = copy.read(path);
  return {
    op: "upsert_node",
    key: `${kind}:${path}#${qn}`,
    type: kind,
    attributes: {
      name: qn.split("::").pop() as string,
      qualified_name: qn,
      file_path: path,
      language: "java",
      visibility: "public",
      start_line: span[0],
      end_line: span[1],
      codegraph_id: `${kind}:${path}:${qn}:${span[0]}`,
      ...(fingerprints ? { body_hash: symbolFingerprint(text, span[0], span[1]) } : {}),
    },
    evidence: [{ ref: "run" }],
  };
}

function structural(type: "contains", source: string, target: string): UpsertLinkItem {
  return {
    op: "upsert_link",
    type,
    source: { key: source },
    target: { key: target },
    attributes: { occurrences: 1, strong_occurrences: 1 },
    evidence: [{ ref: "run" }],
  };
}

/** The reader's delta: the three check files, their classes and their verify methods when the copy still has them. */
function technicalDelta(copy: Copy, fingerprints: boolean): DeltaItem[] {
  const items: DeltaItem[] = [];
  for (const c of CLASSES) {
    const path = pathOf(c);
    const text = copy.read(path);
    items.push(fileNode(copy, path));
    items.push(symbol(copy, "class", path, `${PKG}::${c}`, memberLines(text, /^public class /), fingerprints));
    items.push(structural("contains", `file:${path}`, classKey(c)));
    if (/void verify\(/.test(text)) {
      items.push(
        symbol(copy, "method", path, `${PKG}::${c}::verify`, memberLines(text, /void verify\(/), fingerprints),
      );
      items.push(structural("contains", classKey(c), verifyKey(c)));
    }
  }
  return items;
}

function readerHeader(app: string, title: string, version: string, keep: boolean): SubmissionHeader {
  return {
    graph: `technical/${app}`,
    ontology: `technical@${version}`,
    title,
    scope: [`application:${app}`, `repository:${app}`],
    perimeter: { covers: "the three engine checks of the toy application", coverage: "partial" },
    replace_scope: "graph",
    ...(keep ? { keep_contributions: true } : {}),
    tool: { name: "codegraph", version: "1.6.2" },
    on_behalf_of: { person: "operator" },
    evidence_catalog: { run: { family: "tool", target: { uri: `codegraph://${app}?itest=freshness` } } },
  };
}

const codeEvidence = (app: string, method: string, citation: string): EvidenceSpec => ({
  family: "code",
  target: { element: { key: method, graph: `technical/${app}` } },
  citation,
});

function functionalHeader(app: string, title: string): SubmissionHeader {
  return {
    graph: `functional/${app}`,
    ontology: "functional@1.1.0",
    title,
    scope: [`application:${app}`],
    on_behalf_of: { person: "operator" },
  };
}

function implementsLink(app: string, method: string, rule: string, citation: string): UpsertLinkItem {
  return {
    op: "upsert_link",
    type: "code_implements",
    source: { key: method, graph: `technical/${app}` },
    target: { key: rule },
    evidence: [codeEvidence(app, method, citation)],
  };
}

/** The three rules of the order journey, read from the code: condition and effect, code evidence on their line. */
function rulesDelta(app: string, copy: Copy): DeltaItem[] {
  return CLASSES.flatMap((c) => {
    const citation = `${pathOf(c)}:${lineOf(copy.read(pathOf(c)), new RegExp(RULES[c].needle.replace(/[.()]/g, "\\$&")))}`;
    const r = RULES[c];
    return [
      {
        op: "upsert_node",
        key: ruleKey(c),
        type: "business_rule",
        attributes: { title: r.title, scope: `${c}.verify`, condition: r.condition, effect: r.effect },
        evidence: [codeEvidence(app, verifyKey(c), citation)],
      },
      implementsLink(app, verifyKey(c), ruleKey(c), citation),
    ] as DeltaItem[];
  });
}

/** The scripted change of step 4: one operator, one line shift, one deleted method. */
function change(copy: Copy): void {
  const amount = copy.read(pathOf("AmountPositiveCheck"));
  expect(amount).toContain("<= 0)");
  copy.write(pathOf("AmountPositiveCheck"), amount.replace("<= 0)", "< 0)"));
  const credit = lines(copy.read(pathOf("CreditLimitCheck")));
  const cls = lineOf(credit.join("\n"), /^public class /);
  copy.write(pathOf("CreditLimitCheck"), [...credit.slice(0, cls - 1), "", ...credit.slice(cls - 1)].join("\n"));
  const customer = copy.read(pathOf("CustomerActiveCheck"));
  const [start, end] = memberLines(customer, /void verify\(/);
  const all = lines(customer);
  const from = /@Override/.test(all[start - 2] as string) ? start - 1 : start;
  copy.write(pathOf("CustomerActiveCheck"), [...all.slice(0, from - 1), ...all.slice(end)].join("\n"));
}

// ---------------------------------------------------------------------------------------------------------------

type Submission = Awaited<ReturnType<typeof waitForSubmission>>;
type Row = Record<string, unknown>;

describe("code changed under a rule, contributions kept, retirement causes (KERNEL-FRESHNESS acceptance)", () => {
  let tmp: string;
  let stop: (() => Promise<void>) | null = null;
  let url: string;
  const saved: Record<string, string | undefined> = {};
  const clients = new Map<string, McpCallClient>();

  async function client(key: string): Promise<McpCallClient> {
    const known = clients.get(key);
    if (known) return known;
    const c = await createClient(url, key);
    clients.set(key, c);
    return c;
  }

  async function submit(key: string, header: SubmissionHeader, items: readonly DeltaItem[]): Promise<Submission> {
    const c = await client(key);
    const closed = await submitStream(c, header, items, 500, () => {});
    return waitForSubmission(c, closed.id, 300, 0.5);
  }

  /** Applied, after the second steward's approval when the submission was held for review. */
  async function applied(s: Submission): Promise<Submission> {
    if (s.status === "pending_review") {
      const reviewer = await client(KEYS.KANOPAI_KEY_STEWARD2);
      await reviewer.call("review_submission", {
        submission_id: s.id,
        decision: "approve",
        comment: "freshness itest",
        diff_hash: s.diff_hash ?? "",
      });
      s = await waitForSubmission(reviewer, s.id, 300, 0.5);
    }
    expect(s.status, JSON.stringify(s.diff?.validation ?? s.failure)).toBe("applied");
    return s;
  }

  async function element(ref: { id: string } | { key: string; graph: string }): Promise<ElementView> {
    return (await client(KEYS.KANOPAI_KEY_READER)).call("get_element", { ref }) as Promise<ElementView>;
  }

  async function links(graph: string, type: string): Promise<ElementView[]> {
    const c = await client(KEYS.KANOPAI_KEY_READER);
    const out = await c.call("find_elements", {
      graph_id: graph,
      kind: "link",
      type,
      include_retired: true,
      limit: 200,
    });
    return out.items as ElementView[];
  }

  async function linkBetween(graph: string, type: string, source: string, target: string): Promise<ElementView> {
    const found = (await links(graph, type)).filter(
      (l) => l.source?.natural_key === source && l.target?.natural_key === target,
    );
    expect(found, `${type} ${source} -> ${target}`).toHaveLength(1);
    return element({ id: (found[0] as ElementView).id });
  }

  async function toReview(app: string): Promise<Row[]> {
    const c = await client(KEYS.KANOPAI_KEY_READER);
    const out = (await c.call("run_view", { view: "view:to_review", parameters: { graph: `functional/${app}` } })) as {
      columns: string[];
      rows: unknown[][];
    };
    return out.rows.map((r) => Object.fromEntries(out.columns.map((col, i) => [col, r[i]])));
  }

  function copyOf(app: string): Copy {
    const dir = join(tmp, app);
    cpSync(FIXTURE, dir, { recursive: true });
    return copyAt(dir);
  }

  /** Steps 1 and 2: the first reading, then the agent's three rules. */
  async function firstReading(app: string, copy: Copy, version = "1.1.0"): Promise<Submission> {
    const r = await applied(
      await submit(
        KEYS.KANOPAI_KEY_CODEGRAPH,
        readerHeader(app, "first reading", version, true),
        technicalDelta(copy, version !== "1.0.0"),
      ),
    );
    await applied(
      await submit(KEYS.KANOPAI_KEY_AGENT, functionalHeader(app, "rules of the order journey"), rulesDelta(app, copy)),
    );
    return r;
  }

  /** Step 3, the contribution part: a method of OrderService the reader did not emit, a calls link from it to the
   * amount check, and the amount rule's code_implements link from it. */
  async function contribute(app: string, copy: Copy): Promise<void> {
    const text = copy.read(SERVICE);
    const span = memberLines(text, /public Order create\(/);
    const note: EvidenceSpec = {
      family: "inference",
      target: { uri: "kanopai://skill/correction" },
      note: "OrderService.create runs the engine transaction whose first check is AmountPositiveCheck",
    };
    const { replace_scope: _r, keep_contributions: _k, ...pure } = readerHeader(app, "corrections", "1.1.0", false);
    const c = await submit(
      KEYS.KANOPAI_KEY_AGENT,
      { ...pure, tool: { name: "kanopai-correction", version: "0.1.0" }, evidence_catalog: { note } },
      [
        {
          ...symbol(copy, "method", SERVICE, "com.toyapp.service::OrderService::create", span, false),
          evidence: [{ ref: "note" }],
        },
        {
          op: "upsert_link",
          type: "calls",
          source: { key: CREATE_KEY },
          target: { key: verifyKey("AmountPositiveCheck") },
          attributes: { occurrences: 1, strong_occurrences: 1 },
          evidence: [{ ref: "note" }],
        },
      ],
    );
    await applied(c);
    await applied(
      await submit(KEYS.KANOPAI_KEY_AGENT, functionalHeader(app, "the amount rule from OrderService"), [
        implementsLink(app, CREATE_KEY, ruleKey("AmountPositiveCheck"), `${SERVICE}:${span[0] + 2}`),
      ]),
    );
  }

  const reRead = (app: string, copy: Copy, keep: boolean) =>
    submit(
      KEYS.KANOPAI_KEY_CODEGRAPH,
      readerHeader(app, "re-read of the new release", "1.1.0", keep),
      technicalDelta(copy, true),
    );

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), "kanopai-freshness-itest-"));
    const store = await testStore();
    try {
      await resetDb(store);
    } finally {
      await store.close();
    }
    for (const [k, v] of Object.entries(KEYS)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    writeFileSync(join(tmp, "principals.yaml"), PRINCIPALS);
    writeFileSync(join(tmp, "seed.yaml"), SEED);
    const started = await serve({
      port: 0,
      instance: "itest",
      readLayerUrl: testStoreConfig().uri,
      readerUser: testStoreConfig().readerUser,
      version: "itest",
      catalogDir: join(ROOT, "catalog"),
      dataDir: join(tmp, "data"),
      principalsFile: join(tmp, "principals.yaml"),
      audiencesFile: join(ROOT, "compose", "config", "audiences.yaml"),
      seedFile: join(tmp, "seed.yaml"),
      seedPrincipal: "steward",
      seedReviewer: "steward-2",
      store: testStoreConfig(),
    });
    stop = started.stop;
    url = `http://127.0.0.1:${(started.server.address() as AddressInfo).port}/mcp`;
    await started.ctx.submissions.idle();
    const seedLines = readFileSync(join(ROOT, "compose", "config", "seed-views.ndjson"), "utf8")
      .split("\n")
      .filter((l) => l.trim() !== "")
      .map((l) => JSON.parse(l));
    await applied(await submit(KEYS.KANOPAI_KEY_STEWARD, seedLines[0].header, seedLines.slice(1)));
  }, 600_000);

  afterAll(async () => {
    for (const c of clients.values()) await c.close().catch(() => {});
    await stop?.();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(tmp, { recursive: true, force: true });
  });

  it("flags the amount rule to review, keeps the contributions and says why each element was retired", async () => {
    const app = "toyapp";
    const T = `technical/${app}`;
    const F = `functional/${app}`;
    const copy = copyOf(app);
    await firstReading(app, copy);

    // Step 3: contributions, a contrary evidence on a reader link, the explicit remove of another reader link.
    await contribute(app, copy);
    const contested = await linkBetween(
      T,
      "contains",
      `file:${pathOf("AmountPositiveCheck")}`,
      classKey("AmountPositiveCheck"),
    );
    const removed = await linkBetween(T, "contains", classKey("CreditLimitCheck"), verifyKey("CreditLimitCheck"));
    const { replace_scope: _r, keep_contributions: _k, ...pure } = readerHeader(app, "corrections 2", "1.1.0", false);
    const { evidence_catalog: _e, ...noCatalog } = pure;
    const corrections = await submit(
      KEYS.KANOPAI_KEY_AGENT,
      { ...noCatalog, tool: { name: "kanopai-correction", version: "0.1.0" } },
      [
        {
          op: "add_evidence",
          ref: { id: contested.id },
          evidence: [
            {
              family: "inference",
              polarity: "contradicts",
              target: { uri: "kanopai://skill/correction" },
              note: "the itest contests this containment",
            },
          ],
        },
        { op: "remove", ref: { id: removed.id }, reason: "the itest removes a reader link" },
      ],
    );
    expect(corrections.diff?.review.reasons).toContain("removes_other_contributors");
    await applied(corrections);
    expect((await element({ id: removed.id })).retired_cause).toBe("removed");

    // Steps 4 and 5: the scripted change and the re-read.
    change(copy);
    const r = await applied(await reRead(app, copy, true));
    const d = r.diff;
    expect(d?.to_review_elsewhere).toEqual({ total: 1, by_graph: { [F]: { owner: expect.any(String), links: 1 } } });
    // The customer rule's orphaned link and its code evidence that no longer resolves; nothing for the amount rule.
    expect(d?.breaks_elsewhere.by_graph[F]).toMatchObject({ derived: 0, orphaned: 1 });
    expect(d?.breaks_elsewhere.by_graph[F]?.evidence_unresolved).toBeGreaterThan(0);
    const broken = d?.breaks_elsewhere.sample ?? [];
    expect(broken.map((i) => i.cause)).not.toContain("code_changed");
    expect(JSON.stringify(broken)).not.toContain("AmountPositiveCheck");
    expect(d?.kept_contributions).toBe(2);
    expect(d?.removes_other_contributors).toBe(0);

    // The technical graph's version after the re-read: 1 the first reading, 2 and 3 the agent's corrections, 4 the
    // re-read (the brief's "2" counted the reader's runs only; the since version counts every applied submission).
    const READ = 4;
    const amount = await linkBetween(
      F,
      "code_implements",
      verifyKey("AmountPositiveCheck"),
      ruleKey("AmountPositiveCheck"),
    );
    expect(amount).toMatchObject({
      link_state: "derived",
      state_causes: { source: "code_changed" },
      state_since: { submission_id: r.id, graph_version: READ },
      status: "to_confirm",
    });
    expect(amount.explanation.case).toBe("code_changed_link");
    const amountRule = await element({ key: ruleKey("AmountPositiveCheck"), graph: F });
    expect(amountRule.status).toBe("to_confirm");
    expect(amountRule.explanation.case).toBe("fragile_node");

    const credit = await linkBetween(F, "code_implements", verifyKey("CreditLimitCheck"), ruleKey("CreditLimitCheck"));
    expect(credit.link_state).toBe("intact");
    const customer = await linkBetween(
      F,
      "code_implements",
      verifyKey("CustomerActiveCheck"),
      ruleKey("CustomerActiveCheck"),
    );
    expect(customer).toMatchObject({ link_state: "orphaned", status: "gap" });

    const rows = await toReview(app);
    expect(rows).toHaveLength(1);
    expect((rows[0]?.element as ViewElementRef | undefined)?.natural_key).toBe(ruleKey("AmountPositiveCheck"));
    expect(rows[0]).toMatchObject({
      code_key: verifyKey("AmountPositiveCheck"),
      since_version: READ,
      since_submission: r.id,
    });

    // The contributions and the corrections of the reader's elements.
    const contributed = await element({ key: CREATE_KEY, graph: T });
    expect(contributed).toMatchObject({ retired: false, origin: { principal: "agent" } });
    const calls = await linkBetween(T, "calls", CREATE_KEY, verifyKey("AmountPositiveCheck"));
    expect(calls).toMatchObject({ retired: false, origin: { principal: "agent" } });
    const fromContribution = await linkBetween(F, "code_implements", CREATE_KEY, ruleKey("AmountPositiveCheck"));
    expect(fromContribution.link_state).toBe("intact");
    const evidence = await (await client(KEYS.KANOPAI_KEY_READER)).call("get_evidence", { ref: { id: contested.id } });
    expect(evidence.contradicts).toHaveLength(1);
    // The documented limit: a reader link removed by hand is revived by the reader's next run.
    const revived = await element({ id: removed.id });
    expect(revived.retired).toBe(false);
    expect(revived.retired_cause).toBeUndefined();

    // Retirement causes of the method that left the code and of its own contains link.
    const gone = await element({ key: verifyKey("CustomerActiveCheck"), graph: T });
    expect(gone).toMatchObject({ retired: true, retired_cause: "replace_scope" });
    const goneLink = (await links(T, "contains")).find(
      (l) => l.target?.natural_key === verifyKey("CustomerActiveCheck"),
    );
    // Not re-submitted by the reader, the link is retired by the replace itself before its endpoint is considered.
    expect((await element({ id: goneLink?.id as string })).retired_cause).toBe("replace_scope");

    // The agent re-reads the amount check and re-submits the link with fresh code evidence: the flag clears.
    const line = lineOf(copy.read(pathOf("AmountPositiveCheck")), /BigDecimal\.ZERO/);
    await applied(
      await submit(KEYS.KANOPAI_KEY_AGENT, functionalHeader(app, "the amount rule re-read"), [
        implementsLink(
          app,
          verifyKey("AmountPositiveCheck"),
          ruleKey("AmountPositiveCheck"),
          `${pathOf("AmountPositiveCheck")}:${line}`,
        ),
      ]),
    );
    const cleared = await linkBetween(
      F,
      "code_implements",
      verifyKey("AmountPositiveCheck"),
      ruleKey("AmountPositiveCheck"),
    );
    expect(cleared.link_state).toBe("intact");
    expect(cleared.state_since).toBeUndefined();
    expect((await element({ key: ruleKey("AmountPositiveCheck"), graph: F })).status).not.toBe("to_confirm");
    expect(await toReview(app)).toEqual([]);
  }, 600_000);

  it("control 1: the same re-read without keep_contributions retires both contributions", async () => {
    const app = "toykeepless";
    const T = `technical/${app}`;
    const copy = copyOf(app);
    await firstReading(app, copy);
    await contribute(app, copy);
    change(copy);
    const r = await reRead(app, copy, false);
    expect(r.diff?.kept_contributions).toBe(0);
    expect(r.diff?.removes_other_contributors).toBe(2);
    expect(r.diff?.review.reasons).toContain("removes_other_contributors");
    await applied(r);
    expect(await element({ key: CREATE_KEY, graph: T })).toMatchObject({
      retired: true,
      retired_cause: "replace_scope",
    });
    const calls = await linkBetween(T, "calls", CREATE_KEY, verifyKey("AmountPositiveCheck"));
    expect(calls).toMatchObject({ retired: true, retired_cause: "replace_scope" });
    const fromContribution = await linkBetween(
      `functional/${app}`,
      "code_implements",
      CREATE_KEY,
      ruleKey("AmountPositiveCheck"),
    );
    expect(fromContribution.link_state).toBe("orphaned");
  }, 600_000);

  it("control 2: a graph first read at technical@1.0.0 flags nothing on its first 1.1.0 re-read", async () => {
    const app = "toyold";
    const copy = copyOf(app);
    await firstReading(app, copy, "1.0.0");
    change(copy);
    const r = await reRead(app, copy, true);
    expect(r.diff?.to_review_elsewhere.total).toBe(0);
    expect(r.diff?.review.reasons).toContain("ontology_version_change");
    await applied(r);
    const amount = await linkBetween(
      `functional/${app}`,
      "code_implements",
      verifyKey("AmountPositiveCheck"),
      ruleKey("AmountPositiveCheck"),
    );
    expect(amount.link_state).toBe("intact");
    expect(await toReview(app)).toEqual([]);
  }, 600_000);
});
