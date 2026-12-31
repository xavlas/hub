# KanopAI — la vision

**Ce document remplace tout le reste.** Il dit à quoi sert KanopAI, ce qu’il produit, sur quelle thèse il repose et comment on l’étend. Il ne dit ni comment son code est structuré, ni quelles technologies ou structures de données doivent être utilisées pour l’implémenter.

C’est délibéré. La première tentative s’est perdue en spécifiant des mécanismes avant d’avoir stabilisé ce qu’ils devaient servir.

**Une seule exception, et elle est structurante** : la forme des trois graphes que KanopAI produit — leur ontologie — appartient bien à la vision, parce que tout le reste en dépend. Le chapitre 3 l’expose, et il assume au passage un choix d’outil : l’ontologie du graphe technique est celle de l’indexeur retenu, CodeGraph, reprise telle quelle et figée.

Ce qui est écrit ici est un **point de départ à contester**, pas un acquis.

KanopAI est un actif Capgemini. Il doit permettre de construire rapidement, pour des patrimoines différents, des dispositifs agentiques de compréhension et de transformation du SI sans recréer une solution complète à chaque mission.

KanopAI n’a pas vocation à devenir une application monolithique que l’on installe telle quelle chez tous les clients. C’est une **démarche outillée**, accompagnée d’un ensemble cohérent de capacités réutilisables, que l’on ajoute à un contexte projet puis que l’on adapte au patrimoine rencontré.

Son ambition est double :

1. **rendre un patrimoine existant compréhensible, mesurable et opposable** ;
2. **transformer cette compréhension en point de départ exploitable pour le delivery**.

---

## 1. Le problème

Un consultant arrive chez un assureur, une banque ou une grande organisation. On lui demande de cadrer une reprise, une migration, une modernisation ou un décommissionnement.

Devant lui se trouvent entre cinq et cinquante applications, parfois davantage, construites sur plusieurs décennies, dans des technologies différentes : Java, COBOL, PL/SQL, 4GL propriétaire, frameworks internes, ordonnanceurs, progiciels, procédures stockées et bibliothèques historiques.

Les applications ne correspondent pas nécessairement aux dépôts :

- un dépôt peut contenir plusieurs applications ;
- une application peut être répartie sur plusieurs dépôts ;
- une partie du comportement peut vivre dans une base, un ordonnanceur, une configuration ou une bibliothèque binaire ;
- la documentation peut décrire une version ancienne ou seulement une partie du fonctionnement ;
- les dépendances importantes se trouvent précisément aux frontières entre ces ensembles.

Personne, dans l’entreprise, ne sait nécessairement expliquer de bout en bout à quoi sert chaque composant ni comment les systèmes coopèrent. Les personnes qui portaient cette connaissance sont parties, ou chacune n’en détient qu’un fragment.

Ce qui existe pour aider ne répond que partiellement au problème :

- **Les indexeurs de code** cartographient correctement un dépôt ou une base de code. Ils voient moins bien les liens qui traversent les frontières de dépôts, de technologies ou d’outils.
- **Les outils de cartographie d’entreprise** partent souvent d’un référentiel déclaratif que quelqu’un doit maintenir. Chez le client, il peut être incomplet, obsolète ou inexistant.
- **Les documents fonctionnels** décrivent une intention ou un état historique, mais rarement la totalité du comportement réellement exécuté.
- **Un LLM lâché sur le code**, sans représentation technique sous-jacente ni preuve à citer, produit des réponses plausibles, mais instables, non exhaustives et difficiles à vérifier.
- **Un agent outillé mais aveugle aux autres applications** décrit correctement un dépôt et rate précisément ce qui compte : ce qui sort de ce dépôt, et où cela arrive.

Le travail se fait donc encore largement à la main, à travers des ateliers, des interviews, des feuilles Excel et des restitutions successives.

Il prend plusieurs mois, mobilise les rares experts disponibles et produit souvent une photographie qui recommence à vieillir dès sa livraison.

KanopAI vise à remplacer cette photographie par une **base de connaissance vivante, traçable et rejouable**.

---

## 2. Ce que KanopAI produit

KanopAI produit cinq niveaux de valeur : un workspace, puis trois graphes, puis une base exploitable. Chacun doit être utile indépendamment des suivants.

Les trois graphes ne prennent pas une forme différente à chaque mission. Leur forme — les types de nœuds, de liens et d’attributs qui les composent — est apportée par le noyau et ne varie pas d’un patrimoine à l’autre. C’est l’objet du chapitre 3, et c’est ce qui rend possible tout ce que ce chapitre-ci annonce.

### 2.1 Un patrimoine préparé à la granularité applicative

La première production de KanopAI n’est pas un graphe. C’est un **workspace exploitable**.

Le patrimoine reçu du client est réorganisé en unités ayant un sens applicatif :

- une unité par application ou composant logique ;
- les sources et configurations nécessaires à son analyse ;
- la déclaration de ses dépendances connues ;
- l’identification des éléments absents, inaccessibles ou non analysables ;
- les informations minimales permettant de rejouer les traitements ;
- une identité stable pour chaque unité, puisque c’est elle que la cartographie référencera.

Le workspace constitue le **contrat d’entrée** de KanopAI.

KanopAI ne doit pas supposer qu’un dépôt égale une application. Lorsque le patrimoine livré respecte déjà la bonne granularité, la préparation est légère. Lorsqu’un monorepo contient plusieurs applications ou qu’une application est dispersée, un traitement de préparation est nécessaire.

La manière de produire ce workspace peut être spécifique au client. Sa forme attendue, elle, doit rester stable.

### 2.2 Un graphe technique par application

Chaque unité applicative du workspace reçoit son propre graphe technique : symboles, appels, routes, requêtes, références. On en obtient autant qu’il y a d’applications.

Un analyseur — CodeGraph aujourd’hui — le remplit partout où il sait lire. Ce qu’il ne couvre pas peut être complété par des agents, aux mêmes types (chapitre 6.3).

Un graphe technique décrit **une seule codebase**. Il ne sait rien des autres applications du patrimoine, et n’en contient aucun lien. C’est sa définition, pas sa limite.

Il est déjà utile seul : il permet de naviguer dans une application, d’en mesurer la taille et la complexité, et de servir d’instrument à tout ce qui vient après.

### 2.3 Le graphe de cartographie

Ces graphes ne se rejoignent pas d’eux-mêmes. Aucun outil ne sait, à la lecture d’un dépôt isolé, que l’appel SOAP qui en sort atterrit dans le dépôt d’à côté. Les faire dialoguer est un travail d’enquête, mené par des agents, application par application puis entre les applications.

Le graphe de cartographie est le résultat de cette enquête. C’est le premier objet qui décrit le patrimoine, et non plus une collection de dépôts. Il indique :

- qui expose quoi ;
- qui consomme quoi ;
- par quel mécanisme ;
- à travers quelles technologies ;
- avec quelles dépendances ;
- et sur quelles preuves repose chaque lien.

Ce n’est pas un schéma d’architecture dessiné manuellement. Il est dérivé des sources disponibles.

Chaque lien doit pouvoir être remonté jusqu’à son fondement :

- fichier et ligne de code ;
- configuration ;
- contrat d’API ;
- procédure stockée ;
- dépendance déclarée ;
- documentation ;
- export d’outil ;
- ou atelier daté.

Les deux côtés d’une relation peuvent être découverts séparément. KanopAI doit donc distinguer :

- ce qui est exposé ;
- ce qui est consommé ;
- ce qui a pu être réconcilié ;
- ce qui reste une extrémité non résolue ;
- ce qui dépend d’un composant indisponible.

Une dépendance externe non analysable, comme une DLL, un JAR interne ou un progiciel, ne disparaît pas du graphe. Elle apparaît comme une frontière connue dont le contenu reste à qualifier.

### 2.4 Un graphe fonctionnel ancré au code

Le graphe fonctionnel représente :

- les domaines ;
- les parcours ;
- les capacités métier ;
- les étapes fonctionnelles ;
- les règles de gestion ;
- les écrans ;
- les traitements ;
- les données mobilisées ;
- et les composants techniques qui les implémentent.

Pour chaque élément fonctionnel, KanopAI doit conserver le chemin vers les éléments factuels qui ont conduit à son identification.

Le graphe fonctionnel ne remplace pas les deux précédents. Il les élève.

Il permet de passer de :

> « cette méthode appelle cette procédure »

à :

> « cette étape du parcours applique cette règle, en s’appuyant sur cette méthode et cette procédure ».

C’est l’objet de valeur principal. C’est également celui qui demande le plus de jugement, de réconciliation et de contexte.

### 2.5 Une base exploitable pour décider et transformer

Les graphes ne sont pas seulement destinés à être visualisés. Ils doivent former une base interrogeable permettant notamment de :

- dénombrer les éléments à reprendre ;
- objectiver la complexité ;
- identifier les zones fortement couplées ;
- retrouver les règles d’un parcours ;
- mesurer la couverture de compréhension ;
- préparer des ateliers ciblés ;
- analyser les impacts d’un changement ;
- découper un patrimoine en lots ;
- préparer une estimation ;
- alimenter des spécifications ;
- fournir du contexte à des agents de modernisation ;
- vérifier la couverture d’une transformation.

Pour un cadrage, cette base doit permettre de produire rapidement des métriques suffisamment solides pour dimensionner le projet :

- nombre d’écrans ;
- nombre de services et d’API ;
- nombre de procédures stockées ;
- appels aux bases ;
- appels externes ;
- dépendances entre applications ;
- volumes de règles identifiées ;
- complexité relative des modules ;
- niveau de connaissance et zones d’incertitude.

Ces métriques ne valent que rapportées au niveau de confiance de ce qu’elles comptent. Dénombrer les écrans affirmés au-dessus du seuil, et dire séparément combien restent en hypothèse, n’est pas la même chose que produire un chiffre unique dont on ignore la composition (chapitre 4).

