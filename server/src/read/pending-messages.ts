// The language of the queue (docs/FRONTEND-ROUND3-BRIEF.md decision 3, DECISIONS 25.7): the reasons, suggested
// actions, triage sentences and score explanations of list_pending_decisions, in English and French, chosen by the
// server's KANOPAI_LANGUAGE. Agents and people read the same text: the frontend shows what the kernel returns and
// translates nothing. The machine reads its fields (lot.unfold, resolve), never these sentences.
//
// The texts are written for a client (docs/FRONTEND-ROUND4-BRIEF.md decision 5a): one sentence per idea, each with its
// full stop; no system term inside a sentence (no status, gap reason, type, ontology, operation, tool or skill name):
// the values are put in the client's words by the word tables below (WORDS), the graph is named by its readable name
// (graphPhrase) and the numbers are formatted per language.
//
// A message is a template with {name} placeholders, filled once (a value is never re-read as a template, so a question
// text holding braces stays as it is). {name|one|many} is a counted noun: the number formatted, then the singular or
// the plural form (French: 0 and 1 take the singular). Both languages of a key hold the same placeholders
// (server/test/read/pending-messages.test.ts). The first letter of a filled message is capitalised, so a template may
// start with a value ({type}, {reader}).

export const LANGUAGES = ["en", "fr"] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = "en";

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

type Words = Readonly<Record<string, Readonly<Record<Language, string>>>>;

/**
 * The client's words for the values the messages name. A key the table does not hold falls back to the table's
 * `fallback` word (never the system term itself inside a sentence).
 */
