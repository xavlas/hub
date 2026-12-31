// Parsing helpers for docs/READ-LAYER.md and docs/DESIGN.md, shared by the unit test (the document matches the
// design) and the integration test (every key present in the database is documented, the examples run).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));

export function readDoc(relative: string): string {
  return readFileSync(`${root}${relative}`, "utf8");
}

export const readLayerDoc = (): string => readDoc("docs/READ-LAYER.md");
export const designDoc = (): string => readDoc("docs/DESIGN.md");

/** Every `code` token of the document: property names, labels, relationship types. */
export function documentedTokens(doc: string): Set<string> {
  return new Set([...doc.matchAll(/`([^`\n]+)`/g)].map((m) => m[1] as string));
}

/** The statements of the first ```cypher block after `heading`, split on the final ";" of each. */
export function cypherExamples(doc: string, heading: string): string[] {
  const from = doc.indexOf(heading);
  if (from < 0) throw new Error(`heading not found: ${heading}`);
  const block = /```cypher\n([\s\S]*?)```/.exec(doc.slice(from))?.[1];
  if (!block) throw new Error(`no cypher block after ${heading}`);
  return block
    .split(/;\s*\n/)
    .map((q) => q.trim().replace(/;$/, ""))
    .filter((q) => q.replace(/\/\/.*$/gm, "").trim() !== "");
}

export function normalizeCypher(q: string): string {
  return q.replace(/\s+/g, " ").trim();
}

/** Property names of the `(:Label {a, b?, c: 'x'|'y', d[]})` bullets of DESIGN.md section 2.2. */
export function designLabelProperties(design: string, label: string): string[] {
  const line = design.split("\n").find((l) => l.startsWith(`- \`(:${label} {`));
  if (!line) throw new Error(`no property list for ${label} in DESIGN.md`);
  const inner = line.slice(line.indexOf("{") + 1, line.indexOf("})"));
  const names: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of inner) {
    if (ch === "[" || ch === "(") depth++;
    if (ch === "]" || ch === ")") depth--;
    if (ch === "," && depth === 0) {
      names.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  names.push(current);
  return names.map((n) => (/^\s*([a-z_]+)/.exec(n)?.[1] ?? "").trim()).filter((n) => n !== "");
}

export const READ_ONLY_SENTENCE =
  "The read layer is read-only by contract, not by enforcement. Any write through it is a breach: everything that enters KanopAI goes through a submission, and the next apply may overwrite what was written outside one.";
