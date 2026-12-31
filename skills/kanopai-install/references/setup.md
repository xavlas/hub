# The set-up, step by step with its checks

Open this file when you start the set-up or when a step fails. Each step has a check; resume at the first step whose
check fails (section 5). `kanopai` is `.\kanopai.cmd` on Windows, `./kanopai.sh` elsewhere. Variables for one command
are written `APP=x kanopai ...`; on Windows set them first (`set APP=x` in `cmd`, `$env:APP="x"` in PowerShell) and
clear them afterwards.

## 1. Correct the list

Input: the survey's `applications.json` (format `kanopai-survey/1`), in `mission/survey/` when the survey ran in the
mission folder. Edit the file itself, never a copy the consultant does not see, and keep the survey's version beside it.

| To say | Field of the line |
|---|---|
| keep the line as it is | `status: "confirmed"` (or `kept`) |
| leave it out | `status: "discarded"`: no anchor is created; one declared earlier stays, the line leaves the landscape |
| two lines are one application | `merged_into: "<slug of the line that stays>"` on the other: its paths join that line; one level only, same repository, an application into an application, a library into a library |
| the client's word | `name` (the slug stays: it is the identifier in the hub); old names in `aliases` |
| where its code is | `paths`, relative to the repository root, a folder rather than its files |

Questions worth asking, one at a time, each with the stake and a recommendation: lines the survey decided by judgement
(an image started with several commands, a module that may be a library, a front built into a back end); names that
differ between build and deployment; parts the mission does not need now (discard, or keep for later); a repository
whose `location` is not on this machine.

The command refuses a line, and declares the others, when: its slug is invalid or used twice (applications and
libraries share one namespace); its kind is not `service`, `front`, `batch`, `worker`, `function`, `cli` or `server`;
its `macro` is not the file's one macro application; its repository is not listed; it has no path; none of its
paths exists in the repository (checked only when the repository's `location` is found from where the command runs,
next to the file or one folder above; otherwise a warning says the paths were not checked); **one of its paths is
already the path of another line**; a library's `used_by` names something that is no application of the file;
`merged_into` names a line that is not kept, of another kind or in another repository.

**One file, one part.** The longest path wins, so a part nested in another's folder (a batch under its service) takes
its own files and the enclosing part the rest. The same path in two lines is refused: two applications started from
the same code get the folder of their own entry point, or are merged with the other name in `aliases`.

## 2. Start

`kanopai start` (`--open` opens the page; `--port N --bolt-port N --http-port N` when a port is taken, kept in the
env file). Check: `kanopai status` says `neo4j: running` and `server: running`, `/health ok`. The first start
prints the operator key to the consultant's terminal only, run by an agent it gives the file instead.

Wire the agent: `kanopai skills install mission` (the mission folder of the hub, the default project; another
folder works the same) writes the skills, the instructions and `.mcp.json` (the key is
read from `KANOPAI_API_KEY`, never written). The consultant sets that variable to the `agent` key in the agent's
terminal himself, at a hidden prompt (the lines are in `docs/README-FIRST.md`): give him the line before he copies the key,
never a command that reads the clipboard. Check: the MCP tool `whoami` answers `agent`. The two hooks (the hub's state at the start of a
session, the key guard) need Claude Code 2.1.139 or later: the command says so, and installs none on an older one.

## 3. Declare the platform and its parts

```
kanopai app add --from <applications.json> --check     # the plan and the errors, writes nothing; exit 1 on an error
kanopai app add --from <applications.json>             # one anchors submission, then landscape/<platform>
```

Check: `--check` ends with `0 errors`, and its warnings are read: lines still `proposed` (never confirmed with the
consultant: settle them, section 1) and a repository `location` not found on this machine (write the folder of its
code here; the survey may have run elsewhere, and its paths were then not checked). Without `--check`, the anchors (platform, repositories, one application per
part, `application_contains`, `application_has_repository`) are submitted and approved in the solo reviewer's name;
then `landscape/<platform>` is replaced by the landscape principal; `KANOPAI_PLATFORM` and `KANOPAI_APP` are set; the
last line says what to run next. A re-run after a correction submits only the anchors that are missing and reaffirms
the landscape.

How each repository is loaded (printed by `--check`): a repository with one application is loaded under that
application; the first shared repository, by id, under the platform; any other shared one under an application named
after its id, contained in the platform. Code in two graphs never links: a call between repositories, or into a
library of another repository, stays an unresolved reference, and the landscape still records the use.

## 4. Load each repository

In the order of `repositories`, for each one, with `APP` set to the application `--check` printed for it (the first
one is already current). From the hub folder, a `location` written `code/<id>` by a survey run in the mission folder is
`mission/code/<id>`; an absolute one is used as it is:

```
kanopai index <location>      # copy into data/work/<APP> and index with CodeGraph; never writes in the client's tree
kanopai submit                # technical/<APP>; exit 0 applied, 3 waits for review, 4 index unusable, 5 anchors missing
```

Exclusions: `KANOPAI_SUBMIT_EXCLUDE_DIRS` of the env file, or `SUBMIT_EXCLUDE_DIRS=a,b` (either name) for one command;
`submit` prints what it dropped and the links cut between parts that do not depend on each other. The launcher adds
the same exclusions to every reader's own `EXCLUDE_DIRS`. The first `index` sets `KANOPAI_SOURCE_ROOT`: the code
excerpts of the pages follow the next `kanopai stop` and `kanopai start`; the loads do not need it.

The hub must be running for both: the launcher reads the landscape and passes each reader the map of the parts
(`APPLICATION_PATHS`) and the repository (`REPO`); `index` says so when it could not. Then the readers the survey's
verdicts call for, each first in dry run (`parse`, or `scan` for data access), then `run`:

