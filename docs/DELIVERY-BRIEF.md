# Delivery chantier brief: the field zip and the generic skills

Decided by the product owner on 2026-10-19 (questions, no document reviewed). The repository is at `v0.9`: a hub
(kernel on Neo4j 5 Community, MCP server with 32 operations, React frontend under `/app`), eight producers, two skills.
Until now the hub runs only through podman-compose on the developer's Mac. This chantier makes it a **deliverable that
runs on a client PC without podman or docker**, and ships the skills an agent needs to work with it on site.

Two packages, built by two local workflows in parallel on branch `feat/delivery`:

- **D1 distribution**: one zip per platform, a launcher, a build script, a GitHub Actions release.
- **D2 skills**: six new generic skills, the two existing ones refreshed, an index.

A third part, the field test on a client project, is done in conversation and stays in `local/` (git-ignored).

## 1. Decisions

| # | Decision | Why |
|---|---|---|
| 1 | Platforms: **win-x64 first** (client laptops), **darwin-arm64** (consultants), linux-x64 built too. One zip per platform. | Client PCs are locked Windows laptops; the Mac is where we test. |
| 2 | **Neo4j Community 5.26.x and a Temurin JRE 21 are bundled** in the zip (about 300 MB). No embedded-database rewrite. | Nothing to install on the client PC; GPL and GPL+CPE are redistributable; the kernel and the read layer stay as they are. |
| 3 | The zip holds **everything**: Node 24.18.0 runtime, server, frontend build, catalog, the eight producers, CodeGraph 1.6.2 with its platform bundle, the skills, the docs. Never `codebasetest/`, `producers/*/runs/`, `compose/.env`, `local/`. | npm and proxies rarely work on site; the consultant must index the client code with the zip alone. |
| 4 | **One launcher** (`kanopai.cmd`, `kanopai.sh`): thin wrappers over `bin/kanopai.ts` run by the bundled Node. The first `start` **generates** the Neo4j passwords and one key per principal into `config/kanopai.env`; dev keys are never shipped. Loopback only. | No key of the Git repository on a client PC; one command to run. |
| 5 | Build: `scripts/package/` (TypeScript, run with Node) builds one platform locally with checksum-verified downloads; **GitHub Actions on tag `v*`** builds the three zips natively, smoke-tests them (start, whoami, stop) on `windows-latest` and `macos-latest`, and publishes a private release on `Wirlax/kanopai-hub`. | The Mac cannot test a Windows zip; the runner can. |
| 6 | Skills: **SKILL.md standard** (frontmatter `name`, `description`, body), in `skills/` of the repository and of the zip; `kanopai skills install <project>` copies them into `<project>/.claude/skills`. No plugin. | Read by Claude Code, Codex, Cursor; one format to maintain. |
| 7 | Six new skills: `kanopai`, `kanopai-operate`, `kanopai-codegraph`, `kanopai-project-skills`, `kanopai-process`, `kanopai-workshop`. The existing `kanopai-onboarding` and `kanopai-view` stay and are refreshed. | The consultant's agent must explain the hub, run it, index the client code, write the project's own skills, model a process, hold a workshop. |
| 8 | Workflows run locally; Sonnet wherever the task is mechanical or well framed, Opus only on the packaging design and the two conceptual skills. | Token budget of the day. |

## 2. Facts to build on

- The server is TypeScript run directly by Node 24 (type stripping, `.ts` imports, no build step): `node server/src/main.ts`
  serves MCP and `/app` from `KANOPAI_FRONTEND_DIR`. The frontend is a Vite build (`pnpm --filter ./frontend build`).
- The server reads its configuration from the environment of `runCli` (`server/src/mcp/index.ts`): see
  `compose/podman-compose.yml` for every variable (`NEO4J_URI`, `KANOPAI_PRINCIPALS`, `KANOPAI_KEY_*` named by
  `api_key_env` in `principals.yaml`, `KANOPAI_SEED_FILE`, `KANOPAI_CATALOG`, `KANOPAI_DATA`, `KANOPAI_PORT`,
  `KANOPAI_SOURCE_ROOT`, `KANOPAI_BRANDING`, `KANOPAI_AUDIENCES`, `KANOPAI_REQUIRE_KEYS`, `KANOPAI_READ_LAYER_URL`).
- Neo4j needs: the admin password set before the first start (`neo4j-admin dbms set-initial-password`), heap 512m to 1g,
  page cache 512m, transaction limits as in the compose file. Neo4j 5 can be started directly with the bundled
  `java` on the `lib/*` class path (the `bin/neo4j` script shows the main class and the JVM options): this avoids the
  Windows PowerShell scripts and any execution policy.
- CodeGraph 1.6.2 is the pinned version (schema 11, extraction 27; DESIGN 13.1). The npm package
  `@colbymchenry/codegraph@1.6.2` has one optional dependency per platform
  (`@colbymchenry/codegraph-win32-x64`, `-darwin-arm64`, `-linux-x64`, ...) that carries the binary and its runtime.
  The producer spawns the `codegraph` command (`producers/codegraph/src/workdir.ts`) with `DO_NOT_TRACK=1`,
  `CODEGRAPH_NO_DAEMON=1`, `CODEGRAPH_NO_WATCH=1`.
- pnpm's `node_modules` is made of symlinks: the zip must hold a **hoisted** production install
  (`pnpm install --prod --frozen-lockfile --config.node-linker=hoisted` in the staging tree) so that the archive has no
  symlink and works on Windows.
