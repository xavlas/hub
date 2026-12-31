// The one label table of what a person reads (src/labels.ts, docs/DECISIONS.md 25.11): the statuses, the element types and
// link types of every ontology of the catalog, the evidence families, the code names, the view columns and their values.
import { readdirSync, readFileSync } from "node:fs";
import { EVIDENCE_FAMILIES, RELATION_CLASSES, STATUSES } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import {
  CLASS_LABELS,
  COLUMN_LABELS,
  cellLabel,
  classLabel,
  columnLabel,
  elementName,
  elementTitle,
  FAMILY_LABELS,
  familyLabel,
  gapReasonLabel,
  graphName,
  isUnresolvedType,
  LINK_TYPE_LABELS,
  linkTypeLabel,
  NODE_TYPE_LABELS,
  STATUS_LABELS,
  statusCount,
  statusLabel,
  typeLabel,
} from "../src/labels.ts";

// the path stays a variable: Vite would turn a literal new URL("x", import.meta.url) into an asset address
const CATALOG_DIR = "../../catalog/";
const CATALOG = new URL(CATALOG_DIR, import.meta.url);

/** The node types and link types every ontology of the catalog declares (all versions), read from the YAML. */
function declared(): { nodes: Set<string>; links: Set<string> } {
  const nodes = new Set<string>();
  const links = new Set<string>();
  for (const ontology of readdirSync(CATALOG)) {
    for (const file of readdirSync(new URL(`${ontology}/`, CATALOG))) {
      let section: "n" | "l" | null = null;
      for (const line of readFileSync(new URL(`${ontology}/${file}`, CATALOG), "utf8").split("\n")) {
        if (/^node_types:/.test(line)) section = "n";
        else if (/^link_types:/.test(line)) section = "l";
        else if (/^\S/.test(line)) section = null;
        const name = /^ {2}([a-z_0-9]+):/.exec(line)?.[1];
        if (name !== undefined && section === "n") nodes.add(name);
        if (name !== undefined && section === "l") links.add(name);
      }
    }
  }
  return { nodes, links };
}

describe("statuses", () => {
  it("says the eight words of the product owner, the hub's term kept as the key", () => {
    expect(STATUS_LABELS).toEqual({
      asserted: "affirmé",
      hypothesis: "hypothèse",
      gap: "trou",
      confirmed: "confirmé",
      contradiction: "contredit",
      refuted: "réfuté",
      to_confirm: "à confirmer",
      retired: "retiré",
    });
    for (const s of STATUSES) expect(statusLabel(s), s).not.toBe(s);
    expect(statusLabel("a_status_nobody_named")).toBe("a_status_nobody_named");
  });

  it("counts elements by status with the plural of the word", () => {
    expect(statusCount("gap", 4)).toBe("4 trous");
    expect(statusCount("hypothesis", 259)).toBe("259 hypothèses");
    expect(statusCount("hypothesis", 1)).toBe("1 hypothèse");
    expect(statusCount("to_confirm", 3)).toBe("3 à confirmer");
  });
});

describe("element types and link types of every ontology", () => {
  const { nodes, links } = declared();

  it("reads the catalog (the toy's and OFBiz's ontologies are in it)", () => {
    expect(nodes.size).toBeGreaterThan(80);
    expect(links.size).toBeGreaterThan(80);
    expect(nodes).toContain("entry_point");
    expect(links).toContain("ui_realizes");
  });

  it("has a French word for every node type the catalog declares", () => {
    const missing = [...nodes].filter((t) => NODE_TYPE_LABELS[t] === undefined);
    expect(missing).toEqual([]);
  });

  it("has a French word for every link type the catalog declares", () => {
    const missing = [...links].filter((t) => LINK_TYPE_LABELS[t] === undefined);
    expect(missing).toEqual([]);
  });

  it("says the product owner's examples", () => {
    expect(
      ["task", "gateway", "lane", "event", "process", "entry_point", "template", "transaction", "method", "table"].map(
        typeLabel,
      ),
    ).toEqual([
      "tâche",
      "passerelle",
      "couloir",
      "événement",
      "processus",
      "URL",
      "écran",
      "service",
      "méthode",
      "table",
    ]);
    expect(["column", "file", "class", "unresolved_reference"].map(typeLabel)).toEqual([
      "colonne",
      "fichier",
      "classe",
      "référence non résolue",
    ]);
    expect(
      [
        "ui_realizes",
        "engine_realizes",
        "implemented_by",
        "uses_data",
        "sequence_flow",
        "lane_member",
        "calls",
        "contains",
      ].map((t) => linkTypeLabel(t)),
    ).toEqual([
      "réalisé par l'écran",
      "réalisé par le service",
      "implémenté par",
      "utilise la table",
      "suivi de",
      "dans le couloir",
      "appelle",
      "contient",
    ]);
  });

  it("keeps the hub's word for a type the table does not know, and says a realising link from its source side", () => {
    expect(typeLabel("a_type_nobody_named")).toBe("a_type_nobody_named");
    expect(linkTypeLabel("a_link_nobody_named")).toBe("a_link_nobody_named");
    expect(linkTypeLabel("ui_realizes", "in")).toBe("réalisé par l'écran");
    expect(linkTypeLabel("ui_realizes", "out")).toBe("réalise (écran)");
    expect(linkTypeLabel("implemented_by", "out")).toBe("implémente");
    expect(linkTypeLabel("calls", "out")).toBe("appelle");
  });

  it("knows what the readers could not resolve", () => {
    for (const t of ["unresolved_reference", "unresolved_calls", "unresolved_imports"])
      expect(isUnresolvedType(t)).toBe(true);
    for (const t of ["calls", "method", "unresolved"]) expect(isUnresolvedType(t)).toBe(false);
  });

  it("says the relation classes, the evidence families and the gap reasons in French", () => {
    for (const c of RELATION_CLASSES) expect(CLASS_LABELS[c], c).toBeDefined();
    expect(classLabel("implements")).toBe("réalisation");
    for (const f of EVIDENCE_FAMILIES) expect(FAMILY_LABELS[f], f).toBeDefined();
    expect(EVIDENCE_FAMILIES.map(familyLabel)).toEqual([
      "code",
      "configuration",
      "contrat",
      "document",
      "humain",
      "déduction",
      "outil",
    ]);
    expect(gapReasonLabel("unresolved_target")).toBe("cible non résolue");
  });
});

