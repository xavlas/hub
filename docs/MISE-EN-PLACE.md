# Mettre en place un cas d'usage chez un client

> **Historique.** Conservé comme trace des premières versions de terrain ; il n'est plus livré dans le zip et les skills ne s'y réfèrent plus. Le guidage actuel est dans `skills/`.

État au 2 décembre 2026, hub `v0.25`. Ce document est en français, comme `USE-CASES.md`, dont il est la version courte :
pour chacun des cinq cas d'usage du démonstrateur, ce qui est prêt et ce qui reste à écrire, en quatre lignes. Le détail
(graphes, entrées, mesures, difficultés) reste dans `USE-CASES.md`. Il ne contient ni nom de client ni donnée de
mission ; la première mission y est citée comme « la mission ».

## Le plan, le même pour tous les cas

KanopAI est un serveur central qui garde une information reliée et notée, avec un catalogue d'ontologies prêtes à
l'emploi. Mettre en place un cas d'usage chez un client tient en quatre étapes.

| Étape | Ce qu'on fait | Ordre de grandeur |
|---|---|---|
| 1. Installer le hub | Décompresser le zip, lancer `kanopai start --open`, déclarer l'application (`kanopai app add`), brancher l'agent (`kanopai skills install`). | Quelques minutes, sans conteneur ni réseau. |
| 2. Choisir les ontologies | Celles du catalogue sont livrées avec le hub. Une ontologie qui manque est un fichier : on la propose, on la décide et on la publie sur place (skill `kanopai-adapt`). | 30 minutes à 1 h 30 par ontologie en mission. |
| 3. Créer les connecteurs | Un connecteur par source et par technologie. Le hub fournit des connecteurs de référence pour le code, les écrans, l'accès aux données et les bases : on les adapte, ou on en écrit un avec `PRODUCER-GUIDE.md`. | De quelques heures à quelques jours ; environ 20 heures en mission pour un premier code réel. |
| 4. Poser la question, produire le livrable | Une vue stockée répond à la question ; un skill écrit le livrable à partir de la vue. | Prêt, ou une vue et un skill à écrire. |

Trois règles valent pour tout connecteur, fourni ou écrit sur place :

- il déclare la preuve qu'il a réellement (fichier et ligne, document et section) : c'est elle qui fixe le niveau de
  confiance ;
- ce qu'il ne sait pas relier, il le déclare comme un trou, avec sa raison ; la vue `unread_material` liste ensuite ce
  que le hub n'a pas lu et la prochaine source à brancher ;
- ce qui est écrit sur place est noté dans le journal de terrain et revient au catalogue du produit.

Les états utilisés dans les fiches :

| État | Ce qu'il veut dire |
|---|---|
| **prêt** | livré avec le hub, déjà joué |
| **référence fournie** | un connecteur livré avec le hub, à adapter aux technologies du client |
| **à reprendre** | écrit en mission, pas encore au catalogue du produit |
| **à écrire** | n'existe pas |

## Vue d'ensemble

| Cas | 2. Ontologies | 3. Connecteurs | 4. Question et livrable |
|---|---|---|---|
| 1 · Une règle de gestion change | prêt | référence fournie | prêt |
| 2 · Une vulnérabilité publiée | deux à écrire | trois à écrire | à écrire |
| 3 · Du clic aux données | prêt sur un dépôt ; deux à reprendre, un lien à écrire | référence fournie ; un à reprendre, un à écrire entre dépôts | vues prêtes ; livrable à écrire |
| 4 · La documentation tirée du code | prêt | référence fournie | vues prêtes ; skill à écrire |
| 5 · Le savoir à reconstruire | une à écrire | un à écrire | vues à écrire ; atelier prêt |

---

## Cas 1 · Une règle de gestion change

