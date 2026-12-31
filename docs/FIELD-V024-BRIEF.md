# Field v0.24 brief: what the persona review found before the field engagement

Decided by the product owner on 2026-10-26, by questions, after a review of v0.23 by three agents playing two postures.
The first posture was the consultant on the client's Windows workstation: one agent rehearsed the field manual on a
fresh v0.23 zip with Apache OFBiz standing in for the client's monorepo, and one checked the manual's client values
against the producers' code. The second posture was a client business analyst, who confronted the client's target
delivery process (brief intake → brief assessment → Fast Design View → High Level Design → delivery) with the run
skills and the demo hub. The three reports and the field manual stay outside the repository; this brief keeps only
what the product must change, in neutral names.

**Principle given by the product owner.** Prepare here as much as possible, where the cost is under control. Every
piece is a first version that the field will change.

## Facts measured

- **Install holds.** On the Mac, the v0.23 zip starts, `skills install` writes the marked section as documented, and
  `app add`, `index` and `submit` give « applied (graph technical/platform version 1) ». On OFBiz that is 248,472
  elements in 40 s. A run kit holds no key (every value of `kanopai.env` was searched in the unzipped kit), and
  stop/start keep the graphs.
- **One first start in 64 fails** (fixed on `fix/neo4j-password-dash`, commit `626bcc6`, carried by this branch). A
  generated Neo4j password that started with `-` was read by `neo4j-admin set-initial-password` as an option.
- **The operator key is lost when the first start fails after writing `kanopai.env`.** The key is printed only by the
  run that creates the file (`cmdStart`, `if (first)`). A non-developer cannot log in.
- **Any listen error is reported as « port … is in use »** (`portFree` in `startNeo4j` and `startServer`), EPERM
  included.
- **Every producer reads the whole codebase on each run.** `walk(codebase, exclude)` in web-ui, data-access and
  transaction-engine; `WEBAPP_DIRS` only sets the roots used to resolve paths and CXF mounts, it does not filter the
  output. So one run per application of a monorepo writes the same content into each application's graph, with wrong
  SOAP URLs where that application's roots do not mount the endpoints.
- **`REPO` defaults to `APP`** in every producer (`config.ts`). A run under an application declared without its own
  repository waits 600 s for `repository:<app>`, then exits 5, and its message advises `kanopai app add`.
- **Declaring sub-applications needs the steward key in the agent's context.** `app add` creates an application with
  its own repository. An application contained in the platform, linked to `repository:platform`, can only be submitted
  through the MCP by a steward and approved by a second steward. On the field workstation that puts both keys through
  the model gateway.
- **`--adopt` silently falls back to a full reindex.** `producers/codegraph/src/cli.ts:79` logs « index not adopted
  (<reason>); indexing the copy » and goes on. On the field codebase (an existing 1.3 GB index), that is hours. The skill
  `kanopai-codegraph` says the adoption is « refused (exit 4) ».
- **`planned_actions.map_property` cannot designate a standalone `<util:map id>`.** `findMap`
  (`transaction-engine/src/scan.ts:892`) matches the `name` of a `<property>` holding the map (or its `ref`), else takes
  the first map of the file.
- **`EXCLUDE_DIRS` has three meanings:**
  - codegraph `pathIsExcluded`: a bare name matches at any depth, and a path with `/` matches at any depth as well;
  - web-ui and transaction-engine `walk`: a bare name matches at any depth, a path with `/` only from the root;
  - data-access `walk`: everything is matched from the root, and its built-in `SKIP_DIRS` skips `out` at any depth.

  So `src/test` excludes the tests of a multi-module repository only at submission of the technical graph.
- **What the business analyst sees:**
  - The screens do not use the client's deck vocabulary: `frontend/src/labels.ts` says « note de cadrage » (brief),
    « porte » (gate), « épic », « récit utilisateur ».
  - The workshop's effect lines keep kernel terms (« Preuve human », « niveau confirmed », « Lien contradicts »,
    « note follow_up »), in `frontend/src/components/workshop/session.ts`.
  - The « no » button reads « Non, c'est faux ».
  - The arbitration text « Le code et l'expert se contredisent » / « Le code a raison » is shown on an impact, an epic
    or an anchoring point, whose other side is the agent's proposal, not code (`packages/workshop-session`).
  - A step that is `asserted` through hypothesis links only (`level_basis: realized_unverified`) shows the same badge
    « affirmé » as an element read in the code.
- **The chain stops at the Fast Design View.** No skill covers the High Level Design. The `initiative` ontology already
  has `user_story` (kind screen, bff, service; `change_kind`; `complexity`) and `gate_kind: build`.
