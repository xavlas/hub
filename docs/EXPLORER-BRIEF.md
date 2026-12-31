# The global Explorer

Status, 2026-12-23: stages 1 to 3 built. It replaces the class side of the Explorer, whose calculations it keeps.

## 1. What is asked

The Explorer showed the applications, or the components of a monolith, from the code alone. The product owner wants one
Explorer for everything the hub holds: a small map of the very large elements first, a colour per graph, the graphs
linked to each other, then circles to open down to a method, a column or a button. Families, levels and loops stay, at
every level. It is for consultants: many settings are fine, none is hidden. The drawing keeps the look of v0.29.

Three stages, each shown apart:

1. the starting map, opening, the breadcrumb, the graph chips, Profondeur, Largeur, Liens, Certitude, Regrouper, the
   panels;
2. search and « Suivre le fil »;
3. « Tout voir ».

Not in scope: a ticket model (a ticket graph, if there is one, is one more circle), a change of ontology or kernel, a
stored result, a setting per application.

## 2. How it reads

Six stored views, plain Cypher, nothing on the server besides:

| View | Gives | When |
|---|---|---|
| `view:map_elements` | what each graph of the platform holds, one line per folder or type | first: the circles |
| `view:map_links` | the links one graph holds, summed by pair of elements | then, one read per graph; for the code its calls and its other links in two reads |
| `view:map_members` | the members of a few elements, and their unresolved names | on opening an element |
| `view:map_search` | the names that contain some words, by graph, and how many each element holds | on a pause in typing |
| `view:map_thread` | what one member (a method, a column, a button) is linked to, and how many further on | when a member is the centre of the thread |
| `view:map_points` | the names behind the points of « Tout voir » | on opening it, one read per graph |

**What an element is** is said in the views, not in the page: a class, a file for the code outside a class, a screen, a
table, a program of the database, a step, a rule. What it holds counts on it. An ontology the views do not name works
too. A site that changes its ontologies changes that rule there.

The circles come first, the links after, also on a large monolith. The folding is done by the
views; the page keeps every element and every pair in memory, so that opening, grouping and filtering cost no read. No
read address of its own on the server is needed. Reads of links go three at a time, the code first. One that
fails is asked once more by itself, then said on screen with a retry. While a read is missing the map keeps its circles
and the lines it has, and nothing that depends on every link is shown: no level, loop, family, « Les plus utilisés »,
and no number of links anywhere, on a line, in the panel or in a list. Names stay, lines are plain (a call not read may
make sure what looks like a hypothesis), and a sentence says what is missing. The same holds when the links between
applications could not be read. What was read stays in the page while no graph of the hub has been written
(the last writes of `GET /app/api/hub`), so that coming back to the Explorer reads nothing again.

**Inheritance in C++.** `view:map_links` gives it as the graph holds it, since the reader of the code takes the parents
from the declaration of the class. A graph read before that shows too many: read it again before installing this view.

The applications of a platform of several keep `view:parts_map` for the links between them (gateway routes, message
queues, external systems, shared libraries), and `view:parts_status` for « lue en partie » and the technologies.

## 3. What it draws

**Places.** The hub, then an application, then a component or a graph, then elements, then members. One application: its
components and one circle per other graph. Several: one circle each. Code without a component opens by folder, the common
part of the paths removed. A graph of twenty elements or fewer is drawn directly. A graph that only holds links is never
a circle: none of its nodes has a link.

**Settings.** Chips hide a graph. Profondeur draws the largest contents inside the circles (2), then theirs (3). At 3 the map waits for
their contents, says so, and moves once more at most, when the last links are there.
Largeur caps what a level shows, the rest being one dashed circle « + n autres » whose list opens. Liens keeps the two
strongest links of each circle, or all; the number not drawn is written. Past a hundred drawn lines, under any
grouping, all are very pale until a circle or a line is looked at; then only its own are strong. Certitude keeps every link, the sure ones or the
hypotheses, for the calculations too.

**Search** (`search.ts`). From two letters, on a part of a name; several words are each looked for, all of them, in any
order (« a_b » is one), whatever the accents, the capitals and « _ », in every
graph shown. The answer to an older question is dropped. Each circle of the map says « n trouvés » and the others fade; the sheet lists, by graph, the five best names and
the total: the exact name, then the elements before what they hold, the classes before the files, those known by an
identifier only last. « Voir plus »
shows the next twenty in the same order, until all are there: the view says the order, gives sixty names at a time from
where it is asked (`graph`, `from`), and what is shown never moves. Several elements of
one name each say their application or component. Enter
follows the first, a click the one clicked. No match: the sheet says which graphs were searched.

