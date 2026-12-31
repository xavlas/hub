# Mission fiche

Five minutes to fill in, in your own words and in your own language, before you start the survey. The agent reads this
file first and asks you only what it leaves open. A heading left empty takes the default written under it. This file
stays on this machine.

## 1. The code

Which repositories are in `code/` or listed in `code/repositories.txt`, and which ones are missing (deployment,
front, batch, database scripts)?

Default: what is in `code/` and `code/repositories.txt` is all the code.

-

## 2. What runs in production

What runs in production today, and how is it deployed (which pipeline, script or manifests)?

Default: the agent takes the way of deploying it finds in the code.

-

## 3. The documents

Which documents did you put in `docs/`, `database/`, `workshops/` and `misc/`, and which ones still exist elsewhere
(architecture, list of services, wiki export)? Is there an architecture document that names the parts of a large
application? Put it in `docs/architecture/`.

Default: the agent uses the code, and lists the documents it finds without reading them.

-

## 4. The expected deliverable

Which deliverable does the mission expect first, for whom, and for what use (impact analysis, documentation of
journeys, map of applications, modernisation plan)? By when?

Default: a map of the applications and the chain from screen to table.

-

## 5. The scope, and what must not be opened

Which parts are in scope? Which folders or files must never be opened (personal data, contracts, secrets)?

Default: everything is in scope, nothing is forbidden.

-

## 6. The databases

Which databases, and who holds the table and procedure scripts (DDL)? Put the ones you have in `database/`.

Default: the scripts found in the repositories and in `database/`; what is missing becomes a question.

-

## 7. This machine

The operating system, the memory, the free disk, and whether the agent may run parallel sub-agents.

Default: this machine as it is, sub-agents if the agent has them.

-
