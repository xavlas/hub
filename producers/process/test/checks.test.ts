// The offline process checks of validate: header errors stop the command, structural gaps are warnings.
import type { DeltaItem } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { checkProcessDelta } from "../src/checks.ts";
import { HEADER, ITEMS, P } from "./sample.ts";

const without = (pred: (i: DeltaItem) => boolean) => ITEMS.filter((i) => !pred(i));
const isLink = (type: string, target?: string) => (i: DeltaItem) =>
  i.op === "upsert_link" && i.type === type && (target === undefined || ("key" in i.target && i.target.key === target));

describe("checkProcessDelta", () => {
  it("refuses a delta that does not target a process graph", () => {
    const c = checkProcessDelta({
      header: { ...HEADER, graph: "functional/toyapp", ontology: "functional@1.0.0" },
      items: ITEMS,
    });
    expect(c.errors).toEqual([
      "header: graph functional/toyapp is not a process graph (process/<application>)",
      "header: ontology functional@1.0.0 is not a version of the process ontology (process@1.0.0)",
    ]);
  });

  it("requires a complete perimeter in the header, with the expected shape in the hint", () => {
    const { perimeter: _omitted, ...bare } = HEADER;
    const missing = checkProcessDelta({ header: bare, items: ITEMS });
    expect(missing.errors).toHaveLength(1);
    expect(missing.errors[0]).toContain("header: perimeter is required");
    expect(missing.errors[0]).toContain('"coverage": "complete" | "partial"');
    for (const perimeter of [null, "the settlement", []]) {
      const wrong = checkProcessDelta({ header: { ...HEADER, perimeter: perimeter as never }, items: ITEMS });
      expect(wrong.errors, JSON.stringify(perimeter)).toEqual([missing.errors[0]]);
    }
    const broken = checkProcessDelta({
      header: { ...HEADER, perimeter: { covers: " ", depth: "", coverage: "all" as "complete" } },
      items: ITEMS,
    });
    expect(broken.errors).toHaveLength(4);
    for (const [e, start] of broken.errors.map((e, n) => [
      e,
      ["covers is", "excludes must", "depth is", "coverage must"][n],
    ]))
      expect(e).toContain(`perimeter.${start}`);
    const empty = checkProcessDelta({
      header: { ...HEADER, perimeter: { covers: "x", depth: "y", coverage: "partial", excludes: [] } },
      items: ITEMS,
    });
    expect(empty.errors).toEqual([]);
  });

  it("takes a delta without scope nor perimeter: it adds to a graph that exists", () => {
    const { perimeter: _p, scope: _s, ...adding } = HEADER;
    expect(checkProcessDelta({ header: adding, items: ITEMS }).errors).toEqual([]);
  });

  it("hints at English titles on a French run only", () => {
    const items = ITEMS;
    const fr = checkProcessDelta({ header: HEADER, items }).warnings.filter((w) => w.includes("looks English"));
    expect(fr.length).toBeGreaterThan(0);
    expect(fr[0]).toContain("on a fr run (hint only");
    const en = checkProcessDelta({ header: HEADER, items }, { language: "en" }).warnings;
    expect(en.some((w) => w.includes("looks English"))).toBe(false);
    const french = items.map((i) =>
      i.op === "upsert_node" && typeof i.attributes?.title === "string"
        ? { ...i, attributes: { ...i.attributes, title: "Valider la commande" } }
        : i,
    );
    expect(checkProcessDelta({ header: HEADER, items: french }).warnings.some((w) => w.includes("looks English"))).toBe(
      false,
    );
  });

  it("warns about a task in no lane, unsourced, and cut from the flow", () => {
    const key = `task:${P}/reject-order`;
    const items = without(
      (i) =>
        isLink("lane_member", key)(i) ||
        isLink("realizes", key)(i) ||
        (i.op === "upsert_link" && i.type === "sequence_flow" && "key" in i.target && i.target.key === key),
    );
    const c = checkProcessDelta({ header: HEADER, items }, { language: "en" });
    expect(c.errors).toEqual([]);
    expect(c.warnings.map((w) => w.replace(/^line \d+ /, ""))).toEqual([
      `${key}: in no lane (lane_member)`,
      `${key}: not sourced (no realizes or implemented_by, not even a declared gap)`,
      `${key}: no incoming sequence flow`,
    ]);
  });

  it("warns about a process without start or end, a wrong process attribute and a dangling flow", () => {
    const items = without((i) => isLink("starts_with")(i) || isLink("ends")(i)).map((i) =>
      i.op === "upsert_node" && i.key === `gateway:${P}/merge`
        ? { ...i, attributes: { ...i.attributes, process: "other" } }
        : i,
    );
    items.push({
      op: "upsert_link",
      type: "sequence_flow",
      source: { key: `task:${P}/notify-broker` },
      target: { key: `task:${P}/archive` },
      evidence: [],
    });
    const w = checkProcessDelta({ header: HEADER, items }).warnings.map((x) => x.replace(/^line \d+ /, ""));
    expect(w).toContain(`process:${P}: no start event (starts_with)`);
    expect(w).toContain(`process:${P}: no end event (ends)`);
    expect(w).toContain(`gateway:${P}/merge: attribute process is "other", the key says ${P}`);
    expect(w).toContain(`sequence_flow: task:${P}/archive is not in this delta`);
  });
});
