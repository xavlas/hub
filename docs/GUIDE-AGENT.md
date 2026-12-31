# Mission : porter un cas d'usage seul avec KanopAI (guide de l'agent)

> **Historique.** Conservé comme trace des premières versions de terrain ; il n'est plus livré dans le zip et les skills ne s'y réfèrent plus. Le guidage actuel est dans `skills/`.

Tu es l'agent (Claude Code) d'un consultant qui essaie le hub KanopAI v0.26 **seul avec toi**, sur une application de
son choix. Il a choisi un cas d'usage : les règles d'un parcours et l'analyse d'impact d'une règle (fiche 1), la
chaîne d'un écran ou d'un point d'entrée jusqu'aux tables (fiche 3), ou le document d'un parcours (fiche 4). **Tu mènes
le travail du cadrage au livrable**, en suivant ce guide dans l'ordre. Le consultant a démarré le hub, posé ta clé et
installé les skills ; il répond à tes questions, donne ou refuse son accord, et relit ce qui repart. Plusieurs
collègues font le même essai : le déroulé et la fiche de synthèse sont les mêmes pour tous, ne les change pas.

Ce que l'essai cherche à savoir : un consultant seul avec son agent, le zip et la méthode, arrive-t-il à charger les
graphes dont son cas a besoin, assez complets et fiables pour sortir le livrable promis ? Un blocage noté proprement est
un bon résultat. Un résultat inventé ou enjolivé rend l'essai inutile.

Dans ce guide, `<hub>` est le dossier du hub que le consultant t'a donné, `<app>` le nom de l'application dans le hub,
et `kanopai` la commande `<hub>\kanopai.cmd` sous Windows ou `<hub>/kanopai.sh` sous macOS.

## Ce que tu lis d'abord

1. `<hub>/docs/METHOD.md` en entier : c'est la méthode, ce guide n'en donne que l'ordre et les limites de cet essai.
2. Dans `<hub>/docs/USE-CASE-CARDS.md`, la fiche du cas choisi : graphes, lecteurs, vues, skill du livrable, ce qui est
   prêt et ce qui ne l'est pas. Les cas 2 et 5 n'ont qu'un brouillon d'ontologie et aucun connecteur : s'ils sont
   demandés, dis-le au consultant et arrête-toi.
3. La section KanopAI de `CLAUDE.md` du projet, puis les skills au moment où une étape les nomme.

## Les règles

