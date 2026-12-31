// MCP client of the producer: SDK Client over Streamable HTTP with a bearer key (DESIGN.md 6.1). Copied from
// producers/database/src/client.ts, itself a copy of the CodeGraph producer's (the client is copied, the contract is shared).
import type { ErrorCode, ToolError, ToolInputs, ToolName, ToolOutputs } from "@kanopai/server/contract";
import { DEFAULT_HINTS, ERROR_CODES } from "@kanopai/server/contract";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export interface McpCallClient {
  call<N extends ToolName>(tool: N, args: ToolInputs[N]): Promise<ToolOutputs[N]>;
  close(): Promise<void>;
}

/** A tool answered with isError (or the HTTP layer refused the call): the ToolError of DESIGN.md 6.1. */
export class ToolCallError extends Error {
  readonly tool: string;
  readonly error: ToolError;
  constructor(tool: string, error: ToolError) {
    super(`${tool}: ${error.code}: ${error.message}${error.hint ? ` (hint: ${error.hint})` : ""}`);
    this.name = "ToolCallError";
    this.tool = tool;
    this.error = error;
  }
  get code(): ErrorCode {
    return this.error.code;
  }
}

/** Calls can wait on the server's submit (30 s) or on a large append; long operations are polled, never streamed. */
const CALL_TIMEOUT_MS = 300_000;

function isErrorCode(v: unknown): v is ErrorCode {
  return typeof v === "string" && (ERROR_CODES as readonly string[]).includes(v);
}

function asToolError(v: unknown): ToolError | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!isErrorCode(o.code)) return null;
  return {
    code: o.code,
    message: typeof o.message === "string" ? o.message : "",
    hint: typeof o.hint === "string" ? o.hint : DEFAULT_HINTS[o.code],
    ...(o.details === undefined ? {} : { details: o.details }),
  };
}

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((c) =>
      typeof c === "object" && c !== null && (c as { type?: unknown }).type === "text"
        ? String((c as { text?: unknown }).text)
        : "",
    )
    .join("");
}

/** The ToolError of an isError result: structuredContent.error, else the JSON text, else the SDK's own message. */
export function toolErrorOf(result: { structuredContent?: unknown; content?: unknown }): ToolError {
  const structured = asToolError((result.structuredContent as { error?: unknown } | undefined)?.error);
  if (structured) return structured;
  const text = textOf(result.content);
  try {
    const parsed = JSON.parse(text) as { error?: unknown };
    const fromText = asToolError(parsed.error ?? parsed);
    if (fromText) return fromText;
  } catch {
    // The SDK rejects input that fails the tool's schema with a plain text message.
  }
  const invalid = /validation|invalid/i.test(text);
  const code: ErrorCode = invalid ? "INVALID_ARGUMENT" : "INTERNAL";
  return { code, message: text || "tool error without a message", hint: DEFAULT_HINTS[code] };
}

/** HTTP refusals before MCP (401 unknown key, 413 body too large): the server's JSON error when it sent one. */
function httpError(tool: string, e: unknown): never {
  if (!(e instanceof StreamableHTTPError) || e.code === undefined || e.code < 400 || e.code >= 500) throw e;
  let error: ToolError | null = null;
  try {
    const parsed = JSON.parse(e.message.replace(/^[^{]*/, "")) as { error?: unknown };
    error = asToolError(parsed.error);
  } catch {
    error = null;
  }
  if (error === null) {
    const code: ErrorCode = e.code === 401 ? "UNAUTHENTICATED" : e.code === 403 ? "FORBIDDEN" : "INVALID_ARGUMENT";
    error = { code, message: `HTTP ${e.code}: ${e.message}`, hint: DEFAULT_HINTS[code] };
  }
  throw new ToolCallError(tool, error);
}

/** SDK Client + StreamableHTTPClientTransport with Authorization: Bearer; throws on isError with the ToolError. */
export async function createClient(url: string, apiKey: string): Promise<McpCallClient> {
  const client = new Client({ name: "kanopai-producer-data-access", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${apiKey}` } },
  });
  try {
    await client.connect(transport);
  } catch (e) {
    await client.close().catch(() => undefined);
    httpError("initialize", e);
  }
  return {
    async call<N extends ToolName>(tool: N, args: ToolInputs[N]): Promise<ToolOutputs[N]> {
      let result: { isError?: unknown; structuredContent?: unknown; content?: unknown };
      try {
        result = (await client.callTool({ name: tool, arguments: args as Record<string, unknown> }, undefined, {
          timeout: CALL_TIMEOUT_MS,
        })) as typeof result;
      } catch (e) {
        httpError(tool, e);
      }
      if (result.isError) throw new ToolCallError(tool, toolErrorOf(result));
      if (result.structuredContent !== undefined) return result.structuredContent as ToolOutputs[N];
      return JSON.parse(textOf(result.content)) as ToolOutputs[N];
    },
    close: () => client.close(),
  };
}
