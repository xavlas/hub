# Distribution: smoke test of the macOS zip

Measured on 2026-10-19 by `scripts/package/smoke.ts` and by hand, on a MacBook (Apple M5, 24 GB, macOS 26.7.1),
from the zip `dist/kanopai-v0.9-8-g42fea58-darwin-arm64.zip` built by `scripts/package/main.ts`. The developer's podman
hub ran on 3000/7474/7687 the whole time and was not touched. Result: **the smoke script passes, 16 checks out of 16**.

## Sizes

| Item | Value |
|---|---|
| darwin-arm64 zip | 328,490,099 bytes (313 MB) |
| win-x64 zip (built on the Mac, not run) | 319,427,223 bytes (305 MB) |
| linux-x64 zip (built on the Mac, not run) | 343,091,188 bytes (327 MB) |
| darwin-arm64 unzipped, apparent size | 800,380,293 bytes (763 MB), 11,669 files |
| darwin-arm64 unzipped, disk use (`du`) | 809,796 KB (791 MB, block rounding) |
| of which runtime/codegraph, runtime/neo4j, runtime/jre, runtime/node, app | 285 MB, 167 MB, 151 MB, 115 MB, 72 MB (`du`) |
| `unzip -q` | 7.9 s |
| `data/` after the sample (Neo4j with 4 graphs) | 10.5 MB |

## Time and memory

| Measure | Value |
|---|---|
| First `kanopai start` (generates keys, sets the Neo4j password, recreates the links, submits the seed views) | 22.1 s, until `/health` answers |
| Second `kanopai start` (keys and data kept) | 15.5 s in all: Neo4j 9.3 s, then the server 6.0 s; `/health` 200 right after |
| `kanopai stop` | 14.2 s (server then Neo4j, SIGTERM); a second `stop` answers "not running", exit 0 |
| RSS of the Neo4j JVM, 20 s after the second start (`ps -o rss`) | 754 MB (heap settings of config/neo4j.conf) |
| RSS of the server (Node 24), same moment | 138 MB |

## The sample: index and submit

Sample: a copy of `packages/bpmn/src` (4 TypeScript files).

| Step | Time |
|---|---|
| `kanopai index <sample>` (copy and CodeGraph index into `data/work/sample`) | 5.3 s |
| `kanopai submit` (exit 0) | 5.9 s |

Counts of `technical/sample`, version 1 (from `get_graph`'s counts through the smoke script): 188 nodes, 320 links;
by status asserted 262, gap 246; by node type file 4, constant 11, function 29, import 3, interface 6, property 29,
type_alias 2, unresolved_reference 104; by link class contains 80, depends_on 240; gaps external_dependency 230,
unresolved_target 16. `list_pending_decisions` for `application:sample` answers a total of 2.

## Checked by hand on the same folder

- `kanopai status` (down: exit 1 with "stopped" lines; up: exit 0, versions, ports, `/health ok`, `graphs: 4`, size of `data/`).
- `kanopai keys` lists the eleven principals; `config/kanopai.env` keys and passwords are identical after the second start; the operator key is printed only on the first start.
- After the restart `list_graphs` still holds anchors, governance, technical/sample and views.
- `kanopai logs server --lines 5 --no-follow` and `kanopai logs neo4j --lines 3 --no-follow` print the log tails.
- `kanopai producer workshop --help` prints the workshop usage; an unknown producer name exits 1 with the list of producers.
- `kanopai skills install <dir>` copies `kanopai-onboarding` and `kanopai-view` into `<dir>/.claude/skills`.
- After the last `stop`: no process of the folder, nothing listening on 3001, 7688 or 7475.

## Commands

```
node scripts/package/main.ts --platform darwin-arm64 --out dist --offline   # builds dist/kanopai-<version>-<platform>.zip
unzip -q dist/kanopai-v0.9-8-g42fea58-darwin-arm64.zip -d <scratch>/zip-smoke/run1
cp -R packages/bpmn/src <scratch>/sample/
node scripts/package/smoke.ts <scratch>/zip-smoke/run1/kanopai-v0.9-8-g42fea58-darwin-arm64 \
  --port 3001 --bolt-port 7688 --http-port 7475 --sample <scratch>/sample
cd <unzipped folder>
./kanopai.sh status | keys | stop | stop | start
./kanopai.sh logs server --lines 5 --no-follow
./kanopai.sh producer workshop --help
./kanopai.sh skills install <scratch>/proj
ps -axo pid,rss,command | grep zip-smoke     # RSS of the java and node processes
```

## Notes

- The run needed no fix to the package script, the launcher or the smoke script.
- The server logs a warning at every start, "dev seed: the seed principal submits the anchors", with `anchors: 0`:
  the zip ships an empty `config/seed-anchors.yaml`, so the line is only noise on a field hub.
- The win-x64 and linux-x64 zips were not run; the GitHub Actions release is the place where they are smoke-tested.
