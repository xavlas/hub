// `kanopai skills install` and `uninstall` on a temporary hub folder and project, all synthetic: the skills, the
// instruction file with its two placeholders, the .mcp.json and the hooks merged into .claude/settings.local.json.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main, SECTION_BEGIN, SECTION_END, USAGE, withoutSection, withSection } from "../template/bin/kanopai.ts";

let root: string;
let hub: string;
let project: string;
let out: string[];

function write(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
const read = (rel: string) => readFileSync(join(project, rel), "utf8");
const settings = ".claude/settings.local.json";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kanopai-skills-"));
  hub = join(root, "KanopAI hub");
  project = join(root, "project");
  write(join(hub, "skills", "kanopai", "SKILL.md"), "---\nname: kanopai\n---\n# kanopai\n");
  write(join(hub, "skills", "kanopai-answer", "SKILL.md"), "---\nname: kanopai-answer\n---\n# answer\n");
  write(join(hub, "skills", "kanopai-answer", "references", "paths.md"), "Paths.\n");
  write(join(hub, "skills", "README.md"), "Read me.\n");
  write(join(hub, "skills", "_kit", "AGENT.md"), "# Agent\n\nThe hub is {{hub}}, run {{kanopai}} status.\n");
  out = [];
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void out.push(a.join(" ")));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const install = () => main(["skills", "install", project], hub);
const uninstall = () => main(["skills", "uninstall", project], hub);

describe("kanopai skills install", () => {
  it("copies the skills, writes the instruction file with the hub's paths, the .mcp.json and the two hooks", async () => {
    expect(await install()).toBe(0);
    expect(readdirSync(join(project, ".claude", "skills")).sort()).toEqual(["kanopai", "kanopai-answer"]);
    const hubPath = hub.replaceAll("\\", "/");
    for (const file of ["CLAUDE.md", "AGENTS.md"])
      expect(read(file)).toBe(
        `${SECTION_BEGIN}\n# Agent\n\nThe hub is ${hubPath}, run ${hubPath}/kanopai.sh status.\n${SECTION_END}\n`,
      );
    expect(JSON.parse(read(".mcp.json")).mcpServers.kanopai.url).toBe("http://127.0.0.1:3000/mcp");
    const hooks = JSON.parse(read(settings)).hooks;
    const guard = hooks.PreToolUse[0].hooks[0];
    // no runtime/node in this folder: the Node running the command
    expect(guard.command).toBe(process.execPath.replaceAll("\\", "/"));
    expect(guard.args).toEqual(["--disable-warning=ExperimentalWarning", `${hubPath}/bin/agent-hooks.ts`, "guard"]);
    expect(hooks.SessionStart[0].hooks[0].args[2]).toBe("status");
  });

  it("uses the package's own Node when the folder has one", async () => {
    write(join(hub, "runtime", "node", process.platform === "win32" ? "node.exe" : join("bin", "node")), "");
    await install();
    expect(JSON.parse(read(settings)).hooks.SessionStart[0].hooks[0].command).toMatch(
      /\/KanopAI hub\/runtime\/node\/(bin\/node|node\.exe)$/,
    );
  });

  it("merges into the consultant's settings, and a second run changes no file", async () => {
    const own = `${JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "fmt" }] }] }, model: "sonnet" }, null, 2)}\n`;
    write(join(project, settings), own);
    write(join(project, "CLAUDE.md"), "# My project\n");
    await install();
    const once = ["CLAUDE.md", "AGENTS.md", ".mcp.json", settings].map(read);
    const doc = JSON.parse(once[3] as string);
    expect(doc.model).toBe("sonnet");
    expect(doc.hooks.PreToolUse.map((g: { matcher: string }) => g.matcher)).toEqual([
      "Edit",
      "Bash|PowerShell|Read|Grep",
    ]);
    expect(await install()).toBe(0);
    expect(["CLAUDE.md", "AGENTS.md", ".mcp.json", settings].map(read)).toEqual(once);
    expect(out.join("\n")).toContain("already holds the two hooks");
  });

  it("leaves broken settings alone, says the hooks are not installed and fails, the rest done", async () => {
    write(join(project, settings), "{ not json");
    expect(await install()).toBe(1);
    expect(read(settings)).toBe("{ not json");
    expect(out.join("\n")).toContain("the hooks are NOT installed");
    expect(existsSync(join(project, "CLAUDE.md"))).toBe(true);
  });

  it("refuses a begin marker without its end before writing anything", async () => {
    write(join(project, "CLAUDE.md"), `text\n${SECTION_BEGIN}\nrest\n`);
    await expect(install()).rejects.toThrow(/has no/);
    expect(existsSync(join(project, ".claude"))).toBe(false);
    expect(existsSync(join(project, "AGENTS.md"))).toBe(false);
  });

  it("has no kit command any more", async () => {
    expect(USAGE).not.toMatch(/\bkit --application/);
    expect(USAGE).toContain("skills uninstall");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await main(["kit", "--application", "x"], hub)).toBe(2);
  });
});

