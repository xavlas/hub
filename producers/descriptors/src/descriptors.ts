// Reading of the JSON descriptors of the pilot data layer (<codebase>/JSON/<Objet>.json): for one object, its
// table, its row structure and the operations of its DB class, each with the Pro*C function that implements it.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Binding {
  /** Operation of the DB class ("SelectCle"). */
  nom: string;
  /** Pro*C function ("PCALLOWSelectCle"). */
  pcFonction: string;
  params: string[];
  sortie: string;
}

export interface Descriptor {
  /** Path relative to the repository root. */
  path: string;
  objet: string;
  table: string;
  si: string;
  /** Entries of "fonctions", bound or not. */
  operations: number;
  /** Entries with a non-empty pcFonction, in file order; an entry that names two functions gives two bindings. */
  bindings: Binding[];
  /** pcFonction values that name no function ("No PC function"), as written. */
  notNames: string[];
  contentHash: string;
  encoding: "utf-8" | "iso-8859-1";
}

export interface ReadFailure {
  path: string;
  reason: string;
}

export interface DescriptorRead {
  descriptors: Descriptor[];
  failures: ReadFailure[];
}

const IDENTIFIER = /^[A-Za-z_]\w*$/;
const UTF8 = new TextDecoder("utf-8", { fatal: true });

/** pilot files are ISO-8859-1; a file whose high bytes form valid UTF-8 is read as UTF-8. */
function decode(bytes: Buffer): { text: string; encoding: Descriptor["encoding"] } {
  if (bytes.some((b) => b >= 0x80)) {
    try {
      return { text: UTF8.decode(bytes), encoding: "utf-8" };
    } catch {
      return { text: bytes.toString("latin1"), encoding: "iso-8859-1" };
    }
  }
  return { text: bytes.toString("latin1"), encoding: "iso-8859-1" };
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** One descriptor from its bytes; throws when the file is not a descriptor. */
export function parseDescriptor(path: string, bytes: Buffer): Descriptor {
  const { text, encoding } = decode(bytes);
  const doc = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as Record<string, unknown>;
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) throw new Error("not a JSON object");
  // RetRightMulti.json describes a view and its fields only: a descriptor without operations.
  const fonctions = Array.isArray(doc.fonctions) ? (doc.fonctions as unknown[]) : [];
  const stem = path.slice(path.lastIndexOf("/") + 1).replace(/\.json$/i, "");
  // SequenceBatch.json names its object in "nom" and has no "objet".
  const objet = str(doc.objet) || str(doc.nom) || stem;
  const bindings: Binding[] = [];
  const notNames: string[] = [];
  for (const f of fonctions) {
    if (typeof f !== "object" || f === null) continue;
    const o = f as Record<string, unknown>;
    const nom = str(o.nom);
    const value = str(o.pcFonction);
    if (nom === "" || value === "") continue;
    const params = Array.isArray(o.params)
      ? o.params.map((p) => str((p as Record<string, unknown> | null)?.type)).filter((t) => t !== "")
      : [];
    // "PCLEDGInitArray, PCLEDGInitStruct" names two functions; "No PC function" names none.
    for (const name of value.split(",").map((n) => n.trim())) {
      if (IDENTIFIER.test(name)) bindings.push({ nom, pcFonction: name, params, sortie: str(o.sortie) });
      else notNames.push(name);
    }
  }
  return {
    path,
    objet,
    table: str(doc.table).toUpperCase(),
    si: str(doc.si),
    operations: fonctions.length,
    bindings,
    notNames,
    contentHash: createHash("sha256").update(bytes).digest("hex"),
    encoding,
  };
}

/** Every *.json file of the directory (not recursive), sorted by path; unreadable files are reported, not skipped silently. */
export function readDescriptors(codebase: string, dir: string): DescriptorRead {
  const names = readdirSync(join(codebase, dir))
    .filter((n) => n.toLowerCase().endsWith(".json"))
    .sort();
  const descriptors: Descriptor[] = [];
  const failures: ReadFailure[] = [];
  for (const name of names) {
    const path = `${dir}/${name}`;
    try {
      descriptors.push(parseDescriptor(path, readFileSync(join(codebase, path))));
    } catch (e) {
      failures.push({ path, reason: (e as Error).message });
    }
  }
  return { descriptors, failures };
}
