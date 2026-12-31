#!/usr/bin/env node
import { runCli } from "../mcp/index.ts";

process.exitCode = await runCli(process.argv.slice(2), process.env);
