// The message table of list_pending_decisions (docs/FRONTEND-ROUND3-BRIEF.md decision 3, DECISIONS 25.7): every key
// has both languages, the same placeholders in each, and pendingText fills them once; the texts are written in the
// client's words, key by key: one sentence per idea with its full stop, no system term inside a sentence, the numbers
// formatted per language, the graph named by its readable name.
import { describe, expect, it } from "vitest";
import type { GapReason, Status } from "../../src/contract/index.ts";
import { familyOf, queueTexts } from "../../src/read/pending.ts";
import {
  DEFAULT_LANGUAGE,
  FRAGMENT_KEYS,
  formatNumber,
  graphPhrase,
  isLanguage,
  LANGUAGES,
  type Language,
  PENDING_MESSAGES,
  type PendingMessageKey,
  pendingText,
  placeholdersOf,
  WORDS,
  type WordTable,
  word,
} from "../../src/read/pending-messages.ts";

const keys = Object.keys(PENDING_MESSAGES) as PendingMessageKey[];

/** A value in the client's words for every placeholder a template may hold, as the call sites give them. */
function sample(language: Language): Record<string, string | number> {
  return {
    count: 63965,
    bonus: 10,
    graph: graphPhrase(language, "process", "OFBiz Order", "process/ofbiz-order"),
    type: word(language, "type", "gateway"),
    status: word(language, "status", "hypothesis"),
    state: word(language, "workshop_state", "to_do"),
    reason: word(language, "gap_reason", "unresolved_target"),
    ontology: word(language, "ontology", "web_ui"),
    reader: word(language, "reader", "data_access"),
    material: pendingText(language, "material_missing_source"),
    text: language === "fr" ? "Qui valide le contrat ?" : "Who signs the contract off?",
    title: language === "fr" ? "Arbitrage du paiement" : "Payment arbitration",
    author: "operator",
    for: pendingText(language, "submission_for", { person: "Ronan" }),
    person: "Ronan",
    reasons: word(language, "review_reason", "introduces_contradiction"),
    note:
      language === "fr"
        ? "aucune définition de l'expédition dans le code, la règle vient d'un paramètre"
        : "no definition of the shipment in the code, the rule comes from a setting",
  };
}

const valuesOf = (language: Language, key: PendingMessageKey) => {
  const values = sample(language);
  if (key === "family_generic_status") values.status = word(language, "status_group", "hypothesis");
  return Object.fromEntries(placeholdersOf(PENDING_MESSAGES[key][language]).map((name) => [name, values[name] ?? "x"]));
};

/** System terms that must not appear in a sentence a client reads: statuses, ids, tools, operations, ontology terms. */
const SYSTEM =
  /\b(hypothesis|asserted|confirmed|to_confirm|unresolved_target|external_dependency|missing_source|unsupported_format|lane|gateway|inference|steward|skill|resolve|triage|list_gaps|find_elements|get_\w+|review_submission|decide_proposal|record_\w+|producers?|kanopai\S*|delta|DDL|implements|depends_on|precedes|contradicts|web_ui|data_access|transaction_engine)\b/;
/** The system terms of the English texts: tool, operation and skill names (the ids hold an underscore). */
const SYSTEM_EN = /\b(steward|skill|triage|get_\w+|review_submission|decide_proposal|kanopai\S*|producers?\/|DDL)\b/;
/** English words that would show an English sentence inside a French one. */
const ENGLISH = /\b(the|and|of|in|still|awaits|waits|Provide|Replay|Ask|Let|elements|gaps?|calls|links)\b/;
/** French contractions a graph name must never produce (« de le processus »). */
const BAD_FRENCH = /\b(de le|de les|à le|à les)\b/;

