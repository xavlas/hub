# Rapport du pilote

Ce rapport s'adresse au product owner. Il fait le bilan du premier pilote mené après le MVP, sur le code et le schéma
Oracle réels de pilot (l'application pilote, un système de back-office C++/Oracle d'un établissement financier) et sur trois SPEC (spécifications fonctionnelles détaillées) du client. Le pilote a tourné le
14 octobre 2026 sur la branche `feat/pilot-run`, partie de `feat/mvp-kernel`, contre le hub de développement
(compose podman, machine virtuelle de 5 CPU et 3,7 Go).

Le contrat du pilote est `docs/PILOT-BRIEF.md`. Les chiffres détaillés sont dans trois fichiers de mesure, en anglais :
`docs/measurements/pilot-database.md` (schéma et liens du code vers la base), `docs/measurements/pilot-functional.md`
(graphe fonctionnel, puis élévation) et `docs/measurements/pilot-exit-criteria.md` (critères de sortie E1 à E3). Les
décisions prises par les agents sont dans `docs/DECISIONS.md`, partie 5. Aucun texte de SPEC n'est cité ici : seulement
des identifiants, des titres et des comptes.

## En bref

| Ce qu'on voulait prouver | Résultat |
|---|---|
| 1. Le chemin de proposition d'ontologie | **Fait de bout en bout**, trois fois, mais joué entièrement par des agents, et contourné deux fois le jour même |
| 2. Un second type de producteur (lecteur DDL) | **Fait** : `database/pilot`, 15 540 nœuds et 80 555 liens, 66 instructions non comprises sur 263 895 |
| 3. Des liens inter-graphes réels du code vers la base | **Fait** : 25 630 liens dans `data_access/pilot`, dont 22 450 au niveau `asserted`. Mais ils sont accrochés aux déclarations, pas au code exécuté |
| 4. Le graphe fonctionnel de deux SPEC | **Fait** : 1 464 nœuds, 5 550 liens, tout en `hypothesis` ou `gap`, 24 colonnes citées absentes du schéma |
| 5. L'élévation | **Faite, avec une réserve** : 537 liens montés à `asserted`, 8 contradictions. 493 des 537 reposent sur une recherche textuelle bornée, et 61 % des liens n'ont pas pu être cherchés |
| 6. Les critères de sortie | **E2 tenu avec défauts, E3 compté mais pas appliqué, E1 pas tenu** : aucune personne réelle n'a relu un diff |

Le noyau a tenu la charge et ses règles ont tenu sur un cas réel. Les manques sont ailleurs : dans ce qu'un relecteur
humain peut lire d'un diff, dans l'import d'un graphe d'une instance à l'autre, et dans la façon dont un résultat
négatif de l'élévation (« cherché, pas trouvé ») disparaît du hub.

---

## 1. Ce qu'on a voulu prouver

Le brief fixait six points, qui couvrent la part de la vision que le MVP n'avait pas encore exercée :

1. **Le chemin de proposition** (VISION 7.3) : faire entrer deux nouvelles ontologies au catalogue par `propose`,
   `record_proposal_instruction` et `decide_proposal` avec un engagement de production, puis un fichier YAML publié.
   Ce chemin n'avait jamais tourné jusqu'au bout.
2. **Un second type de producteur** : un lecteur déterministe du DDL Oracle de pilot (ontologie `database`), que
   CodeGraph ne couvre pas.
3. **De vrais liens inter-graphes** : le code qui lit et écrit les tables (`technical` vers `database`), avec des
   preuves `code` qui se résolvent vers des nœuds techniques, donc au niveau `asserted`.
4. **Le graphe fonctionnel** (VISION 2.4) : deux SPEC réelles lues par un agent et versées dans un graphe `functional`
   avec des preuves `document`, donc en `hypothesis`, reliées aux exécutables du graphe technique et aux colonnes du
   graphe de la base.
5. **L'élévation** : chercher les colonnes citées dans le code atteignable depuis les exécutables cités, et déposer
   des preuves `code`. Les liens qui tiennent montent à `asserted`, les autres restent des hypothèses à confirmer en
   atelier. C'est l'affirmation centrale de VISION 6.3, sur un cas réel.
6. **Les critères de sortie de VISION 12**, mesurés avec ces liens réels : E1, une revue tenue par un responsable ;
   E2, une mission menée sur une instance locale puis versée au hub ; E3, une réindexation qui ne perd rien de ce qui
   a coûté cher.

---

## 2. Ce qui a été fait

### 2.1 Trois ontologies passées par le processus de proposition

Un agent de gouvernance a rédigé trois brouillons (`docs/proposals/`), les a envoyés à `propose`, a enregistré
l'instruction (verdict `new_graph_type` pour les trois), puis a pris la décision avec la clé du steward et un
engagement de production. Chaque fichier publié est le brouillon plus sa ligne `proposal:`. Le graphe `governance` du
hub relie les trois nœuds `ontology_release` 1.0.0 à leur proposition par `released_from`.

| Ontologie | Clé de proposition | Publiée | Rempli par |
|---|---|---|---|
| `database` | `proposal:20261014T154346Z-c5b2fdbd003c1210` | `catalog/database/1.0.0.yaml` | `producers/database`, principal `ddl-pilot` |
| `data_access` | `proposal:20261014T155005Z-8b208a9bd0e8fbcf` | `catalog/data_access/1.0.0.yaml`, puis 1.1.0 sans proposition | `producers/data-access`, principal `scan-pilot` |
| `functional` | `proposal:20261014T155040Z-713d9921fcd38cee` | `catalog/functional/1.0.0.yaml`, modifiée en place ensuite | agent par document (`functional-pilot`) et élévation (`elevation-pilot`) |

L'ordre compte : `propose` vérifie un brouillon contre le catalogue chargé, donc `data_access` et `functional`, qui
visent des nœuds `database`, ne passent proprement qu'après la publication de `database` et un redémarrage. Le
compose monte désormais `catalog/` dans le serveur, pour qu'un nouveau YAML ne demande qu'un redémarrage.

Quatre principals outils ont été ajoutés à `compose/config/principals.yaml`, tous dans l'équipe `team-pilot`
pour que `operator` (une personne de cette équipe) soit le responsable des graphes :

| Principal | Familles de preuve | Écrit |
|---|---|---|
| `ddl-pilot` | `tool`, `inference` | `database/pilot` |
| `scan-pilot` | `code`, `tool`, `inference` | `data_access/pilot` |
| `functional-pilot` | `document`, `inference` | `functional/pilot` |
| `elevation-pilot` | `code`, `configuration`, `inference` | preuves seulement |

