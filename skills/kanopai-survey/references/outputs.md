# The outputs of the survey

Open this file when you write the outputs. Four files, in the folder the consultant chose (default
`./kanopai-survey/`; in a mission folder, its `survey/`), never inside a client repository. Documents in the consultant's language; keys, slugs and
enumerated values in English.

| File | Reader | Leaves the client? |
|---|---|---|
| `REPORT.md` | the consultant, the client's architects, the set-up of KanopAI | no |
| `applications.json` | the set-up of KanopAI (a program and an agent) | no |
| `inventory.txt` | the next run of the survey (reconciliation, comparison of two runs) | no |
| `SUMMARY.md` | the KanopAI product team | yes, after the consultant has read it |

A `client-documents/` folder beside them holds the architecture documents the consultant gave for a monolith (skill
section 7); in a mission folder they are in `mission/docs/architecture/` instead, and `mission-inventory.tsv` lists
every file of the folder (`references/mission-folder.md`). Neither is an output to send: documents never leave the
client, and only their references go into `applications.json`.

## 1. REPORT.md

Sections in this order; a section with nothing to say holds one line saying so.

1. **Scope and method**: date, revisions surveyed (commit or date per repository), pass (first or second), questions
   asked and answers, assumptions taken without an answer, time of each phase (from `date`) and tokens if you can
   see them.
2. **The macro application**: what it is in two sentences, its applications grouped by role; a Mermaid diagram when
   there are more than three applications and the links are known.
3. **Applications**: one table: slug, name, kind, repository and path, technologies, deployed, status, proof (file).
   Monoliths: their components below the table (name, paths, file count, where the name comes from: the document's
   reference, the code or the deep read; proposed or confirmed), then the share of the monolith's files that belongs
   to no component. Then the names **cited but absent**, apart, outside every count.
4. **Libraries**, then **infrastructure** (with the proof of each).
5. **Technologies and verdicts**: per technology, files counted, applications concerned, verdict, setting or reader
   needed, what is lost if it is not read.
6. **Links between applications**: per mechanism, how the code builds the address, the count in its unit (pairs,
   queues or topics, applications on a base), the call sites, two or three proofs.
7. **Data**: databases and schemas, which applications share one, where the DDL is (or that it is missing), stored
   procedures.
8. **Built and deployed**: differences between what is built and what is deployed (built but never deployed, deployed
   but not built here, names that differ between build, image and deployment).
9. **Discrepancies with the documentation**: per item, what the document says (document and section), what the code
   shows (the file that shows the contrary, or the search done: words, libraries, configuration, languages). A
   statement you could not confirm without that search is a question (section 11), "not found at this pass".
10. **What was not opened**: folders, repositories, applications counted but not read, and why.
11. **Questions left** for the consultant or the client, including every secret found in clear (file and key).
12. **Installation estimate and recommended order**: the table of the sum (one line per item, low, high, source:
    measured or judgement; `references/kanopai-reads.md` section 5), the total as the sum of the lines, tokens, what
    is left out and why, what would move it; then the order in which to load the applications (the one the mission
    needs first, then the most connected).
13. **Unexplained markers**: the files of the inventory that are attributed to nothing, with what you know of each.

Never copy a secret value (password, key, token, connection string with credentials): `<redacted>`.

## 2. applications.json

UTF-8, two-space indentation, keys in the order below, arrays sorted by `slug` (or by `file`, `id`), paths relative to
the repository root with forward slashes. The order and the sorting make two runs comparable with a plain diff.

