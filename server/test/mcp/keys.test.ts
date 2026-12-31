import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import type { Principal } from "../../src/contract/index.ts";
import { canReview, canWriteGraph, type PrincipalRegistry, parsePrincipals } from "../../src/core/index.ts";
import { type AppContext, createHttpServer } from "../../src/mcp/index.ts";
import { KeyError, type KeyRights, openKeys } from "../../src/mcp/keys.ts";
import { runTool } from "../../src/mcp/tools.ts";
import { type Call, fakeContext, VALID_ARGS } from "./fakes.ts";

const FILE = `
referent: operator
principals:
  - id: operator
    kind: person
    team: project
    display_name: Operator of the hub
    roles: [steward]
    api_key_env: K_OPERATOR
    write: { graphs: ["*"], anchors: ["*"] }
  - id: steward
    kind: person
    team: platform
    roles: [steward]
    api_key_env: K_STEWARD
    write: { graphs: ["*"], anchors: ["*"] }
  - id: agent
    kind: tool
    team: platform
    api_key_env: K_AGENT
    write: { graphs: ["functional/*"], anchors: ["*"] }
  - id: reader
    kind: tool
    team: platform
    api_key_env: K_READER
`;
const ENV = { K_OPERATOR: "op-key", K_STEWARD: "st-key", K_AGENT: "ag-key", K_READER: "rd-key" };

