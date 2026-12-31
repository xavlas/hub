#!/usr/bin/env node
// Demo helper (never shipped in the zip): one MCP call against a hub folder, with the key of a principal read from
// <hub dir>/config/kanopai.env. The key is never printed. Usage:
//   node demo/ofbiz/load/mcp.ts <hub dir> <principal> <tool> '<json arguments>'
//   node demo/ofbiz/load/mcp.ts <hub dir> <principal> submit <ndjson file>   first line {"header": ...}, then the items
//   node demo/ofbiz/load/mcp.ts <hub dir> <principal> approve <submission id> review as that principal (steward-2)
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// biome-ignore lint/suspicious/noExplicitAny: untyped JSON of the MCP, read field by field
type Json = any;

export interface Args {
  hubDir: string;
  principal: string;
  tool: string;
  rest: string[];
}

export class UsageError extends Error {
  override name = "UsageError";
}

const USAGE = `usage: mcp.ts <hub dir> <principal> <tool> '<json>'
       mcp.ts <hub dir> <principal> submit <ndjson file>
       mcp.ts <hub dir> <principal> approve <submission id>`;

export function parseArgs(argv: readonly string[]): Args {
  const [hubDir, principal, tool, ...rest] = argv;
  if (!hubDir || !principal || !tool) throw new UsageError(USAGE);
  if (!/^[a-z][a-z0-9_-]*$/.test(principal) && !/^KANOPAI_KEY_[A-Z0-9_]+$/.test(principal))
    throw new UsageError(`principal "${principal}" is not a principal id (a-z, 0-9, "_", "-")`);
  if ((tool === "submit" || tool === "approve") && rest.length !== 1) throw new UsageError(USAGE);
  if (tool !== "submit" && tool !== "approve" && rest.length > 1) throw new UsageError(USAGE);
  return { hubDir: resolve(hubDir), principal, tool, rest };
}

/** The JSON arguments of a tool call; absent means none. */
export function parseToolArguments(text: string | undefined): Record<string, unknown> {
  if (text === undefined || text.trim() === "") return {};
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw new UsageError(`the arguments are not JSON: ${(e as Error).message}`);
  }
  if (typeof v !== "object" || v === null || Array.isArray(v))
    throw new UsageError("the arguments must be a JSON object");
  return v as Record<string, unknown>;
}

export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0] as string))
      value = value.slice(1, -1);
    out[line.slice(0, eq).trim()] = value;
  }
  return out;
}

/** The key variable of a principal: api_key_env of config/principals.yaml, else KANOPAI_KEY_<ID without hyphens>. */
export function keyVariable(principal: string, principalsYaml: string | null): string {
  if (principal.startsWith("KANOPAI_KEY_")) return principal;
  if (principalsYaml !== null) {
    const lines = principalsYaml.split(/\r?\n/);
    const start = lines.findIndex((l) => new RegExp(`^\\s*-\\s*id:\\s*["']?${principal}["']?\\s*(#.*)?$`).test(l));
    if (start >= 0) {
      for (let i = start + 1; i < lines.length; i++) {
        const l = lines[i] as string;
        if (/^\s*-\s*id:/.test(l)) break;
        const m = /^\s*api_key_env:\s*["']?([A-Z0-9_]+)["']?/.exec(l);
        if (m) return m[1] as string;
      }
    }
  }
  return `KANOPAI_KEY_${principal.toUpperCase().replaceAll("-", "")}`;
}

export interface Hub {
  url: string;
  key: string;
}

export function loadHub(hubDir: string, principal: string): Hub {
  const envFile = join(hubDir, "config", "kanopai.env");
  if (!existsSync(envFile)) throw new UsageError(`${envFile} does not exist: is <hub dir> an unzipped, started hub?`);
  const kv = parseEnv(readFileSync(envFile, "utf8"));
  const principals = join(hubDir, "config", "principals.yaml");
  const variable = keyVariable(principal, existsSync(principals) ? readFileSync(principals, "utf8") : null);
  const key = kv[variable];
  if (!key) throw new UsageError(`${variable} is not set in ${envFile}`);
  const bind = kv.KANOPAI_BIND_ADDRESS && kv.KANOPAI_BIND_ADDRESS !== "0.0.0.0" ? kv.KANOPAI_BIND_ADDRESS : "127.0.0.1";
  return { url: `http://${bind}:${kv.KANOPAI_PORT ?? "3000"}/mcp`, key };
}

export class McpError extends Error {
  readonly code: string;
  constructor(tool: string, code: string, message: string) {
    super(`${tool}: ${code}: ${message}`);
    this.name = "McpError";
    this.code = code;
  }
}

/** One stateless JSON-RPC tools/call: the structured result, or McpError. */
export async function mcpCall(hub: Hub, tool: string, args: Record<string, unknown>): Promise<Json> {
  const res = await fetch(hub.url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${hub.key}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
    signal: AbortSignal.timeout(300_000),
  });
  const text = await res.text();
  if (!res.ok)
    throw new McpError(tool, res.status === 401 ? "UNAUTHENTICATED" : `HTTP_${res.status}`, text.slice(0, 500));
  const json = text.trimStart().startsWith("{")
    ? JSON.parse(text)
    : JSON.parse(
        text
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5))
          .join(""),
      );
  if (json.error) throw new McpError(tool, "RPC", JSON.stringify(json.error));
  const result = json.result ?? {};
  if (result.isError) {
    const raw: string = result.content?.[0]?.text ?? "";
    let code = "ERROR";
    let message = raw;
    try {
      const e = JSON.parse(raw);
      const err = e.error ?? e;
      code = err.code ?? code;
      message = err.message ?? raw;
    } catch {
      // not JSON: keep the raw text
    }
    throw new McpError(tool, code, message);
  }
  return result.structuredContent ?? JSON.parse(result.content?.[0]?.text ?? "{}");
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The header and the items of an NDJSON delta whose first line is {"header": ...}. */
export function parseDelta(text: string, file = "delta"): { header: Record<string, unknown>; items: unknown[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  const first = lines[0] === undefined ? undefined : (JSON.parse(lines[0]) as { header?: Record<string, unknown> });
  if (!first?.header) throw new UsageError(`${file}: the first line is not {"header": ...}`);
  return { header: first.header, items: lines.slice(1).map((l) => JSON.parse(l)) };
}

const SETTLED = new Set(["invalid", "pending_review", "applied", "rejected", "withdrawn", "failed"]);

async function waitSettled(hub: Hub, id: string, timeoutMs: number): Promise<Json> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const s = await mcpCall(hub, "get_submission", { submission_id: id });
    if (SETTLED.has(s.status)) return s;
    if (Date.now() > deadline) throw new McpError("get_submission", "TIMEOUT", `${id} still ${s.status}`);
    await sleep(1000);
  }
}