describe("kanopai skills uninstall", () => {
  it("puts the project back as it was: settings byte for byte, instruction files, .mcp.json, skills", async () => {
    const own = '{\n    "permissions": { "allow": ["Bash(ls)"] }\n}\n';
    write(join(project, settings), own);
    write(join(project, "CLAUDE.md"), "# My project\n\nMy rules.\n");
    write(join(project, ".mcp.json"), '{"mcpServers":{"other":{"command":"x"}}}');
    write(join(project, ".claude", "skills", "mine", "SKILL.md"), "mine\n");
    await install();
    await install();
    expect(await uninstall()).toBe(0);
    expect(read(settings)).toBe(own);
    expect(read("CLAUDE.md")).toBe("# My project\n\nMy rules.\n");
    expect(existsSync(join(project, "AGENTS.md"))).toBe(false);
    expect(JSON.parse(read(".mcp.json"))).toEqual({ mcpServers: { other: { command: "x" } } });
    expect(readdirSync(join(project, ".claude", "skills"))).toEqual(["mine"]);
    expect(existsSync(join(project, ".claude", "kanopai-settings-before.json"))).toBe(false);
  });

  it("removes the settings file it created, and keeps what the consultant added since", async () => {
    await install();
    expect(await uninstall()).toBe(0);
    expect(existsSync(join(project, settings))).toBe(false);
    expect(existsSync(join(project, ".mcp.json"))).toBe(false);
    await install();
    const doc = JSON.parse(read(settings));
    write(join(project, settings), JSON.stringify({ ...doc, model: "opus" }));
    await uninstall();
    expect(JSON.parse(read(settings))).toEqual({ model: "opus" });
  });
});

describe("the marked section", () => {
  it("appends, replaces only its own section, and comes out leaving the rest byte for byte", () => {
    const first = withSection("# Mine\r\nText.\r\n", "# A\n");
    const edited = `${first}\n## After\n`;
    const again = withSection(edited, "# B\n");
    expect(again.startsWith("# Mine\r\nText.\r\n\n")).toBe(true);
    expect(again).toContain("# B");
    expect(again.endsWith("\n## After\n")).toBe(true);
    expect(withSection(again, "# B\n")).toBe(again);
    expect(withoutSection(withSection("# Mine\n", "# A\n"))).toBe("# Mine\n");
    expect(withoutSection(withSection(null, "# A\n"))).toBeNull();
  });
});

describe("--help", () => {
  it("prints the usage whatever the command, and does nothing else", async () => {
    for (const argv of [
      ["start", "--help"],
      ["stop", "-h"],
      ["skills", "install", project, "--help"],
      ["producer", "--help"],
    ]) {
      out = [];
      expect(await main(argv, hub), argv.join(" ")).toBe(0);
      expect(out).toEqual([USAGE]);
    }
    expect(existsSync(join(hub, "data"))).toBe(false);
    expect(existsSync(project)).toBe(false);
  });
});