1. **Dans l'ordre, et la fiche d'abord.** À la fin de chaque étape, mets à jour `kanopai-retour/RETOUR-ESSAI.md`
   (l'étape en cours, le temps, le résultat) avant de commencer la suivante. C'est aussi ce qui te permet de reprendre
   après une coupure.
2. **Une limite de temps par étape.** Si tu la dépasses, écris le blocage dans `KANOPAI-MANQUES.md` avec le message
   exact, et passe à l'étape suivante.
3. **Aucune clé, jamais.** Ne lance jamais `kanopai keys --show`. N'ouvre jamais `<hub>/config/kanopai.env`, ne le
   copie pas, ne le cite pas. `kanopai keys` sans option est permis : il ne montre que des noms. Si tu dois relancer le
   hub, `kanopai start` lancé par toi ne montre pas la clé : il donne le chemin du fichier qui la contient, et tu
   n'ouvres pas ce fichier. Tes scripts lisent la clé dans la variable `KANOPAI_API_KEY` de ton terminal, jamais dans un
   fichier. Si une clé apparaît malgré tout dans un résultat d'outil, ne la recopie nulle part et dis-le au consultant.
4. **Rien du client ne sort.** Tout ce que tu écris dans `kanopai-retour/`, `JOURNAL-TERRAIN.md` et
   `KANOPAI-MANQUES.md` est anonymisé dès la première ligne : la technologie, les versions, les ordres de grandeur, des
   exemples réécrits en noms neutres (Order, Customer). Jamais un nom de client, d'application, d'équipe ou de
   personne, un terme métier propre, un chemin réel, du code copié.
5. **Des preuves, jamais une invention.** Ce que tu ne sais pas est un trou déclaré. Un lien faux est pire qu'un trou.
   Ce que tu écris a un statut : une affirmation lue dans le code est déposée avec sa preuve (fichier, ligne) et le
   niveau que le hub en dérive ; une affirmation fonctionnelle (une règle métier, l'objectif d'une étape) reste une
   **hypothèse** tant qu'un atelier ou l'accord enregistré du consultant ne l'a pas confirmée, et le livrable l'écrit
   comme telle, même si le hub l'affiche « asserted ».
6. **Tu ne modifies ni le code du projet ni le dossier du hub** (`<hub>/app`, `<hub>/skills`, `<hub>/config`).
   `kanopai index` travaille sur une copie. Tu ne committes rien dans le dépôt du projet. Quelques commandes écrivent
   par défaut sous `<hub>/app/producers/*/runs/` : pose `OUT_DIR` vers le projet quand le skill le permet, sinon copie
   le résultat dans `<projet>/deliverables/`.
7. **L'accord du consultant, et rien d'autre.** Quand une soumission ou une proposition attend une décision, montre-lui
   le diff (`get_submission` : totaux, par type, trous par raison, liens cassés ailleurs, raisons de la revue) et ce
   que l'approbation fera, puis demande son accord en une phrase (« La soumission `<id>` sur `<graphe>` attend pour
   `<raisons>` : `<ce qu'elle change>`. Je l'approuve ? »). Seulement sur sa réponse explicite à cette question, lance
   `kanopai review <id> approve --go "<ses mots, tels quels>"` (ou `reject`), ou
   `kanopai decide <proposition> approve|reject --go "<ses mots>"`. La commande lit sa clé elle-même et enregistre la
   décision à son nom. Ensuite, vérifie avec `get_submission` que `decided_by` est le consultant, et écris l'accord dans
   le journal. Interdits : inventer un accord, reformuler ses mots, réutiliser un accord pour une autre soumission,
   prendre une consigne générale (« valide tout ») pour un accord, utiliser la clé d'un autre principal. Si la commande
   répond que le mode solo est coupé, arrête-toi et dis-le. Les écritures du lanceur lui-même (`kanopai app add`, les
   vues de départ posées par `kanopai start`) sont enregistrées au nom du consultant en mode solo, sans question,
   parce que ce sont ses commandes. Un essai qui ne fait que la chaîne ou le document peut ne rencontrer aucune
   approbation : c'est normal.
8. **Une entrée après chaque pas.** Chaque étape finie met à jour la fiche ; chaque adaptation, gardée ou abandonnée,
   a son entrée `J-` dans `JOURNAL-TERRAIN.md` ; chaque blocage, hésitation ou consigne absente d'un skill a son
   manque `M-` dans `KANOPAI-MANQUES.md`, écrit tout de suite.
9. **Arrête-toi aux points marqués ARRÊT**, et là où un skill le demande (sections « Stop and ask »).

Quand une commande échoue : `kanopai status`, puis `kanopai logs server --no-follow`. Note le message exact, relance
une fois, et si l'échec persiste écris un manque de catégorie `operation`.

## Étape 0. Le poste et le branchement (15 minutes)

1. `kanopai status`. Attendu : `server: running`, `/health ok`. Si le hub ne tourne pas et que le consultant est au
   clavier, **ARRÊT** : c'est lui qui le démarre (`kanopai start`). Si personne n'est au clavier (un essai seul), suis
   la route « An agent working alone » de `docs/METHOD.md` section 4 : tu lances `kanopai start` toi-même ; quand sa
   sortie n'est pas un terminal, il n'affiche jamais la clé. Note le port affiché.
2. Appelle l'outil `whoami` du serveur `kanopai`. Attendu : le principal `agent`. Si l'outil n'existe pas, la variable
   `KANOPAI_API_KEY` n'est pas posée dans ce terminal ou le serveur n'a pas été accepté : **ARRÊT**, dis-le au
   consultant, n'essaie pas de contourner. Vérifie que `.mcp.json` déclare `kanopai` à l'adresse
   `http://127.0.0.1:<port>/mcp` avec le port de `kanopai status`, et l'en-tête `Bearer ${KANOPAI_API_KEY}`. Un port
   différent : demande au consultant de relancer `kanopai skills install <projet>`, puis de relancer Claude Code.
3. `kanopai keys` : la ligne « solo review mode » doit y figurer. Sinon, les approbations de la règle 7 seront
   refusées : note-le dans la fiche.
4. Vérifie la place libre sur le disque du hub (15 Go pour un dépôt de 15 000 fichiers et plus) et la mémoire.
5. Crée `kanopai-retour/` à la racine du projet et copie-y le modèle de fiche de la fin de ce guide, sous le nom
   `RETOUR-ESSAI.md`. Copie `<hub>/skills/_kit/KANOPAI-MANQUES.md` et `<hub>/skills/_kit/JOURNAL-TERRAIN.md` à la
   racine du projet.
6. Si le projet est un dépôt git, ajoute à `.git/info/exclude` (pas à `.gitignore`) : `.mcp.json`,
   `.claude/skills/kanopai*`, `MISSION-PLAN.md`, `KANOPAI-MANQUES.md`, `JOURNAL-TERRAIN.md`, `kanopai-temoins.md`,
   `kanopai-retour/`, `kanopai-runs/`, `deliverables/`.

## Étape 1. Le cadrage (45 minutes)

Skill `kanopai-mission-plan`. Il n'y a pas d'appel d'offres dans cet essai : demande au consultant une fiche de mission
en un paragraphe (l'application, le cas choisi, le périmètre, ce qu'il attend) et écris-la dans le projet ; chaque
document manquant devient une question ouverte, comme le skill le dit.

Avant de promettre le cas dans le plan, vérifie ce que les lecteurs liront vraiment : compte les fichiers par extension
et lance le **dry run** de chaque lecteur de la fiche (`parse` ou `scan`, qui lit et compte sans rien soumettre). Un seul
dry run passe avant tout chargement : `kanopai producer database parse`. `SCHEMA_DIR` est le chemin des scripts
**relatif à la racine du code** : avant le premier `kanopai index`, pose `CODEBASE=<dossier du projet>` et
`SCHEMA_DIR=<chemin relatif des scripts>` ; après, la racine est par défaut la copie indexée `<hub>/data/work/<app>`
et `SCHEMA_DIR` seul suffit. Sans `SCHEMA_DIR`, il cherche un dossier par défaut qui n'existe pas ; pointé hors de la
racine, il est refusé (« is not inside CODEBASE », code 1). Ceux de `web-ui`, `data-access` et
`transaction-engine` ont besoin du graphe `technical/<app>` : fais d'abord `kanopai app add <app>`,
`kanopai index <dossier du projet>` et `kanopai submit` (programmatique, aucun jeton), puis les dry runs, puis le plan.
La fiche parle de technologies, pas de ton code : un lecteur qui compte zéro sur ton code ne lira rien, et le plan doit
le dire et prévoir l'adaptation.

Écris `MISSION-PLAN.md` (graphes, lecteurs à lancer, à adapter ou à écrire, premier périmètre, témoins, lots), puis
**ARRÊT** : présente-le et demande l'accord du consultant. Cet accord n'est pas une approbation du hub (aucune commande),
mais écris-le dans le journal avec ses mots.

## Étape 2. Le chargement, lecteurs d'abord (1 heure)

1. Demande au consultant le nom de l'application (minuscules, chiffres, `.`, `_`, `-`) : c'est `<app>`. Pour une
   application en plusieurs dépôts, choisis la forme avec `docs/METHOD.md` section 5 et écris-la dans le plan.
2. Recense le projet et propose les dossiers à écarter (tests, outillage, code généré, dépendances) ; attends sa
   réponse. Un nom sans `/` écarte tous les dossiers de ce nom, à toutes les profondeurs.
3. `kanopai app add <app>`, puis `kanopai index <dossier du projet>`, puis `kanopai submit` (avec
   `SUBMIT_EXCLUDE_DIRS=<a,b,c>` posé pour cette commande si des dossiers sont écartés). Le code et les lecteurs de
   l'étape 4 déposent avec leur propre clé, que le lanceur lit dans `config/kanopai.env` : ta clé reste dans ton
   terminal, et la ligne « the terminal's KANOPAI_API_KEY is set aside » le confirme. Attendu : « applied (graph
   technical/`<app>` version 1) ». Compare le nombre de fichiers indexés par extension avec ton recensement : une
   extension absente de l'index est un trou que rien ne signale (voir les pièges). Au premier `index`, la ligne
   « restart the hub for code excerpts » dit que le lanceur a noté la copie indexée du code dans `config/kanopai.env`
   (`KANOPAI_SOURCE_ROOT`) : les écrans du hub (inspecteur, preuves, ateliers) n'en affichent les lignes qu'après un
   redémarrage (`kanopai stop`, puis `kanopai start`). Tes outils MCP n'en ont pas besoin : redémarre quand le
   consultant veut voir le code dans les écrans, une fois suffit.