```json
{
  "format": "kanopai-survey/1",
  "kanopai_version_described": "0.27",
  "surveyed_on": "2026-12-17",
  "pass": "first",
  "repositories": [{"id": "shop", "location": "/work/shop", "revision": "4f2a9c1", "git": true}],
  "macro_applications": [{"slug": "shop", "name": "Shop", "applications": ["order-service", "shop-web", "stock-sync"]}],
  "applications": [
    {
      "slug": "order-service",
      "name": "Order service",
      "kind": "service",
      "macro": "shop",
      "repository": "shop",
      "paths": ["order-service/"],
      "technologies": ["http-client", "java", "jpa"],
      "evidence": [
        {"file": "order-service/pom.xml", "kind": "build"},
        {"file": "deploy/order-service/deployment.yaml", "kind": "deployment"}
      ],
      "built": "yes",
      "deployed": "yes",
      "components": [],
      "status": "proposed",
      "aliases": ["orders-api"],
      "notes": ""
    },
    {
      "slug": "shop-web",
      "name": "Shop web front",
      "kind": "front",
      "macro": "shop",
      "repository": "shop",
      "paths": ["web/"],
      "technologies": ["angular", "http-client", "typescript"],
      "evidence": [{"file": "web/package.json", "kind": "build"}, {"file": "web/Dockerfile", "kind": "container"}],
      "built": "yes",
      "deployed": "unknown",
      "components": [],
      "status": "proposed",
      "aliases": [],
      "notes": "No deployment manifest found for the front."
    },
    {
      "slug": "stock-sync",
      "name": "Stock synchronisation",
      "kind": "batch",
      "macro": "shop",
      "repository": "shop",
      "paths": ["order-service/src/main/java/shop/stock/"],
      "technologies": ["java", "jpa"],
      "evidence": [{"file": "deploy/stock-sync/cronjob.yaml", "kind": "scheduler"}],
      "built": "yes",
      "deployed": "yes",
      "components": [],
      "status": "proposed",
      "aliases": [],
      "notes": "Same image as order-service, started with another command."
    }
  ],
  "libraries": [
    {
      "slug": "shop-common",
      "name": "Common model",
      "repository": "shop",
      "paths": ["common/"],
      "technologies": ["java"],
      "used_by": ["order-service"],
      "evidence": [{"file": "common/pom.xml", "kind": "build"}]
    }
  ],
  "infrastructure": [
    {
      "name": "PostgreSQL",
      "kind": "database",
      "client_code": false,
      "evidence": [{"file": "deploy/postgres/values.yaml", "kind": "deployment"}]
    }
  ],
  "cited_absent": [
    {
      "name": "Legacy invoicing",
      "cited_in": "wiki-export/architecture.md",
      "note": "Only the documentation names it; no code, no current deployment."
    }
  ],
  "unexplained_markers": [{"file": "tools/legacy/Dockerfile", "note": "Image of an old tool, no build or deployment refers to it."}],
  "technologies": [
    {
      "id": "angular",
      "files": 412,
      "applications": ["shop-web"],
      "verdict": "needs_new_reader",
      "setting": "",
      "lost_if_not_read": "Screens are not linked to the services they call."
    },
    {
      "id": "http-client",
      "files": 58,
      "applications": ["order-service", "shop-web"],
      "verdict": "read_with_setting",
      "setting": "the other applications' graphs as targets",
      "lost_if_not_read": "The map of applications has no call between them."
    },
    {
      "id": "java",
      "files": 1260,
      "applications": ["order-service", "stock-sync"],
      "verdict": "read_as_is",
      "setting": "",
      "lost_if_not_read": ""
    },
    {
      "id": "jpa",
      "files": 46,
      "applications": ["order-service", "stock-sync"],
      "verdict": "read_with_setting",
      "setting": "the persistence unit",
      "lost_if_not_read": "No path from the code to the tables."
    },
    {
      "id": "typescript",
      "files": 530,
      "applications": ["shop-web"],
      "verdict": "read_as_is",
      "setting": "",
      "lost_if_not_read": ""
    }
  ],
  "links": [
    {
      "mechanism": "http",
      "unit": "pair",
      "count": 2,
      "occurrences": 37,
      "address": "base URL from a configuration key per target service",
      "examples": [
        {"from": "shop-web", "to": "order-service", "file": "web/src/app/orders/order.service.ts"},
        {
          "from": "order-service",
          "to": "external:payment-provider",
          "file": "order-service/src/main/java/shop/pay/PaymentClient.java"
        }
      ]
    },
    {
      "mechanism": "shared_database",
      "unit": "application",
      "count": 2,
      "occurrences": 2,
      "address": "same datasource name",
      "examples": [
        {
          "database": "orders-db",
          "applications": ["order-service", "stock-sync"],
          "file": "order-service/src/main/resources/application.yml"
        }
      ]
    }
  ],
  "estimate": {
    "lines": [
      {"item": "Base: hub, declarations, index and load", "low": 1, "high": 2, "source": "measured"},
      {"item": "http-client: target graphs", "low": 0.5, "high": 1, "source": "judgement"},
      {"item": "jpa: persistence settings", "low": 0.5, "high": 1, "source": "judgement"},
      {"item": "angular: screens reader", "low": 1.5, "high": 4, "source": "judgement"}
    ],
    "workflow_hours": [3.5, 8],
    "tokens": null,
    "left_out": ["Agent work on journeys: the first deliverable is a map of applications."],
    "assumptions": ["DDL given by the client"],
    "would_move_it": ["a second repository holding the batch jobs"]
  },
  "assumptions": ["Production runs what the deployment folder describes (no answer from the consultant)."],
  "not_opened": ["archive/"]
}
```

