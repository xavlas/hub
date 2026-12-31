// The bounded text search reads names the way pilot code writes them, and refuses the occurrences that belong to
// another relation.
import { describe, expect, it } from "vitest";
import type { Reached } from "../src/reach.ts";
import {
  codeLines,
  columnMatcher,
  findInSymbols,
  findSharedColumn,
  qualifierBefore,
  relationMatcher,
  relationOf,
  type Schema,
  SourceFiles,
  variantMatcher,
} from "../src/search.ts";
import { codebase } from "./fixture.ts";

const SCHEMA: Schema = {
  relations: new Set(["PAYT", "CNTRY", "BRANCH", "VPAYT", "RATE_WHLD_PLAN", "VCHK_CTRL_MOVE", "MOVE", "ECHE"]),
  columns: new Set(["PAYT.CNTRY_IDEN", "PAYT.BANK_CNTRY_IDEN", "PAYT.PAYT_MONT", "VPAYT.PAYT_MONT"]),
  derived: new Map([["VPAYT.PAYT_MONT", ["PAYT.PAYT_MONT"]]]),
};

function reached(file: string, key: string, start: number, end: number, depth = 1): Reached {
  return {
    id: key,
    key,
    type: "method",
    depth,
    parent: null,
    via: null,
    name: key,
    file,
    startLine: start,
    endLine: end,
    gap: false,
  };
}

describe("codeLines", () => {
  it("blanks comments and keeps string literals", () => {
    const lines = codeLines(
      ["a = 1; // PAYT_MONT", "/* PAYT_MONT", "still */ b", 's = "// not a comment PAYT";'].join("\n"),
    );
    expect(lines[0]).toBe("a = 1; ");
    expect(lines[1]?.trim()).toBe("");
    expect(lines[2]?.trim()).toBe("b");
    expect(lines[3]).toContain("// not a comment PAYT");
  });
});

describe("qualifierBefore and relationOf", () => {
  it("reads the identifier before . -> and ::, skipping an index or a call", () => {
    const at = (line: string, name: string) => qualifierBefore(line, line.indexOf(name));
    expect(at("cntry.cntry_iden", "cntry_iden")).toBe("cntry");
    expect(at("NTUPLE_PAYT::cntry_iden", "cntry_iden")).toBe("NTUPLE_PAYT");
    expect(at("pSI_vchk_ctrl_move[i].share_id", "share_id")).toBe("pSI_vchk_ctrl_move");
    expect(at("p->branch_montant", "branch_montant")).toBe("p");
    expect(at("x = share_id", "share_id")).toBeNull();
  });

  it("maps a mirroring identifier to its relation, the longest first", () => {
    expect(relationOf("pSIRateWhldPlan", SCHEMA)).toBe("RATE_WHLD_PLAN");
    expect(relationOf("pSI_vchk_ctrl_move", SCHEMA)).toBe("VCHK_CTRL_MOVE");
    expect(relationOf("oBranch", SCHEMA)).toBe("BRANCH");
    expect(relationOf("oPlanAllocation", SCHEMA)).toBeNull();
  });
});

