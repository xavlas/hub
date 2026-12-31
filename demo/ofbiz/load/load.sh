#!/usr/bin/env bash
# Demo only (never shipped in the zip): loads Apache OFBiz into a started hub folder, step by step, and writes the
# measurements to <repo>/docs/measurements/ofbiz.md.
#   demo/ofbiz/load/load.sh <hub dir> <repo dir>
# <hub dir>: the unzipped darwin zip, started ("kanopai.sh start"); <repo dir>: this repository, whose
# codebases/ofbiz is the clone of apache/ofbiz-framework. Logs go to <hub dir>/demo-logs/.
# Reader variables (CODEBASE, APP, REPO, TECHNICAL_GRAPH, DATABASE_GRAPH, KANOPAI_MCP_URL, KANOPAI_API_KEY, COMPONENT)
# follow docs/OFBIZ-DEMO-BRIEF.md; the orchestrator adjusts them here if a reader names one otherwise.
set -u

if [ $# -ne 2 ]; then
  echo "usage: $0 <hub dir> <repo dir>" >&2
  exit 2
fi
HUB=$(cd "$1" && pwd) || exit 2
REPO=$(cd "$2" && pwd) || exit 2
CODEBASE="$REPO/codebases/ofbiz"
ENVFILE="$HUB/config/kanopai.env"
LOGS="$HUB/demo-logs"
OUT="$REPO/docs/measurements/ofbiz.md"
MCP="$REPO/demo/ofbiz/load/mcp.ts"
NODE="node --disable-warning=ExperimentalWarning"
COMPONENTS="framework order accounting party product manufacturing humanres marketing workeffort content"

[ -d "$CODEBASE" ] || { echo "no $CODEBASE (clone apache/ofbiz-framework there)" >&2; exit 2; }
[ -f "$ENVFILE" ] || { echo "no $ENVFILE: start the hub first (kanopai.sh start)" >&2; exit 2; }
[ -x "$HUB/kanopai.sh" ] || { echo "no $HUB/kanopai.sh" >&2; exit 2; }
mkdir -p "$LOGS" "$(dirname "$OUT")"

# A value of kanopai.env; the keys are read here and passed by environment, never printed.
envval() { grep -E "^$1=" "$ENVFILE" | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
PORT=$(envval KANOPAI_PORT); PORT=${PORT:-3000}
MCP_URL="http://127.0.0.1:$PORT/mcp"

ROWS=""
START_ALL=$(date +%s)

# step <label> <graph> <log file> <command...>: runs, times, counts, appends a table row; stops on failure.
step() {
  local label=$1 graph=$2 log=$3
  shift 3
  local t0 t1 items gaps
  t0=$(date +%s)
  echo "== $label"
  if ! "$@" >"$log" 2>&1; then
    echo "FAILED: $label (see $log)" >&2
    tail -n 15 "$log" >&2
    finish "failed at: $label ($log)"
    exit 1
  fi
  t1=$(date +%s)
  items=$(grep -Eio '[0-9]+ (items|nodes)' "$log" | tail -1 | grep -Eo '[0-9]+')
  gaps=$(grep -Eio '[0-9]+ gaps?' "$log" | tail -1 | grep -Eo '[0-9]+')
  ROWS="$ROWS| $label | $graph | $((t1 - t0)) | ${items:-n/a} | ${gaps:-n/a} |
"
}

finish() {
  {
    echo "# OFBiz demo load: measurements"
    echo
    echo "Written by demo/ofbiz/load/load.sh on $(date +%Y-%m-%d), status: $1."
    echo "Codebase: $(git -C "$CODEBASE" rev-parse --short HEAD 2>/dev/null || echo unknown). Total: $(($(date +%s) - START_ALL)) s."
    echo
    echo "| Step | Graph | Seconds | Items | Gaps |"
    echo "|---|---|---|---|---|"
    printf '%s' "$ROWS"
  } >"$OUT"
  echo "measurements: $OUT"
}

reader() { # reader <dir> <app> <component dir or empty> <key variable> <log>
  local dir=$1 app=$2 comp=$3 keyvar=$4 repo_dir="$REPO"
  (
    export CODEBASE APP="$app" REPO=ofbiz TECHNICAL_GRAPH=technical/ofbiz DATABASE_GRAPH=database/ofbiz
    export KANOPAI_MCP_URL="$MCP_URL" KANOPAI_API_KEY="$(envval "$keyvar")" ON_BEHALF_OF=operator
    export WORKDIR="$LOGS/work-$dir-$app" DO_NOT_TRACK=1 NODE_OPTIONS="--max-old-space-size=2048"
    [ -n "$comp" ] && export COMPONENTS="$comp"
    mkdir -p "$WORKDIR"
    cd "$repo_dir" && $NODE "demo/ofbiz/$dir/src/main.ts" run
  )
}

# 1. The platform anchors (application:ofbiz, repository:ofbiz: steward, approved by steward-2).
step "app add ofbiz" "anchors" "$LOGS/app-add.log" "$HUB/kanopai.sh" app add ofbiz

# 2. The ten component applications: submitted by the steward, approved by steward-2.
anchors_and_approve() {
  local out id
  out=$($NODE "$MCP" "$HUB" steward submit "$REPO/demo/ofbiz/load/anchors.ndjson") || [ $? -eq 3 ] || return 1
  echo "$out"
  id=$(echo "$out" | sed -n 's/.*"submission_id":"\([^"]*\)".*/\1/p')
  case "$out" in *'"status":"applied"'*) return 0 ;; esac
  $NODE "$MCP" "$HUB" steward-2 approve "$id"
}
step "component anchors" "anchors" "$LOGS/anchors.log" anchors_and_approve

# 3. CodeGraph: index then submit technical/ofbiz (the tests are not read).
step "kanopai index" "technical/ofbiz" "$LOGS/index.log" "$HUB/kanopai.sh" index "$CODEBASE"
step "kanopai submit" "technical/ofbiz" "$LOGS/submit.log" env SUBMIT_EXCLUDE_DIRS=src/test "$HUB/kanopai.sh" submit

# CodeGraph reads no Groovy: the Groovy reader adds the files, classes and defs to technical/ofbiz as a pure delta, under
# the CodeGraph principal. Right after the submit, since a re-submit of the index retires them; before the readers that
# link to them (data-access, screens, services).
step "groovy" "technical/ofbiz" "$LOGS/groovy.log" reader groovy ofbiz "" KANOPAI_KEY_CODEGRAPH

# 4. The entity model and the data accesses read the whole repository: once, on application:ofbiz.
step "entity-model" "database/ofbiz" "$LOGS/entity-model.log" reader entity-model ofbiz "" KANOPAI_KEY_DDL
step "data-access" "data_access/ofbiz" "$LOGS/data-access.log" reader data-access ofbiz "" KANOPAI_KEY_SCAN

# 5. The screens and the services, component by component, the framework first: its web_ui graph is what the decorators of
#    the other components link to (the readers check the graph exists on the hub, else the link is a gap).
for c in $COMPONENTS; do
  comp="$c"
  [ "$c" = framework ] && comp=""   # ofbiz-framework stands for every component of framework/ (the readers' default)
  step "screens $c" "web_ui/ofbiz-$c" "$LOGS/screens-$c.log" reader screens "ofbiz-$c" "$comp" KANOPAI_KEY_WEBUI
  step "services $c" "transaction_engine/ofbiz-$c" "$LOGS/services-$c.log" reader services "ofbiz-$c" "$comp" KANOPAI_KEY_TX
done

finish "complete"