In every list (search, thread, sheet), rows that read the same say the file they come from (`apart.tsx`): the end of its
path, as long as it takes for two of them to differ, and the line when both are in one file.

**The thread** (`thread.ts`, `ThreadView.tsx`), « Le fil ». One element in the centre, « Ce qui arrive ici » at the left, « Ce qui en
part » at the right, in packets by link and by type, dashed when every link is a hypothesis. One packet is open on each
side, cut by Largeur. A click on a neighbour puts it in the centre and adds it to the trail.

- An element reads the links already in the page, so its numbers are those of its sheet: the links of a class count
  those of its methods, a table those of its columns, a screen those of its zones, and one line says so. A member reads
  its own links with `view:map_thread`.
- A packet counts elements, where the change view (`view:table_reach`) counts methods: several methods of one class are
  one neighbour. A program that only uses a column of a table is in the thread and not in the change view.
  The change view says « méthodes » only when all it counts are; else « éléments du code », since a file, a class or a
  function can touch a table too.
- **Shared programs.** A program many jobs launch (at least ten of them, and one in ten) chooses what to do from the
  job, so a path that goes through it proves nothing for that job. The rule is that of `view:table_use`. `map_links`,
  `map_members` and `map_thread` give such a path the level `shared`; the page keeps these links in a list of their own
  (`Links.shared`), so that no line, floor, family, loop or number of the map can count them. The thread and the sheet
  show them as « Seulement par un programme partagé, à confirmer », at one, two and three steps, not under « Sûrs ».
  The same holds beyond the program: from a job to what the program calls, or from there back to its jobs. What a sure
  way also leads to within the steps shown is in the sure count only.
- A stored view cannot call another, so the rule is written in four views. `seed-views.test.ts` fails when the texts
  differ, and `table-reach.itest.ts` compares the verdicts on one invented case.
- One difference with the change view is left: a menu command that belongs to no one screen is a circle of its own. The
  change view counts the screens that open it; the thread shows the command, then its screens at two steps.
- Profondeur 2 and 3 count the neighbours first met further on, going the same way, by type. A third step is not
  offered above 500 neighbours at two steps, and the screen says why.
- Certitude and the chips filter the packets; Liens and Regrouper are greyed. The address keeps the trail and the
  search, so that the browser's back button works.
- While a read of links is missing, packets keep their names and lose their numbers; « hypothèse » and the dashes stay,
  for the links that were read. An empty side says that links could not be read, never that nothing is known.
  « contient » keeps its numbers.
- « Montrer sur la carte » opens the circles around the element and draws it even when it is not among the largest.

**Calculations** (`structure.ts`: pure, for any graph, the same graph gives the same result). On every element of the
level, before Largeur reduces it, and never on « + n autres ».

- *Loops*: elements that lean on each other in a ring. « Boucles » frames each one whole, its inside in rows by the
  strongest links; the sheet names them. Short of height, circles shrink, then neighbouring rows join.
- *Levels*: v0.29's rows. 0 for what leans on nothing; between two elements the strongest direction counts, and what
  still closes a ring is cut at its weakest links. One thin row per level, names beside the circles, the other graphs in
  their place. The members of a loop keep their own levels and are ringed in red, all at once, or when more than half of the drawn circles are in a loop, only
  the loop of the circle clicked or pointed at; one sentence says how many weaker
  links go up, another that the ringed elements depend on each other. Levels are never joined. Screens read as clicks
  from the way in, and loops are normal there; a process reads as steps.
- *Families*: what nearly everything uses is set apart first (used by 2 % of the elements and by ten at least), then
  Louvain's method. In the code, the part set apart is « Objets métier partagés » for the classes that touch a table and
  « Socle technique » for the others, or « Socle commun (écrans) », by the start of the graph's own name, when no link tells them
  apart. On the code, the screens and the database. A family is named after the component more than half of it belongs
  to, then its most linked element (« Billing, autour de Invoice »); « Surtout Billing, autour de Invoice » when no
  component passes half but one holds a third at least and half as many again as the next; else « Autour de Invoice ». Test code names none: a test folder, file or class by the
  usual conventions. Families are leads to discuss, and the screen says so.
- *Kind*: the type of the element, or the kind of the application.

Where a calculation has no meaning for what is drawn, the choice is greyed with a line that says why.

