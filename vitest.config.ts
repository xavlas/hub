import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: "unit",
          include: [
            "server/src/**/*.test.ts",
            "server/test/**/*.test.ts",
            "packages/*/src/**/*.test.ts",
            "packages/*/test/**/*.test.ts",
            "producers/codegraph/src/**/*.test.ts",
            "producers/codegraph/test/**/*.test.ts",
            "producers/database/src/**/*.test.ts",
            "producers/database/test/**/*.test.ts",
            "producers/data-access/src/**/*.test.ts",
            "producers/data-access/test/**/*.test.ts",
            "producers/descriptors/src/**/*.test.ts",
            "producers/descriptors/test/**/*.test.ts",
            "producers/functional/src/**/*.test.ts",
            "producers/functional/test/**/*.test.ts",
            "producers/elevation/src/**/*.test.ts",
            "producers/elevation/test/**/*.test.ts",
            "producers/process/src/**/*.test.ts",
            "producers/process/test/**/*.test.ts",
            "producers/workshop/src/**/*.test.ts",
            "producers/workshop/test/**/*.test.ts",
            "producers/web-ui/src/**/*.test.ts",
            "producers/web-ui/test/**/*.test.ts",
            "producers/transaction-engine/src/**/*.test.ts",
            "producers/transaction-engine/test/**/*.test.ts",
            "producers/batch/src/**/*.test.ts",
            "producers/batch/test/**/*.test.ts",
            "demo/ofbiz/*/test/**/*.test.ts",
            "packages/*/src/**/*.test.ts",
            "packages/*/test/**/*.test.ts",
            "scripts/**/*.test.ts",
          ],
          environment: "node",
        },
      },
      {
        // The frontend's component tests: jsdom, React's automatic JSX runtime, the contract by its path alias.
        resolve: {
          alias: {
            "@kanopai/server/contract": fileURLToPath(new URL("./server/src/contract/index.ts", import.meta.url)),
          },
        },
        oxc: { jsx: { runtime: "automatic" } },
        test: {
          name: "frontend",
          include: ["frontend/src/**/*.test.{ts,tsx}", "frontend/test/**/*.test.{ts,tsx}"],
          environment: "jsdom",
          setupFiles: ["frontend/test/setup.ts"],
        },
      },
      {
        // The rendered page in a headless Chrome, on invented rows: what jsdom cannot see (text out of its box, one text
        // over another, width left unused). Not in `pnpm test`: it needs a Chrome, see frontend/test/browser/chrome.ts.
        resolve: {
          alias: {
            "@kanopai/server/contract": fileURLToPath(new URL("./server/src/contract/index.ts", import.meta.url)),
          },
        },
        test: {
          name: "browser",
          include: ["frontend/test/browser/**/*.btest.ts"],
          environment: "node",
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
      {
        test: {
          name: "integration",
          include: ["server/**/*.itest.ts", "producers/**/*.itest.ts"],
          globalSetup: ["server/test/neo4j/global-setup.ts"],
          fileParallelism: false,
          testTimeout: 120_000,
          hookTimeout: 300_000,
        },
      },
      {
        test: {
          name: "scale",
          include: ["server/test/scale/**/*.stest.ts"],
          globalSetup: ["server/test/neo4j/global-setup.ts"],
          fileParallelism: false,
          testTimeout: 3_600_000,
          hookTimeout: 300_000,
        },
      },
    ],
  },
});