export const WORDS = {
  /** Element types (node and link types of the catalog) a message names. */
  type: {
    process: { en: "process", fr: "processus" },
    lane: { en: "lane", fr: "couloir" },
    task: { en: "task", fr: "tâche" },
    event: { en: "event", fr: "événement" },
    gateway: { en: "gateway", fr: "passerelle" },
    data_object: { en: "data object", fr: "objet de données" },
    unresolved_reference: { en: "unresolved reference", fr: "référence non résolue" },
    process_contains: { en: "containment link", fr: "lien de contenance" },
    lane_member: { en: "lane membership", fr: "appartenance à un couloir" },
    starts_with: { en: "start link", fr: "lien de début" },
    ends: { en: "end link", fr: "lien de fin" },
    sequence_flow: { en: "sequence link", fr: "lien d'enchaînement" },
    message_flow: { en: "message link", fr: "lien d'échange de messages" },
    uses_data: { en: "data use link", fr: "lien d'usage de données" },
    realizes: { en: "realisation link", fr: "lien de réalisation" },
    implemented_by: { en: "link realised by the code", fr: "lien de réalisation par le code" },
    ui_realizes: { en: "link realised by a screen", fr: "lien de réalisation par un écran" },
    engine_realizes: { en: "link realised by a service", fr: "lien de réalisation par un service" },
    derives_from: { en: "derivation link", fr: "lien de dérivation" },
    table: { en: "table", fr: "table" },
    column: { en: "column", fr: "colonne" },
    template: { en: "screen template", fr: "gabarit d'écran" },
    entry_point: { en: "URL", fr: "URL" },
    transaction: { en: "service", fr: "service" },
    method: { en: "method", fr: "méthode" },
    class: { en: "class", fr: "classe" },
    function: { en: "function", fr: "fonction" },
    file: { en: "file", fr: "fichier" },
    business_rule: { en: "business rule", fr: "règle métier" },
    fallback: { en: "element", fr: "élément" },
  },
  /** A status as the state an element is "still" in (« encore en hypothèse », "still hypothetical"). */
  status: {
    hypothesis: { en: "hypothetical", fr: "en hypothèse" },
    to_confirm: { en: "to confirm", fr: "à confirmer" },
    asserted: { en: "asserted", fr: "affirmé" },
    contradiction: { en: "in contradiction", fr: "en contradiction" },
    gap: { en: "a gap", fr: "un trou" },
    refuted: { en: "refuted", fr: "réfuté" },
    fallback: { en: "pending", fr: "en attente" },
  },
  /** A status as a group of elements (the generic family label). */
  status_group: {
    hypothesis: { en: "hypotheses", fr: "éléments en hypothèse" },
    to_confirm: { en: "elements to confirm", fr: "éléments à confirmer" },
    asserted: { en: "asserted elements", fr: "éléments affirmés" },
    contradiction: { en: "contradictions", fr: "contradictions" },
    gap: { en: "gaps", fr: "trous" },
    refuted: { en: "refuted elements", fr: "éléments réfutés" },
    fallback: { en: "elements", fr: "éléments" },
  },
  gap_reason: {
    unresolved_target: { en: "unresolved target", fr: "cible non résolue" },
    external_dependency: { en: "external dependency", fr: "dépendance externe" },
    missing_source: { en: "missing source", fr: "source manquante" },
    unsupported_format: { en: "format not read", fr: "format non lu" },
    parse_failure: { en: "reading failed", fr: "lecture en échec" },
    ambiguity: { en: "ambiguity", fr: "ambiguïté" },
    unresolved_anchor: { en: "unresolved anchor", fr: "ancre non résolue" },
    below_threshold: { en: "below the threshold", fr: "sous le seuil" },
    other: { en: "other reason", fr: "autre raison" },
    fallback: { en: "other reason", fr: "autre raison" },
  },
  /** The state of a workshop question, after the noun (« questions d'atelier à poser »). */
  workshop_state: {
    to_do: { en: "to ask", fr: "à poser" },
    expert_to_find: { en: "whose expert is to find", fr: "dont le sachant est à trouver" },
    fallback: { en: "pending", fr: "en attente" },
  },
  note_reason: {
    free_answer: { en: "free answer", fr: "réponse libre" },
    follow_up: { en: "follow-up", fr: "suite à donner" },
    fallback: { en: "note", fr: "note" },
  },
  review_reason: {
    validation_errors: { en: "validation errors", fr: "erreurs de validation" },
    always_review: { en: "always reviewed", fr: "relue dans tous les cas" },
    unknown_anchors: { en: "unknown anchors", fr: "ancres inconnues" },
    breaks_elsewhere: { en: "effects on other graphs", fr: "effets sur d'autres graphes" },
    introduces_contradiction: { en: "introduces a contradiction", fr: "introduit une contradiction" },
    removes_other_contributors: {
      en: "removes the work of other contributors",
      fr: "retire le travail d'autres contributeurs",
    },
    ontology_version_change: { en: "change of model version", fr: "changement de version du modèle" },
    fallback: { en: "review required", fr: "revue requise" },
  },
  /** An ontology as the name of a part of the system (the family labels). */
  ontology: {
    technical: { en: "code", fr: "code" },
    web_ui: { en: "screens", fr: "écrans" },
    transaction_engine: { en: "services", fr: "services" },
    data_access: { en: "data access", fr: "accès aux données" },
    database: { en: "database", fr: "base de données" },
    process: { en: "process", fr: "processus" },
    functional: { en: "functional model", fr: "modèle fonctionnel" },
    initiative: { en: "initiative", fr: "initiative" },
    workshop: { en: "workshops", fr: "ateliers" },
    governance: { en: "governance", fr: "gouvernance" },
    anchors: { en: "anchors", fr: "ancres" },
    fallback: { en: "model", fr: "modèle" },
  },
  /** An ontology with its article, the head of a graph's readable name (« le processus d'OFBiz Order »). */
  ontology_graph: {
    technical: { en: "the code", fr: "le code" },
    web_ui: { en: "the screens", fr: "les écrans" },
    transaction_engine: { en: "the services", fr: "les services" },
    data_access: { en: "the data access", fr: "les accès aux données" },
    database: { en: "the database", fr: "la base de données" },
    process: { en: "the process", fr: "le processus" },
    functional: { en: "the functional model", fr: "le modèle fonctionnel" },
    initiative: { en: "the initiative", fr: "l'initiative" },
    workshop: { en: "the workshops", fr: "les ateliers" },
    governance: { en: "the governance", fr: "la gouvernance" },
    anchors: { en: "the anchors", fr: "les ancres" },
    fallback: { en: "the model", fr: "le modèle" },
  },
  /** The reader of a code graph, named by what it reads. */
  reader: {
    technical: { en: "the code reader", fr: "le lecteur du code" },
    web_ui: { en: "the screens reader", fr: "le lecteur des écrans" },
    transaction_engine: { en: "the services reader", fr: "le lecteur des services" },
    data_access: { en: "the data access reader", fr: "le lecteur des accès aux données" },
    fallback: { en: "the reader", fr: "le lecteur" },
  },
} as const satisfies Readonly<Record<string, Words & { fallback: Readonly<Record<Language, string>> }>>;

