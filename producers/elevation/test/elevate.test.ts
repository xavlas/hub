// The whole scan on the fixture hub: what is raised and with which evidence, what stays a hypothesis, what is a gap,
// and a contradiction only from the agent's judgment. The delta passes the kernel's item validation against the
// published functional ontology, as an evidence-only submission of the elevation principal.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, EvidenceSpec, Principal } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { catalogFromFiles, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { configFromEnv } from "../src/config.ts";
import { executableDir } from "../src/elevate.ts";
import { scan } from "../src/pipeline.ts";
import { BATCH, codebase, MAIN, pilot, SOURCES } from "./fixture.ts";

const CATALOG = fileURLToPath(new URL("../../../catalog/", import.meta.url));
const PRINCIPAL: Principal = {
  id: "elevation-pilot",
  kind: "tool",
  team: "team-pilot",
  roles: [],
  evidence_families: ["code", "configuration", "inference"],
  write: { graphs: [], anchors: [] },
  acts_for: ["operator", "team-pilot"],
};
const CNTRY_IDEN = "uses_data(treatment:XPILCA05->database/pilot::column:PAYT.CNTRY_IDEN)";

async function run(judgments: { link: string; note: string; holder?: string }[] = []) {
  const { hub } = pilot();
  const c = { ...configFromEnv({ CODEBASE: codebase(SOURCES), ON_BEHALF_OF: "operator" }), concurrency: 2 };
  return scan(
    hub,
    c,
    judgments,
    () => {},
    () => new Date("2026-10-14T20:00:00Z"),
  );
}

const ev = (items: DeltaItem[], key: string): EvidenceSpec | undefined => {
  const it = items.find((i) => i.op === "add_evidence" && i.ref && "key" in i.ref && i.ref.key === key);
  return it?.op === "add_evidence" ? (it.evidence[0] as EvidenceSpec) : undefined;
};

