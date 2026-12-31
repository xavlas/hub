// The ontology drafts of docs/proposals must load with the shipped catalog, in the order they are proposed and
// published (README.md there): each draft is checked by checkDraft against the catalog holding the drafts before it,
// as propose does. A draft published under catalog/ with its proposal line is skipped, so this test retires itself;
// a copy committed before the proposal path ran (no proposal line yet, as workshop, view, the drafts of the field
// chantier, workshop 1.1.0, database 1.1.0, initiative 1.1.0, web_ui 1.1.0, web_ui 1.2.0, anchors 1.1.0, view 1.1.0 and process 1.2.0) is still checked as a draft, against the catalog without that copy. A
// minor version (process 1.1.0, data_access 1.3.0, workshop 1.1.0, database 1.1.0, initiative 1.1.0, web_ui 1.1.0, web_ui 1.2.0, anchors 1.1.0, view 1.1.0, process 1.2.0) is a draft of its own, checked
// against the catalog that holds the versions before it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { catalogFromFiles, checkDraft } from "../../src/ontology/index.ts";
import { CATALOG_DIR } from "./helpers.ts";

const PROPOSALS_DIR = fileURLToPath(new URL("../../../docs/proposals", import.meta.url));

interface Draft {
  name: string;
  version: string;
  draft: string;
}

const ORDER: Draft[] = [
  { name: "database", version: "1.0.0", draft: "database.yaml" },
  { name: "data_access", version: "1.0.0", draft: "data_access.yaml" },
  { name: "functional", version: "1.0.0", draft: "functional.yaml" },
  { name: "process", version: "1.0.0", draft: "process.yaml" },
  { name: "workshop", version: "1.0.0", draft: "workshop.yaml" },
  { name: "view", version: "1.0.0", draft: "view.yaml" },
  { name: "web_ui", version: "1.0.0", draft: "web_ui.yaml" },
  { name: "transaction_engine", version: "1.0.0", draft: "transaction_engine.yaml" },
  { name: "process", version: "1.1.0", draft: "process-1.1.0.yaml" },
  { name: "data_access", version: "1.3.0", draft: "data_access-1.3.0.yaml" },
  { name: "initiative", version: "1.0.0", draft: "initiative.yaml" },
  { name: "workshop", version: "1.1.0", draft: "workshop-1.1.0.yaml" },
  { name: "database", version: "1.1.0", draft: "database-1.1.0.yaml" },
  { name: "initiative", version: "1.1.0", draft: "initiative-1.1.0.yaml" },
  { name: "web_ui", version: "1.1.0", draft: "web_ui-1.1.0.yaml" },
  { name: "web_ui", version: "1.2.0", draft: "web_ui-1.2.0.yaml" },
  { name: "anchors", version: "1.1.0", draft: "anchors-1.1.0.yaml" },
  { name: "view", version: "1.1.0", draft: "view-1.1.0.yaml" },
  { name: "process", version: "1.2.0", draft: "process-1.2.0.yaml" },
];

const fileOf = (d: Pick<Draft, "name" | "version">) => join(CATALOG_DIR, d.name, `${d.version}.yaml`);

/** A draft is pending until catalog/<name>/<version>.yaml exists with its proposal line. */
function pending(d: Draft): boolean {
  const published = fileOf(d);
  return !existsSync(published) || !/^proposal:/m.test(readFileSync(published, "utf8"));
}

/** Every file of catalog/, including drafts published since, except the copies of pending drafts. */
function shipped() {
  const skip = new Set(ORDER.filter(pending).map(fileOf));
  return readdirSync(CATALOG_DIR).flatMap((name) =>
    readdirSync(join(CATALOG_DIR, name))
      .filter((f) => f.endsWith(".yaml") && !skip.has(join(CATALOG_DIR, name, f)))
      .map((f) => ({ file: join(CATALOG_DIR, name, f), text: readFileSync(join(CATALOG_DIR, name, f), "utf8") })),
  );
}

const drafts = ORDER.filter(pending).map((d) => ({
  ...d,
  file: fileOf(d),
  text: readFileSync(join(PROPOSALS_DIR, d.draft), "utf8"),
}));

describe.skipIf(drafts.length === 0)("ontology proposal drafts", () => {
  it("pass checkDraft in publication order", () => {
    const files = shipped();
    for (const d of drafts) {
      expect({ draft: d.draft, issues: checkDraft(d.text, catalogFromFiles(files)) }).toEqual({
        draft: d.draft,
        issues: [],
      });
      files.push({ file: d.file, text: d.text });
    }
  });

  it("load together with the shipped catalog", () => {
    const catalog = catalogFromFiles([...shipped(), ...drafts.map(({ file, text }) => ({ file, text }))]);
    for (const d of drafts) expect(catalog.has(d.name, d.version)).toBe(true);
  });

  it("leave the proposal key to the publication step", () => {
    for (const d of drafts) expect(d.text).not.toMatch(/^proposal:/m);
  });

  it("are copied unchanged into catalog/ when the copy exists", () => {
    for (const d of drafts) if (existsSync(d.file)) expect(readFileSync(d.file, "utf8"), d.draft).toBe(d.text);
  });
});