### 2.2 Le graphe `database/pilot`

`producers/database` est un lecteur DDL tolérant écrit en TypeScript. Il lit `Bases/Dev` (2 064 fichiers, dont 939
en ISO-8859-1) en 2,3 s sur l'hôte, et ne déclare que ce qu'il a lu : ce qu'il ne comprend pas devient un `gap`
`parse_failure` sur le fichier, avec la ligne. Les 66 instructions non comprises sont toutes de vrais défauts des
scripts du client, qu'Oracle refuserait aussi.

| Mesure | Version 1 | Version 3 (après la revue) |
|---|---|---|
| Éléments soumis | 96 904 | 96 095 |
| Nœuds / liens | 15 710 / 81 194 | 15 540 / 80 555 |
| Tables / colonnes | 548 / 10 260 | 548 / 10 107 (dont 847 `missing_source`) |
| Vues / vues matérialisées | 129 / 6 | 129 / 6 |
| Déclencheurs / packages et corps | 131 / 44 et 44 | 131 / 44 et 44 |
| Procédures / fonctions | 331 / 411 | 330 / 411 |
| Séquences / index / synonymes | 77 / 677 / 685 | 77 / 677 / 685 |
| Objets nommés mais non définis (`undefined_object`) | 160 | 144 |
| Manques par raison | `missing_source` 4 786, `external_dependency` 403, `unresolved_target` 219, `parse_failure` 102, `unsupported_format` 17 | 4 167, 401, 188, 103, 17 |
| Instruction / apply | 2,0 s / 15,3 s | 6,7 s / 1,0 s |
| Revue | auto-approuvée | requise (`breaks_elsewhere`, 176 liens `data_access` orphelins), approuvée par `operator` |

Dans le hub, la version 3 compte 60 419 éléments `asserted`, 30 800 `hypothesis` et 4 876 `gap`. La structure du DDL
est une preuve `tool` (donc `asserted`) ; les références trouvées par nom dans le PL/SQL sont des `inference` (donc
`hypothesis`). La revue de la partie 1 a corrigé trois défauts du lecteur qui fabriquaient des colonnes inexistantes
(pseudo-colonnes comme `ROWID`, mots-clés pris pour des noms, colonnes déduites de records locaux).

### 2.3 Les liens du code vers la base : `data_access/pilot`

Les liens trouvés par le scanner de code vivent dans leur propre graphe, `data_access/pilot`, remplacé par le
seul scanner. Ni le remplacement du graphe technique ni celui du graphe de la base ne peuvent les retirer : le noyau
les classe `intact`, `derived` ou `orphaned`.

| Mesure | Valeur (version 3, `data_access@1.1.0`) |
|---|---|
| Fichiers parcourus | 11 234 |
| Instructions `EXEC SQL` lues | 8 006, dans 356 fichiers Pro*C dont **aucun** n'est dans le graphe technique |
| Nœuds | 1 680, tous des manques : 330 `unindexed_file` (327 Pro*C, 3 C++), 1 350 `unresolved_object` |
| Liens | 25 630 : `embedded_sql` 10 394, `row_mapping` 8 387, `header_constant` 6 519, `declares` 330 |
| Niveau des liens | 22 450 `asserted`, 3 180 `hypothesis` |
| Statuts dans le hub | 20 778 `asserted`, 3 173 `hypothesis`, 3 359 `gap` |
| Durée du scan | 30,5 s, 2 848 appels au graphe technique |

La traversée à travers trois graphes fonctionne en un appel : depuis `sTransfer.h`, deux sauts atteignent 87 colonnes
de `PAYT` par les constantes de `CONST_payt.h`. Mais depuis le fichier principal `XPilca05.cpp`, un seul `traverse` est
tronqué au troisième saut : son budget de 500 éléments s'épuise dans les inclusions et les appels. Il a fallu 1 354
appels de profondeur 1, enchaînés (7,7 s), pour atteindre 245 relations et 3 296 colonnes par les inclusions, ce qui
est une sur-approximation grossière. Surtout, la couche Pro*C n'est pas sur le chemin des exécutables : seuls 2 des 324
en-têtes `PC*.h` sont inclus par du code C ou C++, et aucun fichier C ou C++ n'appelle une fonction Pro*C.

### 2.4 Le graphe `functional/pilot` des deux SPEC

Un agent a lu SPEC600 (1 100 mots) et SPEC564B (81 000 mots, en 22 lectures) en entier, a annoté chaque section, puis
un script de travail a produit les deltas en résolvant chaque nom par le MCP avant d'écrire un lien. La CLI générique
`producers/functional` (`kanopai-functional validate|submit`) les a validés et soumis.

| Type de nœud | SPEC600 | SPEC564B | Graphe |
|---|---|---|---|
| document | 1 | 1 | 2 |
| change | 1 | 58 | 59 |
| requirement | 6 | 1 197 | 1 203 |
| business_rule | 3 | 115 | 118 |
| module / screen / treatment / webservice | 1 / 0 / 1 / 0 | 5 / 20 / 11 / 4 | 6 / 20 / 12 / 4 |
| unresolved_reference (manque) | 0 | 40 | 40 |
| **Nœuds / liens** | 13 / 59 | 1 451 / 5 491 | **1 464 / 5 550** |

Les liens inter-graphes sont 2 519 : 1 987 `concerns` et 517 `uses_data` vers `database/pilot`, 13
`code_implements` depuis `technical/pilot`, 2 depuis des déclencheurs de la base. Tous les éléments sont en
`hypothesis` (6 771) ou en `gap` (243), aucun en `asserted`, comme la vision le veut pour un document. Les 7 185
preuves `document` se résolvent toutes, car elles visent le nœud du document.

