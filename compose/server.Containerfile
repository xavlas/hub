# KanopAI server image (DESIGN.md 10.2): Node 24 runs the TypeScript sources directly (type stripping, no build step).

# Frontend stage: builds frontend/dist (served under /app) when the repository has a frontend/ package. Without one,
# the stage leaves an empty dist and the image still builds; /app then answers 503 "frontend not built".
FROM docker.io/library/node:24.18.0-bookworm-slim AS frontend
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /src
COPY . .
RUN if [ -f frontend/package.json ]; then \
      pnpm install --frozen-lockfile --filter ./frontend... && pnpm --filter ./frontend build; \
    else \
      echo "frontend/package.json absent: no static build, /app answers 503"; mkdir -p frontend/dist; \
    fi

FROM docker.io/library/node:24.18.0-bookworm-slim
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY packages/kit/package.json packages/kit/
COPY producers/codegraph/package.json producers/codegraph/
RUN pnpm install --frozen-lockfile --prod --filter @kanopai/server...
COPY server/src server/src
COPY packages/kit/src packages/kit/src
COPY catalog catalog
COPY --from=frontend /src/frontend/dist frontend/dist
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["node", "server/src/main.ts"]