describe("scan", () => {
  it("raises what the reached code uses, with code evidence on the node that holds the use", async () => {
    const r = await run();
    const outcome = Object.fromEntries(r.report.rows.map((x) => [x.link, [x.outcome, x.reason, x.depth]]));
    expect(outcome["uses_data(treatment:XPILCA05->database/pilot::column:BRANCH.BRANCH_FLAG_TRGT2)"]).toEqual([
      "raised",
      "text",
      1,
    ]);
    expect(outcome["uses_data(treatment:XPILCA05->database/pilot::column:PAYT.PAYT_MONT_VIRT)"]).toEqual([
      "raised",
      "embedded_sql",
      1,
    ]);
    expect(outcome["uses_data(treatment:XPILCA05->database/pilot::table:PAYT)"]).toEqual([
      "raised",
      "embedded_sql (a column of the relation)",
      1,
    ]);
    // Through CBranch::Lire and the member m_oData declared DBBranch in CBranch.h.
    expect(outcome["uses_data(treatment:XPILCA05->database/pilot::column:BRANCH.BRANCH_MONTANT_SEUIL_CRI)"]).toEqual([
      "raised",
      "text",
      3,
    ]);
    expect(outcome["concerns(requirement:S_PIL_600_010->database/pilot::column:BRANCH.BRANCH_FLAG_TRGT2)"]?.[0]).toBe(
      "raised",
    );
    expect(outcome[`code_implements(technical/pilot::file:${MAIN}->treatment:XPILCA05)`]?.[0]).toBe("raised");
    expect(outcome["uses_data(screen:detail-branch->database/pilot::column:BRANCH.BRANCH_FLAG_TRGT2)"]).toEqual([
      "no_executable",
      "source is a screen",
      undefined,
    ]);
    expect(outcome["uses_data(treatment:XPILCA05->unresolved:column:BRANCH.BRANCH_INCONNU)"]?.[0]).toBe("gap");
    // cntry.cntry_iden is CNTRY.CNTRY_IDEN; the code reads PAYT.BANK_CNTRY_IDEN: an absence, and a candidate.
    expect(outcome[CNTRY_IDEN]?.[0]).toBe("absent");
    expect(r.report.candidates.map((c) => [c.link, c.citation])).toEqual([[CNTRY_IDEN, `${BATCH}:5`]]);
    const trgt2 = ev(r.items, "uses_data(treatment:XPILCA05->database/pilot::column:BRANCH.BRANCH_FLAG_TRGT2)");
    expect(trgt2).toMatchObject({
      family: "code",
      target: { element: { key: `method:${BATCH}#CBatchTransfer::Traiter`, graph: "technical/pilot" } },
      citation: `${BATCH}:4`,
    });
    expect(trgt2?.note).toContain('its body names "GetBranchFlagTRGT2"');
    expect(r.items.every((i) => i.op === "add_evidence")).toBe(true);
    expect(r.header).toMatchObject({
      graph: "functional/pilot",
      ontology: "functional@1.0.0",
      on_behalf_of: { person: "operator" },
    });
    expect(r.report.executables[0]).toMatchObject({ subject: "treatment:XPILCA05", skipped_hypothesis_links: 1 });
  });

  it("deposits contrary evidence only for a judged candidate, with the agent's note", async () => {
    const r = await run([{ link: CNTRY_IDEN, note: "The code takes the country from the RIB." }]);
    expect(r.report.rows.find((x) => x.link === CNTRY_IDEN)?.outcome).toBe("contradicted");
    const e = ev(r.items, CNTRY_IDEN);
    expect(e).toMatchObject({ family: "code", polarity: "contradicts", citation: `${BATCH}:5` });
    expect(e?.note).toMatch(/^Elevation, judged by the agent: The code takes the country from the RIB\. Facts: /);
    expect(r.report.unused_judgments).toEqual([]);
    const unmatched = await run([{ link: "uses_data(x->y)", note: "n" }]);
    expect(unmatched.report.unused_judgments).toEqual(["uses_data(x->y)"]);
  });

  it("disowns the code of an executable whose code_implements link is judged contradicted", async () => {
    const key = `code_implements(technical/pilot::file:${MAIN}->treatment:XPILCA05)`;
    const r = await run([{ link: key, note: "Another batch." }]);
    const rows = r.report.rows.filter(
      (x) => x.treatments.includes("treatment:XPILCA05") && x.link_type === "uses_data",
    );
    expect(new Set(rows.map((x) => x.outcome))).toEqual(new Set(["absent", "gap"]));
  });

  it("writes items the kernel accepts for the functional ontology, as an evidence-only submission", async () => {
    const r = await run([{ link: CNTRY_IDEN, note: "The code takes the country from the RIB." }]);
    const catalog = catalogFromFiles(
      readdirSync(CATALOG).flatMap((dir) =>
        readdirSync(join(CATALOG, dir))
          .filter((f) => f.endsWith(".yaml"))
          .map((f) => ({ file: join(CATALOG, dir, f), text: readFileSync(join(CATALOG, dir, f), "utf8") })),
      ),
    );
    const ontology = catalog.get("functional", "1.0.0");
    expect(validateHeader(r.header, catalog, PRINCIPAL)).toEqual([]);
    const errors = r.items.flatMap(
      (item, index) =>
        validateItem(item, {
          ontology,
          catalog,
          graphId: r.header.graph,
          seq: 0,
          index,
          evidenceCatalog: {},
          principal: PRINCIPAL,
          importing: false,
        }).errors,
    );
    expect(errors).toEqual([]);
  });
});

describe("executableDir", () => {
  it("is the directory named after the executable", () => {
    expect(executableDir("Executables_server/XPILCA05/Xpilca05/XPilca05.cpp")).toBe("Executables_server/XPILCA05/");
    expect(executableDir("Executables_server/XAdm41/XAdm41.cpp")).toBe("Executables_server/XAdm41/");
    expect(executableDir("Tools/a/b.cpp")).toBe("Tools/a/");
  });
});
