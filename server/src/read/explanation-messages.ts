// The sentences of an element's explanation (status_rule and next_step, DESIGN.md 4.4) in the hub's language
// (FRONTEND-ROUND4-BRIEF decision 3d, review 1 finding 14). The explanation is derived at read time from the stored
// facts, so the language is a read-time choice (KANOPAI_LANGUAGE, as for the queue): meta.ts derives the case and its
// parameters (explanation.case, .reason, .realized_by), this table renders them. The realising element is named by its
// label and its graph's readable name ({realizer}, DECISIONS 25.10: realizers.ts reads them), never by its key, which
// stays in explanation.realized_by for clients; the key stands in only when the realiser cannot be read.
//
// English is the canonical text of meta.ts (NEXT_STEPS, STATUS_RULES) with its <name> placeholders written {name}, so
// that the two cannot drift; French is written here. A template is filled once, like the queue's messages
// (pending-messages.ts), and the same system terms stay in English in both languages (statuses, evidence families,
// relation classes, tool and operation names). Tested case by case in server/test/read/explanation-messages.test.ts.
import type { Explanation, ExplanationCase } from "../contract/index.ts";
import { EXPLANATION_CASES } from "../contract/index.ts";
import { NEXT_STEPS, STATUS_RULES } from "../core/meta.ts";
import type { Language } from "./pending-messages.ts";

const PLACEHOLDER = /\{(\w+)\}/g;

/** meta.ts writes "<name>"; the table writes "{name}". */
const template = (text: string): string => text.replace(/<(\w+)>/g, "{$1}");

interface CaseMessages {
  status_rule: Record<Language, string>;
  /** Null where the case has no next step (confirmed). */
  next_step: Record<Language, string> | null;
}

const nextStep = (c: ExplanationCase, fr: string): CaseMessages["next_step"] => {
  const en = NEXT_STEPS[c];
  return en === undefined ? null : { en: template(en), fr };
};