const dir = mkdtempSync(join(tmpdir(), "kanopai-keys-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;

function setup(yaml = FILE) {
  const path = join(dir, `keys-${n++}.json`);
  let t = Date.parse("2026-12-21T10:00:00.000Z");
  const now = () => {
    t += 1000;
    return new Date(t);
  };
  const file = parsePrincipals(yaml, ENV);
  const keys = openKeys(file, path, { now, flushMs: 0 });
  const as = (bearer: string) => keys.registry.authenticate(bearer) as Principal;
  return { path, file, keys, now, as, reopen: () => openKeys(file, path, { now, flushMs: 0 }) };
}

function refusal(f: () => unknown): { status: number; code: string } {
  try {
    f();
  } catch (e) {
    if (e instanceof KeyError) return { status: e.status, code: e.code };
    throw e;
  }
  throw new Error("expected a refusal");
}

describe("keys created at run time", () => {
  it("the referent creates a key; its clear value is returned once and only its hash is stored", () => {
    const { keys, path, as } = setup();
    const { key, value } = keys.create(as("op-key"), "colleague", "read");
    expect(key).toMatchObject({ name: "colleague", source: "hub", rights: "read", created_by: "operator" });
    expect(key.created_at).toBe("2026-12-21T10:00:02.000Z");
    expect(value).toMatch(/^kp_[A-Za-z0-9_-]{43}$/);
    const text = readFileSync(path, "utf8");
    expect(text).not.toContain(value);
    expect(text).toMatch(/"sha256": "[0-9a-f]{64}"/);
    expect(JSON.stringify(keys.list(as("op-key")))).not.toContain(value);
  });

  it("a created key authenticates at once, as a tool of the referent's team, without a restart", () => {
    const { keys, as } = setup();
    const { value } = keys.create(as("op-key"), "colleague", "read_propose");
    expect(keys.registry.authenticate(value)).toMatchObject({ id: "colleague", kind: "tool", team: "project" });
    expect(keys.registry.get("colleague")?.id).toBe("colleague");
  });

  it.each([
    ["a steward of the file", "st-key"],
    ["a tool of the file", "ag-key"],
  ])("refuses creation and revocation to %s", (_who, bearer) => {
    const { keys, as } = setup();
    expect(refusal(() => keys.create(as(bearer), "x", "read"))).toEqual({ status: 403, code: "FORBIDDEN" });
    keys.create(as("op-key"), "y", "read");
    expect(refusal(() => keys.revoke(as(bearer), "y"))).toEqual({ status: 403, code: "FORBIDDEN" });
  });

  it("a created key never creates nor revokes a key", () => {
    const { keys, as } = setup();
    const { value } = keys.create(as("op-key"), "colleague", "read_propose");
    const p = as(value);
    expect(refusal(() => keys.create(p, "other", "read"))).toEqual({ status: 403, code: "FORBIDDEN" });
    expect(refusal(() => keys.revoke(p, "colleague"))).toEqual({ status: 403, code: "FORBIDDEN" });
  });

  it("nobody manages keys when the file names no referent nor solo reviewer", () => {
    const { keys, as } = setup(FILE.replace("referent: operator\n", ""));
    expect(refusal(() => keys.create(as("op-key"), "x", "read"))).toEqual({ status: 403, code: "FORBIDDEN" });
  });

  it("the solo reviewer is the referent of a file written before the referent field", () => {
    const { keys, as } = setup(FILE.replace("referent: operator", "solo_reviewer: operator"));
    expect(keys.create(as("op-key"), "x", "read").key.name).toBe("x");
  });

  it("a created key never grants: no right to grant, and its principal never reviews", () => {
    const { keys, as } = setup();
    expect(refusal(() => keys.create(as("op-key"), "x", "grant" as KeyRights))).toEqual({
      status: 400,
      code: "INVALID_ARGUMENT",
    });
    for (const rights of ["read", "read_propose"] as const) {
      const p = as(keys.create(as("op-key"), `k-${rights.replace("_", "-")}`, rights).value);
      expect(p.roles).toEqual([]);
      expect(p.acts_for).toEqual([]);
      for (const owner of [p.id, p.team, "role:steward"]) expect(canReview(p, { id: "g", owner })).toBe(false);
    }
  });

  it("read writes nowhere; read and propose writes any graph", () => {
    const { keys, as } = setup();
    const read = as(keys.create(as("op-key"), "r", "read").value);
    const propose = as(keys.create(as("op-key"), "p", "read_propose").value);
    const graph = { id: "functional/app", scope: ["application:app"] };
    expect(canWriteGraph(read, graph, [])).toBe(false);
    expect(canWriteGraph(propose, graph, [])).toBe(true);
    expect(propose.evidence_families).not.toContain("human");
    expect(keys.readOnly("r")).toBe(true);
    expect(keys.readOnly("p")).toBe(false);
    expect(keys.readOnly("reader")).toBe(false);
  });

  it.each([
    ["an upper-case name", "Bob", 400, "INVALID_ARGUMENT"],
    ["a name of 41 characters", `a${"b".repeat(40)}`, 400, "INVALID_ARGUMENT"],
    ["the name of a principal of the file", "agent", 409, "CONFLICT"],
    ["the system principal's name", "kanopai", 409, "CONFLICT"],
  ])("refuses %s", (_what, name, status, code) => {
    const { keys, as } = setup();
    expect(refusal(() => keys.create(as("op-key"), name, "read"))).toEqual({ status, code });
  });

  it("never gives a name twice, even after revocation", () => {
    const { keys, as } = setup();
    keys.create(as("op-key"), "colleague", "read");
    expect(refusal(() => keys.create(as("op-key"), "colleague", "read"))).toEqual({ status: 409, code: "CONFLICT" });
    keys.revoke(as("op-key"), "colleague");
    expect(refusal(() => keys.create(as("op-key"), "colleague", "read"))).toEqual({ status: 409, code: "CONFLICT" });
  });

  it("a revoked key is refused at once, and still resolves by name for attribution", () => {
    const { keys, as } = setup();
    const { value } = keys.create(as("op-key"), "colleague", "read_propose");
    const view = keys.revoke(as("op-key"), "colleague");
    expect(view.revoked_at).not.toBeNull();
    expect(keys.registry.authenticate(value)).toBeNull();
    expect(keys.registry.get("colleague")?.id).toBe("colleague");
    expect(keys.registry.all().map((p) => p.id)).not.toContain("colleague");
    expect(keys.revoke(as("op-key"), "colleague").revoked_at).toBe(view.revoked_at);
  });

  it("refuses to revoke a key of the file or an unknown key", () => {
    const { keys, as } = setup();
    expect(refusal(() => keys.revoke(as("op-key"), "agent"))).toEqual({ status: 409, code: "INVALID_STATE" });
    expect(refusal(() => keys.revoke(as("op-key"), "nobody"))).toEqual({ status: 404, code: "NOT_FOUND" });
  });

  it("lists every key with its rights, creation and last use, without any value", () => {
    const { keys, as } = setup();
    as("ag-key");
    keys.create(as("op-key"), "colleague", "read");
    const list = keys.list(as("op-key"));
    expect(list.map((k) => [k.name, k.source, k.rights, k.referent])).toEqual([
      ["operator", "file", "grant", true],
      ["steward", "file", "grant", false],
      ["agent", "file", "read_propose", false],
      ["reader", "file", "read", false],
      ["colleague", "hub", "read", false],
    ]);
    expect(list.find((k) => k.name === "agent")?.last_used_at).toBe("2026-12-21T10:00:01.000Z");
    expect(list.find((k) => k.name === "reader")?.last_used_at).toBeNull();
    expect(list.find((k) => k.name === "colleague")?.last_used_at).toBeNull();
  });

  it("keeps created keys, revocations and last uses across a restart", () => {
    const { keys, as, reopen } = setup();
    const kept = keys.create(as("op-key"), "kept", "read").value;
    const gone = keys.create(as("op-key"), "gone", "read").value;
    keys.registry.authenticate(kept);
    keys.revoke(as("op-key"), "gone");
    const again = reopen();
    expect(again.registry.authenticate(kept)?.id).toBe("kept");
    expect(again.registry.authenticate(gone)).toBeNull();
    expect(again.list(as("op-key")).find((k) => k.name === "kept")?.last_used_at).not.toBeNull();
    expect(again.registry.referent).toBe("operator");
  });

  it("keeps who replaced a value and when, and the new value, across a restart", () => {
    const { keys, as, path, reopen } = setup();
    const first = keys.create(as("op-key"), "colleague", "read").value;
    const { value, key } = keys.replace(as("op-key"), "colleague");
    keys.replace(as("op-key"), "colleague");
    const last = keys.replace(as("op-key"), "colleague").value;
    expect(key.replaced_by).toBe("operator");
    const text = readFileSync(path, "utf8");
    // the previous version of the hub refuses a field it does not know: the keys file keeps the ones it had
    expect(Object.keys(JSON.parse(text).keys[0]).sort()).toEqual(
      ["name", "rights", "sha256", "created_at", "created_by", "revoked_at"].sort(),
    );
    const history = readFileSync(path.replace(".json", "-replaced.json"), "utf8");
    expect(JSON.parse(history).colleague).toHaveLength(3);
    for (const v of [first, value, last]) expect(text + history).not.toContain(v);
    const again = reopen();
    expect(again.registry.authenticate(first)).toBeNull();
    expect(again.registry.authenticate(value)).toBeNull();
    expect(again.registry.authenticate(last)?.id).toBe("colleague");
    expect(again.list(as("op-key")).find((k) => k.name === "colleague")?.replaced_by).toBe("operator");
  });

  it("refuses to start when a created key has the name of a principal of the file", () => {
    const { keys, as, path } = setup();
    keys.create(as("op-key"), "newcomer", "read");
    const file = parsePrincipals(
      `${FILE}  - id: newcomer\n    kind: tool\n    team: platform\n    api_key_env: K_NEW\n`,
      ENV,
    ) as PrincipalRegistry;
    expect(() => openKeys(file, path)).toThrow(/created key "newcomer" has the name of a principal/);
  });
});

describe("a read key on the MCP tools", () => {
  it("is refused every write operation and runs the reads", async () => {
    const { keys, as } = setup();
    const p = as(keys.create(as("op-key"), "r", "read").value);
    const calls: Call[] = [];
    const ctx: AppContext = { ...fakeContext({ calls }), principals: keys.registry, keys };
    const write = await runTool(ctx, p, "submit", VALID_ARGS.submit);
    expect(write.isError).toBe(true);
    expect(JSON.parse((write.content[0] as { text: string }).text).error.code).toBe("FORBIDDEN");
    const propose = await runTool(ctx, p, "propose", VALID_ARGS.propose);
    expect(propose.isError).toBe(true);
    expect((await runTool(ctx, p, "whoami", {})).isError).toBeUndefined();
    expect(calls.map((c) => c.method)).toEqual([]);
  });
});

describe("routes /app/keys", () => {
  const servers: Server[] = [];
  afterEach(async () => {
    for (const s of servers.splice(0)) {
      s.closeAllConnections();
      await new Promise((resolve) => s.close(resolve));
    }
  });

  async function start() {
    const { keys } = setup();
    const ctx: AppContext = { ...fakeContext(), principals: keys.registry, keys };
    const server = createHttpServer(ctx);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = (method: string, path: string, key?: string, body?: unknown) =>
      fetch(`${url}${path}`, {
        method,
        headers: {
          ...(key === undefined ? {} : { authorization: `Bearer ${key}` }),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return { call };
  }

  it("answers 401 without a known key", async () => {
    const { call } = await start();
    for (const [method, path] of [
      ["GET", "/app/keys"],
      ["POST", "/app/keys"],
      ["DELETE", "/app/keys/x"],
    ] as const)
      expect((await call(method, path, "wrong")).status).toBe(401);
  });

  it("lists the keys to the referent only; the others are told who manages them", async () => {
    const { call } = await start();
    const mine = await call("GET", "/app/keys", "op-key");
    expect(mine.status).toBe(200);
    expect(mine.headers.get("cache-control")).toBe("no-store");
    expect(((await mine.json()) as { keys: unknown[] }).keys).toHaveLength(4);
    const { value } = (await (await call("POST", "/app/keys", "op-key", { name: "mine", rights: "read" })).json()) as {
      value: string;
    };
    // a steward, a tool and a reader of the file, and a key created on the hub
    for (const key of ["st-key", "ag-key", "rd-key", value]) {
      const res = await call("GET", "/app/keys", key);
      expect(res.status).toBe(403);
      const text = await res.text();
      expect(JSON.parse(text)).toMatchObject({
        error: {
          code: "FORBIDDEN",
          message: "only the referent (operator) may list the keys",
          details: { referent: "operator" },
        },
      });
      expect(text).not.toMatch(/steward|agent|reader|mine/);
    }
  });

  it("replaces a value: given once, the old one refused at once, for the referent only", async () => {
    const { call } = await start();
    const first = (await (await call("POST", "/app/keys", "op-key", { name: "mine", rights: "read" })).json()) as {
      value: string;
    };
    for (const key of ["st-key", "ag-key", first.value])
      expect((await call("POST", "/app/keys/mine/replace", key)).status).toBe(403);
    expect((await call("POST", "/app/keys/mine/replace", "wrong")).status).toBe(401);
    expect((await call("GET", "/app/keys", first.value)).status).toBe(403);
    const res = await call("POST", "/app/keys/mine/replace", "op-key");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const second = (await res.json()) as { key: Record<string, unknown>; value: string };
    expect(second.value).not.toBe(first.value);
    expect(second.key).toMatchObject({ name: "mine", replaced_by: "operator", revoked_at: null });
    // 401: unknown now; 403: known, and not the referent
    expect((await call("GET", "/app/keys", first.value)).status).toBe(401);
    expect((await call("GET", "/app/keys", second.value)).status).toBe(403);
    expect((await call("POST", "/app/keys/agent/replace", "op-key")).status).toBe(409);
    expect((await call("POST", "/app/keys/nobody/replace", "op-key")).status).toBe(404);
    expect((await call("GET", "/app/keys/mine/replace", "op-key")).status).toBe(405);
    await call("DELETE", "/app/keys/mine", "op-key");
    expect((await call("POST", "/app/keys/mine/replace", "op-key")).status).toBe(409);
  });

  it("creates, then revokes, and the revoked key is refused on /mcp at once", async () => {
    const { call } = await start();
    const res = await call("POST", "/app/keys", "op-key", { name: "colleague", rights: "read_propose" });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const created = (await res.json()) as { key: { name: string; rights: string }; value: string };
    expect(created.key).toMatchObject({ name: "colleague", rights: "read_propose" });
    // known (403), then revoked (401)
    expect((await call("GET", "/app/keys", created.value)).status).toBe(403);
    const revoked = await call("DELETE", "/app/keys/colleague", "op-key");
    expect(revoked.status).toBe(200);
    expect(((await revoked.json()) as { key: { revoked_at: string | null } }).key.revoked_at).not.toBeNull();
    expect((await call("POST", "/mcp", created.value, {})).status).toBe(401);
  });

  it("refuses with the error shape of the hub", async () => {
    const { call } = await start();
    const forbidden = await call("POST", "/app/keys", "st-key", { name: "x", rights: "read" });
    expect(forbidden.status).toBe(403);
    expect(((await forbidden.json()) as { error: { code: string } }).error.code).toBe("FORBIDDEN");
    expect((await call("POST", "/app/keys", "op-key", { name: "x" })).status).toBe(400);
    expect((await call("POST", "/app/keys", "op-key", { name: "x", rights: "grant" })).status).toBe(400);
    expect((await call("DELETE", "/app/keys/agent", "op-key")).status).toBe(409);
    expect((await call("DELETE", "/app/keys/nobody", "op-key")).status).toBe(404);
    expect((await call("PUT", "/app/keys", "op-key")).status).toBe(405);
  });
});
