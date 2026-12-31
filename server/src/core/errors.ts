import type { ErrorCode, ToolError } from "../contract/index.ts";
import { DEFAULT_HINTS } from "../contract/index.ts";

export class KanopaiError extends Error {
  readonly code: ErrorCode;
  readonly hint: string;
  readonly details: unknown;

  constructor(code: ErrorCode, message: string, hint?: string, details?: unknown) {
    super(message);
    this.name = "KanopaiError";
    this.code = code;
    this.hint = hint || DEFAULT_HINTS[code];
    this.details = details;
  }
}

export function isKanopaiError(e: unknown): e is KanopaiError {
  return e instanceof KanopaiError;
}

// Anything that is not a KanopaiError is a bug: its message may carry internals, so it stays in the server log.
const INTERNAL_MESSAGE = "Unexpected server error.";

/** KanopaiError -> its fields (hint defaults to DEFAULT_HINTS[code]); anything else -> INTERNAL. */
export function toToolError(e: unknown): ToolError {
  if (!isKanopaiError(e)) return { code: "INTERNAL", message: INTERNAL_MESSAGE, hint: DEFAULT_HINTS.INTERNAL };
  const out: ToolError = { code: e.code, message: e.message, hint: e.hint || DEFAULT_HINTS[e.code] };
  if (e.details !== undefined) out.details = e.details;
  return out;
}