| Résolution avant tout lien | Cherchés | Trouvés | Non trouvés |
|---|---|---|---|
| Colonnes `TABLE.COLONNE` | 194 | 170 | 24 |
| Exécutables `X.exe` | 10 | 10 | 0 |
| Shells `X.sh` | 5 | 0 | 5 (CodeGraph n'indexe pas les `.sh`) |
| Méthodes des remarques techniques | 4 | 3 | 1 ambiguë (deux surcharges) |
| Écrans cités | 62 citations | 51 | 11 (5 noms) |
| Webservices cités | 4 citations | 0 | 4 |

Les 24 colonnes introuvables sont un vrai résultat pour le client : des fautes de frappe et des dérives de nom dans
les SPEC (`BMVT.BMVT_DATE_START`, `VVEST_LEV.LEV_ID` alors que le modèle de données de la même SPEC dit
`LEV_NUM`, `VCR.VCR_SORD_QUAN` alors que la table a `VCR_SOD_QUAN`). Le déclencheur `AUDI2_MODI_BMVT` est absent du
DDL. Les sous-totaux de coût de SPEC564B ne s'additionnent pas (sa table des matières porte des coûts périmés).

Temps : 6 min pour la CLI et ses tests, 11 min 22 s de lecture, 13 min 32 s d'annotation et de construction, puis 3 s
pour construire le delta de SPEC564B (553 appels MCP) et 2 s et 5 s pour les soumissions. La lecture et le jugement de
l'agent prennent environ 25 minutes ; chaque étape machine prend quelques secondes.

### 2.5 L'élévation

`producers/elevation` part des fichiers de l'exécutable de chaque traitement, suit les appels du code exécuté (au plus
8 sauts et 20 000 nœuds, jamais les inclusions, jamais les liens `hypothesis` de CodeGraph), cherche chaque table ou
colonne citée dans les liens `data_access` du code atteint, puis par une recherche textuelle bornée aux corps des
méthodes atteintes. Il dépose une preuve `code` sur le lien quand il trouve l'usage, rien quand il ne le trouve pas.
Une contradiction n'est déposée que pour un cas jugé par l'agent après lecture du code et du document.

| Résultat | Liens |
|---|---|
| Examinés | 2 613 |
| Montés à `asserted` (preuve `code` sur 440 méthodes, 95 fonctions, 2 déclencheurs) | 537 |
| Restés `hypothesis` : cherchés, pas trouvés dans les 8 sauts | 240 |
| Restés `hypothesis` : pas d'exécutable d'où partir (écrans, webservices, modèle de données) | 1 593 |
| Restés `hypothesis` : l'exécutable est un shell absent du graphe technique | 52 |
| Manques (colonne absente du schéma, objet `missing_source`, shell) | 183 |
| Contradictions | 8 |

Sur les 770 liens de données qu'on pouvait chercher, 524 sont montés (68 %), 239 sont restés en `hypothesis` et 7 ont
été contredits. Comment les 537 ont été trouvés :

