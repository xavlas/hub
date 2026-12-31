import { describe, expect, it } from "vitest";
import { childrenNamed, descendants, parseXml } from "../src/xml.ts";

describe("the XML reader", () => {
  it("gives each element its line and the line of its end, and skips comments, CDATA and the doctype", () => {
    const root = parseXml(`<?xml version="1.0"?>
<!DOCTYPE x [<!ENTITY a "b">]>
<!-- <screen name="commented"/> -->
<screens>
    <screen name="A">
        <section>
            <widgets/>
        </section>
    </screen>
    <screen name="B"
        title="two lines"/>
    <script><![CDATA[
      if (a < b) { x(); }
    ]]></script>
    <screen name="C"/>
</screens>
`);
    expect(root?.name).toBe("screens");
    const [a, b, , c] = root?.children ?? [];
    expect([a?.line, a?.endLine]).toEqual([5, 9]);
    expect([b?.line, b?.endLine]).toEqual([10, 11]);
    expect(b?.attrs).toEqual({ name: "B", title: "two lines" });
    expect(root?.children.map((x) => x.name)).toEqual(["screen", "screen", "script", "screen"]);
    expect([c?.line, c?.endLine]).toEqual([15, 15]);
    expect(childrenNamed(root as NonNullable<typeof root>, "screen")).toHaveLength(3);
    expect([...descendants(a as NonNullable<typeof a>)].map((x) => x.name)).toEqual(["screen", "section", "widgets"]);
  });

  it("decodes entities in attributes and keeps the prefix of a name", () => {
    const root = parseXml(`<ns:forms xmlns:ns="u"><ns:form name="a&amp;b" target="x&lt;y"/></ns:forms>`);
    expect(root?.name).toBe("ns:forms");
    expect(root?.children[0]?.attrs).toEqual({ name: "a&b", target: "x<y" });
  });

  it("returns null for a text without an element", () => {
    expect(parseXml("not xml")).toBeNull();
  });
});
