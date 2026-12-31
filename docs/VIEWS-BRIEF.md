# Views and catalogue, round 2: brief

Status: framed by questions on 2026-12-21, after the product owner's review of v0.28. Mockups accepted (section 5);
the technical design of lot 1 is section 8. Nothing is built yet.

## 1. Why

The product owner looked at v0.28 on the OFBiz rehearsal hub and rejected three things:

- the two mission views an agent had written there (generic diagrams with crossing arrows): not something one shows;
- the Vues screen with its 27 delivered views: the opposite of the simple thing asked for;
- the Catalogue screen: far below the ontology screen of a colleague's own tower, which shows an ontology's versions.

His yardstick: **a view exists to bring value and to be shown to the client.** Examples he gave: for a journey, a
sequence diagram, either very functional or very technical; a view of the applications or components, beautiful and
interactive, with who calls whom. And: **think simple. We build an extensible hub, not a factory**; what a consultant
needs beyond that, they ask their agent.

## 2. Decisions (2026-12-21, one question each)

1. **The Vues screen shows a few showcase views.** The other delivered views stay in the hub as the agent's tools and
   leave the screen. Nothing is deleted.
2. **Four showcase views**, all kept: the sequence of a journey; the map of who calls whom; the diagram of a process;
   what a change touches.
3. **Sequence: the technical one first.** From an entry point (screen, service, batch), which components or
   applications call each other, in the order written in the code. The functional one (actors, steps in business
   words) follows on the same form.
4. **The map of who calls whom is a view of its own in Vues**, composed like an architecture diagram (fixed layers, no
   physics) and interactive. The Explorer stays what it is.
5. **A view written by an agent uses one of a few finished forms**: the agent supplies the data, the hub draws. They
   are the simple, cheap examples the skill gives. The generic arrows diagram is retired.
6. **A complex visualisation is an extension of the hub**: a page the consultant's agent adds to the tower. It goes in
   an extensions folder of the hub; the tower adds it to its menu and shows it with no rebuild; the skill gives a
   starting page with the tower's look and the few calls that read the hub; the page survives an update.
7. **No export feature.** A consultant who wants one asks their agent.
8. **An agent can try a draft view before the review** (decided the same day, AGENTIC-BRIEF 8.9): read only, with a
   time limit, nothing stored or shown. It is built in this lot.
9. **The Catalogue is redone on the model of the colleague's ontology screen** (its ideas, none of its code): the
   versions of an ontology, the schema of the chosen version, the graphs of the hub that use it. What a version brings
   is what differs from the one before, marked on the schema: this reading is ours and is confirmed on the mockup.
10. **Mockups first**, in Claude Design, on the real data of the two rehearsal hubs and in the tower's style.

## 3. Facts measured

- 27 views are delivered; the tower's own screens call five of them (`parts_map`, `part_components`, `part_types`,
  `type_methods`, `parts_status`). The 22 others only appear in the gallery.
- The catalog holds 15 ontologies and 36 versions. A version file carries a free description, no list of changes.
- Our Catalogue screen draws one version's schema and lists its graphs; it shows no other version.
- The colleague's screen groups the catalog by ontology with its versions (newest first, the latest published by
  default, status and counts), draws a version's node types, link types and completeness rules, and lists the graphs
  that use it.
- OFBiz rehearsal hub: technical 77,896 elements, database 6,587, web_ui 1,759, functional 30, process 17, chain 1.
  Train Ticket: technical 16,539, web_ui 308, landscape 47, chain 1, no functional or process graph. Neither holds an
  initiative.
- The two mission views cost the agent three reviews each (a view runs only once approved).

## 4. What the extraction for the mockups established (2026-12-21)

- **The hub holds the order of calls.** Every `calls` link of a technical graph and every `calls_remote` link of
  web_ui carries `first_line` (the line of the call in the calling method) and `sites` (every call site). A sequence
  is ordered from these, with no reading of the source. It shows the order written in the code, not which branch
  runs, nor answers or payloads. Train Ticket, the booking entry point: 25 messages across 19 applications, two of
  them hypotheses.
- **The process graph of OFBiz is thin but drawable**: 17 elements, one step of the order process, two tasks with no
  code linked.
- **No initiative is held by either hub.** The change view starts from one element instead (the table OrderHeader on
  OFBiz: 29 requests, 7 batch jobs, 48 methods that access it, 123 methods that call that code in three components).
- **Train Ticket has no loop** between applications; its floors hold 16, 8, 6, 5, 3, 3 and 1 applications, and four
  read only in part have none. On OFBiz nine of the ten components sit in one loop, so floors say little there.
- The two hubs follow different versions of two ontologies (data_access 1.3.0 and 1.4.0, landscape 1.1.0 and 1.0.0):
  the catalogue has something true to show about versions.

Still not known: what a page of the extensions folder may call, and with whose key.

## 5. Decisions after the mockups (2026-12-21, one question each)

Six artboards were drawn in Claude Design on the real data of the two rehearsal hubs (a private canvas; workshop in
the git-ignored `local/tour-maquettes/vues2/`). The product owner looked at them and took these:

