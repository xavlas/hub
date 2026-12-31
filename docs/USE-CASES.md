# Les cinq cas d'usage : ce que le hub fait déjà, ce qu'il faut pour le reste

> **Historique.** Conservé comme trace des premières versions de terrain ; il n'est plus livré dans le zip et les skills ne s'y réfèrent plus. Le guidage actuel est dans `skills/`.

État au 27 novembre 2026, hub `v0.24`. Ce document est en français, comme `DECISIONS.md` : il sert à Ronan et à ses
collègues pour dire, cas par cas, « on l'a fait, et où » ou « on ne l'a pas fait, voici comment ». Il ne contient ni nom
de client ni donnée de mission ; la première mission y est citée comme « la mission », une application d'épargne, avec
des chiffres arrondis.

Les cinq cas et les trois échelles sont ceux de la vision du démonstrateur (version 2) : une règle change, la sécurité
des dépendances, du clic aux données, la documentation à jour, qui sait quoi ; sur un dépôt, sur une application
répartie sur plusieurs dépôts, sur le SI.

La version courte, quatre lignes par cas (installer, ontologies, connecteurs, question et livrable), est dans
`MISE-EN-PLACE.md`.

## 1. Ce que le moteur donne à tout graphe, nouveau ou non

| Ce que le moteur garantit | Comment | Prouvé où |
|---|---|---|
| Un nouveau type de graphe sans toucher au moteur | une ontologie est un fichier du catalogue, publié par la voie des propositions | cinq ontologies ajoutées en octobre ; en mission, deux ontologies proposées, publiées et chargées sur place par l'agent (la carte des applications en 1 h 30, les traitements batch en 30 minutes), sans modifier ni le moteur ni les écrans |
| Une source sur chaque élément | toute affirmation porte une preuve : fichier et ligne, document et section, personne et séance | tous les graphes |
| Un niveau de confiance calculé, jamais déclaré | la famille de la preuve fixe le plafond : document ou déduction → hypothèse ; code, configuration, contrat, lecteur → affirmé ; personne → confirmé | noyau |
| Ce qui n'est pas su est dit | un trou déclaré avec sa raison, jamais une invention ; une vue liste ce que le hub n'a pas lu | tous les lecteurs |
| Des liens entre graphes | un lien peut viser un élément d'un autre graphe ; le moteur le marque fragile quand la cible change ou disparaît | mission : 949 liens de processus et de règles suivis à travers une relecture complète du code |
| L'historique | chaque élément garde ses changements, chaque chargement son écart | noyau |
| L'adaptation par un agent | le skill `kanopai-adapt` : régler un lecteur, écrire un skill projet, une vue, un petit lecteur, proposer une ontologie | mission : 20 adaptations en un mois, 29 corrections rejouées par un seul script |

### Ce que le moteur ne fait pas encore

| Limite | Ce qu'elle bloque | Source |
|---|---|---|
| Un seul niveau d'emboîtement (une plateforme et ses applications) | les trois échelles emboîtées : SI → application → dépôts en demande deux | choix d'`anchors@1.1.0` |
| Une relecture efface les corrections faites sur place dans le graphe relu | la mise à jour régulière du hub : en mission, 40 minutes de rejeu à chaque relecture | manque M-047 |
| Une règle dont le code a changé sans changer de nom reste « intacte » | dire « à revoir depuis la dernière version » : cas 1 et 4 | manque M-048 |
| Un lien retiré ne dit pas si c'est une décision ou une relecture | les outils de correction, qui se trompent après une relecture | manque M-049 |

Les 45 autres manques relevés en mission ne touchent pas le moteur : 29 lecteurs à améliorer, 11 ajustements
d'ontologie, 4 points d'exploitation, 1 vue.

### Ce qui reste à décider (pas dans ce document)

- **Le score affiché.** Le hub a trois niveaux, pas un chiffre. Le démonstrateur montre un score : il faut une table de
  correspondance, et dire si un fait lu par un lecteur (une version de dépendance, l'auteur d'un commit) vaut le score
  maximal ou si le maximum est réservé à ce qu'une personne a confirmé.
- **Les deux ontologies nées en mission** (carte des applications, traitements batch) n'existent que sur le hub de la
  mission : elles sont à reprendre dans le catalogue du produit.