Pour le delivery, elle devient un point de départ pour le reverse engineering approfondi, l’analyse d’impact, la spécification et, lorsque le contexte le permet, le forward engineering.

### 2.6 La propriété commune : tout est opposable

La propriété qui rend ces productions utilisables tient en une phrase :

> **Tout ce qui est affirmé est opposable.**

Un client qui conteste une affirmation doit pouvoir demander :

> « Sur quoi vous vous basez ? »

et recevoir une réponse localisée :

- un fichier et une ligne ;
- un élément de configuration ;
- un document et une section ;
- un résultat d’analyse ;
- un extrait d’atelier daté ;
- ou une combinaison explicite de ces preuves.

Cette réponse est une **citation** : c’est la forme lisible de la preuve, celle qu’on donne en réunion. Ce n’est pas son identité. Une preuve qui ne sait se désigner que par un numéro de ligne meurt au premier reformatage du fichier, sans que rien du comportement n’ait bougé. Ce qu’une preuve désigne doit survivre à la réécriture de ce qui l’entoure — c’est une exigence, et le chapitre 14 en tire les conséquences.

Ce que le système ne peut pas fonder, il ne l’affirme pas. Il le déclare comme non su, incomplet, contradictoire ou à confirmer.

Mais être fondé ne suffit pas : deux affirmations peuvent citer chacune une source sans valoir la même chose. Tout ce que KanopAI affirme porte donc, en plus de ses preuves, un **poids** calculé à partir d’elles. C’est l’objet du chapitre 4.

---

## 3. La thèse : l’ontologie est le contrat

Une question a été mal posée jusqu’ici, et c’est elle qui fait échouer les approches précédentes : *quelles étapes peut-on automatiser ?*

Elle est mal posée parce qu’elle dépend du patrimoine. Sur un patrimoine régulier, en Java bien découpé, la découverte des appels sortants s’automatise presque entièrement. Sur un patrimoine où tout passe par une façade maison et une table de paramétrage, la même découverte est une enquête. Décider sur le papier laquelle des deux est « mécanique » revient à parier.

La bonne question porte sur le résultat, pas sur l’étape :

> **Dans quelle forme la connaissance est-elle déposée ?**

Si cette forme est stable, alors tout ce qui s’exprime sur elle est répétable — indépendamment de la manière dont elle a été remplie, du langage d’origine, du client, et même des extensions en jeu.

C’est cette forme que KanopAI apporte, et c’est son apport principal :

> **KanopAI apporte l’ontologie des trois graphes. Les agents la remplissent. Ce qui s’exprime sur l’ontologie est mécanique, quel que soit le patrimoine.**

Le mécanique ne vient donc pas de la nature de l’étape. Il vient de la forme du résultat.

### 3.1 Trois graphes, trois ontologies

KanopAI définit, dans son noyau, l’ontologie de chacun des trois graphes du chapitre 2 : quels types de nœuds existent, quels types de liens, quels attributs, et quelles règles de bonne formation.

- **Le graphe technique**, un par codebase. Son ontologie est celle de l’indexeur — CodeGraph aujourd’hui —, **reprise et figée** par KanopAI. Nous ne réinventons pas une représentation du code : nous adoptons celle qui existe, et nous nous engageons sur sa stabilité.
- **Le graphe de cartographie**, un par patrimoine. Il porte les applications, ce qu’elles exposent, ce qu’elles consomment, les mécanismes d’échange, les liens réconciliés, les frontières non analysables et les extrémités non résolues.
- **Le graphe fonctionnel**, ancré aux deux précédents : domaines, parcours, capacités, règles, écrans, données, et le rattachement de chacun aux éléments techniques qui l’implémentent.

Une ontologie n’est pas un référentiel d’entreprise. Elle ne décrit pas le SI du client et n’a pas à être maintenue par lui : elle décrit la **forme de nos productions**. C’est ce qui la distingue des outils de cartographie évoqués au chapitre 1, qui demandent au client d’alimenter et de tenir à jour un modèle déclaratif.

### 3.2 Ce que l’ontologie rend mécanique

Dès lors que la forme est connue et stable, une famille entière d’opérations devient possible sans rien savoir du patrimoine :

- **Les contrôles de complétude.** Chaque codebase indexée apparaît-elle dans la cartographie ? Chaque appel sortant a-t-il une extrémité, résolue ou déclarée non résolue ? Chaque règle du graphe fonctionnel est-elle rattachée à quelque chose de technique ?
- **Les contrôles de cohérence.** Un lien dont les deux extrémités désignent la même application, une exposition sans mécanisme, un parcours sans étape : ce sont des malformations au regard de l’ontologie, pas des jugements.
- **Les métriques.** Dénombrer, pondérer, mesurer une couverture — tout cela se calcule sur des types, jamais sur des technologies.
- **La traçabilité.** Vérifier que toute affirmation porte ses preuves, et que ces preuves pointent vers quelque chose qui existe encore.
- **Le calcul du score de confiance**, à partir des éléments de preuve déposés par les agents (chapitre 4.2).

Ces opérations ont une propriété rare : **elles continuent de fonctionner en présence d’extensions.** Un contrôle qui vérifie que chaque codebase indexée est reliée à la cartographie ne se soucie pas de savoir si le lien a été trouvé par le noyau, par une extension client ou par un atelier. Il porte sur des types, et les types ne changent pas.

C’est ce qui permet à KanopAI d’être à la fois très souple dans sa manière de travailler et très strict sur ce qu’il livre.

### 3.3 Deux couches, deux régimes

Il faut être net sur la répartition, parce que c’est elle qui fait tenir tout le reste. Il n’y a pas de zone grise entre les deux couches.

**Un graphe technique ne représente qu’une codebase.** Il en donne la structure interne — symboles, appels, routes, requêtes, références — telle que l’indexeur la lit. Il ne sait rien du reste du patrimoine, et ce n’est pas une lacune : c’est sa définition. **Aucun graphe technique ne contient de lien vers une autre application.**

**Tout ce qui relie les codebases vit dans le graphe de cartographie, et rien n’y arrive mécaniquement.** Il n’existe pas, dans KanopAI, de détecteur d’appels inter-applicatifs, de règle d’extraction générique des sorties, ni d’heuristique de rapprochement entre une consommation et une exposition. Ce sont des agents qui lisent les graphes techniques, comprennent comment *ce* patrimoine exprime ses sorties, et déposent le résultat dans la cartographie. Sur tous les patrimoines, sans exception.

> **Le graphe technique décrit une codebase. La cartographie relie les codebases, et elle est remplie par des agents — toujours.**

C’est aussi vrai du graphe fonctionnel, qui n’est jamais dérivé automatiquement de ce qui est en dessous.

**La seule chose que ce document ne tranche pas**, c’est la manière dont un graphe technique est rempli. Un analyseur le remplit partout où il sait lire, à bas coût et de manière répétable. Des agents peuvent le compléter ailleurs : un langage non couvert, un appel résolu à l’exécution, une construction qu’aucune grammaire ne reconnaît. L’ontologie étant figée, ce qu’un agent y dépose prend les mêmes types que ce que l’analyseur y produit et reste exploitable par les mêmes contrôles. **Ce qui change, c’est l’origine du dépôt, et elle est tracée** : elle n’a pas le même poids (chapitre 4).

Cette répartition explique la place exacte du mécanique dans KanopAI. Il ne sert jamais à **trouver** un lien inter-applicatif ; il sert à **vérifier, dénombrer et interroger** ce que les agents ont déposé. Un contrôle qui constate qu’une codebase indexée n’apparaît nulle part dans la cartographie ne découvre rien — il signale que l’enquête n’est pas terminée.

### 3.4 Pourquoi ce choix n’est pas un renoncement

La tentation naturelle serait d’industrialiser la découverte : écrire des détecteurs, des règles d’extraction et des heuristiques capables de reconnaître les appels sortants de n’importe quel patrimoine. Ce refus n’est pas une étape transitoire en attendant d’avoir assez d’exemples — c’est une position tenue.

La cartographie d’un patrimoine se construit **une fois**. Ce n’est pas un traitement récurrent que l’on rentabilise en l’automatisant, et le client d’une mission n’attend pas un moteur générique : il attend une carte juste, obtenue vite, sur son patrimoine à lui — et il accepte d’en payer le prix.

Un détecteur générique, lui, coûterait cher à écrire, se tromperait sur le patrimoine suivant, et devrait être maintenu pour tous alors qu’il n’a servi qu’à un. L’enjeu de cette couche n’est donc pas le rendement, c’est l’**agilité** : un dispositif agentique — skills, agents spécialisés, MCP, outils d’analyse — capable de s’adapter en quelques itérations à ce qu’il rencontre, sans qu’il faille livrer une nouvelle version du noyau pour absorber une convention inattendue.

La réutilisation, dans KanopAI, ne porte donc pas sur un stock d’extracteurs génériques que l’on accumulerait mission après mission. Elle porte sur **l’ontologie, la démarche, les skills, les agents et les contrats entre étapes** — ce qui se retrouve réellement d’un patrimoine à l’autre, là où les conventions techniques, elles, ne se retrouvent pas.

Le jugement rendu, lui, est conservé : il n’est pas repayé à chaque exécution, ni perdu lors d’une réindexation.

### 3.5 Le vrai chantier : une ontologie qui n’a pas besoin d’être modifiée

Tout ce qui précède repose sur une condition, et c’est le principal travail de conception de KanopAI :

> **L’ontologie doit accommoder la grande majorité des systèmes d’information sans être modifiée.**

