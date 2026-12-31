// The MCP client of the browser: JSON-RPC tools/call over fetch on POST /mcp (the server is stateless and answers
// tools/call without an initialize), typed on the contract of server/src/contract. The person key comes from
// sessionStorage. Every failure becomes a KanopaiError with the hub's code and hint.
import {
  DEFAULT_HINTS,
  type ErrorCode,
  type ToolInputs,
  type ToolName,
  type ToolOutputs,
} from "@kanopai/server/contract";
import { keyRejected, readKey } from "./key.ts";
import { bounded } from "./limits.ts";

/** NETWORK: the hub did not answer; PROTOCOL: it answered something that is not a KanopAI answer. */
export type KanopaiErrorCode = ErrorCode | "NETWORK" | "PROTOCOL";

export class KanopaiError extends Error {
  readonly code: KanopaiErrorCode;
  readonly hint: string;
  readonly status: number | null;
  readonly details: unknown;
  constructor(code: KanopaiErrorCode, message: string, hint: string, status: number | null = null, details?: unknown) {
    super(message);
    this.name = "KanopaiError";
    this.code = code;
    this.hint = hint;
    this.status = status;
    this.details = details;
  }
}

const NETWORK_HINT = "Le hub ne répond pas : vérifier qu'il tourne (GET /health) et l'adresse ouverte.";
const PROTOCOL_HINT = "Le hub a répondu dans un format inattendu : vérifier que /mcp est bien un hub KanopAI.";

let origin = "";

/** Where the hub is: "" in the browser (same origin, the build is served under /app), a full URL in the tests. */
export function setHubOrigin(url: string): void {
  origin = url.replace(/\/+$/, "");
}

export function hubUrl(path: string): string {
  return `${origin}${path}`;
}

/** Headers of an authenticated request: the key given, else the stored one. */
export function authHeaders(key?: string): Record<string, string> {
  const k = key ?? readKey();
  return k === null ? {} : { Authorization: `Bearer ${k}` };
}

interface ToolErrorBody {
  error?: { code?: string; message?: string; hint?: string; details?: unknown };
}

function knownError(body: ToolErrorBody | undefined, status: number | null): KanopaiError | null {
  const e = body?.error;
  if (e === undefined || typeof e.code !== "string") return null;
  const code = e.code as ErrorCode;
  return new KanopaiError(code, e.message ?? code, e.hint ?? DEFAULT_HINTS[code] ?? "", status, e.details);
}

/** A non-2xx HTTP answer of the hub ({"error": {code, message, hint}}) as a KanopaiError. */
export async function httpError(res: Response): Promise<KanopaiError> {
  let body: ToolErrorBody | undefined;
  try {
    body = (await res.json()) as ToolErrorBody;
  } catch {
    body = undefined;
  }
  const err =
    knownError(body, res.status) ??
    new KanopaiError(
      res.status === 401 ? "UNAUTHENTICATED" : res.status === 404 ? "NOT_FOUND" : "PROTOCOL",
      `HTTP ${res.status}`,
      res.status === 401 ? DEFAULT_HINTS.UNAUTHENTICATED : PROTOCOL_HINT,
      res.status,
    );
  if (err.code === "UNAUTHENTICATED") keyRejected();
  return err;
}

/** fetch with the network failure as a KanopaiError. */
export async function hubFetch(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(hubUrl(path), init);
  } catch (e) {
    throw new KanopaiError("NETWORK", e instanceof Error ? e.message : String(e), NETWORK_HINT);
  }
}

interface JsonRpcAnswer {
  id?: number | string | null;
  result?: { content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean };
  error?: { code: number; message: string; data?: unknown };
}

/** The server answers JSON (enableJsonResponse); an SSE answer is read too, in case a proxy or a version switches. */
async function readAnswer(res: Response, id: number): Promise<JsonRpcAnswer> {
  const text = await res.text();
  const type = res.headers.get("content-type") ?? "";
  try {
    if (!type.includes("text/event-stream")) return JSON.parse(text) as JsonRpcAnswer;
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const message = JSON.parse(line.slice(5).trim()) as JsonRpcAnswer;
      if (message.id === id) return message;
    }
  } catch {
    // falls through to the protocol error
  }
  throw new KanopaiError("PROTOCOL", `unreadable answer (${type || "no content type"})`, PROTOCOL_HINT, res.status);
}

function toolError(result: NonNullable<JsonRpcAnswer["result"]>): KanopaiError {
  const text = result.content?.find((c) => c.type === "text")?.text ?? "";
  try {
    const known = knownError(JSON.parse(text) as ToolErrorBody, null);
    if (known !== null) return known;
  } catch {
    // not JSON: the SDK's own message for arguments that do not match the input schema, or an unknown tool
  }
  return new KanopaiError("INVALID_ARGUMENT", text || "the tool call failed", DEFAULT_HINTS.INVALID_ARGUMENT);
}

let nextId = 1;

/**
 * Calls one MCP tool. `key` overrides the stored key (the key gate checks a key before storing it). A refused key
 * clears the stored one and wakes the key gate.
 */
export async function call<N extends ToolName>(
  name: N,
  args: ToolInputs[N],
  opts: { key?: string; signal?: AbortSignal } = {},
): Promise<ToolOutputs[N]> {
  const id = nextId++;
  const res = await hubFetch("/mcp", {
    method: "POST",
    headers: {
      ...authHeaders(opts.key),
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: bounded(name, args) },
    }),
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  if (!res.ok) throw await httpError(res);
  const answer = await readAnswer(res, id);
  if (answer.error !== undefined) {
    throw new KanopaiError("INVALID_ARGUMENT", answer.error.message, DEFAULT_HINTS.INVALID_ARGUMENT, res.status);
  }
  const result = answer.result;
  if (result === undefined) throw new KanopaiError("PROTOCOL", "answer without result", PROTOCOL_HINT, res.status);
  if (result.isError === true) {
    const err = toolError(result);
    if (err.code === "UNAUTHENTICATED") keyRejected();
    throw err;
  }
  if (result.structuredContent !== undefined) return result.structuredContent as ToolOutputs[N];
  const text = result.content?.find((c) => c.type === "text")?.text;
  if (text === undefined) throw new KanopaiError("PROTOCOL", "answer without content", PROTOCOL_HINT, res.status);
  return JSON.parse(text) as ToolOutputs[N];
}
