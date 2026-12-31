// Keys managed at run time (DESIGN.md 6.2, AGENTIC-BRIEF section 8): the referent creates a key that reads, or reads
// and proposes, replaces its value and revokes it, without a restart. The hub keeps only the sha256 of a created key, in
// <dataDir>/keys.json, next to the last use of every key, and the history of replaced
// values beside it in keys-replaced.json. The keys of the principals file keep working unchanged.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { EvidenceFamily, Principal } from "../contract/index.ts";
import { canReview, type PrincipalRegistry, SYSTEM_PRINCIPAL } from "../core/index.ts";
import { readJsonBody } from "./body.ts";
import { log } from "./log.ts";
import { authenticated, sendError, sendJson } from "./respond.ts";
import type { AppContext } from "./types.ts";

export const KEY_RIGHTS = ["read", "read_propose"] as const;
export type KeyRights = (typeof KEY_RIGHTS)[number];

/** What a key allows, as the Hub screen shows it: grant covers review rights (persons, teams, stewards). */
export type KeyLevel = KeyRights | "grant";

export interface KeyView {
  name: string;
  /** file: a key of the principals file (managed by editing it); hub: created at run time. */
  source: "file" | "hub";
  rights: KeyLevel;
  /** The referent's key: it alone creates and revokes keys. */
  referent: boolean;
  display_name: string | null;
  created_at: string | null;
  created_by: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
  /** The last time the referent gave the key a new value, and who; null when it still has its first one. */
  replaced_at: string | null;
  replaced_by: string | null;
}

export interface Keys {
  /** The principals of the file plus the created keys; what every module authenticates and attributes with. */
  registry: PrincipalRegistry;
  /** True for a created key with rights read: it may call no write operation. */
  readOnly(id: string): boolean;
  /** Every key, for the referent only: the others are told who manages them. */
  list(by: Principal): KeyView[];
  /** The view of the new key and its clear value, which the hub never shows again. */
  create(by: Principal, name: string, rights: KeyRights): { key: KeyView; value: string };
  /** A new value for a created key, given this once; the old one stops at once. */
  replace(by: Principal, name: string): { key: KeyView; value: string };
  revoke(by: Principal, name: string): KeyView;
  /** Writes the pending last uses; called at stop. */
  flush(): void;
}

export class KeyError extends Error {
  readonly status: 400 | 403 | 404 | 409;
  readonly code: "INVALID_ARGUMENT" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "INVALID_STATE";
  readonly hint: string;
  /** Who manages the keys, on the refusal of any other key. */
  readonly referent: string | undefined;
  constructor(status: KeyError["status"], code: KeyError["code"], message: string, hint: string, referent?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.hint = hint;
    this.referent = referent;
  }
}

// The families of the field agent's key: what an agent reads in code, configuration and documents, never tool (a
// deterministic reader) nor human (a person's word).
const PROPOSE_FAMILIES: EvidenceFamily[] = ["inference", "document", "code", "configuration", "contract"];

const NAME = /^[a-z][a-z0-9_-]{0,39}$/;
/** Last uses reach the file at most this often: a request must not cost a disk write. */
const FLUSH_MS = 60_000;

const storedKey = z
  .object({
    name: z.string().regex(NAME),
    rights: z.enum(KEY_RIGHTS),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    created_at: z.string(),
    created_by: z.string(),
    revoked_at: z.string().nullable(),
  })
  .strict();
const fileSchema = z.object({ keys: z.array(storedKey), last_used: z.record(z.string(), z.string()) }).strict();
type StoredKey = z.infer<typeof storedKey>;
/**
 * Who replaced the value of a key and when, by key name. In a file of its own beside keys.json: a hub from before the
 * replacement refuses a field it does not know, and must still open keys.json when one goes back to it.
 */
const historySchema = z.record(z.string(), z.array(z.object({ at: z.string(), by: z.string() }).strict()));

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

const newValue = (): string => `kp_${randomBytes(32).toString("base64url")}`;

/**
 * The principal of a created key: a tool, so that it never reviews (canReview refuses tools) and never acts for
 * anyone; read writes nothing, read_propose submits to any graph but governance, which needs the steward role.
 */