export type WordTable = keyof typeof WORDS;

/** The client's word for a value of a table, or the table's fallback word. */
export function word(language: Language, table: WordTable, key: string | null | undefined): string {
  const t: Words = WORDS[table];
  const entry = t[key ?? ""] ?? (WORDS[table].fallback as Readonly<Record<Language, string>>);
  return entry[language];
}

/** Several values of a table in the client's words, joined. */
export function words(language: Language, table: WordTable, keys: readonly string[]): string {
  return keys.map((k) => word(language, table, k)).join(", ");
}

/** A graph or element id quoted in the language: « process/x » in French, "process/x" in English. */
export function quoted(language: Language, id: string): string {
  return language === "fr" ? `« ${id} »` : `"${id}"`;
}

/**
 * The readable name of a graph (DECISIONS 25.7): its ontology with the name of the application or project the anchors
 * give (« le processus d'OFBiz Order », "the process of OFBiz Order"); without a name, its id in quotes.
 */
export function graphPhrase(language: Language, ontology: string, name: string | null, id: string): string {
  if (name === null || name.trim() === "") return quoted(language, id);
  const head = word(language, "ontology_graph", ontology);
  if (language === "en") return `${head} of ${name}`;
  return /^[aeiouyhàâäéèêëîïôöùûü]/i.test(name) ? `${head} d'${name}` : `${head} de ${name}`;
}

