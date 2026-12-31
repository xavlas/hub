# CodeGraph producer image (DESIGN.md 10.3): one image, two commands (index, submit), run as two compose services.
FROM docker.io/library/node:24.18.0-bookworm-slim
# 1.6.2 is the only version the adapter reads (schema 11, extraction 27); 1.6.0 needs an adapter change (DESIGN.md 13.1).
ARG CODEGRAPH_VERSION=1.6.2
# CODEGRAPH_NO_DOWNLOAD: if npm skipped the platform bundle, fail the build instead of fetching it from GitHub at run time.
ENV DO_NOT_TRACK=1 CODEGRAPH_NO_DAEMON=1 CODEGRAPH_NO_WATCH=1 CODEGRAPH_NO_DOWNLOAD=1
RUN apt-get update && apt-get install -y --no-install-recommends rsync ca-certificates && rm -rf /var/lib/apt/lists/*
# Optional dependencies are required: they carry the linux-arm64 bundle with CodeGraph's own runtime.
RUN npm install -g "@colbymchenry/codegraph@${CODEGRAPH_VERSION}" && codegraph --version
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY producers/codegraph/package.json producers/codegraph/
RUN pnpm install --frozen-lockfile --prod --filter @kanopai/producer-codegraph...
COPY server/src/contract server/src/contract
COPY producers/codegraph/src producers/codegraph/src
CMD ["node", "producers/codegraph/src/main.ts", "submit"]