- Downloads: Node from `https://nodejs.org/dist/v24.18.0/` (`SHASUMS256.txt`), Neo4j from `https://dist.neo4j.org/`
  (`neo4j-community-<v>-unix.tar.gz`, `-windows.zip`), Temurin JRE 21 from the Adoptium API
  (`https://api.adoptium.net/v3/binary/latest/21/ga/<os>/<arch>/jre/hotspot/normal/eclipse`, checksum from
  `/v3/assets/`), CodeGraph with `npm pack`. Cache the downloads under `dist/cache/`.
- The developer's Mac runs the podman hub on `127.0.0.1:3000`, `7474`, `7687`: the local smoke test of the zip uses
  other ports. Memory on the Mac is not the podman VM's: the zip's Neo4j runs natively.
- The dev `principals.yaml` and `seed-anchors.yaml` are pilot-specific. The zip ships **generic** ones: no
  application name; the consultant declares the application on site.

## 3. The launcher: command surface (the contract between D1 and D2)

The skills of D2 cite these commands; D1 implements them exactly. Options may be added, not renamed.

```
kanopai start [--open]              start Neo4j then the server; the first run writes config/kanopai.env (passwords,
                                    one key per principal), then prints the operator key once and the URL of /app
kanopai stop                        stop the server, then Neo4j
kanopai status                      versions, ports, /health, graphs count, size of data/
kanopai keys [--show]               principal ids, roles and key variable names; --show prints the values
kanopai app add <name>              submit the anchors application:<name> and repository:<name> (steward, approved by
                                    steward-2, as the dev seed does) and record <name> as the current application
kanopai index <codebase-dir>        copy and index the code with CodeGraph into data/work/<app> (REUSE_INDEX honoured)
kanopai submit                      submit technical/<app> from the index (exit codes as producers/codegraph)
kanopai producer <name> [args...]   run producers/<name>/src/main.ts (database, data-access, descriptors, functional,
                                    elevation, process, workshop) with the hub environment and the principal key
kanopai logs [neo4j|server]         tail the log files of data/logs
kanopai skills install <project>    copy skills/ into <project>/.claude/skills
```

`config/kanopai.env` holds: `NEO4J_PASSWORD`, `KANOPAI_READER_PASSWORD`, `KANOPAI_KEY_*` (one per principal of
`config/principals.yaml`), `KANOPAI_PORT` (3000), `NEO4J_BOLT_PORT` (7687), `NEO4J_HTTP_PORT` (7474),
`KANOPAI_APP` (current application), `KANOPAI_SOURCE_ROOT` (the client code, for the code excerpts of `/app`),
`KANOPAI_BIND_ADDRESS` (127.0.0.1). Every variable can be edited by hand; `start` reads the file at every run.

Layout of the unzipped folder:

```
kanopai-<version>-<platform>/
  kanopai.cmd | kanopai.sh     wrappers
  bin/kanopai.ts               the launcher (Node, TypeScript, no dependency outside app/node_modules)
  runtime/node/  runtime/jre/  runtime/neo4j/  runtime/codegraph/
  app/                         server/, producers/, packages/, catalog/, frontend/dist/, node_modules/ (hoisted)
  config/                      principals.yaml, audiences.yaml, branding.yaml, seed-anchors.yaml, seed-views.ndjson,
                               neo4j.conf, kanopai.env (generated, git-ignored in the repo, never shipped filled)
  data/                        neo4j/, kanopai/, work/, logs/ (created at first start)
  skills/                      the SKILL.md folders
  docs/                        README-FIRST.md (how to run), DESIGN.md, READ-LAYER.md, PRODUCER-GUIDE.md, catalog docs
  LICENSES/                    Neo4j (GPLv3), Temurin, Node, CodeGraph notices
```

## 4. What done means

D1:
- `node scripts/package/main.ts --platform darwin-arm64 --out dist/` produces `dist/kanopai-<version>-darwin-arm64.zip`
  on the Mac; unzipped in a temporary directory, `./kanopai.sh start` on free ports starts Neo4j and the server,
  `whoami` answers with the steward key, `/app` answers 200, `kanopai app add sample`, `kanopai index <small sample
  dir>` and `kanopai submit` apply a `technical/sample` graph, `kanopai stop` leaves no process. Measured in
  `docs/measurements/distribution.md` (zip size, start time, memory of the two processes).
- The same script with `--platform win-x64` and `--platform linux-x64` produces the zips (not runnable on the Mac).
- `.github/workflows/release.yml` builds and smoke-tests the three zips on tag and on manual dispatch.
- `pnpm lint` and `pnpm test:unit` green; the package script has unit tests for the layout and the env generation.
- `README.md` has a "Run it from the zip" section; `docs/DECISIONS.md` part 13 records the agents' decisions in French.

D2:
- The eight `skills/*/SKILL.md` exist, in English, each under about 300 lines, with a frontmatter whose `description`
  says when to use it; every MCP operation, CLI command, launcher command, environment variable, ontology, type and
  file path they cite exists in the repository at `feat/delivery` (checked by a verification pass).
- `skills/README.md` lists them with one line each and the order a consultant reads them in; the root `README.md`
  layout line is updated.
- Nothing from `codebasetest/`, the SPECs or the client vocabulary (pilot object names, table names, SPEC codes)
  appears in a skill: examples use a neutral toy application.
