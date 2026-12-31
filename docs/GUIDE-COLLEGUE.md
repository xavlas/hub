# Porter un cas d'usage seul avec ton agent : guide du collègue

> **Historique.** Conservé comme trace des premières versions de terrain ; il n'est plus livré dans le zip et les skills ne s'y réfèrent plus. Le guidage actuel est dans `skills/`.

Version v0.26. Tu essaies KanopAI chez toi, seul avec ton agent (Claude Code), sur une application de ton choix. Ton
agent mène le travail à partir de `docs/GUIDE-AGENT.md` du zip et de la méthode. Toi, tu installes le hub, tu donnes la
clé à l'agent, tu réponds à ses questions, tu donnes ou refuses ton accord quand il le demande, et tu relis ce qui
repart. Prévois une journée pour un premier livrable sur un petit périmètre, une deuxième si ton langage demande
d'écrire un lecteur.

## Ce que tu reçois, et ce que l'essai cherche à savoir

Le zip de ton système (son nom finit par `win-x64.zip` ou par `darwin-arm64.zip`) contient un hub complet qui
tourne sur ton poste sans installation, les skills, et trois documents que ton agent lit : `docs/METHOD.md` (la
méthode, étape par étape), `docs/USE-CASE-CARDS.md` (une fiche par cas d'usage) et `docs/GUIDE-AGENT.md`. Tu n'as pas
besoin de les lire ; ce guide te dit ce que tu as à faire.

L'essai : tu choisis **un** cas d'usage parmi les trois que la v0.26 porte, sur une application que tu as le droit
d'avoir sur ton poste (un projet open source, ton propre code ; jamais le code d'un client sans son accord écrit) :