describe("matchers", () => {
  it("finds a column, its accessors and members, never a longer name", () => {
    const m = columnMatcher("BRANCH", "BRANCH_FLAG_TRGT2", SCHEMA);
    expect(m("if (strcmp(oBranch.GetBranchFlagTRGT2(), FLG_Y) == 0)")).toBe("GetBranchFlagTRGT2");
    expect(m("strcpy(m_cBranchFlagTRGT2, x);")).toBe("m_cBranchFlagTRGT2");
    expect(m("rs->get(BRANCH_RANG(branch_flag_trgt2))")).toBe("branch_flag_trgt2");
    expect(m("branch_flag_trgt2_old = 1")).toBeNull();
    expect(m("cBranchFlagTRGT2 = 1")).toBeNull();
  });

  it("refuses a column qualified by another relation unless a view column derives from it", () => {
    const m = columnMatcher("PAYT", "PAYT_MONT", SCHEMA);
    expect(m('" AND PAYT.PAYT_MONT > 0 "')).toBe("PAYT_MONT");
    expect(m('" vpayt.payt_mont > 0 "')).toBe("payt_mont");
    expect(columnMatcher("PAYT", "CNTRY_IDEN", SCHEMA)("cntry.cntry_iden = 1")).toBeNull();
  });

  it("finds a relation as SQL text or as an identifier that mirrors it", () => {
    const m = relationMatcher("RATE_WHLD_PLAN");
    expect(m("CRateWhldPlan oRateShare;")).toBe("CRateWhldPlan");
    expect(m('sTable = "RATE_WHLD_PLAN";')).toBe("RATE_WHLD_PLAN");
    expect(m("SI_rate_whld_plan* p;")).toBe("SI_rate_whld_plan");
    expect(m("CRateShare o;")).toBeNull();
  });

  it("finds a variant column of the same relation", () => {
    const m = variantMatcher("PAYT", "CNTRY_IDEN", SCHEMA);
    expect(m("GetCntry(pSIPayt[n].bank_cntry_iden)")).toBe("bank_cntry_iden");
    expect(m("cntry.cntry_iden")).toBeNull();
  });
});

describe("search in reached methods", () => {
  const root = codebase({
    "A.cpp": [
      "void A::f() {",
      "  // GetBranchFlagTRGT2 in a comment",
      "  x = 1;",
      "}",
      "void A::g() {",
      "  oBranch.GetBranchFlagTRGT2();",
      "}",
    ].join("\n"),
    "B.cpp": [
      "void B::shared() {",
      "  SC_eche rCle;",
      "  strcpy(rCle.sec_id, v);",
      "  CPlanAllocation oPlan;",
      "  oPlan.GetSEC_ID();",
      '  s = " ORDER BY SHARE_ID ";',
      '  t = "VCHK_CTRL_MOVE";',
      "  q = pSI_vchk_ctrl_move[i].move_iden;",
      "}",
    ].join("\n"),
  });
  const files = new SourceFiles(root);

  it("searches only the line ranges of reached methods, shallowest first", () => {
    const hits = findInSymbols(
      files,
      [reached("A.cpp", "A::f", 1, 4), reached("A.cpp", "A::g", 5, 7, 2)],
      columnMatcher("BRANCH", "BRANCH_FLAG_TRGT2", SCHEMA),
    );
    expect(hits.map((h) => [h.symbol.key, h.line, h.matched])).toEqual([["A::g", 6, "GetBranchFlagTRGT2"]]);
    expect(
      findInSymbols(files, [reached("A.cpp", "A::f", 1, 4)], columnMatcher("BRANCH", "BRANCH_FLAG_TRGT2", SCHEMA)),
    ).toEqual([]);
  });

  it("ties a shared column to the cited relation by qualifier, declaration or statement", () => {
    const b = [reached("B.cpp", "B::shared", 1, 9)];
    expect(findSharedColumn(files, b, "ECHE", "SEC_ID", SCHEMA)[0]).toMatchObject({
      line: 3,
      relationLine: 2,
      matched: "rCle.sec_id",
    });
    expect(findSharedColumn(files, b, "VCHK_CTRL_MOVE", "SHARE_ID", SCHEMA)[0]).toMatchObject({
      line: 6,
      relationLine: 7,
    });
    // oPlan is a CPlanAllocation, not a VCR; pSI_vchk_ctrl_move is VCHK_CTRL_MOVE, not MOVE.
    expect(findSharedColumn(files, b, "VCR", "SEC_ID", SCHEMA)).toEqual([]);
    expect(findSharedColumn(files, b, "MOVE", "MOVE_IDEN", SCHEMA)).toEqual([]);
  });

  it("reads files as latin1 and counts the missing ones, not the probes", () => {
    expect(files.code("nope.h", true)).toBeNull();
    expect(files.code("none.cpp")).toBeNull();
    expect(files.missing).toEqual(["none.cpp"]);
  });
});