**Fields**

- `slug`: `[a-z0-9][a-z0-9._-]{0,62}`, unique across applications and libraries, stable between runs (derive it
  from the deployed name when there is one, else the build name, lower-cased, spaces and other characters turned into
  `-`). The set-up uses it as the application's identifier in the hub.
- `kind`: `service` (answers business requests, even if it also consumes messages), `front` (a user interface served
  or shipped on its own), `batch` (runs and stops, started by a scheduler or a person), `worker` (answers nothing but
  health checks), `function` (serverless), `cli` (a command-line tool someone operates), `server` (a monolith that
  serves everything).
- `infrastructure[].kind`: `database`, `message_broker`, `cache`, `search_engine`, `gateway`, `identity_provider`,
  `application_server`, `storage`, `scheduler`, `monitoring`, `other`.
- `cited_absent`: names cited by an obsolete deployment file or by documentation only, with no code and no current
  deployment; never counted as applications. A component a client document names with no code behind it goes here
  too, `cited_in` holding the document's reference and `note` the monolith it was said to belong to.
- `evidence[].kind`: `build`, `container`, `deployment`, `pipeline`, `scheduler`, `start_script`, `entry_point` (the
  main class or function), `documentation` (never alone).
- `built`, `deployed`: `yes`, `no`, `unknown`. Code that needs no build (a script run as it is): `built` is `no`.
- `components`: for a monolith, one entry per component (skill section 7); empty otherwise. `name` and `paths` are
  required; `document` (a short reference: title and page, `"Architecture v3, p. 12"`) when the name comes from a
  client document; `status` (`proposed` or `confirmed`, optional, `proposed` when absent). A list the consultant has
  corrected or accepted is `confirmed` as a whole; the application's own `status` is a separate matter. Sorted by
  `name`, upper and lower case alike. KanopAI ignores any other key. Example for a monolith served by one server:

  ```json
  "components": [
    {"name": "Accounting", "paths": ["applications/accounting/"], "document": "Architecture v3, p. 12", "status": "confirmed"},
    {"name": "Framework", "paths": ["framework/"], "status": "proposed"},
    {"name": "Orders", "paths": ["applications/order/"], "document": "Architecture v3, p. 14", "status": "confirmed"}
  ]
  ```

  **What makes a good list for the map.** The map draws one disc per component and one line per pair that calls each
  other, so:
  - a readable number: about 5 to 25, up to 30 when the client's own list has them. Above 30, merge the small ones
    into the one they serve; below 4 the map says little, so say so instead of cutting folders finer;
  - names the client uses (in the document, the menus, the build module names), not package names. With no document,
    the build module or folder names stand until the consultant renames them: say so in the report;
  - paths that never overlap: a file belongs to one component, and no path sits inside another component's path;
    every path lies inside the application's `paths`;
  - shared technical layers (a framework, a base, an entity or service engine) are components too, named as
    technical (`Framework: entity engine`, or one `Framework`): the map then shows how much the trades lean on them.
    One disc that holds more than about half of the monolith's code files hides what the map is for: tell the
    consultant and propose its split by build module, even when a document names it as one; the consultant decides;
  - code that belongs to no component stays out of the list; give its share in the report. Above about a fifth of the
    monolith's files, a component is missing;
  - parts that hold no code the readers link (themes, static resources, seed data only) are merged into one or left
    out: they would be lonely discs. Their file count says nothing here: the map counts code links, not files.
- `status`: `proposed` until the consultant has confirmed the line, then `confirmed`.
- `technologies[].id`: an id of `references/kanopai-reads.md` section 3; `verdict`: `read_as_is`,
  `read_with_setting`, `needs_new_reader`, `not_useful`.