function principalOf(k: StoredKey, team: string): Principal {
  const propose = k.rights === "read_propose";
  const families: EvidenceFamily[] = propose ? [...PROPOSE_FAMILIES] : ["inference"];
  return Object.freeze({
    id: k.name,
    kind: "tool",
    team,
    display_name: propose ? "Key created on the hub (read and propose)" : "Key created on the hub (read)",
    roles: [],
    evidence_families: families,
    write: propose ? { graphs: ["*"], anchors: ["*"] } : { graphs: [], anchors: [] },
    acts_for: [],
  });
}

/** The level a file principal reaches: review rights first, then any write glob. */
function levelOf(p: Principal): KeyLevel {
  // canReview on a graph owned by the principal itself tells whether its kind may ever review.
  if (canReview(p, { id: "", owner: p.id })) return "grant";
  return p.write.graphs.length > 0 ? "read_propose" : "read";
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`keys file ${path}: not valid JSON: ${(e as Error).message}`);
  }
}

/** JSON readable by the owner only, in place at once. */
function writePrivate(path: string, content: unknown): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(content, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, path);
}

export interface OpenKeysOptions {
  now?: () => Date;
  /** Delay before the pending last uses are written; tests set 0 to write at once. */
  flushMs?: number;
}

/**
 * Opens <file> (absent: no created key yet) over the file registry. Fails at start when the file is invalid or a
 * created key has the name of a principal of the file.
 */
