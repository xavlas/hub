// OpenAPI and Swagger contracts: the `paths` of a document, one route per path and HTTP method, with the tags and the
// operationId that name the interface and the method a generator (openapi-generator) makes of it. A JSON contract is
// parsed; a YAML contract goes through a minimal reader of its `paths` section (block style: path keys, method keys,
// `operationId` and `tags`), which reads what a generated API needs and nothing more. A document that is neither is
// not read.

export interface OpenApiRoute {
  /** The path template as written ("/orders/{id}"). */
  path: string;
  /** The verb; ANY for HEAD and OPTIONS, as for the JAX-RS annotations. */
  httpMethod: string;
  operationId: string | null;
  tags: string[];
  /** Line of the method key in the contract. */
  line: number;
}

const METHODS: Record<string, string> = {
  get: "GET",
  put: "PUT",
  post: "POST",
  delete: "DELETE",
  patch: "PATCH",
  head: "ANY",
  options: "ANY",
};

/** The routes of a contract, or null when the text is not an OpenAPI or Swagger document with a `paths` section. */
export function readOpenApi(text: string, file: string): OpenApiRoute[] | null {
  const body = text.replace(/^﻿/, "");
  if (/\.json$/i.test(file) || body.trimStart().startsWith("{")) return readJson(body);
  return readYaml(body);
}

function readJson(text: string): OpenApiRoute[] | null {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  const paths = (doc as { paths?: unknown } | null)?.paths;
  if (paths === null || typeof paths !== "object" || Array.isArray(paths)) return null;
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  const lineAt = (offset: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const out: OpenApiRoute[] = [];
  let at = Math.max(0, text.indexOf('"paths"'));
  for (const [path, item] of Object.entries(paths as Record<string, unknown>)) {
    const found = text.indexOf(JSON.stringify(path), at);
    if (found >= 0) at = found;
    if (item === null || typeof item !== "object") continue;
    let cursor = at;
    for (const [key, op] of Object.entries(item as Record<string, unknown>)) {
      const httpMethod = METHODS[key.toLowerCase()];
      if (httpMethod === undefined || op === null || typeof op !== "object") continue;
      const keyAt = text.indexOf(`"${key}"`, cursor);
      if (keyAt >= 0) cursor = keyAt;
      const { operationId, tags } = op as { operationId?: unknown; tags?: unknown };
      out.push({
        path,
        httpMethod,
        operationId: typeof operationId === "string" && operationId !== "" ? operationId : null,
        tags: Array.isArray(tags) ? tags.filter((t): t is string => typeof t === "string") : [],
        line: lineAt(cursor),
      });
    }
  }
  return out;
}

/** A YAML scalar as text: quotes removed, a trailing comment dropped. */
function scalar(raw: string): string {
  const v = raw.trim();
  const quoted = /^"((?:[^"\\]|\\.)*)"|^'((?:[^']|'')*)'/.exec(v);
  if (quoted) return (quoted[1] ?? (quoted[2] as string).replace(/''/g, "'")) as string;
  return v.replace(/\s+#.*$/, "").trim();
}

const KEY = /^(?:"([^"]*)"|'([^']*)'|([^\s:#][^:#]*?))\s*:(?:\s+(.*))?$/;

function readYaml(text: string): OpenApiRoute[] | null {
  const lines = text.split(/\r?\n/);
  const content = (l: string) => l.replace(/^\s+/, "");
  const indentOf = (l: string) => l.length - content(l).length;
  const skip = (l: string) => content(l) === "" || content(l).startsWith("#");
  const head = lines.findIndex((l) => /^["']?paths["']?\s*:\s*(#.*)?$/.test(l));
  if (head < 0) return null;
  const out: OpenApiRoute[] = [];
  let pathIndent = -1;
  let methodIndent = -1;
  let detailIndent = -1;
  let path: string | null = null;
  let current: OpenApiRoute | null = null;
  let inTags = false;
  let tagsIndent = 0;
  for (let n = head + 1; n < lines.length; n++) {
    const raw = lines[n] as string;
    if (skip(raw)) continue;
    const indent = indentOf(raw);
    if (indent === 0 && !content(raw).startsWith("- ")) break;
    const text = content(raw);
    if (pathIndent < 0) pathIndent = indent;
    if (indent <= pathIndent) {
      current = null;
      inTags = false;
      const key = KEY.exec(text);
      const name = key ? (key[1] ?? key[2] ?? key[3]) : undefined;
      path = name?.startsWith("/") ? name : null;
      methodIndent = -1;
      continue;
    }
    if (path === null) continue;
    if (methodIndent < 0) methodIndent = indent;
    if (indent <= methodIndent) {
      inTags = false;
      detailIndent = -1;
      const key = KEY.exec(text);
      const name = key ? (key[1] ?? key[2] ?? key[3]) : undefined;
      const httpMethod = name === undefined ? undefined : METHODS[name.toLowerCase()];
      current = null;
      if (httpMethod !== undefined) {
        current = { path, httpMethod, operationId: null, tags: [], line: n + 1 };
        out.push(current);
      }
      continue;
    }
    if (current === null) continue;
    if (detailIndent < 0) detailIndent = indent;
    if (inTags && text.startsWith("- ") && indent >= tagsIndent) {
      current.tags.push(scalar(text.slice(2)));
      continue;
    }
    inTags = false;
    if (indent !== detailIndent) continue;
    const key = KEY.exec(text);
    if (!key) continue;
    const name = key[1] ?? key[2] ?? key[3];
    const value = key[4] ?? "";
    if (name === "operationId") current.operationId = scalar(value) || null;
    else if (name === "tags") {
      const flow = /^\[(.*)\]\s*(#.*)?$/.exec(value.trim());
      if (flow)
        current.tags.push(
          ...(flow[1] as string)
            .split(",")
            .map(scalar)
            .filter((t) => t !== ""),
        );
      else if (value.trim() === "" || value.trim().startsWith("#")) {
        inTags = true;
        tagsIndent = indent;
      }
    }
  }
  return out;
}

const words = (s: string) => s.split(/[^A-Za-z0-9]+/).filter((w) => w !== "");

/** The method name a generator makes of an operationId: `get-order` and `get_order` are `getOrder`. */
export function methodNameOf(operationId: string): string {
  const w = words(operationId);
  return w
    .map((x, i) => (i === 0 ? x.charAt(0).toLowerCase() + x.slice(1) : x.charAt(0).toUpperCase() + x.slice(1)))
    .join("");
}

/** A type name reduced to what a tag can spell: lower case letters and digits only. */
export const squash = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").toLowerCase();

/** The names (squashed) of the interface a generator makes of a tag, or of no tag: `orders` gives `ordersapi`. */
export function interfaceNamesOf(tags: readonly string[]): string[] {
  const names = tags.length > 0 ? tags : ["default"];
  return [...new Set(names.flatMap((t) => [`${squash(t)}api`, `${squash(t)}service`, `${squash(t)}resource`]))];
}