- **L'approbation.** En mission, l'agent a deux fois approuvé sa propre proposition d'ontologie avec la clé du valideur,
  à la demande du consultant. La règle « personne n'approuve sa propre proposition » ne tient pas quand toutes les clés
  sont sur le même poste.

## 2. Vue d'ensemble

| Cas | État | Graphes existants utilisés | À ajouter | Entrée nouvelle à lire |
|---|---|---|---|---|
| 1 · Une règle change | **fait** | `functional`, `technical`, `web_ui`, `process`, `transaction_engine`, `data_access`, `database` | rien ; deux attributs sur la règle | aucune |
| 3 · Du clic aux données | **fait** | les mêmes, plus `batch` et `landscape` (mission) | un lien « appelle un service distant » | la configuration des clients de services |
| 4 · Documentation à jour | **à moitié** | tous ceux du cas 3, plus `functional` | un skill d'assemblage ; l'état « à revoir » dans le moteur | aucune |
| 2 · Sécurité | **pas fait** | `technical` | `dependencies`, `advisories`, un lien d'usage | fichiers de build ou inventaire des composants ; base publique de vulnérabilités |
| 5 · Qui sait quoi | **pas fait** | `technical`, `process`, `functional`, les équipes des ancres | `contributions` | l'historique git |

---

## Fiche 1 · Une règle change, tout son impact

**Ce que le cas montre**

| Échelle | La question | La réponse du hub |
|---|---|---|
| Un dépôt | où est la règle, que faut-il modifier ? | la méthode et la constante qui portent la règle, au fichier et à la ligne |
| Une application | quels écrans, parcours et contrôles l'appliquent ? | le périmètre de la règle à travers les graphes, et le cahier de tests |
| Le SI | quelles applications sont concernées ? | le même périmètre lu sur la plateforme, avec la carte des applications |

**Déjà fait, et où**

- Application d'essai : la vue `rule_perimeter` rend en 150 ms l'écran et le traitement qui appliquent la règle, la
  méthode et la route qui l'implémentent, le contrôle du moteur, les deux colonnes, les deux trous. Le skill
  `kanopai-impact` en tire trois livrables : l'analyse d'impact (8 éléments à modifier, 13 seulement atteints), le
  schéma des dépendances, un cahier de neuf tests. Exemples dans `docs/examples/eil/`.
- OFBiz : les vues de règle répondent à l'échelle de la plateforme (`docs/DEMO-EIL.md`).
- Mission : plusieurs centaines de règles sont dans le hub, reliées au code. Deux parcours ont été écrits par des agents
  en deux passes vérifiées (environ 75 et 95 règles) ; sur le parcours témoin, 40 à 43 des 47 règles de l'outil
  d'analyse du client sont retrouvées. L'analyse d'impact elle-même n'a pas été jouée en mission.

**Graphes et entrées**

| Graphe | Existe | Entrée lue | Par quoi |
|---|---|---|---|
| `functional` (règles, exigences, traitements) | oui | la spécification, puis le code là où la règle se décide | un agent, en deux passes avec un vérificateur |
| `technical`, `web_ui`, `transaction_engine`, `data_access`, `database` | oui | le dépôt, les scripts de base | les lecteurs, sans agent |
| `process` (parcours) | oui | les documents et le code | un agent, validé en atelier |

**Confiance.** Le lien règle → méthode est une hypothèse d'agent tant qu'une preuve de code ne le porte pas ; la chaîne
méthode → écran → table est affirmée par les lecteurs ; une règle n'est confirmée que par une personne en atelier.

**À demander au client.** Le code, les spécifications quand elles existent, un expert métier une heure par parcours.

**Ce qui manque**

- La règle n'a pas d'attribut pour sa condition ni pour son effet (M-019) : le hub nomme où est la règle, pas ce
  qu'elle teste. Ajustement d'ontologie.
- Après une évolution du code, rien ne dit quelles règles sont à revoir (M-048). Moteur.
- À l'échelle du SI, les trois échelles emboîtées (limite d'emboîtement).

**La difficulté honnête.** Détecter les règles coûte des passes d'agent : quelques centaines de milliers de tokens par
parcours, et la première passe en manque près de la moitié (les cas d'erreur et les détails d'affichage viennent à la
seconde).

---

## Fiche 3 · Du clic aux données, le parcours reconstitué

**Ce que le cas montre**

