# Use case cards

Five questions a client asks about its system, with what a right answer holds and what it must say it does not know.
They are a yardstick for the consultant and for the agent, not a procedure: the agent works each request out from what the
hub holds (the skills explain how), and the answer is judged against the card.

For every card, the same rules apply to the answer:

- Each statement carries its source (a file and a line, a document, a person) and its level (established, supposed,
  contradicted, missing). What comes from the code or a document rather than from the hub is said so.
- A graph that was not loaded, a source that was not read, a result that was truncated is named. A silence is never
  presented as "nothing there".
- What a person must confirm (what a rule means for the business, a lane, a decision) is a hypothesis until a workshop
  or the consultant's recorded go.

---

## 1. A business rule changes

**The question.** « We must change this rule: where does it apply, and what must be changed or retested? »

**When it comes up.** A change request, a regulation, a defect that turns out to be a rule. It is the most frequent case,
asked on one application and on one or two journeys at a time.

**A right answer holds.**
- The rule found in the client's words, with the code that carries it (condition and effect) and where it is stated in a
  document, if one exists.
- What must be modified (the code that decides), and what is only reached and must be retested (callers, screens, entry
  points, journeys, tables), kept apart.
- A dependency diagram and a test list, each line with its source.
- The rules of the same journey that look alike or sit next to it.

**It must say it does not know.** A rule enforced in another application when the hub holds only this one; calls the
code readers left unresolved (reflection, configuration-driven injection, calls built from strings) on the path; a
journey step with no code; a rule whose business meaning nobody confirmed; the part of the code that was not read.

---

## 2. A vulnerability is published on a dependency

**The question.** « This library has a published advisory: where do we use it, in which version, and what must we
retest? »

**When it comes up.** A security notice, an audit finding. Often several applications at once.

**A right answer holds.**
- The files that import the library, in which application and in which version, with the build file or inventory that
  says the version.
- The path from those files up to entry points, screens and journeys, hence the retest list.
- What the advisory itself says, dated, brought by the client.

**It must say it does not know.** Whether the vulnerable function is really called (that is an analysis on top of the
hub, to be done on request); imports that could not be matched to a build coordinate (the match by package name is a
deduction, not a fact); libraries delivered as binaries with no source; every application whose build files were not
provided.

*What the hub does not hold today:* the dependencies are not an ontology of the catalog; the imports are in the code graph,
the versions and the advisory come from files the client brings. A draft ontology is in `docs/examples/ontology-drafts/`.

---

## 3. From the click to the data

**The question.** « When the user clicks here, what runs, and which tables are read and written? » and the reverse: « who
writes to this table? »

**When it comes up.** A new team member, a performance or data-quality problem, a migration, a change of schema.

**A right answer holds.**
- The chain from the screen or the entry point through the services and the data access to the tables, one step per line,
  each with its source and level, and a picture when it helps.
- For a table, the entry points, screens and jobs that write it first, then those that read it.
- Where the chain was followed across applications (a remote call matched to an entry point of another application).

**It must say it does not know.** A step where the chain breaks, and why (a handler not resolved, a call left unresolved,
SQL built at run time, a remote call whose target was not loaded); screens of a technology that is not read (the
components of a TypeScript front end); a table known by its name only, because no schema script was provided; queues,
jobs and other starts that are not read.

---

## 4. Documentation produced from the code

**The question.** « Describe this journey (or this application) for developers, for the business, for the run team. »

**When it comes up.** A handover, an audit, a new team, a project that has no documentation left.

**A right answer holds.**
- The steps of the journey in order, the screens and entry points that realise them, the rules with condition and effect,
  the data touched, the gaps and open questions, and the versions of the graphs it was taken from.
- Every statement with its source and level; what is read from the code is established, what it means for the business is
  a hypothesis until confirmed.
- A form fitted to its reader (a Markdown page, a standalone page with the process diagram).

**It must say it does not know.** What changed in the code since the graphs were loaded (after a re-read the hub says what
disappeared, not what was modified); steps nobody realised in code; rules not yet written; everything outside the
journey's perimeter.

---

## 5. Knowledge to rebuild

**The question.** « Which parts of the system are poorly documented and held by few people still here, and what do we do
first? »

**When it comes up.** Departures, retirements, an outsourcing, a transfer to another team.

**A right answer holds.**
- Per area of the code, what is documented and what is not, crossed with how many people still work there (counted from
  the history, by pseudonym, never by name).
- A priority and an action per area: document it from the code, or hold a workshop with the expert before they leave.
- The workshop questions for the first areas, with their support material.

**It must say it does not know.** Whether the history is usable (an archive without authors, a migration that lost them,
bulk commits); people who worked elsewhere in the same repository; anything that needs the data protection officer's
agreement before it is read.

*What the hub does not hold today:* contributions are not an ontology of the catalog and no reader of the history ships.
A draft ontology is in `docs/examples/ontology-drafts/`, and the pseudonym table stays with the client.
