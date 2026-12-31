---
name: kanopai-install
description: Install a KanopAI hub at a client and set it up with the consultant, from the unzipped package to the client's code loaded and visible part by part - start the hub, correct the survey's list of applications by questions, declare the platform and its parts in one go, index and load each repository, run the readers the verdicts call for, check each part, resume after a failure - then keep it running (keys and who holds them, backups, a newer package, a re-read on a new code version, ports, a Windows workstation without administrator rights). Use when a consultant says "install the hub", "set up KanopAI", "load the client's code", "declare the applications", "the load stopped", "what is loaded and what is missing", "back up the hub", "update the hub", "installer le hub", "mettre en place KanopAI", "charger le code du client", "déclarer les applications", "le chargement a échoué", "qu'est-ce qui est chargé", "sauvegarder le hub", "passer à la nouvelle version".
---

# Install and set up a KanopAI hub at a client

You are the consultant's agent. The hub runs from the unzipped folder `kanopai-<version>-<platform>/` on his
workstation. **Done** is the client's own code visible in the hub part by part, each part of the survey's list with
its files, and the list of what could not be read. A hub that runs but holds nothing is not done.

`references/setup.md` holds the steps with their checks, the command forms and the resume table: open it when you
start the set-up or when a step fails. The hub describes itself (`describe_contract`, `get_ontology`, the `hint` of
every refusal, `app/producers/<name>/README.md`): read it there rather than from memory.

## 1. What you work with

