// The two hooks of the consultant's project and the merge of their settings (template/bin/agent-hooks.ts). The key
// file of these tests is a fake one in a temporary folder; no real hub, no real key.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  claudeRunsHooks,
  commandRefusal,
  guardRefusal,
  hookEntries,
  hubStatus,
  mergeSettings,
  stoppedLine,
  unmergeSettings,
} from "../template/bin/agent-hooks.ts";

const HOOKS = new URL("../template/bin/agent-hooks.ts", import.meta.url).pathname;

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kanopai-hooks-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function fakeHub(port: number): void {
  mkdirSync(join(root, "config"), { recursive: true });
  writeFileSync(
    join(root, "config", "kanopai.env"),
    `KANOPAI_PORT=${port}\nKANOPAI_PLATFORM=shop\nKANOPAI_KEY_READER=fake-reader-key\nKANOPAI_KEY_AGENT=fake-agent-key\n`,
  );
  writeFileSync(join(root, "VERSIONS.json"), '{"kanopai":"v0.27"}\n');
}

describe("the key guard", () => {
  it("refuses the key file, keys --show, a printed key variable and an environment dump, saying what to do", () => {
    for (const c of [
      "cat /opt/hub/config/kanopai.env",
      "grep KEY config/kanopai.env",
      'Get-Content "C:/Program Files/hub/config/kanopai.env"',
      "./kanopai.sh keys --show",
      "kanopai keys --show | head",
      "echo $KANOPAI_API_KEY",
      'printf "%s" "$KANOPAI_KEY_OPERATOR"',
      "printenv KANOPAI_API_KEY",
      "env",
      "env | grep KANOPAI",
      "export -p",
      "Get-ChildItem env:",
      "$env:KANOPAI_API_KEY",
      "node -e 'console.log(process.env.KANOPAI_API_KEY)'",
      "KANOPAI_API_KEY=\"$(sed -n 's/^KANOPAI_KEY_AGENT=//p' /h/config/kanopai.env)\" && echo $KANOPAI_API_KEY",
    ]) {
      const why = commandRefusal(c);
      expect(why, c).toMatch(/^KanopAI key guard: /);
      expect(why, c).toMatch(/Instead/);
    }
  });

  it("lets through the commands that use a key without showing it", () => {
    for (const c of [
      "kanopai status",
      "kanopai keys",
      "env APP=shop ./kanopai.sh producer web-ui",
      'curl -s -H "Authorization: Bearer $KANOPAI_API_KEY" http://127.0.0.1:3000/mcp',
      '[ -n "$KANOPAI_API_KEY" ] && echo set',
      'KANOPAI_API_KEY="$(sed -n \'s/^KANOPAI_KEY_AGENT=//p\' "/Program Files/hub/config/kanopai.env")" ./kanopai.sh producer chain',
      "cat README.md | head",
      "grep -rn KANOPAI_API_KEY skills/",
    ])
      expect(commandRefusal(c), c).toBeNull();
  });

  it("refuses Read of the key file and a Grep over the hub's config folder, not a Grep of the project", () => {
    fakeHub(1);
    const keyFile = join(root, "config", "kanopai.env");
    const call = (tool_name: string, tool_input: object) => guardRefusal({ tool_name, tool_input, cwd: root }, root);
    expect(call("Read", { file_path: keyFile })).toMatch(/holds the hub's keys/);
    expect(call("Read", { file_path: "C:\\hub\\config\\kanopai.env" })).not.toBeNull();
    expect(call("Read", { file_path: join(root, "config", "principals.yaml") })).toBeNull();
    expect(call("Grep", { pattern: "KEY", path: keyFile })).not.toBeNull();
    expect(call("Grep", { pattern: "KEY" })).toMatch(/narrower folder/);
    expect(call("Grep", { pattern: "KEY", path: join(root, "skills") })).toBeNull();
    expect(call("Bash", { command: `cat ${keyFile}` })).not.toBeNull();
    expect(call("Write", { file_path: keyFile, content: "x" })).toBeNull();
  });

  it("refuses a glob of .env files in the hub's config folder, not elsewhere", () => {
    fakeHub(1);
    const bash = (command: string, cwd = root) =>
      guardRefusal({ tool_name: "Bash", tool_input: { command }, cwd }, root);
    expect(bash("cd config && cat *.env")).toMatch(/\.env files of the hub's config folder/);
    expect(bash("cat *.env", join(root, "config"))).not.toBeNull();
    expect(bash(`head ${root}/config/kanopai*`)).not.toBeNull();
    expect(bash("cat .env.example")).toBeNull();
    expect(bash("ls *.env", join(root, "..", "project"))).toBeNull();
  });

  it("runs as a hook: exit 2 with the refusal on stderr, exit 0 and silence otherwise, even on bad input", () => {
    const run = (input: string) =>
      spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", HOOKS, "guard"], {
        input,
        encoding: "utf8",
      });
    const refused = run(JSON.stringify({ tool_name: "Bash", tool_input: { command: "cat config/kanopai.env" } }));
    expect(refused.status).toBe(2);
    expect(refused.stderr).toMatch(/KanopAI key guard/);
    expect(refused.stdout).toBe("");
    const allowed = run(JSON.stringify({ tool_name: "Bash", tool_input: { command: "kanopai status" } }));
    expect([allowed.status, allowed.stdout, allowed.stderr]).toEqual([0, "", ""]);
    expect(run("not json").status).toBe(0);
  });
});

