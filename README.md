# KanopAI

KanopAI is the shared context of an information system: one hub that receives what producers establish (indexers,
skills, agents, people in workshops), relates it across graphs through shared anchors, and keeps it consistent. Every
element carries its origin, its evidence and a derived confidence level and status; gaps are first-class objects;
nothing that was expensive to establish is silently lost. `VISION.md` is the contract (in French, system vocabulary in
English).

The hub runs on the consultant's own machine. People use its web page (`/app`); agents use its MCP server.

| You want to | Read |
|---|---|
| Install a hub and use it with your agent | [Install a hub](#install-a-hub), below |
| Work on KanopAI itself, person or agent | [AGENTS.md](AGENTS.md), then [Develop](#develop) |
| Know what a version brings and its known defects | the notes of the [releases](https://github.com/Wirlax/kanopai-hub/releases) |

## Install a hub

One zip per platform holds everything: Node 24, a Java runtime, Neo4j Community 5.26, CodeGraph 1.6.2, the server, the
web page, the readers and the skills. There is nothing else to install, no administrator rights to ask for, and no need
to clone or build this repository. Plan about 2 GB of free memory, 800 MB of disk once unzipped, and room for the data.

1. **Download** the zip of your system from the [latest release](https://github.com/Wirlax/kanopai-hub/releases/latest):
   `win-x64`, `darwin-arm64` (Mac with Apple Silicon) or `linux-x64`, 320 to 345 MB. The repository is private: sign in to
   GitHub with an account that has access, or, with the `gh` command line signed in:
   `gh release download --repo Wirlax/kanopai-hub --pattern '*win-x64.zip'`.
2. **Unzip** it in a folder with a short path, near the root of a drive on Windows (paths stay under 260 characters).
   Open a terminal in the unzipped folder.
3. **Start** the hub: `.\kanopai.cmd start --open` on Windows, `./kanopai.sh start --open` on macOS and Linux. Below,
   `kanopai` stands for either. The first start generates the passwords and keys and prints the `operator` key once.
4. **Sign in**: type that key in the page that opens (`http://localhost:3000/app` if it does not).
   `kanopai keys --show` prints the keys again, to a person at a terminal only.
5. **Give the skills to your agent**: `kanopai skills install mission`. It writes the skills, the agent's instructions
   (`CLAUDE.md`, `AGENTS.md`) and `.mcp.json` into the hub's `mission/` folder, never a key.
6. **Open the agent** (Claude Code, Codex or Cursor) from `mission/`, in a terminal where you have set its key, the value
   of `KANOPAI_KEY_AGENT` in the output of `kanopai keys --show`. Run the line below first, and only then copy the key
   and paste it at the prompt: copying the line afterwards would replace the key in the clipboard. Accept the `kanopai`
   server when asked.

   | Terminal | Before starting the agent |
   |---|---|
   | PowerShell | `$env:KANOPAI_API_KEY = [Net.NetworkCredential]::new('', (Read-Host 'Key' -AsSecureString)).Password` |
   | cmd | `set /p KANOPAI_API_KEY=Key:` (the key shows as you paste it; PowerShell hides it) |
   | macOS, Linux | `printf 'Key: '; read -rs KANOPAI_API_KEY; export KANOPAI_API_KEY; echo` |

7. **Load an application**: put its code in `mission/code/`, then say to the agent « Survey this code base and tell me
   what KanopAI would read », and next « Install and set up the hub from the survey, part by part ». The agent asks you
   before anything that needs your decision.

`docs/README-FIRST.md` in the zip says more: the mission folder, approvals, ports, logs, moving to a newer version.

**If an agent does the installation for you**, it can run steps 1 to 3 and 5. Reading and setting the keys (4 and 6) is
yours: an agent never reads, prints or writes a key, and `start` prints the `operator` key to a terminal only. Run
`kanopai skills install` on `mission/` or on your own project, never on a clone of this repository: it would write into
its `CLAUDE.md` and `AGENTS.md`.

### If it does not start

| Symptom | What to do |
|---|---|
| "Port in use" (3000, 7687 or 7474) | `kanopai start --port 3001 --bolt-port 7688 --http-port 7475`, then `kanopai skills install mission` again, so that the agent gets the new port |
| The page or the agent gets no answer | `kanopai status`, then `kanopai logs server --no-follow` and `kanopai logs neo4j --no-follow` |
| PowerShell does not find `kanopai.cmd` | write `.\kanopai.cmd` |
| The agent does not see the hub's tools | the key is not set in the terminal that started it, or the `kanopai` server was not accepted |

### What stays on the machine

Everything listens on `127.0.0.1`. The code is read where it is and indexed from a copy under `data/work/`; no telemetry
is sent. The agent you connect reads what the hub's tools return, under that agent's own data rules. Keys and passwords
are in `config/kanopai.env`, never in the zip or in git.

## Use a hub

The web page has four tabs, in French:

| Tab | What it shows |
|---|---|
| Explorateur | one map of everything the hub holds, from the applications down to a method, a column or a screen zone; search, the thread from an element, families, floors, loops, « Tout voir » |
| Vues | the delivered views (« Séquence d'un parcours », « Qui appelle qui », « Schéma d'un processus », « Ce qu'un changement touche », « Ce que touche un écran ou un traitement ») and those the consultant's agent wrote for the mission, drawn like the delivered ones when they return the same columns |
| Catalogue | the ontologies: which types exist, and what each version brings |
| Hub | which graphs are filled, what each reader read and set aside, what waits for a person, and the keys |

Only the person who manages the keys (`operator` in the zip) lists, creates, replaces and revokes them, in the Hub tab
under « Accès et technique ». The others see their own name and rights.

The commands, from the unzipped folder (`kanopai help` gives every option):

```
kanopai start [--open] | stop | status [--parts] | logs [neo4j|server] | keys [--show]
kanopai app add <name>                              # declare one application
kanopai app add --from <applications.json> --check  # check the survey's list of applications; without --check, declare them
kanopai index <codebase-dir>                        # copy the code and index it with CodeGraph
kanopai submit                                      # send the index to the hub
kanopai producer <name> [args...]                   # run a reader or a writer, see the list below
kanopai review <submission> approve|reject --go "<your words>"    # decide what waits for a person
kanopai decide <proposal> approve|reject --go "<your words>"      # the same for an ontology proposal
kanopai skills install|uninstall <project-dir>
```

The hub does not remember the settings of a reader (excluded folders and others): note them, and give the same ones
when you read the code again.

## What is in the repository

| Folder | Content |
|---|---|
| `server/` | the kernel on Neo4j, the MCP server (32 bounded operations), the routes of the web page, the CLI; `server/src/contract` is the shared contract |
| `frontend/` | the web page, React, served by the server at `/app` |
| `catalog/` | the fifteen ontologies, `<ontology>/<version>.yaml` |
| `producers/` | the eleven producers, below |
| `skills/` | the skills of the agent that works with a hub, shipped in the zip ([index](skills/README.md)) |
| `packages/` | shared code: BPMN, Mermaid, workshop sessions, zip writing |
| `scripts/package/` | the build of the zip, its launcher, its configuration templates and its smoke test |
| `compose/` | the podman stack for development ([docs/DEV-STACK.md](docs/DEV-STACK.md)) |
| `demo/ofbiz/` | demonstration readers for Apache OFBiz, never in the zip |
| `fixtures/` | neutral toy applications, the input of the tests |
| `docs/` | design, decisions, briefs, measurements |

| Producer | What it writes |
|---|---|
| `codegraph` | the code: files, classes, methods, calls; Pro*C through a bridge |
| `database` | tables, columns and routines, from the SQL scripts (Oracle, SQL Server) |
| `data-access`, `descriptors` | the links from the code to the tables |
| `web-ui` | screens and entry points of Java web applications |
| `batch` | start points that are not HTTP requests, and message channels |
| `transaction-engine` | the transactions configured in Spring XML |
| `elevation` | evidence found in the code for functional links, and the paths from entry points to tables |
| `functional`, `process` | what an agent or a person wrote: business rules, journeys, BPMN processes |
| `workshop` | sessions with a business expert |

Each has its own `README.md`. Writing a new one: [docs/PRODUCER-GUIDE.md](docs/PRODUCER-GUIDE.md).

## Develop

[mise](https://mise.jdx.dev) gives the runtimes: `mise install` (Node 24.18.0 and pnpm 9.15.9, `mise.toml`). Then
`pnpm install --frozen-lockfile`. There is no compilation: Node runs the TypeScript directly.

### Tests

```sh
pnpm lint              # Biome, then tsc --noEmit over the monorepo
pnpm test:unit         # unit and frontend tests: no network, no Neo4j
pnpm test:integration  # against a real Neo4j
pnpm test              # unit, then integration
pnpm test:browser      # the drawn pages in a headless Chrome (not part of pnpm test)
pnpm test:scale        # 600k-element submission (not part of pnpm test)
```

Integration tests use `KANOPAI_TEST_NEO4J_URI` (with `KANOPAI_TEST_NEO4J_PASSWORD`) when set; otherwise they start
`docker.io/library/neo4j:5.26.30-community` with podman as `kanopai-test-neo4j` on port 17687, and stop it afterwards
unless `KANOPAI_TEST_KEEP_NEO4J=1`. Without podman and without a URI they fail; they are never skipped silently.

The producer's unit tests run on a synthetic index built with the CodeGraph 1.6.2 DDL and on a small real 1.6.2 index of
an excerpt of the training codebase (`producers/codegraph/test/fixtures/pilot-excerpt.db`, docstrings removed, rebuilt by
`build-pilot-excerpt.sh` in the same directory). Set `CODEGRAPH_TEST_DB` to a full 1.6.2 `codegraph.db` to also run
the streaming test (all items in bounded chunks, adapter memory growth under 300 MB).

### Run what you changed

- **From the repository**, with podman: [docs/DEV-STACK.md](docs/DEV-STACK.md) (stack, dev keys, smoke test, server CLI,
  troubleshooting).
- **As a zip**: `node scripts/package/main.ts --platform <win-x64|darwin-arm64|linux-x64> --out dist`. On a tag `v*`,
  `.github/workflows/release.yml` builds the three on runners of their own platform, runs `scripts/package/smoke.ts` on
  each unzipped folder and publishes the release.

### Documents

| Document | Content |
|---|---|
| `VISION.md` | what the product guarantees (French) |
| `docs/DESIGN.md` | the technical design |
| `docs/DECISIONS.md` | the decisions and why (French); part 32 covers the current versions |
| `docs/READ-LAYER.md` | direct Cypher queries on Neo4j |
| `docs/<NAME>-BRIEF.md` | the brief of each piece of work, written before its code |
| `docs/MVP-STATUS.md`, `docs/PILOT-REPORT.md` | what was verified up to v0.24, and the pilot |

A document marked « Historique » or "History" at its top describes an older version: do not follow it.
