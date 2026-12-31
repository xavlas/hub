# @kanopai/producer-transaction-engine

The deterministic reader of the transactions a transaction engine is configured with in Spring XML
(`docs/FIELD-BRIEF.md`, decision 3): transactions, their ordered steps, the checks (the business rules that accept or
refuse a request) and the actions of each step, the Java classes that implement them and those they refer to, and the
Java code that runs each transaction. It submits a `transaction_engine@1.0.0` graph
(`catalog/transaction_engine/1.0.0.yaml`), replaced as a whole on every run. CodeGraph 1.6.2 reads no XML: none of
this is in the technical graph. Principal of the field zip: `transaction-engine` (tool, `[tool, inference]`).

## Commands

```sh
node producers/transaction-engine/src/main.ts parse [delta.ndjson]   # read, resolve the classes through the MCP (reads only), write the delta
node producers/transaction-engine/src/main.ts submit [delta.ndjson]  # open, append in chunks, close, poll, print the diff
node producers/transaction-engine/src/main.ts run [delta.ndjson]     # parse, then submit
kanopai producer transaction-engine parse                            # the same from the field zip
```

| Variable | Default | Meaning |
|---|---|---|
| `APP`, `REPO` | required, `APP` | scope anchors; graph `transaction_engine/<APP>` |
| `CODEBASE` | `/codebase` | repository root |
| `EXCLUDE_DIRS` | `node_modules,target,build,dist,.git,.codegraph` | directories not read: a bare name matches a directory of that name at any depth, and a path with a `/` (`src/test`) matches that run of directories at any depth, like the CodeGraph producer's `SUBMIT_EXCLUDE_DIRS`. `SUBMIT_EXCLUDE_DIRS` (the hub's exclusions, `KANOPAI_SUBMIT_EXCLUDE_DIRS` of `config/kanopai.env`, passed by the launcher) is added to it, never instead |
| `TX_PROFILE` | none (the defaults below) | path of a JSON profile |
| `TECHNICAL_GRAPH` | `technical/<APP>` | graph the classes are resolved in; it must exist |
| `WORKDIR`, `DELTA_FILE` | OS temp dir, `WORKDIR/transaction-engine-<APP>.ndjson` | where the delta is written |
| `KANOPAI_MCP_URL`, `KANOPAI_API_KEY`, `CHUNK_SIZE`, `ON_BEHALF_OF`, `ANCHOR_WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS` | as in the other producers | |

Exit codes: `0` parsed or applied, `3` pending_review, `4` codebase, technical graph, profile or delta file
unreadable, `5` anchors missing, `1` anything else.

## The profile

Every engine names things its own way. The reader decides the kind of a bean by **the list that holds it** (a bean
in a `steps` list is a step), else by **its class** (a fully qualified name of the profile, or a simple name ending
with one of its suffixes). The defaults:

```json
{ "transaction": { "classes": [], "class_suffixes": ["Transaction"], "lists": [] },
  "step":   { "classes": [], "class_suffixes": ["Step"], "lists": ["steps"] },
  "check":  { "classes": [], "class_suffixes": ["Check", "Validator", "Control", "Rule"], "lists": ["checks", "validators", "controls", "rules"] },
  "action": { "classes": [], "class_suffixes": ["Action", "Command"], "lists": ["actions", "commands"] },
  "code_property": "code", "name_properties": ["name", "label", "description", "title"],
  "message_property": "message", "operation_property": "operation",
  "transition_properties": ["next", "onSuccess", "onFailure", "onError"],
  "engine_calls": ["execute", "run", "start", "getBean", "process"] }
```

### Profile v2: prefixes, wrappers, direct steps, transition lists, scripts, planned actions

Four additions describe engines whose transactions hold wrapper beans and order their steps by dependencies
(`docs/FIELD-ADAPT-BRIEF.md`, decision 2). The defaults leave them off, so a version 1 profile reads as before.