describe("the status at the start of a session", () => {
  let server: Server | null = null;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = null;
  });

  const answers: Record<string, unknown> = {
    find_anchors: {
      items: [{ natural_key: "application:shop" }, { natural_key: "application:billing" }],
      next_cursor: null,
    },
    list_graphs: {
      items: [
        {
          id: "technical/shop",
          ontology: "technical",
          scope: ["application:shop"],
          version_at: "2026-12-10T08:00:00Z",
        },
        { id: "web_ui/shop", ontology: "web_ui", scope: ["application:shop"], version_at: "2026-12-12T08:00:00Z" },
        { id: "views", ontology: "view", scope: [], version_at: "2026-12-01T08:00:00Z" },
      ],
      next_cursor: null,
    },
    list_pending_decisions: {
      items: [],
      counts: { by_nature: { question_to_ask: 4, agent_work: 0, material_to_provide: 2 } },
    },
    run_view: {
      columns: ["graph", "kind", "reason", "extension", "gap_nodes"],
      rows: [
        ["technical/shop", "unresolved_reference", "external_dependency", null, 9000],
        ["technical/shop", "file", "unsupported_format", "xml", 120],
        ["web_ui/shop", "screen", "parse_failure", null, 3],
      ],
    },
  };

  async function listen(handler: Parameters<typeof createServer>[1]): Promise<number> {
    const s = createServer(handler);
    server = s;
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    return (s.address() as AddressInfo).port;
  }

  it("says the hub's state in at most six lines, with the reader key in the header only", async () => {
    const seen: string[] = [];
    const port = await listen((req, res) => {
      let body = "";
      req.on("data", (c) => {
        body += c;
      });
      req.on("end", () => {
        seen.push(String(req.headers.authorization));
        const tool = JSON.parse(body).params.name as string;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { structuredContent: answers[tool] } }));
      });
    });
    fakeHub(port);
    const lines = await hubStatus(root, new Date(2026, 11, 17, 9, 5));
    expect(lines.length).toBeLessThanOrEqual(6);
    const text = lines.join("\n");
    expect(lines[0]).toContain("KanopAI hub v0.27 is up");
    expect(text).toContain("at 09:05");
    expect(text).toContain("Applications declared: 2 (shop, billing); current application:shop.");
    expect(text).toContain("shop: technical, web_ui (2026-12-12)");
    expect(text).toContain("Pending decisions on application:shop: question_to_ask 4, material_to_provide 2.");
    expect(text).toContain("technical/shop file unsupported_format .xml x120");
    expect(text).not.toContain("external_dependency");
    expect(text).not.toContain("fake-reader-key");
    expect(new Set(seen)).toEqual(new Set(["Bearer fake-reader-key"]));
  });

  it("prints nothing when the hub is not configured or slow, one line at once when it is stopped", async () => {
    expect(await hubStatus(root)).toEqual([]);
    const closed = await listen(() => {});
    server?.close();
    server = null;
    fakeHub(closed);
    let t = Date.now();
    expect(await hubStatus(root)).toEqual([stoppedLine(root)]);
    expect(stoppedLine("/opt/kanopai", false)).toMatch(
      /^KanopAI hub is not running: `\/opt\/kanopai\/kanopai\.sh start`/,
    );
    expect(Date.now() - t).toBeLessThan(1000);
    fakeHub(await listen(() => {})); // accepts, never answers
    t = Date.now();
    expect(await hubStatus(root, new Date(), 300)).toEqual([]);
    expect(Date.now() - t).toBeLessThan(1500);
  });
});

