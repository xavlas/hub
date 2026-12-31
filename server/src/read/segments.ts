import { KanopaiError } from "../core/index.ts";
import type { KeysetCursor } from "./cursor.ts";

/** One keyset-paged query of a read that spans several (one graph, one relation class, ...). */
export interface Segment<T> {
  key: string;
  /** Rows with id > after, ordered by id, at most limit. */
  run(after: string, limit: number): Promise<T[]>;
}

/**
 * Pages over segments in order, each by keyset on id. The cursor names the segment, so a page that ends inside
 * a segment resumes there and an exhausted segment is never queried again.
 */
export async function pageSegments<T>(
  segments: readonly Segment<T>[],
  idOf: (row: T) => string,
  cursor: KeysetCursor | null,
  limit: number,
): Promise<{ items: T[]; next: KeysetCursor | null }> {
  let index = 0;
  let after = "";
  if (cursor) {
    index = segments.findIndex((s) => s.key === cursor.k);
    if (index < 0) {
      throw new KanopaiError(
        "INVALID_ARGUMENT",
        "the cursor does not belong to this request",
        "Repeat the request with the same filters as the page that returned the cursor.",
      );
    }
    after = cursor.a;
  }
  const items: T[] = [];
  for (; index < segments.length; index++, after = "") {
    const segment = segments[index] as Segment<T>;
    const remaining = limit - items.length;
    const rows = await segment.run(after, remaining + 1);
    if (rows.length > remaining) {
      items.push(...rows.slice(0, remaining));
      return { items, next: { k: segment.key, a: idOf(items[items.length - 1] as T) } };
    }
    items.push(...rows);
    if (items.length === limit) {
      const following = segments[index + 1];
      return { items, next: following ? { k: following.key, a: "" } : null };
    }
  }
  return { items, next: null };
}
