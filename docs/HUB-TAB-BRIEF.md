# Hub tab — brief

Status: approved by the product owner on 2026-12-23 (screen and keys). Branch `feat/hub-tab`, from `main` after v0.30.
The doubtful link type (section 6) is a study: not approved, not built.

## 1. Purpose

The Hub tab answers one question for a consultant: is my graph well filled, and what is asked of me? No jargon, and
nothing that belongs to one application. The Catalogue shows the models; this tab shows what was really filled.

## 2. The screen

- **Title**: the platform, how many graphes are filled, how many readings wait to be sorted.
- **Graphs**: name in clear words, nodes, links, what was read, reader and version, last write. Two lines for what was
  read: what was read out of what was present, then what was set aside. Never « complet » or « partiel » alone. A number
  nobody recorded is « non communiqué ». A row opens on its kinds, what its reader says, and the Explorer.
- **Internal graphs** (anchors, landscape, views, governance): folded, one plain line each.
- **Activity of the day**: plain sentences, repeats grouped, who. Earlier writes are folded.
- **Waiting**, at the right: first what can be granted or refused, with its second click, as today. Then the reading to
  sort, with a request ready for the agent; or, once sorted, the questions to ask, one open at a time.
- **Access and technique**, folded: keys, state of the server.

## 3. What was read, present, set aside

Version 1 uses what the graphs already hold and changes no reader:

| Reader | Recorded as a sentence, read by the screen | Not recorded |
|---|---|---|
| code | files found, files set aside, excluded folders | per language |
| database | files found, files read as scripts | what the other files are |
| data access | access classes found, those whose table is named; what was not read, by cause (only the causes that count an access are summed) | files found |
| screens | dialogs, menus, resource files; what was seen and not read | templates found |
| batch jobs | nothing but kinds of files | files found, files read |
| paths | nothing: computed from the other graphs | which versions it was computed from |

The numbers sit inside sentences of `perimeter.covers`. The screen reads the exact sentence its reader writes and says
« non communiqué » for any other. Proposed, not built: `perimeter.counts: [{ unit, present, read, set_aside }]` and
`perimeter.settings: { NAME: value }` (never a secret), filled by each reader. It is a change of the contract.

## 4. Sorting a reading

The hub holds lots, by graph and by cause. An agent settles an element with a verdict and a note: the lot then counts it
apart. A question for a person is a `question` of the workshop graph, state `to_do`, whose text has one line per label:
`Ce qui manque :`, `Qui l'utilise :`, `Ce que ça empêche :`, `Quoi fournir :`, `À qui le demander :`. The screen reads
these labels, and shows a text without them whole. No change of ontology.

## 5. Keys

- `GET /app/keys` answers the referent only; 403 for the others, with who manages the keys. Any other key sees that
  line, its own name and its own rights, from `whoami`.
- `POST /app/keys/<name>/replace`, referent only: a new value for a key created on the hub, shown once; the old one stops
  at once; date and author are kept. Refused for a key of the principals file and for a revoked key.
- Way back: the history of replacements is in `keys-replaced.json`, beside `keys.json`, whose format does not change. The
  previous version of the hub opens `keys.json` after a replacement and accepts the last value given.
- On an older hub the screen does not offer the replacement and does not say that the list is reserved.
- No existing value is ever shown: the hub holds only its sha256.

## 6. A whole kind of link in doubt (study)

See `docs/HUB-TAB-DOUBT-STUDY.md`.

## 7. Done means

- Every function of the previous tab is still there, with its test.
- 401, 403 and the referent's answer are tested on each key route.
- Seen on real data in three sizes; targeted tests while working, the whole suite once at the end.

## Numbers, by definition

Each number of the screen counts one thing; a number that would add different things is split or left out.

- "accès possibles, table non lue": calls that look like a database access and whose table the C++ reader does not know.
  Accesses whose table is known but whose function or file is missing from the code graph are listed apart.
- "retenus": the database reader counts after `SCHEMA_PATTERN`, so its sentence says so; the count before is not known.
- "cités, non reconnus": nodes that stand for a name without its definition. A graph of links between two others holds
  only those, which is normal.
- "Points à trier par votre agent": the lots classed for a person. The other points, external references apart, are
  folded and ask for nothing.
- "code relu": the reading of the code graph alone.
- Status line: lots to sort are counted apart from what waits for a person; the applications read in part are no longer
  there (0 only said that each part has files and an entry point).
