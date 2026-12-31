// The entity accesses of the XML definitions: widget actions, entity-auto services and auto-attributes.
import { describe, expect, it } from "vitest";
import { readServiceAccesses, readWidgetActions } from "../src/xml.ts";

describe("widget actions", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<screens>
  <screen name="OrderView">
    <section>
      <actions>
        <!-- <entity-one entity-name="InComment" value-field="x"/> -->
        <entity-one entity-name="OrderHeader" value-field="orderHeader"/>
        <entity-condition entity-name="OrderItem" list="items">
          <condition-expr field-name="orderId" from-field="orderId"/>
        </entity-condition>
        <entity-one entity-name="\${entityName}" value-field="dynamic"/>
        <entity-and entity-name="NotRead"/>
      </actions>
    </section>
  </screen>
</screens>
`;

  it("reads the entity of <entity-one> and <entity-condition> as reads, with their line", () => {
    const r = readWidgetActions(xml);
    expect(r.calls.map((c) => [c.form, c.usage, c.operations, c.entity, c.line])).toEqual([
      ["entity-one", "read", ["select"], "OrderHeader", 7],
      ["entity-condition", "read", ["select"], "OrderItem", 8],
    ]);
    expect(r.calls[0]?.statement).toBe('<entity-one entity-name="OrderHeader" value-field="orderHeader"/>');
    expect(r.unreadable).toBe(1);
  });
});

describe("service definitions", () => {
  const xml = `<services>
  <description>Toy services</description>
  <service name="createOrderNote" default-entity-name="OrderNote" engine="entity-auto" invoke="create" auth="true">
    <auto-attributes include="pk" mode="OUT" optional="false"/>
    <auto-attributes include="nonpk" mode="IN" optional="true"/>
  </service>
  <service name="expireOrderRole" engine="entity-auto" invoke="expire">
    <auto-attributes entity-name="OrderRole" include="pk" mode="IN" optional="false"/>
  </service>
  <service name="storeOrder" engine="entity-auto" invoke="createOrStore" default-entity-name="OrderHeader"/>
  <service name="getOrderInfo" engine="java" location="com.toy.OrderServices" invoke="getOrder">
    <auto-attributes entity-name="OrderHeader" include="pk" mode="IN"/>
    <attribute name="info" type="Map" mode="OUT"/>
  </service>
  <service name="runGroovy" engine="groovy" location="component://toy/src/main/groovy/ToyOrders.groovy"/>
  <service name="noEntity" engine="entity-auto" invoke="update"/>
  <!-- <service name="inComment" engine="entity-auto" invoke="delete" default-entity-name="Gone"/> -->
  <service-resource type="model" loader="main" location="servicedef/other.xml"/>
</services>
`;

  const r = readServiceAccesses(xml);
  const brief = r.calls.map((c) => `${c.form} ${c.usage} ${c.operations.join("+") || "-"} ${c.entity}@${c.line}`);

  it("reads an entity-auto service as a write of its entity by the verb of invoke", () => {
    expect(brief.filter((b) => b.startsWith("entity-auto"))).toEqual([
      "entity-auto write insert OrderNote@3",
      "entity-auto write update OrderRole@7",
      "entity-auto write insert+update OrderHeader@10",
    ]);
  });

  it("reads auto-attributes as the shape of an entity, with the default entity of the service when it names none", () => {
    expect(brief.filter((b) => b.startsWith("auto-attributes"))).toEqual([
      "auto-attributes shape - OrderNote@4",
      "auto-attributes shape - OrderNote@5",
      "auto-attributes shape - OrderRole@8",
      "auto-attributes shape - OrderHeader@12",
    ]);
  });

  it("counts an entity-auto service that names no entity, and skips comments and service-resource", () => {
    expect(r.unreadable).toBe(1);
    expect(brief.some((b) => b.includes("Gone"))).toBe(false);
    expect(r.calls).toHaveLength(7);
  });
});
