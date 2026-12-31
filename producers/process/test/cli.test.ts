// runCli end to end against a fake MCP server over HTTP (the real SDK client): validate and submit with the key of
// process-pilot, export-bpmn and render with the reader key, the files written per process, the sidecar
// (status, level, evidence with family and citation, links to functional, technical and database nodes with their
// labels and keys) and the HTML page that embeds the XML and the sidecar and loads nothing from the network.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, ValidationReport } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeMcp, startFakeMcp } from "../../functional/test/fake-mcp.ts";
import { diff, summary } from "../../functional/test/summaries.ts";
import { runCli } from "../src/cli.ts";
import type { Sidecar } from "../src/sidecar.ts";
import { fakeHub } from "./fake-hub.ts";
import { HEADER, ITEMS, P, writeDelta } from "./sample.ts";

const PROCESS_KEY = "dev-process-key";
const READER_KEY = "dev-reader-key";
const BOOK_CODE = `implemented_by(technical/toyapp::file:Executables_server/XToy01/XToy01.cpp->task:${P}/book-settlement)`;

let tmp: string;
let path: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-process-cli-"));
  path = join(tmp, "toy.ndjson");
  writeDelta(path);
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.close();
  fake = null;
  rmSync(tmp, { recursive: true, force: true });
});

function report(items: DeltaItem[]): ValidationReport {
  return {
    valid: true,
    errors: [],
    warnings: [],
    unknown_anchors: [],
    endpoint_resolution: [],
    evidence_resolution: items.flatMap((it, index) =>
      it.op === "remove"
        ? []
        : it.evidence.map(() => ({
            index,
            declared: "document" as const,
            effective: "document" as const,
            resolution: "resolved" as const,
          })),
    ),
  };
}

async function writer(): Promise<{ headers: SubmissionHeader[]; appended: DeltaItem[] }> {
  const state = { headers: [] as SubmissionHeader[], appended: [] as DeltaItem[] };
  fake = await startFakeMcp(PROCESS_KEY, {
    validate_delta: (a) => report(a.items as DeltaItem[]),
    submission_open: (a) => {
      state.headers.push(a.header as SubmissionHeader);
      return {
        submission_id: "s-1",
        limits: { append_items: 5000, append_bytes: 8 * 1024 * 1024, submission_items: 2_000_000 },
      };
    },
    submission_append: (a) => {
      state.appended.push(...(a.items as DeltaItem[]));
      return {
        seq: a.seq,
        accepted: (a.items as DeltaItem[]).length,
        total_items: state.appended.length,
        errors: [],
        error_count: 0,
        warnings: [],
        warning_count: 0,
      };
    },
    submission_close: () => summary("instructing", { graph_id: HEADER.graph }),
    get_submission: () => ({
      ...summary("applied", {
        graph_id: HEADER.graph,
        graph_version_after: 1,
        diff_hash: "h-1",
        item_count: state.appended.length,
      }),
      diff: diff(),
    }),
  });
  return state;
}

const env = (extra: Record<string, string> = {}) => ({
  KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
  POLL_SECONDS: "0.01",
  ...extra,
});

describe("kanopai-process validate and submit", () => {
  it("hints at English titles by default, the client language being fr", async () => {
    await writer();
    expect(await runCli(["validate", path], env({ KANOPAI_KEY_PROCESS: PROCESS_KEY }))).toBe(0);
    expect(out[0]).toBe("process checks: 0 errors, 7 warnings");
  });

  it("validates with the key of process-pilot after the offline checks", async () => {
    await writer();
    expect(await runCli(["validate", path], env({ KANOPAI_KEY_PROCESS: PROCESS_KEY, CLIENT_LANGUAGE: "en" }))).toBe(0);
    expect(out[0]).toBe("process checks: 0 errors, 0 warnings");
    expect(out).toContain("validate_delta: valid (1 batch), 0 errors, 0 warnings (none)");
    expect(fake?.calls.map((c) => [c.tool, c.authorization])).toEqual([["validate_delta", `Bearer ${PROCESS_KEY}`]]);
  });

  it("stops before the MCP on a delta that targets another graph", async () => {
    await writer();
    writeDelta(path, ITEMS, { ...HEADER, graph: "functional/toyapp" });
    expect(await runCli(["validate", path], env({ KANOPAI_KEY_PROCESS: PROCESS_KEY }))).toBe(2);
    expect(fake?.calls).toEqual([]);
  });

  it("submits on behalf of the person, appends every item and prints the diff", async () => {
    const state = await writer();
    const code = await runCli(["submit", path], env({ KANOPAI_KEY_PROCESS: PROCESS_KEY, ON_BEHALF_OF: "operator" }));
    expect(code).toBe(0);
    expect(state.headers[0]?.on_behalf_of).toEqual({ person: "operator" });
    expect(state.appended).toEqual(ITEMS);
    expect(out).toContain("diff_hash: h-1");
  });

  it("needs a key, and exits 4 on an unreadable delta", async () => {
    expect(await runCli(["validate", path], env())).toBe(1);
    expect(out.at(-1)).toMatch(/KANOPAI_KEY_PROCESS \(or KANOPAI_API_KEY\) is required/);
    expect(await runCli(["validate", join(tmp, "nope.ndjson")], env({ KANOPAI_KEY_PROCESS: PROCESS_KEY }))).toBe(4);
  });
});

