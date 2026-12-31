// The entity access reading of the Java profile (docs/FIELD-ADAPT-2-BRIEF.md, decision 2): Hibernate and JPA calls that
// reach an entity without writing SQL, resolved to tables through the mappings, and JPA_UNITS. The readers first, then
// the toy application, then small codebases written for the cases the toy does not hold.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem } from "@kanopai/server/contract";
import { afterAll, describe, expect, it } from "vitest";
import { checkDelta, toolPrincipal, toyTechnicalType } from "../../web-ui/test/kernel.ts";
import { TOY_ROOT, TOY_TECHNICAL_GRAPH, toyTechnical } from "../../web-ui/test/toy-technical.ts";
import { configFromEnv } from "../src/config.ts";
import { readEntityAccesses } from "../src/entities.ts";
import { readHbm } from "../src/hbm.ts";
import { hqlVerb, readHql } from "../src/hql.ts";
import { readJpa, readPersistenceUnits } from "../src/jpa.ts";
import { scanToDelta } from "../src/pipeline.ts";
import { cleanSynthetic, scanFiles } from "./synthetic.ts";
import { TOY_AUDIT_GRAPH, TOY_DATABASE_GRAPH, toyAuditNodes, toyDatabaseNodes, toyDatabases } from "./toy-database.ts";

afterAll(cleanSynthetic);

describe("the HQL reader", () => {
  const names = (hql: string) =>
    readHql(hql).map((o) =>
      o.kind === "entity"
        ? `${o.write ?? "read"} ${o.name}${o.alias ? ` ${o.alias}` : ""}`
        : `join ${o.path.join(".")} ${o.alias}`,
    );

  it("reads from clauses with aliases and lists, an entity spelled like a keyword, and subselects", () => {
    expect(names("from Order o where o.id = 1")).toEqual(["read Order o"]);
    expect(names("select c from Customer as c, Order o order by c.name")).toEqual(["read Customer c", "read Order o"]);
    expect(names("from com.shop.Order")).toEqual(["read com.shop.Order"]);
    expect(names("from Order o where o.id in (select l.orderId from OrderLine l)")).toEqual([
      "read Order o",
      "read OrderLine l",
    ]);
  });

  it("reads update, delete and insert as writes of the first entity", () => {
    expect(names("update Order set status = 'CLOSED'")).toEqual(["update Order"]);
    expect(names("update versioned Order o set o.status = 'X'")).toEqual(["update Order o"]);
    expect(names("delete from OrderAudit where at < :t")).toEqual(["delete OrderAudit"]);
    expect(names("delete Customer c")).toEqual(["delete Customer c"]);
    expect(names("insert into OrderAudit (orderId) select o.id from Order o")).toEqual([
      "insert OrderAudit",
      "read Order o",
    ]);
  });

  it("reads a join of an alias as an association path, and a join of an entity as an entity", () => {
    expect(names("from Order o join o.lines l left join fetch l.product p")).toEqual([
      "read Order o",
      "join o.lines l",
      "join l.product p",
    ]);
    expect(names("from Order o join Customer c on c.id = o.customerId")).toEqual(["read Order o", "read Customer c"]);
  });

  it("skips the from of extract and trim, a property path after from, and texts that are not HQL", () => {
    expect(names("select extract(year from o.createdAt) from Order o")).toEqual(["read Order o"]);
    expect(names("select trim(both from c.name) from Customer c")).toEqual(["read Customer c"]);
    expect(names("from Order o, o.lines l")).toEqual(["read Order o"]);
    expect(readHql("select 1 where 1 = 1")).toEqual([]);
    expect(hqlVerb("The list comes from the user")).toBeNull();
    expect(readHql("The list comes from the user")).toEqual([]);
  });
});