11. **A showcase view the hub cannot fill keeps its card, greyed, with the reason in one sentence** ("no process read
    in this hub"). It is not hidden: the consultant sees that it exists and what is missing.
12. **The sequence keeps its class level, redrawn**: classes grouped under their application or component, names
    upright. On a monolith everything happens inside one application, so without it the sequence shows almost
    nothing. The redrawn artboard goes to the canvas before that level is coded.
13. **"What a change touches" starts from a table first.** Any other starting point is a mission view the agent
    writes in the same layered form.
14. **What a version brings is computed only**, from the difference with the version before: no note to write or to
    review at each release. The free description of a version shows when there is one.
15. **Ontology schemas are placed automatically** (boxes on a grid, right-angled links). The fifteen delivered ones
    are looked at, and those that come out badly get positions fixed by hand (two are large: 18 and 25 types). A
    mission ontology gets the automatic placement and asks nothing of anyone.
16. **A page added to the hub can do whatever the person looking at it can**: it calls the hub with that person's
    key. Reading only through approved views, the page never seeing the key, was put first and not taken.
    Consequence: a page opened by the steward can approve or write. (Ours: the skill states this and tells the agent
    to write pages that read unless the consultant asks otherwise.)
17. **Two lots, the screen first.** Lot 1 is what is shown to a client: the reduced Vues screen, the four showcase
    views, the Catalogue with versions. Lot 2 is the agent's side: the draft trial, the added pages, the skill
    rewritten. The product owner may stop after lot 1.

Choices made on the mockups by the orchestrator, told to the product owner and not objected to:

- The sheet of a chosen element takes the place of the left column on the four views. At the drawing's right edge it
  hid what must stay lit (the lowest floor of the map, the starting table).
- The « Métier » reading of the sequence stays on screen, greyed, with its reason, until a hub holds a business
  journey: the same rule as decision 11.
- The links of the mockups to the Explorer and the Hub open the canvas of the earlier round; those two screens do not
  change.

## 6. Build in two lots

Sized at six to eight agent hours in all (Opus on design and integration, Sonnet on the mechanical).

**Lot 1, the screen.** A technical design first, written here by one agent and read by the orchestrator: for each
view and for the catalogue, what is read from the hub (delivered views that exist, delivered views to add) and what
is computed on screen; the placement rules of the map and of the schemas; what a monolith changes (components in
place of applications). Then the build on separate files, the integration, the zip, and both rehearsal hubs updated.
No kernel mechanism is expected; if the design finds one, it goes to the product owner before anything is built.

**Lot 2, the agent's side.** The draft trial and the extensions folder are new things the server does: their design
is put to the product owner before the build.

## 7. What done means

- Mockups of the four showcase views, of the Vues screen reduced to them, and of the Catalogue with versions, accepted
  by the product owner: done on 2026-12-21, as the base of the build, with the class level of the sequence to redraw.
- Then, per form: built, drawn on both rehearsal hubs, reached by the clicks a person makes from the landing page, and
  judged against the yardstick of section 1 before it is called done.
- `kanopai-view` rewritten around the finished forms, the draft trial and the extensions folder, and played by an
  agent on a rehearsal hub.

## 8. Technical design of lot 1

Written on 2026-12-21 after reading the six mockups (`local/tour-maquettes/vues2`, called W below), the tower's code
and both rehearsal hubs (Train Ticket, port 3210; OFBiz, port 3220; read only). Every query below was run on both
hubs with the reader account; times are the first (cold) run, then the second. The queries pass the partition rule of
`run_view` (their plans were checked with the same leaf test as `server/src/read/run-view.ts`). No server code, no
change of the `view` ontology, no new dependency: lot 1 is the frontend and `compose/config/seed-views.ndjson`.

### 8.1 What is reused

- Reads: `useRunView`, `usePartsMap`, `usePartComponents`, `useViews`, `useCatalog`, `useHubStatus` and `call(...)`
  (`api/`); the platform and its parts read in part from `context.tsx`.
- The map model of the Explorer (`explorer/model.ts`: `buildModel`, `floorsOf`, `loopsOf`, `strongestEdges`,
  `neighbours`), used as is, so that the map and the Explorer agree.
- UI pieces: `TowerPage`, `Columns`/`Column`, `PageTitle`, `Eyebrow`, `Segmented`, `IconButton`, `SheetHead`,
  `LegendItem`, `LoopBadge`, `Await`/`Empty`, the colours of `ui/text.tsx`.
- The mockups' logic (`W/parts/<Name>.logic.js`) already solves the drawing: box sizes, row pitch, barycentre sweeps,
  orthogonal routing. Builders port it into pure TypeScript functions; they do not invent another layout.

### 8.2 Delivered views

Used as they are: `view:parts_map` (map of a platform of several applications), `view:part_components` (map of a
monolith; it also gives each declared component's paths, which every screen uses to put a file in a component),
`view:task_code_paths` (the sheet of a task), `view:process_bpmn` (the list of processes, for the process picker).

Added to `seed-views.ndjson` (Cypher in 8.10; `presentation: table`, since the view ontology's enum has no value for
these forms, see 8.8):

| View | Parameters | Used by | Rows TT / OFBiz | ms TT / OFBiz (cold, warm) |
|---|---|---|---|---|
| `view:remote_sequence` | application, entry | Séquence, applications | 25 / 0 | 243-327, 24 / 195, 23 |
| `view:code_sequence` | application, entry | Séquence, monolith | 117 / 313 (859 max) | 104, 22 / 102-145, 30 |
| `view:sequence_entries` | application | Séquence: picker, default | 262 / 168 | 118, 45 / 234, 163 |
| `view:process_flow` | graph, process? | Processus | 0 / 16 | 72, 18 / 31, 18 |
| `view:tables_reached` | application | Changement: picker, default | 0 / 138 | 65, 18 / 68, 23 |
| `view:table_reach` | application, table | Changement | 0 / 236 (452 on Product) | 170, 18 / 192, 29 |
| `view:table_use` | application, table | Changement « Par domaine » | 0 / 74 on Product | 250 / 300 ms |

Types: `application:anchor`, `entry:string`, `graph:graph`, `process:string?`, `table:string`. Train Ticket has no
process and no database graph, so the last three answer no row there: their cards are greyed before any run (8.4).
The worst case measured is under 0.4 s; `run_view` adds about 40 ms over MCP. Measured again on 2026-12-22 after the
views took the standard platform block and a final `LIMIT` (8.10): the same row counts on both hubs; warm runs 40 to
100 ms, `sequence_entries` on OFBiz 357 to 465 ms, first runs of a new text up to 3 s (planning).

**How a new delivered view reaches a hub already installed.** The zip's launcher (`seedViews` in
`scripts/package/template/bin/kanopai.ts`) runs at every `kanopai start`: it submits, approved, every view of the
file the hub does not hold yet, and revises those whose text it wrote itself. So a hub updated to the new zip and
started again receives the six views; nothing is needed on site. The podman dev stack does not run the launcher: there
the file must be submitted by hand, as before. A hub still on the old zip does not have them: the Vues screen then
greys the card with « vue absente de ce hub : mettre le hub à jour » (8.4), instead of failing.

### 8.3 Rows, not view names

Each drawing reads rows of a documented shape through one pure reader that returns `null` when a required column is
missing. In lot 2, an agent's view that returns the same columns can feed the same drawing.

```ts
// Séquence (views/sequence/sequence.ts). Both remote_sequence and code_sequence return these columns.
interface SequenceRow {
  order_key: number[];        // first_line of every hop from the entry method; [] for the hop into the entry
  depth: number;              // remote_sequence: levels of applications; code_sequence: calls from the entry method
  caller: ViewElementRef;     // method, or entry point (the gateway route, the request)
  callee: ViewElementRef;     // method or entry point
  link: string;               // routes_to | calls_remote | code_implements | calls
  caller_part: string | null; callee_part: string | null;   // application slug (null on a monolith)
  caller_file: string | null; callee_file: string | null;   // file path, or the file declaring an entry point
  callee_handler: string | null;                            // the entry point's handler ("pkg.Class::method")
  line: number | null; sites: string[] | null; services: string[] | null;
  level: "hypothesis" | "asserted" | "confirmed";
  entry_kind: string | null;   // code_sequence only: the kind of the entry point, for the words on screen
}
// Qui appelle qui: the existing PartsMap / ComponentsMap of api/mcp.ts (parts_map columns), unchanged.
// Processus (views/process/flow.ts).
interface ProcessRow {
  process: string; element: string; kind: "lane" | "event" | "task" | "gateway";
  sub: string | null;          // task_kind, event kind (start/end), gateway kind, lane_kind
  lane: string | null; lane_order: number | null;
  methods: number; others: number;                 // methods, and screens or services, that realise it
  realized_by: string | null;                      // gateways and tasks: "graph::key" of the deciding method
  flows: { target: string; condition: string | null; level: string }[];
  level: string;
}
// Changement (views/change/layers.ts).
interface ReachRow {
  layer: "screen" | "entry" | "access" | "caller" | "table";
  element: ViewElementRef;     // template, entry point or start point, method, table
  file: string | null; part: string | null;
  below: string | null;        // screen: an entry point it requests; entry: the method implementing it;
                               // caller: the access method it reaches; table: references | referenced_by
  hops: number | null; operations: string[] | null; writes: boolean; level: string | null;
}
```

**The binding in lot 1** is a table of the frontend, `DRAWN_BY` in `views/showcase.ts`: view key → drawing
(`remote_sequence`, `code_sequence` → sequence; `parts_map`, `part_components` → map; `process_flow` → process;
`table_reach` → change). Each showcase page knows its views; nothing in the hub names a drawing.

### 8.4 The screens

**Common page of a view** (`views/shell/ViewShell.tsx`, package a). Left column 248 px (eyebrow « Tour de contrôle ·
Vues », the name on one or two lines, the subject in italic blue, one sentence, the choices, the legend); the drawing
on a white card (1 px `#dde3ee`, radius 12) with a « plein écran » button at its top right (four-corner glyph);
breadcrumb Vues › name; one honest line under the drawing. A chosen element opens the sheet **in place of the left
column** (choice of section 5); in full screen the left column goes, and an open sheet sits at the drawing's left edge
while the drawing shifts right. Escape, the cross or a second click closes. Colours (`views/shell/look.ts`): chosen
`#e9041e`, what it calls teal `#0f8a8a`, what calls it blue `#0058ab`, hairline `#d5dcea`, the rest at opacity 0.25;
a hypothesis is dashed `#be4d00`. Text Ubuntu 300/400/500, mono for code names, never shortened (wrapped at `-`, `.`,
`/`).

**Vues** (`/vues`). Four large cards 2 × 2 (`SHOWCASES`): a miniature, name, question, a chip with the subject it opens
on. Under them « Écrites pour cette mission » (the mission views, as today's `ViewCard` rows, opening `ViewPage`) and
one small line « n autres vues servent à l'agent ; elles ne s'affichent pas ici » (n = shipped views not used by a
showcase). The miniature is a schematic SVG per form with no name and no number in it (lifelines and arrows; columns of
boxes; lanes; layers): the mockup's miniatures were cuts of one hub's data, and drawing them live would run the four
views on every visit to Vues; a schematic stays true on every hub. The column « Pages ajoutées à ce hub » belongs to lot
2 and is not drawn. **Greyed card** (decision 11): `showcaseReason(id, status, held)` is pure and costs nothing beyond
`/app/api/hub` and `/app/api/views`, already loaded:

| Card | Greyed when | Reason shown |
|---|---|---|
| Séquence | no `web_ui` or no `technical` graph | « aucun point d'entrée lu dans ce hub » |
| Qui appelle qui | no `landscape` graph | « aucune carte des applications dans ce hub » |
| Processus | no `process` graph | « aucun processus lu dans ce hub » |
| Changement | no `database` graph | « aucune base de données lue dans ce hub » |
| any | one of its views missing from `/app/api/views` | « vue absente de ce hub : mettre le hub à jour » |

A greyed card does not link. Train Ticket: Processus and Changement greyed; OFBiz: none.

**Shape of the platform** (`usePlatformShape()` in `views/components.ts`, package a): the Explorer's rule
(`ExplorerPage.tsx` around line 118): one own part (not `external_system`) whose `part_components` gives components →
`{ kind: "monolith", part, components }`; otherwise `{ kind: "parts" }`. `componentOf(file, components)` puts a file
in the component whose path is its longest prefix (the rule of `view:part_components`); a method's file is also the
part of its natural key between `method:` and `#`.

**Séquence** (`/vues/parcours?point=<entry key>&niveau=classes&lecture=metier`). Subject: an entry point.
- Data: `remote_sequence` on a platform of applications, `code_sequence` on a monolith; `sequence_entries` for the
  picker (entry, part, remote calls reached, methods reached, `areas` = the two first segments of the files reached).
- Default subject: first row of `sequence_entries` (most remote calls, then most methods): Train Ticket
  `POST /api/v1/preserveservice/preserve`, as in the mockup. On a monolith the screen re-ranks by the number of
  components reached in `areas` (the shared one excepted), then methods: OFBiz opens on `appendItemToOrder`, not
  on the mockup's `processorder` (chosen by hand); `processorder` stays one click away in the picker.
- Changing it: `SubjectPicker` in the left column, a filtered list of the entry points (label, application or
  component, « n appels »).
- Computed (`views/sequence/sequence.ts`, pure):
  - `readSequenceRows(result): SequenceRow[] | null`.
  - `orderKey(row): number[]`: `order_key`, except that a hop whose `sites` are `path:line` (declared outside the
    method: a service ECA in `secas.xml`) sorts after every sibling written in the method, in the order of its line.
  - `sequenceOf(rows, level, components, shared): Sequence` → `{ participants, messages, activations, hidden }`.
    A participant is the application (`caller_part`/`callee_part`), the component (`componentOf` of the files) or
    the class (from the method key `#pkg::Class::method`, or from `callee_handler` for an entry point), grouped under
    its application or component. A message is a row whose two participants differ; its parent is the nearest
    message whose key is a prefix of its own; lifelines in order of first appearance; an activation runs from a
    message to its last descendant. Consecutive calls from one method to one other participant make one message
    « × n ».
  - `chainOf(sequence, n)`: the ancestors (blue) and descendants (teal) of the chosen message.
- **Monolith levels**: « Niveau : Composants | Classes » (« Applications | Classes » on a platform). Classes on a
  monolith keep a row when it crosses a component, goes through the service engine (`services` not null) or leads to
  such a row (the rule of `W/data/sequence-ofbiz.json`); at most 60 messages, then « + n appels non dessinés ».
  `sharedOf(pairs)` (package b, `views/map/layout.ts`) names a component every other one calls (at least three
  callers) and whose own calls are under 5 % of what it receives: on OFBiz the Technical platform (84 out, 22,709 in).
  Calls into it are not drawn; the line under the drawing counts them by caller.
- The class level is the one decision 12 asks to redraw: the orchestrator puts the redrawn artboard on the canvas
  before package b starts; if it is not there, b builds it to the rule of decision 12 (classes grouped under their
  application or component, names upright) and says so in its report.
- « Lecture : Technique | Métier »: Métier greyed with « aucun parcours métier lu dans ce hub » (section 5).
- Sheet of a message: calling class and method, call (verb and path, or the service name), file and line, level,
  « appelé depuis » / « appelle ensuite » chips, « voir dans l'Explorateur ».
- Line under the drawing: « Ordre des appels lu dans le hub (ligne de chaque appel) ; ni retours, ni branches
  réellement prises. »

**Qui appelle qui** (`/vues/appels?liens=tous`). Subject: the platform (no picker).
- Platform of applications: `parts_map` and the parts read in part (`partsReadInPart`) → `buildModel`, `floorsOf`.
  Columns left to right from the highest floor to floor 0; boxes 112 × 44, pitch 68; a floor of more than 8 boxes
  takes two sub-columns; order inside a column by six barycentre sweeps; the parts read in part on a dashed band at
  the bottom (« sans étage · lues en partie »). Links: « Forts | Tous », Forts = `strongestEdges(edges, 2)`;
  orthogonal route right edge → gutter lane → channel beside the source row → left edge (`Appels.logic.js`). A loop
  (one floor holds it) carries `LoopBadge`. Sheet: name, kind, « appelle n », « appelée par n », the five strongest
  each way (`neighbours`) with the kind of link in the screen's words (`familyOf`, moved from `floors.ts`).
- **Monolith** (OFBiz: nine of ten components in one loop, floors say nothing): `part_components` rows; the shared
  component (`sharedOf`) becomes a full-width base band under the drawing, one vertical stub per caller whose width
  follows its count (`edgeWidth`); the other components are laid by floors when the largest loop holds at most half
  of them, else on a « rang »: two rows, ordered by links then barycentre, the links between them routed in the
  channel between the rows. Left column, one sentence: « Les 8 composants s'appellent en boucle : ils sont posés sur
  un rang, sans étage. » Each box keeps its declared document in the sheet.
- Computed (`views/map/layout.ts`): `mapLayout(model, mode): MapLayout` (boxes, columns or rank, band),
  `routeEdges(layout, edges): Route[]`, `sharedOf`, `familyOf`.

**Schéma d'un processus** (`/vues/processus?processus=<key>`). Subject: a process of the `process` graph of the
platform (`process/<slug>`); default the first by key; picker only when `process_bpmn` gives more than one.
- Data: `process_flow` (graph, process); the sheet runs `task_code_paths` (graph, task) for the chosen task.
- Computed (`views/process/flow.ts`): `readProcessRows`; `layoutProcess(rows): { lanes, nodes, flows }`: one band per
  lane in `lane_order`; columns by longest path from the start event over `sequence_flow` (back edges cut by depth
  first search); two nodes of one lane and column stacked; flows right-angled with a small head, the condition written
  on the flow leaving a gateway. Circle for an event, rounded box for a task, diamond for a gateway.
- Each task's foot: « réalisée par n éléments de code » (blue, n = `methods`) or « aucun code relié » (grey dashed).
  Flows, lanes and events of OFBiz are all hypotheses: said once in the legend, not dashed (mockup note).
- Sheet: the methods (class and method, component by `componentOf` of the key's file, level), then screens and
  requests, then the counts of tables and rules. A gateway's sheet names the method that decides it (`realized_by`,
  « graph::key » of the method).
- When there is a single process of fewer than 20 elements, the left column says in one fixed sentence what is
  missing: « Le hub ne tient que cette partie du processus ; ce qui précède et ce qui suit n'est pas lu. »

**Ce qu'un changement touche** (`/vues/changement?table=<name>`). Subject: a table (decision 13).
- Two drawings of the same table, chosen at the top of the left column and kept in the address: « Par domaine » (the
  default) and « Schéma technique » (`vue=schema`, described after it). `acces=ecrit|lit` keeps the filter.
- **« Par domaine »** (`views/change/use.ts`, pure; `DomainView.tsx`), for a reader who is not a developer. Data:
  `table_use`, `tables_reached` for the picker, `part_components` on a monolith (the application on a platform). A
  sentence, then one row per component: screens at the left, batch jobs at the right, both on one scale, dark for those
  that write; sorted by writers, then by all they count; « Sans domaine » last. A row opens in place on its screens and
  jobs (writers first, eight, then « + n autres »), one of them opens the navy sheet, whose closed last part holds the
  methods and files. An application without jobs or without screens has one side only, and its entry points are named
  after their kind (requests, actions).
- **Confirmed or not** (`confirmed` of `table_use`): what reaches the table only through a program shared by many jobs is
  in no count of either drawing. It is named in a closed group with its own count (« Par domaine ») or behind a button
  of the left column (« Schéma technique », `confirmedRows` in `layers.ts`). What goes through a program common to a few
  jobs (`launchers`) stays counted; the row, the sheet and every total say « à confirmer ». A screen is so only when
  nothing it does the way it is counted (it writes, or it reads) is certain.
- **« Peut », never « fait »**: the hub follows the calls, not the conditions around them. Every sentence that counts
  screens, entry points or jobs says « peuvent écrire », « peuvent la lire », « peut atteindre »; one line of the left
  column says why (`CALLS_ONLY` in `tower/words.ts`, also in the thread and the sheets of the Explorer). Links between
  two pieces of code keep their plain verb: the call or the statement is written there.
- **An absence is what the hub sees.** « Le hub ne voit aucun écran ni aucun traitement écrire dans … », never « aucun
  n'écrit »: a write made through a database package is not followed from the code. Beside such an absence, when a
  procedure, a function, a package or a trigger names the table (`references` links the hub holds, read once with
  `view:map_thread`), the screen adds « Du code de la base la cite : à vérifier. »
- The rendered page is checked in a headless Chrome at three sizes by `pnpm test:browser`, on invented rows; it is not
  part of `pnpm test` and is skipped where there is no Chrome (`CHROME_PATH` names one).
- **« Schéma technique »**:
- Data: `table_reach` and `table_use` (application, table); `tables_reached` for the picker; `part_components` on a
  monolith.
- Default: first row of `tables_reached` (most code accessing it, then most entry points): OFBiz `OrderHeader`,
  as in the mockup.
- Computed (`views/change/layers.ts`): `readReachRows`; `changeLayers(rows, components | null): ChangeLayers`:
  « Écrans et requêtes » (screen and entry rows whose element is an entry point; « Requêtes : peuvent écrire |
  peuvent lire » on `writes`), « Code » (access and caller rows grouped by component, or by `part` on a platform of
  applications: count of methods, the strongest classes, « + n autres »), « Traitements » (entry rows whose element
  is a `start_point`), « Données » (the table in red, then the 12 first linked tables and « + n autres »); the band of
  four figures (requests and writers, methods accessing, batch jobs and writers, tables referencing).
  `litBy(layers, chosen)`: an entry is lit when the method implementing it (`below`) is in the chosen group or calls
  into it through the `below` chain of the callers; a caller group reaches the table through its access methods.
- Counts differ from the data pack and say so in the provenance: the pack's 123 callers came from `code_reach_up` run
  on each of the 48 methods (with class members and overrides); `table_reach` follows `calls` only, six at most:
  91 callers. Entity-engine access is not in the hub: « ces nombres sont un minimum » stays in the left column.

**Catalogue** (`/catalogue?ontologie=web_ui&version=1.2.0`). No view: `/app/api/catalog` (ontologies, `versions`),
`get_ontology({ name, version, format: "json" })` per version of the chosen ontology (about 40 ms each; at most six
for the largest), and `/app/api/hub` (`graphs[].ontology_version`).
- Left: the 15 ontologies, each with its current version and « n versions ». Centre top: the versions oldest to
  newest as pills with their status (from each `get_ontology`); default the current version. « Ce que 1.x.0
  apporte » and the computed difference; then the sentences of this version's description that the previous one
  does not have (decision 14), at most two. Centre: the schema with the marks; « Comparer à la précédente » turns them
  off. Navy column: « Ses graphes dans ce hub » with the version each follows and « n versions de retard », then the
  chosen type's attributes, new ones marked.
- Computed (`catalog/versions.ts`): `sortVersions`, `versionDiff(before, after): VersionDiff` (types, links, link
  ends, node and link attributes, enum values: added, removed), `diffSentence(diff)` (« + 1 type, + 2 liens,
  + 4 attributs »), `newSentences(before, after)`, `lagOf(graphVersion, versions)`.
- Placement (decision 15, `catalog/placement.ts`): `placeSchema(document, fixed?): SchemaLayout`. Own types on a grid:
  column = longest path over link types (cycles cut), row = barycentre sweeps; a link drawn once, between the first
  pair of declared ends that are both own types (other ends in the panel); the types of another ontology as one dashed
  box per ontology; `unresolved_*` as a dashed « cible de repli », `unresolved_anchor` never; routes right-angled in
  the gutters. Positions fixed by hand live in `catalog/positions.ts`: `Record<ontology, Record<type, [col, row]>>`,
  by ontology name for all its versions; a type missing there (added later, or a mission ontology) is placed by the
  automatic rule after the fixed ones. Package c looks at the 15 delivered ontologies and fixes those that come out
  badly (the two large ones, 18 and 25 types, at least looked at).

### 8.5 Routes and files

Routes, all under the existing `TowerFrame`: `/vues` (Vues), `/vues/parcours`, `/vues/appels`, `/vues/processus`,
`/vues/changement`, `/vues/:slug` (unchanged: any view by key), `/catalogue`. React Router ranks the four static
paths above `:slug`; the French words cannot collide with a view key in practice (keys are English).

Created: `views/shell/{ViewShell.tsx, SubjectPicker.tsx, look.ts}`, `views/{showcase.ts, components.ts}`,
`views/sequence/{SequencePage.tsx, SequenceDrawing.tsx, sequence.ts}`, `views/map/{MapPage.tsx, MapDrawing.tsx,
layout.ts}`, `views/process/{ProcessPage.tsx, flow.ts}`, `views/change/{ChangePage.tsx, layers.ts}`,
`catalog/{versions.ts, placement.ts, positions.ts, useVersions.ts}`.
Changed: `views/ViewsPage.tsx` (rewritten), `views/views.ts` (six French titles), `views/ViewPage.tsx` (its floors
branch draws `MapDrawing`), `paths.ts`, `App.tsx`, `catalog/{CatalogPage.tsx, SchemaBox.tsx, CatalogPanel.tsx,
schema.ts}`, `compose/config/seed-views.ndjson`, `server/test/ontology/seed-views.test.ts` (27 → 33 items).
Deleted: `views/FloorsView.tsx`, `views/floors.ts` (replaced by the map; `familyOf` and `panelRows` move to
`map/layout.ts`), the exports of `ui/panels.tsx` left unused after that (`FloorCard`, `Band`, `compactWidth`), and in
`catalog/schema.ts` the pill layout if the new placement replaces it.

**A mission view written with today's presentations still opens** at `/vues/<slug>` through `ViewPage`: `forms.tsx`
(table, chemins, carte, schéma, processus) and `diagram.ts` stay untouched in lot 1, so a `diagram` view that is not
a map of applications is still drawn as today; a `diagram` whose rows link two applications of the platform is drawn
by `MapDrawing` instead of `FloorsView`. Exporter and Supprimer stay. Retiring the generic diagram is lot 2 (the skill
stops writing it).

### 8.6 Three work packages, disjoint files

Shared pieces, written by **a** in its first commit, before anything else, with exactly these interfaces; b and c
code against them from the start:

```ts
// views/shell/look.ts
export const CHOSEN = "#e9041e", CALLS = "#0f8a8a", CALLED_BY = "#0058ab", HAIRLINE = "#d5dcea", DIMMED = 0.25;
export type Role = "rest" | "chosen" | "calls" | "calledBy" | "dimmed";
export function roleStroke(role: Role): string;   // rest and dimmed: HAIRLINE
export function roleOpacity(role: Role): number;  // dimmed: DIMMED, else 1
// views/shell/ViewShell.tsx
export interface DrawingBox { width: number; height: number; full: boolean }
export function ViewShell(props: {
  title: string; subject: ReactNode; sentence: ReactNode; choices?: ReactNode; legend?: ReactNode;
  sheet: ReactNode | null; onCloseSheet: () => void; provenance: string; footer?: ReactNode;
  children: (box: DrawingBox) => ReactNode;
}): JSX.Element;
// views/shell/SubjectPicker.tsx
export interface SubjectOption { value: string; label: string; hint?: string }
export function SubjectPicker(props: { label: string; options: readonly SubjectOption[]; value: string | null;
  onChange: (value: string) => void }): JSX.Element;
// views/components.ts
export interface DeclaredComponent { name: string; paths: string[] }
export function componentOf(file: string | null, components: readonly DeclaredComponent[]): string | null;
export function fileOfKey(naturalKey: string): string | null;   // method:<file>#… → <file>
export type PlatformShape = { kind: "parts" } | { kind: "monolith"; part: string; components: ComponentsMap };
export function usePlatformShape(): Loaded<PlatformShape>;
// paths.ts
export function sequencePath(q?: { point?: string; niveau?: "classes" }): string;  // /vues/parcours
export function mapPath(q?: { liens?: "tous" }): string;                           // /vues/appels
export function processPath(q?: { processus?: string }): string;                   // /vues/processus
export function changePath(q?: { table?: string }): string;                        // /vues/changement
```

`App.tsx` imports `SequencePage` from `views/sequence/SequencePage.tsx` and `MapPage` from `views/map/MapPage.tsx`:
b's first commit creates both files (named exports, a placeholder body); a adds the routes after that commit.
`test/tower/fake-tower.ts` belongs to a; b and c keep their fixtures in their own test files and set `tower.state`
from their tests.

**Package a: shell, Vues, process, change, seed** (Opus).
- Files: `views/shell/*`, `views/showcase.ts`, `views/components.ts`, `views/ViewsPage.tsx`, `views/views.ts`,
  `views/process/*`, `views/change/*`, `paths.ts`, `App.tsx`, `compose/config/seed-views.ndjson`,
  `server/test/ontology/seed-views.test.ts`, `test/tower/fake-tower.ts`.
- Tests: new `test/tower/vues.test.tsx` (four cards, greyed reasons on a status like TT's and like OFBiz's, a view
  missing), `views-shell.test.tsx` (sheet in place of the column, full screen, Escape), `views-process.test.ts`
  (layout: columns, lanes, no overlap), `views-change.test.ts` (layers, figures, `litBy`); `views-pure.test.ts`
  (titles of the six views).
- Fixtures: `process_flow` and `table_reach` rows built from `W/data/process-ofbiz.json` and `change-ofbiz.json`, or
  recorded with the queries of 8.10 on the reader account.
- Done: the six views in the seed file, `seed-views.test` green; Vues shows four cards with the right greys on both
  hubs; Processus and Changement drawn on OFBiz, reached by clicks from Vues; sheet and full screen on all four pages.

**Package b: sequence and map** (Opus).
- Files: `views/sequence/*`, `views/map/*`, `views/ViewPage.tsx` (floors branch only), deletion of
  `views/FloorsView.tsx`, `views/floors.ts` and of the `ui/panels.tsx` exports left unused.
- Tests: new `test/tower/sequence.test.ts` (ordering with ECA sites, nesting, the three levels, « × n », shared
  component, chain), `map.test.ts` (floor columns and sub-columns, the rank on the OFBiz pairs, routes never through a
  box); `views-page.test.tsx` belongs to b: its floors cases move to `MapDrawing`, its Vues-screen cases go (a covers
  them in `vues.test.tsx`).
- Fixtures: sequence rows from `W/data/sequence-*.json` or recorded; maps from `W/data/map-*.json`.
- Done: Séquence on TT (25 messages, two hypotheses dashed) and on OFBiz (components, classes); Qui appelle qui on TT
  (7 floors, 4 read in part) and on OFBiz (base band, rank); a mission diagram of applications drawn by `MapDrawing`.

**Package c: catalogue** (Opus for the placement, Sonnet for the rest).
- Files: `catalog/*` only.
- Tests: new `catalog-versions.test.ts` (web_ui 1.1.0 → 1.2.0, data_access 1.1.0 → 1.2.0, the sentence, the lag),
  `catalog-schema.test.ts` (placement: no overlap, fixed positions honoured, an unknown type placed),
  `catalog.test.tsx`.
- Fixtures: the documents of `catalog/<name>/<version>.yaml` in the repository.
- Done: versions, diff marks and lag on web_ui, data_access and landscape on both hubs; the 15 delivered schemas looked
  at and `positions.ts` filled where needed.

For all three: `pnpm lint` and `pnpm test` green; each screen opened in the browser on both rehearsal hubs once they
carry the new zip (the orchestrator updates them: the packages do not start, stop or write to a hub); the bar of
`W/SPEC.md` (calm at rest, truth, finish) judged on a screenshot at rest, with a choice, and in full screen.

### 8.7 Order of work

a's first commit (shared pieces) and b's first commit (two placeholder pages) come first; then the three packages run
in parallel; a adds the routes last; the orchestrator integrates, builds the zip, updates both rehearsal hubs and
looks at each screen.

### 8.8 Needs a decision

Nothing in lot 1 needs a change outside the frontend and the seed file. Three points for lot 2, built in lot 1 on the
simpler alternative:

1. **How an agent's view chooses a drawing.** A `presentation` value per form (`sequence`, `map`, `process`, `layers`)
   is a change of the `view` ontology (a new version, the seed views moved to it, the skill updated): about one agent
   hour and a review. Simpler: the frontend draws a mission view with a showcase drawing when its columns match a row
   shape (the readers of 8.3 already return `null` otherwise), as `floorsInput` does today. Lot 1 binds by view key
   only (`DRAWN_BY`).
2. **The generic diagram** (`DiagramForm`, `diagram.ts`) stays for the mission views that use it until the skill
   stops writing it (decision 5). Removing it is a lot 2 step, with the skill.
3. **No graph layout library.** The mockups' own rules (columns, barycentre, orthogonal routes) cover the map, the
   process and the schemas; a library (elk, dagre) would be a new dependency of about 1 MB for one screen. Not taken;
   to reconsider only if the large ontologies come out badly even with fixed positions.

### 8.9 What was not checked

- The six views were run as Cypher on the reader account, not through `run_view` (they are not stored on the hubs):
  the partition rule was checked on their plans, the parameter declarations and the ontology validation of the seed
  file were not (`seed-views.test` and `seed-view-plans.itest` will).
- The cells of node columns come back as element references through `run_view`; the reader functions assume that.
- Process diagrams were seen on one graph only (17 elements).
- The rank layout of the OFBiz map and the automatic placement of the 15 schemas exist only as rules here: the first
  render decides whether they pass the bar.
- No hub other than the two rehearsal hubs; a platform with several applications *and* declared components was not
  seen.

### 8.10 Cypher of the six views

Every view marked `(anchors)` starts with the standard platform block of the delivered views (`view:table_writers`
and the others; `run-view.test.ts` checks it word for word): the platform's anchors (`$application` and at most 200
applications it contains), then the graphs of one ontology in their scope. Its first four lines are written once here
(the second is longer than 120 characters because the test compares the text exactly):

```cypher
OPTIONAL MATCH (a:Node)-[c:CONTAINS]->(b:Node) USING INDEX SEEK a:Node(graph_id, natural_key)
WHERE a.graph_id = 'anchors' AND a.natural_key = $application AND c.link_type = 'application_contains' AND NOT c.retired AND b.retired = false
WITH b ORDER BY b.natural_key LIMIT 200
WITH collect(b.natural_key) + [$application] AS anchors
```
`view:remote_sequence` (application:anchor, entry:string), (anchors). From an entry point, the calls between
applications in the order written in the code: the gateway route into it, then each `calls_remote` reached through up to
four `calls` inside each application, three levels of applications deep.

```cypher
MATCH (g:Graph)
WHERE g.id >= '' AND any(s IN anchors WHERE s IN g.scope) AND g.ontology = 'web_ui'
WITH collect(g.id) AS gids
MATCH (e0:Node) USING INDEX SEEK e0:Node(graph_id, natural_key)
WHERE e0.graph_id IN gids AND e0.natural_key = $entry AND e0.retired = false
CALL (e0) {
  OPTIONAL MATCH (gw:Node)-[rt:DEPENDS_ON]->(e0) WHERE rt.link_type = 'routes_to' AND NOT rt.retired AND NOT gw.retired
  WITH gw, rt LIMIT 1
  RETURN CASE WHEN rt IS NULL THEN [] ELSE [{key: [], depth: 0, from: gw, to: e0, hop: rt}] END AS l0
}
CALL (e0) {
  MATCH (m0:Node)-[i:IMPLEMENTS]->(e0) WHERE i.link_type = 'code_implements' AND NOT i.retired
  MATCH (m0) ((x:Node)-[r:DEPENDS_ON]->(y:Node) WHERE r.link_type = 'calls' AND NOT r.retired){0,4} (m:Node)
  MATCH (m)-[cr:DEPENDS_ON]->(e1:Node) WHERE cr.link_type = 'calls_remote' AND NOT cr.retired
  WITH cr, e1, m, min([z IN r | z.first_line] + [cr.first_line]) AS k
  RETURN collect({key: k, depth: 1, from: m, to: e1, hop: cr}) AS l1
}
CALL (l1) {
  UNWIND l1 AS s
  WITH s.to AS e, s.key AS key WHERE e.type = 'entry_point'
  MATCH (m0:Node)-[i:IMPLEMENTS]->(e) WHERE i.link_type = 'code_implements' AND NOT i.retired
  MATCH (m0) ((x:Node)-[r:DEPENDS_ON]->(y:Node) WHERE r.link_type = 'calls' AND NOT r.retired){0,4} (m:Node)
  MATCH (m)-[cr:DEPENDS_ON]->(e1:Node) WHERE cr.link_type = 'calls_remote' AND NOT cr.retired
  WITH key, cr, e1, m, min(key + [z IN r | z.first_line] + [cr.first_line]) AS k
  RETURN collect({key: k, depth: 2, from: m, to: e1, hop: cr}) AS l2
}
CALL (l2) {
  UNWIND l2 AS s
  WITH s.to AS e, s.key AS key WHERE e.type = 'entry_point'
  MATCH (m0:Node)-[i:IMPLEMENTS]->(e) WHERE i.link_type = 'code_implements' AND NOT i.retired
  MATCH (m0) ((x:Node)-[r:DEPENDS_ON]->(y:Node) WHERE r.link_type = 'calls' AND NOT r.retired){0,4} (m:Node)
  MATCH (m)-[cr:DEPENDS_ON]->(e1:Node) WHERE cr.link_type = 'calls_remote' AND NOT cr.retired
  WITH key, cr, e1, m, min(key + [z IN r | z.first_line] + [cr.first_line]) AS k
  RETURN collect({key: k, depth: 3, from: m, to: e1, hop: cr}) AS l3
}
UNWIND l0 + l1 + l2 + l3 AS row
WITH row, row.from AS caller, row.to AS callee, row.hop AS hop
RETURN row.key AS order_key, row.depth AS depth, caller, callee, hop.link_type AS link,
       coalesce(caller.application, caller.part) AS caller_part,
       coalesce(callee.application, callee.part) AS callee_part,
       coalesce(caller.file_path, caller.declared_in) AS caller_file,
       coalesce(callee.declared_in, callee.file_path) AS callee_file,
       callee.handler AS callee_handler, hop.first_line AS line, hop.sites AS sites, hop.services AS services,
       coalesce(hop.confidence, 'asserted') AS level
ORDER BY order_key
LIMIT 500
```

`view:code_sequence` (application:anchor, entry:string), (anchors). Inside one application (a monolith): the request
into the entry method, then every `calls` hop within three calls of it, one row per path.

```cypher
MATCH (g:Graph)
WHERE g.id >= '' AND any(s IN anchors WHERE s IN g.scope) AND g.ontology = 'web_ui'
WITH collect(g.id) AS gids
MATCH (e0:Node) USING INDEX SEEK e0:Node(graph_id, natural_key)
WHERE e0.graph_id IN gids AND e0.natural_key = $entry AND e0.retired = false
MATCH (m0:Node)-[i:IMPLEMENTS]->(e0) WHERE i.link_type = 'code_implements' AND NOT i.retired AND m0.retired = false
WITH e0, m0 LIMIT 5
CALL (e0, m0) {
  RETURN [] AS order_key, 0 AS depth, e0 AS caller, m0 AS callee, 'code_implements' AS link, null AS line,
         null AS sites, null AS services, 'asserted' AS level
  UNION ALL
  MATCH (m0) ((x:Node)-[r:DEPENDS_ON]->(y:Node)
           WHERE r.link_type = 'calls' AND NOT r.retired AND r.status <> 'gap'){1,3} (m:Node)
  WITH last(x) AS caller, last(r) AS hop, m AS callee, [z IN r | z.first_line] AS order_key
  RETURN order_key, size(order_key) AS depth, caller, callee, 'calls' AS link, hop.first_line AS line,
         hop.sites AS sites, hop.services AS services, coalesce(hop.confidence, 'asserted') AS level
}
RETURN order_key, depth, caller, callee, link, caller.application AS caller_part, callee.application AS callee_part,
       coalesce(caller.file_path, caller.declared_in) AS caller_file, callee.file_path AS callee_file,
       null AS callee_handler, line, sites, services, level
ORDER BY order_key
LIMIT 1000
```

`view:sequence_entries` (application:anchor), (anchors). The entry points whose code the hub holds, with what their code
reaches within three calls, and the screen that requests each when one is read.

```cypher
MATCH (g:Graph)
WHERE g.id >= '' AND any(s IN anchors WHERE s IN g.scope) AND g.ontology = 'web_ui'
WITH collect(g.id) AS gids
MATCH (e:Node) USING INDEX SEEK e:Node(graph_id, type, retired)
WHERE e.graph_id IN gids AND e.type = 'entry_point' AND e.retired = false
MATCH (m0:Node)-[i:IMPLEMENTS]->(e) WHERE i.link_type = 'code_implements' AND NOT i.retired
CALL (m0) {
  MATCH (m0) ((x:Node)-[r:DEPENDS_ON]->(y:Node) WHERE r.link_type = 'calls' AND NOT r.retired){0,3} (m:Node)
  WITH DISTINCT m
  OPTIONAL MATCH (m)-[cr:DEPENDS_ON]->(t:Node) WHERE cr.link_type = 'calls_remote' AND NOT cr.retired
  RETURN count(DISTINCT m) AS methods, count(DISTINCT t) AS remote,
         collect(DISTINCT reduce(s = '', z IN split(m.file_path, '/')[0..2] | s + z + '/')) AS areas
}
WITH e, sum(methods) AS methods, sum(remote) AS remote, collect(areas) AS lists
ORDER BY remote DESC, methods DESC, e.natural_key LIMIT 500
OPTIONAL MATCH (s:Node)-[q:DEPENDS_ON]->(e)
WHERE q.link_type IN ['submits_to', 'calls_ajax', 'navigates'] AND NOT q.retired AND s.type = 'template' AND NOT s.retired
WITH e, methods, remote, lists, min(s.label) AS screen
RETURN e AS entry, e.application AS part, remote, methods,
       reduce(acc = [], l IN lists | acc + [z IN l WHERE NOT z IN acc]) AS areas, screen
ORDER BY remote DESC, methods DESC, entry.natural_key
LIMIT 500
```

`view:process_flow` (graph:graph, process:string?). One process of a process graph: lanes, events, tasks, gateways, the
flows leaving each, and how many methods and other elements realise each.

```cypher
MATCH (p:Node) USING INDEX SEEK p:Node(graph_id, type, retired)
WHERE p.graph_id = $graph AND p.type = 'process' AND p.retired = false
  AND ($process IS NULL OR p.natural_key = $process)
WITH p ORDER BY p.natural_key LIMIT 1
MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, type, retired)
WHERE n.graph_id = $graph AND n.type IN ['lane', 'event', 'task', 'gateway'] AND n.retired = false
  AND n.process = p.process
OPTIONAL MATCH (l:Node)-[m:CONTAINS]->(n) WHERE m.link_type = 'lane_member' AND NOT m.retired
OPTIONAL MATCH (c:Node)-[i:IMPLEMENTS]->(n)
WHERE i.graph_id = $graph AND i.link_type IN ['ui_realizes', 'engine_realizes', 'implemented_by'] AND NOT i.retired
WITH p, n, l, count(CASE WHEN c.type = 'method' THEN 1 END) AS methods,
     count(CASE WHEN c.type <> 'method' THEN 1 END) AS others
OPTIONAL MATCH (n)-[f:PRECEDES]->(t:Node) WHERE f.link_type = 'sequence_flow' AND NOT f.retired AND t.retired = false
WITH p, n, l, methods, others,
     collect(CASE WHEN f IS NULL THEN null
                  ELSE {target: t.natural_key, condition: f.condition, level: f.confidence} END) AS flows
RETURN p AS process, n AS element, n.type AS kind, coalesce(n.task_kind, n.kind, n.lane_kind) AS sub,
       l.natural_key AS lane, n.order AS lane_order, methods, others, flows, n.realized_by AS realized_by,
       n.confidence AS level
ORDER BY kind, lane_order, n.natural_key
LIMIT 1000
```

`view:tables_reached` (application:anchor), (anchors). The tables reached by code or by entry points, most accessed
first.

```cypher
MATCH (g:Graph)
WHERE g.id >= '' AND any(s IN anchors WHERE s IN g.scope) AND g.ontology = 'database'
WITH collect(g.id) AS gids
MATCH (d:Node) USING INDEX SEEK d:Node(graph_id, type, retired)
WHERE d.graph_id IN gids AND d.type IN ['table', 'view', 'materialized_view'] AND d.retired = false
OPTIONAL MATCH (u:Node)-[r:DEPENDS_ON]->(d)
WHERE NOT r.retired AND (r.link_type = 'reaches_data' OR left(r.graph_id, 12) = 'data_access/')
WITH d, count(CASE WHEN r.link_type = 'reaches_data' THEN 1 END) AS entries,
     count(CASE WHEN r.link_type <> 'reaches_data' THEN 1 END) AS code
WHERE entries + code > 0
RETURN d AS data, substring(d.natural_key, size(d.type) + 1) AS name, entries, code
ORDER BY code DESC, entries DESC, name
LIMIT 500
```

`view:table_reach` (application:anchor, table:string), (anchors). From one table: the screens and the entry points and
batch jobs that reach it, the methods that access it, their callers (six calls at most), the tables linked by foreign
keys.
A screen's `below` lists every entry point it leads to: one button can be on two screens, one screen holds several.
Every layer comes whole with its total, and the screen reads all the pages; the callers come last, so that a cut drops
callers before any other layer.

```cypher
MATCH (g:Graph)
WHERE g.id >= '' AND any(s IN anchors WHERE s IN g.scope) AND g.ontology = 'database'
WITH collect(g.id) AS gids
MATCH (d:Node) USING INDEX SEEK d:Node(graph_id, natural_key)
WHERE d.graph_id IN gids AND d.natural_key IN ['table:' + $table, 'view:' + $table, 'materialized_view:' + $table]
  AND d.retired = false
WITH d LIMIT 1
CALL (d) {
  MATCH (e:Node)-[r:DEPENDS_ON]->(d) WHERE r.link_type = 'reaches_data' AND NOT r.retired AND e.retired = false
  OPTIONAL MATCH (c:Node)-[i:IMPLEMENTS]->(e) WHERE i.link_type = 'code_implements' AND NOT i.retired
  WITH e, r, min(c.natural_key) AS code
  WITH collect({e: e, r: r, code: code}) AS found
  UNWIND found AS x
  RETURN 'entry' AS layer, x.e AS element, x.code AS below, x.r.hops AS hops, x.r.operations AS operations,
         coalesce(x.r.confidence, 'asserted') AS level, size(found) AS total
  UNION ALL
  MATCH (e:Node)-[r:DEPENDS_ON]->(d) WHERE r.link_type = 'reaches_data' AND NOT r.retired AND e.retired = false
  MATCH (s:Node)-[q:DEPENDS_ON]->(e)
  WHERE q.link_type IN ['submits_to', 'calls_ajax', 'navigates'] AND NOT q.retired
    AND s.type = 'template' AND NOT s.retired
  WITH s, e.natural_key AS e, min(q.confidence) AS level ORDER BY e
  WITH s, collect(e) AS leads, max(level) AS level
  WITH collect({s: s, leads: leads, level: level}) AS found
  UNWIND found AS x
  RETURN 'screen' AS layer, x.s AS element, x.leads AS below, 0 AS hops, null AS operations, x.level AS level,
         size(found) AS total
  UNION ALL
  MATCH (m:Node)-[r:DEPENDS_ON]->(d) WHERE left(r.graph_id, 12) = 'data_access/' AND NOT r.retired AND m.retired = false
  WITH collect({m: m, r: r}) AS access
  UNWIND access AS x
  RETURN 'access' AS layer, x.m AS element, null AS below, 1 AS hops, x.r.operations AS operations,
         coalesce(x.r.confidence, 'asserted') AS level, size(access) AS total
  UNION ALL
  MATCH (m:Node)-[r:DEPENDS_ON]->(d) WHERE left(r.graph_id, 12) = 'data_access/' AND NOT r.retired AND m.retired = false
  WITH m ORDER BY m.natural_key
  WITH collect(m) AS access
  WITH access[0..300] AS targets, size(access) AS methods
  UNWIND targets AS t
  WITH t, methods
  MATCH p = ANY SHORTEST (k:Node)(()-[r:DEPENDS_ON WHERE r.link_type = 'calls' AND NOT r.retired]->()){1,6}(t)
  WHERE NOT k.retired
  WITH k, methods, length(p) AS h, t ORDER BY h, k.natural_key
  WITH k, methods, head(collect({h: h, t: t.natural_key})) AS best ORDER BY best.h, k.natural_key
  WITH methods, collect({k: k, best: best}) AS found
  UNWIND found AS x
  RETURN 'caller' AS layer, x.k AS element, x.best.t AS below, x.best.h + 1 AS hops, null AS operations, null AS level,
         CASE WHEN methods > 300 THEN null ELSE size(found) END AS total
  UNION ALL
  MATCH (d)-[:CONTAINS]->(c:Node)-[r:DEPENDS_ON]-(o:Node)<-[:CONTAINS]-(t:Node)
  WHERE c.type = 'column' AND r.link_type = 'column_references' AND NOT r.retired
    AND t.type IN ['table', 'view'] AND t <> d AND t.retired = false
  WITH t, collect(DISTINCT CASE WHEN startNode(r) = c THEN 'references' ELSE 'referenced_by' END)[0] AS dir,
       min(r.confidence) AS level
  WITH collect({t: t, dir: dir, level: level}) AS found
  UNWIND found AS x
  RETURN 'table' AS layer, x.t AS element, x.dir AS below, 1 AS hops, null AS operations, x.level AS level,
         size(found) AS total
}
RETURN layer, element, coalesce(element.file_path, element.declared_in) AS file, element.application AS part,
       below, hops, operations,
       any(o IN coalesce(operations, []) WHERE NOT o IN ['select', 'lock', 'nextval']) AS writes, level, total,
       CASE layer WHEN 'entry' THEN element.kind END AS kind
ORDER BY layer = 'caller', layer, hops, element.natural_key, element.id
LIMIT 10000
```

`view:table_use` (application:anchor, table:string), (anchors). Who writes or reads one table, for a reader who is not
a developer: one row per batch job, and one row per entry point and screen that leads to it.
- A shared program is one that at least 10 batch jobs launch and at least one in ten. It chooses its branch from the
  job it is given, which the hub does not read, so what it reaches is lent to every job that launches it. A job, or a
  button that asks for a job, whose only known path goes through one is `confirmed` false. A path of its own (its
  program calls, eight calls at most, down to a method that accesses the table; or the recorded path with no shared
  program on it) confirms it, and `writes` then counts what that path does.
- A program launched by at least two jobs, below that threshold, is common to a few: `launchers` is how many. The row
  stays `confirmed`, because hiding it would also hide the job that does reach the table, but it is not certain.
  `launchers` is null when a program of its own does the same (writes, when the row writes).
- The paths are searched from the methods that access the table back to the programs: they are few, and the search from
  the programs took much longer on a large application.
- The rule reads the launches only. "The program belongs to the technical base component" was compared and gives the
  same answer for every job, but nothing in a declared component says it is the base: only its name would. "The jobs'
  own programs lie in different components" misses a program shared inside one component. No program of OFBiz or Train
  Ticket is shared: one program, one job.

```cypher
MATCH (g:Graph)
WHERE g.id >= '' AND any(s IN anchors WHERE s IN g.scope) AND g.ontology = 'database'
WITH collect(g.id) AS gids
MATCH (d:Node) USING INDEX SEEK d:Node(graph_id, natural_key)
WHERE d.graph_id IN gids AND d.natural_key IN ['table:' + $table, 'view:' + $table, 'materialized_view:' + $table]
  AND d.retired = false
WITH d LIMIT 1
CALL (d) {
  MATCH (e:Node)-[r:DEPENDS_ON]->(d)
  WHERE r.link_type = 'reaches_data' AND NOT r.retired AND e.retired = false
  UNWIND [k IN r.path WHERE k STARTS WITH 'start_point:'] AS k
  WITH collect(DISTINCT k) AS keys
  MATCH (g:Graph) WHERE g.id >= '' AND g.ontology = 'batch' AND size(keys) > 0
  MATCH (j:Node) USING INDEX SEEK j:Node(graph_id, natural_key)
  WHERE j.graph_id = g.id AND j.natural_key STARTS WITH 'start_point:' AND j.retired = false
  WITH g, keys, collect(j) AS jobs
  WHERE any(j IN jobs WHERE j.natural_key IN keys)
  UNWIND jobs AS j
  MATCH (c:Node)-[i:IMPLEMENTS]->(j) WHERE i.link_type = 'code_implements' AND NOT i.retired
  WITH g, size(jobs) AS jobs, c.natural_key AS program, count(DISTINCT j) AS launched
  WHERE launched >= 10 AND launched * 10 >= jobs
  RETURN collect(DISTINCT program) AS shared
}
CALL (d, shared) {
  MATCH (e:Node)-[r:DEPENDS_ON]->(d)
  WHERE size(shared) > 0 AND r.link_type = 'reaches_data' AND NOT r.retired AND e.retired = false
  MATCH (c:Node)-[i:IMPLEMENTS]->(e) WHERE i.link_type = 'code_implements' AND NOT i.retired
  WITH d, shared, r, collect(DISTINCT c) AS codes
  WHERE any(k IN r.path WHERE k IN shared) OR any(c IN codes WHERE c.natural_key IN shared)
  UNWIND [c IN codes WHERE NOT c.natural_key IN shared] AS c
  WITH d, collect(DISTINCT c) AS own
  MATCH (m:Node)-[a:DEPENDS_ON]->(d) WHERE left(a.graph_id, 12) = 'data_access/' AND NOT a.retired AND m.retired = false
  WITH own, collect(DISTINCT m) AS access, collect({m: m, operations: coalesce(a.operations, ['select'])}) AS uses
  UNWIND own AS c
  MATCH p = ANY SHORTEST (c)(()-[x:DEPENDS_ON WHERE x.link_type = 'calls' AND NOT x.retired]->()){0,8}(m:Node WHERE m IN access)
  UNWIND [u IN uses WHERE u.m = m] AS u
  UNWIND u.operations AS o
  WITH c.natural_key AS program, collect(DISTINCT o) AS operations
  RETURN collect({program: program, operations: operations}) AS reached
}
CALL (d) {
  MATCH (e:Node)-[r:DEPENDS_ON]->(d)
  WHERE r.link_type = 'reaches_data' AND NOT r.retired AND e.retired = false
  OPTIONAL MATCH (s:Node)-[q:DEPENDS_ON]->(e)
  WHERE q.link_type IN ['submits_to', 'calls_ajax', 'navigates'] AND NOT q.retired AND s.type = 'template' AND NOT s.retired
  WITH DISTINCT e, s
  RETURN count(*) AS total
}
CALL (d, shared, reached) {
  MATCH (e:Node)-[r:DEPENDS_ON]->(d)
  WHERE r.link_type = 'reaches_data' AND NOT r.retired AND e.retired = false
  OPTIONAL MATCH (c:Node)-[i:IMPLEMENTS]->(e) WHERE i.link_type = 'code_implements' AND NOT i.retired
  WITH e, r, shared, reached, c.natural_key AS c ORDER BY c
  WITH e, r, shared, reached, collect(DISTINCT c) AS codes
  WITH e, r, reached, [c IN codes WHERE NOT c IN shared] AS own, any(c IN codes WHERE c IN shared) AS mixed,
       any(k IN r.path WHERE k IN shared) AS lent
  WITH e, r, own, lent, CASE WHEN mixed OR lent THEN [x IN reached WHERE x.program IN own] ELSE [] END AS mine
  WITH e, r, size(mine) > 0 OR NOT lent AS confirmed, coalesce(head(mine).program, r.path[1]) AS code,
       CASE e.type WHEN 'start_point' THEN coalesce(head(mine).program, head(own)) END AS program,
       CASE WHEN size(mine) = 0 THEN r.operations
            ELSE [o IN r.operations WHERE any(x IN mine WHERE o IN x.operations)] END AS operations
  OPTIONAL MATCH (s:Node)-[q:DEPENDS_ON]->(e)
  WHERE q.link_type IN ['submits_to', 'calls_ajax', 'navigates'] AND NOT q.retired AND s.type = 'template' AND NOT s.retired
  WITH e, r, confirmed, code, program, operations, s, min(q.confidence) AS held,
       CASE WHEN program IS NULL OR program CONTAINS '#' THEN program ELSE coalesce(r.path[2], program) END AS place
  RETURN e AS element, s AS screen, r.operations AS possible, confirmed, code, program, place, operations,
         CASE WHEN 'hypothesis' IN [r.confidence, held] THEN 'hypothesis' ELSE coalesce(r.confidence, 'asserted') END AS level
}
WITH element, screen, possible, confirmed, code, program, place, operations, level, total
RETURN CASE element.type WHEN 'start_point' THEN 'job' ELSE 'action' END AS layer, element, element.kind AS kind,
       head(element.control_labels) AS button, screen, coalesce(screen.title, head(screen.code_titles)) AS screen_title,
       head(screen.classes) AS screen_class, screen.widget_kind AS screen_kind, screen.path AS screen_file,
       coalesce(element.declared_in, element.path) AS file, coalesce(screen.application, element.application) AS part,
       program, place, code, confirmed, operations,
       any(o IN coalesce(operations, []) WHERE NOT o IN ['select', 'lock', 'nextval']) AS writes,
       any(o IN coalesce(possible, []) WHERE NOT o IN ['select', 'lock', 'nextval']) AS may_write, level, total
ORDER BY layer DESC, element.natural_key, element.id, screen.natural_key
LIMIT 10000
```

### 8.11 What was built and what was checked (22 December)

**Built**, on `feat/views-round2`, by three agents on the three packages of 8.6 and one on the delivered views:

- The six delivered views of 8.2 (the seed file holds 33 views). The five that start from an application read the
  contained applications with the standard block, bounded at 200; all six end with a row limit.
- The Vues screen (four cards, greyed with their reason when the hub cannot fill them; the mission views listed
  under them; the other delivered views counted, not listed) and the four showcase screens: sequence (applications or
  components, then classes), who calls whom (floors on a platform of applications, two ranks over the shared component
  on a monolith), process, change from a table.
- The Catalogue: the versions of an ontology on a line, what a version brings computed from the two versions, the
  schema placed by rule (ten of the fifteen delivered ontologies have hand-set positions), the sheet of a type or a
  link, the example requests to copy.
- Removed: the floors view of round 1 (a mission view that links the applications of the platform is drawn with the
  map). No change in the server, in an ontology or in the dependencies.

**Three deviations from the mockups:** the miniatures of the cards are schematic drawings, not the hub's data; on
OFBiz the sequence opens on the entry point that reaches the most components (`appendItemToOrder`), `processorder` is
one choice away; the monolith map had no mockup and is drawn from a rule.

**Checked:**

- `pnpm lint` green on the whole repository.
- Unit, frontend and integration projects on the test Neo4j, at `b1f7540`: 3,103 tests pass, 4 skipped, 1 failure,
  `pipeline.test` "resumes an apply interrupted in the middle", which passes alone three times out of three; this
  branch does not touch that code (a load failure of the full run, seen before this lot). `seed-view-plans.itest`
  plans the 33 views. The three frontend fixes made after it were checked with the unit and frontend projects on the
  final state: 2,982 tests pass, 4 skipped, no failure.
- A new hub started from the zip of the final state applies the 33 views and opens the Vues screen with its four
  cards greyed, each with its reason.
- Both rehearsal hubs took the views through the launcher of the zip (6 applied, then 6 revised after the change of
  their text) and serve the built frontend; `run_view` answers on each new view, with the row counts of 8.2.
- Twenty states of the screens were looked at on the hubs' own frontend at 1440x900, on both hubs: each screen at
  rest and with an element chosen, both levels of the sequence, the catalogue on three ontologies, a delivered view
  opened by its key.

**Not checked:** a keyboard-only visit; a window narrower than 1440 px; a hub other than these two; a platform with
several applications and declared components; Windows.

**Weak points seen:** the monolith map at rest is a lattice of thin lines between the two ranks (clear once a
component is chosen); the class level of the Train Ticket sequence carries four rows of header text for 18
applications and reads better full screen; label widths are estimated, not measured; the difference between two
versions does not see a change of an attribute's type.

