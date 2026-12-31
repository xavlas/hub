// The call forms of OFBiz that name an entity, on small sources: what is an access, its usage, its statement and its
// line, and what is counted without being linked.
import { describe, expect, it } from "vitest";
import { readCalls } from "../src/calls.ts";
import { blankComments } from "../src/strip.ts";

const java = (src: string) => readCalls(blankComments(src), "java");
const groovy = (src: string) => readCalls(blankComments(src), "groovy");
const brief = (r: ReturnType<typeof java>) => r.calls.map((c) => `${c.form} ${c.usage} ${c.entity}@${c.line}`);

describe("EntityQuery chains", () => {
  it("reads the entity of from(...) whatever the receiver of use() is", () => {
    const r = java(`
      a = EntityQuery.use(delegator).from("OrderHeader").where("orderId", id).queryOne();
      b = EntityQuery.use(getDelegator()).from("PartyRole").queryList();
      c = EntityQuery.use(orderHeader.getDelegator()).from("OrderRole").where(EntityCondition.makeCondition("x", y)).queryFirst();
    `);
    expect(brief(r)).toEqual([
      "EntityQuery.from read OrderHeader@2",
      "EntityQuery.from read PartyRole@3",
      "EntityQuery.from read OrderRole@4",
    ]);
    expect(r.calls[0]).toMatchObject({
      operations: ["select"],
      statement: 'EntityQuery.use(delegator).from("OrderHeader").where("orderId", id).queryOne()',
    });
  });

  it("follows a chain over several lines and through select()", () => {
    const r = java(`
      x = EntityQuery.use(delegator)
              .select("orderId", "statusId")
              .from("OrderStatus")
              .where("orderId", orderId)
              .orderBy("-statusDatetime")
              .queryList();
    `);
    expect(brief(r)).toEqual(["EntityQuery.from read OrderStatus@4"]);
    expect(r.calls[0]?.statement).toBe(
      'EntityQuery.use(delegator) .select("orderId", "statusId") .from("OrderStatus") .where("orderId", orderId) .orderBy("-statusDatetime") .queryList()',
    );
  });

  it("counts a from(...) whose entity is a variable, and ignores from() of other classes", () => {
    const r = java(`
      a = EntityQuery.use(delegator).from(entityName).queryList();
      b = RequestHandler.from(request);
      c = EntityQuery.use(delegator).from(modelEntity.getEntityName()).queryList();
    `);
    expect(r.calls).toEqual([]);
    expect(r.withoutLiteral).toEqual({ "EntityQuery.from": 2 });
  });

  it("reads the Groovy forms: from('X'), select(...).from('X') and a chain split over lines", () => {
    const r = groovy(`
      orders = from('OrderHeader').where('statusId', 'ORDER_CREATED').queryList()
      types = select('orderTypeId').from('OrderType').queryList()
      currentRole = from('RoleType')
          .where('roleTypeId', currentRoleTypeId)
          .cache(true).queryOne()
      viaUse = EntityQuery.use(delegator).from("WebSite").queryList()
    `);
    expect(brief(r)).toEqual([
      "from read OrderHeader@2",
      "from read OrderType@3",
      "from read RoleType@4",
      "EntityQuery.from read WebSite@7",
    ]);
  });

  it("does not read a bare from( in Java", () => {
    expect(java(`x = from("OrderHeader");`).calls).toEqual([]);
  });
});

