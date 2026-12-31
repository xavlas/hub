# The agentic hub and its control tower: brief of the chantier

Framed by questions with the product owner on 2026-12-04, then reframed on 2026-12-16 and 17 (decisions in French in
`docs/DECISIONS.md`, part 32; 32.5 to 32.10 replace what they contradict in 32.1 to 32.4). Lot 1 is built and tried
(2026-12-17); lot 2 is built and tried (2026-12-17), not merged; lot 3 is not started.

## 1. The vision

A very light hub that serves as a base of work. A consultant installs it at a client and sets it up with the help of
the agent. The agent finds its way whatever the request, from instructions rather than packaged features. The front is
a control tower: it shows the graphs, the state of the hub and what is missing, it decides the ontology requests, it
manages the keys. It ships almost no view of its own: it shows examples of requests, and a view skill writes the view
that fits this hub and its catalog.

## 2. Facts measured on main (v0.26 + 2 commits)

- 21 skills, 6,278 lines. Three were written for the field mission (brief assessment, fast design, HLD).
- The package ships no hook and no instruction file for the consultant's project.
- The frontend is about 19,500 lines without tests; about 2,100 of them are the explorer and its map.
- A view runs only once a person has approved its submission (`always_review` of the ontology `view`), so the consultant
  approves a query he has not seen working. `run_view`: 10 s, 1,000 rows per page, 200 nodes on a map.
- Nothing groups code by affinity.
- Keys are in `config/kanopai.env` and `principals.yaml`, read at startup: a change needs a restart.
- Applications are declared by hand, one `kanopai app add` each; nothing detects them. A platform contains its
  applications on one level. Several applications in one repository are loaded once, in one graph named after the
  platform: the code does not say which application it belongs to. `traverse` takes at most 100 graphs.
- HTTP calls between applications are read (`calls_remote`, web_ui 1.3.0, on request); no reader reads message queues.

## 3. Decisions

**The agent**

1. Claude Code first: skills, hooks, hub state injected at session start (a short status, then alerts only when a
   request hits a gap). Other agents get the same instructions in a file, without the automatisms.
2. Instructions, not turnkey features. The agent runs alone what is mechanical and short; it asks for a go, with the
   cost, for a new ontology, a new reader or a work of more than a few minutes.
3. **Seven skills oriented on decisions** replace the 21: find one's way in the hub; install it at a client; make it
   read a source; create an ontology; create a view; write knowledge; answer from the hub. They keep the rules of
   choice and the known traps, not the step by step procedures. The three mission skills leave the package and stay in
   the git history. The survey skill (lot 1) is an eighth folder, because it is sent alone.

**The survey, before any installation**

4. A skill that runs with Claude Code and the code only, KanopAI not installed. It finds the macro application and its
   parts, the technologies, what KanopAI reads well or not, and says how complex the installation is.
5. An application is whatever starts on its own: a service, a batch, a server executable, a front. Shared libraries
   are listed apart.
6. It asks the consultant questions and reads the documentation he gives, as context only: the code is authoritative,
   and every discrepancy between the two is listed.
7. A short first pass (one hour aimed at), then the consultant chooses the parts to dig. The report says what was not
   opened.
8. Two documents: the complete report stays at the client and is the input of the set-up; a one-page anonymous summary
   (technologies, counts, what is read, estimate; no name, no code) can be sent after the consultant has read it.
9. The verdict is per technology (read as is, read with a setting, needs a new reader), then a range in hours and
   tokens with what would change it.

**The set-up**

10. Done when the client's own code is visible in the tower, with the list of what could not be read. Half a day aimed
    at on a standard application.
11. The set-up takes the survey's report and declares the macro application and its parts in one go, after the
    consultant has corrected the list (merge, rename, discard). Each piece of code then knows its application.

**The control tower**

12. A view asked to the agent is stored in the hub and appears in the tower, which draws the forms it knows (map,
    table, figures, curve); a button exports it as a standalone file. A very particular picture stays a file written by
    the agent.
13. **No approval for a view.** It runs at once and is visible to all, with its author, its date and a delete button.
    The technical checks stay: read-only, plan checked, 10 s.
14. Two views shipped: a map of groups and their links, with a selector (by application, by layer, by family) and
    groups that open; a page per element with its neighbours and its sources.
