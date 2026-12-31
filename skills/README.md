# KanopAI skills

Agent skills in the SKILL.md standard (a folder with a `SKILL.md`: frontmatter `name` and `description`, then the body,
and optionally a `references/` folder read only when the skill says so). They are generic: they explain how KanopAI
works and what to do with it, and contain nothing about a particular client. They are read by Claude Code, Codex and
Cursor alike. The zip ships this folder as `skills/`.

There are seven skills of the hub and the survey. Each one holds what the agent needs to work a request out, not a
procedure per request: the hub's own answers (`describe_contract`, `get_ontology`, the hints of a refusal) win over a
skill, the code wins over a document, the consultant wins over both.

| Skill | Read it when |
|---|---|
| `kanopai` | The hub is involved and no other skill obviously fits: what it holds, what it cannot know, what a status, a level, a gap or the queue means, why a call was refused, which operation comes next, how to work out a request nothing was prepared for. |
| `kanopai-survey` | Before KanopAI is installed, with the code only: the macro application, its applications, libraries and infrastructure, the links between them, a verdict per technology and an estimate. Its folder is self-sufficient and can be sent alone; in the hub's mission folder it reads the fiche first, lists every file dropped there and writes to `mission/survey/`; its `applications.json` is the input of the set-up. |
| `kanopai-install` | The hub must be installed, set up from the survey's list, loaded part by part, kept running (keys, backups, a newer package, a re-read, a Windows workstation without administrator rights), or a load stopped. |
| `kanopai-read` | The hub does not read something: choose and tune a reader, adapt it, bridge a language, write a small reader or a delta, reuse the client's own tool, keep corrections across a re-read, measure what was read, declare a gap. |
| `kanopai-ontology` | The hub has no type for what is to be stored: decide whether an attribute or a note is enough, design a small ontology that lasts, take it through the proposal and the decision. |
| `kanopai-view` | A question on the hub will come back and deserves a stored view, or a view hits a limit. |
| `kanopai-write` | Knowledge goes into the hub: business rules read from the code, processes and journeys, what a document or an expert said, a workshop, the second pass on the queue, what became stale after a re-read. |
| `kanopai-answer` | A question about the client's system: where the logic is, what changes if something changes, the path from a screen to the tables, one application or the whole platform (`view:parts_map`), how complete the hub is, and the deliverable. Read-only on the hub. |

Normally the agent opens `kanopai` first, then the skill of the case. A reference file is opened only when its skill
says so.

## The kit folder

`skills/_kit/` is not a skill (a name starting with `_` is never installed as one). It holds three files:

| File | Use |
|---|---|
| `AGENT.md` | The agent's instructions, at most 120 lines: the one rule of evidence, how to work a request out, what it does alone and what it asks first, where it writes. `kanopai skills install` writes it between `<!-- kanopai:begin -->` and `<!-- kanopai:end -->` in the project's `CLAUDE.md` and `AGENTS.md`, replacing only that section on a reinstall. |
| `KANOPAI-MANQUES.md` | The template of the gaps file. |
| `JOURNAL-TERRAIN.md` | The template of the field journal: one entry per adaptation made on site, and the inventory of what stays with the client and what goes back to the product. |

Until version 1.0, every gap met on site is written in `KANOPAI-MANQUES.md` (in French, technical terms in English): the
need, the case, what the hub does today, what is missing, a proposal, an acceptance test on a synthetic example, the
workaround, a priority. The consultant's agent checks each entry against the anonymisation rule at the top of the file
(the client's names, its applications', teams' and business terms, real paths and copied code are forbidden) before
anything goes back to the product team.

## Install

From the zip, into the project where the agent works, by default the hub's mission folder `mission/` (created by the
first `kanopai start`, laid out the same in every mission: the fiche, the code, the client's documents, the survey's
output, the deliverables):

```sh
kanopai skills install mission          # every skill into mission/.claude/skills, the instructions into CLAUDE.md and AGENTS.md
kanopai skills install <project>        # the same into any other folder
```

The command also declares the hub in `<project>/.mcp.json` (the key is read from `KANOPAI_API_KEY`, never written) and
merges two Claude Code hooks into `.claude/settings.local.json`. `kanopai skills uninstall <project>` puts all of it back.

Without the launcher, copy the folders by hand: `skills/<name>` to `<project>/.claude/skills/<name>` (not `_kit`), and the
text of `skills/_kit/AGENT.md` into the project's `CLAUDE.md`.

## What belongs in the project, not here

These skills are the same on every engagement. What is specific to a client (its vocabulary, its code layout, its
conventions, its processes) goes in the project's own notes or `CLAUDE.md` and, if it must be a skill, in the project's own
`.claude/skills`, never in this folder and never in the KanopAI repository. The text of client documents does not leave the
client's machine.