- **The launcher**: `.\kanopai.cmd` on Windows (PowerShell needs the `.\`), `./kanopai.sh` elsewhere, written
  `kanopai` below. `kanopai help` lists every command; run each from the root of the unzipped folder. It runs the
  bundled Node; there is no `node` on the PATH, so a script of yours runs as `runtime\node\node.exe` on Windows,
  `runtime/node/bin/node` elsewhere.
- **The state**: `config/kanopai.env` (passwords, one key per principal, ports, current application and platform),
  `config/principals.yaml` (who may write what), `data/` (the database, submissions, work copies of the code, logs).
- **The mission folder**, `mission/` in the hub folder, created by the first start and laid out the same in every
  mission: the fiche `MISSION.md`, the code in `code/` (or listed in `code/repositories.txt`), the client's documents
  in `docs/`, `database/`, `workshops/`, `misc/`, the survey's output in `survey/`, the deliverables in
  `deliverables/`. Never move, rename or empty it; nothing in it leaves the machine.
- **The survey's output**: `REPORT.md` and `applications.json` (in `mission/survey/`), written by `kanopai-survey`
  before the installation. Without them, run the survey first: the set-up starts from its list, never from one you
  make up while loading.
- **The project folder** the consultant works in, `mission/` by default: `kanopai skills install mission` puts the
  skills, the instructions and the `.mcp.json` there. Notes and scripts of runs go in that project, never elsewhere in
  the hub's folder.

## 2. The set-up, as decisions

1. **The list is the consultant's.** Show the survey's applications as a table (slug, kind, paths, technologies,
   proof) and settle it by questions, one at a time, with a recommendation: what to merge, rename or discard, which
   parts are in scope. Never correct the list silently. What he decides goes into `applications.json` itself
   (`status`, `merged_into`, `name`, `aliases`), so that a re-run gives the same hub.
2. **One file declares the platform.** `kanopai app add --from <applications.json> --check` writes nothing and names
   every faulty line; correct until `0 errors`, then run it without `--check`. One file holds one macro
   application: several macro applications are several files and runs.
3. **A file belongs to one part.** Two parts with the same path are refused (the second line is left out). Two
   applications started from the same code are either given the folder of their own entry point (a nested path is
   fine: the longest prefix wins) or merged, the other name kept as an alias.
4. **A shared repository is read once.** Each element carries the part its file belongs to; a link between two parts
   that do not depend on each other becomes an unresolved reference, never a fact. Never index one folder per part.
5. **Code first, then the readers the verdicts call for.** The survey's verdict per technology says which reader runs
   and with which setting (`kanopai-read/references/readers.md`). The survey may be older than the package: check
   its verdicts against that file, which is this package's, and follow the file. A technology marked
   `needs_new_reader` is not read at set-up: it goes to the list of what was not read, with what it costs to read it.
6. **Dry run before promising a graph.** Each reader's `parse` (or `scan`) prints counts without writing. A reader whose
   dry run reads nothing on this code is "to write", whatever the verdict said; tell the consultant before going on.
7. **Check each part.** `kanopai status --parts` gives one line per part: files, symbols, entry points, start points,
   data links, gaps, and what is missing: a reader to run, or `no reader for <technology>` (a line of the list of what
   was not read). A part with 0 files has a wrong path. The check is per part, not a total. Then check each graph
   against the source (`kanopai-read`, section 7): right counts can hold wrong links. Before that, no screen is shown.
8. **What was not read is part of the result.** At the end, write it in the survey report's set-up section:
   technologies with `needs_new_reader`, the rows of `run_view {view: "view:unread_material", parameters:
   {application: "application:<platform>"}}`, the `perimeter.excludes` of each graph, and the parts still missing
   something. The consultant reads that list before any promise is made to the client.

Half a day is aimed at on a standard application; it goes to step 1 and to reading the gaps, not to the commands.

## 3. When a step fails

Every step can be run again: anchors are merged, a reader replaces its own graph, a re-run of `app add --from` adds
only what is missing and reaffirms the landscape. So resume, never restart from zero:

- `kanopai status` (is the hub healthy; exit code 1 when it is stopped), then `kanopai status --parts` (which parts
  lack what), then the first step whose check fails (`references/setup.md`, section 5).
- A stopped hub is said: the session starts with "the hub is not running" and its start command, a reader or `submit`
  ends with "not reachable". Ask the consultant to start it (`kanopai start`), then run the same step again; a
  submission sent before the stop is kept by the hub, and `submit` waits for it.
- A reader that stops leaves the previous version of its graph in place. Read its last lines and the exit code, fix
  the setting, run the same step again. A failed repository does not stop the others: list it and go on.
- A file that does not parse is a gap on its file node; the rest loads. Never hand-edit a work copy to make it parse.
- Deleting `data/` loses everything loaded (the keys stay). It is never a way to resume; ask first.

## 4. Ask before, with the cost

Alone: every read, every dry run, every step of the set-up the consultant has agreed to, a re-run after a fix.
Ask first, with time and tokens: a new reader or bridge, an extra graph no deliverable needs yet, a re-run that
replaces a graph others completed (its diff shows `kept_contributions` and `removes_other_contributors`), a change of
`config/principals.yaml`, opening the hub to the network, any step over ten minutes. Never: approve a submission
without the consultant's go in his own words, run `kanopai keys --show`, copy client material out of the machine.

**An extra graph costs more than its reader.** Before loading one no deliverable asks for, say what it serves, what
it costs to keep reliable at each re-read, and propose to defer it. Load the parts the mission needs first, then the
most connected ones; never plan the whole platform in one agent pass.

## 5. Keys, and who holds which

- The first `kanopai start` generates one random key per principal into `config/kanopai.env`; no key comes from a
  repository and none is a default. A newer package that adds principals gets their keys at the next start.
- **You never read, print or write a key.** Not `kanopai keys --show`, not `config/kanopai.env`, not a key in a
  command line, a note or a file. Your key is in your terminal's `KANOPAI_API_KEY`, set by the consultant; the
  readers and `kanopai submit` use their own keys from the env file themselves.
- The consultant holds the operator and steward keys. A tool (you, a reader) never reviews. The package runs in solo
  review mode: a submission waiting for a person is decided by `kanopai review <id> approve|reject --go "<his
  words>"` (`kanopai decide` for a proposal), only after you showed him the diff and the reasons and he said yes for
  this one. "Approve everything" is not a go.
- What decides a key's power (`config/principals.yaml`): a graph is written only when a `write.graphs` glob matches and
  every anchor touched matches a `write.anchors` glob; `evidence_families` caps what it may declare; a tool names in
  `on_behalf_of` only an id of its `acts_for`. Rotating the key of an entry is a new value in the env file and a restart (the
  alternative `api_key_sha256`, a quoted digest, is for a key you do not want in the file). A hub created before this
  package may lack the reader-graph globs in the `agent` entry: a contribution is then refused `FORBIDDEN` until they are
  added and the hub restarted.
- **A colleague or a tool that reads, or reads and proposes, gets a key made on the hub**: tab Hub, « Accès et
  technique », by the holder of the operator key. No file to edit and no restart; the value is shown once, and the same
  place replaces or revokes it. You say which of the two rights is needed; the consultant makes the key and hands it over.
- **A person who approves, or a tool limited to some graphs, is an entry of `config/principals.yaml`**, with its key in
  the env file, then a restart (these keys are read at start). The consultant does it at his terminal, you prepare the
  YAML entry. A key declared there is also replaced there, not on the screen.

## 6. Keep it running

- **Loopback.** Everything listens on `127.0.0.1`. Opening the hub to the network (`KANOPAI_BIND_ADDRESS`) needs the
  client's IT agreement, the Neo4j ports blocked by the firewall, and a check that every listening line is still what
  was agreed. Stop the hub at the end of a work session: `kanopai stop`.
- **Backups.** The only consistent copy is cold: `kanopai stop`, copy `data/` and `config/` together (the database
  password lives in both), `kanopai start`. An export through the read-only account is a portable copy, not a backup.
  `mission/` holds the consultant's material: its `MISSION.md`, `survey/` and `deliverables/` are backed up with them.
- **A newer package.** Unzip it next to the old one, on the same drive, stop the old hub, copy `data/` and
  `config/kanopai.env` into the new folder, **move** `mission/` into it (a move, never a copy: it may weigh gigabytes;
  before the new folder's first start, else that start has made an empty `mission/`: delete that one first), carry
  over your own edits of `config/principals.yaml` into the new file (do not copy the old file over it: the new one may
  add principals), then `kanopai start` and `kanopai skills install mission` (the new skills, and the hooks pointed at
  the new folder). It adds the keys that are missing, applies the seed
  views (below) and points `KANOPAI_SOURCE_ROOT` to this folder's copy of the code when it was the old
  folder's; the old folder can then be deleted. Then re-read (next point) to benefit from the new
  readers. A reader keeps the ontology version of a graph that exists unless its README says how to move it
  (`ONTOLOGY=<name>@<version>` for some): that move is a replace a person reviews.
- **A new code version.** Copy it where the old one was, `kanopai index`, `kanopai submit`, then the same readers in
  the same order and with the settings written down at the first read: the hub does not keep them, and a forgotten one
  adds or removes thousands of elements. Announce the approval with the dry run (`references/setup.md`, section 7), so
  that the consultant is asked once. Read each diff before approving: `breaks_elsewhere` (links of other graphs
  orphaned or derived), `removes_other_contributors`, `kept_contributions` (a count that drops without a code change is a lost
  contribution), `to_review_elsewhere`. Then measure the parts again with `kanopai status --parts` and
  check against the source again (`kanopai-read`, section 7).
- **Seed views.** `kanopai start` submits the seed views the hub does not hold yet, and those the package revised whose
  text in the hub is still the one the launcher wrote. A view a person or an agent changed is kept, and named in one
  line of the start's output: tell the consultant, who decides whether his version or the package's stays (the
  package's text is in `config/seed-views.ndjson`).
- **Memory and disk.** The first start sizes Neo4j to the RAM and keeps the values in the env file. Never run the
  index and a large submission at the same time, never a second Neo4j. Plan disk for a copy of the code, an index
  about its size, and the database.

## 7. A Windows workstation without administrator rights

The package needs none: no service, no installer, junctions instead of links, its own Node and Java. What bites:

- Unzip close to the root of a drive with room (paths over 260 characters fail; `data/` grows with the code).
- `.\kanopai.cmd`, never the PowerShell scripts of the products inside (execution policies are often locked).
- A variable for one command: `set APP=<application>` in `cmd`, `$env:APP="<application>"` in PowerShell; it stays
  set in that terminal until you clear it.
- `kanopai stop` ends the processes at once (no clean shutdown on Windows): after a stop during an apply, the next
  start takes longer while the server and the database recover.
- An antivirus that scans every file of the work copy can slow the index (not measured); if it does, ask the
  client's IT for an exclusion of the folder rather than working around it.
- The code may sit on a network drive, listed by its path in `mission/code/repositories.txt`: the survey reads it
  there, but index from a local copy the consultant made, never from the share.

## 8. Traps

- `kanopai index` and `kanopai submit` act on the current application (`KANOPAI_APP`, or `APP` in the terminal).
  With several repositories, set `APP` for each one before indexing it: the wrong `APP` loads a repository into
  another graph.
- `kanopai submit` exit 5 means the anchors are missing: the declaration did not run or failed, not the index.
- A reader run before the code graph exists reads nothing (exit 4). Order: code, then the other readers, then the
  chain.
- "complete" on a code graph does not mean every file was read: languages CodeGraph does not parse leave no node and
  no gap. Count the files by extension and compare with what was indexed.
- `REUSE_INDEX=1` keeps an index that may be older than the code; leave it unset after a code change.
- A correction made by editing a reader's element is lost at the next run; contribute or contradict instead
  (`kanopai-read`).
- CodeGraph is the heaviest step: about 1.8 GB peak and two minutes for 7,000 files of C and C++ with the launcher's
  settings; a few hundred files take under a minute. On a small laptop set `CODEGRAPH_PARSE_WORKERS=1` and close the
  other applications. A file over 1 MB or that does not parse becomes a gap on its file node, the rest loads.
- A reader's `UNAUTHENTICATED` is a wrong or rotated key; `/app/source` answering 404 is an empty `KANOPAI_SOURCE_ROOT`
  or a file the code graph does not hold. Check that every listening line is `127.0.0.1` (`lsof -nP -iTCP -sTCP:LISTEN`
  or `netstat -an`) after the first start and after any edit of the env file.
- Never index generated, vendored or build folders: exclude them with `KANOPAI_SUBMIT_EXCLUDE_DIRS` (in the env file,
  or for one command in the terminal, under that name or `SUBMIT_EXCLUDE_DIRS`), never by deleting files in the
  client's tree. The launcher passes it to every reader, added to the reader's own `EXCLUDE_DIRS`; web-ui and batch
  leave `src/test` out by default (test code calls services and starts jobs that production does not).
- The first `kanopai index` sets `KANOPAI_SOURCE_ROOT`: the code excerpts of the pages (`/app/source`) work after the
  next `kanopai stop` and `kanopai start`, nothing else needs it. Do it at the end of the set-up, with the backup.
- The hooks of `kanopai skills install` run on Claude Code 2.1.139 or later; the command says when the installed
  version is older and installs none. The guard lets a call through when it cannot run (a moved hub folder): it is a
  seat belt, not a lock.
