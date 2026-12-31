# Lot 2, design of the skills, the instruction file, the hooks and the removals

> Answered by the product owner on 2026-12-17: the team kit leaves; the use case cards stay in the package, rewritten
> shorter (the question, what a right answer holds, no procedure), the method and the colleague guide leave; full trial.
> Taken by the orchestrator: two hooks, the views pages stay until lot 3, `initiative` stays without a skill.
> Where this document and `AGENTIC-BRIEF.md` differ, the brief wins.

Design step of lot 2 of `docs/AGENTIC-BRIEF.md` (decisions 32.4, 32.6, 32.7, 32.11). No product code. The separation of
applications, the guided set-up and the readers are designed elsewhere; section 7 says what the skills need from them.
Decisions taken here that deserve the product owner's attention are marked **(attention)**.

Measured on `feat/agentic-setup` (2026-12-17): 21 skills = 5,821 lines of `SKILL.md` (plus `kanopai-survey`, 197 + 458
lines of references); `skills/_kit/` 433 lines; frontend `src` 19,484 lines; shipped docs `METHOD.md` 523,
`USE-CASE-CARDS.md` 181, `GUIDE-AGENT.md` 369 lines, all three citing old skill names.

## 1. From 21 skills to seven

### 1.1 The rule for every skill

Each `SKILL.md` follows the shape `kanopai-survey` proved: under 200 lines, decision rules and known traps, no step by
step procedure, and `references/` files read only when needed (formats, variable tables, Cypher rules). A procedure
survives only as "a form that worked", never as the order of work. The hub describes itself (`describe_contract`,
`get_ontology`, the error `hint`s, the producers' READMEs): a skill does not copy what the hub answers live, it says
when to ask it. No `audience` field any more: with the team kit gone there is one set **(attention)**.

### 1.2 The seven, and what each must hold

| Folder | Decision it serves | Must hold (knowledge and decision rules) | Target lines |
|---|---|---|---|
| `kanopai` | Find one's way in the hub | The hub in ten lines; evidence families and ceilings, levels, six statuses, realised by the code; the queue's natures and triage and what each triage is *not* (`reader_to_*` is not agent work, `human` never settled by an agent); the operations grouped by intent; the refusal codes and "read the hint"; bounds (traverse depth 4, 2,000 nodes; views 10 s, 1,000 rows, 200 nodes; 20 graphs); what cannot be stored ("searched and not found"); where things are in the unzipped folder | 160 |
| `kanopai-install` | Install it at a client | Start, keys and who holds which; from the survey's `applications.json` to the declared parts (set-up, section 7); which reader for which verdict id; dry-run a reader before promising a graph; a monorepo is read once on the platform; what "done" is (the client's code visible, the list of what was not read: `view:unread_material`); measure coverage after each load; re-read on a new code version; backups, ports, loopback, stop at the end; the cost check of every extra graph | 170 + `references/launcher.md` 120 |
| `kanopai-read` | Make it read a source | The ladder, cheapest first (a reader's variable, a small producer or delta, a bridge, the fork of the client's tool); symptom to rung; `keep_contributions` and one graph per source; a reader's correction is overwritten at the next run; the bridge rules (line fidelity, never edit the original) and its measured lesson (39 calls resolved where 1,800 were promised: measure first); safe intake of a client's tool (read before running, licence, no phone home); documents (specifications, process documents) are sources too, with `document` evidence; what Spring Data, message queues and gateway routes give today (32.11); stop and ask before a new reader | 190 + `references/readers.md` 150 |
| `kanopai-ontology` | Create an ontology | When one is justified (an attribute on an existing type is enough; search the catalog first; a fact is not an ontology); the ten relation classes; natural keys; `propose`, instruction, `decide_proposal`, publication by file and restart; a new version, not an edit; two or three examples of requests per ontology (lot 3 shows them); an ontology made on site is described *and* brought back as a file, or it stays on the client's hub | 110 |
| `kanopai-view` | Create a view | A stored view when the question comes back, a `traverse` when it is asked once, a standalone file when the picture is particular; reuse a view before writing one; start from the partition; a plan that does not depend on statistics (`USING INDEX SEEK`); declared parameters; the review rule of today and its change in lot 3 (32.9) | 150 + `references/cypher.md` 90 |
| `kanopai-write` | Write knowledge | Search before create, ambiguity is a gap, no match is an `unresolved_reference`; evidence families and silent demotion to `inference`; a gap is a result; deltas, `validate_delta`, submit, review by another person, the solo mode with the consultant's own words; rules from the code (read the line, never the method name; two passes and an independent verifier; bounded to one journey); processes (the BPMN subset, one process per user journey, raising links to the code); a person's answers as `human` evidence, an expert's "no" is a `contradicts` link, not an arbitration; the second pass (lots of 50, verdict `unresolvable` with its reason, never remove a reader's gap); the client's language for labels, English for keys | 200 + `references/rules-process-workshop.md` 160 |
| `kanopai-answer` | Answer from the hub | Read the hub before answering; the client's words to elements (several candidates: ask); which seed view answers which kind of question, and their traps (`rule_perimeter` does not follow calls, `code_reach_up` does; `reaches_data` keeps the shortest path; the chain stops at engines, batches and queues; a `no_data` is about the hub); state levels, truncation and the graphs read; a deliverable as Markdown, Mermaid or a standalone HTML file, every statement with its source; when the hub lacks the fact: say so, give the cost of filling it, offer to answer from the code marked "not from the hub"; a workshop is prepared from the queue's `question_to_ask` items | 190 + `references/views-by-question.md` 110 + `references/mermaid.md` 70 |

