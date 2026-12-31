# KanopAI — la vision

**Ce document remplace la version précédente**, conservée dans `VISION-v1.md`. Il dit ce qu'est KanopAI, ce qu'il garantit, comment on y collabore, comment on l'étend, et ce qui n'en fait pas partie. Il ne décrit ni l'architecture du code ni les technologies retenues. Quelques pistes techniques figurent au chapitre 11, à titre d'orientation seulement.

Ce qui change par rapport à la version précédente tient en deux phrases. **KanopAI n'est plus la démarche qui produit la connaissance, c'est le système qui la reçoit, la relie et la garde cohérente.** Et **ce système est central et partagé** : une seule instance par entreprise, alimentée par toutes les équipes, consultée par tous les agents.

La démarche, les étapes, les skills et les extensions existent toujours, mais elles vivent à côté du noyau, pas dedans.

Ce qui ne change pas est tout aussi important, et le chapitre 3 y est consacré : tout ce qui entre dans KanopAI est opposable, les manques sont des objets de première classe, et ce qui a coûté cher à établir ne se perd pas.

**Une règle de forme, qui vaut pour tout ce qui suit.** L'ambition est internationale, donc **le système est conçu en anglais** : noms des ontologies, des types, des classes de relations, des statuts, des opérations, du code et de la documentation produit. Ce document est écrit en français pour itérer vite, mais chaque terme du système y apparaît sous son nom anglais, en `code`, et c'est ce nom qui fait foi. Les agents traduisent dans un sens ou dans l'autre selon l'interlocuteur.

Ce qui est écrit ici est un point de départ à contester, pas un acquis.

---

## 1. Le problème

Dans une grande organisation, la connaissance du système d'information est dispersée. Une partie est dans le code, une partie dans des documents d'architecture plus ou moins datés, une partie dans des comptes rendus d'ateliers, une partie dans les têtes de quelques personnes, et une partie n'existe plus nulle part.

Chaque outil qui tente d'y remédier n'en voit qu'un fragment :

- un indexeur de code voit un dépôt, et rien de ce qui en sort ;
- un référentiel d'architecture voit ce que quelqu'un a bien voulu y saisir, à la date où il l'a fait ;
- un document fonctionnel décrit une intention, rarement ce qui s'exécute ;
- un agent de code décrit correctement ce qu'il lit et rate ce qui compte, les frontières ;
- un atelier produit une connaissance précieuse, consignée dans un compte rendu que personne ne reliera jamais au code.

Et chaque équipe refait ce travail pour elle-même. Deux équipes qui analysent deux applications qui se parlent produisent deux cartographies qui ne se parlent pas. Un agent qui aide un développeur sur l'application X ne sait rien de ce qu'un autre agent a établi sur Y la semaine précédente.

Le problème n'est pas l'absence d'outils d'analyse. C'est l'absence d'un endroit commun où leurs résultats se rejoignent, se citent mutuellement, et restent vérifiables dans le temps.

Quand un consultant cadre une migration, un décommissionnement ou une reprise, il reconstruit cet endroit à la main, dans des feuilles de calcul et des présentations. Le résultat vieillit dès sa livraison, et la mission suivante recommence.

KanopAI est cet endroit, et il est le même pour tout le monde.

---

## 2. Ce qu'est KanopAI

KanopAI est un **système de contexte d'entreprise, central et partagé**.

C'est un serveur, installé chez le client, qui héberge des **graphes** : un graphe technique par application, un graphe de cartographie du patrimoine, un graphe fonctionnel, un graphe de vocabulaire, un graphe par atelier ou par projet de transformation, et tout autre graphe dont une équipe a besoin. Il les stocke, il les relie entre eux, il en garantit la cohérence, et il les expose aux agents et aux humains par une interface standard.

KanopAI **ne produit rien lui-même**. Il ne lit pas de code, ne mène pas d'enquête, n'élève pas de graphe fonctionnel. Ce sont des outils et des agents extérieurs qui le font, et qui versent leur résultat dans KanopAI. Un indexeur comme CodeGraph verse un graphe technique. Un skill de mise en relation verse les liens qu'il a trouvés entre deux applications. Un atelier verse ses décisions. Une analyse d'un corpus documentaire verse la terminologie de l'entreprise.

Ce que KanopAI apporte, c'est ce qu'aucun de ces producteurs ne peut apporter seul :

- un **endroit unique** où leurs résultats coexistent, pour toutes les équipes ;
- une **identité commune** pour les objets dont ils parlent tous, afin que l'application X du graphe technique soit la même que celle du graphe fonctionnel, du compte rendu d'atelier et du glossaire ;
- une **forme commune** pour ce que chaque résultat porte, quel que soit son contenu : d'où il vient, qui l'a établi, sur quoi il repose, ce qu'il vaut, ce qui lui manque, et comment il se relie au reste ;
- une **cohérence** maintenue dans le temps, quand un graphe est réindexé, quand un nœud disparaît, quand une ontologie change de version, quand deux équipes versent sur le même objet.

L'intelligence ne vient pas du système. Elle vient des producteurs qui le remplissent et des agents qui l'interrogent. Ce que le système garantit, c'est que ce qu'ils y trouvent est fondé, situé et traversable.

L'ambition qui en découle est la suivante : **tout skill et tout agent qui travaille sur le SI sait que ce contexte commun existe**, le consulte avant d'agir, y verse ce qu'il établit, et peut proposer de l'étendre quand il rencontre quelque chose que le système ne sait pas représenter. Un skill d'adaptation, fourni avec KanopAI, doit permettre à n'importe quel outil ou skill existant d'apprendre à faire cela. Le système n'a pas de liste de cas d'usage : il est **extensible par proposition**, et les cas d'usage sont ceux que les équipes y apportent.

Ce que KanopAI a de propre n'est pas l'un de ses mécanismes pris isolément. La provenance, les ontologies de haut niveau, la validation de schéma et les référentiels d'architecture à base de graphe existent déjà, séparément. Ce qui n'existe pas, c'est leur combinaison au service d'un contexte **écrit par des agents, opposable, collaboratif, et où les manques sont des objets** que l'on peut requêter. C'est cette combinaison que ce document décrit.

Trois mots pour le dire :

> **KanopAI reçoit, relie, et garde cohérent.**

---

## 3. Ce qui ne change pas : les trois garanties

La version précédente de cette vision portait quatre propriétés. Trois d'entre elles survivent intégralement au changement de périmètre, et elles deviennent les garanties que le noyau applique à tout ce qui entre, quel que soit le graphe et quelle que soit l'équipe. La quatrième, le score calculé, est reprise sous une forme plus modeste au chapitre 6.

### 3.1 Tout est opposable

Toute affirmation déposée dans KanopAI porte ses preuves. Un client qui conteste une affirmation doit pouvoir demander « sur quoi vous vous basez ? » et recevoir une réponse localisée : un fichier et un élément, une configuration, un document et une section, un atelier daté, un résultat d'outil.

Ce que le système ne peut pas fonder, il ne l'affirme pas. Il le déclare comme non su, incomplet, contradictoire ou à confirmer.

Une preuve se désigne par ce qu'elle vise, pas par une position. Un numéro de ligne est une citation, utile en réunion, mais il meurt au premier reformatage. Ce qu'une preuve désigne doit survivre à la réécriture de ce qui l'entoure.

### 3.2 Le silence est une réponse

Ne pas savoir doit être exprimable, conservé et requêtable. Un manque n'est pas une absence dans le graphe, c'est un nœud ou un lien avec un statut : source manquante, format non supporté, dépendance externe non analysable, ambiguïté, contradiction entre deux sources, hypothèse sous le seuil avec ce qui lui manque pour le franchir.

Le constat d'un agent qui n'a rien trouvé est lui aussi une réponse, mais il ne fait pas disparaître une question : un verdict d'agent retire de la file le travail d'agent, jamais une question à poser à une personne ni une décision de gouvernance, qui restent listées avec ce que l'agent a cherché. Ce qu'un agent peut trancher est du travail d'agent et n'est jamais présenté comme une question ; ce qu'il a cherché sans pouvoir le trancher dans un processus, un modèle fonctionnel ou une initiative revient comme une question pour une personne, avec ce qu'il a cherché pour raison.

