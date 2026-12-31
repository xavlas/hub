// M2 is built in parallel with M1: in the M2 worktree, server/src/core is a stub that throws. Each M2 test file
// mocks core with this module, which keeps every real M1 export that works and replaces only the ones that still
// throw "not implemented" by minimal versions of DESIGN.md 11.2 (M1). After the merge the real M1 is used throughout.
import { createHash } from "node:crypto";
import {
  ANCHOR_TYPES,
  type AnchorType,
  type ErrorCode,
  type Principal,
  type Ref,
  type Role,
} from "../../src/contract/index.ts";
import type * as Core from "../../src/core/index.ts";

class KanopaiErrorShim extends Error {
  readonly code: ErrorCode;
  readonly hint: string;
  readonly details: unknown;
  constructor(code: ErrorCode, message: string, hint = "", details?: unknown) {
    super(message);
    this.name = "KanopaiError";
    this.code = code;
    this.hint = hint;
    this.details = details;
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new Error("non-finite number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

const sha256Hex = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const ANCHOR_RE = new RegExp(`^(${ANCHOR_TYPES.join("|")}):([a-z0-9][a-z0-9._-]{0,62})$`);

function canonRef(ref: Ref, submissionGraph: string): string {
  if ("id" in ref) return `#${ref.id}`;
  if ("anchor" in ref) return `@${ref.anchor}`;
  return ref.graph === undefined || ref.graph === submissionGraph ? ref.key : `${ref.graph}::${ref.key}`;
}

const fallbacks = {
  KanopaiError: KanopaiErrorShim,
  isKanopaiError: (e: unknown) => e instanceof KanopaiErrorShim,
  canonicalJson,
  sha256Hex,
  stableHash: (value: unknown, hexChars = 24) => sha256Hex(canonicalJson(value)).slice(0, hexChars),
  parseAnchorId: (id: string) => {
    const m = ANCHOR_RE.exec(id);
    return m ? { type: m[1] as AnchorType, slug: m[2] as string } : null;
  },
  hasRole: (p: Principal, role: Role) => p.roles.includes(role),
  canonRef,
  defaultLinkKey: (type: string, source: Ref, target: Ref, g: string) =>
    `${type}(${canonRef(source, g)}->${canonRef(target, g)})`,
};

function isStub(probe: () => unknown): boolean {
  try {
    probe();
    return false;
  } catch (e) {
    return e instanceof Error && e.message.startsWith("not implemented");
  }
}

export function coreWithFallback(real: typeof Core): typeof Core {
  const probes: Record<keyof typeof fallbacks, () => unknown> = {
    KanopaiError: () => new real.KanopaiError("INTERNAL", "probe"),
    isKanopaiError: () => real.isKanopaiError(null),
    canonicalJson: () => real.canonicalJson({}),
    sha256Hex: () => real.sha256Hex(""),
    stableHash: () => real.stableHash({}),
    parseAnchorId: () => real.parseAnchorId("application:x"),
    hasRole: () => real.hasRole({ roles: [] } as unknown as Principal, "steward"),
    canonRef: () => real.canonRef({ key: "k" }, "g"),
    defaultLinkKey: () => real.defaultLinkKey("t", { key: "a" }, { key: "b" }, "g"),
  };
  const out: Record<string, unknown> = { ...real };
  for (const name of Object.keys(fallbacks) as (keyof typeof fallbacks)[]) {
    if (isStub(probes[name])) out[name] = fallbacks[name];
  }
  return out as typeof Core;
}