export const PENDING_MESSAGES = {
  // --- score explanations
  score_element: {
    en: "Dependants not yet asserted, one hop away (a link's two ends) and two hops away, along the realisation, dependency and sequence links, plus {bonus} when the element is the only weak link of a path from a task to the code and to a table. It is a structural count, not a prediction.",
    fr: "Éléments dépendants pas encore affirmés, à un saut (les deux bouts d'un lien) et à deux sauts, le long des liens de réalisation, de dépendance et d'enchaînement, plus {bonus} quand l'élément est le seul maillon faible d'un chemin d'une tâche au code et à une table. C'est un décompte structurel, pas une prédiction.",
  },
  score_lot: {
    en: "The number of elements of the lot, read in the graph's counters. It is a count, not a prediction.",
    fr: "Le nombre d'éléments du lot, lu dans les compteurs du graphe. C'est un décompte, pas une prédiction.",
  },
  score_unresolved: {
    en: "0: the workshop question or note names no known element.",
    fr: "0 : la question ou la note d'atelier ne désigne aucun élément connu.",
  },
  score_submission: {
    en: "The number of changes of the submission, what its approval writes. It is a count, not a prediction.",
    fr: "Le nombre de changements de la soumission, ce que son approbation écrit. C'est un décompte, pas une prédiction.",
  },
  score_proposal: {
    en: "0: a proposal changes the catalogue of models, not elements.",
    fr: "0 : une proposition change le catalogue des modèles, pas des éléments.",
  },

  // --- workshop questions and notes
  question_expert_reason: {
    en: "Expert to find: {text}",
    fr: "Sachant à trouver : {text}",
  },
  question_action: {
    en: "Ask it at the next workshop session.",
    fr: "La poser à la prochaine séance d'atelier.",
  },
  question_expert_action: {
    en: "Find the person who knows, then ask them the question in a workshop session.",
    fr: "Trouver la personne qui sait, puis lui poser la question en séance d'atelier.",
  },
  question_lot_reason: {
    en: "{count|workshop question|workshop questions} {state} in {graph}.",
    fr: "{count|question d'atelier|questions d'atelier} {state} dans {graph}.",
  },
  question_lot_action: {
    en: "Prepare workshop sessions from them.",
    fr: "En préparer des séances d'atelier.",
  },
  note_reason: {
    en: "Open note ({reason}): {text}",
    fr: "Note ouverte ({reason}) : {text}",
  },
  note_action: {
    en: "An agent reads the note and carries it into the element's graph, citing the session as a person's evidence. It then closes the note.",
    fr: "Un agent lit la note et la reporte dans le graphe de l'élément, en citant la séance comme preuve d'une personne. Il ferme ensuite la note.",
  },
  note_lot_reason: {
    en: "{count|open workshop note|open workshop notes} ({reason}) in {graph}.",
    fr: "{count|note d'atelier ouverte|notes d'atelier ouvertes} ({reason}) dans {graph}.",
  },
  note_lot_action: {
    en: "An agent handles them one by one.",
    fr: "Un agent les traite une par une.",
  },

  // --- contradictions
  contradiction_reason: {
    en: "Contradiction in {graph}. A contrary evidence or a workshop answer opposes it, and no person has settled it.",
    fr: "Contradiction dans {graph}. Une preuve contraire ou une réponse d'atelier s'y oppose, et aucune personne n'a tranché.",
  },
  contradiction_action: {
    en: "Arbitrate it in a workshop session after reading the evidence of both sides.",
    fr: "L'arbitrer en séance d'atelier après avoir lu les preuves des deux côtés.",
  },
  contradiction_lot_reason: {
    en: "{count|contradiction|contradictions} in {graph}.",
    fr: "{count|contradiction|contradictions} dans {graph}.",
  },
  contradiction_lot_action: {
    en: "Arbitrate them in workshop sessions after reading the evidence of both sides.",
    fr: "Les arbitrer en séances d'atelier après avoir lu les preuves des deux côtés.",
  },

  // --- hypotheses of a process graph: looked for in the code first (DECISIONS 25.10)
  process_link_reason: {
    en: "{type} still hypothetical in {graph}. No evidence in the code establishes it.",
    fr: "{type} encore en hypothèse dans {graph}. Aucune preuve dans le code ne l'établit.",
  },
  process_node_agent_reason: {
    en: "{type} still hypothetical in {graph}. Its evidence is looked for in the code first, before any question to an expert.",
    fr: "{type} encore en hypothèse dans {graph}. Sa preuve se cherche d'abord dans le code, avant toute question à un expert.",
  },
  process_agent_action: {
    en: "Let an agent look for its evidence in the code before any workshop question.",
    fr: "Laisser un agent chercher sa preuve dans le code avant toute question en atelier.",
  },
  process_link_lot_reason: {
    en: "{count|process link|process links} still hypothetical in {graph}. No evidence in the code establishes them.",
    fr: "{count|lien de processus|liens de processus} encore en hypothèse dans {graph}. Aucune preuve dans le code ne les établit.",
  },
  process_link_lot_action: {
    en: "Let an agent look for their evidence in the code.",
    fr: "Laisser un agent chercher leurs preuves dans le code.",
  },
  process_node_lot_reason: {
    en: "{count|process element|process elements} still hypothetical in {graph}. Their evidence is looked for in the code first, before any question to an expert.",
    fr: "{count|élément de processus|éléments de processus} encore en hypothèse dans {graph}. Leur preuve se cherche d'abord dans le code, avant toute question à un expert.",
  },
  process_node_lot_action: {
    en: "Let an agent look for their evidence in the code before any workshop question.",
    fr: "Laisser un agent chercher leurs preuves dans le code avant toute question en atelier.",
  },

  // --- what an agent could not settle, asked of a person (DECISIONS 25.10): the reason is the agent's own note
  unsettled_reason: {
    en: "The agent searched: {note}. To be asked of a person.",
    fr: "L'agent a cherché : {note}. À demander à une personne.",
  },
  unsettled_reason_without_note: {
    en: "The agent searched and could not settle it. To be asked of a person.",
    fr: "L'agent a cherché sans pouvoir trancher. À demander à une personne.",
  },
  unsettled_action: {
    en: "Put it to the business expert in an interview, with what the agent searched.",
    fr: "Le poser à l'expert métier en entretien, avec ce que l'agent a cherché.",
  },
  unsettled_lot_reason: {
    en: "{count|element|elements} in {graph} that an agent could not settle. To be asked of a person.",
    fr: "{count|élément|éléments} dans {graph} qu'un agent n'a pas su trancher. À demander à une personne.",
  },
  unsettled_lot_action: {
    en: "Prepare interviews on them with the business experts, with what the agent searched.",
    fr: "En préparer des entretiens avec les experts métier, avec ce que l'agent a cherché.",
  },

  // --- initiative impacts, anchoring points, epics and gates
  initiative_impact_reason: {
    en: "Impact of the initiative still {status} in {graph}. The business confirms or refutes it.",
    fr: "Impact de l'initiative encore {status} dans {graph}. Le métier le confirme ou le réfute.",
  },
  initiative_impact_action: {
    en: "Put it to the business expert in a workshop session. A yes confirms it, a no contradicts it.",
    fr: "Le soumettre à l'expert métier en séance d'atelier. Un oui le confirme, un non le contredit.",
  },
  initiative_impact_lot_reason: {
    en: "{count|impact|impacts} of the initiative still {status} in {graph}.",
    fr: "{count|impact|impacts} de l'initiative encore {status} dans {graph}.",
  },
  initiative_impact_lot_action: {
    en: "Prepare workshop sessions on them with the business experts.",
    fr: "En préparer des séances d'atelier avec les experts métier.",
  },
  initiative_anchoring_reason: {
    en: "Anchoring point of the initiative still {status} in {graph}. The architect qualifies it.",
    fr: "Point d'ancrage de l'initiative encore {status} dans {graph}. L'architecte le qualifie.",
  },
  initiative_anchoring_action: {
    en: "Put it to the architect in a workshop session. The existing element, its equivalent, the coverage and the scenario are confirmed or corrected.",
    fr: "Le soumettre à l'architecte en séance d'atelier. L'élément existant, son équivalent, la couverture et le scénario sont confirmés ou corrigés.",
  },
  initiative_anchoring_lot_reason: {
    en: "{count|anchoring point|anchoring points} of the initiative still {status} in {graph}.",
    fr: "{count|point d'ancrage|points d'ancrage} de l'initiative encore {status} dans {graph}.",
  },
  initiative_anchoring_lot_action: {
    en: "Prepare workshop sessions on them with the architects.",
    fr: "En préparer des séances d'atelier avec les architectes.",
  },
  initiative_epic_reason: {
    en: "Epic of the initiative still {status} in {graph}. The business confirms what it groups.",
    fr: "Epic de l'initiative encore {status} dans {graph}. Le métier confirme ce qu'il regroupe.",
  },
  initiative_epic_action: {
    en: "Put it to the business expert in a workshop session. The target steps it groups and its acceptance criteria are confirmed or corrected.",
    fr: "Le soumettre à l'expert métier en séance d'atelier. Les étapes cibles qu'il regroupe et ses critères d'acceptation sont confirmés ou corrigés.",
  },
  initiative_epic_lot_reason: {
    en: "{count|epic|epics} of the initiative still {status} in {graph}.",
    fr: "{count|epic|epics} de l'initiative encore {status} dans {graph}.",
  },
  initiative_epic_lot_action: {
    en: "Prepare workshop sessions on them with the business experts.",
    fr: "En préparer des séances d'atelier avec les experts métier.",
  },
  initiative_gate_reason: {
    en: "Decision gate of the initiative still hypothetical in {graph}. It awaits its decision.",
    fr: "Porte de décision de l'initiative encore en hypothèse dans {graph}. Elle attend d'être prononcée.",
  },
  initiative_gate_action: {
    en: "The person who decides writes its outcome, with their own evidence.",
    fr: "La personne qui décide écrit son issue, avec sa propre preuve.",
  },
  initiative_gate_lot_reason: {
    en: "{count|decision gate|decision gates} of the initiative still hypothetical in {graph}. They await their decision.",
    fr: "{count|porte de décision|portes de décision} de l'initiative encore en hypothèse dans {graph}. Elles attendent d'être prononcées.",
  },
  initiative_gate_lot_action: {
    en: "The people who decide write their outcomes, with their own evidence.",
    fr: "Les personnes qui décident écrivent leurs issues, avec leur propre preuve.",
  },
  initiative_hypothesis_lot_reason: {
    en: "{count|other element|other elements} of the initiative still hypothetical in {graph}: needs, briefs and links.",
    fr: "{count|autre élément|autres éléments} de l'initiative encore en hypothèse dans {graph} : besoins, notes de cadrage et liens.",
  },
  initiative_hypothesis_lot_action: {
    en: "An agent assesses them again from the brief.",
    fr: "Un agent les réévalue à partir de la note de cadrage.",
  },

  // --- hypotheses and elements to confirm of the other graphs
  hypothesis_lot_reason: {
    en: "{count|element|elements} still hypothetical in {graph}. No evidence in the code yet.",
    fr: "{count|élément|éléments} encore en hypothèse dans {graph}. Pas encore de preuve dans le code.",
  },
  hypothesis_lot_action: {
    en: "Run the elevation on {graph}: it raises with evidence from the code what it finds. What it cannot raise needs material or a workshop.",
    fr: "Lancer l'élévation sur {graph} : elle relève par des preuves du code ce qu'elle retrouve. Ce qu'elle ne relève pas demande de la matière ou un atelier.",
  },
  to_confirm_lot_reason: {
    en: "{count|element|elements} to confirm in {graph}. The cause: derived or orphaned links.",
    fr: "{count|élément|éléments} à confirmer dans {graph}. La cause : des liens dérivés ou orphelins.",
  },
  to_confirm_lot_action: {
    en: "Replay the reading that produced {graph}: it asserts again what rests on these links.",
    fr: "Rejouer la lecture qui a produit {graph} : elle réaffirme ce qui repose sur ces liens.",
  },

  // --- declared gaps
  gap_lot_reason: {
    en: "{count|gap|gaps} in {graph}: {reason}.",
    fr: "{count|trou|trous} dans {graph} : {reason}.",
  },
  gap_material_action: {
    en: "Provide {material}, then replay the reading that produced {graph}.",
    fr: "Fournir {material}, puis rejouer la lecture qui a produit {graph}.",
  },
  gap_code_action: {
    en: "Re-run the indexing for {graph} with the missing libraries, or accept the gaps of the lot.",
    fr: "Relancer l'indexation pour {graph} avec les bibliothèques manquantes, ou accepter les trous du lot.",
  },
  gap_reader_action: {
    en: "Nothing to provide: the source is already there. A reader must be added or extended for the language or the format of the gaps of the lot, or for the link to the graph that holds their target. Then the reading that produced {graph} is replayed.",
    fr: "Rien à fournir : la source est déjà là. Il faut ajouter ou étendre un lecteur pour le langage ou le format des trous du lot, ou pour le lien vers le graphe qui porte leur cible. La lecture qui a produit {graph} est ensuite rejouée.",
  },
  gap_agent_action: {
    en: "An agent reviews the gaps of the lot and corrects them, or replays the reading that produced {graph}.",
    fr: "Un agent revoit les trous du lot et les corrige, ou rejoue la lecture qui a produit {graph}.",
  },
  material_missing_source: {
    en: "the missing source (table definitions, code or document)",
    fr: "la source manquante (définitions des tables, code ou document)",
  },
  material_unresolved_target: {
    en: "the missing target (the definition of a table, the code of a called method, a sub-process)",
    fr: "la cible manquante (la définition d'une table, le code d'une méthode appelée, un sous-processus)",
  },
  material_external_dependency: {
    en: "the source of the external dependency, or accept the gap",
    fr: "la source de la dépendance externe, ou accepter le trou",
  },
  material_unsupported_format: {
    en: "the source in a format the readers read",
    fr: "la source dans un format que les lecteurs lisent",
  },

  // --- triage (docs/TRIAGE-MAPS-BRIEF.md decision 2, DECISIONS 25.7): the triage sentence of an item (triage_text, no
  // longer appended to the reason) and the suggested action of the classes a person has nothing to do with; a human
  // item keeps its own texts. The *_group keys are said once per group (the page's groups).
  triage_out_of_perimeter_reason: {
    en: "Outside the perimeter: libraries and platform code, which are not part of the analysed system.",
    fr: "Hors périmètre : bibliothèques et code de la plateforme, qui ne font pas partie du système analysé.",
  },
  triage_out_of_perimeter_action: {
    en: "Nothing to do for {graph}: this code is not documented. The queue hides it by default.",
    fr: "Rien à faire pour {graph} : ce code n'est pas documenté. La file le masque par défaut.",
  },
  triage_reader_to_add_reason: {
    en: "No reader reads this language or this format yet.",
    fr: "Aucun lecteur ne lit encore ce langage ou ce format.",
  },
  triage_agent_resolvable_reason: {
    en: "An agent's second pass can probably settle it from the code and the documents.",
    fr: "Une seconde passe d'agent peut probablement le trancher à partir du code et des documents.",
  },
  triage_agent_resolvable_action: {
    en: 'In the block "Seconde passe d\'agent", tick the families to treat, then click "Lancer la seconde passe". The button copies the prompt of a lead agent, which launches one agent per family. Each agent finds the evidence in the code behind {graph}, or records that only a person can settle it.',
    fr: "Dans le bloc « Seconde passe d'agent », cocher les familles à traiter, puis cliquer sur « Lancer la seconde passe ». Le bouton copie le prompt d'un agent principal, qui lance un agent par famille. Chaque agent retrouve la preuve dans le code derrière {graph}, ou note que seule une personne peut trancher.",
  },
  reader_rule_receiver: {
    en: "The code reader guesses these calls or cannot resolve them. The rule it lacks: know the type of the object a call is made on. Most of these calls go to libraries or to methods that a declared type names.",
    fr: "Le lecteur du code devine ces appels ou ne sait pas les résoudre. La règle qui lui manque : connaître le type de l'objet sur lequel porte l'appel. La plupart de ces appels vont vers des bibliothèques ou vers des méthodes qu'un type déclaré désigne.",
  },
  reader_rule_context_location: {
    en: "The screens reader guesses these links. The rule it lacks: a location given by a context parameter, read as one link per web application.",
    fr: "Le lecteur des écrans devine ces liens. La règle qui lui manque : un emplacement donné par un paramètre de contexte, lu comme un lien par application web.",
  },
  reader_rule_generic: {
    en: "{reader} guesses these elements or cannot resolve them, although it reads the source. A reading rule is missing from it.",
    fr: "{reader} devine ces éléments ou ne sait pas les résoudre, alors qu'il lit la source. Il lui manque une règle de lecture.",
  },
  triage_reader_to_improve_action: {
    en: "Add this rule to the reader, then read the source of {graph} again: the whole lot resolves at once. An agent's pass would settle the elements one by one.",
    fr: "Ajouter cette règle au lecteur, puis relire la source pour {graph} : tout le lot se résout d'un coup. Une passe d'agent trancherait les éléments un par un.",
  },
  triage_human_group: {
    en: "Only a person can settle these: a question to ask, a contradiction to arbitrate, material to provide or a decision.",
    fr: "Seule une personne peut trancher ces éléments : une question à poser, une contradiction à arbitrer, une matière à fournir ou une décision.",
  },
  triage_reader_to_improve_group: {
    en: "A reader of the code guesses these elements or cannot resolve them, although it reads the source. A reading rule added to the reader settles a whole lot at once.",
    fr: "Un lecteur du code devine ces éléments ou ne sait pas les résoudre, alors qu'il lit la source. Une règle de lecture ajoutée au lecteur règle tout un lot d'un coup.",
  },

  // --- realisations to verify (FRONTEND-ROUND4-BRIEF decision 1b)
  realized_unverified_reason: {
    en: "Realisation to verify by an agent: the link that realises it is a hypothesis.",
    fr: "Réalisation à vérifier par un agent : le lien qui la réalise est une hypothèse.",
  },
  realized_unverified_action: {
    en: "Have an agent check this link in the code. Evidence from the code or the configuration on the link makes the realisation verified. A wrong link is removed by the graph's owner, or the agent records that a person must settle it.",
    fr: "Faire vérifier ce lien dans le code par un agent. Une preuve du code ou de la configuration, déposée sur le lien, rend la réalisation vérifiée. Un lien faux est retiré par le responsable du graphe, ou l'agent note qu'une personne doit trancher.",
  },
  realized_unverified_lot_reason: {
    en: "{count|realisation|realisations} to verify in {graph}: the links that realise them are hypotheses.",
    fr: "{count|réalisation|réalisations} à vérifier dans {graph} : les liens qui les réalisent sont des hypothèses.",
  },
  realized_unverified_lot_action: {
    en: "Have an agent check these links in the code.",
    fr: "Faire vérifier ces liens dans le code par un agent.",
  },

  // --- governance
  submission_reason: {
    en: 'Submission "{title}" by {author}{for} awaits review: {reasons}.',
    fr: "Soumission « {title} » de {author}{for} en attente de revue : {reasons}.",
  },
  submission_for: {
    en: " for {person}",
    fr: " pour {person}",
  },
  submission_action: {
    en: "Read its changes, then approve or reject it. A person other than its author reviews it.",
    fr: "Lire ses changements, puis l'approuver ou la rejeter. Une personne autre que son auteur la relit.",
  },
  proposal_instruction_reason: {
    en: 'Proposal "{title}" awaits its instruction.',
    fr: "Proposition « {title} » en attente de son instruction.",
  },
  proposal_decision_reason: {
    en: 'Proposal "{title}" awaits its decision.',
    fr: "Proposition « {title} » en attente de sa décision.",
  },
  proposal_instruction_action: {
    en: "A person in charge of the models instructs it.",
    fr: "Une personne responsable des modèles l'instruit.",
  },
  proposal_decision_action: {
    en: "A person in charge of the models decides on it.",
    fr: "Une personne responsable des modèles prend la décision.",
  },

  // --- families of the second pass (resolve.arguments.family.label): the lots that share an ontology, a status, a gap
  // reason and a kind, across the graphs of the perimeter. Labels, not sentences: no full stop.
  family_technical_unresolved: {
    en: "Unresolved calls of the code",
    fr: "Appels non résolus du code",
  },
  family_technical_hypothesis: {
    en: "Guessed calls of the code",
    fr: "Appels du code supposés",
  },
  family_web_ui_hypothesis: {
    en: "Guessed screen links",
    fr: "Liens d'écran supposés",
  },
  family_process_links: {
    en: "Guessed process links",
    fr: "Liens de processus supposés",
  },
  family_process_nodes: {
    en: "Process elements not realised",
    fr: "Éléments de processus non réalisés",
  },
  family_unverified_realization: {
    en: "Realisations to verify",
    fr: "Réalisations à vérifier",
  },
  family_generic_gap: {
    en: "{ontology}: gaps ({reason})",
    fr: "{ontology} : trous ({reason})",
  },
  family_generic_status: {
    en: "{ontology}: {status}",
    fr: "{ontology} : {status}",
  },
} as const satisfies Record<string, Record<Language, string>>;