export function openKeys(file: PrincipalRegistry, path: string, opts: OpenKeysOptions = {}): Keys {
  const now = opts.now ?? (() => new Date());
  const flushMs = opts.flushMs ?? FLUSH_MS;
  let stored: StoredKey[] = [];
  const lastUsed = new Map<string, string>();
  if (existsSync(path)) {
    const res = fileSchema.safeParse(readJson(path));
    if (!res.success)
      throw new Error(
        `keys file ${path}: ${res.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`,
      );
    stored = res.data.keys;
    for (const [name, at] of Object.entries(res.data.last_used)) lastUsed.set(name, at);
  }
  for (const k of stored)
    if (file.get(k.name) !== undefined || k.name === SYSTEM_PRINCIPAL.id)
      throw new Error(`keys file ${path}: created key "${k.name}" has the name of a principal of the principals file`);

  const historyPath = path.replace(/(\.json)?$/, "-replaced.json");
  let replaced: z.infer<typeof historySchema> = {};
  if (existsSync(historyPath)) {
    const res = historySchema.safeParse(readJson(historyPath));
    if (!res.success) throw new Error(`keys history ${historyPath}: not a history of replaced keys`);
    replaced = res.data;
  }

  // Created keys belong to the referent's team: the graphs they create are reviewed by that team.
  const team = (file.referent === undefined ? undefined : file.get(file.referent)?.team) ?? "platform";
  const principals = new Map<string, Principal>(stored.map((k) => [k.name, principalOf(k, team)]));
  const digests = new Map<string, Buffer>(stored.map((k) => [k.name, Buffer.from(k.sha256, "hex")]));

  const write = (): void => writePrivate(path, { keys: stored, last_used: Object.fromEntries(lastUsed) });

  /** The key of that name created on the hub; a key of the file, or an unknown name, is refused. */
  function mustBeCreated(name: string, hint: string): StoredKey {
    if (file.get(name) !== undefined)
      throw new KeyError(409, "INVALID_STATE", `"${name}" is a key of the principals file`, hint);
    const k = stored.find((x) => x.name === name);
    if (k === undefined) throw new KeyError(404, "NOT_FOUND", `no key named "${name}"`, "GET /app/keys lists them.");
    return k;
  }

  let timer: NodeJS.Timeout | undefined;
  let dirty = false;
  function flush(): void {
    clearTimeout(timer);
    timer = undefined;
    if (!dirty) return;
    dirty = false;
    try {
      write();
    } catch (e) {
      log("warn", "last uses of the keys not written", { path, message: (e as Error).message });
    }
  }
  function touch(id: string): void {
    lastUsed.set(id, now().toISOString());
    dirty = true;
    if (flushMs === 0) flush();
    else if (timer === undefined) {
      timer = setTimeout(flush, flushMs);
      timer.unref();
    }
  }

  function created(bearer: string): Principal | null {
    const d = sha256(bearer);
    let found: Principal | null = null;
    // Every active key is compared, in constant time each, as for the principals file.
    for (const k of stored) {
      if (k.revoked_at !== null) continue;
      if (timingSafeEqual(digests.get(k.name) as Buffer, d)) found = principals.get(k.name) ?? null;
    }
    return found;
  }

  const registry: PrincipalRegistry = {
    authenticate(bearer) {
      if (!bearer) return null;
      const p = file.authenticate(bearer) ?? created(bearer);
      if (p !== null) touch(p.id);
      return p;
    },
    // A revoked key still resolves: its submissions and reviews stay attributed to its name.
    get: (id) => file.get(id) ?? principals.get(id),
    all: () => [
      ...file.all(),
      ...stored.filter((k) => k.revoked_at === null).map((k) => principals.get(k.name) as Principal),
    ],
    ...(file.soloReviewer === undefined ? {} : { soloReviewer: file.soloReviewer }),
    ...(file.referent === undefined ? {} : { referent: file.referent }),
  };

  function viewOfCreated(k: StoredKey): KeyView {
    return {
      name: k.name,
      source: "hub",
      rights: k.rights,
      referent: false,
      display_name: null,
      created_at: k.created_at,
      created_by: k.created_by,
      last_used_at: lastUsed.get(k.name) ?? null,
      revoked_at: k.revoked_at,
      replaced_at: replaced[k.name]?.at(-1)?.at ?? null,
      replaced_by: replaced[k.name]?.at(-1)?.by ?? null,
    };
  }

  function mustBeReferent(by: Principal, action: string): void {
    if (file.referent === undefined)
      throw new KeyError(
        403,
        "FORBIDDEN",
        `no referent is declared: nobody may ${action} the keys`,
        "Name the person who installed the hub with referent: <id> in the principals file, then restart.",
      );
    if (by.id !== file.referent)
      throw new KeyError(
        403,
        "FORBIDDEN",
        `only the referent (${file.referent}) may ${action} the keys`,
        "Ask the referent of this hub.",
        file.referent,
      );
  }

  return {
    registry,
    readOnly: (id) => stored.some((k) => k.name === id && k.rights === "read"),
    list(by) {
      mustBeReferent(by, "list");
      const fromFile: KeyView[] = file.all().map((p) => ({
        name: p.id,
        source: "file",
        rights: levelOf(p),
        referent: p.id === file.referent,
        display_name: p.display_name ?? null,
        created_at: null,
        created_by: null,
        last_used_at: lastUsed.get(p.id) ?? null,
        revoked_at: null,
        replaced_at: null,
        replaced_by: null,
      }));
      return [...fromFile, ...stored.map(viewOfCreated)];
    },
    create(by, name, rights) {
      mustBeReferent(by, "create");
      if (!NAME.test(name))
        throw new KeyError(
          400,
          "INVALID_ARGUMENT",
          `name "${name}" must match ^[a-z][a-z0-9_-]*$, at most 40 characters`,
          "Use lower-case letters, digits, - and _, starting with a letter.",
        );
      if (!(KEY_RIGHTS as readonly string[]).includes(rights))
        throw new KeyError(
          400,
          "INVALID_ARGUMENT",
          `rights must be one of ${KEY_RIGHTS.join(", ")}`,
          "A created key reads, or reads and proposes; granting stays with the persons of the principals file.",
        );
      // A revoked name is never given again: its history would mix with the new key's.
      if (file.get(name) !== undefined || name === SYSTEM_PRINCIPAL.id || principals.has(name))
        throw new KeyError(409, "CONFLICT", `the name "${name}" is already taken`, "Choose another name.");
      const value = newValue();
      const k: StoredKey = {
        name,
        rights,
        sha256: sha256(value).toString("hex"),
        created_at: now().toISOString(),
        created_by: by.id,
        revoked_at: null,
      };
      stored = [...stored, k];
      principals.set(name, principalOf(k, team));
      digests.set(name, Buffer.from(k.sha256, "hex"));
      try {
        write();
      } catch (e) {
        stored = stored.filter((x) => x !== k);
        principals.delete(name);
        digests.delete(name);
        throw e;
      }
      dirty = false;
      return { key: viewOfCreated(k), value };
    },
    replace(by, name) {
      mustBeReferent(by, "replace");
      const k = mustBeCreated(name, "Change its value in the hub's configuration and restart the hub.");
      if (k.revoked_at !== null)
        throw new KeyError(409, "INVALID_STATE", `the key "${name}" is revoked`, "Create a key under another name.");
      const value = newValue();
      const before = k.sha256;
      const at = now().toISOString();
      k.sha256 = sha256(value).toString("hex");
      try {
        write();
      } catch (e) {
        k.sha256 = before;
        throw e;
      }
      replaced[name] = [...(replaced[name] ?? []), { at, by: by.id }];
      try {
        writePrivate(historyPath, replaced);
      } catch (e) {
        // the new value is already the good one: it must reach the referent
        log("warn", "history of the keys not written", { path: historyPath, message: (e as Error).message });
      }
      digests.set(name, Buffer.from(k.sha256, "hex"));
      dirty = false;
      return { key: viewOfCreated(k), value };
    },
    revoke(by, name) {
      mustBeReferent(by, "revoke");
      const k = mustBeCreated(name, "Remove it from the principals file and restart the hub.");
      if (k.revoked_at === null) {
        k.revoked_at = now().toISOString();
        try {
          write();
        } catch (e) {
          k.revoked_at = null;
          throw e;
        }
        dirty = false;
      }
      return viewOfCreated(k);
    },
    flush,
  };
}

