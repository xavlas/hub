// Conversion between driver values and plain JavaScript values.
import neo4j from "neo4j-driver";

/** Converts driver values recursively: Integer -> number, temporal -> ISO string, Node/Relationship -> properties. */
export function toPlain(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== "object") return value;
  if (neo4j.isInt(value)) return value.toNumber();
  if (Array.isArray(value)) return value.map(toPlain);
  if (neo4j.isNode(value) || neo4j.isRelationship(value) || neo4j.isUnboundRelationship(value)) {
    return toPlain(value.properties);
  }
  if (neo4j.isPath(value)) {
    return {
      start: toPlain(value.start),
      end: toPlain(value.end),
      segments: value.segments.map((s) => ({
        start: toPlain(s.start),
        relationship: toPlain(s.relationship),
        end: toPlain(s.end),
      })),
    };
  }
  if (
    neo4j.isDate(value) ||
    neo4j.isDateTime(value) ||
    neo4j.isLocalDateTime(value) ||
    neo4j.isTime(value) ||
    neo4j.isLocalTime(value) ||
    neo4j.isDuration(value)
  ) {
    return value.toString();
  }
  if (neo4j.isPoint(value)) {
    const p: Record<string, number> = { srid: toPlain(value.srid) as number, x: value.x, y: value.y };
    if (value.z !== undefined) p.z = value.z;
    return p;
  }
  if (value instanceof Uint8Array) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = toPlain(v);
  return out;
}

export function plainProps(value: unknown): Record<string, unknown> {
  const p = toPlain(value);
  return p !== null && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
}

/**
 * Prepares a value for the driver. Safe integers become Neo4j integers (a JS number is otherwise sent as a float,
 * stored as 120.0 and refused by LIMIT); a numeric list stays homogeneous (all integers, or all floats).
 */
export function toNeo4j(value: unknown): unknown {
  if (typeof value === "number") return Number.isSafeInteger(value) ? neo4j.int(value) : value;
  if (value === null || value === undefined || typeof value !== "object") return value;
  if (neo4j.isInt(value)) return value;
  if (Array.isArray(value)) {
    if (value.length > 0 && value.every((v) => typeof v === "number")) {
      return value.every((v) => Number.isSafeInteger(v)) ? value.map((v) => neo4j.int(v)) : value;
    }
    return value.map(toNeo4j);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) out[k] = toNeo4j(v);
  }
  return out;
}

/**
 * Property map of an element, an evidence or an event, ready for `SET x = $props`: undefined dropped, numbers
 * converted. Neo4j stores only scalars and homogeneous lists of scalars, so a map value is refused here, with the
 * property name, instead of failing later inside the transaction.
 */
export function toNeo4jProps(props: Readonly<Record<string, unknown>>, where = "props"): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (v !== null && typeof v === "object" && !Array.isArray(v) && !neo4j.isInt(v)) {
      throw new Error(`${where}: property "${k}" is a map; Neo4j stores only scalars and lists of scalars`);
    }
    if (Array.isArray(v) && v.some((x) => x !== null && typeof x === "object" && !neo4j.isInt(x))) {
      throw new Error(`${where}: property "${k}" is a list of maps; Neo4j stores only lists of scalars`);
    }
    out[k] = toNeo4j(v);
  }
  return out;
}

/** Neo4j integer for LIMIT, SKIP and integer comparisons. */
export function int(n: number): unknown {
  return neo4j.int(Math.trunc(n));
}