15. Families are computed from what calls what, reproducible from the same code; the agent proposes a name. The same
    computation groups the applications of a platform: no declared "domain" level.
16. Each ontology of the catalog carries two or three examples of requests. The tower shows those this hub can answer,
    and greyed those that miss a graph, with what to load. A button copies the request.
17. Keys: the referent creates one (shown once), chooses what it allows, revokes it without restart, sees its last use.
18. The tower also shows the state of the hub, what is missing, the activity of the agents, the backups and the
    health. To stay light, everything fits in four entries: **Views**, **Hub** (state, gaps, loads, backups, health),
    **Catalog** (ontologies and what waits for a decision), **Access** (keys and activity).

## 4. Lots

**Lot 1, the survey** (3 to 4 workflow hours). `skills/kanopai-survey/`, sendable alone, read-only, no network, nothing
to install, on macOS and Windows. It writes the complete report, the list of applications in a form the set-up can
read (each with its kind, path, technologies and the file that proves it), and the anonymous summary.

Done on 2026-12-17: eight trials by fresh agents (two models, three code bases). On Train Ticket (Apache 2.0, 46
applications) the last two runs gave the same 46 applications, kinds and verdicts, and estimates of 5.5 to 14.5 h and
5.5 to 14 h; on Apache OFBiz, one application with its 31 components; the five errors planted in each client note were
found. A first pass took 2 to 11 minutes. Not tried: Windows, several repositories, a system of mixed conventions.

**Lot 2, the set-up and the skills** (28 to 38 hours of tasks added up, 8 to 12 hours from start to end, in parallel).
Designs: `AGENTIC-SETUP-DESIGN.md` and `AGENTIC-SKILLS-DESIGN.md`. Three stages, the gauges read between them, a stop if
the weekly one passes 60 %:

1. *Code and reads.* One graph per family for a shared repository, the application carried by each element, the links
   between applications that do not depend on each other turned into unresolved references; `landscape` and `batch` in
   the catalog; the set-up from `applications.json` in one go; Spring Data, gateway routes, the home-made address
   helper, queues and scheduled jobs; the two read limits raised to 100 graphs and 200 applications, and a read that
   leaves applications out says so.
2. *Skills.* The seven skills, the instruction file, two hooks, the use case cards rewritten shorter; the old skills, the
   business screens, the team kit, the method and the colleague guide leave the package.
3. *Proof.* The set-up from the zip on Train Ticket and OFBiz, then the ten requests of the skills design, section 5, by
   fresh agents of two models.

**Lot 3, the control tower** (10 to 13 workflow hours). Mockups decided by questions, then the four entries, the
families, the keys, views without approval; the old frontend is deleted.

Each lot is re-estimated, and stops for the product owner's go, before its build.

## 5. What done means

- Lot 1: a fresh agent with the skill folder alone surveys Apache OFBiz and one public micro-services system. The list
  of applications is compared with a list established separately, the misses are counted, two runs agree, time and
  tokens are measured. The summary contains no name and no path.
- Lot 2: on both codebases, from the zip to the code loaded, part by part, with the agent. Then ten requests written as
  a consultant would say them, half of them of a kind nothing was prepared for, no skill named.
- Lot 3: the four entries opened in a browser against their mockups, on both codebases.
- `pnpm lint` and `pnpm test` green; the package rehearsed on the zip.

## 6. Out of scope

An agent inside the tower; pages written by an agent and run in the tower; a declared domain level between the platform
and its applications; a screen for workshops; the client's teams as a public of the tower.

## 7. To settle before each lot

- Lot 2: settled on 2026-12-17 (`DECISIONS.md`, 32.12 to 32.16), built and tried the same day (32.17 to 32.20). Measured
  from the zip: 46 services visible 4 minutes after unzipping, 219 of 262 entry points reach a table, 133 calls between
  services, 3 GB of memory at the peak and 1.5 GB after; a v0.26 hub updated with nothing lost and a way back; the ten
  requests, Opus 10 right, Sonnet 5 (bar: 8); in a real Claude Code session (2.1.317, 2026-12-18) the session hook gives
  the hub's state, the hub answers, and the guard refuses a shell read and a file read of the key file. Not tried: the
  hooks and the launcher on Windows, several repositories, a graph of a million elements. Settled on 2026-12-18: a partial perimeter another contributor declared survives a re-read (32.21, replayed
  on the OFBiz trial hub: declared, re-read, still partial with its author, lifted by a delta); a re-read under a new
  ontology version keeps asking for a go (32.22).