describe("pending messages", () => {
  it("has English and French, and English is the default", () => {
    expect(LANGUAGES).toEqual(["en", "fr"]);
    expect(DEFAULT_LANGUAGE).toBe("en");
    expect(isLanguage("fr")).toBe(true);
    expect(isLanguage("de")).toBe(false);
    expect(isLanguage(undefined)).toBe(false);
  });

  it.each(keys)("%s has a non-empty text in every language, with the same placeholders", (key) => {
    const entry = PENDING_MESSAGES[key] as Record<string, string>;
    expect(Object.keys(entry).sort()).toEqual([...LANGUAGES].sort());
    for (const language of LANGUAGES) expect(entry[language]?.trim()).not.toBe("");
    expect(placeholdersOf(entry.fr as string)).toEqual(placeholdersOf(entry.en as string));
  });

  it("differs between the languages on every key", () => {
    const same = keys.filter((k) => {
      const entry: Record<string, string> = PENDING_MESSAGES[k];
      return entry.en === entry.fr;
    });
    expect(same).toEqual([]);
  });

  it.each(keys)("%s reads as the client's French: no system term, no English, a full stop per sentence", (key) => {
    const text = pendingText("fr", key, valuesOf("fr", key));
    expect(text, text).not.toMatch(SYSTEM);
    expect(text, text).not.toMatch(ENGLISH);
    expect(text, text).not.toMatch(BAD_FRENCH);
    expect(text, text).not.toContain("_");
    expect(text, text).not.toMatch(/ {2}/);
    // French punctuation: a space before a colon, a question mark, a closing quote.
    expect(text, text).not.toMatch(/[^\s ]:/);
    if (FRAGMENT_KEYS.has(key)) {
      expect(text, text).not.toMatch(/\.$/);
      return;
    }
    expect(text, text).toMatch(/[.?]$/);
    for (const sentence of text.split(/(?<=[.?])\s+/)) expect(sentence, text).toMatch(/^[\p{Lu}\d«0]/u);
  });

  it.each(keys)("%s reads as plain English: no system term, a full stop per sentence", (key) => {
    const text = pendingText("en", key, valuesOf("en", key));
    expect(text, text).not.toMatch(SYSTEM_EN);
    expect(text, text).not.toContain("_");
    expect(text, text).not.toMatch(/ [:;]/);
    if (FRAGMENT_KEYS.has(key)) {
      expect(text, text).not.toMatch(/\.$/);
      return;
    }
    expect(text, text).toMatch(/[.?]$/);
    for (const sentence of text.split(/(?<=[.?])\s+/)) expect(sentence, text).toMatch(/^[\p{Lu}\d"0]/u);
  });

  it("formats the numbers per language and chooses the singular or the plural of a counted noun", () => {
    const values = { graph: "« technical/ofbiz »", reason: "cible non résolue" };
    expect(pendingText("fr", "gap_lot_reason", { ...values, count: 63965 })).toBe(
      "63 965 trous dans « technical/ofbiz » : cible non résolue.",
    );
    expect(
      pendingText("en", "gap_lot_reason", { graph: '"technical/ofbiz"', reason: "unresolved target", count: 63965 }),
    ).toBe('63,965 gaps in "technical/ofbiz": unresolved target.');
    expect(pendingText("fr", "gap_lot_reason", { ...values, count: 1 })).toBe(
      "1 trou dans « technical/ofbiz » : cible non résolue.",
    );
    expect(pendingText("fr", "gap_lot_reason", { ...values, count: 0 })).toMatch(/^0 trou dans/);
    expect(pendingText("en", "contradiction_lot_reason", { graph: "x", count: 1 })).toBe("1 contradiction in x.");
    expect(pendingText("en", "contradiction_lot_reason", { graph: "x", count: 0 })).toBe("0 contradictions in x.");
    expect(formatNumber("fr", 1973)).toBe("1 973");
    expect(formatNumber("en", 1973)).toBe("1,973");
  });

  it("capitalises the first letter of a message that starts with a value", () => {
    const fr = queueTexts("fr", () => "le processus d'OFBiz Order");
    expect(fr("process_node_agent_reason", { type: "gateway", graph: "process/ofbiz-order" })).toBe(
      "Passerelle encore en hypothèse dans le processus d'OFBiz Order. Sa preuve se cherche d'abord dans le code, avant toute question à un expert.",
    );
    expect(fr("process_node_agent_reason", { type: "lane", graph: "process/ofbiz-order" })).toMatch(/^Couloir encore/);
    expect(fr("reader_rule_generic", { reader: "data_access" })).toMatch(/^Le lecteur des accès aux données devine/);
  });

  it("names a graph by its ontology and the anchors' name, else by its id in quotes", () => {
    expect(graphPhrase("fr", "process", "OFBiz Order", "process/ofbiz-order")).toBe("le processus d'OFBiz Order");
    expect(graphPhrase("fr", "technical", "Apache OFBiz", "technical/ofbiz")).toBe("le code d'Apache OFBiz");
    expect(graphPhrase("fr", "web_ui", "Pilot", "web_ui/pilot")).toBe("les écrans de Pilot");
    expect(graphPhrase("fr", "database", "Pilot", "database/pilot")).toBe("la base de données de Pilot");
    expect(graphPhrase("fr", "process", null, "process/ofbiz-order")).toBe("« process/ofbiz-order »");
    expect(graphPhrase("en", "process", "OFBiz Order", "process/ofbiz-order")).toBe("the process of OFBiz Order");
    expect(graphPhrase("en", "process", "", "process/ofbiz-order")).toBe('"process/ofbiz-order"');
  });

  it("puts the call sites' system values in the client's words (queueTexts)", () => {
    const fr = queueTexts("fr");
    const en = queueTexts("en");
    expect(fr("gap_lot_reason", { count: 3, reason: "missing_source", graph: "database/x" })).toBe(
      "3 trous dans « database/x » : source manquante.",
    );
    expect(en("gap_lot_reason", { count: 3, reason: "missing_source", graph: "database/x" })).toBe(
      '3 gaps in "database/x": missing source.',
    );
    expect(fr("note_reason", { reason: "free_answer", text: "Voir le lot B" })).toBe(
      "Note ouverte (réponse libre) : Voir le lot B",
    );
    expect(fr("question_lot_reason", { count: 51, state: "expert_to_find", graph: "workshop/x" })).toBe(
      "51 questions d'atelier dont le sachant est à trouver dans « workshop/x ».",
    );
    expect(fr("initiative_impact_reason", { status: "to_confirm", graph: "initiative/x" })).toBe(
      "Impact de l'initiative encore à confirmer dans « initiative/x ». Le métier le confirme ou le réfute.",
    );
    expect(en("initiative_epic_lot_reason", { count: 3, status: "hypothesis", graph: "initiative/x" })).toBe(
      '3 epics of the initiative still hypothetical in "initiative/x".',
    );
    // a type the table does not know is an "élément", never its id inside the sentence
    expect(fr("process_link_reason", { type: "zigzag_flow", graph: "process/x" })).toMatch(/^Élément encore en/);
  });

  it("fills the placeholders once, never re-reading a value as a template", () => {
    expect(pendingText("fr", "question_expert_reason", { text: "Qui valide {graph} ?" })).toBe(
      "Sachant à trouver : Qui valide {graph} ?",
    );
  });

  it.each(Object.keys(WORDS) as WordTable[])("word table %s has both languages and a fallback", (table) => {
    const entries = Object.entries(WORDS[table]) as [string, Record<Language, string>][];
    expect(entries.some(([k]) => k === "fallback")).toBe(true);
    for (const [k, entry] of entries) {
      for (const language of LANGUAGES) expect(entry[language]?.trim(), `${table}.${k}`).not.toBe("");
      expect(entry.fr, `${table}.${k}`).not.toContain("_");
      expect(entry.en, `${table}.${k}`).not.toContain("_");
    }
  });

  it("names each family of the second pass in both languages, key by key (resolve.arguments.family.label)", () => {
    const cases: [string, Status | null, GapReason | null, "node" | "link" | "both", string, string][] = [
      ["technical", "gap", "unresolved_target", "both", "Unresolved calls of the code", "Appels non résolus du code"],
      ["technical", "hypothesis", null, "both", "Guessed calls of the code", "Appels du code supposés"],
      // the data access graphs read the same code: their family is the technical one (the review's table, 63,982 calls)
      ["data_access", "gap", "unresolved_target", "both", "Unresolved calls of the code", "Appels non résolus du code"],
      ["web_ui", "hypothesis", null, "both", "Guessed screen links", "Liens d'écran supposés"],
      ["process", "hypothesis", null, "link", "Guessed process links", "Liens de processus supposés"],
      ["process", "hypothesis", null, "node", "Process elements not realised", "Éléments de processus non réalisés"],
      ["process", "asserted", null, "node", "Realisations to verify", "Réalisations à vérifier"],
      [
        "web_ui",
        "gap",
        "unresolved_target",
        "both",
        "Screens: gaps (unresolved target)",
        "Écrans : trous (cible non résolue)",
      ],
      [
        "functional",
        "hypothesis",
        null,
        "both",
        "Functional model: hypotheses",
        "Modèle fonctionnel : éléments en hypothèse",
      ],
    ];
    for (const [ontology, status, reason, kind, en, fr] of cases) {
      expect(familyOf(queueTexts("en"), ontology, status, reason, kind).label).toBe(en);
      const family = familyOf(queueTexts("fr"), ontology, status, reason, kind);
      expect(family.label).toBe(fr);
      // the key does not depend on the language and holds no slash: a run_id splits on its first two slashes
      expect(family.key).toBe(
        `${ontology === "data_access" ? "technical" : ontology}:${status}:${reason ?? "-"}:${kind}`,
      );
      expect(family.key).not.toContain("/");
    }
    const labels = new Set(cases.filter((c) => c[0] !== "data_access").map((c) => c[4]));
    expect(labels.size).toBe(cases.length - 1);
  });

  it("refuses a missing value: a call site that forgets one is a programming error", () => {
    expect(() => pendingText("fr", "gap_lot_reason", { count: 3 })).toThrow(/no value for \{(graph|reason)\}/);
  });
});