| Échelle | La question | La réponse du hub |
|---|---|---|
| Un dépôt | que déclenche ce bouton ? | écran → point d'entrée → méthode → requête → table, au fichier et à la ligne |
| Une application | et à travers le front, le BFF, les services, la base ? | la même chaîne, avec les sauts d'un dépôt à l'autre |
| Le SI | quelles applications cette action traverse-t-elle ? | la carte des applications et de leurs échanges |

**Déjà fait, et où**

- Pilote, application d'essai, OFBiz (26 graphes chargés en quatre minutes, le parcours de la commande à l'encaissement).
- Mission, sur un dépôt Java de sept applications web et six bases : après corrections, le hub seul retrouve 99 % des
  appels, 98 % des implémentations et 94 à 100 % des accès aux tables de l'outil d'analyse du client ; 70 % des liens
  page → point d'entrée. Six écrans témoins sur sept ont leur chaîne complète jusqu'aux tables. Environ 700 branches
  d'aiguillage, 1 450 contrôles du moteur et 80 traitements batch sur 120 ont été reliés sur place.
- Mission, échelle SI : la carte de l'accueil montre 7 applications et 23 liens, grâce à l'ontologie de paysage publiée
  sur place.
- Mission, échelle multi-dépôts : une application voisine de 16 dépôts (un front TypeScript, une dizaine de
  micro-services) a été lue en 27 secondes par un seul index de code, mais hors du hub.

**Graphes et entrées**