- **Skill statements found wrong against the product:**
  - `kanopai-brief-assessment` §5 says the consultant deposits the human evidence of a « yes » by hand and that a « no »
    makes the impact `refuted`. Since `workshop@1.1.0`, the close deposits it, and a « no » puts the impact in
    contradiction, to arbitrate.
  - `kanopai-fast-design` §6 says « Préparer un entretien » offers the epics. The queue reads `application` anchors
    only, so the epics are not offered.
  - `kanopai-codegraph` states the adoption failure wrongly (above).
- **Slides 12 and 13 of the client's deck expect, in the brief assessment support, what no skill asks for:**
  - the « étonnement »: an incomplete need, a contradictory need, a completion proposed by similarity;
  - macro business acceptance criteria;
  - a written feasibility check;
  - a synthesis of the decisions taken and of what was left out;
  - the recorded oral presentation of the brief as a source.

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | **A monorepo is loaded once, on the platform.** Each reader runs once with `APP=platform` (so `REPO=platform`) and every web root in `WEBAPP_DIRS`. The cut by application happens at read time (`view:perimeter_resources` with path prefixes). Processes, workshops and initiatives stay per application. No producer code changes for this. The field manual and the skills say where the platform's graphs are read (`web_ui/platform`, not `web_ui/<app>`). | The client's files are shared by several applications: everything must be ingested, and ingesting it once avoids four copies, a doubled queue and a doubled second pass. |
| 2 | **`kanopai app add <name> --in <platform>`.** It creates `application:<name>`, links it to the platform's repository with `application_has_repository`, and adds `application_contains` from `application:<platform>`. It is submitted and approved by the launcher's two stewards, exactly as `app add` does today. It does not change the current application. Without `--in`, the behaviour is unchanged. | The steward keys never reach an agent. |
| 3 | **`--adopt` fails instead of reindexing.** When the index cannot be adopted, `kanopai index --adopt` stops with a non-zero exit and prints the reason and up to five differing files. Reindexing stays possible by running `kanopai index` without `--adopt`. `kanopai-codegraph` is corrected. | A silent reindex of hours defeats the reason for adopting. |
| 4 | **The operator key can be recovered.** `kanopai start` prints the operator key whenever it sets Neo4j's initial password, which is the existing first-start state: a first start that failed before that point prints it on the next start. On every start, a line says that `kanopai keys --show` lists the keys. The port check reports the real error code (`EADDRINUSE` as « in use », anything else as « cannot listen on … (<code>) »). | A non-developer must be able to log in after a failed first start; no new state file. |
| 5 | **`planned_actions.map_property` also accepts the `id` of a `<map>` or `<util:map>`.** The `name` of a `<property>` is still accepted, and the first map of the file is still the default. | The registry of the field codebase is most likely a standalone Spring map. |
| 6 | **One exclusion rule for the four readers.** web-ui, data-access and transaction-engine use the semantics of codegraph's `pathIsExcluded`: a bare name or a path with `/` matches at any depth. The function moves to a shared place (or is copied, if a shared package costs more than the function). data-access's built-in `SKIP_DIRS` keeps `.git`, `.codegraph`, `node_modules`, `.svn`, `.vs`, `target` and `build`; `out` stays skipped (not decided otherwise). The field manual gets a check that no Java package under `src/main` bears an excluded bare name. | `src/test` must exclude the tests of every module, in every graph. |
| 7 | **The client's vocabulary on screen.** brief, gate, EPIC, US in `labels.ts`, the run skills' French summaries and the generated questions. The workshop's effect lines are in French, with the hub's term in a tooltip, as the rule at the top of `labels.ts` asks. The button reads « Non, à corriger ». The arbitration text depends on the graph: on `initiative/*`, « La proposition de l'agent et l'expert divergent », with « La proposition tient » / « L'expert a raison ». The badge reads « affirmé · non vérifié » when `level_basis` is `realized_unverified` (the wording of `kanopai-use` §2 follows). | This is what the business sees in a meeting. |
| 8 | **A first High Level Design skill, `kanopai-hld` (audience run).** It starts from a confirmed initiative after its design gate, using its target process, anchoring points and epics. For each epic it writes the solution by layer (screen, BFF, service, procedure), the user stories with `kind`, `change_kind` and `complexity` (or `unknown` with the reason), the dependencies and risks as gaps or open questions, the HLD workshop questions (two sessions at most), the HLD support from the views, and the `build` gate. It uses the existing ontology (`initiative@1.1.0`) and the existing views first. A missing view is written as a stored view proposal in the skill's text, not added to the seed. What is outside the repository (a new front, a BFF not yet written) is said as such: proposed, never proven by code. Marked as a first version to adjust on site. | The product owner wants the HLD step equipped before departure, then corrected on the field. |
| 9 | **The brief assessment skill covers slides 12 and 13 by instructions, without an ontology change.** The étonnement step writes `open` questions in three kinds (incomplete, contradictory, completion by similarity). The macro acceptance criteria are written in the need's text, as a list. The feasibility check is a written conclusion per datum (feasible, not feasible, to verify) from `view:datum_whereabouts`. The support gains a « décisions et éléments écartés » section drawn from the closed session. A transcript of the brief's presentation is read as a second `document` of the brief, cited by passage. | Decided by the product owner: instructions now, ontology later if the first brief needs to query them. |
| 10 | **Skill corrections.** `kanopai-brief-assessment` §5 (the close deposits the evidence; a « no » is a contradiction to arbitrate; the manual deposit is for `workshop@1.0.0` only). `kanopai-fast-design` §6 (the epics' session is prepared from `graph_id: initiative/<project>` through the workshop CLI, not offered by the queue). `kanopai-codegraph` (decision 3). Every run and build skill that names `<kind>/<app>` for a reader's graph also names the platform case (decision 1). | The skills are what the agents follow on site. |
| 11 | **Gates stay recorded by the consultant for the MVP.** No change: the consultant records the outcome with `decided_by`. Who pronounces the design gate (business or architect) is asked to the client on site. Later, each decider will hold his or her own person key; that is recorded, not built. | MVP. |
| 12 | **Not in this chantier:** an export to JIRA (the epics are copied by hand at the first case); a generated PPTX (the consultant puts the final brief support into the client's template); a Windows test before departure (the product owner accepts that the first Windows start happens on the client's workstation, so the field scripts must fail loudly and clearly); a per-application filter in the readers; a second field for the business wording of a `kanopai-resolve` verdict; the initiative page in `/app`. | Decided by the product owner on 2026-10-26. |
| 13 | **Packages and models.** **A** (Sonnet): decisions 2 and 4 in the launcher (`scripts/package/template/bin/kanopai.ts`) with their tests. **B** (Sonnet): decisions 3, 5 and 6 in the producers with their tests. **C** (Sonnet): decision 7 in the frontend and `packages/workshop-session`, with their tests and fixtures. **D** (Opus): decisions 8, 9 and 10 in `skills/`. One worktree each, in parallel; they touch disjoint files, except the skills' mentions of decision 3, which D writes. Decisions in `docs/DECISIONS.md` part 28. | Opus where the work is design (the HLD skill), Sonnet where it is well framed. |
| 14 | **The orchestrator**, after the merge: rebuilds the darwin zip and rehearses on a fresh hub (OFBiz, ports 3001/7475/7688), covering `app add --in`, an `--adopt` that fails on a modified file, a first start interrupted then restarted (the operator key is printed), and a web-ui run on the platform. It checks the workshop and the badge in the browser on the demo hub. It writes `docs/MVP-STATUS.md` section 25. It rewrites the field manual and runbook (kept outside the repository) with one `.cmd` script per step: each starts with `setlocal`, sets its values between quotes, runs on the platform, checks its exit code and prints what to do. The Windows zip is published with the tag, on the product owner's decision. | The field documents hold client values: they never enter the repository. |

## What done means

- Decisions 2 to 10 are implemented with tests. `pnpm lint` and `pnpm test:unit` are green (run outside the sandbox:
  the tests listen on localhost).
- On a fresh hub built from the branch:
  - `app add order --in platform` declares `application:order`, linked to `repository:platform` and contained in
    `application:platform`, without any steward key typed;
  - a web-ui run with `APP=platform` and two web roots writes one graph, `web_ui/platform`;
  - `index --adopt` on an index whose file was modified exits non-zero with the file named;
  - a first start that failed prints the operator key on the next start.
- On the demo hub, in the browser: the workshop shows French effect lines, « Non, à corriger » and the initiative
  arbitration text, and a process step realised through hypothesis links shows « affirmé · non vérifié ».
- `skills/kanopai-hld/SKILL.md` exists with `audience: run` and a French summary, is listed by the « Kit des équipes »
  page, and says it is a first version. `kanopai-brief-assessment` carries the étonnement, the macro acceptance
  criteria, the feasibility conclusion, the decisions section and the transcript.
- The field manual and runbook are rewritten with one script per step. No client name, path or term in the repository
  (`git grep` on the field client's names returns nothing).
- The branch is merged fast-forward on `main` and tagged `v0.24` on the product owner's decision, then pushed.