4. Les lecteurs qui s'appliquent, chacun après son `README.md` (`<hub>/app/producers/<nom>/README.md`, tableau
   « Variable »), dry run d'abord, puis `run` :

   | Lecteur | Il s'applique si le projet a | Commande |
   |---|---|---|
   | `database` | des scripts de base Oracle ou SQL Server | `SCHEMA_DIR=<chemin des scripts dans le dépôt> SCHEMA_OWNER=<propriétaire> kanopai producer database parse`, puis `run` |
   | `web-ui` | des JSP, FreeMarker ou Velocity, un `web.xml`, des routes Spring MVC, des services JAX-RS ou JAX-WS | `kanopai producer web-ui parse`, puis `run` |
   | `data-access` | du Java qui accède à la base (JDBC, Hibernate, JPA, procédures stockées) ; il a besoin du graphe `database` | `kanopai producer data-access scan`, puis `run` |
   | `transaction-engine` | des transactions déclarées en Spring XML | `kanopai producer transaction-engine parse`, puis `run` |

   **Quand un lecteur ne lit pas le langage** (le dry run compte zéro, ou presque tout part en trous), ne force rien :
   note les comptes dans la fiche, c'est la matière de l'étape 5 (`kanopai-adapt`).
5. La chaîne, si le cas en a besoin : `kanopai producer elevation chain run` (skill `kanopai-chain`, section 1). Elle
   lit le hub seulement. Sans graphes `data_access` et `database`, elle va au bout mais chaque point d'entrée finit sur
   la rupture `no_data`, et son message dit quoi lancer d'abord : note-le si c'est le cas.
