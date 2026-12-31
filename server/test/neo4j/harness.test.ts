import { describe, expect, it } from "vitest";
import type * as Decl from "./harness.decl.ts";
import * as Impl from "./harness.ts";
import { type Exec, NO_NEO4J_MESSAGE, resolveNeo4jTarget, TEST_NEO4J_IMAGE } from "./neo4j-target.ts";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
function same<A, B>(_proof: Same<A, B>): void {}

function fakeExec(handlers: Record<string, string | Error>): { exec: Exec; calls: string[] } {
  const calls: string[] = [];
  const exec: Exec = async (cmd, args) => {
    const line = `${cmd} ${args.join(" ")}`;
    calls.push(line);
    for (const [prefix, out] of Object.entries(handlers)) {
      if (line.startsWith(prefix)) {
        if (out instanceof Error) throw out;
        return out;
      }
    }
    return "";
  };
  return { exec, calls };
}

describe("harness interface", () => {
  it("matches the declared signatures", () => {
    same<typeof Impl.TEST_NEO4J_IMAGE, typeof Decl.TEST_NEO4J_IMAGE>(true);
    same<typeof Impl.testStoreConfig, typeof Decl.testStoreConfig>(true);
    same<typeof Impl.testStore, typeof Decl.testStore>(true);
    same<typeof Impl.resetDb, typeof Decl.resetDb>(true);
    expect(Impl.TEST_NEO4J_IMAGE).toBe("docker.io/library/neo4j:5.26.30-community");
  });
});

describe("resolveNeo4jTarget", () => {
  it("uses KANOPAI_TEST_NEO4J_URI without touching podman", async () => {
    const { exec, calls } = fakeExec({});
    const r = await resolveNeo4jTarget(
      { KANOPAI_TEST_NEO4J_URI: "bolt://db:7687", KANOPAI_TEST_NEO4J_PASSWORD: "pw" },
      exec,
    );
    expect(r).toEqual({ target: { uri: "bolt://db:7687", user: "neo4j", password: "pw" }, container: null });
    expect(calls).toEqual([]);
  });

  it("fails with an explicit message when podman is missing and no URI is given", async () => {
    const { exec } = fakeExec({ "podman info": new Error("spawn podman ENOENT") });
    await expect(resolveNeo4jTarget({}, exec)).rejects.toThrow(NO_NEO4J_MESSAGE);
    await expect(resolveNeo4jTarget({}, exec)).rejects.toThrow(/KANOPAI_TEST_NEO4J_URI.*podman/s);
    await expect(resolveNeo4jTarget({}, exec)).rejects.toThrow(/ENOENT/);
  });

  it("starts the container of DESIGN.md 12.2 when it is not running", async () => {
    const { exec, calls } = fakeExec({ "podman info": "arm64", "podman ps": "" });
    const r = await resolveNeo4jTarget({}, exec);
    expect(r.container).toBe("kanopai-test-neo4j");
    expect(r.target.uri).toBe("bolt://localhost:17687");
    expect(calls[2]).toBe(
      "podman run -d --rm --name kanopai-test-neo4j -p 17687:7687 -e NEO4J_AUTH=neo4j/kanopai-test-pw " +
        "-e NEO4J_server_memory_heap_max__size=512m -e NEO4J_server_memory_pagecache_size=256m " +
        `-e NEO4J_db_memory_transaction_total_max=300m ${TEST_NEO4J_IMAGE}`,
    );
  });

  it("reuses a running container of that name", async () => {
    const { exec, calls } = fakeExec({ "podman info": "arm64", "podman ps": "kanopai-test-neo4j\n" });
    await resolveNeo4jTarget({}, exec);
    expect(calls.some((c) => c.startsWith("podman run"))).toBe(false);
  });
});
