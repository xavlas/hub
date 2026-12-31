# Process gateways brief: a gateway or an event realised by the code, written by the second pass

Decided by the product owner on 2026-10-22, on the demo hub (`v0.20`), by questions. The finding: the gateway
« Is payment term preauthorized? » of `process/ofbiz-order` stays `hypothesis` although its decision is plain in the
code (`CheckOutHelper.processPayment`, the test `if (UtilValidate.isNotEmpty(onlinePaymentPrefs))` around line 1183:
online payment methods are authorised by `authOrderPayments`, otherwise the order stays « Created »). The agent that
wrote the service map found it and wrote it in the gateway's description, but `process@1.1.0` gave it no link to
declare it: `implemented_by` (code to step) targets a `task` only, and `engine_realizes` (a service to a step) a `task`
or a `gateway`. Its evidence are documents cited by path, counted as inference without a functional graph. A second
agentic pass cannot settle it either: no principal may write a `process` graph with `code` evidence (`process` declares
`document` and `inference` only; `agent`, which declares `code`, does not write `process/*`). "If we have the
information, we must be able to record it."

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | **`process@1.2.0`** enriching 1.1.0: `implemented_by` (source unchanged: `technical/@code`, `database/@program`, `unresolved_reference`) and `engine_realizes` (source unchanged) target `task`, `gateway` and `event`; nothing else changes (lanes stay actors a person confirms; `ui_realizes` stays on tasks). Draft, catalog file `catalog/process/1.2.0.yaml`, proposal 19 in `docs/proposals/README.md`, loader and catalog tests; the version is the latest for a new `process` graph. | A gateway is a condition in a method; an end event is a state change in the code (« Rejected »). |
| 2 | **The realisation rule** (`server/src/core/meta.ts`, decision 24.1 and 25.1) applies to a gateway and an event as it applies to a task: realised (`realized`) when a realising link is `asserted` or better, `realized_unverified` when every realising link is a hypothesis; the queue's triage and texts follow (a gateway or event realised and verified leaves the queue). Tests. | The same rule for every step the code can realise. |
| 3 | **The principal `agent` writes `process/*`** (`compose/config/principals.yaml` and the zip's `config/principals.yaml`, with its test): the second pass links a gateway or an event to its method with `code` evidence citing the file and the line of the condition, the link then `asserted`. | The pass that finds the code must be able to record it. |
| 4 | **Skills**: `skills/kanopai-process` (a gateway or an event is linked to the method or the service that takes the decision or changes the state, with the condition's file and line; write `process@1.2.0`) and `skills/kanopai-resolve` (the family of the process nodes: for a gateway or an event, find the condition or the state change in the code, then submit the link `implemented_by` or `engine_realizes` with `code` evidence as the principal `agent`; a lane or the process node is not code: a verdict `unresolvable` whose note says what a person must confirm). The demo's `demo/ofbiz/process/order-to-cash.ndjson` moves to `process@1.2.0` (header only, since the hub starts the graph fresh) and its README says so. | The first run and the second pass both know the case. |
| 5 | Models: one Opus agent (effort high) for decisions 1 to 4; decisions in `docs/DECISIONS.md` part 26. The orchestrator rebuilds the zip, recreates the demo hub, plays the second pass with the prompt the queue's button copies, on the family « Éléments de processus non réalisés » only (6 gateways, 3 events, 5 lanes, 1 process; one Sonnet sub-agent), checks the queue, the process page and the « Passes d'agent » panel in the browser, sends the screenshots, writes `docs/MVP-STATUS.md` section 23 and the measurements. | Budget; the second pass has never been played on a hub. |

## What done means

- `process@1.2.0`, the rule, the principal and the skills with their tests; `pnpm lint` and `pnpm test:unit` green.
- On the reloaded demo hub, after the pass: the gateways whose decision the code takes are `asserted` (realised and
  verified), with their method and the condition's line in « Réalisé par »; the events likewise where the code changes
  the state; the lanes and the process come back as questions for a person with the agent's note; the « Passes
  d'agent » panel shows the pass, its family and its report.