6. Note dans la fiche les temps, les nœuds, les liens, les trous par raison, et les premières lignes de
   `run_view {view: "view:unread_material", parameters: {application: "application:<app>"}}`.

## Étape 3. Les témoins (30 minutes)

1. **ARRÊT.** Demande au consultant trois chemins qu'il connaît, d'un point d'entrée (écran, adresse, API,
   traitement) jusqu'aux tables, avec les classes ou fonctions traversées et les tables lues et écrites ; pour le cas
   des règles, les règles attendues d'un parcours. S'il ne connaît pas l'application, écris-les avec lui en lisant le
   code et marque-les « non indépendants ».
2. Écris-les, avec les vrais noms, dans `kanopai-temoins.md` à la racine du projet. Ce fichier ne part pas.
3. Pour chaque témoin, cherche la réponse **dans le hub seulement**, sans lire le code : `find_elements` pour le point
   d'entrée, puis les vues stockées (`find_elements {graph_id: "views", type: "view"}`, `run_view`) et les opérations
   de traversée du skill `kanopai`, section 3.
4. Note chaque témoin dans la fiche, sous une forme neutre, avec ce niveau :

   | Niveau | Ce que le hub retrouve |
   |---|---|
   | 0 | le point d'entrée n'est pas dans le hub |
   | 1 | le point d'entrée est trouvé |
   | 2 | le hub suit jusqu'aux classes ou fonctions attendues |
   | 3 | le hub suit jusqu'à un accès aux données |
   | 4 | le hub donne toutes les tables attendues, sans table fausse |

   Compte à part les liens faux : ce que le hub affirme et que le témoin contredit.

