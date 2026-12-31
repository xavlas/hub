// Audience of an ontology (docs/FOUNDATIONS-BRIEF.md 1.ter): the header's `audience` key when the document declares
// one, else the server's default table (compose/config/audiences.yaml), else nothing.
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";
import type { Audience } from "../contract/index.ts";
import { KanopaiError } from "../core/index.ts";
import { audienceSchema } from "./grammar.ts";
import type { Catalog } from "./types.ts";

/** Ontology name -> its default audiences, for the ontologies whose documents have no `audience` key. */
export type AudienceTable = Readonly<Record<string, readonly Audience[]>>;

/** The header value (one audience or a list) as a list; [] when absent. */
export function audienceList(value: Audience | readonly Audience[] | undefined): Audience[] {
  if (value === undefined) return [];
  return typeof value === "string" ? [value] : [...value];
}

const tableSchema = z.strictObject({
  ontologies: z.record(z.string().regex(/^[a-z][a-z0-9_]*$/, "must be an ontology name"), audienceSchema).default({}),
});

function invalid(message: string, details?: unknown): KanopaiError {
  return new KanopaiError(
    "INVALID_ARGUMENT",
    `audiences file: ${message}`,
    "Fix the audiences file (docs/DESIGN.md section 3.1) and restart the server.",
    details,
  );
}

export function parseAudienceTable(yamlText: string): AudienceTable {
  let doc: unknown;
  try {
    doc = parse(yamlText, { uniqueKeys: true }) ?? {};
  } catch (e) {
    throw invalid(`not valid YAML: ${(e as Error).message}`);
  }
  const res = tableSchema.safeParse(doc);
  if (!res.success) {
    const issues = res.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    throw invalid(issues.join("; "), { issues });
  }
  const table: Record<string, readonly Audience[]> = {};
  for (const [name, value] of Object.entries(res.data.ontologies)) table[name] = Object.freeze(audienceList(value));
  return Object.freeze(table);
}

/** The table of the file; an absent file is an empty table (the server starts without it). */
export function loadAudienceTable(file: string): AudienceTable {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return Object.freeze({});
    throw invalid(`cannot read ${file}: ${(e as Error).message}`);
  }
  return parseAudienceTable(text);
}

/**
 * Audiences of an ontology: the `audience` key of its latest published version (or of the given version) when
 * declared, else the table entry, else []. An ontology missing from the catalog falls back on the table.
 */
export function audienceOf(
  catalog: Pick<Catalog, "has" | "get">,
  table: AudienceTable,
  ontology: string,
  version?: string,
): Audience[] {
  const own = catalog.has(ontology, version) ? catalog.get(ontology, version).audience : [];
  if (own.length > 0) return [...own];
  return [...(table[ontology] ?? [])];
}