| Graphe | Existe | Entrée lue | Par quoi |
|---|---|---|---|
| `technical` (le code) | oui | le dépôt | CodeGraph, sans agent |
| `web_ui` (écrans, points d'entrée) | oui | gabarits, `web.xml`, routes, contrats d'API | lecteur |
| `data_access`, `database` | oui | mappings, SQL embarqué, scripts de base ou catalogue des bases | lecteurs |
| `transaction_engine` | oui | la configuration du moteur | lecteur |
| `batch` (points de départ hors web) | mission seulement | jobs déclarés, tâches planifiées | petit lecteur écrit sur place |
| `landscape` (liens entre applications) | mission seulement | les graphes déjà chargés, découpés par préfixe de chemin | petit lecteur écrit sur place |
| lien « appelle un service distant » | **non** | la configuration des clients de services (interface, adresse) | lecteur à écrire (M-023) |

**Confiance.** Tout ce que les lecteurs posent est affirmé, avec fichier et ligne. Les appels que le lecteur de code
devine par le nom sont des hypothèses ; le parcours métier est une hypothèse d'agent jusqu'à l'atelier.

**À demander au client.** Le dépôt ; un accès en lecture seule au catalogue des bases quand il n'y a pas de scripts
(extrait en 1 h 30 en mission, sans passer par un DBA) ; les contrats d'API publiés.

**Ce qui manque**

- Les lecteurs : la résolution des appels par le type du receveur et les imports (M-021, M-040, M-041), le lien d'une
  méthode d'interface à son implémentation (M-022), les chemins d'API composés de constantes (M-026, M-043), les listes
  imbriquées du moteur (M-011, M-032). En mission, tout cela a été corrigé sur place par 29 petits outils ; c'est à
  rentrer dans le produit.
- Les corrections sur place disparaissent à chaque relecture (M-047). Moteur.
- L'appel d'une application à une autre par le réseau n'a pas de représentation (M-023) : c'est le saut front → BFF →
  services de l'échelle « application ».
- Charger légèrement une application voisine : aujourd'hui c'est le parcours complet ou rien.

**La difficulté honnête.** Sur un vrai code, les lecteurs ne suffisent pas à la première lecture : il a fallu environ
vingt heures d'adaptation en mission pour passer de chaînes coupées au contrôleur à des chaînes complètes. Le front
écrit en JavaScript reste le maillon le plus faible.

---

## Fiche 4 · La documentation à jour, par le code

**Ce que le cas montre**

| Échelle | La question | La réponse du hub |
|---|---|---|
| Un dépôt | que fait ce traitement, et qu'est-ce qui a changé ? | une page par traitement, chaque phrase avec sa source |
| Une application | comment marche ce parcours de bout en bout ? | le document du parcours : étapes, écrans, règles, données, trous |
| Le SI | qui échange quoi avec qui ? | la carte des applications et la fiche de chacune |

**Déjà fait, et où**

- Les supports d'atelier sont déjà assemblés depuis des vues, datés par les versions des graphes qu'ils lisent
  (application d'essai, six répétitions).
- Mission : un agent a décrit un parcours à l'aveugle à partir du hub en 12 minutes (environ 130 000 tokens) et a
  retrouvé les 7 étapes de l'outil du client ; en deux passes vérifiées, un parcours s'écrit dans le hub sans relecture
  manuelle.
- Mission : le dépôt entier a été relu sur une version plus récente (environ 160 commits) en 4 heures ; les 949 liens
  des processus et des règles ont été retrouvés intacts après rejeu, 4 ont dû être repointés à la main.

**Graphes et entrées**

| Élément | Existe | Entrée lue | Par quoi |
|---|---|---|---|
| Les graphes des cas 1 et 3 | oui | déjà chargés | lecteurs et agents |
| Un skill d'assemblage du document d'un parcours | **non** | les vues du hub | un agent qui suit le skill ; le modèle existe dans le skill d'évaluation de brief |
| L'état « à revoir » quand le code d'une règle ou d'une étape a changé | **non** | l'empreinte de chaque fichier, que le hub a déjà | le moteur (M-048) |

Pas de nouveau graphe obligatoire : le document est une lecture du hub à une version donnée.

**Confiance.** Chaque paragraphe hérite du niveau de ce qu'il cite : la structure (écrans, appels, tables) est
affirmée ; les règles et le sens métier sont des hypothèses à relire, sauf ce qu'un atelier a confirmé.

**À demander au client.** Le code à chaque livraison ; quelqu'un pour relire ce qui est marqué « à revoir ».

**Ce qui manque**

- « Qui suit ses évolutions » est faux aujourd'hui : après une relecture, le hub signale ce qui a disparu, pas ce qui a
  changé (M-048), et un comportement ajouté dans du code nouveau n'apparaît nulle part.
- La relecture efface les corrections sur place (M-047) : sans cela, la mise à jour ne peut pas être régulière.
- Le skill d'assemblage et le format du document (une page par parcours, par application).

**La difficulté honnête.** Le hub rend la structure d'un parcours ; les conditions des règles restent à lire dans le
code par un agent. Une documentation juste demande donc une passe d'agent à chaque version, limitée à ce qui a changé :
c'est précisément ce que le moteur ne sait pas encore borner.

---

## Fiche 2 · Risques de sécurité sur les applications et les dépendances

**Ce que le cas montre**

| Échelle | La question | La réponse attendue |
|---|---|---|
| Un dépôt | où cette bibliothèque est-elle utilisée, que faut-il modifier ? | les fichiers de build qui la déclarent, les fichiers et méthodes qui l'utilisent |
| Une application | dans chaque dépôt, et que faut-il retester ? | les usages par dépôt, puis les points d'entrée, écrans et parcours atteints |
| Le SI | quelles applications traiter en premier ? | les applications touchées, classées par exposition |

**Déjà fait, et où.** Nulle part. Le graphe du code contient déjà les imports et les appels non résolus vers les
bibliothèques (en mission, environ 100 000 appels visent le langage et les bibliothèques) : c'est la matière première.

**Graphes et entrées**

| Graphe | Existe | Entrée lue | Par quoi |
|---|---|---|---|
| `dependencies` : modules, bibliothèques, versions, qui déclare quoi | **non** | les fichiers de build (`pom.xml`, `package.json` et leurs fichiers de verrouillage), ou l'inventaire des composants si la chaîne de build du client en produit un | lecteur, sans agent |
| `advisories` : vulnérabilités publiées, versions touchées, version corrigée | **non** | une base publique de vulnérabilités, apportée en fichier sur un poste fermé | lecteur, sans agent ; il pose le lien « cette version est touchée » |
| lien « ce fichier utilise cette bibliothèque » | **non** | les imports du graphe `technical`, rapprochés des bibliothèques par leurs noms de paquets | lecteur sur le hub |
| lien « cette méthode appelle la fonction vulnérable » | **non** | les appels du graphe `technical` ; le nom de la fonction vulnérable, que l'avis publie rarement | lecteur si l'avis nomme la fonction, sinon agent |
| « quoi retester » | vue à écrire | les graphes du cas 3, remontés de la méthode au point d'entrée, à l'écran et au parcours | une vue stockée |

**Confiance.** Version déclarée, version touchée, import : affirmés par un lecteur, c'est le fait le plus sûr du hub.
« Le code vulnérable est réellement appelé » : affirmé quand l'avis nomme la fonction et que l'appel est résolu,
hypothèse sinon. C'est ce que le score doit montrer.

**À demander au client.** Les fichiers de build ou l'inventaire des composants ; le droit d'apporter le fichier des
vulnérabilités sur le poste ; pour classer les applications, ce qui est exposé à l'extérieur (référentiel applicatif).

**La difficulté honnête.**

- Les dépendances indirectes ne sont pas dans les fichiers de build : il faut l'arbre résolu, donc un environnement de
  build ou un inventaire des composants.
- Les appels vers les bibliothèques sont aujourd'hui des trous. Les relier demande la résolution par le type du
  receveur, faite sur place en mission (environ 13 000 appels résolus sur 116 000) et à rentrer dans le lecteur.
- Les avis publiés nomment rarement la fonction vulnérable : pour beaucoup de vulnérabilités, la réponse honnête
  s'arrête à « ce fichier utilise la bibliothèque ».

---

## Fiche 5 · Qui sait quoi, et où le savoir est fragile

**Ce que le cas montre**

| Échelle | La question | La réponse attendue |
|---|---|---|
| Un dépôt | qui a écrit ce code, qui le connaît encore ? | les contributeurs par fichier et par module, avec les dates |
| Une application | quels parcours reposent sur une seule personne ? | les zones fragiles, rapprochées des parcours et des règles |
| Le SI | où le savoir est-il concentré ? | les applications et domaines classés par fragilité ; le chemin de lecture d'un nouvel arrivant |

**Déjà fait, et où.** Nulle part. En mission, la forge était accessible (inventaire des dépôts, export d'une version) :
l'historique est donc atteignable chez ce client.

**Graphes et entrées**

| Graphe | Existe | Entrée lue | Par quoi |
|---|---|---|---|
| `contributions` : contributeurs, liens vers les fichiers et modules avec le nombre de changements, la première et la dernière date | **non** | l'historique git du dépôt (un clone complet, pas une archive) | lecteur, sans agent |
| « zone fragile » : un seul contributeur récent, ou un contributeur principal parti | vue à écrire | le graphe `contributions` | une vue stockée, avec ses seuils |
| « ce parcours repose sur du code fragile » | vue à écrire | `contributions` rapproché de `process` et `functional` par les liens existants vers le code | une vue stockée ; c'est ce qu'un simple outil de statistiques git ne donne pas |
| les équipes | oui (ancres) | le référentiel du client | déclaration ; à comparer à ce que l'historique observe |

Les personnes vivent dans le nouveau graphe : le moteur n'a pas à changer.

**Confiance.** « A écrit » : affirmé, c'est un fait de l'historique. « Connaît » : hypothèse déduite de « a écrit »,
confirmée seulement par la personne ou son responsable.

**À demander au client.** Un clone avec l'historique complet ; la table des identités (une même personne a souvent
plusieurs adresses) ; l'accord du délégué à la protection des données, puisque ce cas affiche des personnes.

**La difficulté honnête.**

- Données personnelles : prévoir dès le lecteur un mode qui remplace les noms par des pseudonymes.
- Un historique réécrit ou migré d'une forge à l'autre a perdu ses auteurs : le cas devient vide sans que rien casse.
- Un dépôt reçu en archive n'a pas d'historique du tout.

---

## Les trois échelles, côté moteur

| Échelle | Comment elle se déclare aujourd'hui | Ce qui manque |
|---|---|---|
| Un dépôt | une application et son dépôt | rien |
| Une application sur plusieurs dépôts | une plateforme dont chaque dépôt est une partie, chacune avec son graphe de code ; les liens entre dépôts dans un graphe à part | le lecteur des appels d'un dépôt à l'autre (M-023) |
| Le SI | une plateforme et ses applications, avec la carte | un second niveau d'emboîtement, pour qu'une application du SI soit elle-même faite de plusieurs dépôts |

## Sources

- Le moteur : `docs/DESIGN.md`, `catalog/`, `skills/kanopai-adapt/SKILL.md`.
- Les cas 1 et 3 ici : `docs/DEMO-EIL.md`, `docs/MVP-STATUS.md` sections 18 à 25, `docs/examples/eil/`.
- La mission : le journal de terrain et le fichier des manques (M-002 à M-049), rapportés anonymisés le 27 novembre
  2026 et gardés hors du dépôt.
