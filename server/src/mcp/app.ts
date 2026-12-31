// The /app routes of docs/FRONTEND-BUILD-BRIEF.md: the frontend's static build, the bounded code excerpt
// (GET /app/source) and the client branding (GET /app/branding, GET /app/branding/logo). Nothing else of the pages
// lives in the server: the browser talks to POST /mcp directly.
import { createReadStream } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, extname, join, sep } from "node:path";
import { createInterface } from "node:readline";
import { parse } from "yaml";
import { z } from "zod";
import { runRead, type Store } from "../store/index.ts";
import { REPO_ROOT } from "./config.ts";
import { errorData, log } from "./log.ts";
import { authenticated, sendError, sendJson } from "./respond.ts";
import type { AppContext } from "./types.ts";

/** The most lines one GET /app/source answers. */
export const SOURCE_MAX_LINES = 60;

/** Whether a path is a `file` node of a technical graph scoped on an application; injectable for the unit tests. */
export type KnownFile = (path: string) => Promise<boolean>;

export interface AppRoutes {
  knownFile?: KnownFile;
}

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function contentType(file: string): string {
  return TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
}

function sendText(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "content-length": String(Buffer.byteLength(text)),
  });
  res.end(text);
}

function sendFile(req: IncomingMessage, res: ServerResponse, body: Buffer, file: string, cache: string): void {
  res.writeHead(200, {
    "content-type": contentType(file),
    "content-length": String(body.length),
    "cache-control": cache,
    "x-content-type-options": "nosniff",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

/** Relative path segments without "", ".", ".." or a NUL; null when the path is not a plain relative path. */
function plainSegments(path: string): string[] | null {
  if (path.includes("\0") || path.includes("\\") || path.startsWith("/") || /^[A-Za-z]:/.test(path)) return null;
  const segments = path.split("/");
  return segments.every((s) => s !== "" && s !== "." && s !== "..") ? segments : null;
}

/** The real path of root/rel (symlinks resolved) when it stays inside root's real path. */
async function inside(root: string, rel: string): Promise<string | "missing" | "outside"> {
  const realRoot = await realpath(root).catch(() => null);
  if (realRoot === null) return "missing";
  let real: string;
  try {
    real = await realpath(join(realRoot, rel));
  } catch {
    return "missing";
  }
  return real.startsWith(realRoot + sep) ? real : "outside";
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

function methodAllowed(req: IncomingMessage, res: ServerResponse, path: string): boolean {
  if (req.method === "GET" || req.method === "HEAD") return true;
  req.resume();
  sendError(res, 405, "INVALID_ARGUMENT", `${req.method ?? "?"} is not supported on ${path}`, "Use GET.", {
    allow: "GET, HEAD",
  });
  return false;
}

// --- static build -----------------------------------------------------------------------------------------------

/**
 * /app and /app/<route> answer index.html (the single-page app routes on the client); a path whose last segment has
 * an extension is a file of the build and answers 404 when missing. Hashed assets are cached for good, index.html
 * is revalidated at every load so that a new build is picked up.
 */
async function serveStatic(dir: string, req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const index = join(dir, "index.html");
  if (!(await isFile(index))) {
    sendText(res, 503, `frontend not built: ${index} is missing (pnpm --filter frontend build)\n`);
    return;
  }
  let rel: string;
  try {
    rel = decodeURIComponent(path.slice("/app/".length));
  } catch {
    sendError(res, 400, "INVALID_ARGUMENT", "malformed percent-encoding in the path");
    return;
  }
  if (rel !== "" && !rel.endsWith("/")) {
    const segments = plainSegments(rel);
    if (segments === null) {
      sendError(res, 404, "NOT_FOUND", `no file ${JSON.stringify(rel)} in the frontend build`);
      return;
    }
    const real = await inside(dir, rel);
    if (real !== "missing" && real !== "outside" && (await isFile(real))) {
      const immutable = segments[0] === "assets";
      sendFile(req, res, await readFile(real), real, immutable ? "public, max-age=31536000, immutable" : "no-cache");
      return;
    }
    if (extname(segments[segments.length - 1] ?? "") !== "") {
      sendError(res, 404, "NOT_FOUND", `no file ${JSON.stringify(rel)} in the frontend build`);
      return;
    }
  }
  sendFile(req, res, await readFile(index), index, "no-cache");
}

// --- code excerpt -----------------------------------------------------------------------------------------------

/** One bounded read on the read layer: the `file` node `file:<path>` in a technical graph scoped on an application. */
export function storeKnownFile(store: Store): KnownFile {
  return async (path) => {
    const rows = await runRead(
      store,
      "layer",
      `MATCH (g:Graph) WHERE g.id STARTS WITH 'technical/' AND any(a IN g.scope WHERE a STARTS WITH 'application:')
       WITH collect(g.id) AS gids
       MATCH (n:Node) WHERE n.graph_id IN gids AND n.natural_key = $key AND n.type = 'file' AND n.retired = false
       RETURN n.graph_id AS graph LIMIT 1`,
      { key: `file:${path}` },
    );
    return rows.length > 0;
  };
}

function lineNumber(raw: string | null, name: string, fallback: number): number | string {
  if (raw === null || raw === "") return fallback;
  if (!/^[0-9]{1,9}$/.test(raw) || Number(raw) < 1)
    return `${name} must be a line number from 1, got ${JSON.stringify(raw)}`;
  return Number(raw);
}

const utf8 = new TextDecoder("utf-8", { fatal: true });
const latin1 = new TextDecoder("latin1");

/** Legacy code is often Latin-1: a line that is not valid UTF-8 is decoded as Latin-1 rather than mangled. */
function decodeLine(bytes: Buffer): string {
  try {
    return utf8.decode(bytes);
  } catch {
    return latin1.decode(bytes);
  }
}

/** Lines from..to (1-based, inclusive) of a file, reading no further than line `to`. */
async function readLines(file: string, from: number, to: number): Promise<string[]> {
  const stream = createReadStream(file, { encoding: "latin1" });
  const lines = createInterface({ input: stream, crlfDelay: Number.POSITIVE_INFINITY });
  const out: string[] = [];
  let n = 0;
  try {
    for await (const line of lines) {
      n++;
      if (n >= from) out.push(decodeLine(Buffer.from(line, "latin1")));
      if (n >= to) break;
    }
  } finally {
    lines.close();
    stream.destroy();
  }
  return out;
}

async function serveSource(
  ctx: AppContext,
  knownFile: KnownFile,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<void> {
  const principal = authenticated(ctx.principals, req, res);
  if (principal === null) return;
  req.resume();
  const file = url.searchParams.get("file") ?? "";
  const done = (status: number, extra: Record<string, unknown> = {}) =>
    log("info", "source excerpt", { principal: principal.id, file, status, ...extra });
  const root = ctx.config.sourceRoot ?? null;
  if (root === null) {
    done(404);
    sendError(res, 404, "NOT_FOUND", "code excerpts are not configured on this hub", "Set KANOPAI_SOURCE_ROOT.");
    return;
  }
  const from = lineNumber(url.searchParams.get("from"), "from", 1);
  const toRaw = lineNumber(
    url.searchParams.get("to"),
    "to",
    typeof from === "number" ? from + SOURCE_MAX_LINES - 1 : 1,
  );
  const bad = typeof from === "string" ? from : typeof toRaw === "string" ? toRaw : null;
  if (bad !== null || typeof from !== "number" || typeof toRaw !== "number") {
    done(400);
    sendError(res, 400, "INVALID_ARGUMENT", bad ?? "invalid line range");
    return;
  }
  if (toRaw < from) {
    done(400);
    sendError(res, 400, "INVALID_ARGUMENT", `to (${toRaw}) is before from (${from})`);
    return;
  }
  const to = Math.min(toRaw, from + SOURCE_MAX_LINES - 1);
  if (plainSegments(file) === null) {
    done(400);
    sendError(
      res,
      400,
      "INVALID_ARGUMENT",
      `file must be a relative path inside the source root, got ${JSON.stringify(file)}`,
      'Give the path of a file node, as in its natural key "file:<path>", without "..", "." or a leading "/".',
    );
    return;
  }
  if (!(await knownFile(file))) {
    done(404);
    sendError(
      res,
      404,
      "NOT_FOUND",
      `${JSON.stringify(file)} is not a file node of a technical graph`,
      "Only the files indexed in a technical/* graph can be read; find_elements with type file lists them.",
    );
    return;
  }
  const real = await inside(root, file);
  if (real === "outside") {
    done(403);
    sendError(res, 403, "FORBIDDEN", `${JSON.stringify(file)} resolves outside the source root`);
    return;
  }
  if (real === "missing" || !(await isFile(real))) {
    done(404);
    sendError(res, 404, "NOT_FOUND", `${JSON.stringify(file)} is not in the source root`, "Check KANOPAI_SOURCE_ROOT.");
    return;
  }
  const lines = await readLines(real, from, to);
  done(200, { from, to: from + lines.length - 1 });
  sendJson(res, 200, { file, from, to: from + lines.length - 1, lines });
}

// --- branding ---------------------------------------------------------------------------------------------------

const brandingSchema = z.strictObject({
  client_name: z.string().min(1).max(120).nullable().default(null),
  accent: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, "must be a #RRGGBB colour")
    .nullable()
    .default(null),
  logo: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*\.(svg|png|jpe?g|webp)$/i, "must be a file name next to the branding file")
    .nullable()
    .default(null),
});
type Branding = z.infer<typeof brandingSchema>;

const NO_BRANDING: Branding = { client_name: null, accent: null, logo: null };

/** Read at every call (a small file): editing branding.yaml needs no restart. Absent file: neutral branding. */
export async function loadBranding(file: string): Promise<Branding> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return NO_BRANDING;
    throw e;
  }
  const res = brandingSchema.safeParse(parse(text, { uniqueKeys: true }) ?? {});
  if (!res.success) {
    const issues = res.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`branding file ${file}: ${issues.join("; ")}`);
  }
  return res.data;
}