Un système qui déclare une frontière reste exploitable. Un système qui invente une relation contamine tout ce qui en découle.

### 3.3 Ce qui a coûté cher ne se perd pas

Ce qu'un indexeur a lu se reconstruit à volonté. Ce qu'un agent a établi, ce qu'un atelier a tranché, non. Ces résultats ne doivent disparaître ni lors d'une réindexation, ni lors d'un changement de version d'ontologie, ni lors d'une reprise du projet des mois plus tard, ni parce qu'une autre équipe a versé par-dessus.

Les preuves s'accumulent, elles ne s'écrasent pas. Les états successifs d'une affirmation sont conservés et datés. Un livrable remis en janvier doit pouvoir s'expliquer en mars sans rejouer un agent.

Ces trois garanties ne sont pas des propriétés d'une ontologie particulière. Elles sont ce que le noyau impose à toute ontologie. C'est l'objet du chapitre 6.

---

## 4. Le modèle : graphes, éléments, liens, ancres

KanopAI manipule quatre notions, et seulement quatre : `graph`, `node`, `link`, `anchor`. Les nœuds et les liens sont les deux formes d'un **élément** (`element`), et c'est l'élément qui porte la méta-ontologie du chapitre 6.

### 4.1 Le graphe (`graph`)

Un graphe est l'unité de production, de versement et de remplacement. Il porte :

- un **nom** ;
- un **responsable** (`owner`) : la personne ou l'équipe qui répond de sa cohérence et revoit ce qu'on y verse ;
- des **contributeurs** (`contributors`) : les outils, skills, agents et personnes qui y écrivent ;
- une **ontologie** déclarée et versionnée (chapitre 7) ;
- une **portée** (`scope`) : l'ensemble des ancres qu'il couvre. Un graphe `technical` a pour portée une application et un dépôt ; un graphe `landscape` a pour portée le patrimoine entier, et sa portée est alors dite globale ;
- une **version**, incrémentée à chaque soumission approuvée, et la date de cette soumission ;
- un **périmètre** déclaré : ce qu'il couvre, ce qu'il exclut, à quelle profondeur.

Un graphe est créé par sa première soumission, dans une ontologie du catalogue. Son responsable est par défaut l'équipe qui l'a soumis.

Un graphe technique produit par CodeGraph sur l'application X a de fait un seul contributeur, et il est remplacé en bloc quand CodeGraph est relancé. Un graphe de workshop a plusieurs contributeurs, et il est complété séance après séance. Dans les deux cas, **chaque nœud et chaque lien porte sa propre origine** (chapitre 6), et c'est elle qui dit qui a affirmé quoi, pas le graphe.

Le remplacement est l'opération structurante. C'est elle qui rend KanopAI compatible avec des producteurs qui ne savent rien les uns des autres : chacun ne touche qu'aux graphes dont il est contributeur, et ce qu'il y dépose est revu par le responsable (chapitre 5).

### 4.2 L'élément (`element`) : nœud et lien

Un nœud (`node`) représente une chose : un symbole, une règle, une décision, un terme. Un lien (`link`) représente une relation entre deux éléments. Les deux sont des éléments, et à ce titre :

- **le noyau attribue leur identifiant** au moment de la soumission. Un élément est adressé par son graphe et cet identifiant, et c'est cette adresse que les liens des autres graphes utilisent ;
- **le producteur fournit une clé naturelle** (`natural_key`), stable de son point de vue : le chemin symbolique que CodeGraph donne à un symbole, l'identifiant d'une ADR, le libellé normalisé d'un terme. C'est par elle qu'une nouvelle soumission retrouve l'élément qu'elle met à jour au lieu d'en créer un second. La stabilité de cette clé est de la responsabilité du producteur, et c'est elle qui décide, après un remplacement, si un élément est `intact` ou non ;
- **un lien relie deux nœuds**, et une ancre est un nœud. Un lien ne vise jamais un lien. Ce que l'on veut dire *d'un* lien se porte *sur* lui : ses preuves, son niveau, son statut et son origine sont ses propres champs, et contredire un lien, c'est déposer une preuve contraire sur ce lien (chapitre 6.2). Une décision qui semble porter sur une relation, par exemple migrer l'appel SOAP en REST, vise en réalité la surface exposée, qui est un nœud. Cette règle est aussi ce qui permet aux classes de relations d'être, dans le stockage, des types de relations natifs, et aux traversées par classe de rester un seul saut.

**On cherche avant de créer.** Un outil qui a ses propres identifiants, comme CodeGraph, les fournit comme clés naturelles et c'est réglé. Un producteur qui n'en a pas, un skill d'analyse fonctionnelle, un atelier, ne doit pas inventer des éléments qui existent déjà sous un autre nom. Le noyau expose, pour une ancre, les éléments déjà déclarés par type, avec leurs clés naturelles et leurs libellés. Le producteur les consulte, réutilise ce qui correspond, et ne crée que ce qui manque. C'est ce qui empêche trois skills de produire trois nœuds « règle de tarification » pour la même règle, et c'est une obligation du contrat d'écriture (chapitre 8.1).

Une ancre est aussi un élément, adressable et ciblable comme les autres (chapitre 4.4).

### 4.3 Le lien inter-graphes

Un lien qui traverse deux graphes, par exemple « l'appel SOAP émis ici atterrit là », « cette décision d'atelier concerne ce module » ou « ce terme du glossaire désigne cette table », **vit dans le graphe du producteur qui l'a trouvé**, et pointe vers des nœuds d'autres graphes.

Cette règle a trois conséquences, et chacune est voulue.

**Un graphe technique ne contient jamais de lien vers une autre application.** Ce n'est pas une limite, c'est sa définition. Ce qui relie les applications vit dans le graphe du skill qui les a reliées, comme la cartographie de la version précédente, généralisée à tout producteur.

**Réindexer une application ne détruit pas ce qui a été posé dessus.** Les liens posés par d'autres graphes sur le graphe technique de X ne sont pas dans ce graphe. Quand CodeGraph remplace le graphe de X, le noyau statue sur chacun de ces liens : la cible est intacte (`intact`), dérivée (`derived`, elle a changé de forme), ou orpheline (`orphaned`, elle a disparu). Un lien dérivé ou orphelin est signalé, pèse sur la confiance de ce qui s'appuie dessus, et n'est ni effacé ni raccroché en silence à ce qui lui ressemble le plus.

**L'origine d'un lien est toujours connue.** Un lien porte son origine, et appartient à un graphe qui a un responsable. On sait toujours qui a affirmé quoi, et qui en répond.

### 4.4 L'ancre (`anchor`)

Pour que les graphes parlent des mêmes objets, le noyau tient un **registre d'ancres** (`anchor registry`) : le référentiel des objets pivots du patrimoine, avec un identifiant stable, commun à toutes les équipes.

Les ancres sont de types fixes et peu nombreux : `application`, `repository`, `external_system` (système externe ou progiciel), `project`, `workshop`, `team`.

Le rattachement se fait à deux niveaux, et l'ontologie dit lequel s'applique :

- **au niveau du graphe**, par sa portée (chapitre 4.1) : un graphe `technical` déclare l'application et le dépôt qu'il décrit, et tous ses nœuds en héritent ;
- **au niveau du nœud**, par une **référence d'ancre** (`anchor_ref`) : un nœud qui représente ou concerne un objet pivot la porte explicitement. Un nœud « application » du `landscape`, un nœud « lot » du graphe `migration`, un terme du `vocabulary` qui nomme une application. L'ontologie déclare quels types de nœuds doivent en porter une, et le noyau le vérifie.

Le registre d'ancres est lui-même un graphe, d'ontologie `anchors`, dont le responsable est le rôle habilité du catalogue, et dont toute soumission est revue, sans exception à la règle d'auto-approbation. Une ancre est donc un élément comme les autres : adressable, ciblable par un lien, porteur d'une origine et d'un historique.