Un SI d’assureur en COBOL et Java, un SI bancaire à ESB, un patrimoine .NET avec progiciels paramétrés : les mécanismes diffèrent, mais les types dont on a besoin pour les décrire — une application, une surface exposée, une consommation, un mécanisme d’échange, une frontière non analysable — sont largement les mêmes. C’est ce niveau d’abstraction qu’il faut viser : assez générique pour absorber la variété, assez précis pour que les contrôles et les métriques du chapitre 3.2 aient un sens.

Deux échecs symétriques guettent :

- une ontologie **trop étroite** oblige chaque mission à la modifier, et la promesse de mécanisation s’effondre — chaque patrimoine redevient un cas particulier ;
- une ontologie **trop lâche**, où tout est un « élément » relié à un autre « élément », accepte tout et ne permet plus aucun contrôle utile.

Dans l’immense majorité des cas, ce qu’un patrimoine a de singulier doit se loger **dans** l’ontologie, sans la changer : un mécanisme d’échange inhabituel est une valeur, pas un nouveau type ; une caractéristique propre au client est un attribut, pas un nœud.

Modifier l’ontologie reste possible pour les cas les plus durs. C’est une opération lourde, et son coût est délibéré : la procédure est décrite au chapitre 11.3.

### 3.6 L’extensibilité est le prolongement de ce choix

Un dispositif agentique ne réussit pas du premier coup sur un patrimoine qu’il ne connaît pas. C’est attendu, et c’est prévu.

Sur un patrimoine réel, la découverte des liens finit toujours par buter quelque part : un framework maison qui encapsule les appels derrière une façade non reconnaissable, une convention de nommage interne, un routage porté par une table de paramétrage, un ESB dont la configuration vit ailleurs que dans le code.

À ce moment-là, la réponse de KanopAI n’est pas d’écrire un support générique dans le noyau, ni de constater l’échec et de reporter la question en atelier manuel.

> **La réponse est d’ajuster la skill pour ce client.**

L’agent est renseigné sur ce qu’il ne pouvait pas deviner : la façade maison et sa signature, ce qu’un document interne dit du mécanisme, ce qu’un atelier a expliqué du fonctionnement réel, l’endroit où se trouve vraiment la configuration. La skill est reprise en conséquence, puis rejouée sur le patrimoine.

Ce cycle — **tenter, constater le manque, renseigner la skill, rejouer** — est un principe fondateur, pas un contournement.

Il tient parce que le remplissage est agentique et que l’ontologie, elle, ne bouge pas. Une chaîne mécanique aurait exigé un développement, une livraison et une régression sur tous les autres patrimoines. Une skill se corrige dans la mission, par la personne qui vient de comprendre le mécanisme, avec la documentation et les ateliers dont elle dispose déjà — et ce qu’elle dépose reste soumis aux mêmes contrôles que le reste, puisqu’elle dépose dans la même forme.

Trois conséquences en découlent, développées au chapitre 11 :

- l’ajustement reste **local au client** tant qu’il n’a pas prouvé sa généralité — il ne contamine pas le noyau ;
- il devient **candidat au catalogue** si le même mécanisme réapparaît ailleurs ;
- ce qu’il apporte est **déclaré comme une connaissance apportée de l’extérieur** : une skill enrichie par un atelier ou un document produit des affirmations qui doivent citer cette origine, au même titre qu’une preuve de code.

Ce qu’un patrimoine a de singulier n’est donc pas un obstacle à traiter avant de commencer. C’est ce que la mission apprend en avançant, et qu’elle réinjecte dans le dispositif.

### Ce qui reste ouvert dans cette thèse

Ce que cette thèse décide, c’est l’ontologie, et la répartition entre les deux couches. Le reste est ouvert.

Ce que l’analyseur couvrira sur un patrimoine donné n’est pas connu à l’avance. Cela dépend :

- du langage ;
- du framework ;
- de la régularité du code ;
- de la qualité des sources ;
- et du volume à traiter.

Ce que les agents devront compléter dans les graphes techniques se mesure sur le patrimoine réel, pas sur le papier. Et lorsqu’un analyseur est étendu, rien d’autre ne bouge : la forme du résultat, elle, ne change pas.

Cette ouverture ne remonte pas d’un étage. Elle ne concerne que le remplissage des graphes techniques. La découverte des liens entre applications reste agentique quel que soit le patrimoine, quelle que soit sa régularité, et quel que soit le nombre de missions déjà faites.

La règle qui ne change pas est la suivante :

> **Dans le doute, KanopAI ne complète pas silencieusement le manque.**

Un système qui déclare une frontière reste exploitable. Un système qui invente une relation contamine les analyses, les métriques et les décisions qui en découlent.

Reste la question que cette thèse rend inévitable : si le remplissage est confié à des agents, **à quoi reconnaît-on ce qu’on peut en défendre ?** C’est l’objet du chapitre suivant.

---

## 4. La confiance : tout est prouvé, et tout porte un poids

Le chapitre 2.6 pose que tout est opposable. Ce n’est pas suffisant.

Deux affirmations peuvent chacune citer une source sans valoir la même chose :

> « Cette application appelle le service de tarification » — **lu dans le code**, fichier et ligne.
>
> « Cette application appelle le service de tarification » — **lu dans un document d’architecture de 2018**.

Les deux sont fondées. Une seule se défend en réunion.

Un système qui traite l’opposabilité comme un oui/non doit choisir entre deux mauvaises options : n’affirmer que ce qui est certain, et ne rien livrer ; ou tout affirmer dès qu’une source existe, et livrer du faux avec les mêmes apparences que le vrai.

D’où le principe :

> **Toute affirmation de KanopAI porte, en plus de ses preuves, un score de confiance calculé à partir d’elles.**

### 4.1 Ce qui porte un score, et ce qui n’en porte pas

Tout n’est pas une affirmation.

Ce qu’un indexeur extrait d’une codebase est une **lecture**, pas un jugement : le symbole existe ou il n’existe pas, l’appel est dans l’arbre syntaxique ou il n’y est pas. Ce qu’un analyseur dépose dans le graphe technique ne porte donc pas de score. C’est le sol sur lequel le reste s’appuie.

Ce qui distingue une lecture d’un jugement n’est pas le graphe où l’élément se trouve, mais **la manière dont il y a été déposé**. Le chapitre 3.3 admet qu’un agent complète un graphe technique là où l’analyseur ne sait pas lire : ce qu’il y dépose a beau prendre les mêmes types, ce n’est pas une lecture, et cela porte un score comme le reste. L’ontologie est commune ; l’origine du dépôt est tracée.

Deux conséquences, et la seconde est la plus importante :

- Si cette lecture est fausse, c’est un défaut d’extracteur. Il se corrige dans l’extracteur, pas en baissant un score.
- **Ce que l’extracteur n’a pas lu reste un manque réel.** Une unité partiellement indexée, un langage non couvert, un fichier en erreur : ce sont des trous, ils sont déclarés, et ils **plafonnent ce qui s’appuie dessus**. Un jugement construit sur une unité à moitié lue ne peut pas prétendre au même niveau qu’un jugement construit sur une unité entièrement lue. C’est ce que le chapitre 6.3 appelle annoncer la profondeur de preuve atteignable.

Tout ce qui se situe au-dessus de l’indexation — la qualification d’un appel sortant, la réconciliation des deux extrémités d’un lien, l’élévation vers le fonctionnel — est un jugement, et porte un score.

### 4.2 Le score est calculé, jamais choisi

**Un agent ne note pas sa propre affirmation.** Lui demander sa confiance revient à lui demander de corriger sa copie : il produit un nombre sincère, non comparable d’une affirmation à l’autre, et invérifiable.

L’agent produit des **éléments de preuve** : ce qu’il a lu, où, de quelle nature, et si cela appuie ou contredit. Le score en découle, par une règle unique et appliquée de la même façon partout.

Ce que les éléments portent :

| | Ce que ça change |
|---|---|
| **La nature de la source** | Code lu, configuration, contrat d’API, document, atelier, inférence — les familles ne pèsent pas pareil |
| **L’indépendance** | Deux preuves tirées du même fichier ne font pas deux preuves |
| **L’accord et la contradiction** | Une preuve contraire compte, et elle fait baisser |
| **La fraîcheur** | Un document de 2018 sur un système modifié depuis ne vaut pas un atelier de la semaine dernière |
| **La couverture de ce dont l’affirmation dépend** | Voir chapitre 4.1 : un sol partiel plafonne ce qu’on construit dessus |

La formule exacte n’est pas l’affaire de ce document. Ce qui l’est : elle est la même pour tout le monde, et ses constantes doivent être **calibrées sur des patrimoines réels** plutôt que décidées sur le papier.

### 4.3 Le seuil : 0,60

Un seul seuil, et il gouverne une seule décision.

> **En dessous de 0,60, une affirmation n’entre pas dans la connaissance livrée en tant qu’affirmation.**

Elle n’est pas supprimée pour autant — ce serait transformer un doute en silence, exactement ce que le chapitre 14 interdit. Elle est conservée et requêtable sous son vrai statut : hypothèse, question à arbitrer, extrémité non résolue.

Au-dessus, elle est affirmée, et elle porte son score de façon visible.

Pourquoi un seuil unique plutôt qu’une échelle de niveaux : parce que la décision qu’il gouverne est unique — cela entre dans le livrable, ou cela n’y entre pas. Le reste est de la lecture.

**Et une mise en garde qui vaut pour tout le dispositif.** Le score est un outil de tri, pas une mesure de vérité. L’écart entre 0,72 et 0,68 ne dit rien ; celui entre 0,85 et 0,45 dit beaucoup. Présenter deux décimales comme une mesure de certitude produirait exactement la précision apparente contre laquelle le chapitre 12.1 met en garde à propos du chiffrage.

### 4.4 La documentation seule ne franchit pas le seuil

