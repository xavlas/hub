import { createHash } from "node:crypto";

/** JSON with object keys sorted, no whitespace, undefined dropped, arrays kept in order; throws on NaN, Infinity, cycles. */
export function canonicalJson(value: unknown): string {
  const out = write(value, new Set());
  if (out === undefined) throw new TypeError("canonicalJson: the top-level value is undefined");
  return out;
}

// Returns undefined for a value JSON leaves out (undefined). Objects drop it; arrays write null instead, as
// JSON.stringify does, so that positions are kept.
function write(value: unknown, ancestors: Set<object>): string | undefined {
  if (value === undefined) return undefined;
  if (value === null) return "null";
  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`canonicalJson: ${value} is not representable in JSON`);
      return JSON.stringify(value);
    case "object":
      break;
    default:
      throw new TypeError(`canonicalJson: a ${typeof value} is not a JSON value`);
  }
  const obj = value as object & { toJSON?: () => unknown };
  if (typeof obj.toJSON === "function") return write(obj.toJSON(), ancestors);
  if (ancestors.has(obj)) throw new TypeError("canonicalJson: cyclic structure");
  ancestors.add(obj);
  let out: string;
  if (Array.isArray(obj)) {
    out = `[${obj.map((v) => write(v, ancestors) ?? "null").join(",")}]`;
  } else {
    const rec = obj as Record<string, unknown>;
    const parts: string[] = [];
    for (const k of Object.keys(rec).sort()) {
      const v = write(rec[k], ancestors);
      if (v !== undefined) parts.push(`${JSON.stringify(k)}:${v}`);
    }
    out = `{${parts.join(",")}}`;
  }
  ancestors.delete(obj);
  return out;
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** sha256Hex(canonicalJson(value)).slice(0, hexChars), hexChars defaults to 24. */
export function stableHash(value: unknown, hexChars = 24): string {
  return sha256Hex(canonicalJson(value)).slice(0, hexChars);
}
