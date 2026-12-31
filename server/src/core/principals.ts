// Principals, authentication by API key and write/review rights (DESIGN.md 6.2, 5.7). The only I/O of the core is
// loadPrincipals reading the principals file.
import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";
import type { EvidenceFamily, Principal, Role } from "../contract/index.ts";
import { DEFAULT_FAMILIES_BY_KIND, EVIDENCE_FAMILIES, PRINCIPAL_KINDS, ROLES } from "../contract/index.ts";
import { KanopaiError } from "./errors.ts";

export interface PrincipalRegistry {
  authenticate(bearer: string | undefined): Principal | null;
  get(id: string): Principal | undefined;
  all(): readonly Principal[];
  /**
   * The person of a single-workstation hub who approves on his explicit go (solo review mode, DESIGN.md 5.7); unset
   * everywhere else, and then the multi-person rules apply unchanged.
   */
  soloReviewer?: string;
  /**
   * The person who installed the hub and alone creates and revokes keys at run time (DESIGN.md 6.2): `referent` of
   * the file, else its solo_reviewer; unset when the file names neither.
   */
  referent?: string;
}

/** Built-in principal "kanopai" (kind tool, team platform, role steward, families [tool]); never authenticatable. */
export const SYSTEM_PRINCIPAL: Principal = deepFreeze({
  id: "kanopai",
  kind: "tool",
  team: "platform",
  display_name: "KanopAI kernel (catalog sync)",
  roles: ["steward"],
  evidence_families: ["tool"],
  // It only writes ontology_release nodes to the governance graph (DESIGN.md 5.11), whose scope is global.
  write: { graphs: ["governance"], anchors: [] },
  acts_for: [],
});

const NAME = /^[a-z][a-z0-9_-]*$/;

const principalSchema = z
  .object({
    id: z.string().regex(NAME, "must match ^[a-z][a-z0-9_-]*$"),
    kind: z.enum(PRINCIPAL_KINDS),
    team: z.string().regex(NAME, "must match ^[a-z][a-z0-9_-]*$"),
    display_name: z.string().optional(),
    roles: z.array(z.enum(ROLES)).default([]),
    api_key_env: z.string().min(1).optional(),
    // A digest made only of digits (or digits and one "e") is a YAML number unless quoted.
    api_key_sha256: z
      .string({ error: 'must be a quoted string of 64 hex characters (write it as "...")' })
      .regex(/^[0-9a-fA-F]{64}$/, "must be 64 hex characters")
      .optional(),
    evidence_families: z.array(z.enum(EVIDENCE_FAMILIES)).optional(),
    write: z
      .object({ graphs: z.array(z.string()).default([]), anchors: z.array(z.string()).default([]) })
      .strict()
      .default({ graphs: [], anchors: [] }),
    acts_for: z.array(z.string()).default([]),
  })
  .strict()
  .refine((p) => (p.api_key_env === undefined) !== (p.api_key_sha256 === undefined), {
    message: "exactly one of api_key_env or api_key_sha256 is required",
  });

const fileSchema = z
  .object({
    principals: z.array(principalSchema),
    solo_reviewer: z.string().regex(NAME).optional(),
    referent: z.string().regex(NAME).optional(),
  })
  .strict();

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

function digest(key: string): Buffer {
  return createHash("sha256").update(key, "utf8").digest();
}

function invalid(message: string, details?: unknown): KanopaiError {
  return new KanopaiError(
    "INVALID_ARGUMENT",
    `principals file: ${message}`,
    "Fix the principals file (DESIGN.md section 6.2) and restart the server.",
    details,
  );
}

interface Parsed {
  registry: PrincipalRegistry;
  /** Principals loaded without a usable key (api_key_env unset or empty): they cannot authenticate. */
  keyless: string[];
}