Tout graphe qui parle d'une application doit se rattacher à son ancre. C'est ce qui permet à une requête de traverser le graphe technique, le graphe fonctionnel et le graphe du workshop en sachant qu'elle parle de la même chose, quelle que soit l'équipe qui a produit chacun.

Il faut le dire nettement, parce que la version précédente refusait cette idée : **le registre d'ancres est un référentiel d'entreprise.** Avec un serveur unique où toutes les équipes versent, la liste des applications et de leurs identifiants est de fait la liste des applications du SI. Ce qui reste refusé, c'est le référentiel saisi d'avance et maintenu à part. Le registre d'ancres se construit par les versements : une ancre est créée quand un producteur en a besoin, par une personne habilitée ou par un producteur qui en a le droit, et elle est revue comme le reste. Elle n'est jamais déduite silencieusement.

Quand un producteur rencontre un objet pivot qui n'a pas d'ancre, il le déclare comme extrémité non résolue (`unresolved`), et c'est un manque requêtable au sens du chapitre 3.2. La liste des extrémités non résolues est la liste des ancres à créer.

### 4.5 La partition : ce qui rend l'échelle tenable

Un SI entier représente des millions de nœuds rien que pour les graphes techniques. Ce qui rend une requête possible à cette échelle n'est pas la souplesse de la méta-ontologie, c'est la façon dont le modèle est découpé :

- **les graphes sont des partitions** : une requête n'entre dans un graphe que si on le lui demande ;
- **les ancres sont des hubs** : une requête traversante part d'une ancre, suit les liens inter-graphes, et s'arrête aux frontières des graphes qu'elle n'a pas à ouvrir ;
- **les liens inter-graphes portent une classe de relation** (chapitre 6), ce qui permet de les suivre sans connaître l'ontologie du graphe d'en face.

Une requête « qu'est-ce qui dépend du service SOAP de X » parcourt la cartographie et le fonctionnel depuis l'ancre de X sans jamais ouvrir le graphe technique de Y, sauf si on veut descendre jusqu'au symbole. C'est cette propriété qu'il faut préserver à chaque évolution du modèle.

---

## 5. La collaboration : local, central, versement

Le serveur est unique, mais le travail ne s'y fait pas directement. Une équipe, un consultant ou un agent travaille sur une **copie locale** (`local`), et verse au central (`hub`) quand le résultat est satisfaisant. L'analogie avec git est volontaire, et ses limites sont dites plus bas.

### 5.1 Le local (`local`)

On ne clone pas un SI. Un local contient :

- une copie en lecture du **catalogue d'ontologies** et du **registre d'ancres** ;
- les **graphes dont on a besoin**, sélectionnés par ancre, en lecture ;
- les **graphes que l'on produit**, qui restent locaux jusqu'au versement.

Un local peut tourner sur le poste d'un consultant seul, pour une mission ou une démonstration, avec la même interface que le central. Ce qu'il produit n'a de valeur pour les autres qu'une fois versé.

### 5.2 Le versement proposé (`submission`)

Un versement n'entre jamais directement dans le central. Il crée une **soumission** (`submission`), que le noyau instruit et que le responsable du graphe approuve. Le terme est distinct de la proposition de nouveau type de graphe (`proposal`, chapitre 7.3) : une soumission apporte du contenu dans un graphe existant ou en crée un, une proposition demande une ontologie qui n'existe pas.

Une soumission vise un graphe et porte un **delta** : des éléments à créer ou à mettre à jour, retrouvés par leur clé naturelle, et des éléments à retirer. Elle peut en plus déclarer une **portée de remplacement** (`replace_scope`) : « tout ce qui est dans ce graphe sous ces ancres est remplacé par ce que je soumets ». CodeGraph soumet avec une portée de remplacement égale à l'application, et le noyau en déduit ce qui a disparu. Un atelier soumet un delta sans portée, et ne touche pas à ce que les autres contributeurs ont déposé.

L'instruction est mécanique et porte sur ce que le noyau sait vérifier (chapitre 9) :

- validation contre l'ontologie du graphe ;
- contrôles de complétude propres à cette ontologie ;
- liens d'autres graphes que ce versement rendrait dérivés ou orphelins ;
- manques, hypothèses et contradictions introduits ou résolus ;
- ancres référencées qui n'existent pas.

Le résultat de l'instruction est un **diff de graphe** (`graph diff`) lisible : ce qui est ajouté, ce qui est retiré, ce qui change de statut, et ce que cela casse ailleurs. C'est ce résumé que le responsable revoit, pas les nœuds un par un.

**Une soumission qui ne casse rien entre sans revue.** Si elle passe la validation, ne rend aucun lien d'un autre graphe `derived` ou `orphaned`, n'introduit aucune contradiction et ne touche pas au registre d'ancres, elle est approuvée automatiquement et le responsable en est informé après coup. La revue humaine est réservée à ce qui la mérite : une soumission qui casse quelque chose ailleurs, qui contredit une affirmation existante, ou qui demande une ancre. C'est ce qui empêche le responsable de devenir un goulot quand il est sollicité, ou un tampon quand il ne l'est pas, et ce qui garde le hub vivant quand personne ne revoit.

C'est là que l'analogie avec git s'arrête. Un diff textuel se relit, un diff de cinquante mille nœuds non. La revue humaine ne tient que si l'instruction mécanique a déjà fait l'essentiel, et si le diff est présenté au niveau des ancres et des statuts plutôt qu'au niveau des nœuds. Le diff de graphe est un objet de première classe du système, et un chantier à part entière.

### 5.3 Les conflits

Deux versements peuvent viser le même graphe en même temps, ou deux graphes peuvent affirmer des choses contradictoires sur le même objet.

Le premier cas est un conflit de versement. Il se résout comme dans git : le second versement est instruit contre l'état qui inclut le premier, et son auteur reprend ce qui ne passe plus.

Le second cas n'est pas un conflit, c'est une **contradiction**, et c'est une information que le système produit et conserve (chapitre 3.2). Les deux affirmations restent, avec leur origine et leurs preuves. Entre deux nœuds, la contradiction est un lien `contradicts` ; sur un lien, c'est une preuve contraire déposée dessus. Dans les deux cas le statut `contradiction` en découle. La trancher est un arbitrage humain, versé à son tour, et c'est la preuve la plus forte qui existe.

### 5.4 Ce que la collaboration exige du noyau

Trois choses entrent dans le noyau du fait de la collaboration, et elles n'y étaient pas dans la version précédente :

- des **droits d'écriture** par graphe et par ancre, et le rôle de responsable qui revoit ;
- la **lecture ouverte à tous** : l'intelligence commune n'a de sens que si tout le monde la voit. Ce qui ne doit pas être vu de tous ne doit pas être versé, et cela se règle en amont. C'est le défaut, pas une impossibilité : le découpage par ancre (chapitre 4.5) permet d'introduire plus tard des droits de lecture par ancre sans changer le modèle. Si ce jour vient, une requête traversante renvoie ce que le demandeur peut voir, et lui dit qu'il existe des choses qu'il ne voit pas, pour que le silence reste une réponse ;
- l'**identité des personnes et des équipes** dans l'origine de chaque élément, à côté de celle des outils.

---

## 6. La méta-ontologie

Chaque graphe suit sa propre ontologie. Mais tout nœud et tout lien, dans tout graphe, porte un socle commun que le noyau impose et que les producteurs ne peuvent pas omettre. C'est ce socle qui fait que les trois garanties du chapitre 3 tiennent partout, que des agents peuvent raisonner sur un graphe sans en connaître l'ontologie, et que des requêtes peuvent traverser un SI entier.

C'est aussi là que se tient l'équilibre le plus délicat du système : **une méta-ontologie assez souple pour relier à peu près n'importe quoi à n'importe quoi, et assez rigide pour rester requêtable à l'échelle d'un SI.** Ces deux exigences tirent dans des sens opposés, et le socle ci-dessous est la façon de les tenir ensemble.

### 6.1 L'origine

Quel outil ou skill a déposé cet élément, lancé par quelle personne, de quelle équipe, dans quelle version du graphe, à quelle date. L'origine est par nœud et par lien, pas par graphe.