| Étape | Élément | État |
|---|---|---|
| 1. Installer le hub | | prêt |
| 2. Ontologies | les règles et les exigences (`functional`) | prêt |
| | le code (`technical`), les écrans (`web_ui`), l'accès aux données (`data_access`), les bases (`database`), le moteur de transactions (`transaction_engine`) | prêt |
| | les parcours (`process`) | prêt |
| 3. Connecteurs | le code, les écrans, l'accès aux données, les bases | référence fournie |
| | les règles : un agent, en deux passes vérifiées, depuis les spécifications et le code | référence fournie |
| | les parcours : un agent, puis un atelier (skills `kanopai-process`, `kanopai-workshop`) | référence fournie |
| 4. Question et livrable | « que touche cette règle ? » : vues `rule_perimeter` et `rule_map` | prêt |
| | l'analyse d'impact, le schéma des dépendances, le cahier de tests : skill `kanopai-impact` | prêt |

- **Ce qu'on sait faire aujourd'hui.** Le cas entier sur un dépôt et sur une application (application d'essai, OFBiz). En
  mission, plusieurs centaines de règles sont reliées au code ; l'analyse d'impact elle-même n'y a pas été jouée.
- **Ce qui reste difficile.** Détecter les règles coûte des passes d'agent : quelques centaines de milliers de tokens
  par parcours, et la première passe en manque près de la moitié.
- **Aux trois échelles.** Un dépôt et une application : prêt. Le SI : il faut la carte des applications (à reprendre,
  voir le cas 3) et un second niveau d'emboîtement dans le moteur.

## Cas 2 · Une vulnérabilité publiée

| Étape | Élément | État |
|---|---|---|
| 1. Installer le hub | | prêt |
| 2. Ontologies | le code (`technical`) | prêt |
| | les dépendances : modules, bibliothèques, versions, qui déclare quoi | à écrire |
| | les avis publiés : versions touchées, version corrigée | à écrire |
| 3. Connecteurs | le code | référence fournie |
| | les fichiers de build, ou l'inventaire des composants si le client en produit un | à écrire |
| | la base publique des vulnérabilités, apportée en fichier sur un poste fermé | à écrire |
| | le lien « ce fichier utilise cette bibliothèque », tiré des imports déjà dans le hub | à écrire |
| 4. Question et livrable | « quoi retester ? » : une vue qui remonte de la méthode à l'écran et au parcours | à écrire |
| | l'analyse d'exposition, la note pour le RSSI, le plan de remédiation | à écrire |

- **Ce qu'on sait faire aujourd'hui.** Rien de ce cas. La matière première est là : le graphe du code contient déjà les
  imports et les appels vers les bibliothèques.
- **Ce qui reste difficile.** Prouver que la fonction vulnérable est réellement appelée : les avis publiés la nomment
  rarement, et les appels vers les bibliothèques sont aujourd'hui des trous (en mission, environ 13 000 résolus sur
  116 000). Les dépendances indirectes demandent l'arbre résolu, donc un environnement de build.
- **Aux trois échelles.** Un dépôt : les fichiers qui utilisent la bibliothèque. Une application : s'appuie sur les
  chaînes du cas 3. Le SI : il faut savoir ce qui est exposé à l'extérieur, donc le référentiel applicatif du client.

## Cas 3 · Du clic aux données

| Étape | Élément | État |
|---|---|---|
| 1. Installer le hub | | prêt |
| 2. Ontologies | le code, les écrans, l'accès aux données, les bases, le moteur de transactions | prêt |
| | les points de départ hors écran : batchs, tâches planifiées (`batch`) | à reprendre |
| | la carte des applications et de leurs échanges (`landscape`) | à reprendre |
| | le lien « appelle un service distant », d'un dépôt à l'autre | à écrire |
| 3. Connecteurs | le code, les écrans, l'accès aux données, les bases | référence fournie |
| | les batchs et les tâches planifiées : un petit lecteur, écrit en 30 minutes en mission | à reprendre |
| | la configuration des clients de services, pour suivre un appel du front au BFF puis aux services | à écrire |
| 4. Question et livrable | « que déclenche cette action, jusqu'aux tables ? » : vues `task_code_paths`, `application_layers`, `datum_whereabouts` | prêt |
| | le schéma de la chaîne, en Mermaid depuis une vue | prêt |
| | le guide de diagnostic, le contrat d'interface | à écrire |

