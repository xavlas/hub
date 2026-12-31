// What realises a task in one short sentence (docs/DECISIONS.md 25.11, point 3): the same counts as the line under the
// task, said as a sentence, with the guess named when the hub says every realising link is one.
import { describe, expect, it } from "vitest";
import { sentenceOf, summaryOf, UNVERIFIED_SENTENCE } from "../src/components/realisation.ts";

const of = (n: number, type: string) => Array.from({ length: n }, () => ({ type }));

describe("the sentence of a realisation", () => {
  it("lists the kinds in the order they are said, the last one after « et »", () => {
    const r = { service: of(2, "transaction"), code: of(2, "method"), table: of(9, "table") };
    expect(sentenceOf(r, false)).toBe("Réalisé par 2 services, 2 méthodes et 9 tables.");
    expect(summaryOf(r)).toBe("2 services · 2 méthodes · 9 tables");
  });

  it("names the guess in a second sentence when the hub says the realisation is to verify", () => {
    const r = { service: of(2, "transaction"), code: of(2, "method"), table: of(9, "table") };
    expect(sentenceOf(r, true)).toBe(
      "Réalisé par 2 services, 2 méthodes et 9 tables. Le lien est une hypothèse : à vérifier par la seconde passe.",
    );
    expect(UNVERIFIED_SENTENCE).toBe("Le lien est une hypothèse : à vérifier par la seconde passe.");
  });

  it("says one kind alone, singular and plural, and a file or a class as a code element", () => {
    expect(sentenceOf({ screen: of(1, "template") }, false)).toBe("Réalisé par 1 écran.");
    expect(sentenceOf({ url: of(2, "entry_point"), table: of(1, "table") }, false)).toBe(
      "Réalisé par 2 URL et 1 table.",
    );
    expect(sentenceOf({ code: [{ type: "method" }, { type: "file" }] }, false)).toBe("Réalisé par 2 éléments de code.");
  });

  it("is empty when nothing realises the element", () => {
    expect(sentenceOf({}, false)).toBe("");
    expect(sentenceOf({ code: [] }, true)).toBe("");
  });
});