C’est la règle qui compte le plus, et elle découle directement du chapitre 1 : **un document décrit une intention ou un état passé, rarement la totalité du comportement réellement exécuté.**

> Une affirmation fondée sur de la documentation **seule** — quel qu’en soit le nombre de sources — ne dépasse pas le seuil. Elle reste une hypothèse.

Ce n’est pas un mépris de la documentation. Elle nomme, elle explique, elle donne le point de départ d’une enquête, et elle **élève** une affirmation déjà tenue par du code. Ce qu’elle ne peut pas faire seule, c’est affirmer ce que le système fait.

Le même raisonnement s’applique par famille :

- **Le code lu** peut porter une affirmation à lui seul. C’est le comportement exécuté.
- **Un atelier, un arbitrage humain** est l’élément le plus fort, et le moyen le moins cher de faire monter un lot entier d’affirmations d’un coup — c’est ce qui rend un atelier rentable.
- **Une contradiction entre le code et la documentation** est une information à produire, jamais un arbitrage silencieux (chapitre 6.5).

**Ce que cette règle donne concrètement au consultant** : la liste des affirmations bloquées sous le seuil *faute d’une preuve non documentaire* est une liste de travail. C’est elle qui transforme un atelier exploratoire en atelier ciblé — on sait quoi demander, et à qui.

### 4.5 Ce que le score rend possible

- **Décider ce qui entre dans le livrable.** Le premier usage, et le seul qui soit automatique.
- **Mesurer une couverture qui veut dire quelque chose.** Non pas « combien de règles trouvées », mais « combien affirmées au-dessus du seuil, et qu’est-ce qui bloque les autres ».
- **Cibler la dépense.** Un atelier, une relecture, une extension d’analyseur : chacun fait monter une catégorie d’affirmations identifiable à l’avance.
- **Défendre un livrable.** Face au client, une affirmation contestée s’examine avec ses preuves et son score. C’est cette affirmation-là qui est en cause, pas la restitution entière.
- **Piloter la profondeur.** Un cadrage peut accepter un niveau moyen plus bas qu’un delivery sur le périmètre à transformer. Encore faut-il pouvoir le dire, et le montrer.

---

## 5. Ce que KanopAI est, et ce qu’il n’est pas

KanopAI est :

- une démarche de compréhension et de transformation ;
- **une ontologie pour chacun des trois graphes**, apportée par le noyau et stable d’un patrimoine à l’autre ;
- un ensemble de capacités agentiques réutilisables ;
- un dispositif d’enquête inter-applicative, agile par construction ;
- des skills décrivant des tâches et des règles de travail ;
- des agents spécialisés ;
- des outils de préparation, d’analyse et de vérification ;
- un moyen standard d’interroger les productions ;
- un catalogue d’extensions ;
- un socle adaptable à chaque patrimoine.

KanopAI n’est pas :

- un produit SaaS générique ;
- une application monolithique ;
- un simple chatbot sur du code ;
- un indexeur supplémentaire ;
- un référentiel d’entreprise que le client devrait alimenter et maintenir ;
- un pipeline unique que tous les projets doivent exécuter intégralement ;
- un remplacement des outils spécialisés existants ;
- un prétexte pour faire relire fichier par fichier par un modèle ce qu’un analyseur sait indexer mieux, plus vite et moins cher.

L’ontologie mérite une précision, parce que la confusion est facile. KanopAI n’impose pas au client un modèle de son SI : il fixe la forme de **ses propres productions**. Le client n’a rien à y alimenter, rien à y maintenir, et n’a pas à s’y reconnaître. C’est un contrat interne, pas un référentiel imposé.

Ce que KanopAI garantit en restitution, c’est **l’interrogation** : la connaissance produite — les graphes, les preuves, les scores, les manques et l’historique — est interrogeable depuis les outils de travail, par un moyen standard.

Ce qu’on en tire pour le client ne relève pas du noyau. Un document de cadrage, une présentation, un export : c’est le consultant qui décide de ce qu’il produit, de ce qu’il remet et de ce qu’il met à disposition. Le noyau ne prescrit aucun format de livrable. Rendre reproductible la génération d’un type de livrable donné est une extension, pas une capacité du noyau.

L’interface de consultation, lorsqu’elle existe, est une **porte d’accès** à la connaissance produite. Elle n’est pas le cœur de l’actif.

Le cœur de KanopAI réside dans :

- **l’ontologie des trois graphes**, dont tout le reste dépend ;
- les contrats entre les étapes ;
- la conservation des preuves ;
- le poids attaché à chaque affirmation, et le seuil qui décide de ce qui est livré ;
- la capacité à composer les traitements ;
- la conservation du jugement rendu, pour ne pas le repayer ;
- l’agilité du dispositif agentique face à un patrimoine inconnu ;
- la possibilité d’ajuster une skill au patrimoine plutôt que d’élargir le noyau ;
- les règles de qualité qui empêchent une connaissance non fondée de devenir une vérité apparente.

KanopAI doit pouvoir être ajouté à un projet, adapté à son patrimoine, puis utilisé depuis les outils de travail pertinents. Une interface web peut améliorer la consultation, le suivi et la démonstration, mais elle ne doit pas devenir une dépendance obligatoire de toutes les capacités.

---

## 6. Le cas nominal

KanopAI est **taillé pour un cas nominal étroit**. C’est un choix.

Un noyau qui tente de couvrir seul tous les patrimoines, tous les langages, tous les outils et tous les usages devient trop complexe pour être compris, maintenu ou fiabilisé.

Le cas nominal est le suivant :

> Quelques applications, dans des langages que les analyseurs savent lire, accompagnées de documentation et de sources complémentaires.

Le processus nominal comporte six temps, **numérotés de 1 à 6**.

| N° | Étape | Objet | Ce qu’elle alimente |
|---|---|---|---|
| **1** | **Délimiter** | Identifier les unités applicatives réelles et les sources qui leur appartiennent | le workspace |
| **2** | **Préparer** | Construire le workspace attendu par KanopAI | le workspace |
| **3** | **Indexer** | Remplir un graphe technique par application | les graphes techniques |
| **4** | **Relier** | Découvrir les surfaces externes, les consolider, les ingérer dans la carte | le graphe de cartographie |
| **5** | **Verser** | Préparer et intégrer documents, ateliers et exports d’outils | la cartographie et le fonctionnel |
| **6** | **Élever** | Construire le graphe fonctionnel et l’ancrer au code | le graphe fonctionnel |

Ce tableau ne qualifie pas les étapes en « outillées » ou « agentiques ». Seule l’étape 3 dépend du patrimoine sur ce point — un analyseur remplit ce qu’il sait lire, des agents complètent le reste. Les étapes 4 et 6, elles, sont agentiques par construction (chapitre 3.3). Ce qui est fixe pour toutes, c’est ce qu’elles alimentent.

L’ordre est nominal, pas impératif. **Verser n’est pas un prérequis de Relier** : l’enquête peut être menée sur le code seul, et c’est un cas fréquent — la documentation arrive rarement complète au démarrage. Ce que ce mode produit, ce sont des liens moins bien fondés et davantage d’hypothèses sous le seuil ; cette liste devient précisément la demande à adresser au client (chapitre 4.4). Les documents et ateliers obtenus sont alors versés, et Relier rejoué sur ce qui manquait.

C’est la seule boucle du processus nominal, et elle est assumée : **enquêter, constater ce qui manque, demander, verser, rejouer.**

Ce numéro n’est pas un simple repère de lecture. C’est la **référence d’ancrage des extensions** : une extension déclare après quelle étape elle se joue, et prend son **rang** à cet endroit — rang 2.1, rang 4.1, rang 4.2. Le mécanisme est décrit au chapitre 11.

Deux numérotations coexistent donc dans ce document, et elles ne se confondent pas : un **chapitre** est une section de ce texte, un **rang** est une position dans le pipeline d’un projet. Les références au premier sont toujours écrites « chapitre ».

Dans ce document, l’étape *N* du processus est détaillée au chapitre 6.*N*.

### 6.1 Délimiter

La première frontière à stabiliser est celle de l’application.

La granularité retenue doit correspondre à une unité compréhensible et transformable, pas nécessairement à la structure du gestionnaire de sources.

La délimitation peut s’appuyer sur :

- la structure des dépôts ;
- les modules ;
- les artefacts produits ;
- les configurations ;
- les dépendances ;
- la documentation ;
- les connaissances des équipes ;
- une première analyse temporaire.

### 6.2 Préparer

La préparation construit le workspace.

Dans un cas simple, elle se limite à déclarer les applications et leurs sources.

Dans un monorepo ou un patrimoine désordonné, elle peut nécessiter :

- une analyse technique temporaire ;
- un découpage logique ;
- la création d’unités applicatives exploitables ;
- la conservation des relations qui traversaient le dépôt initial ;
- la génération des déclarations nécessaires aux étapes suivantes.

Cette préparation est un pipeline à part entière, mais son implémentation peut varier fortement selon le client.

### 6.3 Indexer

Chaque unité applicative reçoit son graphe technique, aux types de l’ontologie du chapitre 3.1 : sa structure, ses symboles, ses appels, ses références.

L’analyseur remplit ce graphe partout où il sait lire, à bas coût et de manière répétable. C’est le cas nominal, et c’est celui qu’il faut chercher : rien ne remplace un analyseur là où il fonctionne.

Ce que l’analyseur ne couvre pas ne disparaît pas pour autant. Un langage qu’il ne lit pas, un appel résolu à l’exécution, un mécanisme maison qu’aucune grammaire ne reconnaît : des agents peuvent compléter le graphe, aux mêmes types, et ce qu’ils y déposent reste exploitable par les mêmes contrôles.

Deux choses sont alors déclarées, et elles ne se confondent pas :