describe("the entity access reader", () => {
  const SESSION = "import org.hibernate.Session;\n";
  const calls = (body: string, header = SESSION) =>
    readEntityAccesses(`package p;\n${header}class D {\n  public void m() {\n${body}\n  }\n}\n`).calls.map((c) =>
      c.kind === "entity"
        ? `${c.call} ${c.entity} ${c.operation}`
        : `hql ${c.ops.length} ${c.typed ?? "-"} ${c.concatenated ? "dynamic" : "static"}`,
    );

  it("reads a class literal or a new instance as the first argument of a session or entity manager call", () => {
    expect(
      calls(`
        session.createCriteria(Order.class);
        session.get(Customer.class, id);
        session.load(com.shop.Customer.class, id);
        session.save(new OrderAudit(id));
        session.saveOrUpdate(new OrderAudit());
        session.update(new OrderAudit());
        session.merge(new OrderAudit());
        session.persist(new OrderAudit());
        session.delete(new OrderAudit());
        em.find(Item.class, 1L);
        DetachedCriteria.forClass(Order.class);
        em.createNamedQuery("byId", Order.class);
      `),
    ).toEqual([
      "createCriteria Order select",
      "get Customer select",
      "load com.shop.Customer select",
      "save OrderAudit insert",
      "saveOrUpdate OrderAudit update",
      "update OrderAudit update",
      "merge OrderAudit update",
      "persist OrderAudit insert",
      "delete OrderAudit delete",
      "find Item select",
      "forClass Order select",
      "createNamedQuery Order select",
    ]);
  });

  it("reads HQL strings, a String constant of the file, the type of a typed query and a concatenation", () => {
    const text = `package p;\n${SESSION}class D {\n  static final String Q = "from Order o";\n  public void m() {\n    session.createQuery(Q);\n    session.createQuery("select o from Order o", Order.class);\n    session.createQuery("from Order o where o.id = " + id);\n    session.find("from Customer c");\n    session.createQuery(some());\n  }\n}\n`;
    const out = readEntityAccesses(text);
    expect(out.calls.map((c) => (c.kind === "hql" ? [c.call, c.ops.length, c.typed, c.concatenated] : null))).toEqual([
      ["createQuery", 1, null, false],
      ["createQuery", 1, "Order", false],
      ["createQuery", 1, null, true],
      ["find", 1, null, false],
    ]);
    expect(out.hqlLiterals.size).toBe(4);
  });

  it("does not read classes that are never entities, calls in strings or comments, or files without persistence", () => {
    expect(
      calls(`
        map.get(String.class);
        session.createQuery("select count(*) from Order", Long.class);
        registry.get(java.io.File.class);
        list.save(new ArrayList());
        // session.get(Hidden.class, 1);
        String s = "session.get(Quoted.class, 1)";
      `),
    ).toEqual(["hql 1 - static"]);
    expect(calls("cache.get(Foo.class);", "")).toEqual([]);
    expect(calls("cache.get(Foo.class);", "import com.shop.Session;\n")).toEqual(["get Foo select"]);
  });
});

describe("the mapping readers behind the entity accesses", () => {
  it("reads the associations and the table a subclass inherits from a Hibernate mapping", () => {
    const [order, party, person] = readHbm(`
      <hibernate-mapping package="p">
        <class name="Order" table="ORDERS">
          <id name="id" column="ORDER_ID"/>
          <many-to-one name="customer" class="Customer"/>
          <set name="lines"><key column="ORDER_ID"/><one-to-many class="OrderLine"/></set>
          <bag name="tags"><key column="ORDER_ID"/><element column="TAG" type="string"/></bag>
        </class>
        <class name="Party" table="CUSTOMER">
          <id name="id" column="CUSTOMER_ID"/>
          <subclass name="Person" discriminator-value="P"/>
        </class>
      </hibernate-mapping>`);
    expect(order?.associations).toEqual([
      { name: "customer", target: "p.Customer" },
      { name: "lines", target: "p.OrderLine" },
    ]);
    expect(party?.entityTable).toBe("CUSTOMER");
    expect(person).toMatchObject({ name: "p.Person", table: null, entityTable: "CUSTOMER" });
  });

  it("reads the associations of a JPA entity and the package", () => {
    const [item] = readJpa(`
      package p;
      @Entity
      public class Item {
        @Id private long id;
        @ManyToOne @JoinColumn(name = "OWNER_ID") private Owner owner;
        @OneToMany(mappedBy = "item") private List<Part> parts;
        @ManyToMany(targetEntity = Tag.class) private Set tags;
        @Column(name = "N") private String name;
      }`);
    expect(item?.pkg).toBe("p");
    expect(item?.associations).toEqual([
      { name: "owner", target: "Owner" },
      { name: "parts", target: "Part" },
      { name: "tags", target: "Tag" },
    ]);
  });

  it("reads the units of a persistence.xml", () => {
    expect(
      readPersistenceUnits(`
        <persistence><persistence-unit name="a"><class>p.A</class><class>p.B</class></persistence-unit>
        <persistence-unit name="b"><exclude-unlisted-classes>true</exclude-unlisted-classes></persistence-unit>
        <persistence-unit name="c"><exclude-unlisted-classes>false</exclude-unlisted-classes></persistence-unit></persistence>`),
    ).toEqual([
      { name: "a", classes: ["p.A", "p.B"], excludeUnlisted: false },
      { name: "b", classes: [], excludeUnlisted: true },
      { name: "c", classes: [], excludeUnlisted: false },
    ]);
  });
});