| Verdict on | Reader | Setting that matters at set-up |
|---|---|---|
| DDL scripts (`oracle-ddl`, `tsql-ddl`) | `kanopai producer database parse` / `run` | `SCHEMA_DIR`, `SCHEMA_OWNER`, `DIALECT`; one run and one graph per schema: `DATABASE_GRAPH=database/<APP>-<schema>` for that command only |
| screens, routes, HTTP calls, gateway routes | `kanopai producer web-ui parse` / `run` | the calls between the parts of one shared repository are matched by themselves; `REMOTE_GRAPHS` names the graphs of the parts in other repositories once those are loaded (then list `web_ui/<APP>` too: your value replaces the default) |
| `jdbc`, `jpa`, `hibernate`, `spring-data` | `PROFILE=java kanopai producer data-access scan` / `run` | without `PROFILE=java` it reads SQL literals only, no entity and no repository; with no database graph, every table is a gap that keeps its name |
| a Spring XML engine of beans | `kanopai producer transaction-engine parse` / `run` | `TX_PROFILE`, a JSON profile written for the client |
| schedules, queues, runners, mains | `kanopai producer batch parse` / `run` | `SERVICE_GRAPHS` when jobs name services another graph holds |
| the chain from entry and start points to tables | `kanopai producer elevation chain scan` / `run`, last | `REMOTE_GRAPHS` naming the other repositories' graphs; their chains run first. Its own key like a reader; its delta goes to `data/work/elevation/` unless a file is given |

Each reader's variables are in `app/producers/<name>/README.md` and its usage line. A variable set in the terminal
passes through; the readers and the chain write with their own keys whatever `KANOPAI_API_KEY` holds.

Check after each repository: `kanopai status --parts`, one line per part: `files`, `symbols`, `entry points`,
`start points`, `data links`, `gaps`, and `missing:`. `files 0` means the part's paths match no indexed file (back to
section 1). `missing:` follows the part's technologies: a reader to run or to set, or `no reader for <technology>`,
which goes to the list of what was not read (section 6); a worker that serves no route misses no entry point.
Then the check against the source, for each graph (`kanopai-read`, section 7), before anything is shown.

## 5. Resume

| What you see | Cause | Step to run again |
|---|---|---|
| `kanopai status` unhealthy (exit 1), "the hub is not running", a reader or `submit` saying the hub is not reachable | stopped, a port taken, out of memory | `kanopai logs server`, `kanopai logs neo4j --no-follow`; fix, `kanopai start`, then the same step again |
| `--check` errors | lines of the list | 1 |
| `app add --from` stops on a submission | the hub refused it (the message names it) | fix, run 3 again |
| `submit` exit 5 | anchors missing for this `APP` | 3, or `APP` wrong |
| `submit` exit 4 | the index is not CodeGraph 1.6.2 complete, or two symbols give one key | `kanopai index` again (never reuse another version's `.codegraph`) |
| `submit` exit 3, a reader exit 3 | a person must decide (re-read that breaks links, removes others' contributions, changes the ontology version) | section 7: show the diff, `kanopai review` on the consultant's go |
| a reader exit 4 | the code graph or the delta file is missing | 4 in order: code before readers |
| `status --parts`: `files 0` | wrong path in the list | 1, then 3, then `submit` |
| `status --parts`: entry points, start points or data links missing, with a reader named | reader not run, or its setting | the reader of section 4, dry run first |
| `status --parts`: `no reader for <technology>` | no shipped reader reads it | section 6; a reader written on site only on the consultant's go (`kanopai-read`) |
| `view:parts_status is not in the hub yet` | a hub started before the view existed | `kanopai stop`, `kanopai start` |

Never resume by deleting `data/`, by approving without the consultant's go, or by editing the work copy.

## 6. Done, and the list of what was not read

Done: every kept part has files in its code graph (`kanopai status --parts`), the consultant has seen the parts in the
hub, and this list is written in the survey report's set-up section:

1. per technology with verdict `needs_new_reader`: what is lost, and the cost to read it (`kanopai-read`);
2. `run_view {view: "view:unread_material", parameters: {application: "application:<platform>"}}`: per graph, kind
   and file extension, what no reader read;
3. the `perimeter.excludes` of each graph (`get_graph`), the parts whose `missing:` is not `nothing`;
4. the repositories or parts that failed, with the step and the message.

Measured on a micro-services repository of about 870 files and 46 services: index 4.8 s, peak memory 1.1 GB; the web
reader 0.6 s. Submission times are not measured on a hub of that size: say so when you give a duration.

## 7. Re-read a graph: one question, not two

A dry run compares results; it does not say that the hub will stop for a person's approval. Work it out before asking:

1. **Compare.** Dry run with the settings of the last read, and the counts by type set against `get_graph`: what
   appears, what disappears. A count that jumps with no code change is most often a forgotten setting.
2. **Expect the approval.** The hub asks for one when the re-read breaks links that other graphs hold on this one, or
   evidence they rest on (`breaks_elsewhere`), removes what someone else placed, introduces a contradiction, cites an
   unknown anchor or changes the ontology version. In practice: elements or links disappear or change key, and another
   graph (data access, screens, chain, rules) was built on this one. When you cannot tell, announce the approval.
3. **Ask once**, with the graphs in their order, what is gained and lost, the reasons the hub should give, the graphs to
   run again after, the time, and the backup made before (`kanopai-install`, section 6). The question names both acts:
   run the re-read, and approve it if the hub's diff shows what was announced.
4. **Run.** On exit 3 the hub has changed nothing yet. Read `get_submission`: `review.reasons`, `totals`,
   `breaks_elsewhere`. When they are what was announced, `kanopai review` with the consultant's words. A reason that was
   not announced, or a loss clearly above it, is a new question: show the diff and wait.
