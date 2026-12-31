import { describe, expect, it } from "vitest";
import { ALLOWED_REL_TYPES, doctorWith, type Runner } from "../../src/mcp/doctor.ts";

type Answer = (params: Record<string, unknown>) => Record<string, unknown>[];

/** Answers each query by the first rule whose pattern it contains; [] otherwise. */
function runner(rules: [RegExp, Answer][], seen: string[] = []): Runner {
  return async (query, params = {}) => {
    seen.push(query);
    for (const [re, answer] of rules) if (re.test(query)) return answer(params);
    return [];
  };
}

const CLEAN: [RegExp, Answer][] = [
  [/MATCH \(s:Submission\)/, () => [{ ids: ["s-1"] }]],
  [/db\.labels/, () => [{ labels: ["Graph", "Node", "Anchor", "Evidence", "Event", "Submission", "_Hub"] }]],
  [/db\.relationshipTypes/, () => [{ types: [...ALLOWED_REL_TYPES] }]],
];

describe("doctor", () => {
  it("reports nothing on a clean database", async () => {
    const seen: string[] = [];
    expect(await doctorWith(runner(CLEAN, seen))).toEqual({ ok: true, findings: [] });
    expect(seen.some((q) => q.includes("updated_in_submission"))).toBe(true);
  });

  it("reports a node written outside a submission, with a sample", async () => {
    const run = runner([
      [
        /MATCH \(e:Node\) WHERE NOT coalesce\(e\.updated_in_submission.*count\(\*\)/,
        (p) => {
          expect(p.applied).toEqual(["s-1"]);
          return [{ graph_id: "technical/pilot", count: 1 }];
        },
      ],
      [/MATCH \(e:Node\) WHERE NOT coalesce.*RETURN e\.id AS id/, () => [{ id: "n-intruder" }]],
      ...CLEAN,
    ]);
    const r = await doctorWith(run);
    expect(r.ok).toBe(false);
    expect(r.findings).toEqual([
      "1 nodes written outside an applied submission in graph technical/pilot (sample: n-intruder)",
    ]);
  });

  it("reports elements without evidence, unknown labels and relationship types, and dangling relationships", async () => {
    const run = runner([
      [/MATCH \(\)-\[e\]->\(\) WHERE \(e\.evidence_ids IS NULL.*count\(\*\)/, () => [{ graph_id: "g", count: 2 }]],
      [/MATCH \(\)-\[e\]->\(\) WHERE \(e\.evidence_ids IS NULL.*RETURN e\.id/, () => [{ id: "l-a" }, { id: "l-b" }]],
      [/db\.labels/, () => [{ labels: ["Node", "Scratch", "Ghost"] }]],
      [/\$label IN labels/, (p) => [{ count: p.label === "Scratch" ? 3 : 0 }]],
      [/db\.relationshipTypes/, () => [{ types: ["DEPENDS_ON", "LINKS_TO"] }]],
      [/type\(r\) = \$type/, () => [{ count: 4 }]],
      [/NOT a:Node OR NOT b:Node/, () => [{ type: "CONTAINS", count: 1 }]],
      [/MATCH \(s:Submission\)/, () => [{ ids: [] }]],
    ]);
    const r = await doctorWith(run);
    expect(r.findings).toEqual([
      "2 links without evidence in graph g (sample: l-a, l-b)",
      "3 nodes carry label Scratch, which is not part of the schema (section 2)",
      "4 relationships of type LINKS_TO, which is not one of the ten relation classes",
      "1 relationships of type CONTAINS do not join two Node",
    ]);
  });
});