### 6.2 Les preuves (`evidence`)

Une liste d'éléments de preuve, chacun typé par **famille** (`evidence_family`) : `code` (code lu), `configuration`, `contract` (contrat d'interface), `document`, `human` (atelier ou arbitrage humain), `inference` (inférence d'agent), `tool` (résultat d'outil). Chaque élément dit ce qu'il désigne et s'il appuie ou contredit l'affirmation.

**Une famille se vérifie, elle ne se déclare pas.** Un agent qui dit avoir lu du code produit une inférence tant que ce qu'il désigne n'a pas été retrouvé. Une preuve de famille `code` ne vaut `code` que si elle **se résout** vers un nœud existant d'un graphe `technical`. Sinon le noyau la rétrograde en `inference`, et l'affirmation qu'elle porte plafonne à `hypothesis`. La même règle vaut pour `configuration` et `contract` dès qu'un graphe porte ces objets, et pour `document` dès qu'un corpus est versé. C'est une opération mécanique, et c'est elle qui empêche une référence inventée de bonne foi de porter une affirmation. Un producteur n'est pas puni d'avoir lu ce que l'indexeur ne couvre pas : ce qu'il dépose reste, mais au niveau qui est le sien tant que personne ne l'a confirmé.

### 6.3 Le niveau de confiance (`confidence`)

Il n'est pas choisi par le producteur. Il prend l'une de **trois valeurs ordonnées** : `hypothesis` < `asserted` < `confirmed`. Il est **plafonné par la famille de preuve** la plus forte présente, selon une règle unique du noyau :

| Famille de preuve | Plafond | Pourquoi |
|---|---|---|
| `document` | `hypothesis` | Décrit une intention ou un état passé, rarement ce qui s'exécute |
| `inference` | `hypothesis` | Un raisonnement d'agent, aussi bon soit-il, n'est pas une observation |
| `code` | `asserted` | Le comportement exécuté, à condition que la preuve se résolve (chapitre 6.2) |
| `configuration` | `asserted` | Même régime que le code |
| `contract` | `asserted` | Un contrat d'interface engage, même s'il peut mentir sur l'implémentation |
| `tool` | `asserted` | Un outil déterministe lit, il ne juge pas. Ce qu'un indexeur dépose a pour preuve l'exécution de l'outil, et c'est ce qui donne aux graphes `technical` leur niveau |
| `human` | `confirmed` | Un atelier ou un arbitrage est le niveau le plus haut, et le moyen le moins cher de faire monter un lot entier d'affirmations |

Trois règles complètent la table :

- une preuve contraire fait descendre d'un niveau, et la contradiction est elle-même une information produite ;
- un élément qui s'appuie sur un lien `derived` ou `orphaned`, ou sur un graphe partiellement couvert, est plafonné par ce sol incomplet ;
- **seule une personne confirme ; le code peut affirmer.** Un nœud qui ne repose que sur des documents ou des inférences monte à `asserted`, jamais à `confirmed`, tant qu'un lien de la classe `implements` va vers lui depuis un élément que le code établit : un écran, un service ou une méthode qu'un lecteur déterministe a lus, au niveau `asserted` sur une preuve `tool` ou `code`. Le code montre que l'étape existe, et l'on ne demande à une personne que ce qu'aucun code ne montre. Quand ce lien ou cet élément disparaît, ou qu'un arbitrage réfute le lien, le nœud redescend au niveau de ses propres preuves. Un manque déclaré ne monte jamais. Le noyau dit aussi **sur quel lien** repose cette montée : si au moins un des liens qui réalisent le nœud est lui-même `asserted` ou mieux, la réalisation est établie ; si tous ne sont que des `hypothesis` (un agent a deviné le lien depuis un document), le nœud reste `asserted` mais sa réalisation est **à vérifier**, l'explication le dit, et la file de travail demande à un agent de vérifier le lien dans le code. Un écran qui existe ne prouve pas, à lui seul, qu'il réalise cette étape.

La version précédente prévoyait un score continu, calibré sur des patrimoines réels. Cette calibration n'a pas eu lieu, et un score à deux décimales qui n'a pas été calibré produit une précision apparente et fausse. Ce document retient donc des **niveaux discrets** et des plafonds par famille, qui sont la partie de l'ancienne règle que l'on peut appliquer de façon fiable dès maintenant. Un score plus fin pourra venir ensuite, s'il est calibré.

### 6.4 Le statut (`status`)

Le statut est un champ distinct du niveau, et il est **dérivé** par le noyau. Il prend l'une de cinq valeurs, dans cet ordre de priorité :

| Statut | Quand |
|---|---|
| `gap` | L'élément est un manque déclaré par le producteur (extrémité non résolue, source absente, format non lu), ou un lien dont la cible a disparu (`orphaned`) |
| `contradiction` | Une preuve contraire existe, ou un lien `contradicts` vise l'élément |
| `to_confirm` | L'élément dépend d'un lien `derived` ou `orphaned`, ou son niveau a baissé depuis sa dernière confirmation |
| `asserted` | Le niveau est `asserted` ou `confirmed`, sans contradiction ni dépendance fragile |
| `hypothesis` | Tous les autres cas |

Le niveau dit ce que valent les preuves. Le statut dit ce qu'on peut faire de l'élément : entrer dans un livrable en tant qu'affirmation, y entrer en tant que question, ou figurer dans la liste de travail de ce qui reste à établir.

### 6.5 L'historique

Les preuves s'accumulent, les états successifs sont conservés, et chaque changement de statut est un événement daté et motivé.

### 6.6 Les classes de relations (`relation_class`)

C'est l'élément qui tient la souplesse et la rigidité ensemble.

Chaque ontologie définit ses propres types de liens, aussi précis qu'elle le veut : « appelle via SOAP », « implémente la règle », « a été tranché en atelier ». Mais **tout type de lien doit se rattacher à une classe de relation** définie au niveau de la méta-ontologie, et l'ensemble des classes est **fermé et petit**.

Première liste proposée, à contester :

| Classe | Ce qu'elle dit | Exemples de types de liens qui s'y rattachent |
|---|---|---|
| `contains` | A est composé de B | module contient classe, parcours contient étape, projet contient lot |
| `precedes` | A vient avant B | étape précède étape, lot précède lot, version précède version |
| `depends_on` | A ne fonctionne pas sans B | appel, import, consommation d'un service, lecture d'une table |
| `implements` | A réalise B | méthode implémente règle, écran implémente étape de parcours |
| `concerns` | A parle de B sans le modifier | document concerne application, atelier concerne module |
| `decides` | A tranche le sort de B | ADR décide du service, arbitrage décide de la contradiction |
| `contradicts` | A et B ne peuvent pas être vrais ensemble | affirmation contredit affirmation |
| `same_as` | A et B désignent un seul objet | réconciliation d'une exposition et d'une consommation |
| `derives_from` | A est une version ou une transformation de B | cible de migration dérive de l'existant, nœud dérivé après réindexation |
| `denotes` | A est un nom pour B | terme du glossaire désigne table, acronyme désigne application |

Les requêtes traversantes portent sur les classes. « Qu'est-ce qui dépend de X » suit tous les liens de classe `depends_on` vers X, quel que soit le graphe qui les porte et quel que soit le nom précis que son ontologie leur donne. Les ontologies raffinent, elles ne redéfinissent pas.

Ajouter une classe est une évolution de la méta-ontologie. C'est rare, versionné, et cela engage tout ce qui a été bâti dessus. Si une ontologie ne trouve aucune classe pour un de ses liens, la première question est la même que pour les types : *est-ce vraiment une relation nouvelle, ou une classe existante que je n'ai pas su reconnaître ?*

Le principe qui tient tout ce chapitre :

> **Un producteur dépose des preuves, jamais une confiance, et rattache chaque lien à une classe. Le noyau en déduit le niveau et rend le lien traversable, de la même façon pour tout le monde.**

---

## 7. Les ontologies, le catalogue, et comment il grandit