| Field | Meaning |
|---|---|
| `<kind>.class_prefixes` | simple class name prefixes of a kind, next to `classes` and `class_suffixes` (`"check": {"class_prefixes": ["Verify"]}`) |
| `wrapper` | `{list, property, key_property, dependencies_property, flag_properties}`: the `list` property of a transaction holds wrapper beans (inline or by reference); the `property` of a wrapper holds the real step (an inner bean or a reference). `key_property` defaults to `key`, `dependencies_property` to none, `flag_properties` to `[]` |
| `transition_lists` | names of list properties, on a wrapper or on a step, whose items are the keys (or bean ids) of the steps that come before: each of them gets a `next_step` link to this step |
| `planned_actions` | `{file, map_property, class_prefixes}`: a registry XML (path relative to `CODEBASE`) whose map of code to class is read into `action` nodes of kind `planned` (see below). `map_property` is the `name` of the `<property>` that holds the map, or the `id` of a `<map>` or standalone `<util:map>`; it defaults to the first `util:map` or `map` of the file, `class_prefixes` to none (every entry kept) |
| `script` | what marks a step as running a script: `classes`, `class_prefixes`, `class_suffixes` and `properties` (defaults: prefixes `Groovy` and `Script`, suffix `Script`, properties `script`, `scriptFile`, `scriptPath`) |

What the wrapper does:

- The wrapper is not a node. The step it holds is a `step` whatever its class, and the transaction gets one `has_step`
  per wrapper, with the position of the wrapper in the list as `order`.
- **Key.** A step declared inside a wrapper is keyed by its transaction and the wrapper's key
  (`step:refundOrderTransaction/CHECK_ORDER`; characters outside `A-Za-z0-9_.$#-` become `_`; a wrapper without a key
  falls back to the class name, with `~n`). A step that the wrapper holds by reference keeps its bean id, since it can
  be shared by several transactions.
- **Order.** With a `dependencies_property`, the order of a transaction comes from the dependency lists only (the
  steps named in the wrapper's list precede it) and the list order is not a transition; without one, consecutive
  wrappers give consecutive `next_step` links as for a plain list. A key that names no step of the transaction is
  counted in `ignored` (`transition_to_an_unknown_step`), never invented.
- **Attributes.** The wrapper's key becomes the attribute `wrapper_key` of the step; each `flag_properties` entry becomes
  an attribute named in snake case (`mustRun` gives `must_run`), `true` and `false` as booleans, another text as text.
  A step marked as running a script gets `script: true`. A step shared by reference takes the key and flags of the
  first wrapper that holds it. These attributes are free enrichment of the kernel; `transaction_engine@1.0.0` is
  unchanged.
- **Script.** A step is marked when its class, or one of its properties, or the class or properties of one of its
  checks and actions (the beans of its kind lists) matches the `script` rule.
- **Direct steps.** An item of the wrapper list that lacks the wrapper's `property` is the step itself: kind `step`,
  order from its position in the list, counted as `direct_steps` in the `beans` line. Its key is its `id`, else its
  `key_property`, else its first name property, else its class name; its dependency list and its flags are read on the
  step. `wrapper_key` is set only when it has a `key_property`.
- A class that no rule names (and no list holds) stays a bean "of no kind", counted in the `beans` line of the log.

A wrapper example (`fixtures/toy-webapp/src/main/resources/engine/wrapper/refund-transactions.xml`, with the profile
`fixtures/toy-webapp/tx-profile-wrapper.json`):

```json
{ "check":  { "class_prefixes": ["Verify"], "lists": ["checks", "validators", "controls", "rules", "verifications"] },
  "action": { "lists": ["actions", "commands", "tasks"] },
  "wrapper": { "list": "stages", "property": "step", "key_property": "key",
               "dependencies_property": "dependsOn", "flag_properties": ["optional", "audited"] } }
```

```xml
<bean id="refundOrderTransaction" class="com.toyapp.engine.Transaction">
  <property name="stages"><list>
    <bean class="com.toyapp.engine.Stage">                         <!-- wrapper: no node -->
      <property name="key" value="CHECK_ORDER"/>
      <property name="audited" value="true"/>
      <property name="step"><bean class="com.toyapp.engine.Step">  <!-- step:refundOrderTransaction/CHECK_ORDER -->
        <property name="verifications"><list>
          <bean class="com.toyapp.engine.checks.VerifyOrderPaid"/> <!-- check, by the prefix Verify -->
        </list></property>
      </bean></property>
    </bean>
    <bean class="com.toyapp.engine.Stage">
      <property name="key" value="RESTOCK"/>
      <property name="dependsOn"><list><value>CHECK_ORDER</value></list></property>
      <property name="step"><bean class="com.toyapp.engine.Step"> ... </bean></property>
    </bean>
  </list></property>
</bean>
```

This gives `has_step` CHECK_ORDER (order 1) and RESTOCK (order 2), `next_step` from CHECK_ORDER to RESTOCK for
`transaction:refundOrderTransaction`, and on the first step the attributes `wrapper_key: "CHECK_ORDER"`,
`audited: true`. A step with `<property name="script" value="..."/>` carries `script: true`.

**Planned actions.** Some engines keep actions that no step holds: a registry map of code to class, run by batch jobs
after a transaction. With `"planned_actions": {"file": "src/main/resources/engine/planned/planned-actions.xml"}` each
`entry` of the map (`key` as attribute or `<key><value>`; the class as `value`, `<value>`, an inner `<bean class>`,
`value-ref` or `<ref bean>`) becomes `action:planned-actions/planned/<code>` with `kind: planned`, `code`, `class`,
`declared_in`, `line`, and a `code_implements` from the class (a gap when the technical graph lacks it). The catalog
wants an action held by a transaction or a step, so the actions hang under a synthetic step `planned` of a synthetic
transaction `planned-actions` (`synthetic: true`, no class). Entries without a code or class, or whose class lacks a
`class_prefixes` prefix, an unreadable file and a missing map are counted in `ignored`. The toy has a registry with
three entries (`fixtures/toy-webapp/src/main/resources/engine/planned/planned-actions.xml`).

`TX_PROFILE` overrides any field (a kind field by field). On site: open two or three transaction files of the
client, write the classes and list names they use in a profile kept with the project's skills (never in this
repository: it names the client's classes), run `parse`, and read the `ignored` and `beans` lines it prints (beans
"of no kind" that should have been steps or checks mean the profile misses a class or a list).