// --- routes ------------------------------------------------------------------------------------------------------

const createBody = z.object({ name: z.string(), rights: z.string() }).strict();

function sendKeyError(res: ServerResponse, e: unknown): void {
  if (!(e instanceof KeyError)) throw e;
  const { code, message, hint, referent } = e;
  sendJson(res, e.status, {
    error: { code, message, hint, ...(referent === undefined ? {} : { details: { referent } }) },
  });
}

/**
 * GET /app/keys, POST /app/keys, POST /app/keys/<name>/replace, DELETE /app/keys/<name>; false for any other path.
 * Every route is authenticated, and answers the referent only: the names and rights of the keys are nobody else's.
 */
export async function keysRoute(
  ctx: AppContext,
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
): Promise<boolean> {
  if (path !== "/app/keys" && !path.startsWith("/app/keys/")) return false;
  const keys = ctx.keys;
  if (keys === undefined) {
    req.resume();
    sendError(res, 404, "NOT_FOUND", "keys are not managed by this server");
    return true;
  }
  const principal = authenticated(ctx.principals, req, res);
  if (principal === null) return true;
  let name: string | null = null;
  const replacing = path.endsWith("/replace") && path.length > "/app/keys//replace".length;
  if (path !== "/app/keys") {
    try {
      name = decodeURIComponent(path.slice("/app/keys/".length, replacing ? -"/replace".length : undefined));
    } catch {
      name = "";
    }
  }
  if (name === null && (req.method === "GET" || req.method === "HEAD")) {
    req.resume();
    try {
      sendJson(res, 200, { keys: keys.list(principal) }, { "cache-control": "no-store" });
    } catch (e) {
      sendKeyError(res, e);
    }
    return true;
  }
  if (name !== null && name !== "" && replacing && req.method === "POST") {
    req.resume();
    try {
      const replaced = keys.replace(principal, name);
      log("info", "key replaced", { by: principal.id, name });
      sendJson(res, 200, replaced, { "cache-control": "no-store" });
    } catch (e) {
      sendKeyError(res, e);
    }
    return true;
  }
  if (name === null && req.method === "POST") {
    const body = await readJsonBody(req, 4096);
    const parsed = body.ok ? createBody.safeParse(body.value) : null;
    if (parsed === null || !parsed.success) {
      sendError(
        res,
        body.ok ? 400 : body.status,
        "INVALID_ARGUMENT",
        body.ok ? "the body must be { name, rights }" : body.message,
        `Send {"name": "<name>", "rights": "read" | "read_propose"}.`,
      );
      return true;
    }
    try {
      const created = keys.create(principal, parsed.data.name, parsed.data.rights as KeyRights);
      log("info", "key created", { by: principal.id, name: created.key.name, rights: created.key.rights });
      sendJson(res, 201, created, { "cache-control": "no-store" });
    } catch (e) {
      sendKeyError(res, e);
    }
    return true;
  }
  if (name !== null && name !== "" && !replacing && req.method === "DELETE") {
    req.resume();
    try {
      const key = keys.revoke(principal, name);
      log("info", "key revoked", { by: principal.id, name });
      sendJson(res, 200, { key });
    } catch (e) {
      sendKeyError(res, e);
    }
    return true;
  }
  req.resume();
  sendError(
    res,
    405,
    "INVALID_ARGUMENT",
    `${req.method ?? "?"} is not supported on ${path}`,
    "GET or POST /app/keys, POST /app/keys/<name>/replace, DELETE /app/keys/<name>.",
    { allow: name === null ? "GET, HEAD, POST" : replacing ? "POST" : "DELETE" },
  );
  return true;
}
