# A whole kind of link in doubt — study

Status: proposal, nothing built. Question: a reader got one kind of link wrong as a whole. How does the hub show that
kind as doubtful, so that every screen and every answer of the agent follows?

## What exists

- The hub has the word already: a link whose only evidence is of family `inference` is a `hypothesis`. The level is
  computed by the kernel at write time and stored on the link.
- Everything reads that stored level: the Explorer, the thread, 28 of the 40 delivered views, the views of a mission, the
  agent's reads.
- The code, data access and chain readers already write a link they guessed that way. The chain reader turns a path
  into a hypothesis as soon as one of its links is one.

## Three ways

| | A. The reader writes the kind as deduced | B. A mark on the graph, applied when reading | C. A mark on the graph, applied by the kernel |
|---|---|---|---|
| Stored | a reading setting, `DOUBTFUL_LINKS=<kinds>`; the level on each link | a list of kinds on the graph | a list of kinds on the graph; the level on each link |
| Set by | whoever runs the reading; the submission shows it | the operator, on the Hub tab | the operator, on the Hub tab |
| Views, thread, agent | follow at once, unchanged | each read must join the list: 28 views, the mission's, five read operations | follow, unchanged |
| Paths to the tables | follow at the next computation, as after any reading | need the join too | must be computed again |
| Read time | none | a little on every read of links | none |
| Removed by | reading again without the setting | clearing the mark | clearing the mark; every link of the kind is written again |
| Touches | the readers, one shared rule | every view | the kernel: level rule, contract, mass rewrite |
| Weak point | needs a new reading | a view that forgets the join is silently wrong | the heaviest, and a new thing in the kernel |

A contrary evidence on each link, possible today, is not a fourth way: it makes a contradiction to arbitrate of every
link, and each one needs a review.

## The change view

With A, the first reading with the setting shows the links of the kind as changed (asserted to hypothesis), and the
reading without it shows them back. This is true and useful, but long: the change view should give one line per kind
with its number. To check when building.

## A link a person confirmed

It keeps its level in A and C: human evidence outranks the reader's. B would have to repeat that rule in every view.

## Simpler alternative

Say it only on the Hub tab, in the row of the graph (« liens “hérite de” douteux »). Almost free, but the views and the
agent go on asserting the links: it warns, it does not protect.

## Recommendation

A. No change of the kernel, of the ontology or of a view. The mark lives where the mistake was made and goes away with
the reading that corrects it. The setting is recorded with the other settings of the reading
(docs/HUB-TAB-BRIEF.md, section 3), so that the Hub tab can say it in the row of the graph. C only becomes worth its cost
if a doubt must be shown at a moment when nobody can read the code again.