Chaque graphe déclare l'ontologie qu'il suit : quels types de nœuds, quels types de liens et leur classe, quels attributs, quelles règles de bonne formation. Cette ontologie est versionnée et commune à toutes les équipes.

### 7.1 Validation stricte, enrichissement libre

Une ontologie est un document déclaratif, versionné, que le noyau lit pour valider et qu'un agent lit pour savoir ce qu'un graphe contient et comment y écrire. Elle déclare :

- ses **types de nœuds**, avec leurs attributs typés, et pour chacun s'il doit porter une référence d'ancre, et de quel type ;
- ses **types de liens**, avec pour chacun sa classe de relation (chapitre 6.6) et les types de nœuds admis à chaque extrémité, y compris des types d'autres ontologies pour les liens inter-graphes ;
- ses **contraintes de complétude**, prises dans un **vocabulaire fixe et petit** que le noyau sait évaluer. Première liste : « tout nœud de type X porte au moins un lien de classe C », « tout nœud de type X porte une référence d'ancre de type Z », « tout lien de type L a une cible résolue ou un statut `gap` », « tout nœud de type X a un attribut A renseigné ». Ce vocabulaire est borné à dessein : une contrainte doit rester lisible par un agent et évaluable sans connaître le patrimoine. Ce qui ne s'exprime pas dedans n'est pas une contrainte d'ontologie, c'est une analyse, et elle appartient à un skill.

À l'écriture, le noyau **valide** chaque nœud et chaque lien contre l'ontologie du graphe. Un type inconnu est refusé. C'est ce qui empêche un graphe de dériver vers « tout est un élément relié à un autre élément », forme qui accepte tout et ne permet plus aucun contrôle.

En revanche, **enrichir** est libre : ajouter des attributs à un type existant, porter une qualification propre au client, une valeur de mécanisme inhabituelle, une classification sectorielle. Dans la grande majorité des cas, ce qu'un patrimoine a de singulier se loge dans l'ontologie sans la changer. Un mécanisme d'échange exotique est une valeur, pas un nouveau type.

**Modifier** une ontologie, c'est en publier une nouvelle version. Les graphes qui la suivent déclarent la version qu'ils utilisent, et migrent ou sont reversés. Ce coût est volontaire : s'il se déclenche souvent, c'est l'ontologie qui est mal découpée, pas la procédure qui est trop lourde.

### 7.2 Le catalogue (`catalog`)

Les ontologies réutilisables forment un **catalogue**. Les trois ontologies de la version précédente en sont les premières entrées :

- `technical`, une par application, reprise de l'indexeur retenu, CodeGraph aujourd'hui, et figée telle quelle ;
- `landscape` (cartographie), une par patrimoine : applications, surfaces exposées, consommations, mécanismes d'échange, frontières non analysables, extrémités non résolues ;
- `functional` : domaines, parcours, capacités, règles, écrans, données, et le rattachement de chacun aux éléments techniques qui l'implémentent.