- `links[]`: one entry per mechanism (`http`, `declarative_client`, `messaging`, `shared_database`, `files`, `rpc`);
  `unit` is `pair` (http, declarative_client, files, rpc), `channel` (messaging: queues or topics) or `application`
  (shared_database: applications on a shared base); `count` in that unit, `occurrences` the call sites; `address` how
  the code builds it; `examples[].to` a slug or `external:<generic name>`; for `shared_database` an example has `database` (the name in the code), `applications` (slugs) and `file` instead of `from` and `to`.
- `estimate.lines`: the visible sum; `workflow_hours` is `[sum of low, sum of high]`; `tokens` `[low, high]` or `null`
  when not estimable.

**Checks before finishing** (run them, fix, run again):

1. It parses: any JSON parser at hand (`python3 -m json.tool applications.json`, `node -e "JSON.parse(require('fs')
   .readFileSync('applications.json','utf8'))"`, PowerShell `Get-Content applications.json -Raw | ConvertFrom-Json`).
   With none, reread it bracket by bracket.
2. Every slug matches the pattern and is unique; every slug cited in `macro_applications`, `used_by`, `links` and
   `technologies[].applications` exists (or starts with `external:` in `links`); no `cited_absent` name is an
   application; no path (repository and path together) is listed for two applications or libraries; no component path
   is inside another component's path, and every component path is inside its application's `paths`.
3. Every application has at least one evidence that is not `documentation`, and every evidence file and component
   path exists (`test -e <repository>/<file>`, PowerShell `Test-Path`).
4. Every technology cited by an application is in `technologies`.
5. The counts of `REPORT.md` equal those of the JSON, and `workflow_hours` equals the sums of `estimate.lines`.
6. Reconciliation. Every line of `inventory.txt` has an attribution, and
   lines = lines(slug of an application) + lines(slug of a library) + lines(`infra:`) + lines(`shared:`)
   + lines(`ignored:`) + lines(`unexplained`).
   Count with `cut -f2 inventory.txt | sed 's/:.*//' | LC_ALL=C sort | uniq -c`. Every application and library has at
   least one line or one `shared:` line naming it; every `unexplained` line is in `unexplained_markers`.
7. No secret value anywhere.
8. Delete the working files `files-*.txt` and `markers-*.txt` (`inventory.txt` keeps what they proved).

## 3. inventory.txt

The output of the commands of the skill's section 4, one line per marker, sorted:
`<repository id>:<path><TAB><attribution>[<TAB>hand:<why>]`. Generated and vendored markers are one line per top
folder, `<folder>/*`, with their count. It is the proof that the list is closed, and the first thing to compare when
two runs disagree.

## 4. SUMMARY.md

One page, in the consultant's language, for the product team. It holds:

- the kind of system at the level of the trade, no finer ("a back office", "a booking platform" is the limit; never
  "the open source X"), and its shape ("about 80 services in three languages");
- counts: applications by kind, libraries, infrastructure items, repositories, files by technology (rounded);
- technologies with their verdict and what is lost when one is not read;
- the link mechanisms used, with counts;
- the estimate range and its main assumptions;
- the difficulties met, in general words (a configuration-driven engine, a deployment repository apart, names that
  differ between build and deployment);
- the time and tokens the survey took, if known.

It holds **no** name of client, product, person, host, path, package, namespace, service, application, table, queue or
topic, and no code. "Service A" and "the batch family" are fine; a real name is not.

Generic product and protocol names are allowed (Java, RabbitMQ, HTTP, Kubernetes).

**Check before handing it over**: list in `names.txt`, one per line, every `slug`, `name` and `aliases` of
`applications.json`, the component names and the titles of the client's documents, the repository ids, the
`cited_absent` names, the library and infrastructure names that are not
generic products, and the distinctive folder names of the `paths`. Remove common words and generic product names from
that list (`order`, `web`, `common`, `api`, `Java`), then search: `grep -i -w -F -f names.txt SUMMARY.md` (PowerShell
`Select-String -Path SUMMARY.md -SimpleMatch -Pattern (Get-Content names.txt)`). Zero hits. Then search for `/`, `\`,
`.java`, `.xml`, `@`, `http://`, `https://`. Delete `names.txt`. Then reread the summary as a stranger: could the
system be recognised from its description (a rare combination of trade, size and technologies)? Make it vaguer. Tell
the consultant to read it before sending it.
