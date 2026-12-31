// The body fingerprint of a symbol (technical@1.1.0 body_hash, docs/KERNEL-FRESHNESS-BRIEF.md point 1). Indentation,
// line endings and blank lines are ignored so that a reformatting or a line shift does not read as a change; any other
// character of the body, comments included, does.
import { createHash } from "node:crypto";

/** Lines startLine..endLine (1-based, inclusive) of text, `\r` removed, trimmed, blank lines dropped, sha256, 24 hex. */
export function symbolFingerprint(text: string, startLine: number, endLine: number): string {
  const lines = text
    .replaceAll("\r", "")
    .split("\n")
    .slice(Math.max(0, startLine - 1), Math.max(0, endLine));
  const body = lines
    .map((l) => l.trim())
    .filter((l) => l !== "")
    .join("\n");
  return createHash("sha256").update(body, "utf8").digest("hex").slice(0, 24);
}
