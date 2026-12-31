import { KanopaiError } from "../core/index.ts";

const CURSOR_HINT = "Pass next_cursor exactly as the previous page returned it, or omit cursor for the first page.";

/** Opaque keyset cursor: base64url of the JSON of the last sort key. */
export function encodeCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function decodeCursor<T>(cursor: string | undefined): T | null {
  if (cursor === undefined || cursor === null || cursor === "") return null;
  if (typeof cursor !== "string" || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    throw new KanopaiError("INVALID_ARGUMENT", "invalid cursor", CURSOR_HINT);
  }
  try {
    return JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as T;
  } catch {
    throw new KanopaiError("INVALID_ARGUMENT", "invalid cursor", CURSOR_HINT);
  }
}

function invalidForOperation(): KanopaiError {
  return new KanopaiError("INVALID_ARGUMENT", "invalid cursor for this operation", CURSOR_HINT);
}

/** Keyset position: segment key (reads that span several queries) and the last id returned. */
export interface KeysetCursor {
  k: string;
  a: string;
}

export function decodeKeyset(cursor: string | undefined): KeysetCursor | null {
  const c = decodeCursor<Partial<KeysetCursor>>(cursor);
  if (c === null) return null;
  if (typeof c !== "object" || typeof c.k !== "string" || typeof c.a !== "string") throw invalidForOperation();
  return { k: c.k, a: c.a };
}

/** Offset position of a fulltext search (ordered by score, paged by offset up to max). */
export function decodeOffset(cursor: string | undefined, max: number): number {
  const c = decodeCursor<{ o?: unknown }>(cursor);
  if (c === null) return 0;
  if (typeof c !== "object" || typeof c.o !== "number" || !Number.isInteger(c.o) || c.o < 0) {
    throw invalidForOperation();
  }
  if (c.o > max) {
    throw new KanopaiError(
      "LIMIT_EXCEEDED",
      `fulltext results are paged up to offset ${max}`,
      "Narrow the search with a type, an ontology or a more precise text.",
    );
  }
  return c.o;
}

/** Position of a time-ordered read (history, notifications). */
export interface TimeCursor {
  at: string;
  id: string;
}

export function decodeTime(cursor: string | undefined): TimeCursor | null {
  const c = decodeCursor<Partial<TimeCursor>>(cursor);
  if (c === null) return null;
  if (typeof c !== "object" || typeof c.at !== "string" || typeof c.id !== "string") throw invalidForOperation();
  return { at: c.at, id: c.id };
}