- Lot 3: the time of the family computation on a large application, and where its result is stored; what protects the
  referent's key now that it creates others.

## 8. Lot 3, the control tower: settled on 2026-12-21

Go given by the product owner on 2026-12-21, after two rounds of mockups (2026-12-18). Re-estimate: 8 to 10 workflow
hours. The screen specification (frame, components, one encoding per meaning, vocabulary, per-screen blocks) and the
mockup sources are kept outside the repository, in `local/tour-maquettes/` (`revue/SPEC.md`, `revue/ADDENDUM.md` which
wins over it, `parts/README.md`, `project/*.dc.html`, `apercus/*.png`).

What changed against section 3:
- **Four entries**: Explorer (landing), Views, Catalog, Hub. Hub is the administration screen: what waits, with grant
  and refuse; the state of each graph; the activity; the keys. Access is no longer an entry of its own (decision 18).
- **No families** (decision 15 withdrawn). No ontology holds a family name. The Explorer groups by nothing, by kind, by
  floor of dependency or by call loop, all computed from the rows of `view:parts_map`. The open point on the family
  computation falls.
- **Keys** (decision 17, and the open point of section 7): only the referent's key, the one set at installation,
  creates and revokes keys. A key created on screen reads, or reads and proposes; it never grants and never creates a
  key. It is shown once and the hub keeps only a hash. Revocation takes effect without a restart; last use is shown.
- **Catalog**: read only. The schema of the chosen ontology is drawn as a graph; two or three example requests per
  ontology, with a copy button (decision 16 kept).
- **Views**: a gallery, then a view opened; export and delete on the opened view (decisions 12 and 13 kept). Granting
  and refusing moves from the review screen to Hub; the old frontend is deleted.
- **Data on screen**: only what the hub holds or computes. `view:parts_map` also returns the calls from a front to the
  gateway.

Done means: the four entries opened in a browser against the mockups, on Train Ticket and on Apache OFBiz;
`pnpm lint` and `pnpm test` green; the package rehearsed on the zip.

### 8.5 The components of a monolith (decided 2026-12-21)

**Decision (product owner, by question):** on a monolith the map draws the application's components, and the
components come from the agent's survey, in the client's words. Nothing is guessed from folders by the product. With no
component declared, the Explorer keeps its behaviour: a platform of one application opens on its types, and the
groupings are off.

**Why:** seen on the OFBiz training hub. One application gives one disc at depth 1 and a star of types at depth 2:
every line goes from the application to a type, and kind, floors and loops have nothing to group.

**Measured on that hub (technical/ofbiz, 77,896 nodes, 252,418 links):**

- the survey file already lists 31 components with their paths under the one application (`components` in
  `applications.json`); `kanopai app add --from` does not carry them into the hub;
- every technical node holds its `file_path`; grouping the resolved code links (`calls`, `references`, `imports`,
  `extends`, `implements`, `instantiates`) by the first two path segments gives 37,427 links crossing from one
  component to another, 197 links between 25 components, 40 pairs calling each other both ways, in 0.31 s;
- the most used are `base`, `minilang`, `entity`, `service`; six components (themes) hold no linked code.

**What is built:**

1. `landscape`: a part may carry its components (name and paths), an optional attribute, minor version.
2. `kanopai app add --from`: writes each application's `components` from the survey file onto its part; a re-run
   updates them.
3. One more shipped view: the components of an application and the code links between them, counted at read time
   from `file_path` (no re-read of the code, no new reader).
4. Explorer: when the platform has one application and that application declares components, the first level is its
   components, with the links between them, the strongest by default; kind, floors and loops work on them; depth 2
   and 3 open the types and methods of the chosen component. Several applications: unchanged.
5. `kanopai-survey`: a monolith stays one application (the count does not change); its components are what the tower
   draws, so they are named with the client's words, each with its paths.