describe("delegator calls", () => {
  it("reads the named forms with their usage and operations", () => {
    const r = java(`
      delegator.findOne("OrderItem", UtilMisc.toMap("orderId", id), false);
      delegator.findByAnd("OrderRole", UtilMisc.toMap("orderId", id), null, false);
      delegator.findCountByCondition("OrderHeader", cond, null, null);
      delegator.findAll("RoleType", true);
      GenericValue v = delegator.makeValue("OrderNote");
      delegator.create("OrderNote", "orderId", id);
      delegator.storeByCondition("OrderItem", UtilMisc.toMap("statusId", "X"), cond);
      delegator.removeByAnd("OrderAttribute", "orderId", id);
      delegator.removeByCondition("OrderAdjustment", cond);
    `);
    expect(r.calls.map((c) => [c.form, c.usage, c.operations.join("+"), c.entity])).toEqual([
      ["findOne", "read", "select", "OrderItem"],
      ["findByAnd", "read", "select", "OrderRole"],
      ["findCountByCondition", "read", "select", "OrderHeader"],
      ["findAll", "read", "select", "RoleType"],
      ["makeValue", "write", "insert", "OrderNote"],
      ["create", "write", "insert", "OrderNote"],
      ["storeByCondition", "write", "update", "OrderItem"],
      ["removeByAnd", "write", "delete", "OrderAttribute"],
      ["removeByCondition", "write", "delete", "OrderAdjustment"],
    ]);
    expect(r.calls[4]?.statement).toBe('delegator.makeValue("OrderNote")');
  });

  it("accepts any receiver that names a delegator", () => {
    const r = java(`
      this.getDelegator().findOne("A", id, false);
      dctx.getDelegator().findList("B", cond, null, null, null, false);
      orderHeader.getDelegator().makeValue("C");
      productSearchContext.productSearchConstraintList.add(productSearchContext.getDelegator().makeValue("D"));
      this.delegator.makeValue("E");
      localDelegator.create("F", "x", 1);
    `);
    expect(r.calls.map((c) => c.entity)).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(r.calls[0]?.statement).toBe('this.getDelegator().findOne("A", id, false)');
  });

  it("ignores the same method names on other receivers", () => {
    const r = java(`
      map.create("Thing");
      ofbiz.findOne("Other");
      list.find("Whatever");
      service.makeValue("Nope");
    `);
    expect(r.calls).toEqual([]);
    expect(r.withoutLiteral).toEqual({});
  });

  it("counts a call whose entity is a variable or whose argument is a value, without linking it", () => {
    const r = java(`
      delegator.findOne(entityName, pk, false);
      delegator.create(newValue);
      delegator.makeValue("Order" + suffix);
      delegator.store(value);
      delegator.storeAll(values);
      delegator.createOrStore(value);
      delegator.removeValue(value);
      delegator.getRelatedOne("OrderHeader", value);
      delegator.removeAll(list);
    `);
    expect(r.calls).toEqual([]);
    expect(r.withoutLiteral).toEqual({
      findOne: 1,
      create: 1,
      makeValue: 1,
      store: 1,
      storeAll: 1,
      createOrStore: 1,
      removeValue: 1,
      getRelatedOne: 1,
      removeAll: 1,
    });
  });

  it("counts a literal that is not an entity name", () => {
    const r = java(`delegator.makeValue("orderheader"); delegator.findOne("${"$"}{x}", id, false);`);
    expect(r.calls).toEqual([]);
    expect(r.notEntityNames).toBe(2);
  });

  it("reads the Groovy script's own makeValue and the delegator calls of a script", () => {
    const r = groovy(`
      GenericValue a = makeValue('OrderDenylist')
      a.create()
      GenericValue b = delegator.findOne("OrderType", [orderTypeId: 'SALES_ORDER'], false)
      list.each { it.makeValue('Not') }
    `);
    expect(brief(r)).toEqual(["makeValue write OrderDenylist@2", "findOne read OrderType@4"]);
  });
});

describe("comments and strings", () => {
  it("does not read an access in a comment, and keeps one after a comment on the same line", () => {
    const r = java(`
      // EntityQuery.use(delegator).from("InLineComment").queryList();
      /* delegator.makeValue("InBlockComment"); */
      /**
       * delegator.findOne("InJavadoc", id, false)
       */
      x = delegator.findOne("Real", id, false); // delegator.create("AfterIt", "a", 1)
      s = "http://example.org/delegator.makeValue(\\"Quoted\\")";
    `);
    expect(brief(r)).toEqual(["findOne read Real@7"]);
  });

  it("handles an apostrophe in a Groovy comment and a triple-quoted string", () => {
    const r = groovy(`
      // don't read this: from('Commented')
      sql = '''select * from('Fake')
      '''
      x = from('Real').queryList()
    `);
    expect(brief(r)).toEqual(["from read Real@5"]);
  });
});