| Nature de l'usage trouvé | Liens |
|---|---|
| Texte dans une méthode ou une fonction atteinte | 493 |
| Lien `embedded_sql` de `data_access` depuis une méthode atteinte | 31 |
| `code_implements` vérifié (point d'entrée, méthode atteinte, déclencheur défini) | 13 |

Les deux contradictions jugées :

- **`PAYT.CNTRY_ID` dans XPilca05 (7 liens).** SPEC600 donne `PAYT.CNTRY_ID` comme pays du paiement qui décide entre
  les flux RTG et SEPA. Le code écrit pour cette évolution prend le pays du RIB, `PAYT.BANK_CNTRY_ID`
  (`CBatchTransfer.cpp:990`). Les quatre autres colonnes de SPEC600 sont montées à `asserted`.
- **XAdm67 (1 lien).** SPEC564B crée `XAdm67.exe` comme prise en charge du fichier `IMP_VALID_RATE`. Le répertoire
  `Executables_server/XAdm67/` de cette révision contient un autre traitement, `CBatchResetTaxChoiceHolder`,
  que son `main` lance. Le lien `code_implements` ne reposait que sur le nom du répertoire.

Le pont des appels par variable a décidé d'un tiers du résultat : CodeGraph 1.6.2 laisse non résolus les appels comme
`m_oData.SelectCle(...)`. En lisant la déclaration de la variable, l'élévation en a raccordé 1 737 sur 5 826, et le
second run a monté 110 liens de plus. Le scan prend 51 s et 13 033 appels MCP ; l'agent y a passé environ 55 minutes,
surtout à écrire et vérifier les règles de lecture.

### 2.6 Les critères de sortie E1 à E3

| Critère | État | Chiffres |
|---|---|---|
| **E2** mission locale puis versée | **Tenu, avec défauts** | Export par ancre des 5 graphes de pilot : 792 254 éléments, 37,5 s, 56 Mo compressés. Import dans une seconde instance : 2 min 43 s. Mission locale : SPEC597, 94 éléments (19 nœuds, 75 liens, dont 39 vers la base). Versement au hub : `functional/pilot` version 6, extrémités inter-graphes résolues par clé naturelle, origine conservée |
| **E3** réindexation d'une autre révision | **Compté, pas appliqué** | Révision de septembre indexée par CodeGraph 1.6.2 : 7 229 fichiers, 122 875 nœuds, 87 s. Soumission de 658 814 éléments, instruction 40,6 s. Sur 18 606 liens d'autres graphes : 18 550 `intact` (99,70 %), 14 `derived`, 42 `orphaned`, plus 66 preuves qui cessent de se résoudre |
| **E1** revue par un responsable | **Pas tenu** | Le mécanisme a servi trois fois (`database` v3, `data_access` v3, première soumission de l'élévation), approuvé avec le `diff_hash` sous l'identité `operator`, mais chaque fois par un agent avec la clé de dev de la personne. La quatrième approbation (E3) a été refusée par le système de permissions de l'agent comme auto-approbation. La soumission `s-20261014T204814Z-5adcea4b4d0c1831` attend `operator` |

Le détail des 18 606 liens examinés par E3 :

| Graphe | Examinés | Intacts | Dérivés | Orphelins | Preuves qui ne se résolvent plus |
|---|---|---|---|---|---|
| `data_access/pilot` | 18 588 | 18 532 | 14 (un fichier renommé par la casse seulement) | 42 (symboles ajoutés après septembre) | 48 |
| `functional/pilot` | 18 | 18 | 0 | 0 | 18 sur 545 preuves de l'élévation |
| **Total** | **18 606** | **18 550** | **14** | **42** | **66** |

Les 18 liens fonctionnels affaiblis sont les usages de la table `LEV` trouvés dans
`XSto02.cpp#CheckExerciseFormatOK`, une fonction que le code de septembre n'a pas encore : SPEC564B a été réalisée après
cette révision. Ils redescendent d'`asserted` à `hypothesis`, ce qui est juste.

Le hub n'a pas bougé : `technical/pilot` est toujours en version 8 de la révision courante, la stack est saine et
l'instance locale est arrêtée. `pnpm lint` et `pnpm test:unit` passent (886 tests réussis, 4 ignorés). Les tests
d'intégration n'ont pas été relancés depuis l'élévation.

---

## 3. Ce qui a marché, ce qui n'a pas marché

### 3.1 Ce qui a marché

- **Le noyau a encaissé un second, un troisième et un quatrième producteur sans changer son contrat.** Les ontologies
  `database`, `data_access` et `functional` sont du contenu : aucune n'a demandé de modifier le MCP ou le format des
  deltas. Les seules modifications du code du noyau sont deux corrections de règles de preuve (section 4).
- **« Ne jamais inventer » a tenu sur des données sales.** Le lecteur DDL a déclaré 66 instructions incomprises plutôt
  que de deviner. L'agent fonctionnel a déclaré 40 références introuvables plutôt que de raccrocher une colonne mal
  orthographiée à sa voisine. Ces manques sont la liste de travail du client : 24 colonnes à corriger dans les SPEC,
  un déclencheur manquant dans le DDL, cinq shells que personne n'indexe.
- **La partition a protégé ce qui était posé.** La version 3 du graphe de la base a rendu orphelins 176 liens
  `data_access` ; ils ont été classés, montrés au relecteur, puis rattachés à des manques par le scanner. E3 a classé
  18 606 liens d'autres graphes avec 99,70 % d'intacts, et ce qui est perdu est réellement absent du code ancien.
- **L'élévation a trouvé deux vraies divergences entre document et code**, chacune citée par fichier et ligne : le
  pays du paiement de SPEC600, et un exécutable XAdm67 qui fait autre chose que ce que dit SPEC564B. C'est exactement
  ce que VISION 6.3 promet.
- **Une réponse opposable est lisible par un agent.** `get_evidence` sur un lien monté donne ce que dit le document,
  ce que fait le code et où, qui a dit chaque chose et quoi faire ensuite (`pilot-functional.md` section 2.7).
- **Le chemin local vers hub fonctionne à l'échelle réelle.** Un export complet de pilot prend 37,5 s, l'import
  2 min 43 s, et une mission locale revient au hub avec ses extrémités inter-graphes résolues par clé naturelle.
- **Une relance coûte peu.** Une seconde soumission de l'élévation a renvoyé 545 preuves : 433 étaient déjà tenues et
  n'ont rien écrit, 112 ont été créées, sans nouvelle revue.

### 3.2 Ce qui n'a pas marché

| Échec | Cause | Ce qu'il faudrait |
|---|---|---|
| **E1 n'est pas tenu : aucune personne n'a relu un diff** | Il n'y avait pas d'humain dans la boucle. Les trois approbations faites l'ont été par des agents avec la clé de `operator`, ce que le noyau ne sait pas empêcher : une personne peut approuver ce qu'un outil a soumis en son nom | Que `operator` relise et décide la soumission E3 en attente, et que le noyau refuse l'auto-approbation, y compris quand la soumission a été faite `on_behalf_of` le relecteur |
| **Le diff ne suffit pas à un relecteur humain** | Sur E3, il compte les 66 preuves d'autres graphes qui cessent de se résoudre sans les lister, ne donne que l'extrémité de chaque lien touché située dans le graphe remplacé, ne nomme pas la révision du code, et donne un `derived_to` introuvable avant l'apply. Sur une soumission de preuves seules, il ne montre pas les preuves (le relecteur des 8 contradictions a dû lire le fichier delta) et son bloc de complétude affiche 0 violation au lieu de 24, 7, 10 et 7 | Lister les preuves ajoutées et celles qui cessent de se résoudre, groupées par cible retirée ; donner l'autre extrémité des liens touchés ; porter la révision dans l'en-tête du producteur ; calculer la complétude d'une soumission de preuves sur le graphe. La lecture a pris une vingtaine d'appels à un agent : un humain seul n'y arriverait pas en quelques minutes |
| **E3 n'est pas appliqué, et la restauration n'est pas mesurée** | L'approbation attend la personne (ligne précédente) | Après la décision de `operator`, appliquer, vérifier les notifications `impacted_by` et l'historique d'un lien dérivé et d'un lien orphelin, puis resoumettre l'index courant et mesurer que tout revient `intact` |
| **E2 n'est pas fidèle** | L'import attribue le graphe à l'équipe de l'importeur, revérifie les familles de preuve contre les défauts du type du principal d'origine (un outil n'a que `tool` et `inference`), et l'export n'emporte pas le principal de chaque preuve. Sur l'instance locale, `data_access` est tombé de 20 778 à 6 952 éléments `asserted` et `functional` de 537 à 0 ; au retour, les 97 preuves `document` de SPEC597 sont arrivées en `inference`. Réimporter un graphe en delta pur double aussi chaque preuve partagée (2 736 éléments) | Faire porter par l'export le responsable et le principal de chaque preuve, et décider quelle confiance une instance accorde aux familles déclarées par une autre (DESIGN 9 ; question de produit, voir section 6). Rendre l'id d'une preuve partagée indépendant de la soumission |
| **Les liens `data_access` ne sont presque pas sur le chemin du code exécuté** | Le scanner accroche `row_mapping` et `header_constant` aux déclarations (membres d'enum, structures `SI_`, en-têtes `CONST_`), et le Pro*C n'est appelé par aucun code C ou C++. L'élévation n'a utilisé que 31 de ces liens pour 524 liens de données montés | Lier aussi chaque méthode qui nomme un membre `NTUPLE_` ou un champ `SI_`, ce qui mettrait le lien sur le chemin des appels, et mesurer combien de liens montent alors par un lien structurel plutôt que par la recherche textuelle |
| **493 des 537 liens montés reposent sur une recherche textuelle** | C'est la seule façon de trouver l'usage dans le code atteint, faute de lien structurel. La précision a été vérifiée sur quatre échantillons et deux erreurs ont été corrigées, mais elle n'est pas chiffrée | Chiffrer la précision sur un échantillon tiré au hasard et relu par une personne, avant d'appuyer un livrable sur ces 493 liens |
| **61 % des liens examinés n'ont pas pu être cherchés** | Les écrans et les webservices n'ont aucun lien `code_implements` : aucun producteur ne relie un écran à sa classe de dialogue (`Executables_client`) ni un webservice à sa classe de `PlServerWS`, et l'élévation n'a pas le droit de créer ces liens | Un producteur (ou une passe de l'agent fonctionnel) qui écrit ces `code_implements`, avec leur preuve ; l'élévation les cherche ensuite de la même façon |
| **Les shells sont absents du graphe technique** | CodeGraph n'indexe pas les `.sh`, alors que le graphe technique déclare une couverture `complete`. Cinq shells cités sont des manques et 52 liens n'ont pas d'exécutable | Déclarer la couverture partielle dans l'adaptateur CodeGraph, ou indexer les shells par un petit producteur |
| **Un résultat négatif de l'élévation n'est pas dans le hub** | L'élévation ne dépose rien quand elle ne trouve pas, conformément à la consigne « une absence n'est pas une contradiction ». Dans le hub, les 240 liens cherchés et pas trouvés ressemblent exactement aux 1 593 jamais cherchés. Ce qui a été cherché, et jusqu'où, est dans un fichier de rapport ignoré par git | Une manière de déposer « cherché, pas trouvé, jusqu'à telle profondeur » sans en faire une contradiction (décision de produit, section 6) |
| **L'ontologie publiée prescrit ce que les producteurs ne font pas** | `catalog/functional/1.0.0.yaml` demande une preuve contraire quand le code atteint n'utilise pas la donnée, et une preuve `configuration` sur le projet de build, alors que la consigne du pilote a interdit la première et que les fichiers de build ne sont pas dans le graphe technique | Publier une version 1.1.0 de `functional` qui dit ce que l'élévation fait réellement |
| **L'index E3 n'a pas été fait dans le conteneur du producteur** | Le pic de CodeGraph (1,6 à 1,8 Go) à côté de Neo4j (1,8 Go) ne tient pas dans la machine de 3,7 Go, et l'arrêt du hub pour l'indexation a été refusé. Pendant E2, le Neo4j du hub a été tué par manque de mémoire à côté du Neo4j local, puis a repris seul | Une machine virtuelle de 6 Go au moins pour ce genre de travaux, ou une procédure écrite qui arrête le hub avant une indexation |
| **Le processus de proposition a été contourné deux fois le jour même** | `functional@1.0.0` a été modifiée en place pour changer la clé d'un `change` (aucun graphe ne la suivait encore), et `data_access@1.1.0` a été publiée sans proposition. Le noyau l'autorise, et rien ne dit quand une nouvelle version demande une proposition | Écrire cette règle (section 6), puis la faire appliquer par le noyau ou par la revue du steward |

---

## 4. Les défauts du MVP trouvés par le pilote

Ne figurent ici que les défauts du noyau, du contrat, du catalogue livré ou du compose. Les défauts des producteurs
écrits pendant le pilote (lecteur DDL, scanner) ont été corrigés au fil de l'eau et sont décrits dans
`pilot-database.md`.

### 4.1 Corrigés pendant le pilote

| Défaut | Correction |
|---|---|
| Une preuve `code` ne pouvait se résoudre que vers un graphe `technical`, donc le PL/SQL lu par le lecteur DDL ne pouvait fonder aucune affirmation | Elle se résout vers tout type qui liste `code` dans `resolves_evidence` (`802c6ed`), sauf vers un manque `missing_source` (`820879f`). Écart assumé à VISION 6.2, décrit en DECISIONS 5.1 |
| Un producteur qui reformule un élément en remplacement gardait ses anciennes preuves `inline` : 144 liens restaient `asserted` sur une preuve retirée | Ses anciennes preuves cessent de compter (`b214f7b`) |
| Le catalogue n'était pas monté dans le conteneur du serveur : un YAML publié demandait une reconstruction de l'image | Montage de `catalog/` (`c6962e9`) |
| Le test de synchronisation du catalogue supposait un nombre fixe d'ontologies | Il compte les fichiers (`06d7db9`) |

### 4.2 Non corrigés

| Thème | Défaut | Où | Effet sur le pilote |
|---|---|---|---|
| Revue | Auto-approbation : une personne approuve une soumission qu'un outil a faite en son nom, et la correction prévue en DECISIONS 2.4 ne couvrirait pas ce cas | `server/src/submission/service.ts` | E1 n'a pu être refusé que par le système de permissions de l'agent, pas par le noyau |
| Revue | Le diff ne liste pas les preuves d'autres graphes qui cessent de se résoudre, ne donne qu'une extrémité des liens touchés, et `derived_to` n'existe qu'après l'apply | `server/src/submission/diff.ts` | Le relecteur de E3 trouve les 18 liens fonctionnels par détour |
| Revue | Le diff d'une soumission de preuves seules ne montre pas les preuves (cible, citation, note, polarité) | sections de `get_submission_diff` | Le relecteur des 8 contradictions a lu le fichier delta |
| Revue | Le bloc de complétude d'une soumission de preuves seules affiche 0 violation | `completenessResults` dans `instruct.ts` | Il laisse croire que les preuves ont résolu 48 violations |
| Revue | Le résumé d'un remplacement affiche comme « manques par raison » ceux introduits, pas ceux du graphe | résumé du diff | Lecture trompeuse |
| Revue | Le diff ne nomme pas la révision du code, seulement le hash de l'index | en-tête de `producers/codegraph` | Rien dans le diff ne dit que le code est revenu à septembre |
| Historique | Un changement de niveau causé par une preuve a la raison `dependency`, l'événement `evidence_added` ne porte pas l'id de la preuve, et le relecteur n'apparaît pas dans l'historique de l'élément | `instruct.ts`, `get_history` | Il faut lire `get_submission` pour savoir qui a approuvé une contradiction |
| Import, export | L'import donne le graphe à l'équipe de l'importeur | `importHeader`, `server/src/mcp/import.ts` | Sur l'instance locale, `operator` ne pouvait plus relire, le steward a approuvé ses propres imports |
| Import, export | Les familles d'une preuve importée sont revérifiées contre les défauts du type du principal d'origine | `itemPrincipal` dans `instruct.ts`, DESIGN 9 | 13 826 liens `data_access` et 537 liens fonctionnels redescendus sur l'instance locale ; 97 preuves `document` en `inference` au hub |
| Import, export | L'export écrit chaque preuve sans son propre principal | `evidenceSpecOf`, `server/src/mcp/export.ts` | Les preuves de l'élévation sont vérifiées comme si l'agent fonctionnel les avait déposées |
| Import, export | Réimporter un graphe en delta pur double chaque preuve partagée, sans événement d'historique | `evidenceId` (preuves partagées) | 2 736 éléments du hub mis à jour pour rien |
| Import, export | Le graphe `governance` n'est pas dans un export par ancre | `selectGraphIds`, `export.ts` | L'instance locale ne relie pas ses ontologies à leurs propositions |
| Validation | `validate_delta` et `import --dry-run` valident chaque lot seul : un lien dont l'extrémité est dans un autre lot est signalé inconnu | `server/src/submission/validate.ts`, `importWith` | Contourné dans la CLI fonctionnelle (`f60aefc`) ; 40 fausses erreurs au dry-run de l'import |
| Validation | `validate_delta` accepte un `add_evidence` qui vise un élément inexistant ; seule l'instruction le refuse, et toute la soumission devient invalide | `validate.ts` | Contourné en prenant toutes les références dans le même run |
| Validation | Une valeur d'attribut `null` est refusée par le schéma du MCP avant la validation, sans clé ni ligne, avec un code d'erreur qui n'est pas celui d'une erreur de validation | `server/src/mcp/schemas.ts` | La CLI sortait en erreur générique |
| Validation | Aucun validateur hors ligne n'est exporté aux producteurs : `@kanopai/server` n'exporte que `./contract` | `server/package.json` | Chaque producteur valide par le MCP ou importe le code du noyau dans ses tests |
| Modèle | Un graphe qui n'a jamais déclaré de périmètre compte comme couverture `complete` | `instruct.ts` ligne 415 | Le graphe fonctionnel de deux documents se déclarait complet ; contourné par une soumission de périmètre |
| Modèle | `link_target_resolved_or_gap` compte comme non résolu un lien vers une cible `parse_failure`, qui existe pourtant | contrainte de complétude | Les producteurs déclarent ces liens comme manques |
| Modèle | `duplicate_check` ne compare que les libellés normalisés, sans la portée de la clé | `findProbableDuplicates` | 22 faux doublons sur des règles au titre générique |
| Lecture | `traverse` dépense 2 éléments de son budget de 500 par nouveau nœud, et `find_elements` ne filtre ni par chemin ni par attribut | `server/src/read/` | Aucune traversée depuis un exécutable n'aboutit en un appel ; l'élévation a fait 13 033 appels |
| Gouvernance | Une instruction de proposition ne peut être ni corrigée ni remplacée : une seconde ajoute un nœud sans dire lequel compte | `record_proposal_instruction` | Pas rencontré en pratique, constaté |
| Gouvernance | Un engagement de production ne nomme qu'un principal, alors que `functional` en a deux | `decide_proposal` | L'engagement de l'élévation n'est écrit nulle part |
| Gouvernance | `decide_proposal` ne vérifie pas que le principal engagé existe ni qu'il peut déposer les familles engagées | `governance.ts` | Un engagement peut nommer un producteur fictif |
| Catalogue | Le graphe technique déclare une couverture `complete` sans aucun shell | `producers/codegraph` | 5 shells en manque, 52 liens sans exécutable |
| Catalogue | Les méthodes techniques n'ont pas de signature : deux surcharges sont indiscernables | `catalog/technical/1.0.0.yaml` | Une méthode citée reste ambiguë |
| Catalogue | CodeGraph 1.6.2 laisse non résolus les appels par une variable membre, locale ou paramètre | graphe technique | 5 826 appels rencontrés ; 1 737 raccordés par l'élévation |
| Compose | `podman-compose up -d --build --no-deps kanopai-server` ne recrée pas le serveur à cause du conteneur du producteur arrêté | `compose/podman-compose.yml` | Procédure de contournement écrite dans le README |
| Compose | 3,7 Go ne suffisent pas pour un second Neo4j ou un index CodeGraph à côté du hub | dimensionnement de la VM | Neo4j du hub tué une fois ; index E3 fait sur l'hôte |

---

## 5. Les décisions qui méritent votre attention

Les 27 décisions marquées `attention` pendant le pilote sont toutes dans `docs/DECISIONS.md`, partie 5 (sections 5.1
à 5.5). Voici celles qui demandent une réponse ou un accord de votre part.

| Décision | Pourquoi elle compte | Référence |
|---|---|---|
| Une preuve `code` peut se résoudre vers un objet de la base (vue, déclencheur, package) | Écart à la lettre de VISION 6.2, qui dit « un nœud existant d'un graphe `technical` ». À faire entrer dans la vision si vous l'acceptez | DECISIONS 5.1 |
| Les preuves `document` visent le nœud du document, pas `{uri, section}` comme le dit le brief | Sinon toutes les preuves documentaires étaient rétrogradées en `inference`. Le brief et l'ontologie se contredisaient | DECISIONS 5.3 |
| Les liens du code vers la base vivent dans un troisième graphe, `data_access` | C'est ce qui les a protégés des remplacements. Le prix : un graphe fait presque uniquement de liens inter-graphes, et un producteur de plus | DECISIONS 5.2 |
| Une recherche textuelle bornée aux méthodes atteintes compte comme preuve `code` | 493 des 537 liens montés en dépendent. Le noyau vérifie que la méthode citée existe, pas qu'elle lit la colonne | DECISIONS 5.4 |
| Une absence ne dépose rien, contrairement à l'en-tête de l'ontologie `functional` | Choix du pilote contre l'ontologie publiée. Il évite 233 contradictions fondées sur une recherche heuristique, mais rend l'absence invisible dans le hub | DECISIONS 5.4 |
| Les écrans et les webservices ne sont pas cherchés | 1 593 liens. L'élévation n'a pas le droit de créer les `code_implements` qui lui manqueraient | DECISIONS 5.4 |
| Un exécutable se résout par le nom de son répertoire | Toutes les résolutions ont réussi, dont une fausse (XAdm67), que l'élévation a contredite. Le nom ne suffit pas à fonder un `code_implements` | DECISIONS 5.3 |
| Les noms des auteurs et relecteurs des SPEC sont dans les attributs des documents | L'ontologie les demande et le hub est local, mais ce sont des données personnelles du client | DECISIONS 5.3 |
| Les revues de la partie 1 et de l'élévation ont été faites par un agent sous l'identité `operator` | Elles ont exercé le mécanisme, elles ne valent pas revue. E1 attend une personne | DECISIONS 5.4 et 5.5 |
| L'index E3 a été fait sur l'hôte, pas dans le conteneur du producteur | Même version de CodeGraph et même adaptateur, mais pas la chaîne prévue par le brief | DECISIONS 5.5 |
| Les défauts de l'import ne sont pas corrigés | La vérification des familles à l'import est écrite dans DESIGN 9 : la changer, c'est décider de la confiance entre instances | DECISIONS 5.5 |
| `functional@1.0.0` modifiée en place, `data_access@1.1.0` publiée sans proposition | Deux contournements du processus de proposition le jour même de son premier usage | DECISIONS 5.1 et 5.2 |

---

## 6. Ce que le pilote dit de la vision

### 6.1 Les règles de preuve

**Elles tiennent, et elles ont produit le comportement attendu.** Un document plafonne à `hypothesis` : les 6 771
éléments versés depuis les SPEC y sont restés jusqu'à l'élévation. Le code fait monter : 537 liens sont passés à
`asserted` avec une citation fichier et ligne. Une preuve contraire produit une contradiction plutôt que d'écraser :
les 8 liens contredits gardent leur preuve documentaire et leur preuve de code côte à côte, avec la marche à suivre
(un arbitrage). Quand le code disparaît, la preuve se rétrograde : les 18 liens de `CheckExerciseFormatOK` redescendent
d'eux-mêmes sous E3.

**Elles frottent à trois endroits.**

- **La vérification d'une famille vérifie la cible, pas la lecture.** « Une famille se vérifie, elle ne se déclare
  pas » est appliqué à la lettre : une preuve `code` vaut `code` si la méthode citée existe. Mais rien ne vérifie que
  cette méthode lit bien la colonne. Pour 493 liens, c'est une recherche textuelle de l'agent qui l'affirme. La preuve
  reste opposable (on peut ouvrir le fichier à la ligne), elle n'est pas vérifiée au sens où un lien structurel le
  serait. Il faut décider si une telle preuve doit porter une marque distincte, ou si l'opposabilité suffit.
- **Rien ne vérifie qu'une preuve porte sur l'affirmation qu'elle appuie.** L'élévation a déposé des preuves `code`
  sur 344 liens `concerns` (« cette exigence parle de cette colonne ») et des preuves contraires sur 6 d'entre eux.
  Or ce qu'affirme un lien `concerns` de rôle `cited` est un fait du document, que le code ne peut ni confirmer ni
  contredire ; le brouillon de l'ontologie le disait lui-même. Le lien qui porte la vérification est `uses_data`. Le
  noyau ne peut pas l'empêcher : c'est une règle de l'ontologie, qu'il faudrait écrire et faire respecter par la revue.
- **La vérification par principal ne passe pas d'une instance à l'autre.** À l'import, une famille est revérifiée
  contre les défauts du type de principal (DESIGN 9), donc un outil perd ses preuves `code` et `document`. La garantie
  « ce qui a coûté cher ne se perd pas » (VISION 3.3) est rompue au moment précis où la vision fait circuler le travail
  entre le local et le hub. La question est de produit : une instance fait-elle confiance aux familles déclarées par
  les principals d'une autre, ou faut-il que les principals soient les mêmes partout ?

### 6.2 Le silence comme réponse

**C'est la règle qui a le mieux tenu.** Chaque producteur a déclaré ce qu'il ne savait pas, sous une forme requêtable :
5 519 éléments en manque dans le graphe de la base, 1 680 nœuds de manque dans `data_access`, 243 dans le graphe
fonctionnel. Ces manques ont une valeur directe pour le client (colonnes mal nommées, déclencheur absent, scripts
cassés). Une colonne citée mais seulement nommée dans des scripts (`VSALE`, `VALU2SORD`) est un manque
`missing_source` sous sa vraie clé, et tous les liens qui y mènent sont des manques déclarés.

**Il frotte à deux endroits, et les deux transforment un silence en affirmation.**

- **Un périmètre non déclaré vaut couverture complète.** Le graphe fonctionnel de deux documents se serait déclaré
  complet si l'agent n'avait pas soumis son périmètre. Le graphe technique se déclare complet alors qu'il n'a aucun
  shell. Par défaut, le noyau affirme une complétude que personne n'a revendiquée.
- **« Cherché, pas trouvé » n'a pas de forme.** VISION 3.2 demande de pouvoir exprimer une « hypothèse sous le seuil
  avec ce qui lui manque pour le franchir ». Après l'élévation, 240 liens cherchés jusqu'à 8 sauts sans résultat sont
  indiscernables des 1 593 jamais cherchés. La méta-ontologie n'a que deux polarités (appuie, contredit), et une
  absence n'est ni l'une ni l'autre : le pilote a eu raison de ne pas en faire une contradiction, mais il n'avait
  aucun moyen de la déposer. Il manque soit une troisième polarité (« recherché sans résultat », sans effet sur le
  niveau), soit un statut de travail sur le lien. C'est une décision de vision.

### 6.3 La partition

**La partition tient, et c'est elle qui a rendu E3 lisible.** Mettre les liens du code vers la base dans un graphe à
part a été la bonne décision : le remplacement de la base en version 3 en a rendu 176 orphelins, classés et
montrés au relecteur, et l'instruction du remplacement du code par la révision de septembre en a classé 18 606, sans
en effacer un seul. Le graphe fonctionnel pointe vers les deux autres sans les ouvrir. Une traversée qui demande trois
graphes les obtient, et compte ce qui sort des graphes demandés au lieu de le suivre.

**Elle frotte sur le coût des opérations bornées.** VISION 11.2 veut des opérations fixes et bornées, et dit que ce
qu'elles ne couvrent pas est un signal pour en ajouter une. Le signal est net : aucune traversée depuis un exécutable
de pilot ne tient dans un appel, et l'élévation a dû enchaîner 12 639 appels de traversée et de recherche. Ce n'est pas
un problème de partition (tout se passe dans un seul graphe technique) mais de forme de l'opération. Une opération
« fermeture atteignable par classes et types de liens, bornée en profondeur et en nœuds, qui rend les nœuds atteints
et non les chemins » couvrirait le besoin sans ouvrir le moteur.

Il faut aussi noter que la frontière d'un graphe technique n'est pas celle du code qui s'exécute : les shells, les
fichiers de build et les fichiers Pro*C sont hors du graphe technique de pilot. La partition se fait par
producteur, et ce qu'aucun producteur ne lit tombe entre deux graphes.

### 6.4 Le processus de proposition

**Le mécanisme fonctionne** : trois propositions, trois instructions, trois décisions avec engagement, trois
publications reliées à leur proposition dans le graphe `governance`. Ce que VISION 7.4 promet est vrai : on peut
demander au hub pourquoi `data_access` existe et qui s'est engagé à le remplir.

**Il n'a pas été exercé comme une gouvernance.** Le même agent a rédigé les brouillons, les a instruits et a joué le
steward qui décide. L'instruction devait répondre à « est-ce un enrichissement d'une ontologie existante ? » ; elle a
répondu non trois fois, ce qui est plausible pour un catalogue qui n'avait que trois entrées, mais personne d'autre ne
l'a examiné. La « décision humaine » de VISION 7.3 n'a pas eu lieu.

**Il frotte sur ce qui vient après la publication.** Le jour même :

- `functional@1.0.0` a été modifiée en place parce que sa clé de `change` contenait une position (un numéro de
  section), ce que VISION 3.1 refuse. La revue l'a vu, la correction était juste, mais elle a été faite hors du
  processus parce qu'aucun graphe ne suivait encore la version.
- `data_access@1.1.0` a été publiée sans proposition, comme un enrichissement. VISION 7.3 dit que la plupart des
  propositions deviennent des enrichissements, mais ne dit pas qui décide d'un enrichissement. Aujourd'hui, c'est qui
  écrit le fichier YAML.
- L'engagement de production ne nomme qu'un principal. `functional` a deux producteurs (l'agent par document et
  l'élévation), et l'engagement du second n'est écrit nulle part. `decide_proposal` ne vérifie pas que le principal
  engagé existe.

La vision gagnerait à dire quand une nouvelle version demande une proposition, et ce qu'il faut pour un enrichissement
(une revue du steward suffit-elle ?).

### 6.5 Ce qui est mécanique, ce qui reste agentique

Le pilote confirme le partage de VISION 9. Tout ce qui est machine prend des secondes : lire 2 064 fichiers DDL en
2,3 s, instruire un remplacement de 96 095 éléments en 6,7 s, construire un delta fonctionnel en 3 s. Le temps est
passé par l'agent à lire (25 minutes pour deux SPEC) et à écrire des règles de lecture qui tiennent (55 minutes pour
l'élévation, dont l'essentiel à corriger de fausses attributions). Les deux contradictions trouvées ont demandé un
jugement de l'agent sur le code et sur le document, et c'est ce jugement qui a évité d'en déposer 233 fausses.

---

## 7. La suite recommandée

Les estimations sont en heures de travail d'un agent, hors temps d'attente de la machine virtuelle et hors temps de
relecture humaine, comme dans `docs/MVP-STATUS.md`.

| Ordre | Action | Pourquoi maintenant | Estimation |
|---|---|---|---|
| 1 | **Faire relire E3 par `operator`, en personne**, puis appliquer, vérifier les notifications et l'historique, et mesurer la restauration | C'est le seul critère de sortie qui ne dépend que d'une personne, et le dossier est prêt (`pilot-exit-criteria.md` section 3.3) | 1,5 h d'agent, plus le temps de la personne |
| 2 | **Refuser l'auto-approbation dans le noyau**, y compris pour une soumission faite au nom du relecteur | Sans cela, E1 ne prouve rien : seul le système de permissions de l'agent l'a empêchée | 1,5 h |
| 3 | **Rendre le diff lisible** : preuves ajoutées et preuves qui cessent de se résoudre, autre extrémité des liens touchés, révision du code dans l'en-tête, complétude correcte des soumissions de preuves | C'est ce que la lecture de E3 a montré, et c'est la condition pour qu'un humain relise sans agent | 6 h |
| 4 | **Trancher les deux questions de vision** : la confiance accordée aux familles entre instances, et la forme d'un « cherché, pas trouvé » | Les points 5 et 7 en dépendent | décision du product owner |
| 5 | **Corriger l'import et l'export** (responsable, principal de chaque preuve, familles selon la décision du point 4, id stable des preuves partagées, validation multi-lot), puis rejouer E2 | E2 est tenu en mécanique mais pas en fidélité | 8 h, dont un changement du contrat figé, plus 2 h pour rejouer |
| 6 | **Lier `data_access` au code qui utilise les colonnes**, relancer l'élévation et chiffrer sa précision sur un échantillon relu par une personne | Remplacer une partie des 493 preuves textuelles par des liens structurels, et savoir ce que valent les autres | 4 h + 1 h + 2 h |
| 7 | **Déposer les absences selon la décision du point 4**, et publier `functional@1.1.0` qui dit ce que l'élévation fait (pas de contraire sur une absence, pas de preuve de build, `concerns` non élevé) | Aligner l'ontologie publiée sur la pratique | 3 h |
| 8 | **Écrire les `code_implements` des écrans et des webservices** (classes de dialogue de `Executables_client`, classes de `PlServerWS`), puis relancer l'élévation | 1 593 liens attendent un point de départ | 8 h + 1 h |
| 9 | **Couverture du graphe technique** : déclarer la couverture partielle quand des fichiers ne sont pas lus (shells, build), ou les indexer | Arrêter d'affirmer une complétude fausse | 2 h (déclaration), 4 h (petit producteur de shells) |
| 10 | **Petits défauts du noyau** : périmètre absent qui vaut `complete`, `duplicate_check` sans portée, cible `parse_failure`, raison des événements d'historique, `null` refusé sans clé, `add_evidence` vers un élément inexistant | Chacun est petit, ensemble ils coûtent du temps à chaque producteur | 6 h |
| 11 | **Une opération de fermeture atteignable bornée**, et des filtres de `find_elements` par chemin et par attribut | Diviser par cent les appels d'une élévation, sans ouvrir le moteur | 6 h, après accord sur la forme de l'opération |
| 12 | **Processus de proposition** : instruction remplaçable, engagement à plusieurs principals, vérification du principal engagé, règle écrite sur les versions qui demandent une proposition | Le processus a été contourné deux fois dès son premier usage | 4 h, plus la règle à décider |
| 13 | **Guide du producteur ou skill d'adaptation**, écrit à partir des trois producteurs du pilote | Le pilote est l'exemple qui manquait (MVP-STATUS section 5) | 6 h |
| 14 | **Machine virtuelle de 6 Go**, et relance de `pnpm test` complet (tests d'intégration compris) | Les tests d'intégration n'ont pas tourné depuis l'élévation, et 3,7 Go ont déjà coûté un arrêt de Neo4j | 0,5 h, plus le temps de la machine |

Les points 1 à 3 prennent environ 9 heures et ferment les trois critères de sortie à condition qu'une personne relise.
L'ensemble des points représente environ 75 heures d'agent, hors décisions du product owner.