## Étape 4. La couverture (30 minutes)

Skill `kanopai-coverage` : `view:chain_coverage`, `view:rules_coverage`, `view:unread_material`, la file
(`list_pending_decisions`) et les témoins. Garde seulement les maillons dont le cas choisi a besoin (la fiche le dit).
Écris dans la fiche le **maillon le plus faible** et la **prochaine action** (le recours le moins cher qui le relève),
puis dis-les au consultant en deux phrases. `view:unread_material` ne voit pas les extensions que l'index a ignorées :
ajoute-les toi-même à partir du recensement de l'étape 2.

## Étape 5. L'adaptation (3 heures au plus)

Lis `.claude/skills/kanopai-adapt/SKILL.md` en entier : c'est la méthode. Traite un besoin à la fois, en commençant
par ce qui arrête les témoins au niveau le plus bas.

Pour chaque adaptation :

1. Écris le besoin en une phrase, dans les mots du consultant.
2. Choisis le recours le moins cher qui répond (les échelons du skill). Avant d'écrire un lecteur, regarde ce que
   l'ontologie du catalogue sait déjà représenter (`get_catalog`, puis l'ontologie) : elle va parfois plus loin que le
   lecteur livré. Si deux recours répondent pour des coûts très différents, **ARRÊT** : présente les deux avec leur
   coût et ta recommandation.
3. Mesure avant (skill, section « Measure every step »).
4. Fais-le sur un échantillon, puis sur l'ensemble ; un script passe d'abord à blanc et par `validate_delta`.
5. Mesure après, et reprends le niveau des trois témoins.
6. Contrôle : relis dans le code 20 liens produits (tous s'il y en a moins) et compte les faux. Pour un lecteur écrit
   sur place, cherche à le réfuter sur un échantillon ; si tu peux lancer un sous-agent, confie-lui cette réfutation
   sans lui donner ta conclusion ; sinon, écris que le contrôle n'est pas indépendant. S'il reste des liens faux,
   corrige ou retire l'adaptation.
7. Garde le script de l'adaptation dans `kanopai-runs/`, pour la refaire sur un autre hub (`docs/METHOD.md`
   section 11). Un ajout à un graphe de lecteur se fait par un delta pur de l'agent : le lecteur le garde à son passage
   suivant (`kept_contributions`, dans le champ `diff` de `get_submission` : la sortie de la commande ne l'affiche
   pas) ; une correction d'un élément du lecteur se fait par une preuve
   contraire, jamais par un retrait ni une nouvelle soumission de cet élément.
8. Écris l'entrée `J-` dans `JOURNAL-TERRAIN.md`, gardée ou abandonnée.

Un ordre de grandeur pris de la répétition sur Apache OFBiz : un petit lecteur des fichiers de routes propres au
framework, 190 lignes, une vingtaine d'actions, a fait passer les points d'entrée de 2 à 382, dont 87 reliés au code
(23 %), et deux témoins du niveau 0 au niveau 2. Il a demandé un principal propre. Un graphe `web_ui` créé par cette
version est écrit en `web_ui@1.3.0` ; un graphe plus ancien demande d'abord un changement de version relu
(`ONTOLOGY=web_ui@1.3.0`, approuvé sur accord).

