// CLI of the process producer (src/main.ts). validate and submit check a delta written by an agent run and hand it
// to the generic CLI of producers/functional (validate_delta, then open, append, close, poll, diff), as principal
// process-pilot. export-bpmn and render read a process graph through the MCP with the reader key and write,
// per process, the BPMN 2.0 XML, the JSON sidecar and the standalone HTML page.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { toBpmn } from "@kanopai/bpmn";
import { createClient, DeltaFileError, readDelta, runCli as runFunctionalCli } from "@kanopai/producer-functional";
import { checkProcessDelta } from "./checks.ts";
import { processesOf, readGraph } from "./read.ts";
import { renderHtml } from "./render.ts";
import { buildSidecar } from "./sidecar.ts";

export const EXIT = { ok: 0, failure: 1, invalid: 2, pendingReview: 3, unreadableInput: 4 } as const;
export const TOOL = { name: "kanopai-process", version: "0.1.0" } as const;

/** Default output root: producers/process/runs/ (git-ignored: the pages hold client process text). */
export const RUNS = fileURLToPath(new URL("../runs/", import.meta.url));

const USAGE = `usage: kanopai-process <command> <argument> [process id]
  validate <delta.ndjson>     offline process checks (header, lanes, flows, sourcing), then validate_delta
  submit <delta.ndjson>       validate, then open, append, close, poll and print the diff (exit 3: pending review)
  export-bpmn <graph id> [p]  BPMN 2.0 XML with BPMN DI of every process of the graph (or of process p)
  render <graph id> [p]       the XML, the JSON sidecar and a standalone HTML viewer per process
Files go to OUT_DIR, by default producers/process/runs/<graph id>/: <process id>.bpmn, .json, .html.
environment: KANOPAI_MCP_URL (http://localhost:3000/mcp); KANOPAI_KEY_PROCESS (validate, submit: principal
  process-pilot) or KANOPAI_KEY_READER (export-bpmn, render); KANOPAI_API_KEY overrides both (the workshop
  submits as a person); ON_BEHALF_OF, CHUNK_SIZE, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS, DIFF_FILE as for
  producers/functional; OUT_DIR; CLIENT_LANGUAGE (fr)
exit codes: 0 valid, applied or written, 2 validation errors or invalid, 3 pending_review, 4 delta file
  unreadable, 1 anything else`;

type Env = Readonly<Record<string, string | undefined>>;

const nonEmpty = (v: string | undefined) => (v === undefined || v.trim() === "" ? null : v.trim());

function keyFor(env: Env, own: "KANOPAI_KEY_PROCESS" | "KANOPAI_KEY_READER"): string | null {
  return nonEmpty(env.KANOPAI_API_KEY) ?? nonEmpty(env[own]);
}

async function deltaCommand(command: "validate" | "submit", path: string, env: Env): Promise<number> {
  const key = keyFor(env, "KANOPAI_KEY_PROCESS");
  if (key === null) {
    console.error(`error: KANOPAI_KEY_PROCESS (or KANOPAI_API_KEY) is required by the ${command} command`);
    return EXIT.failure;
  }
  let check: ReturnType<typeof checkProcessDelta>;
  try {
    check = checkProcessDelta(readDelta(path), { language: nonEmpty(env.CLIENT_LANGUAGE) ?? "fr" });
  } catch (e) {
    console.error(`error: ${(e as Error).message}`);
    return e instanceof DeltaFileError ? EXIT.unreadableInput : EXIT.failure;
  }
  console.log(`process checks: ${check.errors.length} errors, ${check.warnings.length} warnings`);
  for (const e of check.errors) console.log(`  error ${e}`);
  for (const w of check.warnings) console.log(`  warning ${w}`);
  if (check.errors.length > 0) return EXIT.invalid;
  return runFunctionalCli([command, path], { ...env, KANOPAI_API_KEY: key });
}

async function graphCommand(command: "export-bpmn" | "render", graphId: string, only: string | undefined, env: Env) {
  const key = keyFor(env, "KANOPAI_KEY_READER");
  if (key === null) {
    console.error(`error: KANOPAI_KEY_READER (or KANOPAI_API_KEY) is required by the ${command} command`);
    return EXIT.failure;
  }
  const url = nonEmpty(env.KANOPAI_MCP_URL) ?? "http://localhost:3000/mcp";
  const outDir = resolve(nonEmpty(env.OUT_DIR) ?? join(RUNS, graphId));
  const client = await createClient(url, key);
  try {
    const read = await readGraph(client, graphId);
    const all = processesOf(read);
    const processes = only === undefined ? all : all.filter((p) => p.id === only);
    if (processes.length === 0) {
      console.error(
        `error: ${only === undefined ? `${graphId} holds no process` : `no process ${only} in ${graphId} (it holds: ${all.map((p) => p.id).join(", ") || "none"})`}`,
      );
      return EXIT.failure;
    }
    console.log(`${graphId} version ${read.graphVersion}: ${read.nodes.length} nodes, ${read.links.length} links`);
    mkdirSync(outDir, { recursive: true });
    const generatedAt = nonEmpty(env.GENERATED_AT) ?? new Date().toISOString();
    for (const p of processes) {
      const bpmn = toBpmn(p, graphId, TOOL);
      const base = join(outDir, p.id);
      writeFileSync(`${base}.bpmn`, bpmn.xml);
      const written = [`${base}.bpmn`];
      if (command === "render") {
        const sidecar = buildSidecar(read, p, bpmn.bpmnIds, generatedAt, TOOL);
        writeFileSync(`${base}.json`, `${JSON.stringify(sidecar, null, 2)}\n`);
        writeFileSync(`${base}.html`, renderHtml(bpmn.xml, sidecar));
        written.push(`${base}.json`, `${base}.html`);
      }
      const count = (t: string) => p.flowNodes.filter((n) => n.type === t).length;
      console.log(
        `process ${p.id}: ${p.lanes.length} lanes, ${count("task")} tasks, ${count("event")} events, ` +
          `${count("gateway")} gateways, ${p.dataObjects.length} data objects, ${p.sequenceFlows.length} sequence flows, ` +
          `${p.messageFlows.length} message flows`,
      );
      for (const f of written) console.log(`  wrote ${f}`);
    }
    return EXIT.ok;
  } finally {
    await client.close();
  }
}

/** CLI entry (src/main.ts). Returns the exit code. */
export async function runCli(argv: readonly string[], env: Env): Promise<number> {
  const [command, arg, only] = argv;
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(USAGE);
    return EXIT.ok;
  }
  const known = ["validate", "submit", "export-bpmn", "render"];
  if (command === undefined || !known.includes(command) || arg === undefined) {
    console.error(
      command === undefined || known.includes(command) ? USAGE : `unknown command ${JSON.stringify(command)}\n${USAGE}`,
    );
    return EXIT.failure;
  }
  try {
    if (command === "validate" || command === "submit") return await deltaCommand(command, arg, env);
    return await graphCommand(command as "export-bpmn" | "render", arg, only, env);
  } catch (e) {
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    return EXIT.failure;
  }
}
