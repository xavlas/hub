# @kanopai/demo-ofbiz-services

Demo-only reader of the **services of an OFBiz checkout**: it writes `transaction_engine/<application>` in
`transaction_engine@1.0.0`, one graph per application (`docs/OFBIZ-DEMO-BRIEF.md`, decision 4). It lives under `demo/`,
so it never enters the field zip (the zip packages `app/producers/<dir>` from an explicit list), and it touches no field
producer: it uses their libraries (`@kanopai/producer-database` for the MCP client and the chunked submission,
`@kanopai/producer-data-access/hub` for the technical index, `@kanopai/producer-web-ui` for the revision and the Java
reader in the tests, `@kanopai/producer-transaction-engine` for the XML reader).

## What it reads

For every component of the application (`applications/<name>/ofbiz-component.xml`):

- the `service-resource type="model"` files: each `<service>` is a **transaction** (key `transaction:<service name>`,
  `code` the name, `class` `<location>::<invoke>` or the engine when there is no location, attributes `engine`, `auth`,
  `use_transaction`, `description`, `location`, `invoke`, `entities`, `invokes`, `component`, `declared_in`, `line`) with
  **one step** `step:<service>/invoke`;
- in that step, a **check** per `<permission-service>`, per `<required-permissions><check-permission>` and per
  `<implements>` (the implemented service is the check's `class`);
- the `service-resource type="eca"` files: each `<action>` of a rule whose trigger is this service is an **action**
  (`class` and `operation` the action service; attributes `event`, `mode`, `conditions` as text, `run_on_error`,
  `run_as_user`, `persist`), and a **next_step** goes from the trigger's step to the action service's step when that
  service is in the graph (its `condition` attribute says `<event> <mode> when <conditions>`); otherwise only the
  action's code names the target service;
- `auto-attributes entity-name` and `default-entity-name` are kept as the attribute `entities` of the transaction (the
  data-access package reads them); the services an `engine="group"` service invokes are the attribute `invokes`.

Every item carries tool evidence that cites `path:line`. The rules of an ECA are attached to the graph of the component
that **defines the trigger service**, wherever the rule is declared (36 of the 316 rules of the checkout are declared in
another component than their trigger): the run of a component therefore reads the ECA files of every component, and the
rules whose trigger belongs to another graph are counted, not written.

## The code of a service

| Engine | Code link |
|---|---|
| `java` | `code_implements` from the **technical class** named by `location` (found by the `src/main/java` path of a component, then in `TECHNICAL_GRAPH`); the method is the link attributes `method` and `method_key` (the technical method node when found). A class absent from the repository or from the technical graph is an `unresolved_reference` and the link a declared gap. |
| `groovy` | a script is a file, the ontology links classes: a Groovy class with the script's name is linked (`code_implements`); a script of defs stays a gap `unsupported_format` (counted apart as `groovy_script_service`) with the script path as the attribute `script_file` of the service and of its link; `unresolved_target` when the technical graph has no node for the script. |
| `entity-auto`, `group`, `simple`, `interface`, `http`, `jms`... | no link: counted by engine in the log (`code: no code link: engine ...`). |

`beans_are_implemented` (transaction_engine@1.0.0) therefore reports violations for the services without a code link and
for steps, checks and actions: it is expected here, as with the synthetic registry of the field producer.

## Running it

From the repository root, against a hub that has `technical/ofbiz` and the anchors of the load package
(`demo/ofbiz/load`):

```sh
APP=ofbiz-order KANOPAI_MCP_URL=http://localhost:3000/mcp KANOPAI_API_KEY=<transaction-engine key> \
  CODEBASE=codebases/ofbiz TECHNICAL_GRAPH=technical/ofbiz \
  node demo/ofbiz/services/src/main.ts run
```

`parse` writes the delta and prints counts (dry run, reads the technical graph), `submit [delta]` submits a delta and
waits for its instruction, `run` does both. Exit codes are those of the field producers (0 applied, 3 pending review,
4 unreadable input, 5 anchors missing, 1 anything else).

| Variable | Default | Meaning |
|---|---|---|
| `APP` | required | application anchor slug, graph `transaction_engine/<APP>`. `ofbiz-framework` is every component of `framework/`; `ofbiz-<name>` the component `<name>` |
| `COMPONENTS` | the ones `APP` stands for | component names, comma separated (`commonext,securityext,datamodel` into `ofbiz-framework`, for instance) |
| `REPO` | `ofbiz` | repository anchor (`repository:<REPO>`) |
| `CODEBASE` | `codebases/ofbiz` | the OFBiz checkout |
| `TECHNICAL_GRAPH` | `technical/ofbiz` | where the classes are resolved |
| `KANOPAI_MCP_URL`, `KANOPAI_API_KEY`, `ON_BEHALF_OF`, `WORKDIR`, `DELTA_FILE`, `CHUNK_SIZE`, `ANCHOR_WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS` | as the other producers | |

The log counts what was read and what was not: services by engine, checks by kind, ECA rules (in the repository, on
these services, on services of another component, on no known service) and actions (to a service of the graph, named
only), `next_step` links, and the code resolution by outcome.

## Not read

`service-resource type="group"` and `type="mca"`, entity ECAs, the bodies of the services (Java, Groovy and minilang are
linked or counted, not read: a service called from code is not a link), the parameters (`attribute`, `override`),
`condition-service` targets, and `<service>` elements without a name. A service name defined twice in the components of
a run keeps its **first** definition (document order, components sorted by directory); the others are counted
(`duplicate names dropped`).

## Tests

`pnpm exec vitest run --project unit demo/ofbiz/services`: the toy component `fixtures/toy-ofbiz/applications/toy/`
(eight services of four engines, three ECA rules), the kinds, checks, ECA actions and `next_step`, the Groovy gap, the
whole delta validated by the kernel (`checkDelta` of the web-ui tests), several components in a temp checkout, and the CLI
against a fake MCP server (`producers/web-ui/test/fake-mcp.ts`).
