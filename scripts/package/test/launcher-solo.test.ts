// The launcher in solo review mode (DESIGN.md 5.7) and the agent's wiring (M-002): the field principals declare the
// consultant as solo reviewer, review and decide refuse to run without the go, skills install declares the hub in the
// project's .mcp.json without a key and without overwriting another entry.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { canReview, canWriteGraph, parsePrincipals } from "../../../server/src/core/index.ts";
import {
  agentMcpServer,
  DECIDE_USAGE,
  goWords,
  keyVariables,
  main,
  mergeMcpJson,
  REVIEW_USAGE,
  soloReviewer,
  USAGE,
  wiringPort,
} from "../template/bin/kanopai.ts";

// yaml is a dependency of the server, as of the zip's app/ from which the launcher loads it.
const { parse } = createRequire(new URL("../../../server/package.json", import.meta.url))("yaml") as {
  parse(text: string): Parameters<typeof soloReviewer>[0];
};
const principals = readFileSync(new URL("../template/config/principals.yaml", import.meta.url), "utf8");
const URL_ = "http://127.0.0.1:3000/mcp";

describe("the field principals", () => {
  it("let the agent contribute to the readers' graphs without ever reviewing", () => {
    const env = Object.fromEntries(keyVariables(principals).map((v, i) => [v, `key-${i}`]));
    const agent = parsePrincipals(principals, env).get("agent");
    expect(agent?.kind).toBe("tool");
    for (const family of ["technical", "web_ui", "transaction_engine", "data_access", "database"]) {
      const graph = { id: `${family}/app`, scope: ["application:app"] };
      expect(agent && canWriteGraph(agent, graph, ["application:app"])).toBe(true);
    }
    expect(agent && canReview(agent, { id: "technical/app", owner: "operator" })).toBe(false);
    expect(agent && canReview(agent, { id: "technical/app", owner: "role:steward" })).toBe(false);
  });

  it("declare the operator, a steward, as solo reviewer, and load in the server", () => {
    const env = Object.fromEntries(keyVariables(principals).map((v, i) => [v, `key-${i}`]));
    const reg = parsePrincipals(principals, env);
    expect(reg.soloReviewer).toBe("operator");
    expect(reg.get("operator")?.roles).toContain("steward");
    expect(soloReviewer(parse(principals))).toEqual({
      id: "operator",
      team: "project",
      keyVar: "KANOPAI_KEY_OPERATOR",
    });
  });

  it("keep the steward pair for a principals file written before the solo mode", () => {
    expect(soloReviewer({ principals: [{ id: "steward", kind: "person", api_key_env: "K" }] })).toBeNull();
    expect(() => soloReviewer({ solo_reviewer: "ghost", principals: [] })).toThrow(/solo_reviewer ghost/);
  });
});

describe("review and decide", () => {
  const parsed = (go?: string | true) => {
    const options: Record<string, string | true> = go === undefined ? {} : { go };
    return { positionals: ["s-1", "approve"], options };
  };

  it("take the go in the consultant's words and refuse without it", () => {
    expect(goWords(parsed("  Go, it matches.  "), REVIEW_USAGE)).toBe("Go, it matches.");
    for (const go of [undefined, true, "", "   "] as const)
      expect(() => goWords(parsed(go), REVIEW_USAGE)).toThrow(/--go is required/);
  });

  it("refuse to run without --go, before reading the hub", async () => {
    await expect(main(["review", "s-1", "approve"], "/nowhere")).rejects.toThrow(/--go is required/);
    await expect(main(["decide", "proposal:x", "reject"], "/nowhere")).rejects.toThrow(/--go is required/);
    await expect(main(["review", "s-1", "maybe", "--go", "yes"], "/nowhere")).rejects.toThrow(/usage: kanopai review/);
  });

  it("are in the usage", () => {
    expect(USAGE).toContain('review <submission> approve|reject --go "<words>"');
    expect(USAGE).toContain('decide <proposal> approve|reject --go "<words>"');
    expect(DECIDE_USAGE).toContain("--go");
  });
});

describe("the agent's .mcp.json", () => {
  const expected = { mcpServers: { kanopai: agentMcpServer(URL_) } };

  it("is written when absent, with the key read from KANOPAI_API_KEY", () => {
    const r = mergeMcpJson(null, URL_);
    expect(r.state).toBe("written");
    expect(JSON.parse(r.text ?? "")).toEqual(expected);
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the variable the agent's client expands
    expect(r.text).toContain('"Authorization": "Bearer ${KANOPAI_API_KEY}"');
    expect(r.text).toContain('"type": "http"');
  });

  it("gets the kanopai server added next to other servers", () => {
    const r = mergeMcpJson(JSON.stringify({ mcpServers: { other: { command: "x" } }, extra: 1 }), URL_);
    expect(r.state).toBe("added");
    expect(JSON.parse(r.text ?? "")).toEqual({
      mcpServers: { other: { command: "x" }, kanopai: agentMcpServer(URL_) },
      extra: 1,
    });
    expect(mergeMcpJson("{}", URL_).state).toBe("added");
  });

  it("is never overwritten: same entry unchanged, another entry or a broken file left as it is", () => {
    expect(mergeMcpJson(JSON.stringify(expected), URL_)).toEqual({ text: null, state: "unchanged" });
    const other = { mcpServers: { kanopai: { type: "http", url: "http://127.0.0.1:4000/mcp" } } };
    expect(mergeMcpJson(JSON.stringify(other), URL_)).toEqual({ text: null, state: "different" });
    expect(mergeMcpJson("{ not json", URL_)).toEqual({ text: null, state: "unreadable" });
    expect(mergeMcpJson("[]", URL_)).toEqual({ text: null, state: "unreadable" });
  });

  it("moves its own entry to the hub's port on a reinstall, and keeps the other servers", () => {
    const old = { mcpServers: { kanopai: agentMcpServer("http://127.0.0.1:3102/mcp"), other: { command: "x" } } };
    const r = mergeMcpJson(JSON.stringify(old), URL_);
    expect(r.state).toBe("updated");
    expect(JSON.parse(r.text ?? "")).toEqual({
      mcpServers: { kanopai: agentMcpServer(URL_), other: { command: "x" } },
    });
  });
});

describe("the hub's port in the agent's wiring", () => {
  it("takes --port, else the port of config/kanopai.env, else the default, said as such", () => {
    expect(wiringPort("3102", { KANOPAI_PORT: "3200" })).toEqual({ port: "3102", from: "option" });
    expect(wiringPort(undefined, { KANOPAI_PORT: "3102" })).toEqual({ port: "3102", from: "config" });
    expect(wiringPort(undefined, {})).toEqual({ port: "3000", from: "default" });
    expect(() => wiringPort("abc", {})).toThrow(/not a port/);
  });
});