- **Ce qu'on sait faire aujourd'hui.** La chaîne écran, point d'entrée, méthode, requête, table, au fichier et à la
  ligne, sur un dépôt. En mission, après adaptation : 99 % des appels, 98 % des implémentations et 94 à 100 % des accès
  aux tables retrouvés face à l'outil d'analyse du client.
- **Ce qui reste difficile.** Les connecteurs de référence ne suffisent pas à la première lecture d'un vrai code : il a
  fallu environ 20 heures d'adaptation en mission. Le front écrit en JavaScript est le maillon le plus faible.
- **Aux trois échelles.** Un dépôt : prêt. Une application sur plusieurs dépôts : il manque le saut d'un dépôt à
  l'autre. Le SI : la carte existe sur le hub de la mission (7 applications, 23 liens), pas encore dans le produit.

## Cas 4 · La documentation tirée du code

| Étape | Élément | État |
|---|---|---|
| 1. Installer le hub | | prêt |
| 2. Ontologies | celles des cas 1 et 3 ; les documents de spécification et leurs parties sont dans `functional` | prêt |
| 3. Connecteurs | ceux des cas 1 et 3 | référence fournie |
| 4. Question et livrable | « comment marche ce parcours ? » : les vues des cas 1 et 3, et `process_bpmn` pour le dessin | prêt |
| | le document d'un parcours ou d'une application, chaque phrase avec sa source | skill à écrire |
| | « qu'est-ce qui a changé depuis la dernière version ? » | à écrire, dans le moteur |

- **Ce qu'on sait faire aujourd'hui.** Les supports d'atelier sont déjà assemblés depuis des vues. En mission, un agent
  a décrit un parcours à l'aveugle à partir du hub en 12 minutes et a retrouvé les 7 étapes de l'outil du client.
- **Ce qui reste difficile.** « Tenue à jour » est faux aujourd'hui : après une relecture du code, le hub signale ce qui
  a disparu, pas ce qui a changé, et il efface les corrections faites sur place.
- **Aux trois échelles.** Un dépôt et une application : il manque le skill d'assemblage. Le SI : la fiche de chaque
  application demande la carte des applications (à reprendre).

## Cas 5 · Le savoir à reconstruire

| Étape | Élément | État |
|---|---|---|
| 1. Installer le hub | | prêt |
| 2. Ontologies | le code, les parcours, les règles, les documents de spécification | prêt |
| | les contributions : qui a modifié quoi, combien de fois, de quand à quand | à écrire |
| 3. Connecteurs | le code et la documentation existante (lue par un agent) | référence fournie |
| | l'historique git, avec des pseudonymes à la place des noms | à écrire |
| 4. Question et livrable | « quelles parties documenter d'abord ? » : une vue de fragilité, une vue de couverture | à écrire |
| | l'atelier avec les équipes : questions, séance, réponses versées au hub (skill `kanopai-workshop`) | prêt |
| | la feuille de route documentaire, le guide d'arrivée | à écrire |

- **Ce qu'on sait faire aujourd'hui.** L'atelier, de la préparation des questions aux réponses versées comme preuves.
  Rien sur l'historique.
- **Ce qui reste difficile.** Ce cas touche des données personnelles : accord du délégué à la protection des données, et
  pseudonymes dès le connecteur. Un dépôt reçu en archive n'a pas d'historique ; un historique migré d'une forge à
  l'autre a souvent perdu ses auteurs.
- **Aux trois échelles.** Les trois dépendent du connecteur de l'historique. Le SI demande en plus la carte des
  applications.

---

## Ce que le moteur ne fait pas encore

Trois limites touchent plusieurs cas ; elles sont détaillées dans `USE-CASES.md`, section 1.

| Limite | Cas touchés |
|---|---|
| Une relecture du code efface les corrections faites sur place | tous, dès la première mise à jour |
| Le hub dit ce qui a disparu, pas ce qui a changé | 1 et 4 |
| Un seul niveau d'emboîtement : une plateforme et ses applications | l'échelle du SI de tous les cas |