- **l’origine de chaque dépôt** — lu par un analyseur, ou établi par un agent —, parce qu’elle ne pèse pas le même poids (chapitre 4.1) ;
- **ce qui n’a été rempli par personne**, qui reste un trou et **plafonne** la confiance de tout ce qui sera construit sur ce périmètre.

L’étape produit la matière nécessaire à la suite sans tenter prématurément de résoudre le système complet.

### 6.4 Relier

C’est l’étape qui fait passer d’une collection de graphes techniques à un patrimoine. Elle se déroule en trois temps, et cette forme est stable d’une mission à l’autre même si son contenu change à chaque fois.

**Analyser, codebase par codebase.** Pour chaque application, un agent part de son graphe technique et qualifie sa surface externe : ce qu’elle expose, ce qu’elle consomme, par quels mécanismes, vers quelles adresses, sous quels contrats, avec quels identifiants. Lorsqu’il reconnaît un idiome — la manière dont cette application émet ses appels SOAP, par exemple, ou la méthode par laquelle elle les construit —, il se sert du graphe pour en énumérer toutes les occurrences plutôt que de relire les fichiers un par un. L’agent conduit l’enquête ; le graphe lui sert d’instrument. Ces analyses sont indépendantes les unes des autres, donc parallélisables.

**Consolider, entre les codebases.** Les surfaces découvertes séparément sont ensuite rapprochées : une consommation d’un côté, une exposition de l’autre, et la question de savoir s’il s’agit du même lien. C’est le moment où le patrimoine cesse d’être une collection de dépôts. Ce rapprochement s’appuie sur des conventions, des configurations, des environnements — et, lorsqu’ils ont déjà été versés, sur des documents ou des ateliers.

**Ingérer dans le graphe de cartographie.** Le résultat consolidé est versé dans la carte, aux types de l’ontologie de cartographie. Cette ingestion est une capacité à part entière, distincte de l’analyse qui l’a produite : ce qui est versé doit pouvoir être corrigé et re-versé sans refaire toute l’enquête.

L’étape distingue en sortie :

- les expositions ;
- les consommations ;
- les liens réconciliés ;
- les dépendances externes non analysables ;
- les ambiguïtés ;
- les extrémités non retrouvées.

Chacune de ces sorties porte ses preuves et son score. Un lien réconcilié au-dessus du seuil entre dans le graphe ; en dessous, il reste une hypothèse consultable, et la raison du blocage est lisible.

**Relier peut être exécuté sans documentation.** Le résultat est alors moins bon — plus d’extrémités non retrouvées, plus d’hypothèses sous le seuil — mais il est exploitable, et surtout il est *informatif* : ce qui bloque désigne exactement ce qu’il faut demander au client. Les documents et ateliers obtenus sont versés (chapitre 6.5), puis l’étape est rejouée sur ce qui manquait. Attendre une documentation complète avant de commencer serait le meilleur moyen de ne jamais commencer.

Rien ici ne prétend être un pipeline figé. Lorsque la découverte bute sur un mécanisme propre au client, la skill concernée est renseignée puis rejouée, selon le cycle décrit au chapitre 3.6 — sans livrer une version du noyau, et sans remettre en cause ce qui a déjà été versé.

### 6.5 Verser

Les documents, ateliers, exports Confluence, tickets, contrats d’API, référentiels et autres sources ne sont pas injectés en vrac.

Ils sont préparés sous une forme exploitable, avec conservation de leur origine, de leur date et de leur périmètre.

La documentation peut compléter le code, mais elle ne l’écrase pas silencieusement. Une contradiction entre code et documentation est une information à produire.

Cette étape est **rejouable et non bloquante**. Son rang nominal dit où elle se place quand tout le matériel est disponible au départ ; en pratique les sources arrivent au fil de la mission, souvent en réponse à ce que l’enquête a montré manquant. Chaque versement permet de rejouer ce qui en dépendait, sans reprendre le reste.

### 6.6 Élever

Les agents rapprochent les connaissances techniques et documentaires pour remplir le graphe fonctionnel, aux types de son ontologie.

Cette étape doit pouvoir être exécutée :

- par domaine ;
- par parcours ;
- par application ;
- par lot ;
- ou par objectif de cadrage.

Elle n’a pas nécessairement vocation à traiter tout le patrimoine avec le même niveau de profondeur.

Une élévation ne peut pas valoir plus que ce sur quoi elle s’appuie : une règle rattachée à une zone mal indexée ou à un lien resté en hypothèse hérite de ce plafond (chapitre 4.1).

Chaque étape produit quelque chose d’utile seule.

Chaque étape est déclenchée explicitement lorsqu’elle engage un coût significatif. KanopAI ne lance pas une analyse coûteuse simplement parce qu’un outil estime qu’elle pourrait être pertinente.

---

## 7. Des pipelines composables, pas une chaîne obligatoire

KanopAI ne doit pas être pensé comme un seul pipeline allant obligatoirement de la source jusqu’au forward engineering.

Il fournit des capacités composables.

Un projet peut avoir besoin uniquement de :

- préparer un workspace ;
- produire le graphe de cartographie ;
- construire un graphe fonctionnel ;
- calculer des métriques ;
- analyser les impacts ;
- préparer des spécifications ;
- vérifier une transformation.

Plusieurs pipelines peuvent s’appuyer sur les mêmes productions sans les recalculer.

Le projet doit pouvoir choisir :

- le périmètre ;
- la profondeur ;
- le niveau de preuve et de confiance visé ;
- les étapes à exécuter ;
- les extensions à intercaler et à quel rang ;
- le budget de jugement ;
- les validations humaines nécessaires.

Ce choix n’est pas implicite : il prend la forme d’un pipeline propre au projet, où le noyau et les extensions sont ordonnés et lisibles. C’est l’objet du chapitre 11.2.

Cette composition répond à une réalité économique : le travail agentique est coûteux, et toutes ses étapes ne se parallélisent pas de la même manière.

L’analyse des surfaces externes se parallélise bien : chaque application est un périmètre borné, traité par un agent qui n’a pas besoin des conclusions des autres. C’est la consolidation qui rassemble ensuite.

L’analyse fonctionnelle approfondie, elle, se parallélise mal : plusieurs agents travaillant sur un même domaine produisent facilement des interprétations concurrentes qu’il faut ensuite réconcilier. La parallélisation n’y est justifiée que lorsque les domaines sont suffisamment indépendants, et jamais lorsque le gain d’exécution est inférieur au coût de réconciliation.

---

## 8. Deux modes d’exploitation : cadrage et delivery

KanopAI doit servir deux temporalités différentes sans les confondre.

### 8.1 Mode cadrage

L’objectif du cadrage n’est pas de comprendre exhaustivement chaque règle de gestion.

Il est de produire assez de matière fiable pour :

- détourer le périmètre ;
- identifier les modules fonctionnels ;
- consolider les entrants ;
- dénombrer les objets à transformer ;
- objectiver leur complexité ;
- construire des hypothèses ;
- préparer un lotissement ;
- estimer les charges ;
- identifier les risques et inconnues ;
- préparer le démarrage du delivery.

Dans ce mode, l’analyse fonctionnelle peut rester macro.

Pour chaque module ou parcours, KanopAI peut produire :

- une présentation synthétique ;
- les sources disponibles ;
- des contrôles de cohérence ;
- les métriques essentielles ;
- un niveau de couverture et de confiance ;
- les zones d’incertitude ;
- une pondération de complexité fondée sur des éléments observables.

Un cadrage peut assumer un niveau de confiance moyen plus bas qu’un delivery, à une condition : le dire. C’est précisément ce que le score permet d’annoncer sans se réfugier dans un avertissement général.

Il donne aussi au cadrage son meilleur ordre du jour d’atelier : la liste des affirmations bloquées sous le seuil faute d’une preuve non documentaire dit quoi demander, et à qui (chapitre 4.4). C’est la boucle du chapitre 6 appliquée au cadrage : on n’attend pas la documentation pour commencer, on commence pour savoir quelle documentation demander.

Le cadrage ne doit pas promettre ce qui relève du delivery.

Par exemple, la réconciliation exhaustive des règles, les ateliers détaillés de validation ou la définition pérenne des services métier cibles peuvent être amorcés, mais ne doivent pas nécessairement être placés sur le chemin critique du cadrage.

### 8.2 Mode delivery

Le delivery approfondit et maintient la connaissance sur le périmètre à transformer.

Il peut utiliser KanopAI pour :

- réconcilier les règles de gestion ;
- relever le niveau de confiance sur le périmètre à transformer, là où le cadrage pouvait s’en tenir à des hypothèses ;
- produire ou enrichir les spécifications ;
- analyser les impacts ;
- assister le découpage cible ;
- identifier des services métier candidats ;
- alimenter une démarche SDD ;
- générer du contexte pour des agents de développement ;
- construire des tests ;
- comparer l’existant et la cible ;
- vérifier la couverture de transformation ;
- conserver l’historique des décisions.

Le graphe issu du cadrage devient ainsi un **départ lancé**, et non un livrable jetable.

---

## 9. De la compréhension à la modernisation

KanopAI naît du deep reverse engineering, mais sa valeur ne s’arrête pas à la cartographie.

Une base fonctionnelle fiable et ancrée au code peut devenir l’entrée de plusieurs stratégies de modernisation.

### 9.1 Transformation fortement automatisable

Lorsque la cible est bien définie et que la transformation est répétitive, des agents spécialisés peuvent utiliser la connaissance produite pour générer, tester et vérifier les éléments cibles.

### 9.2 Transformation guidée par les spécifications

Lorsque la transformation est plus profonde, la base de connaissance peut alimenter une démarche de Spec Driven Development.

Le graphe fonctionnel et les preuves associées fournissent alors un contexte initial plus solide pour :