function parseDetailed(yamlText: string, env: Readonly<Record<string, string | undefined>>): Parsed {
  let doc: unknown;
  try {
    doc = parse(yamlText, { uniqueKeys: true });
  } catch (e) {
    throw invalid(`not valid YAML: ${(e as Error).message}`);
  }
  const res = fileSchema.safeParse(doc);
  if (!res.success) {
    const issues = res.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    throw invalid(issues.join("; "), { issues });
  }

  const byId = new Map<string, Principal>();
  const keys: { digest: Buffer; principal: Principal }[] = [];
  const keyless: string[] = [];
  for (const raw of res.data.principals) {
    if (raw.id === SYSTEM_PRINCIPAL.id) throw invalid(`id "${raw.id}" is reserved for the built-in system principal`);
    if (byId.has(raw.id)) throw invalid(`duplicate principal id "${raw.id}"`);
    const principal: Principal = deepFreeze({
      id: raw.id,
      kind: raw.kind,
      team: raw.team,
      ...(raw.display_name === undefined ? {} : { display_name: raw.display_name }),
      roles: [...new Set<Role>(raw.roles)],
      evidence_families: [...new Set<EvidenceFamily>(raw.evidence_families ?? DEFAULT_FAMILIES_BY_KIND[raw.kind])],
      write: { graphs: [...raw.write.graphs], anchors: [...raw.write.anchors] },
      acts_for: [...raw.acts_for],
    });
    byId.set(raw.id, principal);

    let d: Buffer | null = null;
    if (raw.api_key_sha256 !== undefined) d = Buffer.from(raw.api_key_sha256.toLowerCase(), "hex");
    else {
      // An empty variable counts as unset: an empty key would authenticate an empty bearer.
      const key = env[raw.api_key_env as string];
      if (key) d = digest(key);
    }
    if (d === null) {
      keyless.push(raw.id);
      continue;
    }
    const clash = keys.find((k) => k.digest.equals(d));
    if (clash) throw invalid(`principals "${clash.principal.id}" and "${raw.id}" have the same API key`);
    keys.push({ digest: d, principal });
  }

  const solo = res.data.solo_reviewer;
  if (solo !== undefined && byId.get(solo)?.kind !== "person")
    throw invalid(`solo_reviewer "${solo}" must name a person principal of the file`);
  // A hub installed before the referent field has its solo reviewer as the one person who set it up.
  const referent = res.data.referent ?? solo;
  if (referent !== undefined && byId.get(referent)?.kind !== "person")
    throw invalid(`referent "${referent}" must name a person principal of the file`);

  const all = Object.freeze([...byId.values()]);
  const registry: PrincipalRegistry = {
    authenticate(bearer) {
      if (!bearer) return null;
      const d = digest(bearer);
      let found: Principal | null = null;
      // No early exit: every key is compared, in constant time each.
      for (const k of keys) if (timingSafeEqual(k.digest, d)) found = k.principal;
      return found;
    },
    get: (id) => byId.get(id),
    all: () => all,
    ...(solo === undefined ? {} : { soloReviewer: solo }),
    ...(referent === undefined ? {} : { referent }),
  };
  return { registry, keyless };
}

export function parsePrincipals(
  yamlText: string,
  env: Readonly<Record<string, string | undefined>>,
): PrincipalRegistry {
  return parseDetailed(yamlText, env).registry;
}

export function loadPrincipals(file: string, env: Readonly<Record<string, string | undefined>>): PrincipalRegistry {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    throw invalid(`cannot read ${file}: ${(e as Error).message}`);
  }
  const { registry, keyless } = parseDetailed(text, env);
  for (const id of keyless) {
    console.warn(
      `kanopai: principal "${id}" has no API key (its api_key_env variable is unset); it cannot authenticate`,
    );
  }
  // No fallback to a default key, ever: a deployment that must have every key refuses to start without one.
  if (env.KANOPAI_REQUIRE_KEYS === "1" && keyless.length > 0)
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      `KANOPAI_REQUIRE_KEYS=1 and principals have no API key: ${keyless.join(", ")}`,
      "Set the api_key_env variable of each listed principal (dev compose: cp compose/.env.example compose/.env) and restart.",
      { keyless },
    );
  return registry;
}

/** "*" matches any run of characters; no other wildcard. */
export function globMatch(pattern: string, value: string): boolean {
  const parts = pattern.split("*");
  if (parts.length === 1) return pattern === value;
  const first = parts[0] as string;
  const last = parts[parts.length - 1] as string;
  if (value.length < first.length + last.length || !value.startsWith(first) || !value.endsWith(last)) return false;
  let pos = first.length;
  const end = value.length - last.length;
  for (const mid of parts.slice(1, -1)) {
    const at = value.indexOf(mid, pos);
    if (at === -1 || at + mid.length > end) return false;
    pos = at + mid.length;
  }
  return true;
}

/**
 * Write on a graph (DESIGN.md 6.2): a write.graphs glob matches the graph id, and every anchor touched (the graph's
 * scope plus touchedAnchors) matches a write.anchors glob. Type writers and evidence-only submissions are checked
 * by the caller.
 */
export function canWriteGraph(
  p: Principal,
  graph: { id: string; scope: readonly string[] },
  touchedAnchors: readonly string[],
): boolean {
  if (!p.write.graphs.some((g) => globMatch(g, graph.id))) return false;
  return [...graph.scope, ...touchedAnchors].every((a) => p.write.anchors.some((g) => globMatch(g, a)));
}

/** DESIGN.md 5.7: persons and teams of the owner, and stewards; "role:steward" graphs by stewards only; tools never. */
export function canReview(p: Principal, graph: { id: string; owner: string }): boolean {
  if (p.kind === "tool") return false;
  if (hasRole(p, "steward")) return true;
  if (graph.owner === "role:steward") return false;
  return p.id === graph.owner || p.team === graph.owner;
}

export function hasRole(p: Principal, role: Role): boolean {
  return p.roles.includes(role);
}

export function familyAllowed(p: Pick<Principal, "evidence_families">, f: EvidenceFamily): boolean {
  return p.evidence_families.includes(f);
}

/**
 * header.on_behalf_of (DESIGN.md 6.2): a person is its own origin_person and may only name itself or its team;
 * a tool or team principal may name only ids listed in its acts_for.
 */
export function mayActFor(p: Principal, onBehalfOf: { person?: string; team?: string } | undefined): boolean {
  if (onBehalfOf === undefined) return true;
  const { person, team } = onBehalfOf;
  if (p.kind === "person") return (person === undefined || person === p.id) && (team === undefined || team === p.team);
  return (person === undefined || p.acts_for.includes(person)) && (team === undefined || p.acts_for.includes(team));
}