**Done means:** `pnpm lint` and `pnpm test` green; on the OFBiz rehearsal hub, after `app add` of the lot 2 survey
file, the Explorer opens on about 25 linked components, floors and loops say something true, and choosing a component
opens its types; on Train Ticket nothing changes.

**Known limits, accepted:** a platform of several applications where one is a monolith keeps the types view for it;
197 links for 25 discs is dense, so weak links are hidden by default.

### 8.6 How the survey finds the components (decided 2026-12-21, three questions)

The survey already asks the consultant up to seven questions before its first pass, one of them on the documentation
that exists. What is added is the step that follows once a monolith is found.

1. **With an architecture document:** the skill tells the consultant where to put it, a folder of the mission next to
   the survey. The document stays there, one copy, outside the hub; the hub keeps only the reference (title, page) on
   the components that come from it. The existing rule holds: a document names things, the code settles; a component
   the document names with no code behind it is cited, never counted.
2. **Without a document:** the agent proposes a list from what the first pass already read (build modules, start
   files, folders), and the consultant renames and regroups: minutes, no further reading. Components by business
   domain need a deep read: the agent announces its cost first and waits for the consultant's go.
3. **Form:** the deep read is a reference file of `kanopai-survey`, opened only when the consultant asks for it, not a
   ninth skill. It follows the "conditional details" pattern of Anthropic's skill authoring guidance: a bundled file
   costs nothing until it is read, while one more skill adds its description to every session.

**Done means, added to 8.5:** the monolith step is replayed on OFBiz by an agent, once without a document (the quick
proposal) and once with a short architecture note written for the rehearsal; in both cases `applications.json` holds
components with paths, and the map draws them.

### 8.7 The mission folder (decided 2026-12-21, four questions; built right after 8.5, in the same version)

**The product owner's constraint:** the zip holds a folder laid out the same way in every mission. The consultant
drops the code, the documents and the rest there, then starts the survey skill, which reads what it finds and writes
an inventory. One layout makes storage and later analyses the same from one mission to the next.

