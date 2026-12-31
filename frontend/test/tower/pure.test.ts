// The tower's words, dates and graph drawing: pure functions.
import { describe, expect, it } from "vitest";
import { appRadius, edgeWidth } from "../../src/tower/graph/draw.ts";
import { explorerPath, towerViewPath } from "../../src/tower/paths.ts";
import { count, kindWord, linkWord, natureWord, presentationWord, since, when } from "../../src/tower/words.ts";

const NOW = new Date(2026, 11, 18, 16, 0);
const at = (h: number, m = 0, d = 18) => new Date(2026, 11, d, h, m).toISOString();

describe("words", () => {
  it("says one French term per concept, and an unknown term as the hub wrote it", () => {
    expect(kindWord("front")).toBe("écran");
    expect(kindWord("library")).toBe("bibliothèque");
    expect(linkWord("calls_ajax")).toBe("appel");
    expect(linkWord("queue")).toBe("file");
    expect(presentationWord("diagram")).toBe("schéma");
    expect(natureWord("material_to_provide")).toBe("pièce à fournir");
    expect(kindWord("quantum")).toBe("quantum");
    expect(kindWord(null)).toBe("");
  });

  it("counts with the plural", () => {
    expect(count(1, "graphe")).toBe("1 graphe");
    expect(count(2, "graphe")).toBe("2 graphes");
    expect(count(0, "graphe")).toBe("0 graphe");
  });

  it("dates under 24 h relatively, else by day", () => {
    expect(since(new Date(2026, 11, 18, 15, 59, 30).toISOString(), NOW)).toBe("à l'instant");
    expect(since(at(15, 55), NOW)).toBe("il y a 5 min");
    expect(since(at(14), NOW)).toBe("il y a 2 h");
    expect(since(at(9, 0, 17), NOW)).toBe("le 17 déc.");
    expect(since(new Date(2025, 0, 3).toISOString(), NOW)).toBe("le 3 janv. 2025");
    expect(since(null, NOW)).toBe("jamais");
    expect(when(at(11, 15), NOW)).toBe("11 h 15");
    expect(when(at(11, 15, 17), NOW)).toBe("17 déc.");
  });
});

describe("paths", () => {
  it("opens the Explorer centred on an application, and a view by its slug", () => {
    expect(explorerPath()).toBe("/");
    expect(explorerPath("shop-api")).toBe("/?application=shop-api");
    expect(explorerPath("shop-api", 2)).toBe("/?application=shop-api&depth=2");
    expect(towerViewPath("view:dependency_floors", { application: "application:shop" })).toBe(
      "/vues/dependency_floors?application=application%3Ashop",
    );
  });
});

describe("graph drawing", () => {
  it("sizes nodes and edges as the mockups do", () => {
    expect(appRadius(0)).toBe(7);
    expect(appRadius(4)).toBeCloseTo(11.8);
    expect(edgeWidth(1)).toBe(1.2);
    expect(edgeWidth(8)).toBe(2.4);
    expect(edgeWidth(1000)).toBe(2.4);
  });
});