- rédiger les spécifications ;
- identifier les écarts ;
- découper les travaux ;
- maintenir le lien entre besoin, existant et implémentation ;
- vérifier la couverture de la cible.

KanopAI ne doit toutefois pas devenir un générateur de code obligatoire.

Sa responsabilité première est de produire une connaissance fiable et exploitable. Les modalités de forward engineering sont des usages situés en aval, potentiellement portés par des extensions ou par d’autres outils.

---

## 10. Simplicité : avancer sans bloquer sur le mineur

KanopAI mobilise des agents à de nombreuses étapes. Les agents qui l’exécutent sont considérés comme suffisamment compétents pour qu’on ne blinde pas chaque opération contre toutes les erreurs imaginables.

Surprotéger chaque étape coûte souvent davantage, en temps et en complexité, que le défaut évité.

Un problème mineur rencontré pendant la construction, lorsqu’il ne met pas en péril la fiabilité d’ensemble, peut être laissé passer.

Il doit être :

- identifié ;
- localisé ;
- consigné ;
- et rendu visible.

Il ne doit pas nécessairement être corrigé immédiatement ni bloquer l’avancement.

L’objectif est d’arriver rapidement à une première version utilisable et mesurable. Les cas probables mais non encore rencontrés sont documentés plutôt qu’implémentés préventivement dans le noyau.

Cette règle vaut particulièrement pour l’enquête inter-applicative. Un mécanisme d’échange non prévu ne doit pas déclencher l’écriture d’un support générique : il se traite en renseignant la skill sur ce patrimoine, et ne rejoint le catalogue que s’il se révèle récurrent ailleurs — sous forme de skill réutilisable, pas de détecteur.

Cette règle ne couvre jamais :

- la perte d’une preuve ;
- une affirmation fausse ;
- une réconciliation non fondée ;
- un silence transformé en certitude ;
- un score qui ne découle pas des preuves qu’il prétend résumer ;
- une affirmation restée sous le seuil et présentée comme acquise ;
- une modification d’ontologie glissée sans sa procédure (chapitre 11.3) ;
- un calcul dont les données de départ sont erronées ;
- une métrique précise construite sur des objets mal dénombrés.

Un défaut qui compromet l’opposabilité ou la confiance n’est jamais mineur.

---

## 11. Le système d’extension

Le système d’extension rend possible un noyau étroit.

Un patrimoine réel présente toujours quelque chose que le nominal ne prévoit pas — c’est le cas d’ajustement décrit au chapitre 3.6, généralisé à toutes les étapes :

- un ordonnanceur ;
- un progiciel paramétré ;
- un ESB ;
- un format propriétaire ;
- une contrainte réglementaire ;
- une source documentaire spécifique ;
- une méthode de chiffrage ;
- un besoin de test particulier ;
- un mécanisme de forward engineering.

Si chaque cas entre dans le noyau, le noyau devient un marécage.

Une extension ajoute au moins l’un des éléments suivants :

- **des attributs**, pour porter ce qu’un contexte a de particulier sur des types qui existent déjà ;
- **une capacité**, exécutée sur une production existante ;
- **une étape**, ancrée après un point nommé du processus ;
- **une règle de vérification**, propre à un contexte ou un usage ;
- **une vue**, permettant d’exploiter la connaissance pour un objectif donné.

Elle ne modifie pas silencieusement le noyau. Elle déclare :

- ce qu’elle consomme ;
- ce qu’elle produit ;
- **où elle s’ancre dans le processus** ;
- ce qu’elle affirme ;
- jusqu’à quel niveau de confiance ses affirmations peuvent monter ;
- comment ses résultats sont vérifiés ;
- et ce qui relève d’une mesure, d’une estimation ou d’un jugement.

### 11.1 L’ancrage dans le processus

Une extension n’est pas un outil que l’on lance à côté. Elle est **conçue pour prendre place dans le processus**, à un moment précis, et pour que ce moment soit nommable.

C’est à cela que sert la numérotation des six étapes du chapitre 6. Une extension déclare l’étape après laquelle elle se joue, et prend son rang à cet endroit :

- une extension ancrée après **2 — Préparer** devient **2.1** ;
- une deuxième au même endroit devient **2.2**, et ainsi de suite ;
- ces rangs disent l’ordre d’exécution, pas une hiérarchie de valeur.

Cet ancrage n’est pas décoratif. Il porte une exigence : **une extension ancrée après l’étape N consomme ce que les étapes 1 à N ont produit, et ne peut rien exiger de ce que l’étape N+1 produira.** Une extension qui aurait besoin d’une matière encore inexistante est mal ancrée — c’est le principe repris au chapitre 12.2, une extension s’ancre lorsque sa matière est prête.

Une extension peut ancrer plusieurs étapes distinctes, par exemple une extraction après 2 et une vérification après 4. Chacune est déclarée séparément, avec son propre contrat.

Une nuance, qui vient du chapitre 6 : certaines étapes sont **rejouables**, et Verser en est une. Une extension ancrée avant elle ne doit donc pas exiger ce qu’elle apporte, mais elle peut en profiter lorsqu’un versement a déjà eu lieu — et être rejouée après, comme le reste de ce qui en dépend. Ce qu’une extension ne doit jamais faire, c’est produire un résultat différent selon qu’un versement a eu lieu ou non **sans le déclarer**.

### 11.2 Le pipeline du projet

De cet ancrage découle ce que KanopAI vise réellement : **chaque projet exécute son propre pipeline**, composé du noyau et des extensions dont il a besoin, dans un ordre explicite et lisible.

Un pipeline de projet peut ainsi ressembler à ceci :

| Rang | Traitement | Origine |
|---|---|---|
| 1 | Délimiter | noyau |
| 2 | Préparer | noyau |
| 2.1 | Extraire le paramétrage de l’ordonnanceur maison | extension client |
| 3 | Indexer | noyau |
| 4 | Relier | noyau |
| 4.1 | Réconcilier les échanges portés par l’ESB | extension réutilisable |
| 4.2 | Contrôler la couverture face au référentiel d’architecture | extension réutilisable |
| 5 | Verser | noyau |
| 6 | Élever | noyau |
| 6.1 | Calculer les métriques de cadrage | catalogue |
| 6.2 | Chiffrer | catalogue |

Ce plan est une **production du projet**, pas une configuration cachée. Il doit pouvoir être lu, discuté et opposé : on doit voir d’un coup d’œil ce que le projet exécute, ce qui vient du noyau, ce qui vient du catalogue, ce qui est spécifique au client, et à quel moment chaque affirmation entre dans la connaissance.

Trois propriétés en découlent :

- **Un projet n’exécute pas tout.** Le rang dit l’ordre, pas l’obligation. Un cadrage peut s’arrêter au rang 4.2 ; un delivery peut reprendre le pipeline au rang 6.
- **Un rang peut être rejoué seul**, dès lors que ce qu’il consomme existe encore. Corriger une extension ne doit pas imposer de refaire l’enquête complète.
- **Ajouter une extension ne réécrit pas le pipeline.** Elle s’insère à son rang ; les traitements existants ne changent ni de place ni de comportement.

C’est ce mécanisme qui permet au noyau de rester étroit sans que les projets soient à l’étroit : le nominal reste six étapes, et chaque patrimoine construit autour d’elles la chaîne dont il a besoin.

### 11.3 Enrichir l’ontologie, ou la modifier

Le chapitre 3.5 pose que l’ontologie doit accommoder la grande majorité des patrimoines sans être modifiée. Le système d’extension doit donc distinguer nettement deux gestes que l’on confond facilement.

**Enrichir : le cas normal, et de loin le plus fréquent.**

Une extension ajoute des attributs, des sous-types ou des propriétés sur des types qui existent déjà. Un mécanisme d’échange inhabituel devient une valeur d’un type existant ; une caractéristique propre au client devient un attribut ; une classification sectorielle devient une qualification portée par des nœuds déjà là.

Cet enrichissement est local, sans procédure, et sans conséquence pour les autres patrimoines. Surtout : **les contrôles, les métriques et les requêtes du noyau continuent de fonctionner sans être touchés**, puisqu’ils portent sur des types qui n’ont pas bougé. C’est exactement ce que le chapitre 3.2 permet.

**Modifier : le cas dur, rare, et volontairement coûteux.**

Ajouter un type de nœud ou de lien, ou redéfinir un type existant, est une autre opération. Elle change le contrat sur lequel tout le reste est bâti.

Elle reste possible : un patrimoine peut présenter un objet que l’ontologie ne sait vraiment pas représenter, et le nier serait retomber dans le défaut inverse — une forme trop étroite qui force à mentir. Mais elle engage une procédure complète :

- **l’ontologie est versionnée**, et la modification est identifiée comme telle ;
- **tout ce qui s’exprime dessus est revu et revalidé** : contrôles de complétude et de cohérence, métriques, requêtes, vues, skills, agents et extensions qui manipulaient les types touchés ;
- **la connaissance déjà produite est reprise** — migrée vers la nouvelle version ou re-versée. Une base de connaissance qui reste dans une version d’ontologie abandonnée devient inexploitable par les capacités qui ont suivi, et c’est précisément ce que le chapitre 14 interdit de laisser arriver.

Ce coût n’est pas un accident de conception, c’est un signal. S’il se déclenche souvent, ce n’est pas la procédure qu’il faut alléger : c’est que l’ontologie du noyau est mal découpée, et le chantier du chapitre 3.5 n’est pas terminé.

**La question à se poser en premier**, face à un objet qui semble manquer : *est-ce vraiment un type nouveau, ou un type existant que je n’ai pas su reconnaître ?* Dans la grande majorité des cas rencontrés, c’est la seconde réponse.

### 11.4 Extension réutilisable

Elle est conçue pour être reprise sur plusieurs clients.

Exemples possibles :

