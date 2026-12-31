#!/usr/bin/env bash
# Rebuilds test/fixtures/pilot-excerpt.db: a real CodeGraph 1.6.2 index of the 33 files of test/fixtures/pilot-src/, a
# synthetic mini-codebase (C, C++, Java, TypeScript, Python, XML; overloads, destructors, a parse_error file, weak and
# unresolved references, a Pro*C-like data layer with a template base class).
# pilot-src/ is only read; the copy and the index live in a temporary directory.
# Docstrings are removed from the committed index: it keeps the structure of the code, not its comments. The full-text
# index is rebuilt afterwards, since FTS5 keeps the terms of updated rows in its old segments until a merge.
#
# usage: build-pilot-excerpt.sh <codegraph 1.6.2 binary> [output db]
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
CODEGRAPH=${1:?path to the codegraph 1.6.2 binary}
OUT=${2:-"$HERE/pilot-excerpt.db"}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
FX="$WORK/pilot"

cp -R "$HERE/pilot-src" "$FX"

"$CODEGRAPH" --version | grep -qx "1.6.2" || { echo "codegraph 1.6.2 required" >&2; exit 1; }
DO_NOT_TRACK=1 CODEGRAPH_NO_DAEMON=1 CODEGRAPH_NO_WATCH=1 CODEGRAPH_PARSE_WORKERS=2 CODEGRAPH_RESOLVE_WORKERS=1 \
  NODE_OPTIONS=--max-old-space-size=1024 "$CODEGRAPH" init -y "$FX"

rm -f "$OUT"
node -e '
const { DatabaseSync } = require("node:sqlite");
const [src, out] = process.argv.slice(1);
const db = new DatabaseSync(src);
db.exec("UPDATE nodes SET docstring = NULL WHERE docstring IS NOT NULL");
db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES (\x27rebuild\x27)");
db.prepare("VACUUM INTO ?").run(out);
db.close();
const copy = new DatabaseSync(out);
copy.exec("PRAGMA journal_mode = DELETE");
copy.close();
' "$FX/.codegraph/codegraph.db" "$OUT"
ls -l "$OUT"
