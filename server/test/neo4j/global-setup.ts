// Vitest globalSetup of the integration and scale projects (DESIGN.md 12.2): starts or reuses the test Neo4j,
// waits for Bolt, provides { uri, user, password } under "neo4j"; teardown stops the container it uses unless
// KANOPAI_TEST_KEEP_NEO4J=1.
import neo4j from "neo4j-driver";
import type { TestProject } from "vitest/node";
import { execCommand, type Neo4jTarget, resolveNeo4jTarget } from "./neo4j-target.ts";

declare module "vitest" {
  export interface ProvidedContext {
    neo4j: { uri: string; user: string; password: string };
  }
}

const BOLT_WAIT_MS = 120_000;

async function waitForBolt(t: Neo4jTarget): Promise<void> {
  const deadline = Date.now() + BOLT_WAIT_MS;
  const driver = neo4j.driver(t.uri, neo4j.auth.basic(t.user, t.password));
  try {
    for (;;) {
      try {
        await driver.verifyConnectivity();
        return;
      } catch (e) {
        const code = (e as { code?: string }).code ?? "";
        if (code.startsWith("Neo.ClientError.Security.") || Date.now() > deadline) {
          throw new Error(`test Neo4j at ${t.uri} not reachable: ${e instanceof Error ? e.message : String(e)}`, {
            cause: e,
          });
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  } finally {
    await driver.close();
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const { target, container } = await resolveNeo4jTarget(process.env);
  const teardown = async () => {
    if (container !== null && process.env.KANOPAI_TEST_KEEP_NEO4J !== "1") {
      await execCommand("podman", ["stop", "--ignore", container]);
    }
  };
  try {
    await waitForBolt(target);
  } catch (e) {
    await teardown();
    throw e;
  }
  project.provide("neo4j", target);
  return teardown;
}
