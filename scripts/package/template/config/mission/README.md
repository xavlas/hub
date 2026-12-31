# The mission folder

Everything the mission brings in or produces goes here, always in the same place, so that one mission looks like the
next. The hub creates this folder at its first start and never overwrites or empties it. It stays on this machine.

| Path | What goes there |
|---|---|
| `MISSION.md` | the fiche: fill it in first (five minutes) |
| `code/` | one folder per repository; or `repositories.txt`: one git link or one absolute local path per line |
| `docs/architecture/` | architecture documents, lists of services, diagrams |
| `docs/functional/` | specifications, user guides, business rules |
| `docs/operations/` | run books, deployment and operating guides |
| `database/` | table and procedure scripts (DDL), schema exports |
| `workshops/` | notes and minutes of workshops and interviews |
| `misc/` | everything else |
| `survey/` | written by the survey: `mission-inventory.tsv`, `REPORT.md`, `applications.json`, `SUMMARY.md` |
| `deliverables/` | what the mission produces |

## Start

1. Drop the code in `code/`, or list it in `code/repositories.txt`:
   - a git link: the agent clones it into `code/` after you said yes, with the access already set up on this machine;
     if git asks for a password, it stops and you clone it yourself;
   - an absolute local path: the code stays where it is (a share of several gigabytes, read only); nothing is
     written there.
2. Drop the documents in the folders above. Nothing is converted: the survey lists every file in
   `survey/mission-inventory.tsv`, and the agent opens a document when it needs it.
3. Fill in `MISSION.md`.
4. From the hub folder: `kanopai skills install mission`, then start the agent in this folder and say « Survey this
   code base and tell me what KanopAI would read. »

## A newer version of the hub

Stop the hub, then move this folder into the new hub folder before its first start (a move, not a copy: it may weigh
gigabytes). The steps are in `docs/README-FIRST.md` of the hub folder.
