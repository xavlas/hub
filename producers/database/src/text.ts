// Bytes of a script file -> text. Pilot mixes Latin-1 and UTF-8 files (944 and 192 of 2,064 in Bases/Dev), so
// a file is UTF-8 when its bytes decode strictly as UTF-8 and ISO-8859-1 otherwise (database ontology, sql_file).
import { createHash } from "node:crypto";

export type Encoding = "utf-8" | "iso-8859-1";

const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
const LATIN1 = new TextDecoder("latin1");

export function decode(bytes: Uint8Array): { text: string; encoding: Encoding } {
  try {
    return { text: UTF8.decode(bytes), encoding: "utf-8" };
  } catch {
    // WHATWG "latin1" is windows-1252, a superset that keeps 0x80-0x9F printable; Oracle scripts never rely on C1.
    return { text: LATIN1.decode(bytes), encoding: "iso-8859-1" };
  }
}

export function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}
