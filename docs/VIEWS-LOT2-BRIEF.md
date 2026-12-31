# Views, lot 2: the agent's side

Follows `docs/VIEWS-BRIEF.md` (decisions 5, 6, 8, 16, 17; sections 6, 7, 8.3, 8.8, 8.10) and `docs/AGENTIC-BRIEF.md` 8.9.

## In one sentence

A consultant asks their agent for a view; the agent supplies the rows, the hub draws them in one of a few finished
forms; the agent tries its query before it submits it.

## Decisions

1. **The columns say the form.** A stored view whose rows carry the documented columns of a form is drawn by that form,
   whatever its name; the frontend holds no name of a view for it. The `view` ontology does not change: a new value of
   `presentation` would need a new version of it, and the graph `views` stays in the version it was created with, so the
   hubs already installed could not take it without a change of the kernel. Views stored today keep their drawing.
2. **One view, one optional parameter.** A form that starts from a choice reads the same view twice: without the
   parameter, rows of layer `choice` list what can be opened; with it, the rows of that choice. No second view to name.
3. **The inverse view is an ordinary stored view**, `view:screen_reach`, "Ce que touche un écran ou un traitement". It
   follows the rules of `view:table_use` read the other way: a shared program is set apart, a hypothesis stays visible,
   an absence is what the hub sees, conditions are not read. A table is in the domain of the code that touches it.
4. **The trial extends `run_view`**, no new operation: a draft in place of a view's key, the same plan checks, time and
   row limits, nothing stored. A key that only reads gets no wider reading from it.
5. **The extensions folder is not built.** Half a page and one question to the product owner first.

## What done means

- For every screen, job and entry point S and every table T of a real hub: S touches T here if and only if T shows S in
  `view:table_use`, with the same certainty, access and path.
- A view an agent wrote under another name, with the same columns, opens in the same drawing.
- A draft is tried, refused with a message that says what to change, then accepted, without anything stored.
- The skill, played alone on a test hub, gives the inverse view again.

## The added pages: proposal, not built

**When.** Only when no finished form can show what the consultant asks for. Until lot 2 is used on site, nothing says how
often that happens.

**How it works.** The agent writes one folder, `extensions/<name>/`, with an `index.html` and what it needs. The hub
serves it; the tower adds its title under « Vues », « Pages ajoutées à ce hub », and shows it inside its own frame. No
rebuild; the folder moves with the hub at an update, like `mission/`.

**What a page may do.** What the person looking at it may do (decision 16), and no more. The page is closed in a
sandboxed frame: it never holds the key and cannot call the network. It asks the tower, and the tower calls the hub with
the person's key. A read goes through; a call that writes or approves shows the person what it is about to do, and waits
for their click.

**Who approves it.** The holder of the operator key, in the Hub tab, for the exact content of the folder. A page that
changes is off again until it is approved again. Without this step, an agent could write a page that approves its own
submissions the day the operator opens it.

**Risks.** A page can show a wrong number with the look of the hub: the frame says « page ajoutée », its author and its
date. A page can break at an update: the calls it may make are few and documented. The code is not reviewed line by line
by a consultant: this is why the sandbox, and not the review, is the protection.

**The simplest version.** One `index.html` per page, reading only (`run_view`, `get_element`, `find_elements`), approved in
the Hub tab. No call that writes: decision 16 is then half built, and the other half waits for a page that needs it.

**Cost.** The server serves a folder and keeps the approved content's fingerprint; the tower gets a frame, a list and a
button; the skill gets a starting page. No change to the kernel, the ontologies or the data.

**Recommendation.** Install lot 2 without the pages, use it on a real question, and build the simplest version at the
first request no finished form can answer.