describe("entity accesses on the toy application", () => {
  const H = "src/main/resources/hibernate";
  const J = "src/main/java/com/toyapp";
  const dirs: string[] = [];
  afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  async function runToy(env: Record<string, string>, database = toyDatabases()) {
    const c = configFromEnv({ APP: "toyapp", CODEBASE: TOY_ROOT, PROFILE: "java", ...env });
    const dir = mkdtempSync(join(tmpdir(), "da-entity-"));
    dirs.push(dir);
    const r = await scanToDelta({
      ...c,
      technical: toyTechnical(),
      database,
      deltaFile: join(dir, "delta.ndjson"),
      now: new Date("2026-10-21T12:00:00Z"),
    });
    const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
    const header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
    const items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
    const links = (type: string) => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === type);
    const access = (cls: string, method: string) =>
      links("embedded_sql").filter((l) => (l.source as { key: string }).key.endsWith(`${cls}::${method}`));
    return { header, items, links, access, stats: r.stats };
  }

  const CONFIGS = {
    HIBERNATE_CONFIGS: `${H}/hibernate.cfg.xml=${TOY_DATABASE_GRAPH},${H}/hibernate-audit.cfg.xml=${TOY_AUDIT_GRAPH}`,
    JPA_UNITS: `audit=${TOY_AUDIT_GRAPH}`,
  };
  const target = (l: UpsertLinkItem) =>
    `${(l.target as { graph?: string }).graph ?? ""}|${(l.target as { key: string }).key}`;

  it("reads the four kinds of access: a criteria, a class literal, an HQL string and a new instance", async () => {
    const r = await runToy(CONFIGS);
    const [criteria] = r.access("OrderSearchDao", "byStatus");
    expect(criteria).toMatchObject({
      attributes: { operations: ["select"], host: "hibernate", dynamic: false, occurrences: 1 },
      target: { key: "table:ORDERS", graph: TOY_DATABASE_GRAPH },
      evidence: [
        {
          family: "code",
          citation: `${J}/dao/OrderSearchDao.java:20`,
          note: "statement: session.createCriteria(Order.class)",
        },
      ],
    });
    expect(criteria?.gap).toBeUndefined();
    expect(r.access("OrderSearchDao", "owner").map(target)).toEqual([`${TOY_DATABASE_GRAPH}|table:CUSTOMER`]);
    const [open] = r.access("OrderSearchDao", "openOf");
    expect(open).toMatchObject({
      attributes: { operations: ["select"], host: "hibernate" },
      target: { key: "table:ORDERS", graph: TOY_DATABASE_GRAPH },
      evidence: [{ family: "code", note: "statement: from Order o where o.customerId = :c and o.status = 'OPEN'" }],
    });
    const [audit] = r.access("OrderSearchDao", "audit");
    expect(audit).toMatchObject({
      attributes: { operations: ["insert"], host: "hibernate" },
      // OrderAudit is mapped by the audit cfg file: ORDER_AUDIT of the second schema.
      target: { key: "table:ORDER_AUDIT", graph: TOY_AUDIT_GRAPH },
      evidence: [{ family: "code", note: "statement: session.save(new OrderAudit(orderId))" }],
    });
  });

  it("says write by the call or the HQL verb: insert, update, delete", async () => {
    const r = await runToy(CONFIGS);
    expect(r.access("OrderSearchDao", "closeAll").map((l) => [l.attributes?.operations, target(l)])).toEqual([
      [["update"], `${TOY_DATABASE_GRAPH}|table:ORDERS`],
    ]);
    expect(r.access("OrderSearchDao", "purgeAudit").map((l) => [l.attributes?.operations, target(l)])).toEqual([
      [["delete"], `${TOY_AUDIT_GRAPH}|table:ORDER_AUDIT`],
    ]);
    // The reads of the existing DAOs: a get with a class literal, an HQL string.
    expect(r.access("OrderDao", "find").map(target)).toEqual([`${TOY_DATABASE_GRAPH}|table:ORDERS`]);
    expect(r.access("CustomerDao", "all").map((l) => [l.attributes?.operations, target(l)])).toEqual([
      [["select"], `${TOY_DATABASE_GRAPH}|table:CUSTOMER`],
    ]);
    // session.update(c) and session.delete(find(id)) hold a variable and a call: the entity is not known.
    expect(r.access("CustomerDao", "save")).toEqual([]);
    expect(r.access("CustomerDao", "delete")).toEqual([]);
  });

  it("makes an entity with no mapping an unresolved_object of expected kind relation", async () => {
    const r = await runToy(CONFIGS);
    const [gap] = r.access("OrderSearchDao", "invoiceOf");
    expect(gap).toMatchObject({
      target: { key: "unresolved:Invoice" },
      gap: { reason: "unresolved_target", detail: expect.stringContaining("no Hibernate mapping") },
      attributes: { operations: ["select"], host: "hibernate" },
    });
    const node = r.items.find((i) => i.op === "upsert_node" && i.key === "unresolved:Invoice");
    expect(node).toMatchObject({
      type: "unresolved_object",
      attributes: { name: "Invoice", expected_kind: "relation" },
      gap: { reason: "unresolved_target" },
    });
    expect(r.stats.entity_accesses).toEqual({ calls: 12, hql: 4, unmapped: 1 });
  });

  it("gives the entities of a persistence unit to the graph JPA_UNITS names", async () => {
    const r = await runToy(CONFIGS);
    expect(r.stats.warnings).toEqual([]);
    const entry = `class:${J}/model/AuditEntry.java#com.toyapp.model::AuditEntry`;
    const mapping = r.links("row_mapping").find((l) => (l.source as { key: string }).key === entry);
    expect(mapping?.target).toEqual({ key: "table:ORDER_AUDIT", graph: TOY_AUDIT_GRAPH });
    expect(r.access("AuditDao", "find").map((l) => [l.attributes?.operations, target(l)])).toEqual([
      [["select"], `${TOY_AUDIT_GRAPH}|table:ORDER_AUDIT`],
    ]);
    expect(r.access("AuditDao", "record").map((l) => [l.attributes?.operations, target(l)])).toEqual([
      [["insert"], `${TOY_AUDIT_GRAPH}|table:ORDER_AUDIT`],
    ]);
    // The unit sent to the first schema: ORDER_AUDIT is not there, the mapping and both accesses are gaps.
    const wrong = await runToy({ ...CONFIGS, JPA_UNITS: `audit=${TOY_DATABASE_GRAPH}` });
    expect(wrong.access("AuditDao", "find").map((l) => (l.target as { key: string }).key)).toEqual([
      "unresolved:ORDER_AUDIT",
    ]);
    expect(wrong.access("AuditDao", "find")[0]?.gap?.reason).toBe("unresolved_target");
    // Without JPA_UNITS every graph is searched, and the audit table is found in the second one.
    const none = await runToy({ HIBERNATE_CONFIGS: CONFIGS.HIBERNATE_CONFIGS });
    expect(none.access("AuditDao", "find").map(target)).toEqual([`${TOY_AUDIT_GRAPH}|table:ORDER_AUDIT`]);
  });

  it("warns about a unit JPA_UNITS names and no persistence.xml holds, and a unit it does not name", async () => {
    const r = await runToy({ ...CONFIGS, JPA_UNITS: `missing=${TOY_AUDIT_GRAPH}` });
    expect(r.stats.warnings).toEqual([
      "src/main/resources/META-INF/persistence.xml: the persistence unit audit is not in JPA_UNITS",
      "JPA_UNITS: the unit missing is in no persistence.xml of the codebase",
    ]);
    await expect(runToy({ JPA_UNITS: "audit=database/other" })).rejects.toThrow(/not among the graphs searched/);
  });

  it("resolves an access whose mapping is in no graph as a gap, with the first schema alone", async () => {
    const one = await runToy({}, toyDatabases().restrict(TOY_DATABASE_GRAPH));
    expect(one.access("OrderSearchDao", "audit").map((l) => (l.target as { key: string }).key)).toEqual([
      "unresolved:ORDER_AUDIT",
    ]);
    expect(one.access("OrderSearchDao", "byStatus").map(target)).toEqual([`${TOY_DATABASE_GRAPH}|table:ORDERS`]);
  });

  it("passes the kernel's validation of data_access@1.3.0 with both schemas", async () => {
    const r = await runToy({ ...CONFIGS, PROCEDURE_NAME_METHODS: "procedureName" });
    const db = new Map([...toyDatabaseNodes(), ...toyAuditNodes()].map((n) => [`${n.graph}|${n.key}`, n.type]));
    const { errors, endpointErrors, missing } = checkDelta(
      r.header,
      r.items,
      toolPrincipal(
        "scan",
        "data_access/toyapp",
        ["application:toyapp", "repository:toyapp"],
        ["code", "tool", "inference"],
      ),
      (ref) => {
        if (ref.graph === TOY_TECHNICAL_GRAPH && toyTechnicalType(ref.key))
          return { ontology: "technical", type: toyTechnicalType(ref.key) as string };
        const type = db.get(`${ref.graph}|${ref.key}`);
        return type ? { ontology: "database", type } : null;
      },
    );
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
    expect(missing).toEqual([]);
  });
});

