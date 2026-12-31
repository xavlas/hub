#!/bin/sh
# KanopAI launcher (docs/README-FIRST.md): runs bin/kanopai.ts on the Node bundled in runtime/node.
DIR="$(cd "$(dirname "$0")" && pwd)"
NODE="$DIR/runtime/node/bin/node"
# A zip opened by a tool that drops the executable bits, or a macOS download marked as quarantined, would stop the
# bundled binaries from running; both are undone on this folder only.
[ -x "$NODE" ] || chmod +x "$NODE" 2>/dev/null
if [ "$(uname -s)" = "Darwin" ] && xattr -p com.apple.quarantine "$NODE" >/dev/null 2>&1; then
  xattr -dr com.apple.quarantine "$DIR" 2>/dev/null
fi
exec "$NODE" --disable-warning=ExperimentalWarning "$DIR/bin/kanopai.ts" "$@"
