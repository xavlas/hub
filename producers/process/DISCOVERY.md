# Discovery run: the prompt for the process discovery agent

This is the prompt an orchestrator gives the agent that discovers a process graph (`docs/PROCESS-BRIEF.md`). It carries
the rules that must hold at discovery, because the graph is `replace: graph`: whatever a delta fixes afterwards, the
next run undoes unless the run itself gets it right. Keep the client's own text (task names, SPEC excerpts) out of this
file; it goes in the git-ignored delta.

## Task

You are the discovery agent of the process producer. Read the code and the specifications the orchestrator names, resolve
every functional, technical and database name through the MCP (`search_existing` before creating anything), and write one
delta file `producers/process/runs/<name>.ndjson` for graph `process/<application>` (`catalog/process/1.2.0.yaml`, the latest version).
Everything you read from documents enters at `hypothesis`; a step nobody can source is a declared gap. Then run
`node producers/process/src/main.ts validate <file>` until it has no errors, and read its warnings.

## Header

The first line is the header with `graph`, `ontology: process@1.2.0` (or the version of an existing graph), `title`, `scope`, `replace_scope: "graph"`, the
`tool` and a **perimeter**, which `validate` requires:

- `covers`: what this run read, as a sentence (documents with sections, executables, the workshop it relies on);
- `excludes`: a list of what it left out (empty if nothing);
- `depth`: how far it went (lanes, tasks, events, gateways, flows, links to other layers);
- `coverage`: `complete` only if nothing relevant to `covers` is missing, otherwise `partial`.

## Language

`CLIENT_LANGUAGE` (the environment; default `fr`, the language of pilot) is the client's language.

- In the client's language: every `title`, every `description`, the texts of notes and of gap explanations, and the
  header title and perimeter text meant for the client.
- In English: natural keys (`task:settlement-stock-order/book-settlement`), node and link types, attribute names, enum
  values, `process` attributes, tool names, code identifiers and file names.
- A task is `task:<process>/<local id>` (English id) with a title in the client's language ("Valider la commande"
  for `fr`). Do not translate the title back to English to match the key, and do not leave a title in English on a French
  run: `validate` warns about it, and a later delta alone would not last, since the next discovery replaces the graph.
- When you update an existing graph, read its current titles (`find_elements`) and keep them, in the client's language.
