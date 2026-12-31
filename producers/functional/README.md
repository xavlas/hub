# @kanopai/producer-functional

The generic CLI of the functional producer of the pilot (`docs/PILOT-BRIEF.md` section 2). The producer
itself is an **agent run**, not a parser: an agent reads a specification document (a SPEC), resolves every name it
cites through the MCP (`search_existing`, `find_elements`, `get_element`), and writes a delta file for graph
`functional/<app>` (`catalog/functional/1.0.0.yaml`). This CLI only checks and submits that file, as principal
`functional-pilot` on behalf of the person who ran the agent.

## Commands

```sh
KANOPAI_API_KEY=dev-functional-key ON_BEHALF_OF=operator \
  node producers/functional/src/main.ts validate producers/functional/runs/SPEC600.ndjson
KANOPAI_API_KEY=dev-functional-key ON_BEHALF_OF=operator DIFF_FILE=/tmp/SPEC600.diff.json \
  node producers/functional/src/main.ts submit producers/functional/runs/SPEC600.ndjson
```

- `validate` counts the delta (nodes and links by type, links by target graph, declared gaps, evidence by family
  and target), then runs `validate_delta`, which creates nothing, and prints errors with their line in the file,
  warnings, unknown anchors, link endpoints that do not exist, and the effective family of each evidence (a
  `document` evidence that does not target the document node is downgraded to `inference`).
- `submit` validates first and stops on any error. It then opens a submission, appends the items in chunks
  (`seq` from 0, a resent `seq` is a no-op), closes it, polls `get_submission` until it is applied or waits for
  review, and prints the diff: totals, counts by type and class, introduced statuses, gaps, link states and breaks
  elsewhere, probable duplicates, completeness, and the `diff_hash` that a reviewer approves with
  `review_submission`.

The delta file is NDJSON: the first line is `{"header": SubmissionHeader}`, then one `DeltaItem` per line, as for
`producers/database` and `producers/data-access`. It is the record of the run and can be submitted again.

| Variable | Default | Meaning |
|---|---|---|
| `KANOPAI_MCP_URL` | `http://localhost:3000/mcp` | MCP endpoint |
| `KANOPAI_API_KEY` | none (required) | the producer's key (`dev-functional-key` in the dev compose) |
| `ON_BEHALF_OF` | none | person recorded in the origin; overrides `header.on_behalf_of` (must be in the principal's `acts_for`) |
| `CHUNK_SIZE` | 5000 | items per append (at most 5,000) |
| `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS` | 3600, 5 | how long and how often to poll the instruction |
| `DIFF_FILE` | none | write the final submission and its full diff as JSON |

Exit codes: `0` valid or applied, `2` validation errors (or instructed `invalid`), `3` pending_review, `4` delta file
unreadable, `1` anything else.

## Confidentiality

Delta files written from client documents hold their text (requirements, citations). Keep them in
`producers/functional/runs/`, which is git-ignored, or in a scratch directory; never commit them.

## Tests

`pnpm test:unit` drives the CLI against a fake MCP server (`test/fake-mcp.ts`) and checks that the sample delta of
the tests passes the kernel's item validation against the published ontology. Measurements of the pilot run:
`docs/measurements/pilot-functional.md`.

## The writer of one journey (`journey`)

Business rules read from the code are written journey by journey (`skills/kanopai-write`). The agent writes
a description file of the journey (JSON: lanes, steps with what realizes them and their flows, rules with their
condition, effect, implementing method and the `path:line` of the condition), then:

```sh
KANOPAI_API_KEY=<the agent key> ON_BEHALF_OF=<consultant id> \
  node producers/functional/src/main.ts journey runs/create-an-order.json
```

`journey` reads the hub first (read calls only): the versions of `functional/<app>` and `process/<app>`, the rules each
cited method already implements and the line their `code_implements` evidence cites, and the last writer of every
element of the process. It then writes two pure deltas to `OUT_DIR` (default `producers/functional/runs/journeys/<process>/`):
`<process>.functional.ndjson` (rules, `code_implements` from their method, `uses_data`) and `<process>.process.ndjson`
(the process, lanes, steps, flows, `ui_realizes`, `engine_realizes`, `implemented_by`, and `realizes` from each rule to
its task; a gateway or an event is implemented by the method of its rule). Submit them in that order with `submit`.

- Bounded to one process: every process item has a key of that process; nothing is removed. Elements of the process
  the hub holds and the description lacks are reported as stale.
- Never restates an element whose last writer is another tool or a person (the report lists them); it still links to
  them.
- Rule keys are deterministic: `rule:{norm(Class.method)}:{norm(title)}`, unless the method already implements a rule
  whose evidence cites the same line or whose title is the same: that key is reused, so a second pass restates the
  rule instead of creating a twin. A rule of the same method within 12 lines with another title is reported, not merged.
- A graph at `functional@1.0.0` keeps its version: condition and effect are left out, with a warning (migrate it to
  `functional@1.1.0` by a reviewed replace submission to keep them). A method the technical graph lacks becomes an
  `unresolved_reference` gap (`expected_kind: method`).

The example on the toy application is `docs/examples/journey-create-order.json` (in the field zip too).
