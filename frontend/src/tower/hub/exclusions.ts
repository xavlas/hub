// What a reader says it does not read, in French. The readers write it in English in perimeter.excludes
// (producers/*/src/delta.ts): each sentence is known by its first words; one that no rule knows is shown as written.
import { number } from "../words.ts";

const RULES: readonly (readonly [RegExp, string])[] = [
  // batch jobs
  [/^test code \(EXCLUDE_DIRS\)/, "le code de test, et les sources Kotlin, Groovy et Scala"],
  [/^Spring Batch job definitions/, "le détail des traitements Spring Batch ; leur lancement est lu"],
  [
    /^plain Kafka or JMS consumer loops/,
    "les boucles qui lisent une file de messages Kafka ou JMS sans annotation, et les files AMQP déclarées dans le code",
  ],
  [/^Quartz triggers built in code/, "les horaires Quartz fixés par le code ou gardés dans la base du planificateur"],
  [
    /^brokers, schedulers and orchestrators/,
    "les planificateurs et les files de messages configurés hors du dépôt de code",
  ],
  // database
  [
    /^files outside (.+) \(client variants/,
    "les fichiers hors de $1 ; les variantes par client ont leur propre graphe",
  ],
  [/^SQL built at run time \(EXECUTE IMMEDIATE/, "le SQL construit pendant l'exécution"],
  [
    /^the data of the deliveries \((\d+) INSERT/,
    "les données livrées ($1 instructions INSERT), les déclencheurs et le SQL construit pendant l'exécution",
  ],
  // data access
  [/^Pro\*C files \((\d+) \.pc files left out/, "les fichiers Pro*C ($1 laissés de côté)"],
  [/^SQL assembled from variables/, "le SQL assemblé avec des variables ; seuls ses morceaux écrits en clair sont lus"],
  [/^the fields of SI_<table> host structures/, "les champs des structures qui reçoivent les lignes d'une table"],
  [
    /^unqualified columns of statements/,
    "les colonnes écrites sans leur table quand l'instruction cite plusieurs tables ; les tables sont reliées",
  ],
  [/^JPQL \(@NamedQuery\) and SQL in files/, "les requêtes écrites dans des fichiers XML ou des états"],
  [/^HQL and JPQL held in named queries/, "les requêtes nommées, et celles construites pendant l'exécution"],
  [
    /^MyBatis or iBATIS mappers/,
    "les requêtes MyBatis et iBATIS, et le SQL construit avec des constantes d'autres classes",
  ],
  [/^Spring Data: Specifications/, "les requêtes Spring Data construites pendant l'exécution, et MongoDB"],
  // screens
  [/^JavaScript files \(\.js\)/, "le code JavaScript, sauf les adresses qu'il contient"],
  [/^URLs and paths built at run time/, "les adresses construites pendant l'exécution"],
  [/^the classes of the Java platform/, "les classes de Java lui-même, citées dans les pages"],
  [/^Struts, JSF and Tiles/, "les configurations Struts, JSF et Tiles, les filtres et les règles de sécurité"],
  [/^redirects returned by/, "les redirections renvoyées par les contrôleurs et les servlets"],
  [
    /^HTTP calls whose URL has no readable path \(.*: counted, not linked \((\d+) seen/,
    "les appels HTTP dont l'adresse n'est pas lisible ($1 vus)",
  ],
  [/^gateway routes declared elsewhere/, "les routes déclarées ailleurs que dans Spring Cloud Gateway"],
  [
    /^Windows screens: .*titles computed at run time \((\d+) seen\)/,
    "dans les fenêtres Windows, ce que le code crée, renomme ou cache ($1 endroits où il calcule un titre)",
  ],
  [
    /^JAX-RS sub-resource locators .*\((\d+) seen\)/,
    "les services web dont l'adresse ou la classe n'est pas trouvée ($1 vus)",
  ],
  [
    /^JAX-RS resources and JAX-WS services: .*\((\d+) seen/,
    "les services web, que ce modèle de graphe ne décrit pas ($1 vus)",
  ],
  // transactions
  [/^transactions, steps, checks and actions defined in Java/, "les transactions définies en Java ou par annotation"],
  [/^property placeholders and SpEL/, "les valeurs remplacées pendant l'exécution, gardées telles quelles"],
  [/^XML files whose root element is not beans/, "les autres fichiers XML, et ce qui vient d'un autre dépôt"],
  [/^the dynamic choice of a transaction/, "la transaction choisie pendant l'exécution"],
];

/** Why the C++ reader left an access or a call aside (producers/data-access/src/cpp-access.ts and scan.ts). */
const CAUSES: Readonly<Record<string, string>> = {
  receiver_type_unknown: "accès possibles, sur un objet dont la classe est inconnue",
  search_table_is_a_parameter: "recherches dont la table est reçue en paramètre",
  search_table_not_read: "recherches dont la table n'est pas lisible",
  own_table_use_not_read: "usages de la table de la classe non reconnus",
  access_class_without_table: "accès par une classe qui ne nomme pas sa table",
  method_without_access: "appels à une classe d'accès sans lecture ni écriture reconnue",
  cpp_function_without_technical_node:
    "accès lus, rattachés au fichier faute de trouver leur fonction dans le graphe du code",
  cpp_file_without_technical_node: "accès lus mais non reliés, leur fichier étant absent du graphe du code",
};
const UNREAD = /^C\+\+ accesses whose object or table is not read: (.*)$/;
/**
 * The causes that count, call by call, what looks like an access and whose table is unknown. The others count calls
 * with no known operation, or accesses whose table is known (cpp_function_, cpp_file_without_technical_node).
 */
const LOST = [
  "access_class_without_table",

  "receiver_type_unknown",
  "search_table_is_a_parameter",
  "search_table_not_read",
  "own_table_use_not_read",
];

function causesOf(sentence: string): [string, number][] {
  const list = UNREAD.exec(sentence)?.[1] ?? "";
  return [...list.matchAll(/([a-z_]+) (\d+)(?=,|$)/g)].map((m) => [m[1] as string, Number(m[2])]);
}

/** Accesses whose table the C++ reader could not read. */
export const lostAccesses = (excludes: readonly string[]): number =>
  excludes.flatMap(causesOf).reduce((sum, [cause, n]) => sum + (LOST.includes(cause) ? n : 0), 0);

export interface Exclusion {
  text: string;
  /** false: the reader's own English sentence. */
  french: boolean;
}

export function exclusionsOf(ontology: string, excludes: readonly string[]): Exclusion[] {
  // the code reader lists folders, the first two being its own
  if (ontology === "technical") {
    const dirs = excludes.filter((d) => d !== ".git" && d !== ".codegraph");
    return dirs.length === 0 ? [] : [{ text: `les dossiers ${dirs.join(", ")}`, french: true }];
  }
  return excludes.flatMap((sentence): Exclusion[] => {
    const causes = causesOf(sentence);
    if (causes.length > 0 && causes.every(([c]) => CAUSES[c] !== undefined))
      return causes.map(([c, n]) => ({ text: `${CAUSES[c]} : ${number(n)}`, french: true }));
    for (const [rule, text] of RULES) {
      const m = rule.exec(sentence);
      if (m === null) continue;
      const said = text.replace(/\$1/g, () => (/^\d+$/.test(m[1] ?? "") ? number(Number(m[1])) : (m[1] ?? "")));
      return [{ text: said, french: true }];
    }
    return [{ text: sentence, french: false }];
  });
}