export const EXPLANATION_MESSAGES: Readonly<Record<ExplanationCase, CaseMessages>> = {
  declared_gap: {
    status_rule: { en: template(STATUS_RULES.declared_gap), fr: "gap : déclaré par le producteur ({reason})" },
    next_step: nextStep(
      "declared_gap",
      "C'est un gap déclaré ({reason}). Fournir l'élément ou la preuve qui manque pour le résoudre, ou le garder comme limite connue.",
    ),
  },
  orphaned_link: {
    status_rule: { en: template(STATUS_RULES.orphaned_link), fr: "gap : lien orphelin" },
    next_step: nextStep(
      "orphaned_link",
      "Une extrémité de ce lien a disparu. Le propriétaire du lien le recible par une nouvelle soumission, ou le retire.",
    ),
  },
  refuted: {
    status_rule: {
      en: template(STATUS_RULES.refuted),
      fr: "refuted : contredit, et tranché par un arbitrage humain",
    },
    next_step: nextStep(
      "refuted",
      "Un arbitrage humain a tranché la contradiction contre cette affirmation : elle est fausse pour cette révision. Son propriétaire la corrige ou la retire ; seule une preuve human en désaccord avec l'arbitrage (elle soutient l'affirmation, avec ou sans overrules) rouvre la contradiction.",
    ),
  },
  contradiction: {
    status_rule: {
      en: template(STATUS_RULES.contradiction),
      fr: "contradiction : une preuve contraire ou un lien contradicts",
    },
    next_step: nextStep(
      "contradiction",
      "Une preuve contraire ou un lien contradicts existe. Un arbitrage (une preuve human avec overrules) la tranche.",
    ),
  },
  contradiction_after_arbitration: {
    status_rule: {
      en: template(STATUS_RULES.contradiction_after_arbitration),
      fr: "contradiction : une preuve contraire ou un lien contradicts reste après l'arbitrage",
    },
    next_step: nextStep(
      "contradiction_after_arbitration",
      "Un arbitrage humain a donné raison à cette affirmation, mais une preuve contraire qu'il n'écarte pas, ou un lien contradicts, subsiste. Écarter aussi cette preuve (overrules), ou arbitrer le lien contradicts.",
    ),
  },
  derived_link: {
    status_rule: { en: template(STATUS_RULES.derived_link), fr: "to_confirm : lien dérivé" },
    next_step: nextStep(
      "derived_link",
      "Une extrémité a changé de forme ou a été remplacée par un successeur probable (voir derived_to). Le propriétaire du lien le confirme en le soumettant de nouveau, recibler si besoin.",
    ),
  },
  code_changed_link: {
    status_rule: { en: template(STATUS_RULES.code_changed_link), fr: "to_confirm : le code sous ce lien a changé" },
    next_step: nextStep(
      "code_changed_link",
      "Le corps du code à une extrémité de ce lien a changé lors d'une lecture plus récente, sa clé restant la même. Relire ce code : si l'affirmation tient toujours, soumettre à nouveau le lien avec une preuve de code récente ; sinon la corriger ou la retirer.",
    ),
  },
  fragile_node: {
    status_rule: {
      en: template(STATUS_RULES.fragile_node),
      fr: "to_confirm : repose sur un lien dérivé ou orphelin",
    },
    next_step: nextStep(
      "fragile_node",
      "Cet élément repose sur un lien dont une extrémité a changé. Confirmer ou recibler ce lien.",
    ),
  },
  lost_confirmation: {
    status_rule: {
      en: template(STATUS_RULES.lost_confirmation),
      fr: "to_confirm : le niveau est retombé depuis la dernière confirmation",
    },
    next_step: nextStep(
      "lost_confirmation",
      "Le niveau est retombé sous confirmed depuis la dernière confirmation. Ajouter une preuve human pour le confirmer de nouveau.",
    ),
  },
  asserted_partial: {
    status_rule: { en: template(STATUS_RULES.asserted_partial), fr: "asserted" },
    next_step: nextStep(
      "asserted_partial",
      "Le graphe dont il dépend n'est couvert qu'en partie. Compléter la couverture de ce graphe lève le plafond.",
    ),
  },
  realized: {
    status_rule: { en: template(STATUS_RULES.realized), fr: "asserted : réalisé par {realizer}" },
    next_step: nextStep(
      "realized",
      "Le code réalise cet élément : {realizer}, par un lien implements. Son niveau repose sur cet élément et sur ce lien, et retombe quand l'un ou l'autre est retiré ou réfuté. Une confirmation humaine (un atelier ou un arbitrage) le ferait passer à confirmed.",
    ),
  },
  realized_unverified: {
    status_rule: {
      en: template(STATUS_RULES.realized_unverified),
      fr: "asserted : réalisé par {realizer}, par un lien hypothesis (à vérifier)",
    },
    next_step: nextStep(
      "realized_unverified",
      "Un élément du code, {realizer}, réalise cet élément par un lien implements qui n'est qu'une hypothèse (l'inférence d'un agent) : la réalisation est à vérifier. Un agent contrôle le lien dans le code (le skill kanopai-write) et y dépose une preuve code ou configuration, ce qui rend la réalisation vérifiée ; un lien réfuté ou retiré fait retomber l'élément. Une confirmation humaine (un atelier ou un arbitrage) le ferait passer à confirmed.",
    ),
  },
  asserted: {
    status_rule: { en: template(STATUS_RULES.asserted), fr: "asserted" },
    next_step: nextStep(
      "asserted",
      "Une confirmation humaine (un atelier ou un arbitrage) ferait passer cet élément à confirmed.",
    ),
  },
  confirmed: {
    status_rule: { en: template(STATUS_RULES.confirmed), fr: "asserted" },
    next_step: null,
  },
  hypothesis: {
    status_rule: { en: template(STATUS_RULES.hypothesis), fr: "hypothesis" },
    next_step: nextStep(
      "hypothesis",
      "Ajouter une preuve de famille code, configuration, contract ou tool qui se résout vers un élément existant, ou une confirmation humaine. Une citation de code ne compte que si elle se résout vers un nœud dont le type liste code dans resolves_evidence (symboles et fichiers techniques, objets de code de la base de données).",
    ),
  },
};

/** The placeholders of a template, sorted (the test compares both languages of every case). */
export function placeholdersOf(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1] as string))].sort();
}

function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(PLACEHOLDER, (_, name: string) => {
    const v = values[name];
    if (v === undefined) throw new Error(`explanation message: no value for {${name}}`);
    return v;
  });
}

/**
 * The realising element as the sentences name it: its label in quotes and its graph's readable name (« Order entry »
 * dans les écrans d'OFBiz Order; "Order entry" in the screens of OFBiz Order).
 */
export function realizerPhrase(language: Language, label: string, graph: string): string {
  return language === "fr" ? `« ${label} » dans ${graph}` : `"${label}" in ${graph}`;
}

/**
 * The explanation with its status_rule and next_step rendered in the language from its case and parameters; realizer
 * is the realising element named (realizerPhrase), else its key (explanation.realized_by). An explanation without a
 * case (an older shape) is returned as it is.
 */
export function localizeExplanation(explanation: Explanation, language: Language, realizer?: string): Explanation {
  const c = explanation.case;
  if (c === undefined || !(EXPLANATION_CASES as readonly string[]).includes(c)) return explanation;
  const messages = EXPLANATION_MESSAGES[c];
  const values = { reason: explanation.reason ?? "other", realizer: realizer ?? explanation.realized_by ?? "" };
  return {
    ...explanation,
    status_rule: fill(messages.status_rule[language], values),
    next_step: messages.next_step === null ? null : fill(messages.next_step[language], values),
  };
}
