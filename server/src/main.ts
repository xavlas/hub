import { runCli } from "./mcp/index.ts";

process.exitCode = await runCli(["serve"], process.env);