describe("the Claude Code version that runs the hooks", () => {
  it("is 2.1.139 or later, read from claude --version", () => {
    expect(claudeRunsHooks("2.1.139 (Claude Code)")).toBe(true);
    expect(claudeRunsHooks("2.2.0 (Claude Code)")).toBe(true);
    expect(claudeRunsHooks("2.1.138 (Claude Code)")).toBe(false);
    expect(claudeRunsHooks("1.9.999")).toBe(false);
    expect(claudeRunsHooks("unknown")).toBeNull();
  });
});

describe("the settings of the consultant's project", () => {
  const entries = hookEntries(
    "C:\\Program Files\\KanopAI hub\\runtime\\node\\node.exe",
    "C:\\Program Files\\KanopAI hub\\bin\\agent-hooks.ts",
  );
  const own = {
    permissions: { allow: ["Bash(npm test)"] },
    hooks: {
      PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "my-lint.sh" }] }],
      Stop: [{ hooks: [{ type: "command", command: "notify.sh" }] }],
    },
  };
  const ownText = `${JSON.stringify(own, null, 4)}\n`;

  it("writes the hooks in exec form: node.exe and paths with spaces, forward slashes, no shell quoting", () => {
    const h = entries.PreToolUse?.[0].hooks[0];
    expect(h).toEqual({
      type: "command",
      command: "C:/Program Files/KanopAI hub/runtime/node/node.exe",
      args: ["--disable-warning=ExperimentalWarning", "C:/Program Files/KanopAI hub/bin/agent-hooks.ts", "guard"],
      timeout: 5,
    });
    expect(entries.SessionStart?.[0].hooks[0].args[2]).toBe("status");
    expect(entries.PreToolUse?.[0].matcher).toBe("Bash|PowerShell|Read|Grep");
  });

  it("keeps the consultant's settings and hooks, and a second run changes nothing", () => {
    const first = mergeSettings(ownText, entries);
    expect(first.state).toBe("merged");
    const doc = JSON.parse(first.text as string);
    expect(doc.permissions).toEqual(own.permissions);
    expect(doc.hooks.Stop).toEqual(own.hooks.Stop);
    expect(doc.hooks.PreToolUse).toHaveLength(2);
    expect(doc.hooks.PreToolUse[0]).toEqual(own.hooks.PreToolUse[0]);
    expect(doc.hooks.SessionStart).toEqual(entries.SessionStart);
    expect(mergeSettings(first.text, entries)).toEqual({ text: null, state: "unchanged" });
    // a hub moved to another folder: its entries are replaced, never doubled
    const moved = mergeSettings(first.text, hookEntries("/new/node", "/new/bin/agent-hooks.ts"));
    expect(JSON.parse(moved.text as string).hooks.PreToolUse).toHaveLength(2);
    expect(mergeSettings(null, entries).state).toBe("written");
  });

  it("refuses broken JSON and a hooks shape it does not know, and leaves them alone", () => {
    for (const bad of ["{ broken", "[]", '{"hooks": []}', '{"hooks": {"PreToolUse": {}}}'])
      expect(mergeSettings(bad, entries), bad).toEqual({ text: null, state: "unreadable" });
    expect(unmergeSettings("{ broken", null).state).toBe("unreadable");
  });

  it("puts the settings back byte for byte on uninstall, or removes only its hooks when the consultant changed them since", () => {
    const merged = mergeSettings(ownText, entries).text as string;
    expect(unmergeSettings(merged, { existed: true, text: ownText })).toEqual({
      text: ownText,
      remove: false,
      state: "restored",
    });
    const fresh = mergeSettings(null, entries).text as string;
    expect(unmergeSettings(fresh, { existed: false, text: "" })).toEqual({
      text: null,
      remove: true,
      state: "restored",
    });
    const changed = JSON.parse(merged);
    changed.model = "opus";
    const r = unmergeSettings(JSON.stringify(changed), { existed: true, text: ownText });
    expect(r.state).toBe("cleaned");
    expect(JSON.parse(r.text as string)).toEqual({ ...own, model: "opus" });
  });
});