- une skill sachant interroger un ordonnanceur répandu ;
- calcul générique de métriques de cadrage ;
- analyse d’impact ;
- préparation de spécifications ;
- comparaison entre ancien et nouveau système ;
- vérification de couverture d’une transformation.

Elle rejoint le catalogue KanopAI lorsqu’elle a démontré sa réutilisabilité.

### 11.5 Extension spécifique à un client

Elle répond à un contexte qui ne se généralise pas encore.

Elle reste isolée du noyau, sans obligation de généricité prématurée.

Elle peut être promue en extension réutilisable si le même besoin est rencontré ailleurs et si les éléments réellement communs sont identifiés.

### 11.6 Surcharge de projet

Un projet peut ajouter un comportement ou un attribut sans en faire immédiatement un standard KanopAI.

C’est la forme la plus courante d’extension, et la plus légère : l’ajustement d’une skill de découverte au patrimoine rencontré, tel que décrit au chapitre 3.6.

Une surcharge peut, par exemple :

- apprendre à un agent la façade d’appel d’un framework maison ;
- lui indiquer où vit réellement le routage d’un ESB ;
- lui transmettre ce qu’un atelier a établi sur un mécanisme d’échange ;
- produire un score de complexité ;
- porter une classification sectorielle ;
- ouvrir une vue réglementaire ;
- calculer une métrique propre à une méthode d’estimation.

Une surcharge de découverte reste soumise aux mêmes exigences que le reste : ce qu’elle fait affirmer à un agent doit rester traçable jusqu’à son fondement — le document, l’atelier ou le code qui l’a établi.

Le projet doit pouvoir adapter KanopAI sans forker son cœur ni rendre son spécifique obligatoire pour les autres patrimoines.

---

## 12. L’exemple de référence : le chiffrage

Chiffrer n’est pas cartographier.

Le noyau produit un graphe de cartographie, un graphe fonctionnel et les preuves associées. Il ne détermine pas automatiquement le coût d’une transformation.

Le chiffrage possède :

- son propre vocabulaire ;
- ses objets de mesure ;
- ses méthodes de pondération ;
- ses hypothèses ;
- ses règles de consolidation ;
- son niveau de précision attendu.

Il intervient lorsque la matière nécessaire existe.

Deux principes valent pour toutes les extensions.

### 12.1 Une extension déclare d’où vient ce qu’elle affirme

Un écran mesuré dans du code et un écran estimé à partir d’une cartographie historique ne portent pas le même niveau de preuve.

Une règle extraite du code, une règle mentionnée dans un document et une règle confirmée en atelier doivent rester distinguables.

Les fusionner sans conserver leur origine produit une précision apparente, mais fausse.

C’est la règle du chapitre 4 appliquée aux extensions : le niveau de confiance atteignable dépend de la nature de la preuve, et une extension déclare jusqu’où les siennes peuvent monter.

### 12.2 Une extension s’ancre lorsque sa matière est prête

Pondérer un écran en fonction de ses appels sortants suppose :

- que l’écran ait été identifié ;
- que son code ait été localisé ;
- que les appels aient été extraits ;
- que leur réconciliation soit suffisamment fiable.

Une extension exécutée trop tôt transforme des hypothèses en chiffres.

C’est ce que traduit son rang dans le pipeline : une extension de chiffrage ne s’ancre pas après 3 — Indexer, parce que les objets qu’elle prétend pondérer n’existent pas encore. Choisir le bon rang, c’est d’abord dire de quelle matière on a besoin.

---

## 13. Ce qui n’est pas une extension : le support d’un langage

Ajouter la lecture de PL/SQL, ABAP, COBOL ou d’un 4GL propriétaire n’est pas une extension métier KanopAI.

Cela relève de la capacité d’analyse technique.

Le support d’un langage ou d’un framework se développe dans l’analyseur compétent et se valide sur un échantillon réel par des mesures telles que :

- couverture des fichiers ;
- couverture des symboles ;
- couverture des appels ;
- taux d’éléments non reconnus ;
- précision sur les constructions pertinentes pour le projet.

| | Extension de langage | Extension KanopAI |
|---|---|---|
| Vit dans | l’analyseur ou son adaptation | le catalogue ou la surcharge projet |
| Change | ce que le système sait lire | ce que le système sait faire de ce qu’il lit |
| Se valide par | une mesure de couverture et de précision | une vérification de cohérence et d’utilité |
| Produit principalement | de la matière technique | une connaissance ou un usage supplémentaire |

Un extracteur PL/SQL n’est pas une brique métier. Une brique de chiffrage n’est pas un extracteur.

Un langage non couvert par l’analyseur ne bloque pas la démarche : des agents peuvent travailler directement sur les sources et remplir le graphe technique aux mêmes types (chapitre 6.3). Ce qu’ils y déposent est exploitable par les mêmes contrôles et les mêmes métriques — c’est tout l’intérêt d’une ontologie qui ne dépend pas de l’outil qui la remplit. Ce qui change : moins d’instruments, une couverture moins garantie, et une origine de dépôt qui pèse moins qu’une lecture.

Étendre l’analyseur est donc un investissement, pas un préalable — et son rendement est mesurable : il relève le plafond de confiance de tout ce qui repose sur ce périmètre (chapitre 4.1). C’est ce qui permet de le mettre en balance avec une autre dépense, un atelier par exemple, plutôt que d’en décider par principe.

---

## 14. Ce qui doit être vrai pour que KanopAI ait de la valeur

### Opposable

Toute affirmation conserve une source localisée et accessible.

La preuve doit continuer d’exister même lorsque la restitution change de forme.

Et elle porte un poids : rien de ce qui est affirmé n’est présenté sans le niveau de confiance qui lui revient, ni sans ce qui l’a produit (chapitre 4).

### Le silence est une réponse

Ne pas savoir doit être exprimable, conservé et requêtable.

Les absences doivent être qualifiées :

- source manquante ;
- format non supporté ;
- dépendance externe ;
- ambiguïté ;
- contradiction ;
- analyse non exécutée ;
- jugement à confirmer ;
- hypothèse restée sous le seuil, avec ce qui lui manque pour le franchir.

### Le coût est visible et décidé

L’enquête inter-applicative est agentique, donc coûteuse. C’est assumé : elle est menée une fois, et elle vaut ce qu’elle remplace en ateliers, en interviews et en mois de cadrage. Ce qui n’est pas acceptable, c’est un coût subi ou invisible.

Les opérations coûteuses sont identifiées, délimitées et déclenchées volontairement.

Ce qui est exigé ici est la **visibilité**, pas une limite. KanopAI ne plafonne pas la dépense d’une enquête et ne s’interrompt pas sur un budget : l’enquête vaut ce qu’elle remplace, et c’est le projet qui décide de la lancer ou non. Délimiter une opération, c’est savoir sur quel périmètre elle porte — pas lui donner un plafond.

Le projet doit pouvoir comprendre :

- ce qui consomme des appels de modèles ;
- ce qui est déjà acquis et ne doit pas être repayé ;
- ce qui est séquentiel ;
- ce qui est parallélisable, application par application ;
- ce qui devra être consolidé ;
- ce qui peut être limité à un périmètre ;
- ce qui ferait monter le plus d’affirmations au-dessus du seuil pour la dépense la plus faible.

### Ce qui a coûté cher ne se perd pas

Ce qu’un analyseur a lu peut être reconstruit depuis les sources, à volonté et à bas coût.

Ce qu’un agent a établi, non. Les jugements, les consolidations, les compléments déposés dans un graphe technique, les validations et les décisions ne doivent pas disparaître lors d’une réindexation, d’un changement de vocabulaire ou d’une reprise du projet plusieurs mois plus tard.

C’est la contrepartie du choix de rester agentique : puisque la découverte n’est pas mécaniquement rejouable à bas coût, ce qu’elle a produit doit être conservé avec soin.

Cela vaut d’abord pour les **éléments de preuve**. Le score étant calculé à partir d’eux, les perdre ne fait pas perdre un attribut : cela rend l’affirmation ni recalculable, ni défendable. Une règle de calcul qui évolue doit pouvoir être réappliquée à l’existant sans rejouer les agents.

Trois conséquences, et elles ne sont pas des détails d’implémentation : ce sont les conditions pour que la phrase ci-dessus soit vraie.

**Une preuve ne se repère pas par une position.** Un fichier et une ligne sont une citation, pas une identité (chapitre 2.6). Ce qu’une preuve désigne, c’est l’élément lui-même et la forme sous laquelle il se présente ; la position n’en est que l’affichage. Un ancrage bâti sur un numéro de ligne se perd au premier reformatage, et avec lui le jugement qu’il portait.

**Une réindexation statue, elle ne supprime pas.** Après une réindexation, chaque ancrage est soit intact, soit dérivé — ce qu’il désignait a changé de forme —, soit orphelin — ce qu’il désignait a disparu. Un ancrage dérivé ou orphelin est signalé, et il pèse sur la confiance de ce qui s’appuie dessus. Il n’est ni effacé, ni raccroché en silence à ce qui lui ressemble le plus : ce serait exactement le silence transformé en certitude que ce chapitre interdit.

**Ce qui a bougé se raconte.** Les preuves d’une affirmation s’accumulent, elles ne s’écrasent pas. Ses états successifs sont conservés, et chaque franchissement du seuil — dans un sens comme dans l’autre — est un événement daté et motivé. Un livrable remis en janvier doit pouvoir s’expliquer en mars : ce qui a changé sur une affirmation, et pourquoi, se répond sans rejouer un agent.

### Le niveau de profondeur est explicite

Une cartographie macro de cadrage ne doit pas être présentée comme une rétro-documentation exhaustive.

Chaque production annonce :

