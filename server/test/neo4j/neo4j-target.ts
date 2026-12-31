// Where the integration tests find Neo4j (DESIGN.md 12.2). No vitest import here: global-setup.ts runs outside the
// test context, where importing "vitest" fails.
import { execFile } from "node:child_process";

export const TEST_NEO4J_IMAGE = "docker.io/library/neo4j:5.26.30-community" as const;
export const TEST_CONTAINER = "kanopai-test-neo4j";
export const TEST_BOLT_PORT = 17687;
export const TEST_PASSWORD = "kanopai-test-pw";

export interface Neo4jTarget {
  uri: string;
  user: string;
  password: string;
}

/** Runs a command; resolves with stdout, rejects with an Error whose message carries stderr. */
export type Exec = (cmd: string, args: readonly string[]) => Promise<string>;

export const execCommand: Exec = (cmd, args) =>
  new Promise((resolve, reject) => {
    execFile(cmd, [...args], { timeout: 120_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} ${args.join(" ")}: ${String(stderr || err.message).trim()}`, { cause: err }));
      else resolve(String(stdout));
    });
  });

export const NO_NEO4J_MESSAGE =
  "Integration tests need a Neo4j 5.26 instance and none is available: " +
  "set KANOPAI_TEST_NEO4J_URI (with KANOPAI_TEST_NEO4J_PASSWORD, and KANOPAI_TEST_NEO4J_USER if not neo4j), " +
  "or install podman and start its machine (podman machine start) so the tests can run " +
  `${TEST_NEO4J_IMAGE} themselves. Integration tests are never skipped.`;

export function podmanRunArgs(): string[] {
  return [
    "run",
    "-d",
    "--rm",
    "--name",
    TEST_CONTAINER,
    "-p",
    `${TEST_BOLT_PORT}:7687`,
    "-e",
    `NEO4J_AUTH=neo4j/${TEST_PASSWORD}`,
    "-e",
    "NEO4J_server_memory_heap_max__size=512m",
    "-e",
    "NEO4J_server_memory_pagecache_size=256m",
    "-e",
    "NEO4J_db_memory_transaction_total_max=300m",
    TEST_NEO4J_IMAGE,
  ];
}

/**
 * Resolves the Neo4j the tests use: KANOPAI_TEST_NEO4J_URI when set, else a podman container started (or reused)
 * here. `started` says whether teardown owns a container. Throws NO_NEO4J_MESSAGE when neither is available.
 */
export async function resolveNeo4jTarget(
  env: Readonly<Record<string, string | undefined>>,
  exec: Exec = execCommand,
): Promise<{ target: Neo4jTarget; container: string | null }> {
  const uri = env.KANOPAI_TEST_NEO4J_URI;
  if (uri !== undefined && uri !== "") {
    return {
      target: {
        uri,
        user: env.KANOPAI_TEST_NEO4J_USER ?? "neo4j",
        password: env.KANOPAI_TEST_NEO4J_PASSWORD ?? TEST_PASSWORD,
      },
      container: null,
    };
  }
  try {
    // `podman info` fails when the binary is missing and when the machine is not running.
    await exec("podman", ["info", "--format", "{{.Host.Arch}}"]);
  } catch (e) {
    throw new Error(`${NO_NEO4J_MESSAGE} (podman: ${e instanceof Error ? e.message : String(e)})`, { cause: e });
  }
  const running = await exec("podman", ["ps", "--filter", `name=^${TEST_CONTAINER}$`, "--format", "{{.Names}}"]);
  if (running.trim() !== TEST_CONTAINER) await exec("podman", podmanRunArgs());
  return {
    target: { uri: `bolt://localhost:${TEST_BOLT_PORT}`, user: "neo4j", password: TEST_PASSWORD },
    container: TEST_CONTAINER,
  };
}
