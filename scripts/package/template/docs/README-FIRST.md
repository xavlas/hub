# KanopAI hub: read me first

This folder runs a complete KanopAI hub on this machine, with nothing to install: Node, a Java runtime, Neo4j, CodeGraph,
the server, the frontend, the readers and the skills are inside. It needs about 2 GB of free memory while it runs and
about 800 MB of disk once unzipped, plus the data. Everything listens on `127.0.0.1` only.

## 1. Unzip and start

Unzip close to the root of a drive, on the one with room: the graph and the code copies grow in `data/`. On Windows keep
the path short (under 260 characters). Open a terminal in the folder. On Windows the launcher is `.\kanopai.cmd`
(PowerShell needs the `.\`), on macOS and Linux `./kanopai.sh`; it is written `kanopai` below.

```
kanopai start --open     # first run: writes config/kanopai.env, starts Neo4j then the server, opens /app
kanopai status           # versions, ports, health, graphs, size of data/
kanopai stop             # stops the server, then Neo4j
```

The first `start` generates the passwords and one key per principal of `config/principals.yaml`, and prints the
operator key once. Every key is random and stays on this machine; `kanopai keys --show` prints them again, to a person
at a terminal only. On macOS the wrapper removes the download quarantine of this folder if the binaries carry it.

The first `start` also creates `mission/`, the mission folder (section 2); later starts add what is missing of it and
never overwrite or empty it.

If a port is taken (3000, 7687, 7474): `kanopai start --port 3001 --bolt-port 7688 --http-port 7475`. The memory sizes
chosen at the first start are in `config/kanopai.env`; close the heavy applications before the first index.

## 2. The mission folder

Everything the mission brings in or produces goes into `mission/`, laid out the same way in every mission so that
storage and later analyses are the same from one mission to the next. Its `README.md` says what goes where:

```
mission/
  MISSION.md      the fiche: fill it in first (five minutes); the agent asks only what it leaves open
  code/           one folder per repository; or repositories.txt: one git link or one absolute local path per line
  docs/           architecture/  functional/  operations/
  database/       table and procedure scripts, schema exports
  workshops/      notes and minutes
  misc/           everything else
  survey/         what the survey writes: the inventory of the folder, the report, the list of applications
  deliverables/   what the mission produces
```

Documents are not converted: the survey lists every file in `survey/mission-inventory.tsv` and the agent opens a
document when it needs it. A git link is cloned by the agent into `code/` after your yes, with the access already set up
on this machine; if git asks for a password, it stops and you clone it yourself. A local path (a large or read-only
share) is read where it is.

## 3. Open the agent

Install the skills into the project where the agent works, the mission folder by default (any other folder works the
same way):

```
kanopai skills install mission
```

It copies the skills into `mission/.claude/skills`, writes the agent's instructions into its `CLAUDE.md` and
`AGENTS.md`, declares the hub in `mission/.mcp.json` and merges two Claude Code hooks. It never writes a key. Then,
in the terminal where you start the agent, give the `agent` key yourself. Run the line of your terminal first, and only
then copy the key (`kanopai keys --show` prints it) and paste it at the prompt: copying the line afterwards would replace
the key in the clipboard. Nothing shows when you paste, except in cmd.

```
# Windows, PowerShell
$env:KANOPAI_API_KEY = [Net.NetworkCredential]::new('', (Read-Host 'Key' -AsSecureString)).Password

# Windows, cmd (type this line without the comment)
set /p KANOPAI_API_KEY=Key:

# macOS, Linux
printf 'Key: '; read -rs KANOPAI_API_KEY; export KANOPAI_API_KEY; echo
```

Start Claude Code (or Codex, or Cursor) in `mission/` and accept the `kanopai` server. The tool `whoami` answers `agent`
when the wiring is right; when the tools are missing, the variable is not set in that terminal or the server was not
accepted.

Prefer the strongest model you have (Opus in Claude Code) for any answer you will hand to the client. On ten requests
checked against the code, Opus got ten right; Sonnet, with the same skills, got five, and wrote five sentences that would
have misled a client. Sonnet is fine to load, re-read and explore; have its answers checked before they leave.

## 4. What to say to it

The agent knows the hub and the method; you say what you want in your words. A good first sentence:

- Before any code is loaded: « Survey this code base and tell me what KanopAI would read. » (skill `kanopai-survey`, which
  can also be sent alone to whoever holds the code.)
- To set the hub up: « Install and set up the hub from the survey, part by part. »
- Once something is loaded: « What does the hub know about the application X, and what did it not read? », « Where does
  the rule Y live, and what must be retested if it changes? », « Write the business rules of the journey Z. »

When something is not read, ask the agent why and what it would cost to read it; it proposes the cheapest way and waits
for your go before building anything.

## Approve alone

Some submissions always wait for a person: anchors, views, ontology proposals, a re-read that breaks links of other
graphs. `config/principals.yaml` declares `solo_reviewer: operator`: you, the consultant alone on this workstation,
approve your own submissions and your agent's. The agent shows you the diff and the reasons, asks for your go in one
sentence, and records it with your words:

```
kanopai review <submission> approve --go "Yes, the three views match the journey we read."
kanopai decide <proposal> reject --go "No, obligations stay in the workshop notes."
```

Both commands read your key themselves (the agent never sees one) and refuse to run without `--go`. An agent never
approves without your go. When several people run the hub, delete the `solo_reviewer` line and restart: the ordinary rule
comes back (nobody approves their own submission).

## Keys for other people and agents

In the page, tab « Hub », « Accès et technique »: with the `operator` key you create a key that reads, or reads and
proposes, without a restart. Its value is shown once; you can replace it (the old one stops at once) or revoke it. A key
of `config/principals.yaml`, such as `operator` or `agent`, is changed in `config/kanopai.env`, then restart. Other keys
do not see the list.

## Files

| Path | What |
|---|---|
| `config/kanopai.env` | passwords, keys, ports, current application; read at every `start`, edit by hand then restart |
| `config/principals.yaml` | who may write what; add a person who approves here, then restart (a key to read or propose: the Hub tab) |
| `config/branding.yaml` | client name, accent and logo of the frontend |
| `data/` | Neo4j's database, the submissions, the work copies, `logs/` and `run/` |
| `mission/` | the mission folder (section 2): created at the first start, never overwritten, never shipped |
| `config/mission/` | the starting `README.md` and `MISSION.md` of the mission folder |
| `docs/` | `DESIGN.md` (the system), `READ-LAYER.md` (Cypher on Neo4j), `PRODUCER-GUIDE.md` (write a producer), `USE-CASE-CARDS.md` (what to ask the hub, and what a right answer holds), `examples/` |
| `skills/` | the skills, and `_kit/` (the agent's instructions and the templates of the gaps file and of the field journal) |
| `app/catalog/` | the ontologies, each with its description |
| `LICENSES/` | the third-party licenses |

Neo4j Browser: `http://127.0.0.1:7474`, user `kanopai_reader`, password `KANOPAI_READER_PASSWORD` of `config/kanopai.env`.

## When something goes wrong

- `kanopai logs server` and `kanopai logs neo4j` follow the logs (`--no-follow` prints the end and exits).
- "Port in use": another hub holds the port; start with `--port`, `--bolt-port`, `--http-port`.
- The server refuses to start when a principal has no key: a principal added to `principals.yaml` needs its
  `api_key_env` variable in `config/kanopai.env`.
- To start from an empty hub: `kanopai stop`, then delete `data/` (everything loaded is lost; the keys stay).
- To move the hub: stop it and copy the whole folder; `data/` and `config/kanopai.env` hold its state, `mission/` the
  consultant's material.

## A newer version

Unzip the new zip next to the old folder, on the same drive. Stop the old hub, copy its state into the new folder and
**move** the mission folder there (a move, not a copy: it may weigh gigabytes), before the new folder's first start.
If you started the new folder already, delete its `mission/` (it holds only the two starting files), then move. On
macOS, with `<old>` and `<new>` the two folders:

```
cd <old>
./kanopai.sh stop
cp -R data ../<new>/
cp config/kanopai.env ../<new>/config/
mv mission ../<new>/
cd ../<new>
./kanopai.sh start
./kanopai.sh skills install mission
```

On Windows (cmd or PowerShell):

```
cd <old>
.\kanopai.cmd stop
robocopy data ..\<new>\data /E
copy config\kanopai.env ..\<new>\config\
move mission ..\<new>\
cd ..\<new>
.\kanopai.cmd start
.\kanopai.cmd skills install mission
```

Carry your own edits of `config/principals.yaml` over into the new file by hand (never copy the old file over it: the
new one may add principals). The start adds the missing keys and applies the new seed views; `skills install` puts the
new skills in place and points the hooks at the new folder. Keep the old folder until you have checked the new one: it is
the way back. The notes of the version say whether some code must be read again.