- son périmètre ;
- sa profondeur ;
- ses sources ;
- sa couverture ;
- le niveau de confiance de ce qu’elle contient, et ce qui reste en hypothèse ;
- ses exclusions ;
- son objectif d’usage.

### La forme est stable

L’ontologie des trois graphes ne change pas d’une mission à l’autre, et ce qu’un patrimoine a de singulier se loge dedans plutôt que contre elle.

C’est la condition de tout le reste : dès qu’elle bouge, les contrôles, les métriques, les requêtes et les extensions bâtis dessus deviennent suspects. Elle peut être modifiée, mais jamais discrètement, jamais sans version, et jamais sans reprendre ce qui en dépend (chapitre 11.3).

### Le noyau est indépendant du client

Le patrimoine, les configurations, les résultats et les spécifiques client restent séparés de l’actif réutilisable.

Une amélioration créée sur une mission peut renforcer KanopAI, mais le noyau ne doit pas devenir la copie de cette mission.

### L’actif reste un actif Capgemini

KanopAI sert à produire des livrables et à accélérer les prestations. Son utilisation dans une mission ne signifie pas automatiquement que son code, ses agents, ses skills ou ses mécanismes internes sont transférés au client.

Les livrables, les droits d’usage éventuels et les composants mis à disposition doivent être distingués explicitement dans le cadre de la mission.

C’est également là que se règle tout ce qui touche à la **confidentialité du patrimoine et à la conformité** : où les traitements s’exécutent, ce qui peut être transmis à un modèle, ce qui est conservé, par qui et pour combien de temps. Ce sont des clauses de mission, **pas des propriétés de KanopAI**. Le noyau ne porte ni exigence de conformité, ni mécanisme d’anonymisation, ni posture de sécurité par défaut : il s’exécute dans le cadre que la mission a négocié, et ce cadre ne se spécifie pas ici.

À ne pas confondre avec une **vue réglementaire sur le patrimoine du client** — savoir quelles applications portent quelle obligation, quelles données sont concernées. Celle-là est un usage métier légitime, et c’est une extension (chapitre 11).

---

## 15. Le contrat d’une étape KanopAI

Sans imposer une implémentation, toute capacité importante de KanopAI doit pouvoir répondre à neuf questions :

1. **Que consomme-t-elle ?**
2. **Que produit-elle ?**
3. **Après quelle étape s’ancre-t-elle ?**
4. **Sur quels types de l’ontologie s’exprime-t-elle, et en ajoute-t-elle ?**
5. **Quelles affirmations peut-elle créer ?**
6. **Quelles preuves doit-elle conserver ?**
7. **Jusqu’à quel niveau de confiance ses affirmations peuvent-elles monter ?**
8. **Combien coûte son exécution ?**
9. **Que se passe-t-il lorsqu’elle ne sait pas ?**

Une étape qui ne peut pas répondre à ces questions n’est pas suffisamment stabilisée pour entrer dans le noyau ou le catalogue.

---

## 16. Ce qui reste à décider

Ces questions restent ouvertes. Elles ne doivent être tranchées qu’après expérimentation.

| Question | Pourquoi elle est difficile |
|---|---|
| **Jusqu’où une seule ontologie peut couvrir les SI rencontrés** | C’est le chantier principal du chapitre 3.5. Trop étroite, chaque mission la modifie et la mécanisation s’effondre ; trop lâche, elle accepte tout et ne permet plus aucun contrôle. Le bon niveau ne se trouve que sur des patrimoines réels et variés. |
| **Ce qui doit être un type et ce qui doit être un attribut** | La distinction gouverne le coût d’une extension (chapitre 11.3). Elle est facile à trancher sur les cas évidents, beaucoup moins sur les mécanismes d’échange exotiques. |
| **Comment un jugement survit à un changement de vocabulaire** | Le chapitre 14 tranche l’ancrage : une preuve désigne l’élément et sa forme, jamais une position, et une réindexation statue au lieu de supprimer. Ce qui reste ouvert est l’étage au-dessus : ce que devient un jugement lorsque c’est la représentation elle-même qui change, et non le code. |
| **Comment calibrer le score de confiance** | Le principe est arrêté au chapitre 4 : des éléments observables, une règle unique, un seuil à 0,60, un plafond pour la preuve documentaire seule. Ce qui reste à établir sur un patrimoine réel : le poids relatif des familles de preuve, ce qui compte comme deux preuves indépendantes, et si 0,60 est le bon seuil. |
| **Comment consolider les deux extrémités d’un lien** | Une exposition et une consommation sont découvertes par deux agents distincts. Leur rapprochement dépend de conventions, de configurations, d’environnements, parfois d’un atelier. |
| **Comment représenter une frontière non analysable** | Une dépendance binaire ou externe est réelle même si son contenu n’est pas accessible. |
| **Jusqu’où l’agent descend avant de s’appuyer sur le graphe** | Tout relire coûte cher ; s’en remettre trop tôt au graphe fait manquer les mécanismes qu’il ne représente pas. |
| **Ce qu’un analyseur couvrira vraiment** | Cela ne concerne que les graphes techniques (chapitre 3.3) et se mesure patrimoine par patrimoine. Ce que l’analyseur ne lit pas doit être complété par des agents, ou déclaré comme trou. |
| **Où s’arrête le noyau** | Trop large, il devient impossible à maintenir. Trop étroit, chaque mission réinvente sa méthode. |
| **Quel niveau de graphe produire pendant un cadrage** | Il faut assez de profondeur pour chiffrer sans tenter de réaliser prématurément tout le reverse engineering du delivery. |
| **Comment paralléliser sans créer de dette de consolidation** | Les analyses par application se parallélisent bien, mais des agents indépendants peuvent nommer différemment les mêmes mécanismes et rendre la consolidation coûteuse. |
| **Comment traiter deux extensions de même rang qui affirment la même chose** | Deux traitements ancrés au même endroit peuvent produire des affirmations concurrentes sur un même objet ; il faut pouvoir dire laquelle prime, ou conserver les deux avec leur origine. |
| **Quand un ajustement client devient une capacité du catalogue** | Un mécanisme rencontré sur plusieurs patrimoines peut justifier une skill réutilisable, voire un outil ; le généraliser trop tôt fige une convention purement locale. |
| **Comment suivre la couverture fonctionnelle** | Le nombre de règles trouvées ne suffit pas si le dénominateur réel est inconnu. |
| **Comment maintenir la connaissance dans le temps** | Le chapitre 14 arrête la conservation : les preuves s’accumulent, les états successifs sont gardés, les franchissements du seuil sont datés et motivés. Ce qui reste à décider est l’effet : la fraîcheur pesant dans le score, ce qu’une modification du code fait à la confiance de ce qui reposait dessus, et à partir de quand une affirmation doit être réexaminée. |
| **Quel est le rôle exact de l’interface de consultation** | Le chapitre 5 tranche ce que le noyau garantit — l’interrogation — et ce qu’il ne prescrit pas — la forme des livrables. Ce qui reste ouvert est l’interface elle-même : ce qu’elle apporte au-delà de l’interrogation, sans devenir le centre de gravité technique de l’actif. |
| **Comment articuler reverse engineering et forward engineering** | La connaissance produite peut alimenter plusieurs méthodes de transformation sans imposer une chaîne unique. |

---

## 17. La règle de méthode

La première tentative a produit une règle plus importante que plusieurs de ses composants :

> **Mesurer avant d’écrire le code qui répare un manque.**

Deux diagnostics parfaitement plausibles peuvent conduire à des réponses opposées une fois les données sondées.

Un seuil que l’on pense devoir recalibrer peut être correct, tandis que le dénombrement en entrée compte les mauvais objets.

Une règle d’extraction que l’on veut enrichir peut être inutile parce que les appels recherchés ne se trouvent pas dans le périmètre supposé.

Avant d’ajouter une abstraction, une sécurité, un agent ou une extension :

1. observer le cas réel ;
2. mesurer le manque ;
3. identifier son impact ;
4. vérifier qu’il appartient bien à KanopAI ;
5. seulement ensuite choisir comment le traiter.

C’est cette règle qui gouverne la calibration du score : les poids et le seuil du chapitre 4 se règlent sur des affirmations réelles dont on connaît la valeur, pas sur une intuition de ce qu’une preuve devrait valoir.

---

## 18. La définition courte

KanopAI est une démarche agentique de compréhension et de transformation des patrimoines applicatifs.

Elle prépare les sources à la granularité applicative, indexe chaque application pour elle-même, fait dialoguer ces graphes techniques par une enquête agentique pour construire une cartographie inter-applicative, élève cette cartographie en graphe fonctionnel ancré aux preuves, puis rend cette connaissance exploitable pour le cadrage, l’analyse d’impact, la spécification, le chiffrage et la modernisation.

Son principe fondateur tient dans la forme :

> **KanopAI apporte l’ontologie des trois graphes ; les agents la remplissent ; ce qui s’exprime sur l’ontologie est mécanique, quel que soit le patrimoine.**

Son principe économique en découle :

> **laisser un analyseur lire chaque codebase, confier à des agents tout ce qui relie ces codebases entre elles, et conserver ce jugement pour ne pas le repayer.**

Son principe de confiance l’est tout autant :

> **ce qui n’est pas fondé n’est pas affirmé, et ce qui est affirmé porte le poids de ses preuves.**

Son principe d’architecture est volontairement minimal :

> **un noyau étroit, des capacités composables et des extensions isolées, plutôt qu’une application universelle impossible à adapter.**

Et son principe de découverte est un choix assumé :

> **la mise en relation des codebases se fait une fois : on la veut agile et juste, plutôt que mécanisée d’avance.**

C’est ce choix qui rend possible le dernier :

> **ce qu’un patrimoine a de singulier s’apprend en avançant, et se règle en ajustant une skill pour ce client — jamais en élargissant le noyau pour tout le monde.**
