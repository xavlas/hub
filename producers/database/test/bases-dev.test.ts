// Dry run over the whole DDL root of a local codebase (codebasetest/Bases/Dev, git-ignored): runs only where that codebase
// is present. Every item must pass the kernel's validation; the counts are those of docs/measurements/pilot-database.md
// within a margin, so that a parser change that loses objects shows here.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem } from "@kanopai/server/contract";
import { afterAll, describe, expect, it } from "vitest";
import { countLines, openDelta, parseSchema } from "../src/pipeline.ts";
import { checkDelta } from "./ontology-check.ts";

const CODEBASE = fileURLToPath(new URL("../../../codebasetest", import.meta.url));
const present = existsSync(join(CODEBASE, "Bases", "Dev"));
const dir = mkdtempSync(join(tmpdir(), "kanopai-bases-dev-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.skipIf(!present)("dry run over codebasetest/Bases/Dev", () => {
  it("reads every file and produces a delta the kernel accepts", { timeout: 300_000 }, async () => {
    const r = parseSchema({
      app: "pilot",
      repo: "pilot",
      codebase: CODEBASE,
      schemaDir: "Bases/Dev",
      owner: "PILDBA",
      scratch: join(dir, "scratch.db"),
      deltaFile: join(dir, "delta.ndjson"),
      onBehalfOf: null,
    });
    for (const line of countLines(r)) console.log(line);
    expect(r.read.files).toBeGreaterThan(2000);
    expect(r.read.unparsed / r.read.statements).toBeLessThan(0.001);
    const n = r.counts.nodes;
    expect(n.table).toBeGreaterThan(480);
    expect(n.column).toBeGreaterThan(9000);
    expect(n.view).toBeGreaterThan(120);
    expect(n.package).toBeGreaterThan(40);
    expect(n.package_body).toBeGreaterThan(40);
    expect(n.procedure).toBeGreaterThan(300);
    expect(n.function).toBeGreaterThan(380);
    expect(n.trigger).toBeGreaterThan(125);
    expect(n.index).toBeGreaterThan(650);
    expect(n.sequence).toBeGreaterThan(70);
    expect(r.counts.links.references).toBeGreaterThan(25_000);
    const d = await openDelta(r.deltaFile);
    const items: DeltaItem[] = [];
    for await (const item of d.items) items.push(item);
    const check = checkDelta(d.header, items);
    expect(check).toEqual({ errors: [], warnings: 0, duplicateKeys: [], missingEndpoints: [], endpointErrors: [] });
    const keys = new Set(items.flatMap((i) => (i.op === "upsert_node" ? [i.key] : [])));
    // Packages/archive_restore_cour.sql selects COUR.ROWID: a pseudo-column, not a column of COUR.
    expect([...keys].filter((k) => /^column:[^.]+\.(ROWID|ROWNUM|ORA_ROWSCN)$/.test(k))).toEqual([]);
    // Procedures/GET_DUPLICATE_TAXID.sql starts with CREATE OR REPLACE PROCEDURE PROCEDURE: a defect, not a procedure.
    expect(
      [...keys].filter((k) => /^(procedure|function|package|trigger):(PROCEDURE|FUNCTION|PACKAGE|BODY)$/.test(k)),
    ).toEqual([]);
    const doublon = items.find(
      (i) => i.op === "upsert_node" && i.key === "file:Bases/Dev/Procedures/GET_DUPLICATE_TAXID.sql",
    );
    expect(doublon?.op === "upsert_node" ? doublon.gap?.reason : null).toBe("parse_failure");
    // A TABLE.NAME of code that no structural statement names is not a column (titu.NISSUIDEN of a local record).
    expect(keys.has("column:TITU.NISSUIDEN")).toBe(false);
  });
});