D'autres s'y ajoutent dès qu'un besoin récurrent apparaît : `vocabulary` (terminologie de l'entreprise), `workshop` (atelier et ses décisions), `adr` (registre de décisions d'architecture), `migration` (projet de migration et ses lots), `regulatory` (vue réglementaire sur le patrimoine), et `governance`, le graphe de gouvernance décrit ci-dessous.

Une ontologie décrit la **forme de nos productions**. Ce n'est pas un modèle du SI que le client devrait concevoir d'avance.

### 7.3 Proposer un nouveau type de graphe (`proposal`)

Le catalogue ne grandit pas par décret. Il grandit parce qu'un agent ou une personne, en travaillant, rencontre quelque chose que le système ne sait pas représenter.

Un agent qui pense cela ne crée pas un graphe. Il **pousse une proposition** (`proposal`) au central, qui dit :

- **pourquoi** un nouveau graphe est nécessaire, et ce qui manque aujourd'hui ;
- **quelle ontologie** il suivrait : types de nœuds, types de liens, et la classe de relation de chaque lien ;
- **à quelles ancres** il se rattacherait ;
- **avec quels graphes existants** il s'interfacerait, et par quels liens ;
- **qui le remplirait**, et avec quelles familles de preuves.

La proposition est instruite en deux temps. D'abord par un skill d'instruction, qui peut mobiliser un modèle important, et dont la première tâche est de répondre à la question qui compte : *est-ce vraiment un type de graphe nouveau, ou un enrichissement d'une ontologie existante que l'agent n'a pas reconnue ?* Dans la grande majorité des cas, c'est la seconde réponse, et la proposition se transforme en enrichissement. Si le besoin est réel, le skill propose les classes de relations et les liens avec l'existant.

Ensuite par une **décision humaine**, portée par un rôle habilité. Une ontologie n'entre au catalogue que si un **producteur s'engage à la remplir**. Un catalogue de graphes vides est un catalogue mort.

L'approbation publie l'ontologie au catalogue. Elle ne crée aucun graphe : le premier graphe de cette ontologie naît de la première soumission du producteur engagé, comme n'importe quel autre.

### 7.4 Le graphe de gouvernance (`governance`)

Les propositions, leurs justifications, les instructions, les décisions et les engagements de production sont eux-mêmes un graphe dans KanopAI, suivant l'ontologie `governance` du catalogue. Le système se décrit avec ses propres moyens. Une requête peut demander « pourquoi ce graphe existe, qui l'a proposé, qui l'a validé, et qui s'est engagé à le remplir », et recevoir une réponse fondée et datée comme pour n'importe quelle autre affirmation.

---

## 8. Les producteurs

Un producteur est tout ce qui écrit dans KanopAI : un indexeur, un skill, un agent, un outil d'import, un humain en atelier. Les producteurs sont **hors du noyau**. Ils évoluent à leur rythme, mission par mission, équipe par équipe, sans que le noyau bouge.

C'est là que vit tout ce que la version précédente appelait la démarche : les étapes, l'enquête inter-applicative, l'élévation fonctionnelle, les extensions, les surcharges de projet. Rien de cela n'a disparu. Cela a changé de place.

### 8.1 Le contrat d'écriture

Un producteur respecte un **contrat d'écriture**, qui remplace le contrat d'étape de la version précédente. Il doit pouvoir répondre à neuf questions :

1. **Dans quel graphe écrit-il**, et avec quelle ontologie ?
2. **À quelles ancres se rattache-t-il** ?
3. **Que consomme-t-il** des autres graphes, et comment réagit-il si cela manque ?
4. **Quels types de nœuds et de liens produit-il**, et à quelle classe chaque lien se rattache-t-il ?
5. **Quelles familles de preuves dépose-t-il**, et donc jusqu'à quel niveau ses affirmations peuvent-elles monter ?
6. **Que fait-il quand il ne sait pas** ? La réponse attendue est : il dépose un manque, jamais une invention.
7. **Que remplace-t-il** quand il est rejoué ? Son graphe en entier, ou une partie délimitée ?
8. **Au nom de qui écrit-il** ? L'origine doit porter la personne ou l'équipe, pas seulement l'outil.
9. **Comment retrouve-t-il ce qui existe déjà** ? Par ses propres identifiants s'il en a, sinon en consultant les éléments déjà déclarés sous l'ancre avant d'en créer (chapitre 4.2).

Un producteur qui ne peut pas répondre à ces neuf questions n'est pas prêt à écrire dans KanopAI.

### 8.2 Le skill d'adaptation (`onboarding skill`)

L'ambition du chapitre 2, que tout skill et tout agent du SI sache que le contexte commun existe, ne se réalise pas en réécrivant chaque outil. Elle se réalise par un **skill d'adaptation** (`onboarding skill`), fourni avec KanopAI, qui prend un skill ou un outil existant et lui apprend à :

- consulter le catalogue et les ancres avant d'agir ;
- lire les graphes pertinents pour sa tâche, par ancre ;
- verser ce qu'il établit, dans la bonne ontologie, avec ses preuves et ses classes de relations ;
- déposer un manque plutôt qu'une invention ;
- pousser une proposition quand il rencontre ce que le système ne sait pas représenter.

Ce skill est possible parce que les ontologies sont déclaratives et lisibles par un agent, et parce que le contrat d'écriture est le même pour tous. C'est le producteur de référence : si l'adaptation d'un outil courant ne peut pas se faire en quelques itérations, c'est le contrat ou les ontologies qui sont trop obscurs, pas l'outil.

### 8.3 Le cycle d'ajustement

Le cycle d'ajustement de la version précédente reste le mode de travail normal : un skill tente, bute sur une convention locale, est renseigné par un document ou un atelier, puis rejoué. Ce cycle est possible parce que le skill est hors du noyau et que la forme de ce qu'il dépose, elle, ne bouge pas.

---

## 9. Ce qui est mécanique, ce qui reste agentique

La version précédente posait que ce qui s'exprime sur l'ontologie est mécanique, quel que soit le patrimoine. Ce principe reste vrai, à deux niveaux.

**Sur la méta-ontologie**, et donc sur tout graphe sans exception, le noyau sait :

- vérifier que toute affirmation porte ses preuves, son origine et la classe de ses liens ;
- déduire les niveaux de confiance et les statuts ;
- lister les manques, les hypothèses et les contradictions, avec ce qui leur manque pour monter ;
- statuer sur les liens après un remplacement de graphe ;
- instruire un versement et produire son diff ;
- suivre une relation d'une classe donnée à travers tous les graphes ;
- raconter l'historique d'une affirmation.

**Sur chaque ontologie déclarée**, le noyau sait aussi :

- valider la bonne formation ;
- évaluer les contraintes de complétude que cette ontologie déclare dans le vocabulaire fixe du chapitre 7.1, par exemple « chaque application ancrée a-t-elle un graphe technique ? », « chaque appel sortant a-t-il une extrémité résolue ou déclarée non résolue ? », « chaque règle fonctionnelle est-elle rattachée à quelque chose de technique ? », « chaque terme du glossaire désigne-t-il au moins un objet ? » ;
- dénombrer et mesurer sur des types, jamais sur des technologies.

Ce que le noyau ne fait jamais, c'est **découvrir**. Il ne détecte pas d'appel inter-applicatif, n'infère pas de parcours fonctionnel, ne rapproche pas une consommation d'une exposition, n'extrait pas de terminologie. Ces opérations dépendent du patrimoine et sont confiées à des agents. Le noyau sert à vérifier, dénombrer et interroger ce que les agents ont déposé, et à leur dire où l'enquête n'est pas finie.

> **Le noyau ne découvre rien. Il rend visible ce qui est établi, ce qui est fragile, et ce qui manque.**

---

## 10. Le scénario de référence

Le scénario suivant est celui que KanopAI doit rendre naturel. Chaque étape est un producteur différent, souvent une équipe différente, et aucun ne connaît les autres.

**Deux applications indexées, par deux équipes.** L'équipe de l'application X lance CodeGraph en local, obtient un graphe technique rattaché à l'ancre de X, et le verse. L'instruction vérifie l'ontologie technique, ne trouve rien à redire, le responsable approuve. L'équipe de Y fait de même, une semaine plus tard, sans rien savoir de X. Le central contient deux graphes qui ne se connaissent pas, et le contrôle de complétude de la cartographie signale que deux applications ancrées ne sont reliées à rien.

**Un skill de mise en relation.** Un consultant lance un skill qui lit les deux graphes techniques depuis son local, comprend comment ce patrimoine exprime ses sorties, et produit un graphe de cartographie : X expose un service SOAP, Y le consomme, lien de classe `depends_on`, preuve dans tel fichier de X et telle configuration de Y. Ce qu'il n'a pas su rapprocher reste une extrémité non résolue. Au versement, le diff montre un lien affirmé, trois extrémités non résolues, et deux ancres référencées qui n'existent pas encore. Le responsable de la cartographie crée les ancres et approuve.

**Une analyse fonctionnelle.** Un autre skill, nourri de documentation et d'un atelier, verse un graphe fonctionnel : un parcours, ses étapes, les règles identifiées, chacune rattachée par un lien `implements` aux symboles des graphes techniques. Les règles fondées sur la documentation seule restent des hypothèses, sauf celles qu'un lien `implements` rattache à un symbole que l'indexeur a lu : le code les affirme. Seules celles confirmées en atelier atteignent le niveau le plus haut.

**Un graphe de vocabulaire.** Une analyse de corpus documentaire extrait la terminologie de l'entreprise et la verse dans un graphe de vocabulaire : chaque terme porte ses occurrences comme preuves documentaires, et un lien `denotes` vers l'ancre, la table ou le service qu'il nomme quand le rapprochement est possible. Les termes qui ne désignent rien de connu sont des manques : c'est la liste des objets du SI dont on parle sans les avoir modélisés.

**Un workshop de migration.** Une série d'ateliers produit un graphe suivant l'ontologie `migration` : des lots, des décisions, des ADR, chacune reliée par `decides` ou `concerns` aux applications, aux services et aux règles. La décision de migrer le service SOAP en REST pointe vers le lien de cartographie trouvé plus haut et vers les règles fonctionnelles qu'il porte.

**Une proposition de nouveau graphe.** En cours d'atelier, un agent constate que les contraintes réglementaires discutées ne trouvent place dans aucune ontologie. Il pousse une proposition : un graphe `regulatory`, avec des nœuds obligation et texte de référence, des liens `concerns` vers les applications et les données, et un rattachement aux ancres `application`. Le skill d'instruction vérifie que ce n'est pas un enrichissement du graphe `functional`, confirme le besoin, propose un lien `contradicts` possible entre une obligation et une règle de gestion. Le rôle habilité approuve, l'équipe conformité s'engage à le remplir. La proposition, l'instruction et la décision sont dans le graphe de gouvernance.

**Une réindexation.** Six mois plus tard, X a changé. L'équipe de X relance CodeGraph et verse. L'instruction statue : le symbole visé par le lien de cartographie existe toujours, le lien reste `intact` ; une règle fonctionnelle pointait vers une méthode qui a été renommée, le lien est `derived` et la règle redescend en `to_confirm` ; une autre méthode a disparu, le lien est `orphaned` et c'est un `gap` requêtable. Le diff le montre, le responsable approuve, et le responsable du graphe fonctionnel est notifié de ce qui a bougé chez lui. Rien n'a été effacé, rien n'a été raccroché en silence.

**Une question.** Un agent, dans l'outil de travail d'un développeur de Y, demande : « qu'est-ce qui dépend du service SOAP de X, comment l'appelle-t-on dans le métier, et quelles décisions ont été prises à son sujet ? » La réponse traverse cinq graphes produits par cinq équipes, et chaque élément porte son origine, ses preuves et son niveau.

Ce scénario est le test de la vision. Si une étape ne peut pas se dérouler comme décrit, c'est la vision qu'il faut corriger, pas le scénario.

---

## 11. Posture et déploiement

### 11.1 Un serveur central, installé chez le client

KanopAI est installé chez le client, en une instance unique pour le SI. Pendant une mission, c'est l'équipe qui la mène qui l'installe et l'alimente en premier. Les équipes du client y versent ensuite, directement ou via des outils adaptés.

À la fin de la mission, le client peut le garder, avec la connaissance produite, sous licence d'usage. Le noyau, les ontologies du catalogue, les skills et les agents restent un actif Capgemini. Ce qui est transféré, ce qui est mis à disposition et ce qui reste chez Capgemini sont distingués explicitement dans le cadre de chaque mission.

Cette posture est un choix intermédiaire. KanopAI n'est pas un produit que le client opère seul dès le premier jour, parce que l'on ne sait pas encore le supporter à cette échelle. Ce n'est pas non plus un outil démonté en partant, parce que la promesse d'une intelligence commune ne tient que si elle survit à la mission et continue d'être alimentée.

### 11.2 L'interface standard

KanopAI expose un serveur MCP, accessible par HTTP, qui est le moyen normal par lequel les agents lisent, versent et proposent. C'est par lui que les skills travaillent, et c'est lui qui applique le contrat d'écriture, les règles de validation et le processus de versement.

L'interface est un **jeu d'opérations fixes et bornées**, pas un langage de requête ouvert. En lecture : le voisinage d'une ancre, la traversée depuis un élément par classe de relation avec une profondeur, les éléments d'un graphe par type et par statut, les preuves et l'historique d'un élément, les manques et contradictions d'un graphe ou d'une ancre, le catalogue et ses ontologies. En écriture : soumettre, proposer, et consulter l'instruction d'une soumission. Chaque opération respecte la partition du chapitre 4.5 : aucune ne permet à un agent de parcourir le SI entier sans le demander ancre par ancre. Ce choix borne le coût d'une requête, rend la méta-ontologie effective à la lecture, et évite que chaque agent ait à connaître le schéma de stockage. Ce que les opérations ne couvrent pas est un signal pour en ajouter une, pas pour ouvrir le moteur aux agents.

Il existe pourtant des consommateurs pour qui ces bornes ne conviennent pas : un projet de cartographie poussée qui veut construire une vue orientée du SI entier, le frontend, un outil spécialisé qui a besoin de requêtes que personne n'a prévues. Pour eux, KanopAI offre un **second niveau d'accès, en lecture seule et non borné** : le `read layer`. Il expose le modèle logique entier, graphes, éléments, liens, ancres et toute la méta-ontologie, dans un langage de requête ouvert. Il n'expose jamais le schéma physique, et il ne permet aucune écriture : tout ce qui entre dans KanopAI passe par une soumission, y compris ce qu'un consommateur privilégié aurait calculé.

Dans le MVP, ce read layer ne demande rien à construire, à une condition de discipline : **le schéma physique de la base est le modèle logique**. Les labels et propriétés du stockage sont exactement ceux des chapitres 4 et 6, rien d'interne ne se mélange aux éléments sans être marqué comme tel, et le read layer est un accès en lecture seule à cette base, avec le schéma documenté. Changer de moteur plus tard obligera à fournir une couche de compatibilité, et c'est un coût accepté.

Les deux niveaux lisent la même chose. Le MCP borné est bâti sur le read layer, pas à côté, et c'est ce qui empêche l'un des deux de dériver.

Un local expose la même interface. Un skill ne sait pas s'il parle à un local ou au central, sauf au moment de verser.

### 11.3 L'interface visuelle

Une interface permet de voir les graphes, de naviguer entre eux, de lire les preuves, de suivre les manques, de revoir un diff de versement et d'instruire une proposition. C'est une porte d'accès à la connaissance produite et au processus de collaboration. Elle n'est pas le cœur de l'actif, et aucune capacité du noyau ne doit en dépendre.

Elle est le premier consommateur du read layer, et c'est là que se joue son intérêt : construire **des vues à la demande**, des graphes calculés qui montrent le SI sous un angle choisi, les dépendances d'un lot de migration, les règles d'un domaine avec leur niveau, les ancres sans graphe technique. Une vue est un calcul en lecture, elle n'est pas persistée. Si une équipe veut la conserver et la relier au reste, elle devient un graphe, et elle entre par une soumission comme tout le reste.

Ce document se concentre sur la partie serveur.

### 11.4 Ce que le noyau porte en matière de sécurité

La version précédente ne mettait aucune posture de sécurité dans le noyau. La collaboration oblige à en mettre une, et une seule :

- des droits d'**écriture** par graphe et par ancre ;
- un rôle de **responsable** par graphe, qui revoit les soumissions qui cassent, contredisent ou demandent une ancre, les autres entrant seules ;
- un rôle **habilité** pour les décisions de catalogue ;
- une **lecture ouverte** à tous ceux qui ont accès au serveur, avec la possibilité, prévue mais non construite, de droits de lecture par ancre (chapitre 5.4).

Ce qui relève de la confidentialité du patrimoine, de ce qui peut être transmis à un modèle, de l'hébergement et de la conservation, se règle en amont et dans le cadre de chaque mission. Ce qui ne doit pas être lu de tous ne doit pas être versé.

### 11.5 Pistes techniques

À titre d'orientation seulement, et sans engagement :

- un stockage de graphes avec propriétés, où chaque graphe nommé est une unité de versement et de remplacement, et où les ancres sont des nœuds à part ;
- des ontologies exprimées dans un format déclaratif, versionné, lisible par le noyau pour valider et par les agents pour comprendre ce qu'un graphe contient et comment y écrire ;
- les preuves comme objets distincts, référencés par les nœuds et les liens, pour qu'elles s'accumulent sans écraser ;
- un journal des changements d'état et des versements, pour l'historique et le diff ;
- un local qui est le même logiciel que le central, avec une synchronisation par ancre et un mécanisme de proposition ;
- des droits d'écriture et des rôles de revue, qui sont la seule exigence de sécurité portée par le noyau.

**Pour le MVP, le stockage est Neo4j.** C'est une décision prise, pas une piste, et elle est compatible avec tout ce qui précède à condition de la traduire ainsi :

- les dix classes de relations sont les dix types de relations de la base ; le type de lien de l'ontologie est une propriété de la relation. Une traversée par classe est native et tient en un saut ;
- toute la méta-ontologie d'un lien est portée en propriétés de la relation, ce qui est possible parce qu'un lien ne vise jamais un lien (chapitre 4.2) ;
- un graphe est un nœud, et chaque élément porte l'identifiant de son graphe en propriété indexée ; le hub est une seule base, parce que les liens inter-graphes doivent y vivre ;
- l'historique est un journal d'événements modélisé en nœuds, la base n'ayant pas de versionnement natif ;
- l'export et l'import du local passent par les outils de la base ;
- le read layer est un accès Cypher en lecture seule. Ce que l'édition retenue permet en matière de droits par rôle est à vérifier avant de promettre cette lecture seule autrement que par convention ou par un proxy.

Et deux pistes plus lointaines, qui découlent du read layer :

- des **MCP spécialisés**, construits par un projet pour ses propres besoins, qui lisent le read layer et exposent des opérations optimisées pour une famille de questions. Ils ne font que lire ; s'ils produisent quelque chose qui mérite d'être conservé, ils le soumettent. Un skill pourrait un jour en générer un à partir d'une description des questions à servir ;
- un read layer servi par une **API propre** plutôt que par la base elle-même, le jour où le moteur change ou où la base ne doit plus être exposée.

---

## 12. Le MVP

KanopAI se construit comme une plateforme, et le contenu vient ensuite. C'est un choix : l'intérêt du système repose sur un noyau solide dans lequel on intègre des graphes, pas sur un premier graphe autour duquel on bricole un noyau. Le MVP est donc **la plateforme entière au niveau du contrat**, et non un sous-ensemble de chapitres.

Concrètement, le MVP contient tout ce que ce document décrit, exposé par le MCP, et le MCP ne change pas quand les pièces décrites ci-dessous mûrissent. Un producteur adapté au MVP reste adapté ensuite.

**Ce qui est complet dès le MVP**, parce que c'est bon marché et sans inconnue :

- les graphes avec leur portée, les éléments avec identifiant noyau et clé naturelle, les liens avec leur classe, les ancres et leurs références ;
- la méta-ontologie entière : origine, preuves et leur résolution, niveaux, statuts dérivés, historique ;
- la validation d'ontologie, les contraintes de complétude du vocabulaire fixe, le catalogue avec ses premières entrées, l'enrichissement et le versionnement ;
- la soumission avec instruction mécanique et auto-approbation de ce qui ne casse rien ;
- la proposition de nouveau type de graphe, enregistrée dans le graphe `governance`, instruite par un skill extérieur et approuvée à la main ;
- les droits d'écriture et les rôles ;
- le MCP, avec toutes ses opérations, et la recherche des éléments déjà déclarés sous une ancre ;
- le read layer, sous la forme d'un accès Cypher en lecture seule à la base Neo4j, dont le schéma est le modèle logique (chapitre 11.5).

**Ce qui est présent en version simplifiée, et déclaré comme tel**, parce que la version aboutie dépend de ce que l'on apprendra sur de vrais graphes :

| Capacité | Version du MVP | Ce qui mûrira ensuite |
|---|---|---|
| **Le `graph diff`** | Structurel : ajouts, retraits et changements de statut, comptés par ancre, par type et par classe, avec la liste de ce qui casse ailleurs | Une présentation qu'un responsable peut relire en quelques minutes, dont la bonne granularité ne se trouve qu'en revoyant de vraies soumissions |
| **Le `local` et le `hub`** | Le même logiciel, synchronisé par export et import de graphes sélectionnés par ancre, sans suivi continu | Une synchronisation incrémentale, un rafraîchissement du local, et une sémantique des conflits propre aux graphes |
| **Le statut des liens après remplacement** | Calculé sur les clés naturelles telles que l'indexeur les donne, et mesuré : combien de liens restent `intact` après une réindexation réelle | Un rattachement qui survit au renommage et au déplacement, si les identifiants de l'indexeur ne suffisent pas |

Ces trois simplifications sont des positions explicites, pas des oublis. Chacune a un critère de sortie : une revue de soumission tenue par un responsable réel, une mission menée en local puis versée, une réindexation qui ne perd pas ce qui a coûté cher.

Le premier contenu versé dans le MVP est celui de la version précédente de cette vision : des graphes `technical` par application, un graphe `landscape`, un graphe `functional`, pour un cadrage. Ce n'est pas le but de la plateforme, c'est son premier test.

---

## 13. Hors du noyau

Pour que le noyau reste étroit, il faut dire ce qui n'en fait pas partie. Tout ce qui suit existe, a de la valeur, et vit dans les producteurs, le catalogue ou les livrables.

- **Le processus de mission** : délimiter, préparer, indexer, relier, verser, élever. Ce sont des skills et des agents qui l'exécutent. Le noyau ne connaît pas d'étapes ni de rangs.
- **Le pipeline de projet** et l'ancrage des extensions. Un projet compose ses producteurs comme il l'entend. Le noyau voit des graphes et des versements.
- **Les modes cadrage et delivery**. Ce sont des profondeurs et des périmètres différents, portés par les graphes eux-mêmes.
- **Le chiffrage, l'analyse d'impact, la spécification, le forward engineering**. Ce sont des consommateurs des graphes, éventuellement producteurs d'autres graphes.
- **Les livrables**. Le noyau garantit l'interrogation. Ce qu'on en tire pour le client est l'affaire du consultant.
- **Le support des langages**. Il se développe dans l'indexeur compétent et se mesure sur des échantillons réels.
- **La découverte**, sous toutes ses formes : mise en relation, élévation fonctionnelle, extraction de terminologie, instruction d'une proposition. Ce sont des skills.
- **La confidentialité et la conformité** au-delà des droits d'écriture et de revue : des clauses de mission.

---

## 14. Ce qui reste à décider

Ces questions se tranchent après expérimentation, pas sur le papier.

| Question | Pourquoi elle est difficile |
|---|---|
| **La liste exacte des classes de relations** | Dix classes sont proposées au chapitre 6.6. Trop peu, et des liens se rattachent de force à une classe qui ne leur va pas ; trop, et les requêtes traversantes redeviennent dépendantes de chaque ontologie. La liste se stabilise en adaptant de vrais outils. |
| **Le vocabulaire exact des contraintes de complétude** | Quatre formes sont proposées au chapitre 7.1. Chaque ontologie du catalogue dira si elles suffisent, et la tentation d'en ajouter une par cas particulier est exactement ce que le vocabulaire fixe doit résister. |
| **La lecture seule du read layer selon l'édition de la base** | Si l'édition retenue ne porte pas de droits par rôle, le read layer n'est en lecture seule que par convention ou derrière un proxy, et il faut choisir lequel. |
| **Le jeu exact d'opérations du MCP** | Les opérations du chapitre 11.2 couvrent le scénario de référence. Les premiers skills adaptés diront ce qui manque, et chaque ajout doit rester borné par la partition. |
| **À quoi ressemble un diff de graphe lisible** | C'est ce qui rend la revue humaine possible. Au niveau des ancres et des statuts, sans doute, mais la bonne granularité ne se trouve qu'en revoyant de vrais versements. |
| **Jusqu'où va le registre d'ancres** | Six types sont proposés. Trop étroit, les graphes ne se rejoignent pas ; trop large, c'est un référentiel à part, exactement ce que l'on refuse. |
| **Qui crée une ancre, et quand** | Un producteur rencontre une application que personne n'a ancrée. Il la déclare non résolue, mais entre ce moment et la création de l'ancre, ce qu'il a produit reste partiellement rattaché. |
| **Que faire d'une ancre renommée ou fusionnée** | Deux équipes ont ancré la même application sous deux noms. La fusion est un lien `same_as` ou une opération du registre, et tout ce qui pointait sur l'une doit continuer de fonctionner. |
| **Comment statuer sur un lien après remplacement** | `intact`, `derived`, `orphaned` suppose que l'on sache reconnaître un nœud d'une version à l'autre. Cela dépend de l'ontologie, et l'ontologie technique est celle de CodeGraph. |
| **Comment gérer des versements concurrents sur un même graphe** | L'instruction du second contre l'état qui inclut le premier est le principe, mais un graphe de workshop alimenté par trois équipes en même temps mettra ce principe à l'épreuve. |
| **La fraîcheur d'un local** | Un local qui a lu la cartographie il y a un mois produit un versement instruit contre une cartographie qui a changé. Quand et comment rafraîchir. |
| **Comment calibrer les plafonds** | Les niveaux discrets sont fiables, mais le poids relatif de deux preuves de même famille, et ce qui compte comme deux preuves indépendantes, se mesurent sur des patrimoines réels. |
| **Ce qui doit être un type et ce qui doit être un attribut** | La distinction gouverne le coût d'une évolution d'ontologie. Facile sur les cas évidents, pas sur les mécanismes exotiques. |
| **Quand une proposition devient une ontologie du catalogue** | Le processus du chapitre 7.3 est posé. Ce qui reste à voir, c'est combien de propositions sont en réalité des enrichissements, et si le rôle habilité tient la charge. |
| **Jusqu'où un agent lit le graphe avant de lire le code** | Tout relire coûte cher ; se fier trop tôt au graphe fait manquer ce qu'il ne représente pas. |
| **Comment maintenir la connaissance dans le temps** | La fraîcheur d'une preuve, l'effet d'une modification du code sur ce qui reposait dessus, et le moment où une affirmation doit être réexaminée. |
| **Ce que l'interface visuelle apporte au-delà de l'interrogation et de la revue** | Sans devenir le centre de gravité technique de l'actif. |

---

## 15. La définition courte

KanopAI est un système de contexte d'entreprise, central et partagé.

C'est un serveur qui héberge des graphes produits par des outils, des agents et des ateliers de toutes les équipes, chacun suivant une ontologie déclarée. Il les relie par un registre d'ancres commun et des liens inter-graphes classés, impose à tout ce qui entre une forme commune faite d'origine, de preuves, de niveau de confiance et de statut, instruit chaque versement avant qu'il n'entre, et garde l'ensemble cohérent quand un graphe est remplacé.

Son principe fondateur :

> **KanopAI reçoit, relie et garde cohérent. Il ne découvre rien ; ce sont les producteurs qui découvrent, et les agents qui interrogent.**

Son principe de confiance :

> **Un producteur dépose des preuves, jamais une confiance. Le noyau en déduit le niveau, de la même façon pour tout le monde.**

Son principe de collaboration :

> **On travaille en local, on verse au central, et rien n'entre sans avoir été instruit et revu.**

Son principe d'architecture :

> **Un noyau étroit qui impose une méta-ontologie et un petit ensemble fermé de classes de relations, un catalogue d'ontologies qui en portent le contenu et qui grandit par proposition, des producteurs hors du noyau qui évoluent équipe par équipe.**

Et le test qui vaut pour tout ce qui précède :

> **Si une question qui traverse plusieurs graphes produits par plusieurs équipes ne peut pas recevoir une réponse fondée, située et datée, ce n'est pas la question qui est mauvaise, c'est le système.**