describe("the name of an element", () => {
  const method = "org.apache.ofbiz.order.shoppingcart::CheckOutHelper::createOrder";

  it("reads a code element as its class and its member, the qualified name in the tooltip", () => {
    expect(elementName({ type: "method", label: method })).toBe("CheckOutHelper.createOrder");
    expect(elementName({ type: "class", label: "org.apache.ofbiz.order.shoppingcart::CheckOutHelper" })).toBe(
      "CheckOutHelper",
    );
    // a function of a package has no class: its name alone, not the package
    expect(
      elementName({ type: "function", label: "org.apache.ofbiz.product.product.feature::createProductFeatureType" }),
    ).toBe("createProductFeatureType");
    const e = { type: "method", label: method, graph_id: "technical/ofbiz", natural_key: "method:x" };
    expect(elementTitle(e)).toBe(`méthode · ${method} · technical/ofbiz · method:x`);
  });

  it("keeps any other label as it is", () => {
    expect(elementName({ type: "task", label: "Store the order" })).toBe("Store the order");
    expect(elementName({ type: "table", label: "OrderHeader" })).toBe("OrderHeader");
    expect(elementName({ type: "file", label: "applications/order/Foo.java" })).toBe("applications/order/Foo.java");
    expect(elementName({ type: "method", label: "run" })).toBe("run");
  });
});

describe("graph names and view columns", () => {
  const apps = [
    { natural_key: "application:ofbiz", label: "Apache OFBiz" },
    { natural_key: "application:ofbiz-order", label: "OFBiz Order" },
  ];

  it("names a graph by its ontology in French and its application", () => {
    expect(graphName("technical/ofbiz", apps)).toBe("Code · Apache OFBiz");
    expect(graphName("process/ofbiz-order", apps)).toBe("Processus · OFBiz Order");
    expect(graphName("web_ui/ofbiz-order", apps)).toBe("Écrans et URL · OFBiz Order");
    // no application of the hub holds it: the name that ends the id
    expect(graphName("technical/elsewhere", apps)).toBe("Code · elsewhere");
    expect(graphName("anchors", apps)).toBe("Ancres");
  });

  it("names the columns the views return, the product owner's examples first", () => {
    expect(["hops", "via", "graph", "label", "status", "confidence"].map(columnLabel)).toEqual([
      "distance",
      "par",
      "graphe",
      "élément",
      "statut",
      "confiance",
    ]);
    expect(columnLabel("a_column_nobody_named")).toBe("a_column_nobody_named");
    for (const [name, label] of Object.entries(COLUMN_LABELS)) expect(label, name).not.toMatch(/_/);
  });

  it("says the values of a column that holds a type, a link type, a status, a confidence or a graph", () => {
    expect(cellLabel("type", "entry_point")).toBe("URL");
    expect(cellLabel("via", "embedded_sql")).toBe("lit ou écrit (SQL)");
    expect(cellLabel("status", "hypothesis")).toBe("hypothèse");
    expect(cellLabel("confidence", "asserted")).toBe("affirmé");
    expect(cellLabel("graph", "technical/ofbiz", apps)).toBe("Code · Apache OFBiz");
    expect(cellLabel("gap_reason", "missing_source")).toBe("source manquante");
    // any other column is the hub's text
    expect(cellLabel("label", "Store the order")).toBeNull();
    expect(cellLabel("hops", "2")).toBeNull();
  });
});

describe("the client's vocabulary", () => {
  it("says brief, gate, EPIC and US", () => {
    expect([typeLabel("brief"), typeLabel("gate"), typeLabel("epic"), typeLabel("user_story")]).toEqual([
      "brief",
      "gate",
      "EPIC",
      "US",
    ]);
  });
});
