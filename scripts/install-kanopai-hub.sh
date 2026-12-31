#!/usr/bin/env bash
# Installs the KanopAI hub source (github.com/xavlas/hub: explorer panel motion + platform gauges) on this machine.
#
#   ./install-kanopai-hub.sh                    clone or update, install, check, build the frontend
#   ./install-kanopai-hub.sh --stack            ... and start the podman stack (hub on http://127.0.0.1:3000/app/)
#   ./install-kanopai-hub.sh --into-zip DIR     ... and copy the built frontend into the dist of a v0.31 zip
#                                               (DIR = the folder of the zip; the old dist is kept as dist.bak-<date>)
#
# Environment: TARGET (default ~/dev/kanopai-hub), REPO (default https://github.com/xavlas/hub.git), BRANCH (main).
set -euo pipefail

REPO="${REPO:-https://github.com/xavlas/hub.git}"
BRANCH="${BRANCH:-main}"
TARGET="${TARGET:-$HOME/dev/kanopai-hub}"
STACK=0
ZIP_DIR=""

while [ $# -gt 0 ]; do
  case "$1" in
    --stack) STACK=1 ;;
    --into-zip) shift; ZIP_DIR="${1:?--into-zip needs the folder of the zip}" ;;
    -h|--help) sed -n '2,11p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '\n==> %s\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing: $1. $2" >&2; exit 1; }; }

say "Tools"
need git "Install it with: xcode-select --install"
if ! command -v mise >/dev/null 2>&1; then
  need brew "Install Homebrew (https://brew.sh), then run this script again."
  brew install mise
fi
if [ "$STACK" = 1 ]; then
  need podman "brew install podman podman-compose (never Docker: see docs/DEV-STACK.md)"
  need podman-compose "brew install podman-compose"
fi

say "Source in $TARGET"
if [ -d "$TARGET/.git" ]; then
  git -C "$TARGET" fetch origin "$BRANCH"
  if [ -n "$(git -C "$TARGET" status --porcelain)" ]; then
    echo "Local changes in $TARGET: not updating. Commit or stash them, then run again." >&2
    exit 1
  fi
  git -C "$TARGET" checkout "$BRANCH"
  git -C "$TARGET" merge --ff-only "origin/$BRANCH"
else
  mkdir -p "$(dirname "$TARGET")"
  git clone --branch "$BRANCH" "$REPO" "$TARGET"
fi
cd "$TARGET"

say "Node 24 and pnpm (mise.toml)"
mise install
eval "$(mise env -s bash)"
node --version
pnpm --version

say "Dependencies"
pnpm install --frozen-lockfile

say "Lint and unit tests (the integration tests need a Neo4j: not run here)"
pnpm lint
pnpm test:unit

say "Frontend build (frontend/dist, base /app/)"
pnpm --filter frontend build
test -f frontend/dist/kanopai-motion.js || { echo "kanopai-motion.js is missing from frontend/dist" >&2; exit 1; }

if [ -n "$ZIP_DIR" ]; then
  say "Copy into the zip: $ZIP_DIR"
  DIST="$ZIP_DIR/app/frontend/dist"
  test -d "$DIST" || { echo "Not a v0.31 zip folder: $DIST not found" >&2; exit 1; }
  BACKUP="$DIST.bak-$(date +%Y%m%d-%H%M%S)"
  mv "$DIST" "$BACKUP"
  cp -R frontend/dist "$DIST"
  echo "Old dist kept in $BACKUP. Restart the hub of the zip, then reload the page with Cmd+Shift+R."
  echo "The zip's server may be older than this frontend: if a screen fails, put the old dist back."
fi

if [ "$STACK" = 1 ]; then
  say "Podman stack (first start builds the images and indexes the code: several minutes, see docs/DEV-STACK.md)"
  [ -f compose/.env ] || cp compose/.env.example compose/.env
  podman machine start 2>/dev/null || true
  podman-compose -f compose/podman-compose.yml up -d --build
  echo "Hub: http://127.0.0.1:3000/app/  (the person key is in compose/.env: read it there, it is never printed here)"
fi

say "Done"
echo "Source:   $TARGET"
echo "Frontend: $TARGET/frontend/dist"
echo "Dev:      cd $TARGET && pnpm --filter frontend dev   (see frontend/README.md, section Run)"
