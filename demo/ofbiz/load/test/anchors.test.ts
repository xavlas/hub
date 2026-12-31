// The anchors delta of the OFBiz demonstrator, checked with the kernel's own validation against catalog/anchors.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { DeltaItem, Principal, SubmissionHeader } from "../../../../server/src/contract/index.ts";
import { catalogFromFiles, validateHeader, validateItem } from "../../../../server/src/ontology/index.ts";
import { parseDelta } from "../mcp.ts";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const COMPONENTS = [
  "order",
  "accounting",
  "party",
  "product",
  "manufacturing",
  "humanres",
  "marketing",
  "workeffort",
  "content",
  "framework",
];

const STEWARD: Principal = {
  id: "steward",
  kind: "person",
  team: "team-demo",
  roles: ["steward"],
  evidence_families: ["human"],
  write: { graphs: ["anchors"], anchors: ["*"] },
  acts_for: [],
};

const { header, items } = parseDelta(readFileSync(new URL("../anchors.ndjson", import.meta.url), "utf8"));

describe("anchors.ndjson", () => {
  const catalog = catalogFromFiles(
    readdirSync(join(ROOT, "catalog", "anchors")).map((f) => ({
      file: join(ROOT, "catalog", "anchors", f),
      text: readFileSync(join(ROOT, "catalog", "anchors", f), "utf8"),
    })),
  );

  it("has a valid header on the anchors graph", () => {
    expect(header.graph).toBe("anchors");
    expect(validateHeader(header as unknown as SubmissionHeader, catalog, STEWARD)).toEqual([]);
  });

  type Link = { type: string; source: { key: string }; target: { key: string } };
  type Node = { key: string; attributes: { name: string; aliases: string[]; description: string } };
  const allNodes = items.filter((i) => (i as DeltaItem).op === "upsert_node") as Node[];
  // the platform is upserted for its readable name and description; the ten components follow
  const nodes = allNodes.filter((n) => n.key !== "application:ofbiz");
  const links = items.filter((i) => (i as DeltaItem).op === "upsert_link") as Link[];

  it("is written in anchors 1.1.0, the version that holds application_contains", () => {
    expect(header.ontology).toBe("anchors@1.1.0");
  });

  it("holds the ten component applications, each linked to repository:ofbiz", () => {
    expect(nodes.map((n) => n.key)).toEqual(COMPONENTS.map((c) => `application:ofbiz-${c}`));
    const repoLinks = links.filter((l) => l.type === "application_has_repository");
    expect(repoLinks).toHaveLength(10);
    for (const l of repoLinks) expect(l.target.key).toBe("repository:ofbiz");
    expect(repoLinks.map((l) => l.source.key)).toEqual(nodes.map((n) => n.key));
  });

  it("makes application:ofbiz contain each of the ten component applications, and nothing else", () => {
    expect(links).toHaveLength(20);
    const containment = links.filter((l) => l.type === "application_contains");
    expect(containment).toHaveLength(10);
    for (const l of containment) expect(l.source.key).toBe("application:ofbiz");
    expect(containment.map((l) => l.target.key)).toEqual(nodes.map((n) => n.key));
  });

  it("renames the platform that kanopai app add ofbiz wrote, without recreating its links or the repository", () => {
    const keys = items.map((i) => (i as { key?: string }).key);
    expect(allNodes.map((n) => n.key)).toEqual(["application:ofbiz", ...nodes.map((n) => n.key)]);
    expect(keys).not.toContain("repository:ofbiz");
    expect(links.filter((l) => l.source.key === "application:ofbiz" && l.type !== "application_contains")).toEqual([]);
  });

  it("gives the platform and every component a readable name and a one-line description", () => {
    expect(allNodes[0]?.attributes.name).toBe("Apache OFBiz");
    expect(allNodes[0]?.attributes.aliases).toEqual(["ofbiz"]);
    for (const n of allNodes) {
      const slug = n.key.replace("application:", "");
      expect(n.attributes.name).not.toBe(slug);
      expect(n.attributes.name).toMatch(/^[A-Z]/);
      expect(n.attributes.description.endsWith(".")).toBe(true);
      expect(n.attributes.description).not.toContain("declared as one application");
      expect(n.attributes.description).not.toContain("\n");
    }
    expect(new Set(allNodes.map((n) => n.attributes.name)).size).toBe(allNodes.length);
  });

  it("describes the platform and every component in French, for a client who reads them on the home page", () => {
    // the names stay as they are (they are the anchors' labels); the descriptions are sentences of the client's language
    const english = /\b(the|and|of|with|for|from|its|are|that)\b/i;
    for (const n of allNodes) {
      expect(n.attributes.description, n.key).not.toMatch(english);
      expect(n.attributes.description, n.key).toMatch(/[a-zé]{3,}/);
    }
    expect(allNodes.map((n) => n.attributes.name)).toEqual([
      "Apache OFBiz",
      "OFBiz Order",
      "OFBiz Accounting",
      "OFBiz Party",
      "OFBiz Product",
      "OFBiz Manufacturing",
      "OFBiz Human resources",
      "OFBiz Marketing",
      "OFBiz Work effort",
      "OFBiz Content",
      "OFBiz Framework",
    ]);
    expect(allNodes[1]?.attributes.description).toBe(
      "Commandes de vente et d'achat, devis, paniers et retours, de la prise de commande à la livraison.",
    );
  });

  it("passes the kernel's item validation", () => {
    const errors = items.flatMap((item, index) =>
      validateItem(item as DeltaItem, {
        ontology: catalog.get("anchors", "1.1.0"),
        catalog,
        graphId: "anchors",
        seq: 0,
        index,
        evidenceCatalog: (header as unknown as SubmissionHeader).evidence_catalog ?? {},
        principal: STEWARD,
        importing: false,
      }).errors.map((e) => `${e.key} ${e.code} ${e.path}: ${e.message}`),
    );
    expect(errors).toEqual([]);
  });
});
