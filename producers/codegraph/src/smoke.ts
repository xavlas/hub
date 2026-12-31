// End-to-end smoke test against the running compose (DESIGN.md 12.4); defaults match the dev compose.
import { runSmoke } from "./index.ts";

const env = process.env;
const result = await runSmoke({
  mcpUrl: env.KANOPAI_MCP_URL ?? "http://localhost:3000/mcp",
  apiKey: env.KANOPAI_API_KEY ?? "dev-reader-key",
  boltUrl: env.KANOPAI_BOLT_URL ?? "bolt://localhost:7687",
  boltUser: env.KANOPAI_BOLT_USER ?? "kanopai_reader",
  boltPassword: env.KANOPAI_BOLT_PASSWORD ?? "kanopai-dev-reader",
  reindex: (env.KANOPAI_SMOKE_REINDEX ?? "0") === "1",
  composeFile: env.KANOPAI_COMPOSE_FILE ?? "compose/podman-compose.yml",
  out: env.KANOPAI_SMOKE_OUT ?? "docs/measurements/smoke-pilot.md",
});
process.exitCode = result.ok ? 0 : 1;