async function serveBranding(ctx: AppContext, req: IncomingMessage, res: ServerResponse, logo: boolean): Promise<void> {
  req.resume();
  const file = brandingFileOf(ctx);
  let branding: Branding;
  try {
    branding = await loadBranding(file);
  } catch (e) {
    log("error", "branding file invalid", errorData(e));
    sendError(
      res,
      500,
      "INTERNAL",
      "the branding file is invalid",
      "Fix compose/config/branding.yaml (see branding.yaml.example).",
    );
    return;
  }
  if (!logo) {
    sendJson(
      res,
      200,
      {
        client_name: branding.client_name,
        accent: branding.accent,
        logo_url: branding.logo === null ? null : "/app/branding/logo",
      },
      { "cache-control": "no-cache" },
    );
    return;
  }
  const path = branding.logo === null ? null : join(dirname(file), branding.logo);
  if (path === null || !(await isFile(path))) {
    sendError(res, 404, "NOT_FOUND", "no logo is configured");
    return;
  }
  sendFile(req, res, await readFile(path), path, "no-cache");
}

// --- routing ----------------------------------------------------------------------------------------------------

function brandingFileOf(ctx: AppContext): string {
  return ctx.config.brandingFile ?? join(REPO_ROOT, "compose", "config", "branding.yaml");
}

/** Answers a request under /app; returns false when the path is not an /app path. */
export async function appRoute(
  ctx: AppContext,
  routes: AppRoutes,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<boolean> {
  const path = url.pathname;
  if (path !== "/app" && !path.startsWith("/app/")) return false;
  if (!methodAllowed(req, res, path)) return true;
  if (path === "/app/source") {
    await serveSource(ctx, routes.knownFile ?? storeKnownFile(ctx.store), req, res, url);
  } else if (path === "/app/branding" || path === "/app/branding/logo") {
    await serveBranding(ctx, req, res, path === "/app/branding/logo");
  } else {
    req.resume();
    await serveStatic(ctx.config.frontendDir ?? join(REPO_ROOT, "frontend", "dist"), req, res, path);
  }
  return true;
}