**Layout (root `mission/`, because the zip already has a `docs/` folder for the product's own guides):**

```
mission/
  MISSION.md      the fiche: expected deliverable, scope, what must not be opened, limits of the machine
  code/           one folder per repository; or repositories.txt (git links or local paths, one per line)
  docs/           architecture/  functional/  operations/
  database/       table and procedure scripts, schema exports
  workshops/      notes and minutes
  misc/           everything else
  survey/         what the skill writes: inventory, report, survey file
  deliverables/   what the mission produces
```

**Decisions:**

1. **Documents: an inventory only.** The skill lists every file (kind, size, date, what it is) in an inventory that
   always has the same format; the agent opens a document itself when it needs it. Nothing is converted, nothing to
   install on the client's machine.
2. **Git links: the agent clones, on the consultant's go**, with the access already configured on the machine. If git
   asks for a password, the agent stops and hands over. It is the survey skill's only network exception, limited to
   the links of the file.
3. **Code elsewhere is accepted by a local path** in `repositories.txt` (several gigabytes, a read-only share). What
   the skill writes always goes to the mission folder.
4. **The fiche answers the opening questions:** the skill reads `MISSION.md` first and asks only what is missing.

**Consequences to handle in the build:** the architecture document of 8.6 goes to `mission/docs/architecture/`
instead of `client-documents/`; the survey's default output folder becomes `mission/survey/`; an update of the hub
must carry `mission/` along by a move, not a copy; the hub keeps copying the code into its work area before indexing
(unchanged). A survey run outside a hub folder keeps working with its current defaults.

**Done means:** a fresh zip creates the empty layout at first start with a short README in it; on a rehearsal with
OFBiz dropped in `mission/code/` and one note in `mission/docs/architecture/`, the skill reads the fiche, asks only
what is missing, writes the inventory and the survey in `mission/survey/`; an update of that hub keeps the folder.

**What was built (2026-12-21, DECISIONS 32.29):** `kanopai start` creates what is missing of `mission/` (eight
folders, `README.md` and `MISSION.md` from `config/mission/` of the zip) and never overwrites or empties it; the zip
holds no `mission/` (the layout check refuses one), so an update moves the old folder in before the first start of the
new one, then runs `kanopai skills install mission`. No new launcher command. `mission/` is the agent's default
project. The survey recognises a mission folder by `MISSION.md` and `code/` (here or in `./mission/`) and then opens
`references/mission-folder.md`: the fiche first, three kinds of code source, the clone rule, the inventory
`survey/mission-inventory.tsv` (`path`, `kind`, `bytes`, `modified`, `what`), outputs in `survey/`, the architecture
document in `mission/docs/architecture/`. README-FIRST, `kanopai-install`, `skills/README.md`, the agent's
instructions and `kanopai-write` say where things are. Not yet done: the rehearsal on OFBiz and the update on a zip.

### 8.8 Checked on 2026-12-21 (sections 8.5 to 8.7)

- `pnpm lint` green, `pnpm test:unit` 2,912 passed, `pnpm test:integration` 123 passed, on the branch tip.
- **Components (8.5).** Two rehearsal hubs (Apache OFBiz, Train Ticket) updated to the zip of the branch. After
  `app add --from` of a survey file with 26 components, then of one with 10, the Explorer opens OFBiz on its
  components (the second run replaces the first); kind, floors and loops work on them; a chosen component opens on its
  types then its methods; its sheet gives paths, document reference, what it depends on and what uses it. Reached by
  clicks from the landing page. Seen on screen and fixed: half of the discs had no name, the toolbar ran under the
  sheet, an opened component slid to the top edge. Train Ticket unchanged (46 applications, floors, an application
  opened at depth 3 with every disc inside the frame).
- **The monolith step of the survey (8.6).** Played twice on OFBiz by an agent, 1.5 minutes each, no source file
  opened: without a document, 26 proposed components from the build modules; with a short architecture note written
  for the rehearsal, 10 components in the note's words, each with its page, and the domain the note names without
  code set apart. The unclear points the agents reported are fixed in the skill.
- **The mission folder (8.7).** A fresh zip creates `mission/` at its first start. With OFBiz listed by a local path,
  a small repository by a git link, a note, a few documents and a folder the fiche forbids, an agent played the whole
  skill in 4 minutes: three opening questions asked out of seven (the fiche answered four), the link cloned after the
  go, the inventory written (9 lines, the forbidden file listed and not opened), two applications found, and
  `app add --from mission/survey/applications.json --check` accepts the file. The update by a move, typed as the guide
  says, keeps the 70 files of the folder identical and points the hooks at the new folder.
- **Not checked:** the map with the browser's live animation by a person (drag, wheel); Windows and Linux commands of
  the inventory and of the update; a clone that meets a credential prompt; a platform that mixes several applications
  with a monolith that declares components (it keeps the types view).

### 8.9 After v0.28: four decisions and what the first mission views showed (2026-12-21)

Decided by the product owner, one question each:

- **The agent works in the mission folder.** Confirmed as built: its own files sit at the root of `mission/`, the
  inventory leaves them out, one folder to move at an update.
- **The update stays six typed commands.** Confirmed as built: no `kanopai update` command and no reminder at start;
  the guide alone says that the last command, `skills install mission`, must not be forgotten.
- **The fiche and the folder's README stay in English; the consultant answers in their own language.** The fiche now
  says so in its first sentence. One template, no language setting.
- **An agent can try a draft view before the review.** Today a view runs only once approved (`always_review` of the
  view ontology), so each try costs a review: three per view on the rehearsal. Decided: the agent runs its draft read
  only and sees the rows, nothing is stored and nothing shows on the Vues screen; only the final version goes to
  review. It needs a time limit on a draft's run. Not built yet: it goes in the views lot below.

What the first two mission views showed (written on the OFBiz rehearsal hub by an agent that followed `kanopai-view`,
`view:domain_ties` and `view:domain_around`, both diagrams, about 0.45 s each):

- **The product owner rejected the two drawings as they look on screen.** His remarks are awaited; nothing of the
  views' rendering is changed before them.
- The Vues screen offers no field for an optional parameter: it can only be given in the address.
- The skill does not give a diagram's limits (60 nodes, 960 px wide, labels cut at 28 characters, a table past them),
  nor say that an approval is cancelled when another submission to the same graph is applied first.
- To check: two different submissions showed the same `diff_hash`.

