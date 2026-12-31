// A stand-in for the codegraph binary (CODEGRAPH_BIN): records its arguments and environment, then writes the given
// index into <dir>/.codegraph/codegraph.db as `codegraph init -y <dir>` or `codegraph index -q <dir>` would.
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function writeFakeCodegraph(dir: string, sourceDb: string, exitCode = 0): { bin: string; log: string } {
  const bin = join(dir, "fake-codegraph.mjs");
  const log = join(dir, "fake-codegraph.jsonl");
  writeFileSync(
    bin,
    `#!/usr/bin/env node
import { appendFileSync, copyFileSync, mkdirSync } from "node:fs";
const args = process.argv.slice(2);
const pick = ["DO_NOT_TRACK", "CODEGRAPH_NO_DAEMON", "CODEGRAPH_NO_WATCH", "CODEGRAPH_PARSE_WORKERS", "CODEGRAPH_RESOLVE_WORKERS", "NODE_OPTIONS"];
const env = Object.fromEntries(pick.map((k) => [k, process.env[k]]));
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, env }) + "\\n");
const target = args.at(-1);
mkdirSync(target + "/.codegraph", { recursive: true });
copyFileSync(${JSON.stringify(sourceDb)}, target + "/.codegraph/codegraph.db");
process.exit(${exitCode});
`,
  );
  chmodSync(bin, 0o755);
  return { bin, log };
}