describe("entity accesses on small codebases", () => {
  const hbm = (body: string) => ({
    "res/Mappings.hbm.xml": `<hibernate-mapping package="p">${body}</hibernate-mapping>`,
  });
  const dao = (body: string, header = "") =>
    `package p;\nimport org.hibernate.Session;\n${header}public class Dao {\n  Session session;\n${body}\n}\n`;

  it("resolves a join through the association of the mapping, from the alias of an entity already named", async () => {
    const r = await scanFiles({
      ...hbm(`
        <class name="Order" table="ORDERS">
          <id name="id" column="ORDER_ID"/>
          <many-to-one name="customer" class="Customer" column="CUSTOMER_ID"/>
          <set name="lines"><key column="ORDER_ID"/><one-to-many class="OrderLine"/></set>
        </class>
        <class name="OrderLine" table="ORDER_LINE"><id name="id" column="ORDER_ID"/></class>
        <class name="Customer" table="CUSTOMER"><id name="id" column="CUSTOMER_ID"/></class>`),
      "src/p/Dao.java": dao(`
  public void a() { session.createQuery("select o from Order o join o.lines l join l.product pr").list(); }
  public void b() { session.createQuery("from Order o left join fetch o.customer c").list(); }
  public void c() { session.createQuery("select count(o) from Order o, Customer c where extract(year from o.at) = 1").list(); }
`),
    });
    expect(r.sql()).toEqual([
      "p::Dao::a -> table:ORDERS select hibernate",
      "p::Dao::a -> table:ORDER_LINE select hibernate",
      "p::Dao::b -> table:CUSTOMER select hibernate",
      "p::Dao::b -> table:ORDERS select hibernate",
      "p::Dao::c -> table:CUSTOMER select hibernate",
      "p::Dao::c -> table:ORDERS select hibernate",
    ]);
    // product is no association of OrderLine: the join is counted and read no further.
    expect(r.stats.ignored.hql_join_unknown_association).toBe(1);
  });

  it("takes the table of a plain subclass from its parent, and of an entity with a default JPA name as inference", async () => {
    const r = await scanFiles({
      ...hbm(`
        <class name="Party" table="CUSTOMER"><id name="id" column="CUSTOMER_ID"/>
          <subclass name="Person" discriminator-value="P"/>
        </class>`),
      "src/p/Item.java":
        "package p;\nimport javax.persistence.*;\n@Entity\npublic class Item {\n  @Id private long id;\n}\n",
      "src/p/Dao.java": dao(`
  public void person() { session.get(Person.class, 1L); }
  public void item() { session.get(Item.class, 1L); }
`),
    });
    expect(r.sql()).toEqual([
      "p::Dao::item -> unresolved:ITEM select hibernate",
      "p::Dao::person -> table:CUSTOMER select hibernate",
    ]);
    const item = r.links("embedded_sql").find((l) => (l.target as { key: string }).key === "unresolved:ITEM");
    expect(item?.evidence).toMatchObject([
      { family: "inference", note: expect.stringContaining("the entity's default name") },
    ]);
  });

  it("resolves a join through the field of a JPA entity", async () => {
    const r = await scanFiles({
      "src/p/Item.java":
        '@Entity\n@Table(name = "ORDERS")\nclass Item {\n  @Id private long id;\n  @OneToMany(mappedBy = "item") private List<Part> parts;\n}\n'.replace(
          "@Entity",
          "package p;\nimport javax.persistence.*;\n@Entity",
        ),
      "src/p/Part.java":
        'package p;\nimport javax.persistence.*;\n@Entity\n@Table(name = "ORDER_LINE")\nclass Part {\n  @Id private long id;\n}\n',
      "src/p/Dao.java": dao('  public void a() { session.createQuery("from Item i join i.parts p"); }'),
    });
    expect(r.sql()).toEqual([
      "p::Dao::a -> table:ORDERS select hibernate",
      "p::Dao::a -> table:ORDER_LINE select hibernate",
    ]);
  });

  it("tells two entities of the same name apart by the imports, and declares an ambiguity otherwise", async () => {
    const r = await scanFiles({
      "res/A.hbm.xml": '<hibernate-mapping package="a"><class name="Order" table="ORDERS"/></hibernate-mapping>',
      "res/B.hbm.xml": '<hibernate-mapping package="b"><class name="Order" table="ORDER_LINE"/></hibernate-mapping>',
      "src/a/DaoA.java":
        "package a;\nimport org.hibernate.Session;\nclass DaoA {\n  public void m() { session.get(Order.class, 1); }\n}\n",
      "src/c/DaoB.java":
        "package c;\nimport org.hibernate.Session;\nimport b.Order;\nclass DaoB {\n  public void m() { session.get(Order.class, 1); }\n}\n",
      "src/c/DaoC.java":
        "package c;\nimport org.hibernate.Session;\nclass DaoC {\n  public void m() { session.get(Order.class, 1); }\n}\n",
    });
    expect(r.sql()).toEqual([
      "a::DaoA::m -> table:ORDERS select hibernate",
      "c::DaoB::m -> table:ORDER_LINE select hibernate",
      "c::DaoC::m -> unresolved:Order select hibernate",
    ]);
    const gap = r.links("embedded_sql").find((l) => (l.target as { key: string }).key === "unresolved:Order");
    expect(gap?.gap).toMatchObject({ reason: "ambiguity", detail: expect.stringContaining("a.Order, b.Order") });
  });

  it("reads a typed query once, a named query by its type, a constant and a concatenated statement", async () => {
    const r = await scanFiles({
      ...hbm('<class name="Order" table="ORDERS"><id name="id" column="ORDER_ID"/></class>'),
      "src/p/Dao.java": dao(`
  private static final String Q = "from Order o";
  public void typed() { session.createQuery("select o from Order o", Order.class); }
  public void named() { session.createNamedQuery("byId", Order.class); }
  public void constant() { session.createQuery(Q); }
  public void dynamic(String id) { session.createQuery("from Order o where o.id = " + id); }
  public void primitive() { session.createQuery("select count(*) from Order", Long.class); }
`),
    });
    expect(r.sql()).toEqual([
      "p::Dao::constant -> table:ORDERS select hibernate",
      "p::Dao::dynamic -> table:ORDERS select hibernate",
      "p::Dao::named -> table:ORDERS select hibernate",
      "p::Dao::primitive -> table:ORDERS select hibernate",
      "p::Dao::typed -> table:ORDERS select hibernate",
    ]);
    const byMethod = (m: string) => r.links("embedded_sql").find((l) => (l.source as { key: string }).key.endsWith(m));
    expect(byMethod("::typed")?.attributes?.occurrences).toBe(1);
    expect(byMethod("::dynamic")).toMatchObject({
      attributes: { dynamic: true },
      evidence: [{ family: "inference", note: expect.stringContaining("assembled at run time") }],
    });
    expect(r.stats.ignored.hql_or_jpql_query).toBeUndefined();
  });

  it("assigns scanned and listed entities to the units of their module, and leaves the others to JPA_GRAPH or every graph", async () => {
    const entity = (pkg: string, name: string, table: string) =>
      `package ${pkg};\nimport javax.persistence.*;\n@Entity\n@Table(name = "${table}")\npublic class ${name} {\n  @Id private long id;\n}\n`;
    const persistence = (unit: string, body: string) =>
      `<persistence><persistence-unit name="${unit}">${body}</persistence-unit></persistence>`;
    const files = {
      "mod-a/src/main/resources/META-INF/persistence.xml": persistence("a", ""),
      "mod-a/src/main/java/p/A1.java": entity("p", "A1", "ORDER_AUDIT"),
      "mod-b/src/main/resources/META-INF/persistence.xml": persistence(
        "b",
        "<class>p.B2</class><exclude-unlisted-classes>true</exclude-unlisted-classes>",
      ),
      "mod-b/src/main/java/p/B1.java": entity("p", "B1", "CUSTOMER"),
      "mod-b/src/main/java/p/B2.java": entity("p", "B2", "ORDER_AUDIT"),
      "other/src/main/java/p/C1.java": entity("p", "C1", "ORDERS"),
    };
    const r = await scanFiles(files, { JPA_UNITS: `a=${TOY_DATABASE_GRAPH},b=${TOY_AUDIT_GRAPH}` });
    const mapping = (cls: string) =>
      r
        .links("row_mapping")
        .find(
          (l) =>
            (l.source as { key: string }).key.includes(`::${cls}`) &&
            (l.source as { key: string }).key.startsWith("class:"),
        );
    // A1 is scanned by unit a (first schema, which has no ORDER_AUDIT): a gap. B2 is listed by unit b.
    expect(mapping("A1")?.target).toEqual({ key: "unresolved:ORDER_AUDIT" });
    expect(mapping("B2")?.target).toEqual({ key: "table:ORDER_AUDIT", graph: TOY_AUDIT_GRAPH });
    // B1 is in module b but not listed and the unit excludes unlisted classes; C1 is in no module of a unit.
    expect(mapping("B1")?.target).toEqual({ key: "table:CUSTOMER", graph: TOY_DATABASE_GRAPH });
    expect(mapping("C1")?.target).toEqual({ key: "table:ORDERS", graph: TOY_DATABASE_GRAPH });
    expect(r.stats.warnings).toEqual([]);
    // JPA_GRAPH is the fallback for the entities no unit takes.
    const graph = await scanFiles(files, {
      JPA_UNITS: `a=${TOY_DATABASE_GRAPH},b=${TOY_AUDIT_GRAPH}`,
      JPA_GRAPH: TOY_AUDIT_GRAPH,
    });
    const gm = (cls: string) =>
      graph
        .links("row_mapping")
        .find(
          (l) =>
            (l.source as { key: string }).key.includes(`::${cls}`) &&
            (l.source as { key: string }).key.startsWith("class:"),
        );
    expect(gm("C1")?.target).toEqual({ key: "unresolved:ORDERS" });
  });
});
