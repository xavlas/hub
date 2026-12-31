import { DEFAULT_HINTS, ERROR_CODES, type ErrorCode, type ToolError } from "../contract/index.ts";

/** An error raised by the MCP layer itself (argument checks the zod schemas cannot express). */
export class McpToolError extends Error {
  readonly code: ErrorCode;
  readonly hint: string;
  readonly details: unknown;
  constructor(code: ErrorCode, message: string, hint?: string, details?: unknown) {
    super(message);
    this.name = "McpToolError";
    this.code = code;
    this.hint = hint ?? DEFAULT_HINTS[code];
    this.details = details;
  }
}

const CODES: ReadonlySet<string> = new Set(ERROR_CODES);

function isCodedError(e: unknown): e is Error & { code: ErrorCode; hint?: unknown; details?: unknown } {
  if (!(e instanceof Error)) return false;
  const code = (e as unknown as { code?: unknown }).code;
  return typeof code === "string" && CODES.has(code);
}

/**
 * Maps anything thrown by a tool to a ToolError. Errors carrying a code of ERROR_CODES (KanopaiError of M1 and
 * McpToolError) keep their fields, the hint defaulting to DEFAULT_HINTS; anything else is INTERNAL. Duck-typed so
 * that this layer does not depend on the error class identity of another module.
 */
export function toolErrorOf(e: unknown): ToolError {
  if (isCodedError(e)) {
    const hint = typeof e.hint === "string" && e.hint.length > 0 ? e.hint : DEFAULT_HINTS[e.code];
    const out: ToolError = { code: e.code, message: e.message, hint };
    if (e.details !== undefined) out.details = e.details;
    return out;
  }
  const message = e instanceof Error ? e.message : String(e);
  return {
    code: "INTERNAL",
    message: `Unexpected server error: ${message.slice(0, 500)}`,
    hint: DEFAULT_HINTS.INTERNAL,
  };
}
