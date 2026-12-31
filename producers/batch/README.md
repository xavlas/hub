# @kanopai/producer-batch

The deterministic reader of what starts the code of an application other than an HTTP request, and of the message
channels its parts talk through (`docs/AGENTIC-SETUP-DESIGN.md` section 3). It reads the code and the configuration
files of `CODEBASE`, resolves the code of each start in the technical graph through the MCP (reads only), and submits a
`batch@1.0.0` graph (`catalog/batch/1.0.0.yaml`), replaced as a whole on every run. Principal of the field zip: `batch`
(tool, `[code, configuration, tool, inference]`).

## Commands

```sh
node producers/batch/src/main.ts parse [delta.ndjson]   # read, resolve the code through the MCP, write the delta, print counts
node producers/batch/src/main.ts submit [delta.ndjson]  # open, append in chunks, close, poll, print the diff
node producers/batch/src/main.ts run [delta.ndjson]     # parse, then submit
kanopai producer batch parse                            # the same from the field zip, with the batch key
```

| Variable | Default | Meaning |
|---|---|---|
| `APP`, `REPO` | required, `APP` | scope anchors; graph `batch/<APP>` |
| `CODEBASE` | `/codebase` | repository root (the launcher gives the indexed copy) |
| `EXCLUDE_DIRS` | `node_modules,target,build,dist,.git,.codegraph,src/test` | directories not read, with the rule of the other readers (a bare name at any depth, a path with a `/` as that run of directories). Test code starts nothing in production: setting the variable replaces the default, so keep `src/test` in it. `SUBMIT_EXCLUDE_DIRS` (the hub's exclusions, `KANOPAI_SUBMIT_EXCLUDE_DIRS` of `config/kanopai.env`, passed by the launcher) is added to it, never instead |
| `TECHNICAL_GRAPH` | `technical/<APP>` | graph the code of each start is resolved in; it must exist |
| `SERVICE_GRAPHS` | none | `transaction_engine` graphs, comma-separated, holding the services that jobs declared as data run (OFBiz) |
| `APPLICATION_PATHS` | none | the map of the platform's parts, set by the launcher: each element carries its `application` (or `library`) |
| `JOB_QUEUE_PROFILE` | none | a JSON file that describes a job queue kept in database tables (below); without it none is read |
| `WORKDIR`, `DELTA_FILE` | OS temp dir, `WORKDIR/batch-<APP>.ndjson` | where the delta is written |
| `KANOPAI_MCP_URL`, `KANOPAI_API_KEY`, `CHUNK_SIZE`, `ON_BEHALF_OF`, `ANCHOR_WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS` | as in the other producers | |

Exit codes: `0` parsed or applied, `3` pending_review, `4` codebase, technical graph or delta file unreadable, `5`
anchors missing, `1` anything else.

## What it reads

- **Start points**: `@Scheduled`, Quartz (XML, `QuartzJobBean`), Spring task XML, crontab files, Kubernetes `CronJob`,
  `@RabbitListener`, `@KafkaListener`, `@JmsListener`, `CommandLineRunner`, `ApplicationRunner`, scripts that start a
  class, `main` methods, and jobs kept as data records (an OFBiz job runs a service: `code_implements` from the
  transaction of a `SERVICE_GRAPHS` graph). Each is linked to its code by `code_implements`, as an entry point is.
- **Channels**: one node per queue, topic or exchange name for the whole platform; `listens_to` from a consumer start
  point, `publishes_to` from the code that sends through a Rabbit, Kafka or JMS template.
- **Gaps**: a channel name computed at run time, a class or a service no graph holds, a schedule outside the
  repository: an `unresolved_reference` that keeps the name. A job whose service no reader wrote stops at that gap:
  the chain reports it as not read.

## A job queue kept in database tables

Some back offices start their batches through two tables: the code sets a job identifier on a request object and saves
it in a queue table; a launcher that stays up joins the queue with a job table (identifier, label, command) and runs
the command, a program or a shell script that runs programs. With `JOB_QUEUE_PROFILE` the reader writes:

- one `start_point` (trigger `job`, framework `script`) per job of the table that has a command, or that the code
  requests; `code_implements` from the entry function of every program its command may run, through the scripts
  (variables, branches, functions, sourced files, nested scripts). The evidence of the link lists the lines followed;
- one `channel` per job, broker `other`, kind `queue`, named `<queue table>/<job identifier>`: `publishes_to` from the
  code that requests the job (mechanism `job_queue_table`), `listens_to` from its start point. One channel per job and
  not one for the table, else every sender would reach every batch;
- one start point (trigger `command`) per command of the start-up scripts.

| Profile field | Default | Meaning |
|---|---|---|
| `queue_table`, `job_table` | required | the two tables |
| `requests` | required | `[{"setter", "argument": 0, "classes": []}]`: the methods that receive the identifier, its position, the classes of the request object (empty: any) |
| `job_scripts` | required | SQL scripts whose `INSERT` statements load the job table |
| `saves` | `[]` | methods that write the request; when set, a request with none of them after it in the function is a hypothesis |
| `id_column`, `label_column`, `command_column` | `JOB_ID`, `JOB_LABEL`, `JOB_COMMAND` | columns of the job table |
| `column_order` | those three | order of its columns, for `INSERT` statements that name none |
| `shell_dirs` | every script | folders of the shell scripts |
| `bin_variable` | `BIN_DIR` | variable of the folder of the deployed programs |
| `startup_scripts` | `[]` | scripts run once at start-up |
| `entry_points` | `main`, `wmain`, `_tmain`, `WinMain`, `wWinMain`, `_tWinMain` | names of the entry function, macros included |

Paths are relative to the repository root. An example: `test/fixtures/desk/profile.json`. A program is a CMake
`add_executable` target, else a file with an entry function. Identifiers are read from literals, `#define`, constants,
local variables and the callers of a function that forwards its parameter; several possible values are hypotheses.

Gaps: a script or a program the repository does not hold, a program name computed when the script runs, a script that
starts no program (SQL or reports only), an identifier not readable or absent from the job table. Counted only: the
identifiers with no command that nothing requests (often rights), `UPDATE` statements on the job table, and the
programs with an entry function that nothing read starts, whose names `parse` prints.

Not read: requests inserted by SQL, PL/SQL or shell scripts, programs started by a `system()` call, and the conditions
of the scripts (every branch is followed: the links say what a job may run).

## Not read

Spring Batch job definitions, consumer loops outside a listener annotation, AMQP bindings declared as beans,
Quartz triggers built in code or kept in a database (the job is a start point with a gap), brokers and schedulers
configured outside the repository, Kotlin, Groovy and Scala.

`parse` prints the start points by kind (runners, mains, listeners...), the channels by broker and the gaps; read them
before `run`. The chain (`kanopai producer elevation chain run`) then follows each start point to the tables its code
reaches, and a queue from its senders to its consumers.
