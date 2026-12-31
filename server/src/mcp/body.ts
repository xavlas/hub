// Reads the JSON body of a request, bounded (shared by POST /mcp and the POST routes of /app).
import type { IncomingMessage } from "node:http";

export type BodyResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413; message: string };

/** A body above the limit is still read (and dropped) up to this many times the limit, then the socket is cut. */
const DRAIN_FACTOR = 4;

/**
 * Reads and parses a JSON body of at most maxBytes; never buffers more than that. An oversized body is drained
 * before the 413 is sent: answering while the client is still writing makes it see a reset instead of the 413.
 */
export function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<BodyResult> {
  const tooLarge: BodyResult = { ok: false, status: 413, message: `request body above ${maxBytes} bytes` };
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > maxBytes * DRAIN_FACTOR) {
    req.destroy();
    return Promise.resolve(tooLarge);
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    let done = false;
    const settle = (r: BodyResult) => {
      if (done) return;
      done = true;
      resolve(r);
    };
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes * DRAIN_FACTOR) {
        req.destroy();
        settle(tooLarge);
        return;
      }
      if (size > maxBytes) {
        over = true;
        chunks.length = 0;
      }
      if (!over) chunks.push(chunk);
    });
    req.on("end", () => {
      if (over) {
        settle(tooLarge);
        return;
      }
      const text = Buffer.concat(chunks).toString("utf8");
      try {
        settle({ ok: true, value: JSON.parse(text) });
      } catch {
        settle({ ok: false, status: 400, message: "request body is not valid JSON" });
      }
    });
    req.on("error", (e) => {
      if (done) return;
      done = true;
      reject(e);
    });
  });
}