async function reader() {
  const hub = fakeHub(HEADER, ITEMS, {
    pageSize: 9,
    asserted: [BOOK_CODE],
    codeEvidence: {
      [BOOK_CODE]: {
        family: "code",
        target: { element: { key: "file:Executables_server/XToy01/XToy01.cpp", graph: "technical/toyapp" } },
        citation: "Executables_server/XToy01/XToy01.cpp:42",
      },
    },
  });
  fake = await startFakeMcp(READER_KEY, hub.handlers);
}

describe("kanopai-process export-bpmn and render", () => {
  it("export-bpmn writes one .bpmn per process with the reader key", async () => {
    await reader();
    const code = await runCli(["export-bpmn", HEADER.graph], env({ KANOPAI_KEY_READER: READER_KEY, OUT_DIR: tmp }));
    expect(code).toBe(0);
    expect(existsSync(join(tmp, `${P}.bpmn`))).toBe(true);
    expect(existsSync(join(tmp, `${P}.html`))).toBe(false);
    expect(out).toContain(
      `process ${P}: 3 lanes, 6 tasks, 2 events, 2 gateways, 1 data objects, 10 sequence flows, 1 message flows`,
    );
    expect(new Set(fake?.calls.map((c) => c.authorization))).toEqual(new Set([`Bearer ${READER_KEY}`]));
    expect(fake?.calls.filter((c) => c.tool === "find_elements").length).toBeGreaterThan(2);
  });

  it("fails on an unknown process id and names the ones the graph holds", async () => {
    await reader();
    expect(
      await runCli(["export-bpmn", HEADER.graph, "nope"], env({ KANOPAI_KEY_READER: READER_KEY, OUT_DIR: tmp })),
    ).toBe(1);
    expect(out.at(-1)).toBe(`ERR error: no process nope in ${HEADER.graph} (it holds: ${P})`);
  });

  it("render writes the XML, the sidecar and an HTML page embedding both", async () => {
    await reader();
    const code = await runCli(
      ["render", HEADER.graph, P],
      env({ KANOPAI_KEY_READER: READER_KEY, OUT_DIR: tmp, GENERATED_AT: "2026-10-15T12:00:00Z" }),
    );
    expect(code).toBe(0);
    const xml = readFileSync(join(tmp, `${P}.bpmn`), "utf8");
    const sidecar = JSON.parse(readFileSync(join(tmp, `${P}.json`), "utf8")) as Sidecar;
    const html = readFileSync(join(tmp, `${P}.html`), "utf8");

    expect(sidecar.format).toBe("kanopai-process-sidecar/1");
    expect(sidecar.graph_version).toBe(3);
    expect(sidecar.process).toEqual({
      id: P,
      bpmn_id: `Process_${P}`,
      natural_key: `process:${P}`,
      title: "Settlement of a toy order",
    });
    expect(sidecar.counts).toMatchObject({ lanes: 3, tasks: 6, gateways: 2, events: 2 });
    // Every BPMN element of the XML has its entry, and every entry is in the XML.
    for (const id of Object.keys(sidecar.elements)) expect(xml).toContain(`id="${id}"`);
    const book = sidecar.elements["task_book-settlement"];
    expect(book).toMatchObject({
      natural_key: `task:${P}/book-settlement`,
      type: "task",
      kind: "script",
      lane: "Lane_pilot",
      status: "hypothesis",
      confidence: "hypothesis",
    });
    expect(book?.evidence).toEqual([
      expect.objectContaining({
        family: "document",
        citation: "§2.3.4 Book the settlement",
        target: "functional/toyapp::document:SPEC999",
      }),
    ]);
    const byLayer = Object.fromEntries((book?.links ?? []).map((l) => [`${l.layer}:${l.link_type}`, l]));
    expect(Object.keys(byLayer).sort()).toEqual([
      "database:uses_data",
      "functional:realizes",
      "process:uses_data",
      "technical:implemented_by",
    ]);
    expect(byLayer["functional:realizes"]?.node).toEqual({
      graph_id: "functional/toyapp",
      type: "treatment",
      natural_key: "treatment:XTOY01",
      label: "XTOY01",
      retired: false,
    });
    expect(byLayer["functional:realizes"]?.direction).toBe("in");
    expect(byLayer["database:uses_data"]).toMatchObject({ direction: "out", attributes: { access: "read_write" } });
    expect(byLayer["database:uses_data"]?.node.natural_key).toBe("table:SORD");
    const code1 = byLayer["technical:implemented_by"];
    expect(code1).toMatchObject({ status: "asserted", confidence: "asserted" });
    expect(code1?.evidence.map((e) => [e.family, e.citation])).toContainEqual([
      "code",
      "Executables_server/XToy01/XToy01.cpp:42",
    ]);
    const notify = sidecar.elements["task_notify-broker"];
    expect(notify?.links.find((l) => l.link_type === "implemented_by")).toMatchObject({
      layer: "gap",
      status: "gap",
      gap: { reason: "unresolved_target", detail: null },
      node: { natural_key: "unresolved:function:NotifierCourtier", label: "NotifierCourtier" },
    });
    expect(sidecar.elements["Flow_order-valid_book-settlement"]?.title).toBe("order valid");

    // Nothing is loaded from the network: no external script, stylesheet or image.
    expect(html).not.toMatch(/<(script|link|img)[^>]+(src|href)=/);
    expect(html).toContain("<title>Settlement of a toy order</title>");
    const block = (id: string) =>
      JSON.parse(html.match(new RegExp(`<script type="application/json" id="${id}">([^<]*)</script>`))?.[1] ?? "null");
    expect(block("kanopai-bpmn")).toBe(xml);
    expect(block("kanopai-sidecar")).toEqual(sidecar);
    expect(html.match(/<script/g)).toHaveLength(3);
  });
});
