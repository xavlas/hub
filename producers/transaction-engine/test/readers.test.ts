// The XML reader and the profile on small inputs, and a client profile that names its engine its own way.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryTechnicalIndex } from "@kanopai/producer-data-access/hub";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PROFILE, kindOfClass, kindOfList, mergeProfile, ProfileError } from "../src/profile.ts";
import { scanCodebase } from "../src/scan.ts";
import { parseXml } from "../src/xml.ts";

describe("parseXml", () => {
  it("reads elements, attributes, text and lines, without comments, and CDATA as text", () => {
    const root = parseXml(
      '<?xml version="1.0"?>\n<!-- a\ncomment -->\n<beans>\n  <bean id="a" class="x.Y">\n    <value><![CDATA[1 < 2]]></value>\n    <ref bean="b"/>\n  </bean>\n</beans>',
    );
    expect(root?.name).toBe("beans");
    const bean = root?.children[0];
    expect(bean).toMatchObject({ name: "bean", attrs: { id: "a", class: "x.Y" }, line: 5 });
    expect(bean?.children.map((c) => [c.name, c.text.trim(), c.line])).toEqual([
      ["value", "1 < 2", 6],
      ["ref", "", 7],
    ]);
  });
});

describe("the profile", () => {
  it("names kinds by list and by class suffix, and is overridden field by field", () => {
    expect(kindOfClass(DEFAULT_PROFILE, "a.b.SaveOrderAction")).toBe("action");
    expect(kindOfClass(DEFAULT_PROFILE, "a.b.Engine")).toBeNull();
    expect(kindOfList(DEFAULT_PROFILE, "validators")).toBe("check");
    const p = mergeProfile({ step: { lists: ["phases"] }, engine_calls: ["fire"] });
    expect(p.step).toEqual({ classes: [], class_prefixes: [], class_suffixes: ["Step"], lists: ["phases"] });
    expect(p.engine_calls).toEqual(["fire"]);
    expect(p.check).toEqual(DEFAULT_PROFILE.check);
    expect(() => mergeProfile({ steps: [] })).toThrow(ProfileError);
    expect(() => mergeProfile({ step: { lists: "phases" } })).toThrow(ProfileError);
  });
});

describe("a client's engine read with its own profile", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("follows the profile's classes, lists and transitions", async () => {
    dir = mkdtempSync(join(tmpdir(), "tx-profile-"));
    mkdirSync(join(dir, "conf"));
    writeFileSync(
      join(dir, "conf", "flows.xml"),
      [
        "<beans>",
        '  <bean id="payFlow" class="eng.Flow"><property name="phases"><list>',
        '    <ref bean="first"/><ref bean="second"/></list></property></bean>',
        '  <bean id="first" class="eng.Phase"><property name="guards"><list><bean class="eng.Guard"/></list></property>',
        '    <property name="then" ref="second"/></bean>',
        '  <bean id="second" class="eng.Phase"/>',
        "</beans>",
      ].join("\n"),
    );
    const profile = mergeProfile({
      transaction: { classes: ["eng.Flow"], class_suffixes: [] },
      step: { lists: ["phases"] },
      check: { lists: ["guards"] },
      transition_properties: ["then"],
    });
    const r = await scanCodebase({
      codebase: dir,
      exclude: [],
      profile,
      technical: new MemoryTechnicalIndex("technical/x", {}),
    });
    expect(r.nodes.map((n) => n.key).sort()).toEqual([
      "check:first/Guard",
      "step:first",
      "step:second",
      "transaction:payFlow",
    ]);
    expect(
      r.findings
        .filter((f) => f.type === "next_step")
        .map((f) => [
          (f.source as { key: string }).key,
          (f.target as { key: string }).key,
          f.condition ?? f.transaction,
        ]),
    ).toEqual([
      ["step:first", "step:second", "transaction:payFlow"],
      ["step:first", "step:second", "then"],
    ]);
    // No technical graph for these classes: every code_implements comes from a declared gap.
    expect(r.findings.filter((f) => f.type === "code_implements").every((f) => f.source.graph === "gap")).toBe(true);
  });
});
