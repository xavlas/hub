# Décisions prises pendant la conception et la construction du MVP

Ce document est destiné au product owner. Il est écrit en français, alors que `DESIGN.md`, `READ-LAYER.md`, le code et les messages de commit sont en anglais. Il rassemble les décisions que les agents ont prises seuls, entre la conception technique et la fin de la construction du MVP, et qui méritent que vous les connaissiez : écarts avec `VISION.md`, conventions qui ne sont pas des garanties, risques acceptés, points laissés ouverts.

## D'où viennent les décisions

Les décisions ont été notées par les agents au fil du travail, avec leur justification et les alternatives écartées, dans quatre phases :

1. **Conception** (`docs/DESIGN.md`) : trois candidats de design (`simplicity`, `scale`, `contract`, conservés dans `docs/design-candidates/`) ont été comparés, puis fusionnés en un seul design, avec 49 décisions numérotées D01 à D49 et une mesure sur un vrai index CodeGraph de pilot. Les numéros D01 à D49 sont repris ici.
2. **Construction, partie 1** : un scaffold (outillage, contrat partagé, stubs), sept modules écrits en parallèle (M1 core, M2 ontology, M3 store, M4 submission, M5 read, M6 mcp et cli, M7 producteur CodeGraph et compose), la fusion des sept branches dans `feat/mvp-kernel` et un premier run de bout en bout sur pilot.
3. **Construction, partie 2** : correction des constats d'une revue de code (bugs, sécurité, performance, conformité à la vision), puis une vérification finale du même run de bout en bout.
4. **Constats de sévérité basse** de cette revue qui n'ont pas été corrigés : ils sont dans la partie « Ce qui a été différé ».

Quand une décision de conception a été confirmée, précisée ou modifiée par un module ou par une correction, elle n'apparaît qu'une fois, avec les références des deux ou trois endroits où elle a été prise. Quand une correction a changé une décision antérieure, c'est l'état final qui est décrit, et l'ancien état est cité.

## Comment lire les niveaux

Le document a sept parties.

- **Partie 1, « À regarder en priorité »** : les décisions que l'agent qui les a prises a marquées `attention`. Un agent marque `attention` une décision quand elle s'écarte de `VISION.md` ou du brief, quand elle est une convention et non une garantie, quand elle accepte un risque, ou quand elle pose une question à laquelle seul le product owner peut répondre. Chaque entrée donne la décision, pourquoi elle a été prise, ce qui a été rejeté, ce qu'elle change pour vous et où la retrouver dans `docs/DESIGN.md` ou `VISION.md`. Les entrées sont classées par thème.
- **Partie 2, « Ce qui a été différé »** : ce qui n'a pas été fait, avec la raison, et ce qui reste ouvert, y compris 18 constats de sévérité basse de la revue qui n'ont pas été corrigés.
- **Partie 3, « Autres décisions »** : les décisions sans attention particulière. Elles sont courtes ; elles servent à retrouver pourquoi quelque chose est fait d'une certaine façon.
- **Partie 4, « Chiffres du premier run sur pilot »** : les durées, volumes et consommations mesurés lors du run de bout en bout.
- **Partie 5, « Pilote »** : les décisions du premier pilote après le MVP (schéma Oracle, accès aux données, SPEC, élévation, critères de sortie), avec les mêmes rubriques que la partie 1.
- **Partie 6, « Décisions du product owner après le pilote »** : les six décisions du 2026-10-15.
- **Partie 7, « Sprint de durcissement »** : les six corrections H1 à H6, leurs changements de contrat, les décisions à regarder et ce qui reste différé.

Les références `DESIGN x.y` renvoient aux sections de `docs/DESIGN.md`, les références `VISION x.y` aux chapitres de `VISION.md`. Les termes du système (`asserted`, `replace_scope`, `diff_hash`...) restent en anglais. Les noms de modules M1 à M7 sont ceux de `docs/MODULES.json`.

L'état de référence est la branche `feat/mvp-kernel`. Les chiffres de tests cités viennent des runs des agents : 843 tests réussis et 1 ignoré pour `pnpm test` à la vérification finale.

---

# Partie 1. À regarder en priorité

Cette partie compte **80** entrées, réparties en huit thèmes. Elles regroupent les 109 décisions marquées `attention` par les agents (30 de la conception, 7 de la mesure, 2 du scaffold, 33 des modules, 10 de l'intégration, 3 du run de bout en bout, 24 des corrections de la partie 2) ; une décision prise puis confirmée ou corrigée à un autre stade n'est comptée qu'une fois :

1. [Modèle et stockage](#11-modèle-et-stockage)
2. [Méta-ontologie et confiance](#12-méta-ontologie-et-confiance)
3. [Soumissions et revue](#13-soumissions-et-revue)
4. [MCP et sécurité](#14-mcp-et-sécurité)
5. [Producteur CodeGraph](#15-producteur-codegraph)
6. [Outillage et versions](#16-outillage-et-versions)
7. [Conventions du compose de dev](#17-conventions-du-compose-de-dev)
8. [Écarts avec VISION.md](#18-écarts-avec-visionmd)

## 1.1 Modèle et stockage

### Les labels `Submission` et `Event` ne portent pas de préfixe underscore (D04)

- **Décision.** Les labels Neo4j sont `Graph`, `Node`, `Anchor`, `Evidence`, `Event` et `Submission`. Seuls `_Hub` et les propriétés préfixées par `_` sont internes.
- **Pourquoi.** `VISION.md` place l'historique dans la méta-ontologie (6.5) et fait du diff d'une soumission un objet de première classe (5.2). Le read layer doit donc les exposer comme les autres éléments du modèle.
- **Rejeté.** Suivre le brief à la lettre, qui donnait en exemple `:_Submission` et `:_Event` (candidat `scale`) : l'historique aurait disparu du read layer documenté.
- **Pour vous.** C'est un écart assumé avec les exemples du brief. Quiconque écrit du Cypher sur le read layer voit les soumissions et les événements, ce qui est voulu ; rien n'est caché derrière un préfixe.
- **Références.** DESIGN 2.1 ; VISION 5.2 et 6.5.

### Une seule file d'attente FIFO, un plan écrit sur disque, un seul processus noyau (D03)

- **Décision.** L'instruction et l'apply s'exécutent l'un après l'autre dans une seule file en mémoire du processus. L'instruction écrit des fichiers NDJSON (le plan) ; l'apply les rejoue par lots reprenables et idempotents. Il y a un seul processus noyau par hub.
- **Pourquoi.** Cela donne la sémantique de concurrence de `VISION.md` 5.3 (la seconde soumission est instruite contre un état qui inclut la première), la reprise après un arrêt brutal et une mémoire bornée, sans verrous.
- **Rejeté.** Des verrous par graphe ou plusieurs workers : plus de pièces mobiles et un risque mémoire dans une VM de 3,7 Go.
- **Pour vous.** Il n'y a pas de haute disponibilité ni de montée en charge horizontale du noyau dans le MVP, et deux soumissions ne sont jamais traitées en parallèle, même sur deux graphes sans rapport. Le plan sur disque reste dans `KANOPAI_DATA` jusqu'à l'état terminal de la soumission.
- **Références.** DESIGN 5.9 et 5.12, risque « One kernel process per hub » en 13.1 ; VISION 5.3.

### Le plein texte est partitionné par graphe et par ancre, et `find_anchors` a son propre index

- **Décision.** L'index plein texte `node_search` est remplacé par `node_scoped_search` sur `[label, natural_key, graph_id, anchor_ref]`. `search_existing` interroge `(label:(q) OR natural_key:(q)) AND (anchor_ref:"A" OR graph_id:"G"...)`, avec les mêmes prédicats Cypher exacts qu'avant. `ensureSchema` supprime l'ancien index (`DROP INDEX node_search IF EXISTS`). Un second index, `anchor_search`, porte uniquement les nœuds `Anchor` (`label`, `natural_key`) et sert `find_anchors`, qui garde son filtre `graph_id = 'anchors'`.
- **Pourquoi.** Avec l'ancien index, une recherche lisait tous les résultats du hub avant de filtrer par partition. Les résultats restent exacts et sans troncature silencieuse. Un nouveau nom est nécessaire parce que `CREATE ... IF NOT EXISTS` ne redéfinit jamais un index existant ; supprimer l'ancien évite de payer deux fois les écritures Lucene sur 661 000 nœuds. `anchor_search` est petit, donc peu coûteux à maintenir, et même l'expansion de préfixe de Lucene ne touche alors pas les nœuds techniques.
- **Rejeté.** Borner le flux avec un `LIMIT` ou `queryNodes {limit}` plus un indicateur de troncature (perte de résultats, sortie modifiée) ; chercher graphe par graphe sur `node_label_text` (pas de recherche sur `natural_key`, pas de score, et l'index est aussi à l'échelle du hub) ; garder `node_search` et en ajouter un second (deux fois le coût d'écriture) ; utiliser `node_scoped_search` avec `graph_id:"anchors"` pour `find_anchors` (un index de moins, mais l'expansion de préfixe parcourt les termes de tout le hub).
- **Pour vous.** Une base créée avec une version antérieure du serveur change d'index au démarrage. Le plein texte coûte une écriture Lucene de plus par nœud (deux index plein texte au lieu d'un).
- **Références.** DESIGN 2.3 et 6.4 ; correction « performance-fulltext-hubwide » de la revue.

### Index à clé `id` pour la pagination, et coût d'écriture non mesuré

- **Décision.** 34 index sont ajoutés : `node_scope_id`, `node_graph_type_id`, `node_graph_status_id`, `node_anchor_ref_id`, et pour chaque classe de relation `link_scope_id_<c>`, `link_graph_type_id_<c>`, `link_graph_status_id_<c>`. Le schéma passe de 65 à 99 index. Les requêtes de pages (par curseur `id`) les nomment dans un hint et trient sur toutes leurs propriétés, ce que `EXPLAIN` montre comme une recherche suivie d'un simple `Limit`. `list_gaps` construit un segment par couple (graphe, statut) pour les nœuds et par triplet (classe, graphe, statut) pour les liens ; les clés de curseur deviennent `n:<graph>:<status>` et `l:<class>:<graph>:<status>`. `find_elements` avec `include_retired` pagine d'abord les éléments actifs puis les retirés. L'export (`streamGraph`, code M6) est corrigé de la même façon dans un commit `fix(M5)` séparé. Les anciens index sont conservés, parce qu'un index composite exige un prédicat sur chacune de ses propriétés et que plusieurs requêtes (comptes du noyau, lookups, complétude, `anchor_ref` de l'export) n'en ont pas sur `id`. `DESIGN.md` 2.3, 4.1, 6.4 et 12.2 et `READ-LAYER.md` ont été mis à jour pour correspondre.
- **Pourquoi.** Les anciens index ne contenaient pas `id` : chaque page lisait le reste de la partition dans un `Top`, soit un coût total quadratique sur les quelque 380 000 liens `depends_on` de pilot. L'affirmation de la conception selon laquelle un `Top` suffit à cette échelle ne tenait plus.
- **Rejeté.** Remplacer les anciens index et ajouter `id IS NOT NULL` à toutes les autres requêtes (moins d'index, mais modifie des requêtes de M2, M3, M6 et M7) ; n'utiliser `streamRecords` que pour l'export (ne corrige pas les lectures MCP) ; garder `IN` avec `ORDER BY id` (retour du `Top`) ; un curseur composite (statut, id).
- **Pour vous.** Chaque nœud écrit coûte 4 entrées d'index de plus et chaque lien 3. Les insertions dans des index de type range sont peu coûteuses à côté de Lucene et du reste de l'apply, mais **le coût d'ingestion n'a pas été remesuré** (`pnpm test:scale` n'a pas été relancé après cette correction). Il est conseillé de le relancer avant de fusionner, pour connaître le temps d'apply ajouté.
- **Références.** DESIGN 2.3, 6.4 et 12.2 ; `docs/READ-LAYER.md` ; correction « performance-keyset-topk » de la revue.

### Les scopes de graphe se lisent par un scan du label `Graph`

- **Décision.** `graphsScopedOn` et `graphsWithScope` (M3) parcourent le label `Graph` et sont les seules requêtes du noyau et du read layer sans recherche par index (l'`EXPLAIN` les exempte par leur nom). Toutes les autres portent un `USING INDEX SEEK`.
- **Pourquoi.** L'appartenance à la liste `g.scope` ne s'indexe pas, et `DESIGN.md` 2.3 n'a pas d'index sur `Graph.ontology`. Un hub contient un nœud `Graph` par graphe, soit quelques milliers au plus.
- **Rejeté.** Un index sur `Graph.ontology` (changement du schéma physique pour quelques centaines de nœuds) ; stocker le scope comme une relation (les seuls types de relation sont les dix classes).
- **Pour vous.** M3 posait la question explicitement : accepter cette exception ou ajouter un index. L'intégration a accepté l'exception et l'a notée dans `DESIGN.md`. Elle cessera d'être négligeable si un hub compte un jour des dizaines de milliers de graphes.
- **Références.** DESIGN 2.3 ; M3 (décision « Graph label scan for scope membership ») et intégration.

### Débit d'apply mesuré plus lent que le design

- **Décision.** M3 a mesuré 600 000 éléments synthétiques (150 000 nœuds, 450 000 liens, environ 35 propriétés chacun) en 135 s sur le Neo4j de test (heap 512 Mo, page cache 256 Mo) : 4,3 k nœuds/s et 4,5 k liens/s. Le design annonçait 11 k nœuds/s et 13 à 17 k liens/s. Aucune optimisation n'a été faite (pas de `CREATE` à la place de `MERGE` pour un graphe neuf, pas de lots plus gros).
- **Pourquoi.** Les lots de 2 000 lignes (la mémoire de transaction impose la borne) et le jeu complet d'index, dont le plein texte, expliquent l'écart. L'idempotence de la reprise exige `MERGE`.
- **Rejeté.** `CREATE` pour un graphe neuf ou des lots plus grands : écartés pour l'instant.
- **Pour vous.** La borne de 10 minutes tient avec une large marge. Au run de bout en bout, le premier apply de pilot (661 832 éléments) a pris 592,8 s, mais pendant un blocage de la VM décrit en partie 4 ; l'estimation sans perturbation est d'environ 2 minutes, sans avoir été remesurée. Le test de volume du pipeline, lui, a chargé 600 194 éléments en 66,4 s d'apply.
- **Références.** DESIGN 5.12 et 13.1 ; partie 4 de ce document.

### Les requêtes de complétude sur les liens sont écrites en compréhension de liste, et `get_completeness` ne compte qu'en cas de dépassement

- **Décision.** La contrainte `node_has_link_of_class` s'écrit `none(r IN [(n)<-[x:R]-() | x] WHERE r.graph_id = $graphId AND r.retired = false)` au lieu d'une sous-requête `NOT EXISTS`. `get_completeness` demande `sampleLimit + 1` clés à `completenessCypher` et ne lance la requête de comptage que si 21 clés reviennent. Les violations ne sont pas précalculées à l'apply dans `counts_json`. Le décompte avant instruction (`violations_before`) reste un seul count avec hint. La recherche de l'ancre dans `node_has_anchor_ref` reste sans hint, car aucune ontologie livrée n'utilise cette contrainte et le test de plans sur une contrainte synthétique n'a trouvé aucun scan.
- **Pourquoi.** Mesuré sur Neo4j 5.26.30 (20 000 nœuds, 15 000 liens `CONTAINS`), la forme `EXISTS` avec hint était planifiée, sur des statistiques périmées, comme une recherche par index de relation par nœud : 187 millions de db hits contre 85 000 pour l'expansion. Une compréhension sans prédicat ne peut s'étendre qu'à partir de `n`, et la liste construite est bornée par le degré du nœud. Une seule requête avec un `collect` non borné garderait toutes les clés en violation en mémoire de transaction (jusqu'à environ 500 000 clés de liens sur pilot) ; stocker les violations dans `counts_json` modifierait l'apply de M3 et M4.
- **Rejeté.** `EXISTS { pattern }` ou une compréhension avec `WHERE` (même plan par nœud sur le hub vide) ; un `collect` ordonné non borné ; deux sous-requêtes `CALL` en un aller-retour (deux évaluations quand même) ; `counts_json` à l'apply (différé).
- **Pour vous.** Dans le cas normal (20 violations ou moins) la contrainte n'est évaluée qu'une fois. La forme d'écriture des requêtes de complétude dépend du comportement du planificateur de Neo4j 5.26.30, ce qui est noté dans `DESIGN.md` 2.3 et couvert par un test (`server/test/ontology/completeness.itest.ts`).
- **Références.** DESIGN 2.3 ; correction « performance-completeness-unhinted-fullscan » de la revue.

### L'attribut `anchor_type` de `unresolved_anchor` n'est pas stocké ; le type visé vient de la clé naturelle

- **Décision.** Les noms de propriétés réservés sont retirés des attributs écrits sur un nœud, si bien que l'attribut `anchor_type` du type intégré `unresolved_anchor` n'écrase plus la propriété noyau `anchor_type` (qui reste réservée aux nœuds `Anchor`). Le contrôle des extrémités lit le type visé dans la clé naturelle, que le motif de `DESIGN.md` 3.2 garantit de la forme `unresolved_anchor:<type>:<slug>`, pour les nœuds en cours d'instruction comme pour les nœuds déjà stockés. Le décompte `by_anchor` des retraits utilise la définition du type (`anchor: self`) au lieu de `props.anchor_type`.
- **Pourquoi.** `DESIGN.md` 3.2 déclare un attribut nommé `anchor_type`, alors que 2.2 et `RESERVED_PROPERTIES` réservent ce nom aux nœuds d'ancre : c'est une incohérence interne du design.
- **Rejeté.** Renommer l'attribut (par exemple `unresolved_anchor_type`) : cela change le contrat 3.2 côté producteurs ; le stocker sous un autre nom de propriété : le read layer montrerait un nom que l'ontologie ne déclare pas.
- **Pour vous.** Un point reste ouvert : avant cette correction, la vue de lecture (`attributesOf`) et l'export abandonnaient déjà cet attribut, parce que son nom est réservé. Un `unresolved_anchor` exporté échoue donc à la validation à l'import (attribut obligatoire manquant). Ce problème de M6 n'est pas corrigé (voir partie 2).
- **Références.** DESIGN 2.2 et 3.2 ; première série de corrections de la revue.

### L'attribut `status` du type `ontology_release` est renommé `release_status`

- **Décision.** Dans `catalog/governance/1.0.0.yaml`, l'attribut `status` de `ontology_release` devient `release_status` (enum `published` ou `deprecated`, obligatoire). Le catalog sync (M4) écrit `release_status`, et `DESIGN.md` 3.5, la requête d'exemple 5 de la section 7 et `READ-LAYER.md` disent `o.release_status`.
- **Pourquoi.** `status` est dans `RESERVED_PROPERTIES` (c'est le statut dérivé de `VISION.md` 6.4) et le loader refuse les noms d'attribut réservés : avec le fichier du scaffold, le catalogue ne se chargeait pas du tout. L'écrire quand même aurait écrasé le statut dérivé de chaque nœud de release.
- **Rejeté.** Exempter ce fichier de la règle des noms réservés (le statut noyau serait écrasé) ; le renommer `lifecycle` (déjà utilisé par `anchors` avec un autre sens) ; supprimer l'attribut (le statut de catalogue d'une release doit rester visible).
- **Pour vous.** Quiconque écrit une requête sur les releases d'ontologie doit utiliser `release_status` ; `status` y désigne le statut dérivé du noyau.
- **Références.** DESIGN 3.5 et 7 ; VISION 6.4 ; M2, M4, M7 et intégration.

## 1.2 Méta-ontologie et confiance

### Les arêtes heuristiques, floues ou peu sûres comptent comme de l'inférence (D09)

- **Décision.** Un lien cite l'evidence `tool` quand au moins une de ses occurrences a une provenance qui n'est pas `heuristic`, un `resolvedBy` différent de `fuzzy`, et une `confidence` absente ou supérieure ou égale à 0,6. Sinon il cite l'evidence `inference` et son niveau est plafonné à `hypothesis`. Les valeurs brutes restent visibles.
- **Pourquoi.** `VISION.md` 6.3 accorde le plafond `tool` parce qu'un outil déterministe lit et ne juge pas. Une correspondance par nom à 0,4 ou 0,5, une résolution floue ou un appel d'override synthétisé sont des jugements. Sur pilot avec CodeGraph 1.6.2, 12 280 liens sont à `hypothesis` (le run de bout en bout retrouve exactement ce nombre).
- **Rejeté.** Un seuil de 0,5 (candidat `contract`) ; tout traiter comme `tool`.
- **Pour vous.** Le seuil de 0,6 est un choix de conception, pas une mesure : `DESIGN.md` 13.2 le garde comme point ouvert à calibrer quand un responsable aura relu un vrai diff de pilot. 2,5 % des liens de pilot (12 280 sur 498 190) sont concernés.
- **Références.** DESIGN 8.5 et 13.2 ; VISION 6.2 et 6.3 ; chiffres en partie 4.

### Les familles d'evidence sont vérifiées par principal (D14)

- **Décision.** Chaque principal a une liste `evidence_families` autorisées. Par défaut, les personnes et les équipes reçoivent toutes les familles sauf `tool` ; les outils reçoivent `tool` et `inference`. Une famille non autorisée devient `inference`.
- **Pourquoi.** C'est la manière de rendre `human` et `tool` vérifiés et non déclarés (`VISION.md` 6.2). Le fichier des principals fait autorité ; c'est une convention de configuration.
- **Rejeté.** `human` seulement via une ancre d'atelier (candidat `contract`) ; faire confiance aux déclarations.
- **Pour vous.** La confiance dans le niveau `human` repose sur le fichier des principals : qui peut y ajouter une entrée peut fabriquer de la preuve humaine.
- **Références.** DESIGN 4.2 et 6.2 ; VISION 6.2.

### L'enrichissement libre est accepté, avec avertissement sur les fautes de frappe probables (D26)

- **Décision.** Un attribut non déclaré est accepté si son nom n'est pas réservé et si sa valeur est un scalaire ou une liste homogène. Un nom à distance de Damerau-Levenshtein 2 ou moins d'un attribut déclaré produit un avertissement non bloquant `possible_typo` avec une suggestion. Les valeurs libres sont une chaîne d'au plus 100 000 caractères, un booléen, un nombre fini ou une liste de chaînes ou de nombres seulement ; `null` et les objets sont refusés.
- **Pourquoi.** `VISION.md` 7.1 veut un enrichissement libre. La limite de taille protège la limite d'ajout de 8 Mo et Neo4j.
- **Rejeté.** Un préfixe `x_` (candidat `contract`), qui restreint la forme tout en laissant passer les fautes ; l'acceptation silencieuse (candidat `simplicity`) ; aucune limite sur les chaînes libres (un producteur pourrait pousser des documents dans des attributs).
- **Pour vous.** Un attribut mal orthographié en dehors du voisinage de 2 d'un attribut déclaré est accepté sans avertissement et devient un nouvel attribut.
- **Références.** DESIGN 3.1 ; VISION 7.1.

### `derived` se décide par des clés de repli déclarées dans l'ontologie (D27, D28)

- **Décision.** Quand le nœud cible d'un lien d'un autre graphe est retiré, exactement un nœud créé du même type qui partage une clé de repli déclarée rend le lien `derived` (cause `fallback_key_match`, avec `derived_to`). Pour les symboles techniques, les clés de repli sont `[qualified_name]` (déplacement) puis `[file_path, start_line]` (renommage) ; pour les fichiers, `[content_hash]`. Le lien n'est jamais re-pointé et le noyau n'écrit aucun lien `DERIVES_FROM`. Un producteur peut aussi déclarer ses renommages avec `previous_keys` sur un `upsert_node` (cause `derivation_declared`, prioritaire sur les clés de repli ; D28, sans attention particulière).
- **Pourquoi.** `VISION.md` 10 exige qu'une méthode renommée donne `derived`. Les règles mécaniques ont trouvé 13 candidats parmi 229 nœuds perdus sur la révision réelle.
- **Rejeté.** Des liens de dérivation écrits par le noyau (candidat `scale`) et un `kernel_rekey` (candidat `contract`), qui contredisent « le noyau ne découvre rien » ; le résultat `orphaned` seul (candidat `simplicity`) ; le calcul de hints `derives_from` par le producteur, qui demande de garder la base CodeGraph précédente.
- **Pour vous.** Un renommage accompagné d'un déplacement de lignes qui change aussi le nom qualifié reste `orphaned` (aucune clé de repli ne correspond). Cette limite est dans `DESIGN.md` 13.2.
- **Références.** DESIGN 4.7 et 13.2 ; VISION 4.3 et 10.

### Le catalogue d'ontologies est écrit dans le graphe `governance` par un principal système (D29)

- **Décision.** Au démarrage, chaque fichier d'ontologie chargé qui n'a pas de nœud `ontology_release` de même sha256 est soumis au graphe `governance` par `SYSTEM_PRINCIPAL` (id `kanopai`, kind `tool`, rôle `steward`, jamais authentifiable), avec un lien `released_from` quand le fichier nomme sa proposition. Ce principal approuve lui-même ces écritures. Il n'est pas dans le registre : `get('kanopai')` renvoie `undefined`, `all()` ne le liste pas, `authenticate()` ne le renvoie jamais, et un fichier de principals qui définit l'id `kanopai` est refusé. Son seul droit d'écriture est le graphe `governance`.
- **Pourquoi.** Le read layer voit le catalogue comme une partie du modèle par les moyens du système lui-même (`VISION.md` 7.4), sans label hors des chapitres 4 et 6 du brief. En tant que `tool`, il ne peut jamais relire (DESIGN 5.7).
- **Rejeté.** Des nœuds `(:Ontology)` (candidat `scale`) ; ne pas mettre le catalogue dans le read layer ; lister le principal système dans `get()` et `all()` (du code M6 qui itère `all()` pourrait le traiter comme un principal normal).
- **Pour vous.** Une écriture sans humain approbateur existe dans `governance`. Elle est limitée aux releases d'ontologie issues de fichiers du dépôt ; son auto-approbation est une convention.
- **Références.** DESIGN 5.11 ; VISION 7.4 ; M1 (`SYSTEM_PRINCIPAL`).

### Les doublons probables sont signalés, jamais bloquants (D30)

- **Décision.** Les types de nœud avec `duplicate_check` (toutes les ancres, les propositions) ont une `label_key` (NFKC, minuscules, espaces réduits). Le diff et `get_submission_diff` signalent les nœuds créés dont le label normalisé correspond à un nœud actif de même type et de même ontologie, sous la même ancre ; deux nœuds ancrés sur des ancres différentes ne sont pas des doublons. Le résultat est trié par clé et par id existant pour que le `diff_hash` reste stable.
- **Pourquoi.** `VISION.md` 4.2 fait de la recherche avant création une obligation que le noyau ne peut pas imposer ; c'est le signal le moins coûteux. L'ancre est ajoutée à la règle pour que la même « règle de tarification » dans deux applications ne soit pas signalée.
- **Rejeté.** Des doublons bloquants ; aucun signal ; comparer aussi les alias des nœuds existants (non indexé, écarté hors du graphe `anchors`).
- **Pour vous.** Le noyau ne refuse jamais un doublon : c'est au responsable de le voir dans le diff. Un doublon qui diffère par autre chose que la normalisation du label n'est pas détecté.
- **Références.** DESIGN 5.4 ; VISION 4.2.

### Les extrémités des liens techniques sont libres dans le graphe, les formes atypiques sont comptées (D31)

- **Décision.** Les extrémités d'un lien technique sont n'importe quel nœud de code du même graphe ; un lien ne sort jamais de son graphe. Les formes `typical` optionnelles sont comptées comme `atypical_endpoints` dans le diff, jamais rejetées.
- **Pourquoi.** L'ontologie est « figée telle que » CodeGraph la produit : il relie de nombreux couples de types (par exemple `calls` d'une méthode vers un `type_alias`, 509 cas). `VISION.md` 4.3 interdit les liens inter-applications dans un graphe technique. Les relecteurs voient les formes inhabituelles.
- **Rejeté.** Des listes d'extrémités strictes (elles rejetteraient une sortie réelle de CodeGraph) ; des jokers simples.
- **Pour vous.** Le run sur pilot compte 630 extrémités atypiques, dont 509 appels de méthode vers un `type_alias` (appels C++ à travers des noms de typedef).
- **Références.** DESIGN 3.1 et 3.4 ; VISION 4.3 ; partie 4.

### Une évidence partagée par run : l'accumulation des evidence, la réaffirmation et le remplacement (D05, D06 et corrections)

- **Décision.** Les entrées `evidence_catalog` du header deviennent un nœud `Evidence` par soumission, et leur cible doit être une URI. Une evidence inline reçoit un id déterministe par porteur. `get_evidence` renvoie aussi les attributs de localisation propres à l'élément (`file_path`, `start_line`, `end_line`). Sous un `replace_scope`, un élément inchangé qui ne cite que de l'evidence partagée est compté comme réaffirmé (`reaffirmed`) et non réécrit ; `get_evidence` renvoie `last_reaffirmed`, la dernière soumission de remplacement appliquée qui couvre l'élément, seulement si l'élément a été créé avant cette soumission (comparaison de versions de graphe, pas de dates) et n'a pas été ressuscité depuis (événement `revived`). Pour un lien, `get_evidence` appelle `store.lastReplaceSubmission` avec l'`anchor_ref` du nœud source (ou, à défaut, la portée du graphe) et renvoie `null` pour un élément retiré. Dans une soumission en delta pur, un élément inchangé resoumis avec l'evidence partagée de la nouvelle soumission est compté comme mis à jour, et l'id de l'evidence est ajouté à ses `evidence_ids` : les evidence s'accumulent. Corrigé après revue : sous un `replace`, les evidence partagées antérieures du même principal sont écartées pour les éléments qu'il resoumet (via `Q_PRIOR_SHARED_EVIDENCE`) : le support et les `contrary_evidence` se calculent à partir des evidence nouvelles et des faits stockés des autres evidence portées, les ids écartés restent dans `evidence_ids` pour l'historique, sont notés dans la ligne du plan (`superseded`, non écrits dans Neo4j), et le recalcul des dépendants de la passe 3 les ignore.
- **Pourquoi.** Un run CodeGraph crée 2 nœuds d'evidence au lieu de 615 000, la réponse à « sur quoi est-ce fondé » reste localisée (`VISION.md` 3.1) et l'évidence ne doit pas être réécrite à chaque réindexation. Pour la correction : D09 et `DESIGN.md` 8.5 font d'un lien sans occurrence forte une inférence, donc `hypothesis` ; sous la règle d'accumulation son niveau dépendait de la question de savoir si un run précédent l'avait cité avec `run`. Seule l'evidence partagée du même principal sous un replace est écartée : c'est exactement une réaffirmation, alors que les deltas continuent d'accumuler (`VISION.md` 3.3). Dans un delta pur, rattacher l'id est le seul moyen de garder la nouvelle evidence, car seules les soumissions de remplacement ont le mécanisme `last_reaffirmed`.
- **Rejeté.** Une evidence par élément (candidat `contract`) : double le stockage et réécrit 615 000 nœuds à chaque réindexation ; ne pas suivre la réaffirmation (candidat `simplicity`) ; tout réécrire (candidat `contract`). Pour la correction : marquer l'ancienne evidence `overruled_by` la nouvelle, ce qui ferait d'un run d'outil un arbitrage (DESIGN 4.6), montrerait comme infirmé le support d'éléments réaffirmés (non réécrits, ils ne portent pas le nouvel id) et toucherait des éléments hors portée sous un replace par ancre. Pour les deltas : compter l'élément comme inchangé en abandonnant la référence, ce qui laisserait l'evidence de la soumission référencée par aucun élément.
- **Pour vous.** Pour un graphe en delta pur (par exemple `governance`), réimporter ou resoumettre n'est pas un no-op strict : les éléments comptent comme mis à jour (voir la partie 1.8). `get_evidence` liste toujours l'ancien run parmi les supports ; le niveau et l'explication suivent le run courant.
- **Références.** DESIGN 4.1, 5.1 et 8.5 ; VISION 3.1, 3.3 et 14 (fraîcheur) ; D05, D06, D43.

### Seule l'evidence inline peut être arbitrée, et seulement dans le graphe de la soumission

- **Décision.** Une entrée `overrules` qui nomme une evidence partagée (de catalogue) est ignorée avec un avertissement `ignored` ; seule une evidence inline, qui n'a qu'un porteur, est infirmée comme le décrit `DESIGN.md` 4.6. Après revue, un id `overrules` dont l'evidence appartient à un élément d'un autre graphe est une erreur de validation `overrule_foreign_evidence` : la soumission devient invalide. Les ids inconnus et les evidence partagées restent des avertissements. Arbitrer une evidence d'un autre graphe, par exemple `anchors`, passe donc par une soumission à ce graphe, toujours soumise à revue.
- **Pourquoi.** Une evidence partagée soutient parfois des centaines de milliers d'éléments (un run CodeGraph) : l'infirmer depuis un arbitrage unique changerait silencieusement tous ces éléments. `DESIGN.md` 4.6 ne limite pas les evidence qu'un arbitrage peut infirmer ; sans restriction, tout principal pourrait atteindre n'importe quel graphe par le chemin ouvert des soumissions evidence-only. Restreindre au graphe, plutôt qu'au même porteur, laisse l'arbitrage entre éléments d'un même graphe.
- **Rejeté.** Honorer l'arbitrage sur tous les porteurs (travail et rayon d'effet non bornés pour une décision humaine) ; exiger le même porteur (interdirait un arbitrage placé sur un autre élément du même graphe) ; garder un avertissement pour les evidence étrangères (la revue demandait un refus ferme).
- **Pour vous.** Les evidence produites par un run (partagées) ne peuvent pas être contestées par arbitrage . Ce point est aussi repris dans la partie 2.
- **Références.** DESIGN 4.6 ; VISION 5.3 ; M4 et correction « security-overrule-any-evidence ».

### Complétude : seuls les liens du graphe comptent, et la complétude d'un delta est partielle

- **Décision.** Une contrainte `node_has_link_of_class` est satisfaite par un lien actif du même graphe que le nœud (`r.graph_id` égal au graphe), de la classe et de la direction de la contrainte. L'évaluateur (M2), `completenessCypher` (`get_completeness`) et la sonde du delta (M4) appliquent cette règle ; l'intégration a corrigé la sonde de M4, qui acceptait un lien de n'importe quel graphe. Pendant l'instruction, avec `replace_scope: graph` l'évaluateur évalue le graphe futur entier et ne sonde jamais ; pour un delta il évalue ce que la soumission écrit et sonde les nœuds non satisfaits contre les liens existants, hors éléments retirés. `violations_before` est `null` dans le résultat de l'évaluateur et dans `get_completeness`. Les échantillons sont des clés naturelles triées, coupées à `sampleLimit`, donc les `diff_hash` sont déterministes. Quand plus de liens sont retirés que ne tient un lot, la sonde compte les liens actifs de chaque nœud (`Q_PROBE_LINK_COUNT`) et soustrait les liens retirés lot par lot (lot : `env.lookupBatch`, 5 000) ; un nœud est satisfait s'il lui reste un lien.
- **Pourquoi.** La complétude décrit le contenu dont un producteur est responsable. Compter les liens d'autres équipes ferait varier la complétude d'un graphe avec un retrait ailleurs. Un compte exact pour un delta demanderait les violations de tout le graphe, soit une requête de base de données dans un module pur ; le nombre en direct est `get_completeness`. Toutes les contraintes livrées (`symbols_are_contained`, `application_has_repository`, `proposals_are_instructed`, `decisions_settle_a_proposal`) sont satisfaites par des liens internes. La sonde par comptage est exacte, avec toutes les listes de paramètres bornées, et ne coûte qu'une passe de plus par 5 000 liens retirés, sur les seuls nœuds encore non satisfaits.
- **Rejeté.** Les liens de n'importe quel graphe, comme le permet la lettre « au moins un lien actif » ; lancer `completenessCypher` dans l'évaluateur (M2 n'a pas d'accès base par construction) ; sonder aussi en remplacement complet (inutile et coûteux à 115 000 symboles) ; retourner des ids de liens par nœud avec `LIMIT` (faux ou non borné sur les nœuds hubs, par exemple les nœuds gap à 25 000 liens).
- **Pour vous.** La complétude affichée dans un diff de delta est une estimation de ce qui est écrit, pas l'état exact du graphe après coup. Un point de M2 sur les liens retirés par un delta est repris dans la partie 2.
- **Références.** DESIGN 5.4 et 5.5 ; VISION 7.1 ; M2, intégration, correction « performance-completeness-retired-cap ».

## 1.3 Soumissions et revue

### Les soumissions qui ne contiennent que des `add_evidence` sont ouvertes à tous les principals (D15)

- **Décision.** Une soumission faite uniquement d'items `add_evidence` est permise à tout principal authentifié, sur tout graphe existant. Une evidence contraire déclenche toujours une revue.
- **Pourquoi.** Contredire le lien de quelqu'un d'autre doit être possible (`VISION.md` 4.2 et 5.3).
- **Rejeté.** Exiger des droits d'écriture sur le graphe cible : la contradiction venue de l'extérieur deviendrait impossible.
- **Pour vous.** N'importe quel principal authentifié, y compris le lecteur (`reader`), peut ouvrir de telles soumissions. Les corrections qui suivent ferment les accès les plus larges (périmètre, arbitrage hors graphe, écrasement), mais il n'existe ni quota ni expiration sur les soumissions ouvertes (voir la partie 2, `security-staging-quota`).
- **Références.** DESIGN 5.1 ; VISION 4.2 et 5.3.

### Une soumission evidence-only ne peut pas déclarer de périmètre

- **Décision.** `open()` renvoie `FORBIDDEN` quand le principal est rétrogradé en evidence-only et que le header porte un `perimeter`. `validate_delta` traite un header avec périmètre comme une écriture, qui demande des droits. L'instruction ignore `header.perimeter` quand `meta.evidence_only` est positionné, et n'ajoute pas un principal evidence-only aux contributeurs du graphe.
- **Pourquoi.** `DESIGN.md` 5.1 ouvre l'evidence-only à tous pour que chacun puisse contredire une affirmation, pas pour redéclarer la couverture d'un graphe. Changer la couverture change les plafonds de tous les liens inter-graphes qui touchent ce graphe (DESIGN 4.3).
- **Rejeté.** Une raison de revue `coverage_change` (change le contrat) ; ignorer silencieusement le périmètre à l'ouverture (un refus explicite dit à l'agent ce qui ne va pas).
- **Pour vous.** Changer la couverture (`complete` ou `partial`) d'un graphe demande désormais des droits d'écriture sur ce graphe.
- **Références.** DESIGN 4.3 et 5.1 ; correction « security-evidence-only-perimeter ».

### Un arbitrage ou un écrasement touchant ce que d'autres ont déposé passe en revue

- **Décision.** Deux cas s'ajoutent à la raison de revue `removes_other_contributors` : l'arbitrage honoré d'une evidence déposée par un autre principal qui n'est pas déjà infirmée, et un upsert qui change le hash de contenu (attributs, label, gap, `anchor_ref`) d'un élément actif dont l'`origin_principal` n'est pas le soumetteur. Les opérations de gouvernance construites par le noyau (`exempt_rights`) ne comptent pas, car elles font passer les propositions d'un état à l'autre par construction. L'événement `updated` continue de tronquer `before_json` et `after_json` au-delà de 8 Ko ; l'état avant complet des écrasements n'est pas conservé.
- **Pourquoi.** `VISION.md` 5.2 envoie en revue une soumission qui contredit une affirmation existante ou touche ce que d'autres contributeurs ont déposé. `REVIEW_REASONS` et `computeReview` appartiennent au contrat partagé et à l'interface de M4, qui doivent rester inchangés, et cette raison signifie déjà « touche ce qu'un autre contributeur a déposé ». Le diff compte donc plus que des retraits sous `removes_other_contributors`, ce qui va au-delà du tableau de `DESIGN.md` 5.6. La troncature à 8 Ko est la borne de `DESIGN.md` 4.5, qui l'emporte sur l'indication de la revue.
- **Rejeté.** Un nouveau code (`arbitration` ou `overwrites_other_contributors`) : change `REVIEW_REASONS`, le contrat et `describe_contract` ; compter les arbitrages comme `introduces_contradiction` (un arbitrage règle une contradiction, il n'en introduit pas) ; exiger une revue pour tout arbitrage, y compris de sa propre evidence (corriger la sienne est une correction) ; garder l'état avant complet pour les écrasements d'autrui (tailles d'événements non bornées pour les cas les plus gros).
- **Pour vous.** Un responsable verra sous `removes_other_contributors` des cas qui ne sont pas des retraits ; la lecture du diff doit le savoir.
- **Références.** DESIGN 4.5, 4.6 et 5.6 ; VISION 5.2 ; correction « security-overrule-any-evidence ».

### Le seed de dev est approuvé par le steward qui l'a soumis (D16), et un échec de catalog sync ou de seed n'arrête pas le serveur

- **Décision.** Quand `KANOPAI_SEED_FILE` est défini (compose de dev), les ancres manquantes sont soumises par le steward et approuvées par le même steward, avec un commentaire dans le journal. Le seed refait cette approbation, trois fois au plus, quand une ré-instruction le renvoie en revue avec un nouveau `diff_hash` (par exemple parce qu'un catalog sync a été appliqué entre-temps), et journalise le cas où il finit non appliqué. `KANOPAI_SEED_FILE` sans `KANOPAI_SEED_PRINCIPAL` fait échouer le démarrage. Après `listen`, le catalog sync et le seed passent par la file ; une erreur est journalisée et le serveur continue de servir, le prochain redémarrage réessaie.
- **Pourquoi.** Les ancres sont toujours revues (`VISION.md` 4.4), mais le compose a besoin que `application:pilot` existe avant que le producteur soumette. Sortir sur une erreur de seed ferait tomber le hub à cause d'une seule mauvaise ligne ; le read layer et le MCP restent utilisables et la cause est visible dans les journaux.
- **Rejeté.** Un conteneur de smoke qui joue le relecteur (candidat `scale`) ; une étape manuelle avant le producteur ; approuver une seule fois (le producteur attendrait des ancres qui n'arrivent jamais) ; quitter sur un seed raté.
- **Pour vous.** C'est une convention de démonstration, pas une règle appliquée : en dev, le même steward soumet et approuve. En dehors du compose de dev, `KANOPAI_SEED_FILE` ne doit pas être défini. La revue des ancres n'a donc aucune valeur de contrôle dans la démo.
- **Références.** DESIGN 5.11 et 10.5 ; VISION 4.4 ; M4 et M6.

### Les opérations de gouvernance sont ouvertes à tout principal authentifié (D38)

- **Décision.** `propose`, `record_proposal_instruction` et `decide_proposal` construisent des soumissions au graphe `governance` avec l'appelant comme principal. Elles sont exemptes des droits d'écriture sur le graphe, mais pas des règles `writers`. L'approbation d'une proposition par `decide_proposal` exige un engagement de production et renvoie l'étape manuelle de publication du YAML.
- **Pourquoi.** `VISION.md` 7.3 et 7.4 ; la règle d'engagement vient du candidat `contract`. L'exemption de droits est une convention.
- **Rejeté.** Des soumissions brutes au graphe `governance` (candidat `simplicity`) ; un engagement optionnel.
- **Pour vous.** Tout principal peut déposer une proposition de nouvelle ontologie. La publication dans le catalogue reste manuelle (copie du YAML dans `catalog/`).
- **Références.** DESIGN 5.11 ; VISION 7.3 et 7.4.

### Les écritures directes dans `governance` sont réservées aux stewards

- **Décision.** Une soumission non exempte au graphe `governance` demande le rôle `steward` en plus du droit d'écriture sur le graphe (`mayWriteGraph`, utilisé par `open()` et par `validate_delta`). Un non-steward est rétrogradé en evidence-only (graphe existant, sans `replace_scope` ni périmètre) ou refusé en `FORBIDDEN`. L'evidence-only reste ouverte comme le veut `DESIGN.md` 5.1.
- **Pourquoi.** L'option indiquée par la revue (ajouter `writers: [role:steward]` aux types `proposal`, `proposal_instruction`, `instructs`, `proposal_concerns`) contredit `DESIGN.md` 5.11 : `propose` et `record_proposal_instruction` sont ouvertes à tout principal et exemptes des droits du graphe, mais pas des règles `writers`, donc l'option les casserait pour les non-stewards. Refuser les écritures directes des non-stewards correspond à la description du catalogue (« les producteurs n'y soumettent pas directement »).
- **Rejeté.** `writers` sur les types de proposition (casse `propose` pour les non-stewards) ; refuser toute soumission non exempte, y compris celle des stewards et les imports (casse l'import d'un graphe `governance`, que `DESIGN.md` 9 prévoit) ; restreindre `write.graphs` de l'opérateur dans `compose/config/principals.yaml` (non fait : le fichier reprend `DESIGN.md` 10.4 à la lettre, et la règle du noyau couvre maintenant ce cas).
- **Pour vous.** Si un principal qui n'est pas steward écrit dans `governance`, il ne peut qu'ajouter de l'evidence.
- **Références.** DESIGN 5.1, 5.11 et 6.2 ; correction « security-governance-direct-write ».

### Un steward peut encore réécrire directement une proposition

- **Décision.** Les stewards gardent un accès direct en écriture à `governance`, si bien qu'un steward peut changer l'état d'une proposition sans nœud de décision.
- **Pourquoi.** Les stewards sont ceux qui décident et peuvent devoir réparer le graphe `governance` ; les imports de `governance` passent par un steward-importer. Fermer ce cas demanderait une exemption propre aux imports que `DESIGN.md` ne définit pas.
- **Rejeté.** Refuser les upserts de `proposal` pour tous sauf les imports.
- **Pour vous.** C'est une convention, pas une garantie : une décision de gouvernance peut être contournée par un steward.
- **Références.** DESIGN 5.11 ; M4 et correction « security-governance-direct-write ».

### Approuver quand les ancres inconnues existent maintenant

- **Décision.** L'approbation est refusée avec `UNKNOWN_ANCHORS` tant qu'une ancre du diff manque. Si elles existent toutes au moment de l'approbation, la soumission est ré-instruite et l'appel répond `STALE_DIFF`. Si le nouveau diff n'exige plus de revue, il est appliqué automatiquement (mode de revue `auto`). L'approbation est liée au `diff_hash` que le relecteur a vu (D32, sans attention particulière).
- **Pourquoi.** C'est la séquence de `VISION.md` 10 : le responsable crée les ancres, puis approuve. Le diff vu par le relecteur liste encore les ancres comme inconnues, il est donc périmé par construction.
- **Rejeté.** Refuser toujours en `UNKNOWN_ANCHORS` jusqu'à ce que le producteur resoumette (impasse pour le responsable) ; approuver et laisser l'apply ré-instruire et renvoyer en revue (un second tour inutile).
- **Pour vous.** Le responsable qui approuve juste après la création d'ancres reçoit `STALE_DIFF` une fois et doit relire le nouveau diff.
- **Références.** DESIGN 5.7 ; VISION 10.

### Une soumission peut être retirée jusqu'à l'apply

- **Décision.** L'auteur peut retirer une soumission dans les états `open`, `instructing`, `pending_review` et `approved`. Le retrait est refusé en `INVALID_STATE` pendant `applying` et dans les états terminaux. La transition de `approved` à `applying` se fait sous le verrou par soumission, si bien qu'un retrait ne peut pas entrer en concurrence avec l'apply. Un job en cours voit le nouveau statut et s'arrête ; les fichiers sont nettoyés.
- **Pourquoi.** `DESIGN.md` 6.5 ne refuse le retrait que pour `applying` et les états terminaux, et 5.7 dit « avant l'apply » ; 5.2 était plus restrictif et a été aligné sur 6.5 à l'intégration.
- **Rejeté.** Retrait seulement depuis `open` et `pending_review`, comme dans le diagramme de 5.2 : l'auteur ne pourrait pas arrêter une soumission en file.
- **Pour vous.** Un producteur peut annuler une soumission déjà approuvée tant que l'apply n'a pas commencé.
- **Références.** DESIGN 5.2, 5.7 et 6.5.

### Un lien ne survit pas au retrait d'une extrémité de son propre graphe

- **Décision.** Quand un nœud est retiré par un `remove` explicite ou par un remplacement par ancres, les liens actifs du même graphe qui le touchent sont retirés aussi, avec la raison d'événement `endpoint_removed`. Un remplacement complet retire déjà tout lien non resoumis. Un lien en cours d'instruction vers une extrémité retirée est une erreur de passe 2 (`unknown_endpoint`). Les liens retirés à cause du retrait de leur extrémité ne sont pas soumis une seconde fois au contrôle des droits.
- **Pourquoi.** Sans cela, un lien dont la source est hors de la portée du remplacement restait pointé sur un tombeau de son propre graphe, un état que `DESIGN.md` 4.7 ne classe pas (il ne traite que les liens d'autres graphes).
- **Rejeté.** Laisser ces liens actifs (lien pendant silencieux) ; les classer `orphaned` comme les liens étrangers (ce sont les liens du soumetteur, c'est à lui de décider).
- **Pour vous.** Retirer un nœud retire aussi ses liens du même graphe. Les liens d'autres graphes suivent la règle `intact` / `derived` / `orphaned`.
- **Références.** DESIGN 4.7 et 5.4 ; M4.

### Une approbation faite avant qu'une autre soumission soit appliquée est annulée si le diff change

- **Décision.** Une soumission approuvée dont le `seq` du hub a bougé est instruite de nouveau. Elle n'est appliquée que si le nouveau `diff_hash` est égal à celui approuvé ; sinon elle retourne en `pending_review`. Le hash inclut `graph_version_before`.
- **Pourquoi.** `VISION.md` 5.3 et `DESIGN.md` 5.7 : le relecteur doit voir un diff instruit contre un état qui inclut la soumission précédente.
- **Rejeté.** Exclure `graph_version_before` du hash.
- **Pour vous.** Quand une soumission est appliquée à un graphe, toute autre soumission sur ce même graphe qu'un humain avait approuvée avant doit être relue (la version du graphe a changé). Les soumissions sur d'autres graphes dont le diff n'est pas touché sont appliquées directement (test à l'appui). Sur un graphe très actif, cela peut multiplier les revues.
- **Références.** DESIGN 5.7 ; VISION 5.3 et 14 (versements concurrents).

### Les notifications destinées à un rôle utilisent l'audience `role:steward`

- **Décision.** Les notifications des graphes dont le propriétaire est `role:steward` (`anchors`, `governance`) sont adressées à l'audience `role:steward`, une boîte partagée des stewards. `list_notifications` renvoie les événements dont l'audience est l'id de l'appelant, son équipe, ou `role:<r>` pour chacun de ses rôles, du plus récent au plus ancien (clé `(at, id)`). Le type `Notification` du contrat documente maintenant `audience` (id de principal, id d'équipe ou `role:<role>`) et `message` (la propriété `reason` de l'événement). `DESIGN.md` 2.2, 6.4 et `READ-LAYER.md` disent la même chose. Les notifications d'instruction et de revue ont un id par occurrence (`seq:<instructed_at_seq>` pour `review_requested`, `reinstructed:<count>`), alors que celles de l'apply restent déterministes pour que la reprise n'écrive chacune qu'une fois.
- **Pourquoi.** Sans audience de rôle, les notifications du propriétaire de `governance` (`review_requested`, `auto_approved`) n'atteindraient personne. `DESIGN.md` 2.2 n'admettait qu'une équipe ou un principal et n'avait pas de propriété `message`.
- **Rejeté.** Une audience strictement id ou équipe comme l'écrivait `DESIGN.md` 6.4 (les stewards ne verraient jamais leurs demandes de revue) ; une propriété `message` distincte (propriété de schéma en plus sans gain) ; une notification par principal steward (N événements par notification).
- **Pour vous.** Il n'y a pas de mail ni de webhook : la notification est un événement lu par `list_notifications` (D37). Un nouvel état d'instruction produit une nouvelle notification.
- **Références.** DESIGN 2.2, 5.10 et 6.4 ; D37 ; M4, M5 et intégration.

### Remplacement par ancres : un lien dont la source est hors du graphe

- **Décision.** Sous un remplacement par ancres, un lien du graphe G est sous la portée quand sa source dans G l'est ; si la source est dans un autre graphe, c'est sa cible dans G qui décide ; si aucune extrémité n'est dans G, la règle du graphe entier s'applique (comme pour un nœud sans `anchor_ref`). Le nœud est sous la portée par graphe, `anchor_ref` ou portée du graphe ; le lien l'est par son nœud source du même graphe (D42).
- **Pourquoi.** D42 dit seulement « son nœud source dans ce graphe », ce qui laisse indéfinis les liens inter-graphes qu'un graphe possède et les liens entre deux autres graphes.
- **Rejeté.** Ignorer ces liens (ils ne seraient jamais remplacés et s'accumuleraient) ; les inclure toujours (un remplacement par ancre retirerait les liens d'autres ancres). M3 posait la question : cette extension de D42 est-elle acceptable ?
- **Pour vous.** M3 attendait votre réponse. Elle est implémentée telle quelle.
- **Références.** DESIGN 5.1 (D42) ; M3.

### Un apply qui échoue rend son graphe sans le marquer

- **Décision.** Quand un job échoue définitivement alors que sa soumission est `applying`, `onError` exécute aussi `Q_RELEASE_GRAPH` (en écriture) : il remet `Graph.state` à `active` et retire `applying_submission`, seulement si cette soumission tient le graphe. Les éléments déjà écrits restent ; l'échec est noté sur l'enregistrement de la soumission. Un instruct ou un apply dont le graphe est tenu par une autre soumission encore `applying` lève une erreur réessayable et repasse derrière le détenteur (jusqu'à 3 tentatives), et `startApply` refuse un graphe tenu par une soumission `applying` vivante ; la reprise au démarrage remet d'abord la soumission `applying` en file, puis les autres dans l'ordre d'entrée (`decided_at` pour les approuvées, `closed_at` pour celles en instruction).
- **Pourquoi.** `DESIGN.md` 5.8 et D12 acceptent un apply non atomique. Laisser le graphe en `applying` pour toujours ferait lister le graphe dans `applying_graphs` à chaque lecture. `GraphRecord` n'a pas de champ pour un échec, et en ajouter un changerait le contrat de M3. L'attente garantit que la seconde soumission est instruite contre un état qui inclut la première (DESIGN 5.9).
- **Rejeté.** Un état de graphe `failed` ou un champ d'échec (changement du schéma du store) ; garder la file pendant une nouvelle tentative différée (change la sémantique de `JobQueue`) ; faire échouer tout de suite la soumission en attente (trop dur, elle n'a rien fait de mal).
- **Pour vous.** Un graphe dont l'apply a échoué apparaît actif et à demi écrit : seule la soumission en échec porte la trace. Il n'y a pas de commande de réparation (voir la partie 2).
- **Références.** DESIGN 5.8 et 5.9 ; D12 ; M4 et correction de la revue.

## 1.4 MCP et sécurité

### Le MCP expose 30 outils (D47)

- **Décision.** 30 outils : 20 lectures (dont `describe_contract`, `find_anchors`, `get_submission_diff`, `list_notifications`) et 10 écritures (dont `validate_delta`, `withdraw_submission`, `record_proposal_instruction`). Chacun est borné par la partition. Les entrées sont des `z.strictObject` (un argument inconnu est rejeté) ; les items de delta sont des objets souples pour que leurs champs inconnus arrivent à la validation d'ontologie, qui les signale avec un hint ; les sorties sont souples aussi. M6 valide chaque résultat contre son schéma de sortie avant de le rendre ; un écart est journalisé et renvoyé en `INTERNAL`. Chaque `McpServer` porte un court texte `instructions` (commencer par `describe_contract` et `get_catalog`, lectures bornées, écritures par soumission, déclarer un manque plutôt qu'inventer).
- **Pourquoi.** Cela couvre le scénario de `VISION.md` 10 et les besoins du skill d'onboarding. `VISION.md` 14 laisse ouvert le jeu exact d'opérations. Un filtre mal orthographié ignoré en silence donnerait une mauvaise réponse ; une sortie fermée ferait échouer côté client tout champ ajouté à une vue.
- **Rejeté.** 25 outils (candidat `simplicity`) ; 30 outils avec d'autres noms (candidat `contract`) ; des « raw shapes » zod, que le SDK rend non strictes ; des schémas de sortie fermés.
- **Pour vous.** Le jeu d'outils est une proposition : les premiers skills d'adaptation diront ce qui manque, et la question reste au tableau de `VISION.md` 14.
- **Références.** DESIGN 6.4, 6.5 et 6.6 ; VISION 11.2 et 14.

### Les erreurs d'outil ne portent pas de `structuredContent`

- **Décision.** Une erreur est renvoyée sous la forme `{ isError: true, content: [{ type: 'text', text: JSON de { error } }] }`, sans `structuredContent`. Les clients lisent le `ToolError` dans `content[0].text`. `DESIGN.md` 6.1 a été corrigé en ce sens. Les codes sont en majuscules (`UNAUTHENTICATED` ... `INTERNAL`, dont `PARTITION_REQUIRED`, `STALE_DIFF`, `UNKNOWN_ANCHORS`), chacun avec un hint par défaut (D46). Les erreurs HTTP de transport portent la même forme `{ error }` : 401 `UNAUTHENTICATED` avec `WWW-Authenticate`, 413 `LIMIT_EXCEEDED` (le corps trop gros est lu et jeté jusqu'à 4 fois la limite, au-delà la connexion est coupée), 400, 405, 404, 500.
- **Pourquoi.** Le client du SDK 1.30.1 valide `structuredContent` contre le schéma de sortie de l'outil même quand `isError` est vrai : un objet `{ error }` ferait échouer chaque appel côté client et le `ToolError` serait perdu. Le fait que le SDK saute la validation d'une erreur n'est vrai que côté serveur.
- **Rejeté.** `structuredContent: { error }` comme l'écrivait `DESIGN.md` 6.1 (casse tous les clients du SDK) ; une branche d'erreur dans chacun des 30 schémas de sortie (30 schémas ambigus pour les agents).
- **Pour vous.** Tout client MCP écrit à la main doit lire les erreurs dans le texte et non dans `structuredContent`. Le producteur (M7) et l'importeur (M6) le font déjà.
- **Références.** DESIGN 6.1 ; M6 et intégration.

### `origin_tool` est l'id du principal outil, pas le nom déclaré dans l'en-tête

- **Décision.** `originProps` positionne `origin_tool` sur l'id du principal quand il est de kind `tool`, et ne positionne rien pour les personnes et les équipes. `origin_tool_version` est `header.tool.version`, seulement pour les principals de kind `tool`. `header.tool` reste sur l'enregistrement `Submission` (`tool`, `tool_version`, `tool_run_id`) comme run déclaré. Les items importés gardent leur origine importée.
- **Pourquoi.** `DESIGN.md` 6.2 dit que tout dans l'origine, sauf `on_behalf_of`, vient du principal authentifié. `Principal` n'a ni nom d'outil ni version configurés : la seule identité d'outil vérifiée est l'id du principal. Garder la version que l'outil authentifié déclare sur lui-même préserve D21 (une mise à jour de CodeGraph se voit dans l'origine).
- **Rejeté.** Refuser un `header.tool.name` qui ne correspond pas à un outil configuré (demande un nouveau champ `Principal`, donc un changement de contrat) ; abandonner `origin_tool_version` (perd D21) ; garder `header.tool.name` pour les seuls principals outils (un outil pourrait toujours se faire passer pour un autre).
- **Pour vous.** La valeur visible de `origin_tool` change, par exemple de `codegraph` à `codegraph-pilot`. `READ-LAYER.md` et le test d'intégration du producteur ont été mis à jour.
- **Références.** DESIGN 6.2 ; D21 ; correction de la revue (un outil pouvait se faire passer pour un autre).

### Les imports ne sont plus exemptés de la règle `writers`

- **Décision.** `checkWriters` (M2) et `mayRetire` (M4, `instruct.ts`) ne sautent plus le contrôle `writers` à l'import : le principal qui importe doit lui-même avoir le rôle. `DESIGN.md` 9 le dit. Avant la correction, M2 avait choisi l'inverse (`validateItem` sautait la règle quand `ctx.importing`).
- **Pourquoi.** `DESIGN.md` 9 laisse l'importeur porter l'origine et vérifier les familles contre le kind d'origine, et n'exempte rien d'autre. Un export ne porte aucun rôle ; les rôles de l'importeur sont donc les seuls contrôlables. Le steward de dev a les rôles `steward` et `importer`. M2 avait craint que sans l'exemption les nœuds `decision` et `ontology_release` de `governance` ne puissent jamais être importés.
- **Rejeté.** Vérifier un rôle noté dans `item.origin` (les exports n'enregistrent pas les rôles, il faudrait changer le format) ; garder l'exemption, ce qu'avait choisi M2.
- **Pour vous.** Importer un graphe `governance` demande un principal qui est à la fois `importer` et `steward`.
- **Références.** DESIGN 9 ; D25 ; M2 et correction « security-importer-skips-writers ».

### Le mot de passe de `kanopai_reader` est réaligné au démarrage

- **Décision.** `ensureReaderUser` crée `kanopai_reader` s'il manque ; s'il existe et que le mot de passe configuré ne l'authentifie plus, il le réinitialise à `KANOPAI_READER_PASSWORD` (puis répond `exists`).
- **Pourquoi.** Sinon, changer `KANOPAI_READER_PASSWORD` casserait en silence toutes les lectures MCP, qui passent par le driver lecteur. La vérification coûte une tentative d'authentification, très en dessous du seuil de blocage.
- **Rejeté.** Laisser le mot de passe existant (les lectures cassent après un changement de configuration) ; le réinitialiser à chaque démarrage (écritures inutiles dans la base système).
- **Pour vous.** M3 posait la question : le serveur doit-il avoir autorité sur ce compte ? Aujourd'hui oui. Cette autorité a un revers non corrigé : si `KANOPAI_READER_USER` est égal à `NEO4J_USER`, le serveur réinitialise le mot de passe de l'administrateur (voir la partie 2, `security-reader-user-admin-reset`).
- **Références.** DESIGN 2.3 et 7 ; M3.

### Les identifiants de soumission et de clé de gouvernance ont 64 bits d'aléa, et une collision échoue

- **Décision.** `newSubmissionId` et `newGovernanceKey` se terminent par 16 caractères hexadécimaux (8 octets aléatoires) au lieu de 4. Le format reste un horodatage à la seconde suivi du suffixe, donc les ids restent triés par date de création. `SubmissionDir.create` crée la racine sans `mkdir` récursif et échoue avec `EEXIST` ; `saveSubmission` utilise `CREATE` sous la contrainte `submission_id`. Une collision fait échouer `open` (rapportée comme `INTERNAL`) ; le noyau ne réessaie pas avec un autre id. Le correctif touche M1 (entropie), M3 (`store/submissions.ts`) et M4 (`submission/staging.ts`) et leurs tests, bien que le constat soit classé en M1.
- **Pourquoi.** Avec 16 bits par seconde, une rafale de soumissions evidence-only, que tout principal authentifié peut ouvrir, pouvait prendre l'id d'une soumission d'un autre principal ouverte dans la même seconde, et remplaçait son enregistrement et son header sans erreur. À 64 bits la probabilité devient négligeable. Un retry n'est pas possible dans `open` : `propose` génère l'id à l'avance parce que ses items le citent (`OpenOptions.id`). À 64 bits une collision ne devrait jamais arriver, une boucle de retry serait du code pratiquement jamais exécuté.
- **Rejeté.** Un ULID (dépendance ou encodeur écrit à la main, et forme d'id changée dans les journaux et la doc) ; un id entièrement aléatoire sans horodatage (perd l'ordre temporel sur lequel s'appuient `listSubmissionRecords` et `submissionsByStatus`) ; une boucle de retry pour les ids générés ; mapper la collision en `CONFLICT` ; limiter le correctif à M1 (l'entropie seule rend une collision improbable mais n'empêche pas l'écrasement).
- **Pour vous.** Les ids de soumission sont plus longs (`s-20261014T100545Z-5a6036d67f6a736d`). Les soumissions existantes en base gardent leur ancien format.
- **Références.** DESIGN 11.2 (interface M1) et `docs/MODULES.json` ; correction « security-submission-id-collision ».

### `list_submissions` renvoie les plus récentes d'abord

- **Décision.** `listSubmissionRecords` renvoie la plus récente d'abord (id décroissant), `after` étant un curseur exclusif : la page suivante contient les ids inférieurs. `submissionsByStatus` renvoie les plus anciennes d'abord (ordre de reprise). `list_submissions` a été aligné. Le read layer lit ces deux fonctions avec le driver lecteur.
- **Pourquoi.** L'interface ne le précisait pas. Les 10 soumissions récentes de `get_graph` et la boîte d'un agent se lisent sans parcourir toute la liste ; les ids se trient par date.
- **Rejeté.** L'ordre croissant, défaut de `DESIGN.md` 6.3 pour les pages d'éléments (il faudrait la liste entière pour avoir les 10 plus récentes). M3 posait la question à M4, M5 et au product owner.
- **Pour vous.** Si vous attendiez un ordre chronologique dans cette liste, ce n'est pas le cas.
- **Références.** DESIGN 6.3 et 6.4 ; M3 et intégration.

### `list_gaps` : les nombres sur une ancre ne comptent que les graphes dont l'ancre est le scope

- **Décision.** Sur une ancre, les `items` sont les manques des graphes dont l'ancre est dans le scope, plus les nœuds dont `anchor_ref` est cette ancre dans d'autres graphes. Les `counts` sont sommés depuis `counts_json` des seuls graphes en scope ; les nœuds ancrés dans un graphe qui n'a pas cette ancre dans son scope sont listés mais pas comptés. Les classes de liens dont `Graph.counts_json.by_class` vaut 0 sont sautées ; quand `counts_json` manque, toutes les classes sont interrogées.
- **Pourquoi.** `counts_json` ne peut pas isoler les nœuds ancrés d'un graphe scopé ailleurs, et les comptes ne doivent jamais être calculés à la lecture. Sauter les classes vides évite jusqu'à dix requêtes inutiles par graphe.
- **Rejeté.** Compter en direct les nœuds ancrés (agrégat non borné dans une lecture qui doit rester bornée) ; ajouter un compte par ancre au contrat.
- **Pour vous.** Un total « sur l'ancre » peut être inférieur au nombre d'items listés. `DESIGN.md` 6.4 le dit maintenant.
- **Références.** DESIGN 6.4 ; M5 et intégration.

## 1.5 Producteur CodeGraph

### La clé naturelle d'un symbole est composée, pas l'id CodeGraph (D08)

- **Décision.** La clé est `<kind>:<file_path>#<qualified_name>`, suivie de `~<n>` pour le n-ième symbole supplémentaire qui partage le kind, le fichier et le nom qualifié (ordonnés par ligne, colonne puis id). Les fichiers sont `file:<path>` ; les noms non résolus `unresolved:<name>`, hachés au-delà de 512 caractères. L'id CodeGraph, les lignes et les colonnes sont des attributs volatils et servent de citation.
- **Pourquoi.** L'id CodeGraph hache la ligne de départ. Sur une vraie révision de pilot, il aurait marqué 7,7 % des nœuds (9 335) comme disparus, dont 98,7 % avaient seulement changé de ligne ; la clé composée garde 99,81 % des clés intactes (92,27 % pour l'id CodeGraph). La table des clés est unique sur l'index 1.6.2. Cela applique `VISION.md` 3.1 : une ligne est une citation, pas une identité.
- **Rejeté.** L'id CodeGraph comme clé (casse à chaque décalage de ligne) ; `(kind, qualified_name, file_path)` sans ordinal (non unique pour 6,2 % des nœuds) ; ajouter `signature` (candidat `simplicity`), inutile en C et C++ où elle est toujours vide, vide pour 48 649 des 54 942 méthodes et fonctions C++ de l'index 1.6.2 ; hacher la liste des paramètres lue dans la source (plus robuste, mais demande d'analyser la source dans l'adaptateur ; différé).
- **Pour vous.** C'est ce qui permet de dire, après une réindexation, combien de liens restent `intact`. Un nom qualifié trop long pour une clé reste un point ouvert (partie 2, `bugs-11`).
- **Références.** DESIGN 8.3 ; VISION 3.1 et 12 ; `docs/measurements/codegraph-natural-keys.md`.

### Les surcharges C++ sont départagées par ordre dans le fichier : une approximation mesurée

- **Décision.** Les nœuds de même `(kind, fichier, nom qualifié)` sont numérotés dans l'ordre de la source.
- **Pourquoi.** Aucun autre champ stable n'existe, les signatures C++ étant nulles. Sur une vraie révision, cela a mal attribué 9 nœuds sur 111 482 (0,008 %), là où une surcharge a été ajoutée ou retirée avant eux. Le lien reste `intact` mais pointe sur la surcharge voisine.
- **Rejeté.** Hacher la liste des paramètres lue dans le texte source : plus robuste mais demande de l'analyse dans l'adaptateur ; différé.
- **Pour vous.** Dans ces cas rares, un lien est faussement jugé intact. `DESIGN.md` 13.2 liste ce point.
- **Références.** DESIGN 8.3 et 13.2 ; VISION 4.3.

### La plupart des méthodes C++ de pilot n'ont pas de nœud de classe

- **Décision.** L'adaptateur garde les noms qualifiés tels que CodeGraph les donne et n'invente pas de nœuds de classe. Il déclare le type propriétaire manquant comme manque de couverture.
- **Pourquoi.** Les classes déclarées `class _TAXEXPORT X` (macros d'export, 764 en-têtes) mettent en défaut la grammaire C++ : 40 277 des 52 170 méthodes C++ n'ont pas de nœud de type propriétaire, et 50 136 sont contenues directement par un nœud fichier. Inventer des nœuds violerait `VISION.md` 3.2.
- **Rejeté.** Synthétiser des nœuds de classe à partir des préfixes de noms qualifiés (c'est de la découverte et de l'invention).
- **Pour vous.** Le graphe technique de pilot représente mal la structure en classes du code C++. Ce n'est pas une anomalie du pipeline ; cela vient de l'indexeur sur ce code.
- **Références.** VISION 3.2 ; `docs/measurements/codegraph-natural-keys.md`.

### Correspondance entre types d'arêtes CodeGraph et classes de relations (D10)

- **Décision.** `contains` va à `contains` ; `calls`, `imports`, `exports`, `references`, `type_of`, `returns`, `instantiates`, `extends`, `decorates` et `navigates` vont à `depends_on` ; `implements` et `overrides` vont à `implements`. Chacun des 14 types de lien de manque `unresolved_<kind>` (dont `function_ref` et le nouveau `navigates` de 1.6.2) garde la classe de son kind.
- **Pourquoi.** Un sous-type ne marche pas sans sa base. L'élément décoré dépend de son décorateur (la direction CodeGraph est « décoré vers décorateur », vérifiée sur les données). Un `override` réalise un contrat. Garder la classe sur les liens de manque préserve la traversée par classe.
- **Rejeté.** `extends` en `derives_from` ; `decorates` en `concerns` (candidat `contract`) ; un seul type de lien `unresolved` de classe `depends_on` (candidat `simplicity`).
- **Pour vous.** Les dix classes de relations de `VISION.md` 6.6 sont figées pour le MVP ; `VISION.md` 14 garde la question de leur liste exacte ouverte, à trancher en adaptant de vrais outils.
- **Références.** DESIGN 3.4 ; VISION 6.6 et 14.

### Les références non résolues sont agrégées et classées par le producteur (D17)

- **Décision.** Un nœud de manque `unresolved_reference` par nom (40 273 dans la conception ; 40 528 sur l'index final du run) et un lien de manque `unresolved_<kind>` par triplet (symbole, nom, kind) (166 648 dans la conception). La raison est `external_dependency` quand aucun symbole du dépôt n'a ce nom court, `unresolved_target` sinon ; `list_gaps` filtre par raison. La classification est mécanique et faite par le producteur, le noyau ne découvre rien. Dans l'adaptateur, la table `declared` qui sert à cette classification exclut les nœuds `import` et `export`.
- **Pourquoi.** 365 000 lignes brutes noieraient les manques utiles, et la plupart sont des appels à la bibliothèque C ou à MFC (`strcmp` 25 000, `strcpy` 23 000, `sprintf` 12 000, `DDX_Control` 10 000). Un nœud `import` porte le nom du texte importé : `#include <vector>` donne un nœud nommé `vector`. Compté comme déclaration, il classerait les en-têtes standard en `unresolved_target`, que le design présente comme les manques à revoir en premier. Sur pilot 1.6.2 cela donne 15 795 noms `external_dependency` (92 626 liens de manque) et 24 478 noms `unresolved_target` (74 022 liens), contre 15 603 / 90 506 et 24 670 / 76 142 dans le design : 192 noms changent de classe.
- **Rejeté.** Un manque par ligne (300 000 manques noieraient les utiles) ; une liste en dur de noms externes ; aucune classification ; le SQL de `DESIGN.md` 8.4 à la lettre, qui classe mal.
- **Pour vous.** Les 98 951 manques `unresolved_target` et 108 421 `external_dependency` du run se lisent avec ces définitions. `DESIGN.md` 8.6 donne encore les chiffres de la conception, pas ceux de l'adaptateur.
- **Références.** DESIGN 8.4 et 8.6 ; VISION 3.2 ; M7.

### CodeGraph est épinglé à la version 1.6.2, et l'adaptateur refuse tout autre index (D20)

- **Décision.** L'image du producteur installe exactement `@colbymchenry/codegraph@1.6.2` avec ses dépendances optionnelles, sur `node:24.18.0-bookworm-slim`. L'adaptateur n'accepte un index que si le schéma est 11, l'extraction 27, la version 1.6.2 et `index_state` à `complete` ; sinon `UnsupportedIndexError` et sortie 4. Il refuse aussi tout kind de nœud ou d'arête hors des listes de 1.6.2, et tout nœud fichier sans ligne dans la table `files`. La version de repli 1.6.0 est un argument de build documenté, qui demanderait un changement de l'adaptateur (non implémenté).
- **Pourquoi.** Mesure : 1.6.2 corrige les collisions d'ids silencieuses de 1.6.0 (`INSERT OR REPLACE`) et garde la formule d'id (99,985 % des ids de 1.6.0 conservés sur pilot). Le schéma change de façon additive pour les tables lues. Elle est sortie le 3 octobre 2026, soit dix jours avant ce travail. Les clés et l'ontologie `technical@1.0.0` sont dérivées des données 1.6.2. Sans les vérifications d'ouverture, un kind inconnu rendrait la soumission invalide après l'envoi entier.
- **Rejeté.** 1.6.0 (installée sur l'hôte, mesurée compatible) : garde le bogue de collision et l'ancienne extraction ; la garde sur le schéma 9 du candidat `simplicity`, qui refusait sa propre version épinglée ; les épinglages 1.6.0 des candidats `scale` et `contract` ; n'accepter que les `reference_kind` inconnus comme l'écrit `DESIGN.md` 8.4.
- **Pour vous.** Une version plus ancienne ou plus récente de CodeGraph fait sortir le producteur en erreur 4 au lieu d'envoyer des données douteuses. Le risque « CodeGraph 1.6.2 a dix jours » est dans `DESIGN.md` 13.1.
- **Références.** DESIGN 8.1 et 13.1 ; D20 ; M7 et `docs/measurements/codegraph-natural-keys.md`.

### Une mise à jour de CodeGraph est un changement de contenu du graphe (D21)

- **Décision.** La version de l'outil et celle de l'extraction sont enregistrées dans l'origine et dans la soumission. Le diff du graphe montre les effets d'une version.
- **Pourquoi.** De 1.6.0 à 1.6.2 sur du code identique : +2 061 nœuds, -27 320 arêtes (`implements` de 343 à 15, `extends` de 2 216 à 1 425, `decorates` de 66 à 1) et +64 000 références non résolues.
- **Rejeté.** Traiter une mise à jour comme sans effet, ce qui masquerait des ruptures réelles.
- **Pour vous.** Une mise à jour de CodeGraph peut produire une soumission qui retire des dizaines de milliers de liens, donc une revue. Ces liens retirés ne sont pas des erreurs du code.
- **Références.** DESIGN 8.7 ; D21 ; mesure.

### La couverture du graphe technique est `complete` malgré des fichiers en erreur (D34)

- **Décision.** `perimeter.coverage` est `complete` quand `index_state` est `complete` et que les fichiers comptés égalent les fichiers découverts ; `partial` sinon. Les échecs par fichier (369 sur pilot : 366 erreurs d'analyse et 3 fichiers de plus de 1 Mo) sont des manques déclarés (`parse_failure`, `unsupported_format`) sur les nœuds fichier.
- **Pourquoi.** Sinon tout vrai index serait `partial` et plafonnerait toute affirmation inter-graphes à `asserted`. Les manques restent des objets explicites.
- **Rejeté.** Déclarer `partial` dès qu'un fichier est en erreur (candidat `simplicity`).
- **Pour vous.** `DESIGN.md` 13.2 garde ouverte la question de déclarer la couverture partielle par fichier plutôt que par graphe.
- **Références.** DESIGN 8.4 et 13.2 ; VISION 4.3.

### Paramètres de la base SQLite de travail du producteur

- **Décision.** La base de travail `/work/<app>.kanopai.db`, supprimée et recréée à chaque exécution, utilise `PRAGMA journal_mode = OFF`, `synchronous = OFF`, `temp_store = FILE` et `cache_size = -16384` (16 Mio). `DESIGN.md` 8.2 donne `cache_size = -65536`. Les valeurs `NULL` et les chaînes vides des attributs optionnels sont omises ; les attributs obligatoires sont toujours gardés. Un site est `ligne:colonne`, ou `ligne` seule quand CodeGraph n'a pas enregistré de colonne (218 arêtes). Les docstrings sont coupées à 4 000 unités UTF-16 sans couper de paire de substitution.
- **Pourquoi.** La base est reconstruite à chaque fois : elle n'a pas besoin de journal. Un cache plus petit borne chaque tri de `GROUP BY`, qui déborde dans des fichiers temporaires ; l'agent précédent a mesuré environ 110 Mo de moins à vitesse égale. Sur l'index complet, l'ouverture prend 2,2 s et l'envoi en flux de 661 428 éléments environ 3,5 s.
- **Rejeté.** 64 Mio comme écrit dans `DESIGN.md` : pic mémoire plus haut, sans gain de vitesse.
- **Pour vous.** Écart de valeur avec `DESIGN.md` 8.2, sans effet visible.
- **Références.** DESIGN 8.2 ; M7.

### Un index CodeGraph réel de 33 fichiers est committé comme fixture

- **Décision.** `producers/codegraph/test/fixtures/pilot-excerpt.db` (1,0 Mo) est committé. C'est un vrai index CodeGraph 1.6.2 d'un petit extrait de la base de code d'entraînement, avec surcharges, destructeurs, un fichier en erreur d'analyse, des arêtes faibles et des références non résolues. Les docstrings sont mises à `NULL` et l'index plein texte reconstruit. `build-pilot-excerpt.sh` le reconstruit depuis une copie dans un dossier temporaire, sans jamais écrire dans `codebasetest`.
- **Pourquoi.** Un vrai index teste le mapping contre la sortie réelle de CodeGraph, pas seulement un DDL synthétique. Le fixture contient chemins, noms et signatures, pas le texte des sources. Le générer dans le setup demanderait une installation de CodeGraph de 290 Mo et `codebasetest` sur chaque machine de test.
- **Rejeté.** Le générer à l'initialisation des tests.
- **Pour vous.** Le fixture ne doit contenir aucun texte de commentaire : l'index plein texte est reconstruit après la mise à `NULL` des docstrings.
- **Références.** M7.

## 1.6 Outillage et versions

### Versions épinglées exactement (D22)

- **Décision.** Node 24.18.0, pnpm 9.15.9, TypeScript 5.9.3, Biome 2.5.14, Vitest 4.1.11 (avec `test.projects`), `@types/node` 24.19.0, SDK MCP 1.30.1, `neo4j-driver` 5.28.3, zod 4.6.5, yaml 2.9.1, image Neo4j `5.26.30-community`, `node:24.18.0-bookworm-slim`. Pas d'étape de build (suppression native des types par Node) ; un seul `tsconfig` à la racine. Le scaffold a utilisé ces versions telles quelles : `npm view` a confirmé qu'elles existent toutes au 13 octobre 2026, et le lockfile résout `vite` 8.3.4 en dépendance transitive. Biome 2.5.14 déclare l'option `recommended` obsolète : `biome.json` utilise `"preset": "recommended"`, qui donne les mêmes règles.
- **Pourquoi.** Toutes les versions ont été vérifiées et, sauf CodeGraph, ont au moins deux semaines. Celles du candidat `contract` existent (SDK 1.32.1, Vitest 5.0.4, TypeScript 6.0.3, `neo4j-driver` 6.2.0, zod 4.6.7) mais ont quelques jours ou semaines. TypeScript 7 est le portage natif. `vitest.workspace.ts` n'existe plus dans Vitest 4.
- **Rejeté.** Les dernières versions (TypeScript 7, Vitest 5, `@types/node` 26) ; une étape de build `tsc` ; ESLint avec `typescript-eslint`.
- **Pour vous.** Le projet est écrit pour Node 24 et son exécution de TypeScript sans build ; un changement de Node demande de revoir cela. Le risque « cas limites du type stripping » a pour repli une étape d'émission `tsc` (`DESIGN.md` 13.1). `mise.toml` déclare Node et pnpm, mais l'agent n'a pas lancé `mise trust` ni `mise install` (cela change l'état persistant de mise de l'utilisateur) : il a utilisé les versions déjà présentes dans le PATH.
- **Références.** DESIGN 1 et 13.1 ; D22.

### Le formateur Biome est désactivé pour le contrat figé et pour `docs/`

- **Décision.** `biome.json` a un override qui coupe le formateur, mais pas le linter, pour `server/src/contract/**` et `docs/**`.
- **Pourquoi.** Avec une largeur de ligne de 120, Biome veut réécrire des lignes du contrat verbatim (par exemple `NOTIFICATION_TOPICS`, `COMPLETENESS_MEANINGS`) et reformater `docs/MODULES.json`. Sans formateur, le contrat figé reste identique octet pour octet à `DESIGN.md` 11.1 et `MODULES.json`, et une dérive se vérifie par un simple `diff`.
- **Rejeté.** Formater le contrat avec Biome (les tokens restent mais le fichier n'est plus verbatim) ; reformater `docs/MODULES.json` (bruit de blancs dans une entrée de conception) ; exclure ces chemins de Biome (perd le lint).
- **Pour vous.** Le contrat est modifiable uniquement par l'orchestrateur ; sa conformité à `DESIGN.md` se contrôle mécaniquement.
- **Références.** DESIGN 11.0 et 11.1 ; scaffold.

### `coverage/` et `.claude/` sont ignorés

- **Décision.** `coverage/` est ajouté à `.gitignore` ; `.claude/` et `coverage/` sont ajoutés à `.containerignore`.
- **Pourquoi.** `pnpm test:coverage-meta` écrit `coverage/` à la racine, Biome lint alors les fichiers générés et échoue (121 erreurs, relevé par M1). Les worktrees des agents sous `.claude/` entraient dans tout contexte de build d'image (relevé par M7, environ 10 Mo).
- **Rejeté.** Déplacer `coverage.reportsDirectory` vers `server/test/.tmp` dans le script de couverture (change un script figé alors qu'une ligne d'ignore suffit).
- **Pour vous.** Ce sont des fichiers de configuration racine « figés » du scaffold, modifiés après coup à l'intégration.
- **Références.** M1, M7 et intégration.

### Le test de volume du store tourne à 100 000 éléments par défaut

- **Décision.** Le test de volume de M3 tourne par défaut sur 100 000 éléments (environ 20 s). La mesure d'acceptation de 600 000 éléments (environ 3 min) se lance avec `KANOPAI_TEST_STORE_VOLUME=600000`. Le test d'ingestion à grande échelle (`pnpm test:scale`, M4) n'est pas dans `pnpm test`.
- **Pourquoi.** L'agent d'intégration lance `pnpm test` après chaque fusion ; ajouter 3 min à chaque exécution (plus une remise à zéro) coûte beaucoup pour une propriété déjà mesurée.
- **Rejeté.** 600 000 par défaut (garantie revérifiée en continu, à coût élevé) ; le mettre dans le projet `scale`, mais `server/test/scale/` appartient à M4. M3 posait la question : 100 000 par défaut suffit-il ?
- **Pour vous.** Un ralentissement du store ne se verrait dans la suite normale qu'au-delà d'un facteur important. Le test d'échelle doit être lancé à la main.
- **Références.** DESIGN 12.2 et 12.5 ; M3.

### Les plans `EXPLAIN` du read layer acceptent un appel de procédure

- **Décision.** Le test de plans du read layer accepte `ProcedureCall` (`db.index.fulltext.queryNodes`) comme recherche par index, en plus de toute opération `*Seek`. Il refuse toujours `AllNodesScan` et `NodeByLabelScan`.
- **Pourquoi.** Une requête plein texte est servie par l'index plein texte mais apparaît dans le plan comme un appel de procédure et non comme un `Seek`.
- **Rejeté.** Exclure le plein texte du test `EXPLAIN` : le contrôle de scan s'applique encore au reste de ces requêtes.
- **Pour vous.** Cette règle est plus lâche que celle du store (`store/explain.itest.ts`), qui interdit aussi `RelationshipTypeScan`, `AllRelationshipsScan` et `IndexScan`. La revue l'a relevé comme constat de sévérité basse non corrigé (partie 2, `performance-read-hints-and-plan-test`).
- **Références.** DESIGN 2.3 et 12.2 ; M5.

### Un échec d'intégration préexistant n'a pas été corrigé dans cette tâche

- **Décision.** Le test `read.itest.ts` sur le plan de la requête `node_has_attribute` de `server/src/ontology/completeness.ts` échouait déjà sur l'arbre avant la correction concernée. La tâche qui l'a constaté (M6, compatibilité des états de lien à l'export) ne l'a pas touché.
- **Pourquoi.** La requête appartient à M2, hors de cette tâche.
- **Rejeté.** Ajouter un hint d'index dans la requête de M2.
- **Pour vous.** Le run final de `pnpm test` (843 tests réussis, 1 ignoré) ne signale aucun échec, et une correction ultérieure a retravaillé les requêtes de complétude ; il est vraisemblable que l'échec a disparu, mais aucun agent ne l'a confirmé nommément.
- **Références.** M2 ; correction « performance-completeness-unhinted-fullscan ».

### Le premier chargement est rapporté avec sa perturbation, pas remesuré

- **Décision.** La mesure committée garde le premier chargement tel que mesuré pendant un blocage de la VM (apply 592,8 s), explique le blocage et donne des éléments pour une estimation sans perturbation d'environ 2 minutes. Les re-soumissions sont mesurées proprement. La vérification finale a ensuite été lancée avec `REUSE_INDEX=1` sur les volumes conservés ; elle mesure donc des re-soumissions d'un graphe existant (versions 6 et 7) et non un premier chargement.
- **Pourquoi.** Recharger `technical/pilot` depuis zéro demandait de supprimer les volumes de la stack (`down -v`), commande refusée par le classifieur de permissions. La contourner par une autre commande aurait été un détournement du refus, et la tâche exigeait de garder les volumes.
- **Rejeté.** Un second projet compose avec des volumes neufs : il aurait laissé des volumes que l'agent ne pouvait pas supprimer ; `down -v` puis premier chargement complet pour la vérification finale (plusieurs minutes de plus, volumes à garder).
- **Pour vous.** Le seul chiffre de premier chargement complet est perturbé. Pour avoir le vrai temps d'un premier chargement, il faut supprimer les volumes vous-même et relancer.
- **Références.** `docs/measurements/smoke-pilot.md` ; partie 4 de ce document.

## 1.7 Conventions du compose de dev

### Principals et clés de dev committés (D39)

- **Décision.** `compose/config/principals.yaml` lit les clés dans des variables d'environnement dont les valeurs par défaut sont committées, marquées dev seulement : `steward` (droits `*`, rôles `steward` et `importer`), `operator`, `codegraph-pilot`, `agent` et `reader`. Le mot de passe admin de Neo4j et celui du lecteur ont aussi des valeurs par défaut committées.
- **Pourquoi.** `podman-compose up` doit marcher tel quel.
- **Rejeté.** Des secrets générés au premier démarrage.
- **Pour vous.** N'importe quelle personne qui atteint le serveur avec ces valeurs agit comme `steward`. Pour tout usage hors d'une machine de démonstration, il faut changer tous les mots de passe et toutes les clés avant d'exposer quoi que ce soit. Un constat bas non corrigé renforce ce point : le serveur retombe en silence sur ces valeurs et sur ce fichier si une variable manque (partie 2, `security-config-dev-defaults`).
- **Références.** DESIGN 10.4 ; D39.

### Les ports publiés sont liés à la boucle locale, avec un réglage pour les exposer

- **Décision.** Les ports 7474, 7687 et 3000 de `compose/podman-compose.yml` s'écrivent `"${KANOPAI_BIND_ADDRESS:-127.0.0.1}:<port>:<port>"`. La valeur par défaut est `127.0.0.1`. Mettre `KANOPAI_BIND_ADDRESS=0.0.0.0`, ou l'adresse d'une interface, dans `compose/.env` les expose volontairement, après changement de tous les mots de passe et clés. Toutes les URL documentées (`localhost:3000/mcp`, `localhost:7474`, `bolt://localhost:7687`, `KANOPAI_READ_LAYER_URL`) marchent encore en boucle locale ; cela a été vérifié sur la machine podman 6.0.2 (la boucle locale répond, l'adresse du réseau local est refusée).
- **Pourquoi.** Les mots de passe admin et lecteur de Neo4j et les cinq clés de principals (dont `steward` et `importer`) ont des valeurs par défaut committées. Avec `0.0.0.0`, toute personne du réseau de la machine de démonstration pouvait écrire dans Neo4j directement en Bolt, en contournant les soumissions, et agir comme `steward` sur le MCP.
- **Rejeté.** Coder `127.0.0.1` en dur et dire d'éditer le compose pour exposer (chemin documenté = édition à la main) ; garder `0.0.0.0` avec un avertissement (laisse le trou) ; boucle locale sans possibilité d'exposer (bloque une démonstration multi-machines délibérée).
- **Pour vous.** Une démonstration sur un autre poste que celui qui héberge le serveur demande de définir `KANOPAI_BIND_ADDRESS`, et de changer les clés avant.
- **Références.** DESIGN 10.1 ; correction « security-compose-ports-exposed ».

### `DESIGN.md` 10.1 a été modifié pour correspondre au fichier compose

- **Décision.** Le YAML verbatim de `DESIGN.md` 10.1 montre maintenant les ports liés à la boucle locale, avec une puce « Published ports bind to loopback » qui explique pourquoi et comment exposer. `README.md` et `compose/.env.example` documentent aussi `KANOPAI_BIND_ADDRESS`.
- **Pourquoi.** `DESIGN.md` 10.1 reproduit le fichier compose à la lettre avec les anciennes liaisons `0.0.0.0`, donc la correction s'en écartait. Les commits de correction de la branche gardent déjà `DESIGN.md` aligné sur le code ; `.env.example` promet de lister toutes les variables du compose.
- **Rejeté.** Ne pas toucher `DESIGN.md` et signaler l'écart comme problème de contrat.
- **Pour vous.** C'est une modification du document de conception, faite par l'agent de correction, non par l'orchestrateur.
- **Références.** DESIGN 10.1.

### Aucun test automatique ne protège la liaison des ports

- **Décision.** Aucun test n'a été ajouté. La correction a été vérifiée en rendant le fichier avec `podman-compose config` et par un test manuel sur la machine podman.
- **Pourquoi.** C'est un durcissement de configuration, non un bogue de code. Aucune suite ne couvre `compose/`, et placer un test du fichier compose dans `server/` ou `producers/` le mettrait sous un module qui ne le possède pas.
- **Rejeté.** Un test Vitest qui lit `compose/podman-compose.yml` et vérifie que chaque port publié commence par une valeur par défaut en boucle locale.
- **Pour vous.** La liaison n'est protégée que par ce que disent `DESIGN.md` 10.1 et le README, pas par un contrôle : une modification du compose peut la défaire sans qu'aucun test échoue.
- **Références.** DESIGN 10.1.

### L'index CodeGraph est construit avant Neo4j, sur une copie, avec des plafonds (D23)

- **Décision.** Un service `codegraph-index` à lancement unique copie `codebasetest` (monté en lecture seule) dans un volume nommé avec `rsync`, puis l'indexe avec `DO_NOT_TRACK`, `CODEGRAPH_NO_DAEMON`, `CODEGRAPH_NO_WATCH`, 2 workers d'analyse, 1 worker de résolution et `NODE_OPTIONS=--max-old-space-size=1024`. Neo4j dépend de lui avec `service_completed_successfully` ; le producteur soumet une fois le serveur sain. `CODEGRAPH_NO_UPDATE_CHECK` et `CODEGRAPH_TELEMETRY`, cités par les candidats, n'existent pas dans 1.6.2 et ont été retirés. Le premier index se fait avec `codegraph init -y` ; l'image est Debian-slim (glibc) avec `codegraph-linux-arm64` (environ 290 Mo, avec son propre Node).
- **Pourquoi.** Pic mesuré : 2,6 à 3,8 Go avec les valeurs par défaut, 1,8 Go avec ces réglages. L'ordre garantit que les pics de CodeGraph et de Neo4j ne se superposent jamais dans 3,7 Go ; tous les candidats comptaient sur le hasard du timing. La copie garde SQLite hors de virtiofs et n'écrit jamais dans l'arbre de l'hôte.
- **Rejeté.** Indexer dans le conteneur du producteur pendant que Neo4j tourne ; monter `codebasetest` en lecture-écriture (candidats `scale` et `contract`) ; Alpine, dont la compatibilité libc du bundle n'est pas déclarée.
- **Pour vous.** Tout le dimensionnement mémoire vise une VM podman de 3,7 Go (5 CPU). Cet ordre a été mis à l'épreuve par un incident au premier run (voir les deux entrées suivantes).
- **Références.** DESIGN 8.1, 8.2 et 10.1 ; D23 ; mesure.

### `codegraph-index` saute CodeGraph quand la copie n'a pas changé

- **Décision.** La commande d'index lance `rsync --itemize-changes` et compte les chemins créés, mis à jour ou supprimés (les seules mises à jour d'attributs de répertoire ne comptent pas). Sans aucun changement, avec les faits du dernier index présents, sans marqueur `copy-pending`, et avec un index qui passe les contrôles de `DESIGN.md` 8.1, elle ne lance pas CodeGraph et sort avec 0. `WORKDIR/<app>.copy-pending` est écrit avant `rsync` et retiré seulement quand rien n'a changé ou qu'un index se termine : une copie ou un index interrompu réindexe toujours. L'index-check utilise son propre fichier de travail (`WORKDIR/<app>.index-check.db`), supprimé ensuite, pour ne pas effacer celui que le producteur lit en même temps.
- **Pourquoi.** podman-compose 1.6.0 donne à chaque conteneur `--requires` sur toutes ses dépendances transitives, et `podman start` relance un conteneur requis qui est sorti. Un seul `up` a lancé `codegraph-index` quatre fois, trois fois à côté de Neo4j, la dernière pendant que le producteur lisait l'index. Sur la VM de 3,7 Go, tout s'est figé environ six minutes et le run tué a laissé des fichiers de verrou qui ont bloqué l'indexation suivante (entrée suivante). CodeGraph est déterministe (`DESIGN.md` 8.1), donc sauter un run sur une entrée identique donne le même index.
- **Rejeté.** Garder `codegraph-index` actif (sleep) avec un healthcheck et dépendre de `service_healthy` (un index raté laisserait `up` attendre sans fin, et un conteneur inactif resterait) ; retirer la dépendance de Neo4j vis-à-vis de l'index (les deux pics se superposeraient) ; `up --no-deps` (perd à la fois les `--requires` et l'ordre d'attente) ; laisser `REUSE_INDEX=0` comme réindexation inconditionnelle (c'est exactement ce qui se relance).
- **Pour vous.** Un redémarrage avec volumes conservés relance quatre fois `codegraph-index` sans CodeGraph, chaque fois 6 à 26 s de `rsync` plus un contrôle d'index. Le producteur a alors terminé 4 min 36 s après la commande.
- **Références.** DESIGN 8.2 (étape 2) et 10.1 ; e2e.

### Les verrous de CodeGraph périmés sont supprimés avant chaque indexation

- **Décision.** Avant de lancer CodeGraph, la commande d'index supprime `codegraph.lock`, `rebuild.pid`, `writer.pid` et `daemon.pid` de `WORKDIR/<app>/.codegraph` et journalise leur contenu.
- **Pourquoi.** Un run tué laisse ces fichiers. CodeGraph les juge par la vivacité du pid enregistré, qui appartient à l'espace de pids du conteneur précédent ; dans un nouveau conteneur le même petit pid (20 ici) est le plus souvent vivant, si bien que chaque indexation suivante échouait aussitôt (« Another index rebuild is already in progress ») et que le producteur sortait en 4 sur un index à demi reconstruit. Dans le compose, la commande d'index est le seul lanceur de CodeGraph sur la copie de travail, et podman ne lance jamais un conteneur deux fois en même temps : tout verrou trouvé au démarrage est périmé.
- **Rejeté.** Vérifier `/proc/<pid>/cmdline` avant de supprimer (non fiable entre espaces de pids) ; demander à l'opérateur de faire `down -v` (perd les données du hub) ; `CODEGRAPH_NO_WATCHDOG` (ne touche pas le problème des verrous).
- **Pour vous.** Si un jour deux indexations devaient tourner en parallèle sur la même copie, cette suppression serait dangereuse. Dans le compose actuel, ce n'est pas possible.
- **Références.** DESIGN 8.2 et 10.1 ; e2e.

### La re-soumission utilise `podman-compose run --rm --no-deps`

- **Décision.** L'étape 12 du smoke et le README re-soumettent avec `podman-compose -f compose/podman-compose.yml run --rm --no-deps producer-codegraph`. `DESIGN.md` 12.4 écrit `run --rm producer-codegraph`. Le README dit aussi de ne pas relancer `up` sur une stack qui tourne sans `REUSE_INDEX=1`.
- **Pourquoi.** Dans podman-compose 1.6.0 (`compose_run`, vérifié dans les sources installées), `run` sans `--no-deps` lance d'abord `up` sur les dépendances du service. Cela redémarre `codegraph-index` terminé pendant que Neo4j tourne, donc les deux pics mémoire coïncident, pendant que le producteur lit l'index.
- **Rejeté.** La commande de `DESIGN.md` telle quelle : elle réindexe à côté de Neo4j sur une VM de 3,7 Go.
- **Pour vous.** Utiliser la commande du README pour tout nouveau lancement du producteur ; la commande de `DESIGN.md` 12.4 est devenue fausse sur ce point.
- **Références.** DESIGN 12.4 ; M7.

### Le service du producteur utilise une petite génération jeune de Node

- **Décision.** `compose/podman-compose.yml` donne à `producer-codegraph` `NODE_OPTIONS='--max-old-space-size=384 --max-semi-space-size=8'`. `DESIGN.md` 10.1 ne donne pas de `NODE_OPTIONS` à ce service. Le test de streaming lit ces drapeaux dans le compose et lance l'adaptateur avec eux.
- **Pourquoi.** Mesuré sur l'index complet de pilot : avec les valeurs par défaut de Node 24, environ 450 Mo de mémoire et une croissance de 285 à 347 Mo, au-dessus de la borne de 300 Mo de `MODULES.json`, bien que le tas vivant reste sous 160 Mo. Avec des semi-espaces de 8 Mo : environ 245 Mo (croissance d'environ 127 Mo), à même vitesse. Le producteur tourne pendant que Neo4j (environ 2 Go) et le serveur sont lancés sur une VM de 3,7 Go.
- **Rejeté.** Plafonner seulement l'ancienne génération (état précédent, sans effet mesuré) ; des semi-espaces de 2 ou 4 Mo (à 15 Mo près du résultat à 8 Mo, donc 8 laisse de la marge pour sérialiser les requêtes) ; changer le flux lui-même (rien n'est retenu).
- **Pour vous.** Écart avec `DESIGN.md` 10.1, sans effet fonctionnel.
- **Références.** DESIGN 10.1 ; M7.

### L'image du producteur interdit le téléchargement de CodeGraph à l'exécution

- **Décision.** La Containerfile du producteur ajoute `CODEGRAPH_NO_DOWNLOAD=1` à sa ligne `ENV`, ce que `DESIGN.md` 10.3 n'a pas.
- **Pourquoi.** Le paquet npm 1.6.2 est un lanceur (`npm-shim.js`). Quand le paquet de plateforme manque, il télécharge son bundle depuis GitHub à l'exécution (vérifié dans le code du shim). Avec la variable, une installation incomplète échoue visiblement et l'indexeur ne va jamais chercher de code sur le réseau.
- **Rejeté.** Laisser le repli réseau : une installation npm incomplète passerait inaperçue et le bundle serait téléchargé dans le conteneur d'indexation.
- **Pour vous.** Écart avec `DESIGN.md` 10.3.
- **Références.** DESIGN 10.3 ; M7.

## 1.8 Écarts avec VISION.md

### L'apply n'est pas atomique pour les lecteurs (D12)

- **Décision.** L'apply s'exécute en transactions de 2 000 lignes, la progression étant enregistrée dans chacune. Pendant l'apply, l'état du graphe est `applying` et chaque résultat de lecture liste le graphe dans `applying_graphs`.
- **Pourquoi.** Un apply de 661 000 éléments ne peut pas tenir en une transaction avec un tas de 1 Go. Les lecteurs voient un graphe signalé à demi appliqué plutôt que rien.
- **Rejeté.** Un échange de version « shadow » (différé) ; une seule transaction (impossible à cette taille).
- **Pour vous.** Cela abandonne l'atomicité qu'impliquent `VISION.md` 3.3 et 5.2 : pendant un apply, un agent peut lire un graphe incomplet. Le signalement `applying_graphs` est le seul garde-fou. Sur pilot, l'apply d'une re-soumission dure quelques secondes, mais un premier chargement dure de l'ordre de deux minutes.
- **Références.** DESIGN 5.8 et 13.1 ; VISION 3.3 et 5.2 ; D12.

### Le read layer est en lecture seule par convention, pas par la base (D18)

- **Décision.** Le compte `kanopai_reader` est créé au démarrage et les lectures MCP passent par ce driver en mode `READ`. `kanopai doctor` détecte les écritures qui ont contourné le noyau. Un proxy Bolt en lecture seule est le critère de sortie. Le fait est écrit sans détour dans le README, `READ-LAYER.md` et `DESIGN.md`.
- **Pourquoi.** Neo4j Community n'a pas de contrôle d'accès par rôle : `kanopai_reader` peut écrire (vérifié sur 5.26.30).
- **Rejeté.** Un proxy dès maintenant (plus de pièces mobiles) ; l'édition Enterprise.
- **Pour vous.** `VISION.md` 12 promet un read layer « en lecture seule » et 11.5 demandait de vérifier ce que l'édition permet avant de le promettre autrement que par convention ou par un proxy ; la question figure aussi au tableau de 14. Le MVP livre la convention. Quiconque dispose du mot de passe du lecteur (publié dans la documentation de `describe_contract`) ou de celui de l'admin peut écrire dans la base. C'est cohérent avec la liaison en boucle locale des ports (partie 1.7).
- **Références.** DESIGN 7 et 13.1 ; VISION 11.5, 12 et 14.

### Export et import par un format propre, rejoué comme des soumissions (D24)

- **Décision.** `kanopai export` écrit du NDJSON compressé par clé naturelle, à travers le read layer. `kanopai import` est un client MCP de la cible qui crée une soumission par graphe, les ancres d'abord. Chaque graphe passe par `submission_open`, des `submission_append` (au plus 5 000 items et 90 % des octets d'ajout autorisés), puis `submission_close`, puis une interrogation de `get_submission` toutes les 2 s pendant 3 h au plus ; `replace_scope: 'graph'` est posé quand l'ontologie déclare `replace: graph`, jamais pour le graphe `anchors`. L'export se fait en deux passes par graphe (fichier temporaire, puis la ligne du graphe avec son `evidence_catalog` et les items en ordre de dépendance) pour borner la mémoire à une page de 5 000.
- **Pourquoi.** Le brief exige que l'import soit une soumission. Un `neo4j-admin dump/load` contournerait l'instruction. Un export de 600 000 items dépasse largement les 5 000 de `submit`.
- **Rejeté.** `neo4j-admin dump/load` ; un import en processus (candidat `simplicity`), qui ne peut pas viser un hub distant ; un `submit` par tranche de 5 000 (plusieurs soumissions par graphe casseraient la sémantique de remplacement).
- **Pour vous.** `VISION.md` 11.5 dit que l'export et l'import « passent par les outils de la base » ; ce n'est pas le cas. L'avantage est que l'import traverse la validation, les droits et la revue ; l'inconvénient est qu'un import de grand graphe est un vrai chargement, avec son instruction.
- **Références.** DESIGN 9 ; VISION 11.5 ; D24.

### L'export n'emporte ni historique ni éléments retirés ; l'importeur est de confiance (D25)

- **Décision.** Les éléments retirés et l'historique ne sont pas exportés. Un principal avec le rôle `importer` peut porter l'origine d'origine de chaque item, stockée comme `origin` (avec `origin_imported_from` et `origin_imported_by`) ; les familles sont vérifiées contre le kind du principal d'origine.
- **Pourquoi.** Cela garde « qui a affirmé quoi » entre un local et le hub sans transporter d'historique. L'importeur est de confiance pour relayer les origines.
- **Rejeté.** L'importeur comme origine de tout (candidats `scale` et `contract`) : perd l'origine par élément et rétrograde l'evidence d'outil ; transporter les événements.
- **Pour vous.** Un graphe importé n'a pas son historique d'origine. Le rôle `importer` est un pouvoir élevé : il peut attribuer à un élément l'origine qu'il veut.
- **Références.** DESIGN 9 ; D25.

### À l'export, les liens orphelins ne sont pas emportés, et le type de principal est déduit

- **Décision.** Les liens dont une extrémité est retirée (orphelins) ne sont pas exportés ; un avertissement donne leur nombre. Le `principal_kind` de l'origine de chaque item vient de sa soumission d'origine ; quand cette soumission n'est pas sur l'instance, il vaut `tool`, les familles les plus étroites par défaut. Les labels égaux à la clé naturelle ou à `label_attribute` ne sont pas réémis. Les éléments dont `updated_in_submission` (ou, à défaut, `origin_submission`) est une soumission `applied` ou `applying` sont considérés comme légitimes par `doctor`.
- **Pourquoi.** Les nœuds retirés ne sont pas exportés (D25), donc la cible rejetterait un lien vers eux. Le repli `tool` ne relève jamais un niveau à l'import.
- **Rejeté.** Exporter les extrémités retirées (contredit D25) ; se replier sur `person` (pourrait relever des niveaux à l'import).
- **Pour vous.** Un export perd les liens orphelins d'un graphe ; ils doivent être recréés à la main si l'on veut les garder.
- **Références.** DESIGN 9 ; M6.

### À l'import, les ancres déjà présentes ne sont pas resoumises, et l'import s'arrête à la première soumission non appliquée

- **Décision.** Avant de soumettre le graphe `anchors`, l'importeur cherche chaque ancre avec `get_element` et ne soumet que les manquantes. L'import s'arrête à la première soumission qui ne finit pas `applied` (par exemple `pending_review` pour des ancres) et dit à l'opérateur de la revoir puis de relancer le même import.
- **Pourquoi.** Les soumissions d'ancres sont toujours revues : resoumettre des ancres existantes bloquerait chaque réimport. Les graphes suivants ont besoin de leurs ancres et dépendances d'abord. Les ids déterministes rendent la relance sûre.
- **Rejeté.** Tout soumettre et attendre (les graphes suivants échoueraient sur des ancres manquantes).
- **Pour vous.** Un import qui crée des ancres nouvelles demande votre intervention de relecteur au milieu du processus, puis une relance. `import --dry-run` ne valide qu'un lot de 5 000 à la fois (partie 2).
- **Références.** DESIGN 9 ; VISION 4.4 ; M6.

### Les états `derived` et `orphaned` ne peuvent pas être transportés par une soumission : l'import les liste et se refuse sans accord explicite

- **Décision.** L'export écrit une ligne `link_state` pour chaque lien `derived` ou `orphaned` et chaque lien dont une extrémité est retirée. La ligne donne les états des extrémités, les causes, `derived_to` par clé naturelle, et si le lien est rejoué comme un item. La ligne `end` compte ces lignes dans `link_states`. L'import les liste et refuse le fichier avant toute soumission, sauf si l'opérateur passe `--accept-link-state-loss` (`acceptLinkStateLoss` dans `importFile`/`importWith`). Avec l'option, les liens `derived` dont les extrémités sont actives arrivent intacts, et les liens vers une extrémité retirée n'arrivent pas : la cible ne conserve donc toujours pas l'état `derived` ou `orphaned`, et `list_gaps` sur la cible ne montre pas ces liens. `DESIGN.md` 9 et 11.2 et le README décrivent cela.
- **Pourquoi.** Restaurer `link_state=derived` sur la cible demande un changement du noyau : `ImportedOrigin` devrait porter des champs d'état d'extrémité, `LINK_STATE_CAUSES` une cause `imported`, et l'instruction de M4 devrait les honorer. `server/src/contract` est figé et les changements passent par l'orchestrateur. L'autre correctif suggéré par la revue, refuser tant que l'opérateur n'a pas reconnu la perte, tient dans M6 et répond à `VISION.md` 4.3 (« ni effacé ni raccroché en silence ») du côté de l'opérateur.
- **Rejeté.** Porter les états sous `origin` et faire restaurer `derived` par l'instruction : c'est le correctif complet mais il change le contrat figé ; l'agent le signale à l'orchestrateur ; exporter l'extrémité retirée comme nœud de substitution dans le graphe du lien (l'ontologie du lien n'autorise pas toujours ce type de nœud, et cela mettrait des nœuds inventés dans un graphe) ; abandonner les liens `derived` à l'import (perd plus que de les écrire intacts après avoir prévenu l'opérateur).
- **Pour vous.** Un transfert local vers hub d'un graphe qui a des liens `derived` ou `orphaned` en perd l'état, à moins d'une évolution du noyau. C'est le principal écart restant entre l'import et `VISION.md` 4.3. Décision à prendre : faire ou non la modification du contrat.
- **Références.** DESIGN 9 et 11.2 ; VISION 4.3 ; correction « vision-04 » de la revue.

### Le format `kanopai-export/1` gagne un type de ligne et un compteur obligatoire

- **Décision.** `kanopai-export/1` gagne le type de ligne `link_state` et un compteur obligatoire `link_states` dans la ligne `end`. `scanExport` refuse un fichier dont le compteur ne correspond pas.
- **Pourquoi.** Le champ est optionnel dans les appels, donc les appelants existants compilent encore. Aucun fichier d'export de l'ancien format n'existe hors des tests ; un compteur obligatoire ne gêne personne et détecte les fichiers coupés ou édités à la main.
- **Rejeté.** Une nouvelle version `kanopai-export/2` : inutile puisqu'aucun fichier de l'ancien format n'est en usage.
- **Pour vous.** Un export produit avant cette modification, s'il en existe un, ne se réimporte pas tel quel.
- **Références.** DESIGN 9 ; correction « vision-05 » de la revue.

### Réimporter un graphe en delta pur n'est pas un no-op strict

- **Décision.** Pour les graphes dont l'ontologie remplace (`replace: graph`), un second import est un no-op (éléments réaffirmés ou inchangés). Pour un graphe en delta pur (`replace: none`, par exemple `governance`), le second import dépose une nouvelle evidence partagée par entrée de catalogue, et ses éléments comptent comme mis à jour (evidence ajoutée) ; rien n'est créé, retiré ou ressuscité. `DESIGN.md` 9 le dit.
- **Pourquoi.** Les ids d'evidence partagée dérivent de l'id de la soumission (`DESIGN.md` 4.1), donc une re-soumission en delta pur ajoute de l'evidence ; elle s'accumule par construction (`VISION.md` 3.3). Le test d'intégration de M6 confirme le no-op pour le graphe technique.
- **Rejeté.** Dériver les ids d'evidence importée de l'instance source et de la clé d'origine : change `evidenceId` (M1) et le format de delta à la dernière étape.
- **Pour vous.** Réimporter `governance` fait grossir le graphe d'evidence même si rien d'autre ne change, et le `diff_hash` n'est pas vide.
- **Références.** DESIGN 4.1 et 9 ; VISION 3.3 ; M4 et intégration.

### Une contradiction est symétrique (D40)

- **Décision.** Les deux extrémités d'un lien `CONTRADICTS` actif et non infirmé ont le statut `contradiction`.
- **Pourquoi.** « A et B ne peuvent pas être vrais ensemble » est symétrique, alors que `VISION.md` 6.4 dit qu'un lien `contradicts` vise l'élément.
- **Rejeté.** Ne marquer que la cible.
- **Pour vous.** Contredire un élément fait passer aussi l'élément qui contredit à `contradiction`. Un élément qui en contredit un autre en subit donc l'effet.
- **Références.** DESIGN 4.4 ; VISION 6.4.

### Les plafonds « fragile » et « couverture partielle » suivent une seule règle (D11)

- **Décision.** Un lien dont l'état propre est `derived` ou `orphaned`, et un nœud qui est l'extrémité d'un lien actif de son propre graphe dans cet état, sont plafonnés à `hypothesis` (statut `to_confirm`). Un lien dont une extrémité est dans un autre graphe de couverture `partial`, et ses nœuds extrémités du graphe propre, sont plafonnés à `asserted` et ne deviennent jamais `to_confirm`. Les liens internes à un graphe ne comptent jamais pour ce plafond ; la propagation fait un saut. `Explanation.caps` liste un plafond dès que sa condition est vraie, même si le niveau était déjà plus bas ; le drapeau `fragile` ne compte que pour un nœud et `link_state` que pour un lien.
- **Pourquoi.** « S'appuie sur » est lu comme les liens du graphe propre du nœud, à l'une ou l'autre extrémité : dans `VISION.md` 6.6 la règle est la cible d'une méthode `implements`. Un changement d'extrémité fait de l'affirmation une question. La couverture partielle signifie incomplète, non fausse. Une règle remplace trois règles incohérentes.
- **Rejeté.** Fragile plafonné à `asserted` (candidat `simplicity`), partiel plafonné à `hypothesis` y compris pour les liens internes (candidat `scale`), propagation transitive ; ne lister un plafond que s'il a réellement abaissé le niveau (le niveau pourrait être relevé par une nouvelle evidence alors qu'un plafond le borne encore) ; appliquer les deux faits à tous les éléments, comme l'esquisse de 4.4 (un bogue en amont qui poserait un fait sur le mauvais type changerait un statut en silence).
- **Pour vous.** C'est l'interprétation de `VISION.md` 6.6 qui détermine ce qui devient `to_confirm` après une réindexation. `VISION.md` 14 note que la calibration des plafonds reste à mesurer sur des patrimoines réels.
- **Références.** DESIGN 4.3 et 4.4 ; VISION 6.3, 6.6 et 14 ; M1.

### Les familles `contract` et `document` sont acceptées telles que déclarées (D13)

- **Décision.** Une famille d'evidence n'est vérifiée (résolue) que si un type de nœud chargé la liste dans `resolves_evidence`. Avec ce catalogue, `code` et `configuration` se résolvent ; `contract` et `document` sont gardées telles que déclarées.
- **Pourquoi.** `VISION.md` 6.2 applique la règle « dès qu'un graphe porte ces objets ».
- **Rejeté.** Rétrograder en `inference` tout ce qui ne peut pas être résolu, ce qui punirait les producteurs pour ce que l'indexeur ne couvre pas.
- **Pour vous.** Une affirmation qui cite un contrat ou un document est crue sur déclaration tant qu'aucune ontologie ne sait les résoudre. La confiance n'y est donc pas vérifiée.
- **Références.** DESIGN 4.2 ; VISION 6.2.


---

# Partie 2. Ce qui a été différé

Cette partie liste ce qui n'a pas été fait, avec la raison, et ce qui reste ouvert. Elle commence par les points qui ont été différés puis réglés, pour qu'on ne les cherche pas.

## 2.1 Différé au départ, réglé depuis

- Les tests d'intégration et le test d'échelle n'avaient pas pu être lancés pendant l'écriture des modules (pas de conteneur autorisé). Ils ont été lancés à l'intégration : 83 tests d'intégration réussis sur Neo4j 5.26.30, et `pnpm test:scale` réussi (600 194 éléments : première charge en 10,4 s d'instruction et 66,4 s d'apply ; réindexation en 31,9 s d'instruction et 1,4 s d'apply ; pic de tas 457 Mo sous le plafond de 768 Mo).
- Le critère « `node server/src/main.ts serve` démarre et `/health` répond 200 » et l'image des conteneurs ont été vérifiés au run de bout en bout.
- `docs/measurements/ingestion.md`, qui n'était qu'un emplacement, contient les mesures ci-dessus.
- Les doubles de test de M1 et M2 dans M4 (`doubles.ts`, `fake-core.ts`, `fake-ontology.ts`) ont été supprimés après la fusion.
- Un apply qui échoue laissait le graphe en état `applying` sans réparation : corrigé (partie 1.3).
- Une soumission en delta qui retire plus de 5 000 liens n'excluait pas ces liens de la sonde de complétude : corrigé (partie 1.2).
- Les lectures de soumissions `lastReplaceSubmission` et `listSubmissionRecords` tournaient sur le driver d'écriture : corrigé à l'intégration. Les deux autres (`get_submission`, `get_submission_diff`) y tournent encore, voir 2.4.

## 2.2 Ce qui n'est pas fait et reste ouvert

**Conception et modèle**

- **Compaction des tombeaux** (D02). Les éléments retirés ne sont jamais supprimés. Le design estime à environ 1 900 tombeaux par révision réelle de pilot, donc la croissance est lente ; la compaction des tombeaux sans lien entrant d'un autre graphe est différée (DESIGN 13.1 et 13.2).
- **Synchronisation incrémentale local/hub, canaux de notification autres que `list_notifications`, opération de fusion d'ancres au-delà du lien `same_anchor`, proxy Bolt en lecture seule** (DESIGN 13.2). Le proxy est le critère de sortie de D18.
- **Rattachement de la surcharge décalée** (0,008 %) : hacher la liste des paramètres lue dans la source (DESIGN 13.2).
- **Renommage plus déplacement qui change aussi le nom qualifié** : le lien reste `orphaned` (DESIGN 13.2).
- **Calibration du seuil de confiance de 0,6** une fois qu'un responsable aura vu un vrai diff de pilot (DESIGN 13.2 ; VISION 14, calibrage des plafonds).
- **Couverture partielle déclarée par fichier** et non par graphe (DESIGN 13.2).
- **Lecture seule du read layer** : voir D18 en partie 1.8.
- **Contrainte `node_has_anchor_ref`** : la recherche de l'ancre dans le graphe `anchors` n'a pas de hint, elle s'appuie sur l'index d'unicité `node_key`. Aucune ontologie livrée ne l'utilise et le test de plans sur une contrainte synthétique n'a pas trouvé de scan.
- **Contraintes de cardinalité `many`** : `validateHeader` ne contrôle que la syntaxe de l'id du graphe, car `DESIGN.md` ne dit pas comment ces ids sont formés ; aucune ontologie livrée n'utilise `many` (M2).
- **Classes de relations des contraintes** : `ConstraintDef` ne porte pas les classes des types de lien, donc la contrainte `link_target_resolved_or_gap` s'écrit en une union de dix branches ; une propriété `classes` facultative la simplifierait (interface figée, M2).
- **`violations_before` toujours `null`** dans `CompletenessEvaluator.finish` et dans `get_completeness` : la comparaison avant et après appartient au diff de soumission (M2, M5).
- **Complétude d'un delta et liens retirés par la même soumission** : M2 signalait que l'évaluateur connaît les ids retirés mais pas quel lien satisfaisait quel nœud. La sonde de M4 par comptage soustrait désormais les liens retirés, mais aucun test dédié à ce cas n'est rapporté.

**Soumissions, droits, sécurité**

- **Arbitrage d'une evidence partagée** : l'`overrules` sur une evidence de catalogue est ignoré avec un avertissement `ignored`. Il faudrait une opération d'arbitrage dédiée à une evidence partagée, avec son rayon d'effet (M4, intégration).
- **Réparation d'un graphe à demi appliqué** : l'état du graphe est remis à `active` mais aucune commande ne répare les éléments déjà écrits (M4).
- **Un steward peut réécrire directement une proposition** de `governance` : c'est une convention, pas une règle appliquée (partie 1.3).
- **Auto-approbation** : voir `security-self-approval` en 2.4.
- **Sécurité des valeurs par défaut du compose** : voir `security-config-dev-defaults` et partie 1.7.

**Import et export**

- **Les états `derived` et `orphaned` ne sont pas transportés** par un import ; l'opérateur doit l'accepter (partie 1.8). La restauration demande une modification du contrat figé.
- **Un `unresolved_anchor` exporté échoue à la validation à l'import** (attribut obligatoire `anchor_type` manquant), parce que le nom d'attribut est réservé (partie 1.1). Problème de M6, non corrigé.
- **`kanopai import --dry-run`** valide chaque lot de 5 000 items séparément : un lien dont l'extrémité est dans un autre lot peut être signalé inconnu. Une validation multi-lot demande une opération côté serveur que les 30 outils n'ont pas (M6).

**Producteur et outillage**

- **Repli CodeGraph 1.6.0** : l'argument de build `CODEGRAPH_VERSION=1.6.0` n'est pas implémenté ; l'adaptateur refuse le schéma 9 et l'extraction 25 et sort en 4 (M7, D20).
- **`producers/codegraph/test/producer.itest.ts` avec un vrai binaire CodeGraph 1.6.2** n'a pas été lancé (`CODEGRAPH_BIN` non défini ; l'hôte a 1.6.0). Il soumet alors l'index committé de 33 fichiers. L'exécution de CodeGraph 1.6.2 a bien eu lieu dans l'image du producteur lors du run de bout en bout.
- **Coût d'écriture des 34 index ajoutés** : `pnpm test:scale` n'a pas été relancé depuis (partie 1.1).
- **Premier chargement de pilot sans perturbation** : jamais remesuré (partie 1.6).
- **Test automatique de la liaison des ports du compose** : absent (partie 1.7).
- **Non-optimisation de l'apply** : `CREATE` plutôt que `MERGE` pour un graphe neuf, lots plus gros ou moins d'index (M3) ; la borne de 10 minutes tient.
- **Test de volume du store à 600 000 éléments** : seulement sur demande (`KANOPAI_TEST_STORE_VOLUME`).

## 2.3 Constats de sévérité basse de la revue qui n'ont pas été corrigés

La revue a donné 26 constats corrigés, aucun n'étant écarté (c'est l'objet de nombreuses entrées de la partie 1), et 19 constats de sévérité basse qui ne l'ont pas été. Deux d'entre eux (`bugs-09` et `security-internal-error-leak`) décrivent le même défaut ; ils sont fusionnés ci-dessous, soit 18 entrées.

### Sécurité

- **`security-reader-user-admin-reset`** (M3, `server/src/store/schema.ts`). `ensureReaderUser` réinitialise le mot de passe du compte lecteur chaque fois qu'il ne s'authentifie pas, sans vérifier que `KANOPAI_READER_USER` diffère du compte admin. Avec `KANOPAI_READER_USER=neo4j` (erreur de configuration plausible), chaque démarrage remplace le mot de passe admin par celui du lecteur, le driver d'écriture casse à la reconnexion, et le compte admin partage le mot de passe publié dans la documentation de `describe_contract`. La réinitialisation silencieuse annule aussi toute rotation de mot de passe faite directement dans Neo4j. *Correctif proposé* : refuser `readerUser === store.user`, et échouer explicitement plutôt qu'exécuter `ALTER USER` quand le mot de passe lecteur ne correspond pas.
- **`security-config-dev-defaults`** (M6, `server/src/mcp/config.ts`). `loadServerConfig` retombe sur `kanopai-dev-neo4j`, `kanopai-dev-reader` et `compose/config/principals.yaml` (steward avec `graphs` et `anchors` à `*`) si une variable manque, sans journal. Un `pnpm kanopai serve` sur un vrai hub qui oublie une variable démarre avec les secrets et les droits de dev. *Correctif proposé* : n'utiliser ces valeurs que sous un drapeau explicite (`KANOPAI_DEV=1`, posé par le compose), sinon exiger les variables ou au moins journaliser un avertissement.
- **`security-self-approval`** (M4, `server/src/submission/service.ts`). `review()` ne compare pas `p.id` à `rec.principal` : un steward approuve ses propres soumissions `anchors`, et une personne de l'équipe propriétaire, par exemple `operator` sur `technical/pilot`, approuve sa propre soumission qui casse ou contredit. La revue obligatoire n'apporte alors pas de second regard. `DESIGN.md` 5.11 présente l'auto-approbation comme une convention du seed de dev seulement (D16). *Correctif proposé* : refuser `approve` quand `p.id === rec.principal`, sauf pour le seed (drapeau explicite), ou au moins enregistrer et afficher les auto-approbations.
- **`security-id-team-namespace`** (M1, `server/src/core/principals.ts`). Les ids de principals et les ids d'équipes partagent un espace de noms sans contrôle. `canReview` accepte `p.id === graph.owner`, les propriétaires étant des ids d'équipes ; `listNotifications` filtre par `[id, team, role:*]` ; `acts_for` mélange personnes et équipes. Une personne `team-pilot` déclarée dans l'équipe `x` relirait tous les graphes dont le propriétaire est `team-pilot` et lirait sa boîte. *Correctif proposé* : refuser dans `parseDetailed` un id de principal égal au nom d'une équipe utilisée par un autre principal, et contrôler `on_behalf_of` par type.
- **`security-submission-id-format`** (M6, `server/src/mcp/schemas.ts`). `submission_id` est `z.string().min(1)` et `SubmissionDir` l'ajoute directement au chemin `<dataDir>/submissions/<id>`. Aujourd'hui chaque chemin MCP appelle d'abord `mustGet`, donc un id comme `../../x` répond `NOT_FOUND` ; la seule protection est cet ordre d'appel et l'hypothèse que le store ne contient jamais un tel id. *Correctif proposé* : valider l'id contre `^s-\d{8}T\d{6}Z-[0-9a-f]+$` dans le schéma zod et dans le constructeur de `SubmissionDir`.
- **Fuite des messages d'erreur internes** (`bugs-09` et `security-internal-error-leak`, M6, `server/src/mcp/errors.ts`). `toolErrorOf` met les 500 premiers caractères de toute erreur sans code dans la réponse (`Unexpected server error: ...`). Les messages du driver Neo4j, des fragments de Cypher, des chemins sous `KANOPAI_DATA` (par exemple `ENOENT .../submissions/<id>/plan/graph.json`), « cannot connect to Neo4j at <uri> as <user> » et `patchSubmission: submission X does not exist` arrivent à tout principal authentifié. Le `toToolError` de M1 garde pourtant les détails dans le journal (partie 3). *Correctif proposé* : renvoyer le message `INTERNAL` fixe, avec un identifiant de corrélation, et garder le détail dans le journal.
- **`security-staging-quota`** (M4, `server/src/submission/service.ts`). Aucun quota sur les soumissions ouvertes ni sur les octets stagés par principal. Tout principal authentifié, y compris le lecteur avec `write {graphs: [], anchors: []}`, peut ouvrir des soumissions evidence-only sur tout graphe existant et y ajouter jusqu'à 8 Mo par partie et 2 000 000 d'items, sans jamais les fermer. Les parts ne sont supprimées qu'à l'état terminal, donc elles restent sur disque pour toujours et peuvent remplir `KANOPAI_DATA`. *Correctif proposé* : limiter les soumissions ouvertes par principal, plafonner les octets stagés par soumission, expirer les soumissions ouvertes inactives (les marquer `withdrawn` et nettoyer leurs fichiers).

### Robustesse et exactitude

- **`vision-08`** (M4, `server/src/store/submissions.ts`). `get_submission` et `get_submission_diff` lisent par `mustGet`, donc `getSubmission` et `readKernel`, le driver d'écriture admin, alors que `DESIGN.md` 6.1 et 7 veulent que chaque lecture MCP bornée passe par `kanopai_reader`. *Correctif proposé* : une variante `readLayer` de `getSubmission` pour les handlers `get` et `diffSection`, en gardant `readKernel` pour la file et les transitions.
- **`vision-09`** (M4, `server/src/submission/instruct.ts`). L'indicateur `overruled` d'un lien `contradicts` ne se remet jamais à zéro : il vaut `bool(exp.overruled) || freshHumanContrary`. Une fois posé, il reste vrai même si l'evidence humaine d'arbitrage est infirmée plus tard, si bien que le lien `CONTRADICTS` ne contamine plus jamais ses extrémités. `DESIGN.md` 4.6 demande une evidence humaine effective non infirmée de polarité `contradicts`. *Correctif proposé* : recalculer `overruled` à partir des faits courants seulement.
- **`bugs-08`** (M4, `instruct.ts`). L'instruction plante quand une migration d'ontologie supprime le type d'un nœud retiré que touche un lien étranger : `classifyForeign` appelle `fallbackKeyHashes` avec le type stocké contre la nouvelle ontologie, `typeDef` lève une erreur `VALIDATION_FAILED` que rien n'attrape en passe 3, et la soumission passe en `failed` au lieu de classer le lien `orphaned`. *Correctif proposé* : utiliser la version d'ontologie propre à l'extrémité, ou traiter un type inconnu comme n'ayant pas de clé de repli.
- **`bugs-10`** (M4, `server/src/submission/staging.ts`). `NdjsonWriter` n'attache d'écouteur `error` à son flux qu'à la fermeture. Une erreur d'écriture (disque plein, `ENOSPC`) pendant l'instruction émet `error` sans écouteur : exception non attrapée qui tue le serveur, ou attente de `drain` qui ne se résout jamais. Au redémarrage, `resume()` instruit la même soumission et peut replanter. *Correctif proposé* : attacher l'écouteur à la création du flux et rejeter les appels suivants avec l'erreur.
- **`bugs-11`** (M7, `producers/codegraph/src/mapping.ts`). Les noms non résolus de plus de 512 caractères sont raccourcis par un hash, mais les clés de symboles `<kind>:<file_path>#<qualified_name>[~n]` sont émises telles quelles. Le serveur rejette les clés de plus de `LIMITS.naturalKeyLength` (2 048) avec `key_too_long`, et toute erreur rend la soumission invalide (validation stricte) : un seul nom qualifié de template ou de lambda trop long bloque toute la réindexation. La vérification de la table des clés ne le détecte pas. *Correctif proposé* : appliquer la même troncature plus hash aux clés de symboles, ou sortir en 4 avec un message clair.

### Performance

- **`performance-diff-section-offset-paging`** (M4, `staging.ts`). `readPage` parse en JSON chaque ligne du NDJSON, y compris les `offset` lignes sautées, à chaque page. Les sections `retired`, `status_transitions` ou `impacts` d'un gros re-index (par exemple les 27 000 arêtes retirées par une montée de version de CodeGraph) coûtent donc O(n²/500). *Correctif proposé* : curseur en octets et lecture avec `createReadStream({start})`, ou compter les lignes sautées sans les parser.
- **`performance-plan-rescan-parse`** (M4, `instruct.ts`). Dès qu'un seul élément stagé est dépendant (nœud ressuscité ou déjà fragile), `readPlanRows` parse toutes les lignes de `nodes.ndjson` et de chaque `links-<class>.ndjson`, soit plusieurs centaines de Mo au premier chargement de pilot, et garde en mémoire les lignes complètes des dépendants. `newInlineFacts` parcourt de même tout `evidence.ndjson`. Ce sont des passes CPU de plusieurs secondes ajoutées à une instruction dont le budget est d'une minute. *Correctif proposé* : tester le préfixe `{"id":"<id>"` avant de parser, ou relever les offsets pendant les passes 1 et 2.
- **`performance-contradicts-n-plus-1`** (M4, `instruct.ts`). `dependentBatch` ouvre une session et un aller-retour Bolt par nœud extrémité d'un lien `contradicts` stagé, retiré ou contredit. Un graphe fonctionnel qui soumet quelques milliers de liens `contradicts` déclenche des milliers de requêtes séquentielles, au lieu des lots de 5 000 utilisés ailleurs. *Correctif proposé* : une requête `UNWIND` par lots de `lookupBatch`.
- **`performance-retire-explicit-unbatched`** (M4, `instruct.ts`). `retireExplicit` charge d'un coup les propriétés complètes de tous les `remove` dans une seule transaction de lecture, et `removeItems` garde l'objet `Staged` complet de chaque `remove`. Une soumission pouvant compter 2 000 000 d'items, une soumission faite surtout de `remove` dépasse nettement la borne mémoire de `DESIGN.md` 5.4. *Correctif proposé* : boucler par lots de `lookupBatch` et ne garder que `{seq, index, id}`.
- **`performance-completeness-evaluator-memory`** (M2, `server/src/ontology/completeness.ts`). Pour `node_has_link_of_class`, `observeNode` retient une `Map` id vers clé naturelle de tous les symboles (environ 106 000 sur pilot, clés de 80 à 120 caractères) et `observeLink` ajoute toutes les cibles de `contains` (environ 116 000 ids) : environ 30 Mo proportionnels à la soumission, en plus de `stagedIds` et `nodeTypes`, alors que `DESIGN.md` 5.4 les donne comme seules structures. Cette marge se prend sur un tas de 768 Mo que les lots de lookup se partagent déjà. *Correctif proposé* : ne garder que les ids et retrouver les clés des 20 éléments de l'échantillon à la fin.
- **`performance-read-hints-and-plan-test`** (M5, `server/src/read/api.ts`). `listNotifications` et `eventsAfter` interrogent `:Event` sans `USING INDEX SEEK`, alors que le nombre d'`Event` croît à chaque apply et que `DESIGN.md` 2.3 exige un hint parce que les plans basculent sur statistiques périmées. Le test de plans du read layer (`server/test/read/read.itest.ts`) ne refuse que `AllNodesScan` et `NodeByLabelScan` et accepte `ProcedureCall` ; `RelationshipTypeScan`, `AllRelationshipsScan` et `IndexScan`, que `store/explain.itest.ts` interdit, passent donc pour les lectures MCP. *Correctif proposé* : hints sur `ev:Event(audience, at)` et `ev:Event(element_id, at)`, et la regex `FORBIDDEN` du store dans `read.itest`.


---

# Partie 3. Autres décisions

Ces décisions n'ont pas été marquées `attention`. Elles sont données en une ou deux phrases ; le détail et les alternatives sont dans les sorties des agents et dans `docs/DESIGN.md`. Les décisions déjà décrites en partie 1 ne sont pas répétées, sauf pour renvoyer vers elles.

## 3.1 Conception (D01 à D49)

- **Identifiants déterministes (D01).** Id de nœud `n-` plus 24 hexadécimaux de sha256 de `graph_id`, NUL, `natural_key` ; id de lien `l-<classe>-` plus 24 hexadécimaux ; les ids d'evidence et d'événement sont déterministes aussi. Pas de table de correspondance, les liens résolvent leurs extrémités sans requête, l'export et l'import sont idempotents, et un symbole qui revient ressuscite le même élément. Rejeté : des ids ULID ou UUIDv7 avec recherche par (graphe, clé).
- **Tombeaux, jamais de suppression (D02).** Un élément retiré a `retired = true` et n'est jamais supprimé physiquement. Une relation Neo4j ne peut pas survivre à son nœud : supprimer un nœud supprimerait en silence des liens d'autres graphes (`VISION.md` 3.3 et 4.3). Rejeté : `DETACH DELETE` quand aucun lien étranger ne reste (candidat `scale`).
- **Réaffirmation plutôt que réécriture (D06).** Sous un remplacement, un élément inchangé qui ne cite que de l'evidence partagée est compté comme réaffirmé et non écrit ; décrit avec l'evidence en partie 1.2.
- **Pas d'événement de création (D07).** La création se lit dans les champs d'origine de l'élément et dans sa soumission ; `get_history` fabrique une première entrée « created ». Évite 661 000 événements au premier run de CodeGraph.
- **Transport MCP sans état (D19).** Un `McpServer` et un `StreamableHTTPServerTransport` neufs par POST ; le principal authentifié est capturé dans une fermeture ; le HTTP 401 est renvoyé avant le MCP. Pas de magasin de sessions, les redémarrages sont invisibles, les opérations longues s'interrogent. Rejeté : des sessions, ou `req.auth` avec `authInfo`.
- **Les soumissions sans revue sont instruites et appliquées dans un seul job (D33).** Rien ne peut être appliqué entre l'instruction et l'apply, ce qui règle l'auto-approbation périmée derrière une autre soumission.
- **Mémoire de Neo4j (D35).** Tas de 512 Mo à 1 Go, page cache de 512 Mo, transaction maximale 256 Mo et totale 512 Mo, rétention des journaux de transaction de 2 fichiers de 128 Mo, `ExitOnOutOfMemoryError`, pas de `mem_limit` sur les conteneurs. Une transaction de 100 000 lignes a débordé un tas de 512 Mo ; un `mem_limit` de 2 Go invite à un arrêt par OOM.
- **Ids de graphe (D36).** Ils suivent l'`id_pattern` de l'ontologie : `technical/<slug d'application>` ; `anchors` et `governance` pour les graphes uniques.
- **Notifications comme événements (D37).** Un événement par audience (équipe ou principal), lus par `list_notifications` : `auto_approved`, `review_requested`, `applied`, `rejected`, `impacted_by`, `reinstructed`. Ni mail ni webhook. Détail en partie 1.3.
- **Extrémités de lien immuables (D41).** Un `upsert_link` dont l'id existe avec d'autres extrémités est l'erreur `link_endpoints_changed` : deux relations ne peuvent pas partager un id et le modèle de tombeaux n'a pas de suppression.
- **Un upsert porte l'état complet (D43).** L'apply écrit toute la carte de propriétés (`SET n = props`), si bien que les attributs omis par une re-soumission disparaissent ; l'instruction préserve les champs d'origine.
- **Contrat partagé et stubs créés par le scaffold (D44).** Le scaffold écrit `server/src/contract` (`vocabulary.ts`, `types.ts`) tel quel et un `index.ts` compilant pour chaque interface de module, afin que sept agents travaillent en parallèle contre des signatures typées. Rejeté : un `types.ts` appartenant à M1 (M1 deviendrait un goulot au jour 0).
- **Isolation des tests d'intégration (D45).** Les fichiers d'intégration tournent à la suite, chacun appelant `resetDb()` sur la base Community unique, parce que les graphes `anchors` et `governance` ont des ids fixes.
- **Codes d'erreur et hints (D46).** Codes en majuscules avec hint par défaut ; voir partie 1.4.
- **Parcours en largeur (D48).** `traverse` fait une requête indexée par saut avec un `LIMIT` par saut. Un motif de longueur variable sur 350 000 liens `DEPENDS_ON` peut exploser, et les nœuds hubs ont 25 000 liens.
- **Test de fumée dans le paquet du producteur (D49).** `producers/codegraph/src/smoke.ts` (`pnpm smoke`) lance 13 vérifications contre le compose et écrit `docs/measurements/smoke-pilot.md`. Rejeté : `scripts/smoke.ts` à la racine, qui demanderait des dépendances d'exécution à la racine.
- **Approbation liée au `diff_hash` (D32)** et **producteur qui déclare des renommages (D28)** : voir parties 1.3 et 1.2.

## 3.2 Mesure sur l'index CodeGraph

- **Liens techniques clés par couple d'extrémités et type d'arête.** Un lien technique est (clé source, clé cible, type d'arête CodeGraph) ; les occurrences répétées (lignes d'appel) deviennent attributs ou citations. L'identité d'une arête CodeGraph inclut ligne et colonne, et son `edges.id` est un compteur : aucun n'est stable. La fusion donne 340 519 liens pour 505 831 arêtes (`calls` : 351 900 vers 188 038).
- **Contraintes d'emballage.** Image Debian-slim (glibc), installation avec les dépendances optionnelles, `DO_NOT_TRACK=1`, premier index par `codegraph init -y`.
- **Métadonnées d'arête et extrémités atypiques.** `confidence` et `resolvedBy` sont portés dans l'evidence. La confiance va de 0,3 à 0,95 ; 30 543 arêtes sont à 0,4, 108 `resolvedBy fuzzy`, 500 appels `heuristic` ; les métadonnées sont `NULL` sur 115 400 arêtes d'extraction. CodeGraph 1.6.0 émet aussi `extends` d'une classe vers une méthode (871) et `calls` d'une méthode vers un `type_alias` (1 842).
- **Encodage et fichiers non lus.** Les fichiers `size_exceeded` (plus de 1 Mo) et sans nœud sont des manques « format non lu ». U+FFFD est accepté dans les docstrings et signatures : 3 280 des 7 135 fichiers sources sont en Latin-1, lus en UTF-8 par CodeGraph, sans effet sur les noms mais 5 811 docstrings et 22 signatures contiennent U+FFFD.
- **`codebasetest` est une révision plus récente que l'index existant de pilot.** 369 fichiers diffèrent, 11 retirés, 23 ajoutés, 2 renommés en changeant seulement la casse, par rapport à l'index du 11 septembre. La mesure sur du code identique a été refaite avec deux runs sur `codebasetest`.

## 3.3 Scaffold

- **Stubs générés par script** : les stubs ont été générés par script depuis les blocs de `DESIGN.md` 11.2 puis formatés par Biome, les paramètres préfixés par `_` pour le lint ; les constantes sont des `= undefined as never`, y compris `TEST_NEO4J_IMAGE` et `SUPPORTED`, les valeurs revenant aux propriétaires de modules.
- **Fichiers d'entrée.** `server/src/cli/main.ts` et `producers/codegraph/src/main.ts` commencent par un shebang et sont exécutables (ce sont des bins) ; `server/src/main.ts` lance `runCli(['serve'])`.
- **Noms et versions de paquets.** Racine `kanopai` ; `@kanopai/server` et `@kanopai/producer-codegraph` en version 0.1.0 ; seule la racine a des `devDependencies`.
- **Ni Neo4j ni podman pendant le scaffold** (sept agents partagent une VM de 3,7 Go).

## 3.4 M1, noyau (`server/src/core/`)

- **Explication cohérente avec le statut stocké.** `explain()` re-dérive d'abord le cas de 4.4 depuis les faits ; si le statut stocké diffère, il choisit le cas correspondant à l'intérieur du statut stocké. Une vue ne doit jamais montrer un `status_rule` qui contredit son statut.
- **`NEXT_STEPS`.** Clés : `declared_gap`, `orphaned_link`, `contradiction`, `derived_link`, `fragile_node`, `lost_confirmation`, `asserted_partial`, `asserted`, `hypothesis`. `confirmed` n'a pas d'entrée, donc `next_step` est `null`. Les phrases sont celles du tableau de 4.4, avec `<reason>` remplacé par `gap_reason` (`other` si absent).
- **`endpointStateAfter`.** `retired` d'abord (déclaré, puis repli, puis `orphaned` ou supprimé) ; ensuite `revived` (`derived` ou `intact`, cause `revived`) ; puis `form_changed` seul (`derived`, cause `form_changed`) ; sans drapeau, `intact` avec la cause `reaffirmed`. `revived` est avant `form_changed` parce qu'un nœud ressuscité porte `form_changed` au sens du tombeau.
- **`canonicalJson`.** Dans un tableau, `undefined` s'écrit `null` (positions gardées) ; dans un objet, la clé est omise ; `toJSON` est honoré ; `NaN`, `Infinity`, les cycles, un `undefined` de haut niveau, les fonctions, symboles et `bigint` lèvent `TypeError` ; les clés sont triées par unité UTF-16.
- **Normalisation de l'id d'une evidence inline.** Polarité par défaut `supports`, champs `undefined` retirés, `overrules` dédoublonné et trié puis retiré s'il est vide. Les ids partagé et inline hachent des enveloppes différentes pour ne jamais entrer en collision. Une cible écrite `{key}` et la même écrite `{key, graph: <graphe propre>}` donnent des ids différents.
- **Id d'événement.** `eventId` hache `[submission, element, kind, discriminator ?? null]`, si bien qu'un discriminant absent diffère de tout discriminant chaîne (un événement par audience).
- **`refToId`.** Chaque forme de référence est contrôlée : `{id}` doit être un id valide, `{anchor}` de la forme `<anchor_type>:<slug>`, `{key}` non vide ; une clé sans `link_type` désigne un nœud. Une `KanopaiError` de `linkClassOf` passe telle quelle ; toute autre erreur devient `INVALID_ARGUMENT`.
- **Fichier de principals.** Parsé par `yaml` (clés uniques) et validé par un schéma zod strict : champs inconnus refusés ; `roles`, `acts_for` et `write` vides par défaut (moindre privilège) ; `evidence_families` par défaut selon le kind ; exactement un de `api_key_env` ou `api_key_sha256` ; `api_key_sha256` en chaîne quotée de 64 hexadécimaux. Refus : ids dupliqués, deux principals de même clé, id réservé `kanopai`. Un `api_key_env` absent ou vide charge le principal, qui ne peut pas s'authentifier, avec un `console.warn` par principal dans `loadPrincipals`.
- **Droits.** `canWriteGraph` exige un glob de `write.graphs` pour le graphe et que chaque ancre de la portée du graphe plus `touchedAnchors` corresponde à un glob de `write.anchors` ; les règles `writers` et la règle evidence-only restent à l'appelant. `mayActFor` : un `on_behalf_of` absent est permis ; une personne ne nomme qu'elle-même et sa propre équipe ; un principal outil ou équipe ne nomme que des ids de sa liste `acts_for` (équipe propre comprise, que le fichier de dev liste explicitement).
- **Erreurs internes.** `toToolError` renvoie `INTERNAL` avec « Unexpected server error. » pour toute valeur qui n'est pas une `KanopaiError`, sans le message d'origine. M6 garde au contraire 500 caractères du message (partie 2).

## 3.5 M2, ontologies (`server/src/ontology/`)

- **Règles du loader en plus de `DESIGN.md` 3.1.** Rejet de : un `natural_key.example` qui ne correspond pas au motif, un motif invalide ; des `anchor_types` sur les types `inherit` ; autre chose que exactement un type d'ancre sur les types `self` ; des `anchor_types` manquants sur `required` et `optional` ; des valeurs sur des attributs non enum, des enums sans valeurs ; `max_length` sur un attribut non chaîne ; les clés inconnues à tout niveau ; une direction manquante sur `node_has_link_of_class` ; les ids de contrainte dupliqués et les cycles de groupes ; un `id_pattern` qui ne donne pas un id de graphe valide ; une ontologie qui déclare elle-même `unresolved_anchor`.
- **Une seule erreur de catalogue liste tout.** L'en-tête, chaque type de nœud, de lien et chaque contrainte sont validés séparément par zod, puis les références croisées ; les erreurs de syntaxe YAML sont rapportées à `ligne L, colonne C`.
- **`unresolved_anchor` dans le document servi.** Le type est ajouté à `Ontology.node_types` (`builtin: true`) et, sous sa forme YAML de 3.2, au document de `get_ontology`, sauf pour `anchors`. Les agents lisent `get_ontology` pour savoir quels types ils peuvent écrire.
- **Portée des extrémités.** `validateItem` rejette tôt : un renvoi vers un autre graphe quand le type de lien ne déclare que des extrémités nues, une ref `{anchor}` sans extrémité `anchors/<type>` compatible, les refs vers des liens. `checkEndpoint` (passe 2) applique la règle complète. Un `endpoint.ontology` peut être un nom ou `nom@version`.
- **Valeurs d'attributs.** `integer` : entier sûr ; `number` : nombre fini ; `date` : ISO 8601 que `Date.parse` accepte ; `string[]` : `max_length` par élément ; `text` : `max_length` ou `LIMITS.textLength` (100 000) ; chaîne déclarée sans `max_length` : pas de limite.
- **`anchor_ref` refusé sur les types `inherit` et `self`** (`anchor_ref_not_allowed`) : un nœud d'ancre est l'ancre, il ne la référence pas.
- **Versions.** `MAJEUR.MINEUR.CORRECTIF` comparées numériquement, sans prérelease. `Catalog.get` sans version renvoie la dernière publiée, ou la dernière dépréciée s'il n'y en a pas. Une extrémité inter-ontologie se résout contre la dernière version. La résolvabilité des familles est globale au catalogue.
- **Hashs et labels.** `formHash` = `stableHash({type, form: attributs de forme présents, anchor_ref: anchorRef ?? null})` ; `contentHash` exclut evidence et origin ; `fallbackKeyHashes` = `stableHash({type, key_index, values})` ou chaîne vide si une valeur manque ; `labelKey` = NFKC, minuscules, espaces réduits ; `labelOf` prend le label, puis la valeur de `label_attribute`, puis la clé. Les `previous_keys` sont triées car c'est un ensemble.
- **Forme de `completenessCypher`.** Les contraintes de nœud utilisent `UNWIND $types AS t MATCH (n:Node) WHERE n.graph_id = $graphId AND n.type = t AND n.retired = false` (une égalité par type sur `node_graph_type`) ; `node_has_attribute` traite `null`, `''` et `[]` comme absents ; `link_target_resolved_or_gap` fait une union d'une branche par type de relation ; l'échantillon utilise `LIMIT toInteger($sampleLimit)` car le driver JS envoie des flottants.
- **`checkDraft`** utilise le même loader sans les contrôles de dossier et de nom de fichier, ne lève jamais d'exception, y compris sur du texte non YAML.
- **Evidence partagée avec cible d'élément signalée deux fois** (au header, puis à chaque item qui la cite) pour que M4 puisse refuser avant d'ajouter des items.
- **Tests de M2.** Un shim (`core-shim.ts`) enveloppait le stub de M1 tant qu'il n'était pas fusionné (devenu transparent) ; un extrait de `dist/types.d.ts` de CodeGraph 1.6.2, copié du cache npm local (sans téléchargement), sert de fixture. `DESIGN.md` 3.4 citait `lib/dist/types.d.ts` ; le fichier publié est `dist/types.d.ts` (corrigé à l'intégration).

## 3.6 M3, store (`server/src/store/`)

- **Hint `USING INDEX SEEK` sur toute requête** du noyau qui lit ou apparie par propriété, sans libeller les extrémités des motifs de relation. Observé sur 5.26.30 : avec des statistiques périmées, la même requête est planifiée tantôt en recherche, tantôt en `NodeByLabelScan`, tantôt en scan d'index par ligne ; ce dernier plan, mis en cache pendant un apply de 661 000 éléments, rescannerait un index entier à chaque lot de 2 000 lignes. Le test `EXPLAIN` vérifie chaque requête capturée.
- **Entiers stockés comme entiers.** M3 convertit les entiers sûrs JavaScript en entiers Neo4j avant d'écrire, et `toPlain` les reconvertit. Sans cela `start_line`, `version` et les comptes seraient des flottants (`120.0`) et les `LIMIT` échoueraient.
- **Flux avec contrôle de débit du driver.** `streamScopeIds` et `streamForeignLinks` font une requête par classe et consomment avec l'itérateur asynchrone du driver (fetchSize 2 000) ; mémoire client constante (44 Mo de tas mesurés pour 600 000 ids). Rejeté : la pagination par id, quadratique.
- **Invariants d'écriture.** Chaque fonction d'écriture refuse plus de `LIMITS.writeBatch` lignes ; `writeLinks` échoue en bloc si une extrémité manque ; `finishApply` sur une soumission déjà appliquée ne change rien ; les lookups découpent eux-mêmes leurs entrées en lots de `LIMITS.lookupBatch`.
- **Erreurs du store** : `Error` simples (mappées en `INTERNAL`) ; les lookups renvoient `null` ou une absence plutôt que `NOT_FOUND`, décidé par M4 et M5 avec le contexte.

## 3.7 M4, soumissions (`server/src/submission/`)

- **Lectures du noyau hors interface de M3.** Les lectures dont M4 a besoin (détails d'evidence, `contradicts` excluant des liens, liens propres touchant des nœuds, sonde et comptage de complétude) sont des constantes Cypher dans `submission/cypher.ts`, lancées avec `store.runRead` par lots de `lookupBatch`. M3 pourrait les reprendre.
- **Notifications de l'apply.** `auto_approved`, `applied` et `impacted_by` sont construits depuis `plan/graph.json` et l'enregistrement de la soumission dans une étape d'apply `notify`, avec des ids d'événement déterministes ; `review_requested`, `rejected` et `reinstructed` sont écrits quand ils surviennent.
- **Horodatage de l'apply.** Le plan porte un marqueur pour `created_at`, `updated_at`, `at` et `last_replace_at` ; l'apply le remplace par un horodatage unique, enregistré dans `plan/apply-at.json` au premier démarrage et réutilisé à la reprise. Un élément entre dans le hub quand il est appliqué, pas instruit, et un plan peut attendre des jours une revue.
- **Nouvelles tentatives transitoires.** Un job qui échoue sur une erreur Neo4j transitoire (`TransientError`, `ServiceUnavailable`, `SessionExpired` ou erreur réessayable) est réessayé jusqu'à trois fois, après 1 s, 2 s et 4 s. Toute autre erreur marque la soumission `failed` avec le message et supprime ses parts et son plan. Rejeté : échouer tout de suite (une connexion perdue coûterait toute une réindexation) ; réessayer sans fin (la file se bloquerait).
- **Remplacement par ancres exact.** Sous un `replace_scope` d'ancres, les nœuds existants référencés comme extrémités ou cibles d'evidence voient leur `anchor_ref` chargé par `lookupElements`, utilisé pour la suppression, la réaffirmation et les compteurs `by_anchor`. `NodeBrief` n'a pas d'`anchor_ref` (contrat figé).
- **Test d'échelle sous le plafond réel.** `pnpm test:scale` ingère environ 600 000 éléments puis le même index, dans un processus enfant lancé avec `--max-old-space-size=768` ; le critère est que l'enfant finisse. Les pics `heapUsed` échantillonnés sont dans `docs/measurements/ingestion.md`. Un seuil sur `heapUsed` dans le worker Vitest serait fragile (déchets non collectés).
- **Ontologie de test `fixture_inventory`.** `server/test/catalog/fixture_inventory/1.0.0.yaml` (nœuds `component` ancrés facultativement, liens `uses` de classe `depends_on`, `replace: anchors`) couvre le remplacement par ancres, qu'aucune ontologie livrée n'autorise ; les tests du catalogue attendent 5 releases.
- **Retrait et droits.** Le retrait d'un élément exige les droits de l'écrire (ancre et rôle de `writers`) ; voir 3.12.

## 3.8 M5, lecture (`server/src/read/`)

- **Reprise d'une tentative précédente.** Les quatre commits existants de M5 ont été gardés après relecture ; un commit de correction ajoute que `get_history` laisse de côté les événements de notification (`ev.kind <> 'notification'`).
- **Tailles de page : refuser, jamais tronquer.** Un `limit` au-dessus du maximum de l'opération renvoie `LIMIT_EXCEEDED` ; un `limit` non entier ou inférieur à 1 renvoie `INVALID_ARGUMENT`. Défaut `min(LIMITS.pageDefault = 50, max)`, sauf `traverse` (budget de 500 éléments). `traverse` : profondeur au-dessus de 4 ou plus de 20 graphes renvoient `LIMIT_EXCEEDED`.
- **Budget et troncature de `traverse`.** Le budget compte les nœuds et liens renvoyés, pas le nœud de départ ; un nouveau nœud plus son lien coûte 2, un lien vers un nœud déjà vu coûte 1. Chaque requête de saut a `LIMIT budget restant + 1`. Les liens dont le graphe ou l'autre extrémité est hors de `graphs` (par défaut le graphe de départ et `anchors`) sont comptés dans `frontier` par graphe extérieur, non facturés au budget et non suivis. `truncated` est vrai quand un saut renvoie plus de lignes que le budget restant ou que le budget est épuisé ; les comptes de `frontier` sont alors des minorants. Un départ sur un lien est refusé (`INVALID_ARGUMENT`).
- **Pagination par segments.** Les lectures sur plusieurs requêtes (`list_gaps`, `search_existing`) paginent chaque segment par `id > $after ORDER BY id LIMIT k` ; le curseur porte la clé du segment et le dernier id ; un curseur d'une autre requête renvoie `INVALID_ARGUMENT`. Quand une page finit pile à une frontière de segment, la dernière page peut être vide. Rejeté : un `UNION` global trié, et `SKIP`.
- **Plein texte.** Texte libre en minuscules, découpé aux espaces, échappé pour Lucene, chaque terme cherché exactement ou en préfixe (`t t*`) ; résultats par score puis id ; pagination par décalage jusqu'à `LIMITS.fulltextOffsetMax` (1 000), au-delà `LIMIT_EXCEEDED`. `find_anchors` liste d'abord les alias exacts (sans casse) dans le graphe `anchors`, puis les hits plein texte, dédoublonnés. Les agents ne peuvent pas passer de syntaxe Lucene brute.
- **Prédicats compatibles avec les index.** `find_elements` avec `include_retired` utilise `retired IN [false, true]` pour avoir un prédicat sur chaque propriété d'un index composite ; les recherches de scope de graphe utilisent `g.id >= '' AND $anchor IN g.scope` plafonné à 1 000 graphes ; les soumissions récentes de `get_graph` utilisent `status IN SUBMISSION_STATUSES` (au plus 10, sans `diff_json`) ; `label_contains` est un `CONTAINS` sans casse après la recherche par index.
- **Graphes en scope lus localement** par `db.ts` (`graphsScopedOn`), pour que les lectures bornées passent par le driver lecteur et aient les propriétés complètes (`state`, `counts_json`).
- **Références par clé en lecture.** Une ref `{key}` doit nommer son graphe ; une ref de lien par clé exige `link_type`, dont la classe vient de l'ontologie du graphe ; une ref `{anchor}` va à `anchorNodeId`.
- **Entrées de `core.explain`.** `contradicted_by_link = contradicted && !contrary_evidence` ; les autres faits sont pris tels que stockés. La classe d'un lien vient du type de relation, sinon du catalogue, sinon de l'id du lien. Les attributs sont toutes les propriétés non réservées, non préfixées par `_`, non nulles.
- **Résumé de liens de `get_element`** : liens actifs seulement, plafonnés à `LIMITS.linksSummaryMax` (10 000) avant regroupement.
- **`get_completeness` sans valeur « avant ».** `violations_before` est `null` dans une lecture en direct, qui n'a pas d'état précédent à comparer ; la comparaison avant et après appartient au diff de soumission (M4). Rejeté : relire le dernier diff pour en tirer une valeur (hors du périmètre de M5).

## 3.9 M6, MCP et CLI (`server/src/mcp/`)

- **Erreurs identifiées par le champ `code`** (et non `instanceof KanopaiError`), pour ne pas dépendre de l'identité de classe entre modules ; tout le reste est `INTERNAL` avec message tronqué (voir partie 2 pour la fuite).
- **Variables d'environnement en plus de 10.1.** `NEO4J_DATABASE`, `KANOPAI_CONNECT_RETRIES`, `KANOPAI_CONNECT_RETRY_MS`, `KANOPAI_VERSION` ; `KANOPAI_DATA` par défaut `~/.kanopai/<instance>/data`, `KANOPAI_CATALOG` par défaut `<repo>/catalog`, `KANOPAI_PRINCIPALS` par défaut `<repo>/compose/config/principals.yaml`, l'utilisateur lecteur par défaut `kanopai_reader`, `KANOPAI_READ_LAYER_URL` par défaut `NEO4J_URI`.
- **Connexions des commandes CLI.** `schema`, `doctor` et `export` tentent 3 connexions (1 s d'écart) sauf si `KANOPAI_CONNECT_RETRIES` est défini ; `serve` garde 60 tentatives espacées de 2 s.
- **`doctor`.** Compte comme légitimes les éléments dont `updated_in_submission` (sinon `origin_submission`) est une soumission `applied` ou `applying`. Signale aussi les éléments actifs sans propriété `retired` et les relations qui ne joignent pas deux `Node`. Les résultats sont des comptes par graphe avec jusqu'à 5 ids d'exemple ; labels autorisés : `Graph`, `Node`, `Anchor`, `Evidence`, `Event`, `Submission`, `_Hub`. Code de sortie 1 s'il trouve quelque chose.
- **`LIMIT` de l'export envoyé comme entier du driver** (`neo4j.int`), car Neo4j 5 refuse un flottant en `LIMIT`.

## 3.10 M7, producteur et compose

- **Chargement strict à l'ouverture** de l'index : les kinds de nœud et d'arête hors de CodeGraph 1.6.2 et les nœuds fichier sans ligne `files` font sortir en 4 (aucune ligne de ce type sur l'index complet de pilot).
- **Instantané et identifiant de run.** `snapshot` = sha256 de `<chemin>:<content_hash>\n` pour chaque ligne `files` triée par chemin (la fin de ligne rend le hachage non ambigu) ; `tool.run_id` = 16 premiers hexadécimaux de l'instantané plus l'heure de fin d'index (`project_metadata.updated_at`). Re-soumettre le même index donne le même `run_id`.
- **Faits du run d'indexation dans le volume de travail.** `WORKDIR/<APP>.index.json` (commande, durée, fin) est écrit par la commande d'index et cité dans la note de l'evidence `run` par la commande de soumission : le volume est le seul canal entre les deux conteneurs. Le smoke y lit la durée d'indexation.
- **Robustesse de la soumission.** Taille de lot `CHUNK_SIZE`, limites renvoyées par `submission_open` et 8 Mo moins 64 Ko de JSON sérialisé ; jusqu'à 5 tentatives du même `seq` (2, 4, 8, 16 s) sur erreur réseau ou 5xx, jamais sur une erreur d'outil ; un `close` réessayé qui reçoit `INVALID_STATE` lit `get_submission` ; l'interrogation tolère les erreurs transitoires jusqu'à `SUBMISSION_TIMEOUT_SECONDS` ; `/health` et les ancres partagent une échéance `ANCHOR_WAIT_SECONDS`, les ancres étant cherchées par `find_anchors` puis `get_element({anchor})` ; `POLL_SECONDS` (défaut 5) est ajouté.
- **Conventions du smoke.** Une vérification « connexion au MCP » précède les 13 vérifications ; l'étape 1 échoue tout de suite si la dernière soumission est `invalid`, `pending_review`, `rejected`, `withdrawn` ou `failed` ; l'étape 11 réessaie avec `KANOPAI_SMOKE_WRITER_KEY` (défaut `dev-codegraph-key`) si `validate_delta` répond `FORBIDDEN` à la clé de lecture ; le fichier de mesure est écrit même si des vérifications échouent. Le smoke appelle aussi `find_anchors` (étape 3) et compte les liens actifs par `confidence` via le compte `kanopai_reader` (étape 13).
- **Détails de mapping laissés ouverts par le design.** Attributs optionnels `NULL` ou vides omis ; sites `ligne:colonne` ; docstrings coupées à 4 000 unités UTF-16 sans couper de paire de substitution ; les noms non résolus longs sont comptés en points de code ; la `detail` d'un manque dit pourquoi sa raison a été choisie ; `ON_BEHALF_OF` devient `header.on_behalf_of = {person}`. M2 renvoie 0 erreur et 0 avertissement sur les 661 428 items de l'index complet.

## 3.11 Intégration

- **Fusion.** Sept branches fusionnées dans l'ordre de `MODULES.json` avec `git merge --no-ff` et un message `merge: <module>`, sans conflit (aucun fichier modifié par deux branches). Rejeté : les fusions squash (perdent les commits atomiques) et le rebase (réécrit les branches des autres worktrees).
- **Hints du read layer.** Chaque segment de `find_anchors`, `find_elements`, `list_gaps` et `search_existing` nomme son index de la section 2.3. Le test `EXPLAIN` échouait sur six requêtes planifiées en `NodeIndexScan` ou `DirectedRelationshipIndexScan` juste après les écritures de la fixture (statistiques périmées, signalé par M3). Rejeté : attendre `db.awaitIndexes` ou rééchantillonner (corrige le test, pas la production) ; relâcher le test.
- **Lectures du noyau et export épinglés sur des index.** Les quatre lectures du noyau de M4 portent des hints sur `Node(id)` ou `Evidence(id)`. Les deux pages de keyset de `kanopai export` portent des hints sur `(graph_id, retired)` et laissent les extrémités de lien sans label. Un `EXPLAIN` des 72 variantes de requêtes de M4 a trouvé une recherche par index et aucun scan partout.
- **Lectures MCP de soumissions sur le driver lecteur.** `lastReplaceSubmission` et `listSubmissionRecords` utilisent `readLayer`. Rejeté : un paramètre de mode, qui changerait l'interface figée de M3.
- **Le label d'un lien est sa clé naturelle.** L'instruction appelle `labelOf` avec la clé du lien calculée avec le vrai id de graphe ; sinon, quand une ref d'extrémité nomme son graphe, le label devenait `<graphe>::<clé>`. Rejeté : un paramètre de graphe dans `labelOf` (signature M2 figée).
- **Doubles de test de M4 supprimés** après la fusion : `doubles.ts`, `fake-core.ts`, `fake-ontology.ts` et le shim `withReleaseStatus` (environ 1 100 lignes mortes). Le shim de M2 et les doubles de M5 sont gardés (isolation voulue).
- **`DESIGN.md` aligné sans changement de comportement** : chemin `dist/types.d.ts` (3.4) ; note qui rapproche les entrées esquissées en 4.3 et 4.4 de `StateInput` (11.2) ; un graphe prend la version 1 à la fin de son premier apply (5.3 contre 5.8) ; `list_submissions` du plus récent au plus ancien avec curseur exclusif (6.4).
- **Mesure d'échelle enregistrée** dans `docs/measurements/ingestion.md` (voir 2.1).

## 3.12 Run de bout en bout et corrections de la partie 2

- **Smoke et test de reprise.** Le smoke appelle `find_anchors` avant `anchor_neighbourhood` ; la mesure liste les durées de chaque soumission appliquée ; une réécriture de `pnpm smoke` garde la section « Observations » écrite à la main. Le test `pipeline.test.ts` « resumes an apply interrupted in the middle » attend la panne simulée (au plus 5 s) au lieu de dormir 20 ms (échec une fois sur trois sous charge CPU).
- **Retirer un élément exige le droit de l'écrire.** Un `remove` explicite ou un retrait par `replace` vérifie que l'ancre de l'élément (son `anchor_ref`, ou sa clé naturelle pour les types `anchor: self`) correspond à `write.anchors` (sinon `forbidden_anchor`, ignoré pour `exempt_rights`) et que le rôle `writers` de son type est détenu (sinon `forbidden_type`). Les liens retirés à cause de leur extrémité ne sont pas recontrôlés. Rejeté : contrôler à l'`append`, où seule la ref est connue, ou compter sur la revue seule (c'était le bogue).
- **Liens étrangers traités par lots.** `foreignLinks` classe par lots de `lookupBatch` pendant que le flux est ouvert, avec `Q_ENDPOINT_FACTS` (clé naturelle, type et union des attributs de clés de repli) au lieu de `lookupElements`. La fonction libre `collectForeign` et des méthodes publiques de `Instruction` sont retirées.
- **Requêtes du noyau hors interface de M3.** `Q_RELEASE_GRAPH` (écriture, par `writeTx`), `Q_PRIOR_SHARED_EVIDENCE`, `Q_PROBE_LINK_COUNT` et `Q_ENDPOINT_FACTS` sont dans `server/src/submission/cypher.ts`, chacune nommant son index. Le faux store en mémoire les imite et `FakeTx` gagne un `run()`.
- **`last_reaffirmed`.** `get_evidence` ne renvoie la dernière soumission de remplacement couvrante que si `origin_graph_version <= record.graph_version_after` et qu'aucun événement `revived` de l'élément n'a `at > record.applied_at` (requête indexée sur `event_element(element_id, at)`). Les versions de graphe sont exactes pour la création et restent correctes pour les éléments importés, dont `created_at` est la date de l'instance d'origine. Rejeté : comparer `created_at` à `applied_at` (faux pour les imports) et `updated_at` (faux pour un delta ultérieur).
- **Un segment par valeur quand un prédicat avant `id` est un `IN`**, parce que l'ordre de l'index serait alors par statut puis id, et qu'un curseur d'id unique sauterait des lignes. Les anciens curseurs restent valables pour `find_elements` sans `include_retired`.
- **Pagination de l'export** corrigée par un commit `fix(M5)` séparé : `streamGraph` donne un hint sur `(graph_id, retired, id)` et trie par `n.graph_id, n.retired, n.id` (même chose pour `r`).
- **Vérification finale.** Lancée avec `REUSE_INDEX=1` sur les volumes conservés (re-soumissions, versions 6 et 7) ; smoke avec `KANOPAI_SMOKE_REINDEX=1` (étape 12) ; fichier de mesure complété d'une sous-section « Final verification run » et d'une ligne de durées, sans toucher aux observations du matin.


---

# Partie 4. Chiffres du premier run sur pilot

Source : `docs/measurements/smoke-pilot.md`, écrit par `pnpm smoke` (14 vérifications, toutes passées, le 14 octobre 2026) et complété à la main par les observations des runs de la journée, plus `DESIGN.md` 13 pour les prévisions. Environnement : machine podman (libkrun, 5 CPU, 3,7 Go), podman 6.0.2, podman-compose 1.6.0, `neo4j:5.26.30-community`, CodeGraph 1.6.2 dans l'image du producteur, clés de dev de `compose/config`. Code analysé : `codebasetest` (pilot).

## Ce que CodeGraph a lu

- 7 241 fichiers, 123 097 nœuds, 478 342 arêtes, 365 564 références non résolues ; index complet ; couverture `complete`.
- Un `codegraph index -q` complet prend de 111,1 s à 119,4 s et culmine à environ 1,7 Go de mémoire, seul dans la VM (la mesure de conception donnait un pic de 1,8 Go avec les réglages retenus).

## Ce qui a été soumis et appliqué

- Le producteur a soumis 661 832 éléments : 163 642 nœuds et 498 190 liens, en 133 envois de 5 000 items. `DESIGN.md` 12.4 attendait 163 387 nœuds sur un index antérieur du même code.
- Par classe de relation : `depends_on` 381 563, `contains` 116 437, `implements` 190.
- Statuts : 441 811 `asserted`, 207 741 `gap`, 12 280 `hypothesis`.
- Liens par niveau de confiance : 485 910 `asserted` et 12 280 `hypothesis`, ce qui est exactement le nombre que `DESIGN.md` 8.5 prévoit pour l'evidence faible (voir partie 1.2).
- Manques par raison (nœuds et liens) : `external_dependency` 108 421, `unresolved_target` 98 951, `parse_failure` 366, `unsupported_format` 3 ; 40 528 nœuds `unresolved_reference`.
- 630 extrémités atypiques, dont 509 appels d'une méthode vers un `type_alias`. 0 doublon probable.
- Complétude : `symbols_are_contained` 0 violation, `files_have_language` 0, `references_resolved_or_gap` 54 (des liens `imports` dont la cible est un fichier lui-même en manque, comme `Tab/Tab/CONST_share.h`, des en-têtes que CodeGraph n'a pas pu analyser). La contrainte mesure, elle ne bloque pas.
- Evidence créée par le premier chargement : 2 nœuds.
- Toutes les soumissions ont été auto-approuvées (aucune raison de revue) et appliquées ; le producteur est sorti en 0 à chaque fois.

## Durées

| Étape | Premier chargement (version 1) | Re-soumissions (versions 2 à 5) | Vérification finale (versions 6 et 7) |
|---|---|---|---|
| Envoi (de l'ouverture à la fermeture) | 25,8 s | 23,9 à 34,9 s | 15,4 à 16,0 s |
| Instruction | 37,4 s | 66,4 à 144,8 s | 50,5 à 54,0 s |
| Apply | 592,8 s (perturbé, voir ci-dessous) | 2,7 à 4,4 s | 2,2 à 2,9 s |
| Indexation CodeGraph | 111,1 s | sans objet | sans objet |

Autres durées mesurées :

- Re-soumission du même index (étape 12 du smoke, de bout en bout) : 79,0 s à la vérification finale ; entre 100,9 s et 138,6 s aux runs précédents.
- Un redémarrage avec volumes conservés (`up -d`, sans build) : le producteur démarre 83 s après la commande et sort en 0 après 4 min 36 s ; chaque passage sauté de `codegraph-index` prend de 6 à 26 s.
- Vérification finale (`REUSE_INDEX=1`) : build et démarrage des quatre services en 51 s ; producteur sorti en 0 deux minutes et quatre secondes après la commande ; `pnpm smoke` avec `KANOPAI_SMOKE_REINDEX=1` : 14 vérifications en 85 s.
- Images construites en environ 6 minutes la première fois. `pnpm test:integration` : 59 s ; `pnpm test:unit` : environ 8 s.

À lire avec ces durées :

- **Le temps d'apply du premier chargement n'est pas représentatif.** Le quatrième passage de CodeGraph de ce `up` a démarré avec le producteur à 07:23:28 UTC, à côté de Neo4j et de l'instruction du serveur, et a figé la VM jusqu'à environ 07:33 (podman ne répondait plus). À 07:33:04 l'apply en était au décalage 76 000 des liens `CONTAINS`, après l'evidence et les 163 642 nœuds ; les 422 000 liens restants et les événements ont pris 81 s une fois la VM revenue. Un premier apply sans perturbation devrait donc durer environ deux minutes. Ce n'est qu'une estimation : les volumes n'ont pas été supprimés pour tout recharger (partie 1.6). `DESIGN.md` 13.1 annonçait « une à deux minutes ».
- **Une re-soumission s'instruit deux à quatre fois plus lentement que le premier chargement** (66 à 145 s contre 37,4 s) : le premier chargement suit le chemin rapide d'un graphe neuf, alors qu'une re-soumission cherche les 661 832 éléments existants par lots de 5 000. La plus lente (144,8 s) a suivi un redémarrage de Neo4j, la plus rapide (66,4 s) était la quatrième de suite. Son apply n'écrit que l'enregistrement du graphe. Dans tous les cas l'instruction reste au-dessus de la minute pour un re-index de cette taille.
- **L'envoi a doublé de vitesse entre les runs du matin et la vérification finale** (environ 15 s au lieu de 24 à 35 s).
- **Un élément réaffirmé garde son evidence.** L'evidence citée par une méthode est celle du premier chargement, donc la durée CodeGraph de 111,1 s est celle enregistrée avec elle.
- **Test de volume** (`pnpm test:scale`, 600 194 éléments synthétiques, tas du serveur plafonné à 768 Mo) : première charge en 10,4 s d'instruction et 66,4 s d'apply ; réindexation en 31,9 s d'instruction et 1,4 s d'apply ; pic de tas de 457 Mo. Le test de volume du store seul donnait 135 s pour 600 000 éléments synthétiques (partie 1.1).

## Mémoire

Échantillonnée chaque minute avec `podman stats` : Neo4j jusqu'à 1,7 Go ; le serveur jusqu'à environ 800 Mo de RSS pendant une ré-instruction (plafond de tas de 768 Mo) ; le producteur sous 170 Mo. Après le smoke de la vérification finale : Neo4j 1,57 Go, serveur 849 Mo.

## Incidents du run

- **Un `up` a lancé `codegraph-index` quatre fois.** podman-compose 1.6.0 donne à chaque conteneur `--requires` sur toutes ses dépendances transitives, et `podman start` relance un conteneur requis qui est sorti. Les démarrages de `neo4j`, `kanopai-server` et `producer-codegraph` ont chacun relancé un index complet : les deuxième et troisième à côté de Neo4j sans dommage visible, le quatrième en même temps que le producteur, pendant qu'il lisait l'index. Il a causé le blocage décrit plus haut ; le chien de garde de CodeGraph l'a tué après 60 s sans réponse. Corrigé : la commande d'index saute CodeGraph quand `rsync` n'a rien changé (partie 1.7). Les passages superflus coûtent maintenant 6 à 26 s.
- **Le run tué a bloqué toutes les indexations suivantes.** Il a laissé `codegraph.lock`, `rebuild.pid` et `writer.pid` dans la copie de travail ; dans le conteneur suivant le pid 20 était vivant, donc `codegraph index` échouait aussitôt et le producteur sortait en 4 sur un index à demi reconstruit. Corrigé : la commande d'index supprime ces fichiers avant de lancer CodeGraph (partie 1.7).
- **Un premier correctif du saut d'indexation supprimait le fichier des faits du run pendant que `rsync` tournait**, si bien que le producteur, démarré en même temps, perdait la durée d'indexation de sa note d'evidence. Corrigé avec le marqueur `copy-pending` séparé.
- **Un test unitaire instable** (`pipeline.test.ts`, attente fixe de 20 ms) a été rendu déterministe.
- **Nettoyage.** L'agent a lancé `podman image prune -f --filter dangling=true` : cela n'a retiré que les couches orphelines des builds de la session. Les images de base `neo4j` et `node` et les trois images `kanopai` sont conservées.
- **`traverse`** depuis la méthode qui a le plus de liens `DEPENDS_ON` sortants (397) s'arrête au budget de 500 éléments au saut 2, avec `truncated: true`.

## Prévisions de la conception comparées au run

| Sujet | Prévu | Mesuré |
|---|---|---|
| Éléments soumis par pilot | 163 387 nœuds (index antérieur) | 163 642 nœuds, 498 190 liens (661 832 items) |
| Liens à `hypothesis` | 12 280 | 12 280 |
| Pic mémoire de CodeGraph avec réglages | 1,8 Go | environ 1,7 Go |
| Débit d'apply | 11 k nœuds/s ; 13 à 17 k liens/s | 4,3 k nœuds/s ; 4,5 k liens/s sur le jeu synthétique de M3 |
| Durée d'apply du premier chargement | une à deux minutes | environ 2 minutes (estimation) ; 592,8 s mesurées pendant une perturbation |
| Instruction d'un re-index | budget d'une minute | 50 à 145 s selon le cas |
| Heap serveur | 768 Mo | 457 Mo au pic du test d'échelle ; RSS 849 Mo en fin de smoke |

---

# Partie 5. Pilote

Décisions prises pendant le pilote sur le schéma Oracle et les SPEC de pilot (`docs/PILOT-BRIEF.md`), dans l'ordre du pilote : les corrections de la revue de la partie 1 (5.1), puis les décisions des agents de la partie 1 (ontologies, schéma, accès aux données, 5.2) et de la partie 2 (graphe fonctionnel 5.3, élévation 5.4, critères de sortie 5.5). Les 27 décisions marquées `attention` y sont toutes, avec trois autres gardées pour retrouver un choix ; les autres décisions des agents sont dans les fichiers de mesure. Les chiffres sont dans `docs/measurements/pilot-database.md`, `docs/measurements/pilot-functional.md` et `docs/measurements/pilot-exit-criteria.md`, le bilan dans `docs/PILOT-REPORT.md`.

## 5.1 Corrections de la revue de la partie 1

### Une preuve `code` peut se résoudre vers un objet de la base, pas vers un manque `missing_source` (attention)

- **Décision.** Une preuve de famille `code` se résout vers tout nœud actif dont le type liste `code` dans `resolves_evidence`, et plus seulement vers un nœud d'un graphe `technical` : dans l'ontologie `database`, les vues, déclencheurs, procédures, fonctions, packages, types et fichiers de scripts le listent. Le noyau refuse en revanche de résoudre vers un nœud déclaré manque de raison `missing_source` (un script lancé mais absent, un package nommé mais défini nulle part) : rien n'a pu y être lu, la preuve est rétrogradée en `inference`. Un manque `parse_failure` ou `unsupported_format` désigne un fichier qui existe et reste résolvable.
- **Pourquoi.** `VISION.md` 6.2 dit qu'une preuve `code` ne vaut que si elle se résout « vers un nœud existant d'un graphe `technical` ». Le pilote a élargi la règle pour que le code PL/SQL lu par le producteur DDL puisse fonder une affirmation, sans l'avoir consigné. La revue a montré l'effet de bord : 79 fichiers `sql_file` absents auraient pu porter une preuve `code` et faire monter un lien à `asserted`.
- **Rejeté.** Retirer `resolves_evidence` de `sql_file` et des types qui admettent un manque : l'élévation ne pourrait plus citer un package ou un déclencheur réellement lu. Revenir à la lettre de `VISION.md` (graphe `technical` seul) : le PL/SQL de pilot n'est pas dans un graphe `technical`.
- **Pour vous.** C'est un écart assumé à `VISION.md` 6.2, à faire figurer dans la vision si vous l'acceptez. Les scripts de données (225 000 `INSERT` de reprise) restent des `sql_file` qui résolvent `code` : le type ne distingue pas un script de données d'un script de code. Limite connue : un nœud qui passe de manque `missing_source` à défini (ou l'inverse) par une mise à jour ne réévalue pas les preuves déjà posées sur lui.
- **Références.** DESIGN 4.2 ; VISION 6.2 ; `catalog/database/1.0.0.yaml` ; `server/src/submission/instruct.ts`.

### Un `change` fonctionnel est identifié par son document et son sujet, pas par son numéro de section (attention)

- **Décision.** La clé d'un nœud `change` de l'ontologie `functional` devient `change:<référence>:<type de sujet>:<sujet>` (par exemple `change:SPEC600:treatment:XPILCA05`) au lieu de `change:<référence>#<section>`. Le numéro de section devient un attribut de localisation (`section`, `sections` quand plusieurs sections traitent du même sujet). Les types partagés reçoivent des clés de repli (`treatment` : exécutable, puis shell ; `webservice` : opération ; `screen` : module et type d'écran ; `business_rule` : portée et module ; `change` : document et section), pour qu'un renommage soit signalé `derived` plutôt que de rendre les liens orphelins. Le fichier `catalog/functional/1.0.0.yaml` est modifié en place, sans nouvelle version.
- **Pourquoi.** Un numéro de section est une position : quand la V1.2 d'une SPEC insère une section, `change:SPEC564B#2.3` désignerait une autre section, et le titre, le coût, les exigences contenues et les preuves posées (élévation, atelier) seraient rattachés en silence à un autre sujet. `VISION.md` 3.1 refuse la position comme identité. La modification en place est possible parce qu'aucun graphe `functional` n'existe encore dans le hub : personne ne suit cette version.
- **Rejeté.** Mettre la version du document dans la clé (`change:SPEC564B@1.2#2.3`) : chaque version créerait de nouveaux nœuds, et ce qui a été établi sur la version précédente ne suivrait pas. Publier une version 1.1.0 : aucun graphe à migrer, et le catalogue garderait une version morte.
- **Pour vous.** La règle « modifier une ontologie, c'est publier une nouvelle version » (DESIGN 3.1) a été contournée parce que la version n'avait encore aucun graphe ; le nœud `ontology_release` de `functional@1.0.0` change d'empreinte au redémarrage du serveur. Un document qui traite deux fois du même sujet n'a qu'un `change` pour ce sujet.
- **Références.** `catalog/functional/1.0.0.yaml` ; VISION 3.1 et 7.1 ; DESIGN 3.1 et 4.7.

### `data_access` passe en 1.1.0 : un en-tête déclare le fichier Pro*C, et ce fichier résout les preuves `code` (attention)

- **Décision.** Une version 1.1.0 de `data_access` est publiée sans proposition, et la 1.0.0 (issue de la proposition) est marquée `deprecated`. Elle ajoute le type de lien `declares` (classe `depends_on`) d'un fichier du graphe `technical` (l'en-tête `PC<table>.h`) vers l'`unindexed_file` dont il déclare les fonctions, trouvé par les prototypes de fonctions libres de l'en-tête ; elle fait résoudre les preuves `code` par `unindexed_file` ; elle écrit la règle JPA ci-dessous. Le graphe `data_access/pilot` a migré par une soumission de remplacement, revue par `operator` (`ontology_version_change`).
- **Pourquoi.** Aucun lien d'aucune ontologie ne visait un `unindexed_file` : les 7 042 liens `embedded_sql` des fichiers Pro*C n'avaient aucun chemin entrant, et l'élévation ne pouvait pas citer `PCbranch.pc`, où `BRANCH_FLAG_TRGT2` est réellement lu, sans que sa preuve soit rétrogradée. Un `unindexed_file` est un manque de couverture de l'indexeur (`unsupported_format`), pas un fichier absent : le scanner l'a lu.
- **Rejeté.** Modifier la 1.0.0 en place : un graphe la suit, et la règle de DESIGN 3.1 veut une nouvelle version. Relier l'en-tête directement aux nœuds de la base : on perdrait le fichier qui porte les requêtes. Passer par une proposition `enrichment` : le noyau ne l'exige pas pour une nouvelle version, et c'est un enrichissement d'une ontologie que la gouvernance a déjà approuvée.
- **Pour vous.** Le lien existe (330 liens), mais il ne change presque rien pour pilot : seuls 2 des 324 en-têtes sont inclus par du code C++, et aucun fichier C ou C++ n'appelle une fonction Pro*C. La couche Pro*C n'est pas sur le chemin d'inclusion des exécutables ; `traverse` depuis `XPILCA05` n'atteint toujours aucune requête Pro*C. Le nœud `ontology_release` de 1.1.0 n'a pas de lien `released_from`.
- **Références.** `catalog/data_access/1.1.0.yaml` ; `docs/measurements/pilot-database.md` section 5 ; DESIGN 3.1.

### Un champ JPA d'une entité sans `@Table` est une inférence

- **Décision.** Le nom de table par défaut d'une entité (`@Entity(name)`, sinon le nom de la classe) est une règle de nommage, pas un nom écrit dans le code : le lien de la classe et ceux de tous ses champs, y compris les champs des `@Embeddable` qu'elle embarque, portent une preuve `inference`. 431 liens de champs passent d'`asserted` à `hypothesis` sur pilot.
- **Pourquoi.** Le lien de la classe était déjà une inférence, alors que ses champs, résolus contre la même table supposée, étaient des preuves `code`. Une seule règle, écrite dans l'ontologie.
- **Rejeté.** Déclarer le nommage par défaut de JPA déterministe et tout passer en `code` : la stratégie de nommage de Hibernate ou de Spring peut transformer le nom.
- **Références.** `catalog/data_access/1.1.0.yaml` (`row_mapping`) ; `producers/data-access/src/scan.ts`.

### Un producteur qui reformule un élément en remplacement retire ses anciennes preuves `inline`

- **Décision.** Quand un principal resoumet un élément sous sa portée de remplacement, ses preuves déposées auparavant sur cet élément cessent de compter, qu'elles soient partagées (runs précédents) ou `inline` et non recitées. Elles restent attachées à l'élément pour l'historique. Les preuves des autres principaux (atelier, élévation, contraires) continuent de compter.
- **Pourquoi.** 144 liens que le scanner avait reclassés de `code` en `inference` restaient `asserted` sur une preuve que le producteur avait retirée. C'est la décision D09 étendue aux preuves `inline`.
- **Rejeté.** Laisser toutes les preuves s'accumuler : le niveau reposerait sur une affirmation que son auteur ne fait plus.
- **Références.** DESIGN 4.1 ; D09 ; `server/src/submission/instruct.ts`.

## 5.2 Partie 1 du pilote : ontologies, schéma et accès aux données

### Les liens du code vers la base vivent dans un troisième graphe, `data_access` (attention)

- **Décision.** Les liens qui vont d'un nœud du graphe `technical` (méthode, fichier, membre d'enum, structure, champ JPA) vers une table, une colonne, une séquence ou une routine du graphe `database` sont stockés dans un graphe à part, `data_access/<application>`, d'une ontologie propre, remplacé par le seul scanner de code (`replace_scope: "graph"`). Les fichiers Pro*C, que CodeGraph ne lit pas, y sont des nœuds de manque `unindexed_file` qui portent leurs propres liens.
- **Pourquoi.** VISION 4.3 met un lien inter-graphes dans le graphe du producteur qui l'a trouvé. Placés dans `database/pilot`, ces liens auraient été retirés au prochain remplacement par le lecteur DDL, et `one_per_scope` interdit un second graphe `database` pour la même application. Dans un graphe à part, un remplacement de l'un ou de l'autre côté les classe `intact`, `derived` ou `orphaned` : c'est ce qui s'est passé pour 176 liens à la version 3 de la base et pour 18 588 liens sous E3.
- **Rejeté.** Des types de liens de `database` à source technique dans un second graphe `database` : il faudrait la cardinalité `many`, dont l'instruction ne vérifie que la syntaxe, et on mélangerait deux producteurs à deux cycles de remplacement. Des liens dans le graphe technique : CodeGraph le remplace en bloc.
- **Pour vous.** Un graphe fait presque uniquement de liens inter-graphes est une forme nouvelle, que la vision n'avait pas décrite ; elle marche. Son défaut est ailleurs : le scanner accroche ses liens aux déclarations, que le code exécuté n'atteint pas, et l'élévation n'en a utilisé que 31.
- **Références.** VISION 4.3 ; `docs/proposals/README.md` ; `catalog/data_access/1.1.0.yaml` ; `docs/measurements/pilot-database.md` sections 3 et 5.

### Le processus de proposition a été joué par un seul agent, et l'ordre de publication est imposé (attention)

- **Décision.** Le même agent de gouvernance a rédigé les trois brouillons, les a soumis par `propose`, a enregistré l'instruction (`new_graph_type` pour les trois) et a pris la décision avec la clé du steward. `database` a été proposée, décidée et publiée d'abord, puis `data_access` et `functional` après un redémarrage, parce que `propose` vérifie un brouillon contre le catalogue chargé.
- **Pourquoi.** Le brief demandait de faire tourner le chemin de bout en bout ; il n'y avait ni skill d'instruction indépendant ni personne pour décider. Proposés avant la publication de `database`, les deux autres brouillons recevaient de faux `draft_issues` (ontologie inconnue).
- **Rejeté.** Proposer les trois ensemble : les instructions auraient enregistré des erreurs qui n'en sont pas.
- **Pour vous.** Le mécanisme est prouvé, la gouvernance ne l'est pas : la question « est-ce un enrichissement ? » n'a été examinée par personne d'autre que l'auteur, et la décision humaine de VISION 7.3 n'a pas eu lieu. Un test vérifie les brouillons avec le vrai chargeur dans cet ordre (`server/test/ontology/proposals.test.ts`).
- **Références.** VISION 7.3 et 7.4 ; `docs/proposals/README.md` ; `docs/PILOT-REPORT.md` section 6.4.

### L'engagement de production de `functional` ne nomme que l'agent par document (attention)

- **Décision.** La décision sur `functional` engage `functional-pilot` avec les familles `document` et `inference`. L'élévation, qui dépose les preuves `code` et `configuration` sous `elevation-pilot`, n'est citée que dans le texte de l'engagement.
- **Pourquoi.** `decide_proposal` n'accepte qu'un principal par engagement.
- **Rejeté.** Deux propositions pour une même ontologie : absurde. Un principal unique pour les deux producteurs : il aurait eu le droit d'écrire des preuves `code` en lisant un document.
- **Pour vous.** Le graphe `governance` ne dit pas qui s'est engagé à élever le graphe fonctionnel. `decide_proposal` ne vérifie pas non plus que le principal engagé existe ni qu'il peut déposer les familles engagées.
- **Références.** `server/src/submission/governance.ts` ; `docs/PILOT-REPORT.md` section 4.2.

### Un objet nommé mais défini nulle part garde sa vraie clé, avec un manque `missing_source` (attention)

- **Décision.** Dans `database`, un objet dont la nature est certaine (une colonne commentée par `COMMENT ON COLUMN`, citée par un index, un `%TYPE`, une liste d'`INSERT` ou d'`UPDATE`) mais qu'aucun fichier ne crée devient un nœud sous sa vraie clé (`column:CNTRY.CNTRY_FLAG_SEPA`), déclaré manque de raison `missing_source`. Un nom de nature inconnue est un `undefined_object`.
- **Pourquoi.** Quand la définition apparaît (un script de mise à jour lu plus tard), le manque se ferme sur place et les liens des autres graphes gardent leur cible, `intact`. Après la revue, seuls les énoncés qui exigent la colonne en créent une (847 colonnes au lieu de 1 000).
- **Rejeté.** Ne rien créer : chaque lien qui cite la colonne serait un manque local, et il faudrait le rattacher à la main plus tard.
- **Pour vous.** 79 liens fonctionnels pointent vers ces manques (`VSALE`, `VALU2SORD`) et sont eux-mêmes déclarés manques. Une preuve `code` ne se résout pas vers un manque `missing_source` (partie 5.1).
- **Références.** `catalog/database/1.0.0.yaml` ; `docs/proposals/README.md` ; `docs/measurements/pilot-database.md` section 5.

### Quatre principals outils de dev, dans l'équipe `team-pilot`

- **Décision.** `ddl-pilot`, `scan-pilot`, `functional-pilot` et `elevation-pilot` sont ajoutés à `compose/config/principals.yaml` avec des clés de dev par défaut, tous dans l'équipe `team-pilot`.
- **Pourquoi.** Avec `default_owner: submitter_team`, l'équipe du premier versement devient responsable du graphe ; `operator`, personne de cette équipe, peut alors relire.
- **Références.** `compose/config/principals.yaml` ; `compose/.env.example`.

## 5.3 Partie 2 du pilote : le graphe fonctionnel des SPEC

### Les versements fonctionnels sont faits par un principal outil au nom de `operator` (attention)

- **Décision.** Les SPEC sont versées par `functional-pilot` (type `tool`, familles `document` et `inference`) avec `on_behalf_of: operator`. L'origine de chaque élément nomme la personne `operator`, l'équipe `team-pilot` et l'outil `functional-pilot`.
- **Pourquoi.** La tâche demandait un principal personne pour le producteur ; il n'en existe pas, et VISION 6.1 veut que l'origine nomme la personne qui a lancé l'outil, ce que fait `on_behalf_of`.
- **Rejeté.** Verser directement comme `operator` : l'outil disparaîtrait de l'origine. Créer un principal personne : modification des principals hors de la tâche.
- **Pour vous.** C'est ce montage qui rend l'auto-approbation possible : `operator` peut approuver ce qu'un outil a versé en son nom (partie 5.5).
- **Références.** VISION 6.1 ; `compose/config/principals.yaml`.

### Une preuve `document` vise le nœud du document, pas `{uri, section}` (attention)

- **Décision.** Chaque élément porte une preuve `{family: document, target: {element: {key: "document:<référence>"}}}`, avec la section et l'identifiant d'exigence dans `citation`. Le nœud du document porte le chemin du `.docx`, son nom et son sha256 en attributs, et se cite lui-même.
- **Pourquoi.** Le brief demandait `{uri, section}`, mais l'ontologie publiée rend `document` résolvable : une preuve `document` qui vise une URI est rétrogradée en `inference`. Viser le nœud garde la famille vérifiée (7 185 preuves résolues).
- **Rejeté.** Suivre le brief : toutes les preuves en `inference`. Déposer les deux formes : preuves doublées, la moitié rétrogradées.
- **Pour vous.** Le niveau est le même (`hypothesis` dans les deux cas), mais le hub dit maintenant qu'un document est la base, et le vérifie. Le brief et l'ontologie se contredisaient ; c'est l'ontologie qui a été suivie.
- **Références.** VISION 6.2 ; `catalog/functional/1.0.0.yaml` ; `docs/PILOT-BRIEF.md` section 2.

### Un exécutable se résout par le nom de son répertoire (attention)

- **Décision.** `X.exe` se résout vers le fichier principal `Executables_server/<X>/.../<X>.cpp` (ou `.c`, `.pc`), trouvé par `find_elements`, le répertoire comparé sans tenir compte de la casse. La règle est écrite dans l'attribut `basis` de chaque `code_implements`, avec une preuve `inference` qui liste les fichiers du répertoire. Un shell se résout vers un fichier `X.sh`.
- **Pourquoi.** Mécanique et reproductible par le MCP. Les dix exécutables ont été trouvés.
- **Rejeté.** Lier tous les fichiers du répertoire : aucun nœud de répertoire n'existe, et ce serait affirmer du code que le document ne nomme pas.
- **Pour vous.** Le nom ne suffit pas : `Executables_server/XAdm67/` contient un autre traitement que celui que SPEC564B appelle XAdm67, et l'élévation a contredit ce lien. Les cinq shells sont des manques, parce que CodeGraph n'indexe pas les `.sh`.
- **Références.** `docs/measurements/pilot-functional.md` section 3.

### 50 règles de gestion rattachées à leur exigence par jugement de l'agent (attention)

- **Décision.** Une règle est dérivée (`rule_derives_from`) de l'exigence dont la description courte est égale à son titre normalisé (232 liens). 50 autres règles ont été rattachées par l'agent aux lignes qui les énoncent en d'autres mots (130 liens), chaque lien portant une preuve `inference` qui dit pourquoi. 10 règles restent sans exigence.
- **Pourquoi.** La correspondance exacte seule laissait 58 règles sur 118 sans exigence, alors que le document les énonce presque toutes.
- **Rejeté.** La correspondance exacte seule. Un recouvrement de mots avec un seuil : arbitraire et impossible à relire.
- **Pour vous.** Un relecteur distingue les liens exacts des liens jugés par leur preuve `inference`. Rien ne dépasse `hypothesis`.
- **Références.** `docs/measurements/pilot-functional.md` section 4.

### L'accès (`read`, `write`) des 512 `uses_data` de SPEC564B est `unknown` (attention)

- **Décision.** Les 5 `uses_data` de SPEC600 disent `read` (toutes les citations sont des conditions) ; les 512 de SPEC564B disent `unknown`.
- **Pourquoi.** L'attribut est obligatoire, mais SPEC564B mêle conditions, affichages et affectations d'une même colonne dans une exigence : classer des centaines de citations serait une interprétation que le document ne fait pas.
- **Rejeté.** Un classement par mots-clés : peu fiable. `read` partout : faux pour les nombreuses écritures.
- **Pour vous.** On ne peut pas demander au graphe fonctionnel « qui écrit cette colonne ? » pour SPEC564B. Pour SPEC597, l'agent a donné un accès par section et par colonne.
- **Références.** `catalog/functional/1.0.0.yaml` (`uses_data.access`).

### Les 7 lignes d'exigence sans identifiant ne sont pas versées (attention)

- **Décision.** Les 7 lignes de SPEC564B dont la cellule ID est vide ne sont pas dans le graphe ; elles sont comptées par section dans la mesure.
- **Pourquoi.** Une exigence est identifiée par son ID ; une clé fabriquée serait une identité inventée, ou une position.
- **Rejeté.** Une clé par section et rang (une position comme identité, que l'ontologie refuse). Fusionner avec la ligne du dessus (modifie le document).
- **Pour vous.** La règle « Contrôle de cohérence » de XSto11 n'a donc pas d'exigence. Ces 7 lignes sont un défaut du document à signaler au client.
- **Références.** `docs/measurements/pilot-functional.md` section 2.

### Les noms des auteurs et relecteurs des SPEC sont dans le graphe (attention)

- **Décision.** Les attributs `authors` et `reviewers` des nœuds `document` portent les noms écrits en page de garde et dans l'historique des documents. La liste de diffusion n'a pas été reprise.
- **Pourquoi.** L'ontologie déclare ces attributs, et ce sont les personnes qui répondent du document.
- **Rejeté.** Les laisser vides.
- **Pour vous.** Ce sont des données personnelles du client. Le hub est local à cette machine ; avant tout hub partagé, il faut décider si ces attributs restent.
- **Références.** `catalog/functional/1.0.0.yaml` (`document`).

### Le périmètre du graphe fonctionnel est déclaré partiel (attention)

- **Décision.** Une troisième soumission (un seul élément inchangé) a déclaré le périmètre de `functional/pilot` : deux documents, sans les images ni les lignes sans ID, couverture `partial`. SPEC597 l'a étendu à trois documents.
- **Pourquoi.** Un graphe qui n'a jamais déclaré de périmètre compte comme couverture `complete` pour le noyau, ce qui est faux pour un graphe rempli document par document.
- **Rejeté.** Ne rien déclarer (complet par défaut). Attendre le document suivant (le graphe serait resté « complet » entre-temps).
- **Pour vous.** Le défaut du noyau (complet par défaut) reste ouvert et touche aussi le graphe technique, qui se dit complet sans ses shells.
- **Références.** `server/src/submission/instruct.ts` ; VISION 4.1.

## 5.4 Partie 2 du pilote : l'élévation

### Seuls les liens d'un traitement qui a un exécutable sont cherchés (attention)

- **Décision.** L'élévation examine les `uses_data` et `concerns` qui visent une table, une vue, une colonne ou une séquence (ou un manque qui en tient lieu), et tous les `code_implements` : 2 613 liens. Un lien est cherché dans l'exécutable d'un traitement quand sa source est ce traitement, ou une exigence ou un `change` dont le sujet est ce traitement. Les liens des écrans, des webservices et du modèle de données (1 593) sont comptés, pas cherchés.
- **Pourquoi.** Le brief fait partir le chemin de l'exécutable cité. Le graphe fonctionnel ne relie aucun écran ni webservice à du code, et l'élévation, qui ne fait qu'ajouter des preuves, ne peut pas créer ces liens.
- **Rejeté.** Rapprocher les écrans des classes de dialogue par leur titre : c'est de la découverte, et ce ne serait que de l'inférence.
- **Pour vous.** 61 % des liens examinés n'avaient pas de point de départ. L'élévation a aussi déposé des preuves sur 344 liens `concerns` de rôle `cited`, qui affirment un fait du document que le code ne peut pas rendre plus vrai : voir `docs/PILOT-REPORT.md` section 6.1.
- **Références.** VISION 6.3 ; `docs/measurements/pilot-functional.md` section 2.2.

### La traversée suit le code exécuté, jamais les inclusions ni les liens `hypothesis` (attention)

- **Décision.** Depuis les fichiers de l'exécutable, des `traverse` de profondeur 1 enchaînés en largeur, au plus 8 sauts et 20 000 nœuds : appels, références, instanciations, héritage, types, retours, redéfinitions et appels non résolus ; `contains` seulement depuis les fichiers et classes de l'exécutable. Jamais `imports`, jamais un lien de statut `hypothesis` (2 323 écartés).
- **Pourquoi.** Une fermeture de profondeur 4 sur les inclusions depuis XPILCA05 atteint 2 143 cibles de la base : toute colonne citée paraîtrait utilisée. Les liens `hypothesis` de CodeGraph sont des correspondances de nom faibles.
- **Rejeté.** Suivre les inclusions ; suivre les liens faibles (plus de liens montés, sur une base plus fragile) ; une profondeur illimitée.
- **Pour vous.** Chaque traversée trouvait encore de nouveaux nœuds au huitième saut : 8 est une borne enregistrée, pas une fermeture. Un « pas trouvé » veut dire « pas trouvé dans cette borne ».
- **Références.** `producers/elevation/README.md` ; `docs/measurements/pilot-functional.md` section 2.1.

### Les appels par variable sont raccordés en lisant la déclaration (attention)

- **Décision.** Un appel non résolu `var.methode` ou `var->methode` est raccordé en lisant la déclaration de la variable dans les lignes de l'appelant (locale, paramètre), sinon dans l'en-tête de sa classe, puis en cherchant `Type::methode` dans le graphe technique, ou dans la classe de base que nomme l'en-tête du type (deux niveaux au plus). Le saut cite la ligne de la déclaration. 1 737 appels sur 5 826 raccordés.
- **Pourquoi.** CodeGraph 1.6.2 laisse non résolu chaque appel par `m_oData` ou par un objet local d'une classe de bibliothèque : le chemin des exécutables vers la couche d'accès aux données s'arrête là.
- **Rejeté.** Des conventions de nommage (`CBranch` vers `DBBranch`) : une supposition. Toutes les méthodes de la classe du membre : sur-approximation.
- **Pour vous.** C'est l'agent qui fait ici une partie du travail de l'indexeur. Le second run, qui raccorde aussi locales, paramètres et classes de base, a monté 110 liens de plus.
- **Références.** `producers/elevation/README.md` ; `docs/measurements/pilot-functional.md` section 2.3.

### Une recherche textuelle bornée aux méthodes atteintes compte comme preuve `code` (attention)

- **Décision.** Quand aucun lien `data_access` du code atteint ne montre l'usage, l'élévation cherche dans les lignes des méthodes et fonctions atteintes, commentaires retirés : le nom de la colonne, ou un identifiant qui le reflète (accesseurs `Get`/`Set`, membres `m_`, constantes `LGMAX_`). Jamais un nom plus long ni un nom qualifié par une autre relation ; un nom de colonne partagé par plusieurs tables ne compte que si le code le rattache à la table citée. La preuve est de famille `code`, sur la méthode qui contient l'occurrence, et sa note dit « bounded text search ». 493 des 537 liens montés en dépendent.
- **Pourquoi.** Les liens `data_access` pendent de déclarations que le code exécuté n'atteint pas (31 liens utilisés). Les méthodes qui lisent les colonnes nomment les membres d'enum, les champs et les accesseurs.
- **Rejeté.** Ne monter que ce que `data_access` montre (31 liens). Chercher dans tout le dépôt (interdit par le brief).
- **Pour vous.** La preuve est opposable (fichier et ligne), mais sa justesse n'est pas chiffrée : quatre échantillons ont été relus et deux règles ajoutées après de fausses attributions. Avant un livrable, il faut un échantillon relu par une personne.
- **Références.** VISION 6.2 ; `docs/measurements/pilot-functional.md` sections 2.1 et 2.8.

### Une absence ne dépose rien, contrairement à l'en-tête de l'ontologie `functional` (attention)

- **Décision.** Quand la recherche bornée ne trouve pas la donnée, aucune preuve n'est déposée : le lien reste `hypothesis` et le rapport (ignoré par git) dit ce qui a été cherché. Une preuve contraire n'est déposée que quand le code du même exécutable utilise une autre donnée pour la même règle, selon le jugement de l'agent.
- **Pourquoi.** La consigne disait qu'un « pas trouvé » est une absence, pas une contradiction, et la consigne la plus récente l'emporte. `catalog/functional/1.0.0.yaml` demande au contraire une preuve contraire dans ce cas.
- **Rejeté.** Suivre l'en-tête de l'ontologie : 233 contradictions sur la base d'une recherche heuristique et bornée.
- **Pour vous.** L'ontologie publiée dit autre chose que ce que fait son producteur : il faut une version 1.1.0. Et le hub ne distingue plus un lien cherché sans résultat d'un lien jamais cherché (`docs/PILOT-REPORT.md` section 6.2).
- **Références.** VISION 3.2 ; `catalog/functional/1.0.0.yaml` (en-tête).

### Les contradictions viennent de candidats jugés par l'agent (attention)

- **Décision.** L'outil propose des candidats (une colonne voisine de la même table dont le nom finit par la colonne citée, la même colonne lue depuis une autre table, un fichier principal dont les données citées ne sont utilisées que par du code partagé). L'agent en a jugé deux, après lecture du code et du document : `PAYT.CNTRY_ID` dans XPilca05 (7 liens, `CBatchTransfer.cpp:990`) et le `code_implements` de XAdm67. Un `code_implements` contredit désavoue le code de cet exécutable pour ce traitement : ses 6 usages de la table `ASYC` n'ont pas été déposés.
- **Pourquoi.** Une preuve tirée du code d'un autre traitement serait une preuve sur le mauvais code.
- **Rejeté.** Contredire les 41 données citées pour XAdm67 : c'est l'identité de l'exécutable qui est fausse, pas chaque donnée.
- **Pour vous.** Les deux contradictions sont à trancher en atelier : corriger le document ou le code. La première concerne une évolution livrée (SPEC600).
- **Références.** `docs/measurements/pilot-functional.md` section 2.5.

### Règle de vérification d'un `code_implements`, et cible de la preuve contraire (attention)

- **Décision.** Un `code_implements` depuis un fichier principal monte quand son `main` existe et qu'au moins une donnée citée est utilisée par du code que la moitié au plus des exécutables atteignent. Depuis une méthode, quand la traversée l'atteint ; depuis un déclencheur, quand le DDL le définit. La preuve contraire de XAdm67 vise la fonction `main`, pas le nœud du fichier principal que nomme l'en-tête de l'ontologie.
- **Pourquoi.** Le cadre des batchs (`CAsyncRun`, la table `ASYC`) est atteint par tous les exécutables et faisait paraître vérifié l'XAdm67 sans rapport (6 données sur 41). Le nœud qui lance l'autre traitement est `main`.
- **Rejeté.** Le point d'entrée seul (il montre seulement que le fichier est un exécutable). Une preuve `configuration` sur le `CMakeLists.txt` : les fichiers de build ne sont pas dans le graphe technique.
- **Références.** `catalog/functional/1.0.0.yaml` ; `producers/elevation/README.md`.

### Les revues de l'élévation et de la partie 1 ont été faites par un agent sous l'identité de la personne (attention)

- **Décision.** La première soumission de l'élévation (`introduces_contradiction`) a été approuvée par `review_submission` avec le `diff_hash`, sous `operator` (personne, équipe `team-pilot`, responsable du graphe), avec la clé de dev. Les revues de `database/pilot` v3 et de `data_access/pilot` v3 l'avaient été de la même façon.
- **Pourquoi.** La tâche demandait de relire en tant que responsable ; il n'y avait pas d'humain dans la boucle.
- **Rejeté.** Laisser en attente pour une personne : refusé par la tâche à ce stade.
- **Pour vous.** Ces trois approbations exercent le mécanisme, elles ne sont pas des revues au sens d'E1. Le commentaire d'approbation de l'élévation signale que le bloc de complétude du diff est faux.
- **Références.** VISION 12 (E1) ; `docs/measurements/pilot-functional.md` section 2.6.

## 5.5 Partie 2 du pilote : les critères de sortie

### E1 : le relecteur est `operator`, et l'approbation est laissée à la vraie personne (attention)

- **Décision.** La soumission E3 doit être relue par `operator` (personne de `team-pilot`, équipe responsable de `technical/pilot`), pas par le steward. Quand le système de permissions de l'agent a refusé l'approbation comme auto-approbation, la soumission a été laissée en `pending_review`, ni retirée ni approuvée par un autre principal.
- **Pourquoi.** Le steward tient le catalogue et les ancres ; son approbation viendrait d'un rôle, pas du responsable du graphe. Le refus correspond à l'objet même d'E1 : une personne responsable décide, pas l'agent qui a soumis.
- **Rejeté.** Approuver comme steward (même auto-approbation, par un rôle qui ne répond pas du graphe). Retirer la soumission (on perd le cas E1).
- **Pour vous.** La soumission `s-20261014T204814Z-5adcea4b4d0c1831` vous attend, avec son `diff_hash` `0c45f084664d6a0cf64570a1564c373f924ce8924cc86a9a6564e2f135c02b71` ; l'appel exact est dans `docs/measurements/pilot-exit-criteria.md` section 3.3. Réserve : elle a été faite par `codegraph-pilot` au nom de `operator`, donc même une approbation par `operator` reste une auto-approbation en pratique, et le noyau ne la refuse pas.
- **Références.** VISION 12 ; `server/src/submission/service.ts` (`security-self-approval`) ; partie 2.3.

### E3 : l'index de septembre a été fait sur l'hôte, pas dans le conteneur du producteur (attention)

- **Décision.** La révision de septembre a été indexée sur l'hôte macOS par le même adaptateur (`node producers/codegraph/src/main.ts index`), avec un CodeGraph 1.6.2 installé dans le scratchpad, puis soumise depuis l'hôte. L'arbre a été copié sans `.git`, `.codegraph` ni les deux worktrees Claude Code non suivis (`.claude/`, 981 Mo), qui triplaient le graphe.
- **Pourquoi.** Le pic de CodeGraph à côté du Neo4j du hub ne tient pas dans 3,7 Go (le Neo4j du hub venait d'être tué dans une situation proche), et l'arrêt du hub a été refusé. L'adaptateur vérifie le schéma 11 et l'extraction 27, et les clés naturelles ne dépendent pas de la plateforme.
- **Rejeté.** Le conteneur à côté du hub (risque de tuer Neo4j). Arrêter le hub (refusé).
- **Pour vous.** La chaîne du brief (conteneur du producteur) n'a pas été exercée pour E3. Le résultat (99,70 % de liens intacts) ne devrait pas en dépendre.
- **Références.** `docs/measurements/pilot-exit-criteria.md` section 2.1 ; `docs/PILOT-BRIEF.md` section 4.

### E2 : la mission locale est une troisième SPEC (attention)

- **Décision.** La mission menée sur l'instance locale est le delta fonctionnel de SPEC597 V1.1 (1 559 mots, lu en entier), du même dossier que SPEC600 et absent du hub, produit avec le script de travail du run fonctionnel, étendu d'un accès par section et colonne et d'un manque pour un document cité.
- **Pourquoi.** Une petite SPEC donne de vrais liens vers les graphes technique et base importés. Des ajouts à `data_access` étaient impossibles : ce graphe est remplacé en bloc, un graphe local partiel aurait retiré les liens du hub à l'import.
- **Rejeté.** Des ajouts `data_access` (ci-dessus).
- **Pour vous.** SPEC597 attribue « Génération des paiements » à `XPilca22.exe` en nommant une méthode qui est dans XPILCA05 ; le delta enregistre ce que dit le document, à `hypothesis`, et une élévation devra trancher.
- **Références.** `docs/measurements/pilot-exit-criteria.md` section 1.3.

### Les défauts de l'import sont mesurés, pas corrigés (attention)

- **Décision.** Les défauts trouvés à l'import (responsable remplacé par l'équipe de l'importeur, familles de preuve revérifiées contre les défauts du type du principal d'origine, principal des preuves absent de l'export, preuves partagées doublées au réimport) sont décrits avec leur emplacement, pas corrigés.
- **Pourquoi.** La vérification des familles à l'import est écrite dans DESIGN 9 : la changer, c'est décider de la confiance entre instances. Une correction aurait aussi demandé de reconstruire et redémarrer le serveur du hub pendant le run.
- **Rejeté.** Accepter les familles déclarées par un principal de même id sur l'instance cible, et emporter le principal de chaque preuve dans l'export : il faut changer le contrat figé.
- **Pour vous.** Tant que ce n'est pas tranché, un travail fait en local perd ses preuves `code` et `document` en arrivant au hub, ce qui contredit VISION 3.3 au moment même où la vision fait circuler le travail.
- **Références.** DESIGN 5.3 et 9 ; `server/src/mcp/import.ts`, `server/src/mcp/export.ts`, `server/src/submission/instruct.ts` ; `docs/measurements/pilot-exit-criteria.md` section 1.6.

---

# Partie 6. Décisions du product owner après le pilote (2026-10-15)

Six décisions prises par Ronan Thiebaut à la lecture de `docs/PILOT-REPORT.md`.

| # | Décision | Conséquence |
|---|---|---|
| 1 | La vision v2 est la référence ; `VISION-v1.md` est archivé. | Toutes les présentations partent de `VISION.md`. |
| 2 | Un sprint de durcissement avant toute démonstration externe, limité aux cinq défauts bloquants : l'import qui rétrograde les familles de preuve et perd le propriétaire des graphes, l'auto-approbation par la personne au nom de laquelle un outil a soumis, le repli sur les clés de dev, l'instruction de proposition non corrigeable, le budget de `traverse` depuis un exécutable. | Pas de démonstration client avant la fin du sprint. Deux à trois jours d'agents avec revue. |
| 3 | La première revue humaine (critère E1) est faite par le product owner lui-même, guidé, sur la soumission `s-20261014T204814Z-5adcea4b4d0c1831` en attente. | Mesure de la lisibilité du `graph diff` par un responsable réel. |
| 4 | Les huit contradictions du graphe `functional/pilot` sont arbitrées par le product owner, qui est le sachant pilot, et l'arbitrage entre dans le hub comme preuve `human`. | Démonstration complète de la boucle hypothèse, preuve code, contradiction, arbitrage. |
| 5 | Le product owner est le steward du catalogue. Le guide du producteur (ou un premier skill d'onboarding) est écrit pendant le sprint de durcissement. | Séparation réelle des rôles dans le processus de proposition. |
| 6 | Le hub reste sur le poste du product owner jusqu'à la démonstration interne. | Pas de décision d'hébergement, de proxy lecture seule ni de cadre de confidentialité avant. |

Hors périmètre, explicitement : d'autres ontologies ou applications, le frontend, l'optimisation des performances.

---

# Partie 7. Sprint de durcissement (2026-10-15)

Le sprint met en œuvre la décision 2 de la partie 6 : six corrections (H1 à H6) faites chacune dans son worktree, fusionnées dans la branche `integrate/hardening` (worktree `.claude/worktrees/integrate-hardening`), puis corrigées une seconde fois après une revue de code qui a relevé six constats.

**État de la livraison.** Tout le code est sur `integrate/hardening`. `feat/pilot-run` n'est pas avancée : il faut votre feu vert pour un `git merge --ff-only integrate/hardening`. Le hub n'a pas été redémarré sur la nouvelle image et aucun contrôle ne l'a modifié. À la dernière vérification, `pnpm lint` est propre et `pnpm test:unit` passe 942 tests (5 ignorés). `pnpm test:integration` passait 90 tests sur 90 contre un Neo4j de test réduit (heap 384 Mo) avant les six corrections de revue. L'agent de correction a relancé la suite d'intégration après ses changements, mais son compte exact n'est pas reporté ici.

## 7.1 Les six corrections et ce qu'elles changent pour vous

| # | Correction | Ce qui est fait | Ce que cela change pour vous |
|---|---|---|---|
| H1 | Import fidèle | Chaque preuve exportée porte le principal qui l'a déposée (`deposited_by`). L'en-tête d'import transmet le propriétaire du graphe (`imported_from.owner`). La cible vérifie les familles d'une preuve importée contre les droits de ce principal dans **son propre** fichier des principals ; un principal inconnu de la cible est plafonné à `inference`. Un graphe créé par l'import garde le propriétaire de la source. | Les preuves `code` et `document` d'un outil ne sont plus rétrogradées quand les deux instances partagent les mêmes principals (13 826 liens `data_access`, 537 liens fonctionnels dans le pilote). `operator` peut relire un graphe importé. |
| H2 | Pas d'auto-approbation, pas de clé de dev par défaut | `review_submission` est refusé (`FORBIDDEN`) au principal qui a soumis, à la personne de `on_behalf_of.person`, aux membres de `on_behalf_of.team`, et à tout relecteur pour lequel l'outil soumetteur peut agir (`acts_for`), même sans `on_behalf_of`. Plus aucune valeur de clé dans `principals.yaml` ni dans le compose ; avec `KANOPAI_REQUIRE_KEYS=1` (posé par le compose) une clé manquante arrête le serveur. | `operator` ne relit plus les soumissions des outils pilot : c'est un steward. Avant le prochain `up` : `cp compose/.env.example compose/.env`. |
| H3 | Instruction de proposition corrigeable | Ontologie `governance` 1.1.0 : lien `supersedes`, attribut `current`, `production_commitment.principals`, `graph.replace: graph`. Une seconde instruction doit nommer celle qu'elle remplace. `decide_proposal` s'appuie sur l'instruction courante et refuse un engagement dont un principal n'existe pas ou n'a pas le droit de déposer les familles engagées. | La migration de `governance` se fait par une soumission de remplacement faite par `kanopai` au premier démarrage. Elle attend l'approbation d'un steward (voir 7.4). |
| H4 | Budget de `traverse` et filtres de lecture | `limit` compte les nœuds atteints (500 par défaut, 2000 au plus) et non plus deux éléments par nœud ; un second plafond fixe de 5 000 lignes de liens borne la réponse. Nouveaux filtres de liens et de lecture (voir 7.2). | Une traversée depuis un exécutable ne s'arrête plus au premier niveau. Les producteurs d'élévation et de `data_access` plafonnent encore à 500 : ils n'ont pas été modifiés. |
| H5 | Arbitrage humain et statut `refuted` | Une preuve `human` non écartée, qui contredit ou qui a un `overrules`, règle l'élément : statut `refuted` si elle contredit, et l'arbitrage est enregistré sur l'élément. Deux humains en désaccord ne règlent rien. | Vos huit arbitrages du matin sont des arbitrages au sens de la vision ; ils passeront `refuted` au prochain recalcul (voir 7.4). `list_gaps` ne montre plus les éléments `refuted` par défaut. |
| H6 | Guide du producteur et skill d'onboarding | `docs/PRODUCER-GUIDE.md`, `skills/kanopai-onboarding/SKILL.md` et un producteur minimal de 5 éléments (`docs/examples/minimal-producer.ts`), alignés sur H2 à H5. | La livraison du guide est faite (décision 5). L'exemple écrit vraiment dans le hub si on le lance : voir 7.4. |

## 7.2 Changements de contrat

Tous sont recopiés dans `docs/DESIGN.md` (11.1 pour les types, et les sections citées) et, pour le cœur, dans `docs/MODULES.json`.

- **Statut `refuted`** (`STATUSES`, juste au-dessus de `contradiction`). `contradicted` reste vrai et le plafond du contraire reste appliqué. Nouveau cas `contradiction_after_arbitration` quand une preuve contraire subsiste après un arbitrage `supports`. Nouvelles propriétés réservées `arbitrated`, `arbitrated_by`, `arbitrated_at`, `arbitration_evidence_id`, `arbitration_polarity` ; `ElementView.arbitration`. Le diff compte `introduced.refuted` à part ; `introduces_contradiction` se déclenche toujours pour un élément `refuted`. DESIGN 2.2, 4.4, 4.6, 5.5, 11.1.
- **`record_proposal_instruction.supersedes?: Ref`** et **`decide_proposal.commitment.principals?: string[]`**, à côté de `principal`. Ontologie `catalog/governance/1.1.0.yaml` ; la 1.0.0 reste publiée, inchangée. DESIGN 3.5, 5.11, 6.5, 6.6, 11.1, 13.2.
- **`traverse`** : `LIMITS.traverseElements` est remplacé par `traverseNodes` (2000), `traverseNodesDefault` (500) et `traverseLinks` (5000). Nouveaux paramètres `include_link_types`, `exclude_link_types` (`link_types` reste l'ancien nom de `include_link_types`). La sortie gagne `hops`.
- **`find_elements`** : `natural_key_prefix` (adossé à l'index de la contrainte `node_key`), `file_path_prefix`, `attributes` (égalité sur des attributs scalaires déclarés par l'ontologie ; `LIMITS.attributeFilters` = 8). **`search_existing`** : `types` (20 au plus, `LIMITS.searchTypes`). DESIGN 6.3, 6.4, 12.2.
- **Export et import** : `EvidenceSpec.deposited_by?: { principal, team }` (importeur seulement, hors de l'id de la preuve) et `SubmissionHeader.imported_from.owner?`. DESIGN 5.1, 9 et 11.1.
- **Configuration** : `KANOPAI_REQUIRE_KEYS`, `KANOPAI_SEED_REVIEWER` et un second steward de dev `steward-2` (variable `KANOPAI_KEY_STEWARD2`). DESIGN 6 et 10.4.
- **`describe_contract`** : conventions `arbitration` et `proposals`, statut `refuted`.

Écart avec le plan de l'étape 1 de H1 : le plan que l'agent avait soumis à vos questions (champ `EvidenceSpec.origin` avec les familles exportées du principal, `contributors` dans l'export) n'a pas été suivi. La revue a fait choisir le principal déposant avec vérification sur la cible. `contributors` n'est pas exporté.

## 7.3 Décisions à regarder en priorité (attention)

Les agents ont marqué ces décisions `attention`. Les plus importantes pour vous sont décrites ; les autres sont dans leurs rapports.

### Un relecteur ne peut pas relire ce qu'un outil a soumis pour lui (H2, revue)

- **Décision.** Le refus d'auto-approbation s'étend à l'équipe `on_behalf_of` et à tout principal pour lequel l'outil soumetteur peut agir (`acts_for`), sans exiger `on_behalf_of`. Les stewards sont soumis à la même règle.
- **Pourquoi.** C'est le défaut de l'E1 : la clé d'une personne relisait ce que son outil avait soumis. Rendre `on_behalf_of` obligatoire aurait cassé les producteurs existants.
- **Pour vous.** `operator` ne relit jamais une soumission d'un outil pilot ; `steward` ou `steward-2` le fait. Un développeur seul porte les deux clés steward : la table des relecteurs est dans le README.

### Le seed de dev est soumis par `steward` et approuvé par `steward-2` (H2, revue)

- **Décision.** Le seed ne s'auto-approuve plus (D16 est retirée). Un second steward de dev approuve les ancres au démarrage si `KANOPAI_SEED_REVIEWER` le nomme ; sinon la soumission reste `pending_review`.
- **Rejeté.** Un drapeau de contournement interne réservé au seed (refusé : il affaiblit la correction), une approbation à la main à chaque hub neuf.
- **Pour vous.** Un hub neuf se remplit sans geste manuel. Sans second steward, chaque redémarrage recrée une soumission de seed en attente, car il n'y a pas de dédoublonnage.

### Ce que l'import prouve se limite à ce que la cible sait des principals (H1, revue)

- **Décision.** Une preuve importée est vérifiée contre les familles de son principal déposant **dans le fichier des principals de la cible**, plafonnée à `inference` si la cible ne le connaît pas. Le propriétaire du graphe voyage dans l'en-tête et ne s'applique qu'à la création du graphe ; il n'est pas vérifié que l'équipe existe sur la cible.
- **Pour vous.** C'est la réponse au modèle de confiance entre instances que PILOT-REPORT 7 vous laissait. Les niveaux survivent à un import seulement si les deux instances ont les mêmes principals (ids et familles) ; une cible plus large que la source peut même relever un niveau. Les trois autres modèles écartés (intersection, configuration de la cible seule, mémoire des familles) restent possibles si vous préférez une règle plus stricte.

### La migration de `governance` attend un steward et bloque les écritures de gouvernance (H3)

- **Décision.** Au démarrage, `kanopai` soumet un remplacement du graphe `governance` vers la 1.1.0. Il ne s'approuve jamais seul. Tant qu'il attend, `propose`, `record_proposal_instruction` et `decide_proposal` répondent `INVALID_STATE` avec le nom de la soumission ; la revue a ajouté `propose` à cette liste, car une proposition écrite pendant l'attente serait retirée à l'approbation.
- **Pour vous.** Sur le hub, le premier redémarrage laisse une soumission en `pending_review`, qui ne contient que des éléments réaffirmés. La recommandation de l'intégration est que vous l'approuviez en personne avec la clé steward : vous êtes le steward du catalogue (partie 6, décision 5), et une approbation par l'agent sous votre identité retomberait dans les revues d'agent qui ne valent pas revue.

### `graph.replace` de `governance` passe à `graph` (H3)

- **Décision.** La 1.1.0 déclare `replace: graph` : la validation de l'en-tête refuse tout `replace_scope` sur un `replace: none`, et un changement de version l'exige.
- **Pour vous.** Un steward peut désormais soumettre un remplacement du graphe `governance`.

### `refuted` : ce qui compte comme arbitrage (H5, revue)

- **Décision.** Est un arbitre une preuve `human` non écartée, tenue par l'élément, qui a la polarité `contradicts` ou qui écarte d'autres preuves (`overrules`). Une preuve `human` qui soutient sans rien écarter est une confirmation. Deux humains non écartés de polarité opposée ne règlent rien et l'élément reste en `contradiction`, avec ou sans `overrules`. Un arbitrage `supports` ne règle que ce qu'il écarte : une preuve contraire qui reste, ou un lien `contradicts`, garde `contradiction` (cas `contradiction_after_arbitration`).
- **Rejeté.** Laisser la dernière preuve humaine l'emporter ; exiger `overrules` des deux côtés.
- **Pour vous.** Le texte `next_step` de `refuted` dit maintenant que la preuve humaine de polarité opposée rouvre la contradiction. Si vous voulez que seul un `overrules` rouvre, c'est un changement de comportement de `arbitrationOf`, qui n'a pas été fait.

### `refuted` est un statut de plus que `VISION.md` 6.4 (H5)

- **Décision.** `VISION.md` 6.4 liste cinq statuts. `refuted` est ajouté entre `gap` et `contradiction`.
- **Pour vous.** C'est un écart avec la vision à entériner ou à refuser. `VISION.md` n'a pas été modifié ; l'écart est à consigner dans la partie 1.8.

### `traverse` : deux plafonds et un défaut de 500 nœuds (H4)

- **Décision.** `limit` compte les nœuds atteints. Le plafond de 5 000 lignes de liens est fixe, parce qu'un nœud-pivot comme `unresolved:strcmp` (25 000 liens entrants) rendrait la réponse sans borne. Le défaut reste à 500 pour ne pas grossir les réponses des appelants existants.
- **Pour vous.** Les producteurs doivent demander 2 000 nœuds explicitement. `natural_key_prefix` va un peu au-delà de la demande (un filtre en plus), parce qu'aucun attribut d'ontologie n'est indexé.

### Le producteur d'exemple a écrit dans le hub (H6)

- **Décision.** Un essai de l'exemple a atteint le hub en écoute sur `localhost:3000` : cinq éléments ont été soumis à `functional/pilot` (soumission `s-20261015T093947Z-a01c9af14d4a7aff`), puis retirés (`s-20261015T094006Z-edfa22add09616fc`).
- **Pour vous.** `functional/pilot` est passé de la version 7 à la version 9 et garde cinq tombes. Tout décompte de versions, d'événements ou d'éléments retirés sur ce graphe les inclut. L'exemple a une vraie écriture par défaut, avertissement dans le guide ; il a été testé ensuite contre un faux serveur.
- **Aussi.** Le guide pose quatre règles de conduite que le noyau n'impose pas toutes : le steward vérifie que le principal engagé existe, une version publiée n'est jamais modifiée en place, une nouvelle version d'ontologie qui change ce que les producteurs écrivent passe par `propose`, et un outil n'approuve pas ses propres soumissions (cette dernière l'est maintenant).

## 7.4 Ce qui est différé ou à décider

Décisions que seul le product owner peut prendre, avant ou pendant l'intégration :

- **Feu vert** pour avancer `feat/pilot-run` (fast-forward de `integrate/hardening`), puis redémarrer le stack. Il faut d'abord `cp compose/.env.example compose/.env` (les valeurs sont celles des anciennes clés de dev) ; sans ce fichier, le serveur refuse de démarrer, voulu. Le hub actuel n'a pas non plus `KANOPAI_KEY_STEWARD2`.
- **Recalcul des huit contradictions arbitrées.** H5 recalcule l'arbitrage seulement quand une preuve `human` ou un `overrules` atteint l'élément. Les huit contradictions de `functional/pilot` (version 7) restent donc `contradiction` en base. Recommandation : un recalcul ponctuel côté noyau de l'état dérivé des éléments qui portent une preuve `human` (environ 1 h), plutôt que de redéposer vos arbitrages. Ce recalcul n'est pas écrit.
- **Contrôle (d) sur le hub réel** (un outil ne relit pas ce qu'il a soumis) : couvert par les tests, pas rejoué sur le hub, car il laisserait une soumission rejetée dans l'historique.
- **Mémoire de la VM.** Un Neo4j de test réduit tient, mais le précédent Neo4j local a été tué (code 137). Recommandation : passer la VM podman à 6 Go avant de rejouer l'export et l'import (E2), ce qui coupe le hub quelques minutes.

Non fait dans le sprint, avec le défaut du pilote correspondant (PILOT-REPORT 4.2) :

- **Contrôles du pilote** (a), (c), (d), (e) : non joués, car chacun écrit dans le hub ou demande une approbation de steward sous votre identité. Seul (b) est vrai en lecture seule sur l'ancienne image. Il n'y a pas de `docs/measurements/hardening.md`.
- **Preuves partagées d'un graphe sans remplacement** (défaut 4) : un second import d'un graphe `replace: none` (comme `governance`) dépose encore une preuve partagée de plus par entrée du catalogue. Les ids dépendent toujours de la soumission.
- **`import --dry-run`** (défaut 5) : il valide toujours chaque lot seul et peut signaler de faux `unknown_endpoint`. Aucune des corrections H1 à H6 ne le traite.
- **Le diff** (défauts 6 et 7) : les preuves d'autres graphes qui cessent de se résoudre ne sont pas listées, et la révision du code n'est pas nommée. C'est le contenu de l'estimation de 6 h de l'E1.
- **Le graphe `governance`** (défaut 10) est toujours absent d'un export par ancre.
- **Les instructions de gouvernance en double déjà écrites en 1.0.0** : la migration n'invente pas de liens `supersedes` ; elles restent courantes, et la première correction les marque toutes `current: false`.
- **Une migration limitée à 5 000 éléments** (une seule soumission) : sans effet sur le graphe `governance` du pilote.
- **L'arbitrage porté par un élément A qui écarte la preuve d'un élément B** change le niveau et le statut de B sans enregistrer d'arbitrage sur B (DESIGN 4.6).
- **`docs/DECISIONS.md` partie 1.8** n'a pas d'entrée pour `refuted`, et `docs/MODULES.json` ne cite que `governance/1.0.0.yaml` (fichier historique).
- Les budgets des producteurs d'élévation et de `data_access` (500 nœuds, deux éléments par nœud) sont inchangés, et la mesure de la traversée de `XPilca05.cpp` n'est pas refaite.

---

# Partie 8. Pont Pro*C (2026-10-15)

Le pont Pro*C met en œuvre `docs/PROC-BRIEF.md`. Deux travaux ont été faits chacun dans leur branche, puis fusionnés dans `feat/post-pilot` avec `--no-ff` : le pont dans `producers/codegraph` (B1, `8cfc779`) et le changement du scanner `data_access` (B2, `31cf9f5`). Chiffres et vérifications : `docs/measurements/proc-bridge.md`.

**État de la livraison.** Le code est fusionné et testé : `pnpm lint` est vert, `pnpm test` (unitaires et intégration) passe 1 069 tests et en ignore 5. Les images du producteur sont reconstruites avec le pont. En revanche, **le ré-index sur le hub n'a pas eu lieu** : le système de permissions de la session a refusé `podman-compose down`, `podman rm` des conteneurs arrêtés et `podman-compose run --rm --no-deps codegraph-index`, qu'il faut pour recréer `codegraph-index` sur la nouvelle image avec Neo4j arrêté. Rien n'a été contourné et la stack a été remise dans son état d'origine (technical v9, data_access v3, functional v10, aucune soumission). Le remplacement de `technical/pilot`, sa revue, le remplacement de `data_access`, la ré-élévation et les chiffres APRÈS restent à faire ; les commandes exactes sont dans `docs/measurements/proc-bridge.md` section 4.

## 8.1 Ce que fait le pont

- Après la copie de la base de code et avant `codegraph init/index`, `proc-bridge.ts` écrit à côté de chaque `X.pc` un fichier fantôme `X.pc.kanopai.cxx` de mêmes lignes. Chaque instruction `EXEC SQL / ORACLE / TOOLS / IAF` y est effacée caractère par caractère (sauts de ligne conservés) : dans une fonction, son premier caractère devient `;` (instruction vide) ; au niveau du fichier, elle devient des espaces. Commentaires, chaînes, directives et déclarations de variables hôtes sont conservés.
- Au relevé du SQLite de CodeGraph, les chemins du fantôme sont ramenés au chemin `.pc` (`files.path`, `nodes.file_path`, noms des nœuds fichier). Les clés ressemblent à `function:Libraries/LibCatDll/Catdll/PCNatu.pc#PCNATUFetch`. Le nœud fichier `.pc` porte `proc_bridge: true` et `proc_sql_statements`, sans changer l'ontologie `technical@1.0.0`.
- `PROC_BRIDGE=0` (configuration, compose, `.env.example`) supprime les fantômes et le manifeste.
- Côté `data_access` (B2), la sélection de la source ne change pas : le scanner prend déjà la méthode ou la fonction la plus interne, sinon le nœud fichier, sinon un manque `unindexed_file`. Il compte maintenant les fichiers et instructions Pro*C encore sans nœud technique (`TOOL_VERSION` 0.2.0) et complète par préfixe de clé les fichiers `.pc` tronqués par `traverse`.

## 8.2 Décisions à regarder en priorité (attention)

### Le fantôme est lu comme du C++ (`.kanopai.cxx`), pas comme du C

- **Décision.** `X.pc.kanopai.cxx`, à côté du `.pc`, langage `cpp`.
- **Raison.** Le `.gitignore` de pilot exclut `*PC[a-zA-Z0-9]*.cpp` et CodeGraph le respecte : un fantôme `.pc.cpp` donne 0 fonction (mesuré). Le Pro*C de pilot est du Pro*C++ (351 fichiers sur 357 utilisent `::`). En C, on trouve les 87 fonctions de l'extrait mais seulement 13 variables au lieu de 32.
- **Écart avec le brief.** Le brief proposait `X.pc.c`.

### Instructions effacées sur place, sans appel marqueur

- **Décision.** Chaque caractère devient un espace, aucun texte SQL n'est recopié.
- **Raison.** Les numéros de ligne et les colonnes sont conservés. Un appel marqueur `__kanopai_sql_N()` aurait créé environ 8 000 références non résolues ; un commentaire contenant le SQL serait devenu la docstring de la fonction suivante.
- **Écart avec le brief.** Le brief proposait `__kanopai_sql_N(); /* EXEC SQL ... */`.

### `sqlca`, `oraca` et `sqlstm` laissés tels quels

- **Décision.** Seules les instructions `EXEC` sont neutralisées.
- **Raison.** Ce sont des structures valides de `<sqlca.h>`, inclus par tous les `.pc` ; CodeGraph donne 0 erreur d'analyse sur les 357 fichiers sans réécriture.

### Prélude `VARCHAR` sans ajouter de ligne

- **Décision.** Un `typedef` de `VARCHAR` est placé au début de la première ligne hors commentaire et hors directive, seulement si le fichier déclare `VARCHAR`.
- **Pour vous.** Pilot n'en déclare aucun (0 fichier sur 357) : le prélude est testé mais inactif.

### Chemin réécrit en SQL à la lecture, `codegraph_id` laissé brut

- **Décision.** `index-db.ts` et `mapping.ts` lisent les chemins à travers une expression `CASE` ; les jointures restent sur les colonnes brutes pour garder les index de CodeGraph. `codegraph_id` garde l'identifiant de CodeGraph, qui nomme le fantôme. Un index contenant à la fois `X.pc` et son fantôme est refusé comme collision de clés (code de sortie 4).

### Manifeste et vérification du hash

- **Décision.** Le nombre d'instructions vient de `WORKDIR/<app>.proc-bridge.json` et n'est donné que si le hash du contenu correspond à la ligne `files` indexée. Sinon la note de preuve dit « unrecorded version ».

### Fixtures sans base CodeGraph commitée

- **Décision.** Six `.pc` d'exemple (162 Ko) sont commités ; le test de bout en bout avec CodeGraph 1.6.2 ne tourne que si `PROC_BRIDGE_CODEGRAPH_BIN` est défini (il passe en local). Une base de l'extrait pèse 635 Ko, au-dessus de la limite de 200 Ko du brief.

### Source de la fonction côté `data_access` (B2)

- **Décision.** Aucune modification de la logique de sélection ni variable `PROC_BRIDGE` dans le scanner. Les liens `declares` restent réservés aux `unindexed_file` et l'attribut `functions` d'`embedded_sql` aussi (catalogue `data_access@1.1.0` figé) : une instruction qui retombe sur un nœud fichier indexé ne porte donc pas de noms de fonctions.
- **Pour vous.** `TOOL_VERSION` passe de 0.1.0 à 0.2.0, ce qui signale aux lecteurs du hub que les règles de lecture ont changé.

### Arrêter Neo4j pour ré-indexer, et ne pas contourner le refus

- **Décision.** J'ai voulu arrêter la stack (`down` sans `-v`) avant le ré-index complet, au lieu de `up -d --build` sur la stack en marche. Le refus de permission n'a pas été contourné.
- **Raison.** Les pics mémoire de CodeGraph (environ 1,8 Go) et de Neo4j (environ 2 Go) ne tiennent pas ensemble dans la VM de 3,7 Go.

## 8.3 Écart avec le brief : la prémisse sur les appels ne tient pas

Le brief attendait environ 1 800 manques d'appel résolus, parce que 1 823 fonctions Pro*C seraient appelées par leur nom depuis du C ou du C++. Vérification sur les sources :

- Hors des en-têtes `PC*.h`, **74** des 6 331 noms de fonctions sont suivis de `(` dans les fichiers C et C++, à 102 endroits, tous dans des `.cpp` (souvent du code commenté de fichiers `PC*.cpp` générés).
- Le hub ne compte que **39** manques `unresolved_reference` portant un nom de fonction Pro*C, contre environ 1 800 attendus.
- Les noms apparaissent surtout dans les 360 descripteurs JSON (`"pcFonction": "PCNATUFetch"`, 4 676 noms). La couche C++ (`PlDBClass`, `IPlStatement`) n'appelle pas le Pro*C ; le descripteur relie les méthodes (`SelectCle`, `Fetch`) aux fonctions par le nom seulement.

**Conséquence.** Le pont apporte environ 6 446 nœuds fonction et doit faire passer les 6 997 liens `embedded_sql` des `.pc` d'un manque `unindexed_file` à une fonction avec preuve `code`. Il n'ouvre presque pas le chemin exécutable vers le Pro*C : l'élévation devrait très peu bouger (537 liens relevés, 240 « non trouvés » au pilote). Ce sont des attentes, à remplacer par les chiffres APRÈS.

## 8.4 Défauts rencontrés

- `list_gaps` renvoie dans `counts` les compteurs de tout le graphe (`sumCounts` dans `server/src/read/api.ts`) et ignore les filtres `type` et `kind` ; pour compter les manques `unresolved_reference` il a fallu paginer 203 pages.
- `find_elements` refuse `limit` au-dessus de 200 sans que l'indice le dise.
- Le brief n'avait pas vérifié son nombre d'appels contre les sources avant approbation du plan (8.3).
- Le fichier `producers/functional/src/main.ts` apparaît modifié (mode 100644 vers 100755) sans que ce travail y soit pour quelque chose ; il n'est pas commité.
- Si un répertoire entier contenant des `.pc` est supprimé de la base de code, rsync ne peut pas le supprimer au premier passage (il contient les fantômes exclus) : un ré-index de plus.

## 8.5 Chiffres avant et après

Lus sur le hub en tant que `reader` le 2026-10-15.

| Mesure | AVANT | APRÈS |
|---|---|---|
| `technical/pilot` : nœuds / liens | 163 642 / 498 190 (v9) | non mesuré |
| Manques `unresolved_reference` | 40 528 (24 733 `unresolved_target`, 15 795 `external_dependency`) | non mesuré |
| dont nom de fonction Pro*C | 39 | au plus 39 résolus (attendu) |
| Nœuds `file` et `function` sous un chemin `.pc` | 0 / 0 | environ 6 446 fonctions (attendu) |
| `embedded_sql` total (`data_access` v3) | 10 394 | non mesuré |
| dont source `unindexed_file` | 7 042 (6 997 depuis des `.pc`) | environ 45 attendus (3 `.cpp` et les `.pc` sans nœud) |
| dont source `method` / `function` / `file` | 3 211 / 133 / 8 | environ 6 997 de plus côté `function` (attendu) |
| Nœuds `unindexed_file` | 330 (327 `.pc`, 3 `.cpp`) | non mesuré |
| `functional/pilot` (v10) | hypothèse 6 316, assertion 544, manque 246, réfuté 8 | élévation non rejouée |

## 8.6 À décider et à faire

- **Décision pour vous.** (1) Autoriser les opérations podman sur la stack, ou les lancer vous-même, pour obtenir le gain `data_access` mesuré. (2) Ensuite seulement, si l'objectif reste l'élévation, ajouter une liaison « méthode DB vers fonction PC » tirée des descripteurs JSON. Recommandation : (1) d'abord, peu coûteux, puis décider de (2) au vu des chiffres APRÈS.
- **À faire pour (1).** `down` (jamais `-v`), `REUSE_INDEX=0 up -d --build`, revue du remplacement `technical/pilot` en tant que `steward`, scanner `data_access`, ré-élévation, puis remplir les sections 5 et 6 de `docs/measurements/proc-bridge.md`.
- **Différé.** Lien `declares` et attribut `functions` pour les `.pc` indexés ; comportement de `label_contains` et de `natural_key_prefix` sur un `.pc` de plus de 250 fonctions, non essayé sur le hub ; manques d'appel réellement résolus, non mesurés.


### 8.bis Après le run sur le hub (2026-10-15, orchestrateur)

Le run bloqué par les permissions de l'agent a été fait par l'orchestrateur : réindexation avec le pont, scanner, élévation. Chiffres dans `docs/measurements/proc-bridge.md` section 5. En résumé : `technical/pilot` v10 avec 357 fichiers `.pc` et 6 446 fonctions Pro*C (12 940 nœuds créés, rien cassé ailleurs, auto-approuvé) ; `data_access/pilot` v4 avec 41 194 liens `embedded_sql` au lieu de 10 394, 37 930 partant de fonctions Pro*C avec preuve `code`, plus aucun fichier Pro*C sans nœud technique ; élévation rejouée, 549 liens montés au lieu de 537, l'écart venant du budget de traversée et non du Pro*C.

**Décision à prendre par le product owner** : le chemin exécutable → couche C++ `PlDBClass` → fonction Pro*C n'est pas dans le code que CodeGraph lit, il est dans les 360 descripteurs JSON de `codebasetest/JSON/` (`"pcFonction"`). Un producteur de ces descripteurs ajouterait les liens `depends_on` méthode → fonction Pro*C avec preuve `configuration`, et donnerait à l'élévation le chemin qui lui manque. Environ une demi-journée d'agent.

### 8.ter Producteur des descripteurs JSON (2026-10-15, décision du product owner)

Construit et exécuté le jour même : ontologie `data_access@1.2.0` (types `descriptor`, `descriptor_binding`, `descriptor_declares`), producteur `producers/descriptors`, élévation qui suit les liaisons. Résultat sur pilot : 5 527 liaisons lues dans 360 descripteurs, 5 125 résolues (93 %), et l'élévation monte 666 liens fonctionnels en `asserted` au lieu de 549, dont 467 désormais fondés sur une instruction `EXEC SQL` de la fonction Pro*C atteinte depuis l'exécutable, à quatre ou six sauts, au lieu d'une recherche de texte. Les liens cherchés et non trouvés passent de 268 à 151. Chiffres complets dans `docs/measurements/proc-bridge.md` section 6.

Décisions à attention : la source d'une liaison est la méthode `DB<Objet>::<nom>` si la classe la définit, sinon la classe, sinon le fichier d'en-tête `DB<Objet>.h` (5 006 cas sur 5 527), parce que les opérations vivent dans le template `PlDBClass` et que CodeGraph ne crée pas de nœud classe derrière la macro d'export ; une liaison est la déclaration du descripteur, pas un appel observé dans le code, et sa preuve est `tool` (lecture déterministe d'un fichier de configuration) ; le producteur écrit un delta pur et doit être rejoué après chaque scan `data-access`, dont le remplacement retire ses éléments (même principal, donc non signalé par le diff : à surveiller).

---

# Partie 9. Chantier processus : le dénouement d'un ordre de bourse (2026-10-15)

Vision du product owner : stocker des processus à la manière de BPMN, chaque étape avec ses preuves sourcées et reliées à tous les autres graphes, pour aller du processus à la ligne de code. Décisions prises avec lui : sous-ensemble BPMN minimal extensible par proposition ; nouvelle ontologie `process` reliée à `functional` plutôt qu'un enrichissement ; découverte par un agent depuis le code et les SPEC puis validation en atelier ; présentation simple pour l'instant, export BPMN 2.0 et page HTML autonome, le frontend complet étant renvoyé à plus tard (idées consignées dans `docs/FRONTEND-IDEAS.md`).

## 9.1 À regarder en priorité

- **Un seul graphe de processus par application** (`process/pilot`), chaque clé portant l'identifiant du processus, parce qu'un identifiant de graphe n'admet qu'une barre oblique et ne se compose que de types d'ancres. Conséquence : re-découvrir un processus est un delta, pas un remplacement de graphe. À revoir si plusieurs processus cohabitent et qu'un remplacement par processus devient nécessaire : c'est alors une évolution du noyau.
- **Le sens des liens `implements`** suit la vision 6.6 et le précédent de `functional` : `realizes` va du nœud fonctionnel vers la tâche, `implemented_by` du code vers la tâche. "Qu'est-ce qui réalise cette étape" est un saut entrant.
- **Une étape que personne ne peut sourcer n'est pas elle-même un manque** : son lien `realizes` ou `implemented_by` part d'une `unresolved_reference` et est déclaré manque, comme pour les traitements de `functional`.
- **Les preuves des étapes lues dans le code sont des `inference`** du principal `process-pilot`, qui n'a pas le droit de déposer `code` ; c'est l'élévation qui monte les liens avec une preuve `code`. Résultat : 79 des 115 liens vers le code et les données sont `asserted` ; les 17 tâches restent `hypothesis` tant que l'atelier ne les a pas confirmées.
- **Le déclencheur du dénouement est une passerelle exclusive** "qu'est-ce qui dénoue l'ordre ?" entre le fichier d'information du dépositaire central et le bouton Dénouer ; BPMN dessinerait une passerelle événementielle, absente du sous-ensemble.
- **Le modèle suit un ordre de vente** ; les spécificités d'achat (ATTENTE ENCAISSEMENT, prélèvement SEPA automatique) sont des questions d'atelier, pas des étapes inventées.
- **Les tables sans DDL** (`LSOR`, `VALU2SORD`, `VSALE`, `STLI`, `STLR`) donnent 18 liens `uses_data` déclarés manques `missing_source` : le schéma de référence `Bases/Dev` ne les contient pas.
- **Le producteur réutilise le code de soumission de `functional`** (dépendance de paquet) au lieu de le copier ; export et rendu lisent par la clé reader, la soumission par `process-pilot`, `KANOPAI_API_KEY` l'emporte pour l'atelier.
- **L'élévation est généralisée par profil d'ontologie** (`GRAPH` choisit le graphe, l'ontologie choisit les types de liens à monter), pas forkée. Un effet de bord mesuré à vérifier : un traitement `functional` dont le seul `code_implements` vient d'une méthode est désormais exploré depuis cette méthode.
- **Vérification BPMN hors ligne limitée** : le XSD OMG et bpmn-js ne sont pas disponibles hors ligne ; les invariants de structure sont testés, la validation dans bpmn.io ou Camunda Modeler reste à faire à la main.

## 9.2 Chiffres

Voir `docs/measurements/process-pilot.md` : 6 couloirs, 17 tâches, 7 passerelles, 37 flux, 293 liens dont 77 vers le fonctionnel, 54 vers le code et 61 vers la base, 27 manques déclarés, 421 preuves ; élévation 79 liens montés sur 115 ; traversée d'une tâche jusqu'aux tables `STLI` et `STLR` en trois sauts.

## 9.3 L'atelier et l'état final (2026-10-15)

Douze questions sur dix-sept tranchées par le product owner, appliquées par un delta soumis sous son principal `operator` et revu par le steward (retrait de deux flux de l'agent de découverte, donc revue obligatoire). Résultat : 20 tâches dont 7 `confirmed` par sa parole, 12 `asserted` par le code, 1 `hypothesis` ; 87 liens sur 130 prouvés par l'élévation ; BPMN et page régénérés. Détail dans `docs/measurements/process-pilot.md` section 6.

Décisions à attention : une preuve `human` partagée par question plutôt qu'une par élément ; la branche achat suit l'ordre donné par le product owner, comptabilité définitive puis prélèvement, alors que le code génère le prélèvement au rapprochement, avant la comptabilité définitive, et bloque le statut DENOUE sur ECHEC PRELEVEMENT (`CStockOrder.cpp:12215-12221`) : c'est la question Q18, à trancher en atelier ; la tâche de prélèvement manuel vient du code seul et reste `hypothesis` ; `XSord05` a son propre couloir parce que c'est un programme à part ; le sous-processus de dénouement comptable est un manque déclaré sur les deux tâches de comptabilité ; une redécouverte par `process-pilot` devra reprendre les éléments ajoutés par l'atelier, sinon son remplacement les retirera.

---

# Partie 10. Chantier frontend, ronde 1 : les maquettes (2026-10-15)

Vision du product owner : commencer le frontend par le design, avec Claude Design, pour se projeter ensemble sur des maquettes avant d'écrire du code, sous la charte Capgemini (brand book de mars 2026, jetons dans `docs/BRAND-TOKENS.md`). Persona retenu : le consultant en delivery. Le canevas (privé, cinq écrans en 1440 px, le processus en grand en 1920 px) est à https://claude.ai/artifact/6Ga9ug7c9M1RKw5krnWCuD ; les décisions sont dans `docs/FRONTEND-BRIEF.md`, les sources des maquettes restent hors du dépôt parce qu'elles portent le vocabulaire du client. Toutes les décisions ci-dessous ont été prises avec le product owner, une question à la fois.

## 10.1 À regarder en priorité

- **Le hub est celui du client.** Hébergé chez lui, il ne porte que ses applications ; la barre de gauche porte son logo et un accent de couleur, KanopAI et Capgemini signent en pied. La page portefeuille (plusieurs applications) viendra quand il y en aura plusieurs.
- **Un seul utilisateur, le consultant de la mission.** Pas de gestion de comptes dans cette ronde ; l'expert du client répond en séance par l'intermédiaire du consultant, dont le principal signe les preuves `human`. Les droits de lecture par ancre (VISION 5.4) restent à construire avant tout partage.
- **L'atelier est un graphe.** Ontologie `workshop` (séance, question, réponse, note de contexte avec un état ouvert / traité), reliée aux éléments par `concerns` et `decides`, un graphe par application, entrée par la voie des propositions. Le frontend l'écrit par le MCP, les agents la lisent comme le reste ; rien dans le noyau.
- **Le cycle agent reste hors du frontend.** Le consultant lance l'agent avec la skill ; l'agent lit les notes ouvertes par le MCP et les ferme ; le frontend affiche « en attente d'un agent ». Le serveur ne devient pas un orchestrateur d'agents : ce serait un chantier lourd (clés de modèle chez le client), à présenter à part si le besoin vient.
- **La file de validation est une opération de lecture du noyau** (`list_pending_decisions` sur une ancre), pas une composition du frontend, pour que les agents voient la même file. Elle porte pour chaque demande sa nature (question à poser, matière à fournir, travail d'agent, décision de gouvernance), son audience et son score.
- **L'audience** (métier, technique, gouvernance, parfois deux) est déclarée par ontologie dans le catalogue et corrigée par quelques règles (preuve code manquante ou DDL absent : technique ; contradiction code / humain : les deux). Demande du product owner : tout le monde n'assiste pas à tous les ateliers, il faut choisir les éléments avant de lancer un entretien. Sur pilot aujourd'hui : 10 éléments métier, 4 techniques, 0 gouvernance, Q18 à deux voix.
- **Le score « ce que ça débloque »** compte les liens, flux et nœuds dont le statut monterait si la demande était résolue (dépendants directs puis chaîne bornée, bonus quand un chemin processus → code se complète). Défini une fois, dans le noyau.
- **Les trois réponses de l'expert** ont une sémantique fixée : « oui » donne une preuve `human` qui porte l'élément à `confirmed` ; « non » met l'élément en `contradiction` (mécanisme corrigé le soir même, partie 11 : un lien `contradicts` depuis la réponse, pas une preuve `human`, qui serait un arbitrage et réfuterait l'élément) et le ramène en file avec la correction en note, le consultant arbitre après avoir vérifié le code (Q18 montre que l'expert peut avoir une SPEC ancienne en tête) ; « je ne sais pas » est une note « sachant à trouver », rien ne change. Une seule soumission par séance, relue à la clôture.
- **L'extrait de code à la demande** suppose que le frontend lise le dépôt au snapshot indexé : le hub ne stocke pas le code. Point à garder en tête pour l'hébergement chez le client (le checkout doit être accessible au frontend).
- **Les vues de l'explorateur sont des requêtes Cypher stockées dans le hub** (ontologie `view` : nom, requête, paramètres, présentation, portée), exécutées par une opération `run_view` en lecture seule et bornée, créées par une skill `kanopai-view`. Point lourd à surveiller : Neo4j Community n'a pas de contrôle d'accès par rôle, l'exécution de Cypher stocké doit passer par le compte reader, une transaction de lecture, un délai et un plafond de lignes, et un filtrage des clauses d'écriture. La cartographie applicative d'un SI entier, demandée par le product owner, est une vue sur les ancres : quelques dizaines de nœuds, donc dessinable ; pas de dessin global de graphe ailleurs (176 544 nœuds techniques ne se lisent pas).
- **Le processus en grand** manquait : il s'ouvre depuis l'explorateur (graphe `process`, onglet Diagramme) avec le viewer bpmn-js complet et le panneau de preuves au clic, l'équivalent de la page HTML générée.
- **Deux constats faits en dessinant** : le graphe `process/pilot` n'a pas de périmètre déclaré (le producteur ne le renseigne pas, à corriger) ; les libellés des tâches sont en anglais parce que l'agent de découverte les a écrits ainsi, alors que l'interface est en français et que le vocabulaire du client est français. **À décider par le product owner : la langue des libellés produits par les agents** (proposition : la langue du client, le français pour pilot, l'anglais restant réservé aux identifiants et au code).

## 10.2 Le chantier suivant

Les maquettes supposent trois briques qui n'existent pas encore : l'ontologie `workshop`, l'opération de file avec audience et score, l'ontologie `view` avec `run_view`. Le brief `docs/FOUNDATIONS-BRIEF.md` les décrit, avec le périmètre du producteur process, avant une ronde 2 du frontend (choix de la pile technique, à présenter au product owner). Merge sur `main`, tag `v0.6`.

## 10.3 Décisions du product owner sur le chantier suivant (2026-10-15, soir)

- **Les trois briques, dans l'ordre** workshop, file, vues, plus le périmètre du producteur process ; deux workflows, arrêt après la conception pour relecture. Alternatives écartées : workshop et file seulement (les vues attendaient un deuxième client) ; le frontend tout de suite sur des données simulées (travail à refaire).
- **La langue du client pour ce que les agents écrivent** : libellés, descriptions et notes en français pour pilot, identifiants et code en anglais ; les 20 tâches du processus sont retraduites par un delta. Alternatives écartées : tout en anglais (l'expert lit des étapes en anglais en séance) ; un attribut par langue (double travail).
- **L'audience** : clé `audience` lue dans le catalogue quand une ontologie la déclare (les nouvelles), table de défaut dans la configuration du serveur pour les six ontologies existantes, sans migration maintenant. Alternative écartée : re-versionner les six ontologies tout de suite (six migrations à approuver, une demi-journée de plus).

---

# Partie 11. Chantier fondations : les décisions avant le code (2026-10-15, soir)

Un workflow de conception (trois concepteurs, un relecteur) a lu le noyau et le hub avant d'écrire. Aucun document n'est sorti : la consigne « pose des questions, pas de document » avait fuité vers les agents par les instructions globales (corrigé). Mais leur analyse a trouvé deux erreurs dans le brief et mesuré ce que la file doit affronter. Le product owner a tranché, question par question ; le détail est dans `docs/FOUNDATIONS-BRIEF.md` section 1.ter.

## 11.1 À regarder en priorité

- **Le « non » de l'expert n'est pas une preuve `human`.** Dans le noyau, une preuve `human` qui contredit est un arbitrage : l'élément passe en `refuted` et sort de la file, ce n'est pas la sémantique voulue. Décision : la réponse « non » est un nœud du graphe workshop relié à l'élément par un lien de classe `contradicts` ; l'élément passe en `contradiction` sans être tranché, revient en file avec la correction, et le consultant arbitre ensuite par une preuve `human`. Alternatives écartées : laisser l'expert trancher (le cas Q18 montre le risque) ; changer la règle d'arbitrage du noyau (une demi-journée sur le cœur, risque sur les données).
- **Une séance close est un lot de soumissions, pas une.** Une soumission ne vise qu'un graphe (`foreign_element` sur une preuve d'un autre graphe). Le producteur envoie d'un coup la soumission du graphe workshop puis une soumission de preuves par graphe touché, et affiche un seul récapitulatif. Alternative écartée : des soumissions multi-graphes dans le noyau, chantier lourd.
- **Quatre réponses, pas trois.** La séance du 15 octobre était surtout faite de réponses ouvertes qui ont changé la structure du processus. « Réponse libre » : le texte devient une note ouverte pour un agent, rien ne change sur l'élément en séance ; l'agent fait le delta et cite la séance comme preuve `human`.
- **La revue reste obligatoire** pour une séance qui contient un « non » (elle introduit une contradiction) : un second humain, le steward. Les séances sans « non » s'auto-approuvent. Pas d'exception pour l'ontologie workshop.
- **La file est faite de lots.** Mesuré : pilot porte 219 846 manques et 52 661 hypothèses ; une file élément par élément n'est ni lisible ni calculable. Un item par lot (graphe × nature × type ou raison), avec vingt exemples et un cursor ; seules les questions d'atelier et les contradictions sont des items à l'élément. Le graphe technique n'apparaît qu'en lots.
- **Le score est un comptage de structure, borné**, pas une prédiction : le noyau ne propage les statuts qu'à un saut. Dépendants encore sous `asserted` à un puis deux sauts, budget de `traverse`, bonus quand l'item est le seul maillon faible d'un chemin tâche → code → table. Alternative écartée : rejouer le moteur de statut (un jour de plus, risque mémoire).
- **Chaque nouvelle vue est relue par un humain** avant de pouvoir s'exécuter : une vue est du Cypher que le serveur exécute pour tout lecteur, celui qui l'écrit tient la frontière de sécurité. Un graphe `views` global, toujours en revue comme les ancres. À l'exécution, en plus : transaction de lecture, paramètres liés, plan de requête vérifié (pas d'écriture, pas de `LOAD CSV`, pas de procédure hors liste, pas de parcours complet : le relecteur a montré qu'un contrôle textuel laisse passer `LOAD CSV` et un parcours de 800 000 éléments), délai et plafond.
- **Pas de Cypher libre depuis le frontend** : le panneau montre la requête de la vue, en lecture seule ; le Cypher libre reste dans Neo4j Browser avec le compte lecteur.
- **Une séance vit en local jusqu'à sa clôture** ; le hub ne voit rien avant le lot.

## 11.2 Décisions de détail (prises par l'orchestrateur)

Séance 1 du 15 octobre écrite seulement dans `workshop/pilot`, ses réponses citant la soumission déjà appliquée, sans redéposer de preuve ; une séance est un nœud, pas une ancre (le type d'ancre `workshop` d'`anchors@1.0.0` reste pour les séries) ; clé `audience` optionnelle dans la grammaire des ontologies, table de défaut `compose/config/audiences.yaml` pour les sept ontologies existantes (`anchors` compris) ; la langue du client fixée dans le producteur process lui-même, le delta de retraduction n'étant qu'un rattrapage ; vues de base en anglais, vues du client dans sa langue ; `run_view` renvoie des lignes, la présentation BPMN ne renvoie que l'identifiant du processus ; pas de document de conception, les agents passent au code ; estimation revue à environ quatre jours et demi d'agent.

## 11.3 Ce qui reste ouvert

Rien de bloquant. À vérifier à la fin du chantier : que les 13 items de la maquette sortent bien de la file avec leurs natures et audiences, et que les trois vues de base tournent dans les bornes.


## 11.4 Décisions des agents d'implémentation (2026-10-15, cloud)

Quatre paquets sont codés sur la branche `feat/foundations-58x2ea` : F0 (clé `audience`), F1 (`workshop` et son producteur), F2 (`list_pending_decisions`), F3 (`view` et `run_view`), plus F4 (périmètre et langue du producteur process). Rien n'a tourné sur le hub : les agents n'avaient ni podman ni Neo4j. Les décisions ci-dessous sont celles qui méritent le regard du product owner ; elles sont groupées par paquet.

### F0 et F2 : audience et file

- **Audience résolue côté serveur.** Décision : `get_catalog` et `get_ontology` renvoient l'audience effective (clé de l'ontologie, sinon table, sinon vide), et `get_catalog` liste aussi le vocabulaire `audiences`. Pourquoi : le frontend ne doit pas refaire le repli. Alternatives écartées : n'exposer que la clé déclarée (les sept ontologies existantes resteraient vides) ; mettre la table dans `describe_contract`. Conséquence : trois champs ajoutés au contrat MCP, rien de retiré.
- **Format de `compose/config/audiences.yaml`.** Décision : `ontologies: { <nom>: <audience> | [<audience>, <audience>] }`, fichier absent = table vide, fichier mal formé = arrêt du démarrage (`KANOPAI_AUDIENCES`). Pourquoi : même discipline que `principals.yaml`. Alternatives écartées : table plate sans enveloppe ; ignorer silencieusement un fichier faux. Conséquence : une faute de frappe bloque le démarrage.
- **`audienceOf(catalog, table, nom, version?)` hors de `Catalog`.** Décision : une fonction, la table voyage dans `ReadContext.audiences`. Pourquoi : le chargeur de catalogue reste indépendant de la configuration serveur. Alternative écartée : `loadCatalog(dir, {audiences})` et une méthode sur `Catalog` (toucherait toutes les doublures). Conséquence : aucun changement du noyau.
- **Les lots sont graphe × statut ou graphe × raison de manque, pas graphe × type.** Décision : un lot a un type nul, sauf les lots workshop. Pourquoi : `counts_json` ne combine jamais statut et type ; compter par type reviendrait à un décompte groupé sur 219 846 lignes à chaque appel. Alternatives écartées : décompte groupé (coût non borné) ; compteurs combinés à l'application (changement du noyau). Conséquence : les 5 tables sans DDL ne forment pas un lot : leurs 18 liens `uses_data` sont dans le lot process de leur raison.
- **Les hypothèses « cherchées et non trouvées » ne se distinguent pas.** Décision : toute hypothèse d'un graphe autre que process est un lot `agent_work` technique (« lancer l'élévation »). Pourquoi : le hub n'enregistre pas qu'une recherche a échoué (PILOT-REPORT, section 6). Alternatives écartées : un marqueur dans le noyau ; la ranger en matière à fournir. Conséquence : l'item 9 de la maquette montre tout le lot fonctionnel (6 194 le 15 octobre), pas 240. Enregistrer « cherché, non trouvé » reste une décision produit.
- **Scores calculés pour tous les items à l'élément, en trois lectures groupées** (saut 1, saut 2, chemin), chacune plafonnée. Pourquoi : trier toute la file exige tous les scores ; une lecture par item coûterait jusqu'à trois requêtes chacune. Alternatives écartées : scorer la page seule (ordre faux) ; un `traverse` par item. Conséquence : un élément très connecté peut épuiser le budget et marquer tous les items `truncated` ; à vérifier sur pilot.
- **Définition du score.** Sous `asserted` = `hypothesis`, `to_confirm` ou `contradiction` (ni `gap` ni `refuted`) ; classes suivies `implements`, `depends_on`, `precedes` dans les deux sens, jamais `contains` ni les ancres ; bonus de 10 quand l'item est le seul maillon faible d'un chemin code → tâche → table. Pourquoi : borné et explicable (suivre `contains` ramènerait des couloirs entiers). Alternatives écartées : toutes les classes (explose sur le technique) ; un bonus par chemin. Conséquence : le texte d'explication fait partie du score ; les chiffres de la maquette peuvent différer.
- **Une source à l'élément de plus de 50 devient un lot.** Contradictions, hypothèses process, questions et notes d'atelier : au-delà de 50, un lot déplié par `list_gaps` ou `find_elements`. Alternatives écartées : tronquer en silence ; ne rien plafonner. Conséquence : les liens process en hypothèse peuvent apparaître en lot.
- **Doublons et audience des items d'atelier.** Une question est scorée sur l'élément qu'elle concerne (champ `concerns`) ; la contradiction ou l'hypothèse déjà nommée par une question est retirée ; les notes `expert_to_find` ne sont pas listées (leur question est l'item). L'audience est celle de l'ontologie de l'élément concerné, sinon celle de `workshop`. Conséquence : le champ `element` d'un item d'atelier est le nœud question ou note, jamais l'élément concerné.
- **Contradiction code / humain.** Côté code : preuve `code` non dépassée ou famille de support `code`. Côté humain : preuve `human` non dépassée, ou lien `contradicts` actif dont l'autre bout est un nœud workshop (un « non »). Pourquoi : le « non » de F1 est un lien, pas une preuve (brief 1.ter). Conséquence : une lecture de preuves et une lecture `contradicts` par appel ; la troncature de cette dernière n'est pas signalée (ne touche que l'audience).
- **Périmètre des items de gouvernance.** Sur une ancre : soumissions `pending_review` des graphes de l'ancre, de `governance` et d'`anchors`, et toutes les propositions ouvertes ou instruites. Sur un graphe : ses soumissions ; les propositions seulement pour `governance`. Plafond de 50. Alternative écartée : filtrer les propositions par `proposal_concerns`. Conséquence : les items décidés (ligne grisée) ne sont pas renvoyés ; le frontend les lit avec `list_submissions`.
- **Nature de chaque raison de manque.** `missing_source`, `unresolved_target`, `external_dependency`, `unsupported_format` = matière à fournir ; `parse_failure`, `ambiguity`, `unresolved_anchor`, `below_threshold`, `other` = travail d'agent ; `missing_source` toujours technique. Conséquence : `technical/pilot` montre de gros lots de matière à fournir (appels de bibliothèques surtout) ; le frontend voudra peut-être les rétrograder. *Revu le 16 octobre (11.7) : sur les graphes de code, ces lots deviennent du travail d'agent.*
- **`open --from` lit les pages de la file telles quelles.** F1 et F2 s'étaient mal compris sur la forme de la référence d'élément ; le relecteur a fait lire à `open --from` la forme de F2 (graph_id, natural_key, type) et refuse les lots, soumissions et propositions (code 4, « dépliez le lot d'abord »). Alternative écartée : changer le contrat de F2 pour la commodité d'un producteur.

### F1 : workshop

- **Audience de `workshop` : `[business, governance]`.** Pourquoi : questions pour l'expert métier, arbitrages et revues pour le consultant et le steward. Alternative écartée : métier seul.
- **Clés naturelles.** Séance `<application>-<date>-<n>` ; `session:<sid>`, `question:<sid>/q<n>`, `answer:<sid>/q<n>` (une par question), `note:<sid>/n<n>`, motifs imposés par l'ontologie. Conséquence : le nom d'application suit `^[a-z0-9][a-z0-9-]*$` (ni point ni tiret bas).
- **Classes de liens.** `concerns`, `decides`, `contradicts`, `contains` portent leur propre classe. `decides` n'a aucun effet dans le noyau aujourd'hui : un « oui » ne change l'élément que par sa preuve `human`. Un « non » met l'élément en `contradiction` par le lien `contradicts` et déclenche la revue (`introduces_contradiction`).
- **Question ou réponse sur un lien.** Un lien ne peut pas être extrémité de lien : aucun `concerns`, `decides` ni `contradicts` n'est écrit, la référence reste dans les attributs `element_*`. Un « non » sur un lien ouvre une note `follow_up` avec la correction, il ne déclenche pas la revue et ne met pas le lien en contradiction. Alternatives écartées : contredire les extrémités (imprécis) ; une preuve contraire (c'est un arbitrage).
- **Engagement de production : operator seul.** Producteur `producers/workshop (sessions closed by operator; open notes handled by agent)`, équipe team-pilot, principal operator, familles [human, inference]. Pourquoi : `decide_proposal` refuse un principal engagé qui ne peut pas déposer toutes les familles engagées, et `agent` (un outil) ne dépose pas `human`. Conséquence : `agent` n'apparaît que dans le texte du producteur.
- **Clôturer une note est relu.** `handle` renvoie la note entière à l'état `handled` avec preuve d'inférence ; réécrire un nœud d'un autre principal compte comme `removes_other_contributors`. Conséquence : chaque note fermée avec la clé agent attend la revue d'une personne de team-pilot. *Tranché le 16 octobre (11.7) : le consultant ferme les notes avec sa clé de personne.*
- **Le lot continue après un `pending_review`.** Un « non » est un résultat normal : les soumissions de preuves des « oui » partent quand même ; `invalid` ou `failed` arrête le lot, les soumissions envoyées sont notées dans le fichier de séance et `close` relancé saute celles déjà appliquées ou en revue. Code de sortie 3 s'il en reste une en revue. Conséquence : si le steward rejette la séance, les preuves `human` des « oui » citent un nœud réponse qui n'existera pas ; sans effet sur les statuts (la preuve `human` est vérifiée par le principal), mais peu net. Alternative : arrêter le lot et reprendre après approbation, ce qui change le flux documenté. *Tranché le 16 octobre (11.7) : le lot s'arrête et reprend après la décision.*
- **Preuve commune de séance.** Chaque élément cite la même preuve `human` d'URI `kanopai-workshop:<sid>` ; la preuve d'un « oui » vise le nœud réponse, citation `session:<sid> q<n>`. Conséquence : `close` exige une clé de personne, sinon `human` est rétrogradée en `inference`.
- **Copie du catalogue non publiée dans les tests.** Une copie `catalog/<nom>/1.0.0.yaml` sans ligne `proposal:` est traitée comme brouillon en attente ; le test de brouillon se retire de lui-même quand la ligne est ajoutée.

### F3 : view et run_view

- **Audience de `view` : `[technical, governance]`.** Les vues sont écrites par des agents et des consultants techniques, et chaque nouvelle vue attend une revue humaine, travail de gouvernance. Alternative écartée : métier (les utilisateurs lisent les résultats mais ne décident pas d'une vue).
- **Ancre facultative sur le type `view`**, `anchor_types [application]`, portée du graphe vide, aucun lien vers l'ancre. Une vue propre à une application porte `anchor_ref` ; `find_elements {graph_id: views, anchor_ref: application:x}` les liste. Alternatives écartées : un lien vue → ancre (plus d'ontologie pour la même information) ; `anchor: inherit`. Rien dans le noyau.
- **Paramètres optionnels `nom:type?`.** Un `?` final rend le paramètre optionnel, une valeur absente est liée à `null`. Pourquoi : la vue `task_code_paths` a un filtre de tâche facultatif. Alternatives écartées : un attribut séparé ; tout rendre optionnel (cacherait les erreurs). Conséquence : toute autre syntaxe est `invalid_declaration`.
- **Pas de nouveau code d'erreur.** Chaque contrôle a sa valeur `details.refusal` (`VIEW_REFUSALS`) et son indice : NOT_FOUND (`view_not_found`, `view_retired`), CONFLICT (`views_applying`), INVALID_STATE (`invalid_declaration`, `plan_unavailable`), INVALID_ARGUMENT (`missing_parameter`, `undeclared_parameter`, `parameter_type`), FORBIDDEN (`writing_operator`, `load_csv`, `procedure_call`, `write_refused`), PARTITION_REQUIRED (`partition_scan`), LIMIT_EXCEEDED (`timeout`). Alternative écartée : un code `VIEW_REFUSED` (changement de contrat pour rien).
- **Liste blanche de procédures vide.** Tout appel de procédure, `db.index.fulltext.queryNodes` compris, est refusé : une requête plein texte est valable pour tout le hub sauf si son texte Lucene nomme `graph_id`, et le contrôle de plan ne voit pas dedans ; `search_existing` couvre la recherche. Conséquence : une vue ne peut pas faire de plein texte ; ajouter une procédure = modifier une constante après revue.
- **Règle exacte de partition sur le plan (resserrée à la revue).** Chaque feuille doit être : une recherche par id ; `Argument` ; une recherche par index avec une égalité (ou `IN`) sur une propriété de partition (`graph_id`, `anchor_ref`, `id` et les autres clés `*_id`, `cross_graph_source`, `cross_graph_target`) ; une recherche ou un balayage de la seule étiquette `Graph` (un nœud par graphe). Tout le reste est refusé : `AllNodesScan`, tout balayage d'index, une recherche par intervalle ou préfixe (`graph_id STARTS WITH ''` lit tout l'index), un balayage de l'étiquette `Node` même sous un `Filter` sur `graph_id`, les lectures du magasin de comptes, et tout opérateur dont le détail contient un plan imbriqué (ses feuilles ne sont pas visibles). Les écritures sont reconnues par préfixe de nom (Create, Merge, Delete, Set…, Remove, Foreach, SubqueryForeach, Drop, Alter, Grant…) pour rattraper les variantes ; `LoadCSV` sans tenir compte de la casse. Pourquoi : la version des agents acceptait un balayage d'index sur `graph_id` (`WHERE n.graph_id IS NOT NULL`), une recherche par préfixe vide et un balayage d'étiquette filtré, c'est-à-dire tout le hub ; le brief 1.ter demande un départ par recherche d'index sur `graph_id`. Alternatives écartées : la règle large des agents (contourne la partition) ; un analyseur Cypher (interdit). Conséquence : une vue dont le planificateur choisit un balayage est refusée ; l'auteur ajoute `USING INDEX SEEK` et un prédicat sur chaque propriété de l'index composite. Les trois vues de base passent sur les plans attendus ; leurs plans réels restent à confirmer par `EXPLAIN` sur le hub.
- **Forme de la sortie et pagination.** Lignes en tableaux alignés sur `columns` ; nœud ou relation = `ViewElementRef`, chemin = liste de références ; un lien dont les extrémités manquent les reçoit par une requête `UNWIND` par classe. Les paramètres sont renvoyés analysés `{name, type, optional}`. Pagination par curseur de décalage lié à la vue (1 000 lignes par page, décalage jusqu'à 9 000) ; `truncated` quand il reste des lignes ou que les éléments sont coupés à 200 nœuds ; `bpmn` lit la colonne `process_id`, sinon la première. Conséquence : une page après la première réexécute la vue et saute les lignes précédentes.
- **Vues de base soumises par la CLI générique, pas au démarrage.** `compose/config/seed-views.ndjson` (trois `upsert_node`, preuve `human`) est soumis par `node producers/functional/src/main.ts submit` en tant que steward et approuvé par steward-2. Pourquoi : l'ensemencement au démarrage est câblé aux ancres ; l'étendre serait un mécanisme de noyau. Conséquence : une étape manuelle (11.6).
- **`agent` peut écrire dans `views`.** `views` ajouté à `write.graphs` d'`agent` dans `principals.yaml` (README, DESIGN 10.4 et PRODUCER-GUIDE alignés). Pourquoi : la skill `kanopai-view` soumet en tant qu'agent. Conséquence : un agent propose des vues ; une personne relit chacune (`always_review`).
- **Engagement de la proposition `view`.** Producteur `skills/kanopai-view (views written by agent; seed views submitted by steward)`, équipe platform, principaux [agent, steward], familles [inference] ; la proposition elle-même porte [human, inference]. Pourquoi : même règle de `decide_proposal` que pour workshop.

### F4 : producteur process

- **La langue vient de l'environnement seul** (`CLIENT_LANGUAGE`, `fr` par défaut), lue par `validate` ; l'en-tête du delta n'a pas de clé de langue. Pourquoi : `SubmissionHeader` est un type du noyau. Conséquence : les tests d'anglais utilisent `language en` ou attendent l'avertissement.
- **Rattrapage des 20 tâches sans `replace_scope`.** Chaque tâche est renvoyée entière avec son titre français et sa seule preuve ; si le noyau signale `removes_other_contributors`, la revue tranche. Alternative écartée : régénérer le graphe avec `replace: graph` (perdrait les preuves de l'atelier). Conséquence : le steward devra peut-être approuver ; une redécouverte ultérieure doit porter les titres français.
- **Avertissement « titre anglais »** (11 mots-outils anglais, tout type de nœud avec titre) : simple indice qui ne bloque jamais `validate` ni `submit`. Il rate les titres courts (« Merge ») ; la vraie garantie est l'invite de découverte.

## 11.5 Décisions de détail

Les vues de base sont en anglais ; `EXPLAIN`, `runLayerBounded`, `PlanOperator`, `LayerValue` et `BoundedRows` ont été ajoutés à l'interface du magasin (`server/src/store/index.ts`, `server/test/store/interface.decl.ts`) sans toucher à `docs/MODULES.json`, enregistrement figé de la conception M3, parce que `runRead` perd `summary.plan` ; le compte de séance 1 (17 questions moins 6 ouvertes font 11, pas 12 réponses) reste à confirmer ; les sujets et corps des commits ne nomment pas de modèle, mais la plupart portent la ligne d'attribution `Co-Authored-By: Claude Opus 5.5` que la session ajoute ; deux échecs de `producers/codegraph/test/cli.test.ts` (faux binaire CodeGraph) précèdent le chantier. `pnpm test:unit` après la revue : 1 158 tests passés, 6 ignorés, 2 en échec (ces deux-là) ; `pnpm test` (intégration) n'a pas tourné faute de Neo4j. Le serveur expose 32 outils (`list_pending_decisions`, `run_view`).

## 11.6 À faire en local

Dans cet ordre, sur le Mac du product owner (podman, Neo4j, code client, SPEC). Les commandes complètes sont dans `docs/measurements/foundations.md` (liste unique), `producers/workshop/README.md` et `docs/proposals/README.md`.

1. **Récupérer la branche** : `git pull`, puis `pnpm install && pnpm lint && pnpm test:unit` (seuls les deux échecs connus de `cli.test.ts`).
2. **Publier les deux ontologies par la voie des propositions, avant tout redémarrage du serveur** : pour `workshop@1.0.0` puis `view@1.0.0`, `propose` (operator, `draft_issues` vide), `record_proposal_instruction` (steward, `new_graph_type`), `decide_proposal` (steward, `approved`, avec les engagements du 11.4). Puis ajouter la ligne `proposal: "<clé>"` après `status: published` de chaque fichier de `catalog/`, renseigner la table de `docs/proposals/README.md`, lancer `pnpm exec vitest run --project unit server/test/ontology/`, commiter.
3. **Redémarrer le serveur** (code serveur et `principals.yaml` modifiés, reconstruction) : retirer les conteneurs `producer-codegraph` et `codegraph-index` sortis, puis `REUSE_INDEX=1 podman-compose -f compose/podman-compose.yml up -d --build kanopai-server`. Vérifier `/health` (workshop@1.0.0 et view@1.0.0), 32 outils, `audience_defaults` à 7 dans le journal, `get_catalog` avec les audiences, et `governance` avec `ontology:workshop@1.0.0` et `ontology:view@1.0.0` reliées à leur proposition.
4. **Séance 1** : retrouver depuis le delta `workshop-2026-10-15.ndjson` laquelle des questions Q4, Q7, Q9, Q12, Q14, Q16 porte une preuve `human` (répondue en partie : un « oui » et sa note), sinon corriger le compte à 11 ; enregistrer la séance (17 questions, 11 ou 12 « oui », 9 notes) avec les textes français, `close --cite-submission s-20261015T140948Z-6a07a9815d29088c --dry-run` puis réel, avec la clé operator. Attendu : une soumission appliquée sur `workshop/pilot`, 9 notes ouvertes ; fermer une note avec `handle` sous la clé operator (attendu : appliquée) ; en option, vérifier qu'un « non » dans une séance jetable arrête le lot (sortie 3) et que `close` relancé après approbation envoie le reste.
5. **Vues de base** : soumettre `compose/config/seed-views.ndjson` en tant que steward (sortie 3), approuver avec steward-2, lancer les trois vues avec la clé lecteur, noter lignes, `truncated`, `elapsed_ms` et opérateurs de feuille ; ajuster une vue refusée (`partition_scan`, `plan_unavailable`) et la resoumettre ; vérifier les deux refus (`partition_scan`, `writing_operator`) avec une vue jetable.
6. **File sur pilot et les 13 items** : `list_pending_decisions` sur `application:pilot` (limit 100, chronométré), puis sur `workshop/pilot` ; remplir le tableau des 13 items, les comptes, expliquer les écarts (items 9 et 11), regarder les `truncated` ; tester `open --from` sur une page enregistrée ; `EXPLAIN` des nouvelles requêtes.
7. **Delta de retraduction** : exporter les 20 libellés de `process/pilot`, écrire `producers/process/runs/retranslate-labels.ndjson` (git-ignoré, en-tête avec le périmètre), `validate` puis `submit` avec la clé process pour `operator` ; relire le diff si la soumission passe en revue (aucune preuve d'un autre principal ne doit disparaître) ; tout delta process existant a désormais besoin d'un périmètre dans son en-tête.
8. **Mesures et clôture** : `pnpm test` (intégration, `mcp.itest.ts` attend 32 outils ; envisager un itest `run_view` sur le hub de scénario), relever que le périmètre de `process/pilot` s'affiche dans `get_graph`, remplir `docs/measurements/foundations.md`, mettre à jour `docs/MVP-STATUS.md` avec les chiffres mesurés, revenir sur « cherché, non trouvé » une fois la file réelle vue (11.7), puis fusion en avance rapide sur `main` et tag `v0.7` sur décision du product owner.

## 11.7 Points ouverts tranchés par le product owner (2026-10-16, cloud)

Les cinq points laissés ouverts par les agents d'implémentation, posés un par un ; la recommandation a été retenue à chaque fois. Le code et les documents concernés sont alignés dans la même branche.

- **Le compte de la séance 1 se vérifie en local depuis le delta.** Décision : la prochaine session Mac rapproche les 11 preuves `human` partagées de `workshop-2026-10-15.ndjson` des 17 questions ; la question qui porte une preuve et une note ouverte est répondue « oui » et garde sa note ; si aucune ne correspond, le compte est 11 et le README du producteur et `docs/measurements/process-pilot.md` sont corrigés. Pourquoi : la réponse est dans un fichier que le cloud ne voit pas ; décider à l'aveugle serait inventer. Alternatives écartées : fixer 11 d'autorité ; nommer la question de mémoire. Conséquence : une étape de plus au point 4 de 11.6, rien dans le code.
- **Le consultant ferme les notes avec sa clé de personne.** Décision : l'agent fait son delta sur le graphe de l'élément en citant la séance, le rend compte avec l'identifiant de soumission et laisse la note ouverte ; le consultant relit le delta appliqué et ferme la note avec `handle` sous sa clé (auto-approuvé : il a écrit la note). Pourquoi : un humain reste dans la boucle sans une revue steward par note ; aucun changement du noyau. Alternatives écartées : garder la revue par note (9 relectures dès la séance 1) ; `handle` par l'agent au nom du consultant (à vérifier sur le hub, incertain). Conséquence : le skill d'onboarding, le README du producteur, l'usage de la CLI et l'engagement de production (« notes handled by operator ») sont réécrits ; le code de `handle` ne change pas.
- **Le lot de clôture s'arrête sur un `pending_review` et reprend après la décision.** Décision : `close` envoie la soumission workshop ; si elle attend une revue (un « non »), le lot s'arrête (sortie 3) sans envoyer les soumissions de preuves ; relancé, `close` relit le statut par `get_submission` : approuvée, il envoie le reste et clôt la séance ; en attente, il s'arrête encore ; rejetée, le consultant corrige les réponses et la séance est renvoyée. La séance n'est `closed` que quand tout est appliqué. Pourquoi : le hub ne porte jamais une preuve `human` qui cite un nœud réponse rejeté. Alternative écartée : le comportement livré (les « oui » appliqués tout de suite, trace incohérente en cas de rejet). Conséquence : une relance par le consultant après la revue ; `producers/workshop/src/cli.ts` et ses tests.
- **« Cherché, non trouvé » : différé, mesurer d'abord.** Décision : le lot entier des hypothèses fonctionnelles reste tel quel ; la mesure locale explique l'écart avec l'item 9 de la maquette (6 194 au lieu de 240) ; on décide après avoir vu la file réelle. Pourquoi : zéro code, rien dans le contrat gelé, et la décision se prend mieux devant la file. Alternatives écartées : une preuve d'élévation « non trouvé » (une convention de plus et une ré-élévation) ; une raison de manque `searched_not_found` dans le contrat (touche le vocabulaire gelé et les ontologies). Conséquence : un point à revoir au 11.6 étape 8.
- **Les lots `unresolved_target` et `external_dependency` des graphes de code sont du travail d'agent, en bas de file.** Décision : sur les ontologies `technical` et `data_access`, ces deux raisons donnent la nature `agent_work` (action : relancer l'indexeur avec les bibliothèques manquantes ou un producteur de descripteurs, ou accepter les manques), audience technique ; et dans chaque nature les items à l'élément passent avant les lots, puis le score décroissant. Pourquoi : personne ne « fournit » une bibliothèque ; et un lot a pour score son compte, qui enterrait les notes ouvertes sous les lots techniques. Alternatives écartées : garder « matière à fournir » et laisser le frontend filtrer ; exclure le graphe technique de la file (elle ne dirait plus que 220 000 manques existent). Conséquence : `server/src/read/pending.ts` (règle et tri), DESIGN 6.4, la description de l'outil, les tests ; les 13 items de la maquette ne bougent pas (les lots technique n'en font pas partie).

## 11.8 Le retour en local : mesures sur le hub (2026-10-16)

Tout ce que la session cloud ne pouvait pas faire a été fait sur le Mac, dans l'ordre du passage de relais : publication des deux ontologies par la voie des propositions (les clés sont dans `docs/proposals/README.md`), reconstruction du serveur (32 outils, sept audiences par défaut), enregistrement de la séance 1 dans `workshop/pilot`, file de validation sur pilot, vues de base, retraduction des libellés, tests d'intégration. Chiffres dans `docs/measurements/foundations.md`.

- **La séance 1 compte 11 oui, 1 « je ne sais pas » (Q7) et 5 questions à faire**, pas 12 oui : le delta du 15 octobre porte exactement onze preuves `human` partagées, et la douzième « réponse » était Q7, que le modèle à quatre réponses enregistre comme `unknown`. Soumission appliquée, 9 notes ouvertes pour les agents.
- **La file répond en 2,2 secondes avec 59 items** : les six questions ouvertes de l'atelier, les notes Q18 et Q19, les lots de manques et de travail d'agent attendus (6 194 hypothèses fonctionnelles, 4 167 manques de source dans la base, 111 551 dépendances externes du code). Elle fait aussi remonter **22 éléments du processus restés en hypothèse** (dix objets de données, six événements, cinq passerelles, la tâche de prélèvement manuel) comme des questions à poser, et ils passent devant les questions de l'atelier : l'agent de découverte les a écrits depuis le code et les SPEC, personne ne les a montrés à l'expert. **Décision du product owner (2026-10-16)** : les tâches et les passerelles en hypothèse sont des questions pour l'expert (que fait-on, que décide-t-on) ; les objets de données, les événements et les liens en hypothèse sont d'abord du travail d'agent (confirmer par le code), audience technique. Alternatives écartées : tout à l'expert (file encombrée d'objets techniques), tout aux agents (la tâche de prélèvement manuel, qui attend bien l'expert, disparaissait). Codé comme un ensemble de types dans l'opération de file, pas dans l'ontologie, pour ne pas re-versionner `process` ; remesuré : 12 questions à poser (6 de l'atelier, 5 passerelles, 1 tâche), 36 travaux d'agent, 11 matières à fournir, en 3,2 secondes.
- **Le contrôle de plan de `run_view` fonctionne sur les vrais plans de Neo4j 5.26** : la troisième vue de base a été refusée au premier essai (le planificateur partait d'un index de relation avec un préfixe, exactement ce que la règle interdit) et réécrite pour partir du label `Graph` ; les trois refus attendus (parcours de label, préfixe, clause d'écriture) sont confirmés mot pour mot. Les trois vues tournent en moins de 110 ms.
- **Les 20 libellés sont en français** et `process/pilot` (v5) déclare son périmètre ; la soumission a demandé la revue du steward parce qu'elle réécrivait trois tâches créées par l'atelier, sans retirer aucune preuve.
- **Tests** : lint, 1 165 tests unitaires et 91 tests d'intégration verts ; l'intégration tourne sur son propre Neo4j, le hub a été arrêté quelques minutes pour respecter la règle « jamais deux Neo4j ».
- Non fait, à faire sur une application de test si on veut la mesure : `handle` d'une note, une séance avec un « non » qui arrête le lot. Reste ouvert : un test d'intégration de `run_view`, les descriptions des tâches encore en anglais jusqu'à la prochaine découverte.


# Partie 12. Chantier frontend, ronde 2 : la construction (2026-10-16)

Cette ronde construit les écrans du consultant sur les vraies opérations du hub, en deux workflows : le premier (A1 à A4) pose les deux paquets partagés, les routes du serveur et le squelette du frontend ; le second (S1 à S3) écrit les quatre écrans (file de validation, préparation d'entretien, atelier, processus en grand).
Les choix de pile du product owner (React, Vite, bpmn-js, clé de personne dans `sessionStorage`) sont dans `docs/FRONTEND-BUILD-BRIEF.md` section 1 ; cette partie ne reprend que les décisions que les agents ont prises en plus.
Le code est testé en unitaire ; la vérification sur le hub (pilot) reste à faire par l'orchestrateur, voir 12.3.

## 12.1 À regarder en priorité

### A1 : `packages/bpmn`

- **Type d'élément structurel plutôt qu'une dépendance sur le contrat.** Décision : le paquet définit lui-même `BpmnElement` et `AttrValue`, et `ProcessModel` et `processesOf` sont génériques sur le type d'élément ; il n'importe rien. Pourquoi : le paquet reste sans dépendance et utilisable dans le navigateur ; un `ElementView` convient structurellement, donc le producteur garde son typage complet. Alternative écartée : importer `ElementView` depuis `@kanopai/server/contract` (lie un paquet partagé au serveur et à tout le graphe de types du contrat). Conséquence : si le contrat change la forme d'un élément, le compilateur le signale côté producteur, pas dans le paquet.
- **`processesOf` part avec le dessin.** Décision : le regroupement des nœuds et liens en processus (couloirs, `laneOf`, flux) est dans le paquet ; la lecture paginée (`readGraph`) reste dans `producers/process`. Pourquoi : le frontend lit le processus par `find_elements` et a besoin du même regroupement avant `toBpmn` ; une seule copie évite deux regroupements qui divergent. Alternative écartée : ne déplacer que `toBpmn` et réécrire le regroupement dans le frontend. Conséquence : l'export BPMN du producteur est resté identique octet pour octet (XML de l'exemple synthétique comparé avec `cmp` avant et après).

### A2 : `packages/workshop-session`

- **Le code de soumission est porté dans le paquet, pas importé de `producers/functional`.** Décision : `submit.ts` (validation par lots, ouverture, ajout, clôture avec reprises, attente de `get_submission`) est copié avec `TextEncoder` à la place de `Buffer`, au-dessus d'un appel MCP injecté. Pourquoi : `producers/functional` tire le SDK MCP et `Buffer`, que le navigateur ne peut pas importer. Alternatives écartées : injecter une fonction `send` complète (le navigateur aurait quand même besoin de sa propre copie) ; faire utiliser le paquet par `producers/functional` (hors périmètre). Conséquence : le code de soumission est dupliqué entre `producers/functional` et le paquet, à unifier plus tard.
- **Une erreur d'outil se reconnaît à son champ `code`.** Décision : l'appel MCP injecté doit rejeter une erreur d'outil avec une erreur dont `code` est un des `ERROR_CODES` du contrat ; elle n'est jamais rejouée, et un `INVALID_STATE` sur une clôture rejouée est relu avec `get_submission` ; toute autre erreur (réseau, 5xx) est rejouée. Pourquoi : le paquet ne peut pas faire `instanceof` sur la classe du producteur ; le `ToolCallError` du CLI expose déjà `.code`. Alternative écartée : exporter une classe d'erreur que les appelants doivent lever (plus lourd pour le CLI). Conséquence : le client MCP du frontend doit respecter cette convention (le README du paquet l'explique).
- **Entrées globales `packages/*` dans le workspace, tsconfig et vitest.** Décision : `pnpm-workspace.yaml`, `tsconfig` et le projet `unit` de vitest listent `packages/*` par motif. Pourquoi : `packages/bpmn` est couvert par les mêmes lignes, ce qui limite les conflits de fusion. Alternative écartée : une entrée par paquet. Conséquence : si A1 et A2 ajoutent les mêmes motifs, retirer les doublons à la fusion.

### A3 : routes du serveur

- **`/app/branding` n'est pas authentifiée.** Décision : `GET /app/branding` et `/app/branding/logo` répondent sans clé ; `/app/source` en exige une. Pourquoi : l'en-tête de la barre latérale et la fenêtre de saisie de clé affichent le nom du client avant que le consultant ait tapé sa clé ; les ports sont liés à la boucle locale par défaut. Alternative écartée : authentifier comme `/mcp` (l'écran d'ouverture n'afficherait que KanopAI). Conséquence : le nom et le logo du client sont lisibles par toute personne qui atteint le port ; à revoir à l'hébergement chez le client.
- **L'accent accepte n'importe quel `#RRGGBB`.** Décision : pas de liste fermée des huit secondaires de `BRAND-TOKENS.md`. Pourquoi : l'accent de dev du brief (`#1DB8F2`) n'est pas dans cette liste. Alternative écartée : une énumération des secondaires et des teintes de bleu. Conséquence : tenir la charte est laissé à qui écrit `branding.yaml`.
- **L'étape frontend de l'image copie tout le contexte.** Décision : l'étape fait `COPY . .` et ne construit que si `frontend/package.json` existe, sinon elle laisse un `dist` vide (`/app` répond alors 503) ; `.containerignore` écarte `**/runs/`, `frontend/dist` et `compose/.env`. Pourquoi : un `COPY` d'un chemin absent ferait échouer la construction pendant que `frontend/` s'écrivait en parallèle, et le frontend a besoin de `packages/*` et des sources du contrat. Alternative écartée : des `COPY` explicites de `frontend/` et `packages/`. Conséquence : l'image finale ne reçoit que `frontend/dist`, mais le contexte de construction est plus gros ; les `runs/` et la clé de dev ne doivent jamais y entrer (d'où le `.containerignore`).

### A4 : squelette du frontend

- **Les tests du frontend forment un projet vitest à part, dans `pnpm test:unit`.** Décision : projet `frontend` (jsdom, JSX automatique, alias du contrat), ajouté aux scripts `test:unit` et `test` ; `pnpm lint` passe aussi `tsc` sur `frontend/tsconfig.json`. Pourquoi : le projet `unit` tourne sous Node sans réglage JSX, et vitest refuse deux projets du même nom. Alternatives écartées : des commentaires `@vitest-environment jsdom` par fichier (transformation JSX fragile) ; un second vitest dans `frontend/` (un deuxième lanceur hors de `pnpm test:unit`). Conséquence : une seule commande pour tout.
- **Vite 6 pour le build, Vite 8 sous vitest.** Décision : le frontend fixe `vite` 6.4.3 et `@vitejs/plugin-react` 4.7.0 comme demandé ; les tests tournent sur le vitest racine (4.1.11), dont le Vite est le 8.3.4, et ne chargent pas `vite.config.ts`. Pourquoi : `plugin-react` 4.x ne gère pas Vite 8, et `plugin-react` 6 l'exige. Alternative écartée : passer le frontend à Vite 8 (une seule version majeure dans le lockfile, mais pas celle demandée). Conséquence : deux versions majeures de Vite dans le lockfile ; les tests ne prouvent pas la configuration de build, d'où `pnpm --filter frontend build` à part.
- **La fenêtre de clé vérifie la clé avec `whoami`.** Décision : la clé saisie, ou trouvée dans `sessionStorage`, est contrôlée par `whoami` ; le principal alimente le pied de la barre latérale ; une clé refusée plus tard vide `sessionStorage` et ramène la fenêtre. Pourquoi : c'est la lecture authentifiée la moins chère et elle donne le principal voulu, en un appel. Alternative écartée : `describe_contract` ou `get_catalog` pour vérifier, plus `whoami` pour l'utilisateur (deux appels).
- **Formes de `/app/branding` et `/app/source` alignées sur la branche A3.** Décision : le frontend lit `{client_name, accent, logo_url}` (sans clé) et `{file, from, to, lines}` (avec clé, 60 lignes au plus) ; un branding absent ou illisible retombe sur KanopAI seul. Pourquoi : les deux branches étaient construites en parallèle. Alternative écartée : définir une forme propre et réconcilier à la fusion. Conséquence : à vérifier à la fusion que les deux formes sont bien identiques.

### S1 : file de validation et préparation d'entretien

- **Séances dans `localStorage`, une clé par application.** Décision : clé `kanopai.workshop.<application>` (clé naturelle de l'ancre sans `application:`), contenant `{<id de séance>: Session}` ; helpers dans `frontend/src/components/interview/sessions.ts`. Pourquoi : la consigne demandait une clé par application, et un seul objet donne à `nextSessionNumber` les ids déjà présents, donc une numérotation juste. Alternative écartée : une clé par séance (`workshop:<id>`, ce que suggère le README du paquet). Conséquence : voir la décision suivante, et S2 ci-dessous.
- **L'atelier doit lire les séances par le même module.** Décision : l'écran Atelier lit et enregistre par `sessions.ts` ou par la même clé ; la route `/app/atelier/<id>` ne porte que l'id, l'application est celle choisie dans le hub. Pourquoi : les deux écrans ont été construits en parallèle sans se voir ; avec des clés différentes, une séance lancée serait invisible dans l'atelier. Alternative : aucune, c'est une vérification de fusion. Conséquence : S2 a pris le format de S1 (voir S2) ; une fois fusionnés, `components/workshop/storage.ts` peut importer `sessions.ts`.
- **Le panier d'entretien est un petit module partagé.** Décision : la sélection est la liste des ids de décisions en attente (l'id d'un item à l'élément est celui de l'élément), par ancre, dans `sessionStorage` sous `kanopai.selection` ; API `useSelection(anchor)`, `setSelected`, `toggleSelected`, `selectedIds` ; un id absent de la file s'affiche « n'est plus en file » avec un bouton pour le retirer. Pourquoi : un store de module n'a pas besoin de fournisseur dans `App.tsx`, donc pas de conflit de fusion, et la sélection survit à un rechargement. Alternative écartée : un contexte React monté dans `App.tsx`. Conséquence : le processus en grand peut remplir la sélection (voir S3).
- **Dépendance du frontend à `@kanopai/workshop-session`.** Décision : `"@kanopai/workshop-session": "workspace:*"` dans `frontend/package.json`, la diff du lockfile se limitant à l'entrée de l'importer. Pourquoi : c'est ce que prescrit le README du paquet ; Vite et `tsc` résolvent son `src/index.ts`. Alternative écartée : un alias dans `vite.config.ts` et les `paths` du tsconfig (fichiers partagés). Conséquence : S2 ajoute la même dépendance, donc conflit identique sur `package.json` et le lockfile (voir 12.3).
- **Valeurs par défaut d'une séance, sélection vidée après lancement ou enregistrement.** Décision : audience la plus fréquente parmi les items cochés (Métier à défaut), titre « Entretien <audience> · <application> », date du jour, expert vide et obligatoire ; « Lancer » et « Enregistrer pour plus tard » vident tous deux la sélection. Pourquoi : un nom d'expert par défaut finirait sur le hub comme source humaine ; vider la sélection évite d'ouvrir deux fois les mêmes questions. Alternative écartée : garder la sélection après « Enregistrer pour plus tard » (un deuxième clic créerait un doublon).

### S2 : atelier

- **Clé de séance : le format réel de S1, avec lecture des deux noms.** Décision : l'atelier lit et écrit `kanopai.workshop.<application>` ; il lit aussi `kanopai.session.<application>` (une séance ou la même table) et réécrit sous la clé d'où il a lu ; l'application se déduit de l'id `<application>-<date>-<n>`. Pourquoi : trois clés circulaient (la consigne, le README du paquet, le code de S1) ; s'entendre avec l'écran qui écrit vraiment la séance est le plus important. Alternatives écartées : seulement `kanopai.session.<application>` (ne trouverait jamais les séances de S1) ; `workshop:<id>`. Conséquence : à unifier sur un seul nom à la fusion.
- **Une séance close reste dans `localStorage`.** Décision : après la clôture elle reste, avec l'état `closed` et son lot. Pourquoi : S1 numérote la séance suivante du jour d'après les ids présents ; en retirer une laisserait réutiliser son id, qui entrerait en collision avec le `session:<id>` déjà écrit sur le hub. Alternative écartée : la retirer à la clôture (il faudrait numéroter depuis le graphe `workshop` du hub). Conséquence : quelques ko par séance qui s'accumulent.
- **La note de contexte est une note `follow_up` de la question.** Décision : `SessionNote` de raison `follow_up` avec `question` = id de la question, distincte de la note qu'ouvre une réponse ; l'enregistrer remplace, un texte vide la retire ; elle part avec le lot de clôture. Pourquoi : le paquet n'a pas de raison « contexte » ; `follow_up` est celle prévue pour un suivi d'agent, et rien ne change dans le paquet ni dans `workshop@1.0.0`. Alternatives écartées : ajouter `context` à `NOTE_REASONS` (change le paquet et l'ontologie) ; garder la note dans le navigateur (les agents ne la verraient jamais).
- **Clôture : le principal du consultant signe, rien n'est envoyé au steward.** Décision : `closeSession` tourne avec `citeSubmission` nul, `noEvidence` faux, `onBehalfOf` nul ; à `pending_review` l'écran affiche un message français prêt à copier pour le steward (séance, date, expert, id de soumission, graphe, raisons, nombre d'éléments contredits) ; le steward décide avec `review_submission` hors de l'atelier, puis « Reprendre ». Pourquoi : c'est le brief (le consultant signe, pas d'orchestration ni de messagerie dans le frontend). Alternative écartée : notifier le steward depuis le frontend (une messagerie hors périmètre).

### S3 : processus en grand

- **Branchement de la route sans toucher `App.tsx`.** Décision : `pages/ProcessPage.tsx` (le substitut) devient un ré-export d'une ligne de `pages/process/ProcessPage.tsx` ; `App.tsx` reste inchangé (il n'y a pas de `routes.tsx` sur la branche). Pourquoi : les imports de pages sont sur des lignes adjacentes de `App.tsx`, et trois branches d'écran les modifiant auraient conflit. Alternatives écartées : modifier la ligne d'import ; créer `routes.tsx`. S1 et S2 ont fait pareil.
- **Sélection d'entretien partagée par `sessionStorage`.** Décision : « Préparer un entretien » ajoute les ids cliqués, sans doublon, au tableau JSON de `sessionStorage` `kanopai.selection` (`pages/process/selection.ts`) puis ouvre `/entretien`. Pourquoi : l'id d'une décision en attente est l'id de l'élément pour un item à l'élément, donc un seul tableau d'ids sert la file et le diagramme. Alternatives écartées : des objets avec libellé et graphe (doublonnent ce que donne le hub) ; un contexte React (perdu au rechargement). Conséquence : S1 a écrit son propre store sur la même clé mais avec la forme `{<ancre>: [ids]}`, **incompatible** avec le tableau simple de S3 : à unifier à la fusion (12.3).
- **Le vrai bpmn-js n'est testé que pour l'analyse du XML.** Décision : un test charge le vrai `NavigatedViewer` avec la mini-carte, sans l'attacher à la page, et analyse le XML construit avec son propre analyseur : aucun avertissement, tous les ids BPMN trouvés ; le dessin n'est pas testé sous jsdom, les tests du viewer et de la page simulent `bpmn-js/lib/NavigatedViewer`. Pourquoi : jsdom n'a pas la géométrie SVG. Le dessin a été vérifié dans un vrai navigateur sur les fixtures synthétiques (trois bugs trouvés et corrigés), et l'orchestrateur le vérifiera sur pilot. Alternatives écartées : polyfiller la géométrie SVG dans jsdom ; un navigateur sans tête dans les tests unitaires.
- **Fichiers partagés touchés au minimum.** Décision : `test/fake-mcp.ts` importe une fixture qui ajoute un objet de données et son lien `uses_data` au processus jouet ; `chrome.test.tsx` change une assertion (le h1 est le titre du processus) ; `frontend/README.md` gagne une section. Pourquoi : la fixture est nécessaire pour « masquer les data objects » ; elle est attachée à `notify-broker`, dont l'inspecteur liste donc un lien `depends_on` de plus. Alternative écartée : surcharger `find_elements` dans les seuls tests de S3.

## 12.2 Décisions de détail

- A1 : les aides de viewer `boxOf`, `centreOf` et `diagramBounds` sont exportées (coordonnées DI, `null` pour un élément non dessiné). Les tests purs (XML, DI, rangs, `xmllint`) sont dans `packages/bpmn` sur un exemple synthétique sans hub ; le producteur garde `read.test.ts` (lecture paginée et regroupement).
- A2 : le CLI garde les entrées-sorties de fichiers (`producers/workshop/src/files.ts`), le paquet reçoit du JSON déjà lu (`parsePending`, `parseSession`, `nextSessionNumber(ids, application, date)`). `addNote` refuse une question inconnue, avec le même message qu'avant. Le paquet dépend de `@kanopai/server` pour le seul sous-chemin du contrat (aucun paquet `@kanopai/contract` séparé). La branche est partie de `main` et a été avancée en avance rapide sur `feat/frontend-round2`.
- A3 : `branding.yaml` est relu à chaque appel (absent : trois valeurs nulles ; invalide : 500 avec une ligne de journal) pour qu'un changement ne demande pas de redémarrage. `/app/source` : 400 pour un chemin qui n'est pas relatif simple, 404 si la racine n'est pas définie, si le fichier est inconnu des graphes techniques ou absent du disque, 403 si le chemin réel sort de la racine ; la recherche dans le store précède le disque. Chaque ligne d'extrait est décodée en UTF-8, sinon en Latin-1. `frontendDir`, `sourceRoot` et `brandingFile` sont facultatifs dans `ServerConfig` pour ne pas toucher les tests d'intégration. `sendJson`, `sendError`, `bearerOf` et `authenticated()` sont dans `server/src/mcp/respond.ts`.
- A4 : routes sous la base `/app`, id de graphe encodé en un segment (`process%2Ftoyapp`) ; l'entrée Ateliers ouvre `/entretien` et reste active sur `/atelier/*`. Audiences en français dans l'interface, statuts en termes du noyau en anglais. Le client abaisse les tailles de page et la profondeur de `traverse` aux limites du contrat avant d'appeler. La fixture `toyapp.ts` est autonome (n'importe pas le faux hub du producteur process). La branche a été remise sur `feat/frontend-round2` puis renommée `feat/frontend-a4-scaffold`.
- S1 : les pages `QueuePage.tsx` et `InterviewPage.tsx` deviennent des ré-exports d'une ligne, `App.tsx` inchangé. Le filtre d'audience rappelle `list_pending_decisions` avec `audiences:[x]` ; les compteurs viennent de `counts` (calculé par le hub sur la file entière : 59 quel que soit le filtre), le suivi du curseur s'arrête à `next_cursor` nul, à `counts.total` ou à 20 pages, et la carte « Si tout était réglé » additionne les scores des items affichés. Les lots de la première section ont une case à cocher et sont refusés au lancement avec un message, comme `parsePending` du CLI. Les quatre items synthétiques ajoutés à la file du faux hub sont dans `test/fixtures/queue.ts`, `toyapp.ts` n'est pas modifié.
- S2 : les quatre réponses choisissent un brouillon, l'enregistrement se fait par « Enregistrer et passer à la suivante » (un « non » sans correction ou une réponse libre sans texte est refusé sur place). `EvidenceItem` est exporté de `Inspector.tsx` ; le bloc de liens de l'atelier est à part (`ElementLinks.tsx`, groupé par classe puis par graphe). Le mode séance est la classe `kp-seance` sur `<html>`, dans le CSS de l'atelier. La route reste dans `App.tsx`, le substitut devient un ré-export.
- S3 : la mini-carte est `diagram-js-minimap` 5.2.0 (le paquet `bpmn-js-minimap` n'existe pas), importée par son chemin ESM (`dist/index.esm.js`) car son entrée principale est en CommonJS et vitest la refuse. Le filtre de statut ajoute et retire les marqueurs `kp-st-<statut>` ; « Masquer les data objects » bascule une classe CSS avec `display: none !important` (bpmn-js peint en styles en ligne ; la règle Biome est désactivée pour ce seul fichier, avec la raison écrite). « Plein écran » met `kp-full-screen` sur `<html>`, sans l'API Fullscreen du navigateur. L'en-tête montre l'id du graphe en surtitre, le titre du processus en h1, les comptes en anglais système.

## 12.3 Ce qui reste à faire

**Fusion des branches d'écran** (la branche de ce chantier ne contient que la documentation) :
- Fusionner A1 à A4, puis `feat/frontend-s1-queue-interview`, `feat/frontend-s3-bpmn-viewer` et la branche de S2 (qui contient déjà S3). `package.json` et `pnpm-lock.yaml` entrent en conflit parce que S1 et S2 ajoutent la même dépendance `@kanopai/workshop-session` : garder une seule ligne à côté de `@kanopai/bpmn`, puis `pnpm install` pour régénérer le lockfile (ne pas le fusionner à la main). Retirer les motifs `packages/*` en double si A1 et A2 les ont tous deux ajoutés. Ensuite `pnpm lint`, `pnpm test:unit`, `pnpm --filter frontend build`.
- Unifier la clé et le format de sélection : le tableau simple de S3 contre `{<ancre>: [ids]}` de S1 (garder celui de S1 et adapter `pages/process/selection.ts`). Unifier la clé de séance sur `kanopai.workshop.<application>` et faire importer `sessions.ts` par `components/workshop/storage.ts`.
- La branche de S1 remet `frontend/src/mcp/limits.ts` à `find_anchors: LIMITS.pageMax`, ce qui annule le correctif `118f1a2` (`find_anchors` pagine à `graphsPageMax`) : à rétablir à la fusion.
- Ajouter à `frontend/README.md` une section Atelier (clés de stockage, `components/workshop`, fichier de fixtures) et le store de sélection.

**Étapes sur le hub (orchestrateur, podman)** :
1. Dans `compose/.env`, ajouter `KANOPAI_SOURCE_ROOT=/source` ; dans `compose/podman-compose.yml`, activer la ligne `- ../codebasetest:/source:ro` sous les volumes de `kanopai-server` (dev seulement).
2. Retirer les conteneurs `producer-codegraph` et `codegraph-index` sortis, puis reconstruire le serveur seul : `REUSE_INDEX=1 podman-compose -f compose/podman-compose.yml up -d --build kanopai-server` (jamais `down -v`).
3. Contrôles : `curl -s http://localhost:3000/app/branding` ; `curl -si http://localhost:3000/app | head -1` (503 avant le build du frontend, 200 après) ; `/app/source?file=<chemin d'un nœud file>&from=1&to=10` avec la clé lecteur, ce qui fait tourner pour la première fois sur Neo4j le Cypher de `storeKnownFile` (jusqu'ici derrière un faux dans les tests).
4. Ouvrir `/app` sur pilot avec la clé de personne : vérifier la file (59 items attendus), l'entretien, puis l'atelier (le diagramme se centre sur la tâche de chaque question, la preuve déplie le code, « Clore la séance » s'arrête à `pending_review` quand une réponse est « non » ; approuver avec la clé du steward, puis « Reprendre »), et le processus `/app/processus/process%2Fpilot/settlement-stock-order` (60 nœuds dont 20 tâches, 10 objets de données ; le diagramme se dessine avec les marqueurs et la mini-carte, un clic ouvre l'inspecteur, « Masquer les data objects » cache les 10 objets, « Exporter BPMN » télécharge `settlement-stock-order.bpmn`). Aucune vérification visuelle n'a été faite sur le hub : personne n'a tapé de clé dans un navigateur.

**Reporté par les agents** :
- Les éléments d'un lot déplié ne se cochent pas (la sélection tient des ids de décisions, il faudrait des références d'éléments hors file) ; pas de filtre par nature dans la file ; la section gouvernance vide affiche « Rien en attente. » et non le dernier item décidé grisé.
- Le bundle fait 518 ko (bpmn-js) et Vite le signale : charger les pages processus et atelier en `React.lazy` le scinderait, mais cela touche `App.tsx`.
- Cliquer sur le pool (participant) n'ouvre rien : son id n'est pas relié au nœud processus. Dans l'atelier, un clic sur le diagramme ne cherche pas la question de l'élément.
- Pas de CSS `bpmn-font` (inutile pour le viewer, à ajouter avec un modeleur).
- Le faux MCP n'a pas `validate_delta` par défaut (l'atelier le passe par `startFakeMcp({ tools })`) ; le code de soumission est dupliqué avec `producers/functional`.
- Le test serveur `pending.test.ts` (« flags truncated when a score read hits its budget ») dépasse ses 5 s quand `pnpm test:unit` tourne en parallélisme par défaut avec d'autres agents ; il passe seul et avec `--maxWorkers=4`.
- Une clôture réelle n'a jamais tourné sur le hub (elle écrirait) : elle est couverte par les tests du CLI sur un faux MCP HTTP et ceux du paquet.

## 12.4 Vérification sur le hub pilot (2026-10-16, orchestrateur)

Les quatre écrans tournent sur le hub local, servis par le serveur sous `/app` : portail de clé, file (59 décisions, compteurs, filtres, quatre sections, libellés en français), préparation d'entretien (trois éléments cochés, cartes d'audience, reste en file), atelier (le processus de dénouement en bpmn-js centré sur la tâche de chaque question, preuves, liens, quatre réponses), processus en grand (60 nœuds, minimap, marqueurs de statut, export BPMN). Les extraits de code lisent le dépôt monté en lecture seule. Défauts trouvés et corrigés à l'intégration : page de 200 demandée à `find_anchors` (borne 100) ; deux formats de sélection sous la même clé de stockage, unifiés sur le magasin de la file ; un lien de fixture en hypothèse qui cassait un test de la file. Restent pour la ronde 3 : la légende de la vue processus (confirmed, asserted et hypothesis affichent tous 12 sur pilot, à vérifier), les raisons et actions suggérées de la file, écrites en anglais par le noyau (**décision du product owner, 2026-10-16** : le noyau explique dans la langue du client, par un paramètre de langue du serveur et une table de messages français et anglais pour `list_pending_decisions`, une demi-journée d'agent en ronde 3 ; alternatives écartées : une traduction dans le frontend, qui divergerait de ce que lisent les agents ; laisser l'anglais), le total « si tout était réglé » qui additionne les tailles des lots (273 736), la section gouvernance sans la dernière décision en gris, le bundle de 518 ko (bpmn-js) à charger à la demande.

## 12.5 Trois sortes de questions en atelier (2026-10-16, décision du product owner)

Première séance ouverte sur le hub par le product owner : le panneau proposait « oui / non » à une question ouverte (« Que deviennent les ordres anciens… »), et un « oui » aurait déposé une preuve `human` sur l'élément concerné (« Abandonner l'ordre ») ; la question d'origine de la séance 1 restait « à faire » dans la file après avoir été reposée. Décision : trois sortes de questions, déduites de l'origine de l'item et modifiables à la préparation. *Ouverte* (réponse libre, je ne sais pas, sans objet ; la réponse devient une note pour un agent ; case optionnelle « la réponse confirme l'élément tel quel » ; l'ancienne question est fermée à la clôture). *Validation* (oui / non / je ne sais pas / commentaire, avec une vraie question générée depuis l'élément). *Arbitrage* (le code a raison / l'expert a raison, la preuve `human` tranche avec overrule). Rien dans le noyau ni dans l'ontologie : la sorte vit dans la séance, la fermeture de l'ancienne question est un renvoi du nœud existant. Alternatives écartées : masquer seulement oui / non sur les questions ouvertes (ne corrige ni la question technique affichée ni l'ancienne question en file) ; tout en réponse libre (perd la preuve `human` directe). Détail : `docs/FRONTEND-BUILD-BRIEF.md` section 1.bis.

### 12.5.bis Construction et vérification (2026-10-16, soir)

Construit par un agent sur le paquet de séance, l'écran atelier et la préparation d'entretien (1 284 tests verts), fusionné, servi par le hub et vérifié sur pilot : les questions reprises de la séance 1 arrivent en « ouverte » avec leur texte, les passerelles et la tâche en hypothèse en « validation » avec une vraie question en français (« La décision « Status after provisional accounting? » est-elle prise ainsi, avec ces branches ? »), le sélecteur de sorte est sur chaque élément coché, le panneau d'une question ouverte propose la réponse, « Je ne sais pas », « Sans objet » et la case « la réponse confirme l'élément tel quel ». La clôture a été validée à blanc sur le hub avec la clé operator (deux soumissions, 0 erreur : question d'origine renvoyée en « répondue », lien entre la nouvelle question et l'ancienne) sans rien envoyer.

Décisions de l'agent à connaître : « Le code a raison » suit le côté où se trouve réellement la preuve code (si le code soutient l'élément, c'est un oui qui écrase la preuve contraire ; si le code le contredit, les deux s'inversent) ; un arbitrage ferme sa question sans écrire de lien `contradicts`, c'est la preuve `human` avec overrule qui tranche ; l'ancienne question quitte la file dès que sa copie reposée a une réponse, quelle qu'elle soit, et la nouvelle question porte un lien `concerns` vers l'ancienne ; seul « L'expert a raison » exige un texte. Limite connue, à trancher par le product owner : une contradiction portée seulement par un lien `contradicts` (un « non » d'une séance précédente) n'a pas de preuve contraire à écraser, « Le code a raison » y dépose une preuve sans overrule et l'élément reste en contradiction ; la corriger coûte une traversée et une preuve sur le lien.

---

# Partie 13. Livrable de terrain : le zip (2026-10-19)

Le product owner a décidé le 2026-10-19, par questions, que le hub devient un livrable qui tourne sur le poste d'un client sans podman ni docker. Les huit décisions de départ (plateformes, Neo4j et JRE embarqués, contenu du zip, lanceur unique, build local puis GitHub Actions, format des skills) sont dans `docs/DELIVERY-BRIEF.md`. Cette partie rassemble ce que les agents ont décidé en plus pendant la construction (13.1), les choix de la chaîne de publication (13.2) et ce qui reste à vérifier (13.3). Les skills sont écrits par un autre chantier et ne sont pas repris ici.

Le code est dans `scripts/package/` : le script de build (`main.ts`), le lanceur et ses fichiers de configuration (`template/`), le test de fumée (`smoke.ts`) et 22 tests unitaires nouveaux (`pnpm lint` et `pnpm test:unit` verts, 1 309 tests). Chiffres mesurés par l'agent de construction : zip darwin-arm64 de 313 Mo (763 Mo décompressé), win-x64 de 305 Mo, linux-x64 de 327 Mo ; chemin le plus long de 180 caractères, dossier du zip compris. Le zip darwin a été construit par le script et contrôlé avec `unzip -t` ; les zips win-x64 et linux-x64 ont aussi été construits sur le Mac, ce qui a exercé l'extraction et la disposition propres à ces plateformes, mais aucun des trois n'a été démarré par cet agent.

## 13.1 À regarder en priorité

### Neo4j est lancé directement avec le java embarqué, sans script de démarrage (attention)

- **Décision.** Le lanceur exécute `runtime/jre/bin/java` avec le class path `plugins/*`, `<dossier de conf>/*`, `lib/*`, les lignes `server.jvm.additional` du `neo4j.conf` généré, `-Dfile.encoding=UTF-8`, les tailles de tas, et la classe `org.neo4j.server.CommunityEntryPoint` en mode console. C'est la ligne que `neo4j console --dry-run` affiche pour Neo4j 5.26.30. Au premier démarrage seulement, le mot de passe administrateur est posé avec `Neo4jAdminBoot dbms set-initial-password`.
- **Pourquoi.** Les scripts de Neo4j sous Windows sont des scripts PowerShell soumis à la politique d'exécution, souvent verrouillée chez un client ; et le lanceur officiel `Neo4jBoot` démarrerait une deuxième JVM. Vérifié sur le Mac avec la vraie distribution : Neo4j démarre en environ 6 s et s'arrête sur SIGTERM en environ 11 s.
- **Alternatives rejetées.** Lancer `Neo4jBoot console` (deux JVM, environ 128 Mo de plus). Relire la sortie de `--dry-run` à chaque démarrage (les chemins Windows avec espaces s'y citent mal).
- **Conséquence.** Il n'y a qu'une JVM en fonctionnement. La ligne de commande est valable pour la version 5.26.30 : une montée de version de Neo4j demande de la contrôler de nouveau (classe d'entrée, options JVM). Changer `NEO4J_PASSWORD` dans `config/kanopai.env` après le premier démarrage n'a pas d'effet.
- **Références.** `scripts/package/template/bin/kanopai.ts` ; `scripts/package/template/config/neo4j.conf`.

### Clés et mots de passe sont générés sur le poste client (attention)

- **Décision.** Le premier `kanopai start` écrit `config/kanopai.env` (droits 600) : `NEO4J_PASSWORD`, `KANOPAI_READER_PASSWORD` et une clé `KANOPAI_KEY_*` pour chaque `api_key_env` de `config/principals.yaml`. Chaque valeur vient de 32 octets de `crypto.randomBytes`, en base64url (43 caractères). Le fichier reçoit aussi les ports 3000, 7687 et 7474, `KANOPAI_BIND_ADDRESS=127.0.0.1`, `KANOPAI_APP` et `KANOPAI_SOURCE_ROOT` vides. La clé operator est affichée une seule fois ; `kanopai keys --show` les affiche toutes.
- **Pourquoi.** Décision 4 du brief : aucune clé du dépôt ne doit arriver sur un poste client, et deux copies du zip ne doivent pas partager de secret.
- **Alternatives rejetées.** Générer les clés à la construction (elles seraient identiques dans toutes les copies d'un même zip).
- **Conséquence.** Le build refuse de zipper si un fichier de `config/` ou de `bin/` contient une valeur `dev-...-key`, et n'embarque jamais `kanopai.env`. Ce fichier est le seul endroit où les secrets existent : on le déplace avec `data/` quand on déplace le hub, et il ne se partage pas.
- **Références.** `generateEnv` et `randomSecret` dans le lanceur ; `forbiddenPath` et `DEV_KEY` dans `scripts/package/layout.ts`.

### Les principals du zip ne nomment aucune application (attention)

- **Décision.** `config/principals.yaml` contient `steward` (rôles steward et importer), `steward-2` (steward), `operator` (une personne de l'équipe `project`, graphes `*` et ancres `*`) et un outil par producteur : `codegraph` (`technical/*`), `ddl` (`database/*`), `scan` (`data_access/*`, pour `data-access` et `descriptors`), `functional` (`functional/*`), `elevation` (preuves seulement), `process` (`process/*`), plus `agent` et `reader` comme dans le fichier de dev. Les outils n'écrivent que sous les ancres `application:*` et `repository:*`, et agissent pour `operator` et `project`. `globMatch` traite `*` comme n'importe quelle suite de caractères, donc `technical/*` couvre toutes les applications déclarées sur place. `kanopai producer workshop` utilise la clé operator, parce que l'atelier signe des preuves humaines.
- **Pourquoi.** Le consultant déclare les applications sur place avec `kanopai app add` ; sans motifs, il faudrait réécrire le fichier et redémarrer à chaque application.
- **Alternatives rejetées.** Réécrire `principals.yaml` à chaque `app add` (un redémarrage à chaque fois, et un mécanisme de plus).
- **Conséquence.** Une application déclarée sur place est couverte sans redémarrage ni édition. En contrepartie, il n'y a aucun cloisonnement entre applications : l'outil `codegraph` peut écrire dans `technical/<n'importe quelle application>` du même hub. Ajouter une personne se fait dans ce fichier, avec sa variable de clé dans `config/kanopai.env`, puis un redémarrage.
- **Références.** `scripts/package/template/config/principals.yaml` ; `server/src/core/principals.ts`.

### Le serveur écoute sur la boucle locale : variable `KANOPAI_HOST` (attention)

- **Décision.** Nouvelle variable facultative `KANOPAI_HOST` dans le serveur. Le lanceur la fixe d'après `KANOPAI_BIND_ADDRESS`, `127.0.0.1` par défaut, et Neo4j écoute sur la même adresse par `server.default_listen_address`. Quand elle n'est pas définie, le serveur écoute sur toutes les interfaces, comme avant dans le conteneur.
- **Pourquoi.** Sans conteneur, le serveur écouterait sinon sur toutes les interfaces du poste du client. Le changement tient en quelques lignes et ne touche pas le noyau.
- **Alternatives rejetées.** S'en remettre au pare-feu Windows (aucune garantie).
- **Conséquence.** C'est une modification de code serveur hors de `scripts/` (`server/src/mcp/config.ts`, `serve.ts`, `types.ts`), documentée dans `README.md` et `DESIGN.md`. Le compose de dev n'est pas touché. Ouvrir le hub à une autre machine reste possible en changeant `KANOPAI_BIND_ADDRESS`, mais le read layer n'est en lecture seule que par convention (1.8) : à ne faire qu'en connaissance de cause.
- **Références.** `server/src/mcp/config.ts`, `server/src/mcp/serve.ts`.

### Le producteur CodeGraph copie le code sans rsync et lance le shim npm sur le Node embarqué

- **Décision.** `producers/codegraph` gagne `COPY_TOOL=node`, une copie intégrée qui applique le contrôle rapide de rsync (taille et date de modification à la seconde), exclut `.git`, `.codegraph` et les fichiers fantômes du pont Pro*C, et compte les changements comme rsync les détaille. C'est la valeur par défaut sous Windows, et le lanceur la fixe toujours. Un `CODEGRAPH_BIN` qui se termine par `.js` est exécuté par le Node du processus. Le lanceur pointe `CODEGRAPH_BIN` sur `runtime/codegraph/node_modules/@colbymchenry/codegraph/npm-shim.js`, avec `CODEGRAPH_NO_DOWNLOAD=1` ; le shim démarre ensuite le paquet de plateforme de CodeGraph (`bin/codegraph`, ou `node.exe` sous Windows).
- **Pourquoi.** Windows n'a pas rsync, et Node 24 ne peut pas lancer un fichier `.cmd` sans shell. CodeGraph garde son propre runtime, comme le demande la décision 3 du brief. `codegraph --version` répond 1.6.2 depuis le dossier décompressé.
- **Alternatives rejetées.** Retirer le Node que le paquet de plateforme de CodeGraph embarque (121 Mo gagnés, mais CodeGraph tournerait sur un Node pour lequel il n'a pas été construit).
- **Conséquence.** Le comportement de l'indexation ne change pas dans le compose (rsync reste la valeur par défaut hors Windows). Les tests du répertoire de travail passent maintenant avec les deux outils de copie, et couvrent un `CODEGRAPH_BIN` en `.js`. La copie intégrée n'a pas été comparée à rsync sur un grand dépôt client.
- **Références.** `producers/codegraph/src/config.ts`, `producers/codegraph/src/workdir.ts` ; section « The CodeGraph producer outside the compose » de `README.md`.

### Les liens de workspace sont recréés par le lanceur (jonctions sous Windows)

- **Décision.** L'installation pnpm « hoisted » lie encore les paquets `@kanopai/*` dans le `node_modules` des paquets qui en dépendent (15 liens). Le build les enregistre dans `app/links.json`, les supprime, supprime aussi les dossiers `.bin`, et le lanceur les recrée avant tout lancement du serveur ou d'un producteur : une jonction sous Windows (aucun privilège), un lien symbolique relatif ailleurs. Les paquets tiers sont de vrais dossiers.
- **Pourquoi.** Un zip ne contient pas de lien. Node refuse le type stripping sous `node_modules` : les paquets du workspace doivent donc se résoudre vers `app/<paquet>/src` par un lien, pas par une copie.
- **Alternatives rejetées.** Copier les paquets du workspace dans `node_modules` (le type stripping y est refusé). Un hook de résolution de modules (un mécanisme dans chaque processus).
- **Conséquence.** Sur le dossier décompressé du Mac, le serveur et les huit producteurs s'importent correctement. Si le dossier est copié par un outil qui perd les liens, le lanceur les recrée au lancement suivant.
- **Références.** `stripLinks` dans `scripts/package/main.ts` ; `ensureLinks` dans le lanceur.

### `app add` et les vues de départ passent par le MCP : steward soumet, steward-2 approuve (attention)

- **Décision.** `kanopai app add <nom>` vérifie les deux ancres avec `get_element`. Si elles manquent, il soumet `application:<nom>`, `repository:<nom>` et `application_has_repository` en tant que `steward`, avec une preuve `human` dont la cible est l'URI `kanopai:launcher/app-add`. L'en-tête est figé sur la version du graphe `anchors`, comme le fait le seed de dev. `steward-2` approuve ensuite avec le `diff_hash`, le lanceur attend l'apply et enregistre `KANOPAI_APP`. Au premier démarrage, il soumet de la même façon, une seule fois, les trois vues de `config/seed-views.ndjson` (fichier marqueur `data/kanopai/seed-views.applied`). `config/seed-anchors.yaml` est livré avec `items: []` et reste branché sur `KANOPAI_SEED_FILE` pour des ancres ajoutées à la main.
- **Pourquoi.** C'est le contrat du brief, et personne n'approuve sa propre soumission. Cela supprime aussi l'étape manuelle des vues de départ du hub de dev (11.6).
- **Alternatives rejetées.** Un seed côté serveur pour chaque application (un mécanisme de plus dans le noyau).
- **Conséquence.** Un hub de terrain a donc deux identités de steward dès le premier jour, `steward` et `steward-2`, aux mains du même consultant tant qu'il est seul. Les ancres déclarées sur place portent une preuve de famille `human` qui dit seulement « déclaré par le consultant avec `kanopai app add` » : ce n'est pas une validation par le client.
- **Références.** `cmdAppAdd` et `seedViews` dans le lanceur ; `scripts/package/template/config/seed-anchors.yaml`.

### L'arrêt sous Windows termine l'arbre de processus (attention)

- **Décision.** Sous POSIX, `kanopai stop` envoie SIGTERM (le serveur, puis Neo4j) et attend jusqu'à 30 s et 90 s avant SIGKILL. Sous Windows, il lance `taskkill /PID <pid> /T /F` tout de suite, parce qu'aucun signal n'atteint un processus console détaché.
- **Pourquoi.** C'est le seul arrêt fiable sans enveloppe de service.
- **Alternatives rejetées.** Une route d'arrêt dans le serveur (un nouveau mécanisme). Un service Windows (demande des droits d'administrateur).
- **Conséquence.** Sous Windows, un arrêt est une interruption brutale, pas un arrêt propre. Le serveur reprend au démarrage suivant un apply interrompu, et Neo4j se rétablit à partir de son journal de transactions ; il faut compter ce temps de reprise après un arrêt en plein apply. Ce chemin n'a jamais tourné sur Windows : la première exécution est celle du test de fumée de la chaîne de publication (13.2).
- **Références.** `cmdStop` et `stopPid` dans le lanceur ; `scripts/package/smoke.ts` (vérifie qu'aucun processus ne reste).

### Le zip est écrit par un code Node, avec les modes Unix et sans Zip64

- **Décision.** `scripts/package/zip.ts` écrit l'archive avec `zlib` (deflate ou stockage, noms en UTF-8). Les zips Unix enregistrent « version made by Unix » et les modes POSIX, pour que `unzip` garde les bits d'exécution ; le zip Windows n'a que les attributs MS-DOS. L'écrivain refuse les liens, plus de 65 535 entrées et les tailles au-dessus de 4 Go. Le wrapper rétablit aussi les bits d'exécution et, sous macOS, retire la quarantaine de téléchargement de son propre dossier.
- **Pourquoi.** Un seul écrivain sur toutes les machines de construction (le runner `windows-latest` n'a pas de commande `zip`).
- **Alternatives rejetées.** La commande `zip` du système, `tar -a` ou `7z` (différents sur chaque plateforme).
- **Conséquence.** Aujourd'hui un zip compte environ 11 700 entrées et 330 Mo : la marge est d'un facteur 5 sur les entrées et de plus de 10 sur la taille, mais un runtime plus gros demandera Zip64. `unzip -t` passe sur les zips darwin et win.
- **Références.** `scripts/package/zip.ts` et son test.

### `KANOPAI_SOURCE_ROOT` pointe vers la copie indexée

- **Décision.** Après le premier `kanopai index` réussi, `KANOPAI_SOURCE_ROOT` prend la valeur `data/work/<app>` (la copie que CodeGraph a indexée), s'il était vide. Les autres producteurs prennent aussi cette copie pour `CODEBASE` par défaut.
- **Pourquoi.** Les extraits de code de `/app` correspondent alors exactement à la révision indexée, et le répertoire de code du client n'est plus lu après l'index.
- **Alternatives rejetées.** Utiliser le répertoire d'origine (il peut avoir changé depuis l'index).
- **Conséquence.** Il faut redémarrer le hub pour voir les extraits de code dans `/app`. Le code du client existe donc en deux exemplaires sur le poste (l'original et la copie sous `data/work/`) ; il ne sort pas du poste.
- **Références.** `cmdIndex` dans le lanceur.

### Ce qui est téléchargé à la construction, et ce que contient le zip

- **Décision.** Node 24.18.0 (contrôlé par `SHASUMS256.txt`) ; Neo4j 5.26.30, le tag d'image du compose, avec le fichier `.sha256` de chaque archive ; la dernière version GA du JRE Temurin 21 selon l'API Adoptium (jdk-21.0.12.1+1 aujourd'hui, nom de livraison noté dans `VERSIONS.json`, somme de contrôle fournie par la même API) ; CodeGraph 1.6.2 et son paquet de plateforme par `npm pack`, contrôlés par la valeur d'intégrité de npm. Tout est mis en cache avec son empreinte dans `dist/cache/manifest.json`, et `--offline` travaille depuis ce cache. Du binaire Node, seul `node` entre dans le zip (ni npm ni corepack). Les notices de légalité du JRE Linux, qui sont des liens, sont remplacées par des copies.
- **Pourquoi.** Décisions 2 et 3 du brief, et l'exigence de sommes de contrôle.
- **Alternatives rejetées.** Épingler une URL exacte de Temurin (une mise à jour à la main à chaque correctif).
- **Conséquence.** Deux constructions faites à des dates différentes peuvent embarquer deux correctifs différents du JRE 21 ; la version utilisée est dans `VERSIONS.json` de chaque zip. Un test unitaire garde le tag de Neo4j égal à celui du compose. Les licences (Neo4j GPLv3, Temurin GPLv2 avec exception du Classpath, Node, CodeGraph MIT) sont dans `LICENSES/`.
- **Références.** `scripts/package/download.ts`, `scripts/package/platforms.ts`.

## 13.2 La chaîne de publication (`.github/workflows/release.yml`)

Décisions prises en écrivant le fichier ; le workflow n'a pas encore tourné sur GitHub.

- **Une construction native par plateforme, avec son test de fumée.** Trois jobs (`windows-latest` pour win-x64, `macos-latest` pour darwin-arm64, `ubuntu-latest` pour linux-x64) construisent chacun leur zip, le décompressent dans un dossier temporaire et lancent `scripts/package/smoke.ts` dessus : démarrage, `whoami`, `/app`, `app add`, `index` et `submit` d'un petit échantillon (`packages/bpmn/src`), `status`, arrêt et absence de processus restant. Le brief (décision 5) ne nommait que Windows et macOS ; le test tourne aussi sur Linux parce que ce zip est construit de toute façon et que le job Linux est le moins coûteux en minutes.
- **La release n'existe que si les trois zips ont passé.** Le zip n'est déposé comme artefact qu'après son test de fumée, et le job de publication dépend des trois jobs.
- **Ports libres donnés par le système.** Le test demande trois ports éphémères au système d'exploitation plutôt que d'en supposer de libres : rien sur le runner (ni les plages réservées de Windows) ne peut entrer en collision avec le hub.
- **Tag `v*` : release publiée ; déclenchement manuel : brouillon.** Un déclenchement manuel crée un brouillon dont le tag est la valeur saisie, ou `dev-<numéro d'exécution>` si elle est vide. Le zip prend pour version le nom du tag, sinon la sortie de `git describe --tags --always` (historique complet récupéré pour que les tags soient visibles).
- **Cache des téléchargements, par plateforme, clé = `scripts/package/platforms.ts`.** Changer une version dans ce fichier, ou supprimer le cache, fait retélécharger. Comme le JRE suit « la dernière 21 GA » à chaque absence du cache, il est figé tant que la clé ne change pas.
- **Actions épinglées par tag majeur, dans leur dernière version majeure au 2026-10-19** (lue sur GitHub avec l'API, et leurs entrées contrôlées dans leur `action.yml`) : `actions/checkout@v7`, `actions/setup-node@v7`, `actions/cache@v6`, `actions/upload-artifact@v7`, `actions/download-artifact@v8`, `softprops/action-gh-release@v3`. Aucune autre action tierce. Alternative écartée : épingler par empreinte de commit (plus sûr, mais une mise à jour à la main de chacune). Un tag majeur peut bouger : acceptable pour un dépôt privé.
- **Décompression sous Windows par le `tar.exe` de System32** (bsdtar lit les zips, pas le `tar` de Git Bash), comme le fait déjà `main.ts` pour les archives amont.
- **Les journaux du hub d'un test de fumée en échec** sont conservés une semaine comme artefact, pour comprendre un échec qu'on ne peut pas rejouer sur un runner.

## 13.3 Ce qui reste ouvert

- **Le zip Windows n'a jamais démarré sur Windows.** Construit et disposé sur le Mac seulement. Premier vrai test : la première exécution du workflow (déclenchement manuel sur la branche, avant de poser un tag). Points à surveiller : les jonctions, `taskkill`, l'extraction par `tar.exe`, la longueur des chemins (260 caractères), l'appel de `pnpm.cmd` par le script de build.
- **Un hub neuf n'a aucune décision de gouvernance (non vérifié).** Le hub de dev a enregistré les engagements de certaines ontologies (workshop, process) par la voie des propositions (5.2, 11.6). Les producteurs qui s'appuient sur ces engagements demanderont peut-être de rejouer ce chemin sur place. Le test de fumée ne couvre que `technical` ; les producteurs `workshop` et `process` sont à essayer sur un hub neuf avant le terrain.
- **Seuls les deux skills actuels sont dans le zip.** Les nouveaux skills sont écrits par l'autre chantier ; reconstruire le zip une fois ce chantier fusionné.
- **Les mesures de l'ensemble** (taille, temps de démarrage, mémoire des deux processus) iront dans `docs/measurements/distribution.md` après le test de fumée local.
- **Coût en minutes GitHub (à vérifier sur la facturation du compte).** Le dépôt est privé : d'après la grille que connaît l'agent, une minute macOS compte dix minutes Linux et une minute Windows deux, et l'offre gratuite d'un compte personnel est de 2 000 minutes par mois. Une exécution complète des trois plateformes peut donc consommer plusieurs centaines de minutes facturées ; les déclenchements manuels sont à espacer.
- **Le workflow lui-même** : le YAML s'analyse, l'extrait qui choisit les ports a été exécuté sur le Mac, la présence de Node 24.18.0 dans le manifeste de `setup-node` a été contrôlée. Le reste (cache, artefacts, release) ne se vérifie qu'en l'exécutant.

# Partie 14. Chantier terrain : écrans, moteur de transactions, initiative (2026-10-19)

Le product owner a décidé le 2026-10-19 de préparer le premier test de terrain, sur une application web Java rendue côté serveur avec un back-end SOAP. Les huit décisions de départ sont dans `docs/FIELD-BRIEF.md` ; cette partie rassemble ce que l'agent a décidé en plus pendant la construction, sur la branche `feat/field-foundations` (session sans hub, sans podman, sans code client : tests unitaires sur la fixture neutre `fixtures/toy-webapp`). Aucune modification du noyau.

Ce qui a été construit : cinq fichiers de catalogue (`web_ui@1.0.0`, `transaction_engine@1.0.0`, `initiative@1.0.0`, `process@1.1.0`, `data_access@1.3.0`) et leurs brouillons dans `docs/proposals/` ; la fixture `toyapp` ; deux producteurs déterministes, `producers/web-ui` et `producers/transaction-engine` ; le profil Java de `producers/data-access` ; cinq vues de départ ; le skill `kanopai-brief-assessment` ; le câblage du zip. `pnpm lint` et `pnpm test:unit` sont verts (1 583 tests réussis et 3 ignorés après la fusion de `main` et de la ronde 3 du frontend, 1 372 avant). Sur la fixture, le lecteur web résout 27 requêtes sur 32 (84 %) et 18 appels de code sur 19 ; les autres sont des manques avec le nom gardé. Ces chiffres valent pour un jouet écrit pour le test : ils ne disent rien du code du client.

## 14.1 À regarder en priorité

### Pas de `workshop@1.1.0` : une question d'atelier ne peut pas viser un écran, une transaction ou un impact (attention)

- **Décision.** Le chantier ne publie pas de nouvelle version de `workshop`. Une question de `workshop@1.0.0` ne peut viser que des éléments de `process`, `functional`, `technical`, `database` et `data_access` : ni les écrans et points d'entrée de `web_ui`, ni les transactions et contrôles de `transaction_engine`, ni les impacts d'`initiative`. Le contournement est écrit dans `skills/kanopai-brief-assessment` : la question est posée sans élément (`-`) et nomme l'impact dans son texte, ou vise l'étape de processus ou la table concernée quand c'est la vraie question ; après la séance, le consultant dépose lui-même la preuve `human` sur l'impact (soumission de preuves seules, avec sa clé de personne, citant le nœud de réponse), et l'agent écrit des liens `discussed_in` de l'impact vers la question.
- **Pourquoi.** Le brief limite le chantier à cinq fichiers de catalogue. Une `workshop@1.1.0` demanderait aussi de modifier `packages/workshop-session` (et donc le frontend) pour qu'il écrive dans la version du graphe existant : `workshop/pilot` est en 1.0.0 et ne peut pas migrer, son ontologie interdisant le remplacement (`replace: none`), alors qu'un graphe ne change de version que par un remplacement.
- **Alternatives rejetées.** Publier `workshop@1.1.0` dans ce chantier (un sixième fichier, et un changement du paquet de session partagé avec le frontend). Ranger les questions dans le graphe d'initiative (un doublon du graphe d'atelier).
- **Conséquence.** Pour le terrain, une réponse « oui » sur un impact ne pose pas la preuve humaine automatiquement : c'est une étape manuelle du consultant, décrite dans le skill. Recommandation : un petit chantier `workshop@1.1.0` (cibles `initiative/*`, `web_ui/*`, `transaction_engine/*`) avec un paquet de session qui lit la version du graphe avant de soumettre, à faire avant le test de terrain si les ateliers doivent porter sur les écrans.
- **Références.** `catalog/workshop/1.0.0.yaml` ; `catalog/initiative/1.0.0.yaml` (`discussed_in`) ; `skills/kanopai-brief-assessment/SKILL.md` sections 3 et 5.

### Le brief est un nœud du graphe d'initiative, pas un document du graphe fonctionnel (attention)

- **Décision.** `initiative@1.0.0` a son propre type `brief`, qui résout les preuves de famille `document` comme `functional/document`. Une affirmation lue dans le brief cible le nœud `brief:<référence>` ; elle est vérifiée, pas déclarée (VISION 6.2).
- **Pourquoi.** Un graphe fonctionnel est la connaissance d'une application, écrite document de spécification par document ; un brief appartient à un projet, peut concerner plusieurs applications, et est évalué, soumis aux jalons et clos avec l'initiative. Le brief demandait à l'agent de trancher et de dire pourquoi.
- **Alternatives rejetées.** Un `functional/document` de type brief : il rangerait le dossier d'un projet dans le graphe d'une seule application et laisserait les autres sans lui.
- **Conséquence.** La famille `document` est résolue par deux types du catalogue. Une affirmation du brief qui cible une URI est rétrogradée en `inference`.
- **Références.** `catalog/initiative/1.0.0.yaml` (commentaire d'en-tête) ; `docs/DESIGN.md` 3.6.

### Une initiative est portée par une ancre `project`, à créer par un steward (attention)

- **Décision.** Le graphe `initiative/<projet>` a pour portée une ancre `project`. Un impact porte en `anchor_ref` l'application qu'il touche. Le skill montre la création de l'ancre : soumission au graphe `anchors` avec la clé du steward, approbation par le second steward.
- **Pourquoi.** VISION prévoit « un graphe par atelier ou par projet de transformation » et le registre a le type `project` ; une initiative peut toucher plusieurs applications.
- **Alternatives rejetées.** Une portée `application` (une initiative sur deux applications aurait deux graphes). Une commande `kanopai project add` dans le lanceur (un mécanisme de plus ; à ajouter si le terrain le demande).
- **Conséquence.** Avant la première évaluation, une étape de gouvernance : créer l'ancre du projet. Les vues qui partent d'une application (`datum_whereabouts`, `perimeter_resources`) ne voient pas le graphe d'initiative ; celles de l'initiative prennent son graphe en paramètre.
- **Références.** `catalog/initiative/1.0.0.yaml` ; `skills/kanopai-brief-assessment/SKILL.md` section 1.

### `web_ui` ne double pas le graphe technique : une route Spring lue par CodeGraph est `technical/route` (attention)

- **Décision.** Une route Spring MVC devient la cible `technical/route` quand le graphe technique a un nœud route dans les lignes de la méthode qui la traite et dont le nom ou le nom qualifié contient le chemin ; sinon, elle devient un `entry_point` de `web_ui` (sorte `spring_route`). De même, un composant Vue que CodeGraph a lu est `technical/component`, et un composant qu'il n'a pas lu est un `template` de `web_ui`. Les servlets de `web.xml` et leurs valeurs de répartition sont toujours des points d'entrée de `web_ui` (CodeGraph ne lit pas le XML). Le `DispatcherServlet` de Spring n'est pas un point d'entrée : il porte les routes.
- **Pourquoi.** Le brief dit que `web_ui` relie les routes et composants techniques sans jamais les dupliquer.
- **Alternatives rejetées.** Un point d'entrée pour chaque route avec un lien `same_as` vers la route technique (un doublon déclaré).
- **Conséquence.** La règle de correspondance suppose ce que CodeGraph 1.6.2 écrit pour une route (nom et lignes) ; elle n'a été testée que sur un graphe technique simulé. C'est la première chose à mesurer sur l'index réel : sans correspondance, la route reste un point d'entrée de `web_ui`, rien n'est perdu.
- **Références.** `producers/web-ui/src/scan.ts` (`routes`) ; `producers/web-ui/README.md`, « Limits ».

### Les classes de la plateforme Java ne sont pas liées, elles sont comptées (attention)

- **Décision.** Dans les scriptlets, les noms de `java.lang`, les imports implicites des JSP et les classes des paquets `java.`, `javax.`, `jakarta.` ne donnent ni lien ni manque ; ils sont comptés (`code calls ... to the Java platform`). Une classe absente du dépôt qui n'est pas de la plateforme est un manque (`external_dependency` pour un cadre logiciel connu, `unresolved_target` sinon).
- **Pourquoi.** La règle « ce qu'on ne résout pas est un manque visible, jamais abandonné » vise les appels de l'application. `String.valueOf` n'en est pas un : c'est l'équivalent des fonctions intégrées du SQL, que le scanner de `data_access` compte et ignore déjà.
- **Alternatives rejetées.** Un manque `external_dependency` par classe de la plateforme, comme CodeGraph le fait pour la bibliothèque C (il noierait la file sous des noms sans intérêt).
- **Conséquence.** La part résolue que `parse` affiche porte sur les appels de l'application seulement. Elle sera comparée aux 60 % du pilote sur le code du client.
- **Références.** `producers/web-ui/src/scan.ts` (`BUILTINS`, `PLATFORM`).

### Couverture `complete` avec exclusions, et non `partial` (attention)

- **Décision.** Les deux lecteurs déclarent `coverage: complete` et listent ce qu'ils ne lisent pas dans `excludes` (pour `web_ui` : les fichiers JavaScript, les URL construites à l'exécution au-delà d'un segment, les configurations Struts, JSF et Tiles ; pour `transaction_engine` : les transactions définies en Java, les expressions SpEL).
- **Pourquoi.** C'est le régime de `data_access` : la couverture est celle du périmètre déclaré. Une couverture `partial` plafonnerait à `asserted` tous les liens que d'autres graphes posent sur ces graphes : un atelier ne pourrait jamais confirmer qu'un écran réalise une étape (`ui_realizes`).
- **Alternatives rejetées.** `partial` dès qu'un fichier `.js` existe.
- **Conséquence.** Les appels Ajax écrits dans des fichiers `.js` manquent sans que le graphe soit marqué partiel : il faut lire les exclusions. Lire les `.js` que CodeGraph indexe est le premier ajout à faire si le terrain en a beaucoup.
- **Références.** `buildHeader` dans `producers/web-ui/src/delta.ts` et `producers/transaction-engine/src/delta.ts`.

### `data_access@1.3.0` est écrit par le seul profil Java ; le profil pilot reste en 1.2.0 (attention)

- **Décision.** `PROFILE=java` déclare `data_access@1.3.0` (outil 0.3.0) ; le profil `pilot`, par défaut, est inchangé octet pour octet et reste en 1.2.0 (outil 0.2.0).
- **Pourquoi.** `producers/descriptors` écrit des deltas 1.2.0 dans le même graphe, et un graphe suit une seule version : faire passer le scanner seul en 1.3.0 casserait les soumissions des descripteurs sur pilot.
- **Alternatives rejetées.** Passer les deux producteurs en 1.3.0 dans ce chantier (une migration révisée de `data_access/pilot` sans besoin sur pilot).
- **Conséquence.** Un graphe créé par le profil Java naît en 1.3.0. Les deux producteurs de pilot passeront ensemble à 1.3.0 plus tard, par un remplacement révisé (`ontology_version_change`).
- **Références.** `producers/data-access/src/delta.ts` (`JAVA_ONTOLOGY_REF`) ; `catalog/data_access/1.3.0.yaml`.

### Les nouveaux producteurs ne sont branchés que dans le zip, pas dans le compose de dev (attention)

- **Décision.** Les principals `web-ui` et `transaction-engine` (outils, familles `tool` et `inference`) sont ajoutés au modèle du zip, avec leurs variables de clé ; le lanceur les exécute (`kanopai producer web-ui`, `kanopai producer transaction-engine`). Le principal `agent` peut écrire `initiative/*`, dans le zip et dans le compose de dev. Les principals des deux lecteurs ne sont pas ajoutés au compose de dev.
- **Pourquoi.** Le serveur de dev refuse de démarrer si un principal n'a pas de clé (`KANOPAI_REQUIRE_KEYS=1`) : ajouter deux principals au compose obligerait à mettre à jour `compose/.env` sur le poste avant le prochain démarrage. Le zip génère les clés lui-même, et la mesure locale se fait sur un hub de terrain.
- **Alternatives rejetées.** Ajouter les principals et les clés au compose de dev dans ce chantier.
- **Conséquence.** Pour lancer les lecteurs sur le hub de dev, il faut ajouter les principals et leurs clés à la main. La mesure locale se fait sur le zip v0.11 reconstruit.
- **Références.** `scripts/package/template/config/principals.yaml` ; `scripts/package/template/bin/kanopai.ts` (`PRODUCERS`) ; `compose/config/principals.yaml`.

## 14.2 Décisions de détail

### Un seul type `template`, avec un rôle `page` ou `fragment`

- **Décision.** `web_ui` a un type `template` (clé `template:<chemin>`) et un attribut `role`, plutôt que deux types `screen` et `fragment`.
- **Pourquoi.** Une page qui devient un fragment (quelqu'un l'inclut) changerait de type, donc de clé, et les liens des autres graphes deviendraient orphelins ; les clés de repli ne jouent qu'entre nœuds du même type.
- **Conséquence.** Le rôle est calculé à chaque lecture : `.jspf`, fichier de tag, composant Vue et tout gabarit inclus par un autre sont des fragments.

### Les formulaires sont des attributs du lien `submits_to`

- **Décision.** Un formulaire n'est pas un nœud : le lien `submits_to` d'un gabarit vers un point d'entrée porte les noms des formulaires, leurs champs et leurs méthodes HTTP.
- **Pourquoi.** Un nœud par formulaire demanderait une clé qui ne soit pas une position, que la plupart des formulaires n'ont pas (ni nom ni identifiant).
- **Alternatives rejetées.** `form:<chemin>#<nom>[~n]`.

### `calls_code` vise la méthode quand le graphe technique l'a, sinon la classe

- **Décision.** `X.m(` ou `v.m(` d'une variable de type connu vise la méthode `m` (sa première surcharge) ; `new X(`, une déclaration, une conversion de type ou un `jsp:useBean` vise la classe.
- **Pourquoi.** Le lien vers la méthode donne en un saut le chemin vers les tables (`data_access`) ; vers la classe, il faudrait parcourir toutes ses méthodes.

### Les lecteurs déposent une preuve `tool` partagée, pas une preuve `code` sur le nœud technique

- **Décision.** Ce que les deux lecteurs lisent exactement cite la preuve partagée de leur exécution (`kanopai-web-ui:<run>`, `kanopai-tx:<run>`), ce qui demande une correspondance cite leur preuve `inference`. Leurs principals déclarent `tool` et `inference`.
- **Pourquoi.** Ils lisent des formats que l'indexeur technique ne lit pas (gabarits, XML) : c'est le régime `tool` de VISION 6.3, comme les descripteurs JSON.
- **Conséquence.** Quand un nœud technique disparaît à une réindexation, le lien devient orphelin par son état ; la preuve, elle, ne se re-résout pas (elle vise une URI).

### Le moteur de transactions est lu avec un profil ; celui du client est écrit sur place

- **Décision.** La sorte d'un bean vient de la liste qui le contient (`steps`, `checks`, `actions`), sinon du suffixe de sa classe (`Step`, `Check`, `Action`...). Un profil JSON (`TX_PROFILE`) remplace ces règles champ par champ. Le profil d'un client nomme ses classes : il reste dans le dossier du projet, jamais dans le dépôt.
- **Pourquoi.** Le format réel du moteur du client n'est pas connu dans le dépôt (il est dans `local/`) ; des règles génériques et un profil d'une dizaine de lignes couvrent les variantes sans code nouveau.
- **Conséquence.** Sur place : lire deux ou trois fichiers de transactions, écrire le profil, lancer `parse` et lire les compteurs (`beans of no kind`).

### Les beans internes sont clés par leur propriétaire et leur classe, avec un ordinal

- **Décision.** Un bean sans identifiant a pour clé `<sorte>:<clé du propriétaire>/<classe>`, avec `~<n>` pour le n-ième suivant de la même classe sous le même propriétaire.
- **Conséquence.** C'est l'approximation des surcharges du graphe technique : insérer un bean avant un autre décale l'ordinal.

### `runs_transaction` : `tool` pour un appel du moteur, `inference` sinon

- **Décision.** Un littéral Java égal à l'identifiant ou au code d'une transaction relie la méthode qui le contient à la transaction ; `tool` quand le littéral est le premier argument d'un appel du profil (`execute`, `run`, `getBean`...), `inference` sinon (une constante, un autre appel).

### `process@1.1.0` : un drapeau et trois liens, tous les types de 1.0.0 inchangés

- **Décision.** Le brief annonçait « un drapeau et trois liens » ; ils sont dans `process@1.1.0` : l'attribut `target` sur `process`, et les liens `ui_realizes`, `engine_realizes` (classe `implements`, vers les tâches et les passerelles) et `derives_from` (d'une étape cible vers une étape existante). `data_access@1.3.0` n'ajoute aucun type de lien : il élargit `descriptor` aux fichiers `.hbm.xml` et ajoute deux valeurs d'énumération.
- **Pourquoi.** De nouveaux types plutôt qu'un `realizes` élargi : un test vérifie que tous les types de 1.0.0 sont identiques en 1.1.0.

### Profil Java : propriétaire de schéma facultatif, HQL non lu, hôte selon l'appel

- **Décision.** Sans `SCHEMA_OWNER`, `OWNER.X` est lu comme `X` du schéma. Le SQL passé à `createQuery` ou `createNamedQuery` (HQL, JPQL) n'est pas lu. L'hôte d'une chaîne SQL dépend de l'appel qui la reçoit (`createSQLQuery` donne `hibernate`, `prepareStatement` donne `jdbc`), pas du fichier.
- **Pourquoi.** Le HQL nomme des entités, pas des tables : le lire comme du SQL a relié la requête `from Customer` à la table `CUSTOMER` par coïncidence de nom, pendant la construction.

### Fixture et graphe technique simulé

- **Décision.** Le graphe technique des tests est construit en mémoire depuis les sources Java de la fixture par le lecteur Java léger (`producers/web-ui/test/toy-technical.ts`), avec les clés de l'ontologie technique, deux routes Spring sur quatre et un composant Vue sur deux.
- **Conséquence.** Les tests ne prouvent pas que les clés réelles de CodeGraph 1.6.2 correspondent ; le lecteur Java a ses propres tests sur des numéros de ligne écrits à la main. La mesure locale le vérifie sur un vrai index.

### Code partagé entre producteurs

- **Décision.** Le lecteur Java léger est dans `producers/web-ui` (export `./java`) et sert aussi à `producers/transaction-engine` ; l'index technique de `producers/data-access` est exporté (`./hub`) et sert aux deux lecteurs. Le client MCP et la soumission sont copiés, comme dans les autres producteurs. L'index technique reconnaît désormais un `NOT_FOUND` par son nom et son code plutôt que par sa classe, pour accepter les clients copiés.

### Les cinq vues

- **Décision.** La carte du périmètre d'un impact est une vue `map` : ses lignes en font aussi le tableau, d'où cinq vues pour les six usages du brief. `datum_whereabouts` lit le nœud exact (pour une colonne, demander aussi la table). Les plans attendus de chaque vue sont écrits à la main dans les tests et vérifiés contre les règles de `run_view` ; ils sont à confirmer par `EXPLAIN` sur un hub.

### Les cinq fichiers de catalogue sont des copies des brouillons

- **Décision.** Comme pour `workshop` et `view`, chaque fichier du catalogue est une copie de son brouillon, sans ligne `proposal:`. Sur le hub local, `propose` signalera un problème attendu pour chacun (« already in the catalog ») et enregistrera la proposition quand même ; l'ordre est `web_ui`, `transaction_engine`, `process` 1.1.0, `data_access` 1.3.0, `initiative`.
- **Références.** `docs/proposals/README.md`, propositions 7 à 11 ; `server/test/ontology/proposals.test.ts` (vérifie les brouillons dans cet ordre, y compris les versions mineures).

### L'état du chantier est la section 12 de `MVP-STATUS.md`, pas la 11

- **Décision.** Le brief demandait la section 11 ; la ronde 3 du frontend, fusionnée sur `main` pendant ce chantier, l'a prise (et la partie 15 de ce document). L'état du chantier terrain est donc la section 12 ; la partie 14 reste celle de ce chantier. `docs/FIELD-BRIEF.md` est corrigé en ce sens.

### APP obligatoire pour les deux nouveaux producteurs

- **Décision.** `producers/web-ui` et `producers/transaction-engine` n'ont pas d'application par défaut (les producteurs du pilote ont `pilot`) : sans `APP`, ils s'arrêtent avec un message. Le lanceur du zip la fournit.

## 14.3 À vérifier en local

1. Reconstruire le zip v0.11 et vérifier que `kanopai producer web-ui` et `kanopai producer transaction-engine` démarrent depuis le dossier décompressé.
2. Sur un hub de terrain : déclarer `toyapp`, indexer la fixture avec CodeGraph (`kanopai index`, `kanopai submit`), lancer `producers/database` (`SCHEMA_DIR=db SCHEMA_OWNER=TOYAPP`), `data-access` (`PROFILE=java`), `web-ui` et `transaction-engine`, et comparer les comptes à ceux des tests unitaires. Noter ce que CodeGraph écrit pour les routes Spring et les composants Vue, et si la règle de correspondance des routes tient.
3. Dérouler la voie des propositions pour les cinq fichiers, ajouter les lignes `proposal:`, redémarrer.
4. Créer `project:<projet-jouet>`, écrire une petite initiative à la main et lancer les cinq vues : le contrôle de plan doit passer, les temps doivent rester sous la seconde.
5. Écrire les résultats dans `docs/measurements/field.md`.

## 14.4 Ce qui reste ouvert

- `workshop@1.1.0` (14.1) : à décider avant le terrain si les ateliers portent sur les écrans et les impacts.
- Les fichiers `.js` ne sont pas lus par `producers/web-ui`.
- Aucun des deux lecteurs n'a vu de code réel : leurs règles (répartition par paramètre, gabarits inclus par une balise, profil du moteur) sont à ajuster sur le code du client, par le profil ou les variables d'environnement d'abord.
- Le compose de dev ne connaît pas les deux nouveaux principals (14.1).
---

# Partie 15. Chantier frontend, ronde 3 : l'explorateur, les vues, la file dans la langue du client (2026-10-19)

Le brief est `docs/FRONTEND-ROUND3-BRIEF.md` (décisions du product owner du 2026-10-19). La ronde a été construite sur `feat/frontend-round3`, sans hub ni Neo4j : tout est testé sur la fixture `toyapp` et le faux MCP des tests du frontend. L'orchestrateur a posé d'abord le socle commun (routes, entrées de la barre latérale, chargement à la demande de bpmn-js, carte des nœuds, vues de la fixture), puis trois agents Sonnet ont travaillé en parallèle (reliquats de la ronde 2, explorateur, écran des vues) pendant qu'il écrivait le mécanisme de langue du noyau. Une limite d'usage a arrêté les trois agents avant leur rapport ; leurs branches et les fichiers non validés de leurs worktrees ont été intégrés par l'orchestrateur, qui a reconstitué leurs décisions à partir du code et des tests (sections marquées « agent » ci-dessous). Résultat : `pnpm lint` vert, `pnpm test:unit` 1 523 tests verts (1 308 avant la ronde, dont 233 dans le projet frontend), `pnpm --filter ./frontend build` réussi. Rien n'a été vérifié sur un hub : la liste des contrôles est dans `docs/MVP-STATUS.md` section 11.

## 15.1 À regarder en priorité

### Le noyau écrit la file dans la langue du hub : une table de messages à côté de `pending.ts` (attention)

- **Décision.** `server/src/read/pending-messages.ts` tient 47 messages (raisons, actions suggérées, explications du score de `list_pending_decisions`), chacun en anglais et en français, sous forme de gabarits à trous `{nom}` remplis une seule fois. `pending.ts` ne contient plus de phrase : il appelle `t(clé, valeurs)`. La langue vient de `KANOPAI_LANGUAGE` (`en` ou `fr`, casse et espaces ignorés ; une autre valeur arrête le serveur au démarrage avec un message), lue par `loadServerConfig`, passée à `createReadApi` puis au contexte de lecture, et écrite dans la ligne « configuration loaded » du journal.
- **Pourquoi.** Décision du product owner du 2026-10-16 : agents et personnes lisent le même texte, et le frontend ne traduit rien. Une table unique rend la parité vérifiable : un test parcourt chaque clé et exige les deux langues, non vides, différentes, avec les mêmes trous.
- **Alternatives rejetées.** Traduire dans le frontend (le texte des agents divergerait de celui de l'écran). Une bibliothèque i18n (une dépendance pour 47 phrases). Un paramètre `language` par appel de l'opération (chaque client devrait le passer ; un hub sert un seul client, donc une seule langue).
- **Conséquence.** Ajouter une raison à la file, c'est ajouter une clé dans les deux langues ; le test refuse une clé à moitié écrite. Les sorties anglaises sont restées identiques au caractère près (les tests existants de `pending.test.ts` n'ont pas changé). Le texte propre d'une question d'atelier est rendu tel qu'il a été écrit, seul l'habillage (« sachant à trouver : », « note ouverte (free_answer) : ») est traduit.
- **Références.** `server/src/read/pending-messages.ts`, `server/test/read/pending-messages.test.ts`, `server/test/read/pending.test.ts` (« language »), `server/test/mcp/contract.test.ts`, `server/test/mcp/serve.test.ts`.

### Les termes système restent en anglais dans les phrases françaises (attention)

- **Décision.** Les statuts (`hypothesis`, `to_confirm`, `asserted`), les raisons de gap (`missing_source`…), les états d'atelier (`to_do`), les classes de liens, les familles de preuve (`code`, `human`, `document`, `inference`), les noms d'opérations et de skills restent tels quels : « 240 éléments en hypothesis dans functional/pilot : pas encore de preuve code… », « 2 gaps missing_source dans database/pilot ».
- **Pourquoi.** C'est la règle de l'interface depuis la ronde 1 (termes système en anglais, tels que le hub les donne) ; un agent qui lit la phrase retrouve les valeurs exactes à passer aux opérations.
- **Alternatives rejetées.** Tout traduire (« lacunes », « hypothèse ») : la phrase ne correspondrait plus aux filtres de l'interface ni aux arguments des opérations.
- **Conséquence.** Le singulier n'est pas géré (« 1 éléments to_confirm »), comme en anglais aujourd'hui ; à corriger si le product owner le juge gênant (une clé par nombre, ou un « élément(s) »).

### L'explication des statuts n'est pas traduite (attention)

- **Décision.** `explanation.status_rule` et `explanation.next_step` des éléments restent en anglais. L'inspecteur, qui affiche `next_step` sous le titre d'un élément, montre donc une phrase anglaise dans une interface française.
- **Pourquoi.** Le brief demandait de traduire ces explications « si c'est le même mécanisme » : ce ne l'est pas. Elles sont produites dans le cœur (`server/src/core/meta.ts`, les phrases figées de DESIGN 4.4) et servent à toutes les lectures, pas à la seule file.
- **Alternatives rejetées.** Faire passer la langue jusqu'au cœur dans cette ronde (toutes les vues d'éléments, toutes les opérations de lecture : un chantier du noyau, hors du périmètre fixé).
- **Conséquence.** À décider par le product owner : soit étendre la même table à `meta.ts` (environ 25 phrases, le contexte de lecture porte déjà la langue), soit masquer `next_step` dans l'interface.

### `fr` par défaut dans le compose et dans le zip, `en` pour le serveur seul (attention)

- **Décision.** Le serveur sans configuration répond en anglais (décision du brief). `compose/podman-compose.yml` passe `KANOPAI_LANGUAGE: ${KANOPAI_LANGUAGE:-fr}` et `compose/.env.example` écrit `KANOPAI_LANGUAGE=fr`. Le lanceur du zip écrit `KANOPAI_LANGUAGE=fr` dans le `config/kanopai.env` qu'il génère et le donne au serveur ; un `kanopai.env` écrit avant cette variable reçoit `fr` par la valeur par défaut du lanceur. La table des variables de `skills/kanopai-operate` la mentionne.
- **Pourquoi.** Les deux livrables servent des clients français et l'interface est entièrement en français ; les tests, les agents en développement et le CLI sans configuration gardent l'anglais.
- **Alternatives rejetées.** `en` partout (la file du hub de dev resterait en anglais tant que personne ne change `compose/.env`). Une langue déduite du navigateur (le frontend ne choisit rien, décision 3 du brief).
- **Conséquence.** Le `compose/.env` existant du product owner n'a pas la variable : la valeur du compose (`fr`) s'applique à la prochaine recréation du conteneur serveur. Un client anglophone change une ligne de `config/kanopai.env`.

### bpmn-js est un morceau à part, chargé par les routes processus et atelier (attention)

- **Décision.** `App.tsx` charge `ProcessPage` et `WorkshopPage` par `React.lazy` ; les autres écrans qui dessinent un BPMN passent par `components/bpmn/LazyBpmnViewer.tsx`. `vite.config.ts` regroupe bpmn-js et les bibliothèques qu'il est seul à utiliser dans un morceau nommé `bpmn` (`manualChunks`). Un test (`frontend/test/lazy-bpmn.test.ts`) parcourt les imports statiques depuis `main.tsx` et échoue si bpmn-js, la mini-carte, `BpmnViewer.tsx` ou les deux pages y apparaissent ; un second cas vérifie que le parcours les voit bien depuis les pages processus et atelier.
- **Pourquoi.** Le paquet unique faisait 518 ko. Mesure du build en fin de ronde : l'entrée fait 384 ko (120 ko compressé), explorateur et vues compris, `bpmn-*.js` 207 ko (60 ko) et sa CSS 21 ko ; l'entrée n'importe jamais le morceau `bpmn`, elle ne le nomme que dans la liste de préchargement des imports dynamiques.
- **Alternatives rejetées.** Ne compter que sur le découpage automatique (le morceau partagé prenait le nom d'un autre module, « Inspector », illisible pour la vérification locale). Un test qui construit le bundle (lent, et `vite.config.ts` n'est pas chargé par vitest).
- **Conséquence.** La première ouverture d'un processus ou d'un atelier télécharge environ 230 ko de plus ; le reste de l'interface s'ouvre sans. La liste des bibliothèques de `manualChunks` est à revoir si bpmn-js change de version majeure.

### La carte des nœuds : des anneaux par distance, 200 nœuds au plus

- **Décision.** `components/map/` dessine en SVG, sans bibliothèque : le centre (l'élément, ou le nœud le plus relié), puis un anneau par saut, chaque anneau trié par graphe, type et libellé et agrandi pour garder 64 px entre voisins. Au plus `LIMITS.viewNodes` (200) nœuds, les plus proches d'abord ; les autres sont comptés sous la carte. Un nœud se clique (ou Entrée) et donne son id. Partagée par le voisinage de l'explorateur et la présentation `map` des vues.
- **Pourquoi.** Le brief veut un dessin borné, sans dessin global du graphe ; une disposition déterministe se teste (positions et anneaux) et se relit d'une ouverture à l'autre.
- **Alternatives rejetées.** Une disposition par forces (d3-force ou cytoscape : une dépendance, une disposition qui change à chaque ouverture, non testable sous jsdom).
- **Conséquence.** Au-delà de quelques dizaines de nœuds par anneau, la carte devient grande ; la borne de 200 la garde lisible en pratique.

### Les vues de la fixture : une par présentation, et un `run_view` du faux hub qui vérifie les paramètres

- **Décision.** `frontend/test/fixtures/toyapp.ts` porte quatre nœuds `view` dans le graphe `views` (`process_bpmn`, `task_code_paths`, `tables_without_ddl` reprises des vues de départ, et `process_map` pour la présentation `map`, avec des paramètres des cinq types) et ce que chacune renvoie ; le `run_view` du faux hub refuse un paramètre non déclaré, manquant ou mal typé, pagine par `limit` et `cursor`, et calcule `elements` et `process_ids` comme le noyau.
- **Pourquoi.** Les écrans des vues et leurs tests ont été écrits en parallèle par un autre agent ; une fixture commune posée avant évite deux fixtures divergentes.
- **Conséquence.** L'ancienne vue fictive `tasks-without-code` de la fixture a disparu (seul le faux hub s'en servait).

### La légende 12 / 12 / 12 de la vue processus : pas de défaut trouvé dans le code, une hypothèse à vérifier sur le hub (attention, agent et orchestrateur)

- **Décision.** Aucun défaut de comptage n'a été trouvé : la légende et les pastilles d'en-tête comptent les tâches, passerelles et événements par statut affiché (les objets de données, couloirs et flux ne comptent pas), et sur la fixture ces nombres diffèrent bien d'un statut à l'autre. L'hypothèse retenue est une coïncidence des données du pilote (par exemple 7 tâches et 5 événements `confirmed`, 12 tâches `asserted`, 1 tâche et 11 passerelles en `hypothesis`), que seul le hub peut confirmer. Chaque nombre de la légende et chaque pastille porte désormais sa composition par type en infobulle (« 12 : 7 tâches · 5 événements ») et l'en-tête dit ce que les pastilles comptent (« Tâches, passerelles et événements par statut »).
- **Pourquoi.** Le brief demandait de trouver la cause ; sans hub, on ne peut que rendre le chiffre lisible et contrôlable d'un coup d'œil.
- **Alternatives rejetées.** Ne compter que les tâches (on perdrait les passerelles en hypothèse, qui sont des questions d'atelier). Lire le hub du poste depuis cette session (hors des règles du chantier : pas de hub, pas de données client).
- **Conséquence.** Contrôle local : comparer, sur `process/pilot`, chaque infobulle à `find_elements` par type (`task`, `gateway`, `event`) et par statut. Si les nombres ne collent pas, le défaut est dans la lecture du graphe (`readProcessGraph`), pas dans le comptage. Test : `frontend/test/process/legend-counts.test.tsx`.

### « Si tout était réglé » n'additionne plus que les éléments ; les lots sont à part (attention, agent)

- **Décision.** Le total de déblocage additionne les scores des seuls items à l'élément ; les lots (dont le score est leur nombre d'éléments) et les soumissions (dont le score est leur nombre d'items) en sont exclus, et les lots s'affichent à part (« + N éléments en lots »). La même règle vaut pour le bandeau des compteurs, l'en-tête de chaque section et la préparation d'entretien (« Ce que la séance peut débloquer », « Reste en file »). Une seule fonction : `unblockOf` de `components/queue/queue.ts`.
- **Pourquoi.** Sur le pilote, le total valait 273 736 parce qu'il ajoutait la taille des lots à des dépendants : un nombre sans signification.
- **Alternatives rejetées.** Garder les soumissions dans le total (un nombre d'items écrits n'est pas un nombre d'éléments débloqués). Supprimer le total.
- **Conséquence.** Le total affiché sur le pilote va fortement baisser ; c'est voulu.

### Les éléments d'un lot déplié se cochent pour un entretien (attention, agent)

- **Décision.** Chaque élément d'un lot déplié a sa case. Un élément coché rejoint la sélection par son id, et un magasin compagnon (`sessionStorage` `kanopai.selection.lot-items`, par application) garde l'item à l'élément fabriqué à partir de l'item du lot et de la ligne : la nature, l'audience, la raison et l'action du lot, un score nul dont l'explication dit qu'il vient d'un lot. Préparer un entretien fusionne ces items avec ceux de la file, et la séance s'ouvre avec eux ; un échantillon d'un lot de questions d'atelier revient comme une question ouverte reposée. Le magasin compagnon reste un sous-ensemble des ids cochés : décocher ou vider la sélection le vide aussi.
- **Pourquoi.** La file du hub liste le lot, pas ses éléments ; sans ce magasin, un élément coché s'afficherait « n'est plus en file ».
- **Alternatives rejetées.** Demander au noyau un item par élément de lot (contraire à la borne de la file). Garder seulement l'id et relire l'élément à la préparation (il manquerait la nature et l'audience).
- **Conséquence.** Un item fabriqué se reconnaît à son explication de score (`isLotElement`) : si le texte change, la reconnaissance change avec lui (une seule constante, `LOT_ELEMENT_EXPLANATION`).

### La section gouvernance vide montre la dernière décision prise par une personne (attention, agent)

- **Décision.** Quand aucune décision de gouvernance n'attend, la section affiche en grisé la dernière soumission décidée par une personne (`review.mode === "human"`, `decided_at` le plus récent), lue par `list_submissions` sur les deux statuts de fin de revue (`applied`, `rejected`), au plus trois pages par statut, et limitée aux graphes où la file cherche ses items de gouvernance (les graphes de l'application lus par `list_graphs`, plus `governance` et `anchors`) : titre, graphe, « approuvée » ou « rejetée », qui, quand, commentaire. Rien n'est lu tant qu'une décision attend, ni sous un filtre qui cache la gouvernance.
- **Pourquoi.** Maquette de la ronde 1 : la section, vide la plupart du temps, rappelle la dernière décision.
- **Alternatives rejetées.** Un balayage de toutes les soumissions du hub (non borné). Montrer aussi les approbations automatiques (ce ne sont pas des décisions).
- **Conséquence.** Une décision plus ancienne que les trois dernières pages de chaque statut n'est pas cherchée : la section reste alors « Rien en attente. ».

### L'écran des vues : pages de 200, CSV pour Excel, trois diagrammes au plus d'emblée (attention, agent)

- **Décision.** `run_view` est appelé par pages de 200 lignes (la borne du noyau est 1 000) avec « Voir plus », qui repart du curseur et des paramètres envoyés, pas de ceux que le formulaire contient entre-temps. L'export CSV suit la RFC 4180 et commence par une marque d'ordre d'octets UTF-8 ; un élément y est écrit par sa clé naturelle, une liste avec « | ». Une vue `bpmn` dessine ses trois premiers processus et ouvre les autres à la demande ; le graphe d'un processus est celui du nœud processus de sa ligne, sinon la valeur du paramètre de type graph. Le formulaire refuse avant tout appel un paramètre requis vide ou un entier qui n'en est pas un, n'envoie pas un paramètre optionnel vide, et propose pour un `anchor` les applications du hub (la sélectionnée d'abord), pour un `graph` les graphes de l'application (plus la valeur venue de l'adresse si elle n'y est pas).
- **Pourquoi.** 200 lignes gardent le tri et le rendu instantanés ; Excel ouvre sinon en ANSI et abîme les accents ; plusieurs dizaines de visualiseurs bpmn-js à la fois figeraient la page.
- **Alternatives rejetées.** Une page de 1 000 lignes. Un CSV sans marque (les accents des libellés français cassés dans Excel). Dessiner tous les processus.
- **Conséquence.** Le temps affiché est la somme des pages lues (chaque page rejoue la requête). Le tri d'une colonne porte sur les lignes déjà lues.

### Les vues sont une sous-entrée de l'Explorateur (attention)

- **Décision.** La barre latérale a l'entrée Explorateur (`/explorateur`, active aussi sur `/processus/*`) et, en dessous, Vues (`/explorateur/vues`). Soumissions et Propositions restent grisées dans le groupe Gouvernance (hors de cette ronde, décision 5 du brief).
- **Pourquoi.** La ronde 1 a décidé trois entrées et « le Cypher est un panneau de l'explorateur, pas une entrée » ; le brief de la ronde 3 parle des entrées « explorateur et vues ». Une sous-entrée sous l'explorateur respecte les deux.
- **Alternatives rejetées.** Une quatrième entrée de premier niveau. Un onglet dans la page de l'explorateur seulement (pas d'accès direct aux vues).
- **Conséquence.** `viewPath(vue, paramètres)` met des valeurs de paramètres dans l'adresse : l'explorateur lie « Chemins vers le code » d'une tâche à la vue `view:task_code_paths` déjà remplie.

## 15.2 Décisions de détail

- **Explorateur, application (agent).** La recherche envoie le texte à `search_existing` (20 résultats) et, s'il contient « : », le cherche aussi comme préfixe de clé naturelle dans chaque graphe de l'application (`find_elements`, 10 par graphe) ; une seule liste, sans doublon, les clés d'abord ; un appel en échec va dans le toast et laisse les résultats des autres. Les cartes de graphes montrent la répartition par statut en barre et en pastilles.
- **Explorateur, graphe (agent).** Les éléments se lisent par pages de 50 avec « Voir plus » ; un clic dans le tableau des types filtre la liste sur ce type (un type de lien liste des liens) ; les filtres de statut et de libellé passent à `find_elements`. Un nœud processus sans attribut `process` est ouvert par sa clé naturelle sans « process: ».
- **Explorateur, élément (agent).** Attributs triés par nom, listes jointes, booléens en français ; dates en UTC ; historique par pages de 20. Le voisinage n'est proposé que pour un nœud (pour un lien, ses deux bouts sont déjà des liens vers leur page). « Chemins vers le code » n'est proposé que pour une tâche d'un graphe `process/*`, « Voir dans le processus » pour tout élément d'un processus. `ElementLinks` a reçu une propriété facultative `onNavigate` ; l'atelier, qui ne la passe pas, est inchangé.
- **Vues, liste (agent).** Au plus 5 pages de 100 vues ; triées par nom en collation française ; une déclaration de paramètre invalide est signalée sur la carte et sur la page de la vue (le hub refusera la vue).
- **Vues, tableau (agent).** Le tri d'une colonne passe par croissant, décroissant, puis l'ordre de la vue ; nombres comparés comme nombres, textes en collation française, éléments par libellé, valeurs nulles en dernier.
- **File (agent).** Les quatre compteurs de nature sont des boutons à bascule (une nature à la fois, combinée au filtre d'audience) ; les compteurs restent ceux du hub, calculés sur la file entière.
- **Tests (agent et orchestrateur).** `test/setup.ts` laisse 5 s à chaque `findBy` (les morceaux chargés à la demande se chargent à froid dans chaque fichier de test) ; les tests de l'explorateur portent en plus leur propre délai de 30 s par test (`test/explorer/patience.ts`).
- **Intégration (orchestrateur).** Les trois branches ont été fusionnées l'une après l'autre dans `feat/frontend-round3`, avec les fichiers non validés de leurs worktrees (l'écran des vues, onze fichiers ; le délai de `setup.ts`) ; une modification de `chrome.test.tsx` restée dans le worktree de l'explorateur a été écartée, le délai global la rendant inutile. `main` (jusqu'à `cf36380`) a été fusionné ensuite, sans conflit.

## 15.3 Ce qui reste ouvert

- **Rien n'est vérifié sur un hub.** Les contrôles à faire en local sont listés dans `docs/MVP-STATUS.md` section 11 : l'explorateur sur pilot, les trois vues de départ exécutées depuis l'écran, la file en français, la légende du processus, le morceau `bpmn`.
- **L'explication des statuts reste en anglais** (15.1) : à trancher par le product owner (étendre la table au cœur, ou masquer `next_step`).
- **Le singulier n'est pas géré** dans les phrases de la file (« 1 éléments ») : à corriger si c'est gênant.
- **Le hub de dev** prend `KANOPAI_LANGUAGE=fr` du compose à la prochaine recréation du conteneur serveur ; rien à changer dans `compose/.env`.
- Hors de cette ronde (décision 5 du brief) : les pages de gouvernance (Soumissions, Propositions restent grisées), la page portefeuille du client, un écran « initiative ».

# Partie 16. Chantier pré-terrain : questions d'atelier sur tous les graphes, un graphe de base par schéma (2026-10-20)

Le product owner a décidé le 2026-10-20 de lever les deux blocages trouvés en répétant le mode opératoire du terrain sur l'application jouet (`docs/PRE-FIELD-BRIEF.md`). Les sept décisions de départ sont dans le brief ; cette partie rassemble ce que les agents ont décidé en plus, paquet par paquet. Sessions sans hub ni podman : tout est testé en unitaire. Une seule modification du noyau, décidée par le product owner après le second passage de la répétition : la cardinalité `many_per_scope` (16.5).

## 16.1 Paquet P1 : `workshop@1.1.0` et la file des initiatives

Ce qui a été construit, sans hub (tests unitaires seulement) : `catalog/workshop/1.1.0.yaml` et son brouillon `docs/proposals/workshop-1.1.0.yaml` (proposition 12, pas encore proposée) ; `WORKSHOP_ONTOLOGY = "workshop@1.1.0"` dans `packages/workshop-session` ; les impacts et les gates d'initiative dans `list_pending_decisions`, en anglais et en français ; les textes de question générés pour un impact, un écran et un contrôle ; le skill `kanopai-workshop` et la section 6 de `kanopai-brief-assessment`.

### Un graphe d'atelier déjà créé reste dans sa version : la clôture lit `get_graph` (attention)

- **Décision.** `WORKSHOP_ONTOLOGY` vaut `workshop@1.1.0`, mais c'est la version d'un graphe **nouveau**. Avant de construire le lot, `readBatchContext` lit `get_graph` sur `workshop/<application>` : si le graphe existe, la soumission d'atelier est écrite dans sa version (`workshop@1.0.0` pour `workshop/pilot`) ; s'il n'existe pas (`NOT_FOUND`), en 1.1.0. Toute autre erreur arrête la clôture. Le CLI et le frontend passent par le même paquet, donc par la même règle.
- **Pourquoi.** Le noyau refuse une soumission dont la version d'ontologie diffère de celle du graphe sans `replace_scope: "graph"` (`ontology_version_change_requires_replace`, `server/src/submission/instruct.ts`), et `workshop` interdit le remplacement (`replace: none`). Figer 1.1.0 partout aurait rendu impossible toute nouvelle séance sur `workshop/pilot` et sur le `workshop/toyapp` déjà écrit sur le hub du zip. C'est la recommandation de 14.1 (« un paquet de session qui lit la version du graphe avant de soumettre »).
- **Alternatives rejetées.** Figer 1.1.0 sans lecture (les graphes existants refusent toutes les séances suivantes). Migrer les graphes 1.0.0 (impossible sans modifier le noyau ou l'ontologie, puisqu'un graphe ne change de version que par remplacement). Ajouter un remplacement à `workshop` (un graphe de séances ne doit jamais être réécrit).
- **Conséquence.** Une question sur un écran, une transaction, un contrôle ou un impact n'est acceptée que dans un graphe d'atelier créé en 1.1.0. Pour le terrain, l'application du client est nouvelle : son graphe naît en 1.1.0. **Pour la répétition sur le jouet, le hub du zip doit partir sans `workshop/toyapp`** (ou la question sur un impact sera refusée par `validate_delta`, la cible n'étant pas permise en 1.0.0). Sur `workshop/pilot`, rien ne change.
- **Références.** `packages/workshop-session/src/batch.ts` (`readBatchContext`, `BatchContext.ontology`) ; `packages/workshop-session/test/close.test.ts` et `producers/workshop/test/cli.test.ts` (graphe absent, graphe 1.0.0).

### La file d'une application liste les impacts ancrés sur elle (attention)

- **Décision.** Un graphe d'initiative est porté par l'ancre du projet, pas par l'application ; la file de `application:<app>` ne le contenait donc pas. Sous une ancre d'application, `list_pending_decisions` lit en plus les impacts d'initiative dont l'`anchor_ref` est cette application, à `hypothesis` et à `to_confirm` (index `node_anchor_ref_id`, au plus 50 par statut, au-delà un lot dépliable par `list_gaps` avec l'ancre et le type `impact`). Les gates n'y figurent pas : ils restent dans la file du projet (`anchor_id: "project:<projet>"` ou `graph_id: "initiative/<projet>"`), comme les impacts sans application.
- **Pourquoi.** La décision 2 du brief vise « Préparer un entretien », et le frontend ne lit que la file d'une application (`find_anchors` de type `application`). Sans cette lecture, un impact n'aurait été proposé que par le CLI. L'ontologie dit déjà qu'un impact sur une application porte son ancre dans `anchor_ref`, et `list_gaps` lit déjà ainsi les éléments ancrés hors de la partition.
- **Alternatives rejetées.** Ajouter au frontend un choix d'ancre projet (un écran de plus, hors de ce paquet). Joindre à la file de l'application les graphes d'initiative reliés par `project_concerns` (tous leurs lots seraient venus avec, et la requête traverse le graphe des ancres).
- **Conséquence.** Le skill `kanopai-brief-assessment` demande désormais de donner à chaque impact l'`anchor_ref` de son application ; un impact sans ancre n'apparaît que dans la file du projet. Deux requêtes de plus par file d'application (une par statut), bornées.
- **Références.** `server/src/read/pending.ts` (`impactSource`, `typedNodes`) ; `server/test/read/pending.test.ts` (« initiative impacts and gates »).

### Les lots d'une initiative comptent ce que les impacts et les gates laissent (attention)

- **Décision.** Dans un graphe d'initiative, chaque impact à `hypothesis` ou `to_confirm` est une `question_to_ask` (audience `business`), chaque gate à `hypothesis` une `governance_decision` (audience `governance`). Le reste (besoins, briefs, liens) forme le lot `agent_work` à `hypothesis`, avec des textes propres à l'initiative (« réévaluer à partir du brief », et non « lancer l'élévation »), et le lot `to_confirm`. Leur nombre est le compteur du graphe moins les éléments déjà listés un par un ; le dépliage (`list_gaps` par statut) rend tous les éléments du statut, impacts et gates compris.
- **Pourquoi.** Les compteurs du graphe sont par statut, pas par type ; compter un impact deux fois (dans sa question et dans le lot) aurait gonflé la file. Le texte générique des hypothèses parle d'élévation par le code, ce qui est faux pour un besoin ou un brief.
- **Alternatives rejetées.** Garder le lot générique tel quel (doubles comptes, action fausse). Un lot par type (les compteurs ne le permettent pas sans une requête par type).
- **Conséquence.** Les audiences par défaut de l'ontologie `initiative` restent `[business, governance]` (sa clé `audience`) ; `compose/config/audiences.yaml` n'est pas modifié.

## 16.2 Paquet P1 : décisions de détail

- **Proposition 12 (agent).** `catalog/workshop/1.1.0.yaml` est la copie du brouillon sans ligne `proposal:`, comme les fichiers du chantier terrain ; le README des propositions donne le titre, le pourquoi, le verdict d'instruction (`enrichment_of_existing`) et la ligne « pas encore proposée ». Les cibles des trois liens sont la liste 1.0.0 plus `web_ui/*`, `transaction_engine/*`, `initiative/*` ; les formes typiques ajoutées ne concernent que `concerns` (`decides` et `contradicts` n'en avaient pas en 1.0.0, ce qui veut dire « toutes les formes sont typiques »).
- **Validation dans les tests (agent).** Le noyau vérifie l'ontologie d'une extrémité dans un autre graphe au moment de l'instruction, dans le magasin, pas dans `validateItem`. Les tests du paquet et du CLI valident donc les items avec le validateur du noyau et vérifient en plus, lien par lien, que l'ontologie du graphe cible est permise par 1.1.0 et refusée par 1.0.0 (`packages/workshop-session/test/validate.ts`, partagé par les deux suites).
- **Textes de question (agent).** `validationText` gagne trois formes : impact « L'impact « X » est-il juste : le projet change-t-il bien cela ? », écran (`template`) « L'écran « X » est-il utilisé ainsi dans la pratique ? », contrôle (`check`) « Le contrôle « X » s'applique-t-il ainsi ? ». Les autres types gardent la forme générique.
- **Frontend (agent).** Aucun changement de code : `deriveKind` rend déjà `validation` pour un élément à `hypothesis` qui n'est ni une question d'atelier ni une contradiction. Un test le vérifie sur le jouet (`impactItem` de `frontend/test/fixtures/toyapp.ts`, ajouté à la file du seul fichier de test qui en a besoin, pour ne pas changer les décomptes des autres).

## 16.3 Paquet P1 : à vérifier en local

- Proposer `workshop@1.1.0` sur le hub local (proposition 12, `enriches: "workshop"`), ajouter la ligne `proposal:` et la clé au README, redémarrer.
- Sur un hub du zip **sans `workshop/toyapp`** : écrire à la main un impact `anchor_ref: application:toyapp` à `hypothesis` sur `project:<projet jouet>`, vérifier qu'il apparaît dans la file de `toyapp` (`question_to_ask`, business) et dans « Préparer un entretien » comme validation, clore une séance avec un « oui » dessus, et vérifier que l'impact passe à `confirmed`.
- Vérifier qu'une séance sur `workshop/pilot` (1.0.0) se clôt toujours, en 1.0.0.
- `EXPLAIN` de la requête par `anchor_ref` de la file (index `node_anchor_ref_id`).

## 16.4 Paquet P2 : un graphe `database` par schéma (producteurs, fixture, skills)

Branche de travail du paquet : `worktree-wf_093acdde-db8-2`, partie de `v0.11` puis avancée en avance rapide sur `feat/pre-field` pour lire le brief. Construit : `DATABASE_GRAPH` dans `producers/database` ; la liste de graphes (ou, à défaut, les graphes de l'application lus par `list_graphs`) dans `producers/data-access` (profils pilote et Java) et `producers/elevation` ; le second schéma `fixtures/toy-webapp/db-audit/` ; les skills, la description de `catalog/database/1.0.0.yaml` et les README. `pnpm lint` vert, `pnpm test:unit` : 1 602 tests réussis et 7 ignorés.

### Le lanceur du zip n'a pas été modifié : `DATABASE_GRAPH` passe déjà, et ne doit pas être exporté pour tout le shell (attention)

- **Décision.** `kanopai producer <nom>` recopie déjà l'environnement du terminal vers le producteur (`{ ...process.env }`, `scripts/package/template/bin/kanopai.ts`) : `DATABASE_GRAPH=database/toyapp-audit kanopai producer database run` fonctionne sans changement de code. Le skill `kanopai-operate` le dit, avec l'avertissement de ne pas exporter la variable pour toute la session.
- **Pourquoi.** Les producteurs `data-access` et `elevation` lisent la même variable comme une liste de graphes à chercher ; si elle reste exportée avec le nom d'un seul schéma, ils ne chercheraient plus que celui-là au lieu de lire tous les graphes de l'application. Une variable propre au producteur `database` (par exemple `DATABASE_TARGET_GRAPH`) aurait évité le piège, mais le brief a figé le nom `DATABASE_GRAPH` pour les trois.
- **Alternatives rejetées.** Un second nom de variable pour l'écriture (contraire au brief) ; un argument `--graph` du lanceur (un mécanisme de plus pour un seul producteur).
- **Conséquence.** Un consultant qui exporte `DATABASE_GRAPH` pour le producteur `database` puis lance `data-access` dans le même shell obtient un scan limité à un schéma. Rien ne l'en avertit à l'exécution ; le seul garde-fou est le skill. Si le terrain le montre, la variable propre au producteur `database` est la correction.
- **Références.** `scripts/package/template/bin/kanopai.ts` (`cmdProducer`) ; `skills/kanopai-operate/SKILL.md` section 4.

### L'ambiguïté entre deux graphes porte sur les relations, séquences et routines nues, pas sur les noms pointés ni les synonymes (attention)

- **Décision.** Dans `producers/data-access`, un nom défini dans deux graphes `database` de l'application devient un manque `ambiguity` qui nomme les deux candidats (`database/a::table:X`, `database/b::table:X`) pour : une relation (table, vue, vue matérialisée) nommée dans un FROM, INTO, UPDATE, `@Table` ou une constante ; une séquence nommée par un générateur ; une routine autonome appelée par son nom. Une relation ambiguë n'a pas de colonnes lues (le lien de la relation porte le manque). Restent résolus dans le premier graphe qui les a : `PAQUET.MEMBRE`, `SEQUENCE.NEXTVAL`, et les synonymes de même nom dans deux graphes. L'ordre de recherche est l'ordre alphabétique des identifiants de graphe (`list_graphs` trie par id), ou l'ordre de `DATABASE_GRAPH` quand il est donné.
- **Pourquoi.** C'est le cas que le terrain rencontrera (une table de référence présente dans deux schémas) et l'ambiguïté déclarée est plus sûre qu'un choix silencieux. Les noms pointés et les synonymes ajoutaient une branche par chemin de résolution pour un cas que le terrain n'a pas encore montré.
- **Alternatives rejetées.** Choisir le premier graphe (une réponse fausse un schéma sur deux, sans signe) ; tout détecter, y compris les noms pointés (une douzaine de branches de plus dans `resolve.ts`, sans cas mesuré).
- **Conséquence.** Si la même table existe dans deux schémas, tous les liens du code vers elle sont des manques `ambiguity` tant que l'on ne désambiguïse pas ; le détail du manque donne les deux graphes. Un nom de la forme `AUDIT.ORDER_AUDIT` ne choisit pas encore le graphe (voir le point suivant).
- **Références.** `producers/data-access/src/resolve.ts` (`clash`) ; `producers/data-access/test/multi-graph.test.ts`.

### Un nom qualifié par le propriétaire ne choisit pas le graphe (attention)

- **Décision.** `producers/data-access` ne tient pas compte du propriétaire d'un nom qualifié (`AUDIT.ORDER_AUDIT`) pour choisir entre deux graphes : le propriétaire de ce schéma est écarté (profil pilote) ou n'importe lequel est pris pour celui du schéma (profil Java, `SCHEMA_OWNER` vide), comme avant le chantier.
- **Pourquoi.** L'index de la base ne charge pas les nœuds `schema` des graphes, et lier un propriétaire à un graphe demande de les lire, de les rattacher aux tables, et de décider du cas où un propriétaire n'a pas de graphe. Le brief décrit une recherche « dans l'ordre » et un manque d'ambiguïté, pas ce mécanisme.
- **Alternatives rejetées.** Charger les nœuds `schema` et résoudre par propriétaire dans ce chantier (un mécanisme de plus avant d'avoir vu le code du client).
- **Conséquence.** Sur le terrain, si le code écrit presque toujours `SCHEMA.TABLE`, beaucoup de noms communs à deux schémas resteront ambigus alors que le code dit lequel. Recommandation : à mesurer sur le premier scan ; si c'est fréquent, charger `schema:<OWNER>` de chaque graphe et départager par le propriétaire écrit (petit changement de `resolve.ts` et de `loadDatabaseIndex`).
- **Références.** `producers/data-access/src/resolve.ts` (`parts`).

### L'élévation prend tous les graphes ensemble, sans manque d'ambiguïté (attention)

- **Décision.** `producers/elevation` lit les graphes `database` listés (`DATABASE_GRAPH`, liste séparée par des virgules, sinon ceux de l'application) comme un seul ensemble : les liens de preuves de `data_access`, les liens `derived_column`, `synonym_for` et `references`, les noms de relations et de colonnes du lecteur de texte, et les nœuds de code base de données (déclencheurs). Elle ne déclare pas de manque d'ambiguïté quand un nom est dans deux graphes.
- **Pourquoi.** Chaque lien du hub nomme déjà le graphe de sa cible (`graph_id` du bout) : l'élévation ne résout aucun nom en nœud, elle cherche dans le code l'usage de la cible que le lien désigne. La réunion des ensembles de noms ne change donc pas le lien examiné. Le brief demande l'ambiguïté « comme le scanner » ; le scanner est l'endroit où un nom de code devient un nœud, l'élévation n'en a pas.
- **Alternatives rejetées.** Déclarer un manque dans l'élévation (elle n'écrit que de la preuve, jamais de nœud ni de lien : il n'y a pas où le poser).
- **Conséquence.** Un nom présent dans deux schémas ne change pas ce que l'élévation examine : les mêmes liens donnent les mêmes résultats avec un ou deux graphes (test `multi-graph.test.ts`, fixture scindée en deux graphes).
- **Références.** `producers/elevation/src/pipeline.ts` (`databaseGraphsOf`, `loadSchema`) ; `producers/elevation/test/multi-graph.test.ts`.

### Sans `DATABASE_GRAPH` ni graphe scopé sur l'application, retour à `database/<APP>` (attention)

- **Décision.** Quand `DATABASE_GRAPH` est absent et que `list_graphs` ne rend aucun graphe d'ontologie `database` scopé sur `application:<APP>`, les deux producteurs retombent sur `database/<APP>` ; le contrôle d'existence de graphe échoue alors comme avant (« graph database/<APP> does not exist on the hub: run its producer first », code de sortie 4). Un graphe de l'application lu par `list_graphs` est utilisé tel quel, y compris celui d'une variante client scopée sur la même application.
- **Pourquoi.** Garder le message d'erreur et le comportement des hubs à un seul schéma ; l'erreur reste lisible quand on a oublié de lancer le lecteur de DDL.
- **Alternatives rejetées.** Une erreur propre à la découverte (« aucun graphe database pour application:X ») : un message de plus, pour le même geste à faire.
- **Conséquence.** Un hub où une variante client (`variant_of`) est scopée sur la même application sera lu avec le graphe de base : un nom défini par la variante et par la base est alors un manque d'ambiguïté. À surveiller si une variante apparaît sur le terrain.
- **Références.** `producers/data-access/src/cli.ts` (`databaseGraphsOf`) ; `producers/data-access/test/cli.test.ts` ; `catalog/database/1.0.0.yaml` (description).

### Les fichiers d'un passage de `producers/database` portent le nom du graphe (attention)

- **Décision.** Le fichier delta par défaut et la base de travail temporaire de `producers/database` sont nommés d'après le graphe (`database-<graphe sans database/>.ndjson`, `.kanopai.db`), non plus d'après `APP` ; pour le graphe par défaut `database/<APP>` les noms sont inchangés. `DATABASE_GRAPH` est refusé s'il ne suit pas `database/<nom>` (`a-z`, chiffres, `.`, `_`, `-`), la glob d'écriture de l'ontologie.
- **Pourquoi.** Deux schémas de la même application lancés l'un après l'autre dans le même dossier de travail écraseraient sinon le fichier delta, qui est le dossier de ce qui a été soumis.
- **Alternatives rejetées.** Garder `APP` dans le nom (collision) ; ajouter le propriétaire du schéma au nom (le graphe le contient déjà quand on suit la convention).
- **Conséquence.** Un delta déjà écrit par une version précédente garde son ancien nom et reste soumettable.
- **Références.** `producers/database/src/config.ts` ; `producers/database/test/graph.test.ts`.

### Le skill de l'atelier dit la liste élargie avant que l'ontologie ne la permette (attention)

- **Décision.** `skills/kanopai-workshop` dit qu'une question ou une note peut viser un écran, une transaction, un contrôle ou un impact, avec `workshop@1.1.0`, comme le décide le brief (décision 6), alors que cette ontologie est le paquet P1.
- **Pourquoi.** Le brief place cette phrase avec les skills, dans le paquet P2.
- **Alternatives rejetées.** Attendre P1 pour écrire la phrase (un passage de plus pour une ligne de texte).
- **Conséquence.** Tant que `workshop@1.1.0` n'est pas publiée sur le hub du consultant, le skill décrit une capacité que le hub refuse (`workshop@1.0.0` n'accepte que cinq ontologies). La publication (proposition 12) doit précéder la livraison des skills.
- **Références.** `skills/kanopai-workshop/SKILL.md` section 1.

### Ce qui reste (P2)

- Le propriétaire d'un nom qualifié ne choisit pas le graphe (plus haut) ; noms pointés et synonymes non couverts par l'ambiguïté.
- Rien n'est mesuré sur un hub : la découverte par `list_graphs` (filtre `anchor_id` sur la portée du graphe, tri par id) n'est vérifiée que contre les faux MCP des tests ; `docs/MVP-STATUS.md` section 13 liste ce que l'orchestrateur contrôle.

## 16.5 Paquet P3 : plusieurs graphes d'une ontologie pour une même portée (`many_per_scope`, `database@1.1.0`)

Décision du product owner du 2026-10-20, après le second passage de la répétition (`docs/measurements/field-rehearsal.md` section 4) : le noyau refusait `database/toyapp-audit`, parce que `database@1.0.0` déclare `cardinality: one_per_scope` et que le noyau tire l'identifiant du graphe de sa portée (`graphIdFor`). La décision 3 du brief supposait qu'aucune règle du noyau ne s'y opposait. Construit sans hub : la cardinalité `many_per_scope` (grammaire, chargeur, `validateHeader`, `submission_open`) ; `catalog/database/1.1.0.yaml` et son brouillon `docs/proposals/database-1.1.0.yaml` (proposition 13, pas encore proposée : la clé est à enregistrer par l'orchestrateur) ; `producers/database` écrit 1.1.0 ; `docs/DESIGN.md`, `docs/PRODUCER-GUIDE.md`, le README des propositions et `docs/MVP-STATUS.md` section 13. `pnpm lint` vert, `pnpm test:unit` : 1 642 tests réussis, 3 ignorés.

### Le suffixe est écrit dans le motif d'identifiant, et obligatoire pour `many_per_scope` (attention)

- **Décision.** Une ontologie `many_per_scope` termine son `id_pattern` par `[-{<nom>}]` (`database/{application}[-{schema}]`). Le chargeur l'exige pour cette cardinalité et le refuse pour les autres ; `<nom>` suit `^[a-z][a-z0-9_]*$` et n'est pas un type d'ancre : il dit seulement ce que le suffixe représente. `graphIdFor` remplit le motif sans le suffixe (`database/toyapp`) ; `graphIdFits` accepte cet identifiant, ou cet identifiant suivi de `-` et d'un suffixe `[a-z0-9][a-z0-9-]*`. Le refus (`graph_id_mismatch` dans `validateHeader`, `INVALID_ARGUMENT` à l'ouverture) montre la forme attendue, `has id "database/toyapp[-<suffix>]"`, et l'indice rappelle le motif et la syntaxe du suffixe. Rien d'autre ne change : il n'y a pas de contrôle « un graphe existe déjà avec cette portée » pour `many_per_scope`, et la portée, les droits d'écriture, le remplacement et les vues restent par graphe.
- **Pourquoi.** L'agent du consultant lit `get_ontology` : le motif lui suffit pour nommer un second graphe, sans lire la description. Rendre la marque obligatoire évite une ontologie `many_per_scope` dont le motif ne dirait rien des identifiants acceptés.
- **Alternatives rejetées.** Garder `id_pattern: "database/{application}"` et décrire le suffixe dans la description seulement (le motif ne dirait pas tout ce que le noyau accepte). Un placeholder libre à n'importe quelle place du motif (`database/{application}-{schema}`) : un second genre de placeholder dans `graphIdFor` et dans le chargeur, alors que le besoin est un suffixe facultatif en fin d'identifiant. Réutiliser la cardinalité `many`, déjà dans la grammaire mais portée par aucune ontologie (le noyau n'y contrôle que la syntaxe de l'identifiant, 2.2) : le product owner a nommé `many_per_scope`, et `many` ne dit pas comment l'identifiant se rattache à la portée.
- **Conséquence.** `many` reste tel quel. Deux applications dont l'une aurait pour slug le slug de l'autre suivi d'un tiret (`toyapp` et `toyapp-audit`) peuvent prétendre au même identifiant `database/toyapp-audit` : le premier graphe créé le garde (l'identifiant est unique sur le hub, et un graphe existant impose sa portée aux soumissions suivantes). Le cas ne s'est pas présenté.
- **Références.** `server/src/ontology/loader.ts` (`scopePattern`, `GRAPH_SUFFIX_RE`), `server/src/ontology/validate.ts` (`graphIdFor`, `graphIdFits`, `graphIdShape`), `server/src/submission/service.ts` (`open`) ; `server/test/ontology/loader-rules.test.ts`, `server/test/ontology/endpoints-header.test.ts`, `server/test/submission/pipeline.test.ts` ; `docs/DESIGN.md` 3.1 et 5.3.

### `database@1.0.0` reprend son texte publié ; c'est 1.1.0 qui dit « un graphe par schéma » (attention)

- **Décision.** La description de `catalog/database/1.0.0.yaml`, modifiée par P2 (décision 6 du brief) pour dire qu'une application a un graphe par schéma et que l'identifiant est du texte libre sous `database/*`, revient au texte de v0.11 : le brouillon `docs/proposals/database.yaml` plus la ligne `proposal:`. La phrase sur les schémas est dans la description de 1.1.0 (`database/<application>` pour le premier ou le seul schéma, `database/<application>-<schema>` pour les autres, le propriétaire en minuscules).
- **Pourquoi.** Le texte de P2 décrivait une règle que 1.0.0 n'a pas : en 1.0.0, le noyau refuse tout autre identifiant que `database/<app>`. Le README des propositions pose aussi qu'un fichier publié est son brouillon plus la ligne `proposal:`, ce qui était vrai de 1.0.0 jusqu'à P2.
- **Alternatives rejetées.** Garder le texte de P2 (faux pour 1.0.0). Écrire pour 1.0.0 un troisième texte renvoyant à 1.1.0 (une version publiée modifiée de plus, alors que le producteur n'écrit plus 1.0.0).
- **Conséquence.** Le sha256 de `database@1.0.0` change encore : la synchronisation du catalogue réécrit sa release au prochain démarrage d'un hub qui a chargé le texte de P2 (le hub du zip de la répétition) ; un hub resté en v0.11 ne voit aucun changement. La décision 6 du brief s'applique à la description de 1.1.0 au lieu de celle de 1.0.0.
- **Références.** `catalog/database/1.0.0.yaml`, `catalog/database/1.1.0.yaml` ; `server/src/submission/governance.ts` (`syncCatalog`) ; `server/test/ontology/catalog.test.ts`.

### Le lecteur de DDL écrit 1.1.0 pour tous ses graphes ; un graphe 1.0.0 migre à son passage suivant, revu une fois (attention)

- **Décision.** `ONTOLOGY_REF` vaut `database@1.1.0` pour chaque graphe, le premier schéma compris. Un graphe déjà écrit en 1.0.0 (`database/pilot`, le `database/toyapp` du hub de la répétition) passe en 1.1.0 au passage suivant : la soumission remplace tout le graphe (`replace_scope: "graph"`, que le producteur envoie déjà), le noyau l'accepte puisque 1.1.0 est une version publiée plus récente, et ne l'approuve jamais automatiquement (`ontology_version_change`). Ce passage sort en code 3 (`pending_review`) jusqu'à l'approbation d'un steward. Le producteur refuse en outre, avant de lire les scripts, un `DATABASE_GRAPH` que le noyau refuserait pour l'application : seuls `database/<APP>` et `database/<APP>-<schema>` (minuscules, chiffres, tirets) passent.
- **Pourquoi.** Les types de 1.0.0 et de 1.1.0 sont identiques, seule la règle des identifiants change, et le remplacement complet est le mode normal de ce producteur. Une seule version écrite garde le producteur simple et les graphes d'une application dans la même version. Le refus anticipé évite de lire cinq schémas pour apprendre à l'ouverture que l'identifiant ne convient pas.
- **Alternatives rejetées.** Écrire 1.1.0 seulement pour un graphe à suffixe et 1.0.0 sinon (deux versions pour une même application, une règle de plus dans le producteur). Lire la version du graphe avant de soumettre, comme le paquet d'atelier (inutile : `database` se remplace, `workshop` non).
- **Conséquence.** Sur le hub pilote, le prochain passage sur `database/pilot` demande une fois la revue d'un steward. `producers/data-access` et `producers/elevation` choisissent les graphes `database` par le nom de l'ontologie (`list_graphs` avec `ontology: "database"`) : aucune version n'y était figée, aucun code n'a changé ; la fixture scindée de l'élévation mêle maintenant un graphe 1.0.0 et un graphe 1.1.0. Le principal `ddl-pilot` du compose de dev n'écrit que `database/pilot` : un second schéma du pilote demanderait d'élargir son `write.graphs` ; le principal `ddl` du zip écrit `database/*`.
- **Références.** `producers/database/src/delta.ts` (`ONTOLOGY_REF`), `producers/database/src/config.ts` ; `producers/database/test/graph.test.ts` (le second schéma du jouet validé par le noyau en 1.1.0, refusé en 1.0.0) ; `server/test/submission/pipeline.test.ts` (la migration revue) ; `producers/database/README.md` (« Version »).

### Ce qui reste (P3)

- Rien n'est mesuré sur un hub : la proposition 13, le chargement des deux schémas du jouet en `database/toyapp` et `database/toyapp-audit`, la résolution de `ORDER_AUDIT` par le profil Java dans le second graphe, et la migration revue d'un graphe 1.0.0. `docs/MVP-STATUS.md` section 13 (P3) donne la liste de ce que l'orchestrateur contrôle sur le hub du zip.

# Partie 17. Chantier d'adaptation au terrain : dialecte T-SQL, moteur de transactions, vues web, procédures Java, index existant, mémoire de Neo4j (2026-10-20)

Le product owner a décidé le 2026-10-20, après l'inventaire structurel de l'application de terrain (`docs/FIELD-ADAPT-BRIEF.md`), de changer six producteurs sans toucher au noyau. Chaque paquet ajoute ses décisions sous son titre ; elles sont écrites par les agents, qui ne pouvaient pas poser de question.

## 17.1 Paquet 1 : le dialecte T-SQL de `producers/database` (`DIALECT=tsql`)

Ce qui a été construit, sans hub : `DIALECT=tsql` lit des livraisons Transact-SQL (Sybase ASE, SQL Server) et les rejoue dans l'ordre des versions ; `DIALECT=oracle` (défaut) est inchangé. Un lexeur et un découpeur en lots à `go` (`src/lexer.ts`, `src/split.ts`), les analyseurs d'instructions (`src/tsql.ts`), le rejeu des tables dans la résolution (`src/resolve.ts`), la variable `SCHEMA_PATTERN`, la fixture `fixtures/toy-webapp/db-tsql/` et `producers/database/test/tsql.test.ts`. L'ontologie reste `database@1.1.0`.

### Un dialecte est une façon de lire ; la résolution reste commune (attention)

- **Décision.** Le dialecte T-SQL écrit les mêmes faits que le lecteur Oracle (objets, colonnes, contraintes, références, touches) dans le même magasin ; seuls le lexeur, le découpage en instructions et les analyseurs changent. La résolution ne se ramifie que sur trois points : la définition gagnante d'un objet (la dernière dans l'ordre des livraisons, au lieu de celle du dossier du type), les colonnes d'une table (rejouées, voir plus bas) et les noms du serveur (tables `sys…`, procédures `sp_` et `xp_`, qui ne sont ni liens ni lacunes).
- **Pourquoi.** Les nœuds, les liens et les lacunes sont ceux de `database@1.1.0` ; un second producteur dupliquerait la résolution, les touches et le delta pour rien.
- **Alternatives rejetées.** Un second package `producers/database-tsql` (deux résolutions à maintenir). Réécrire le lecteur Oracle autour d'une interface de dialecte (risque pour le chemin qui a servi au pilote).
- **Conséquence.** Le lecteur Oracle n'a reçu que des exports de fonctions et un champ de plus dans `StatementOutcome` ; ses tests n'ont pas changé.

### Les livraisons se rejouent dans l'ordre naturel des chemins, pas dans l'ordre lexical (attention)

- **Décision.** Les fichiers sont lus dans l'ordre des chemins relatifs à `SCHEMA_DIR`, segment par segment, les suites de chiffres comparées comme des nombres : `2025-2` passe avant `2025-10`. Sur des noms avec zéros (`2025-02`, `2025-10`), c'est l'ordre lexical que demandait le brief.
- **Pourquoi.** Le brief veut l'ordre des livraisons ; le terrain nomme ses versions `<année>-<n>` (156 versions sur 11 ans), et sans zéros l'ordre lexical met `2014-10` avant `2014-2`, donc un `alter table` avant le `create table` qu'il modifie.
- **Alternatives rejetées.** L'ordre lexical strict (faux si les noms n'ont pas de zéros, et l'inventaire ne le dit pas). Un ordre donné par une variable (une configuration de plus pour un cas qui se règle avec le tri).
- **Conséquence.** À vérifier sur la vraie arborescence : si une version `2014-10` devait passer avant `2014-2`, le rejeu serait faux sans que rien ne le signale. Le premier passage sur le terrain doit comparer le nombre de colonnes de quelques tables avec le dictionnaire du DBA.

### La dernière définition gagne, et le fichier du dernier changement définit la table (attention)

- **Décision.** Pour un objet défini plusieurs fois (une procédure livrée à nouveau, un `drop` puis un `create`), la définition la plus tardive gagne, les fichiers des autres le touchent avec l'opération `create`. Une table est rejouée : un `create table` remet ses colonnes à celles qu'il écrit, `alter table add` en ajoute, `drop` en retire, `modify` (Sybase) ou `alter column` (SQL Server) change le type et la nullité de la colonne. Le fichier qui définit la table, et le `defines` de la colonne, sont ceux du dernier changement qui la concerne (création, ajout, retrait, modification de colonne, contrainte ajoutée) ; le fichier de la création n'est plus qu'un `touches` d'opération `create`. Une contrainte ajoutée par `alter table` s'applique sans égard à l'ordre.
- **Pourquoi.** C'est ce que dit le brief (« later definitions win ; the `sql_file` of the last change is the `defines` source »). Rejouer retire une colonne que la dernière livraison a supprimée : une procédure qui la cite encore devient un `missing_source` visible, ce que le DBA doit voir.
- **Alternatives rejetées.** Garder les colonnes supprimées avec un indicateur (aucun attribut de `database@1.1.0` ne le porte, et changer l'ontologie est exclu). Appliquer `modify` et `drop` comme le lecteur Oracle, en touches seulement (la table resterait fausse, ce que le brief veut éviter).
- **Conséquence.** La description de `column` dans `database@1.1.0` dit que `MODIFY` et `DROP COLUMN` ne sont pas appliqués : c'est vrai du dialecte Oracle, pas du T-SQL, et le texte publié n'a pas été modifié. Les contraintes retirées par `alter table drop constraint` ne sont pas rejouées.

### `drop table`, `drop procedure` et `drop view` ne retirent rien : ce sont des touches (attention)

- **Décision.** Un `drop` d'objet entier est une touche d'opération `drop` du fichier sur l'objet. L'objet reste dans le graphe tel que sa dernière définition l'écrit, sauf s'il est recréé ensuite (le cas des livraisons idempotentes), auquel cas la nouvelle définition gagne.
- **Pourquoi.** Retirer un objet supprimé demanderait de comparer l'ordre du `drop` avec celui des autres changements et de décider de ce que deviennent ses références ; le brief ne le demande pas, et un objet supprimé puis cité reste visible par sa touche `drop`.
- **Alternatives rejetées.** Retirer l'objet quand le `drop` est le dernier événement (un cas de plus dans la résolution, sans besoin établi).
- **Conséquence.** Une table supprimée en milieu d'historique et jamais recréée figure dans le graphe. À regarder avec le DBA : les objets dont la dernière touche est `drop`.

### Un appel par variable est un `undefined_object` par appelant et par variable, de raison `unresolved_target` (attention)

- **Décision.** `execute @r = @proc …` (ou `exec @proc`) est un lien `references` d'usage `call` vers un nœud `undefined:dynamic_call:<clé de l'appelant>:@<VARIABLE>`, lacune de raison `unresolved_target` dont le détail commence par `dynamic_call:`. L'appel d'une procédure absente des fichiers lus (`execute @r = get_invoice_007 …`) est le même lien vers `undefined:GET_INVOICE_007`. `exec ('…')` et `exec (@sql)` (SQL construit à l'exécution) ne nomment rien. Un appel nommé `dbo.p` est un appel de `p`.
- **Pourquoi.** Le brief demande « une lacune `dynamic_call` », mais les raisons de lacune du noyau sont une liste fermée (`GAP_REASONS` : `unresolved_target`, `external_dependency`, `missing_source`, …) et la décision exclut une modification du noyau. Un nœud par appelant et par variable donne la liste des appels à résoudre à la main (`list_gaps`), au lieu d'un seul nœud qui mélangerait tous les appelants.
- **Alternatives rejetées.** Ajouter la raison `dynamic_call` au noyau (hors périmètre). Une lacune portée par le nœud de la procédure appelante (elle la ferait passer pour une procédure non définie). Un seul nœud `undefined:@PROC` pour toutes les variables de ce nom (perd l'appelant).
- **Conséquence.** Le détail commence par `dynamic_call:` pour qu'un filtre puisse les isoler. Si le noyau reçoit un jour cette raison, ces nœuds changent de raison à la relecture suivante.

### `SCHEMA_PATTERN` : une base parmi plusieurs sous la même racine de livraisons (attention)

- **Décision.** Une variable de plus, `SCHEMA_PATTERN`, expression régulière sur le chemin relatif à `SCHEMA_DIR` : seuls les fichiers qui la satisfont sont lus (aucune par défaut). Elle vaut aussi pour le dialecte Oracle.
- **Pourquoi.** Les livraisons sont rangées `<version>/<moteur>/<base>/release/*.sql` : la racine est commune à toutes les bases, et un passage mettrait toute la racine dans un seul graphe. Sans filtre, une base ne se lit pas seule. Le runbook donne par base un `SCHEMA_PATTERN` du genre `^[^/]+/sybase/<base>/release/` et un `DATABASE_GRAPH`.
- **Alternatives rejetées.** Un `SCHEMA_DIR` par base (les versions sont au-dessus des bases dans l'arborescence). Plusieurs racines (la clé de fichier est relative à la racine du dépôt, un nom de fichier ne peut pas perdre sa version).
- **Conséquence.** Un motif qui ne retient aucun fichier produit un graphe vide, sans erreur : le compte `files:` du passage à blanc le montre.

### Les `INSERT` sont comptés et sautés, ainsi que les `UPDATE`, `DELETE` et `SELECT` de tête de script (attention)

- **Décision.** Une instruction `insert` de tête de script ne produit ni touche ni référence ; elle est comptée à part (`inserts`, affiché par le passage à blanc et cité dans le périmètre du delta). Les `update`, `delete`, `select`, `set`, `use`, `print`, `declare`, `grant` de tête de script sont sautés sans compte à part. Les déclencheurs (`create trigger`) sont sautés aussi. Une instruction inconnue est une lacune `parse_failure` du fichier, comme pour Oracle.
- **Pourquoi.** Des milliers d'`insert` de paramétrage ne disent rien de la structure ; le lecteur Oracle en tirait des touches, qui noieraient les tables visées. Le brief demande de les compter et de les sauter.
- **Alternatives rejetées.** Des touches `insert` comme en Oracle (milliers de liens sans information). Lire les déclencheurs (le brief ne les cite pas).
- **Conséquence.** Une table remplie par des `insert` et définie par aucune livraison n'apparaît pas dans le graphe : elle ne sort que si une procédure la cite.

### Un nom d'index est unique par table en T-SQL : l'index le plus ancien d'un nom partagé prend le suffixe de sa table (attention)

- **Décision.** Quand deux tables ont un index du même nom, l'index le plus récent dans l'ordre des livraisons garde la clé `index:<NOM>`, l'autre devient `index:<NOM>_<TABLE>`.
- **Pourquoi.** La clé `index:<NOM>` est unique par graphe ; sans cette règle, un des deux index perdrait son nœud sans qu'on le voie.
- **Alternatives rejetées.** Qualifier toujours la clé par la table (le motif de clé n'admet pas le point, et tous les index changeraient de nom pour un cas rare).
- **Conséquence.** `drop index` retrouve l'index par son nom seul : sur un nom partagé, la touche peut viser l'autre.

### Les guillemets doubles sont des chaînes, `dbo` est le propriétaire par défaut (attention)

- **Décision.** En T-SQL, `"abc"` est une chaîne (Sybase, quand `QUOTED_IDENTIFIER` est coupé, ce qui est son défaut) ; les noms entre crochets `[nom]` sont des identificateurs, mis en majuscules comme les autres. `SCHEMA_OWNER` vaut `DBO` par défaut avec `DIALECT=tsql` ; `dbo.table` et `table` sont le même objet.
- **Pourquoi.** Les scripts Sybase écrivent des chaînes entre guillemets (`exec p "x"`) ; les scripts SQL Server générés écrivent leurs noms entre crochets.
- **Alternatives rejetées.** Lire les guillemets doubles comme des identificateurs (créerait des références à des noms qui sont des valeurs).
- **Conséquence.** Un script SQL Server avec `SET QUOTED_IDENTIFIER ON` et des noms entre guillemets doubles serait mal lu ; il n'y en a pas dans l'inventaire.

### Ce qui reste (paquet 1)

- Rien n'est mesuré sur un hub : le chargement de la fixture T-SQL dans son graphe (`DIALECT=tsql APP=toyapp SCHEMA_DIR=db-tsql DATABASE_GRAPH=database/toyapp-orders`), la chaîne de stubs résolue, les `undefined_object` de la liste « tables sans DDL » (`view:tables_without_ddl`).
- Non lus : les déclencheurs, les règles et valeurs par défaut Sybase, les contraintes retirées, les droits, les `insert` (volontairement).

Les paquets 2 à 6 suivent ; sessions sans hub ni podman, tout est testé en unitaire.

## 17.2 Paquet 2 : profil v2 du moteur de transactions (`producers/transaction-engine`)

Construit sans hub ni podman : `profile.ts`, `scan.ts`, `delta.ts` et `pipeline.ts` du producteur, le graphe en style enveloppe du jouet (`fixtures/toy-webapp/src/main/resources/engine/wrapper/refund-transactions.xml` et son profil `fixtures/toy-webapp/tx-profile-wrapper.json`), `test/wrapper.test.ts`, le README. L'ontologie `transaction_engine@1.0.0` ne change pas.

### Une enveloppe n'est pas un nœud, et sa clé nomme l'étape (attention)

- **Décision.** Le profil accepte `wrapper: {list, property, key_property, dependencies_property, flag_properties}`. Chaque bean de la liste `list` d'une transaction est une enveloppe : elle n'est pas un nœud (comptée dans la ligne `beans` du journal), et le bean de sa propriété `property` est une étape quelle que soit sa classe. La transaction reçoit un `has_step` par enveloppe, `order` étant la position de l'enveloppe dans la liste. Une étape déclarée dans l'enveloppe a pour clé `step:<transaction>/<clé de l'enveloppe>` (les caractères hors `A-Za-z0-9_.$#-` deviennent `_`, `~n` en cas de doublon, la classe en repli sans clé) ; une étape tenue par référence garde son identifiant de bean, puisqu'elle peut être partagée par plusieurs transactions.
- **Pourquoi.** Sur le terrain, 2 736 des 2 828 beans sont des beans internes anonymes : seule la clé de l'enveloppe, unique dans sa transaction, donne à l'étape une clé stable (la clé par classe et ordinal bougerait à la moindre insertion). Une étape partagée doit rester un seul nœud, comme dans la version 1.
- **Alternatives rejetées.** Faire de l'enveloppe un nœud `step` portant l'étape réelle en attribut (un nœud de plus par étape, et la classe de l'étape, qui compte pour `code_implements`, serait perdue). Clé globale par clé d'enveloppe seule (les clés ne sont uniques que dans une transaction). Réécrire la clé d'une étape partagée selon la première transaction qui la tient (clé qui dépend de l'ordre de lecture).
- **Conséquence.** Une étape partagée prend la clé d'enveloppe et les drapeaux de la première enveloppe qui la tient, dans l'ordre des fichiers (`wrapper_key`, drapeaux : voir ci-dessous) ; les autres enveloppes ne laissent que leur `has_step` et leurs dépendances.

### L'ordre vient des listes de dépendances, pas de l'ordre de la liste (attention)

- **Décision.** Quand `dependencies_property` est renseigné, les `next_step` d'une transaction à enveloppes viennent seulement de ces listes : chaque étape nommée (par clé d'enveloppe de la même transaction, sinon par identifiant de bean) précède celle de l'enveloppe, avec la transaction dans l'attribut `transactions`. Sans `dependencies_property`, deux enveloppes consécutives donnent un `next_step`, comme pour une liste d'étapes simple. Le champ `transition_lists` du profil fait la même chose pour des listes de clés portées par une enveloppe ou par une étape (y compris une étape simple d'une liste `steps`). Un nom qui ne désigne aucune étape n'invente rien : il est compté dans `ignored` (`transition_to_an_unknown_step`).
- **Pourquoi.** Le moteur du terrain ordonne par dépendances : deux étapes qui dépendent de la même troisième sont des sœurs, et l'ordre de la liste ne les enchaîne pas. Produire aussi des liens d'ordre de liste ferait de faux enchaînements.
- **Alternatives rejetées.** Toujours ajouter les liens d'ordre de liste (faux). Déclarer le nom introuvable comme lacune (`next_step` est `gap: never` dans l'ontologie, et la clé d'enveloppe n'est pas un bean). Une troisième sorte de lien pour les dépendances (changerait l'ontologie).
- **Conséquence.** Le lecteur ne détecte pas les cycles de dépendances ; il écrit ce que la configuration dit.

### Drapeaux et script en attributs libres (attention)

- **Décision.** Chaque propriété de `flag_properties` lue sur l'enveloppe devient un attribut de l'étape, en minuscules avec soulignés (`mustRun` donne `must_run`), `true` et `false` en booléens, un autre texte tel quel ; la clé de l'enveloppe est l'attribut `wrapper_key`. Une étape qui exécute un script porte `script: true` : le profil a un champ `script` (`classes`, `class_prefixes`, `class_suffixes`, `properties`), la marque vient de l'étape elle-même ou d'un de ses contrôles ou actions (classe ou propriété), avec pour défauts les préfixes `Groovy` et `Script`, le suffixe `Script` et les propriétés `script`, `scriptFile`, `scriptPath`. Les classes sans règle restent des beans « sans genre », comptés dans le journal. Le profil accepte aussi `class_prefixes` pour chaque genre (`Verifieur…` pour les contrôles).
- **Pourquoi.** Les attributs libres du noyau (scalaires, noms en minuscules avec soulignés) suffisent : pas de version d'ontologie à publier, donc pas de passage par le chemin des propositions avant le terrain.
- **Alternatives rejetées.** Déclarer `script` et les drapeaux dans `transaction_engine@1.1.0` (une proposition, une revue, pour des attributs que le noyau accepte déjà ; à reprendre si l'équipe veut les filtrer dans les vues). Marquer l'étape à partir du seul nom de classe (un script Groovy est souvent lancé par une propriété, pas par une classe). Défauts du profil vides pour `script` (le terrain n'aurait rien sans écrire un profil ; un défaut qui ne marque que des noms explicites ne change pas la lecture du jouet).
- **Conséquence.** Un nom de drapeau qui ne donnerait pas un attribut valide est préfixé `f_`. Les attributs ne sont pas déclarés dans l'ontologie : `get_ontology` ne les montre pas.

### Le jouet : un sous-répertoire exclu des tests de la version 1

- **Décision.** Le graphe en style enveloppe est dans `engine/wrapper/` et se lit avec `tx-profile-wrapper.json` ; les tests `scan.test.ts` et `cli.test.ts` (profil par défaut, comptes exacts) l'excluent par `EXCLUDE_DIRS`, et `wrapper.test.ts` lit tout le jouet avec le profil du jouet, vérifie le delta par le noyau et n'examine que les nœuds du fichier. Deux classes de contrôle (`VerifyOrderPaid`, `VerifyRefundWindow`) ne sont déclarées nulle part : deux lacunes `unresolved_target`, comme les 2 classes absentes du code du terrain. Aucune classe Java n'est ajoutée au jouet, pour ne pas toucher aux comptes des autres producteurs.
- **Pourquoi.** Lu avec le profil par défaut, le graphe donnerait des transactions sans étapes et déplacerait tous les comptes de la version 1, qui doivent rester la preuve que le profil par défaut n'a pas changé.
- **Alternatives rejetées.** Mettre à jour les comptes des tests existants (ils ne prouveraient plus l'absence de régression). Ajouter les classes Java manquantes au jouet (le technical graph du jouet et les tests de `web-ui` et de `data-access` les compteraient).
- **Conséquence.** Le graphe en style enveloppe n'est lu que par `wrapper.test.ts` ; sur le hub de répétition, il faut `TX_PROFILE=fixtures/toy-webapp/tx-profile-wrapper.json` pour le voir.

### 17.2.1 À vérifier en local

- Sur le hub du zip : lancer `transaction-engine` avec `TX_PROFILE` sur le jouet, vérifier les deux transactions `refundOrderTransaction` et `closeRefundTransaction`, les clés `step:refundOrderTransaction/CHECK_ORDER`, les `next_step` issus des dépendances et les attributs `audited`, `optional`, `script` sur les nœuds.
- Rien n'est mesuré sur le moteur du terrain : le profil à écrire sur place (listes, préfixes, noms des propriétés de l'enveloppe) reste à faire à partir de deux ou trois de ses fichiers, comme dit le README.

## 17.3 Paquet 3 : `producers/web-ui` (balise de rendu, suffixe de repli, racines externes, périmètre)

Construit sans hub ni podman : `RENDER_TAGS`, `TEMPLATE_FALLBACK_SUFFIX` et `EXTERNAL_TEMPLATE_ROOTS` (`config.ts`, `templates.ts`, `scan.ts`), la ligne JavaScript du périmètre (`delta.ts`), le jouet (`receipt.jsp`, `footer_default.vt`), `test/render-tags.test.ts`, la table des variables du README. L'ontologie `web_ui@1.0.0` ne change pas.

### Une balise de rendu produit un lien `includes` de mécanisme `render_tag`, pas un lien `renders` (attention)

- **Décision.** Une balise déclarée dans `RENDER_TAGS` (`prefixe:balise:attribut[:suffixe]`, par exemple `x:templateVelocity:source:.vt`) fait lier la page JSP au gabarit nommé par l'attribut, suffixe ajouté, par un lien `includes` de mécanisme `render_tag`. Les balises non déclarées gardent l'ancien comportement (une valeur d'attribut qui se termine par `.ftl`, `.vm` ou `.vt` est un `jsp_tag`). Le nom écrit dans le lien et dans la lacune est le nom complet (valeur et suffixe).
- **Pourquoi.** Dans `web_ui@1.0.0`, `renders` va d'un point d'entrée vers un gabarit ; un gabarit ne peut pas en être la source. Le lien d'une page vers le gabarit qu'elle fait afficher est ce que `includes` dit déjà pour les balises `jsp_tag`, et le mécanisme `render_tag` le distingue pour l'analyste.
- **Alternatives rejetées.** Un lien `renders` de gabarit à gabarit : il faudrait une ontologie `web_ui@1.1.0` et une migration pour une relation qui se lit déjà. Détecter toute balise qui a un attribut `source` : trop de faux positifs.
- **Conséquence.** Le vocabulaire du brief (« le lien renders ») se lit `includes` avec `mechanisms: ["render_tag"]`. Une balise écrite en `<%= ... %>` dans l'attribut n'est pas lue comme un nom (le nom n'est pas littéral).

### Le repli `_default` se tente après tous les chemins normaux, une seule fois (attention)

- **Décision.** Avec `TEMPLATE_FALLBACK_SUFFIX=_default`, un nom de gabarit FreeMarker ou Velocity (ou d'une balise de rendu) qui ne se résout par aucun chemin est retenté avec le suffixe inséré avant l'extension (`invoice/footer.vt` devient `invoice/footer_default.vt`), par les mêmes chemins (relatif, racines de gabarits, racine de l'application). Le repli n'est pas appliqué aux inclusions JSP ni aux transferts de requête. Le nombre de résolutions par repli est compté (`includes.fallback`) et affiché par `parse`. Par défaut (variable vide) rien ne change.
- **Pourquoi.** Le chargeur du terrain essaie le nom puis `<nom>_default` ; sans cela, des gabarits livrés seulement sous leur nom de repli resteraient des lacunes.
- **Alternatives rejetées.** Préférer le gabarit de repli quand les deux existent (le chargeur prend d'abord le nom exact). Un second suffixe ou une liste (un seul est constaté).
- **Conséquence.** Le lien ne dit pas qu'il est passé par le repli ; le fichier cible, dont le nom se termine par le suffixe, le montre. Le nom de repli n'est tenté qu'un niveau (pas de `_default_default`).

### Un nom introuvable est une dépendance externe quand des racines externes sont déclarées (attention)

- **Décision.** `EXTERNAL_TEMPLATE_ROOTS` liste des noms de racines hors dépôt (variables de livraison du terrain). Quand elle n'est pas vide, tout nom de gabarit (FreeMarker, Velocity, balise de rendu) qu'aucune racine du dépôt ne résout devient une lacune `external_dependency` au lieu d'`unresolved_target`, avec les racines citées dans l'indice. Les inclusions JSP, composants Vue et URL ne sont pas concernés. Les racines elles-mêmes ne sont jamais lues.
- **Pourquoi.** Le chargeur du terrain consulte d'abord deux racines hors dépôt : un nom absent du dépôt est très probablement chez elles, ce n'est pas une erreur de l'application. On ne peut pas le vérifier sans la livraison.
- **Alternatives rejetées.** N'accepter que les noms qui commencent par le nom d'une racine externe (les noms du terrain sont relatifs à la racine, ils ne la portent pas). Classer ainsi tout nom introuvable sans configuration (masquerait les vraies erreurs sur les autres applications).
- **Conséquence.** Un vrai nom cassé est lui aussi classé externe tant que les racines sont déclarées : la file de lacunes le montre avec le même indice, à vérifier avec la livraison. Le jouet `invoice/tax.vt` suit la règle.

### Le périmètre dit que le JavaScript est exclu et compte les appels Ajax vus dans les gabarits

- **Décision.** La première ligne de `excludes` de l'en-tête garde « JavaScript files (.js) » et ajoute le nombre d'appels Ajax lus dans les gabarits (résolus ou non).
- **Pourquoi.** Au terrain, 819 URL Ajax sur 1 190 sont construites par concaténation ; le lecteur doit dire combien d'appels il voit, pour que l'on mesure ce que les fichiers `.js` cachent.
- **Alternatives rejetées.** Un nouveau champ de périmètre (le format de l'en-tête ne change pas).
- **Conséquence.** Le texte de l'en-tête change à chaque nombre d'appels, sans effet sur les clés ni les liens.

## 17.4 Paquet 4 : `producers/data-access`, profil Java (classes de procédure, cfg Hibernate, graphe JPA)

Ce qui a été construit : `PROCEDURE_BASE_CLASSES`, `HIBERNATE_CONFIGS` et `JPA_GRAPH` dans le profil Java ; le jouet gagne `ProcedureBase`, `RecalcProcedure`, `CloseOrderProcedure`, `OrderAudit` (classe et mapping) et deux fichiers `hibernate*.cfg.xml` ; `test/field-profile.test.ts` ; section du README. `pnpm lint` et les tests unitaires de la zone verts.

### Un appel de procédure par une sous-classe est un lien `embedded_sql` d'opération `call`, sans nouveau type (attention)

- **Décision.** Une classe qui étend une des `PROCEDURE_BASE_CLASSES` (par défaut `org.springframework.jdbc.object.StoredProcedure`) produit un lien `embedded_sql` d'opération `call`, d'hôte `jdbc`, de la classe technique vers la procédure du graphe `database`, ou vers un `unresolved_object` de genre attendu routine. Le nom vient du premier littéral ou de la première constante `String` du fichier parmi les arguments de `super(...)`, puis de `setSql(...)`, qui l'emporte si les deux existent. Une classe est reconnue par le nom simple de sa base dans `extends`. Aucun type de lien ni valeur d'énumération n'est ajouté : `data_access@1.3.0` reste tel qu'il est publié.
- **Pourquoi.** Le lien d'un appel `{call PKG.PROC(?)}` existe déjà dans l'ontologie (`embedded_sql`, opération `call`) et dit la même chose : le code de cette unité appelle cette procédure. Un type `procedure_call` demanderait une ontologie 1.4.0, une proposition au noyau et la migration revue de tous les graphes `data_access`, pour une information déjà portée par l'opération. La source est la classe, pas le constructeur : CodeGraph ne fait pas de nœud pour un constructeur, et la classe est l'unité qu'un analyste cherche (« qui appelle cette procédure »).
- **Alternatives rejetées.** Un type `procedure_call` (coût ci-dessus). Une valeur d'hôte `spring_procedure` (même coût, et l'hôte reste JDBC). Lier depuis les sites qui instancient la sous-classe (plusieurs centaines de classes, résolution de types que le scanner ne fait pas). Remonter la chaîne d'héritage de toutes les classes pour trouver celles qui descendent de `StoredProcedure` par un intermédiaire inconnu : le scanner ne lit pas les types, l'opérateur liste ses classes d'aide dans `PROCEDURE_BASE_CLASSES`.
- **Conséquence.** Une classe d'aide qui reçoit le nom en paramètre (le cas des deux classes d'aide du terrain) ne produit rien et est comptée (`procedure_class_without_literal_name`) ; ses sous-classes sont liées à condition que l'aide figure dans `PROCEDURE_BASE_CLASSES`. Une constante d'une autre classe, ou un nom construit à l'exécution, n'est pas lu. Une constante définie deux fois avec deux valeurs dans un fichier donne « pas de nom » plutôt qu'un choix au hasard. Le titre et l'en-tête de la soumission comptent les classes de procédure ; le périmètre de l'en-tête (`covers`) cite les sous-classes des classes de base.
- **Références.** `producers/data-access/src/procedure.ts`, `src/scan.ts` (`procedureClasses`, `procedureLink`) ; `test/field-profile.test.ts` ; README du producteur, « Procedure classes ».

### Le graphe `database` d'un mapping Hibernate est celui du fichier cfg qui le liste (attention)

- **Décision.** `HIBERNATE_CONFIGS=<chemin du cfg>=<graphe>,...` (chemin relatif à `CODEBASE`). Le scanner lit chaque cfg, repère les `<mapping resource="...">`, associe chaque ressource au fichier `.hbm.xml` du dépôt dont le chemin se termine par elle, et résout les tables, colonnes et séquences de ce mapping dans le seul graphe indiqué. Un mapping qu'aucun cfg ne liste va au premier graphe `database` cherché, avec un avertissement (affiché par `scan`, gardé dans `stats.warnings`) ; un mapping que deux cfg donnent à deux graphes reste dans le premier, avec un avertissement ; un cfg qui liste une ressource absente du dépôt est signalé. Un graphe qui n'est pas parmi les graphes cherchés, ou un cfg introuvable, arrête le scan avant toute lecture. Sans la variable, rien ne change (tous les graphes sont cherchés). `JPA_GRAPH` fait la même restriction pour les entités JPA, avec le même contrôle.
- **Pourquoi.** Sur le terrain, quatre cfg répartissent les mappings d'un même répertoire entre deux bases : c'est le seul endroit où cette appartenance est écrite. Chercher dans tous les graphes donnerait un lien vers une table homonyme de la mauvaise base, ou une ambiguïté déclarée alors que le cfg tranche.
- **Alternatives rejetées.** Deviner le graphe par le nom de la table (précisément le cas ambigu). Lire aussi les éléments `<mapping class="...">` des cfg pour répartir les entités annotées : le brief envoie les entités JPA vers `JPA_GRAPH`, et le terrain n'a que 191 entités sur une seule base ; l'ajout est petit, mais non demandé. Faire échouer le scan sur un mapping orphelin : l'inventaire dit qu'un mapping peut n'être listé nulle part, le scan continue donc avec un avertissement, comme le brief le demande.
- **Conséquence.** Le comportement du scan multi-graphes (`DATABASE_GRAPH` en liste, découverte par la portée) est inchangé quand les variables sont absentes. Les mappings répartis sont tous résolus dans un graphe qui doit exister : l'orchestrateur lance `scan` après le chargement des deux graphes de base.
- **Références.** `producers/data-access/src/hbm.ts` (`readHibernateCfg`), `src/scan.ts` (`assignMappings`, `hbmResolver`), `src/resolve.ts` (`inGraph`), `src/hub.ts` (`restrict`) ; `test/field-profile.test.ts`.

### Le jouet : une troisième table dans le second schéma, deux cfg pour trois mappings

- **Décision.** Pour que l'affectation des graphes se voie dans les tests, le jouet gagne `OrderAudit.hbm.xml` (table `ORDER_AUDIT`, séquence `SEQ_AUDIT`, toutes deux du second schéma) et sa classe `OrderAudit`. `hibernate.cfg.xml` liste `Order` et `Customer` (graphe `database/toyapp`) ; `hibernate-audit.cfg.xml` liste `OrderAudit` (graphe `database/toyapp-audit`). Les deux autres classes de procédure sont `RecalcProcedure` (classe d'aide `ProcedureBase`, littéral dans `super`) et `CloseOrderProcedure` (`StoredProcedure`, constante dans `setSql`, procédure absente du DDL).
- **Pourquoi.** Avec seulement `Order` et `Customer`, tous deux du premier schéma, le test ne pourrait pas distinguer « résolu dans le bon graphe » de « résolu dans le premier trouvé ». Le brief prévoit deux fichiers cfg : ils listent bien « les mappings » du jouet, trois au lieu de deux.
- **Alternatives rejetées.** Donner `Customer` au second graphe (les liens deviendraient des trous, sans cas résolu dans ce graphe). Ajouter une procédure au DDL du jouet (les tests de `producers/database` comptent les objets du schéma ; `PKG_ORDER.RECALC` suffit pour le cas résolu et `CLOSE_ORDER` pour le trou).
- **Conséquence.** Les décomptes du profil Java sur le jouet passent à 3 mappings, 14 liens `row_mapping`, 12 liens `embedded_sql` et 36 éléments de delta (premier schéma seul). Aucun test des autres producteurs ne dépend de ces fichiers.

### Ce qui reste (paquet 4)

- Rien n'est mesuré sur un hub : l'orchestrateur lance `PROFILE=java` sur le jouet avec les deux graphes chargés, `HIBERNATE_CONFIGS` des deux cfg et `PROCEDURE_BASE_CLASSES=org.springframework.jdbc.object.StoredProcedure,com.toyapp.dao.ProcedureBase`, et contrôle que `OrderAudit` pointe vers `database/toyapp-audit` et `RecalcProcedure` vers `procedure:PKG_ORDER.RECALC`. Les valeurs du terrain (chemins des quatre cfg, noms des deux classes d'aide) viennent de l'inventaire, dans `local/`.
- Les deux classes d'aide du terrain étendent probablement `StoredProcedure` avec le nom en paramètre du constructeur ; si une de leurs sous-classes passe le nom par une méthode (`getProcedureName()`), ce cas n'est pas lu.


Décision du product owner du 2026-10-20, après l'inventaire structurel de l'application du terrain (`docs/FIELD-ADAPT-BRIEF.md`).

## 17.5 Paquet 5 : adopter l'index CodeGraph existant (`ADOPT_INDEX`, `kanopai index --adopt`)

### L'index de la base de code est copié dans un répertoire intermédiaire, validé, puis déplacé (attention)

- **Décision.** `ADOPT_INDEX=1` copie le `.codegraph/` de la base de code (sans les fichiers de verrou) dans `WORKDIR/<APP>.adopt`, le valide, puis le déplace vers `WORKDIR/<APP>/.codegraph`. Un index refusé est supprimé et l'index du dossier de travail n'est jamais touché ; la commande indexe alors comme avant, en journalisant la raison.
- **Pourquoi.** L'index du terrain pèse 1,26 Go et le disque système n'a que 1,9 Go de libre : une seule copie sur place, puis un renommage (même volume), évite d'en faire deux. Valider avant de remplacer garde un index de travail valide si l'index adopté est mauvais.
- **Alternatives rejetées.** Copier directement dans le dossier de travail puis valider (un refus aurait détruit l'index de travail, et rsync/`copyTree` épargnent `.codegraph`). Valider l'index à sa place d'origine (la base de code est montée en lecture seule, le fichier temporaire de validation doit rester dans `WORKDIR`).
- **Conséquence.** Pendant la copie, `WORKDIR` doit avoir la place d'un index de plus que celui qu'il contient déjà.

### Ce que « la liste des fichiers correspond à la copie » veut dire (attention)

- **Décision.** L'index est adopté si CodeGraph 1.6.2, schéma 11, extraction 27, état complet (les contrôles existants de `openIndex`), et si chaque fichier de sa table `files` existe dans la copie avec la même taille et un sha256 égal à son `content_hash`. Avec le pont Pro\*C actif, chaque `.pc` du manifeste doit avoir son fichier fantôme dans l'index (un index construit sans le pont n'a pas les fonctions des `.pc`). Les fichiers de la copie qui ont l'extension d'un langage indexé et qui manquent à l'index ne font qu'un avertissement (nombre et cinq exemples).
- **Pourquoi.** Le hash est exact et son coût est faible (lecture de 33 000 fichiers, quelques secondes). L'inverse (fichier de la copie absent de l'index) ne peut pas être décidé sans refaire les règles d'exclusion de CodeGraph : les fichiers ignorés ou générés feraient refuser un index correct, et le terrain génère des classes au build.
- **Alternatives rejetées.** Comparer taille et date de modification (la date n'est pas fiable entre disques et systèmes de fichiers). Refuser tout fichier manquant à l'index (faux refus sur les fichiers ignorés).
- **Conséquence.** Un fichier ajouté à la base de code après l'index n'est signalé que par l'avertissement. Pour forcer une réindexation, lancer `kanopai index` sans `--adopt`.

### Un index adopté est consigné comme une exécution (`adopted`)

- **Décision.** `RunInfo.command` accepte `adopted` ; `WORKDIR/<APP>.index.json` est écrit et la marque `copy-pending` retirée, comme après un index.
- **Pourquoi.** La note de preuve de la soumission dit « built by codegraph <commande> » ; l'index adopté doit s'y lire comme tel, et un index adopté valide doit compter comme complet pour le saut « copie inchangée » des relances.
- **Alternatives rejetées.** Ne rien écrire (la soumission n'aurait aucune trace de l'origine de l'index).
- **Conséquence.** Aucun changement d'ontologie ni de format de soumission.

## 17.6 Paquet 6 : le zip dimensionne Neo4j et le serveur selon la machine (attention)

- **Décision.** Au premier `kanopai start` (et au premier démarrage d'un `kanopai.env` plus ancien, qui n'a pas les valeurs), le lanceur lit la RAM (`os.totalmem()`). À partir de 16 Gio : tas Neo4j 2 Go (initial = maximum), cache de pages 1 Go, `--max-old-space-size=1536` pour le serveur. En dessous : les valeurs actuelles (tas 512 Mo à 1 Go, cache 512 Mo, serveur 768 Mo). Les cinq valeurs (palier, `NEO4J_HEAP_INITIAL`, `NEO4J_HEAP_MAX`, `NEO4J_PAGECACHE`, `KANOPAI_SERVER_NODE_OPTIONS`) sont écrites dans `config/kanopai.env` ; à chaque démarrage `neo4j.conf` est réécrit avec ces valeurs à la place de celles du gabarit. Le lanceur affiche le choix, `kanopai status` le répète, et `README-FIRST.md` dit de dézipper sur le disque qui a de la place.
- **Pourquoi.** Le graphe du terrain fait 2,2 fois celui du pilote sur une machine à 4 cœurs et 32 Go ; les réglages du gabarit viennent du compose, prévu pour la VM de 3,7 Go. Les stocker dans `kanopai.env` plutôt que les recalculer rend la taille stable d'un démarrage à l'autre et modifiable à la main, comme les ports.
- **Alternatives rejetées.** Recalculer à chaque démarrage (la taille changerait si la machine est chargée ou si la RAM change, et un réglage manuel serait écrasé). Un gabarit `neo4j.conf` par palier (deux fichiers à maintenir). Un palier intermédiaire entre 8 et 16 Go (pas de mesure pour le justifier).
- **Conséquence.** Un hub déjà démarré garde les tailles du gabarit tant que `kanopai.env` n'a pas les valeurs : au premier démarrage avec ce lanceur, une machine de 16 Go ou plus passe au palier large, ce qui change le tas de Neo4j. Le palier est mesuré sur la RAM totale, pas sur la mémoire libre. Le lanceur ne vérifie pas l'espace disque libre. Rien n'est mesuré sur une vraie machine de 16 Go : les tests unitaires couvrent les deux paliers, `docs/MVP-STATUS.md` section 14 doit lister le contrôle de `kanopai status` sur le zip.
- **Références.** `scripts/package/template/bin/kanopai.ts` (`memorySizes`, `storedMemory`, `sizeMemory`, `renderNeo4jConf`), `scripts/package/template/config/neo4j.conf`, `scripts/package/template/docs/README-FIRST.md` ; `scripts/package/test/launcher.test.ts`.

# Partie 18. Chantier Fast Design View : process cible, points d'ancrage, EPICs, couverture (2026-10-20)

Le product owner a décidé le 2026-10-20 de répéter la Fast Design View sur l'application d'essai avant le terrain (`docs/FDV-BRIEF.md`). Les deux décisions ci-dessous sont les siennes, prises en conversation ; les agents ajoutent les leurs sous le titre de leur paquet.

## 18.0 Décisions du product owner

### Un monorepo se déclare avec une ancre plateforme et une ancre par application (attention)

- **Décision.** Un dépôt qui porte plusieurs applications se déclare avec une ancre application « plateforme » (reliée à l'ancre dépôt) qui porte le seul graphe technique du dépôt entier, et une ancre par application qui porte ses graphes propres : écrans, moteur de transactions, accès aux données, bases (une par schéma), process, initiatives. Les producteurs d'application pointent sur le graphe technique de la plateforme avec `TECHNICAL_GRAPH=technical/<plateforme>`. Les modules partagés existent une seule fois dans le graphe technique et apparaissent dans le périmètre de chaque application qui les utilise. La vue « ressources d'un périmètre » se lance sur l'ancre plateforme avec les préfixes de chemins de l'application.
- **Pourquoi.** L'index CodeGraph couvre le dépôt en une fois ; le découper par application transformerait les appels entre applications en trous. Les lectures par application (file de décisions, process, initiatives) restent possibles. Rien ne change dans le noyau : les quatre producteurs acceptent déjà `TECHNICAL_GRAPH`, et le noyau ne vérifie pas les périmètres sur un lien entre graphes.
- **Alternatives rejetées.** Tout sous une seule ancre application (plus rien ne se lit par application). Un périmètre de graphe à plusieurs applications (un chantier noyau de plusieurs jours : cardinalité du périmètre, droits, vues).
- **Conséquence.** Le jour 0 du mode opératoire de terrain déclare l'ancre plateforme, l'ancre dépôt et une ancre par application avant tout chargement ; le skill d'onboarding reçoit une section « plusieurs applications dans un dépôt » (paquet 4 du chantier).

### Le hub dit ce qu'il n'a pas lu et quel lecteur l'ajouterait : une vue et une table, pas une nature de plus dans la file (attention)

- **Décision.** Une vue `unread_material` par application compte, par graphe, ce qui est resté en trou (fichiers non lus par extension et par raison dans le graphe technique, trous par raison dans les autres graphes, périmètre déclaré de chaque graphe) ; le skill d'onboarding porte une table « ce que la vue montre → le producteur ou le profil qui le lirait ». La file de décisions ne gagne pas de nature.
- **Pourquoi.** La crainte du product owner est qu'un premier chargement produise un nombre ingérable de trous. Les trous ne sont jamais des questions une par une : la file les regroupe en lots de matière à fournir et de travail d'agent ; ce qui manquait est le résumé par raison et la proposition du lecteur à ajouter. Une vue et une table coûtent un agent Sonnet ; une nature de file touche `pending.ts` et l'écran.
- **Alternatives rejetées.** Une nature « analyse à ajouter » dans la file (plus visible, un demi-agent de plus, à reprendre si les comptes réels le justifient). Le skill seul sans vue (rien d'automatique). Attendre le premier chargement réel.
- **Conséquence.** À la fin du premier chargement, le consultant lance la vue et propose au client les lecteurs à ajouter, avec les volumes ; la liste des demandes au client sort de la file (matières à fournir) et de cette vue (lecteurs à ajouter).

## 18.1 Paquet 1 : `initiative@1.1.0` et les deux vues de l'ancrage et des EPICs (attention)

### Les types de la Fast Design View sont une version mineure de l'ontologie initiative, avec deux contraintes et deux types dans le groupe `part`

- **Décision.** `catalog/initiative/1.1.0.yaml` (copie du brouillon `docs/proposals/initiative-1.1.0.yaml`, proposition 14, sans ligne `proposal:` tant que l'orchestrateur ne l'a pas publiée sur un hub) reprend 1.0.0 à l'identique et ajoute les types `anchoring_point`, `epic`, `user_story` et les liens `anchors_on`, `equivalent_to`, `concerns_step`, `groups`, `breaks_down`, `delivers`, comme la décision 1 du brief les liste. Trois choix de détail sont les miens : (1) `anchoring_point` et `epic` rejoignent le groupe `part`, donc le lien `contains` de l'initiative et la contrainte « chaque partie est tenue par l'initiative » les couvrent ; `user_story` n'y est pas, il est tenu par son EPIC (`breaks_down`) ; (2) deux contraintes sont ajoutées : un point d'ancrage nomme l'étape cible ou l'élément du legacy (un lien `concerns` sortant), une user story est reliée à un EPIC ; (3) `anchors_on` accepte aussi `unresolved_reference` en cible, comme `impact_on` : un élément que l'architecte nomme et que le hub ne tient pas est un trou déclaré, avec le nom gardé. Les attributs obligatoires sont `title`, `kind`, `coverage` et `scenario` pour un point d'ancrage (les enums ont `unknown`, donc « pas encore qualifié » s'écrit), `title` pour un EPIC, `title`, `kind` et `change_kind` pour une user story ; `complexity` reste facultative (absente tant qu'elle n'est pas estimée). Aucune famille de preuve n'est résolue par ces types : la preuve `document` cible le nœud `brief` (déjà résolvable), la preuve `inference` n'a rien à résoudre, et tout reste `hypothesis` jusqu'à la preuve `human` de l'atelier.
- **Pourquoi.** C'est le plus petit changement qui porte la « vérification des dépendances » et la liste des EPICs de la FDV sans toucher au noyau, et `workshop@1.1.0` accepte déjà `initiative/*` en cible. Garder les points d'ancrage et les EPICs sous l'initiative reprend ce que font les impacts, que les agents et les vues savent déjà lire. Ne pas déclarer `resolves_evidence: [inference]` évite de rendre la famille `inference` résolvable pour tout le hub, ce qui ne sert à rien : l'inférence est vérifiée par le principal (DESIGN 4.2).
- **Alternatives rejetées.** Une ontologie séparée pour la FDV (un graphe de plus par projet, des liens entre deux graphes pour des éléments d'une même initiative). Laisser `anchoring_point` et `epic` hors du groupe `part` (rien n'empêcherait un nœud orphelin dans le graphe). Rendre `complexity` obligatoire (l'architecte ne l'estime pas toujours à la première passe, et `unknown` existe pour le dire quand on le sait).
- **Conséquence.** Un nouveau graphe d'initiative démarre en 1.1.0 ; un graphe écrit en 1.0.0 reste en 1.0.0 jusqu'à un remplacement relu par un steward (`ontology_version_change`), comme pour `database@1.1.0`. Le catalogue passe de 21 à 22 ontologies publiées (les tests de synchronisation du catalogue comptent 22). `initiative@1.0.0` n'est plus la version la plus récente : le skill `kanopai-brief-assessment` écrit encore en 1.0.0 et doit pointer sur 1.1.0 pour les nouveaux graphes.

### Deux vues graine, `view:initiative_anchoring` et `view:initiative_epics`

- **Décision.** `compose/config/seed-views.ndjson` reçoit deux lignes insérées juste après `view:initiative_impacts`. Les deux sont de portée `graph`, de présentation `table`, bornées à 1 000 lignes, et partent d'un seek de `Node(graph_id, type, retired)`. `view:initiative_anchoring` renvoie une ligne par point d'ancrage : titre, nature, étapes cibles, éléments du legacy (cinq au plus) et nombre de liens en trou, équivalents (cinq au plus, absents si la couverture est `none`, d'où l'`OPTIONAL MATCH`) et nombre de liens en trou, couverture, scénario, application, statut et confiance ; elle est triée par étape cible puis clé. `view:initiative_epics` renvoie une ligne par user story et une ligne seule pour un EPIC sans story : ordre, EPIC, critères d'acceptation, statut, étapes regroupées (dix au plus), puis la story avec sa nature, sa nature de changement, sa complexité et son statut ; triée par ordre de l'EPIC (absent en dernier), puis clé.
- **Pourquoi.** Le support d'atelier de l'architecte et l'export des EPICs lisent ces deux vues. Une ligne par story donne un tableau que l'export reprend tel quel ; un tableau d'EPICs avec des listes de stories dans une cellule serait illisible dès que les stories portent des attributs.
- **Alternatives rejetées.** Une ligne par EPIC avec les stories en liste de chaînes (perd nature, changement et complexité en colonnes). Un seul tableau qui joint points d'ancrage et EPICs (deux grains différents).
- **Conséquence.** Les plans `EXPLAIN` des tests sont écrits à la main sur le modèle de `view:initiative_impacts` (comme ceux des vues du terrain) : l'orchestrateur les confirme par `EXPLAIN` sur le hub de répétition. Le titre de l'en-tête du fichier de vues ne cite pas les deux nouvelles vues : un autre paquet ajoute une vue en fin de fichier, et l'en-tête est la ligne qui se fusionnerait mal. Le test de comptage des vues passe de huit à dix (onze avec la vue de couverture du paquet de la décision 8 : le chiffre est à reprendre à la fusion). Les lignes correspondantes sont ajoutées à `docs/READ-LAYER.md`.

## 18.2 Paquet 2 : le skill `kanopai-fast-design` (attention)

- **Décision.** Le skill `skills/kanopai-fast-design/SKILL.md` écrit la méthode de la Fast Design View contre l'ontologie `initiative@1.1.0` de la décision 1 du brief, sans autre type ni attribut : processus cible (section 4 de `kanopai-process`), recherche dans le legacy pour chaque étape cible nouvelle ou modifiée (`view:initiative_impact_perimeter`, moteur de transactions, accès aux données, graphe technique des autres applications), points d'ancrage avec preuve `inference` (cible et citation) et rationale, epics et user stories, séance de l'architecte, clôture, support FDV assemblé depuis `view:initiative_anchoring`, `view:initiative_epics` et `view:process_target_coverage`, porte `design`. Règle de scénario : couverture totale → `existing_service` ; partielle → `extend_service` ; aucune côté cible avec une procédure legacy → `port_to_front` (logique petite, sans écriture de référence ni transaction propre) ou `new_service` (écrit une donnée de référence, plusieurs tables, plusieurs appelants), `new_procedure` si elle doit rester près de ses données ; inconnue → `unknown`, jamais complétée. Le skill reste générique et dit ce que le skill de projet du terrain doit ajouter (systèmes du client, côté cible, échelle de complexité, format d'EPIC).
- **Pourquoi.** Le brief demande une méthode générique ; le choix entre `port_to_front` et `new_service` n'était pas fixé, il fallait un critère que l'architecte puisse contester. Le critère retenu est observable dans le code (écritures, transactions, appelants) et renvoie à `unknown` quand le legacy est long ou mal compris.
- **Alternatives rejetées.** Laisser le scénario toujours à `unknown` (le support n'aurait aucune proposition à discuter). Un barème de complexité fixé dans le skill (c'est une échelle du client, à mettre dans le skill de projet). Fixer les clés des nœuds dans le skill (le hub fait foi via `get_ontology`).
- **Conséquence.** Les noms de clés (`anchoring_point:<slug>`, `epic:<slug>`, `user_story:<epic>/<slug>`) sont ceux supposés du paquet 1 : à vérifier contre `catalog/initiative/1.1.0.yaml` à l'intégration. Le dossier `skills/` est copié entier dans le zip (`layout.ts`) : aucune liste à modifier.

## 18.3 Paquet 3 : points d'ancrage et epics dans la file de décisions (attention)

- **Décision.** `list_pending_decisions` liste un `anchoring_point` en hypothesis comme une question à poser à l'audience technique (l'architecte qualifie le point : élément legacy, équivalent, couverture, scénario) et un `epic` en hypothesis comme une question à poser à l'audience métier. Les messages existent en français et en anglais, dans le style de ceux des impacts. Le comportement est celui des impacts : un item par élément jusqu'au plafond par source, un lot au-delà, une question d'atelier qui porte déjà sur l'élément remplace l'item, et sous une ancre application les éléments dont `anchor_ref` est cette application sont lus hors partition. Contrairement aux impacts, seul le statut hypothesis est listé (pas to_confirm), comme l'énonce la décision 4 du brief. Le code des impacts devient une source de questions paramétrée par type (type, audience, statuts, clés de messages) : les trois types passent par la même fonction. Côté interview, la dérivation du genre de question (`deriveKind` du paquet `workshop-session`) donnait déjà « validation » à ces deux types ; le paquet ajoute leur texte français généré (« Le point d'ancrage « x » est-il juste… », « L'epic « x » est-il juste… ») au lieu du texte générique « L'élément (type) est-il juste ainsi ? ».
- **Pourquoi.** « Préparer un entretien » doit proposer ces éléments comme il propose les impacts, sans nature de file de plus ni mécanisme au noyau ; une fonction paramétrée évite de copier trois fois soixante lignes de gestion de plafond et de lot.
- **Alternatives rejetées.** Lister aussi les éléments en to_confirm (le brief ne le demande pas ; ils restent dans le lot « autres éléments de l'initiative »). Une audience métier pour les deux types (l'architecte est celui qui connaît le legacy et la cible). Copier le code des impacts pour chaque type.
- **Conséquence.** Le lot d'agent « autres éléments de l'initiative » ne compte plus les points d'ancrage ni les epics en hypothesis, listés à part. Les noms de types et d'attributs sont ceux de la décision 1 du brief ; l'ontologie `initiative@1.1.0` vient d'un autre paquet : les tests de ce paquet simulent les éléments sur le faux magasin, comme ceux des impacts.

## 18.4 Paquet 4 : la vue unread_material et les deux sections du skill d'onboarding

### La vue lit les noeuds en trou, pas les fichiers absents du graphe technique (attention)

- **Décision.** `view:unread_material` (dernière ligne de `compose/config/seed-views.ndjson`, portée `anchor`, paramètre `application:anchor`, présentation `table`) part des graphes de l'application (technique, web_ui, transaction_engine, data_access, database), cherche les noeuds de statut `gap` par l'index `Node(graph_id, status, retired)`, et rend une ligne par (graphe, type de noeud, raison du trou, extension) avec le nombre de noeuds en trou, le nombre de liens en trou qui les touchent, jusqu'à cinq libellés d'exemple, et `coverage`, `perimeter_covers`, `perimeter_excludes` du graphe. L'extension se lit dans le chemin des noeuds `file` (graphe technique) et `unindexed_file` (data_access), elle est nulle pour les autres. Tri par nombre décroissant, 500 lignes au plus. Le skill d'onboarding reçoit deux sections : « What the hub did not read, and which producer would » (table de la vue vers le producteur, le profil ou la variable) et « Several applications in one repository » (décision 18.0 sur le monorepo).
- **Pourquoi.** C'est le contrat des décisions 8 et 9 du brief, sans changement du noyau. Deux faits mesurés dans le code ont décidé de la forme : dans le graphe technique, `unsupported_format` ne veut pas dire « extension non lue » mais « fichier trop gros pour CodeGraph » (`size_exceeded`), et `parse_failure` une erreur d'analyse ; une extension que CodeGraph n'indexe pas n'a aucun noeud, donc aucune ligne. Elle ne se voit que par les noeuds `unindexed_file` du scanner data_access et par `perimeter_excludes`. La table du skill le dit tel quel plutôt que de promettre ce que la vue ne montre pas.
- **Alternatives rejetées.** Une vue qui compare les fichiers du dépôt à ceux du graphe (il faudrait lire le dépôt, la vue ne lit que le hub). Compter les liens en trou par une expansion depuis toutes les arêtes du graphe (aucun index ne les démarre ; on part des noeuds en trou, donc un lien en trou entre deux noeuds résolus n'est pas compté, et les totaux exacts par raison restent ceux de `get_graph`). Une ligne par graphe sans trou (la vue ne montre que ce qui manque).
- **Conséquence.** Le plan de la vue n'est confirmé que par le test de règles de plan sur un plan écrit à la main, comme les autres vues ; l'EXPLAIN réel reste à faire au premier hub. Un hub déjà démarré ne reçoit pas la vue : le lanceur ne soumet les vues de départ qu'une fois (fichier marqueur), le consultant la soumet à la main ou repart d'un hub neuf. Les noms de variables cités dans la table (`DIALECT`, `RENDER_TAGS`, `EXTERNAL_TEMPLATE_ROOTS`, `PROCEDURE_BASE_CLASSES`, `HIBERNATE_CONFIGS`, `ADOPT_INDEX`, `TECHNICAL_GRAPH`) ont été vérifiés dans les README des producteurs ; le lecteur JavaScript des URL Ajax est marqué « pas encore écrit ».
- **Références.** `compose/config/seed-views.ndjson`, `server/test/read/run-view.test.ts`, `server/test/ontology/seed-views.test.ts`, `skills/kanopai-onboarding/SKILL.md`, `producers/codegraph/src/mapping.ts` (`fileGap`).

## 18.5 Répétition de la Fast Design View sur l'application d'essai (orchestrateur)

### Tout graphe process s'écrit en `process@1.1.0` dès le départ, service map comprise (attention)

- **Décision.** Le skill `kanopai-process` et le README du producteur donnent `process@1.1.0` en exemple ; la service map de l'existant est écrite dans cette version même sans process cible.
- **Pourquoi.** Le noyau refuse un delta `process@1.1.0` sur un graphe en 1.0.0 (« needs replace_scope "graph" ») : migrer, c'est renvoyer le graphe entier sous revue (`ontology_version_change`), ce qui s'est produit à la répétition.
- **Alternatives rejetées.** Une migration automatique par le noyau (un mécanisme de plus). Laisser 1.0.0 par défaut (le terrain tomberait dans le même piège au moment de la FDV).
- **Conséquence.** Le mode opératoire de terrain charge la service map en 1.1.0 ; un graphe 1.0.0 existant se migre en une soumission `replace_scope: "graph"` approuvée par un steward.

### Un point d'ancrage validé se lit sur `level_basis: human`, pas sur le statut `confirmed` (attention)

- **Décision.** Le support et le skill lisent « validé par l'architecte » quand la base de niveau est humaine ; le statut reste `asserted` tant qu'un graphe dont le point dépend (le process cible, déclaré partiel) est partiellement couvert. Le plafond `partial_coverage` du noyau n'est pas touché.
- **Pourquoi.** Une service map d'un parcours est partielle par nature ; sans cette lecture, aucun point d'ancrage n'atteindrait jamais `confirmed` et la file le redemanderait pas (il est `asserted`), mais le support le lirait comme non validé.
- **Alternatives rejetées.** Déclarer le process cible complet (faux). Retirer le plafond pour les graphes d'initiative (un changement de noyau pour un cas de lecture).
- **Conséquence.** Les vues `initiative_anchoring` et `initiative_epics` exposent le statut et la confiance ; le support assemblé explique la lecture.

### Après un arbitrage qui réfute un point d'ancrage, le point corrigé est une nouvelle clé

- **Décision.** Un « non » de l'architecte met le point en contradiction ; l'arbitrage `expert_right` le réfute (la preuve de l'agent est surclassée, revue `removes_other_contributors`) ; l'agent écrit le point corrigé sous une nouvelle clé en citant la réponse d'arbitrage, et le point réfuté reste la trace de ce qui avait été proposé.
- **Pourquoi.** Renvoyer la même clé sur un élément réfuté par une preuve humaine ne change pas son statut (l'humain l'emporte sur l'inférence) ; la trace de la proposition initiale a de la valeur.
- **Alternatives rejetées.** Retirer la preuve humaine (interdit par construction). Ne pas arbitrer et corriger directement (le point resterait en contradiction).
- **Conséquence.** Le skill `kanopai-fast-design` section 6 le dit ; les epics et user stories qui livraient le point réfuté sont renvoyés vers le nouveau.

# Partie 19. Chantier des points d'entrée CXF : REST JAX-RS et SOAP lus par le lecteur d'écrans (2026-10-20)

Le product owner a décidé le 2026-10-20 de faire lire par `producers/web-ui` les services que le côté cible expose avec Apache CXF (`docs/CXF-ENTRY-POINTS-BRIEF.md`) : les ressources REST annotées JAX-RS et les services SOAP annotés JAX-WS. Les cinq premières décisions du brief sont les siennes, l'agent les a appliquées telles quelles ; les sections ci-dessous sont celles de l'agent, quand le brief laissait un choix ou qu'un fait du code l'a imposé.

## 19.1 Un graphe `web_ui` existant garde sa version, et `ONTOLOGY` la migre (attention)

- **Décision.** `parse` demande au hub la version du graphe `web_ui/<app>` (`get_graph`) et écrit l'en-tête dans cette version ; pour un graphe qui n'existe pas encore, il écrit `web_ui@1.1.0`. Dans un graphe en 1.0.0, qui n'a pas de sorte de point d'entrée pour CXF, le lecteur lit quand même les endpoints mais ne les écrit pas : il les compte dans `ignored` (`jaxrs_route_needs_1_1_0`, `soap_operation_needs_1_1_0`), le dit dans la ligne d'exclusions du périmètre, affiche une phrase au lancement de `parse`, et le servlet CXF reste un point d'entrée de sorte `servlet`, comme avant. Une variable `ONTOLOGY` (`web_ui@1.1.0`) force la version : le noyau l'accepte comme un remplacement de graphe (le lecteur envoie déjà `replace_scope: "graph"`) et le met en revue (`ontology_version_change`).
- **Pourquoi.** Le brief demande de garder la version d'un graphe existant, comme le producteur d'ateliers. Sans variable, un graphe déjà chargé en 1.0.0 sur le hub du terrain n'aurait jamais les points CXF, et il n'y a pas d'autre chemin de migration que cette soumission. Une variable d'environnement de plus est le plus petit moyen de laisser le consultant décider.
- **Alternatives rejetées.** Écrire toujours 1.1.0, comme `database@1.1.0` (le premier passage de chaque graphe existant tombe en revue sans que le consultant l'ait voulu). Écrire les points CXF dans un graphe 1.0.0 (le noyau refuse la valeur `jaxrs_route` de l'énumération et la soumission entière est invalide). Ne rien dire (le consultant croirait que l'application n'expose rien).
- **Conséquence.** Sur un hub neuf (zip de répétition), rien à faire : le graphe est créé en 1.1.0. Sur le hub du terrain, où `web_ui/<app>` existe en 1.0.0, le consultant lance une fois `ONTOLOGY=web_ui@1.1.0` et un steward relit le remplacement ; ensuite le graphe garde 1.1.0 sans variable. Pour vérifier la migration sur un hub qui tient un graphe 1.0.0, c'est cette variable qu'il faut passer. La proposition 15 reste à enregistrer par l'orchestrateur sur un hub, comme les propositions 12 à 14 : la version 1.1.0 est déjà dans le catalogue livré, donc le serveur la charge sans cela, et l'alerte `version already in the catalog` est attendue.

## 19.2 Le servlet CXF ne fait plus un point d'entrée, et les requêtes des gabarits se résolvent vers les routes JAX-RS (attention)

- **Décision.** Un servlet de `web.xml` dont la classe est dans `CXF_SERVLETS` n'est plus un point d'entrée : son `url-pattern` (sans `/*`) est le montage des endpoints, comme le `DispatcherServlet` de Spring (`FRONT_CONTROLLERS`) porte les routes. La ligne de comptes de `parse` affiche `CXF servlets N`. Les routes JAX-RS sont aussi rangées dans la table d'URL du lecteur (`UrlTable.endpoints`, par URL complète, montage compris) : un appel d'un gabarit à `/ws/orders/` + une variable + `/cancel` résout vers `entry_point:POST:/ws/orders/{id}/cancel` (un segment calculé à l'exécution est une supposition, preuve d'inférence, comme pour les routes Spring). Les opérations SOAP n'y sont pas : un gabarit ne les appelle pas.
- **Pourquoi.** Sans cela, le servlet resterait un point d'entrée `ANY:/ws/*` sans code derrière (la classe est dans une bibliothèque : une violation permanente de la contrainte `entry_points_are_implemented`) en doublon des points par opération. Et les appels des gabarits vers `/ws/...`, qui aboutissaient à ce point grossier, deviendraient des trous alors que le point précis existe. La résolution partage avec les routes Spring la fonction qui choisit une route (refactorisée, comportement inchangé : `chooseRoute` dans `urls.ts`).
- **Alternatives rejetées.** Garder le servlet CXF comme point d'entrée en plus des opérations (le bruit ci-dessus). Ne pas résoudre les requêtes (des trous faux). Résoudre dans le classement des servlets de la spécification (un champ de plus sur chaque servlet pour un cas qu'une table à part traite en vingt lignes).
- **Conséquence.** Un graphe en 1.0.0 se comporte exactement comme avant : le servlet CXF y reste un servlet et ses URL des trous (aucune résolution vers des endpoints qui n'existent pas dans ce graphe). La fixture de l'application d'essai a gagné un appel `$.post("/ws/orders/" + id + "/cancel")` dans `WEB-INF/jsp/order/detail.jsp` pour exercer cette résolution : les comptes de `scan.test.ts` ont bougé de ce seul fait (un lien `calls_ajax` de plus, résolu par supposition). Le zip de répétition montre ce lien sur le point `POST /ws/orders/{id}/cancel`.

## 19.3 Les services SOAP : l'implémentation nomme le service, un client généré n'est pas un endpoint

- **Décision.** Une interface `@WebService` est lue une fois, avec la classe qui l'implémente (par `implements` ou par `endpointInterface`) ; une classe `@WebService` qui nomme une interface déjà annotée n'ajoute rien. Le nom du service dans l'URL est le `serviceName` du `@WebService` de l'implémentation, sinon celui de l'interface, sinon son `name`, sinon le nom du type : l'ordre du brief, avec l'implémentation d'abord, parce que JSR-181 interdit `serviceName` sur une interface. Une seule implémentation fournit la méthode `handler` et la source de `code_implements` (celle de l'interface si le graphe technique n'a pas de nœud pour la méthode de l'implémentation) ; plusieurs sont comptées (`soap_implementation_ambiguous`) et la méthode de l'interface reste le handler. Sans interface, les opérations sont les méthodes publiques non statiques de la classe, ou seulement celles annotées `@WebMethod` quand l'une l'est ; une interface donne toutes ses méthodes sauf `static`, `default` et `@WebMethod(exclude = true)`. Un `endpointInterface` qui n'est pas dans le dépôt donne `soap_endpoint_interface_outside_repository` et aucun point. Les clients générés par `wsdl2java` sont écartés et comptés (`soap_client_stub`) : les types `@WebServiceClient`, et les interfaces de port que renvoient leurs méthodes `@WebEndpoint` (le lecteur Java donne maintenant le type de retour des méthodes, voir 19.6). Sur la fixture, `BillingPort` garde l'URL `/ws/BillingPort#notifyCancellation` du brief.
- **Pourquoi.** Le brief demande « le `serviceName` de l'annotation, sinon `name` » sans dire laquelle : sur une interface `serviceName` n'est pas permis, donc l'implémentation d'abord est la seule lecture qui serve quand le terrain nomme le service ainsi. L'interface de port que `wsdl2java` génère à côté d'un stub client est annotée `@WebService` comme une interface de serveur : sans la règle du type de retour, un module client versé au dépôt ferait autant de faux endpoints que de services appelés.
- **Alternatives rejetées.** Un point d'entrée par implémentation quand il y en a plusieurs (deux méthodes pour une même clé : le premier arrivé l'emporterait au hasard de l'ordre des fichiers). Lire toutes les méthodes publiques d'une classe même quand certaines sont annotées (la classe d'un auteur qui a annoté ses opérations donnerait ses méthodes utilitaires). Ne pas écarter les interfaces de port clients (le faux endpoint ci-dessus).
- **Conséquence.** L'orchestrateur voit sur le zip trois points CXF pour la fixture, et `soap_client_stub 1` dans la ligne `ignored`. Les cas qui n'ont pas de fixture (interface sans implémentation, plusieurs implémentations, `endpointInterface` hors dépôt, classe seule, stub et port) sont testés sur de petits dépôts écrits dans un dossier temporaire (`producers/web-ui/test/cxf.test.ts`).

## 19.4 Les ressources JAX-RS : le paquet de l'annotation, les cas non lus comptés, l'interface annotée

- **Décision.** Une annotation n'est prise pour JAX-RS ou JAX-WS que si le fichier l'importe de `javax.ws.rs`, `jakarta.ws.rs`, `javax.jws`, `jakarta.jws` ou `javax.xml.ws` (import simple ou joker), ou l'écrit qualifiée. Un `@Path` qui n'est pas un seul littéral (une constante, une concaténation) n'est pas lu et est compté (`jaxrs_path_not_literal`) ; au niveau de la classe, toute la ressource est écartée, une fois. Une méthode avec `@Path` et sans verbe est un localisateur de sous-ressource, non suivi et compté (`jaxrs_subresource_locator`). Une méthode qui porte deux verbes donne deux points. Plusieurs `@ApplicationPath` dans le dépôt : aucun n'est appliqué, `jaxrs_application_path_ambiguous` ; un seul : il préfixe toutes les ressources. Une interface annotée `@Path` avec exactement une classe qui l'implémente a pour handler la méthode de cette classe, comme pour SOAP ; plusieurs implémentations sont comptées (`jaxrs_implementation_ambiguous`) et l'interface reste le handler. Sans servlet CXF dans `web.xml`, ou avec plusieurs montages, la ressource est montée à la racine et comptée (`jaxrs_without_servlet_mount`, `jaxrs_mount_ambiguous`, `soap_...`), une fois par ressource ou par service.
- **Pourquoi.** Le garde sur le paquet évite de prendre pour une route le `@GET("orders/{id}")` d'un client Retrofit ou Feign, qui existe dans les applications modernes et dont le `@Path("id")` est une annotation de paramètre. Les cas non lus sont ceux que le brief liste ; les compter dans `ignored` et dans la ligne d'exclusions du périmètre dit au consultant ce qui manque sans qu'il ait à lire le code. L'interface annotée avec une implémentation est la forme que CXF documente pour les services REST d'une couche métier.
- **Alternatives rejetées.** Résoudre les constantes de la classe pour `@Path(CONSTANTE)` (le brief l'exclut, et une constante d'une autre classe demande un résolveur que le lecteur n'a pas). Suivre les localisateurs (un graphe d'appels). Prendre les annotations d'une classe parente ou combiner l'interface et l'implémentation (une classe est lue avec ses propres annotations).
- **Conséquence.** Une classe de sous-ressource dont les méthodes portent `@Path` est lue comme montée à la racine : l'URL est fausse, faute de suivre le localisateur ; c'est écrit dans le README du producteur. Le garde sur les imports ne coûte rien à une vraie ressource JAX-RS, qui importe forcément ses annotations de l'un de ces paquets.

## 19.5 Le lecteur lit les fichiers XML pour compter les déclarations CXF de Spring

- **Décision.** Pour compter « quand on les voit » les services SOAP déclarés seulement en XML Spring (décision 5 du brief), le lecteur parcourt les fichiers `.xml` du dépôt (hors dossiers exclus, jusqu'à 4 Mo chacun) et compte les `<jaxws:endpoint` (`soap_spring_xml_endpoint`) et, par symétrie, les `<jaxrs:server` (`jaxrs_spring_xml_server`). L'`address` de ces déclarations n'est pas lue : l'URL d'un service annoté est celle de la convention, même si une déclaration XML le publie ailleurs. Dans un graphe en 1.0.0 le parcours n'a pas lieu.
- **Pourquoi.** On ne voit pas une déclaration XML sans lire le fichier. Une recherche de texte sur les fichiers `.xml` coûte une lecture et pas d'analyse ; elle donne au consultant le nombre de services dont l'adresse réelle lui échappe.
- **Alternatives rejetées.** Analyser le XML Spring pour en tirer l'adresse (un lecteur de configuration Spring, trop gros pour ce paquet). Ne rien compter (la promesse du brief ne serait pas tenue).
- **Conséquence.** Le temps de `parse` augmente de la lecture des fichiers XML du dépôt ; sur le dépôt du terrain à mesurer au premier passage. Le total des cas non lus est écrit dans le périmètre du graphe.

## 19.6 Le lecteur Java donne les modificateurs et le type de retour des méthodes

- **Décision.** `JavaMethod` (`producers/web-ui/src/java.ts`, partagé avec `producers/transaction-engine`) gagne `modifiers` (les mots `public`, `static`, `abstract`, `default`... dans l'ordre écrit) et `returnType` (le nom simple du type de retour, sans génériques ni tableau ; vide pour un constructeur). Rien d'autre ne change dans le lecteur.
- **Pourquoi.** Les opérations d'une classe SOAP sans interface sont ses méthodes publiques, et le type de retour d'une méthode `@WebEndpoint` désigne l'interface de port d'un stub client : ni l'un ni l'autre ne se lisait.
- **Alternatives rejetées.** Relire le texte de la déclaration à partir des lignes de la méthode dans le lecteur de SOAP (un deuxième analyseur de déclaration).
- **Conséquence.** Les tests des autres producteurs n'ont pas bougé (ils ne comparent pas les méthodes en entier).

## 19.7 Les comptes qui ont bougé avec le catalogue et la fixture

- **Décision.** Le catalogue livré passe de 22 à 23 ontologies publiées (les tests de synchronisation de la gouvernance comptent 23, et `web_ui@1.1.0` est dans la liste des références). `catalog.get("web_ui")` sans version rend maintenant 1.1.0 : le test de publication de `web_ui` 1.0.0 demande explicitement la version 1.0.0. Un test de plus (`server/test/ontology/web-ui-cxf.test.ts`) vérifie qu'un point d'entrée de sorte `jaxrs_route` ou `soap_operation` est accepté en 1.1.0 et refusé en 1.0.0 (`value_not_allowed` sur `attributes.kind`), et que 1.1.0 ne diffère de 1.0.0 que par l'énumération et les descriptions du point d'entrée. La fixture passe de 143 à 150 éléments de delta (trois points d'entrée, trois liens `code_implements` et un lien `calls_ajax`) ; les comptes de `scan.test.ts` et de `cli.test.ts` suivent.
- **Pourquoi.** Ce sont les conséquences mécaniques des décisions 1 et 4 du brief et de 19.2.
- **Alternatives rejetées.** Aucune : ces nombres se lisent dans les tests.
- **Conséquence.** `docs/MVP-STATUS.md` (section 16, écrite par l'orchestrateur) peut citer ces nombres ; les tests d'intégration (`pnpm test:integration`) n'ont pas été lancés (pas de base de test dans cet environnement) mais aucun ne cite le nombre d'ontologies.

# Partie 20. Chantier d'adaptation au terrain, second round (2026-10-21)

Le product owner a décidé le 2026-10-21, après un second audit des lecteurs contre le dépôt réel, six paquets indépendants (`docs/FIELD-ADAPT-2-BRIEF.md`). Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 20.1 Base de données T-SQL : ordre des fichiers par patrons, lots sans `go`, SQL dynamique, noms d'une autre base, `sp_rename`, instructions comptées, table seulement modifiée (attention)

- **Décision.** `producers/database`, dialecte T-SQL (décision 1 du brief). (1) `SCHEMA_PATTERNS` est une liste ordonnée d'expressions régulières séparées par des virgules (une virgule dans `{}`, `[]` ou `()` appartient au patron) : les fichiers du premier patron sont lus d'abord, puis ceux du deuxième que le premier n'a pas pris, et ainsi de suite ; un fichier qu'aucun patron ne prend n'est pas lu. Dans un patron, l'ordre reste celui des versions (les suites de chiffres comparées comme des nombres). `SCHEMA_PATTERN` reste la forme à un patron ; les deux ensemble sont refusés. (2) Le découpeur T-SQL termine un lot à la fin du fichier (déjà le cas, maintenant testé) et, dans un fichier sans `go`, coupe un corps de procédure ou un bloc `IF` à l'endroit où l'instruction suivante commence visiblement : un `create | alter` de procédure, fonction, déclencheur ou vue coupe toujours (ils ne peuvent ouvrir qu'un lot) ; dans une procédure, `grant`, `revoke`, `setuser`, `use` et un `create table`, `alter table` ou `drop` d'objet permanent (pas d'une table `#temp`) coupent ; après un corps entièrement enveloppé dans `begin ... end`, tout `create | alter | drop | grant | insert | exec` coupe. La fin de ces instructions est `recovery`. Une suite de lignes `grant` est une suite d'instructions. (3) `exec (<expression>)`, `exec ('...' + @x)` et `execute(@a + @b)` sont un trou de forme `dynamic_sql` : un objet non défini `undefined:dynamic_sql:<clé de l'appelant>`, raison `unresolved_target`, attribut `form: dynamic_sql`, détail qui commence par `dynamic_sql:`, compté à part des `dynamic_call` (compteurs `dynamicSql` et `dynamicCalls`, ligne `run-time SQL:` de `parse`). (4) Une procédure à trois ou quatre parties est une référence vers un objet non défini de raison `external_dependency` ; le détail dit « une autre base, un autre serveur ou un autre propriétaire ». (5) `sp_rename 'ancien', 'nouveau'` à arguments littéraux (avec ou sans `exec`, arguments nommés, crochets, noms sans guillemets, troisième argument `COLUMN` ou `OBJECT`, ou `table.colonne` sans troisième argument) est appliqué comme un renommage : tout ce qui a été lu avant l'instruction (définitions, colonnes, contraintes et clés qui y renvoient, index et leurs colonnes, touches) prend le nouveau nom, ce qui suit l'utilise déjà ; le fichier touche l'objet avec l'opération `rename`. (6) Les instructions reconnues et non lues sont comptées par sorte (`grant`, `revoke`, `setuser`, `print`, `raiserror`, `set`, `use`, `cursor` pour les cinq instructions de curseur, `insert`, `update`, ...) ; `truncate` et `if_exists_drop` (le `drop` qu'il garde est appliqué comme touche) sont comptés aussi ; un `sp_rename` non appliqué est compté `sp_rename_not_applied`. Les comptes sont dans `ReadStats.kinds` et sur une ligne de `parse`. (7) Une table que des `alter table` nomment et qu'aucun fichier lu ne crée devient un `undefined_object` `undefined:<TABLE>` de raison `unresolved_target`, avec `defined_by: alter_only`, `expected_kinds: ["table"]` et `referenced_columns` les colonnes ajoutées, supprimées ou modifiées ; il n'y a plus de nœud `table:` ni de nœuds colonnes pour elle, et les corps, index et touches qui la nomment pointent sur ce même nœud. Fixture : `fixtures/toy-webapp/db-tsql/` gagne `initial/`, `2026-3/release/` et `2026-3/rollback/` ; `producers/database/test/tsql-adapt.test.ts` les vérifie.
- **Pourquoi.** Le terrain livre un répertoire initial sans date que l'ordre alphabétique place trop tard (un `create table` lu après les `alter table` qui lui ajoutent des colonnes repart de zéro), des répertoires `rollback/` et `validate/` aussi nombreux que `release/`, des fichiers sans `go` (5 866 procédures à une par fichier, d'autres à plusieurs), 1 316 `exec(<chaîne>)` dans une base, des procédures d'une autre base ou d'un autre serveur, des milliers de `grant`, `setuser`, `print`, curseurs, `truncate`, `raiserror`, `set` et `if exists ... drop`, et 25 tables que les scripts lus ne font qu'altérer. Chacun de ces cas faisait un échec de lecture, un nœud trompeur ou une absence silencieuse. Les patrons ordonnés sont le plus petit mécanisme qui exprime à la fois l'ordre et le filtre `release` seul, sans lire un calendrier de livraison.
- **Alternatives rejetées.** Un ordre calculé (« le répertoire sans date en premier ») : il suppose une convention que le terrain peut ne pas avoir, alors qu'un patron la dit. Une liste de patrons séparée par un autre caractère que la virgule (le brief dit virgule ; le découpage tient compte des accolades, crochets et parenthèses pour que `\d{4,5}` reste entier). Fusionner `SCHEMA_PATTERN` et `SCHEMA_PATTERNS` (ambigu : lequel passe en premier) : refus avec un message. Un nœud `table` avec trou `missing_source` pour la table seulement modifiée (c'était le comportement du round 1) : il prétend que l'objet est une table de ce graphe avec ses colonnes, alors qu'aucun fichier ne le dit ; le brief demande un objet non défini qui porte les colonnes. Traiter `sp_executesql` comme du SQL dynamique : le brief ne le demande pas, et c'est une procédure du serveur (aucun lien, aucun trou, comme avant). Un nouvel attribut déclaré dans l'ontologie pour `defined_by` et `form` : le brief exclut une nouvelle version de `database` ; le noyau accepte ces attributs libres sur `undefined_object` (ils ne sont pas déclarés dans `database@1.1.0`, aucune vue ne les filtre pour l'instant). Compter une instruction par ligne plutôt que par sorte : le terrain veut savoir ce qui est ignoré, pas seulement combien.
- **Conséquence.** (a) Le consultant doit nommer les patrons de la base ; sans patron, tous les fichiers sont lus, `rollback/` compris, et le résultat est faux sans avertissement (le README et la fixture le disent ; le test « sans patron » montre l'effet). Pour la base du terrain, la valeur type est `^initial/,^\d{4}-\d+/(?:[^/]+/)*release/`, à ajuster au nom réel des répertoires. (b) La coupure d'un fichier sans `go` est une heuristique : une procédure dont le corps n'est pas enveloppé dans `begin ... end` et qui contient, en début de ligne, un `drop table` d'une table permanente ou un `create table` permanent est coupée à cet endroit et sa fin est perdue (les références des lignes suivantes disparaissent) ; c'est écrit dans le README. (c) Le code lu avant un `sp_rename` garde l'ancien nom (obsolète) : il apparaît comme un nom non défini, ce qui est exact. Un `sp_rename` d'un index, d'un type utilisateur ou de statistiques, ou à argument variable, n'est pas appliqué (compté). (d) Le graphe `database` d'un terrain déjà chargé verra ses tables seulement altérées passer de `table:X` (trou `missing_source`) à `undefined:X` au prochain passage, sans changement de version d'ontologie : la soumission remplace le graphe et un steward relit la différence. `view:tables_without_ddl` les liste toujours (elle lit les `undefined_object` qui représentent une table). (e) Mesures sur un hub : aucune (pas de hub pour cet agent) ; les tests unitaires couvrent la fixture et la validation du noyau (`pnpm test:unit`).

## 20.2 Profil Java de `data-access` : nom de procédure par méthode, chaîne d'héritage, accès aux entités, unités JPA (attention)

### 20.2.1 Le nom de la procédure vient d'une méthode surchargée, et une concaténation donne un préfixe

- **Décision.** `PROCEDURE_NAME_METHODS` (défaut `getProcedureName`, liste séparée par des virgules) nomme les méthodes dont la surcharge renvoie le nom. Le lecteur ne lit que le corps réduit à un seul `return` : d'un littéral, d'une constante `String` de la classe (sinon du fichier), ou d'une concaténation de ces éléments. Une concaténation complète donne le nom. Une concaténation qui commence par des littéraux et continue par autre chose (`"PKG_ORDER." + etape`) donne un préfixe : le scanner cherche les routines des graphes de base dont le nom commence par ce préfixe. Une seule routine : lien `inference` (`dynamic: true`, la note le dit). Plusieurs : lacune d'`ambiguity` qui en liste dix au plus. Aucune : lacune `unresolved_target` nommée `PREFIXE*`. Un corps qui fait autre chose qu'un `return`, ou une concaténation qui commence par autre chose qu'un littéral, ne donne pas de nom (compté `procedure_class_without_literal_name`, comme avant).
- **Pourquoi.** L'audit du terrain montre 751 classes sur 767 qui nomment leur procédure par cette surcharge, jamais par `super(..., "nom")` ni par `setSql`. Une concaténation avec un préfixe sûr dit déjà dans quelle famille de procédures la classe tombe ; l'écarter perdait ce que le code affirme. Le lien reste une hypothèse tant qu'une seule routine ne correspond pas exactement.
- **Alternatives rejetées.** Résoudre les constantes d'autres classes (un index de constantes de tout le code, demandé pour `web-ui` seulement). Lire les corps à plusieurs instructions (un interpréteur). Lier à toutes les routines du préfixe (un lien par routine laisserait croire que la classe les appelle toutes). Ignorer les préfixes (la lacune `PREFIXE*` est un signal qui manquerait au consultant).
- **Conséquence.** Les constantes se cherchent d'abord dans le corps de la classe, puis dans le fichier ; deux classes d'un même fichier qui définissent chacune leur `N` ne sont plus ambiguës (avant, aucune des deux n'avait de nom). `super(...)` et `setSql(...)` restent lus et passent avant la méthode quand les deux nomment une procédure.

### 20.2.2 La chaîne `extends` est suivie à travers les classes scannées, sur cinq niveaux

- **Décision.** Une classe est une classe de procédure si elle atteint un membre de `PROCEDURE_BASE_CLASSES` par au plus cinq `extends`, en suivant les classes du code scanné par leur nom simple (deux classes de paquets différents qui portent le même nom sont suivies toutes les deux). Une classe sans nom propre prend celui de l'ancêtre scanné le plus proche qui en a un ; la preuve est alors citée à la ligne de la classe, pas à celle de l'ancêtre (qui est dans un autre fichier). Le lecteur lit toutes les classes qui étendent quelque chose et garde l'enchaînement jusqu'à la fin du parcours des fichiers ; les liens sont écrits ensuite.
- **Pourquoi.** Les classes du terrain étendent trois classes de base et des intermédiaires abstraits de l'application : sans suivre la chaîne, il aurait fallu lister chaque intermédiaire dans `PROCEDURE_BASE_CLASSES`. Cinq niveaux couvrent les hiérarchies du terrain avec de la marge et bornent le parcours.
- **Alternatives rejetées.** Un second parcours des fichiers pour construire la hiérarchie avant la lecture (deux lectures de chaque fichier Java). Une profondeur illimitée (un cycle de noms identiques se protège déjà par un ensemble de classes vues, mais la limite dit ce qui est promis). Sortir du compte les classes abstraites sans nom (elles restent comptées sous `procedure_class_without_literal_name`, comme avant : le total change peu et le consultant voit tous les intermédiaires).
- **Conséquence.** Avec le réglage par défaut, `RecalcProcedure` (qui étend l'assistant `ProcedureBase`, lui-même sous `StoredProcedure`) est lue sans que l'assistant soit déclaré dans `PROCEDURE_BASE_CLASSES` ; le déclarer ne change rien. Sur la fixture, `files.procedure_classes` passe de 2 à 7 (trois classes nouvelles, un intermédiaire abstrait, `RecalcProcedure` et `ProcedureBase`).

### 20.2.3 Un accès à une entité est un `embedded_sql` d'hôte `hibernate` ; l'usage va dans `operations`, l'énoncé dans la note de la preuve (attention)

- **Décision.** Dans un fichier Java qui mentionne une session Hibernate, un gestionnaire d'entités JPA ou le support Spring d'Hibernate, le lecteur prend : `createCriteria`, `DetachedCriteria.forClass`, `get`, `load`, `find`, `getReference`, `loadAll`, `refresh` avec `X.class` (lecture) ; `save`, `persist` avec `X.class` ou `new X(` (insertion) ; `update`, `merge`, `saveOrUpdate` (mise à jour) ; `delete`, `remove` (suppression) ; `createQuery(..., X.class)` et `createNamedQuery(nom, X.class)` ; les chaînes HQL et JPQL passées à `createQuery`, `find`, `iterate`, `bulkUpdate`, en littéral, en concaténation ou en constante `String` du fichier. Les entités d'une instruction HQL sont celles de `from`, `join X`, `update`, `delete from`, `insert into` ; `join a.b` suit l'association `b` de l'entité de l'alias `a` dans son mapping (`.hbm.xml` : `many-to-one`, `one-to-one`, éléments de `set`, `bag`, `list`, `map` ; JPA : `@ManyToOne`, `@OneToOne`, `@OneToMany`, `@ManyToMany`). Le lien est un `embedded_sql` d'hôte `hibernate` de la méthode technique qui contient l'appel vers la table de l'entité, un par méthode et par table. L'« usage » du brief (lecture, écriture) est porté par l'attribut `operations` existant (`select` pour une lecture, `insert`, `update` ou `delete` selon l'appel ou le verbe HQL), et l'« énoncé » (l'appel ou le HQL, 240 caractères au plus) par la `note` de la preuve de code. Une entité sans mapping est un `unresolved_object` d'attendu `relation`, nommé comme dans le code (`Invoice`) ; deux entités mappées de même nom que les imports ne départagent pas sont une lacune `ambiguity`. Une table par défaut JPA (pas de `@Table`) et un HQL assemblé avec `+` donnent une preuve `inference`.
- **Pourquoi.** Le catalogue `data_access@1.3.0` n'a ni attribut `usage` ni attribut `statement` sur `embedded_sql`, et le brief interdit une nouvelle version d'ontologie : `operations` dit déjà `select`, `insert`, `update`, `delete`, et la note d'une preuve est libre. Le consultant lit donc les mêmes liens que pour le SQL en chaîne, avec l'hôte `hibernate`. Le garde « le fichier parle de persistance » et la liste des classes qui ne sont jamais des entités (`String`, nombres, collections, `Date`, tout ce qui est importé de `java.*`, `javax.*` sauf `javax.persistence`, `org.hibernate`, `org.springframework`) évitent qu'un `map.get(String.class)` fasse une lacune.
- **Alternatives rejetées.** Ajouter les attributs `usage` et `statement` à `embedded_sql` (une version 1.4.0 du catalogue et une migration du graphe pour deux champs que `operations` et la note portent déjà). Inférer le type d'une variable (`session.update(c)`) : il faudrait un résolveur de types, le brief ne le demande pas et ces appels sont comptés dans les limites du README. Lire tout appel nommé `get` sans garde sur le fichier (les registres et les caches donneraient des lacunes). Un lien par entité nommée dans l'HQL vers les colonnes (le brief demande les tables).
- **Conséquence.** Les liens issus de HQL remplacent le comptage `hql_or_jpql_query` (qui ne compte plus que les requêtes que le lecteur d'entités n'a pas prises : requêtes nommées, textes sans entité). Le total des accès est dans `stats.entity_accesses` (`calls`, `hql`, `unmapped`) et dans la ligne « Java profile » de `scan`. Un `get(X.class)` sur une `Map` dans un fichier qui mentionne une session donnerait une lacune pour `X` ; le README le dit. La version d'outil du profil Java passe de 0.3.0 à 0.4.0 et le périmètre du graphe liste les appels sur variable et les HQL de constantes d'autres classes comme exclus.

### 20.2.4 `JPA_UNITS` donne les entités d'une unité de persistance à un graphe de base (attention)

- **Décision.** `JPA_UNITS=<unité>=<graphe>,...` lit les `META-INF/persistence.xml` du dépôt. Une unité nommée prend les entités qu'elle liste en `<class>` ; sauf `<exclude-unlisted-classes>true`, elle prend aussi celles qui sont sous son module (le dossier du `META-INF`, sans `src/main/resources` ni équivalent), la racine la plus profonde l'emportant. Les liens `row_mapping` de l'entité (table, colonnes, séquences) et ses accès se résolvent dans ce graphe seulement. Une entité qu'aucune unité nommée ne prend se résout comme avant (`JPA_GRAPH`, sinon tous les graphes). Une unité d'un `persistence.xml` absente de `JPA_UNITS` et une unité de `JPA_UNITS` qu'aucun fichier ne contient donnent un avertissement ; une entité prise par deux unités de deux graphes reste dans le premier, avec un avertissement ; un graphe hors des graphes cherchés arrête le scan, comme pour `HIBERNATE_CONFIGS`.
- **Pourquoi.** 191 entités JPA vivent dans 19 unités dont la source de données est branchée par Spring, pas déclarée dans l'unité : le fichier ne dit pas dans quelle base chaque unité écrit, c'est l'opérateur qui le dit. Lister d'abord, parcourir ensuite le module, suit la règle de JPA pour une unité sans `exclude-unlisted-classes`.
- **Alternatives rejetées.** Lire la configuration Spring pour trouver la source de données de chaque unité (un lecteur de configuration Spring, hors de ce chantier). Un graphe par entité (191 réglages). Exiger que toutes les unités soient nommées (les entités oubliées retomberaient sur `JPA_GRAPH` avec un avertissement, ce que fait déjà l'avertissement ci-dessus).
- **Conséquence.** Avec `JPA_UNITS`, une entité mal affectée se voit : ses liens sont des lacunes dans le graphe qui n'a pas la table. Les `.hbm.xml` qu'aucun fichier cfg ne liste restent dans le premier graphe, avec avertissement (inchangé). Le README et la fixture (`AuditEntry`, `META-INF/persistence.xml`, unité `audit`) montrent la forme attendue.

### 20.2.5 Les comptes qui ont bougé

- **Décision.** La fixture gagne `OrderProcedureBase`, `ArchiveOrderProcedure`, `ReopenOrderProcedure`, `StepOrderProcedure` (une chaîne de trois niveaux, une constante, un littéral et un préfixe), `OrderSearchDao` et `AuditDao` (les quatre formes d'accès, des écritures HQL, une entité sans mapping, l'accès par gestionnaire d'entités), l'entité JPA `AuditEntry` et `META-INF/persistence.xml`. Un constructeur est ajouté à `OrderAudit`. Sur la fixture avec un seul schéma et `PROCEDURE_NAME_METHODS=procedureName` : 28 liens `embedded_sql` (12 avant), 15 `row_mapping` (14), 55 éléments de delta (36). Le test de gouvernance de `multi-graph.test.ts` écarte désormais tous les liens vers `ORDER_AUDIT` de la comparaison entre un et deux schémas (il n'écartait que `OrderDao.audit`).
- **Pourquoi.** Ce sont les conséquences mécaniques des décisions ci-dessus et de la liste du brief.
- **Alternatives rejetées.** Aucune : ces nombres se lisent dans les tests.
- **Conséquence.** `docs/MVP-STATUS.md` (section 17, écrite par l'orchestrateur) peut citer ces nombres. Le profil `pilot` n'a pas bougé. Les tests des autres producteurs, qui lisent la même fixture, n'ont pas changé : `pnpm test:unit` est vert sur l'ensemble.

## 20.3 Les points d'entrée CXF déclarés en XML Spring et dans les contrats OpenAPI (attention)

- **Décision.**
  1. *XML Spring lu pour de bon* (elle remplace 19.5, qui ne faisait que compter). Un petit lecteur XML (éléments, attributs, espaces de noms, commentaires) lit les fichiers `.xml` qui contiennent un `<bean` ou un espace de noms CXF. `<jaxws:endpoint>` (`implementor` en `#bean`, en nom de classe, ou en `<jaxws:implementor>` imbriqué) donne un point d'entrée `soap_operation` par opération, à l'adresse `montage + address + #opération` ; `<jaxrs:server address>` avec `<jaxrs:serviceBeans>` donne les routes `jaxrs_route` des classes de service, à `montage + address + chemin de classe + chemin de méthode`. La classe du bean se cherche par id dans le même fichier, puis dans les fichiers Spring de la même webapp, puis dans le dépôt (le `parent` d'un bean donne sa classe ; deux classes pour un id sont comptées, pas choisies). Les opérations SOAP viennent du `serviceClass` de l'endpoint, sinon de l'`endpointInterface` de l'implémentation, sinon de l'interface `@WebService` qu'elle implémente, sinon de la classe elle-même.
  2. *Le montage est celui de la webapp du fichier.* Un fichier XML appartient à la webapp qui le contient, qui le nomme (`contextConfigLocation` de `web.xml`, `config-location` d'un servlet ; `classpath:`, `/WEB-INF/...`, motifs `*`), ou qui l'importe (`<import resource>`, de proche en proche). Un fichier sans webapp prend l'unique servlet CXF du dépôt s'il n'y en a qu'un.
  3. *`declared_in` est le fichier qui crée le point d'entrée* : le XML pour un endpoint XML (la ligne de l'élément), le contrat pour une route OpenAPI (la ligne de la clé de méthode). Les types qu'un endpoint XML couvre ne sont pas relus par les lecteurs d'annotations (pas de second point d'entrée sous le nom propre du service).
  4. *`OPENAPI_CONTRACTS`* : globs relatifs à `CODEBASE`, défaut `**/openapi.json,**/openapi.yaml,**/swagger.json`. Chaque chemin × méthode est un point d'entrée `jaxrs_route` (HEAD et OPTIONS en `ANY`), monté sur le servlet CXF de la webapp qui contient le contrat. Le handler est la méthode de l'unique classe du dépôt qui `implements` une interface nommée d'après le tag (`orders` donne `OrdersApi`, sans tag `DefaultApi`, comparaison sans casse ni ponctuation) et qui a une méthode nommée d'après l'`operationId` (`get-order` donne `getOrder`) ; à défaut d'interface nommée d'après un tag, l'unique classe qui implémente une interface `...Api` et a la méthode. Sans handler, le point d'entrée n'a pas d'attribut `handler` et est compté `openapi_without_implementation` ; plusieurs candidates sont comptées (`openapi_implementation_ambiguous`), pas choisies.
  5. *YAML : un lecteur minimal de la section `paths`, pas JSON seul.* Un contrat JSON est analysé ; un contrat YAML passe par un lecteur de la section `paths` en style bloc (clés de chemin, clés de verbe, `operationId`, `tags` en flux ou en liste), commentaires et guillemets compris. Un document illisible (JSON invalide, YAML sans `paths`) est compté `openapi_contract_not_read`.
  6. *Les cas non lus sont comptés*, jamais jetés en silence : bean introuvable, classe hors dépôt, adresse en `${...}` ou en URL absolue ou absente, implémentation sans `@WebService`, serveur sans bean, bean sans `@Path`, contrat illisible. L'en-tête du périmètre dit le nombre d'endpoints lus depuis le XML, le nombre de routes OpenAPI (et combien sans classe d'implémentation) et le total des cas non lus ; `parse` imprime la même chose.
- **Pourquoi.** Sur le terrain, 104 services SOAP et toutes les routes de l'API partenaire v2 n'existent que dans du XML Spring ou dans des contrats : sans cette lecture, le Fast Design View n'a aucun point d'entrée pour eux. L'adresse réelle est dans le XML, pas dans les annotations : la convention de nommage de 19.3 donnerait une URL fausse. Le montage par webapp évite de mettre le service d'une webapp sous le servlet CXF d'une autre quand le dépôt en contient plusieurs. Les interfaces générées par `openapi-generator` ne sont pas dans le dépôt : la seule trace de leur nom est le `implements` de la classe qui les implémente, d'où cette façon de relier une route à son code. Le lecteur YAML minimal suffit pour un contrat généré ou écrit à la main en style bloc ; analyser tout YAML demanderait une dépendance, que le zip du terrain ne peut pas ajouter.
- **Alternatives rejetées.** Un lecteur de configuration Spring complet (propriétés, profils, `@Configuration`) : trop gros, et la valeur est dans l'adresse et la classe, pas dans le conteneur. JSON seul avec le YAML compté non lu : les contrats `openapi.yaml` sont la forme courante et la décision 3 les met dans le défaut. Prendre `servers` / `basePath` pour un préfixe d'URL : les interfaces générées sont servies au montage, le préfixe du serveur de l'API cliente n'y est pas. Garder aussi l'entrée annotée sous le nom du service quand le XML donne l'adresse : deux points d'entrée pour un même service, dont un à une URL fausse.
- **Conséquence.** (a) Hors du texte du brief, un contrat qui n'est dans aucune webapp (cas fréquent : `src/main/resources/openapi.yaml` quand la webapp est `src/main/webapp`) prend l'unique servlet CXF du dépôt s'il n'y en a qu'un, et seulement sinon la racine `/` (comptée `openapi_without_servlet_mount` ou `openapi_mount_ambiguous`) : la racine seule donnerait une URL fausse pour presque tous les contrats du terrain. Le brief disait « ou `/` » : à défaire si Ronan préfère la lettre. (b) La fixture `toyapp` gagne `WEB-INF/cxf-beans.xml`, `ws/ShippingService.java`, `ws/ShippingServiceImpl.java`, `web/CustomerResource.java`, `web/OrdersApiImpl.java` et `webapp/openapi/orders.json` ; le contrat n'est pas nommé `openapi.json` (le brief le nommait `orders.json`) : le lire demande `OPENAPI_CONTRACTS=**/openapi/*.json`, que `scan.test.ts` donne, ce que l'orchestrateur reproduira dans `config/kanopai.env` pour la répétition. La fixture passe de 150 à 159 éléments de delta (cinq points d'entrée, quatre liens `code_implements`) avec le contrat lu, 156 sans. (c) `producers/transaction-engine/test/scan.test.ts` change d'un nombre : ses `beans read 22` et `other 3` deviennent 24 et 5, parce que `cxf-beans.xml` est un fichier de beans que ce lecteur lit aussi (deux beans de plus). (d) Dans un graphe en `web_ui@1.0.0`, les déclarations XML sont comptées (`soap_xml_endpoint_needs_1_1_0`, `jaxrs_xml_server_needs_1_1_0`) et les routes des contrats le sont dans `jaxrs_route_needs_1_1_0`, comme les annotations ; un service annoté et déclaré en XML y est compté deux fois (la lecture XML ne lui retire pas l'annotation, faute de point d'entrée à écrire). (e) Le lecteur lit tous les fichiers `.xml` du dépôt comme avant (jusqu'à 4 Mo), et en analyse ceux qui ont un `<bean` ou un espace de noms CXF : à mesurer au premier passage sur le dépôt du terrain. (f) Non lus, et dits dans le README : `<jaxws:server serviceBean>`, `Endpoint.publish`, une adresse construite par un placeholder, une classe de service héritée d'une classe parente annotée.

## 20.4 Le front : les URL écrites dans les fichiers JavaScript, les constantes de vues, le tag de rendu par URI, le repli sur le premier segment (attention)

- **Décision.** (1) Les fichiers `.js` sous une racine de webapp, hors des dossiers de `JS_LIBRARY_DIRS` (défaut `lib,libs,vendor,node_modules,dist`), sont lus pour les URL qu'ils écrivent : les appels déjà connus des gabarits (`$.get`, `$.ajax`, `fetch`, `axios`, `xhr.open`, `location = ...`) et toute autre chaîne qui est un chemin d'application ou son début (`"/order.do?task=list"`, `"/mvc/orders/" + id`, `` `${ctx}/x.do` ``). Chacune devient une requête `calls_ajax` (ou `navigates` pour un changement de `location`) de **chaque page qui inclut le script par `<script src>`** ; les `sites` du lien citent le fichier `.js` et la ligne. Un nom simple avant le chemin (`ctx + "/x.do"`) est pris pour le chemin de contexte et retiré, dans les `.js` seulement. Une URL qui a une partie à l'exécution est une supposition (preuve `guess`) : un début de chemin atteint le servlet dont le motif `/x/*` le couvre, ou celui dont l'extension (`*.do`) termine le chemin ; `"/order.do?task=" + t` atteint le servlet sans valeur de dispatch. (2) Une URL qui n'atteint rien est **comptée, pas déclarée comme trou** (`js_url_unresolved`, `js_literal_unresolved`) ; un script qu'aucune page n'inclut est compté avec ses URL (`js_files_without_page`, `js_urls_without_page`) ; les bibliothèques sont comptées (`js_library_files`). (3) Un index des constantes `static final String` des classes lues (qualifiées, importées, du même paquet, héritées) résout `return Views.ORDER_LIST;` et les deux branches de `return c ? A : "b";` dans les vues des contrôleurs Spring ; ce qui n'est pas lisible est compté (`view_expression_not_read`). (4) `RENDER_TAGS` accepte `uri=<uri du TLD>:<tag>:<attribut>[:<suffixe>]` à la place du préfixe : le préfixe est celui que la page déclare pour cette URI (`<%@ taglib %>` ou `xmlns:`). (5) `TEMPLATE_FALLBACK_SUFFIX` s'applique au premier segment du nom avant le premier `_` : `order/list_detail.vt` devient `order/list_default.vt` (le suffixe sans son souligné de tête), et non plus `<nom>_default`.
- **Pourquoi.** 502 URL Ajax lisibles et 142 vues de contrôleur renvoyées par une constante ou une expression étaient des trous ou manquaient ; le préfixe de la taglib change d'une page à l'autre alors que l'URI est stable ; la règle de repli du chargeur Velocity du terrain porte sur le préfixe jusqu'au premier `_`. Rattacher les URL du script aux pages qui l'incluent donne au consultant l'écran qui appelle, ce qu'un fichier `.js` seul ne dit pas.
- **Alternatives rejetées.** Déclarer comme trou chaque chaîne de script qui ressemble à un chemin et n'atteint rien (un script contient des centaines de chaînes de ce genre, répétées pour chaque page qui l'inclut : le bruit couvrirait les vrais trous). Faire du fichier `.js` un nœud `template` et lier les pages à lui (un type de nœud et de lien de plus, donc une version d'ontologie, alors que la page qui appelle est ce que le consultant cherche). Un interpréteur JavaScript pour les URL assemblées par plusieurs variables (hors de portée du lecteur, qui ne devine pas). Évaluer les concaténations de constantes Java (`A + "/x"`) : l'index ne garde que les constantes à un seul littéral. Garder l'ancienne règle `<nom>_default` en second essai (elle n'est pas celle du chargeur du terrain).
- **Conséquence.** Une page qui inclut un script reçoit toutes ses URL, même celles d'un bloc qu'elle n'appelle pas : le lien est vrai pour le script, pas toujours pour la page. Un script inclus par un fragment appartient au fragment. Un script chargé par un autre script ou par une taglib n'est pas suivi. Le parcours des `.js` ajoute une lecture de fichier par script hors bibliothèque ; le résumé de `parse` et les `ignored` du lot disent combien. L'en-tête de périmètre ne dit plus que les `.js` ne sont pas lus. La fixture passe de 150 à 164 éléments de delta (trois routes Spring, trois `code_implements`, trois `renders`, quatre `calls_ajax`, un gabarit) ; les comptes de `scan.test.ts` et `cli.test.ts` suivent. Le correctif de repli change le comportement pour un nom qui contient un `_` : `a_b.vt` cherche `a_default.vt`.
## 20.5 Moteur de transactions : étapes directes et actions planifiées

- **Décision.** (attention) Dans une liste de wrappers, un élément qui n'a pas la propriété du wrapper (`wrapper.property`) est l'étape elle-même : genre `step`, ordre = position dans la liste, compté dans `beans.direct_steps` (ligne `beans` du journal). Sa clé vient de son `id`, sinon de sa propriété `key_property`, sinon de son premier nom (`name_properties`), sinon du nom de sa classe ; un élément référencé par `ref` garde son id de bean comme toute étape partagée. Ses dépendances et ses drapeaux se lisent sur l'étape elle-même (`dependencies_property`, `flag_properties`) ; l'attribut `wrapper_key` n'est posé que si `key_property` est présente. Nouveau champ de profil `planned_actions: {file, map_property?, class_prefixes}` : `file` (chemin relatif à `CODEBASE`) est un XML de registre ; la carte est la propriété `map_property` d'un bean (carte en ligne, ou `ref` vers une `util:map`), sinon la première `util:map` ou `map` du fichier. Chaque `entry` (clé en attribut `key` ou en `<key><value>` ; valeur en attribut `value`, `<value>`, bean interne ou `value-ref` / `<ref bean>`) devient un nœud `action` d'attributs `kind: planned`, `code` (la clé de la carte), `class`, `declared_in`, `line`, avec un `code_implements` depuis la classe (même résolution que les autres beans : une classe absente du graphe technique est un manque déclaré). `class_prefixes` ne garde que les entrées dont le nom simple de classe commence par l'un d'eux (vide : toutes). Les entrées écartées ou incomplètes, un fichier illisible et une carte introuvable sont comptés dans `ignored`, jamais une erreur. Le décompte figure dans la ligne `beans` (`N planned actions`).
- **Pourquoi.** Sur le terrain, 32 des 587 étapes d'un moteur sont déclarées sans wrapper et 123 actions planifiées (code vers classe) vivent dans un registre XML que des traitements batch exécutent après une transaction : sans ces deux lectures, 155 éléments manquent au graphe. Le catalogue impose qu'une action soit tenue par une transaction, une étape ou une action (contrainte `parts_are_held`) et qu'une transaction tienne au moins une partie : les actions planifiées sont donc portées par une étape synthétique `planned` (`step:planned-actions/planned`) d'une transaction synthétique `planned-actions` (`transaction:planned-actions`), déclarées dans le fichier de registre et marquées `synthetic: true`. Les clés des actions sont `action:planned-actions/planned/<code>` (`~n` si un code se répète). Aucune version d'ontologie nouvelle : `transaction_engine@1.0.0` accepte `kind` et `code` comme attributs libres, comme `wrapper_key`.
- **Alternatives rejetées.** Ajouter un type de nœud ou une classe de lien « planifiée » (version d'ontologie, mécanisme au noyau). Laisser les actions planifiées sans conteneur (elles violeraient `parts_are_held` et la contrainte des transactions). Une transaction synthétique par action (bruit). Ne garder que les entrées dont la valeur est un nom de classe en attribut (le registre du terrain peut utiliser des beans internes ou des références).
- **Conséquence.** Le graphe d'une application avec registre contient une transaction et une étape qui n'existent pas dans le XML : elles n'ont ni classe (`class` est vide) ni `code_implements`, donc la contrainte `beans_are_implemented` les signale ; c'est voulu et se lit à `synthetic: true`. Une entrée dont la classe n'est pas dans le dépôt devient un manque `unresolved_reference` comme un bean ordinaire. Le registre n'est lu que si le profil le nomme ; sans `planned_actions`, rien ne change.
## 20.6 `SUBMIT_EXCLUDE_DIRS` : l'exclusion se fait à la soumission, sur l'index lu en entier (attention)

- **Décision.** `producers/codegraph` lit `SUBMIT_EXCLUDE_DIRS` (liste séparée par des virgules). Un nom seul (`test`) désigne un répertoire de ce nom à n'importe quelle profondeur ; une entrée avec un `/` (`tools/gen`) est un préfixe depuis la racine du code. Le nom d'un fichier n'est jamais pris pour un répertoire. La commande `submit` écarte les fichiers concernés, leurs symboles, leurs arêtes et leurs références non résolues. Une arête d'un symbole conservé vers un symbole écarté devient une référence non résolue `unresolved_<genre>` de raison `missing_source`, vers un nœud-lacune par fichier écarté (`unresolved:excluded:<chemin>`) ; le chemin écarté est dans `hint` (attribut libre du lien et du nœud) et dans le détail de la lacune. Les nombres de fichiers, de symboles et d'arêtes écartés (et d'arêtes converties) sont écrits dans le journal, dans la note de la preuve `run` et dans le périmètre de l'en-tête (`excludes`, `covers`). Le lanceur lit `KANOPAI_SUBMIT_EXCLUDE_DIRS` dans `config/kanopai.env` (vide par défaut, documenté dans le modèle du fichier et dans `README-FIRST`) et le passe à `submit` ; une variable `SUBMIT_EXCLUDE_DIRS` de l'environnement l'emporte.
- **Pourquoi.** L'index du poste contient 2 515 fichiers de tests, 794 d'outils et 12 de livraison ; l'adoption compare la liste de fichiers de l'index à la copie, donc on ne peut pas l'élaguer avant. Appliquer l'exclusion à la soumission laisse l'index intact et l'adoption valide. Convertir les arêtes plutôt que les supprimer garde la trace qu'un appel existe vers du code écarté, au lieu d'un trou silencieux. `GapDeclaration` n'a pas de champ `hint` et le noyau ne change pas : le chemin est donc un attribut libre, comme les autres enrichissements de ce producteur.
- **Alternatives rejetées.** Exclure à l'indexation ou dans la liste de CodeGraph (casse l'adoption, c'est le problème de départ). Supprimer les arêtes vers le code écarté sans trace (le graphe paraîtrait complet). Un nœud-lacune par symbole écarté (des milliers de nœuds pour une information de fichier). Ajouter `hint` à `GapDeclaration` (changement du noyau).
- **Conséquence.** Le `snapshot` de l'en-tête ne couvre que les fichiers conservés : une autre exclusion donne un autre `run_id`. `meta.counts` (journal et note de preuve) restent les nombres de l'index entier, et les nombres écartés sont donnés à côté. Une référence non résolue dont tous les appelants sont écartés disparaît ; un nom commun à des symboles conservés et écartés ne compte que les conservés. Un nom déclaré seulement dans un fichier écarté reste « déclaré dans le dépôt » pour la raison des lacunes (`unresolved_target`). La commande `index` ignore la variable. Tests sur un petit index synthétique dans `producers/codegraph/test/mapping.test.ts`, lanceur dans `scripts/package/test/launcher.test.ts`.

# Partie 21. Démonstrateur EIL : le parcours « modifier une règle métier » sur le jouet (2026-10-21)

Le product owner a décidé le 2026-10-21 un démonstrateur à partir d'une note de cadrage interne (`docs/EIL-DEMO-BRIEF.md`) : une question guide, « je dois modifier cette règle métier, où intervient-elle et que faut-il modifier ou retester ? », et trois restitutions (analyse d'impact, diagramme Mermaid ciblé, cahier de recettes). Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 21.1 Les vues `view:rule_perimeter` et `view:rule_map` : deux sauts autour d'une règle, sur les liens de la décision 1 du brief (attention)

- **Décision.** Deux vues de plus dans `compose/config/seed-views.ndjson` (dernières lignes ; 13 vues au total), portée `anchor`, paramètres `application:anchor` et `rule:string`. (1) *Résolution de la règle* : la clé naturelle est cherchée par l'index unique `Node(graph_id, natural_key)` dans tous les graphes de ontologie fonctionnelle, process, web_ui, moteur de transactions, accès aux données, technique ou base de données dont la portée contient l'application (même motif que `view:datum_whereabouts`, sans indication d'index : ce motif a déjà un plan validé sur le hub). La règle peut donc être un `functional/business_rule`, un `transaction_engine/check` ou une `process/task`. Une règle que le hub ne contient nulle part donne zéro ligne, pas une erreur : c'est la skill qui la déclare `unresolved_reference`. (2) *Deux sauts, deux sens*, sur les relations des classes `IMPLEMENTS`, `DEPENDS_ON`, `CONTAINS` et `CONCERNS` (le magasin nomme une relation par sa classe), filtrées sur `link_type` dans la requête : `realizes_rule`, `code_implements`, `uses_data`, `concerns`, `implemented_by`, `ui_realizes`, `engine_realizes`, `contains`, `has_step`, `has_check`, `depends_on`, `embedded_sql`, `row_mapping`, `calls_code`, `renders`, `navigates`, `submits_to`. Les liens et les voisins doivent appartenir aux graphes de l'application. (3) *`contains` et `depends_on` du brief* : aucun type de lien ne porte ces deux noms dans les ontologies de champ (ce sont des classes) ; j'ai pris les types concrets qu'ils recouvrent dans le parcours : `has_step` et `has_check` (une étape et ses contrôles, classe `contains`), `embedded_sql` et `row_mapping` (le code qui lit une colonne, classe `depends_on`), et gardé `contains` et `depends_on` littéraux pour le graphe technique et d'éventuelles ontologies futures. (4) *Sorties* : `view:rule_perimeter` (table) rend une ligne par élément atteint, avec `hops` (le plus court), `via` (le type du lien au plus court), `graph`, `type`, `key`, `label`, `status`, `confidence`, triées par sauts, graphe, clé, 500 lignes au plus (les voisins du premier saut sont limités à 200, les lignes du second à 3 000 avant agrégation). `view:rule_map` (map) rend les colonnes `rule`, `link`, `element`, `link_2`, `neighbour` (nœuds et relations, comme `view:initiative_impact_perimeter`, que le frontend et l'export Mermaid lisent sans changement) : au plus 60 éléments au premier saut et 200 lignes, donc la carte reste sous les 200 nœuds du noyau ; le dépassement est signalé par `truncated`. (5) Deux lignes dans `docs/READ-LAYER.md`, la validation de `seed-views.test.ts`, les plans écrits à la main et les exécutions sur faux magasin de `run-view.test.ts` (une règle atteinte par un écran, un contrôle, une méthode et une colonne).
- **Pourquoi.** Les deuxième et troisième étapes du parcours (les composants et les données, les dépendances utiles) deviennent deux appels, sans changement d'ontologie ni de noyau. La règle peut venir de trois graphes selon la façon dont le client la nomme (un document, un contrôle du moteur, une tâche), d'où la recherche dans tous les graphes de l'application.
- **Alternatives rejetées.** Un chemin de longueur variable `*1..2` : il ne dit pas à quel saut ni par quel lien un élément est atteint, et la règle 3 de `READ-LAYER.md` interdit les motifs non bornés. Suivre aussi les appels de méthode (`calls`) : un saut sur un symbole très appelé ramène des dizaines de voisins d'utilité (journal, conversions) et noie la règle ; le chemin utile à la question (l'écran, le point d'entrée, la méthode, la colonne) passe déjà par les liens ci-dessus ; à rouvrir si un parcours veut « qui appelle cette méthode ». Une indication `USING INDEX SEEK` sur la règle : le motif sans indication est celui de `view:datum_whereabouts`, déjà exécuté sur le hub, et une indication qui échoue à se planifier refuserait la vue entière.
- **Conséquence.** (a) Les plans des tests sont écrits à la main : le premier `EXPLAIN` sur un hub avec le jouet confirmera qu'ils partent de la partition (l'orchestrateur le vérifie à la répétition). (b) Au-delà de deux sauts rien n'est lu : l'écran de la règle est à un saut par `realizes_rule`, la méthode à un saut par `code_implements`, la colonne à un saut par `uses_data`, les points d'entrée qui atteignent la méthode à deux sauts par `code_implements` du graphe web_ui, et la classe d'un contrôle du moteur à deux sauts ; un appelant de la méthode (lien `calls`) n'est pas suivi. (c) Un graphe dont la portée n'inclut pas l'application (la plateforme d'un monorepo) n'est pas lu : lancer la vue sur l'ancre de la plateforme pour ses éléments.
Le product owner a décidé le 2026-10-21 trois paquets indépendants (`docs/EIL-DEMO-BRIEF.md`) : les vues de périmètre d'une règle, la spécification du jouet avec son graphe fonctionnel et le skill `kanopai-impact`, puis le paquet Mermaid et la page Parcours. Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 21.2 La spécification du jouet, son delta fonctionnel et le skill `kanopai-impact` (attention)

- **Décision.**
  1. *La spécification* `fixtures/toy-webapp/spec/SPEC-TOY.md` (anglais, référence `SPEC-TOY`, version 1.0) : trois écrans (« Open orders », « Order details », « Edit an order », les titres des pages du jouet), deux traitements (`ORDER_CREATE` et `ORDER_CANCEL`) et quatre règles : §3.1 annuler seulement une commande ouverte et non facturée, §3.2 refuser un client au-dessus de sa limite de crédit, §3.3 montant strictement positif, §3.4 seules les commandes ouvertes sont listées. Les sections sont numérotées sur trois niveaux, chaque exigence (`TOY-CAN-010`, `TOY-CRD-010`...) étant sous son propre titre (§3.1.1, §3.2.1), pour que des citations comme « §3.1.2, TOY-CAN-020 » pointent un titre qui existe. Les deux traitements sont les transactions du moteur du jouet (`ORDER_CREATE`, `ORDER_CANCEL` sont leurs codes dans `engine/order-transactions.xml`), de genre `other` : le jouet n'a pas de traitement batch.
  2. *Le delta* `fixtures/toy-webapp/spec/functional-toyapp.ndjson` (102 éléments : 24 nœuds et 78 liens ; graphe `functional/toyapp`, portée `application:toyapp`, périmètre complet) tel qu'un agent le ferait avec `producers/functional` : le document avec son sha256 (un test le recalcule), le module `Orders`, trois écrans, deux traitements, quatre règles, onze exigences, `document_part`, `module_member`, `rule_derives_from`, `realizes_rule` (écrans et traitements vers les règles), `launches` (écran vers traitement), `code_implements` (quinze liens, du graphe technique vers les écrans, traitements et règles), `uses_data` (onze, vers les colonnes de `database/toyapp`) et `concerns`. Chaque élément porte une preuve `document` qui cite la section et l'identifiant d'exigence ; les liens vers le code et les colonnes y ajoutent une preuve `inference` qui dit quelle recherche les a trouvés. Deux lacunes déclarées, les deux choses que la spécification nomme et que le jouet n'a pas : la colonne `ORDERS.INVOICED_AT` (§3.1.2, point ouvert 5.1) et la classe de contrôle `OrderOpenCheck` (point ouvert 5.2), chacune un `unresolved_reference` et un lien de raison `unresolved_target`.
  3. *Le lien de la règle d'annulation avec le moteur* : `code_implements` n'accepte pas un nœud de `transaction_engine` comme source ; la règle §3.1 atteint donc le contrôle du moteur par sa classe, `CustomerActiveCheck` (exigence §3.1.3 : l'annulation relance l'étape de validation de la commande, donc le client doit être actif). Le moteur relie cette classe à son contrôle `check:validateOrderStep/CustomerActiveCheck` : la règle voit le contrôle à deux sauts. Les deux autres règles de création sont liées de la même façon à `CreditLimitCheck` et `AmountPositiveCheck`.
  4. *Le test* `producers/functional/test/toy-spec.test.ts` valide chaque élément contre le catalogue (la validation d'élément du noyau, comme `sample.test.ts` ; la validation d'extrémités du hub complet n'est pas rejouée : ce test n'a pas de hub) et vérifie ce que le catalogue ne peut pas : le fichier est lu par l'interface en ligne de commande du producteur, le sha256 est celui du fichier, chaque citation désigne une section et un identifiant d'exigence que la spécification contient, chaque clé du graphe technique existe dans le graphe en mémoire des tests du jouet, chaque colonne existe dans `db/schema.sql`, un lien est une lacune exactement quand une de ses extrémités en est une, et les deux lacunes sont bien absentes du jouet.
  5. *Le skill* `skills/kanopai-impact/SKILL.md` (et sa ligne dans `skills/README.md`, qui passe à onze skills) : lecture du hub, recherche de l'élément à partir des mots du client, les deux vues `view:rule_perimeter` et `view:rule_map`, lecture des lignes, les trois livrables avec leur structure Markdown exacte (`IMPACT.md`, `DEPENDENCIES.md`, `TEST-BOOK.md`), la règle de conversion en Mermaid, les cas où il faut s'arrêter et demander.
  6. *« À modifier » ou « seulement atteint » se décide sur la ligne, pas au jugement* : à modifier, ce sont les lignes à un saut dont le lien est `realizes_rule`, `code_implements`, `implemented_by`, `ui_realizes`, `engine_realizes` ou `uses_data`, et celles à deux sauts par `code_implements`, `implemented_by`, `ui_realizes` ou `engine_realizes` (la même règle vue d'un autre graphe, par exemple le bean du contrôle d'une classe) ; tout le reste à deux sauts, ainsi que `contains`, `depends_on`, `calls_code`, `renders`, `navigates` et `submits_to` à un saut, est seulement atteint et se retestera. Les lignes `concerns` sont les sources, pas des éléments à modifier.
  7. *Le diagramme se construit à partir de `view:rule_map` seulement* : la table du périmètre dit par quel lien chaque élément a été atteint, pas depuis quel élément ; seule la carte a les extrémités de chaque lien. La règle de conversion écrite dans le skill reprend celle de `packages/mermaid` (identifiant `n_` plus la clé en minuscules, libellé « type: label », une classe par type, une arête par lien étiquetée par son type, la règle surlignée, ordre fixe) ; si les deux diffèrent, le paquet l'emporte, et le skill le dit.
- **Pourquoi.** Le niveau 4 de la note demande des règles qui viennent d'un document, pas seulement du moteur : le jouet n'en avait aucune. La règle d'annulation est celle de la question de départ, il lui faut donc un écran, un traitement, une méthode de service, un contrôle du moteur, une colonne et, pour que la démonstration montre aussi un trou, une chose que la spécification nomme et que le code n'a pas. Les preuves du delta sont de la famille `document` (plafond : hypothèse) : c'est le niveau honnête d'un agent qui n'a pas encore vérifié dans le code, et l'élévation les fera monter. Fixer dans le skill la répartition « à modifier » et « seulement atteint » rend les deux analyses d'une même règle comparables d'un agent à l'autre.
- **Alternatives rejetées.** Ajouter une classe `OrderOpenCheck` et un contrôle d'ouverture au jouet : trois producteurs et le graphe technique des tests comptent les classes, les beans et les contrôles du jouet, ce serait des dizaines de nombres à changer pour un besoin que la lacune couvre mieux (la démonstration y gagne un cas d'écart). Des traitements batch (le jouet n'en a pas : `ArchiveOrderJob` n'est jamais lancé par une transaction). Un lien direct de la règle vers le nœud du contrôle dans `transaction_engine` : `code_implements` ne l'accepte pas, et ajouter un type de lien est un changement d'ontologie, donc un mécanisme au noyau. Dessiner le diagramme à partir de la table : il faudrait deviner l'origine de chaque ligne à deux sauts. Laisser le skill estimer ce qui est « à changer » : deux agents donneraient deux analyses.
- **Conséquence.** (a) Pour charger le delta sur un hub : `KANOPAI_API_KEY=<clé de l'agent, ou du principal functional du zip> ON_BEHALF_OF=operator node producers/functional/src/main.ts submit fixtures/toy-webapp/spec/functional-toyapp.ndjson` ; le principal `functional-pilot` de la pile de développement n'écrit que `functional/pilot`, et `agent` (qui écrit `functional/*`) convient ; le zip a déjà `functional` dans sa liste de producteurs et un principal `functional` qui écrit `functional/*`. Le graphe `technical/toyapp` et `database/toyapp` doivent exister pour que les liens vers le code et les colonnes aient des extrémités ; sinon `validate` signale des extrémités de lien inexistantes ; c'est à l'orchestrateur de charger ces graphes d'abord. (b) Les liens `code_implements` du delta sont au niveau `hypothesis` tant que le skill d'élévation n'a pas déposé de preuve `code` sur les méthodes citées ; la règle d'annulation et `view:rule_perimeter` fonctionnent à ce niveau. (c) Le jouet exécute en plus, dans `ORDER_CANCEL`, les contrôles de limite de crédit et de montant (le bean `validateOrderStep` est partagé), ce que la spécification ne dit pas de l'annulation : l'écart n'est pas déclaré dans le delta (la spécification se tait, elle ne contredit pas) ; une lecture du moteur par l'élévation ou un atelier le fera remonter. (d) Les nombres du jouet que d'autres tests lisent (fichiers de la fixture) n'ont pas bougé : les nouveaux fichiers sont un `.md` et un `.ndjson` sous `spec/`, qu'aucun lecteur ne parcourt. (e) Le skill est générique : il ne cite que des noms du jouet dans ses exemples, comme les autres skills ; les livrables d'un vrai client restent dans le dossier du projet.
## 21.3 `@kanopai/mermaid`, l'action « Mermaid » des vues et la page d'entrée « Parcours » (attention)

- **Décision.** (1) `packages/mermaid` (`@kanopai/mermaid`, sans dépendance) exporte `toMermaid(résultat, { highlight? })` : un `flowchart LR`, un nœud par élément (identifiant `n_` + clé naturelle réduite en minuscules, chiffres et `_`, suffixe `_2` en cas de collision ; libellé `type : libellé` entre guillemets avec `#`, `"`, `<`, `>`, `&` et les sauts de ligne écrits en codes d'entité Mermaid), une classe par type d'élément (`rule`, `screen`, `entry_point`, `transaction`, `step`, `check`, `code`, `table`, `column`, `other`) avec une ligne `classDef` chacune et une ligne `class` par classe utilisée, une arête par lien étiquetée du type du lien, la clé mise en avant portée par la classe `highlight`. Ordre fixe (nœuds par clé naturelle, arêtes par extrémités puis type) : le même résultat donne le même texte. L'entrée est celle de l'écran Vues : les lignes d'une vue `paths` (les cellules portent les références d'éléments) et/ou les nœuds et liens d'une vue `map`, réunis sans doublon. Un lien dont une extrémité n'est pas parmi les nœuds du résultat est omis (Mermaid créerait un nœud nu). Les types `business_rule`, `method`, `class`, etc. se rangent dans ces classes par une table fixe, tout le reste dans `other`. (2) Sur l'écran Vues, un bouton « Mermaid » à côté de l'export CSV, sur les résultats `paths` et `map` : il ouvre un panneau avec le texte dans un `<pre>`, le copie dans le presse-papiers quand le navigateur le permet, et un bouton « Copier » le refait en disant si la copie a été refusée. Quand la vue a un paramètre `rule`, il est la clé mise en avant. (3) La page « Parcours » (`/parcours`, `PATHS.journeys`, première entrée de la barre latérale) : quatre cartes (comprendre une application ; dépendances et impacts ; règles métier ; croiser technique et fonctionnel), trois à cinq étapes ordonnées chacune, chaque étape un lien vers un écran existant (l'explorateur, une vue avec `application` préremplie, la vue `task_code_paths` avec le graphe `process/<application>`, le graphe de processus, la file) et une ligne « Ce que vous verrez ». Les liens suivent l'application choisie dans la barre latérale ; sans application, ils n'ont pas de paramètre.
- **Pourquoi.** Le brief veut un diagramme ciblé que l'on colle ailleurs (document, wiki), produit à partir de ce que l'écran a déjà lu, et une porte d'entrée qui présente les parcours sans exiger de connaître les écrans. Un texte Mermaid se versionne, se relit et se rend sans le hub ; le même rendu doit sortir de l'écran et du skill `kanopai-impact`, donc la règle est dans un paquet partagé et testé, pas dans le composant. Aucun appel nouveau au hub : la page Parcours ne lit que la liste des applications que la barre latérale lit déjà.
- **Alternatives rejetées.** Dessiner le Mermaid dans la page avec la bibliothèque `mermaid` (une dépendance lourde et un chunk de plus dans un zip du terrain qui ne peut pas ajouter de paquets) : le panneau montre le texte, et le diagramme se rend dans l'outil où on le colle. Une forme par type de nœud (`{{ }}`, `[( )]`) à la place des classes : les classes se recolorent d'un `classDef`, les formes ne se lisent pas bien en noir et blanc. Ne tracer que les liens dont les deux nœuds sont dans les 200 premiers et créer des nœuds nus pour les autres (un diagramme qui ment sur ce qui est borné). Une page Parcours qui lit le hub pour griser les étapes sans données (un état à maintenir ; les vues disent déjà qu'elles ne renvoient aucune ligne). Mettre Parcours à la racine `/` à la place de la file (la file est le point d'entrée des validateurs, et un test et des habitudes en dépendent).
- **Conséquence.** (a) Les vues `view:rule_perimeter` et `view:rule_map` ne sont pas encore au hub dans cette branche : les liens de Parcours vers elles s'ouvrent sur « la vue n'a pas pu être lue » tant que le paquet des vues n'est pas fusionné ; les tests du frontend ne lisent pas ces vues. (b) Le graphe d'un processus est supposé s'appeler `process/<nom de l'application>` (la convention du producteur de processus), ce que la page n'a pas lu : sur un hub qui nomme autrement ses graphes, le lien de l'étape « chemins tâche, code, table » arrive sur un formulaire dont le graphe est à choisir. (c) La copie dans le presse-papiers n'existe qu'en contexte sécurisé (https ou localhost) : sur un hub servi en `http` à une autre adresse, le panneau dit « Copie impossible » et le texte reste à sélectionner. (d) `frontend` dépend maintenant de `@kanopai/mermaid` (lien de l'espace de travail, `pnpm-lock.yaml` mis à jour) ; le skill `kanopai-impact` doit répéter la règle du `README` du paquet.

# Partie 22. Démonstrateur EIL : Apache OFBiz lu par des lecteurs de démonstration (2026-10-21)

## 22.2 `demo/ofbiz/entity-model` : le modèle d'entités d'OFBiz lu en `database@1.1.0` (attention)

- **Décision.**
  1. *Le paquet* `demo/ofbiz/entity-model` (`@kanopai/demo-ofbiz-entity-model`, CLI `parse | submit | run [fichier delta]`) découvre les composants (`ofbiz-component.xml` sous `applications/`, `framework/` et `plugins/`, un niveau de profondeur : ni les gabarits ni les ressources de test), lit chaque `entity-resource type="model"`, replie les `extend-entity` dans l'entité, et écrit le graphe `database/ofbiz` (portée `application:ofbiz` et `repository:ofbiz`, `replace_scope: graph`). Il réutilise `@kanopai/producer-database` comme bibliothèque (client MCP, envoi par morceaux, attente de l'instruction, lecture du fichier delta) et n'en modifie rien. Il n'est pas dans le zip du terrain.
  2. *Les clés gardent les noms d'OFBiz* : `table:OrderHeader`, `column:OrderHeader.orderId`, `view:OrderHeaderAndItems`. Le motif des clés de l'ontologie accepte la casse mixte ; les noms SQL qu'OFBiz en déduit (`ORDER_HEADER`, `ORDER_ID`, ou `table-name` et `col-name` quand ils sont écrits) sont l'attribut `sql_name`. Le lecteur d'accès aux données (paquet 5) et l'agent du parcours commande-encaissement retrouvent donc une entité par le nom que le code Java, les écrans et les services écrivent. Le schéma est le nœud `schema:OFBIZ` (`SCHEMA_OWNER`).
  3. *Attributs* : `table` porte `package_name`, `title`, `component` (le composant qui déclare l'entité, par exemple `datamodel`), `sql_name`, `primary_key_columns`, `extended_by` ; `column` porte les attributs de l'ontologie (`data_type`, `data_length`, `data_precision`, `data_scale`, `type_text` d'après `fieldtypepostgres.xml`, `nullable`, `in_primary_key`, `position`, `defined_by`, `source_file`, `start_line`) et `logical_type`, `sql_name`. Le brief disait `type` pour le type logique : `type` est un nom réservé du noyau (`RESERVED_PROPERTIES`), l'attribut s'appelle donc `logical_type`. Un type logique absent du fichier de types garde son nom dans `data_type` et `logical_type`, sans `type_text`, et le journal le compte par type.
  4. *Les relations* : une relation `one` donne un lien `column_references` par `key-map` (`basis: foreign_key`, `constraint_name` le `fk-name`) avec une preuve `tool` ; une relation `one-nofk` donne le même lien avec `basis: naming_convention` et une preuve `inference` (la relation est déclarée dans le modèle mais aucune contrainte ne la garantit, ce que l'ontologie dit du seul autre cas) ; les deux portent `relation_type` et `relation_title`. Un `key-map` sans `rel-field-name` vise le champ de même nom, une relation sans `key-map` la clé primaire de l'entité liée. Une paire de colonnes déclarée deux fois est écrite une fois (la clé étrangère l'emporte). Les relations `many` ne sont pas écrites : elles sont comptées.
  5. *Les lacunes* : une entité nommée par une relation, un `extend-entity` ou une vue et définie nulle part devient un `table` en lacune `unresolved_target` (le nom est gardé, le détail dit qui la nomme et où), son champ visé une `column` en lacune sous elle, et le lien déclare la lacune sur lui-même (`link_target_resolved_or_gap`). Un champ qu'une relation ou une clé primaire nomme et que l'entité n'a pas est une colonne en lacune sous l'entité. Une entité déclarée deux fois : la première est gardée et la seconde comptée.
  6. *Les vues* : une `view-entity` est un `view` ; chaque `alias` est une colonne (`defined_by: view_select`), chaque `alias-all` est développé en colonnes (moins les `exclude`, avec le `prefix`, un alias explicite l'emportant) en lisant les champs de l'entité membre ou les colonnes d'une autre vue ; un alias simple a un lien `derived_column` vers la colonne du membre, un alias à `function` ou `complex-alias` n'en a pas (attributs `function`, `complex`) ; un lien `references` par entité membre (`occurrences`, `first_line`, `sites`, `usages: [select]`) ; les `view-link` sont l'attribut `joins`, les membres l'attribut `members`.
  7. *Les preuves* : chaque nœud et chaque lien porte une preuve en ligne `{family, target: {uri}, citation: "<fichier>:<ligne>"}` ; la ligne est celle de la déclaration (l'entité, le champ, le `key-map`, l'`alias`, le `member-entity`). La famille est `tool` (une lecture déterministe, comme le lecteur de DDL), `inference` pour les `one-nofk`.
  8. *Les tests* (`demo/ofbiz/entity-model/test`) valident le delta de la fixture `fixtures/toy-ofbiz` (trois entités, un `extend-entity`, une vue, une relation vers une entité absente, un type inconnu) avec les règles du noyau (en-tête, éléments, extrémités de liens, lacunes déclarées sur les liens), vérifient les nombres, le repli, la lacune et le CLI contre un faux serveur MCP, et, quand `OFBIZ_CODEBASE` (ou `codebases/ofbiz`) existe, valident de la même façon le delta du vrai clone.
- **Pourquoi.** Dans OFBiz le modèle d'entités est la base de données : il n'y a pas de DDL, donc le lecteur de DDL ne sert pas, et l'ontologie `database` convient telle quelle. Garder les noms d'OFBiz dans les clés évite que chaque lecteur recalcule la traduction vers `ORDER_HEADER` pour retrouver une entité ; l'attribut `sql_name` garde la traduction pour qui en a besoin. Sur le clone mesuré le 2026-10-21 (`release24.09`, commit `a12cafc`), le lecteur lit 25 composants (13 ont un modèle), 23 fichiers, 852 entités, 268 vues, 5 543 champs dont 25 d'`extend-entity` (13 repliés, aucun sans cible), 1 936 relations `one`, 237 `one-nofk`, 193 `many`, soit 2 468 liens `column_references` ; 7 452 colonnes de vues (6 057 issues d'`alias-all`), 735 liens `references`, 7 395 `derived_column` ; 38 829 éléments (14 116 nœuds, 24 713 liens), un fichier de 20 Mo, en 0,2 s ; tous les types logiques sont dans `fieldtypepostgres.xml` et aucune lacune n'apparaît : le modèle d'OFBiz est fermé. La lacune existe pour un modèle partiel (un composant retiré, un greffon) et n'est exercée que par la fixture.
- **Alternatives rejetées.** Écrire les relations `many` : sur le clone, 190 des 193 n'ont aucune relation `one` inverse, ce sont des jointures sur un nom de champ commun et non des clés étrangères ; les écrire inventerait des contraintes. Des clés en majuscules traduites (`table:ORDER_HEADER`) : tout lecteur du code devrait rejouer la traduction, y compris pour les `table-name` explicites, et les citations du code Java (`"OrderHeader"`) ne se retrouveraient plus. Des nœuds `sql_file` et des liens `defines` vers les fichiers XML : `sql_file` exige un encodage et décrit des scripts SQL, la source de chaque élément est déjà dans `source_file` et `start_line` et dans la citation de sa preuve. Des preuves de famille `configuration`, comme le brief le disait : le principal `ddl` du zip ne dépose que `tool` et `inference`, et une preuve `configuration` qui ne cite pas un nœud est rabaissée en `inference` (plafond hypothèse) alors que la lecture est déterministe ; `tool` est le niveau honnête. Un attribut `type` : réservé.
- **Conséquence.** (a) Pour charger sur le hub de démonstration : `CODEBASE=codebases/ofbiz APP=ofbiz KANOPAI_MCP_URL=<url du hub> KANOPAI_API_KEY=<clé du principal ddl> ON_BEHALF_OF=operator node demo/ofbiz/entity-model/src/main.ts run` ; les ancres `application:ofbiz` et `repository:ofbiz` doivent exister (le paquet de chargement les crée), le principal doit écrire `database/ofbiz` (`database/*` dans le zip) et, si le hub demande une revue, le CLI sort avec le code 3 (`pending_review`) et un steward approuve. (b) Le graphe est remplacé en entier à chaque exécution (`replace_scope: graph`). (c) Les colonnes des vues sont de vraies `column` : les lecteurs qui ajoutent des liens `uses_data` ou `embedded_sql` peuvent viser `column:OrderHeaderAndItems.orderId` ; la clé de la colonne de base est dans le lien `derived_column`. (d) Les nombres ci-dessus (852 entités, 268 vues, 38 829 éléments) sont ceux du clone du 2026-10-21 ; ils changent avec la branche d'OFBiz. (e) `pnpm-lock.yaml` gagne l'entrée du paquet (deux dépendances d'espace de travail) ; `pnpm-workspace.yaml`, `tsconfig.json` et `vitest.config.ts` gagnent `demo/ofbiz/*` (une ligne chacun, identique dans les cinq paquets). (f) La fixture ajoute `fixtures/toy-ofbiz/framework/entity/fieldtype/fieldtypepostgres.xml` (hors de `applications/toy/` : le fichier de types est celui du composant `framework/entity` d'OFBiz, la fixture reprend son emplacement pour que la valeur par défaut `FIELD_TYPE_FILE` s'applique sans réglage).
Le product owner a décidé le 2026-10-21 un monolithe de taille réelle pour le démonstrateur : Apache OFBiz, lu par des lecteurs qui vivent sous `demo/ofbiz/` et n'entrent jamais dans le zip de terrain (`docs/OFBIZ-DEMO-BRIEF.md`). Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 22.1 `web_ui` 1.2.0 : les widgets d'un moteur de widgets et les requêtes d'un contrôleur frontal (attention)

- **Décision.** Une version mineure de `web_ui` (`catalog/web_ui/1.2.0.yaml`, brouillon identique `docs/proposals/web_ui-1.2.0.yaml`, proposition 16 dans `docs/proposals/README.md`), qui enrichit la 1.1.0 sans rien nommer d'après un produit. (1) Le moteur d'un `template` gagne `widget` : un écran, un formulaire, une grille ou un menu nommé d'un fichier XML de widgets, clé `template:<chemin>#<nom>`, avec deux attributs facultatifs, `widget_kind` (`screen`, `form`, `grid`, `menu`) et `widget_name`. (2) Le `kind` d'un `entry_point` gagne `controller_request` : une requête du fichier XML d'un contrôleur frontal, `http_method` `ANY`, `url` `<point de montage>/control/<uri>`, `handler` l'événement tel qu'écrit (`service:<nom>`, `java:<classe>::<méthode>`, `groovy:<chemin>`...). (3) `navigates` peut partir d'un `entry_point` (la réponse d'une requête qui mène à une autre requête). (4) `calls_code` peut aboutir à un `technical/file` (le script qu'une action de widget lance, quand le graphe technique en a le fichier). (5) Les descriptions de `template`, `entry_point` (et ses attributs `url`, `http_method`, `handler`, `declared_in`), `includes`, `navigates`, `submits_to`, `calls_code`, `renders`, `code_implements` et de la contrainte `entry_points_are_implemented` disent comment on lit des widgets et des requêtes de contrôleur. Les tests : le catalogue (`catalog.test.ts` attend 1.2.0 comme dernière version, copie identique au brouillon), `proposals.test.ts` (le brouillon rejoue `checkDraft`), `server/test/ontology/web-ui-widget.test.ts` (un widget et une requête de contrôleur sont acceptés en 1.2.0 et refusés en 1.1.0, les extrémités des deux liens, et « rien d'autre n'a changé »), et les comptes de publication du catalogue (24 versions au lieu de 23 dans `governance.test.ts` et `pipeline.test.ts`).
- **Pourquoi.** Les énumérations de la 1.1.0 ne savent dire ni un widget ni une requête de contrôleur sans mentir : un écran d'OFBiz n'est ni un JSP, ni du FreeMarker, ni du Velocity, et ses URL ne sont ni des servlets, ni des routes Spring, ni des opérations CXF. Les trois ajouts qui ne figuraient pas dans la décision du brief viennent de ce que le lecteur doit écrire : le brief demande « le genre (screen, form, grid, menu) en attribut », donc un attribut sur `template` (facultatif, aucun nœud existant ne change) ; il demande « `navigates` pour une réponse de type request », donc `navigates` doit pouvoir partir d'un point d'entrée ; il demande le fichier Groovy du graphe technique comme cible d'un script, donc `calls_code` doit pouvoir aboutir à un fichier.
- **Alternatives rejetées.** Une ontologie à part pour OFBiz : le brief veut un catalogue générique, qui est la seule pièce qui atteint le zip, et un second graphe de l'interface web casserait les vues et les parcours qui lisent `web_ui`. Dire un widget par `engine: freemarker` ou `jsp` : c'est un mensonge que la file de validation ne verrait pas. Coder le genre de widget dans la clé seulement : on ne pourrait plus filtrer les écrans des formulaires sans analyser la clé. Passer de `renders` à une réponse de requête vers une requête : `renders` va d'un point d'entrée à un template, la sémantique serait fausse. Écrire les scripts de widgets toujours comme des lacunes : la brique « fichier Groovy du graphe technique » existe, et une lacune là où il y a un nœud serait une perte. Une version majeure : une valeur de plus dans deux énumérations, deux attributs facultatifs et deux extrémités ne cassent aucun graphe existant.
- **Conséquence.** (a) Le catalogue est générique : le zip de terrain embarque la 1.2.0, ce qui est voulu ; le lecteur `producers/web-ui` du terrain continue d'écrire la 1.1.0 pour un nouveau graphe (la 1.2.0 est écrite par `demo/ofbiz/screens`, qui n'est pas dans le zip). (b) La proposition 16 n'est pas encore enregistrée : l'opérateur la propose sur le hub de démonstration (`propose` annonce « version déjà au catalogue », attendu), le steward l'instruit (`enrichment_of_existing`) et la décide, puis la ligne `proposal:` est ajoutée au fichier du catalogue et la clé à la table du `README` des propositions. (c) Un graphe `web_ui` déjà en 1.1.0 ou 1.0.0 passe en 1.2.0 par un remplacement relu par un steward (`ontology_version_change`). (d) La contrainte `entry_points_are_implemented` (comptée, pas bloquante) signalera les requêtes de contrôleur qui ne font que montrer une vue ou en appeler une autre : ce n'est pas un défaut, la description le dit.

## 22.3 `demo/ofbiz/screens` : les écrans et les requêtes d'OFBiz, lus par composant (attention)

- **Décision.** Un paquet de l'espace de travail `@kanopai/demo-ofbiz-screens` (`demo/ofbiz/screens/`, jamais dans le zip), qui lit pour les composants d'une ancre d'application les contrôleurs, les fichiers de widgets et les gabarits FreeMarker, et écrit un graphe `web_ui/<application>` en `web_ui@1.2.0`, remplacé en entier, de portée `application:<APP>` et `repository:ofbiz`. Le détail est dans son `README.md` ; les choix que le product owner voudra connaître : (1) *Sélection* : `APP` choisit les composants (`ofbiz-<composant>` pour `applications/`, `ofbiz-framework` pour `framework/`), `COMPONENTS` les remplace, `WEBAPP` restreint les applications web ; les fichiers `ofbiz-component.xml` des données de test (`src/test/`) et du squelette de composant (`@component-name@`) sont ignorés. (2) *Contrôleurs* : la requête d'un `controller.xml` est un point d'entrée ; les contrôleurs inclus (`<include location>`) sont lus, car une application web répond à toutes les requêtes des contrôleurs qu'elle inclut (la sienne l'emporte sur l'incluse) ; le contrôleur est celui de `controllerConfigURL` du `web.xml`. Une requête déclarée par un contrôleur inclus d'**un autre composant** (le contrôleur commun, celui de `content`) est un point d'entrée de l'application web, pour que les URL qui la nomment se résolvent, mais ce qu'elle montre et appelle est laissé au passage de ce composant : sans cela le graphe de `order` portait plus de 360 lacunes de vues, celles de `content` et du contrôleur commun. (3) *Widgets et lacunes entre composants* : un widget, un gabarit ou une requête d'un autre composant que ceux de la passe est une lacune `external_dependency` (« lu par la passe de cette application »), jamais un lien vers un graphe qui n'existe peut-être pas encore ; un composant de thèmes ou de plugins, que aucune ancre ne couvre, le dit. (4) *Emplacements* : `${parameters.X}` est résolu par le `context-param` de ce nom dans les `web.xml` du composant (le décorateur principal et le menu principal de chaque application : 62 des 508 liens d'inclusion de `order`), en **hypothèse** (preuve d'inférence : un autre `web.xml` pourrait montrer le widget) ; si plusieurs applications web du composant donnent une valeur, celle dont le contrôleur montre le fichier, sinon la première déclarée ; tout autre emplacement construit à l'exécution est une lacune, le nom gardé tel qu'écrit. (5) *Requêtes d'un fichier de widgets ou d'un gabarit* : le nom relatif est une requête des applications web du composant du fichier ; si plusieurs la connaissent (une application satellite inclut le contrôleur de la principale, `ap` et `ar` incluent celui de `accounting`), la première qui montre le fichier, sinon la première déclarée, en hypothèse ; le chemin absolu `/<montage>/control/<uri>` se résout par l'URL ; `request/vue` (`changeOrderStatus/orderview`) est la requête `changeOrderStatus` ; une expression de base d'URL devant un chemin absolu (`${baseUrl}/ordermgr/control/x`) est retirée. (6) *FreeMarker* : le lecteur de `producers/web-ui` est importé (`readTemplate`), pas copié ; il ne voit pas `action="<@ofbizUrl>x</@ofbizUrl>"` (un `<` dans la valeur de l'attribut) : le macro `ofbizUrl` (avec `controlPath`) est donc remplacé par l'URL qu'il porte avant la lecture, ce qui garde les numéros de ligne. (7) *Code* : un service se résout par sa définition (lue dans les `service-resource type="model"` de tous les composants) : moteur `java` vers la méthode du graphe technique (le chemin de la classe vient du chemin sous `src/main/java`, et si la traversée a coupé les symboles d'une très grande classe, la méthode est cherchée par sa clé) ; moteur `groovy` vers la méthode du fichier si le graphe en a une, sinon le nœud fichier, sinon une lacune `unsupported_format` ; `entity-auto`, `simple`, `group`, `interface` et les autres moteurs sont des lacunes `unsupported_format` qui disent pourquoi (pour `entity-auto`, l'entité). Un `<script location>` Groovy vers le nœud fichier du graphe technique quand il existe, sinon `unsupported_format` ; un script `.xml` (méthode simple) est `unsupported_format`. (8) *Vues non lues* : `screenfop`, `screencsv`, `screenxml`, `screenxls`, `screentext` (des documents, pas des pages), comme le brief, comptées ; le périmètre du graphe le dit, `coverage: partial`. (9) *Fixture* : `fixtures/toy-ofbiz/applications/toy/` (`ofbiz-component.xml` du contrat commun, deux écrans dont un décorateur, un formulaire à cible et cible alternative, un contrôleur de trois requêtes et deux vues, un `web.xml`, deux gabarits FreeMarker) ; les définitions de services, les sources Java et les scripts, qui sont d'autres zones de la fixture, sont écrits par les tests eux-mêmes dans une copie temporaire, pour que ces tests ne dépendent pas des autres paquets.
- **Pourquoi.** C'est ce que le brief décide pour les écrans et la navigation du monolithe, avec les mêmes gestes que `producers/web-ui` (un fichier lu exactement dit ce qu'il dit ; ce qui demande une supposition est marqué comme tel ; ce qui ne se résout pas est une lacune visible dans la file, jamais abandonnée). Les mesures sur le vrai OFBiz (graphe technique vide, donc sans les liens vers les méthodes) : `ofbiz-order` 772 requêtes (dont 392 déclarées par des contrôleurs inclus d'autres composants), 497 gabarits (222 écrans, 132 formulaires, 8 grilles, 13 menus, 122 FreeMarker), 3 161 éléments, 74 % des cibles de requêtes résolues, 201 lacunes, en 0,2 s ; `ofbiz-accounting` 1 737 requêtes, 802 gabarits, 6 232 éléments (trois applications web) ; `ofbiz-product` 4 794 éléments ; `ofbiz-party` 2 293 ; `ofbiz-framework` 1 598. Les passes ne dépendent pas les unes des autres : les graphes se chargent dans l'ordre que l'orchestrateur veut.
- **Alternatives rejetées.** Lire en plus les widgets des autres composants pour fermer les lacunes `external_dependency` : le graphe d'une application contiendrait la moitié des autres et la file montrerait chaque écran plusieurs fois. Lier directement vers un nœud d'un autre graphe `web_ui` : le lien échouerait si l'autre passe n'a pas eu lieu, et l'ontologie n'a pas de cible « template d'un autre graphe ». Ne pas suivre les contrôleurs inclus : les requêtes communes (`main`, connexion, recherches) manqueraient et leurs liens seraient des lacunes. Suivre aussi ce que montrent les requêtes incluses d'autres composants : plus de 360 lacunes de plus pour `order`, qui ne sont pas les siennes. Deviner l'application web d'un lien partagé par la première déclarée sans le dire : c'est dit, en hypothèse, avec la raison dans la preuve. Une copie du lecteur FreeMarker : l'import fonctionne (`readTemplate` est exporté), une copie dériverait. Lire les `<field>` des formulaires (types de champs, listes déroulantes) : ce sont des détails d'interface sans lien du graphe.
- **Conséquence.** (a) Le paquet dépend de `@kanopai/producer-web-ui` (le lecteur FreeMarker), `@kanopai/producer-database` (le client, l'envoi par morceaux, la lecture d'un fichier de delta) et `@kanopai/producer-data-access/hub` (l'index technique) ; il ajoute un importeur à `pnpm-lock.yaml` (à regénérer à la fusion des cinq paquets) ; `pnpm-workspace.yaml`, `vitest.config.ts` et `tsconfig.json` gagnent les lignes `demo/ofbiz/*` communes. (b) Les nombres ci-dessus sont ceux d'un graphe technique vide : sur le hub, les liens `calls_code` et `code_implements` vers les méthodes Java s'ajoutent, et les scripts Groovy suivent si CodeGraph les a indexés (sinon les 110 scripts de `order` restent des lacunes `unsupported_format`, à mesurer au chargement). (c) Le principal `web-ui` du zip convient (`web_ui/*`, familles `tool` et `inference`) ; un graphe `web_ui/ofbiz-<composant>` est créé par la passe, avec ses ancres `application:ofbiz-<composant>` et `repository:ofbiz` (paquet 6). (d) Une application web qui n'a pas de `controller.xml` (images, ressources) est comptée, pas lue. (e) La variable `WEBAPP` est celle du brief ; ce qu'une application web exclue montrait devient des lacunes.
Le product owner a décidé le 2026-10-21 un monolithe de taille réelle pour le démonstrateur (`docs/OFBIZ-DEMO-BRIEF.md`) : des lecteurs de démonstration sous `demo/ofbiz/`, qui ne rejoignent pas le zip du terrain. Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 22.4 `demo/ofbiz/services` : les services et leurs règles ECA lus en `transaction_engine@1.0.0` (attention)

- **Décision.** (1) *Un graphe par application, les composants choisis par le nom de l'application* : `APP=ofbiz-<nom>` lit le composant `applications/<nom>`, `APP=ofbiz-framework` tous ceux de `framework/` ; `COMPONENTS` (noms séparés par des virgules) remplace ce choix. Une exécution écrit `transaction_engine/<APP>`, portée `application:<APP>` et `repository:ofbiz`, `replace_scope: graph`, classes résolues dans `technical/ofbiz`. (2) *Un service est une transaction* (`transaction:<nom>`, `code` le nom, `class` = `<location>::<invoke>`, sinon `<location>`, sinon le moteur, attributs `engine`, `auth`, `use_transaction`, `description`, `location`, `invoke`, `entities`, `invokes`, `component`) avec une seule étape `step:<nom>/invoke`. Les contrôles de l'étape sont un `check` par `permission-service`, par `required-permissions/check-permission` (62 dans le dépôt, au-delà du brief : ce sont des règles de sécurité) et par `implements`. Les `entities` viennent de `default-entity-name` et des `auto-attributes entity-name` (la plupart des services `entity-auto` ne portent que le premier) ; les services d'un `engine="group"` sont l'attribut `invokes`, sans `next_step`. (3) *Les ECA se rattachent au graphe du composant qui définit le service déclencheur*, où que la règle soit déclarée : 36 des 316 règles du dépôt sont déclarées dans un autre composant que leur déclencheur (le brief parlait des `secas.xml` « par composant »). Une exécution lit donc les fichiers ECA de tous les composants ; une règle dont le déclencheur est dans un autre graphe est comptée, pas écrite. Chaque action d'une règle est un nœud `action` (`class` et `operation` : le service appelé ; `event`, `mode`, `conditions` en texte, `run_on_error`, `run_as_user`, `persist`) tenu par l'étape du déclencheur, clé `action:<nom>/invoke/<service>` (`~n` si un même service revient). Un `next_step` va de l'étape du déclencheur à l'étape du service appelé quand les deux sont dans le graphe (`transactions` : la transaction ; `condition` : `<événement> <mode> when <conditions>`, plusieurs règles sur la même paire sont fusionnées) ; sinon seul le code de l'action nomme le service. (4) *Le code : la classe, pas la méthode.* `code_implements` de `transaction_engine@1.0.0` n'accepte comme source que `technical/class`, `technical/interface` ou `unresolved_reference` : pour un service `java`, le lien part de la classe du `location` (cherchée sous `src/main/java` des composants, puis dans le graphe technique) et la méthode `invoke` est dans les attributs du lien (`method`, et `method_key` quand le nœud technique existe). Une classe absente du dépôt (`external_dependency` hors `org.apache.ofbiz`, sinon `unresolved_target`) ou du graphe technique est une `unresolved_reference` et le lien une lacune déclarée. Un script Groovy est un fichier, pas une classe : lacune `unsupported_format` quand le graphe technique l'indexe comme fichier (un `class` du nom du script serait lié), `unresolved_target` sinon. Les moteurs `entity-auto`, `group`, `simple`, `interface` et autres n'ont aucun lien de code : comptés par moteur dans le journal. (5) *Preuves* : une preuve `tool` par élément, avec la citation `chemin:ligne` en ligne (pas de preuve partagée du catalogue de l'en-tête, qui ne peut pas citer). (6) *Un nom de service défini deux fois garde la première définition* (ordre du document, composants triés par répertoire) ; les autres sont comptées. (7) *Le test* : `fixtures/toy-ofbiz/applications/toy/` (`ofbiz-component.xml` commun, `servicedef/services.xml` : huit services de quatre moteurs, `servicedef/secas.xml` : trois règles), plus `src/main/java/org/apache/ofbiz/toy/service/ToyServices.java`, une classe sans lien avec les fichiers des autres paquets.
- **Pourquoi.** Les services et leurs règles ECA sont le moteur d'OFBiz : l'ordre « un service déclenche un autre service sur un événement » est ce que `next_step` et `has_action` disent déjà dans l'ontologie du moteur de transactions, sans nouveau mécanisme. Mesuré sur le dépôt (graphe technique vide, donc tous les liens de code en lacune) : `ofbiz-order` donne 467 services (218 `entity-auto`, 127 `java`, 68 `groovy`, 45 `simple`, 7 `interface`, 2 `group`), 90 contrôles, 139 actions, 106 `next_step`, 195 liens de code ; `ofbiz-accounting` 808 services, `ofbiz-product` 872, `ofbiz-party` 257, `ofbiz-content` 288, `ofbiz-framework` 383 ; une exécution prend moins d'une seconde hors lectures du hub, et le delta de `ofbiz-order` fait 1 Mo. Le rattachement par le déclencheur évite une étape de service sans définition dans le graphe d'un composant qui ne la possède pas, et un graphe de transactions ne perd aucune règle.
- **Alternatives rejetées.** Écrire une transaction « souche » pour un déclencheur d'un autre composant (un nœud de même clé dans deux graphes, sans définition). Ne lire que le `secas.xml` du composant (36 règles perdues, dont des règles de comptabilité sur des services du produit). Une version 1.1.0 de l'ontologie qui accepte une méthode ou un fichier comme source de `code_implements` (un changement de noyau pour une démonstration ; la méthode reste lisible dans l'attribut du lien). Écrire un `next_step` pour les services d'un groupe (le groupe est une séquence, pas une réaction à un événement ; l'attribut `invokes` garde l'ordre). Lier les contrôles `permission-service` à la classe du service de permission (un mécanisme de plus pour 1 046 contrôles).
- **Conséquence.** (a) La contrainte `beans_are_implemented` signale des violations sur toutes les étapes, contrôles et actions et sur les transactions sans lien de code (`entity-auto`, `group`, `simple`, `interface` : 272 des 467 services d'`ofbiz-order`) ; c'est voulu et se lit au moteur, comme le registre synthétique du champ (20.5). (b) Tous les scripts Groovy sont des lacunes déclarées (535 services dans le dépôt) tant que le graphe technique ne les modélise pas en classes ; la lacune porte le chemin du script dans son nom. (c) Les liens de code sont de la classe : pour atteindre la méthode, lire `method_key` sur le lien. (d) L'attribut `entities` et la clé `transaction:<service>` sont ce que les autres paquets peuvent lire de ce graphe ; le `calls_code` des écrans pointe le graphe technique, pas celui-ci. (e) Le `pnpm-lock.yaml` change par l'ajout du paquet de l'espace de travail ; à régénérer après la fusion des cinq paquets (`pnpm install --offline --no-frozen-lockfile`).
Le product owner a décidé le 2026-10-21 de lire un gros monolithe, Apache OFBiz, pour le démonstrateur EIL (`docs/OFBIZ-DEMO-BRIEF.md`). Les lecteurs propres à OFBiz vivent sous `demo/ofbiz/` et n'entrent jamais dans le zip du terrain. Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 22.5 `demo/ofbiz/data-access` : les accès aux entités d'OFBiz, du code Java et Groovy, des widgets et des services (attention)

- **Décision.** (1) *Un lien par (élément de code, entité)* dans `data_access/ofbiz` (`data_access@1.3.0`, portée `application:ofbiz` et `repository:ofbiz`, `replace_scope: graph`) : un `embedded_sql` d'hôte `other`, de la méthode technique (Java : la méthode la plus interne de `technical/ofbiz` qui contient la ligne, comme `producers/data-access`, sinon le nœud fichier ; Groovy : le nœud fichier quand CodeGraph l'a indexé, sinon un `unindexed_file`, lacune `unsupported_format`) vers la `table` (ou la `view`) de même nom dans `database/ofbiz`, ou vers un `unresolved_object` quand l'entité n'y est pas. (2) *Les formes d'appel lues*, avec une entité écrite en chaîne littérale : `EntityQuery.use(...).from("X")` (avec ou sans `select(...)` avant), le `from('X')` et le `select(...).from('X')` des scripts Groovy, `find`, `findOne`, `findList`, `findByAnd`, `findAll`, `findCountByCondition` (lecture), `makeValue`, `makeValidValue`, `create`, `createSingle` (écriture, opération `insert`), `storeByCondition` (`update`), `removeAll`, `removeByAnd`, `removeByCondition` (`delete`) ; le récepteur doit nommer un delegator (`delegator`, `getDelegator()`, `dctx.getDelegator()`...), pour ne pas lire `list.find("X")`. (3) *Les attributs du lien* : ceux de l'ontologie (`occurrences`, `first_line`, `sites`, `operations`, `host`, `dynamic`) plus trois attributs libres que l'ontologie tolère : `usage` (`read`, `write`, `read_write` quand le même élément lit et écrit la même entité, `shape`), `forms` (les formes d'appel) et `statement` (le texte du premier appel sur une ligne, 300 caractères au plus) ; le texte de l'appel est aussi dans la note de la preuve de code, comme le fait le lecteur de Java existant. (4) *Les widgets et les services* : `<entity-one>` et `<entity-condition>` des fichiers de `widget/`, `engine="entity-auto"` des définitions de `servicedef/` (écriture, opération selon `invoke` : create, update, delete, createOrStore, et `expire` = update, `remove` = delete, deux valeurs que le brief ne citait pas et que OFBiz emploie 28 fois), `<auto-attributes>` (usage `shape`, sans opération : les champs de l'entité sont les paramètres du service, aucune requête ne part ; sans `entity-name`, c'est le `default-entity-name` du service) ne sont écrits **que si `technical/ofbiz` a un nœud pour le fichier XML** (le lien part du nœud fichier) ; sinon ils sont comptés « non écrits » dans le journal et aucun nœud n'est fabriqué. (5) *Ce qui n'est pas lu est compté par forme dans le journal, jamais deviné* : une entité qui est une variable, un appel qui prend une valeur (`store`, `storeAll`, `createOrStore`, `removeValue`, `removeByPrimaryKey`, `createSetNextSeqId`, `create(valeur)`), `getRelated` et `getRelatedOne`, un littéral qui n'est pas un nom d'entité. (6) *Une bibliothèque, pas une copie* : le paquet réutilise l'index technique et la lecture du graphe de base de `producers/data-access` (`@kanopai/producer-data-access/hub`) et le client et la soumission par morceaux de `producers/database` ; il n'en modifie aucun. Les commandes sont `scan` (alias `parse`), `submit`, `run`, avec les codes de sortie des autres producteurs.
- **Pourquoi.** OFBiz n'a aucun SQL dans ses sources : le moteur d'entités le construit à l'exécution, et le code nomme les entités par leur nom. Les formes ci-dessus sont celles qui le font (mesuré sur le clone `release24.09` : 4 249 accès dans 835 fichiers, 589 entités, en 0,5 s de lecture locale). Un lien par (élément, entité) garde le graphe lisible (2 253 liens et 559 fichiers dans l'essai sans index technique) au lieu d'un lien par appel ; `usage` et `forms` disent ce que la fusion cache. Écrire `makeValue` en écriture suit le brief : la valeur construite est celle que le code enregistre ensuite. Les accès des XML n'ont de sens que sur un nœud fichier : une définition de service n'est pas du code, et CodeGraph n'indexe peut-être aucun de ces fichiers, auquel cas le journal le dit au lieu de remplir le graphe de nœuds sans appui.
- **Alternatives rejetées.** Un lien par appel (4 249 liens, dont la plupart redondants, et la clé par défaut les fusionnerait de toute façon par couple source-cible). Deviner l'entité d'un `store(valeur)` ou d'un `getRelated(...)` par le type de la variable : il faudrait un typage que le lecteur n'a pas, et une erreur ferait mentir le graphe. Un `unindexed_file` pour chaque XML sans nœud : l'ontologie le réserve aux fichiers de code que l'indexeur technique ne lit pas, et ces fichiers seraient 500 nœuds de lacune pour des accès que les graphes `web_ui` et `transaction_engine` portent déjà. Un attribut `usage` en liste (`["read", "write"]`) : une valeur scalaire s'affiche et se filtre plus simplement dans l'explorateur. Réécrire un scanner Java pour OFBiz dans `producers/data-access` : cela ajouterait un profil au producteur du terrain pour une démonstration, ce que la décision 2 du brief interdit.
- **Conséquence.** (a) `usage` vaut `shape` pour les `auto-attributes`, ce que le brief ne prévoyait pas (« lecture ou écriture ») : un lecteur qui filtre sur `read` et `write` ne les voit pas, ce qui est voulu. (b) Un élément qui lit et écrit une même entité n'a qu'un lien, de `usage` `read_write` ; l'agent du service-map qui cherche les écritures d'une entité doit chercher `write` et `read_write`. (c) La première charge sur le hub de démonstration dira si CodeGraph indexe le Groovy et les XML : si non, le Groovy (419 fichiers, 1 612 lectures) arrive en `unindexed_file` (une lacune de couverture déclarée, comptée à part) et aucun accès XML n'est écrit. (d) Les entités des vues (`view-entity`) sont cherchées sous `view:<nom>` après `table:<nom>` : le lecteur du modèle d'entités (paquet 2) doit les écrire sous ces clés, sinon les accès aux vues (405 accès pour 125 entités dans l'essai qui n'avait que les entités ordinaires) deviennent des lacunes `unresolved_target`. (e) La clé de la cible est l'élément du modèle d'entités sous le nom d'entité tel qu'il est écrit (`table:OrderHeader`), avec une recherche insensible à la casse en repli, si le paquet 2 clé ses tables en majuscules. (f) Le clone d'OFBiz n'entre pas dans le dépôt : les tests lisent `fixtures/toy-ofbiz/` (deux requêtes, une écriture, une entité inconnue en Java ; une requête en Groovy) ; les chiffres ci-dessus viennent d'un essai local sur le clone, avec les noms d'entités lus dans ses fichiers de modèle.
Le product owner a décidé le 2026-10-21 de lire Apache OFBiz, un gros monolithe public, avec des lecteurs qui vivent sous `demo/ofbiz/` et n'entrent jamais dans le zip du terrain (`docs/OFBIZ-DEMO-BRIEF.md`). Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 22.6 Le chargement : ancres des composants, assistant MCP et `load.sh` (attention)

- **Décision.** (1) `demo/ofbiz/load/anchors.ndjson` : un en-tête et vingt éléments (graphe `anchors@1.0.0`), les dix applications `application:ofbiz-order`, `-accounting`, `-party`, `-product`, `-manufacturing`, `-humanres`, `-marketing`, `-workeffort`, `-content`, `-framework`, chacune avec `application_has_repository` vers `repository:ofbiz`. La plateforme `application:ofbiz` et `repository:ofbiz` ne sont pas dans ce fichier : `kanopai app add ofbiz` les crée. Un test les valide avec la validation d'élément du noyau contre `catalog/anchors`. (2) `demo/ofbiz/load/mcp.ts` : un assistant Node sans dépendance (`<hub> <principal> <outil> '<json>'`, `submit <fichier>`, `approve <id>`) qui lit la clé du principal dans `config/kanopai.env` (la variable de `api_key_env` de `principals.yaml`, à défaut `KANOPAI_KEY_<ID sans tirets>`), ne l'imprime jamais, et rend le `structuredContent` en JSON ; `submit` ouvre, ajoute par paquets de 500 à partir de `seq` 0, ferme et attend ; `approve` relit `diff_hash` avant `review_submission`. (3) `demo/ofbiz/load/load.sh <hub> <dépôt>` : `app add ofbiz`, les ancres (steward, approuvées par steward-2), `kanopai index` puis `submit` avec `SUBMIT_EXCLUDE_DIRS=src/test`, puis les lecteurs ; chaque étape est chronométrée avec `date`, les comptes (`N items`, `N gaps`) sont lus dans les journaux et écrits dans `docs/measurements/ofbiz.md` ; l'arrêt se fait à la première erreur avec le chemin du journal. (4) `forbiddenPath` de `scripts/package/layout.ts` refuse aussi tout chemin `demo/` ou `app/demo/` (en plus de la liste explicite des producteurs, qui l'exclut déjà), et `scripts/package/test/demo-not-packaged.test.ts` le vérifie. (5) `pnpm-workspace.yaml`, `vitest.config.ts` et `tsconfig.json` prennent `demo/ofbiz/*`.
- **Pourquoi.** Une commande pour l'orchestrateur, des mesures reproductibles, et la garantie testée que la démonstration ne passe pas dans le zip. L'assistant est séparé du lanceur du zip parce que le lanceur n'expose pas d'appel MCP quelconque ni l'approbation d'une soumission arbitraire, et qu'y toucher ferait sortir du code de démonstration dans le zip.
- **Alternatives rejetées.** Ajouter une commande au lanceur du zip : le zip changerait pour une démonstration. Un composant OFBiz par script de chargement séparé : plus de lignes pour le même effet. Lancer `entity-model` et `data-access` composant par composant : leurs graphes sont ceux de la plateforme `application:ofbiz` (un modèle d'entités, une base), la lecture se fait donc une seule fois sur tout le dépôt ; seuls `screens` et `services` tournent par composant. Les ancres des composants dans `app add` : le lanceur ne crée qu'une application à la fois.
- **Conséquence.** (a) Les noms de variables des lecteurs (`CODEBASE`, `APP`, `REPO`, `TECHNICAL_GRAPH`, `DATABASE_GRAPH`, `COMPONENT`, `KANOPAI_MCP_URL`, `KANOPAI_API_KEY`) suivent le brief ; ils sont écrits par les paquets 2 à 5 en parallèle : l'orchestrateur ajuste la fonction `reader()` de `load.sh` après la fusion si l'un d'eux en nomme une autre (notamment `COMPONENT`, que le brief ne fixe pas). (b) Les comptes du tableau viennent d'un `grep` des motifs « N items » et « N gaps » : `n/a` quand un journal les formule autrement. (c) Les clés viennent des principaux du zip (`ddl`, `scan`, `web-ui`, `transaction-engine`) ; leurs `write.anchors` (`application:*`, `repository:*`) couvrent les dix applications. (d) `load.sh` écrit `docs/measurements/ofbiz.md` à chaque exécution ; il n'a pas été exécuté ici (pas de hub dans ce paquet), seule sa syntaxe l'a été.

## 22.7 La service map order-to-cash d'OFBiz, écrite par un agent (attention)

- **Décision.**
  1. *Un seul processus* `order-to-cash` dans le graphe `process/ofbiz-order`, en `process@1.1.0`, portée `application:ofbiz-order`, `replace_scope: graph`, `on_behalf_of: {person: operator}`, outil `kanopai-process`. Le delta est `demo/ofbiz/process/order-to-cash.ndjson` : un en-tête et 282 éléments, 36 nœuds et 246 liens. `validate_delta` sous le principal `process` répond valide, 0 erreur, 0 avertissement ; les contrôles hors ligne de `producers/process` ne signalent rien. L'agent n'a pas soumis : l'orchestrateur soumet.
  2. *La structure suit les schémas de la documentation*, celui de la création de commande (« Sales Order from Backend Level 3 ») et celui des statuts (`manage-order-status.png`), complétés par la documentation de la comptabilité (factures, paiements, autorisation, capture, imputations) et de l'entrepôt. Cinq couloirs : le client ou le preneur de commande (CSR), le gestionnaire de commandes, l'entrepôt, la comptabilité (acteurs) et OFBiz (système). Dix-neuf tâches : cinq de saisie (magasin et client, articles, livraison, conditions et moyen de paiement, revue et création), l'enregistrement de la commande, le courriel de confirmation, l'autorisation du paiement à la validation, l'approbation et l'autorisation depuis la vue de commande, le rejet, la préparation, l'emballage, la clôture de la commande, l'expédition, la facture, la capture du paiement, la réception et l'imputation d'un paiement. Six passerelles : les deux décisions du schéma des statuts (« Is payment term preauthorized? », « Is payment authorized? »), « Payment received? » avec sa fusion, et une séparation parallèle après l'emballage avec sa jonction. Trois événements : un début, deux fins (commande rejetée, commande expédiée et payée).
  3. *Le code tranche trois points que la documentation laisse ouverts*, lus dans le dépôt et cités dans les descriptions : l'autorisation a lieu à la validation (`CheckOutHelper.processPayment` lance `authOrderPayments`, puis approuve ou rejette la commande) ; la facture naît quand l'expédition passe à `SHIPMENT_PACKED` (règle ECA de `updateShipment` vers `createInvoicesFromShipment`) et la capture quand la facture passe à `INVOICE_READY` (règle ECA de `setInvoiceStatus` vers `capturePaymentsByInvoice`) ; la commande est close quand chaque article est sorti du stock, pendant l'emballage (`IssuanceServices.xml` met l'article à `ITEM_COMPLETED`, la règle ECA lance `checkOrderItemStatus`). D'où la séparation parallèle : clôture puis expédition d'un côté, facture, capture et paiement de l'autre.
  4. *Deux écarts assumés entre le schéma et le code*, écrits dans la description de l'élément : la passerelle « Is payment term preauthorized? » est dans le couloir système alors que le schéma la dessine côté CSR, parce que c'est `CheckOutHelper.processPayment` qui décide à partir des moyens de paiement ; le courriel de confirmation suit l'enregistrement, comme dans le schéma de création, alors que la chaîne de requêtes du contrôleur l'envoie après le traitement du paiement (`processorder`, `checkDenyList`, `processpayment`, `clearcart`, `emailorder`).
  5. *Les liens* : 61 `ui_realizes` (41 vers `web_ui/ofbiz-order`, 13 vers `web_ui/ofbiz-product`, 7 vers `web_ui/ofbiz-accounting`), 25 `engine_realizes` vers les services et les actions ECA des trois graphes `transaction_engine`, 32 `implemented_by` (30 méthodes Java et fichiers minilang de `technical/ofbiz`, 2 lacunes), 61 `uses_data` vers 40 entités de `database/ofbiz`. Une entité vient de `data_access/ofbiz` quand ce graphe nomme l'accès ; sinon de l'attribut `entities` du service qui l'écrit, ou de la lecture du code ; la note de chaque preuve dit laquelle. Toutes les clés ont été vérifiées sur le hub de démonstration (`find_elements`, `traverse`, `get_element`) : `validate_delta` résout les 246 extrémités.
  6. *Les preuves* : sur chaque élément une preuve `document` dont la cible est le fichier AsciiDoc par `uri` (`file:applications/order/src/docs/asciidoc/...`), la section et les lignes en citation ; sur chaque lien vers un autre graphe, une seconde preuve `inference` dont la cible est l'élément visé, avec la recherche qui l'a trouvé. Il n'y a pas de graphe `functional/ofbiz-order`, donc le hub compte la preuve documentaire comme `inference` : tout est au niveau `hypothesis`.
  7. *Les lacunes* : les fichiers Groovy de `updateShipment` (`ShipmentServices.groovy`, tâche « Ship the shipment ») et de `createPaymentApplication` (`PaymentServices.groovy`, tâche « Apply the payment to the invoice ») sont deux `unresolved_reference` de type `file`, et leurs liens `implemented_by` des lacunes de raison `unsupported_format` : CodeGraph n'indexe pas le Groovy d'OFBiz, `technical/ofbiz` n'a pas de nœud pour eux. Les deux tâches gardent leurs écrans et leurs services.
- **Pourquoi.** Le brief demande un seul processus de bout en bout, de la commande au paiement. La documentation est la seule source métier ; garder ses schémas comme ossature permet au product owner de comparer la carte à ce qu'il connaît pendant l'atelier. Les graphes chargés donnent les écrans, les requêtes, les services et les entités de chaque étape ; le code n'a été lu que là où la documentation et les graphes ne disaient pas l'ordre des étapes. Les lacunes Groovy reprennent la raison que `data_access/ofbiz` donne déjà à ces fichiers (`unindexed_file`, `unsupported_format`), et la file d'attente les range dans le même lot « matériel à fournir » que les cibles introuvables.
- **Alternatives rejetées.** Un processus par parcours d'écran, comme la compétence le propose pour une application web : la chaîne serait coupée aux frontières des composants (commande, entrepôt, comptabilité), alors que le brief demande l'enchaînement. Le parcours de la boutique en ligne, l'expédition rapide (« Quick Ship »), l'aide à la commande et l'annulation : plus de vingt tâches, et le plugin `ecommerce` n'est pas chargé ; ils sont dans `perimeter.excludes`. Des `data_object` pour la commande, l'expédition, la facture et le paiement : ils doubleraient les tables sans rien apporter aux vues, qui lisent `uses_data` vers les tables. La passerelle de pré-autorisation dans le couloir CSR, comme le dessin : elle placerait une décision du système chez une personne. Une raison `unresolved_target` pour les fichiers Groovy : le fichier existe, c'est l'index qui ne lit pas ce format.
- **Conséquence.** (a) La soumission crée `process/ofbiz-order` en version 1 ; les 19 tâches et les 6 passerelles, au niveau `hypothesis`, deviennent des questions pour le métier dans la file de `application:ofbiz-order`, les deux lacunes un lot de matériel à fournir. (b) L'atelier doit vérifier en priorité : la place du courriel de confirmation ; le chemin sans pré-autorisation (un paiement par chèque laisse la commande au statut Created jusqu'à l'approbation, et la réception du paiement par `receiveOfflinePayment` approuve aussi la commande) ; la pratique de retenir l'expédition jusqu'au paiement, que la carte place après l'emballage ; la passerelle « Payment received? ». (c) Le producteur d'élévation pourra ensuite relever les liens `implemented_by` et `uses_data` avec des preuves de code. (d) Une nouvelle exécution réécrit tout le graphe (`replace_scope: graph`). (e) Le script qui a produit le delta n'est pas gardé : le livrable est le delta ; si les lecteurs changent leurs clés, il faut le revalider avant de le soumettre.

# Partie 23. Démonstrateur EIL : la plateforme OFBiz, ses sous-applications et les trous lus correctement (2026-10-22)

Le product owner a demandé le 2026-10-22 de choisir une macro-application OFBiz, d'en avoir une vue globale puis de descendre dans les sous-applications, et s'est étonné que la file de chaque sous-application demande de la matière alors que le code est public (`docs/OFBIZ-PLATFORM-BRIEF.md`). Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 23.1 `anchors@1.1.0` : une plateforme contient des applications (attention)

- **Décision.** Une version mineure de l'ontologie des ancres, `anchors@1.1.0`, qui ajoute un seul type de lien, `application_contains` (classe `contains`, de `application` vers `application`, `gap: never`) : une plateforme contient ses sous-applications. Un seul niveau, et les lectures n'en suivent pas davantage. Le fichier est `catalog/anchors/1.1.0.yaml`, copie à l'identique du brouillon `docs/proposals/anchors-1.1.0.yaml` (sans ligne `proposal:`) ; la section « Proposal 17 » de `docs/proposals/README.md` dit comment la proposer sur le hub de démonstration. `demo/ofbiz/load/anchors.ndjson` passe en `anchors@1.1.0` et reçoit dix liens `application_contains` de `application:ofbiz` vers les dix applications des composants (le test du fichier vérifie l'en-tête, les vingt liens et leur validation par le noyau). Le lanceur du zip (`kanopai app add`) choisit maintenant la dernière version publiée de `anchors` pour un graphe neuf, au lieu de la première de la liste.
- **Pourquoi.** Le product owner veut choisir la macro-application et voir le système entier, alors que la liste des applications est plate. Il fallait un lien entre deux applications, dans le modèle que le terrain utilise déjà (une ancre de plateforme plus une par application), sans nouveau type d'ancre ni mécanisme dans le noyau. Le changement du lanceur est une conséquence : le catalogue ayant deux versions publiées d'`anchors`, `kanopai app add` sur un hub neuf (dont le graphe `anchors` est vide, car la graine du zip est vide) créait le graphe en 1.0.0, et le fichier des ancres de la démonstration, en 1.1.0, était alors refusé (`ontology_version_change_requires_replace`).
- **Alternatives rejetées.** Une contrainte d'acyclicité (`contains_is_acyclic`) : la grammaire n'a pas de contrainte de ce genre (quatre formes seulement : lien d'une classe, ancre de référence, lien résolu ou lacune, attribut requis) et en ajouter une serait un mécanisme du noyau ; le cycle est sans danger puisque les lectures s'arrêtent à un niveau et ignorent une application qui se contient elle-même. Un nouveau type d'ancre `platform` : un type de plus dans la liste des types d'ancre du contrat, dans le sélecteur et dans les droits des principaux, pour une différence que le lien porte déjà. Un attribut `parent` sur l'application : ce n'est pas un lien, on ne peut ni le parcourir (`traverse`, `anchor_neighbourhood`) ni l'étayer par une preuve. Migrer le graphe `anchors` existant d'une version à l'autre : l'ontologie interdit le remplacement (`replace: none`), et un remplacement du graphe retirerait les ancres des autres équipes.
- **Conséquence.** (a) Un graphe `anchors` écrit en 1.0.0 reste en 1.0.0 et ne peut pas porter le lien : le hub de démonstration doit être rechargé à neuf (ou son graphe `anchors` créé en 1.1.0) avant `load.sh`. Sur un hub de terrain déjà amorcé en 1.0.0, la hiérarchie n'est pas disponible sans graphe neuf ; c'est une limite à connaître avant d'en parler au terrain. (b) `catalog.get("anchors")` rend désormais 1.1.0 : la synchronisation du catalogue écrit 25 versions dans le graphe de gouvernance au lieu de 24 (les tests suivent) ; le brouillon est proposé comme les propositions 12 à 16, l'avertissement « version déjà dans le catalogue » étant attendu. (c) La contrainte `application_has_repository` (toute application a un lien `contains` sortant) est satisfaite par n'importe quel lien `contains` sortant : une plateforme qui n'aurait que des sous-applications la passerait sans dépôt. Pour OFBiz ce n'est pas le cas (elle a `repository:ofbiz`), et la décision n'ajoute pas de contrainte. (d) Le lien est déclaré avec la preuve `demo` du fichier, de famille `human`, comme les ancres des composants.

## 23.2 Les lectures par ancre agrègent une plateforme et ses sous-applications (attention)

- **Décision.** `list_pending_decisions {anchor_id}` sur une application lit les liens `application_contains` sortant de son ancre (un saut indexé depuis le nœud de l'ancre, `server/src/read/containment.ts`, au plus 50 applications, triées, sans l'application elle-même), puis prend les graphes dont la portée contient la plateforme ou l'une de ces applications, chacun une seule fois. Les lots disent toujours leur graphe, donc l'`unfold` d'un lot reste un `list_gaps` sur un `graph_id`. Les questions d'initiative ancrées (impacts, points d'ancrage, épopées) sont cherchées pour la plateforme et pour chaque sous-application. Pour une ancre qui n'est pas une application, ou un `graph_id`, rien ne change et aucune requête de plus n'est faite. Les six vues d'ancre de `compose/config/seed-views.ndjson` (`tables_without_ddl`, `perimeter_resources`, `unread_material`, `datum_whereabouts`, `rule_perimeter`, `rule_map`) commencent par un `OPTIONAL MATCH` du lien de contenance, depuis le nœud de l'ancre par l'index unique `Node(graph_id, natural_key)`, bornent à 50 applications contenues, puis filtrent les graphes sur `any(s IN anchors WHERE s IN g.scope)` ; leurs descriptions disent qu'une plateforme couvre les graphes de ses sous-applications. Leurs plans écrits à la main dans `run-view.test.ts` gagnent la lecture des ancres, et chaque vue a une exécution sur le magasin factice qui atteint un graphe d'une sous-application.
- **Pourquoi.** « Les vues du système global » doivent être des lectures de la plateforme, par construction : un hub qui doit être interrogé application par application ne donne pas la vue globale. Le saut part du nœud de l'ancre et reste borné, comme les autres lectures (le brief n'autorise ni parcours de longueur variable ni balayage).
- **Alternatives rejetées.** Dupliquer sur la plateforme la portée des graphes des composants : chaque graphe aurait une ancre de plus dans sa portée, donc une portée différente à chaque fois qu'un composant s'ajoute, et la plateforme n'aurait plus de frontière propre. Faire agréger le frontend en lançant une lecture par sous-application : N lectures, pas de tri commun, pas de comptes globaux. Une vue de plus pour la plateforme : les six vues auraient deux formes. Suivre la contenance sur plusieurs niveaux : le brief dit un niveau.
- **Conséquence.** (a) Les tests unitaires ne font pas tourner le Cypher (l'exécuteur est factice, les plans sont écrits à la main, « à confirmer par EXPLAIN sur le hub local » comme les autres) : l'orchestrateur doit lancer `unread_material` et `perimeter_resources` sur `application:ofbiz` après le rechargement et vérifier que le plan réel part de l'index unique des ancres et ne balaie pas. (b) Une lecture de la file d'une application fait une requête de plus (le saut de contenance) ; les vues font un accès de plus à l'index unique. (c) `list_gaps` et `find_elements` avec `anchor_id`, et `anchor_neighbourhood`, n'agrègent pas (ils ne sont pas dans le brief) : sur une plateforme ils ne voient que les graphes dont elle est ancre ; l'explorateur du paquet 4 liste les graphes de chaque sous-application par sa propre page. (d) Une sous-application ne voit ni sa plateforme ni ses sœurs : la file de `application:ofbiz-order` ne contient que les graphes de cette application. (e) Un lien de contenance retiré ou une application qui se contient elle-même est ignoré (tests).

## 23.3 Les lacunes d'un lecteur sont du travail d'agent, jamais de la matière à fournir (attention)

- **Décision.** `CODE_ONTOLOGIES` de `server/src/read/pending.ts` gagne `web_ui` et `transaction_engine`, et `unsupported_format` rejoint les raisons que les outils résolvent : sur `technical`, `data_access`, `web_ui` et `transaction_engine`, les lacunes `unresolved_target`, `external_dependency` et `unsupported_format` sont des lots `agent_work` (public technique), jamais `material_to_provide`. Pour `web_ui` et `transaction_engine`, quelle que soit la raison, et pour `unsupported_format` sur les quatre ontologies, l'action suggérée est un nouveau message, `gap_reader_action`, en anglais et en français : il dit qu'il n'y a rien à fournir (la source est déjà là) et qu'il faut ajouter ou étendre un lecteur pour le langage ou le format que les lacunes nomment, ou le lien vers le graphe qui porte la cible, dans le producteur du graphe, puis le rejouer. L'action des cibles non résolues d'un graphe `technical` ou `data_access` reste celle d'avant (relancer l'indexeur avec les bibliothèques manquantes). `missing_source` reste de la matière, et `database`, `process` et `functional` demandent toujours de la matière pour `unsupported_format` (tests dans `pending.test.ts`).
- **Pourquoi.** Dans une démonstration sur un système libre, tout est déjà là : ce qui manque est un lecteur. CodeGraph 1.6.2 n'indexe pas le Groovy (473 fichiers, 535 services, les scripts des écrans), le lecteur d'écrans marque comme dépendance externe un `component://` d'un autre composant qui est dans le dépôt, et les bibliothèques externes sont des lacunes attendues. Dire à l'utilisateur de « fournir la source » à ces lots lui demande ce qu'il ne peut pas donner. Étendre la règle à `unsupported_format` des graphes `technical` et `data_access` est la même chose : le brief l'écrit pour `web_ui` et `transaction_engine`, mais le Groovy non lu est un lot de `technical/ofbiz`, et le laisser en matière à fournir aurait laissé exactement le défaut que le product owner a relevé.
- **Alternatives rejetées.** Garder `unsupported_format` en matière pour `technical` : la file de `application:ofbiz-framework` aurait continué de demander le Groovy. Une nature de plus (`reader_to_add`) : le contrat des natures, le tri et le frontend changeraient pour un libellé, alors que l'agent est déjà l'acteur de ces lots. Traiter aussi `database` : un format de DDL non lu y est vraiment du matériel (le DDL d'une base du terrain), la décision ne change pas ce cas.
- **Conséquence.** (a) Sur un hub de terrain, un `unsupported_format` d'un graphe `technical` passe de « matière à fournir » à « travail d'agent » : un fichier `.pc` que l'indexeur ne lit pas se retrouve chez l'agent, avec le message qui parle de lecteur ; les tests unitaires de la file ne portaient que sur des lots `database` et `process` pour cette raison, aucun n'a changé de nature. (b) La part « matière à fournir » d'une sous-application ne contient plus de lot dont le texte nomme un lecteur ; l'orchestrateur le vérifie sur le hub rechargé. (c) Le comptage des natures d'une file change sans changer le nombre de lots : `counts` donne moins de `material_to_provide` et plus d'`agent_work`.
## 23.4 Frontend : la plateforme et ses sous-applications dans le sélecteur et l'explorateur (attention)

- **Décision.** (1) Le contexte du hub lit les liens `application_contains` du graphe `anchors` (`find_elements`, `kind: link`, 100 par page) et expose une liste ordonnée « plateforme puis ses enfants » ainsi que `childrenOf` et `parentOf`. Sans lien, le sélecteur reste plat, comme avant. (2) Le sélecteur indente les enfants par trois espaces insécables, sans groupe `optgroup`, pour que chaque application reste une option sélectionnable. (3) La page de l'explorateur d'une plateforme liste ses propres graphes, puis une section « Sous-applications » : une ligne par enfant, avec son nom, sa clé, son nombre de graphes (`list_graphs`) et un lien vers sa page. La page d'un enfant affiche « Fait partie de <plateforme> » avec un lien de retour. (4) La file de validation et les vues affichent une ligne « Périmètre : <plateforme> et ses N sous-applications » quand l'application choisie est une plateforme ; l'agrégation elle-même reste du côté du hub.
- **Pourquoi.** Ronan veut choisir la grande application OFBiz, voir le système global puis descendre dans les sous-applications. Une seule lecture de liens au démarrage suffit, et rien n'est ajouté au noyau.
- **Alternatives rejetées.** Un `optgroup` par plateforme : la plateforme ne serait plus choisissable. Une route par sous-application : la sélection de l'application est déjà l'état partagé de tous les écrans (sélecteur, file, vues), un lien qui change la sélection est plus simple et garde le même comportement partout. Calculer le périmètre dans le frontend : l'agrégation appartient à la couche de lecture.
- **Conséquence.** Le décompte de graphes d'une sous-application est borné à 100 (une page de `list_graphs`). Le contexte fait un appel de plus au démarrage ; les tests qui comptaient les appels `find_elements` ignorent maintenant ceux du graphe `anchors`. Une sous-application n'a qu'une plateforme : si deux liens visent le même enfant, le premier gagne.
Le product owner a décidé le 2026-10-22, sur le hub de démonstration (`docs/OFBIZ-PLATFORM-BRIEF.md`), de choisir OFBiz comme une plateforme avec ses sous-applications, et de ne plus lire comme « matériel à fournir » ce que le code public contient déjà. Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 23.5 Les lecteurs de démonstration : les graphes des autres composants, le lecteur Groovy, les scripts des services (attention)

- **Décision.** (1) *Un `component://` d'un autre composant se résout dans le graphe de ce composant.* Le lecteur d'écrans (`demo/ofbiz/screens`) lit maintenant un décorateur, un `include-screen` ou `include-form`, une page de vue (`view-map`), un `html-template` ou un `include` FreeMarker dont l'emplacement est dans un composant hors de la sélection : la cible est le nœud `template` du graphe `web_ui/ofbiz-<application>` de ce composant (l'application vient du même calcul que le reste, `ofbiz-framework` pour `framework/`, `ofbiz-<nom>` pour `applications/`), écrite comme extrémité inter-graphes `{key, graph}`. Le widget est cherché dans le fichier du composant voisin (lu à part, sans entrer dans le graphe courant) ; les requêtes d'une autre application restent des lacunes `external_dependency`, comme un composant qu'aucune application ne couvre (thèmes, plugins). (2) *Le hub dit si l'extrémité existe.* Le noyau refuse un lien dont l'extrémité n'existe pas, ce qui ferait échouer toute la soumission. Avant d'écrire, le lecteur demande une fois `list_graphs` (ontologie `web_ui`) puis un `get_element` par nœud distinct (mémorisés) ; un graphe ou un nœud absent donne la lacune `unresolved_target` qui nomme le graphe (« graphe que le hub ne contient pas encore : charger cette application d'abord »), comptée par graphe dans le journal, et le lien correspondant passe de « résolu » à « lacune » dans les compteurs. Sans client de hub, tous ces liens sont des lacunes. (3) *`web_ui@1.2.0` est amendée en place* : `includes` et `renders` acceptent aussi `web_ui/template` (un `template` d'un autre graphe `web_ui`), parce qu'un type nu d'une extrémité ne désigne qu'un nœud du même graphe ; le brouillon (`docs/proposals/web_ui-1.2.0.yaml`) et le fichier du catalogue restent identiques, la section « Proposal 16 » du README des propositions le dit, et un test montre que 1.1.0 le refuse, que `navigates`, `submits_to`, `calls_ajax` n'y gagnent rien et qu'une entrée d'un autre graphe reste refusée. (4) *Le lecteur Groovy* `demo/ofbiz/groovy` (`@kanopai/demo-ofbiz-groovy`) : un lecteur léger (commentaires et chaînes blanchis, accolades comptées, déclaration lue dans l'instruction qui précède une `{` : `class X`, `def nom(`, `static def`, méthode typée `String nom(`) qui écrit, pour chaque `.groovy` d'un composant hors `src/test`, un nœud `file` (langage `groovy`), un nœud `class` (ou `interface`, `enum`, `trait`) par classe, un nœud `method` par méthode de classe et un nœud `function` par `def` de premier niveau, avec lignes de début et de fin, les liens `contains` et une preuve `tool` qui cite le chemin et la ligne. C'est un delta pur (ni `replace_scope`, ni périmètre) dans `technical/ofbiz`, sous le principal `codegraph` (`KANOPAI_KEY_CODEGRAPH`) ; les compteurs sont dans le journal (« N items », fichiers, classes, méthodes, fonctions, fichiers sans symbole). (5) *Les scripts*, côté écrans : un `<script location>` aboutit au nœud `file` du Groovy (`calls_code` vers `technical/file`, déjà prévu par `web_ui@1.2.0`) ; un service Groovy aboutit à la méthode que `invoke` nomme dans une classe, sinon au fichier, jamais à une `function` (ni `calls_code` ni `code_implements` ne finissent sur une fonction). Côté services : le chemin du script est l'attribut `script_file` de la transaction et de son lien `code_implements`, la lacune `unsupported_format` reste (l'ontologie ne relie que des classes), comptée à part sous `groovy_script_service`. (6) *`load.sh`* : `framework` en tête de `COMPONENTS` (les décorateurs des autres composants pointent son graphe), l'étape `groovy` juste après `kanopai submit`, avec sa ligne dans le tableau des mesures.
- **Pourquoi.** Les deux constats du brief : les graphes des sous-applications demandaient du matériel pour des décorateurs qui sont dans le dépôt, et chaque script Groovy (473 fichiers selon le brief ; 54 sous `src/test` laissés de côté, 418 retenus dans un composant) était une lacune alors que le code est public. Un graphe `web_ui` par application est la forme voulue pour une plateforme ; le lien entre deux de ces graphes est le seul moyen de garder « le décorateur du framework » comme un fait. La vérification par le hub évite le défaut du noyau (soumission entière refusée) au prix d'un `get_element` par cible voisine distincte (un décorateur ou un modèle de page se répète beaucoup d'un écran à l'autre). Le lecteur léger suffit : mesuré sur le clone `release24.09` (322 ms), 1 674 éléments, 418 fichiers dont 331 sont des scripts d'instructions sans `def` (ils restent des nœuds `file`, la cible des `<script>` des écrans), 599 fonctions, 25 méthodes, 3 classes et 1 énumération, aucun fichier aux accolades déséquilibrées. Le delta pur laisse à CodeGraph son périmètre et ses nœuds.
- **Alternatives rejetées.** Une version `web_ui@1.3.0` pour l'extrémité inter-graphes : tous les lecteurs, le zip et les tests citent 1.2.0, et l'amendement est additif (un type d'extrémité de plus sur deux liens) pour une version que seul le hub de démonstration a enregistrée. Laisser `external_dependency` : c'est le constat de départ. Lire tous les nœuds des graphes voisins (`find_elements` par type) au lieu d'un `get_element` par cible : des milliers de lectures pour une dizaine de cibles. Ne rien vérifier et laisser le noyau refuser : la charge de `order` échouerait entière sur le premier `unknown_endpoint`. Un analyseur Groovy complet (tree-sitter-groovy, groovy-eclipse) : une dépendance native pour une démonstration, quand 331 fichiers sur 418 n'ont aucune déclaration. Un `replace_scope` pour le Groovy : il retirerait ce que CodeGraph a écrit. Attacher la lacune du service Groovy à une `function` : aucun lien de l'ontologie ne la reçoit.
- **Conséquence.** (a) Le texte de `web_ui@1.2.0` change : un hub qui l'a déjà enregistré (le hub de démonstration de la veille) doit être reconstruit, ou l'amendement proposé de nouveau, avant que `screens` n'écrive un lien inter-graphes ; sinon le noyau refuse ces liens (`endpoint_not_allowed`). (b) Un `kanopai submit` de l'index retire les nœuds Groovy jusqu'à la prochaine exécution de `groovy` : le README du paquet le dit, `load.sh` l'enchaîne. (c) Une relecture d'`order` avant `framework` donne des lacunes `unresolved_target` qui nomment `web_ui/ofbiz-framework`, pas un échec ; `load.sh` charge le framework en premier. (d) Les requêtes vers l'application d'un autre composant (`/common/control/...`) et les emplacements dynamiques restent des lacunes : la file les range maintenant en travail d'agent (décision 3 du brief), pas en matériel. (e) Le lecteur Groovy ne lit ni les fermetures nommées (`def f = { ... }`), ni les méthodes sans corps, ni les classes anonymes, ni les appels dans les corps ; les liens `calls` entre fonctions ne sont pas écrits. (f) Un service Groovy qui est un script de `def` reste une lacune `unsupported_format` : l'attribut `script_file` permet de la compter et de la retrouver, sans la faire disparaître. (g) Les tests de cette partie lisent `fixtures/toy-ofbiz/` (le composant `common` du framework avec `CommonScreens.xml`, le script `ToyOrders.groovy`) et des fichiers Groovy écrits dans un dossier temporaire ; rien d'OFBiz entre dans le dépôt.

# Partie 24. Ce que le code prouve remonte, les trous sont triés, une seconde passe tranche, la plateforme a ses cartes (2026-10-22)

Le product owner a décidé le 2026-10-22, sur le hub de démonstration OFBiz (`docs/TRIAGE-MAPS-BRIEF.md`), qu'un nœud que le code réalise n'est plus une question, que la file trie ses lots, qu'une seconde passe agentique enregistre ce qu'elle ne peut pas trancher, et que la plateforme a ses vues. Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 24.1 Le noyau : un nœud réalisé par le code monte à `asserted`, une seconde passe laisse son verdict (attention)

- **Décision (réalisation, décision 1 du brief).** Un nœud dont la preuve d'appui la plus forte est `document` ou `inference` (plafond `hypothesis`), et qui n'est pas un manque déclaré, part de `asserted` au lieu de `hypothesis` quand au moins un lien de la classe `implements` va **vers lui** depuis un élément actif au niveau `asserted` ou `confirmed` dont la famille d'appui est `tool` ou `code`, à condition que ce lien soit actif et ne soit ni un manque (déclaré ou orphelin) ni `refuted`. L'explication dit `level_basis: "realized"` et `realized_by: "<graphe>::<clé>"`, la règle de statut `asserted: realized by <graphe>::<clé>`, et la prochaine étape dit qu'une confirmation humaine le ferait monter. Les plafonds s'appliquent après : preuve contraire, lien fragile (`to_confirm`), couverture partielle. `confirmed` reste humain : une preuve `human` l'emporte et le nœud n'est plus « réalisé ». Le noyau garde le réalisateur dans la propriété réservée `realized_by` (un saut, celui déjà nommé est gardé tant qu'il tient, sinon le premier par nom) et la recalcule à l'instruction, passe 3, quand un de ses faits bouge : le nœud est soumis ; un lien `implements` vers lui est créé, ravivé, retiré, ou passe de « réalise » à « ne réalise plus » (manque, réfutation, orphelin) ; sa source est retirée ou change de niveau ou de famille. La passe 3 calcule maintenant les liens, puis les nœuds, ceux que la réalisation peut faire monter en dernier, et donne un tour de plus aux cibles d'un réalisateur dont le niveau change dans la passe 3 elle-même. Code : `server/src/core/meta.ts` (`isRealizer`, `canBeRealized`, `linkRealizes`, `realizedBy`, cas `realized`), `server/src/submission/instruct.ts` (`realizations`, `depRealizedTargets`, `dependents` en trois tours), deux lectures indexées dans `server/src/submission/cypher.ts` (`Q_REALIZER_LINKS`, `Q_REALIZED_TARGETS`).
- **Décision (verdicts, décision 3 du brief).** Un `add_evidence` d'un principal outil peut porter, dans une preuve en ligne de famille `inference`, `verdict: "unresolvable" | "resolved"` et `verdict_note`. La validation le refuse partout ailleurs (un upsert, le catalogue de preuves, une autre famille, une personne). La preuve garde `verdict` et `verdict_note` ; l'élément garde le verdict le plus récent dans quatre propriétés réservées, `agent_verdict`, `agent_verdict_note`, `agent_verdict_at`, `agent_verdict_by`. Une preuve d'appui fraîche sans verdict les efface, et tout upsert qui réécrit l'élément aussi : un verdict stocké est donc toujours plus récent que le dernier changement de l'élément. `get_evidence` rend `verdict {verdict, note, at, by}` et le verdict de chaque preuve. Le recomptage du graphe à l'application ajoute `GraphCounts.unresolvable` (total, par statut, par raison de manque). Pour la file, `server/src/read/verdicts.ts` exporte `excludedByVerdict(props)`, `notUnresolvableCypher(alias)`, `countsWithoutUnresolvable(counts)` et `storedVerdict(props)` (aussi par `server/src/read/index.ts`) ; j'ai fait moi-même l'appel minimal dans `pending.ts` : `counts(g)` rend les compteurs sans les éléments `unresolvable` (tous les lots suivent), les lectures par élément (`statusNodes`, `statusLinks`, `typedNodes`) ajoutent le prédicat Cypher, et le filtre final de la file écarte un élément dont le verdict est `unresolvable`. `describe_contract` documente les deux règles (`conventions.realization`, `conventions.verdicts`).
- **Pourquoi.** Le code montre que l'étape existe : on ne demande à une personne que ce qu'aucun code ne montre, et une seconde passe qui a cherché sans trouver le dit une fois au lieu d'être relancée sans fin. Le sens « la source réalise la cible » est la définition de la classe (`A realises B`) et le sens de tous les types `implements` du catalogue (process, functional, web_ui, transaction_engine, database, technical, initiative) : le lire dans les deux sens aurait fait « monter » des écrans par des tâches. Le niveau du lien ne compte pas, comme le brief l'écrit : les tâches de la carte de service sont reliées par des liens que l'agent a écrits (hypothèses), et exiger un lien `asserted` aurait laissé les 34 questions. Les noms `agent_verdict*` et non `verdict*` : `verdict` est un attribut des ontologies `governance` et `workshop`, et une propriété réservée de ce nom aurait cassé leurs nœuds (les attributs portant un nom réservé ne sont pas stockés). Le comptage à l'application garde la file bornée : elle ne compte rien à la lecture.
- **Alternatives rejetées.** Lire le lien `implements` dans les deux sens : un écran à `hypothesis` relié à une tâche `asserted` monterait, ce qui est faux. Exiger un lien `asserted` : contraire au brief, et rien ne monterait sur la démonstration. Un réalisateur de famille `configuration` ou `contract` : le brief dit `tool` ou `code` ; l'ajouter est une ligne (`REALIZING_FAMILIES`). Recalculer la réalisation à la lecture (`explain`) : il faudrait lire les liens à chaque élément affiché, et le statut stocké ne dirait pas la même chose que la vue. Un statut de plus (`unresolvable`) : un statut du contrat de plus pour un fait qui ne change ni le niveau ni la preuve ; le verdict est une propriété. Compter les `unresolvable` à la lecture de la file : une requête sans index par graphe et par statut.
- **Conséquence.** (a) Le scénario de réindexation VISION 10 (`server/test/submission/scenario.ts`, joué aussi contre Neo4j par `scenario.itest.ts`) change : les règles R1 à R4, reliées par `implements_rule` à des méthodes que l'indexeur affirme, sont `asserted` dès l'analyse de l'agent (et non `hypothesis`), redescendent en `to_confirm` quand leur méthode change ou disparaît, et R2, R4 remontent à `asserted` après le reciblage (deux transitions `to_confirm->asserted`, une `to_confirm->hypothesis`). VISION.md 6.3 gagne la règle « seule une personne confirme ; le code peut affirmer » et l'exemple de l'analyse fonctionnelle du chapitre 10 est ajusté. (b) La réalisation n'est recalculée que par une soumission qui touche un de ses faits : sur le hub de démonstration, les nœuds déjà chargés ne montent qu'au rechargement (ou à la prochaine soumission du graphe process). (c) Limite connue : un nœud recalculé dans le même tour qu'un réalisateur dont le niveau change dans la passe 3 peut lire l'ancien état de ce réalisateur (cas rare : la passe 3 ne change le niveau d'un élément tiers que par une preuve qui se dérésout ou un arbitrage) ; la prochaine soumission qui le touche corrige. Le Cypher des deux nouvelles lectures n'est exercé que par le magasin factice dans mes tests : `scenario.itest.ts` l'exerce contre Neo4j, à lancer par l'orchestrateur. (d) Une soumission d'un graphe technique qui crée beaucoup de liens `implements` ou `overrides` ne réveille que les cibles qui ne sont pas soumises avec elle ; les cibles soumises ne sont recalculées que si elles peuvent monter. (e) Un verdict n'est pas exporté (`kanopai export`) : il appartient à la file d'une instance. Le dépliage d'un lot (`list_gaps`) montre encore les éléments `unresolvable` : seuls les comptes et la file les écartent. (f) `list_pending_decisions` ne liste plus une tâche réalisée (test dans `pending.test.ts`), et un élément `unresolvable` en sort avec son lot diminué d'autant.
## 24.2 Le tri de la file : quatre classes, la bibliothèque masquée, un bouton de seconde passe (attention)

- **Décision.** Chaque lot et chaque item par élément de `list_pending_decisions` porte un champ `triage` à quatre valeurs, indépendant de la nature. `out_of_perimeter` : l'`external_dependency` d'un graphe de code (bibliothèques, JDK, code de la plateforme). `reader_to_add` : l'`unsupported_format` d'un graphe de code, et l'`unresolved_target` d'un graphe `web_ui` ou `transaction_engine` (le lecteur ne lit pas le format, ou le lien vers l'autre graphe). `agent_resolvable` : l'`unresolved_target` d'un graphe `technical` ou `data_access`, et les hypothèses d'un graphe de code, de processus, fonctionnel ou d'initiative (les lots d'hypothèses ; les tâches, passerelles, flux et autres éléments d'un graphe de processus). `human` : le reste (contradictions, `to_confirm`, matière d'un graphe qui n'est pas du code, items d'atelier, soumissions, propositions, et les impacts, points d'ancrage, epics et gates d'initiative). Le résumé de la page (`counts`) gagne `by_triage`. Un paramètre `triage` (une liste) filtre ; sans lui, les items `out_of_perimeter` sont masqués, mais `counts.total` et `counts.by_triage` les comptent encore. Un item `agent_resolvable` porte `resolve: { skill: "kanopai-resolve", arguments: { graph_id, status, gap_reason, type, kind, cursor } }` (le lot, ou la classe d'éléments d'un item par élément : son graphe, son statut, son type, son genre ; `cursor` à `null`, la reprise est à l'agent). La raison des trois classes autres que `human` se termine par une phrase du tri et leur action suggérée est celle du tri, en français et en anglais ; un item `human` garde ses propres textes (le texte d'une question d'atelier reste tel qu'écrit). Un point d'accroche `HOOK(verdict)` de `pending.ts` appelle un prédicat qui écarte de la file les éléments au verdict `unresolvable` : il vaut `false` tant que le paquet du noyau n'est pas fusionné.
- **Pourquoi.** La file de la plateforme mélangeait 88 441 appels de bibliothèque que personne ne traitera, des trous qu'une relecture du code règle, des lecteurs à écrire et de vraies questions. Le product owner veut savoir d'un coup d'œil ce qui vaut un agent, ce qui demande une personne, et ne plus voir le reste. Les règles se lisent dans les compteurs du graphe (statut, raison de lacune, ontologie) : le tri ne coûte aucune lecture de plus et n'ajoute aucun mécanisme au noyau.
- **Alternatives rejetées.** Une cinquième nature : les natures disent qui agit, le tri dit ce que l'item vaut, et les deux se croisent (une tâche de processus est une question à poser qu'un agent peut souvent trancher). Calculer le tri élément par élément (preuve `inference` ou devinée) : les compteurs ne portent ni les familles de preuve ni la nature du lien, il faudrait une lecture par lot ; le lot `agent_resolvable` est jugé par ontologie, et la seconde passe écarte elle-même ce qu'elle ne peut pas régler, avec un verdict. Étendre `reader_to_add` à `unsupported_format` d'un graphe `database` : ce cas reste de la matière à fournir (la décision 23.3 le garde en matière), il n'y a pas d'agent à lancer. Ranger les notes d'atelier ouvertes en `agent_resolvable` : un agent les traite avec `kanopai-onboarding`, pas avec la seconde passe sur le code ; elles restent `human`.
- **Conséquence.** (a) Les lots `external_dependency` des graphes de code disparaissent de la page par défaut (ils restent comptés et se listent avec `triage: ["out_of_perimeter"]`) ; `counts.total` ne vaut plus le nombre d'items de la page. (b) Le type TypeScript de `PendingDecision` déclare `triage`, `resolve` et `counts.by_triage` optionnels, pour que les fixtures du frontend écrites avant le tri compilent ; le schéma de sortie MCP les exige. À resserrer (les rendre requis) quand le paquet du frontend est fusionné. (c) Le texte `gap_code_action` n'est plus atteint (l'`unresolved_target` d'un graphe `technical` et l'`external_dependency` ont maintenant leur texte de tri) ; il reste dans la table des messages tant que personne ne le retire. (d) Le bouton « Relancer un agent » du frontend et le skill `kanopai-resolve` lisent `resolve` tel quel.
Le product owner a décidé le 2026-10-22, sur le hub de démonstration (`docs/TRIAGE-MAPS-BRIEF.md`), que ce que le code réalise monte au niveau `asserted`, que les lots de la file sont triés en quatre classes, qu'une seconde passe d'agent règle ce qui peut l'être, et que la plateforme a ses cartes. Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 24.4 Frontend : les vues par périmètre, le diagramme, le tri de la file et « Relancer un agent » (attention)

- **Décision.** (1) *Écran Vues.* La liste ne garde que les vues qui s'appliquent à l'application choisie (celles de toutes les applications et celles écrites pour elle) ; la vue par défaut du périmètre passe en tête, avec une pastille et un lien : `view:system_map` pour une plateforme (une application qui a des sous-applications), `view:application_layers` pour une application. Ouvrir la vue par défaut l'exécute aussitôt, son seul paramètre étant l'application choisie, et la ré-exécute si l'application change ; les autres vues ne s'exécutent que sur « Exécuter ». Le paramètre `anchor` est déjà prérempli par l'application choisie. Le sélecteur de graphe d'une vue par graphe liste les graphes de l'application, et pour une plateforme ceux de ses sous-applications (un `list_graphs` par application, fusionnés sans doublon). (2) *Présentation `diagram`.* Les lignes `source`, `target`, `label`, `count`, `kind` (lues par nom de colonne) sont dessinées en SVG : un placement par colonnes (le rang est le plus long chemin depuis une source, les arêtes qui ferment un cycle sont ignorées pour le rang), les nœuds nommés, les arêtes étiquetées « label · count », leur épaisseur croissant avec le compte, une couleur par `kind` avec sa légende, les arêtes parallèles écartées. Une ligne sans `target` ne nomme que son nœud et porte son compte. L'action « Mermaid » existe aussi pour ce format : `toMermaidDiagram(rows)` dans `@kanopai/mermaid` (testé). (3) *File de validation.* Chaque ligne porte une pastille de tri (`triage`) ; un filtre propose « À traiter » (tout sauf le hors périmètre, par défaut), puis les quatre classes avec leur compte ; le hors périmètre est masqué par défaut et son compte reste affiché (« N hors périmètre masqués »). Les comptes viennent du `summary` de la page (une table des classes, ou `by_triage`), sinon des éléments lus (un lot compte ses éléments). Un hub qui n'envoie pas de `triage` n'affiche ni pastille ni filtre. (4) *« Relancer un agent ».* Sur un lot ou un élément `agent_resolvable` qui porte `resolve`, le bouton copie dans le presse-papiers « Avec le skill kanopai-resolve, traite le lot <graphe> / <raison> : <JSON de resolve.arguments> » et l'affiche dans un panneau sous la ligne, à coller dans Claude Code ; si la copie est refusée, le texte reste à sélectionner.
- **Pourquoi.** Ronan ne pouvait pas utiliser l'écran Vues pour OFBiz (des vues sans rapport avec le périmètre, aucun schéma du système) et voulait savoir d'un coup d'œil ce qui vaut un agent, une personne ou rien. Le tri est calculé par le hub ; le frontend ne fait que le montrer et ouvrir le chemin le plus court vers la seconde passe, qui tourne dans le Claude Code du consultant (décision 4 du brief). Le placement en colonnes suffit pour une dizaine de composants et reste lisible sans bibliothèque de graphes.
- **Alternatives rejetées.** Rediriger l'écran Vues vers la vue par défaut : le retour à la liste bouclerait. Une bibliothèque de graphes à forces (dagre, d3-force, cytoscape) : une dépendance de plus pour un dessin que le placement par colonnes fait déjà, et le texte Mermaid reste là pour qui veut un autre rendu. Envoyer un paramètre `triage` au hub pour masquer le hors périmètre : le frontend ignore la forme exacte du paramètre, et les lots sont peu nombreux (63 sur la démo), donc le filtre se fait sur les éléments lus, sans changer les appels existants. Étendre les types du contrat dans ce paquet : le contrat est celui des autres paquets, le frontend lit `triage`, `resolve` et `summary` de façon tolérante (types locaux dans `components/queue/triage.ts`) et la présentation `diagram` comme une valeur de plus (`declaration.ts`).
- **Conséquence.** (a) Tant que le hub n'envoie pas `triage`, la file s'affiche comme avant, sans filtre. (b) Le filtre de tri est côté client : le compte « hors périmètre » d'un `summary` peut compter des éléments alors que la page ne liste que des lots. (c) Pour une plateforme, le sélecteur de graphe fait un `list_graphs` par sous-application (borné par leur nombre) et peut en faire un de plus quand les liens de containment arrivent après les applications. (d) Une vue par défaut déjà ouverte se ré-exécute à chaque changement d'application choisie, ce qui efface les paramètres saisis à la main sur cette vue. (e) Le nom des colonnes du diagramme est celui du brief ; une colonne absente donne des champs vides, une colonne `source` absente un diagramme vide.

# Partie 24. Ce que le code prouve remonte, les trous sont triés, une seconde passe tranche, la plateforme a ses cartes (2026-10-22)

Le product owner a décidé le 2026-10-22, sur le hub de démonstration (`docs/TRIAGE-MAPS-BRIEF.md`), de faire remonter ce que le code prouve, de trier les lots de la file, de laisser une seconde passe d'agent trancher et d'offrir à la plateforme ses cartes. Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 24.5 Le skill `kanopai-resolve` : la seconde passe d'agent, un lot par exécution (attention)

- **Décision.** `skills/kanopai-resolve/SKILL.md` décrit la seconde passe dans le Claude Code du consultant : un lot par exécution, 50 éléments au plus (au-delà, le curseur est rendu dans le rapport) ; pour chaque élément, la recherche dans le hub (`get_element`, `get_evidence`, `search_existing`, `find_elements`, `traverse`) puis dans le code (`KANOPAI_SOURCE_ROOT`) ; trois issues : réglé (preuve `code` ou `configuration` avec fichier et ligne, cible = un élément du graphe du lecteur, plus le lien corrigé par le principal du producteur du graphe quand l'agent est ce principal, sinon une proposition dans le rapport), `unresolvable` (preuve de famille `inference` portant `verdict` et `verdict_note`, par un principal outil) ou laissé pour une exécution ultérieure (aucun verdict). Les verdicts et les preuves de l'exécution partent dans une seule soumission `add_evidence` par lot. Le skill nomme les trois lots typiques (appelé non résolu du graphe technique, lien deviné du web UI, étape de process non réalisée), ce qui règle chacun, les pièges et les appels MCP exacts, et se termine par un rapport (réglés, irrésolubles, laissés, soumission, lot avant et après). `skills/README.md` passe de onze à douze skills.
- **Pourquoi.** Le product owner a constaté que la plupart des questions de la file se retrouvent en relançant une analyse, et veut savoir si un élément vaut une nouvelle passe ou exige un humain : le verdict le dit une fois, et l'élément sort de la file des agents au lieu d'être cherché de nouveau.
- **Alternatives rejetées.** Un exécuteur d'agents dans le hub (décision 4 du brief : la seconde passe tourne dans le Claude Code du consultant). Un verdict par élément en soumissions séparées : le diff et la boîte de revue seraient noyés. Laisser l'agent retirer la lacune du lecteur : la lacune est l'énoncé du producteur, elle disparaît quand il rejoue ou par le lien corrigé. Laisser un principal sans la famille `code` régler quand même : sa preuve est rétrogradée en `inference`, le skill dit de s'arrêter plutôt que de demander une autre clé.
- **Conséquence.** (a) Le skill suppose les attributs `verdict` et `verdict_note` du noyau (décision 3 du brief, autre paquet) et le champ `resolve` des lots `agent_resolvable` (décision 2) ; il renvoie à `describe_contract` comme référence si leur forme diffère. (b) Une preuve ne retire pas une lacune déclarée par un lecteur : l'élément reste dans le lot jusqu'au prochain rejeu du producteur, ce que le rapport dit. (c) Un lien corrigé dans un graphe que le principal ne peut pas écrire reste une proposition ; l'orchestrateur le vérifie en jouant le skill sur un lot du graphe technique du hub rechargé. (d) Le dossier `skills/` est copié tel quel dans le zip : aucun changement de livraison.
Le product owner a demandé le 2026-10-22, sur le hub de démonstration OFBiz, que les nœuds que le code réalise ne soient plus des questions, que les trous soient triés selon ce qui peut les lever (une relance d'agent, une personne, rien), et que l'écran Vues montre des schémas de la plateforme et de ses applications (`docs/TRIAGE-MAPS-BRIEF.md`). Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 24.3 `view@1.1.0` et trois vues de plateforme : le système, les couches d'une application, les éléments les plus connectés (attention)

- **Décision.** (1) Une version mineure de l'ontologie des vues, `view@1.1.0`, qui ajoute une seule valeur à l'énumération `presentation`, `diagram`. Une vue de cette présentation renvoie les colonnes `source`, `target`, `label`, `count`, `kind` : une ligne par arête (les deux extrémités, ce qu'est l'arête, le nombre de liens qu'elle résume, leur classe de relation) et une ligne par nœud qui doit s'afficher seul (`target` nul, `label` son nom, `count` les éléments qu'il contient, `kind` ce qu'il est). `run_view` la traite comme un tableau (colonnes, lignes, curseur ; ni `elements` ni `process_ids`) ; le frontend la dessine et l'exporte en Mermaid. Le fichier est `catalog/view/1.1.0.yaml`, copie à l'identique du brouillon `docs/proposals/view-1.1.0.yaml` (sans ligne `proposal:`), proposition 18 du README des propositions. `compose/config/seed-views.ndjson` déclare `view@1.1.0` et passe de treize à seize vues. Les descriptions de `cypher` et du graphe disent désormais qu'une sous-requête `CALL { }` est une simple lecture. (2) `view:system_map` (ancre, présentation `diagram`) : un nœud par application (la plateforme donnée et les applications qu'elle contient, comme les six autres vues d'ancre) avec le nombre d'éléments de ses graphes (`node_count`), une arête par couple ordonné d'applications et par classe de lien (`depends_on`, `implements`, `contains`, `concerns`, `derives_from`, `same_as`) avec le nombre de liens. Elle part des index des liens inter-graphes : pour chaque classe, une recherche sur `cross_graph_source` et une sur `cross_graph_target` avec `IN` sur les identifiants de graphes des applications ; un lien dont les deux extrémités sont dans des graphes de deux applications différentes est toujours inter-graphes d'au moins un côté, donc ces deux recherches le trouvent, et la seconde écarte ce que la première a lu pour ne pas compter deux fois un lien inter-graphes des deux côtés. Les comptes sont faits par couple de graphes dans la sous-requête puis sommés par couple d'applications. (3) `view:application_layers` (ancre, `diagram`) : les huit couches `template`, `entry_point`, `transaction`, `step`, `check`, `method`, `table`, `column` avec leur nombre d'éléments, et le nombre de liens entre deux couches par type de lien (`submits_to`, `calls_ajax`, `navigates`, `renders`, `calls_code`, `runs_transaction`, `embedded_sql`, `row_mapping`, `header_constant`, `code_implements`, `has_step`, `has_check`, `contains`) ; une recherche sur `Node(graph_id, type, retired)` pour les nœuds, trois sur `Rel(graph_id, link_type, retired)` pour les liens. Le graphe technique n'est lu que pour les nœuds `method` : jamais ses liens. (4) `view:component_map` (ancre, `map`) : les 200 éléments les plus connectés des graphes `web_ui`, `transaction_engine`, `data_access`, `process` et `functional` de l'application et les liens entre eux, pour descendre dans le détail ; le degré est compté sur les liens actifs `depends_on`, `implements`, `contains` et `concerns` dont aucune extrémité n'est une lacune, une recherche de `Rel(graph_id, retired)` par classe. Les trois ont des plans écrits à la main, des exécutions sur le magasin factice (une plateforme à deux applications avec liens croisés, une application avec ses couches, les éléments les plus connectés dont un seul isolé et le dépassement des 200 nœuds) et leurs lignes dans `docs/READ-LAYER.md`.
- **Pourquoi.** Le product owner a trouvé l'écran Vues inutilisable pour OFBiz : il voulait le système dessiné, puis une application, puis ses éléments. Les deux premiers sont des comptes sur beaucoup de liens (combien de liens relient l'interface d'un composant à la base d'un autre), pas des éléments que le hub contient : `map` renvoie des références d'éléments du hub, et un `table` de comptes est une liste de nombres. Une présentation de plus, sans mécanisme nouveau dans le noyau (`run_view` ne change pas), est la forme la plus petite. Partir des index inter-graphes coûte le nombre de liens inter-graphes des graphes de l'application, pas leur taille : c'est ce que la couche de lecture garde pour cela (`docs/READ-LAYER.md`, règle 2), et c'est la seule lecture de la plateforme entière qui reste dans le budget de dix secondes.
- **Alternatives rejetées.** Réutiliser `map` : ses lignes doivent contenir des nœuds et des liens du hub, et le plafond de 200 nœuds ne convient pas à un schéma de dix applications. Une opération MCP dédiée au système (`system_map`) : une opération de plus dans le contrat et un code qui lit le magasin, alors que les vues sont justement les lectures relues par une personne. Compter les liens en partant des nœuds de chaque graphe : parcourir des centaines de milliers de nœuds du graphe technique pour retrouver quelques milliers de liens entre composants. Ajouter un attribut ou un type d'élément pour porter les comptes : le hub n'a pas à stocker ce que la lecture calcule. Lire aussi les liens du graphe technique ou de la base pour les degrés de la carte : des millions de liens pour classer 200 éléments ; le code et les tables apparaissent par les liens `data_access` et `web_ui` qui les atteignent.
- **Conséquence.** (a) Les tests unitaires ne font pas tourner le Cypher : l'exécuteur est factice et les plans sont écrits à la main, « à confirmer par EXPLAIN sur le hub local » comme les autres vues. À vérifier sur le hub rechargé : que `USING INDEX SEEK r:DEPENDS_ON(cross_graph_source)` avec `IN` est accepté par le planificateur (sinon `plan_unavailable`), que la sous-requête `CALL { WITH ... UNION ALL ... }` n'ajoute aucun opérateur refusé par la vérification de plan, et le temps de `view:system_map` sur `application:ofbiz` (borne de dix secondes) et de `view:component_map`. (b) Un graphe `views` écrit en 1.0.0 reste en 1.0.0 (`replace: none`) et refuse la présentation `diagram` : le hub de démonstration doit être rechargé à neuf, et un hub de terrain garde ses treize vues tant que son graphe `views` n'est pas recréé ; c'est la même limite que pour `anchors@1.1.0` (partie 23.1). (c) Les liens des classes `precedes`, `contradicts`, `decides` et `denotes` ne sont pas dessinés dans la carte du système ; une application qui ne contient aucun graphe n'a pas de ligne. (d) Les arêtes sont orientées : un couple A vers B et B vers A font deux lignes. (e) Sur une plateforme, les compteurs de couches et de degrés additionnent tous les composants ; la carte des éléments est celle des 200 plus connectés de l'ensemble, pas de chaque composant : on descend en choisissant l'application. (f) `catalog.get("view")` rend désormais 1.1.0 : la synchronisation du catalogue écrit 26 versions dans le graphe de gouvernance (les tests suivent) ; la proposition 18 est à enregistrer sur le hub de démonstration comme les propositions 12 à 17. (g) Le frontend (paquet 5) reçoit une étiquette « schéma » pour la présentation dans `declaration.ts` ; le dessin des lignes est à lui.

# Partie 25. Frontend round 4 : les écrans utilisables par un client, après les deux revues UX (2026-10-22)

Le product owner a décidé le 2026-10-22, après les deux revues UX écrites sur le hub de démonstration OFBiz (`docs/ux-review/2026-10-22-demo-and-explanation.md` et `docs/ux-review/2026-10-22-results-and-reliability.md`), de corriger les écrans en deux phases et de changer deux règles du noyau (`docs/FRONTEND-ROUND4-BRIEF.md`). Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 25.1 Le noyau : un verdict ne cache jamais une question, une réalisation par un lien deviné est « à vérifier » (attention)

- **Décision.** (a) *Verdicts.* Dans `list_pending_decisions`, un verdict d'agent (`unresolvable` ou `resolved`) ne retire plus que le travail d'agent : un item par élément de nature `agent_work` dont le tri n'est pas `human` (sur OFBiz, les événements, couloirs et liens du processus en hypothèse), et les membres des lots (les compteurs restent nets des éléments `unresolvable`, comme avant). Un item `question_to_ask` ou `governance_decision`, ou trié `human` (une contradiction, une tâche ou une passerelle de processus, un impact ou une porte d'initiative), reste listé quel que soit son verdict, et l'item porte désormais le verdict (`PendingDecision.verdict {verdict, note, at, by}`, nul sur les lots et les items d'atelier). Les lectures par élément des contradictions, des hypothèses de processus et des questions d'initiative lisent donc tous les éléments ; la bascule entre items par élément et lot se fait sur les compteurs bruts, le compte d'un lot reste net. (b) *Réalisation.* La montée à `asserted` d'un nœud réalisé par le code (24.1) ne change pas, mais instruction enregistre avec `realized_by` le meilleur niveau des liens qui le réalisent, dans une nouvelle propriété réservée `realized_link_level` (`hypothesis`, `asserted` ou `confirmed`). L'explication dit `level_basis: "realized"` quand au moins un lien réalisant est `asserted` ou mieux, `"realized_unverified"` quand tous sont `hypothesis`, et porte `realized_link_level` ; `status_rule` et `next_step` ont un cas à eux (« realized by … through a hypothesis link (to verify) » ; l'agent vérifie le lien dans le code avec `kanopai-resolve` et y dépose une preuve code ou configuration). Le réalisateur retenu est choisi parmi les liens du meilleur niveau. Pass 3 re-dérive la cible quand un lien `implements` passe de `hypothesis` à `asserted` ou l'inverse. La file liste un nœud `asserted` dont `realized_link_level` vaut `hypothesis` comme `question_to_ask`, audience technique, tri `agent_resolvable`, avec un `resolve` qui nomme l'élément (`arguments.natural_key`, ajouté pour ce seul cas) et le message « réalisation à vérifier par un agent : le lien est une hypothèse » (anglais : « realisation to verify by an agent: the link is a hypothesis »). `describe_contract` (conventions `realization` et `verdicts`, sens du tri), `docs/DESIGN.md` (2.2, 4.1, 4.3, 4.4, list_pending_decisions, 11), `docs/READ-LAYER.md`, `VISION.md` (3.2 et 6.3) et le skill `kanopai-resolve` (un quatrième lot typique) le disent.
- **Pourquoi.** La revue 2 (constat 7) a montré qu'un verdict `unresolvable` sur une passerelle de processus la faisait disparaître de la file et de « Préparer un entretien », alors que seule une personne peut dire ce qui est décidé à cette étape : le passage d'agent supprimait les questions qu'il ne savait pas trancher, à l'inverse de VISION 3.2. Le constat 16 a montré que les 19 tâches de l'order-to-cash portent la même pastille `asserted` qu'un nœud lu dans le code, alors que les liens qui les réalisent sont devinés : mesuré sur le hub v0.19, les 19 tâches réalisées le sont par 83 liens `implements`, tous en `hypothesis`. Le product owner a gardé la montée à `asserted` (décision 24.1) ; il fallait que le hub dise sur quoi elle repose et la mette dans la file.
- **Alternatives rejetées.** Ne pas faire monter une réalisation par un lien deviné (la laisser en `hypothesis`) : cela revient sur la décision 24.1 et remet les 19 tâches dans les questions pour le métier, alors qu'un agent peut vérifier le lien. Un indicateur booléen (`realized_unverified: true`) plutôt que le niveau du lien : le niveau dit la même chose et sert aussi à l'affichage (« lien supposé »). Un compteur `realized_unverified` dans `GraphCounts` pour éviter la lecture : les compteurs d'un graphe ne sont recomptés qu'à l'apply de ce graphe, or la réalisation d'une tâche change quand un autre graphe (le web UI, le technique) est versé ; un compteur périmé à zéro cacherait des items. Lire les nœuds à vérifier de tous les graphes : les graphes de code ont des centaines de milliers de nœuds `asserted` et leurs nœuds sont ceux des lecteurs (famille `tool`), qu'une réalisation ne fait pas monter ; ils sont exclus. Un lot pour plus de 50 nœuds à vérifier par graphe : `list_gaps` ne sait pas filtrer sur la base de réalisation ; les 50 premiers par identifiant sont listés, le paquet du lot par famille (R1) pourra ajouter le filtre. Retirer la question après un verdict `unresolvable` d'un agent sur une réalisation à vérifier : c'est une question, elle reste avec son verdict pour qu'une personne tranche.
- **Conséquence.** (a) Sur le hub rechargé, les 19 tâches de `process/ofbiz-order` restent `asserted` mais deviennent `realized_unverified` et entrent dans la file comme 19 questions qu'un agent peut trancher (nature `question_to_ask`, audience technique) ; la file de `application:ofbiz-order` grossit d'autant. (b) Un nœud réalisé stocké avant cette règle n'a pas `realized_link_level` : il est lu comme réalisé vérifié jusqu'à sa prochaine re-dérivation ; le hub de démonstration est rechargé à neuf, un hub de terrain l'est à la prochaine soumission qui touche la tâche ou ses liens. (c) La nature `question_to_ask` avec le tri `agent_resolvable` reproduit, pour ces items, l'ambiguïté que la revue 2 relève sur les passerelles (constat 5, P8) ; le brief l'a voulu ainsi, le frontend (phase 2, décision 3d) distingue la pastille. (d) Le nouveau champ `verdict` et `resolve.arguments.natural_key` sont optionnels dans le type TypeScript et le schéma MCP (objets tolérants) : les fixtures du frontend compilent sans eux. (e) Les compteurs ne retirent toujours que les `unresolvable` alors que les lectures par élément du travail d'agent écartent aussi `resolved` : c'est l'écart R2 de la revue 2, laissé au paquet du lot par famille.
Le product owner a décidé le 2026-10-22, après les deux revues UX du hub de démonstration OFBiz (`docs/ux-review/`), de corriger d'abord ce que les écrans disent faux, puis de refaire l'accueil, le processus, la seconde passe en lot et les preuves (`docs/FRONTEND-ROUND4-BRIEF.md`). Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 25.2 Frontend : les écrans disent ce que le hub dit (attention)

- **Décision.** (1) *Les liens traversent les graphes.* L'inspecteur, les liens d'une question d'atelier (`ElementLinks`), la page d'un élément et le voisinage appellent `traverse` avec `graphs` : le graphe de l'élément, `anchors`, les graphes qui partagent une application avec le sien, ceux de l'application choisie, puis le reste de la portée, au plus 20 (`LIMITS.traverseGraphs`), dans cet ordre pour que la borne coupe le plus lointain. La portée est celle de l'application choisie : ses graphes, ceux de ses sous-applications pour une plateforme, ceux de sa plateforme pour un composant (un `list_graphs` par application, lus une fois par `HubContext`, `scopeGraphs`). Si les graphes ne se lisent pas, la traversée retombe sur la portée par défaut du noyau. Le `frontier` du noyau s'affiche sous les liens : « N liens dans <graphe> », chacun un lien vers la page du graphe. L'autre bout d'un lien mène à la page de l'élément (en place, avec un second lien « ↗ », là où l'écran sélectionne dans le processus). (2) *L'application par défaut est la plateforme* quand le hub en a une (sinon la première), sans choisir avant d'avoir lu les liens de containment ; un choix mémorisé gagne. (3) *La recherche d'une plateforme* lit la plateforme puis chaque sous-application (`search_existing`, 20 par appel, fusionnés sans doublon) et, pour une clé naturelle, tous les graphes de la portée ; les résultats sont les éléments d'abord, les références non résolues repliées sous « Références non résolues (n) ». (4) *La file lit les comptes du noyau.* L'en-tête dit « N décisions à traiter » (`counts.total` moins `counts.by_triage.out_of_perimeter`), le badge de la barre latérale dit le même nombre, les pastilles de tri viennent de `counts.by_triage` (des décisions, pas des éléments) ; la classe masquée reste affichée avec son compte, le nombre d'éléments qu'elle porte (une lecture `triage: ["out_of_perimeter"]`) et une ligne qui dit ce qu'elle est ; la pastille « Hors périmètre » lit le hub avec `triage`. Les compteurs par nature et par audience restent ceux du noyau, avec une ligne qui dit qu'ils comptent aussi les décisions masquées. (5) *Un groupe = une nature × un tri.* Chaque section se découpe en groupes sous un en-tête (pastille, titre français, nombre de décisions) ; l'action suggérée du noyau et la phrase de tri qu'il colle au bout des raisons sont dites une fois par groupe, les lignes gardent le reste de leur raison et n'ont plus de colonne « Action suggérée » (sauf une décision `human` ou sans tri, qui garde ses textes). La phrase est la fin que partagent les raisons du groupe, prise à son premier mot en majuscule ; le noyau ne l'expose pas autrement. (6) *« Relancer un agent » est dans l'en-tête du groupe `agent_resolvable`,* plus dans la colonne « Déplier » : un bouton par groupe, un prompt qui nomme le skill, le budget (50 éléments, un lot par run) et, pour chaque lot, son `unfold` mot pour mot (opération, arguments, curseur), pour un élément seul les `resolve.arguments` du noyau une fois par classe. Une confirmation « Copié dans le presse-papiers » reste affichée ; si le navigateur refuse (hub servi en http), le texte est sélectionné et le dit. (7) *« Tout cocher »* ne prend plus que les questions pour une personne (`question_to_ask` dont le tri est `human` ou absent) ; le bouton disparaît quand il n'y en a pas, la case de chaque ligne reste. Le reste de la file et « Tout cocher le reste » de l'entretien suivent la même règle. (8) Le libellé d'un élément de la file, d'un échantillon et d'un lot dépliés mène à la page de l'élément. (9) Les fixtures viennent du hub : `frontend/test/fixtures/ofbiz/*.json` (file de la plateforme et de Order, les 11 lots hors périmètre, ancres et containment, graphes des onze applications, la tâche « Store the order » avec sa preuve, la traversée sans et avec les graphes, deux recherches), servies par `frontend/test/ofbiz-hub.ts` ; le faux MCP applique la portée de `traverse` comme le noyau (`graphs`, `frontier`) et le filtre `triage` de `list_pending_decisions` avec `counts.by_triage`.
- **Pourquoi.** La revue 1 (constat 1) et la revue 2 (constats 3, 4, 1, 12, 13) disent le même défaut : l'écran contredisait le noyau, et les tests passaient parce que le faux MCP ignorait ce que le vrai applique. Une tâche montrait 3 liens quand le hub en tient 16 (4 réalisations, 9 tables) ; la file affichait 70 462 « à traiter » pour 29 décisions ; 57 lignes sur 60 répétaient deux paragraphes. Le frontend ne calcule rien que le noyau calcule : il choisit les graphes à lire, montre les comptes et le texte du noyau, et ne les dit qu'une fois. L'exclusion des items `agent_resolvable` de « Tout cocher » suit la revue 2 (P4) : sinon les six passerelles feraient un entretien métier avec du travail d'agent.
- **Alternatives rejetées.** Appeler `traverse` avec tous les graphes du hub : la borne est 20 et la plateforme OFBiz en a 27. Un second appel avec les graphes du `frontier` : deux allers-retours pour ce qu'un ordre de priorité règle, et le `frontier` dit déjà ce qui reste. Faire retirer la phrase de tri par le noyau : c'est la proposition P3 de la revue 2 (table de messages, noyau), hors de ce paquet ; la fin commune des raisons la remplace sans mettre de texte dans React et tombe d'elle-même quand le noyau sépare la phrase. Un bouton par lot, comme avant : 29 boutons pour 18 prompts distincts (revue 2, constat 10) ; le prompt du groupe liste les lots et le skill en prend un par run, une soumission par lot. L'estimation, l'identifiant de lot et le suivi sont le chantier de la passe en lot (phase 2). Grouper par nature seule : les six passerelles et les lanes ne se distinguent que par le tri. Rendre `scopeGraphs` global au module : un cache par fournisseur évite qu'un test, ou un changement de hub, lise la portée d'un autre.
- **Conséquence.** (a) La traversée des panneaux attend la liste des graphes (un `list_graphs` par application de la portée, onze pour OFBiz) puis l'élément ; elle est faite une fois par application choisie. (b) Au-delà de 20 graphes, les plus lointains ne sont pas lus : leurs liens sont dans le `frontier`. (c) L'en-tête et le badge de la file disent « à traiter » seulement quand le hub envoie `by_triage` ; sans lui, « en attente » et rien de masqué. (d) Les compteurs par nature (63 « travail d'agent » sur OFBiz) comptent les 11 décisions masquées ; la ligne le dit, le noyau ne les donne pas autrement. (e) La phrase de tri est repérée sur au moins deux raisons ; un groupe d'une décision garde sa raison entière. (f) `triage`, `resolve`, `by_triage` restent optionnels dans le type TypeScript (24.2 b) ; le frontend ne lit plus de `summary`. (g) Hors de ce paquet : la table des messages (ponctuation, nombres, 24.2), les règles du noyau (décision 1 du brief), le lot en masse et le panneau « Passes d'agent » (phase 2). Le test `scope-diagram` attendait « diagramme » pour la présentation nommée « schéma » depuis la fusion 1bfffc3 : corrigé.

## 25.3 Frontend : l'accueil remplace Parcours, la carte du système se lit et se clique (attention)

- **Décision.** (1) *L'accueil.* L'adresse `/` ouvre l'accueil de l'application choisie (`pages/home`) ; Parcours disparaît de la barre latérale (« Accueil » est la première entrée) et `/parcours` renvoie à `/`. La file de validation passe à `/file` (et `?triage=human` l'ouvre sur une classe de tri : le filtre se lit dans l'adresse à l'ouverture, rien d'autre ne change dans la file). L'accueil montre le nom lisible de l'application et sa description (les attributs de l'ancre), ce dont elle est faite (un bloc par ontologie, nom français au-dessus de l'id : Code, Écrans et URL, Services, Accès aux données, Base de données, Processus, Fonctionnel, Initiative ; éléments connus et références non résolues à part, nombres en fr-FR ; le nombre « connus » est celui du noyau (nœuds + liens) moins ses `gap`), ses processus (un `find_elements` par graphe de processus de la portée, chacun un lien vers la page du processus) et, pour un composant, sa plateforme et ce que la plateforme porte pour lui (code, accès aux données, base). Pour une plateforme : la carte du système, puis les composants en cartes (libellé, description, nombre de graphes et d'éléments connus ; un clic choisit le composant et ouvre son accueil). (2) *La carte du système* est `view:system_map` lue par `run_view` et dessinée dans un composant à elle (`SystemMap.tsx`, mise en page pure dans `systemMap.ts`, que le test mesure sur les lignes enregistrées) : la plateforme au centre, un nœud par application sur une ellipse avec le libellé de l'ancre (jamais l'id), une arête par paire (les lignes des deux sens sont additionnées ; l'infobulle dit le total et, par sens, la classe de lien en français), le compte écrit sur chaque rayon et rien sur les 28 cordes entre composants (leur compte est dans l'infobulle et le tableau), un viewBox fixe de 940 × 640 qui s'adapte à la largeur du conteneur. Si des étiquettes sont trop longues pour que les cases se tiennent à part, ou s'il y a plus de douze composants, la mise en page ne dessine que les plus gros et le dit (« n'est pas dessinée »), le tableau les garde tous. Un clic sur un nœud choisit l'application et ouvre son accueil ; un clic sur une arête ouvre `view:component_map` sur l'application où mène la ligne la plus lourde de la paire (le composant pour un rayon) ; ce sont de vrais liens `<a>` (clavier, clic milieu). L'export Mermaid reprend les mêmes lignes par `@kanopai/mermaid`, les applications nommées par leur libellé. Le tableau sous le dessin est la matrice des mêmes paires, les deux sens additionnés. (3) *Les parcours* sont quatre sections de l'accueil dont chaque étape est un lien : explorateur, vue avec le paramètre `application` rempli (le graphe de processus pour une vue de graphe), page du processus d'un processus que le hub tient, file ouverte sur le tri `human`. Une étape dont la cible n'existe pas sur ce hub est grisée avec « rien à montrer sur ce hub » et la raison entre parenthèses (aucun graphe de processus, aucun graphe fonctionnel, paramètre à saisir) ; aucun lien ne mène à un graphe absent. Les étapes ont changé pour les cartes que Parcours n'atteignait pas (carte du système pour une plateforme, couches, éléments les plus connectés, tables sans définition). (4) *L'explorateur* (revue 1, P11, constats 10, 11, 19) : nom français de l'ontologie au-dessus de l'id sur les cartes de graphe, la page du graphe et l'accueil ; chiffres et pastilles en fr-FR ; sur la page d'un graphe les types de nœud avant les types de lien (le catalogue dit lesquels : un `get_catalog` par page de graphe) ; la liste d'éléments par défaut sans les références non résolues (le hub filtre sur un statut à la fois : les pages sont lues telles quelles et les `gap` retirés ici, les pages suivantes se lisent seules, cinq au plus, tant qu'une page entière d'éléments connus n'est pas affichée ; un type ou un statut choisi par la personne n'est jamais filtré) avec la case « Afficher les références non résolues » ; le fil d'Ariane en liens, le nom de l'élément ou de la vue au lieu de l'id. (5) *Ancres.* `demo/ofbiz/load/anchors.ndjson` redit la plateforme (« Apache OFBiz ») et les dix composants avec un nom court et une description d'une ligne ; « OFBiz Framework » remplace le long nom entre parenthèses. Les fixtures du frontend portent ces noms (modifiés à la main : le hub de démonstration chargé avant ce changement garde les anciens), plus la carte du système, le catalogue réduit, deux graphes, le processus et la première page du graphe de code.
- **Pourquoi.** La revue 1 (constats 2, 3, 4, 10, 11, 18, 19 ; propositions P5, P6, P11, P17) a montré que l'entrée du hub ne disait rien de l'application, que la carte du système était un ruban de 3 143 × 196 px dont aucun nœud ne se cliquait, et que Parcours menait à des formulaires vides et à un graphe `process/ofbiz` qui n'existe pas. L'accueil assemble ce que le noyau sait déjà (graphes, comptes, carte, processus) en « système → application → couche » sans rien calculer de plus que des sommes de ses comptes.
- **Alternatives rejetées.** Garder la file à `/` et mettre l'accueil ailleurs : le brief veut l'accueil à l'entrée. Dessiner la carte avec `ResultDiagram` : un autre paquet le modifie, et son rangement par rang donne le ruban ; la carte radiale est un composant à part. Étiqueter aussi les cordes : 28 étiquettes se recouvrent, la mesure du test l'interdit ; le total est dans l'infobulle et le tableau. Un appel de lecture dédié pour séparer types de nœud et types de lien : le catalogue le dit déjà. Filtrer les `gap` côté noyau (`find_elements` à plusieurs statuts) : c'est un changement de lecture, hors de ce paquet. Remplir les paramètres libres (`datum`, `prefixes`, `rule`) par un exemple lu dans le hub : une règle ou une table choisie au hasard est un faux guide ; les sélecteurs de la proposition P10 (paquet des vues) lèveront ces étapes grisées. Le contrôle d'existence des vues par un `find_elements` sur le graphe des vues : les vues de base sont chargées sur tout hub, et la page d'une vue dit déjà qu'elle n'existe pas.
- **Conséquence.** (a) La file n'est plus à `/` : tout lien ou test qui l'ouvrait par la racine passe par `PATHS.queue` ; les tests des autres paquets qui rendent `/` pour la file sont à ajuster à la fusion. (b) Le hub de démonstration chargé avant ce commit montre « ofbiz » et les descriptions d'amorce tant qu'il n'est pas rechargé avec le nouveau fichier d'ancres (la soumission du fichier reste une revue du steward). (c) Une plateforme de plus de douze composants, ou de composants aux libellés très longs, est dessinée en partie ; le tableau est complet. (d) Les étapes de parcours qui demandent une règle, une donnée ou un préfixe restent grisées partout, y compris sur un hub qui a un graphe fonctionnel, jusqu'aux sélecteurs (P10). (e) Chaque page de graphe lit le catalogue (166 Ko sur le hub de démonstration, toutes ontologies et versions) ; sans lui l'ordre par nombre d'éléments revient et la colonne « Nature » disparaît. (f) La carte lit une page de la vue ; au-delà de 200 lignes elle suit les pages (cinq au plus). (g) Hors de ce paquet : la vue « couches » en pile (P7), la carte des éléments lisible (P8, `component_map`), le sélecteur de vues et les pickers (P9, P10), la superposition des réalisations sur le processus (P12, paquet 3b).
## 25.4 Frontend : le processus dessiné avec ce qui le réalise, ses chemins en blocs, ses couches en pile (attention)

- **Décision.** (1) *Sous chaque tâche et dans le panneau.* Le diagramme écrit sous chaque tâche une ligne du genre « 2 services · 2 méthodes · 9 tables », calculée dans le navigateur à partir des liens que `readProcessGraph` lit déjà (`ui_realizes`, `engine_realizes` et `implemented_by` vers la tâche, `uses_data` depuis elle), sans appel de plus. Les éléments sont rangés par leur type de nœud en cinq genres, dits dans l'ordre écrans, URL, services, méthodes (« éléments de code » quand un fichier ou une classe s'y mêle), tables ; chaque élément compte une fois, un lien `gap` ou une référence non résolue n'est pas un réalisateur et est dit à part. La ligne est en pointillé quand l'explication de la tâche dit `realized_unverified` ; un clic sur la ligne vaut un clic sur la tâche. Le panneau de l'inspecteur gagne en haut une section « Réalisé par » (`components/RealisedBy.tsx`, une importation et une ligne dans `Inspector.tsx`) : les mêmes éléments par genre, chacun un lien vers sa page avec son libellé (la clé en info-bulle), lus dans la traversée que l'inspecteur fait déjà sur les graphes de l'application ; quand l'explication de l'élément dit `realized_unverified`, la ligne « réalisation à vérifier : le lien est une hypothèse » ; une tâche que rien ne réalise le dit. L'en-tête compte en français (« 5 couloirs · 19 tâches · 6 passerelles · 3 événements · 31 flux » : 30 flux de séquence et 1 flux de message), la case « Masquer les data objects » n'existe que si le processus en a, l'identifiant du graphe (`process/ofbiz-order`) est une info-bulle sur « Processus » et sur le type de l'inspecteur. (2) *Les chemins par tâche.* Le résultat d'une vue `paths` est lu en un bloc par premier élément : la tâche, puis une ligne par genre avec les éléments en pastilles (leur libellé, la clé en info-bulle), le type de lien dit une fois sur la ligne (« Code · implemented_by », « Tables · embedded_sql ») au lieu des libellés de 150 caractères des liens, les réalisateurs non résolus à part, « rien ne le réalise » quand il n'y a rien. La vue `view:task_code_paths` suit en plus `ui_realizes` et `engine_realizes` (au plus 100 tâches, 500 liens de réalisation au lieu de 300, 1 000 lignes) ; ses colonnes deviennent `task`, `realised_by`, `realiser`, `access`, `data` (elles se nommaient `implemented_by` et `code`) et son nom « What realises each task, to the tables ». (3) *Les couches en pile.* Le résultat de `view:application_layers` est une pile de six tuiles, Écrans, URL, Services (transactions, avec leurs étapes et leurs contrôles), Code, Tables, Colonnes, avec les comptes du hub, chaque compte un lien vers la page du graphe de l'application qui porte le plus de ce type, ouverte sur ce type (la page du graphe lit `?type=`) ; sous la pile, ce qui relie deux couches en une phrase (« Écrans → URL navigue vers 2 682 · envoie vers 1 486 »). Des lignes qui ne portent aucune de ces couches retombent sur le diagramme générique. La vue gagne une arête `entry_point` vers `transaction`, libellé `runs_service`, qui joint une URL au service qu'elle lance (le `handler` d'une requête de contrôleur, `service:<nom>` ou `service-multi:<nom>`, et la clé `transaction:<nom>` dans les graphes de l'application, par la recherche de la clé unique avec `USING INDEX SEEK`). Sur un composant, elle compte aussi les méthodes de la plateforme que ses liens atteignent (`code_implements` de ses graphes et `calls_code` de ses gabarits, au plus 5 000, rassemblées une fois avec un `UNION`) et les tables que ces méthodes touchent par un graphe `data_access` (une expansion depuis la liste), en lignes de nœud `method` et `table` et une arête `method` vers `table` par type de lien ; sur la plateforme la liste est vide et ces lignes n'existent pas. (4) *Des noms lisibles.* Ces écrans montrent des libellés ; une clé, un identifiant de graphe ou un type de lien n'apparaît qu'en info-bulle ou dans le mot de type dit une fois (« implemented_by »). (5) *Les fixtures.* Le graphe du processus (nœuds et quatre classes de liens), les deux vues et la tâche « Store the order » (réenregistrée : son explication dit `realized_unverified`) sont enregistrés depuis le hub rechargé dans `frontend/test/fixtures/ofbiz/` ; les deux vues révisées ne peuvent pas tourner sur le hub avant leur approbation, leurs résultats sont donc construits à partir des liens du hub avec la logique du nouveau Cypher et marqués ainsi dans le README ; le Cypher lui-même est testé sur le faux magasin comme les autres vues de base (`server/test/read/run-view.test.ts` : texte, plans, exécution sur des lignes fournies).
- **Comment les vues révisées arrivent sur un hub.** Le lanceur soumet `config/seed-views.ndjson` une seule fois par dossier de données (`seedViews` dans `scripts/package/template/bin/kanopai.ts`, marqueur `<données>/seed-views.applied`) : un hub rechargé à neuf, comme le hub de démonstration après reconstruction du zip, applique les seize vues, révisées comprises, à son premier démarrage (soumission du steward, revue automatique de `steward-2`). Sur un hub déjà démarré le marqueur empêche une seconde application : arrêter le hub, supprimer le marqueur, redémarrer (la soumission est un `upsert_node` par clé, elle remplace le Cypher et les descriptions des vues), ou soumettre le fichier à la main avec la clé du steward et faire approuver par `steward-2`. Tant que le hub porte les anciennes vues, le frontend marche : les chemins se groupent avec les anciennes colonnes (une tâche n'a alors que son code et ses tables) et la pile se dessine sans l'arête des services ni les méthodes et tables d'un composant. Le hub de démonstration chargé sur `0095f95` porte encore les anciennes vues.
- **Ce que les tests ne prouvent pas.** Le nouveau Cypher n'a été ni exécuté ni expliqué (`EXPLAIN`) sur un Neo4j : le hub n'accepte pas de vue non approuvée, et le lancement d'un second serveur Neo4j de test a été refusé par le contrôle des permissions. Les plans des tests sont écrits à la main d'après les index, comme ceux des autres vues de base (« à confirmer par EXPLAIN sur le hub local », en tête de `run-view.test.ts`). À confirmer au premier démarrage : que `run_view` ne refuse pas `view:application_layers` (`partition_scan` si le planificateur ne prend pas l'index unique `Node(graph_id, natural_key)` pour la clé du service, ou à cause de la sous-requête `CALL` imbriquée du `UNION` des méthodes atteintes) et le temps de la vue sur la plateforme (la jointure fait une recherche de clé par URL qui nomme un service, 3 394 sur OFBiz). Si le plan est refusé : retirer le `USING INDEX SEEK` de la recherche de la clé, ou la sous-requête imbriquée (ne compter alors que `code_implements`).
- **Pourquoi.** La revue 1 (constats 1, 9, 12, 13, 14, propositions P7, P12, P13) dit que la meilleure scène de la démonstration, le processus de la commande à l'encaissement dont les 19 tâches sont montées à `asserted` par le code, perd son effet : aucune tâche ne montre les écrans, services et tables qui la réalisent, le diagramme des couches parle en noms de types et laisse les 3 564 services sans lien, un composant n'a ni code ni tables, et les chemins répètent « Store the order » 18 fois avec des clés de 200 caractères. Mesuré sur le hub : 118 liens de réalisation et 61 `uses_data` pour 19 tâches, tous en `hypothesis`, d'où les 19 lignes en pointillé ; 29 des 61 `ui_realizes` viennent d'URL et non d'écrans, d'où deux genres.
- **Alternatives rejetées.** Un seul mot « écrans » pour les gabarits et les URL : près de la moitié des liens d'écran sont des URL. Compter les tables de la ligne sous la tâche par les accès du code, comme les chemins : la ligne dit ce que le processus déclare (`uses_data`, 9 tables pour « Store the order »), les chemins disent ce que son code touche (17) ; deux sources, chacune sous son nom. Joindre l'URL au service par la classe Java (le `contains` de la classe vers la méthode, puis `code_implements` de la classe vers la transaction) : la classe `OrderServices` implémente des dizaines de services, l'URL serait liée à tous ; le `handler` donne le service exact. Chercher la plateforme du composant par un second `OPTIONAL MATCH` sur le lien de contenance et lire ses graphes : cela compterait toutes les méthodes de la plateforme (15 812) au lieu de celles que le composant atteint ; l'expansion depuis les méthodes atteintes ne lit que celles-là. Chercher le service d'une URL dans les graphes des autres composants : sur Order, 129 des 354 URL qui nomment un service le trouvent dans ses propres graphes, les autres lancent des services d'autres composants ; la vue ne lit que les graphes de l'application, lire ceux de la plateforme est une autre question. Faire ré-appliquer les vues de base par le lanceur quand le fichier change (un hachage dans le marqueur) : c'est un mécanisme de plus dans le lanceur, présenté ici plutôt que fait ; à décider si les hubs de terrain doivent recevoir les vues révisées sans geste manuel. Garder les anciens noms de colonnes avec des lignes d'écran et de service dans `code` : une colonne qui ment dans le tableau brut et dans l'export.
- **Conséquence.** (a) Le frontend lit une vue révisée ou non : les chemins se groupent par la première colonne, quelles que soient les colonnes, et la pile accepte l'absence des lignes ajoutées ; deux lignes de nœud du même type (celle d'une couche et celle des éléments atteints) sont additionnées. (b) `view:application_layers` sur un composant ajoute au plus 5 000 méthodes à sa liste et une expansion de leurs liens sortants ; sur la plateforme la liste est vide et le coût ajouté est la recherche des clés de service. (c) La page du graphe s'ouvre sur un type par `?type=`, ce que les tuiles utilisent ; le filtre de type de la page garde son état local. (d) Le nom anglais de la vue des chemins change (« What realises each task, to the tables ») ; les noms français des vues sont la proposition P9 de la revue 1, dans un autre paquet. (e) `server/test/read/run-view.test.ts` fixe le texte des deux Cypher : un changement de texte casse ses tests de texte, pas seulement le plan.
## 25.5 La seconde passe en lot : le filtre de verdict, les familles, un prompt par passe, le panneau « Passes d'agent » (attention)

- **Décision.** (1) *Lecture.* `list_gaps` et `find_elements` prennent `verdict` (`none`, `unresolvable`, `resolved`, `any` ; `any` par défaut) : `none` est ce sur quoi une passe démarre, les deux autres ce que le panneau liste. Chaque vue d'élément porte son `verdict {verdict, note, at, by}` quand il y en a un (`ElementView.verdict`, donc aussi `get_element`). Le filtre est une égalité sur `agent_verdict`, évaluée sur les lignes de l'index de partition déjà parcouru, comme les autres filtres d'attributs. (2) *Compteurs.* Les compteurs d'un graphe comptent `resolved` à côté de `unresolvable` (`GraphCounts.resolved`, même forme ; `recountGraph` regroupe par verdict au lieu d'un booléen) ; les lots sont nets des deux (c'était déjà le cas des lectures par élément depuis 5499a04) et chaque lot dit combien il en laisse de côté : `lot.judged {unresolvable, resolved}`, tel que `count + unresolvable + resolved` est ce que le listing sans filtre lit. Pour un lot fait des compteurs (un état ou une raison de gap), le nombre est exact ; pour le lot des liens, c'est ce que les compteurs de l'état tiennent moins les nœuds jugés déjà lus ; pour un lot d'initiative typé, deux comptages bornés par type ; les lots d'atelier n'en portent pas. (3) *`resolve.arguments`* devient le `unfold` du lot mot pour mot (`operation`, `arguments`, `cursor: null`) plus `family` et `triage` (et `natural_key` pour une réalisation à vérifier). La famille est (ontologie, état, raison du gap, nature) : `key` vaut `<ontologie>:<état>:<raison ou ->:<nature>` (sans barre oblique, pour qu'un `run_id` `<passe>/<famille>/<graphe>` se coupe aux deux premières), `label` est dans la langue du serveur (huit clés de la table des messages, les deux langues, testées clé par clé). Les graphes `data_access` lisent le même code que `technical` : leurs appels non résolus sont de la famille du code (le tableau de la revue compte 63 982 = 63 965 + 17). Pour un élément qui n'est pas dans un lot, le `unfold` est la classe de son graphe, de son état et de sa nature, tous types confondus : les 15 éléments du processus (passerelles, événements, couloirs, processus) sont un lot pour la passe, ce qui remplace les trois prompts de 6, 3 et 5 éléments de la revue. (4) *Skill.* Une section 10 « Batch » dans `kanopai-resolve` : une liste de lots dans l'ordre, une soumission par lot avec `tool.run_id = <passe>/<famille>/<graphe>`, départ sur `verdict: "none"`, budget 50, le rapport de la passe comme `note` d'une preuve partagée de `header.evidence_catalog` (cible `kanopai-resolve:<run_id>`) que chaque verdict du lot cite avec `{"ref": ...}` à côté de sa preuve en ligne, la dernière ligne du rapport étant `advice: continue|reader|accept <phrase>`, les conditions d'arrêt, le tableau final. Un test de soumission (sur le magasin en mémoire) vérifie que cette forme passe la validation, garde le verdict de l'élément et enregistre la note. (5) *Frontend.* Au-dessus du travail d'agent, un bloc « Seconde passe d'agent » : l'action du noyau dite une fois dans son en-tête, une ligne par famille sur tous les graphes de la portée (lots, éléments sans verdict, jugés, dernière passe) qui se déplie en lots, et un lot en éléments comme aujourd'hui (`LotUnfold`, ou la liste des éléments d'une classe), une case par famille (cochées par défaut), plus de bouton « Relancer un agent ». « Préparer la passe (n familles) » affiche l'estimation étiquetée (« mesuré le 2026-10-22 : environ 10 min et 200 k tokens pour 50 éléments », puis le calcul pour les lots pris, 50 éléments au plus par lot) et copie UN prompt : l'identifiant `resolve-<date>-<n>`, l'adresse MCP du hub (l'origine de la page et `/mcp`, jamais une clé), pour chaque famille son lot échantillon (le plus grand) avec son `resolve.arguments` mot pour mot, le `run_id`, les règles de la section 10 et le tableau final à rendre ; une confirmation « Copié dans le presse-papiers » s'affiche, et le texte est sélectionné quand le navigateur refuse. « Étendre à la famille » copie le prompt des autres lots d'une famille, sous un nouvel identifiant. Le navigateur garde la passe (identifiant, lots, compteurs avant) comme il garde les séances d'atelier (`kanopai.batches.<application>`). Sous le bloc, et sur la page de l'application de l'explorateur, un panneau « Passes d'agent » lit `list_submissions` sur chaque graphe de la portée (sous-applications comprises), retient celles dont `tool.name` est `kanopai-resolve`, les groupe par le préfixe de `run_id`, et montre pour chaque lot son état (en attente, soumis avec l'identifiant et le statut, appliqué), le compte avant → après (celui du noyau, relu avec le panneau), ce que la passe a tranché (la baisse du lot au-delà des verdicts), résolu et jugé non tranchable, le rendement de la famille et le conseil du rapport (lu par un élément jugé du lot : `list_gaps` avec le filtre, puis `get_evidence`). Chaque compte de verdicts ouvre les éléments jugés, avec la note de chaque verdict et le lien vers la page de l'élément. Le panneau se relit toutes les 30 s tant qu'une passe de moins de 24 h a un lot non appliqué, et relit la file avec lui. Les lots du bloc ne sont plus des lignes des tableaux par nature : l'en-tête du groupe garde le compte du noyau et dit « dont N lots dans « Seconde passe d'agent » ».
- **Pourquoi.** La revue 2 (constats 8 à 11 et 22, proposition P9) a mesuré que la seconde passe n'existait qu'en 29 boutons pour 18 prompts d'un lot, sans estimation, sans suivi et sans trace de ce qu'elle règle : couvrir les 68 085 éléments résolubles demanderait environ 1 370 passes de 50 éléments, soit 230 heures et 275 M de tokens au rythme mesuré. Une passe par famille (un échantillon) coûte cinq lots et donne une mesure par famille, d'où la suite se choisit (continuer, ajouter un lecteur, accepter les écarts) ; le run du matin le montrait déjà (30 « unresolvable » sur 50 étaient des récepteurs du JDK, ce qui regarde un lecteur). Le filtre de verdict évite de relire à la deuxième passe les 50 mêmes éléments ; les compteurs nets des deux verdicts remettent d'accord le compte d'un lot et son listing (constat 9) ; un prompt qui reprend le `unfold` tel quel ne demande plus de traduction (constat 11) ; le suivi se lit dans ce qui arrive au hub, qui ne lance aucun agent.
- **Alternatives rejetées.** Une famille par ontologie sans plier `data_access` : six familles au lieu des cinq du tableau de la revue, et deux lignes pour le même appel non résolu du code. Garder l'ancien `resolve.arguments` (`graph_id`, `status`, `type`…) et laisser le frontend le traduire en opération : c'est le défaut du constat 11. Un seul `judged` booléen au lieu des deux compteurs : le panneau distingue « non tranchable » (une personne ou un lecteur) de « résolu » (la cible est nommée). Recompter `judged` par une requête à chaque lecture, pour tous les lots : les compteurs du graphe, écrits à l'apply, le donnent exactement pour les lots d'état et de raison, qui sont presque tous. Un enregistrement de la passe dans le hub (une table de lots, des états) : le hub ne lance rien, et les soumissions portent déjà le `run_id`, le graphe et l'état ; ce que seul le navigateur sait (les lots nommés, leur compte avant) reste dans le navigateur, comme une séance d'atelier. Un champ du noyau pour le rapport de passe : la note d'une preuve partagée se lit déjà par `get_evidence`, et le catalogue la porte sans changement de règle. Une soumission pour plusieurs lots : un en-tête de soumission nomme un seul graphe. Un code de raison du verdict (`library`, `manual_step`…) : c'est la proposition facultative de la revue, qui touche le noyau ; le texte libre et le conseil du rapport suffisent pour décider d'une famille. Laisser les lots du bloc aussi dans les tableaux par nature : quatorze lignes dites deux fois, avec deux « Déplier » ; leur compte reste dans l'en-tête du groupe. Une estimation lue du hub : la mesure est celle d'une passe, le frontend dit qu'elle l'est et de quand.
- **Conséquence.** (a) Un hub chargé avant cette règle n'a pas de compteur `resolved` avant le prochain apply du graphe : ses lots comptent encore les éléments `resolved` et disent `judged.resolved` 0 ; le hub de démonstration est rechargé pour la mesure. (b) La famille n'est pas calculée par le frontend : un hub qui envoie l'ancienne forme de `resolve` n'a pas de bloc, ses lots restent dans les tableaux. (c) Une réalisation à vérifier est une classe `find_elements` sur le type du nœud à l'état `asserted`, avec `natural_key` : la passe lit aussi les nœuds déjà vérifiés de ce type et les laisse (« pas du travail d'agent », section 1 du skill). (d) Le rapport se lit par un élément jugé du lot : un lot dont tous les éléments ont été tranchés par preuve, sans verdict, n'a pas de conseil. (e) « Tranché » est ce que le noyau permet de dire : la baisse du lot au-delà des verdicts, qui compte aussi un élément corrigé ou retiré entre-temps. (f) Le panneau lit un `list_submissions` par graphe de la portée (14 pour la plateforme OFBiz) à l'ouverture et toutes les 30 s tant qu'une passe est ouverte, sur les trois premières pages de chaque graphe. (g) Au-delà de 24 h, une passe non terminée ne relance plus le panneau seule. (h) Les fixtures de la file viennent du hub pour les décisions, les ancres et les graphes ; ce que le hub de `0095f95` ne sait pas encore (le filtre, `judged`, la forme de `resolve`, une passe jouée) est construit à la main d'après le schéma et le dit (`frontend/test/fixtures/ofbiz/README.md`). (i) Hors de ce paquet : l'export de la file, les codes de raison de verdict, une extension qui avance page par page. (j) Les passerelles restent des questions dans leur section : le bloc les range avec les éléments du processus pour la passe, mais un verdict ne les retire pas de la file (25.1).
## 25.6 Preuves, atelier et revue du steward : l'écran dit ce que le hub dit, dans sa langue, et le steward peut agir (attention)

- **Décision.** (1) *La preuve est opposable.* `EvidenceItem` quitte `Inspector.tsx` pour `components/EvidenceItem.tsx` (l'inspecteur le réexporte). Il montre la cible (le chemin du document, sans le schéma `file:` ; pour un élément, son libellé, lu par `get_element`, lié à sa page ; pour un élément non résolu, sa clé), « déclarée <famille>, comptée <famille> » quand le noyau a rétrogradé la famille, qui a déposé la preuve et quand (principal, équipe, date), et le verdict d'une seconde passe d'agent avec sa note, sur la preuve qui le porte ; une ligne au-dessus de la liste dit le verdict courant de l'élément (`get_evidence.verdict`). L'inspecteur, la page de l'élément et l'Atelier l'affichent. (2) *La pastille distingue la réalisation.* `realisationOf` lit `explanation.level_basis` : « asserted · réalisé (lien supposé) » avec la phrase de l'explication (`status_rule`) dessous quand c'est `realized_unverified`, « asserted · réalisé par le code » quand c'est `realized`, la pastille ordinaire sinon (et pour un élément `confirmed`). Une pastille pointillée sépare le lien supposé du lien lu. (3) *Les phrases du noyau sont dans la langue du hub.* Une table de messages par cas du tableau de statuts (`server/src/read/explanation-messages.ts`, quatorze cas, `status_rule` et `next_step`, en anglais et en français) est appliquée à la lecture, selon `KANOPAI_LANGUAGE`, à toute vue d'élément (`get_element`, `find_elements`, `traverse`, `anchor_neighbourhood`) : `explain()` pose `explanation.case` (et `reason` pour un gap déclaré) avec les paramètres déjà là (`realized_by`), la lecture rend les phrases. L'anglais est le texte de `meta.ts` mot pour mot (la table le construit depuis `NEXT_STEPS` et `STATUS_RULES`), le français est écrit dans la table, les termes système restent en anglais. `server/test/read/explanation-messages.test.ts` vérifie chaque cas (deux langues, mêmes paramètres, anglais identique à `meta.ts`, français sans paramètre resté ouvert, cas atteint par une vraie dérivation) comme `pending-messages.test.ts` le fait pour la file. (4) *L'Atelier sans texte d'agent.* En « Mode séance », le panneau montre le libellé de l'élément et la question, rien d'autre du noyau : ni la raison de la file (la phrase de tri), ni `next_step`, ni la clé naturelle, ni le type et le graphe ; hors du mode séance, ces textes sont repliés sous « Pourquoi ce statut ? ». Les textes de question de l'entretien nommaient déjà l'élément par son libellé ; le paquet `workshop-session` gagne un texte français pour un couloir et un processus (« Le couloir « X » existe-t-il ainsi, avec ces étapes ? », « Le processus « X » se déroule-t-il ainsi ? ») au lieu de « L'élément « X » (lane) est-il juste ainsi ? ». (5) *Une page de revue minimale* : route `/revue`, entrée « Revue » de la barre latérale. Elle lit `list_submissions` avec `status: pending_review` (une lecture pour tout le hub), garde les soumissions des graphes de l'application choisie (la portée de `HubContext`, la même que celle des liens) et compte les autres. Chaque soumission montre son auteur, sa date, ses raisons de revue en français, et, dépliée, son diff : une phrase tirée des totaux de `get_submission` et trois sections de `get_submission_diff` (liens d'autres graphes touchés, changements de statut, éléments retirés, 20 lignes chacune). « Approuver » et « Rejeter » appellent `review_submission` avec la note et le `diff_hash` de la soumission ; un rejet demande une note, une approbation sans `diff_hash` est refusée avant l'appel. L'erreur d'un principal qui n'a pas le droit de relire s'affiche sur la carte telle que le hub la dit (code, message, indication) et laisse les boutons. `ClosureView` envoie le steward vers cette page au lieu de réclamer un appel MCP, le message copiable n'en parle plus, et « Copier le message » dit « Message copié dans le presse-papiers. » (ou, si le navigateur refuse, sélectionne le texte et le dit). (6) *Fixtures* : `get_element` et `get_evidence` de la tâche (réenregistrés sur le hub de 0095f95 : sa base de niveau est `realized_unverified`) et de la passerelle « Shipment packed » (deux preuves déclarées `document`, comptées `inference`), `list_submissions` de `process/ofbiz-order`, `get_submission` et un `get_submission_diff` de sa seule soumission, dans `frontend/test/fixtures/ofbiz/` avec le README à jour.
- **Pourquoi.** La revue 2 (constats 15, 16, 17, 18) et la revue 1 (constat 14) : une preuve affichée sans son document, sans la rétrogradation, sans son auteur et sans son verdict ne localise rien (VISION 3.1) ; les 19 tâches de l'order-to-cash, réalisées par 83 liens devinés, portaient la pastille d'un nœud lu dans le code ; l'expert en séance lisait « Une seconde passe agentique peut probablement le trancher » et un `next_step` anglais ; un steward client ne pouvait rien décider sans terminal, donc la preuve humaine d'une séance attendait indéfiniment. Le frontend ne calcule rien : il choisit où montrer ce que le hub renvoie, et la langue de ce que le hub écrit se choisit au noyau, comme pour la file.
- **Alternatives rejetées.** Stocker les deux langues, ou le texte rendu, avec l'élément : l'explication est dérivée à la lecture des faits stockés, il n'y a rien à stocker et rien à migrer, la langue est un choix de lecture. Traduire `next_step` dans React : mettrait les mots du noyau dans le frontend, ce que la table de la file a justement évité (décision 3 du round 3). Rendre les phrases dans `explain()` : `meta.ts` est pur et partagé avec l'instruction, qui prédit avec ; la langue du hub n'est pas son affaire. Mettre `next_step` (400 caractères) sous la pastille : `status_rule` dit la même chose en une ligne, `next_step` reste sur la page de l'élément et dans le dépliant de l'Atelier. Une lecture de `list_submissions` par graphe de la portée (27 sur OFBiz) : une lecture par statut suffit, le filtre se fait sur des soumissions peu nombreuses. Les sept sections du diff : trois disent ce qu'un steward pèse (ce qui casse ailleurs, les statuts, ce qui disparaît) ; les doublons et les points d'ancrage atypiques sont à un clic dans l'outil. Ajouter `on_behalf_of` à `EvidenceView` pour afficher « pour <personne> » : `get_evidence` ne le porte pas (l'origine d'une preuve est `{submission_id, principal, team, at}`), c'est une propriété de plus dans le noyau ; la page montre le principal, l'équipe et la date. Un badge du nombre de revues dans la barre latérale : une lecture de plus à chaque page pour un écran que seul un steward ouvre.
- **Conséquence.** (a) Le hub de démonstration doit être reconstruit et rechargé pour parler français : jusqu'alors ses explications sont en anglais (le serveur de la version 0095f95 ne connaît pas `case`) ; le frontend montre ce qu'il reçoit, dans les deux cas. (b) `explanation.case` et `reason` sont optionnels dans le type TypeScript et le schéma MCP (objets tolérants) : les fixtures et les producteurs qui fabriquent une explication compilent sans eux. (c) `get_evidence` ne porte aucune phrase du noyau (les notes de verdict sont le texte de l'agent) : rien à y rendre, malgré la mention de la demande. (d) Chaque preuve dont la cible est un élément lit son libellé par un `get_element` ; la fenêtre d'inspecteur de 50 preuves en lance autant. (e) Le hub de démonstration n'a aucune revue en attente : le chemin « approuver » n'a pas été joué sur une donnée réelle, les tests le rejouent sur la soumission enregistrée à laquelle ils donnent le statut `pending_review`. (f) La page de revue ne liste que les soumissions des graphes de l'application choisie ; celles d'une autre application sont comptées, pas listées, et un steward qui change d'application les retrouve. (g) Hors de ce paquet : le résumé et le procès-verbal de clôture d'une séance (P12 de la revue 2), l'export de la file, les pages de gouvernance des propositions.

## 25.7 Le noyau : un lecteur à améliorer n'est pas du travail d'agent, la file parle la langue du client, une classe se déplie une fois (attention)

- **Décision.** (1) *Le tri.* Une cinquième classe `reader_to_improve` (« Lecteur à améliorer ») rejoint `PENDING_TRIAGES`, entre `agent_resolvable` et `reader_to_add`. Elle reçoit les trous `unresolved_target` d'un graphe `technical` ou `data_access` et les hypothèses d'un graphe de code (`technical`, `data_access`, `web_ui`, `transaction_engine`) : ce qu'un lecteur déterministe a deviné (les appels inférés de CodeGraph, les décorateurs et menus du lecteur d'écrans) ou n'a pas su résoudre alors qu'il lit la source. Ces items n'ont pas de `resolve` : une règle de lecture les règle tous d'un coup. `agent_resolvable` garde ce qui demande un jugement : les hypothèses d'un graphe de processus, fonctionnel ou d'initiative, et les réalisations à vérifier. La phrase de la classe (`triage_text`) nomme la règle qui manque au lecteur, choisie d'après l'ontologie du graphe et les attributs des éléments (les échantillons d'un lot) : pour le code, « connaître le type de l'objet sur lequel porte l'appel » ; pour les écrans dont les `mechanisms` tiennent `decorator_screen` ou `include_menu`, « un emplacement donné par un paramètre de contexte, lu comme un lien par application web » ; sinon une phrase qui nomme le lecteur. `counts.by_triage`, le filtre `triage`, le schéma MCP, `describe_contract`, `docs/DESIGN.md` (6.4, 6.6, 4.3), `docs/READ-LAYER.md` et le skill `kanopai-resolve` (ce n'est pas son lot, sauf échantillon demandé pour mesurer la règle) le disent. (2) *Les textes.* La table des messages est réécrite dans les deux langues pour un client : une phrase par idée avec son point, aucun terme du système dans une phrase (ni statut, ni raison de trou, ni type, ni nom d'opération, d'outil ou de skill). Des tables de mots (`WORDS` de `pending-messages.ts`) mettent les valeurs en mots : types (« passerelle », « couloir », « événement », « tâche », « processus », « lien d'enchaînement »…, « élément » pour un type inconnu), statuts (« en hypothèse », « à confirmer », « affirmé »), raisons de trou (« cible non résolue », « source manquante »…), états d'atelier, raisons de revue, ontologies, lecteurs. Un graphe est nommé par son ontologie et le `name` de l'ancre de son périmètre (une application d'abord, puis un projet : « le processus d'OFBiz Order », « the process of OFBiz Order ») ; sans nom, ou quand deux graphes auraient le même nom, par son identifiant entre guillemets. Les nombres sont formatés par langue (« 63 965 », « 63,965 »), un nom compté prend le singulier ou le pluriel (`{count|trou|trous}`), la première lettre d'un message est en capitale. Le test de la table vérifie clé par clé, dans chaque langue, l'absence de terme du système et d'anglais dans le français, le point final et la capitale de chaque phrase. (3) *La phrase de tri à part.* `PendingDecision.triage_text` porte la phrase de la classe (nulle sur un item `human`) et la page porte `groups: {triage, count, text}[]`, une entrée par classe de toute la file, dans l'ordre des classes : la phrase n'est plus collée à la raison. (4) *Une classe, un dépliage.* Les réalisations à vérifier d'un graphe sont une seule classe, dépliée par `find_elements {graph_id, kind: "node", level_basis: "realized_unverified"}` : chaque item de la classe porte le même `resolve` (plus de `natural_key`, gardé facultatif et déprécié dans le type), et au-delà de 50 elles deviennent un lot (`lot:<graphe>:question_to_ask:asserted:node:realized_unverified`) qui se déplie de la même façon. `find_elements` gagne le filtre `level_basis` (`realized` ou `realized_unverified`, nœuds seulement), lu sur `realized_by` et `realized_link_level`. Les hypothèses par élément d'un graphe de processus se déplient par type (`list_gaps {graph_id, statuses, kind: "node", type}`) : un dépliage par type, jamais par élément ; la famille reste la même. (5) *Frontend.* La classe est ajoutée aux constantes de la file (titre « Lecteur à améliorer », rang après « Un agent peut trancher ») pour que le frontend compile ; l'en-tête d'un groupe lit `triage_text` (chaque phrase distincte une fois, l'ancien repérage de la fin des raisons pour un hub plus ancien) et « À traiter » compte toutes les classes sauf le hors périmètre.
- **Pourquoi.** Le product owner a vu la file copier un prompt de 20 « lots » d'un élément pour 25 questions, et l'essentiel du « travail d'agent » être le volume des lecteurs : mesuré sur le hub de démonstration (`afcd93e`, plateforme `application:ofbiz`), les 48 items `agent_resolvable` couvraient environ 68 100 éléments, dont 67 826 sont des devinettes ou des appels non résolus de lecteurs (63 965 appels non résolus et 1 973 appels inférés du code, 1 871 liens supposés dans dix graphes d'écrans, 17 accès aux données non résolus). Une passe d'agent sur ces lots coûte des centaines d'heures pour ce qu'une règle de lecture règle d'un coup ; les échantillons lus le montrent (les 20 premiers liens supposés de trois graphes d'écrans sont tous des `decorator_screen` ou des `include_menu`). Après la règle, `agent_resolvable` tient 35 items et environ 280 éléments du processus `process/ofbiz-order` (19 tâches à vérifier, 6 passerelles, 9 événements, couloirs et processus, 244 liens). Les revues (constats 1, 2 et 21 de la revue 2, P3 et P11) ont relevé une phrase de tri collée sans point à la raison, des termes du système dans des phrases françaises et des nombres non formatés.
- **Alternatives rejetées.** Garder la phrase dans la raison et laisser le frontend la retrouver (le repérage de la fin commune des raisons) : fragile, et une raison réécrite pouvait partager une fin par hasard. Traduire dans le frontend : la file est lue aussi par les agents, et le frontend ne calcule rien de ce que le noyau calcule. Choisir la règle du lecteur d'écrans par une requête de comptage sur tout le lot : les échantillons de la page (20 éléments, déjà lus) suffisent et ne coûtent rien de plus. Une famille par type pour les hypothèses de processus : les clés de famille servent au panneau « Passes d'agent » (25.5) ; la famille reste, le dépliage est par type. Garder `natural_key` sur une réalisation à vérifier : c'est ce qui faisait une cible par élément. Lire le nom d'un graphe dans le `label` de l'ancre : sur les hubs anciens le label est l'identifiant (« ofbiz ») ; seul l'attribut `name` compte. Ranger aussi les hypothèses de la base de données (343 `column_references`, P8 de la revue 2) dans `agent_resolvable` : hors du brief, elles restent `human`.
- **Conséquence.** (a) Le bloc « Seconde passe d'agent » (25.5) ne montre plus les familles du code et des écrans : elles n'ont plus de `resolve` ; sur OFBiz il ne garde que les familles du processus. Le skill demande un échantillon seulement pour mesurer une règle de lecteur. (b) Les textes anglais changent aussi : un agent ne lit plus de nom d'opération dans `suggested_action`, il lit `lot.unfold` et `resolve`. (c) Les fixtures du frontend enregistrées sur le hub de `afcd93e` gardent l'ancienne forme (quatre classes, phrase collée) : le hub tourne l'ancien code, elles n'ont pas été réenregistrées ; l'en-tête de groupe les lit encore par l'ancien repérage. À réenregistrer après la reconstruction du zip et le rechargement du hub. (d) Les règles de lecture elles-mêmes (typer les receveurs, un lien de décorateur par application web) sont le chantier suivant, à part. (e) `status_rule` et `next_step` des vues d'élément (`explanation-messages.ts`) gardent leurs termes du système : hors de ce paquet. (f) Un graphe dont l'ancre n'a pas de `name` (le hub de démonstration chargé avant `demo/ofbiz/load/anchors.ndjson` à jour) est nommé par son identifiant entre guillemets. (g) Au-delà de 50 réalisations à vérifier dans un graphe, le lot fait trois comptages bornés à la partition du statut `asserted` du graphe.
## 25.8 Frontend : l'écran des vues ne liste que ce qui répond ici, lance la vue tout de suite, cherche les noms et dessine à la taille de l'écran (attention)

- **Décision.** (1) *La liste.* Une table du frontend (`components/views/copy.ts`), par clé de vue, donne pour chacune des seize vues d'amorce un titre et une question en français, sa rubrique (« Comprendre le système », « Suivre une règle ou une tâche », « Ce qui manque ») et ce que le hub doit tenir pour qu'elle réponde. La liste montre une vue quand elle est écrite pour l'application choisie ou pour toutes, quand la carte du système a une plateforme à dessiner (sur un composant ce serait un seul nœud), et, pour une vue qui lit un graphe, quand la portée de l'application (ses graphes, ceux de ses sous-applications pour une plateforme, ceux de sa plateforme pour un composant) tient un graphe de l'ontologie lue : les vues de processus veulent un graphe de processus, les quatre vues d'initiative et la couverture d'un processus cible veulent un graphe d'initiative. Sur OFBiz la plateforme liste onze vues, Order dix, un composant sans processus huit ; aucune vue d'initiative. La description anglaise, la clé et les paramètres ne sont plus sur la liste (la clé est l'infobulle du titre). Une vue qui n'est pas dans la table (celle d'un autre auteur) garde son nom et la première phrase de sa description et va sous « Autres vues » ; si les graphes de la portée ne se lisent pas, aucune vue n'est écartée. (2) *La page d'une vue* montre le titre et la question, les paramètres sur une ligne, puis le résultat. Il n'y a plus de bouton « Exécuter » : la vue tourne dès que chaque paramètre obligatoire a une valeur (l'application choisie, le graphe que la portée tient seul pour l'ontologie de la vue, ce que dit l'adresse) et de nouveau à chaque changement ; sinon une ligne dit ce qui manque (« Pour afficher le résultat, renseigner : Règle. »). Un texte ou un nombre libre est pris quand on quitte le champ ou sur Entrée, pas à chaque touche ; changer l'application dans la barre latérale relance la vue sur la nouvelle. Les paramètres ont un libellé français (Application, Graphe, Règle, Tâche, Donnée, Processus, Impact, Répertoires), un graphe se nomme par son ontologie et son application (« Processus · OFBiz Order », l'identifiant en infobulle). La description anglaise, la phrase d'approbation, la portée, la clé et le Cypher sont repliés sous « Détails », après le résultat. (3) *Les sélecteurs.* Un paramètre qui nomme un élément est une recherche avec suggestions, jamais une clé à écrire : `rule` (règle métier, tâche, contrôle), `task`, `datum` (table, vue de la base, colonne), `process`, `impact`. Chaque suggestion est un élément lu par `find_elements` du type attendu, sur chaque graphe de la portée de l'ontologie concernée (`label_contains` sur ce qui est écrit, 8 par graphe et par type, 20 au plus, 12 graphes au plus, 250 ms après la dernière touche, à partir de la première entrée dans le champ), montré par son libellé avec le genre d'élément et l'application, la clé naturelle en ligne mono dessous et en infobulle ; la vue reçoit la clé naturelle, sauf `datum` (la clé sans son préfixe de type : `table:OrderHeader` devient `OrderHeader`, comme la requête le recompose) et `process` (l'identifiant du processus, attribut `process`). `task`, `process` et `impact` se cherchent dans le graphe que le formulaire tient. L'élément choisi s'affiche par son libellé avec un bouton pour le reprendre ; une clé donnée par l'adresse s'affiche telle quelle. Pour `prefixes`, les suggestions sont les répertoires du graphe de code : `find_elements` sur 100 nœuds `file` du premier graphe technique de la portée (à défaut, les gabarits des graphes d'écrans), `file_path_prefix` sur ce qui est écrit, les répertoires un niveau sous ce texte déduits des chemins (`applications/`, `framework/`, `themes/` d'abord, puis `applications/order/`…), plusieurs répertoires possibles, séparés par une virgule, et le texte écrit proposé « tel quel ». (4) *Les dessins* suivent une règle : le dessin tient dans son conteneur sans défilement latéral (une boîte de 960 unités qui s'ajuste à la largeur, aucun bloc à défilement), au plus 60 nœuds, des libellés (jamais un identifiant), sinon le résultat est un tableau et une ligne dit pourquoi. La carte des éléments (`map`, la plus connectée des applications, une règle, un impact) est dessinée en colonnes par genre d'élément (`components/views/drawing.ts`, fonction pure mesurée par les tests sur les lignes enregistrées de `view:component_map`) : Processus, Règles, Écrans, URL, Services, Code, Tables, Autres ; une couleur par genre, la légende en français avec le compte de chaque genre, un trait en pointillé pour une hypothèse ; un fichier se montre par son nom de fichier et un nom qualifié sans son paquet, sur deux lignes au plus (le libellé entier en infobulle) ; un clic ou Entrée sur un nœud ouvre la page de l'élément. Les 60 éléments dessinés sont les plus reliés entre eux parmi ceux que le hub a rendus ; les autres sont dans un tableau sous le dessin (libellé en lien, nature en français, famille) avec la phrase « Le dessin ne montre que les 60 éléments les plus reliés sur 200… ». Un diagramme (`diagram`) qui n'est ni la carte du système ni les couches est dessiné en couches de gauche à droite s'il compte 60 nœuds au plus et tient dans 960 unités une fois les colonnes rapprochées (écart de 150 à 44) ; sinon c'est un tableau avec la raison ; ses nœuds portent le libellé de l'ancre quand ce sont des applications et un clic ouvre l'accueil de l'application. La carte du système de la page d'une vue est le dessin de l'accueil (`SystemMapBody`, extrait de `SystemMap.tsx`, partagé, pas recopié) ; l'export Mermaid reste sur les cartes et les diagrammes, les applications nommées par leur libellé. (5) *Le reste du paquet.* Le fil d'Ariane dit le titre français d'une vue connue dès l'adresse (il montrait la clé) ; les étapes de l'accueil qui demandaient une règle, une donnée ou des répertoires (grisées depuis 25.3) mènent à leur vue, avec l'application remplie, et la recherche de la page fait le reste. (6) *Les fixtures* : les seize vues du hub, les résultats des vues qui répondent sur `application:ofbiz` et `application:ofbiz-order` (cartes des éléments, processus, tables sans définition, matière non lue, règle, donnée, ressources) et les pages d'éléments que lisent les sélecteurs sont enregistrés dans `frontend/test/fixtures/ofbiz/` ; le faux MCP les sert par clé de vue et filtre les éléments par `type`, `label_contains` et `file_path_prefix`.
- **Pourquoi.** La revue 1 (constats 2, 6, 8, 16, 17 ; propositions P8, P9, P10) a mesuré un écran des vues que personne n'ouvrait : seize cartes en anglais pour une page de 2 200 mots dont cinq vues ne répondent pas sur OFBiz, une description de 235 mots avant le formulaire, un champ texte pour une clé de règle qu'aucun consultant ne connaît de mémoire, une carte de 200 nœuds en anneaux dont les libellés de 11 px sortaient à 3 px, une carte du système en ruban de 3 143 px. Ce sont les réponses du product owner (décision 5b du brief) : seulement les vues qui répondent ici, une question en une ligne, le résultat en haut sans bouton, les paramètres cherchés, les dessins à la taille de l'écran. Le frontend ne calcule rien que le noyau calcule : les titres sont du texte, les suggestions sont des éléments du hub, les dessins placent ce que le hub rend.
- **Alternatives rejetées.** Demander au noyau l'ontologie que lit une vue (un attribut de plus dans `view@1.1.0`) : une proposition et une version de l'ontologie pour une table de seize lignes ; la table du frontend dit la même chose et se corrige sans approbation. Classer la couverture d'un processus cible parmi les vues de processus : son paramètre est bien un graphe de processus, mais sans initiative il n'y a pas de processus cible à couvrir, la liste de OFBiz aurait montré une vue qui répond « rien » (elle lit `process`, elle est montrée quand un graphe `initiative` existe). Chercher avec `search_existing` : il rend des éléments de tous les types et des références non résolues sur une application, sans filtre de type ; `find_elements` par type et par graphe donne exactement ce que la vue attend, au prix d'une lecture par graphe. Lire tous les fichiers du graphe de code pour en déduire les répertoires : 3 029 fichiers, trente et une lectures pour une liste de suggestions ; un échantillon de 100 donne les répertoires de tête et le texte écrit relance une lecture filtrée. Garder un bouton « Exécuter » à côté du résultat automatique : un second chemin vers la même chose, que la décision 5b du brief écarte. Garder les anneaux pour la carte des éléments : à 200 nœuds ils sont illisibles et sans type ; ils restent pour le voisinage d'un seul élément, où ils servent. Une couleur par type de nœud : neuf types sur la plateforme, une légende de neuf couleurs à déchiffrer ; le genre (écran, URL, service, code, table, processus, règle) est ce qu'un client distingue. Ranger les 60 premiers dans l'ordre des lignes de la vue : elles sont triées par graphe puis par clé, les soixante premiers seraient soixante tables sans un lien. Demander au noyau le degré de chaque élément pour garder les plus connectés : il le calcule pour choisir les 200 sans le rendre ; l'exposer change la vue de base et sa colonne, le classement par liens entre les 200 rendus est un choix de dessin, dit comme tel. Défiler latéralement un dessin trop large : c'est ce que les revues ont mesuré comme inutilisable ; un dessin qui ne tient pas devient un tableau. Dessiner la carte du système de la page d'une vue avec le diagramme générique : il redonnerait le ruban ; l'accueil dessine déjà la plateforme au centre.
- **Conséquence.** (a) Sur la plateforme OFBiz la carte des éléments montre 60 des 200 éléments : surtout des tables, des fichiers de code et quelques écrans, les plus reliés entre eux ; les 140 autres sont dans le tableau. Sur Order, cinq colonnes (processus, écrans, URL, code, tables). Rendue en image à partir des fixtures, la carte se lit à 1 440 px ; elle n'a pas été vue dans un navigateur (le tour des écrans est celui de l'orchestrateur). (b) Les vues d'initiative et la couverture d'un processus cible n'apparaissent sur aucun hub qui n'a pas de graphe d'initiative, même en les ouvrant par leur adresse elles tournent. (c) Un sélecteur lance une lecture par graphe et par type après chaque pause de frappe : une règle cherchée sur la plateforme OFBiz lit le graphe de processus et les dix graphes de services (onze lectures), une donnée les trois types de la base ; les erreurs vont au toast sans effacer les suggestions des autres lectures. (d) Les répertoires suggérés à vide sont ceux d'un échantillon de 100 fichiers : un petit répertoire de tête peut manquer tant qu'on n'a pas écrit son début. (e) Le bouton « Exécuter », la notion de vue par défaut (la carte du système pour une plateforme, les couches pour une application, « Vue par défaut » sur la liste) et `useScopeGraphs` disparaissent : toute vue dont les paramètres sont remplis tourne à l'ouverture. Une vue lente se lance donc dès qu'on l'ouvre (la plus lente de OFBiz, les éléments les plus connectés de la plateforme, prend 343 ms). (f) Une vue dont la clé est dans la table mais que le hub ne tient pas s'ouvre avec son titre français et le message « n'a pas pu être lue ». (g) Les journeys de l'accueil n'ont plus d'étape grisée sur OFBiz, sauf « Retrouver la règle dans le graphe fonctionnel » (OFBiz n'a pas de graphe fonctionnel). (h) Les fixtures : la matière non lue de la plateforme est coupée aux 30 premières lignes, les pages des sélecteurs sont des échantillons (le faux MCP ne trouve que ce qu'elles contiennent). (i) Hors de ce paquet : les couches en pile et les chemins par tâche (25.4), l'accueil et la carte du système (25.3), le tour des écrans dans le navigateur.
## 25.9 La seconde passe par un agent principal : un bouton, un prompt, un sous-agent par famille, un rapport par famille (attention)

- **Décision.** (1) *Un seul bouton.* Le bloc « Seconde passe d'agent » (25.5) a désormais un bouton « Lancer la seconde passe », au-dessus du tableau des familles, jamais sur une ligne ni sur un élément. « Préparer la passe » et « Étendre à la famille » disparaissent : un sous-agent traite sa famille en entier, il n'y a plus d'échantillon à étendre. Les cases par famille restent, et ce sont elles qui bornent la passe. Avant la copie, le bloc affiche l'estimation des familles cochées : le nombre de runs de 50 éléments (par graphe, le dernier run lit le reste) multiplié par la mesure, étiquetée « mesuré le 2026-10-22 : environ 10 min et 200 k tokens pour 50 éléments ». Sur OFBiz, cela fait 1 369 runs, soit environ 228 h et 274 M tokens si chaque famille va jusqu'au bout : le bouton ne cache pas ce chiffre. Il copie UN prompt, avec la confirmation « Copié dans le presse-papiers » et, si le navigateur refuse, le texte sélectionné dans le panneau de repli. (2) *Le prompt s'adresse à un seul agent.* Il dit à l'agent principal ce qu'il est (il ne traite aucun élément lui-même), où lire ses règles (le skill : section 11 pour lui, section 10 pour les sous-agents), l'adresse MCP du hub (l'origine de la page et `/mcp`, jamais une clé), l'identifiant de la passe, la portée et l'estimation, six étapes (vérifier le hub et l'arbre source ; lancer un sous-agent par famille, en parallèle, avec l'outil Agent dans un seul message ; les briefer avec le bloc de leur famille mot pour mot ; attendre ; écrire un rapport par famille comme note de la preuve partagée `kanopai-resolve:<passe>` ; rendre le tableau final), puis un bloc par famille : clé, libellé, taille et, pour chaque graphe, son `run_id` et son dépliage mot pour mot. Il n'y a ni liste « Lot n sur m », ni « un lot par run », ni cible par élément : les 15 éléments du processus et les 19 tâches à vérifier sont chacun un dépliage de classe. (3) *Le panneau « Passes d'agent » groupe par passe puis par famille* (le préfixe du `run_id`). Les runs d'un graphe portent tous le `run_id` du graphe, une soumission par run : le panneau compte les soumissions (appliquées, en cours, refusées) au lieu d'en retenir une, donne à la famille un état (en attente, en cours, appliqué, refusé), le compte avant → après du noyau, additionné sur les graphes dès le premier run appliqué, ce qui a été tranché, résolu et jugé non tranchable, les éléments lus et le conseil du rapport de l'agent principal. Le texte du rapport se déplie avec les graphes de la famille, où chaque compte de verdicts ouvre les éléments jugés comme avant. Le panneau se relit toutes les 30 s tant qu'une passe de moins de 24 h a une famille non finie ou sans rapport de l'agent principal : le rapport est ce qui termine une famille. (4) *Le skill.* La section 10 devient « une famille traitée par runs de 50, une soumission par run » : graphe après graphe, `verdict: "none"`, le même `run_id` pour tous les runs d'un graphe, plus de rapport partagé dans chaque soumission, et un résumé rendu à l'agent principal (famille, lus, tranchés, non tranchables, restants, runs, graphes, propositions, arrêt, élément de référence). La section 11 « Lead agent » dit comment découper (un sous-agent par famille, jamais deux sur la même, tous lancés dans un seul message), comment briefer (le bloc de famille mot pour mot, le budget, les conditions d'arrêt, ce qu'il rend), comment fusionner et déposer le rapport, le budget, quand s'arrêter et demander, et le tableau final. (5) *Le rapport de famille* est la note d'une preuve partagée de cible `kanopai-resolve:<passe>` : première ligne `family: <clé>`, puis `read:`, `settled:`, `unresolvable:`, `left:`, des lignes libres, et dernière ligne `advice: continue|reader|accept <phrase>`. Une preuve partagée doit être portée par un élément, et une preuve sans verdict efface le verdict de l'élément qui la porte (`noteVerdict` dans `server/src/submission/instruct.ts`) : l'agent principal la dépose donc par une soumission de preuve seule par famille, sur l'élément de référence (le premier élément que le dépliage de la famille renvoie avec le verdict `unresolvable`, sinon `resolved`, les graphes étant lus dans l'ordre du prompt), avec le verdict ré-énoncé à côté de la référence. Le panneau lit ce même élément (`list_gaps` ou `find_elements` avec le filtre de verdict et la limite 1, puis `get_evidence`) et retient la preuve partagée dont la cible est la passe et dont la première ligne nomme la famille. (6) *Arrêt.* Un sous-agent ne peut pas poser de question : il s'arrête et le dit. Il s'arrête sur les conditions du skill qui demandent une personne, sur le plafond de runs que l'agent principal lui donne quand il a un budget, après deux refus du même run, et **après deux runs de suite qui ne tranchent rien** (tout ce qui a été lu est jugé non tranchable ou laissé), avec le conseil `reader` ou `accept`. (7) *Contrat de la phase 3.* Le code ne suppose pas la forme finale des 19 tâches : un lot à dépliage `level_basis` (décision 5a du brief) et les 19 décisions par élément du noyau actuel (dépliage de classe, sans `natural_key`) font tous deux une famille d'un dépliage ; les tests couvrent les deux, le premier sur un lot construit à la main d'après le schéma (`pending-realized-unverified.json`).
- **Pourquoi.** Le product owner a vu le prompt de la phase 2 lister vingt « lots » d'un élément pour vingt-cinq questions, avec un bouton par ligne : l'agent recevait une procédure à dérouler à la main, alors qu'un agent principal sait répartir le travail. Les mesures de la revue 2 disent qu'une passe sur un échantillon par famille ne règle presque rien et que traiter les 68 000 éléments résolubles coûte des centaines d'heures : le travail doit être parallèle (un sous-agent par famille), et chaque sous-agent doit pouvoir aller au bout de sa famille sans que le consultant colle un prompt par échantillon. L'estimation reste affichée, étiquetée comme mesurée, pour que le consultant décide en connaissance de cause de ce qu'il coche et du budget qu'il donne. La règle d'arrêt sur stagnation évite le pire cas déjà observé le matin du 22 octobre (30 éléments sur 50 étaient des récepteurs du JDK, ce qui regarde un lecteur) : mille runs identiques. Le rapport est écrit par l'agent principal parce qu'il voit toutes les familles et peut conseiller ; il est lu des deux côtés par le même élément de référence, pour que le panneau n'ait rien à chercher.
- **Alternatives rejetées.** Un sous-agent par graphe : 14 sous-agents sur OFBiz, dont des graphes de 15 éléments, et des runs d'une même famille sans ordre. Un prompt par famille, copié séparément : le consultant ferait le travail de l'agent principal. Garder « Étendre à la famille » : sans échantillon, il n'a plus de sens. Un plafond de runs par défaut dans le prompt : un chiffre arbitraire que le consultant ne voit pas ; il voit l'estimation, coche les familles et donne un budget à l'agent s'il en a un. Garder le rapport partagé dans chaque soumission de run : il n'est pas connu avant la fin des runs, et une preuve partagée ne se modifie pas. Faire écrire le rapport par chaque sous-agent : un rapport par famille est celui d'un agent qui voit les autres et fait le tableau final. Poser la preuve partagée sur un élément sans verdict (un élément laissé ou réglé) : la famille peut n'en avoir aucun, et une preuve sur un élément laissé change ce que la file en dit. Déposer la référence sans re-énoncer le verdict : le verdict de l'élément s'effacerait. Un champ ou un outil du noyau pour le rapport de passe, ou un enregistrement de la passe dans le hub : le hub ne lance rien et le rapport se lit déjà par `get_evidence` (même raisonnement qu'en 25.5). Faire compter les runs par le noyau : c'est une division que le frontend fait sur des comptes du noyau, comme la baisse d'un lot.
- **Conséquence.** (a) L'estimation de la passe complète est de plusieurs centaines d'heures : le bouton la montre et ne la réduit pas ; ce qui borne une passe, ce sont les cases par famille, le budget donné à l'agent principal et la règle de stagnation. (b) Le dépôt du rapport (une soumission de preuve seule qui re-énonce un verdict) suit ce que fait `noteVerdict` mais n'a pas été joué : aucune soumission n'est permise sur le hub de démonstration pendant ce chantier. Les tests lisent un rapport construit à la main d'après le schéma (`run-report-evidence.json`, `submissions-resolve-run.json` avec trois soumissions d'un même `run_id`). À vérifier à la première passe réelle. (c) Un graphe dont tous les éléments ont été jugés peut sortir de la file : son compte de verdicts n'est alors plus lisible et le panneau compte ce qui en est sorti comme tranché (limite 25.5 (e), plus fréquente maintenant que les familles vont jusqu'au bout) ; le rapport de l'agent principal donne alors le vrai compte. (d) Les passes de la phase 2 (rapport de cible `kanopai-resolve:<run_id>`, un seul run par graphe) ne montrent plus leur rapport : le panneau lit la nouvelle forme ; aucune passe réelle n'avait été jouée. (e) Les enregistrements du navigateur gardent un champ `mode` que le code ignore. (f) Les familles qui partagent un graphe (les deux familles du code sur `technical/ofbiz`, les trois du processus) font attendre leurs soumissions l'une derrière l'autre, sans conflit : ce sont des soumissions de preuve seule. (g) Le texte `suggested_action` du noyau dit encore que « le bloc prépare le prompt d'un lot de passes » : c'est un message du noyau, réécrit par le paquet du noyau de la phase 3 (décision 5a). (h) Un hub qui n'envoie pas la forme de `resolve` de 25.5 n'a pas de bloc, donc pas de bouton. (i) Hors de ce paquet : les règles de lecture elles-mêmes (typer les récepteurs, un lien de décorateur par application web), l'export de la file, un budget saisi dans le bloc plutôt que donné à l'agent dans la conversation.

## 25.10 Le noyau : la nature suit le tri, ce qu'un agent ne sait pas trancher revient comme une question, l'explication nomme ce qui réalise (attention)

- **Décision.** (1) *La nature suit le tri.* Dans `list_pending_decisions`, un item trié `agent_resolvable` a toujours la nature `agent_work`, quelle que soit sa source : les passerelles, tâches, événements, couloirs et liens d'un processus en hypothèse (audience technique, raison « sa preuve se cherche d'abord dans le code, avant toute question à un expert »), le lot des nœuds de processus au-delà du plafond (`lot:<graphe>:agent_work:hypothesis:node`) et les réalisations à vérifier, par élément ou en lot (`lot:<graphe>:agent_work:asserted:node:realized_unverified`). Les sources posent cette nature et une boucle la garantit avant le filtre des verdicts. Il n'y a donc plus de `question_to_ask` trié `agent_resolvable`, et un verdict, quel qu'il soit, retire ces items de la file. (2) *Ce qu'un agent ne sait pas trancher revient à une personne.* Une nouvelle source lit, pour chaque graphe de processus, fonctionnel ou d'initiative, les éléments dont le verdict est `unresolvable`, en hypothèse (nœuds puis liens) et parmi les réalisations à vérifier (`asserted`), seulement pour les statuts où les compteurs du graphe (`counts.unresolvable.by_status`) en tiennent. Chacun devient une `question_to_ask` triée `human`, audience métier, avec pour raison la note du verdict (« L'agent a cherché : <note>. À demander à une personne. », anglais « The agent searched: <note>. To be asked of a person. », la ponctuation finale de la note retirée ; sans note, « L'agent a cherché sans pouvoir trancher. ») et pour action un entretien (« Le poser à l'expert métier en entretien, avec ce que l'agent a cherché. »). L'item porte le verdict. Au-delà de 50 dans un graphe et un statut, un lot `lot:<graphe>:question_to_ask:<statut>:unresolvable` se déplie avec le filtre `verdict: "unresolvable"` (`list_gaps`, ou `find_elements` avec `level_basis` pour les réalisations). Les questions et portes d'une initiative, déjà listées avec leur verdict, sont écartées de cette source (`NOT n.type IN $listed`) et du compte du lot. Un verdict `resolved` laisse l'élément hors de la file. (3) *L'explication nomme ce qui réalise.* Dans `status_rule` et `next_step` des cas `realized` et `realized_unverified`, le paramètre `<realizer>` (anciennement `<realized_by>`) est rendu par le libellé de l'élément réalisant et le nom lisible de son graphe, comme la file nomme un graphe depuis 25.7 : « asserted : réalisé par « org.apache.ofbiz.order.order::OrderServices::createOrder » dans le code d'Apache OFBiz, par un lien hypothesis (à vérifier) » (le libellé de la méthode sur le hub de démonstration). `server/src/read/realizers.ts` lit, pour une page de vues d'élément (`get_element`, `find_elements`, `list_gaps`, `traverse`), les réalisateurs par identifiant (dérivé de `<graphe>::<clé>`, coupé au premier `::`), leurs graphes et les noms des ancres (`graphNamesOf`, sorti de `pending.ts` dans `graph-names.ts`), une lecture de chaque. La clé reste dans `explanation.realized_by` pour les clients ; `explain()`, qui ne lit rien, écrit la clé, et la lecture la garde quand le réalisateur ne se lit pas. Les phrases anglaises de `meta.ts` sont réécrites pour accueillir un nom (« The code realises this element: <realizer>, through an implements link. »). (4) *Le texte de la seconde passe.* L'action suggérée des items `agent_resolvable` dit ce que fait l'écran depuis 25.9 : « Dans le bloc « Seconde passe d'agent », cocher les familles à traiter, puis cliquer sur « Lancer la seconde passe ». Le bouton copie le prompt d'un agent principal, qui lance un agent par famille. » (5) *Les vues de règle d'un composant.* `view:rule_perimeter` et `view:rule_map` cherchent aussi la plateforme de l'application (un `application_contains` entrant depuis l'ancre de l'application, par la clé unique, 5 au plus) et ajoutent aux deux sauts les graphes `technical`, `data_access` et `database` portés par cette plateforme (`reach`) ; la règle se cherche toujours dans les graphes de l'application, les bornes ne changent pas. Sur `application:ofbiz-order`, « Store the order » atteint ainsi ses méthodes Java et ses tables. (6) *Frontend.* `lotIdsOf` compte aussi les items par élément des classes de la seconde passe : ils ne sont plus dans les tableaux des sections mais seulement dans le bloc (l'en-tête dit « dont 29 décisions dans « Seconde passe d'agent » » sur OFBiz). (7) *Fixtures.* Le hub de démonstration tourne `9146a37` : les quatre pages de file de `frontend/test/fixtures/ofbiz/` sont réécrites avec ces règles appliquées aux items enregistrés (nature, audience, action, compteurs), ce que dit leur README.
- **Pourquoi.** Le tour du navigateur après la phase 2 (décision 6a du brief) a montré six passerelles dans « Une question à poser à quelqu'un » alors que le noyau les donnait à un agent : la section des questions d'une personne contenait du travail d'agent, et « Préparer un entretien » les proposait. La file disait deux choses à la fois (nature question, tri agent). Le brief tranche : ce qu'un agent peut faire se fait d'abord dans la seconde passe, et seule la réponse « je ne peux pas trancher » d'un agent en fait une question, avec ce qu'il a cherché, ce que VISION 3.2 demandait déjà. Les explications montraient une clé de 150 caractères (`technical/ofbiz::method:applications/order/.../OrderServices::createOrder`) dans une phrase destinée à un client. Les vues de règle ne lisaient que les graphes de l'application : sur un composant d'OFBiz, dont le code et la base appartiennent à la plateforme, « Store the order » s'arrêtait aux écrans.
- **Alternatives rejetées.** Garder la nature et laisser le frontend déplacer les items `agent_resolvable` : la file est lue aussi par les agents et les skills (l'atelier prend les `question_to_ask`), le frontend ne calcule rien que le noyau calcule. Laisser une tâche ou une passerelle en question pour l'expert dès l'hypothèse : c'est ce que le product owner a écarté. Ne ramener comme question que les tâches et passerelles jugées : le brief dit « un élément d'un graphe de processus, fonctionnel ou d'initiative » ; un événement ou un lien qu'aucun agent ne sait établir est aussi une question pour le métier. Lire les éléments jugés de tous les graphes : les graphes de code ont leurs lecteurs à améliorer (25.7), et leurs jugés restent hors de la file. Garder les éléments jugés dans les lectures par statut et changer leur nature à la volée : la bascule entre items par élément et lot se fait sur les compteurs nets, un élément jugé n'appartient plus au lot ; une source à part, bornée et lue sur les compteurs, garde les deux comptes justes. Rendre le nom du réalisateur dans `explain()` : `meta.ts` est pur et partagé avec l'instruction. Stocker le libellé du réalisateur avec le nœud : il change quand le réalisateur change, ce qu'aucune re-dérivation ne suit ; une lecture par page suffit. Ajouter `realized_by_label` au contrat : la clé suffit aux clients, la phrase porte le nom. Pour les vues de règle, suivre les liens hors des graphes de l'application sans chercher la plateforme (comme les couches de 25.4) : les sauts passent par des liens d'accès aux données que seuls les graphes de la plateforme portent, il faut les nommer ; chercher la plateforme coûte une recherche par clé unique.
- **Conséquence.** (a) Sur OFBiz, la file de la plateforme n'a plus aucune question à poser tant qu'aucune passe n'a jugé : 69 travaux d'agent, 2 matières, et la section « Une question à poser » dit « Rien en attente. » ; les 6 passerelles et les 19 tâches à vérifier ne sont visibles que dans le bloc « Seconde passe d'agent ». (b) Après une passe, chaque élément jugé `unresolvable` d'un processus apparaît comme une question métier dont la raison est la note de l'agent : le skill `kanopai-resolve` demande d'écrire cette note pour l'expert, dans la langue du hub. La note est le texte de l'agent, non traduit ; dans un hub français une note anglaise reste anglaise. (c) Une réalisation à vérifier jugée `unresolvable` devient une question métier, alors qu'elle portait sur un lien du code : le brief le veut ainsi, le sachant dira ce que fait l'étape. (d) Les identifiants des lots changent (`agent_work` au lieu de `question_to_ask` pour les nœuds de processus et les réalisations à vérifier) ; les passes enregistrées par le navigateur se repèrent par la famille, le graphe et le dépliage (25.5), qui ne changent pas. (e) Chaque page de vues d'élément qui contient un nœud réalisé fait trois lectures de plus (les réalisateurs, leurs graphes, les ancres). (f) Les vues de règle révisées ne sont semées que sur un hub neuf (25.4) : le hub de démonstration garde les anciennes jusqu'à son rechargement, et `view-rule-perimeter-order.json` reste l'enregistrement de l'ancienne vue. Le Cypher révisé n'a été vérifié que sur le faux store et par les plans attendus : `EXPLAIN` sur le hub rechargé reste à faire. (g) Les fixtures de file réécrites gardent les raisons anciennes (phrase de tri collée, sans `groups`) ; elles sont à réenregistrer sur un hub qui tourne ce noyau. (h) Hors de ce paquet : le zoom du processus, les libellés français des statuts et le reste du frontend de la phase 4 (décision 6b).
## 25.11 Frontend : le processus s'ouvre à une taille lisible, un seul tableau de mots, des écrans en français (attention)

- **Décision.** (1) *Le processus.* La page du processus ouvre le diagramme à un zoom où la tâche se lit, centré sur l'événement de début, au lieu de faire tenir les 36 éléments dans l'écran. Le calcul est une fonction pure (`components/bpmn/viewbox.ts`, `initialViewbox`) de la mise en page (`diagramBounds`, la boîte de l'événement de début, le plus à gauche s'il y en a plusieurs) et de la taille du canevas : un pixel par unité du schéma, donc une boîte de tâche de 100 px (le plancher est de 90 px, `MIN_TASK_PX`), l'événement de début à 12 % de la largeur et au milieu de la hauteur, la fenêtre retenue à 60 unités du bord du schéma, le schéma entier et centré quand il tient déjà à ce zoom, le bord gauche du schéma quand il n'y a pas d'événement de début. Le visualiseur reçoit une propriété `opening` (`"fit"` par défaut : l'atelier et le résultat d'une vue gardent l'ajustement ; `"start"` pour la page du processus). Le canevas fait au moins 70 vh (`max(70vh, 100vh - 290px)`, le panneau de la même hauteur), se déplace en le faisant glisser (le visualiseur de bpmn-js est déjà un visualiseur navigable ; le curseur le dit), garde la carte, et « Ajuster » montre le processus entier (`fit-viewport`). Un clic sur une tâche ouvre le panneau sans changer le zoom ni la position : le redimensionnement du conteneur ne relance pas l'ouverture. (2) *Un seul tableau de mots* (`frontend/src/labels.ts`) : les huit statuts (affirmé, hypothèse, trou, confirmé, contredit, réfuté, à confirmer, retiré), les types de nœud et de lien de toutes les ontologies du catalogue (86 types de nœud, 103 types de lien, tous traduits ; le catalogue du hub de démonstration a été relu avec `demo/ofbiz/load/mcp.ts` pour le vérifier), les classes de relation, les familles de preuve (déduction, outil, humain, contrat...), les raisons de trou, les états d'une soumission, les noms de colonnes des vues et la valeur d'une colonne qui porte un type, un type de lien, un statut, une confiance, une raison ou un graphe. Un mot que la table ne connaît pas s'affiche tel que le hub l'écrit. Le terme du noyau reste dans l'infobulle (`title`), jamais comme texte ; l'API, les skills et les exports (CSV, Mermaid, BPMN) gardent les mots du noyau, un test le vérifie pour le CSV. Les types ne sont pas désambiguïsés par ontologie : un nom de type a un mot (`function`, `view`, `contains` disent la même chose partout). Un lien qui réalise se lit du côté de sa cible (« réalisé par l'écran ») et, vu depuis sa source, du côté actif (« réalise (écran) »), les trois types concernés seulement ; le sens est aussi dit par la flèche. Le nom d'un élément de code est celui de sa classe et de son membre (`OrderServices.createOrder`), le nom qualifié complet dans l'infobulle ; une fonction d'un paquet n'a pas de classe, son nom seul. Tout passe par cette table : la pastille de statut (le terme du noyau en infobulle), l'inspecteur, la page de l'élément, l'élément de preuve (famille, « déclarée document, comptée déduction »), les cartes, la page et le tableau de l'explorateur, les voisinages, la file (sujets, lots, raisons de trou, pastille de tri qui dit son titre « Un agent peut trancher » et garde la clé du tri en infobulle), le bloc de la seconde passe (graphes nommés par leur ontologie et leur application, « Graphes » à la place de « Lots », plus d'étiquette `agent_resolvable`), les cellules et les légendes des vues, la légende et les pastilles du processus. Un graphe se nomme partout « ontologie · application » (« Code · Apache OFBiz »), son identifiant en infobulle : cartes, titres, fil d'Ariane, frontières des traversées, liens d'un élément. (3) *Le panneau d'une tâche* dit la réalisation en une phrase au-dessus des groupes (« Réalisé par 2 services, 2 méthodes et 9 tables. Le lien est une hypothèse : à vérifier par la seconde passe. »), l'explication du noyau (la règle du statut et la suite proposée, en anglais, avec des clés) est repliée sous « Pourquoi ce statut ? » (`StatusWhy`, aussi sur la page de l'élément), et la pastille « affirmé · réalisé (lien supposé) » ne porte plus la phrase du noyau en dessous. Le type, au-dessus du titre, est en français. (4) *La page d'un graphe* est titrée « Code · Apache OFBiz », son identifiant et `ontologie@version` sur une ligne mono dessous ; la phrase de périmètre est gardée, les types de nœud passent avant les types de lien (25.3), et les types `unresolved_*` (nœuds et liens) sont repliés sous « Références non résolues (n types) » avec leurs comptes. (5) *Le fil d'Ariane de la page de revue* dit « Revue » au lieu de « Page inconnue ». (6) *Les descriptions des onze ancres* de `demo/ofbiz/load/anchors.ndjson` sont en français (les noms ne changent pas), le test des ancres vérifie qu'aucun mot courant anglais n'y reste, la fixture `anchors.json` porte les nouvelles phrases. (7) *Les résultats de vues* : le titre de la carte du résultat est le titre français de la vue (25.8), jamais son nom anglais ; les colonnes d'un tableau sont nommées par la table (« distance », « par », « graphe », « élément », « statut », « confiance »...), le nom du hub en infobulle ; les colonnes `type` et `key` sont repliées sous « Afficher le type et la clé » (elles restent si le tableau n'a que celles-là) et leur contenu est l'infobulle du libellé de l'élément ; les valeurs de types, de liens, de statuts, de confiances, de raisons et de graphes passent par la table. L'export CSV est inchangé. Les chemins disent le type de lien en français, une fois, sur la ligne de leur genre. (8) *Le prompt de l'agent principal* compte les graphes distincts d'une famille (les noeuds d'un processus sont un graphe avec plusieurs dépliages, pas « 4 graphes » ; la portée et le bloc de chaque famille utilisent `graphsOf`) et donne, à côté des tokens totaux, le temps réel des sous-agents lancés en parallèle : celui de la famille la plus longue, une famille traitant ses graphes l'un après l'autre. Sur OFBiz, 1 370 runs font 228 h de travail et 274 M tokens, mais 214 h de durée (la famille des appels non résolus du code, 1 281 runs, 12 810 min, 213,5 h arrondies à 214). Le même texte est affiché dans le bloc avant la copie.
- **Pourquoi.** Le tour des écrans de la phase 2, dans le navigateur à 1 440 px, a montré un processus de 19 tâches dessiné à 40 px par boîte (nom et ligne « 2 services · 2 méthodes · 9 tables » illisibles, rien de cliquable à cette taille), des statuts en anglais (`asserted`, `gap`), des types de noyau (`entry_point`, `transaction`), des identifiants de graphe en titre et des noms qualifiés de 100 caractères là où le client lit « CheckOutHelper.createOrder ». Le client lit du français ; le noyau parle anglais pour ses API, et les deux doivent rester vrais sans que chaque écran ait sa propre traduction. Une table unique rend la traduction complète vérifiable : un test lit le catalogue et échoue quand une ontologie ajoute un type sans mot.
- **Alternatives rejetées.** Garder « ajuster à l'écran » et agrandir le texte du diagramme : les boîtes restent à 40 px et le processus de 19 tâches perd sa disposition. Ouvrir à 125 % : la boîte de tâche passe à 125 px mais la fenêtre de 1 440 px montre environ deux colonnes de moins ; 100 % tient le plancher de 90 px. Calculer le zoom dans bpmn-js : la fonction pure se mesure en test sur la vraie mise en page d'OFBiz, bpmn-js est une doublure dans les tests. Traduire les textes du noyau (`status_rule`, `next_step`) côté frontend : c'est le paquet du noyau, un texte français écrit à côté du noyau dériverait ; ils sont repliés. Une table par écran (comme `typeWord` des cartes et `LINK_WORDS` des couches) : trois endroits qui diraient différemment « service » ; `typeWord` des cartes et `typeLabel` des couches lisent maintenant la table commune (les mots propres aux couches, comme « lit ou écrit (SQL) », restent dans leur module et retombent sur la table). Désambiguïser les types par ontologie : parmi les types qui se retrouvent dans plusieurs ontologies (`function`, `view`, `contains`, `concerns`), aucun n'a changé de sens que j'aie relevé, sauf `uses_data` (voir (b)). Masquer la colonne `key` sans la rendre accessible : un consultant qui doit retrouver l'élément dans le code en a besoin ; elle est repliée, pas supprimée. Garder `type` visible : la décision demande qu'il soit en infobulle ou replié, il est donc replié avec la clé et dit dans l'infobulle du libellé. Traduire la clé de tri ou le CSV : l'export est un livrable lu par des outils et par le skill d'impact, il garde le noyau. Un seul total de tokens et de durée, sans la famille la plus longue : le consultant décide de ce qu'il coche d'après la durée, pas d'après la somme.
- **Conséquence.** (a) Le tri d'une colonne de statut ou de type se fait sur la valeur du noyau (`asserted` avant `hypothesis`), pas sur le mot français affiché. (b) `uses_data` se lit « utilise la table » partout (c'est la consigne), y compris d'une tâche vers un objet de données d'un processus ou dans le graphe fonctionnel. La colonne « Nature » de l'historique, les noms d'attributs de la page de l'élément, `ontologie@version` et les clés naturelles restent dans les mots du noyau, en mono ou sous un libellé ; les textes que le noyau écrit lui-même (raisons de la file, actions suggérées, règle du statut) sont ceux des autres paquets. (c) Le zoom d'ouverture a été mesuré sur la mise en page du processus OFBiz enregistré et sur celle du jouet (boîte de 100 px à tous les formats de test, moins de 60 px quand on ajuste) mais pas vu dans un navigateur : le tour des écrans de l'orchestrateur confirmera la lecture à 1 440 px. Si le processus d'un client a une disposition très large, l'ouverture montre une partie du schéma, « Ajuster » le reste. (d) Le diagramme d'un processus dans le résultat d'une vue (`bpmn`) et l'atelier s'ouvrent encore ajustés ; ils peuvent passer à `opening="start"` quand le tour le demandera. (e) Le hub de démonstration chargé garde les descriptions anglaises des ancres tant qu'il n'est pas rechargé avec le nouveau fichier (la soumission du fichier reste une revue du steward). (f) Les pastilles de statut disent « hypothèse » au singulier, les phrases de revue accordent (« introduit 4 trous, 259 hypothèses ») par `statusCount` ; le français de ces comptes est celui de cette fonction, pas d'une bibliothèque d'accords. (g) Les tests des écrans lisent les graphes par leur nom lisible (`test/graph-names.ts`, qui calcule le nom avec la table) ; les noms littéraux sont fixés dans `test/labels.test.ts`. (h) Hors de ce paquet : les mots du noyau dans les messages de la file, le bouton « Relancer » du bloc, le français de `status_rule`.


# Partie 26. Les passerelles et les événements réalisés par le code (2026-10-22)

Le product owner a décidé le 2026-10-22, sur le hub de démonstration (`v0.20`), que ce que le code montre d'une passerelle ou d'un événement d'un processus doit pouvoir s'écrire (`docs/PROCESS-GATEWAYS-BRIEF.md`) : la passerelle « Is payment term preauthorized? » de `process/ofbiz-order` restait en hypothèse alors que sa décision est un test lisible dans `CheckOutHelper.processPayment`, que l'agent de la carte de service avait trouvé et seulement écrit dans la description. Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 26.1 `process@1.2.0`, la règle de réalisation pour les passerelles et les événements, l'agent écrit les processus (attention)

- **Décision (ontologie, décision 1 du brief).** `process@1.2.0` enrichit 1.1.0 : `implemented_by` (du code vers l'étape, sources inchangées : `technical/@code`, `database/@program`, `unresolved_reference`) et `engine_realizes` (du moteur de transactions vers l'étape, sources inchangées) visent `task`, `gateway` et `event`. Rien d'autre ne change : les couloirs restent des acteurs qu'une personne confirme, `ui_realizes` reste sur les tâches, les types, attributs, contraintes et règles du graphe de 1.1.0 sont identiques (un test les compare un par un). Les descriptions et les formes typiques disent comment on relie une passerelle (la méthode qui tient la condition qui choisit le flux sortant) et un événement (la méthode, le service ou l'action qui change l'état), la preuve `code` citant le fichier et la ligne. Brouillon `docs/proposals/process-1.2.0.yaml`, fichier du catalogue `catalog/process/1.2.0.yaml` (copie sans ligne `proposal:`, comme les propositions 12 à 18), proposition 19 dans `docs/proposals/README.md`, tests du catalogue, des brouillons, de la gouvernance (27 versions) et du pipeline. C'est la dernière version : un nouveau graphe `process` démarre en 1.2.0 ; le skill `kanopai-process`, `producers/process` (README, DISCOVERY) et le delta de démonstration l'écrivent.
- **Décision (la règle, décision 2).** La règle de réalisation (24.1, 25.1) ne dépendait déjà d'aucun type : elle lit les liens de la classe `implements` qui vont vers un nœud, quel qu'il soit, et la file lit les réalisations à vérifier sans filtre de type. Aucune ligne du noyau ne change donc ; ce qui manquait était le lien que l'ontologie refusait. J'ai ajouté les tests qui le prouvent pour une passerelle et un événement : une passerelle reliée par l'agent avec une preuve `code` sur sa méthode (asserted par l'indexeur) a un lien `asserted`, monte à `asserted` avec `level_basis: "realized"`, `realized_link_level: "asserted"` et sort de la file ; un événement relié par un lien deviné (`inference`) monte à `asserted` en `realized_unverified` et entre dans la file comme travail d'agent (classe des réalisations à vérifier) ; la validation accepte les deux liens vers une passerelle et un événement en 1.2.0, les refuse vers un couloir (`endpoint_not_allowed`), et 1.1.0 refuse toujours `implemented_by` vers une passerelle et `engine_realizes` vers un événement. `describe_contract` (convention `realization`) et `docs/DESIGN.md` (3.6, 4.3) disent qu'une tâche, une passerelle ou un événement se réalisent ainsi, jamais un couloir ni le processus.
- **Décision (le principal, décision 3).** Le principal `agent` écrit `process/*`, dans `compose/config/principals.yaml` et dans `scripts/package/template/config/principals.yaml` (le `config/principals.yaml` du zip) ; ses familles ne changent pas (`inference`, `document`, `code`, `configuration`, `contract`). Un test lit les deux fichiers livrés : l'agent est un outil, écrit `process/ofbiz-order` avec la famille `code`, et n'écrit toujours aucun graphe d'un lecteur (`technical`, `web_ui`, `transaction_engine`, `database`). Le principal de test `P.agent` suit le fichier. `README.md`, `docs/DESIGN.md` 10.4 et `docs/PRODUCER-GUIDE.md` listent le droit.
- **Décision (skills et démonstration, décision 4).** `skills/kanopai-process` : écrire `process@1.2.0` ; relier une passerelle à ce qui prend sa décision et un événement à ce qui change l'état, avec le fichier et la ligne en preuve et non dans la seule description ; un couloir et le processus ne sont pas du code. `skills/kanopai-resolve` : la famille « Éléments de processus non réalisés » se traite par type ; pour une passerelle ou un événement, trouver la condition ou le changement d'état dans le code puis soumettre `implemented_by` ou `engine_realizes` avec une preuve `code` sur le nœud technique, comme principal `agent` (exemple de ligne fourni) ; pour un couloir ou le processus, un verdict `unresolvable` dont la note dit ce qu'une personne doit confirmer ; un graphe resté en 1.1.0 ne prend pas ces liens. `demo/ofbiz/process/order-to-cash.ndjson` passe à `process@1.2.0` (l'en-tête seulement, le hub démarre le graphe à neuf) et son README le dit, avec ce que fera la seconde passe ; le test de l'échantillon (`producers/process/test/sample.test.ts`) valide maintenant chacun des 282 éléments du delta contre `process@1.2.0`, comme le principal `process` livré, et passe les contrôles hors ligne.
- **Pourquoi.** « Si on a l'info, on doit pouvoir la mettre. » Une passerelle est une condition dans une méthode et un événement de fin un changement d'état : le code les montre aussi sûrement qu'il montre une tâche, et la règle de réalisation était déjà écrite pour tout nœud. Le seul verrou était l'ontologie (une cible `task`) et le droit d'écrire : aucun principal ne pouvait écrire dans un graphe de processus avec une preuve `code` (`process` déclare `document` et `inference`, `agent` déclare `code` mais n'écrivait pas `process/*`). La passe qui trouve le code doit pouvoir l'enregistrer elle-même.
- **Alternatives rejetées.** Un nouveau type de lien (`gateway_decided_by`) : la même chose qu'`implemented_by`, avec une branche de plus dans les vues, le frontend et la règle ; élargir la cible ne touche aucun lecteur. Ouvrir aussi `ui_realizes` aux passerelles : le brief le refuse, un écran ne prend pas de décision. Relier les couloirs : un acteur est ce qu'une personne dit, pas une ligne de code. Donner `code` au principal `process` plutôt que `process/*` à `agent` : le premier passage lit des documents et ne vérifie pas le code ; c'est la seconde passe qui lit le code, et elle tourne déjà sous `agent`. Un principal de plus pour la seconde passe : une clé de plus à générer et à remettre, pour les mêmes familles. Changer le noyau pour lister les passerelles réalisées à part : la règle et la file sont déjà indépendantes du type.
- **Conséquence.** (a) Le zip doit être reconstruit pour porter `catalog/process/1.2.0.yaml` et le droit de l'agent ; le hub de démonstration recréé démarre `process/ofbiz-order` en 1.2.0. Un hub déjà chargé garde son graphe en 1.1.0 : ces liens y sont refusés jusqu'à une migration par remplacement que le steward revoit (`ontology_version_change`). (b) La proposition 19 n'a pas encore de clé : à proposer sur le hub de démonstration, puis la ligne `proposal:` à ajouter au fichier du catalogue (le brouillon reste vérifié par `proposals.test.ts` jusque-là). (c) Le principal `agent` peut désormais écrire tout graphe de processus, y compris remplacer un processus entier (`replace_scope: "graph"`) ; une soumission qui retire ce qu'un autre principal a écrit passe en revue (`removes_other_contributors`), comme pour les autres graphes qu'il écrit. (d) Le premier passage (principal `process`) ne peut toujours pas poser une preuve `code` : ses liens de passerelle ou d'événement restent des hypothèses, donc des réalisations à vérifier, que la seconde passe vérifie. (e) Rien n'a été joué sur le hub : la reconstruction du zip, le rechargement, la seconde passe sur la famille du processus et le tour du navigateur sont à l'orchestrateur. (f) Le frontend n'a pas changé : « Réalisé par » lit les liens `implements` de n'importe quel élément et la ligne de la condition est dans la citation de la preuve du lien ; le texte vide « Aucun écran, service, code ni table ne réalise cette tâche » ne s'affiche toujours que pour une tâche. (g) Le profil `process` de `producers/elevation` ne lit toujours que les tâches (sujet `task`) : élever les liens de passerelle ou d'événement par ce producteur serait un paquet à part.

## 26.2 Les releases n'utilisent plus le stockage d'Actions (attention)

- **Décision.** `.github/workflows/release.yml` ne dépose plus les zips comme artefacts et n'a plus de cache : un premier job crée la release en brouillon (ou la garde si elle existe), chaque job de plateforme y attache son zip avec `gh release upload` une fois son test de fumée passé, et un dernier job la publie quand les trois zips y sont (un lancement manuel la laisse en brouillon). Les 30 artefacts des releases v0.11 à v0.20 (9,9 Go, des copies des zips déjà attachés) et les 30 caches des anciens tags ont été supprimés le 2026-10-23, sur décision du product owner.
- **Pourquoi.** Le compte gratuit n'inclut que 500 Mo de stockage pour les artefacts des dépôts privés ; une seule release en dépose environ 1 Go (trois zips de 330 Mo), et les 30 artefacts gardés 14 jours en faisaient 9,9 Go : le run de v0.21 a échoué au dépôt des artefacts. Les fichiers attachés à une release ne comptent pas dans ce quota. Le cache, rangé sous le tag qui l'avait créé, n'était jamais relu par le tag suivant (9,5 Go sans effet).
- **Alternatives rejetées.** Garder les artefacts avec une rétention d'un jour : une release dépasse encore le quota à elle seule. Construire les releases à la main sur le Mac : le zip Windows ne serait plus testé sur Windows. Garder le cache en le créant sur `main` : un mécanisme de plus pour gagner une minute de téléchargement par plateforme.
- **Conséquence.** Une release ne consomme plus de stockage d'Actions (seuls les journaux d'un test de fumée raté restent des artefacts, quelques Ko, 7 jours). Chaque run retélécharge Node, Neo4j, le JRE et CodeGraph, environ une minute par plateforme. La release v0.21, dont le run a échoué avant ce changement, est reconstruite par un lancement manuel sur `main` avec l'entrée `v0.21`, puis publiée.


# Partie 27. Les kits run et build (2026-10-23)

Le product owner a décidé le 2026-10-23, par questions, avant la mission de terrain (`docs/RUN-BUILD-KITS-BRIEF.md`), que le consultant et les équipes du client n'ont pas besoin des mêmes skills : le consultant fait tourner et adapte le hub, les équipes l'interrogent. Chaque paquet écrit sa section ci-dessous ; aucun ne modifie celle d'un autre.

## 27.1 Les skills : deux jeux, trois nouveaux skills, les instructions des deux kits, le fichier des manques, l'audit (attention)

- **Décision (deux jeux, décision 1 du brief).** Chaque `skills/<nom>/SKILL.md` porte le champ de l'en-tête `audience: run` ou `audience: build`. *Run* (les équipes du client) : `kanopai-use` (nouveau), `kanopai-impact`, `kanopai-brief-assessment`, `kanopai-fast-design`, `kanopai-workshop`, `kanopai-resolve`, `kanopai-process`. *Build* (le consultant seul) : `kanopai`, `kanopai-operate`, `kanopai-codegraph`, `kanopai-onboarding`, `kanopai-project-skills`, `kanopai-view`, `kanopai-adapt` (nouveau), `kanopai-tool-fork` (nouveau). Le zip de terrain est le kit du consultant : il livre les quinze skills. `skills/README.md` donne les deux tableaux, l'ordre de lecture de chaque jeu, le dossier `_kit`, le fichier des manques et l'installation. Un test (`scripts/package/test/skills.test.ts`, dans la suite unitaire) vérifie que chaque dossier a un `SKILL.md` avec `name` égal au dossier, une `description` et une `audience` valide, que les deux jeux sont exactement ceux de la décision, que `_kit` tient les trois fichiers et que `CLAUDE-run.md` a les trois marqueurs.
- **Décision (les trois skills, décision 4).** `kanopai-use` (run) : se connecter, les écrans de la page en français, les outils de lecture par question, les statuts, niveaux et trous en mots simples (avec la correspondance des termes du hub et des libellés de l'écran), la file et son tri, le minimum pour écrire, quoi demander au consultant, comment noter un manque. `kanopai-adapt` (build) : l'échelle des recours, du moins cher au plus cher (la configuration d'un lecteur, un skill de projet, une vue stockée, un petit producteur ou un delta, une proposition d'ontologie, le fork d'un outil existant), le symptôme qui pointe vers chaque barreau, la mesure avant et après (`view:unread_material`, `counts.by_triage`), ce qui ne change jamais, et le fichier des manques pour ce que seul le produit peut corriger (noyau, écran). `kanopai-tool-fork` (build) : réception sûre d'une source non fiable (dossier à part, rien d'exécuté avant lecture, licence d'abord), inventaire, correspondance avec les ontologies, trois voies comparées (importer la sortie par un petit producteur, forker l'outil et ajouter un écrivain de deltas, réécrire sa logique en lecteur KanopAI), recommandation, le gabarit de `FORK-PLAN-<outil>.md`, un arrêt explicite pour demander avant de construire, puis un prototype sur échantillon validé par `validate_delta`. L'exemple travaillé est un outil fictif et public (`pgschema-dump`, qui lit du DDL PostgreSQL) comparé au lecteur de base de données existant.
- **Décision (instructions et manques, décisions 2 et 3).** Le dossier `skills/_kit/` (un nom qui commence par `_` n'est jamais installé comme skill) tient `CLAUDE-build.md` (l'agent du consultant : la règle de la preuve, l'ordre de lecture, l'échelle de `kanopai-adapt`, le fichier des manques, aucun matériel client hors du site ; 68 lignes), `CLAUDE-run.md` (l'agent d'une équipe : ce qu'est le hub, comment l'atteindre, les skills, comment lire un statut et un trou, où noter ce que le hub n'a pas su faire ; les marqueurs `{{hub_url}}`, `{{application}}` et `{{skills}}`, ce dernier remplacé par une liste markdown ; 56 lignes) et `KANOPAI-MANQUES.md` (le modèle, en français avec les termes techniques en anglais). Les deux fichiers d'instructions restent sous 120 lignes, en anglais, et renvoient aux skills au lieu de les répéter. Le fichier des manques énonce en tête la règle d'anonymisation (autorisé : la technologie et sa version, la forme du cas, les ordres de grandeur, un exemple réécrit en noms neutres ; interdit : le nom du client, ceux de ses applications, équipes et personnes, ses termes métier, les chemins réels, le code copié), donne les champs de la décision 3, les catégories, les trois priorités et une entrée remplie sur un cas synthétique (des routes déclarées en YAML que le lecteur d'écrans ne lit pas).
- **Décision (l'audit, décision 5).** Les douze skills existants ont été relus comme un consultant sur site les lirait, contre `v0.22`. Corrigé : `kanopai` (la section des écrans disait « quatre écrans » et que l'explorateur et les vues n'existent pas : elle liste maintenant l'accueil, la file, les ateliers, la revue, l'explorateur, les vues, le processus en grand et Gouvernance ; le tableau des natures de la file disait qu'une tâche ou une passerelle en hypothèse est une question, alors que la nature suit le tri depuis 25.10 : cinq classes de tri, verdicts, `groups`, `resolve` ; la règle « réalisé par le code » et `realized_unverified` y manquaient ; le filtre `triage` ; les producteurs `web-ui` et `transaction-engine` absents de la mission type ; « les raisons de la file sont en anglais » faux avec `KANOPAI_LANGUAGE` ; un renvoi à « map below » qui n'existait pas) ; `kanopai-operate` (la liste des producteurs sans `web-ui` ni `transaction-engine`, `kanopai index --adopt` absent, les vues de départ dites « non chargées au démarrage » alors que `kanopai start` les applique une fois par dossier de données, un renvoi au `README.md` de la racine et à `compose/podman-compose.yml`, que le zip ne livre pas) ; `kanopai-codegraph` (chemins `producers/...` sans `app/`, producteurs de la liste, `--adopt`, la phrase « ne jamais réutiliser un dossier `.codegraph` d'ailleurs » qui contredisait `--adopt`) ; `kanopai-onboarding` (`catalog/` du dépôt, sans `web_ui`, `transaction_engine` ni `initiative` dans la liste ; l'exemple `docs/examples/minimal-producer.ts` dit « pas forcément livré » alors que le zip le livre ; les chemins `producers/...` ; le lien du tri `reader_to_add` et `reader_to_improve` avec le tableau de ce que le hub n'a pas lu) ; `kanopai-project-skills` (`process@1.0.0` et `catalog/process/1.0.0.yaml` au lieu de 1.2.0, `producers/process/DISCOVERY.md` et `docs/proposals/` que le zip ne livre pas, les chemins) ; `kanopai-view` (l'explorateur des vues « prévu pour la ronde 3, pas dans cette version » et le type `bpmn` « pas câblé » alors que la page « Vues » les fait, le chemin `compose/config/seed-views.ndjson`) ; `kanopai-process` (le bloc « depuis le dépôt » avec `node producers/process/src/main.ts`, le paragraphe qui disait qu'une tâche ou une passerelle en hypothèse devient une question pour le métier, `packages/bpmn`, `catalog/process/1.2.0.yaml`, « Réalisé par » absent du panneau) ; `kanopai-workshop` (un renvoi à `DECISIONS 25.10`, les chemins du dépôt, un renvoi à `kanopai-operate`) ; `kanopai-brief-assessment` (écrivait en `initiative@1.0.0` alors que 1.1.0 est la version des nouveaux graphes, comme 18.1 l'annonçait) ; `kanopai-fast-design` (« stop : l'ontologie n'est pas publiée », fausse depuis 18.1) ; `kanopai-impact` (`packages/mermaid`, que le zip ne livre pas, « Views screen », la phrase qui demandait à un steward de soumettre les vues de départ) ; `kanopai-resolve` (les renvois à `DECISIONS 25.10` et `25.7`, « sur la plateforme OFBiz environ 1 370 passes », les deux familles du code sur `technical/ofbiz` qui n'ont plus de `resolve` depuis 25.7). Les skills du jeu *run* citaient `kanopai-onboarding`, `kanopai-view`, `kanopai-codegraph`, `kanopai-operate` ou `kanopai-project-skills`, que les équipes n'ont pas : ces renvois pointent maintenant `kanopai-use` (sections 0 et 8) ou le consultant, et chaque skill run dit que ses lignes `kanopai ...` tournent sur la machine du hub. Le test garde ces corrections : il refuse un chemin `producers/`, `catalog/` ou `packages/` sans `app/`, un document de `docs/` que le zip ne livre pas, `compose/`, `DECISIONS`, `MVP-STATUS`, `VISION.md`, `docs/proposals`, `local/`, et un renvoi d'un skill run vers le dossier d'un skill build.
- **Décision (le zip, décision 5 du brief).** `scripts/package/template/docs/README-FIRST.md` gagne une section « Two kits » : le hub est celui du consultant ; le kit run se construit depuis la page « Kit des équipes » ou avec `kanopai kit`, et ne contient jamais de clé.
- **Pourquoi.** Le consultant gère le hub, les équipes ne font que l'exploiter, et ce qu'on leur remet ne doit contenir ni les commandes de la machine du hub, ni le vocabulaire de l'adaptation. Un agent lit d'abord son fichier d'instructions, les skills seulement quand il y pense : les règles qui ne doivent jamais être oubliées (la preuve avant tout, rien du client hors du site, noter ce que le hub n'a pas su faire) sont donc dans `CLAUDE-*.md`, courts, et le détail dans les skills. Un skill périmé trompe un consultant seul sur un poste client, sans personne à qui demander : l'audit a trouvé des erreurs qui n'avaient pas été vues parce que chaque chantier ne relit que ses propres skills.
- **Alternatives rejetées.** Un seul jeu de skills pour tout le monde : les équipes recevraient les commandes de l'exploitation et de l'adaptation du hub, que seul le consultant peut lancer. Rendre `kanopai-onboarding` run pour que les équipes sachent écrire : il décrit l'écriture d'un producteur entier, bien plus que ce dont un skill run a besoin ; `kanopai-use` en garde le minimum (section 8) et renvoie au consultant pour le reste. Deux dossiers `skills-run/` et `skills-build/` : le champ `audience` suffit, et le zip, l'installateur et le test lisent le même dossier. Un fichier des manques en anglais : le product owner lit et édite ce fichier, il l'a voulu en français avec les termes techniques en anglais. Une règle d'anonymisation vérifiée par un programme : une machine ne peut pas deviner qu'un mot est propre au client, la relecture par l'agent du consultant est le contrôle, et la mention « relu et anonymisé : oui/non » dit s'il a eu lieu.
- **Conséquence.** (a) `kanopai skills install` copie aujourd'hui tous les dossiers de `skills/`, `_kit` compris : le paquet B lui fait ignorer les noms en `_` et écrire `CLAUDE-build.md` entre les marqueurs `<!-- kanopai:begin -->` et `<!-- kanopai:end -->` de `CLAUDE.md` et `AGENTS.md` ; `kanopai-operate` (section 12), `skills/README.md` et `README-FIRST.md` décrivent le comportement final de cet installateur, de `kanopai kit` et de la page « Kit des équipes ». (b) Les noms que ce paquet suppose et que le paquet B doit tenir : la page « Kit des équipes » dans le groupe « Gouvernance », le dossier `project-skills/` du hub, le zip `kanopai-kit-<application>-<date>/` avec `skills/`, `CLAUDE.md`, `AGENTS.md`, `KANOPAI-MANQUES.md` et `README.md`, la commande `kanopai kit --application <a> --skills <a,b> [--project-skills <x>] [--hub-url <u>] --out <dir>`. (c) `{{skills}}` est remplacé par une liste markdown ; les deux autres marqueurs par des chaînes. Aucun marqueur n'est utilisé dans `CLAUDE-build.md` (le test le vérifie). (d) Les skills run citent encore, entre parenthèses, des skills build là où le consultant les écrit (`kanopai-project-skills` pour `<client>-read-brief`) : c'est une indication de qui fait le travail, pas une dépendance. (e) Non traité : les skills n'ont pas été joués par un agent sur le hub de démonstration (ce n'est pas le rôle de ce paquet) ; la correspondance entre les libellés de l'écran et les termes du hub dans `kanopai-use` est celle de `frontend/src/labels.ts` à `v0.22`.

## 27.2 Le kit des équipes se construit depuis l'écran du hub et en ligne de commande, par le même code (attention)

- **Décision.** (a) *Un paquet partagé.* Le dépôt zip sans dépendance de `scripts/package/zip.ts` devient `packages/kit/src/zip.ts` (`@kanopai/kit`, Node seulement) ; il garde `collectEntries` et `writeZip` pour l'empaquetage et gagne `zipBuffer` et des entrées données par leurs octets (`data`), pour un téléchargement construit en mémoire. Le même paquet porte `kit.ts` : le catalogue (`listRunSkills`, `listProjectSkills`), la validation d'une demande, `buildKit` et `writeKit`, `withSection`. Le serveur (qui en dépend) et le lanceur (qui le charge depuis `app/packages/kit`) appellent donc le même code ; l'empaquetage copie `packages/kit` dans `app/` et la vérification de l'arborescence l'exige. (b) *Les routes du serveur* (`server/src/mcp/kit.ts`), authentifiées comme `/app/source` (clé dans `Authorization`, 401 sinon) et réservées à un principal de type personne qui est `operator` ou porte le rôle `steward` (403 avec un message en français sinon ; le fichier des principals n'a pas de rôle `operator` : c'est l'identifiant du principal de la clé du consultant, `roles: []`). `GET /app/kit/catalog` répond `{run_skills, project_skills}` (nom et description). `POST /app/kit` prend `{application, hub_url, skills, project_skills}` (64 Ko au plus) et répond `application/zip`. Le dossier des skills du hub est `KANOPAI_SKILLS_DIR` (défaut `skills/` du dépôt ; le lanceur donne `<dossier>/skills`), celui des skills de projet `KANOPAI_PROJECT_SKILLS_DIR` (défaut `project-skills/` à côté ; le lanceur donne `<dossier>/project-skills`) ; ce dossier est celui du hub, créé sur place par le consultant, ignoré par git et jamais livré. (c) *Ce que le catalogue et le zip acceptent.* Seuls les dossiers dont le `SKILL.md` porte `audience: run` ; un skill `build`, un skill sans champ `audience`, un dossier dont le nom commence par `_` (dont `_kit`) ne sont ni listés ni acceptés (400, « n'est pas destiné aux équipes » ou « n'existe pas »). Un skill de projet est un dossier avec un `SKILL.md` qui ne déclare pas `audience: build` et ne porte pas le nom d'un skill du hub (il le remplacerait). Le zip contient `kanopai-kit-<application>-<date>/` avec `skills/<nom>/...` (récursif, un lien symbolique est refusé), `CLAUDE.md` et `AGENTS.md` (le même texte, rendu depuis `skills/_kit/CLAUDE-run.md` : `{{hub_url}}`, `{{application}}`, `{{skills}}` remplacés comme du texte, `{{skills}}` par une liste « - `nom` : description », les skills de projet marqués « (projet) »), `KANOPAI-MANQUES.md` (copié de `skills/_kit/`) et un `README.md` écrit par le serveur en français (installer les skills dans `.claude/skills`, poser `KANOPAI_MCP_URL` et `KANOPAI_API_KEY`, demander la clé au consultant, la commande `claude mcp add`). **Jamais une clé** : aucun fichier de `config/` n'est lu, et l'adresse du hub est refusée si elle contient un identifiant, un paramètre ou une ancre (elle prend `/mcp` quand elle n'a pas de chemin). Un fichier `_kit` absent est une erreur 500 qui le nomme. (d) *La page « Kit des équipes »* (`/gouvernance/kit`, une entrée du groupe Gouvernance de la barre latérale, qui s'ouvre sur ses propres pages) : l'application (celle de la barre latérale par défaut, le nom du kit en ligne mono dessous), l'adresse du hub (l'origine de la fenêtre plus `/mcp`, modifiable), les skills des équipes (tous cochés par défaut) et les skills du projet (marqués « projet », non cochés par défaut), la description de chacun (deux lignes, le texte entier en infobulle), « Tout cocher » et « Tout décocher », le bouton de téléchargement, et une ligne qui dit que le kit ne contient aucune clé et d'où vient la sienne. Le refus du hub (403) s'affiche tel qu'il le dit, à la place des listes. (e) *Le lanceur.* `kanopai kit --application <a> --skills <a,b|all> [--project-skills <x,y|all>] [--hub-url <u>] --out <dir>` écrit le même zip hors ligne depuis les dossiers du lanceur (sans `--hub-url`, il met l'adresse locale du hub et le dit). `kanopai skills install <projet>` copie tous les skills sauf les dossiers `_...` et écrit `skills/_kit/CLAUDE-build.md` dans `CLAUDE.md` et `AGENTS.md` du projet entre `<!-- kanopai:begin -->` et `<!-- kanopai:end -->` : il crée le fichier s'il manque, ajoute la section à la fin sinon, ne remplace que cette section à la réinstallation et ne touche pas au reste ; un marqueur de début sans fin arrête la commande sans rien écrire. L'aide est à jour. (f) *Le conteneur de développement* embarque `packages/kit` (Containerfile) et monte `skills/` en lecture seule dans `/app/skills`.
- **Pourquoi.** Le product owner veut choisir, sur un écran de réglages, les skills que ce client précis reçoit et télécharger le zip à lui remettre, avec seulement des skills en version « run ». Le serveur est le seul endroit qui connaît les skills du hub et les rôles : la règle « jamais un skill de construction » y est appliquée à l'écriture du zip, pas seulement à l'affichage de la liste, et la page ne calcule rien. Le lanceur reste utilisable sans écran (poste du consultant sans navigateur, scripts), avec le même code, donc le même zip. Une clé n'a rien à faire dans un dossier qui circule par courriel : chaque personne reçoit la sienne du consultant.
- **Alternatives rejetées.** Garder `scripts/package/zip.ts` et le copier dans le serveur : deux écrivains de zip qui divergent. Mettre le catalogue et le rendu dans le seul lanceur et faire télécharger un zip préparé à l'avance : on ne choisit plus les skills pour ce client. Un rôle `operator` dans les principals : un rôle de plus à générer dans chaque fichier de principals déjà livré, alors que l'identifiant du principal dit déjà qui est le consultant. Ouvrir la route à tout principal de type personne : un membre d'une équipe pourrait fabriquer le kit d'une autre. Ranger les skills de projet dans le dépôt : ils portent le vocabulaire du client, ce que le dépôt ne reçoit jamais. Cocher aussi les skills de projet par défaut : le brief ne demande de cocher que ceux des équipes, et un skill de projet peut viser une autre application. Une dépendance de bibliothèque de zip : l'écrivain existant est testé et sans dépendance.
- **Conséquence.** (a) Le zip de livraison doit être reconstruit pour porter `app/packages/kit` et les nouvelles routes ; un hub déjà démarré (le hub de démonstration `v0.20-8`) n'a ni la page ni les routes : il faut le recréer depuis un zip neuf. (b) Le dossier `project-skills/` n'existe pas à l'installation : le catalogue répond une liste vide, la page l'explique, le consultant le crée et y dépose ses skills (un dossier chacun). (c) Les skills n'ont pas encore leur champ `audience` dans ce paquet (c'est le travail de l'autre paquet) : tant qu'il n'est pas fusionné, le catalogue est vide, ce qui est la bonne réponse par défaut. La page affiche la description telle que le `SKILL.md` la donne (en anglais aujourd'hui) : des descriptions courtes en français dans les skills « run » rendraient la liste plus lisible pour un client. (d) La fixture `frontend/test/fixtures/ofbiz/kit-catalog.json` est construite à partir des descriptions des `SKILL.md` et de la répartition du brief, pas enregistrée sur le hub de démonstration (qui n'a pas la route) : à enregistrer de nouveau depuis un hub qui la sert. (e) Le principal `operator` d'un hub existant n'a rien à changer ; un principal personne ajouté plus tard doit porter le rôle `steward` pour voir la page. (f) Le lanceur a besoin du code de `app/packages/kit` pour `kit` et `skills install` : un dossier de livraison plus ancien doit être remplacé en entier.

# Partie 28. La version de terrain v0.24, après la revue par postures (2026-10-26)

Brief : `docs/FIELD-V024-BRIEF.md`. Trois agents ont joué deux postures sur la v0.23 : le consultant sur le poste
Windows du client (une répétition du manuel sur un zip neuf avec OFBiz à la place du monorepo, et une relecture des
valeurs du client contre le code des lecteurs), et un analyste métier du client face au process cible de son deck. Les
rapports restent hors du dépôt. Les quatorze décisions ont été prises par le product owner, par questions. Son principe :
préparer ici le plus possible, là où le coût est maîtrisé, chaque pièce étant une première version que le terrain
changera.

## 28.1 Un monorepo se charge une fois, sur la plateforme ; les sous-applications se déclarent sans clé steward (attention)

- **Décision.** Chaque lecteur tourne une seule fois avec `APP=<plateforme>` (donc `REPO=<plateforme>`) et toutes les
  racines web dans `WEBAPP_DIRS`. Le découpage par application se fait à la lecture (`view:perimeter_resources` et des
  préfixes de chemin). Les process, les ateliers et les initiatives restent par application. Le lanceur gagne
  `kanopai app add <nom> --in <plateforme>` : il crée `application:<nom>`, le relie au dépôt de la plateforme
  (`application_has_repository`) et le rattache à la plateforme (`application_contains`). La soumission est faite par
  les deux stewards du lanceur, comme `app add`, et l'application courante ne change pas. Une plateforme sans dépôt, ou
  avec plusieurs dépôts, est une erreur. Relancer la commande resoumet les liens, sans effet : le noyau les fusionne.
- **Pourquoi.** Les lecteurs lisent tout le dépôt à chaque run, et `WEBAPP_DIRS` ne sert qu'à résoudre les chemins et
  les montages. Un run par application écrivait donc le même contenu dans chaque graphe, avec de fausses URL SOAP là où
  les racines de l'application ne montent pas les services, et la file et la seconde passe en double. Les fichiers du
  client sont en plus partagés entre applications : il faut tout ingérer, une fois. Déclarer une sous-application
  demandait la clé steward dans le contexte de l'agent, donc à travers la passerelle du modèle.
- **Alternatives rejetées.** Un run par application avec toutes les racines : quatre copies du même graphe. Un filtre par
  préfixes dans les lecteurs : deux à trois jours, pas prêt avant le départ, gardé pour plus tard si le client veut des
  graphes séparés. Une commande `anchors apply <fichier>` : plus générale, une demi-journée, pas nécessaire pour déclarer
  des applications.
- **Conséquence.** Les skills disent, partout où ils nomment `<famille>/<app>`, que sur un monorepo ces graphes sont
  `<famille>/<plateforme>`. Les vues de règle et `view:datum_whereabouts` se lancent sur la plateforme, car une vue lit
  une application et celles qu'elle contient, jamais celle qui la contient. Vérifié sur un hub neuf : `app add order --in
  platform` est appliqué sans clé tapée, et un run `web-ui` sur la plateforme avec deux racines écrit un seul graphe.

## 28.2 `--adopt` échoue au lieu de réindexer, et accepte enfin les fichiers de plus de 1 Mio (attention)

- **Décision.** Quand l'index du dépôt ne peut pas être adopté, `kanopai index --adopt` sort en 4 avec la raison et
  jusqu'à cinq fichiers en cause. Il ne réindexe plus en silence ; pour réindexer, on relance sans `--adopt`.
  Corrigé par l'orchestrateur pendant la répétition : pour un fichier de plus de 1 Mio, la comparaison se fait sur la
  taille seule (`CODEGRAPH_MAX_SOURCE_FILE_BYTES` dans `producers/codegraph/src/workdir.ts`).
- **Pourquoi.** Sur le dépôt du client, l'index existant fait 1,3 Go : une réindexation silencieuse prendrait des heures
  et annulerait la raison d'adopter. La répétition a montré pire : un index tout juste construit sur une copie intacte
  d'OFBiz était refusé pour trois fichiers XML de 1,1 à 2,2 Mo. CodeGraph 1.6.2 ne lit jamais un fichier au-delà de
  1 Mio et enregistre comme `content_hash` un tampon de sa taille, pas l'empreinte de ses octets. Le contrôle comparait
  l'empreinte réelle à ce tampon. En v0.23, cette erreur déclenchait la réindexation silencieuse ; tout dépôt réel
  contenant un gros fichier ne pouvait donc jamais être adopté.
- **Alternatives rejetées.** Recalculer le tampon de CodeGraph : sa formule est dans un binaire natif ; comme il ne dépend
  que de la taille, comparer la taille est équivalent, et c'est ce que fait CodeGraph lui-même. Garder le repli sur la
  réindexation avec un avertissement : un message noyé dans la sortie d'une commande de plusieurs heures.
- **Conséquence.** La limite suit CodeGraph 1.6.2 ; une autre version de CodeGraph est déjà refusée à l'adoption.
  Vérifié : sur OFBiz, l'adoption d'une copie intacte réussit (sortie 0, CodeGraph non relancé) ; un fichier modifié est
  refusé avec son nom (sortie 4).

## 28.3 Le premier démarrage : aucun secret ne commence par un tiret, la clé operator se retrouve, l'erreur de port est la vraie (attention)

- **Décision.** `randomSecret()` ne rend jamais un secret qui commence par `-`. La clé operator s'affiche chaque fois que
  le lanceur pose le mot de passe initial de Neo4j, donc aussi au démarrage qui suit un premier essai raté. Chaque
  démarrage dit que `kanopai keys --show` liste les clés. Le contrôle de port distingue `EADDRINUSE` (« in use ») de toute
  autre erreur (« cannot listen on … (<code>) »).
- **Pourquoi.** Un mot de passe sur 64 commençait par `-` et `neo4j-admin set-initial-password` le lisait comme une
  option : le premier démarrage échouait. Après un premier démarrage raté, la clé operator n'était plus jamais affichée
  et un non-développeur ne pouvait pas se connecter. Un refus d'écoute (EPERM) se présentait comme un port occupé.
- **Alternatives rejetées.** Un fichier d'état « clé affichée » : un état de plus, alors que la pose du mot de passe
  initial marque déjà le premier démarrage réussi. Ne pas garder `kanopai.env` quand le démarrage échoue : il peut
  contenir des valeurs éditées à la main.
- **Conséquence.** Les zips v0.23 publiés gardent le bug du tiret : le manuel de terrain dit quoi faire (changer le
  premier caractère de `NEO4J_PASSWORD` dans `kanopai.env`). Vérifié : un second hub démarré sur des ports occupés dit
  « port … is in use », puis affiche la clé operator au démarrage suivant.

## 28.4 Une seule règle d'exclusion pour les quatre lecteurs ; `map_property` désigne aussi une map par son id (attention)

- **Décision.** `web-ui`, `data-access` et `transaction-engine` excluent comme `codegraph` : un nom seul ou un chemin
  avec `/` vaut à toute profondeur, et seulement pour un dossier. La fonction est copiée dans chaque lecteur, avec un
  commentaire qui nomme l'original : aucun paquet commun aux producteurs n'existe, et importer `codegraph` tirerait son
  SQLite. Les dossiers sautés d'office par `data-access` restent les mêmes, `out` compris. `planned_actions.map_property`
  accepte aussi l'`id` d'une `<map>` ou d'une `<util:map>` ; le nom d'une `<property>` reste prioritaire, et la première
  map reste le défaut.
- **Pourquoi.** `src/test` n'excluait les tests des modules qu'à la soumission du graphe technique : environ 2 500
  fichiers de test entraient dans les autres graphes du client. Le registre des actions planifiées du client est très
  probablement une `util:map` Spring isolée, que le lecteur ne savait pas désigner.
- **Alternatives rejetées.** Documenter les trois sens d'`EXCLUDE_DIRS` : du bruit connu dans trois graphes. Lister
  chaque `src/test` des modules : plus de soixante-dix chemins, fragiles.
- **Conséquence.** Un nom seul comme `tools` ou `dist` exclut aussi un paquet Java de ce nom, à toute profondeur : le
  manuel de terrain fait vérifier, avant le chargement, qu'aucun dossier de `src/main` ne porte un nom exclu.

## 28.5 Les mots du client à l'écran, et l'atelier entièrement en français (attention)

- **Décision.** `brief`, `gate`, `EPIC` et `US` remplacent « note de cadrage », « porte », « épic » et « récit
  utilisateur » dans les libellés, les résumés des skills et les questions générées (« couloir » pour une lane, le
  libellé d'un lien par la fonction existante). Les lignes d'effet de l'atelier sont écrites en français simple
  (« L'élément sera confirmé à la clôture »), avec le terme du hub en infobulle ; le récapitulatif de clôture suit les
  mêmes mots. Le bouton dit « Non, à corriger ». Sur un graphe `initiative/*`, l'arbitrage dit « La proposition de
  l'agent et l'expert divergent : qui a raison ? », avec « La proposition tient » et « L'expert a raison », et « côté
  agent » ; ailleurs, le texte code contre expert ne change pas. Le badge dit « affirmé · non vérifié » quand
  `level_basis` vaut `realized_unverified`.
- **Pourquoi.** C'est ce que le métier voit en séance. Le deck du client dit brief, gate, EPIC et US ; les textes d'effet
  gardaient les termes du noyau en anglais sous les boutons ; sur un impact de brief, il n'y a pas de code en face, mais
  la proposition de l'agent ; « affirmé » ne distinguait pas un élément lu dans le code d'un lien que personne n'a
  vérifié.
- **Alternatives rejetées.** Attendre les remarques du métier au premier brief : le consultant aurait passé la séance à
  traduire. Changer les clés des choix d'arbitrage : un changement du format des séances, alors que seuls les textes
  doivent suivre le graphe.
- **Conséquence.** Le badge vient d'`ElementStatus`, qui lisait déjà `explanation.level_basis` : aucun changement du
  noyau. Les écrans restent à voir dans le navigateur sur le hub de démonstration.

## 28.6 Un premier skill HLD, et le Brief assessment couvre les attendus du deck par des consignes (attention)

- **Décision.** `skills/kanopai-hld/SKILL.md` (jeu run), marqué en tête comme une première version à ajuster sur place.
  Il part d'une initiative dont la gate de design est passée et porte une preuve de personne, et produit par EPIC :
  - la solution par couche, déduite des scénarios des points d'ancrage ;
  - les US avec `kind`, `change_kind` et `complexity` (ou `unknown`, avec la raison) ;
  - les dépendances et les risques, en trous ou en questions ouvertes ;
  - deux séances au plus, puis le support et la gate `build`.

  Ce que l'ontologie ne porte pas s'écrit en lignes fixes dans la description d'une US : la couche procédure en
  `kind: other` avec « Couche : procédure », `Réalise :`, `Dépend de :`, `Proposé : hors du code lu, non prouvé par le
  code`. Une vue manquante (`view:initiative_hld`) est proposée en Cypher dans le texte du skill, sans être ajoutée aux
  vues de départ. `kanopai-brief-assessment` gagne :
  - l'étonnement : des questions `open` préfixées `[Besoin incomplet]`, `[Besoin contradictoire]` ou
    `[Complétion par similarité]` ;
  - les critères d'acceptation macro, en liste dans le texte du besoin ;
  - une conclusion de faisabilité par donnée : faisable, non faisable sur un fait vérifiable, ou à vérifier ;
  - une section « Décisions et éléments écartés » ;
  - la transcription de la présentation du brief, lue comme un second nœud `brief`.

  Ses erreurs sur la clôture d'atelier sont corrigées, ainsi que celles de `kanopai-fast-design` sur les EPICs (préparés
  depuis `initiative/<projet>` avec la CLI) et celles de `kanopai-codegraph` sur `--adopt`.
- **Pourquoi.** Le process cible du client a une étape HLD que rien n'équipait, et le product owner préfère une première
  version écrite ici, corrigée sur le terrain. Les slides du deck sur le Brief assessment attendent l'étonnement, des
  critères macro, une faisabilité rédigée, une synthèse des décisions et l'oral du brief : le product owner a choisi de
  les couvrir par les consignes, et de ne toucher à l'ontologie que si le premier brief demande de les interroger.
- **Alternatives rejetées.** Écrire le skill après la première FDV réelle : le terrain partirait sans HLD. Ajouter les
  types « risque », « critère d'acceptation » ou « constat d'étonnement » à l'ontologie `initiative` : une version de plus
  avant d'avoir vu un vrai brief.
- **Conséquence.** Le skill HLD n'a été joué par aucun agent ; le nouveau front et sa couche BFF, hors du dépôt du
  client, sont proposés et jamais prouvés. Restent hors de ce chantier : l'export JIRA (recopie à la main au premier
  cas), un PowerPoint généré (le consultant met le support final au gabarit du client), un écran de gate (le consultant
  enregistre les gates au MVP ; plus tard, chaque décideur aura sa clé), la page « Initiative ».

## 28.7 Un dossier `node_modules` en lien symbolique n'entre plus dans le dépôt

- **Décision.** `.gitignore` dit `node_modules` au lieu de `node_modules/`.
- **Pourquoi.** Un agent, faute de dépendances dans son worktree, a créé des liens `node_modules` dans dix producteurs.
  La règle avec la barre finale ne vaut que pour un dossier : les liens ont été committés. À la fusion, ils ont remplacé
  les vraies dépendances du checkout principal par des liens qui pointaient sur eux-mêmes. Les liens ont été retirés du
  suivi et les dépendances réinstallées.
- **Conséquence.** Les prompts des agents de worktree disent de ne committer que des chemins explicites.

# Partie 29. Ce qui a été adapté sur place revient au produit (2026-12-02)

La première mission a rapporté un fichier des manques et un journal de terrain. Le journal et sa consigne avaient été
écrits pour cette mission seulement : le zip v0.24 ne les contient pas. Deux ontologies créées sur place sont décrites
dans ce journal, mais leurs fichiers sont restés sur le hub du client.

## 29.1 Le journal de terrain et le bilan de fin de mission entrent dans le kit du consultant

- **Décision.** Le product owner a choisi, par question, d'ajouter la consigne à la fois à l'envoi du collègue qui essaie
  la v0.24 et au produit. `skills/_kit/JOURNAL-TERRAIN.md` est le modèle du journal (en français, comme le fichier des
  manques) : une entrée par adaptation, puis un bilan de fin de mission, une ligne par chose ajoutée ou modifiée sur
  place, classée « propre au client » ou « à remonter ». Pour une ligne à remonter, le consultant rapporte la pièce
  elle-même, en noms neutres, dans un dossier `kanopai-retour/` : le fichier d'une ontologie, la requête d'une vue, une
  règle de lecture écrite comme un test. `kanopai-adapt` (nouvelle section 6) et les instructions du consultant le
  demandent.
- **Pourquoi.** Ce qui a marché sur un site et ne revient pas est repayé à la mission suivante. Une description ne
  suffit pas : sans le fichier, l'ontologie est à réécrire.
- **Alternatives rejetées.** Ne compléter que l'envoi du collègue : le consultant qui part dans le mois repartirait
  sans la consigne. Faire copier les deux modèles dans le projet par `kanopai skills install` : un changement du lanceur
  pour un geste que l'agent fait en une ligne.
- **Conséquence.** Les scripts écrits sur place restent chez le client, comme avant : seule leur règle revient, sous
  forme de test. Une ontologie revient après relecture, ses termes métier renommés dans la copie. La consigne n'a été
  jouée par aucun agent ; le premier retour dira si le classement « propre au client » ou « à remonter » est praticable.
  Le zip v0.24 déjà envoyé ne change pas : le collègue reçoit le modèle à côté de la note.

## 29.2 Deux guides d'essai, un pour le collègue et un pour son agent, remplacent la note v0.24

- **Décision.** Le product owner veut des retours de plusieurs collègues en parallèle. Il a tranché, par questions :
  les collègues reçoivent le zip et non le dépôt ; l'agent du collègue mène l'essai ; l'essai dure une journée.
  `docs/GUIDE-COLLEGUE.md` donne à la personne cinq gestes (dézipper et démarrer, lancer l'agent, lui donner sa clé,
  décrire trois chemins témoins, relire et envoyer). `docs/GUIDE-AGENT.md` est le déroulé que l'agent suit : sept
  étapes, une limite de temps et un résultat attendu par étape, des arrêts marqués, et une fiche de synthèse
  `RETOUR-ESSAI.md` au format fixe, la même pour tous les essais. Les deux sont en français et voyagent à côté du zip
  v0.25. `docs/NOTE-ESSAI-V024.md` est retirée.
- **Pourquoi.** La note mélangeait ce que fait la personne et ce que fait l'agent, et laissait chaque essai se dérouler
  à sa façon : des retours difficiles à comparer. Un déroulé commun et une échelle commune (le niveau de 0 à 4 atteint
  sur trois chemins témoins, avant et après adaptation) rendent les essais comparables.
- **Alternatives rejetées.** Donner le dépôt de développement : une demi-journée d'installation par personne, et des
  corrections du moteur à fusionner. Laisser le collègue installer et charger à la main : chaque essai diffère. Faire
  lancer le premier démarrage par l'agent : il affiche la clé `operator`, qui entrerait dans la conversation.
- **Conséquence.** Le premier démarrage et la remise de la clé de l'agent restent des gestes de la personne ; l'agent
  ne lit jamais `config/kanopai.env` et pose ses réglages dans son terminal. Trois réflexes de la première mission
  (témoins, réfutation d'un échantillon, corrections rejouables) sont dans le guide de l'agent, pas encore dans les
  skills. Chaque commande de mise en route a été rejouée sur un zip v0.25 neuf (Mac) avec l'application jouet du
  dépôt ; les lignes Windows du geste 3 et l'étape d'adaptation n'ont pas été jouées. Les guides n'entrent dans le zip
  qu'à une prochaine version.

# Partie 30. Le consultant seul avec son agent, v0.26 (2026-12-03)

Le chantier `docs/SOLO-BRIEF.md` vise un consultant seul avec son agent, le zip et la méthode, sur une application de
plusieurs dépôts. Huit lots ont été livrés sur leurs branches puis assemblés sur `feat/solo-consultant`. Le noyau
(remplacement des graphes, classement des liens entre graphes) n'est pas modifié.

## 30.1 L'approbation seul, sur l'accord du consultant (attention)

- **Décision.** Une ligne `solo_reviewer: operator` en tête de `config/principals.yaml` active le mode solo ; elle est
  présente dans le gabarit du zip. L'agent lance `kanopai review` ou `kanopai decide ... --go "<mots>"` ; la revue est
  enregistrée `review_mode: delegated_go`, `decided_by` le consultant, avec ses mots, et seulement là où la règle
  « pas d'auto-approbation » aurait refusé.
- **Pourquoi.** Seul sur son poste, chaque vue, ontologie ou relecture cassante arrêtait l'agent.
- **Alternatives rejetées.** Un mode désactivé par défaut (chaque essai commencerait par une panne) ; une approbation
  automatique des outils (plus de trace de l'accord).
- **Conséquence.** Supprimer la ligne rend la règle multi-personnes. `kanopai review` et `kanopai decide` n'ont pas encore
  été joués contre un hub réel : à faire pendant la répétition à l'aveugle.

## 30.2 La méthode, les fiches et le guide de l'agent voyagent dans le zip (attention)

- **Décision.** `docs/METHOD.md`, `docs/USE-CASE-CARDS.md` et `docs/GUIDE-AGENT.md` sont des chemins obligatoires du
  zip. Une application sur N dépôts se charge de deux façons : un dossier unique indexé une fois (par défaut), ou une
  partie par dépôt (`kanopai app add <part> --in <plateforme> --own-repo`).
- **Pourquoi.** Le consultant seul n'a que le zip ; la mission avait relié 16 dépôts dans un seul index.
- **Alternatives rejetées.** Changer le sens de `--in` (casse le cas monorepo de 28.1) ; une commande `app part`.
- **Conséquence.** Le guide de l'agent parle encore de l'essai v0.25 : il est à revoir avec `GUIDE-COLLEGUE.md`.

## 30.3 `functional@1.1.0` : une règle lue dans le code n'est plus en défaut (attention)

- **Décision.** Les règles ont `condition` et `effect`. La contrainte « chaque règle découle d'une exigence » devient
  « chaque règle est réalisée » (par du code ou un écran). Un outil écrit les deux deltas purs d'un parcours, borné à un
  processus, cherche avant de créer et ne supprime jamais.
- **Pourquoi.** Les règles viennent du code sur une mission sans spécification ; l'ancienne contrainte les signalait
  toutes.
- **Alternatives rejetées.** Garder la contrainte et ajouter des exigences fictives.
- **Conséquence.** Un graphe `functional@1.0.0` déjà chargé garde ses règles sans condition ni effet jusqu'à une
  migration relue ; aucun outil ne la fait en v0.26. La ligne `proposal:` de 1.1.0 reste à faire passer sur un hub.

## 30.4 Les ontologies des cas 2 et 5 restent des brouillons hors du catalogue

- **Décision.** `dependencies` et `contributions` 1.0.0 sont dans `docs/examples/ontology-drafts/`, validées par le
  chargeur du catalogue sans y entrer. Un contributeur n'est qu'un condensat hexadécimal.
- **Pourquoi.** Règle du catalogue (décision 5 du brief) : pas de preuve sur OFBiz, pas de catalogue.
- **Conséquence.** Les connecteurs restent à écrire sur place ; le fichier porte `status: published` (seule valeur que le
  chargeur accepte) avec une mention « DRAFT » en tête.

## 30.5 Trois vues de couverture, dont une remontée par plus court chemin borné (attention)

- **Décision.** `view:chain_coverage` donne sept maillons fixes de l'écran à la table ; `view:rules_coverage` trois
  constats (règles sans code, méthodes d'étape sans règle, éléments hors parcours) ; `view:code_reach_up` remonte les
  appels par un plus court chemin borné (6 appels, 2 000 appelants), puis vers les points d'entrée, les appelants
  distants et les étapes.
- **Pourquoi.** Le hub disait ce qui n'est pas lu, pas ce qui est lu et relié ; l'impact s'arrêtait à deux sauts.
- **Alternatives rejetées.** Un motif à longueur variable (explose sur un vrai graphe d'appels) ; rester à deux sauts.
- **Conséquence.** `kanopai-view` admet désormais cette seule exception, décrite. Une méthode appelée de partout peut
  approcher le délai de 10 s.

## 30.6 La chaîne : une petite ontologie `chain@1.0.0` au catalogue, prouvée sur le jouet seulement (attention)

- **Décision.** Le lien dérivé `reaches_data` (point d'entrée vers table) vit dans son propre graphe `chain/<app>`,
  écrit par `kanopai producer elevation chain run`, qui lit le hub et jamais le code. Le niveau d'un chemin est celui de
  son maillon le plus faible.
- **Pourquoi.** Écrit dans `web_ui` ou `data_access`, le lien serait effacé au passage suivant de leur lecteur.
- **Alternatives rejetées.** Une version mineure de `data_access` ou `web_ui` ; un outil de parcours dans le noyau.
- **Conséquence.** La règle du catalogue n'est remplie qu'en partie : connecteur, vues et livrable existent, la preuve
  sur OFBiz se fera à la répétition à l'aveugle. Le product owner doit accepter cet ordre, sinon `chain` sort du
  catalogue de la v0.26.

## 30.7 Le lien entre dépôts : `calls_remote` dans `web_ui@1.3.0`, activé par `REMOTE_GRAPHS` (attention)

- **Décision.** Une passe du lecteur web-ui, activée par `REMOTE_GRAPHS=web_ui/<appelé>[=<contexte>]`, lit les appels
  HTTP Java et TypeScript et les relie à l'unique point d'entrée correspondant ; aucun ou plusieurs : une lacune avec
  les candidats. Le lecteur ne choisit jamais. Preuve sur un second dépôt de test, `fixtures/toy-front`.
- **Pourquoi.** Une nouvelle ontologie aurait demandé une preuve OFBiz, et OFBiz n'a pas d'appel HTTP entre dépôts.
- **Alternatives rejetées.** Un producteur séparé (ses liens effacés au passage suivant du lecteur) ; une ontologie
  `integration`.
- **Conséquence.** Un graphe `web_ui` existant doit passer une fois en 1.3.0 (`ONTOLOGY=web_ui@1.3.0`, remplacement
  relu). Charger d'abord les parties appelées. Les routes Spring lues par CodeGraph ne sont pas candidates.

## 30.8 Assemblage : la chaîne tolère un `web_ui` antérieur à 1.3.0, et accepte la forme de `REMOTE_GRAPHS` du lecteur (attention)

- **Décision.** La commande de chaîne ne lit aucun `calls_remote` dans un graphe `web_ui` d'une version qui ne connaît
  pas ce lien, au lieu d'échouer ; elle accepte `web_ui/<part>=<contexte>` dans `REMOTE_GRAPHS`.
- **Pourquoi.** Le test d'intégration, jamais lancé par le lot, a montré que la chaîne échouait sur tout hub existant
  (`web_ui@1.2.0`). La même variable sert aux deux commandes depuis le même terminal.
- **Alternatives rejetées.** Exiger la migration de `web_ui` avant la chaîne : un remplacement relu de plus pour
  un lien que la chaîne sait ignorer.
- **Conséquence.** Sur un hub en `web_ui@1.2.0`, la chaîne marche sans le lien entre dépôts.

## 30.9 Les droits d'écriture de la chaîne : `elevation` et `agent` écrivent `chain/*` (attention)

- **Décision.** Le principal `elevation` reçoit `chain/*` et `application:*` (`chain/pilot` sur la pile de
  développement) ; le principal `agent` reçoit aussi `chain/*`. Le lanceur ne change pas : il passe à un producteur le
  `KANOPAI_API_KEY` du terminal s'il existe, sinon la clé du producteur.
- **Pourquoi.** Le terminal de l'agent porte sa propre clé (celle de `.mcp.json`) : depuis ce terminal, la chaîne
  part avec la clé `agent`, depuis celui du consultant avec la clé `elevation`. Les deux doivent pouvoir soumettre.
- **Alternatives rejetées.** Une variable du lanceur pour choisir le principal : une surface de plus pour un cas que
  les droits règlent.
- **Conséquence.** Un hub démarré avec un ancien `config/principals.yaml` refuse la chaîne : le skill dit d'ajouter la
  ligne. `kanopai-rules` ne fait plus lire la clé de l'agent (`kanopai keys --show` contredisait la méthode) : ses
  commandes, lancées depuis le terminal de l'agent, partent déjà avec la clé `agent`.

## 30.10 Les nouvelles vues d'amorçage atteignent un hub existant (attention)

- **Décision.** À chaque démarrage, le lanceur soumet les vues de `config/seed-views.ndjson` que le hub ne détient pas
  encore, par clé (une vue retirée compte comme détenue) ; chaque soumission s'ajoute au marqueur
  `seed-views.applied`.
- **Pourquoi.** Le marqueur appliquait les vues une fois par dossier de données : un hub démarré avant la v0.26 ne
  recevait jamais les cinq nouvelles vues.
- **Alternatives rejetées.** Une commande à lancer à la main ; réappliquer tout le fichier (écraserait une vue modifiée
  sur place).
- **Conséquence.** Une lecture `find_elements` de plus à chaque démarrage. Une vue révisée par une nouvelle version
  n'est toujours pas réappliquée : la soumission à la main reste décrite dans `kanopai-operate`.

## 30.11 Répétition sur le jouet : quatre corrections faites pendant le jeu de la v0.26 (attention)

- **Décision.** Le hub du zip a été joué de bout en bout sur l'application jouet (toyapp et toyfront) ; quatre défauts
  ont été corrigés sur la branche : (1) la chaîne tourne sur une partie qui n'a ni base ni accès aux données quand elle
  appelle les autres (`calls_remote`), au lieu de s'arrêter ; (2) le rédacteur de parcours écrit un périmètre complet
  (`excludes`, `depth`) que `process submit` exige, et ce contrôle accepte un delta qui ajoute un parcours à un graphe
  existant ; (3) `view:code_reach_up` remonte de la méthode d'une règle à la classe qui la porte (un contrôle du moteur
  est une classe entière), puis au code qui lance la transaction (`runs_transaction`, un seul saut) ; la classe des
  appelants n'est pas lue, sinon la classe générique du moteur ramenait toutes les étapes ; (4) `view:task_code_paths`,
  refusée par la vérification de plan sur un hub réel (recherche par préfixe sur `graph_id`), filtre le graphe d'accès
  sans `STARTS WITH`. L'exemple de parcours de `kanopai-rules` est livré dans `docs/examples/`.
- **Pourquoi.** Ces quatre points bloquaient ou faussaient une étape de la méthode sur le jouet : la chaîne de la partie
  appelante, le dépôt du parcours, l'analyse d'impact d'une règle portée par le moteur, le document de parcours.
- **Alternatives rejetées.** Suivre le moteur jusqu'aux points d'entrée dans la même vue (une deuxième remontée par plus
  court chemin) : plus lourd, la vue dit de relancer depuis le code qui lance la transaction. Faire suivre le moteur à la
  chaîne : un nouveau saut du producteur, laissé en manque.
- **Conséquence.** Les deux vues corrigées n'atteignent un hub existant que par une soumission de la vue
  (`kanopai-operate` section 7), comme toute vue révisée (30.10). Restent décrits dans `toy-report.md` : la chaîne ne
  suit pas le moteur (aucune écriture visible sur ORDERS), et un `delete` sur une entité tenue dans une variable n'est pas
  lu comme écriture.

## 30.12 Les clés ne s'affichent qu'à une personne devant son terminal (attention)

- **Décision.** `kanopai start` affiche la clé de l'opérateur comme avant quand la sortie standard est un terminal
  interactif. Quand elle ne l'est pas (un agent, un tube, un journal), la clé n'est pas affichée et la ligne donne le
  chemin du fichier qui la contient (`config/kanopai.env`). `kanopai keys --show` suit la même règle. `docs/METHOD.md`
  section 4 décrit une seule route pour un agent qui travaille seul : il démarre le hub, travaille comme `agent` et
  seulement comme `agent`, passe sa clé à une commande en la lisant dans le fichier sans l'afficher, ajoute la clé d'un
  nouveau principal à l'aveugle, et ne montre jamais une clé, le contenu du fichier ni un en-tête `Authorization`.
- **Pourquoi.** La répétition à l'aveugle sur OFBiz a montré que l'agent seul ne pouvait pas démarrer le hub sans voir
  une clé dans le résultat de sa commande, et que la méthode lui interdisait à la fois d'ouvrir le fichier des clés et
  de se passer de lui.
- **Alternatives rejetées.** Une option `--no-print-key` : l'agent doit penser à la passer, et l'oubli coûte une clé
  dans un journal. Ne plus jamais afficher la clé : le consultant devant son terminal perd l'information au premier
  démarrage.
- **Conséquence.** Un hub antérieur à la v0.26 affiche encore la clé au premier démarrage : la méthode le dit. Le
  test du terminal se fait sur `process.stdout.isTTY` ; un terminal Windows lancé par `kanopai.cmd` est un terminal.

## 30.13 Répétition à l'aveugle sur OFBiz : cinq corrections de produit dans le lanceur et les lecteurs (attention)

- **Décision.** (1) `kanopai skills install` écrit dans `.mcp.json` le port de `config/kanopai.env`, ou celui de
  `--port`, et dit quand il retombe sur le port par défaut ; une réinstallation déplace sa propre entrée vers le nouveau
  port. (2) La chaîne et le lecteur d'accès aux données ne s'arrêtent plus quand le hub n'a ni graphe `database` ni
  graphe `data_access` : le lecteur écrit ce que dit le code, chaque table nommée devenant un manque qui garde son nom ;
  la chaîne écrit son passage et ses ruptures `no_data` ; les deux disent quoi lancer d'abord. Un `DATABASE_GRAPH`
  nommé et absent reste une erreur (faute de frappe probable). (3) Un nouveau graphe `web_ui` s'écrit en
  `web_ui@1.3.0`, la dernière version que le lecteur sait écrire, au lieu de 1.1.0. Les règles de migration ne changent
  pas. (4) Un dossier sans aucun script SQL donne un seul manque `unsupported_format` pour le dossier, avec le compte par
  extension, au lieu d'un manque par fichier (381 sur OFBiz). (5) La description de `view:code_reach_up` dit qu'elle
  s'arrête sans avertir à un appel fait par nom (un moteur de services, un bus de messages).
- **Pourquoi.** Ces cinq points ont bloqué ou trompé l'agent de la répétition : un `.mcp.json` sur le mauvais port, une
  chaîne impossible sur un code sans DDL, un graphe d'écrans qu'il fallait migrer sous revue avant d'y ajouter les
  requêtes du contrôleur, 381 manques sans valeur, une analyse d'impact qui paraissait complète.
- **Alternatives rejetées.** Un graphe `database` vide créé d'office pour débloquer la chaîne : le hub tiendrait un
  schéma qui n'existe pas. Garder 1.1.0 et documenter la migration : l'agent seul paie une revue à chaque premier
  chargement.
- **Conséquence.** Le noyau ne change pas. Un hub déjà chargé garde la version de son graphe `web_ui` ; un graphe
  `data_access` écrit sans base contient des manques à la place des tables, remplacés au prochain passage du lecteur une
  fois la base chargée.

## 30.14 Limites connues de la v0.26, écrites dans la méthode plutôt que corrigées (attention)

- **Décision.** `docs/METHOD.md` gagne une section 17 « Known limits of v0.26 », lue par l'agent du consultant, avec
  pour chaque limite ce qu'on voit et comment passer : le code qu'aucun lecteur n'indexe (90 fichiers `.groovy` sur
  OFBiz, absents de `view:unread_material`), avec la commande qui compte les fichiers par extension ; les appels faits
  par nom ; la remontée d'un seul saut au-dessus d'une transaction du moteur ; un `delete` sur une entité tenue dans une
  variable ; la chaîne qui ne suit pas le moteur de transactions ; une vue d'amorçage corrigée qui n'atteint pas un hub
  existant (route manuelle : soumettre la vue, approuvée sur le go). La méthode fixe aussi une seule formulation du
  statut : un énoncé lu dans le code est déposé tout de suite avec son niveau de témoin, un énoncé fonctionnel reste une
  hypothèse jusqu'à un atelier ou le go enregistré du consultant. `kanopai-rules` donne le repli du consultant seul (un
  contexte d'agent neuf qui reçoit le code et les règles sans le raisonnement de la première passe ; sans lui, les
  règles restent au niveau inférieur et le parcours n'est pas clos). `kanopai-mission-plan` gagne le tableau de ce que
  lit chaque lecteur livré et l'étape « essai à blanc des lecteurs avant de promettre un graphe » ; `kanopai-adapt`
  donne les étapes d'un nouveau principal (entrée, clé, redémarrage).
- **Pourquoi.** Chacune de ces corrections demande soit un mécanisme nouveau (déclarer les fichiers non indexés dans le
  graphe technique, typer les variables, un saut de plus dans la chaîne, une deuxième remontée dans la vue), soit un
  changement du lanceur que la règle de la v0.26 exclut. Une limite écrite vaut mieux qu'une correction à moitié faite.
- **Alternatives rejetées.** Déclarer les extensions non lues comme manques dans le producteur CodeGraph : il faudrait
  parcourir la copie du code et choisir un type de nœud, hors de ce qu'on peut valider cette nuit.
- **Conséquence.** Ces points restent ouverts pour la version suivante ; le premier à reprendre est la déclaration des
  fichiers non indexés, puis la chaîne à travers le moteur.

## 30.15 Guides de l'essai v0.26 : le collègue branche l'agent avant de le lancer, et la forme Windows `.\kanopai.cmd`

- **Décision.** `docs/GUIDE-COLLEGUE.md` et `docs/GUIDE-AGENT.md` sont réécrits pour l'essai v0.26 : le collègue choisit
  un cas parmi les fiches 1, 3 et 4, sur une application qu'il a le droit d'avoir sur son poste, et son agent déroule la
  méthode. L'ordre des gestes change : `start`, `keys --show`, `skills install`, la variable `KANOPAI_API_KEY` dans le
  terminal de l'agent, puis `claude`. Sous Windows, les guides et le `README-FIRST` écrivent `.\kanopai.cmd`.
- **Pourquoi.** `skills install` écrit `.mcp.json` avec le vrai port quand il est lancé après `start` ; l'agent est
  branché dès sa première minute, sans l'arrêt du milieu de journée de la v0.25, et il ne voit jamais de clé. PowerShell
  ne lance pas une commande du dossier courant sans `.\` ; cette forme marche aussi dans l'invite de commandes.
- **Alternatives rejetées.** Laisser l'agent démarrer le hub et lire sa clé seul : la méthode le permet (section 4,
  « An agent working alone »), mais pour un premier essai le collègue garde la main sur les clés.
- **Conséquence.** Les durées données dans les guides (une journée pour un premier livrable, une deuxième s'il faut
  écrire un lecteur) sont des estimations : les répétitions ont compté des actions, pas des heures. Les retours des
  collègues les corrigeront.

## 30.16 Les vues d'amorçage fixent leur point de départ : le plan ne dépend plus des statistiques (attention)

- **Décision.** Les 21 vues de `compose/config/seed-views.ndjson` sont réécrites sans changer leur sens, leurs
  paramètres, leurs colonnes ni leurs bornes, selon deux règles. Chaque point de départ nomme son index :
  `USING INDEX SEEK` sur `Node(graph_id, natural_key)` pour l'application lue dans le graphe `anchors` et pour
  l'élément, la règle ou la donnée cherchés par leur clé, sur `Node(graph_id, status, retired)` ou
  `Node(graph_id, type, retired)` pour les manques et les ressources. Chaque élément atteint par expansion (un lien, ou
  un nœud filtré sur `graph_id`) est filtré par `NOT x.retired` au lieu de `x.retired = false` : les deux s'évaluent de
  la même façon, mais aucun index ne sait résoudre le premier, donc le planificateur ne peut plus partir d'un parcours
  d'index et faire une jointure. Un nouveau test d'intégration (`server/test/read/seed-view-plans.itest.ts`) passe le
  contrôle de plan de `run_view` sur chaque vue dans sept états : la base laissée par les fichiers précédents, vide,
  le graphe des vues seul, une petite application avec les échantillons d'index de la base vide puis rafraîchis, un
  graphe de 3 000 méthodes à côté, puis une remise à zéro qui garde les échantillons du gros chargement. Les caches de
  plans sont vidés à chaque état. La copie des vues dans `frontend/test/fixtures/ofbiz/views.json` suit le même texte.
- **Pourquoi.** Trois passages complets des tests d'intégration ont refusé cette nuit des vues qui passaient seules.
  La cause est dans le texte des vues, pas dans la base de test : le contrôle de plan refuse toute feuille qui n'est pas
  une recherche sur la partition, et le texte laissait le planificateur libre de choisir, selon les statistiques, un
  parcours d'index de relation (`DirectedRelationshipIndexScan` sur `CONCERNS(graph_id, retired)`, puis jointure) ou de
  nœud (`NodeIndexScan` sur `Node(graph_id, retired)` pour les appelants de `view:code_reach_up`) au lieu d'une
  expansion depuis le nœud déjà trouvé. Mesuré sur la base de test avec le texte de 792327f : `view:application_layers`
  est refusée dans tous les états (le filtre `x.graph_id STARTS WITH 'data_access/'` devient une recherche par
  intervalle sur l'index de relation) ; `view:task_code_paths`, `view:rule_perimeter`, `view:rule_map` et
  `view:component_map` le sont avec une petite application et les échantillons de la base vide ;
  `view:initiative_anchoring` avec les échantillons rafraîchis ; `view:initiative_impacts` après une remise à zéro qui
  garde les échantillons d'un gros chargement ; `view:code_reach_up` sur la base laissée par les autres fichiers. Ce
  que la base de test fait de particulier, c'est seulement de passer vite d'un état à l'autre (remises à zéro, petits
  jeux de données) ; un hub de terrain passe par les mêmes états au début d'une mission, et Neo4j ne rééchantillonne un
  index qu'après une part de changements. Avec le nouveau texte, les sept états passent pour les 21 vues.
- **Alternatives rejetées.** Assouplir le contrôle de plan pour accepter un parcours d'index sous une jointure : c'est
  le noyau, et un parcours d'index lit tout l'index sur un gros hub. Réécrire chaque expansion en compréhension de
  motif comme en a3d03b1 : plus de texte changé, plus de risque de changer le sens. Forcer le rééchantillonnage des
  index au démarrage du hub : ne règle pas les états intermédiaires d'un chargement.
- **Conséquence.** Une vue écrite à la main suit les mêmes deux règles (index nommé au départ, `NOT x.retired` sur ce
  qui est atteint par expansion) ; le test refuse une vue d'amorçage dont le plan dépend des statistiques à chaque
  passage. Un hub déjà démarré avec le zip de 792327f garde les anciens textes (limite de 30.14) : la vue de couches
  y est refusée, les autres peuvent l'être au début d'une mission ; la route est de soumettre la vue corrigée.

## 30.17 Le rédacteur de parcours rejoué sur un vrai hub : trois défauts derrière le premier, et les phrases fausses des guides (attention)

- **Décision.** Le rédacteur de parcours (`kanopai producer functional journey`) est corrigé de trois défauts, chacun
  avec son test unitaire, et rejoué de bout en bout sur un zip construit depuis la branche (v0.26-rc4, application
  jouet, ports 3106/7706/7506) : un premier parcours et ses deux soumissions, le même parcours en deuxième passe avec
  une règle de plus, un deuxième parcours sur un autre périmètre (l'annulation d'une commande), puis les deux parcours
  relancés une troisième fois. Le premier défaut, corrigé en 99e5b17, demandait des pages de 500 éléments quand le hub
  en sert 200 au plus. Le deuxième : `find_elements` refuse une lecture de liens sans type ni classe, et le rédacteur
  lisait tous les liens du graphe de processus d'un coup ; il les lit maintenant une classe de relation à la fois. Le
  troisième : un élément enregistre le principal authentifié (`agent`, ou la clé d'un producteur), pas le nom d'outil
  que l'exécution déclare (`kanopai-journey`), qui reste sur la soumission ; le rédacteur prenait donc ses propres
  éléments pour ceux d'un autre et ne réécrivait plus rien. Il lit maintenant l'outil déclaré sur la soumission qui a
  écrit l'élément. Enfin le processus et ses couloirs ne sont plus signalés « stale » par leur propre parcours. Les
  phrases fausses relevées par la répétition finale sont corrigées : qui démarre le hub (le consultant quand il est
  là, l'agent par la route « An agent working alone » sinon), l'ordre des dry runs (seul `database parse` passe avant
  le chargement, avec `SCHEMA_DIR` ; les autres après l'index et la soumission du code), les écritures du lanceur
  enregistrées au nom du consultant sans question, l'essai qui peut ne rencontrer aucune approbation, la compréhension
  de motif qui part d'une variable et jamais d'une expression, l'absence d'exécution d'une vue avant son approbation
  (relire les règles avant l'accord, lancer `run_view` une fois juste après), le sens de « restart the hub for code
  excerpts », deux limites de la section 17 de la méthode. Une phrase est ajoutée dans le guide de l'agent et dans la
  méthode : le code et les lecteurs se lancent avec `KANOPAI_API_KEY` vide, parce que la clé de l'agent n'écrit pas
  leurs graphes (constaté pendant le rejeu : `kanopai submit` répond `FORBIDDEN` avec la clé de l'agent).
- **Pourquoi les tests ne l'ont pas vu.** Les tests du rédacteur tournent contre un faux hub qui acceptait toute taille
  de page, toute lecture de liens, et renvoyait comme auteur d'un élément le nom d'outil déclaré. Les tests
  d'intégration ne lancent pas le rédacteur contre un vrai serveur, et les répétitions précédentes s'arrêtaient au
  premier échec, celui de la taille de page : tout ce que le rédacteur fait quand les graphes existent déjà n'avait
  jamais tourné. Le faux hub refuse maintenant les trois cas comme le vrai serveur.
- **Alternatives rejetées.** Assouplir `find_elements` dans le noyau pour lire tous les liens d'un graphe : le noyau
  n'est pas modifié dans ce chantier, et la règle protège les gros graphes. Comparer l'auteur au principal plutôt qu'à
  l'outil : l'agent lance aussi la deuxième passe `kanopai-resolve` sous le même principal, que le rédacteur ne doit
  pas réécrire. Corriger le lanceur pour qu'il ignore la clé de l'agent sur `submit` et les lecteurs : hors du
  périmètre autorisé cette nuit, laissé à décider.
- **Conséquence.** Une deuxième passe, un deuxième parcours et la recherche avant création marchent sur un vrai hub :
  à la fin du rejeu, le hub tenait 4 règles dans `functional/toyapp` et les deux processus avec leurs étapes dans
  `process/toyapp`, toutes les soumissions appliquées sans revue, aucun élément d'un autre auteur réécrit. Le zip
  envoyé aux collègues (17b75c8) a encore le défaut : il faut le remplacer. Le lanceur qui prend la clé de l'agent
  pour `kanopai submit` reste une limite à corriger dans le produit ; la phrase des guides en est le contournement.

## 30.18 Les lecteurs livrés écrivent avec leur propre clé, quelle que soit la clé du terminal (attention)

- **Décision.** Le lanceur applique une règle par commande. `kanopai submit` et `kanopai producer` pour un lecteur livré
  (`codegraph`, `database`, `data-access`, `descriptors`, `web-ui`, `transaction-engine`) passent toujours la clé du
  lecteur lue dans `config/kanopai.env`, même quand le terminal porte `KANOPAI_API_KEY` ; une ligne dit alors que la clé
  du terminal est mise de côté, sans jamais afficher de clé. La variable `KANOPAI_PRODUCER_KEY`, nommée dans l'aide du
  lanceur, donne une autre clé à un lecteur pour qui en veut vraiment une. `kanopai producer functional`, `elevation`,
  `process` et `workshop` gardent la clé de l'appelant : le `KANOPAI_API_KEY` du terminal s'il est posé, sinon leur
  propre clé. `app add`, les vues d'amorçage, `review` et `decide` ne lisaient déjà pas la clé du terminal et ne changent
  pas. Sans `KANOPAI_API_KEY` dans le terminal, rien ne change.
- **Pourquoi.** Le guide du collègue fait poser la clé de l'agent dans le terminal où il lance Claude Code ; chaque
  commande de l'agent en hérite. Avec l'ancien lanceur, `kanopai submit` et chaque lecteur répondaient `FORBIDDEN` dès
  le premier chargement, parce que la clé de l'agent n'écrit pas leurs graphes. Le contournement de 30.17 (vider la
  variable pour la seule commande) était fragile et n'avait pas de forme Windows.
- **Alternatives rejetées.** Donner à `agent` le droit d'écrire les graphes des lecteurs : le graphe de code serait
  signé par l'agent et la séparation des principaux perdue. Garder le contournement dans les guides : chaque collègue
  le rencontrait au premier geste. Une option sur chaque commande pour choisir la clé : plus de surface que la règle.
- **Conséquence.** Rejoué pour de vrai sur un zip v0.26-rc5 construit depuis la branche (application jouet, ports
  3107/7707/7507), dans un seul shell où `KANOPAI_API_KEY` portait la clé de l'agent du début à la fin : `app add`,
  `index`, `submit`, les deux schémas de `database`, `web-ui`, `data-access`, `transaction-engine`, le rédacteur de
  parcours et ses deux soumissions, la chaîne, tout appliqué. Le hub montre `technical/toyapp` écrit par `codegraph`,
  `database/*` par `ddl`, `data_access` par `scan`, `web_ui` par `web-ui`, `transaction_engine` par
  `transaction-engine`, et `functional`, `process`, `chain` par `agent`. `KANOPAI_PRODUCER_KEY` posé sur la clé de
  l'agent fait bien répondre `FORBIDDEN` au lecteur des transactions. `descriptors` n'a pas tourné (le jouet n'a pas de
  descripteurs) ; il suit la même règle que `data-access`, testée en unitaire. Les phrases du contournement sont
  retirées de `docs/GUIDE-AGENT.md` et `docs/METHOD.md` ; `README-FIRST`, `kanopai-operate` et `kanopai-rules` disent la
  règle. Le zip déjà envoyé aux collègues n'a pas ce correctif.

# Partie 31. Fraîcheur du noyau : le code qui change sous un lien, les corrections gardées, la cause d'un retrait (2026-12-03)

Cette partie vient du retour de mission (manques M-047, M-048 et M-049) et du brief `docs/KERNEL-FRESHNESS-BRIEF.md`. Le
travail est fait sur deux branches : `kernel/freshness` (noyau et lecteur de code) et `kernel/freshness-method` (méthode,
skills, droits de l'agent). Les trois points sont les plus petits changements qui répondent à la question du consultant
seul : après la relecture d'une nouvelle version du code, qu'est-ce qui a changé sous mes règles, qu'est devenu ce que
j'ai corrigé, et pourquoi tel élément a-t-il été retiré. Les décisions 31.1 à 31.4 sont celles du brief ; 31.5 à 31.17
sont celles que les agents d'implémentation ont prises en écrivant le code.

## 31.1 Le hub dit quelles règles reposent sur du code dont le corps a changé (attention)

- **Décision.** L'ontologie `technical@1.1.0` déclare une empreinte du corps de chaque symbole (`body_hash`) par la clé
  de grammaire `fingerprint` ; le lecteur CodeGraph la calcule (les lignes du symbole, sans indentation, sans retour
  chariot, sans lignes vides, sha256 tronqué à 24 caractères). À chaque relecture, le noyau compare l'empreinte stockée
  et la nouvelle : si les deux existent et diffèrent, les liens des autres graphes qui touchent ce symbole passent à
  l'état `derived` avec la cause `code_changed`, donc au statut `to_confirm`. Ces liens sont comptés dans un champ du
  diff, `to_review_elsewhere`, et ne sont ni une cassure (`breaks_elsewhere`) ni une raison de revue. La vue de départ
  `view:to_review` liste, pour un graphe fonctionnel ou de processus, les règles et étapes concernées avec la clé et la
  citation du code et la version du graphe technique où le changement a été lu. Un cas d'explication
  `code_changed_link` dit en français et en anglais ce que cela veut dire.
- **Pourquoi.** Aujourd'hui un corps de méthode modifié laisse ses règles « intactes » : le consultant devait comparer
  le code dans git à la main. Le noyau ne lit jamais de source (le producteur observe, le noyau ne découvre rien) : c'est
  donc au lecteur de fournir l'empreinte et au noyau de la comparer.
- **Alternatives rejetées.** Mettre l'empreinte dans la « forme » du symbole : à la première lecture en 1.1.0, tous les
  liens de tous les hubs deviendraient dérivés d'un coup, et « dérivé » voudrait dire deux choses. Un nouveau statut
  `to_review` : il touche les statuts, leurs priorités, les manques, le frontend et les deux langues, alors que
  `to_confirm` veut déjà dire « à regarder de nouveau » et s'affiche partout. Calculer l'empreinte dans le noyau :
  contraire à la vision. Marquer les éléments qui citent le code par une preuve sans lien : il faudrait réévaluer les
  preuves sur les nœuds modifiés ; la règle fonctionnelle lue dans le code a déjà un lien `code_implements`, qui couvre
  le besoin. Ne marquer que les méthodes : un lien vers une classe ou un fichier affirme aussi que ce code réalise
  l'élément.
- **Conséquence.** Aucune migration. Un graphe technique en 1.0.0 passe en 1.1.0 à la prochaine exécution du lecteur :
  une soumission relue une fois (`ontology_version_change`), chaque symbole réécrit sans événement, aucun lien marqué
  (pas d'empreinte avant). Le premier changement de corps est donc marqué à la deuxième relecture. Limites écrites dans
  la méthode : un commentaire modifié marque (les commentaires sont dans le corps), le décalage de surcharge `~n`
  subsiste, le comportement nouveau dans du code nouveau n'est pas marqué (c'est le travail de la couverture), un
  élément qui cite le code par une preuve seule n'est pas marqué. Un lien que son propriétaire re-soumet sans relire le
  code efface le marquage : les skills disent de ne le re-soumettre qu'après relecture. Les soumissions en attente de
  revue au moment de la mise à jour peuvent revenir une fois à la revue, parce que le diff a gagné un champ.

## 31.2 Le remplacement d'un lecteur garde ce que les autres principaux ont posé (attention)

- **Décision.** Nouveau champ d'en-tête `keep_contributions: true`, accepté seulement avec `replace_scope`, conservé sur
  la soumission. Avec lui, le remplacement d'un graphe ne retire jamais un élément actif dont le principal d'origine
  n'est pas celui qui soumet : il le garde et le compte dans le champ de diff `kept_contributions`. Les liens du graphe
  dont une extrémité est retirée suivent cette extrémité (une contribution sur du code supprimé disparaît avec lui). Les
  cinq lecteurs (CodeGraph, web-ui, transaction-engine, data-access, database) posent le champ. Les corrections d'un
  élément du lecteur lui-même restent des preuves, pas des modifications : un élément faux se conteste par une preuve
  contraire, qui survit déjà à une nouvelle exécution ; le retirer ou le re-soumettre n'est pas protégé, le lecteur le
  fait revivre ou l'écrase.
- **Pourquoi.** À chaque relecture, le remplacement retirait tout ce qui était dans le graphe, quel qu'en soit l'auteur ;
  la mission a perdu ses 29 corrections et passé environ 40 minutes à les rejouer à chaque fois. Un champ d'en-tête
  facultatif ne change rien pour les autres usages du remplacement.
- **Alternatives rejetées.** Changer le comportement de tout remplacement : des flux s'appuient dessus (une migration par
  le steward, des graphes chargés sous une autre clé, les imports). Reconnaître une contribution par le nom d'outil de
  l'en-tête : l'origine enregistre le principal authentifié, pas ce nom, et les éléments anciens n'ont pas de nouvelle
  propriété. Un registre de corrections que le noyau rejouerait : second chemin d'écriture et règles de conflit avec
  l'état du lecteur, trop gros pour ce chantier. Reconnaître par `updated_by` : une preuve ajoutée à un élément du
  lecteur le ferait passer pour une contribution et le garderait alors que le code a disparu.
- **Conséquence.** Les relectures sont moins souvent relues par une personne : la raison `removes_other_contributors`
  disparaît pour les contributions, et le relecteur voit `kept_contributions` à la place. Un élément posté plus tôt sous
  un autre principal que celui du lecteur (un ancien nom de principal, un chargement à la main avec la clé de
  l'opérateur) est maintenant gardé au lieu d'être retiré ; le diff montre le nombre à chaque exécution. Une
  contribution que le lecteur lit ensuite lui-même garde son origine d'agent et reste si le code abandonne le fait : la
  méthode dit de la retirer. Deux lecteurs qui partagent un principal (data-access et descriptors sont tous deux
  `scan`) ne se distinguent pas entre eux. Plus de rejouage des corrections après une relecture : la section 11 de la
  méthode et la carte de coût ne le comptent plus.

## 31.3 La cause d'un retrait est écrite sur l'élément retiré

- **Décision.** Une nouvelle propriété `retired_cause`, de valeur `replace_scope`, `removed` ou `endpoint_removed` (les
  trois raisons déjà écrites dans l'événement de retrait), sur les nœuds et les liens. Elle est écrite à l'application
  du retrait depuis la ligne du plan, effacée à la résurrection, et visible dans la vue d'un élément retiré
  (`get_element`, `find_elements` avec `include_retired`) et dans `describe_contract`.
- **Pourquoi.** Pour savoir pourquoi un lien avait disparu, il fallait lire l'historique ; la question du consultant
  devant un lien retiré est : le lecteur ne le lit plus, une personne l'a décidé, ou il a suivi son extrémité ?
- **Alternatives rejetées.** Un champ « retiré par qui » (la soumission le dit déjà). Un quatrième état « retiré » pour
  les liens d'autres graphes : ils sont orphelins, ce qui est l'état honnête tant que leur propriétaire n'a pas décidé.
- **Conséquence.** Les pierres tombales faites avant la mise à jour n'ont pas de cause ; `get_history` donne encore la
  raison de l'événement. Une application qui reprend un plan écrit avant la mise à jour n'écrit pas de cause. Pas de
  migration.

## 31.4 L'agent peut écrire dans les graphes des lecteurs, sans jamais relire (attention)

- **Décision.** L'entrée `agent` des principaux du zip de terrain et du compose de développement gagne les droits
  d'écriture `technical/*`, `web_ui/*`, `transaction_engine/*`, `data_access/*` et `database/*`, en plus des siens. Elle
  reste de type `tool` : un outil ne relit jamais. Un test du paquet le vérifie (écriture permise sur les cinq familles,
  relecture refusée).
- **Pourquoi.** Sans ce droit, les contributions de 31.2 seraient refusées : l'agent ne pouvait écrire que dans ses
  propres graphes, et les clés des lecteurs sont celles des lecteurs.
- **Alternatives rejetées.** Donner à l'agent la clé d'un lecteur : l'origine des éléments dirait « lecteur » et la
  distinction qui fait fonctionner 31.2 disparaîtrait. Un principal séparé pour les contributions : un principal de plus
  à créer sur chaque hub pour un seul droit.
- **Conséquence.** Un agent peut maintenant soumettre un remplacement sur le graphe d'un lecteur ; il retire alors les
  éléments du lecteur et la soumission passe en revue (`removes_other_contributors`), comme pour tout principal. Les
  contributions se font en delta pur, sans `replace_scope`. Un hub déjà installé garde l'ancienne liste : le consultant
  ajoute les cinq globs à l'entrée `agent` de `config/principals.yaml` et redémarre ; sans cela, une contribution est
  refusée. Les skills et la méthode le disent.

## 31.5 Une cause `code_changed` ne remplace jamais une extrémité déjà dérivée ou orpheline

- **Décision.** Dans la classification des liens des autres graphes, une extrémité touchée seulement par un changement de
  corps est ignorée si son état stocké n'est pas intact : sa cause plus forte (changement de forme, repli) et sa date
  restent.
- **Pourquoi.** Sinon un lien dérivé par un changement de forme non relu deviendrait « à revoir » à la relecture suivante
  et sortirait des cassures. Cela applique aussi la règle du brief : un lien déjà dérivé par `code_changed` garde sa
  première date.
- **Alternatives rejetées.** Écraser la cause à chaque lecture (on perd l'information). Garder une liste de causes
  (mécanisme en plus).
- **Conséquence.** Un deuxième changement de corps sur un lien déjà signalé ne compte pas dans `to_review_elsewhere` de
  cette relecture ; la date reste celle de la première lecture non relue.

## 31.6 La date du marquage est effacée quand un lien redevient intact par la passe 3

- **Décision.** Quand la classification ramène un lien à intact (extrémité ressuscitée sans changement de forme),
  `link_state_since` et `link_state_since_version` sont mis à null ; à tout autre changement d'état ils prennent la
  soumission et la version du graphe remplacé après elle.
- **Pourquoi.** Le brief ne définit la date que pour un lien non intact ; une date sur un lien intact tromperait
  `view:to_review` et `state_since`.
- **Alternatives rejetées.** Écrire une date aussi au retour à intact.
- **Conséquence.** `state_since` n'apparaît que sur un lien non intact.

## 31.7 `state_causes` ne montre que les extrémités non intactes

- **Décision.** `state_causes` d'un lien porte la cause des seules extrémités dont l'état n'est pas intact ; il est
  absent sur un lien intact.
- **Pourquoi.** Tous les liens stockent `created` ou `reaffirmed` : les montrer partout alourdirait chaque vue de lien et
  casserait les comparaisons exactes des clients, sans répondre à la question « pourquoi pas intact ».
- **Alternatives rejetées.** Recopier les deux causes stockées sur chaque lien.
- **Conséquence.** Le test d'acceptation lit `state_causes.source = code_changed` comme prévu ; un lien intact n'a pas
  de `state_causes`.

## 31.8 Les impacts `code_changed` restent hors de l'échantillon des cassures

- **Décision.** Les lignes d'impact de cause `code_changed` vont dans `report/impacts.ndjson` mais pas dans
  l'échantillon de `breaks_elsewhere`.
- **Pourquoi.** L'échantillon appartient aux cassures ; y mettre des liens qui ne sont pas cassés brouillerait la
  lecture du relecteur.
- **Alternatives rejetées.** Un échantillon séparé dans `to_review_elsewhere` (un champ en plus, non demandé).
- **Conséquence.** Le diff montre les liens à revoir par graphe ; le détail est dans la section `impacts`.

## 31.9 Les symboles sont lus triés par fichier

- **Décision.** La requête des symboles du lecteur CodeGraph trie par fichier puis par clé, au lieu de la clé seule.
- **Pourquoi.** Le brief demande un seul fichier en mémoire à la fois ; trié par clé (le type d'abord), chaque fichier
  serait relu de nombreuses fois pour calculer les empreintes.
- **Alternatives rejetées.** Un cache de fichiers (mémoire non bornée).
- **Conséquence.** L'ordre des nœuds symboles dans le delta change ; aucun test n'en dépendait et le serveur ne dépend
  pas de l'ordre des éléments.

## 31.10 Deux fichiers hors du lot touchés par la nouvelle vue de départ (attention)

- **Décision.** Ajout d'une fiche française pour `view:to_review` dans `frontend/src/components/views/copy.ts` (titre,
  question, groupe « Suivre une règle ou une tâche », lit le fonctionnel et le processus) et de la clé dans
  `scripts/package/test/launcher.test.ts`.
- **Pourquoi.** Deux tests exigent que chaque vue de départ ait sa fiche française et soit appliquée au démarrage ; sans
  ces lignes, les tests unitaires sont rouges.
- **Alternatives rejetées.** Ne pas livrer la vue, ou laisser deux tests rouges.
- **Conséquence.** Le frontend range la vue sous « Suivre une règle ou une tâche » ; c'est ce que le consultant verra
  dans l'application. Aucun autre changement du frontend.

## 31.11 `describe_contract` liste les causes et les cas dès l'étape 2

- **Décision.** `describe_contract` gagne `link_state_causes` et `explanation_cases`, tirés du vocabulaire ; la
  définition de l'état `derived` mentionne `code_changed`. La liste `retired_causes` s'y ajoute avec 31.3.
- **Pourquoi.** Le critère de fin du lot demande que `describe_contract` liste la nouvelle cause et le nouveau cas ; ce
  n'était pas le cas avant.
- **Alternatives rejetées.** Tout faire à la dernière étape.
- **Conséquence.** Un agent qui lit le contrat voit les causes d'état et les causes de retrait sans lire le code.

## 31.12 `view:to_review` étend ses liens dans une compréhension de motif (attention)

- **Décision.** La vue part de `Node(graph_id, retired)` avec `USING INDEX SEEK`, puis déplie une compréhension de motif
  `[(e)-[l]-(c) WHERE NOT l.retired AND NOT c.retired AND ... | [l, c]]`. Mêmes colonnes et même sens ; le plan
  enregistré est mis à jour.
- **Pourquoi.** Avec un `MATCH (e)-[l]-(c)`, même filtré par `NOT l.retired` et précédé d'un `WITH e`, le planificateur
  partait de `c` par un parcours d'étiquette ou de tous les nœuds suivi d'une jointure, que le contrôle de plan refuse
  (30.16). Une compréhension de motif est toujours planifiée depuis le nœud déjà trouvé : aucune jointure n'est
  possible. Le contrôle passe dans les sept états de `seed-view-plans`.
- **Alternatives rejetées.** `WITH e` puis `MATCH` sans étiquette (parcours de tous les nœuds) ; deux `MATCH` orientés
  (même liberté laissée au planificateur).
- **Conséquence.** Cette vue est écrite autrement que les vingt et une autres, qui suivent les deux règles de 30.16 sans
  compréhension de motif ; un hub déjà démarré ne la reçoit qu'en soumettant la vue du nouveau zip (limite de 30.14).

## 31.13 `kept_contributions` ne compte que les contributions encore actives après la soumission

- **Décision.** Une contribution ignorée par le remplacement, puis retirée parce que son extrémité est partie, est
  décomptée de `kept_contributions`.
- **Pourquoi.** Le nombre doit dire ce que le relecteur retrouve dans le graphe ; compter une contribution partie avec
  le code serait trompeur.
- **Alternatives rejetées.** Compter tout ce que le remplacement a ignoré.
- **Conséquence.** Dans le scénario du brief, la valeur est 2 comme prévu ; une contribution sur du code supprimé n'y
  figure pas.

## 31.14 Une contribution qui suit son extrémité retirée compte dans `removes_other_contributors` (attention)

- **Décision.** Un lien de l'agent retiré par cascade (`endpoint_removed`) lors d'une relecture avec
  `keep_contributions` est compté dans `removes_other_contributors`, comme aujourd'hui pour toute cascade, et rend la
  relecture revue.
- **Pourquoi.** La relecture retire bien l'élément d'un autre principal : une correction perdue avec le code doit passer
  devant le relecteur. Le comportement existant reste inchangé.
- **Alternatives rejetées.** Exclure les cascades du compteur : le relecteur ne verrait pas la perte.
- **Conséquence.** Le relecteur voit encore cette raison de revue quand le code sous une contribution disparaît. Le test
  d'acceptation du brief attend 0, ce qui reste juste parce que ses contributions ne touchent pas la méthode supprimée.

## 31.15 Les contributions conservées ne sont pas comptées dans la complétude d'un remplacement complet

- **Décision.** L'évaluation de la complétude reste en mode remplacement complet sous `keep_contributions` : elle évalue
  les éléments soumis, sans les contributions conservées.
- **Pourquoi.** Passer en mode sonde changerait le calcul pour chaque relecture de lecteur ; la complétude n'est pas une
  raison de revue, et `get_completeness` donne le compte réel.
- **Alternatives rejetées.** Évaluer la complétude contre le graphe après application : plus de requêtes, risque sur
  toutes les relectures.
- **Conséquence.** La complétude affichée dans le diff d'une relecture peut sous-estimer ce qu'une contribution
  satisfait.

## 31.16 `keep_contributions` est validé avec le reste de l'en-tête

- **Décision.** Deux codes dans la validation de l'en-tête : `invalid_keep_contributions` (pas un booléen) et
  `keep_contributions_without_replace` (pas de `replace_scope`). `open_submission` les renvoie en `INVALID_ARGUMENT` et
  `validate_delta` les montre aussi.
- **Pourquoi.** C'est l'endroit où `replace_scope` est déjà validé ; aucun nouveau chemin de validation n'est ajouté.
- **Alternatives rejetées.** Un contrôle à part dans le service (invisible pour `validate_delta`).
- **Conséquence.** Un producteur voit l'erreur dès `validate_delta`.

## 31.17 Les causes de retrait passent par un paramètre optionnel des fonctions de stockage

- **Décision.** Les fonctions de retrait de nœuds et de liens reçoivent un tableau facultatif de causes, aligné sur les
  identifiants et écrit par ligne ; une ligne de plan sans cause (plan écrit avant la mise à jour) n'écrit rien.
- **Pourquoi.** Les appels existants des tests d'intégration restent valides ; la reprise d'un ancien plan reste
  possible, comme le demande le brief.
- **Alternatives rejetées.** Changer la signature en lignes `{id, cause}` : tous les appels à modifier.
- **Conséquence.** `retired_cause` est absent sur les anciennes pierres tombales et après une résurrection (la carte des
  propriétés est réécrite).

## 31.18 La version « since » compte toutes les soumissions appliquées au graphe technique (attention)

- **Décision.** Le test d'acceptation attend state_since.graph_version = 4, et non 2 comme dans le brief : version 1
  pour la première lecture, 2 et 3 pour les deux soumissions de corrections de l'agent dans technical/toyapp, 4 pour
  la relecture.
- **Pourquoi.** Le noyau écrit la version du graphe remplacé après la soumission (versionBefore + 1), comme le brief
  le définit au point 1. Le chiffre 2 du scénario ne comptait que les passages du lecteur et oubliait les corrections
  de l'agent, qui changent aussi la version.
- **Alternatives rejetées.** Compter seulement les lectures du lecteur (il faudrait un compteur de plus dans le noyau)
  ; envoyer les corrections ailleurs que dans le graphe technique (contraire au scénario).
- **Conséquence.** since_version se lit comme une version du graphe technique, la même que celle de get_graph et de
  l'historique. Le skill document doit parler de « version N du graphe technique », pas de « N-ième relecture ».

## 31.19 Le lien contains d'une méthode supprimée est retiré avec la cause replace_scope (attention)

- **Décision.** Le test vérifie retired_cause = replace_scope sur le lien contains de la méthode verify supprimée, et
  non endpoint_removed comme l'écrit le brief.
- **Pourquoi.** Ce lien appartient au lecteur et n'est pas soumis à nouveau : le remplacement le retire lui-même,
  avant qu'on examine son extrémité. endpoint_removed vaut pour un lien du graphe qui aurait survécu au remplacement,
  par exemple une contribution gardée par keep_contributions dont l'extrémité disparaît. C'est ce que montre le test
  en mémoire server/test/submission/freshness.test.ts.
- **Alternatives rejetées.** Donner la priorité à endpoint_removed quand l'extrémité est aussi retirée (une règle de
  plus dans la passe 3, pour une nuance que le relecteur n'utilise pas).
- **Conséquence.** Pour un élément du lecteur, replace_scope veut dire « le lecteur ne le lit plus ». Le texte de la
  méthode reste juste.

## 31.20 Le test d'acceptation joue chaque scénario dans sa propre application

- **Décision.** Le scénario principal, le contrôle 1 (sans keep_contributions) et le contrôle 2 (graphe lu en 1.0.0)
  utilisent trois applications du même hub de test : toyapp, toykeepless et toyold. Chacune a sa copie de la fixture,
  et le serveur n'est démarré qu'une fois.
- **Pourquoi.** Chaque contrôle doit partir d'un graphe vide. Remettre la base à zéro et redémarrer le serveur entre
  les tests doublerait la durée et mettrait en jeu la base partagée.
- **Alternatives rejetées.** Remettre la base à zéro entre les tests (plus lent, plus risqué sur la base de test
  partagée).
- **Conséquence.** Le fichier tourne en une trentaine de secondes. Les clés des règles et du code sont les mêmes dans
  les trois applications, seuls les graphes changent.

## 31.21 Le test écrit son graphe technique à la main

- **Décision.** Le graphe technique du test est construit à la main depuis le texte de la copie : trois fichiers,
  leurs classes, les méthodes verify et les liens contains. Les lignes sont retrouvées dans le texte, body_hash vient
  de symbolFingerprint. CodeGraph n'est pas lancé.
- **Pourquoi.** Le brief le demande ainsi (« same builder », lignes trouvées par le test). Le test ne dépend alors
  d'aucun binaire CodeGraph sur la machine. Le calcul de l'empreinte dans le producteur est déjà couvert par
  fingerprint.test.ts.
- **Alternatives rejetées.** Indexer la copie avec CodeGraph 1.6.2 (dépend du binaire ; le test serait sauté sur une
  machine qui ne l'a pas).
- **Conséquence.** L'empreinte du lecteur réel et celle du test passent par la même fonction ; la lecture SQLite de
  CodeGraph reste testée à part.

## 31.22 Le lot de fraîcheur entre dans le paquet des collègues (décision de Ronan, attention)

- **Décision.** Le paquet donné aux collègues contient le lot de fraîcheur du noyau. Ronan l'a décidé le 3 décembre au
  matin, à la condition qu'une répétition sur le zip passe ; elle est passée.
- **Pourquoi.** Le lot était fait et ses tests verts. Il retire une limite connue (ce que l'agent posait dans le graphe
  d'un lecteur était effacé à la relecture) et signale le code qui a changé sous une règle. La répétition sur le
  composant order d'Apache OFBiz n'a trouvé aucun défaut bloquant : empreinte calculée sur 2 865 symboles, chargement
  en 6 secondes, contribution gardée après deux relectures, règle « à revoir » après un changement de code puis
  réaffirmée, 22 vues livrées sans refus.
- **Alternatives rejetées.** Envoyer le paquet sans le lot et le sortir dans la version suivante (la recommandation
  de départ : six répétitions pour le paquet sans le lot, une seule avec) ; l'inclure sans le rejouer.
- **Conséquence.** La décision de la veille (le lot reste hors du zip v0.26) est remplacée ; le paquet vient de la
  branche `feat/solo-kernel`. Le lot n'a eu qu'une répétition. Elle a montré une limite : quand une méthode citée par
  une règle disparaît du code, la règle n'apparaît pas dans `view:to_review` et le second passage du rédacteur de
  parcours échoue au lieu de déclarer un trou. Elle est écrite dans `docs/METHOD.md` section 17 et dans le skill des
  règles ; le rédacteur est à corriger dans la version suivante.

## 31.23 Le rédacteur de parcours déclare un trou quand la méthode d'une règle a disparu du code

- **Décision.** Quand la méthode citée par une règle est encore dans le graphe technique mais retirée (une relecture
  ne l'a plus trouvée dans le code), le rédacteur de parcours traite la règle comme pour une méthode absente : il la
  rattache à un trou déclaré `unresolved:method:<Classe.méthode>`, garde sa clé, et l'écrit dans son rapport
  (« removed from the code »). Le même rapport liste « to review » les règles dont le hub signale le lien parce que le
  code a changé. Décidé par Ronan le 3 décembre, après la répétition du lot de fraîcheur.
- **Pourquoi.** Le hub renvoie une méthode retirée quand on la cherche par sa clé, et refuse un lien vers elle. Le
  rédacteur la croyait présente : le second passage écrivait un lien que la validation refusait (code 2, « link
  endpoints not found »), alors que le skill promet un trou déclaré.
- **Alternatives rejetées.** Garder la seule parade documentée de la v0.26 (corriger le fichier à la main avant le
  second passage). Faire entrer ces règles dans `view:to_review` : cela change une vue livrée et n'a pas été décidé.
- **Conséquence.** Deux fichiers du lecteur fonctionnel changent, le noyau non. Rejoué sur le hub de la répétition
  (composant order d'Apache OFBiz) : avant, la soumission sort en code 2 ; après, les deux soumissions sont appliquées
  sans revue, et un troisième passage donne le même résultat. La ligne « to review » n'est couverte que par un test
  unitaire. Le correctif est sur la branche `fix/journey-writer-retired-method` ; il n'est pas dans le zip v0.26.

# Partie 32. Le hub agentique : les skills, les instructions et les hooks répondent, le front devient un outil d'administration (2026-12-04)

Cadrage par questions le 4 décembre 2026, après la préparation d'une démonstration sur la v0.26. Constat de Ronan : le
front est trop chargé et difficile à comprendre, alors que le hub lui-même fonctionne bien. Le brief du chantier est
`docs/AGENTIC-BRIEF.md`.

## 32.1 Le consultant parle à son agent, le front n'est plus le chemin principal (décision de Ronan, attention)

- **Décision.** Ce que les écrans métier devaient faire (montrer un processus, l'impact d'un changement, la chaîne du
  clic à la donnée, la carte du système, préparer un atelier, dire ce qui manque) est fait par l'agent du consultant,
  à partir de demandes en langage naturel, avec les skills, un fichier d'instructions et des hooks livrés dans le
  paquet. Claude Code est l'agent de référence ; les autres agents reçoivent les mêmes consignes sans les automatismes.
- **Pourquoi.** Chaque besoin nouveau alourdissait un écran. Un agent qui lit le hub répond à une demande imprévue
  sans écran nouveau, et le paquet ne livre aujourd'hui ni hook ni fichier d'instructions : c'est la couche qui manque.
- **Alternatives rejetées.** Un quatrième tour de simplification du front ; un système sans hooks, identique pour tous
  les agents (portable, mais il ne dit rien de lui-même).
- **Conséquence.** Une visualisation à la demande est une page HTML autonome écrite dans le dossier du projet. Au début
  d'une session l'agent donne l'état du hub en trois lignes, puis n'alerte que si une demande bute sur un manque ou si
  une règle est à revoir. Il lance seul ce qui est mécanique et court, et demande l'accord, avec le coût, pour une
  ontologie nouvelle, une adaptation de lecteur ou un travail de plus de quelques minutes. Une question inédite passe
  toujours par une vue approuvée par une personne : pas de requête libre, rien ne change dans le noyau.

## 32.2 Les écrans métier sortent d'un coup, le front est réécrit petit (décision de Ronan, attention)

- **Décision.** L'accueil et ses parcours, la file de validation, les ateliers, les vues et le kit des équipes sortent
  du paquet dès la prochaine version. Le front est réécrit, petit, pour le consultant et le référent du hub
  seulement : le journal des ingestions et la fraîcheur de chaque graphe, l'exploration du graphe, le catalogue des
  ontologies, et un seul écran « À valider » pour tout ce qui attend une décision, avec la trace de qui a décidé.
- **Pourquoi.** Ces écrans pèsent 8 700 des 19 500 lignes du front. Aucun écran ne montre aujourd'hui le catalogue ni
  le suivi des ingestions, et une vue en attente n'apparaît nulle part.
- **Alternatives rejetées.** Retirer les écrans un par un quand le skill équivalent est prouvé, et élaguer
  l'application existante : c'étaient les deux recommandations, Ronan a choisi le retrait d'un coup et la réécriture.
  Ouvrir le front aux équipes du client ; un tableau de bord de couverture ; valider seulement les ontologies.
- **Conséquence.** Ce qu'un skill ne couvre pas encore disparaît le temps qu'il arrive : la séance d'atelier à
  l'écran, le tri de la file, la page du kit. Les ateliers passent par un skill qui produit un support prêt ; les
  réponses sont données à l'agent après la séance et déposées comme preuves. La réécriture demande un passage de
  maquettes avec Ronan.

## 32.3 L'agentique d'abord, le front ensuite ; dix demandes naturelles comme preuve (décision de Ronan, attention)

- **Décision.** La première version livre la couche agentique et retire les écrans métier ; l'explorateur actuel
  reste seul en attendant. La version suivante livre le front réécrit. « Terminé » veut dire : sur Apache OFBiz, un
  agent neuf muni du seul paquet répond à dix demandes écrites comme un consultant les dirait, sans ouvrir le front
  et sans qu'un nom de skill soit cité.
- **Pourquoi.** La valeur arrive vite, et l'usage réel dit ce que le front doit montrer. La preuve se rejoue à chaque
  version.
- **Alternatives rejetées.** Tout livrer en une seule version (rien ne sort avant environ 20 heures de workflow) ;
  commencer par le front ; prendre pour preuve la démonstration sur l'application jouet (trop petite) ou la journée
  d'un collègue (non rejouable).
- **Conséquence.** Les collègues qui essaient la v0.26 continuent avec l'agent et le hub, sans remonter les défauts
  des écrans métier. La construction lourde commence après la remise à zéro de la jauge hebdomadaire, le lundi
  7 décembre à midi ; d'ici là, le brief et la conception. Environ 10 heures de workflow pour la couche agentique,
  8 à 12 pour le front.

## 32.4 Des instructions, pas des fonctions emballées (correction de Ronan le jour même, attention)

- **Décision.** Le lot agentique ne livre ni un skill par besoin ni des visualisations prêtes à l'emploi. Il livre ce
  qui manque à l'agent pour s'en sortir seul, quelle que soit la demande : quelles commandes et quels outils du hub
  utiliser, comment accéder aux données, quand une ontologie nouvelle se justifie, comment reconnaître qu'il faut un
  nouveau producteur, comment estimer un coût, comment dire ce qui manque. À partir de là, l'agent fabrique lui-même
  la visualisation, le support d'atelier ou la réponse.
- **Pourquoi.** Le premier cadrage (32.1 à 32.3) avait retraduit la demande en produit clé en main : quatre
  visualisations livrées, un skill d'atelier réécrit, une porte d'entrée devant vingt skills. Ronan l'a refusé : un
  système emballé ne couvre que les demandes prévues, et c'est la raison pour laquelle le front a grossi.
- **Alternatives rejetées.** Les quatre visualisations comme livrables ; un skill dédié par besoin.
- **Conséquence.** Les 21 skills existants restent comme matière de référence, aucun n'est ajouté. Les autres
  décisions de la partie 32 tiennent : Claude Code d'abord, une page autonome écrite par l'agent, l'accord demandé pour
  ce qui engage, les vues approuvées, le front réécrit petit, l'ordre des lots. La preuve des dix demandes est gardée,
  dont la moitié d'un genre que rien dans le paquet n'a préparé.

## 32.5 Un état des lieux avant l'installation, où le code fait foi (décision de Ronan, 17 décembre, attention)

- **Décision.** Un skill envoyable seul, qui tourne avec Claude Code et le code, sans KanopAI installé. Il trouve la
  macro application et ses parties, les technologies, ce que KanopAI sait lire ou non, et dit si l'installation sera
  lourde. Est une application tout ce qui démarre seul : service, batch, exécutable serveur, écran ; les bibliothèques
  partagées sont listées à part. Il pose des questions au consultant et lit la documentation fournie, comme contexte
  seulement : le code fait foi et chaque écart est listé. Une passe courte d'abord (une heure visée), puis le
  consultant choisit ce qu'il faut creuser.
- **Pourquoi.** Premier retour du terrain : un environnement en micro-services est une macro application faite de 80
  petites, et rien dans le hub ne les détecte. Elles se déclarent une par une à la main, et dans un dépôt partagé tout
  le code tombe dans un seul graphe au nom de la plateforme.
- **Alternatives rejetées.** Un lecteur automatique du découpage (c'était la recommandation ; Ronan préfère un skill qui
  guide le consultant et sert aussi avant l'installation) ; importer l'inventaire du client ; ouvrir les 80 parties
  avant de conclure ; un simple questionnaire.
- **Conséquence.** Deux documents : le rapport complet reste chez le client et sert d'entrée à la mise en place ; une
  page anonyme, relue par le consultant, peut être envoyée. Le verdict est donné par technologie, puis en fourchette
  d'heures et de tokens, large au début faute de mesures.

## 32.6 Une mise en place réussie montre le vrai code dans la tour (décision de Ronan, 17 décembre, attention)

- **Décision.** La mise en place avec l'agent se termine quand le code du client est visible dans la tour, découpé par
  application, avec la liste de ce qui n'a pas pu être lu. Le rapport de l'état des lieux déclare toutes les parties en
  une fois, après correction par le consultant.
- **Pourquoi.** Un hub vide qui tourne laisse au consultant le plus difficile : choisir et charger.
- **Alternatives rejetées.** S'arrêter au hub démarré ; aller jusqu'aux règles métier et aux processus.
- **Conséquence.** Il faut décider, avant le lot 2, comment le code d'un dépôt partagé est rattaché à son application.
  Une demi-journée est visée sur une application standard, à mesurer.

## 32.7 Sept skills orientés décision remplacent les 21 (décision de Ronan, 16 décembre, attention)

- **Décision.** Se repérer dans le hub, l'installer chez un client, lui faire lire une source, créer une ontologie,
  créer une vue, écrire des connaissances, répondre à partir du hub. L'état des lieux est un huitième dossier, parce
  qu'il s'envoie seul. Les trois skills écrits pour la mission sortent du paquet et restent dans l'historique.
- **Pourquoi.** 6 300 lignes de procédures font un agent qui suit une recette au lieu de réfléchir (32.4).
- **Alternatives rejetées.** Retirer seulement les trois de la mission ; un seul guide.
- **Conséquence.** Remplace « aucun skill n'est ajouté, les 21 restent » (32.4). On perd les procédures pas à pas : la
  preuve des dix demandes dira si l'agent s'en sort sans elles.

## 32.8 La tour de contrôle : deux vues livrées, les autres se demandent à l'agent (décision de Ronan, 16 décembre, attention)

- **Décision.** La tour arrive avec une carte (groupes et liens, par application, par couche ou par famille) et une fiche
  d'élément. Une vue demandée à l'agent est enregistrée dans le hub, apparaît dans la tour et s'exporte en fichier.
  Chaque ontologie porte des exemples de demandes ; la tour montre ceux auxquels ce hub peut répondre et, en grisé, ceux
  à qui il manque un graphe. La tour montre aussi l'état du hub, ce qui manque, l'activité des agents, les sauvegardes
  et la santé, les demandes d'ontologie et les clés, rangés en quatre entrées : Vues, Hub, Catalogue, Accès.
- **Pourquoi.** Le front doit rester simple à installer et s'adapter au catalogue de chaque client.
- **Alternatives rejetées.** Une dizaine de vues prêtes ; une page libre écrite par l'agent et exécutée dans la tour
  (sécurité) ; un agent dans la tour (clé de modèle et budget chez le client).
- **Conséquence.** Remplace « un fichier autonome » (32.1) : le fichier devient un export, et reste la sortie d'une
  image très particulière.

## 32.9 Une vue ne demande plus d'approbation (décision de Ronan, 16 décembre, attention)

- **Décision.** Une vue créée par l'agent s'exécute tout de suite et tout le monde la voit, avec son auteur, sa date et
  un bouton pour la supprimer. Les contrôles techniques restent : lecture seule, plan vérifié, dix secondes.
- **Pourquoi.** Le consultant approuvait une requête qu'il n'avait jamais vue fonctionner, et trois ajustements
  demandaient trois accords.
- **Alternatives rejetées.** Un brouillon visible de son seul auteur, puis « Garder » (c'était la recommandation) ;
  approuver avant de voir.
- **Conséquence.** Remplace « une vue approuvée par une personne » (32.1). Un chiffre faux peut être affiché à tous :
  la tour montre donc toujours qui a créé la vue et quand. L'ontologie `view` change de version.

## 32.10 Les familles par affinité, les clés, et l'ordre des lots (décisions de Ronan, 16 et 17 décembre, attention)

- **Décision.** Les familles sont calculées à partir de ce qui s'appelle, et l'agent propose un nom ; le même calcul
  regroupe les applications d'une plateforme, sans niveau « domaine » à déclarer. Le référent crée et révoque les clés
  depuis la tour, sans redémarrage. Ordre : l'état des lieux (3 à 4 heures de workflow), la mise en place et les sept
  skills (9 à 11), la tour (10 à 13).
- **Pourquoi.** L'état des lieux répond au premier retour du terrain et sert sans nouvelle version du hub. Une carte par
  application n'a pas de sens tant que le découpage n'est pas fait.
- **Alternatives rejetées.** Le dossier ou le paquet comme famille ; des familles décidées par l'agent ; un niveau domaine
  déclaré ; voir les clés sans les créer ; la tour d'abord ; une tranche fine de tout.
- **Conséquence.** Les appels HTTP entre applications sont lus, les files de messages ne le sont par aucun lecteur : les
  familles d'un système qui communique surtout par messages seront fausses tant que ce lecteur n'existe pas. La clé du
  référent devient plus sensible, puisqu'elle en crée d'autres.

## 32.11 L'état des lieux est écrit et essayé ; ce qu'il impose au lot 2 (17 décembre, attention)

- **Décision.** `skills/kanopai-survey/` : un guide de moins de 200 lignes et deux fichiers de référence, sans
  dépendance, sans réseau, en lecture seule. Cinq règles viennent des essais : l'inventaire de départ est défini par des
  commandes fixes ; dire qu'une chose n'existe pas demande une recherche documentée, sinon c'est une question ; une
  application citée sans code n'est pas comptée, sauf si le déploiement actuel la démarre ; chaque lien a une unité de
  compte ; l'estimation est une somme visible, ligne par ligne.
- **Pourquoi.** Au premier tour, la liste était juste mais deux passages ne disaient pas la même chose (48 lignes contre
  46, 12 à 24 heures contre 5 à 15), et un agent a nié à tort une fonction décrite par le client. Au second tour, deux
  modèles différents donnent les mêmes 46 applications, les mêmes verdicts et la même fourchette.
- **Alternatives rejetées.** Un script à exécuter (rien ne doit s'installer chez le client) ; une passe d'une heure (les
  essais prennent de 2 à 11 minutes, le temps gagné va aux vérifications).
- **Conséquence.** Sur un système Spring Boot, KanopAI ne lit ni les dépôts Spring Data, ni les files de messages, ni les
  routes d'une passerelle : la chaîne s'arrête avant la donnée. À traiter au lot 2 avant de promettre le hub à un client
  en micro-services. Non essayé : Windows, plusieurs dépôts, un système aux conventions mélangées. Train Ticket (Apache
  2.0) rejoint OFBiz comme base d'essai publique, hors du dépôt.

## 32.12 Le lot 2 se fait en entier, en trois étapes (décision de Ronan, 17 décembre, attention)

- **Décision.** Le code et les lectures, puis les skills et les retraits, puis la preuve depuis le zip sur deux bases.
- **Pourquoi.** Ronan veut le lot complet plutôt qu'une première moitié. Les tâches additionnées font 28 à 38 heures,
  environ 8 à 12 heures du début à la fin puisqu'elles avancent en parallèle ; le brief annonçait 9 à 11 heures.
- **Alternatives rejetées.** L'installation seule d'abord (recommandée au départ) ; une version sans les routes de
  passerelle ; la tour d'abord ; attendre un essai terrain.
- **Conséquence.** La jauge est lue entre les étapes, arrêt au-delà de 60 % de la semaine. Rien n'est fusionné sans lui.

## 32.13 Chaque élément porte son application, dans un seul graphe par dépôt (décision de Ronan, 17 décembre, attention)

- **Décision.** Un dépôt partagé est lu une fois. Chaque élément porte le nom de son application, déduit du chemin de son
  fichier ; un lien entre deux applications qui ne dépendent pas l'une de l'autre devient une référence non résolue.
- **Pourquoi.** Sur Train Ticket, le hub crée 244 faux liens entre services, et rien ne dit à quel service appartient un
  morceau de code. Aucun mécanisme n'est ajouté au noyau, et un hub déjà installé suit à la relecture suivante.
- **Alternatives rejetées.** Un graphe par application (quatre fois plus de nœuds, la bibliothèque commune recopiée 40
  fois, un parcours arrêté après quatre services) ; les chemins sur la carte seulement (les faux liens restent).
- **Conséquence.** Changer un service fait relire tout le dépôt. Un dépôt par application reste un graphe par
  application : les limites passent à 100 graphes et 200 applications, et la lecture dit ce qu'elle laisse de côté.

## 32.14 Les deux ontologies de la mission entrent au catalogue (décision de Ronan, 17 décembre, attention)

- **Décision.** `landscape` (la carte des applications) et `batch` (les points de départ qui ne sont pas des écrans, et
  les files de messages), réécrites à partir de leur description : les fichiers du terrain ne sont pas sur le Mac.
- **Pourquoi.** Elles attendaient depuis novembre et répondent exactement à ce lot.
- **Alternatives rejetées.** La carte seule ; laisser chaque agent les refaire chez son client ; une version 1.2.0
  d'`anchors` (ce graphe ne peut pas changer de version).
- **Conséquence.** Un consommateur de messages est un point de départ de `batch` ; pas de lecteur de files à part.

## 32.15 Le kit des équipes disparaît, les fiches restent (décisions de Ronan, 17 décembre, attention)

- **Décision.** Un développeur du client reçoit une clé de lecture et les mêmes sept skills. Les fiches de cas d'usage
  restent dans le paquet, plus courtes : la question, ce qu'une bonne réponse contient, sans procédure. La méthode et le
  guide des collègues sortent du paquet ; leurs règles utiles passent dans les skills.
- **Pourquoi.** Avec sept skills, choisir ceux d'une équipe n'a plus d'intérêt ; les fiches montrent ce qu'on peut demander.
- **Alternatives rejetées.** Un kit réduit ; retirer ou réécrire les trois documents.
- **Conséquence.** Remplace la décision du 23 octobre sur le kit des équipes.

## 32.16 Deux hooks, les pages des vues restent, `initiative` reste (17 décembre, attention)

- **Décision.** Un hook donne l'état du hub au démarrage, l'autre empêche l'agent de lire les clés. Les pages des vues
  restent avec l'explorateur jusqu'à la tour. L'ontologie `initiative` reste au catalogue, sans skill.
- **Pourquoi.** Une clé lue part avec la conversation. Sans page, une vue créée ne se verrait nulle part. Retirer
  `initiative` toucherait au noyau sans gain visible.
- **Alternatives rejetées.** Cinq autres hooks, qu'une instruction ou le hub remplacent déjà.
- **Conséquence.** Change 32.2 sur les pages des vues. Les hooks restent à essayer sur Windows.

## 32.17 Ce que les lecteurs lisent en plus chez un client en micro-services (agents, 17 décembre, attention)

- **Décision.** Le hub suit maintenant un point d'entrée jusqu'à ses tables à travers la passerelle, les appels entre
  services, les files de messages et Spring Data. Une adresse web reste un seul élément : quand CodeGraph l'a déjà
  notée, le lecteur web la vise au lieu d'en écrire une copie. Dans un dépôt partagé, les appels entre services sont
  lus sans réglage. Les tests du client ne comptent plus comme des appels. `chain` passe en 1.1.0.
- **Pourquoi.** Chaque lecteur réussissait ses propres tests, mais réunis ils ne reliaient plus aucun appel entre
  services. Après correction, sur les 46 services d'essai, 219 points d'entrée sur 262 atteignent une table, 38 routes
  de passerelle sur 39 et 133 appels entre services sur 135 sont reliés, dont 5 suppositions.
- **Alternatives rejetées.** Écrire un second élément pour la même adresse et dédoubler ensuite dans la chaîne, les
  vues et les comptes.
- **Conséquence.** Un test fait tourner les lecteurs ensemble. Ne sont toujours pas lus : MongoDB par Spring Data, les
  services en Python, Go ou Node, une adresse construite à l'exécution. Le skill `kanopai-read` le dit.

## 32.18 Les vues livrées suivent la version du paquet (agents, 17 décembre, attention)

- **Décision.** Au démarrage, le lanceur remplace une vue livrée par sa version plus récente, seulement si personne ne
  l'a modifiée dans le hub. Une vue modifiée par une personne ou un agent est gardée et nommée à l'écran.
- **Pourquoi.** À la mise à jour d'un hub v0.26, quatorze vues corrigées restaient dans leur ancienne forme, sans un
  mot, et le skill demandait une clé que l'agent n'a jamais.
- **Alternatives rejetées.** Une commande de plus à connaître ; un mécanisme dans le noyau.
- **Conséquence.** En mode solo, ces vues sont approuvées au nom du consultant, comme les vues manquantes l'étaient
  déjà. Les autres modes gardent la revue.

## 32.19 Les hooks laissent passer quand ils échouent (agents, 17 décembre, attention)

- **Décision.** Les deux hooks vont dans les réglages personnels du projet (`settings.local.json`). Si le dossier du
  hub est déplacé, la garde des clés laisse passer l'appel. Il faut Claude Code 2.1.139 ou plus récent.
- **Pourquoi.** Ces réglages portent des chemins du poste du consultant, qui n'ont rien à faire dans le dépôt du
  client. Une garde qui bloque en cas d'erreur arrêterait toute la session de l'agent.
- **Alternatives rejetées.** Bloquer en cas d'échec.
- **Conséquence.** La garde évite un accident, elle n'arrête pas quelqu'un qui veut lire la clé : un script ou un nom de
  fichier construit passe. Pendant la répétition de mise à jour, sans la garde, un agent a affiché deux secrets d'un
  hub d'essai malgré la consigne écrite.

## 32.20 L'essai des dix demandes : Opus pour ce qui part chez le client (orchestrateur, 17 décembre, attention)

- **Décision.** Le paquet recommande Opus pour toute réponse remise au client. Sonnet convient pour charger, relire et
  explorer ; ses réponses sont vérifiées par un second agent, sans contexte, avant de partir.
- **Pourquoi.** Dix demandes de consultant, dont cinq que rien ne prépare, ont été données à des agents neufs, puis
  chaque réponse a été vérifiée dans le code par un autre agent. L'objectif était huit réponses justes par modèle.
  À conditions identiques : Opus dix justes, aucune affirmation trompeuse ; Sonnet cinq justes et cinq en partie justes,
  cinq affirmations trompeuses. Avant les corrections des skills, Sonnet en avait une puis deux, avec un relecteur un peu
  différent : ces deux premiers passages ne se comparent pas exactement au dernier.
- **Alternatives rejetées.** Continuer à ajouter des règles aux skills pour Sonnet : une règle écrite (chercher d'où
  viennent les champs d'un écran) n'a pas été suivie au passage suivant. Un skill par demande.
- **Conséquence.** L'objectif n'est pas atteint pour Sonnet. Un seul passage par modèle a été fait dans les conditions
  finales, par des sous-agents qui lisaient les consignes depuis un fichier, et non dans de vraies sessions Claude Code.

## 32.21 Une limite déclarée survit aux relectures (agents, 18 décembre, attention)

- **Décision.** Le graphe retient qui a déclaré son périmètre (`perimeter_by`, lu comme `declared_by` dans `get_graph`
  et `list_graphs`). Quand un lecteur relit son graphe en gardant les contributions des autres et que le graphe est
  partiel, il garde le périmètre tel quel si celui qui l'a déclaré est un autre contributeur, toujours présent, ou si
  l'auteur est inconnu et que le graphe a un autre contributeur que le lecteur. Le rapport de la soumission le dit dans
  un avertissement. Dans tous les autres cas, l'en-tête s'applique comme avant. Une soumission sans remplacement qui
  déclare un périmètre l'applique toujours : c'est ainsi que l'on lève ou change la limite.
- **Pourquoi.** Pendant une répétition, un agent avait déclaré le graphe du code partiel, sans le code groovy et
  minilang. La relecture suivante du lecteur l'a remis à complet et a perdu ces exclusions : la vue de ce qui reste à
  lire disait alors que tout était lu.
- **Alternatives rejetées.** Un périmètre par contributeur, fusionné à la lecture : juste, mais c'est un mécanisme de
  plus. L'union des exclusions : les anciennes exclusions s'empilent et ne partent plus.
- **Conséquence.** Une limite déclarée alors que le graphe était complet, avec des exclusions seulement, est encore
  remplacée par une relecture. Un graphe d'avant cette version reste partiel tant que personne ne redéclare son
  périmètre, dès qu'il a un autre contributeur que le lecteur. Un lecteur qui se déclare lui-même partiel revient seul à
  complet.

## 32.22 Une relecture sous une nouvelle version demande toujours un accord (Ronan, 18 décembre)

- **Décision.** Quand un hub existant est mis à jour, chaque graphe relu avec une nouvelle version de son ontologie
  attend l'accord d'une personne, même si la relecture ne crée et ne supprime rien.
- **Pourquoi.** Une personne voit passer chaque changement de version, et la règle reste la même pour tous les cas. Le
  coût mesuré pendant la répétition est de trois accords, environ une minute pour une mise à jour.
- **Alternatives rejetées.** L'approbation automatique d'une relecture sans création ni suppression : une exception de
  plus dans le noyau, pour une minute gagnée.
- **Conséquence.** Le skill d'installation annonce ces accords au consultant avant la mise à jour.


## 32.23 Les clés créées depuis la tour (agents, 21 décembre, attention)

- **Décision.** Le fichier des principaux nomme le référent (`referent: operator` dans le paquet, `referent: steward`
  en développement) ; un fichier qui ne le nomme pas prend son `solo_reviewer`, et sans l'un ni l'autre personne ne
  crée de clé. La clé du référent, et elle seule, crée et révoque des clés par trois routes : `GET /app/keys` (la
  liste, pour toute clé, avec `manage` qui dit si l'appelant peut gérer), `POST /app/keys` et
  `DELETE /app/keys/<nom>`. Une clé créée est un outil (`kind: tool`) de l'équipe du référent : elle ne relit jamais
  rien, ne parle au nom de personne, et ne crée ni ne révoque de clé. « Lire » n'écrit nulle part et se voit refuser
  toute opération d'écriture, y compris proposer une ontologie ; « lire et proposer » soumet dans tout graphe sauf la
  gouvernance, avec les familles de preuve de l'agent du paquet. La valeur n'est rendue qu'une fois ; le hub garde son
  sha256 dans `keys.json`, à côté des soumissions, avec la date de dernier usage de chaque clé, y compris celles du
  fichier. Une révocation est écrite avant la réponse et vaut tout de suite ; un nom n'est jamais redonné, même
  révoqué, et une clé révoquée garde son nom dans l'historique.
- **Pourquoi.** Le brief demande des clés gérées sans redémarrage, sans toucher aux clés du fichier, et rien ne disait
  qui est le référent : le `solo_reviewer` ne l'est pas sur un hub à plusieurs. Un fichier à part, hors de Neo4j, se
  lit avant la base et ne change pas le schéma. Le dernier usage est écrit au plus une fois par minute, pour qu'une
  requête ne coûte pas une écriture disque.
- **Alternatives rejetées.** Trois outils MCP : l'agent du consultant, qui tient souvent la clé du référent, les
  aurait vus et aurait pu créer des clés seul. Garder les clés dans Neo4j : un nœud de plus, et une authentification
  qui dépend de la base. Un réglage par variable d'environnement pour le référent : le fichier des principaux est déjà
  l'endroit où l'installation décide qui fait quoi.
- **Conséquence.** Un hub mis à jour sans toucher à son fichier garde son consultant comme référent. Une sauvegarde
  doit emporter `keys.json` avec les soumissions. Le dernier usage peut retarder d'une minute après un arrêt brutal.
  La liste des clés (noms, droits, dernier usage) est visible de toute clé : elle ne contient aucune valeur.

## 32.24 Les données des quatre écrans de la tour (agents, 21 décembre, attention)

- **Décision.** Chaque écran lit ce dont il a besoin en un appel, sous `/app/api/` : `GET /app/api/hub` (l'état des
  graphes avec leur périmètre et leur dernière écriture, l'heure de la dernière lecture du code, les applications lues
  en partie, ce qui est en attente par nature, les dix dernières soumissions, la santé), `GET /app/api/catalog` (les
  types de nœuds et de liens de chaque ontologie avec leurs extrémités, ses graphes ici, ses exemples de demandes) et
  `GET /app/api/views` (les vues écrites pour la mission, à part de celles livrées avec le hub). Le reste passe par
  `POST /mcp`, comme aujourd'hui : accorder et refuser (`get_submission` puis `review_submission`), lancer une vue
  (`run_view`). `view:parts_map` compte aussi les appels d'un écran vers la passerelle (`calls_ajax`) et porte deux
  colonnes de plus, le type de lien et son niveau (hypothèse, affirmé, confirmé). Deux vues livrées s'ajoutent pour
  déplier une application dans l'Explorateur : `view:part_types` (ses types, les plus utilisés d'abord) et
  `view:type_methods` (les méthodes d'un type).
- **Une application est « lue en partie »** quand aucun de ses fichiers n'est dans un graphe du code, ou quand c'est un
  service, un serveur, une fonction, un traitement par lots ou une tâche de fond dont le code est lu mais qui n'a ni
  point d'entrée ni point de départ : ses appels ne sont pas lus. Les écrans, les outils et les bibliothèques ne sont
  pas jugés ainsi. Sur Train Ticket, cela donne les services Python, Go et Node.
- **Les exemples de demandes** (décision 16) sont dans `config/examples.yaml`, à côté de `audiences.yaml`, deux ou
  trois par ontologie, en français, chacun avec les ontologies dont il a besoin. Le hub dit lesquels il peut traiter :
  ceux dont chaque ontologie a un graphe ici. Rejeté : une clé dans le fichier de l'ontologie, qui changerait une
  version publiée et son empreinte ; un fichier dans `catalog/`, que neuf lecteurs du répertoire prendraient pour une
  ontologie.
- **Supprimer une vue** passe par une soumission de celui qui clique. Le graphe des vues est toujours relu
  (view@1.1.0) : sur un hub en mode solo, le clic du consultant vaut son accord et la vue disparaît tout de suite ; sur
  un hub à plusieurs, la suppression attend l'accord d'une autre personne, dans la liste « en attente » du Hub. Une vue
  livrée avec le hub ne se supprime pas : le lanceur la remettrait au démarrage suivant. Rejeté : écrire directement
  dans la base sans soumission, ce qui perdrait l'historique ; une ontologie view@1.2.0 sans relecture, car un graphe
  des vues existant ne peut pas changer de version (`replace: none`).
- **L'export d'une vue** est un fichier HTML seul : le nom, l'auteur, la date, les paramètres, la description et le
  tableau des lignes (1 000 au plus, le fichier dit s'il en manque). Rejeté : redessiner la carte dans le fichier, qui
  demanderait d'y embarquer le code de dessin du front ; un JSON, que personne ne lit.
- **Pourquoi.** Le brief demande que l'écran ne montre que ce que le hub tient ou calcule ; un appel par écran garde le
  front simple et rend chaque chiffre traçable à une lecture.
- **Conséquence.** La décision 13 n'est construite qu'à moitié : une vue créée par l'agent attend toujours une
  relecture, et la supprimer sur un hub à plusieurs aussi. La lever demande de changer la règle du noyau pour le graphe
  des vues, un chantier à part. Le hub ne sait rien des sauvegardes : `last_backup_at` vaut toujours null, et le Hub ne
  doit pas afficher de ligne « sauvegardé ».

## 32.25 Les quatre écrans de la tour, tels que les agents les ont construits (agents, 21 décembre, attention)

- **Explorateur.** La carte est un dessin SVG, et sa physique est écrite dans le front, sans la bibliothèque d3-force :
  le départ tiré au sort reste le même d'une ouverture à l'autre (graine fixe), avec les mêmes tirages par
  regroupement que les maquettes. Mesuré sur 260 applications et 700 liens : 0,19 ms par pas, 21 ms pour la première
  mise en place. Un seul trait par paire orientée d'applications, qui additionne les liens de tout type ; il est en
  tirets « hypothèse » seulement quand tous ses liens sont des hypothèses. Les références non résolues d'une
  application viennent de `view:parts_status` et sont dessinées comme un seul nœud fantôme. Seule l'application choisie
  se déplie en types (profondeur 2) puis en méthodes (profondeur 3). La fiche d'une application n'a pas de section
  « Sources » : le hub n'a pas de fichier à citer à ce niveau ; les types et les méthodes en ont une. Rejeté : ajouter
  d3-force (une dépendance pour 260 lignes de code), déplier toutes les applications (illisible à 200 nœuds).
- **Vues.** Une vue de forme « schéma » est dessinée en étages quand chacun de ses liens joint deux applications de la
  plateforme, ce que l'écran vérifie sur `view:parts_map` ; sinon elle garde le dessin de sa forme. Les liens de type
  « route » sont masqués à l'ouverture, une puce les rallume. Le panneau bleu défile au lieu de couper sa liste avec
  « +n ». Les étages apparaissent sans animation. Les fonctions de cellules, de schéma et de processus de l'ancien
  écran sont reprises dans `frontend/src/tower/views/`, avec leurs tests.
- **Catalogue.** Le centre dessine le schéma de l'ontologie (ses types et ses liens), pas des données : cliquer un type
  le choisit et montre sa clé naturelle et ses attributs, lus avec `get_ontology` ; il n'ouvre pas l'Explorateur.
  Au-delà de neuf types, les huit les plus reliés sont dessinés, avec une pastille « +n ».
- **Hub.** « Accorder » et « Refuser » n'apparaissent que sur une soumission en relecture ou une proposition en attente
  de décision ; accorder relit l'empreinte courante de la soumission avant d'envoyer la décision, et un refus du hub
  (approuver sa propre soumission) s'affiche sous la ligne, dans les mots du hub. Sous le titre, la ligne bleue dit
  « n en attente » plutôt que « n points vous attendent » : un seul mot pour ce qui attend, partout. Le nom d'une clé
  est vérifié à l'écran avec la règle du hub ; sa valeur n'est montrée qu'une fois.
- **Pourquoi.** Chaque choix garde l'écran sur ce que le hub tient ou calcule, avec un code que l'on peut relire.
- **Conséquence.** Aucun des quatre écrans n'a encore été ouvert dans un navigateur sur un hub réel : l'espacement,
  la densité des étiquettes et le mouvement de la carte restent à juger sur Train Ticket et sur OFBiz. Survoler un
  groupe ne pâlit pas encore les autres, et l'apparition de la carte se fait par couches, pas nœud par nœud.

## 32.26 L'ancien front disparaît, deux routes du hub restent (agents, 21 décembre, attention)

- **Décision.** La tour est le seul écran sous `/app` : les anciennes pages (explorateur, vues, revue), leur cadre et
  leurs tests sont supprimés, une adresse inconnue affiche « Cette page n'existe pas » dans le cadre de la tour.
  Accorder et refuser se font dans Hub. La saisie de la clé est redessinée sur le fond blanc de la tour. Le lecteur
  BPMN reste, pour la forme « processus » d'une vue ouverte. Deux titres de vues livrées changent pour suivre le
  vocabulaire : « Strates du code d'une application » (`view:application_layers`) et « Code le plus relié d'une
  application » (`view:component_map`).
- **Les routes `GET /app/source` et `GET /app/branding` restent dans le hub**, bien que la tour ne les lise plus.
  Rejeté pour ce chantier : les retirer, ce qui toucherait le lanceur du paquet (`KANOPAI_SOURCE_ROOT`), le fichier
  `config/branding.yaml` du zip, la composition podman et le skill d'installation ; c'est un nettoyage à part, à
  décider.
- **Pourquoi.** Le brief remplace l'écran ; garder deux fronts doublerait chaque correction.
- **Conséquence.** Les liens vers les anciennes adresses (`/app/explorateur/...`, `/app/revue`) mènent à « Cette page
  n'existe pas ». Le logo et le nom du client ne s'affichent plus nulle part.

## 32.27 Ce que la tour a montré sur deux vrais hubs, et ce qui a été corrigé (orchestrateur, 21 décembre, attention)

Les agents du lot 3 n'avaient ni hub ni navigateur : leurs écrans passaient leurs tests sur un faux hub. Les quatre
écrans ont été ouverts sur un hub Train Ticket (46 applications) puis sur un hub Apache OFBiz (un monolithe, 12
graphes), installés depuis le zip par-dessus une copie des hubs d'essai du lot 2.

- **Hub : la lecture de la file est faite graphe par graphe, pour ce qui attend une personne.** Le noyau refuse une
  lecture de la file sans graphe ; l'écran Hub ne s'ouvrait donc sur aucun vrai hub. La liste montre les 100
  premières lignes, le compteur donne le total.
- **Hub : accorder ou refuser demande un second clic**, comme révoquer une clé. Un seul clic écrivait le graphe.
- **Hub : un graphe dont personne n'a déclaré le périmètre n'est plus étiqueté « complet »** : il n'a pas
  d'étiquette. La création d'une clé reste au-dessus de la liste, les clés des personnes passent avant celles des
  outils.
- **Explorateur : les bibliothèques restent hors de la carte et hors des étages, partout.** Une vue en étages
  comptait la bibliothèque partagée et affichait 8 étages là où l'Explorateur en affichait 7. Les plus grands
  disques portent leur nom au repos ; un grand groupe d'un même genre s'étale au lieu de s'aligner ; « Boucles »
  dit « Aucune boucle d'appels entre ces applications » quand le hub n'en lit pas (c'est le cas de Train Ticket :
  la boucle des maquettes était une illustration).
- **Explorateur vide : la phrase dit quoi demander à l'agent.** Sur une plateforme dont le paysage ne déclare
  aucune application (le hub OFBiz d'essai), la page d'accueil de la tour est vide. Rejeté sans décision de
  Ronan : dessiner autre chose à la place (les modules du code, un nœud unique), ce qui ajouterait une seconde
  source à la carte.
- **Catalogue : un lien ouvert à tous les types est dessiné entre les types que l'ontologie dit typiques.**
  L'ontologie `technical` relie n'importe quel élément de code à n'importe quel autre ; le schéma tirait deux types
  au hasard. Les exclusions d'un graphe tiennent sur trois lignes.
- **Vues : supprimer répond quand le hub a appliqué la suppression**, sinon la galerie relue aussitôt affichait
  encore la vue. Le fichier exporté dit que ses heures sont en UTC. La description d'une vue tient sur quatre
  lignes, une ligne de tableau sur une ligne.
- **Laissé tel quel, à savoir.** Une vue écrite par l'agent selon le modèle du skill entre comme hypothèse : elle
  ajoute une ligne « 1 élément en hypothèse » à la file du Hub, et attend toujours une relecture (la décision
  « une vue écrite par l'agent est visible sans relecture » n'est faite qu'à moitié : c'est une règle du noyau).
  Le dessin générique d'une vue « schéma » (Strates du code, Carte du système) reste celui de l'ancien écran :
  nœuds sur une ligne, étiquettes serrées. Le hub ne tient pas de date de sauvegarde, la ligne d'état n'en affiche
  donc pas. Sous 1 280 points de large, la page défile horizontalement.

## 32.28 Les composants d'un monolithe sur la carte de la tour (agents, 21 décembre, attention)

- **Décision.** Les composants que le relevé déclare dans une application (`components` de `applications.json`)
  entrent dans le hub par `kanopai app add --from`, sur la partie de cette application, dans une nouvelle version
  mineure du paysage, `landscape@1.1.0`. Chaque composant y est une chaîne `nom|document|chemin|chemin...` : le nom,
  la référence du document client s'il y en a une (vide sinon), puis ses chemins. Le lanceur refuse le caractère `|`
  dans ces champs. Un composant en faute (sans nom, sans chemin, un nom en double, un chemin hors de l'application,
  un chemin déjà pris par un autre composant, aucun chemin présent sur le disque) est nommé et laissé de côté ; la
  partie et ses autres composants sont appliqués. `--check` liste les composants sans rien écrire. Le lanceur écrit
  la version 1.1.0 seulement quand une partie porte des composants, ou quand le graphe y est déjà : un paysage sans
  composant, comme celui de Train Ticket, garde exactement sa version 1.0.0.
- **Une vue livrée de plus, `view:part_components`** (paramètres `application` et `part`), compte au moment de la
  lecture les liens résolus du graphe technique (`calls`, `references`, `imports`, `extends`, `instantiates`,
  `implements` ; ni les `unresolved_*`, ni les retirés, ni les manques) entre deux nœuds dont les fichiers tombent
  sous deux composants différents. Un fichier appartient au composant dont le chemin est son plus long préfixe. Ses
  lignes ont la forme de `view:parts_map`, avec deux colonnes de plus, `paths` et `document`. Le genre d'un composant
  est le premier segment de son premier chemin (`applications`, `framework`, `themes` sur OFBiz). Mesuré en lecture
  seule sur le hub OFBiz d'essai avec la liste des 31 composants du relevé : 0,75 s aller-retour HTTP compris, 25
  composants liés, 184 paires, 3 669 liens dont un bout n'est sous aucun composant. `view:part_types` prend un
  paramètre facultatif `component` pour ouvrir les types d'un seul composant (plutôt qu'une vue sœur : un seul
  endroit lit les types d'une application).
- **Explorateur.** Quand la plateforme n'a qu'une application et que sa partie déclare des composants, le premier
  niveau montre ces composants ; « Genre », « Étages » et « Boucles » se rallument et se calculent sur leurs liens ;
  les profondeurs 2 et 3 ouvrent les types et les méthodes du composant choisi. L'adresse porte
  `?component=<nom>` au lieu de `?application=`. La fiche d'un composant donne ses chemins, son document, ce dont il
  dépend et ce qui l'utilise avec le nombre de liens. L'en-tête de la fiche compte toujours une application, puis les
  composants. Les références non résolues restent comptées par application et ne sont pas données à un composant.
- **Règle des liens dessinés.** Par défaut, chaque composant garde ses deux liens les plus forts (en nombre, dans un
  sens ou dans l'autre) : sur OFBiz, 43 paires dessinées sur 184, et chaque composant lié garde au moins une ligne. Un
  contrôle « Liens : Forts / Tous » les montre toutes ; la légende dit la règle quand elle cache des liens. Les étages,
  les boucles et la fiche sont toujours calculés sur tous les liens. Rejeté : un seuil en nombre de liens, qui laisse
  des composants sans aucune ligne ; un pourcentage du plus fort lien, qui garderait surtout les liens vers les
  composants les plus utilisés (`base`, `entity`).
- **Pourquoi.** Le brief 8.5 : la carte d'un monolithe ne montrait qu'un disque puis une étoile de types. Les
  composants viennent du relevé, dans les mots du client ; le produit ne devine rien à partir des dossiers.
- **Alternatives rejetées.** Un attribut par champ (noms, chemins, documents en listes parallèles), plus fragile à
  relire en Cypher ; un nœud par composant dans le paysage, qui ajoute un type de nœud et des liens pour une donnée
  que la carte lit seulement.
- **Conséquence.** Sur un hub mis à jour, il faut relancer `kanopai app add --from <applications.json>` pour que les
  composants entrent ; la première relance passe le paysage en 1.1.0, une relecture que le lanceur accorde lui-même.
  Tant que ce n'est pas fait, ou si le hub n'a pas la nouvelle vue, la carte garde son comportement : une application
  seule s'ouvre sur ses types. Une plateforme de plusieurs applications dont l'une est un monolithe garde la carte
  des applications (limite acceptée au brief 8.5).

## 32.29 Le dossier de mission : comment il naît, ce qu'en fait le relevé, comment il suit une mise à jour (agents, 21 décembre, attention)

- **Décision (naissance du dossier).** `mission/` n'est pas dans le zip : le premier `kanopai start` le crée à la
  racine du dossier du hub, avec ses huit sous-dossiers, un `README.md` (ce qui va où) et la fiche `MISSION.md`, tous
  deux copiés depuis `config/mission/` du zip. Chaque démarrage suivant ajoute seulement ce qui manque ; il n'écrase
  ni ne vide jamais rien. Le contrôle du zip refuse un dossier `mission/` dans le paquet.
- **Pourquoi.** La mise à jour déplace l'ancien `mission/` dans le nouveau dossier. Si le zip contenait déjà un
  `mission/` vide, chaque mise à jour demanderait de le supprimer d'abord, et un `mv` distrait rangerait l'ancien
  dossier à l'intérieur du nouveau. Créé au démarrage, il n'existe pas encore quand le consultant le déplace (avant
  le premier démarrage, ce que les guides disent). Un zip ne garde pas toujours les dossiers vides, autre raison de
  ne pas compter dessus.
- **Décision (aucune commande nouvelle).** Le lanceur ne gagne aucune commande : la création tient dans `start`, la
  mise à jour reste une suite de commandes que le consultant tape. Ce qu'est désormais une mise à jour, sous macOS :
  `./kanopai.sh stop` dans l'ancien dossier, `cp -R data ../<nouveau>/`, `cp config/kanopai.env ../<nouveau>/config/`,
  `mv mission ../<nouveau>/`, puis dans le nouveau `./kanopai.sh start` et `./kanopai.sh skills install mission`
  (sous Windows : `robocopy data ..\<nouveau>\data /E`, `copy`, `move`). La dernière commande remet les skills de la
  nouvelle version et pointe les hooks vers le nouveau dossier ; sans elle, les hooks visent l'ancien dossier.
- **Décision (le projet de l'agent).** Le dossier de mission est le projet par défaut de l'agent :
  `kanopai skills install mission`, puis Claude Code lancé dans `mission/`. Les instructions de l'agent disaient déjà
  d'écrire les livrables dans `deliverables/` du projet ; elles tombent ainsi dans le dossier de mission. Les fichiers
  de l'agent (`.claude/`, `CLAUDE.md`, `AGENTS.md`, `.mcp.json`, fichier des manques, journal de terrain) s'ajoutent à
  la racine du dossier ; l'inventaire les laisse de côté.
- **Décision (l'inventaire).** `mission/survey/mission-inventory.tsv`, texte séparé par des tabulations, une ligne
  d'en-tête `path kind bytes modified what`, une ligne par fichier, triée par chemin. `kind` prend une valeur d'une
  liste fixe de treize (`repository`, `repository-path`, `repository-link`, `document`, `spreadsheet`,
  `presentation`, `diagram`, `image`, `sql`, `schema-export`, `email`, `archive`, `other`). Un dépôt tient en une
  ligne (`inventory.txt` couvre déjà son code), une archive aussi, jamais dépliée. `what` est écrit à partir du nom,
  du dossier et, pour un fichier texte, de ses premières lignes ; un document non ouvert porte `(from its name)`, ce
  que la fiche interdit porte `forbidden: not opened`. Le nom évite la confusion avec `inventory.txt`, l'inventaire des
  fichiers marqueurs que le relevé tient déjà. Format tabulé plutôt que JSON : il s'ouvre dans un tableur chez le
  client et se compare d'une mission à l'autre sans outil.
- **Décision (reconnaître le dossier).** Le relevé est dans un dossier de mission quand le dossier courant, ou son
  `mission/`, contient `MISSION.md` et un dossier `code/`. Il ouvre alors un fichier de référence,
  `references/mission-folder.md`, et seulement dans ce cas : le relevé envoyé seul, sans hub, garde ses défauts
  (`./kanopai-survey/`, `client-documents/`).
- **Décision (le clonage).** Seule exception réseau du relevé, dans un dossier de mission et pour les seuls liens de
  `code/repositories.txt` : l'agent montre les liens, demande une fois, clone dans `mission/code/<nom>` après un oui,
  avec `GIT_TERMINAL_PROMPT=0` et `GCM_INTERACTIVE=never` pour que git échoue au lieu de demander quoi que ce soit,
  `GIT_LFS_SKIP_SMUDGE=1` pour ne rien télécharger de plus que le dépôt (et
  `ssh -o BatchMode=yes` pour un lien ssh, sauf si la machine a sa propre commande ssh configurée), sans sous-modules,
  clone complet (les dates viennent de l'historique). Au premier mot de passe, jeton ou clé demandé, il s'arrête et le
  consultant clone lui-même. Un lien qui porte un identifiant n'est pas cloné et n'est recopié nulle part.
- **Décision (la fiche).** `MISSION.md` reprend les sept questions d'ouverture du relevé, dans le même ordre, avec le
  défaut sous chacune ; un titre resté vide (un tiret seul) laisse la question ouverte. Un test vérifie que la fiche
  et la section 2 du relevé ont le même nombre de questions, dans le même ordre. La fiche et le `README.md` du dossier
  sont en anglais, comme le reste du système ; les modèles français du kit (manques, journal) restent l'exception.
- **Alternatives rejetées.** Un `mission/` livré dans le zip (voir plus haut). Une commande `kanopai update <ancien>`
  qui ferait la copie et le déplacement : utile, mais un mécanisme de plus que les règles décidées n'exigent pas.
  Extraire le texte des documents à l'inventaire : refusé par la décision « inventaire seulement ».
- **Conséquence.** Sur un hub déjà installé, le prochain démarrage avec le nouveau zip crée `mission/` à côté de
  l'existant ; rien ne bouge pour un consultant qui travaille dans un autre projet. `SKILL.md` du relevé reste à
  218 lignes : la place a été prise en resserrant le texte, sans retirer de règle, et le paragraphe de la section 7
  sur le document d'architecture a été réécrit (la question est nommée avant la condition qui permet de la sauter).
  Le test qui interdit au relevé de citer `docs/` accepte désormais `docs/architecture|functional|operations/`, les
  dossiers du client.
- **Suite (Ronan, 21 décembre, par questions).** Trois de ces choix sont confirmés tels que construits : le dossier
  de mission est le projet de l'agent ; la mise à jour reste six commandes tapées, sans commande unique ni rappel au
  démarrage ; la fiche et le README restent en anglais, et la fiche dit désormais que le consultant répond dans sa
  langue.


## 32.30 La conception technique du lot 1 des vues (agents, 22 décembre, attention)

- **Décision (les données).** Six vues livrées s'ajoutent au fichier des vues du hub : deux pour la séquence (entre
  applications, et dans une seule application pour un monolithe), une pour choisir le point d'entrée, une pour le
  processus, deux pour le changement (choisir la table, et ce qu'elle touche). Toutes répondent en moins de 0,4 s sur
  les deux hubs de répétition. Un hub déjà installé les reçoit au prochain démarrage avec le nouveau zip.
- **Décision (sans toucher au noyau).** Rien côté serveur ni dans l'ontologie `view` : le lien entre une vue livrée et
  son dessin est une table de l'écran. Chaque dessin lit des lignes d'une forme écrite dans le brief, pour qu'une vue
  de l'agent puisse s'y brancher au lot 2.
- **Décision (le monolithe).** Sur OFBiz, le composant que tous les autres appellent sans presque rien appeler (la
  plateforme technique) devient un socle en bas de la carte, et ses appels sont comptés, pas dessinés, dans la
  séquence. Les autres composants, en boucle, sont posés sur un rang, sans étage.
- **Décision (les sujets par défaut).** La séquence s'ouvre sur le point d'entrée qui atteint le plus (Train Ticket :
  la réservation, comme la maquette ; OFBiz : `appendItemToOrder` et non `processorder`, choisi à la main sur la
  maquette) ; le changement sur la table la plus accédée par le code (OFBiz : OrderHeader).
- **Décision (les miniatures de l'écran Vues).** Un dessin schématique par forme, sans nom ni chiffre : les miniatures
  de la maquette venaient des données d'un seul hub, et les calculer à chaque visite ferait tourner quatre vues.
- **Alternatives rejetées.** Une bibliothèque de placement de graphes (dépendance d'environ 1 Mo pour un écran) ; de
  nouvelles valeurs de présentation dans l'ontologie `view` (reporté au lot 2, voir le brief 8.8).
- **Conséquence.** Les comptes du changement diffèrent de la maquette (91 méthodes appelantes au lieu de 123 : la vue
  suit les appels seulement), ce que dit la ligne de provenance. Détail : `docs/VIEWS-BRIEF.md`, section 8.

## 32.31 La construction du lot 1 des vues : ce que les agents ont tranché (22 décembre, attention)

- **Décision (l'écran Vues).** Chaque carte dit sur quoi la vue s'ouvre en mots qui tiennent sur tout hub (« le point
  d'entrée qui appelle le plus », « la table la plus atteinte ») : afficher le vrai sujet ferait tourner les quatre
  vues à chaque visite. Une carte est grisée d'abord parce qu'un graphe manque, ensuite parce qu'une vue manque : mettre
  le hub à jour n'apporte pas un graphe.
- **Décision (la séquence).** Sur un monolithe, les appels vers le composant partagé sont dessinés en gris et comptés
  au niveau Composants, comptés sans être dessinés au niveau Classes ; les deux niveaux partent des mêmes lignes et
  donnent le même nombre. Au-delà de 60 appels dessinés, le reste est compté. Le sujet affiché est le dernier segment
  du point d'entrée, un nom du hub, pas un mot inventé. Au niveau Classes, les noms d'applications trop larges pour
  leur bande alternent sur deux lignes ; aucun nom n'est raccourci.
- **Décision (la carte).** Sur un monolithe où plus de la moitié des composants s'appellent en boucle, ils sont posés
  sur deux rangées, le composant partagé en socle ; en « Tous », deux composants qui s'appellent l'un l'autre sont
  reliés par un seul trait à deux pointes. Une vue de mission qui relie les applications de la plateforme est
  dessinée avec cette même carte ; l'ancienne vue en étages est retirée.
- **Décision (le processus et le changement).** La disposition du processus est calculée : le chemin le plus long sur
  une ligne, un détour au-dessus, les autres branches en dessous, une condition sur trois lignes au plus. Dans le
  changement, une liste qui dépasse la carte s'arrête sur « + n autres », qui ouvre la liste entière dans la fiche ;
  l'écran s'ouvre sur les requêtes qui lisent quand aucune n'écrit ; un traitement de nuit porte le nom du service
  qu'il lance, son numéro à côté.
- **Décision (le catalogue).** Le schéma est placé par règle ; dix des quinze ontologies livrées ont des positions
  fixées à la main, et une position peut aussi fixer entre quelles extrémités un lien est tracé. Les liens qui ne
  mènent qu'à la cible de repli sont comptés sous le schéma, pas tracés. Un schéma plus haut que l'écran fait défiler
  la colonne du centre, les deux autres restent en place. Les exemples de demandes à copier, retirés par erreur
  pendant la construction, ont été remis.
- **Décision (les vues livrées).** Les cinq vues qui partent d'une application lisent les applications contenues par
  le bloc standard, borné à 200 ; les six finissent par une limite de lignes. Le test serveur accepte la sous-requête
  `CALL (x) { }`, qui est une lecture ; l'appel d'une procédure reste refusé par le contrôle du plan.
- **Alternatives rejetées.** Le défilement à l'intérieur d'une carte avec une ligne coupée ; masquer des types pour
  faire tenir un grand schéma ; une disposition en cercle pour la carte du monolithe (un autre langage visuel que la
  carte par étages).
- **Conséquence.** La carte d'un monolithe n'a pas eu de maquette : c'est l'écran à juger en premier. Le niveau
  Classes de Train Ticket reste chargé à taille normale (quatre lignes d'en-tête pour 18 applications) et se lit mieux
  en plein écran. Détail : `docs/VIEWS-BRIEF.md`, section 8.

## 32.32 Les étages d'un monolithe suivent le sens des liens les plus forts (22 décembre, attention)

- **Décision (la règle).** Entre deux composants qui s'appellent l'un l'autre, seul le sens qui porte le plus de liens
  compte pour l'étage ; une boucle encore fermée perd ses liens les plus faibles jusqu'à s'ouvrir. Des liens de même
  force laissent la boucle sur un seul étage. Sur OFBiz : sept étages au lieu de deux (Finance et Production en haut,
  puis Sales orders, Catalogue and stock, Customers and suppliers, Documents and content, Technical platform en bas).
  L'écran dit la règle et combien de liens remontent (12 sur OFBiz). Les boucles restent calculées sur tous les liens.
- **Décision (l'écran).** Les nœuds sont posés exactement sur la ligne de leur étage. Un regroupement (Genre, Étages,
  Boucles) ne dessine que les applications ou les composants : leurs types s'ouvrent avec « Aucun » ou un double-clic.
  Au-delà de 24 types ouverts, les plus utilisés sont nommés d'abord, sans qu'un nom en recouvre un autre ; les noms
  gardent leur taille à l'écran, et le zoom en montre davantage.
- **Décision (« Qui appelle qui »).** La carte d'un monolithe garde ses deux rangées ; celle du haut porte les étages
  hauts, celle du bas les composants surtout appelés.
- **Pourquoi.** Neuf des dix composants d'OFBiz s'appellent en boucle : l'ancienne règle les mettait tous à l'étage 0, et
  500 types ouverts recouvraient les lignes.
- **Alternative rejetée.** Des colonnes par étage dans « Qui appelle qui » pour un monolithe : essayé à l'écran, les
  liens qui remontent sortent du cadre et la moitié de la carte reste vide.

## 32.33 Les appels C++ rattachés au mauvais programme (22 décembre, attention)

- **Constat.** Dans un dépôt de nombreux programmes C++, CodeGraph choisit la cible d'un appel par son nom, sur tout le
  dépôt. Il prend la classe d'un autre exécutable quand deux programmes ont une classe du même nom, et une classe du
  projet pour une méthode d'un framework dont les sources sont absentes. Le lien est souvent affirmé avec une confiance
  de 0,9, donc un traitement semble écrire une table que son code ne touche pas.
- **Décision.** Notre lecteur vérifie ces appels au moment de l'envoi, sans toucher à CodeGraph ni à l'ontologie. Un
  appel ne vise pas la classe d'un autre exécutable, sauf source partagée ; un appel sans objet (`Nom()`, `this->Nom()`)
  ne vise que la classe de l'appelant ou ses classes de base. La bonne cible est cherchée dans le programme, puis dans
  les bibliothèques ; sinon l'appel devient une lacune qui cite le choix de CodeGraph.
- **Pourquoi.** Les fichiers de projet (CMake, Visual Studio) disent quels fichiers forment un exécutable ou une
  bibliothèque : la règle ne dépend d'aucun nom d'application ni de dossier. Les bases d'une classe sont lues dans sa
  déclaration, car CodeGraph note aussi comme « extends » les types des membres.
- **Alternatives rejetées.** Corriger CodeGraph (outil externe) ; seulement baisser la confiance de ces liens (la vue
  montrerait encore un mauvais programme) ; choisir la seule méthode du même nom quand rien ne le justifie.
- **Conséquence.** Moins de liens, mais des liens justes. Un appel sur un objet dont la cible fausse est dans une
  bibliothèque n'est pas encore corrigé. Les makefiles ne sont pas lus. Un dépôt sans C ni C++ donne exactement le même
  résultat qu'avant (comparé sur OFBiz). Détail dans `producers/codegraph/README.md`.

## 32.34 Un programme commun à quelques traitements reste compté, « à confirmer » (22 décembre, attention)

- **Constat.** Un programme lancé par beaucoup de traitements est déjà mis à part (« programme partagé »). Un programme
  lancé par deux à neuf traitements passe sous ce seuil, alors qu'il choisit lui aussi sa branche selon son argument :
  tous ses traitements semblent écrire dans la table, quand un seul le fait peut-être.
- **Décision.** Ces traitements, et les boutons qui les demandent, restent comptés. La ligne dit « programme commun à N
  traitements, à confirmer », la fiche l'explique, la phrase du haut et les totaux disent combien sont à confirmer. Un
  traitement qui atteint aussi la table par un programme à lui, de la même façon, est certain.
- **Pourquoi.** Baisser le seuil cacherait aussi le traitement qui écrit vraiment. Deux degrés de doute restent donc
  distincts : « programme partagé », non compté ; « programme commun », compté et signalé.
- **Alternatives rejetées.** Baisser le seuil ; lire la branche choisie selon l'argument (un autre chantier).
- **Conséquence.** Un programme commun qui fait la même chose pour tous ses traitements est signalé à tort : le hub ne
  sait pas faire la différence.

## 32.36 L'Explorateur global, étapes 1 et 2 (orchestrateur, 22 décembre, attention)

**Décision.** L'Explorateur montre maintenant tous les graphes du hub, une couleur par graphe, et s'ouvre rond par rond
jusqu'à une méthode, une colonne ou une zone d'écran. Trois choix méritent l'attention :

1. *Les étages gardent les lignes de la v0.29.* Un premier essai mettait chaque boucle dans un seul bloc, sur un seul
   étage. Sur un gros monolithe, presque tout tenait dans une boucle et la carte n'avait plus que quelques étages. Chaque
   élément garde donc son étage, dans le sens des liens les plus forts. Les membres d'une boucle sont cerclés de rouge
   et une phrase dit qu'ils dépendent les uns des autres. « Boucles » montre toujours les boucles entières.
2. *Tout se calcule à l'écran, à partir de vues enregistrées.* Aucune adresse nouvelle sur le serveur, aucun
   résultat stocké.
3. *Les étages et les boucles se calculent sur tous les éléments du niveau*, avant que « Largeur » n'en retire. Un
   élément non dessiné compte donc toujours, et « + n autres » n'est jamais compté comme un élément.

4. *Rien n'est calculé sur une partie des liens.* Tant qu'une lecture manque, la carte garde ses ronds mais n'affiche ni
   étage, ni boucle, ni famille, ni total. Elle dit ce qui manque.
5. *Les héritages du C++ sont affichés comme le graphe les donne.* Le lecteur de code les prend maintenant dans la
   déclaration de la classe (32.38). Un graphe lu avant en montre trop : il faut relire le code.
6. *Le fil compte des éléments, pas des méthodes.* Une classe dont trois méthodes lisent une table est un seul voisin.
   L'écran du changement, lui, compte les méthodes : les deux nombres diffèrent donc, sans se contredire. Le fil compte
   aussi ce qui n'utilise qu'une colonne de la table, et le dit.
7. *Le troisième pas n'est plus proposé au-dessus de 500 voisins à deux pas.* Au-delà, il atteint presque toute
   l'application et n'apprend plus rien. L'écran dit pourquoi. La limite est la même partout.
8. *Un programme partagé ne prouve rien, ni sur la carte ni dans le fil.* Quand beaucoup de traitements lancent le même
   programme, il choisit son travail selon celui qui l'appelle. Ce qui ne passe que par lui est montré à part,
   « Seulement par un programme partagé, à confirmer », hors de tous les totaux, comme dans « Ce qu'un changement
   touche ». La règle est la même : au moins dix traitements, et un sur dix. Une vue enregistrée ne peut pas en appeler
   une autre : le texte de la règle est donc écrit dans quatre vues, et un test échoue dès qu'il diffère. L'autre
   solution, une règle unique dans le serveur, ajoutait un mécanisme au noyau.
9. *La recherche montre cinq noms par graphe, puis « Voir plus » en ajoute vingt à la fois.* Le total est toujours dit.
10. *« Tout voir » pose un point par élément, à une place fixe.* La place ne dépend que des nombres d'éléments : elle est
   la même à chaque ouverture et ne bouge pas quand les liens ou les noms arrivent. Au-dessus de 200 000 éléments, un
   point en vaut plusieurs et la légende le dit. Un point n'a de lien dessiné que s'il est choisi. Les réglages qui n'y
   ont pas d'effet (Profondeur, Largeur, Regrouper, Liens) restent visibles, grisés, avec la raison au survol.
11. *Rien de la base de données ne manque plus au compte.* Une routine que seul le corps d'un package contient compte
   sur le package ; un synonyme dont la cible n'est pas dans le hub est un élément à lui seul. Avant, ni la carte ni ses
   liens ne les montraient.

**Pourquoi.** Des étages par bloc étaient exacts mais illisibles. Le calcul à l'écran suffit, même sur un gros
monolithe : les ronds arrivent d'abord, les liens ensuite.

**Alternatives rejetées.** Une adresse dédiée sur le serveur (un mécanisme de plus, sans gain mesuré) ; des résultats
calculés à l'avance (à rafraîchir à chaque relecture) ; un réglage par application.

**Conséquence.** Les étages peuvent différer un peu de ceux de la v0.29, car les autres graphes y prennent place. Un hub
installé doit recevoir six vues : sans `map_elements`, `map_links` et `map_members`, la carte est vide ou incomplète ;
sans `map_search`, la recherche échoue ; sans `map_thread`, le fil d'une méthode ou d'une colonne ne se lit pas ;
sans `map_points`, « Tout voir » montre ses points mais la recherche y allume des éléments entiers, et l'écran le dit.

## 32.37 Les scripts SQL sont rejoués : ce qu'ils suppriment disparaît (22 décembre, attention)

- **Constat.** Le lecteur Oracle notait une suppression comme une simple mention. Une table créée par un script puis
  supprimée par un autre restait dans le hub comme si elle existait encore ; une colonne supprimée aussi.
- **Décision (l'ordre).** Une suppression ne s'applique que si quelque chose dit qu'elle vient après la création : la
  ligne dans un même fichier, un script qui lance les deux, un numéro de version, une numérotation. L'ordre
  alphabétique des chemins n'est jamais utilisé. Un objet supprimé puis recréé existe.
- **Décision (le doute).** Sans ordre connu, l'objet reste, et le lien du script porte une lacune qui cite les deux
  endroits. Un fichier qui porte le nom de l'objet dit ce qu'il est aujourd'hui : un autre script ne l'efface pas.
- **Décision (les graphes à relire).** Quand le schéma définit un nom que le code gardait comme inconnu, le lecteur dit
  quels graphes relire, à la fin de l'envoi ou avec la commande `check`. C'est un message, pas un mécanisme du noyau.
- **Pourquoi.** Retirer à tort un objet qui existe est plus grave que d'en garder un de trop : le doute se voit, un
  objet absent ne se voit pas.
- **Alternatives rejetées.** Suivre l'ordre des chemins ; laisser un vieux script effacer un fichier de définition ;
  relancer seul la lecture des autres graphes.
- **Conséquence.** Un objet encore utilisé par du code après sa suppression apparaît comme manquant, avec le script qui
  l'a supprimé. Détail : `docs/READER-REPLAY-BRIEF.md` et `producers/database/README.md`.

## 32.38 L'héritage et les appels C++ lus dans les déclarations (23 décembre, attention)

- **Constat.** CodeGraph note comme « hérite de » le type de chaque donnée d'une classe : beaucoup de ces liens ne sont
  pas de l'héritage. Pour un appel sur un objet, il devine la classe de l'objet ; quand la méthode vient d'une classe
  mère, il prend une classe quelconque qui a une méthode du même nom, ou laisse l'appel sans cible.
- **Décision.** Les classes mères sont lues dans la déclaration de la classe. Les faux liens d'héritage deviennent « fait
  référence à », car la dépendance existe. Pour un appel, la classe de l'objet est lue dans sa déclaration, puis la
  méthode est cherchée dans cette classe, puis dans ses mères, de la plus proche à la plus lointaine. Trouvée : lien
  affirmé. Pas trouvée, classe inconnue ou plusieurs candidates : hypothèse.
- **Pourquoi.** La déclaration est un fait du code, le nom seul n'en est pas un. La règle des fichiers de projet (32.33)
  reste au-dessus : une cible dans un autre exécutable n'est jamais retenue.
- **Alternatives rejetées.** Un vrai compilateur C++ (clang) : il demande que le projet compile, ce qu'un consultant n'a
  pas sur son poste. Supprimer les faux liens d'héritage : on perdrait une dépendance réelle. Affirmer l'unique méthode
  du même nom : c'est l'erreur corrigée ici.
- **Conséquence.** L'ontologie et le serveur ne changent pas. La lecture du C++ dure plus longtemps. Un
  appel virtuel mène à la méthode de la classe déclarée, pas à celles des classes filles. Le code doit être indexé de
  nouveau pour retrouver les classes dont l'en-tête contient une condition du préprocesseur. Détail dans
  `producers/codegraph/README.md`.

## 32.39 La table d'un appel est celle de l'objet appelé (23 décembre, attention)

- **Constat.** Une classe d'accès écrit parfois ses propres méthodes de lecture, qui passent le nom de leur table à une
  recherche ou à un objet « requête ». Le lecteur n'y voyait aucune table et l'appel ne donnait aucun lien. Une table
  d'archive, dont la classe hérite de ces méthodes, pouvait ainsi paraître inutilisée.
- **Décision.** Une seule règle : la table vient de la classe de l'objet appelé, lue dans sa déclaration, puis dans ses
  mères. L'opération est celle de la recherche qui reçoit la table. La classe d'un objet « requête » se déclare dans
  `CPP_SEARCH_METHODS`, comme les autres conventions de l'application.
- **Pourquoi.** La même méthode lit la table courante ou l'archive selon l'objet. Le lien propre de la méthode est donc une
  hypothèse dès qu'une classe fille a une autre table : ce sont ses appels qui disent laquelle.
- **Alternatives rejetées.** Relier la méthode à toutes les tables possibles (chaque appel semblerait les toucher
  toutes) ; deviner l'opération d'un appel inconnu (il est compté comme non lu).
- **Conséquence.** Une table par défaut que l'appelant peut remplacer devient une hypothèse. L'ontologie et le serveur ne
  changent pas. Il faut relire les accès aux données, puis les chemins des écrans aux tables. Détail dans
  `producers/data-access/README.md`.

## 32.40 Seule la clé de l'opérateur voit les clés (23 décembre, attention)

- **Constat.** N'importe quelle clé pouvait lire la liste des clés, avec leurs droits et leur dernier usage.
- **Décision.** Le hub ne donne la liste qu'à la personne qui gère les clés. Les autres voient qui les gère, leur propre
  nom et leurs propres droits. Une clé créée sur le hub peut recevoir une nouvelle valeur : elle est montrée une fois, et
  l'ancienne cesse aussitôt.
- **Pourquoi.** Demande de Ronan. Le refus est fait par le serveur : cacher la liste à l'écran ne suffirait pas.
- **Alternatives rejetées.** Montrer une valeur existante : le hub n'en garde que l'empreinte. Remplacer à l'écran une
  clé déclarée à l'installation : elle vit dans la configuration du hub.
- **Conséquence.** L'historique des remplacements est dans un fichier à part, à côté de celui des clés. On peut donc
  revenir à la version précédente du hub sans toucher aux clés : la dernière valeur donnée continue de servir.

## 32.41 Un agent essaie sa vue avant de la proposer, et les colonnes choisissent le dessin (24 décembre, attention)

- **Constat.** Une vue ne tournait qu'une fois approuvée : chaque correction coûtait une relecture. Et une vue écrite par
  un agent s'affichait en tableau, même quand elle répondait à la même question qu'un écran fini.
- **Décision.** `run_view` accepte un brouillon : mêmes contrôles et mêmes limites qu'une vue enregistrée, rien n'est
  gardé. Il faut une clé qui a le droit de proposer, et le brouillon ne lit que ce que la couche de lecture décrit. Pour
  le dessin, l'écran regarde les colonnes que rend la vue, jamais son nom. La première forme ouverte ainsi est « Ce que
  touche un écran ou un traitement ».
- **Pourquoi.** Personne n'a relu un brouillon : une clé qui lit seulement ne doit pas obtenir par lui une lecture libre.
  Les colonnes évitent de changer l'ontologie des vues.
- **Alternatives rejetées.** Une opération de plus pour l'essai. Une valeur nouvelle dans la vue pour nommer sa forme :
  les hubs déjà installés gardent la version d'ontologie de leur graphe de vues et ne pourraient pas la recevoir sans
  toucher au noyau.
- **Conséquence.** Les vues existantes gardent leur affichage. Les dessins « Séquence », « Processus » et « Ce qu'un
  changement touche » restent liés à leurs vues livrées : chacun a son propre choix de départ.
