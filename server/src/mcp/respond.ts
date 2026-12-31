// JSON answers of the HTTP routes: a body with its length, and the { error: ToolError } shape of the MCP errors.
import type { IncomingMessage, ServerResponse } from "node:http";
import { DEFAULT_HINTS, type ErrorCode, type Principal, type ToolError } from "../contract/index.ts";
import type { PrincipalRegistry } from "../core/index.ts";

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(Buffer.byteLength(text)),
    ...headers,
  });
  res.end(text);
}

export function sendError(
  res: ServerResponse,
  status: number,
  code: ErrorCode,
  message: string,
  hint?: string,
  headers: Record<string, string> = {},
): void {
  const error: ToolError = { code, message, hint: hint ?? DEFAULT_HINTS[code] };
  sendJson(res, status, { error }, headers);
}

/** The key of an `Authorization: Bearer <key>` header, else undefined. */
export function bearerOf(header: string | undefined): string | undefined {
  if (header === undefined) return undefined;
  const m = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(header);
  return m?.[1];
}

/** The principal of the request's bearer key; else answers 401 (before any route logic) and returns null. */
export function authenticated(
  principals: PrincipalRegistry,
  req: IncomingMessage,
  res: ServerResponse,
): Principal | null {
  const principal = principals.authenticate(bearerOf(req.headers.authorization));
  if (principal !== null) return principal;
  req.resume();
  sendError(res, 401, "UNAUTHENTICATED", "unknown or missing API key", undefined, {
    "www-authenticate": 'Bearer realm="kanopai"',
  });
  return null;
}