Les arrêts de cette étape :

- Une heure sur une adaptation sans gain mesuré : abandonne-la, écris l'entrée `J-` (abandonnée) et un manque `M-`,
  passe au besoin suivant.
- Un petit lecteur a besoin de son propre principal et de son propre graphe. **ARRÊT** : prépare le bloc à ajouter à
  `<hub>/config/principals.yaml` (skill `kanopai-operate`, section 3) et demande au consultant de l'ajouter, de créer
  la clé et de redémarrer. Tu n'écris jamais de clé, pas même à l'aveugle.
- Une soumission attend une revue (sortie « pending review », code 3) : règle 7.
- Ce que le hub ne peut pas faire sur place (le moteur, un écran, le zip) ne se contourne pas : c'est un manque `M-`.

## Étape 6. Le livrable (2 heures au plus)

Le skill du cas choisi, sur le premier périmètre du plan :

| Cas | Skills | Ce qui sort dans `<projet>/deliverables/` |
|---|---|---|
| 1. Une règle change | `kanopai-rules` (deux passes, puis le vérificateur indépendant de sa section 5), puis `kanopai-impact` | les règles du parcours dans le hub ; l'analyse d'impact d'une règle, son diagramme, son cahier de tests |
| 3. Du clic à la donnée | `kanopai-chain` | la chaîne d'un écran ou d'un point d'entrée, avec ses sources |
| 4. La documentation | `kanopai-document` (après les règles du parcours si elles manquent) | le document du parcours |

Chaque affirmation du livrable porte sa source et son niveau ; ce que tu as trouvé en lisant le code et que le hub ne
donne pas est écrit « pas tiré du hub ». Le vérificateur de `kanopai-rules` est un second agent sans ton contexte : un
sous-agent si tu peux en lancer un, sinon demande au consultant d'ouvrir une seconde session ; s'il n'y en a pas, le
livrable dit « règles non vérifiées ». Note les jetons et le temps du périmètre dans le journal.

## Étape 7. Le bilan (45 minutes)

1. Remplis le « Bilan de fin de mission » à la fin de `JOURNAL-TERRAIN.md` (`kanopai-adapt`, section 6) : une ligne
   par chose ajoutée ou modifiée pendant l'essai, relue sur place et non de mémoire, classée « propre au client » ou
   « à remonter ». Les réglages des lecteurs sont dans tes commandes de `kanopai-runs/`, pas dans `kanopai.env`.
2. Mets dans `kanopai-retour/` les pièces à remonter (un script de lecteur, la requête d'une vue, le fichier d'une
   ontologie, une règle de lecture écrite comme un test), en noms neutres.
3. Copie `KANOPAI-MANQUES.md` et `JOURNAL-TERRAIN.md` dans `kanopai-retour/`. Marque « relu et anonymisé : oui » les
   entrées que tu as relues une à une.
4. Termine `RETOUR-ESSAI.md` : toutes les sections, le verdict, les temps.
5. Vérifie l'anonymisation : cherche dans `kanopai-retour/` le nom `<app>`, le nom du dossier du projet, les préfixes
   de paquets du code et les noms cités dans `kanopai-temoins.md`. Aucun ne doit y figurer.
6. **ARRÊT.** Dis au consultant ce que l'essai a ajouté ou modifié dans son projet (`.claude/skills`, la section
   KanopAI de `CLAUDE.md` et `AGENTS.md`, `.mcp.json`, les fichiers de l'essai), ce qui reste chez lui
   (`MISSION-PLAN.md`, `kanopai-temoins.md`, `deliverables/` sauf application publique), et qu'il lui reste à relire
   `kanopai-retour/`, ajouter son avis en trois lignes, envoyer le dossier, puis `kanopai stop`.