export type PendingMessageKey = keyof typeof PENDING_MESSAGES;

/** The fragments put inside another message: never capitalised. */
export const INNER_KEYS: ReadonlySet<PendingMessageKey> = new Set<PendingMessageKey>([
  "material_missing_source",
  "material_unresolved_target",
  "material_external_dependency",
  "material_unsupported_format",
  "submission_for",
]);

/** The keys that are not sentences (no full stop): the fragments, and the labels of the families. */
export const FRAGMENT_KEYS: ReadonlySet<PendingMessageKey> = new Set<PendingMessageKey>([
  ...INNER_KEYS,
  "family_technical_unresolved",
  "family_technical_hypothesis",
  "family_web_ui_hypothesis",
  "family_process_links",
  "family_process_nodes",
  "family_unverified_realization",
  "family_generic_gap",
  "family_generic_status",
]);

const PLACEHOLDER = /\{(\w+)(?:\|([^{}|]*)\|([^{}|]*))?\}/g;

/** The placeholders of a template, sorted (the test compares both languages of every key). */
export function placeholdersOf(template: string): string[] {
  return [...new Set([...template.matchAll(PLACEHOLDER)].map((m) => m[1] as string))].sort();
}

const LOCALE: Readonly<Record<Language, string>> = { en: "en-GB", fr: "fr-FR" };

/** A number in the language's format: 63,965 in English, 63 965 in French (a narrow no-break space). */
export function formatNumber(language: Language, n: number): string {
  return new Intl.NumberFormat(LOCALE[language]).format(n);
}

const singular = (language: Language, n: number): boolean => (language === "fr" ? Math.abs(n) < 2 : n === 1);

/**
 * The message in the language, its placeholders filled and its first letter capitalised (a fragment of INNER_KEYS
 * excepted); a missing value throws.
 */
export function pendingText(
  language: Language,
  key: PendingMessageKey,
  values: Readonly<Record<string, string | number>> = {},
): string {
  const filled = PENDING_MESSAGES[key][language].replace(
    PLACEHOLDER,
    (_, name: string, one: string | undefined, many: string | undefined) => {
      const v = values[name];
      if (v === undefined) throw new Error(`pending message ${key}: no value for {${name}}`);
      const text = typeof v === "number" ? formatNumber(language, v) : v;
      if (one === undefined || many === undefined) return text;
      return `${text} ${typeof v === "number" && singular(language, v) ? one : many}`;
    },
  );
  if (INNER_KEYS.has(key)) return filled;
  return filled.charAt(0).toLocaleUpperCase(LOCALE[language]) + filled.slice(1);
}