| Cas | Ce que tu obtiens | Fiche |
|---|---|---|
| Une règle métier change | les règles d'un parcours lues dans le code, puis l'analyse d'impact d'une règle (où elle s'applique, quoi retester) | 1 |
| Du clic à la donnée | la chaîne d'un écran ou d'un point d'entrée jusqu'aux tables lues et écrites | 3 |
| La documentation tirée du code | le document d'un parcours, chaque affirmation avec sa source et son niveau | 4 |

Les cas « dépendances » (fiche 2) et « contributions » (fiche 5) n'existent que comme brouillons d'ontologie, sans
connecteur : ne les choisis pas pour cet essai.

La question : un consultant seul avec son agent, le zip et la méthode, arrive-t-il à charger les graphes dont son cas
a besoin, assez complets et fiables pour sortir le livrable ? Quand l'agent bloque, c'est un résultat : il le note et
passe à la suite. Ne le dépanne pas à sa place.

## Ce qu'il te faut

- Un poste Windows ou Mac (Apple Silicon), 16 Go de mémoire de préférence, 800 Mo de disque pour le hub plus les
  données (garder 15 Go libres pour un dépôt de 15 000 fichiers et plus).
- Claude Code, avec ton accès habituel au modèle.
- Le code de l'application, dans un dossier à toi.
- Trois chemins que tu connais, d'un point d'entrée (écran, adresse, API, traitement) jusqu'aux tables. Ce sont les
  témoins qui servent d'étalon. Si tu ne connais pas l'application, l'agent te les fera écrire en lisant le code, et
  ils seront notés « non indépendants ».

## Installer, démarrer, brancher l'agent (20 minutes)

| | Windows | macOS |
|---|---|---|
| Où dézipper | près de la racine d'un disque qui a de la place, par exemple `D:\kanopai` | un dossier de ton choix |
| La commande, dans un terminal ouvert dans le dossier dézippé | `.\kanopai.cmd` | `./kanopai.sh` |

Ne déplace plus le dossier ensuite. Plus bas, `kanopai` désigne l'une ou l'autre forme. Dans le terminal du hub, dans
cet ordre :

1. `kanopai start --open` (par exemple `.\kanopai.cmd start --open`). Le premier démarrage affiche une fois la clé `operator`
   et ouvre l'écran du hub : colle la clé dans l'écran de connexion. Garde ce terminal ouvert.
2. `kanopai keys --show` : la valeur de `KANOPAI_KEY_AGENT` est la clé de ton agent. Tu la copieras plus bas.
3. `kanopai skills install <dossier de ton projet>`. La commande copie les skills dans `<projet>/.claude/skills`, ajoute une
   section KanopAI à `CLAUDE.md` et `AGENTS.md`, et écrit `<projet>/.mcp.json`, qui déclare le serveur `kanopai` au
   port que ton hub utilise. La clé n'y est jamais écrite : elle vient d'une variable de ton terminal. Lance cette
   commande après `start`, pour qu'elle trouve le port.

Ouvre ensuite un second terminal dans ton projet, lance la ligne de ton terminal, et seulement ensuite
copie la clé de l'agent et colle-la à l'invite (copier la ligne après la clé effacerait la clé du presse-papiers). Rien
ne s'affiche quand tu colles, c'est normal. Lance ensuite `claude` :

| Terminal | La ligne |
|---|---|
| PowerShell | `$env:KANOPAI_API_KEY = [Net.NetworkCredential]::new('', (Read-Host 'Key' -AsSecureString)).Password` |
| Invite de commandes (cmd) | `set /p KANOPAI_API_KEY=Key:` (la clé s'affiche ; PowerShell la cache) |
| macOS (zsh) | `printf 'Key: '; read -rs KANOPAI_API_KEY; export KANOPAI_API_KEY; echo` |

Accepte le serveur `kanopai` quand Claude Code le propose, puis colle cette phrase en remplaçant les deux parties :

> Lis `<dossier du hub>/docs/GUIDE-AGENT.md` en entier et déroule-le. Le hub KanopAI est dans `<dossier du hub>`. Le
> cas d'usage choisi est `<règles et impact | chaîne | document>`.

Deux précautions : sous PowerShell, `set …` ne fait rien, il faut la ligne qui commence par `$env:` ; et ne colle jamais une clé dans
la conversation. Si Claude Code se ferme, repose la variable dans le même terminal avant `claude --continue`.

## Comment tu travailles avec ton agent

L'agent suit `docs/METHOD.md` et la fiche du cas choisi. Il commence par **cadrer la mission** (skill
`kanopai-mission-plan`) : il te demande une fiche de mission en un paragraphe (l'application, le cas, le périmètre, par
exemple un parcours ou un module, et ce que tu attends) et écrit `MISSION-PLAN.md` dans ton projet : les graphes
nécessaires, les lecteurs à lancer ou à adapter, le premier périmètre, les témoins. Il te le présente et attend ton
accord avant tout chargement. Ensuite il charge le code et lance les lecteurs, pose tes témoins au hub, **mesure la
couverture** (skill `kanopai-coverage`) et te dit quel maillon est faible et quelle action il propose. Quand deux
solutions coûtent très différemment, il te présente les deux avec une recommandation : c'est toi qui choisis.

Tu es seul, donc c'est toi qui approuves. Certaines soumissions attendent une décision humaine : une vue, un changement
de version d'ontologie, une proposition d'ontologie, une relecture qui casse des liens d'autres graphes. L'agent te
montre ce qui change et pourquoi, et te pose la question en une phrase. Si tu réponds oui, il lance
`kanopai review <soumission> approve --go "<tes mots>"` (ou `reject`, ou `kanopai decide <proposition> …` pour une
proposition d'ontologie). Ce que ton accord engage :

- la décision est enregistrée **à ton nom** (`operator`), avec tes mots tels quels, et l'écran « Revue » du hub
  l'affiche ; c'est exactement comme si tu avais cliqué toi-même ;
- un accord vaut pour **une** soumission ; « valide tout » ou « fais ce qu'il faut » n'est pas un accord, et l'agent
  doit te reposer la question ;
- si tu n'es pas sûr, réponds non ou demande à voir la soumission dans la page « Revue ».

Les écritures que le lanceur fait pour toi (déclarer l'application avec `kanopai app add`, poser les vues de départ au
démarrage) sont enregistrées à ton nom sans question, parce que ce sont tes commandes. Si tu ne fais que la chaîne ou
le document, il se peut que l'agent ne te demande aucune approbation : c'est normal.

Ce que l'agent écrit a un statut. Une affirmation lue dans le code est déposée avec sa source (fichier, ligne) et son
niveau. Une affirmation fonctionnelle (une règle métier, l'objectif d'une étape) reste une hypothèse tant qu'un
atelier ou ton accord enregistré ne l'a pas confirmée, et le livrable la présente comme telle. L'agent ne modifie pas
ton code et ne committe rien.

## Adapter les lecteurs à ton langage fait partie de l'essai

Le hub lit le code d'une trentaine de langages (classes, méthodes, appels). Les autres lecteurs livrés ont été écrits
sur des applications web Java d'un même style : écrans JSP, FreeMarker ou Velocity, servlets, Spring MVC, services
JAX-RS et JAX-WS, accès aux données par JDBC, Hibernate ou JPA, scripts de base Oracle et SQL Server. Si ton
application est faite autrement, le premier chargement donne le code et peu du reste. L'agent adapte alors un lecteur
ou en écrit un petit, avec le skill `kanopai-adapt` : il essaie d'abord un réglage, puis une vue, puis un petit script
qui lit tes fichiers et dépose ce qu'il trouve, et mesure avant et après chaque pas.

Un ordre de grandeur, pris d'une répétition faite avant l'envoi sur Apache OFBiz (le composant des commandes, 381
fichiers). OFBiz déclare ses points d'entrée dans ses propres fichiers XML, que les lecteurs livrés ne lisent pas : le
hub n'en voyait que 2 (les deux servlets). Une adaptation a suffi pour les points d'entrée : un script de 190 lignes,
une vingtaine d'actions de l'agent et un nouveau principal ajouté avec sa clé. Résultat : 382 points d'entrée au lieu
de 2, dont 87 reliés à leur code Java (23 %), et deux
témoins sur trois passés du niveau 0 au niveau 2. Le côté données n'a pas été atteint : OFBiz déclare ses tables en
XML et non en scripts SQL, et aucun lecteur ne les lit. Sur la première mission, adapter les lecteurs à un vrai code
Java a demandé une vingtaine d'heures ; un petit lecteur pour un format simple prend 30 minutes à 1 h 30.

Quand une adaptation demande un nouveau principal (un petit lecteur a sa propre clé), l'agent te prépare le bloc à
ajouter à `config/principals.yaml` : c'est toi qui l'ajoutes, qui crées la clé et qui redémarres (skill
`kanopai-operate`, section 3). Si tu préfères le laisser faire, la méthode décrit comment il ajoute la clé au fichier
sans jamais l'afficher (`docs/METHOD.md`, section 4).

## Les limites connues de cette version

| Ce que tu verras | Quoi faire |
|---|---|
| Des fichiers d'un langage (des scripts Groovy sur OFBiz, par exemple) ne sont nulle part dans le hub, et rien ne le signale, pas même la vue de ce qui n'a pas été lu | demande à l'agent de compter les fichiers par extension et de comparer avec ce qui est indexé ; ce qui manque est un manque à noter et, si ton cas en a besoin, un lecteur à écrire |
| Très peu de points d'entrée, ou des écrans presque tous sans lien (un framework avec ses propres fichiers de routes, des macros de gabarit, des écrans en TypeScript) | c'est l'adaptation décrite plus haut : un petit script, mesuré avant et après |
| L'application n'a pas de scripts SQL de création des tables : le hub n'a aucune table, et chaque chaîne s'arrête avant les données (rupture `no_data`, avec la commande à lancer d'abord) | le cas « chaîne » n'est pas atteignable sans écrire un lecteur du schéma (fichiers d'entités, ou catalogue de la base lu en lecture seule) ; choisis un autre cas ou fais-en ton adaptation |
| L'analyse d'impact ou la chaîne s'arrête sans prévenir quand le code appelle un service par son nom (un répartiteur, un bus de messages) ou passe par un moteur de transactions | les lignes rendues ont l'air complètes ; ce que l'agent trouve à la main est écrit « pas tiré du hub », et le trou est noté |
| Une table n'a aucun écrivain alors que le code y écrit (une suppression sur un objet tenu dans une variable, une écriture faite par le moteur de transactions) | compare avec tes témoins ; l'écart est un manque connu, à noter s'il gêne ton livrable |
| Les règles lues dans le code entrent dans le hub sans qu'on te demande rien, au niveau « asserted » | ce ne sont pas des règles validées : elles restent des hypothèses ; l'agent les fait relire par un second agent qui n'a pas vu son raisonnement (skill `kanopai-rules`), ou te demande d'ouvrir une seconde session Claude Code pour cela ; sans cette relecture, le livrable dit « non vérifié » |
| Une commande finit par « pending review » (code de sortie 3) sans dire quoi faire | l'agent te montre la soumission et te demande ton accord ; sans accord, elle attend |
| Après la déclaration d'une partie avec son propre dépôt (`app add <partie> --in <plateforme> --own-repo`), les commandes suivantes visent cette partie | l'agent préfixe les commandes par `APP=<application>` ; pense-y si un résultat semble vide |

Si le hub lui-même casse : `kanopai status`, puis `kanopai logs server --no-follow`, et note le message exact. Disque
presque plein : libérer de la place, puis `kanopai start`. « neo4j not ready » après un arrêt brutal : la base se répare,
attendre quelques minutes et relancer `kanopai start`. « port in use » : `kanopai start --port 3001 --bolt-port 7688 --http-port 7475`,
puis relancer `kanopai skills install <projet>` pour que `.mcp.json` prenne le nouveau port.

## Ce que tu renvoies, et comment

L'agent prépare le dossier `kanopai-retour/` de ton projet. Relis chaque fichier, ajoute ton avis en trois lignes, puis
envoie le dossier à Ronan :

- `RETOUR-ESSAI.md` : la fiche de synthèse, la même pour tous les essais (le cas choisi, les temps, les niveaux des
  témoins, le livrable obtenu ou non, ton avis) ;
- `JOURNAL-TERRAIN.md` : une entrée par adaptation, gardée ou abandonnée, et à la fin l'inventaire de fin de mission
  (ce qui a été ajouté ou modifié, classé « propre au client » ou « à remonter ») ;
- `KANOPAI-MANQUES.md` : ce que le hub, les skills ou la méthode n'ont pas su faire ;
- les pièces à remonter (un script de lecteur, la requête d'une vue, un fichier d'ontologie), en noms neutres.

Rien qui appartienne à un client : pas de nom de client, d'application, d'équipe ou de personne, pas de terme métier
propre, pas de chemin réel, pas de code copié. Restent sur ton poste : `MISSION-PLAN.md`, `kanopai-temoins.md`, le
livrable (sauf si l'application est publique), le dossier du hub et surtout `config/kanopai.env`, qui contient les
clés. Le hub n'écoute que sur ton poste (`127.0.0.1`) et n'envoie rien dehors ; Claude Code envoie à son modèle ce
qu'il lit, comme d'habitude. À la fin, arrête le hub : `kanopai stop`.