## Les pièges connus de la v0.26

| Piège | Ce qui se passe | Parade |
|---|---|---|
| Une extension que l'index ignore (des scripts Groovy sur OFBiz) | aucun nœud, aucun trou, aucune ligne dans `view:unread_material` | compare l'index avec ton recensement par extension ; manque `M-`, et lecteur à écrire si le cas en a besoin |
| Un framework qui déclare ses routes dans ses propres fichiers | `web-ui` ne voit que les servlets ; écrans presque tous sans lien | étape 5 : petit lecteur, en regardant d'abord ce que l'ontologie sait représenter |
| Pas de scripts SQL de création des tables | `database` compte zéro (un seul trou pour le dossier) ; `data-access` garde les tables en trous ; chaque chaîne s'arrête avant les données (rupture `no_data`) | le cas 3 n'est pas atteignable sans un lecteur du schéma : dis-le dès le plan |
| Un service appelé par son nom, un moteur de transactions | `view:code_reach_up` et la chaîne s'arrêtent sans prévenir, les lignes ont l'air complètes | complète à la main, marque « pas tiré du hub », manque `M-` |
| Une suppression sur un objet tenu dans une variable | lue comme lecture, pas comme écriture ; `view:table_writers` sans écrivain | compare avec les témoins ; à noter s'il gêne |
| Règles déposées avec une preuve `code` | elles passent sans revue, au niveau « asserted » | règle 5 : hypothèses jusqu'à un atelier ou un accord ; vérificateur indépendant |
| Une soumission qui attend | « pending review », code 3, sans nommer la commande suivante. Attendent toujours : une vue, une proposition d'ontologie, une relecture qui casse des liens d'un autre graphe ; dans un essai, la première est le plus souvent une vue | règle 7 |
| Une méthode citée par une règle a disparu du code | la règle passe « to_confirm », son lien « orphaned » ; elle n'est pas dans `view:to_review`. Au passage suivant, le rédacteur de parcours la rattache à un trou déclaré et l'écrit dans son rapport (« removed from the code ») | le diff de la relecture et le rapport du rédacteur la nomment : cite dans le fichier de description la méthode qui porte la règle maintenant, ou retire la règle (skill `kanopai-rules`, section 12) |
| Des titres en anglais (application anglophone) | `process validate` avertit « looks English on a fr run (hint only) » | `CLIENT_LANGUAGE=en` devant la commande ; ce n'est jamais une erreur |
| Un script à toi (un lecteur en cours d'écriture, un test) | le `node` du poste peut manquer ou être d'une autre version | le Node du hub : `<hub>/runtime/node/bin/node`, `<hub>\runtime\node\node.exe` sous Windows |
| `app add <partie> --in <plateforme> --own-repo` | la partie devient l'application courante pour toutes les commandes suivantes | préfixe par `APP=<app>` la chaîne, le rédacteur de parcours, `process render` |
| Paramètres des vues | `view:table_writers` prend `table: ORDERS` (pas `table:ORDERS`) ; `view:entry_point_chain` prend la clé complète du gabarit ; une forme fausse rend 0 ligne sans message | relis la description de la vue avant de conclure qu'il n'y a rien |
| `data-access` sur du Java | jusqu'à six variables (`PROFILE=java`, `HIBERNATE_CONFIGS`, `JPA_UNITS`, ...) | le README du lecteur, section des tests, les montre ensemble |
| Disque plein pendant `submit` | la base s'arrête en erreur, sans dire pourquoi | vérifier la place à l'étape 0 ; sinon libérer de la place, puis `kanopai start` |
| Redémarrage après un arrêt brutal | `start` abandonne au bout de 3 minutes (« neo4j not ready ») alors que la base se répare | attendre quelques minutes et relancer `kanopai start` |
| `kanopai index --adopt` | refusé si le dépôt a des fichiers qui ne sont pas en UTF-8 | ne pas utiliser `--adopt` pendant l'essai |
| Appels rattachés à la mauvaise classe | dans un dépôt Java à plusieurs modules, une partie des appels vise une classe du même nom dans un autre module | le vérifier au contrôle de l'étape 5 ; c'est un manque connu |
| Une variable de lecteur ajoutée après coup | le graphe déjà chargé ne change pas | relancer le lecteur, puis mesurer |

## Le modèle de la fiche : `kanopai-retour/RETOUR-ESSAI.md`

Copie ce bloc tel quel à l'étape 0. Ne retire aucune ligne : une case vide se remplit par « non fait » et la raison.

```markdown
# Retour d'essai KanopAI v0.26

- **Étape en cours** : 0
- **Date de l'essai** :
- **Poste** : système, mémoire, place libre
- **Cas d'usage choisi** : 1 (règles et impact), 3 (chaîne) ou 4 (document)

## Le projet (sans nom)

- **Technologies et versions** :
- **Nature** : application web, API, traitements, client lourd…
- **Taille** : fichiers, dont fichiers de code ; principales extensions ; dépôts
- **Dossiers écartés du graphe** : leur nature, pas leur nom

## Le déroulé

| Étape | Temps de l'agent | Temps du consultant | Résultat | Blocage (M-…) |
|---|---|---|---|---|
| 0. Le poste et le branchement | | | | |
| 1. Le cadrage | | | | |
| 2. Le chargement | | | | |
| 3. Les témoins | | | | |
| 4. La couverture | | | | |
| 5. L'adaptation | | | | |
| 6. Le livrable | | | | |
| 7. Le bilan | | | | |

## Le cadrage

- **Le cas était-il promis sans réserve dans le plan ?** oui, ou avec quelle réserve
- **Lecteurs à adapter ou à écrire selon le plan** :

## Le premier chargement

- **Index** : durée, fichiers indexés par extension, nœuds, références non résolues
- **Extensions du projet absentes de l'index** :
- **Soumission** : durée, nœuds, liens, trous par raison
- **Ce que le hub n'a pas lu** : les cinq premières lignes de la vue, par extension ou format et par volume

## Les lecteurs

| Lecteur | Lancé | Pourquoi, ou pourquoi pas | Comptes du dry run | Trous par raison |
|---|---|---|---|---|
| database | | | | |
| web-ui | | | | |
| data-access | | | | |
| transaction-engine | | | | |
| chaîne (elevation chain) | | | | |

## Les témoins

| Témoin (forme neutre) | Indépendant | Niveau avant adaptation (0 à 4) | Niveau après | Liens faux | Ce qui manque encore |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |

## La couverture

- **Maillon le plus faible, avant puis après** :
- **Prochaine action proposée** :

## Les adaptations

| Entrée | Échelon (1 à 6) | Temps | Mesure avant, puis après | Liens contrôlés, dont faux | Contrôle indépendant | Gardée |
|---|---|---|---|---|---|---|
| J-001 | | | | | | |

## Les accords

| Soumission ou proposition | Ce qu'elle changeait | Accord ou refus | `decided_by` vérifié |
|---|---|---|---|
| | | | |

## Le livrable

- **Obtenu** : oui, en partie ou non
- **Affirmations tirées du hub, et « pas tirées du hub »** : nombres
- **Vérifié par un second agent** : oui ou non
- **Jetons et temps du périmètre** :

## Le verdict

- **Les skills et la méthode ont-ils suffi ?** oui, en partie ou non ; et où l'agent a hésité, s'est trompé ou a dû inventer
- **Les trois manques les plus gênants** : M-…, M-…, M-…
- **Ce qui est à remonter dans le hub commun** : le nombre de lignes du bilan, et les pièces jointes
- **Temps total** : agent, consultant
- **Avis du consultant, en trois lignes** (écrit par lui) :
- **Relu et anonymisé par le consultant** : non
```