**Colours.** One per known ontology, in one table of the page; an unknown one takes the next free colour and its own
name.

**Names.** A name too long loses its beginning, since names of one kind start alike; the whole name is under the pointer
and in the sheet. Screens of one name carry the program that holds them. A screen or a command known by its identifier
only comes after the others. Each kind of link has its words both ways (« appelle », « appelé par »), in one table of
the page: the ontologies name a link one way.

**Look.** v0.29's. Circles stand at their final places at once, whole in the frame; one can be dragged. A family is a white circle filled with the dots of its elements, its name above and its size beside
it; the parts set apart are tinted. In bands a line between two circles of one row bows over those that stand between
them, and circles shrink before any is left out. A chosen circle's links carry their number, set where it covers the
least. The dashed red circle of unresolved names takes the corner of its circle that is the most free.

### « Tout voir »

A button on the map shows everything at once: one point for each class, method, table, column, button or job of the
platform, inside the circle of the map that holds it, in the colour of its graph.

- **No name is needed to draw.** `view:map_elements` already counts what each element holds, so the points are there as
  soon as the map is. The names come next, from `view:map_points`, one read per graph, a few lines each. They say which
  point is which: a search then lights the right ones and a click chooses one. Without them, a point stands for its
  element, and the screen says so.
- **Fixed places.** An element is a small disc of points, what it holds around it; the largest are at the centre of
  their circle, and the largest circles at the centre of the frame. Only the hub decides it: not the links, not the
  settings, not the size of the window. Nothing moves by itself.
- **Names when one comes near.** A packet takes the name of its class or table above it once it is large enough on
  screen: on a light ground, the largest first, none over another. A long one keeps its beginning
  and its end. They depend on the zoom alone, so
  sliding the drawing changes none. On the whole, only the circles are named.
- **What the points are** is said above the drawing: what a packet is, for the graphs of this hub, then the elements (the
  number of the sheet) and the points, which are the elements with all they hold.
- **Under each circle**, how much it holds; during a search, how much of it is found; once a point is chosen, how much
  of it is linked to it. These last numbers add up to the one of the sheet: links only a shared program leads to are
  left out, and there is none while links are missing. When only the first links of a method are known, the circle says
  « au moins ».
- **Above 200,000**, one point stands for several neighbours, and the legend says how many. A click lists them.
- **At rest**, the points and the two strongest links of each circle, as on the map. The links of one element or one
  member come when it is chosen: a click on its circle, then on its point, or a name found by the search. Close enough
  to aim at a point, one click takes it. Links only a shared program leads to have no line: the legend says how many, the
  sheet lists them apart.
- Couleurs and Certitude act. Profondeur, Largeur, Regrouper and Liens are of the map: grey here, and the reason is said.
- The address says `?voir=tout`, and `?point=` for the choice. The map keeps its own choice, zoom and opened place:
  « Retour à la carte » finds it as it was, and « Tout voir » finds its point again. A new search on either forgets the
  point.
- The points are drawn on a canvas, since a hundred thousand SVG circles would be too slow; circles, lines and names
  stay in SVG and keep the look of the map. The sheet lists the same things as buttons, for the keyboard.

## 4. What done means

- Every function of the Explorer of v0.29 is there, each with a test or a check on screen.
- Circles come first; links that are slow or refused never empty the map.
- A hub of several applications, a nearly empty one, and one that holds documents or tickets only read well (invented
  data in the tests).
- Seen at 1440x900, 1920x1080 and 2560x1291 on a large application, side by side with v0.29, then once on OFBiz and Train
  Ticket. Lint and the four suites pass.

## 5. For the next version

- **A window's opening and its screen in the thread.** A desktop screen can act on a table as it opens, not only when a
  button is pressed. The change view attaches that action to its screen; the thread does not, and shows it as an entry
  point of its own. So the two can give two numbers of screens for the same table, the thread's being the smaller. To
  do: the thread attaches an entry point to its screen by the rule of the change view (`view:table_use`), kept in one
  place for both, with a test on invented data where the two numbers must be equal.
- **Writes made through the database.** The code and the scripts call procedures of database packages, and those write
  to tables. The calls are not followed into the packages yet, so a table written only that way shows no writer: the
  screens say what the hub does not see, and that code of the database names the table. To do: link the calls of the
  code and of the scripts to the routines, then the routines to the tables they write.
- **The launcher's own name.** When it adds or revises the stored views at the start, the launcher approves them as
  `operator`, like a person. To do: an identity of its own, so that the hub's history tells the two apart.
