# KanopAI : guide des agents

Ce fichier est lu par tout agent de code qui ouvre ce dépôt (Codex, Cursor ; Claude Code par `CLAUDE.md`, qui
l'importe).

**Tu veux installer ou utiliser un hub, pas modifier KanopAI ?** Suis `README.md`, section « Install a hub » : on prend
le zip de la dernière version, on ne construit rien depuis ce dépôt. Ne lance jamais `kanopai skills install` sur ce
dépôt : la commande écrirait dans ce fichier et dans `CLAUDE.md`. Le reste de cette page ne concerne que le développement.

## Le projet
KanopAI est le contexte partagé d'un système d'information : un hub qui reçoit ce que des lecteurs de code, des agents et
des ateliers établissent, le relie, et garde pour chaque élément son origine, ses preuves et son niveau de confiance. Il
ne produit rien lui-même : tout entre par une soumission, contrôlée, relue par une personne quand il le faut, puis
appliquée. Il s'ouvre par un serveur MCP (32 opérations) et par une page web en français (`/app`, quatre onglets :
Explorateur, Vues, Catalogue, Hub).

## Rôles
- Ronan est l'exécutif et le visionnaire : il donne une vision ou une idée, l'agent voit comment l'intégrer dans le projet.
- L'agent suit la vision et porte la mise en œuvre. Objectif permanent : **ne pas faire exploser la complexité**.
- Toute décision qui semble trop lourde, trop ambitieuse, ou qui ajoute un mécanisme au noyau, est **présentée à Ronan avant d'agir**, avec le coût, l'alternative plus simple et une recommandation. On avance à partir de sa réponse.
- Format des décisions : questions une par une, propositions, recommandation en premier.
- La base est jugée solide depuis le pilote initial (voir `docs/MVP-STATUS.md`) ; chaque nouveau chantier doit le confirmer, pas le supposer.
- Le hub reste léger et général : pas de précalcul stocké, rien de propre à une application. Ce qui s'affiche doit être compris par un consultant.

## Documents de référence
- `VISION.md` est le contrat. `docs/DESIGN.md` (conception), `docs/DECISIONS.md` (français, pour Ronan ; la partie 32 couvre les versions actuelles), `docs/MVP-BRIEF.md`, `docs/PILOT-REPORT.md`. `docs/MVP-STATUS.md` s'arrête à la v0.24 : ensuite, l'état est dans `docs/DECISIONS.md` et dans les notes de version GitHub.
- Un chantier = un brief `docs/<CHANTIER>-BRIEF.md` (anglais) avec les décisions prises, les faits mesurés, et "ce que done veut dire", avant tout code.
- Les décisions des agents qui méritent l'attention de Ronan vont dans `docs/DECISIONS.md`, en français, avec décision, pourquoi, alternatives rejetées, conséquence.
- Un document marqué « Historique » en tête décrit une ancienne version : ne pas le suivre.

| Pour toucher à | Lire |
|---|---|
| un écran | `frontend/README.md`, puis `docs/EXPLORER-BRIEF.md`, `docs/VIEWS-BRIEF.md` ou `docs/HUB-TAB-BRIEF.md` |
| un lecteur | `producers/<nom>/README.md`, `docs/PRODUCER-GUIDE.md` |
| le noyau ou le MCP (`server/`) | `docs/DESIGN.md` : schéma §2, ontologies §3, preuves et niveaux §4, soumissions §5, MCP §6 |
| une ontologie (`catalog/`) | `docs/DESIGN.md` §3, `docs/PRODUCER-GUIDE.md` §10 |
| les skills | `skills/README.md` |
| le zip et son lanceur | `docs/DELIVERY-BRIEF.md`, `scripts/package/`, `scripts/package/template/docs/README-FIRST.md` |

## Dépôt
- Jamais de commit direct sur `main`. Une branche par chantier. Fusion en avance rapide sur `main` et tag `vX.Y` sur décision de Ronan ; le tag construit et publie les trois zips.
- Commits conventionnels en anglais, petits. Pas de push forcé. Distant `origin` : dépôt privé `Wirlax/kanopai-hub` sur le compte GitHub personnel de Ronan (jamais le compte Capgemini) ; pousser après chaque fusion sur `main` et à la fin de chaque chantier. Les sessions cloud travaillent sur ce distant : elles n'ont pas le hub podman ni le code de la base d'entraînement ; tout ce qui lit le hub ou cette base reste en local.
- La base de code d'entraînement est publique (Apache OFBiz, décidé le 2026-10-19) ; aucun code ni document client n'entre jamais sur la machine ni dans le dépôt. `producers/*/runs/` n'est jamais commité.
- Le système est en anglais (code, ontologies, README, DESIGN, skills). Sont en français : `DECISIONS.md`, `PILOT-REPORT.md`, `VISION.md`, ce fichier et `CLAUDE.md`. Les écrans parlent français.
- Un changement qui se voit (commande, écran, lecteur, clé, ontologie) met à jour dans la même branche le document qui le décrit : `README.md`, ce fichier, `README-FIRST.md` ou le `README.md` du dossier.

## Outillage
- TypeScript sur Node 24 (type stripping, imports `.ts`, `import type`, pas d'enum), pnpm, Biome, Vitest. `mise install` puis `pnpm install --frozen-lockfile`. `pnpm lint` et `pnpm test` verts avant de considérer une tâche finie.
- `pnpm test` demande un Neo4j (podman, ou `KANOPAI_TEST_NEO4J_URI`). Sans lui, dans le cloud par exemple : `pnpm lint` et `pnpm test:unit`, et dire que l'intégration n'a pas été jouée.
- Un seul fichier de test : `pnpm exec vitest run --project unit <fichier>` (`--project frontend` pour un écran).
- Podman seulement. Stack de développement, clés et dépannage : `docs/DEV-STACK.md`. `REUSE_INDEX=1 podman-compose -f compose/podman-compose.yml up -d`. Jamais `down -v`. Le redémarrage du seul serveur par `podman restart` échoue (dépendance au conteneur d'indexation) : retirer les conteneurs `producer-codegraph` et `codegraph-index` sortis, puis `up -d`. Jamais deux Neo4j dans la VM de 3,7 Go.
- Clés de dev dans `compose/.env` (copie de `.env.example`, ignorée par git). Revues : `operator` et `steward` sont des personnes, `steward-2` existe ; personne n'approuve sa propre soumission. Exception : dans le zip, `solo_reviewer: operator` laisse le consultant seul approuver, avec son accord écrit.
- Ne jamais afficher la valeur d'une clé ou d'un mot de passe (`config/kanopai.env`, `compose/.env`) : lire les noms des réglages seulement.
- CodeGraph est installé sur ce dépôt (`.codegraph/`, ignoré par git) : utiliser `codegraph_explore` ou `codegraph explore` avant grep/Read. **Dans chaque worktree de travail, lancer `DO_NOT_TRACK=1 codegraph init -y .` avant de commencer**, l'index ne suit pas le worktree. Télémétrie CodeGraph coupée (`codegraph telemetry off`, `DO_NOT_TRACK=1` partout, y compris dans les conteneurs).
