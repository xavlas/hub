// Smoke test of an unzipped field folder (docs/DELIVERY-BRIEF.md 4), the one GitHub Actions runs on each platform:
//   node scripts/package/smoke.ts <unzipped-dir> [--port 3001 --bolt-port 7688 --http-port 7475] [--sample <dir>]
// One line per check; the hub is always stopped at the end, and the exit code is 1 when a check failed.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const WIN = process.platform === "win32";

// biome-ignore lint/suspicious/noExplicitAny: untyped JSON of the MCP, read field by field
type Json = any;

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: {
    port: { type: "string", default: "3001" },
    "bolt-port": { type: "string", default: "7688" },
    "http-port": { type: "string", default: "7475" },
    sample: { type: "string" },
  },
  allowPositionals: true,
  strict: true,
});
const dirArg = positionals[0];
if (!dirArg) {
  console.error(
    "usage: node scripts/package/smoke.ts <unzipped-dir> [--port N --bolt-port N --http-port N] [--sample <dir>]",
  );
  process.exit(2);
}
const dir = resolve(dirArg);
const port = values.port as string;
const results: { check: string; ok: boolean; detail: string }[] = [];

function report(check: string, ok: boolean, detail = ""): void {
  results.push({ check, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${check}${detail ? `: ${detail}` : ""}`);
}

/**
 * Runs the launcher through its wrapper, the way a consultant does. On Windows the bundled node.exe runs the launcher
 * directly (cmd.exe quoting of arbitrary arguments is fragile); the wrapper itself is checked once with "help".
 */
function kanopai(args: string[], timeoutMs = 600_000): { status: number; out: string; ms: number } {
  const started = Date.now();
  const r = WIN
    ? spawnSync(join(dir, "runtime", "node", "node.exe"), [join(dir, "bin", "kanopai.ts"), ...args], {
        cwd: dir,
        encoding: "utf8",
        timeout: timeoutMs,
      })
    : spawnSync(join(dir, "kanopai.sh"), args, { cwd: dir, encoding: "utf8", timeout: timeoutMs });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  return { status: r.status ?? 1, out, ms: Date.now() - started };
}

function env(): Record<string, string> {
  const out: Record<string, string> = {};
  const file = join(dir, "config", "kanopai.env");
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m) out[m[1] as string] = (m[2] as string).trim();
  }
  return out;
}

async function mcp(key: string, tool: string, args: Record<string, unknown>): Promise<Json> {
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
  });
  if (!res.ok) throw new Error(`${tool}: HTTP ${res.status}`);
  const json = (await res.json()) as { result?: { isError?: boolean; structuredContent?: unknown; content?: unknown } };
  if (json.result?.isError) throw new Error(`${tool}: ${JSON.stringify(json.result.content)}`);
  return json.result?.structuredContent;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function pids(): number[] {
  return ["server", "neo4j"]
    .map((n) => join(dir, "data", "run", `${n}.pid`))
    .filter((f) => existsSync(f))
    .map((f) => Number.parseInt(readFileSync(f, "utf8"), 10))
    .filter((p) => Number.isInteger(p));
}

async function main(): Promise<void> {
  report("folder", existsSync(join(dir, WIN ? "kanopai.cmd" : "kanopai.sh")), dir);
  const help = WIN
    ? spawnSync("cmd.exe", ["/d", "/c", "kanopai.cmd", "help"], { cwd: dir, encoding: "utf8" })
    : spawnSync(join(dir, "kanopai.sh"), ["help"], { cwd: dir, encoding: "utf8" });
  report("wrapper runs the launcher", help.status === 0 && (help.stdout ?? "").includes("usage: kanopai"));
  const start = kanopai([
    "start",
    "--port",
    port,
    "--bolt-port",
    values["bolt-port"] as string,
    "--http-port",
    values["http-port"] as string,
  ]);
  report("kanopai start", start.status === 0, `${(start.ms / 1000).toFixed(1)} s`);
  if (start.status !== 0) {
    console.log(start.out);
    return;
  }
  const running = pids();
  report("two processes", running.length === 2 && running.every(alive), running.join(", "));
  const health = await fetch(`http://127.0.0.1:${port}/health`).then(
    (r) => r.status,
    () => 0,
  );
  report("GET /health", health === 200, String(health));
  const kv = env();
  const steward = kv.KANOPAI_KEY_STEWARD ?? "";
  report(
    "generated keys",
    steward.length >= 32 && !/dev-/.test(readFileSync(join(dir, "config", "kanopai.env"), "utf8")),
  );
  const who = await mcp(steward, "whoami", {}).catch((e: Error) => ({ error: e.message }));
  report("whoami (steward key)", who?.principal?.id === "steward", who?.principal?.id ?? who?.error);
  const app = await fetch(`http://127.0.0.1:${port}/app`).then(
    (r) => r.status,
    () => 0,
  );
  report("GET /app", app === 200, String(app));

  if (values.sample) {
    const add = kanopai(["app", "add", "sample"]);
    report("kanopai app add sample", add.status === 0, add.status === 0 ? "" : add.out.slice(-800));
    const index = kanopai(["index", resolve(values.sample)]);
    report(
      "kanopai index",
      index.status === 0,
      `${(index.ms / 1000).toFixed(1)} s${index.status === 0 ? "" : index.out.slice(-800)}`,
    );
    const submit = kanopai(["submit"]);
    report("kanopai submit", submit.status === 0, `${(submit.ms / 1000).toFixed(1)} s, exit ${submit.status}`);
    if (submit.status !== 0) console.log(submit.out.slice(-2000));
    const graph = await mcp(kv.KANOPAI_KEY_READER ?? "", "get_graph", { graph_id: "technical/sample" }).catch(
      (e: Error) => ({ error: e.message }),
    );
    report(
      "technical/sample applied",
      typeof graph?.version === "number" && graph.version >= 1,
      graph?.counts ? `version ${graph.version}, ${JSON.stringify(graph.counts)}` : graph?.error,
    );
  }

  // Reads never scan the whole hub: the sample's anchor, else the governance graph the catalog sync creates.
  const partition = values.sample ? { anchor_id: "application:sample" } : { graph_id: "governance" };
  const pending = await mcp(kv.KANOPAI_KEY_OPERATOR ?? "", "list_pending_decisions", { ...partition, limit: 5 }).catch(
    (e: Error) => ({ error: e.message }),
  );
  report(
    "list_pending_decisions",
    Array.isArray(pending?.items),
    pending?.counts ? `total ${pending.counts.total}` : pending?.error,
  );
  const status = kanopai(["status"]);
  report("kanopai status", status.status === 0, status.out.split(/\r?\n/).find((l) => l.startsWith("graphs")) ?? "");
}

try {
  await main();
} catch (e) {
  report("unexpected error", false, (e as Error).message);
} finally {
  const before = pids();
  const stop = kanopai(["stop"], 180_000);
  report("kanopai stop", stop.status === 0, `${(stop.ms / 1000).toFixed(1)} s`);
  await new Promise((r) => setTimeout(r, 2000));
  const left = before.filter(alive);
  report(
    "no process left",
    left.length === 0,
    left.length ? `alive: ${left.join(", ")}` : `checked ${before.join(", ")}`,
  );
  const failed = results.filter((r) => !r.ok);
  console.log(failed.length === 0 ? `smoke: ${results.length} checks passed` : `smoke: ${failed.length} checks failed`);
  process.exitCode = failed.length === 0 ? 0 : 1;
}