## What it reads, and the rules

| Source | What it becomes |
|---|---|
| Every `.xml` file whose root element is `beans` | its `bean` elements, inner beans included. A bean's class is its `class` attribute, else its parent bean's (`parent=`, followed across files). Abstract beans and beans of no kind are not nodes |
| A bean of kind transaction, step, check or action | a node keyed by bean id (`transaction:createOrderTransaction`); an inner bean by its owner and class (`check:validateOrderStep/AmountPositiveCheck`, `~n` for the n-th further one of the same class). Attributes: class, file, line, the first name property, the code (transaction), the message (check), the operation (action) |
| The list of steps of a transaction, of checks or actions of a step (`<list>`, `<set>`, `<array>`, a single `ref=`) | `has_step`, `has_check`, `has_action` with the 1-based `order`; consecutive steps give `next_step` (with the transactions where it holds); a transition property (`next`, `onError`...) gives `next_step` with its `condition` |
| A bean's class | `code_implements` from the technical class or interface |
| A property that refers to a bean of no kind (a service, a back-end client), or whose value is the qualified name of a class of the repository | `uses_code` to the class (with the property and bean names) |
| A string literal of a `.java` file equal to a transaction's bean id or code | `runs_transaction` from the innermost technical method holding it (else the class, else the file node); `tool` when the literal is the first argument of an engine call (`engine_calls`), `inference` otherwise (a constant, any other call) |

## Evidence and gaps

`run` (`tool`, `kanopai-tx:<run id>?rev=<commit or sha256:snapshot>`, asserted) for everything read in the XML and
for engine calls; `guess` (`inference`, hypothesis) for a literal found outside an engine call. The bean types resolve
`configuration` evidence: another producer that read a transaction can cite it.

A reference to a bean that no file declares is `unresolved:bean:<id>`; a class absent from the repository or from
the technical graph is `unresolved:class:<FQN>` (`external_dependency` for a framework class); the link to or from it
is a declared gap. A step order through an unresolved step is not written (counted).

## Limits

- Transactions defined in Java configuration (`@Bean`, `@Configuration`) or by annotations are not read.
- Property placeholders and SpEL expressions are kept as written; a transaction chosen at run time beyond a string
  literal is not found (a call site with a variable is missing, not invented).
- A bean of no kind that the profile should have named is silent except in the counts: read them.
- An inner bean's key holds an ordinal when its owner has several inner beans of the same class: inserting one before
  another shifts it (the same approximation as the technical graph's overloads).

## Tests

`pnpm test:unit`: the XML reader and the profile (`test/readers.test.ts`, with a profile that names an engine its own
way), the whole parse on `fixtures/toy-webapp` with its counts and keys asserted and the delta checked by the kernel
(`test/scan.test.ts`; it leaves out `engine/wrapper`), the profile v2 on the toy's wrapper-style graph with its own
profile (`test/wrapper.test.ts`: kinds, keys, `next_step` from dependencies, flags and `script` as attributes), the CLI against a fake MCP server (`test/cli.test.ts`). The helpers come from
`producers/web-ui/test` (the toy's technical graph, the kernel check, the fake hub).