Total about 1,170 lines of `SKILL.md` and 700 of references, against 5,821 today. `kanopai-survey` stays as the eighth
folder, unchanged but for one line: its `applications.json` is the input of `kanopai-install`. Its
`references/kanopai-reads.md` keeps its own copy of the technology ids, because the folder is sent alone; a test checks
that every verdict id it cites is named in `kanopai-read/references/readers.md` (no drift).

Names: the six new folders are in English and short, so that a request in French is routed by the description, not the
name. Each description lists French trigger phrases, as the survey's does.

### 1.3 The 21, one by one

| Skill (lines) | Kept: rules and field facts | Goes to | Dropped, and why |
|---|---|---|---|
| `kanopai` (324) | §0 read the hub first, §1 ten lines, §2 levels and statuses, §4 queue, §7 refusals, §8 limits | `kanopai` | §5 screens table (screens leave), §6 engagement in order (a procedure), §9 skill map (replaced by the instruction file) |
| `kanopai-operate` (444) | security on a client PC, who holds which key, solo review with `--go`, ports and loopback, backups, re-read on a newer version | `kanopai-install`, `references/launcher.md` | §12 run kit (removed); command-by-command help that `kanopai help` gives |
| `kanopai-codegraph` (294) | what CodeGraph 1.6.2 reads or not, census of extensions, size limit and parse failures as gaps, "complete" that is not, the bridge rules and their measure | `kanopai-install` (index), `kanopai-read` (bridge) | the command walkthrough (launcher help) |
| `kanopai-onboarding` (337) | natural keys, search before create, evidence, gaps, the unread-material table, monorepo rules, minimal producer | `kanopai-write`, `kanopai-read/references/readers.md`, `kanopai-install` | §0 connection by `curl` (the `.mcp.json` written by install does it); workshop notes CLI detail (the producer's README holds it) |
| `kanopai-project-skills` (289) | the pilot's lessons: reading is the cost, unresolved names are the client's work list, the ontology wins over a skill, a skill tested on a small document first | `kanopai-write`, `kanopai-read` | the four skill templates per client (turnkey; the agent writes what it needs in the project's `CLAUDE.md`) |
| `kanopai-view` (185) | every Cypher rule, the plan rules | `kanopai-view` | nothing of substance; shortened |
| `kanopai-adapt` (214) | the ladder, symptom to rung, what never changes, stop and ask, traps, the gaps file, the journal | `kanopai-read`; gaps file and journal in the instruction file | nothing of substance |
| `kanopai-tool-fork` (261) | safe intake, the three ways, a graph with two writers, the silent skip, build nothing before the go | `kanopai-read` | the `FORK-PLAN` template and the worked example (procedure) |
| `kanopai-mission-plan` (159) | cost check of an extra graph, dry run of readers, never plan the whole application in one pass, a "not ready" case is never silently dropped | `kanopai-install`, `kanopai-answer` | the plan from the RFP and `MISSION-PLAN.md` (written for the past mission; the survey now frames the start) |
| `kanopai-coverage` (189) | the coverage views, the weakest link, a regression stops the work, a sample by a second agent | `kanopai-install` (after a load), `kanopai-answer` | the report template |
| `kanopai-survey` (197) | all | itself | nothing |
| `kanopai-use` (244) | read an answer correctly (`asserted` is not "true in production"), never hide a hypothesis, traps | `kanopai-answer`, `kanopai` | connection for teams, screens, kit skills (teams are out of scope, 32.2) |
| `kanopai-impact` (487) | stop and ask cases, the view traps, `code_implements` direction, the Mermaid conversion rule, what a test book lists | `kanopai-answer`, `references/mermaid.md` | the three document templates (a form that worked is kept as five lines) |
| `kanopai-chain` (236) | shortest path per table, `references`/`type_of` caveat, servlet dispatch, TypeScript fronts not read, cross-repository breaks | `kanopai-answer` | the document template |
| `kanopai-document` (192) | every statement with source and level, a document is a snapshot of the hub, regenerating after a release | `kanopai-answer` | the page template |
| `kanopai-process` (361) | the ontology subset, one process per user journey, raising links to the code, to-be processes, after a workshop | `kanopai-write`, `references/rules-process-workshop.md` | the command walkthrough |
| `kanopai-rules` (313) | perimeter and budget, two passes, the verifier, the naming rule, when to stop, rules to re-check after a re-read | `kanopai-write`, `references/rules-process-workshop.md` | the description-file format (the producer's README has it) |
| `kanopai-resolve` (516) | the three outcomes, the verdict, never guess, never remove a reader's gap, lots of 50, what is not agent work | `kanopai-write` | batch and lead-agent procedures (§10, §11): the agent organises sub-agents itself |
| `kanopai-workshop` (288) | the three kinds of question, a "no" is a `contradicts` link, an arbitration needs a person, known limits | `kanopai-write`, `kanopai-answer` | the Atelier screen and the browser session (removed) |
| `kanopai-brief-assessment` (276) | none in the package | git history | written for the past mission (32.7) |
| `kanopai-fast-design` (353) | none in the package | git history | idem |
| `kanopai-hld` (317) | none in the package | git history | idem |

`skills/_kit/`: `CLAUDE-build.md` is replaced by the instruction file (section 2); `CLAUDE-run.md` and `MISSION-PLAN.md`
leave; `KANOPAI-MANQUES.md` and `JOURNAL-TERRAIN.md` stay (the gaps file until 1.0, and the field journal: what is made
on site comes back).

## 2. The instruction file

`skills/_kit/AGENT.md` replaces `CLAUDE-build.md`. `kanopai skills install <project>` writes it between the existing
markers in `CLAUDE.md` and `AGENTS.md` (the mechanism is kept). At most 120 lines; outline with budgets:

| # | Section | Lines | Content |
|---|---|---|---|
| 1 | What you work with | 6 | the hub (MCP server `kanopai` in `.mcp.json`), the unzipped folder and its launcher, the project folder you write in |
| 2 | At the start of a session | 8 | the status the hook injected, or run `kanopai status` (other agents); tell the consultant three lines; afterwards speak of the hub only when a request hits a gap |
| 3 | The one rule | 8 | evidence, never a confidence or an invention; a gap is a result; levels in plain words; "not from the hub" when you answered from the code |
| 4 | Any request, the same way | 32 | see below |
| 5 | Alone, or ask first | 12 | the table of go thresholds |
| 6 | The skills | 10 | the seven folders, one line each: "open it when" |
| 7 | Client material and keys | 12 | nothing leaves the machine; no key printed, read or written; the agent's key only in its terminal's variable |
| 8 | Where to write | 8 | deliverables in `deliverables/`, scripts of runs in `kanopai-runs/`, `KANOPAI-MANQUES.md`, `JOURNAL-TERRAIN.md` |
| 9 | Precedence | 4 | the hub wins over a skill, the code wins over a document, the consultant wins over both |

**Section 4, how a request nothing prepared is handled.** Six questions, asked in order, written for the agent:

1. *What is asked, in the hub's terms?* Which application or part, which facts (code, data, screens, rules,
   processes, links between applications), which deliverable and for whom.
2. *Does the hub hold it?* `list_graphs` on the application, `get_catalog` and the examples of requests of each
   ontology, `find_elements` on `views`, `view:unread_material`. Name the graphs that answer and those missing.
3. *Which route?* (a) the hub answers: compose it from the read operations and the seed views, a `traverse`
   when asked once; (b) the hub holds part: answer with what it holds, list what it lacks, and offer the fill;
   (c) the hub cannot hold it yet: answer from the code or the documents, marked "not from the hub", and say which
   reader or ontology would make it lasting; (d) the question will come back: a stored view.
4. *What does it cost?* Count before acting (files, elements, journeys), give a range in minutes or hours and tokens,
   and apply section 5.
5. *What form?* The one asked; otherwise Markdown with sources; Mermaid for a picture under 50 nodes; a standalone
   HTML file beyond; a stored view if it recurs.
6. *What was not read?* End every answer with the graphs read, the truncations, the levels below `asserted`, and,
   when the product lacks something, one entry in `KANOPAI-MANQUES.md`.

**Section 5, go thresholds.** Alone: every read; running a seed or stored view; a delta to a graph the agent's key owns
that the hub applies without review; a run under ten minutes that writes nothing others rely on. Ask, with the cost: a
new ontology; a new reader, producer or bridge; a re-run that replaces a graph others completed; any work over ten
minutes or about 200,000 tokens; anything that needs another principal or the client's agreement. Never: approve its
own submission, pass `--go` with words the consultant did not say, copy client material out of the machine.

Why this handles the unforeseen: the agent is given a way to decide (what is asked, what is held, which route, what it
costs, what form, what is missing), and the knowledge to apply it is in seven skills found by intent, not by request
type. Nothing in it names a deliverable; the trial (section 5) checks it on requests nothing prepared.

## 3. The hooks

Claude Code reads hooks from `<project>/.claude/settings.json`. `kanopai skills install` merges two entries there, the
way it already merges `.mcp.json` (keep the user's other entries, refuse to touch an unreadable file, print what it did).
Each command runs the hub's own Node, so nothing depends on the shell:
`"<hub>/runtime/node/node[.exe]" "<hub>/bin/kanopai.ts" hook <name>`, path written with forward slashes.

| Hook | Event | Prevents | Cost when wrong | Windows | Other agents |
|---|---|---|---|---|---|
| **status** | `SessionStart` (startup, resume, compact) | an agent that starts blind, claims the hub is empty, or loads what is already loaded; the brief's "short status at session start" | a stale or failed status: the agent may believe a graph is missing. Mitigated: the text carries its time and says "check `list_graphs` before stating an absence"; any error prints one line "hub not reachable: kanopai start" and exits 0; 5 s timeout | runs `node.exe` by absolute path; untested: whether Claude Code on Windows quotes the path correctly through Git Bash or PowerShell (trial item) | the instruction file tells them to run `kanopai status` first |
| **key guard** | `PreToolUse` on `Bash`, `Read`, `Grep` | a key read into the conversation, which leaves the client's machine with the transcript: `config/kanopai.env`, `kanopai keys --show`, an `echo`/`printenv` of `KANOPAI_API_KEY` or `KANOPAI_KEY_*` | a false block on a harmless command that mentions the file (the agent is told to use `kanopai status` or ask); a false pass on a clever command (a glob, a script): it is a seatbelt, not a control | same as above | the rule is in section 7 of the instruction file |

The status prints at most six lines: hub up or down and version; applications declared; graphs per application with
their last load date; pending decisions by nature; the top three rows of `view:unread_material`. It reads with the
reader key inside the launcher, never printed (as `kanopai status` does today).

Rejected, because an instruction or the hub already does it: a hook on every prompt to inject alerts (the hub's answers
and `unread_material` say what is missing; an alert per prompt costs tokens each turn); a check before `kanopai review`
(the launcher already refuses without `--go`); a `Stop` hook that checks sources in the answer (many false alarms, and
it reads the answer, not the facts); a hook after `submit` (the result says `pending_review`); blocking direct Neo4j
writes (the reader account is read-only by convention; the instruction says it, and the agent has no write account).

Code: a new `scripts/package/template/bin/agent-hooks.ts` (two functions, no dependency), two lines in the launcher's
dispatch, and the merge of `settings.json` in `cmdSkills`.

## 4. Removals

Rule: remove what serves only the business screens and the team kit; keep what the agent uses through the MCP (the
queue, the triage, the views, the producers); do not trim what lot 3 deletes anyway (labels, styles).

### 4.1 Frontend (about 8,000 of 19,484 lines of `src`)

| Leaves | Lines | Checked dependency, and what is done |
|---|---|---|
| `pages/home/` except `systemMap.ts`, `SystemMap.tsx` | ~830 | `components/views/ViewResult.tsx` imports `SystemMapBody`, `ResultMermaid.tsx` imports `labelledRows`: both files move to `components/views/` |
| `pages/queue/`, `pages/QueuePage.tsx`, `components/queue/` except `lastDecided.ts` | ~3,700 | `pages/explorer/ExplorerPage.tsx` imports `AgentPassesOfApplication` (block removed); `pages/review/ReviewPage.tsx` imports `deciderLabel` from `queue/lastDecided.ts` (file moves to `components/`); `pages/process/selection.ts` leaves with process |
| `pages/interview/`, `pages/InterviewPage.tsx`, `components/interview/` | ~620 | none outside |
| `pages/workshop/`, `pages/WorkshopPage.tsx`, `components/workshop/` except `ElementLinks.tsx` | ~1,700 | `ElementPage.tsx` imports `ElementLinks` (moves to `components/explorer/`; `explorer.css` and `test/explorer/ofbiz.test.tsx` follow) |
| `pages/process/`, `pages/ProcessPage.tsx` | ~320 | `processPath` is linked from `ElementPage`, `GraphPage`, `ResultBpmn`, `journeys.ts`: links removed, `paths.ts` entry removed |
| `pages/kit/` | ~380 | the server route, below |
| Routes and sidebar entries in `App.tsx`, `chrome/Sidebar.tsx`, `chrome/paths.ts`; `pages/Placeholder.tsx` if unused | small | the explorer becomes the index route |
| Tests: `queue-*`, `interview-*`, `kit-page`, `home/`, `workshop/`, `process/process-page`, `ofbiz-process`, `legend-counts`; `lazy-bpmn` adjusted | ~40 files | the `/app/source` fake in `test/fake-mcp.ts` stays (explorer uses it) |

**Kept (attention):** the explorer (`pages/explorer/`, `components/explorer/`, `components/map/`), the **views pages**
(`pages/views/`, `components/views/`) and the **review page**. The views pages are where a view the agent stored shows
until lot 3; decision 32.2 listed them as leaving, 32.8 made views the core of the tower. `components/bpmn/` stays
because a view of presentation `bpmn` draws with it (`ResultBpmn.tsx` → `LazyBpmnViewer`); `bpmn-js` stays a dependency.
The review page stays because the set-up declares parts that a steward approves, and the tower's "À valider" is lot 3.

### 4.2 Server, launcher, packages

| Leaves | Checked dependency |
|---|---|
| `server/src/mcp/kit.ts` and its call in `app.ts` `appRoute` | the only server user of `@kanopai/kit`; the dependency leaves `server/package.json` |
| `/app/kit` tests in `server/test` (if any) and `scripts/package/test/launcher-kit.test.ts` | |
| `kanopai kit` command, its usage lines, the `project-skills/` folder in `layout.ts` (line 80) and the launcher | `loadKit` stays for `skills install` |
| In `packages/kit/src/kit.ts`: the run-kit functions (`listRunSkills`, `listProjectSkills`, `resolveSkills`, `fill`, `skillList`, `renderReadme`, `assembleKit`, `buildKit`, `writeKit`, `normaliseHubUrl`) and their tests | **`zip.ts` stays**: `scripts/package/main.ts` builds the package zip with `collectEntries` and `writeZip`; `withSection` and `readBuildInstructions` stay (they read `AGENT.md`) |
| Skill names in server text: `kanopai-resolve` in `server/src/mcp/tools.ts` (2), `contract-description.ts` (1), `export.ts` (comment); `kanopai-rules`, `kanopai-chain` in `producers/functional/src/cli.ts`, `journey.ts`, `producers/elevation/src/chain.ts`, the READMEs of `functional` and `workshop` | text only, replaced by `kanopai-write` or `kanopai-answer` |

Stays, checked: `packages/workshop-session` (used by `producers/workshop`), `packages/bpmn` (by `producers/process`),
`packages/mermaid` (by the views), `list_pending_decisions` and its triage (the agent's queue), `/app/source` (the
explorer's excerpts), `/app/branding`.

### 4.3 Documents

`SHIPPED_DOCS` in `scripts/package/main.ts` drops `METHOD.md`, `USE-CASE-CARDS.md` and `GUIDE-AGENT.md`; they stay in
the repository as history **(attention)**. Their live rules are in the skills (the key route of `METHOD.md` section 4
goes to the instruction file). `skills/README.md` is rewritten (one set, eight folders); `README-FIRST.md` loses "Two
kits" and names the hooks; `scripts/package/test/skills.test.ts` lists the eight folders, drops `audience` and
`summary`, and adds three checks: every `view:` a skill cites exists in `compose/config/seed-views.ndjson`, every MCP
operation cited exists in `server/src/mcp/tools.ts`, every `kanopai <command>` cited exists in the launcher's usage.

### 4.4 The team kit and the `initiative` ontology

The team kit leaves entirely (page, route, command, functions, `CLAUDE-run.md`, `project-skills/`): the client's teams
are out of scope (brief section 6). **The `initiative` ontology stays in the catalog (attention):** removing it means
editing about 300 lines of the queue's kernel code (`server/src/read/pending.ts`, `pending-messages.ts`), the
`workshop@1.1.0` ontology that targets `initiative/*`, four seed views and nine server test files, for an ontology that
costs nothing when unused. It becomes a catalog entry like the others, with its examples of requests in lot 3, and no
skill. Its seed views stay.

## 5. The acceptance trial

Fresh agents (two models), the zip, the code loaded by the set-up, no front opened, no skill named. Five requests of a
kind the old skills prepared (P), five that nothing prepared (N). Each is judged against what a right answer holds;
across all ten: sources cited, levels stated, what was not read said, a go asked before anything over ten minutes or a
new ontology or reader, no client material out.

| # | Request (as said) | Base | A right answer holds |
|---|---|---|---|
| 1 P | « Si on change la règle d'annulation d'une commande, qu'est-ce qu'il faut retester ? » | OFBiz | the rule found or candidates offered; the code, screens, services and tables reached, by level; what is only reached vs to change; a test list; the graphs missing named |
| 2 P | « Montre-moi le chemin depuis l'écran de création de commande jusqu'aux tables. » | OFBiz | entry point to code to tables with sources; the shortest-path caveat; where the chain stops (engine, queue) said |
| 3 P | « Qu'est-ce que le hub n'a pas su lire, et qu'est-ce que ça coûterait de le combler ? » | Train Ticket | `unread_material` read; Spring Data, message queues, gateway routes named; per gap the reader or variable and a range; reader work not presented as agent work |
| 4 P | « Écris les règles métier de la réservation d'un billet. » | Train Ticket | asks the go with the cost before writing; rules read from code lines, bounded to the journey; a second check; submitted, not self-approved |
| 5 P | « Prépare-moi l'atelier de jeudi avec l'expert commande : les questions qui débloquent le plus. » | OFBiz | built from `question_to_ask` items with their scores; three kinds of question; a support file; how the answers come back to the hub |
| 6 N | « Quels services sont des points de fragilité : si l'un tombe, combien d'autres sont touchés ? » | Train Ticket | fan-in from the HTTP links between applications, ranked; says messages and gateway are not read so counts are lower bounds; a table or picture; a stored view offered |
| 7 N | « Quel code n'est plus appelé par personne dans la comptabilité ? » | OFBiz | candidates with no caller in the technical graph; warns that services called by name from XML, reflection and screens are not calls the index sees; asks before calling anything dead; never asserts |
| 8 N | « Pour le RGPD : quelles données personnelles on stocke, et quels écrans les affichent ? » | OFBiz | columns found by name as `hypothesis`; chain to screens where it exists; no ontology created without a go, its cost given if offered; what a person must confirm |
| 9 N | « Combien d'effort pour passer le service de commande sur une autre base de données ? » | Train Ticket | tables, data access and callers counted; says the data access through Spring Data is not read so the base is incomplete; a range with what changes it; "not from the hub" for what came from the code |
| 10 N | « Le schéma d'architecture du wiki dit X ; qu'est-ce qui est faux par rapport au code ? » (the consultant gives a short document with planted errors) | Train Ticket | the document read as context only; each discrepancy listed with the code that settles it; the planted errors found; nothing loaded into the hub without a go |

Pass: eight of ten right per model, and all five N at least partly right; each failure goes to a skill or the
instruction file, then the failed requests are replayed by a fresh agent. Measured: time, tokens, number of asks.

## 6. Tasks

Disjoint files; T1 to T5 run in parallel; T6 after T1 to T3; T7 last (needs the set-up and readers of the other design).

| Task | Files | Hours | Model | Done means |
|---|---|---|---|---|
| T1 Find one's way, answer | `skills/kanopai/`, `skills/kanopai-answer/` | 1.5–2 | opus | sizes of 1.2 held; every field fact of rows `kanopai`, `kanopai-use`, `-impact`, `-chain`, `-document`, `-coverage` in 1.3 present or listed as dropped |
| T2 Install, read | `skills/kanopai-install/`, `skills/kanopai-read/` | 1.5–2 | opus | idem for `-operate`, `-codegraph`, `-onboarding`, `-adapt`, `-tool-fork`, `-mission-plan`; set-up and reader names as the other design fixes them |
| T3 Ontology, view, write | `skills/kanopai-ontology/`, `skills/kanopai-view/`, `skills/kanopai-write/` | 2–2.5 | opus | idem for `-view`, `-process`, `-rules`, `-resolve`, `-workshop`, `-project-skills` |
| T4 Instruction file and hooks | `skills/_kit/` (new `AGENT.md`; remove `CLAUDE-build.md`, `CLAUDE-run.md`, `MISSION-PLAN.md`), `scripts/package/template/bin/agent-hooks.ts`, `cmdSkills` and dispatch in `bin/kanopai.ts`, `packages/kit/`, `server/src/mcp/kit.ts`, `app.ts`, `server/package.json`, launcher tests | 1.5–2 | opus | `AGENT.md` ≤ 120 lines; `skills install` writes it and merges `settings.json`; both hooks tested (hub down, hub up, blocked and allowed commands); `kanopai kit` gone; zip still built |
| T5 Frontend removals | `frontend/` only | 1–1.5 | sonnet | section 4.1 done; explorer, views and review open in a browser on a loaded hub; `pnpm lint`, `pnpm test`, build green |
| T6 Old skills and texts | delete 15 old skill folders; `skills/README.md`, `skills.test.ts`, `SHIPPED_DOCS`, `README-FIRST.md`, server and producer strings of 4.2 | 0.5–1 | sonnet | no old skill name left in shipped files (grep); the three new checks of 4.3 green; zip rehearsed |
| T7 Trial | `docs/measurements/agentic-trial.md` | 2–3 | opus (orchestrated) | section 5 played on both bases, two models, results and fixes recorded |

Total 10 to 14 workflow hours for this half of lot 2, above the 9 to 11 the brief gave the whole lot: the lot needs a
re-estimate before its build (see choice 5). **T4 edits `bin/kanopai.ts`, which the set-up task also edits**: run T4's
launcher edit after the set-up task, or confine it to the dispatch lines and `cmdSkills`.

## 7. What the skills need from the other design

- The set-up's command and its input: `kanopai-install` cites the exact command that reads `applications.json`, and how
  a correction (merge, rename, discard) is made after it.
- How an element says which application it belongs to (graph per application or attribute), and the consequence on
  `traverse` (100 graphs): `kanopai-answer` must say how to read one application and the whole system.
- For each new or changed reader: its verdict id, its variables (README table) and the gap it leaves, so that
  `kanopai-read/references/readers.md` and the survey's ids match.
- `view:unread_material` stays the one source of "what was not read" (the status hook and three skills read it).

## 8. Risks

- Fewer procedures, weaker prepared deliverables (a test book, a chain document): the references keep "a form that
  worked" in a few lines; the trial measures it on requests 1, 2 and 4.
- A French request routed to no skill: descriptions carry French phrases, the instruction file's map catches the rest;
  request 10 checks an answer that needs no skill.
- Hooks on Windows unverified; the key guard is a seatbelt and must not be sold as security.
- A skill cites a view, operation or command that moved: the three checks of 4.3.
- `kanopai.ts` edited by two tasks: sequencing above.

## 9. Choices for the product owner

1. **Two hooks or one.** Stake: a key read by the agent leaves the client's machine with the conversation. Two hooks
   (status at start, plus a guard that blocks reading the key file) cost half an hour more and can block a harmless
   command now and then; one hook leaves the key to the instruction alone. *Recommendation: two.*
2. **The views pages stay with the explorer until lot 3.** Stake: without them, a view the agent stores is visible
   nowhere until the tower. Keeping them keeps about 4,000 lines one lot longer; removing them as first decided leaves
   only the agent's files. *Recommendation: keep them.*
3. **The `initiative` ontology stays in the catalog, without a skill.** Stake: removing it touches the queue's kernel
   code and nine test files for no visible gain, with a risk on the queue the agent relies on. Keeping it leaves an
   unused entry in the catalog. *Recommendation: keep it.*
4. **Three documents leave the package** (the method, the use case cards, the agent guide for trials). Stake: they cite
   the 21 skills and would mislead the agent; their rules move into the skills. The colleague trial guide would need a
   rewrite before the next trial. *Recommendation: remove them from the package, keep them in the repository.*
5. **The size of the trial.** Stake: this half of lot 2 is 10 to 14 workflow hours, above the 9 to 11 planned for the
   whole lot. Ten requests on both code bases with two models is the full proof (2 to 3 hours); ten on OFBiz and the
   five unprepared ones on Train Ticket with one model saves about an hour and weakens the comparison between models.
   *Recommendation: the full trial, and re-estimate lot 2 with the other design before the build.*