/** Opens, appends (seq from 0, chunks of 500 items), closes, then polls the instruction until it settles. */
export async function submitFile(hub: Hub, file: string): Promise<Json> {
  const { header, items } = parseDelta(readFileSync(file, "utf8"), file);
  const opened = await mcpCall(hub, "submission_open", { header });
  const id: string = opened.submission_id;
  for (let seq = 0, i = 0; i < items.length; seq++, i += 500)
    await mcpCall(hub, "submission_append", { submission_id: id, seq, items: items.slice(i, i + 500) });
  await mcpCall(hub, "submission_close", { submission_id: id });
  const s = await waitSettled(hub, id, 600_000);
  return { submission_id: id, items: items.length, status: s.status, diff_hash: s.diff_hash, failure: s.failure };
}

/** Approves a pending_review submission with the diff_hash read just before, then waits for the apply. */
export async function approve(hub: Hub, id: string): Promise<Json> {
  let s = await waitSettled(hub, id, 600_000);
  for (let attempt = 0; s.status === "pending_review" && attempt < 3; attempt++) {
    await mcpCall(hub, "review_submission", {
      submission_id: id,
      decision: "approve",
      comment: "ofbiz demo load",
      ...(s.diff_hash ? { diff_hash: s.diff_hash } : {}),
    });
    s = await waitSettled(hub, id, 600_000);
  }
  return { submission_id: id, status: s.status, failure: s.failure };
}

/** Exit code of a command: submit 0 applied, 3 pending_review; approve 0 applied; anything else 1. */
export function exitCodeOf(tool: string, status: string | undefined): number {
  if (tool !== "submit" && tool !== "approve") return 0;
  if (status === "applied") return 0;
  if (tool === "submit" && status === "pending_review") return 3;
  return 1;
}

export async function run(argv: readonly string[]): Promise<number> {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    console.error((e as Error).message);
    return 2;
  }
  try {
    const hub = loadHub(args.hubDir, args.principal);
    let out: Json;
    if (args.tool === "submit") out = await submitFile(hub, resolve(args.rest[0] as string));
    else if (args.tool === "approve") out = await approve(hub, args.rest[0] as string);
    else out = await mcpCall(hub, args.tool, parseToolArguments(args.rest[0]));
    console.log(JSON.stringify(out));
    return exitCodeOf(args.tool, out.status);
  } catch (e) {
    console.error((e as Error).message);
    return e instanceof UsageError ? 2 : 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await run(process.argv.slice(2));
}
