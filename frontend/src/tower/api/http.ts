// The tower's plain HTTP routes, with the person key. Every failure is a KanopaiError (the hub's code, message and
// hint), as the MCP client gives them, so that one error state serves both.
import { authHeaders, httpError, hubFetch, KanopaiError } from "../../mcp/client.ts";
import type {
  Catalog,
  CreatedKey,
  Health,
  HubStatus,
  KeyRights,
  KeysList,
  KeyView,
  ViewDeletion,
  ViewsList,
} from "./types.ts";

type Init = { signal?: AbortSignal };

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw await httpError(res);
  try {
    return (await res.json()) as T;
  } catch {
    throw new KanopaiError("PROTOCOL", `unreadable answer of ${res.url}`, "The hub must answer JSON here.", res.status);
  }
}

function send(method: string, path: string, init: Init & { body?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = { ...authHeaders(), Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  return hubFetch(path, {
    method,
    headers,
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    ...(init.signal ? { signal: init.signal } : {}),
  });
}

export async function fetchHubStatus(init: Init = {}): Promise<HubStatus> {
  return json(await send("GET", "/app/api/hub", init));
}

/** No key needed. null when the hub does not answer at all; neo4j false (and a 503) when its database does not. */
export async function fetchHealth(init: Init = {}): Promise<Health | null> {
  try {
    const res = await hubFetch("/health", { headers: { Accept: "application/json" }, ...init });
    return (await res.json()) as Health;
  } catch {
    return null;
  }
}

export async function fetchCatalog(init: Init = {}): Promise<Catalog> {
  return json(await send("GET", "/app/api/catalog", init));
}

export async function fetchViews(init: Init = {}): Promise<ViewsList> {
  return json(await send("GET", "/app/api/views", init));
}

/** "view:<slug>" or "<slug>" → "<slug>". */
export function viewSlug(view: string): string {
  return view.startsWith("view:") ? view.slice(5) : view;
}

export async function deleteView(view: string): Promise<ViewDeletion> {
  return json(await send("DELETE", `/app/api/views/${encodeURIComponent(viewSlug(view))}`));
}

/**
 * The view as a standalone HTML file. The route needs the key in a header, so a plain link cannot fetch it: the file
 * is read here and handed to the browser as a download.
 */
export async function exportView(
  view: string,
  parameters: Readonly<Record<string, string | number | boolean>> = {},
): Promise<void> {
  const slug = viewSlug(view);
  const q = new URLSearchParams(Object.entries(parameters).map(([k, v]) => [k, String(v)])).toString();
  const res = await hubFetch(`/app/api/views/${encodeURIComponent(slug)}/export${q === "" ? "" : `?${q}`}`, {
    headers: { ...authHeaders(), Accept: "text/html" },
  });
  if (!res.ok) throw await httpError(res);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}.html`;
  document.body.append(a);
  a.click();
  a.remove();
  // revoked a moment later: some browsers start reading the object URL after click() returns
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function fetchKeys(init: Init = {}): Promise<KeysList> {
  return json(await send("GET", "/app/keys", init));
}

/** Referent only. The value of the answer is shown once and never again. */
export async function createKey(name: string, rights: KeyRights): Promise<CreatedKey> {
  return json(await send("POST", "/app/keys", { body: { name, rights } }));
}

/** Referent only: a new value for a key created on the hub, shown once; the old one stops at once. */
export async function replaceKey(name: string): Promise<CreatedKey> {
  return json(await send("POST", `/app/keys/${encodeURIComponent(name)}/replace`));
}

/** Referent only; idempotent. */
export async function revokeKey(name: string): Promise<KeyView> {
  const r = await json<{ key: KeyView }>(await send("DELETE", `/app/keys/${encodeURIComponent(name)}`));
  return r.key;
}
