// The two Claude Code hooks of the consultant's project (docs/AGENTIC-SKILLS-DESIGN.md 3), run on the hub's own Node:
//   status  SessionStart: the state of the hub in at most six lines, one line when it is stopped, nothing when slow;
//   guard   PreToolUse:   refuses a tool call that would read a key of the hub into the conversation.
// Plus the merge of the hooks into the project's .claude/settings.local.json, which `kanopai skills install` calls.
// Node built-ins only, no import of the launcher: the guard runs before every Bash, Read and Grep call.
// The guard is a seat belt, not a security boundary: a script, a glob or an encoding gets past it.
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// biome-ignore lint/suspicious/noExplicitAny: untyped JSON of the MCP and of the settings, read field by field
type Json = any;

// --- status ------------------------------------------------------------------------------------------------------

/** Past this, the status gives up and prints nothing: a hook never delays a session. */
export const STATUS_BUDGET_MS = 2000;

function envOf(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(raw);
    if (m === null) continue;
    let v = m[2] as string;
    if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0])) v = v.slice(1, -1);
    out[m[1] as string] = v;
  }
  return out;
}

async function call(url: string, key: string, tool: string, args: Record<string, unknown>, signal: AbortSignal) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
    signal,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${tool}: HTTP ${res.status}`);
  const json = text.trimStart().startsWith("{")
    ? JSON.parse(text)
    : JSON.parse(
        text
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5))
          .join(""),
      );
  const result = json.result ?? {};
  if (json.error || result.isError) throw new Error(`${tool}: refused`);
  return result.structuredContent ?? JSON.parse(result.content?.[0]?.text ?? "{}");
}

const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

function cell(row: Json, columns: readonly string[], name: string): Json {
  return Array.isArray(row) ? row[columns.indexOf(name)] : row?.[name];
}

/** The lines of the status from the hub's answers; pending and unread are null when their call failed or was not made. */
export function statusLines(a: {
  version: string;
  url: string;
  at: Date;
  applications: Json;
  graphs: Json;
  anchor: string | null;
  pending: Json | null;
  unread: Json | null;
}): string[] {
  const hhmm = a.at.toTimeString().slice(0, 5);
  const lines = [
    `KanopAI hub ${a.version} is up at ${a.url} (state read at ${hhmm} by the session hook; check list_graphs before saying a graph is missing).`,
  ];
  const apps = (a.applications.items ?? []).map((e: Json) => String(e.natural_key).replace(/^application:/, ""));
  lines.push(
    `Applications declared: ${apps.length}${a.applications.next_cursor ? "+" : ""}` +
      (apps.length > 0 ? ` (${cut(apps.join(", "), 160)})` : ': none yet, "kanopai app add" declares them') +
      (a.anchor ? `; current ${a.anchor}.` : "."),
  );
  const byApp = new Map<string, { ontologies: Set<string>; last: string }>();
  for (const g of a.graphs.items ?? []) {
    for (const s of (g.scope ?? []) as string[]) {
      if (!s.startsWith("application:")) continue;
      const e = byApp.get(s) ?? { ontologies: new Set<string>(), last: "" };
      e.ontologies.add(String(g.ontology));
      const at = String(g.version_at ?? "").slice(0, 10);
      if (at > e.last) e.last = at;
      byApp.set(s, e);
    }
  }
  const graphs = [...byApp].map(
    ([app, e]) => `${app.replace(/^application:/, "")}: ${[...e.ontologies].sort().join(", ")} (${e.last})`,
  );
  lines.push(
    graphs.length === 0
      ? "Graphs: none loaded for an application yet."
      : `Graphs by application, last load: ${cut(graphs.join("; "), 300)}${a.graphs.next_cursor ? "; more: list_graphs" : ""}.`,
  );
  if (a.pending) {
    const byNature = Object.entries((a.pending.counts?.by_nature ?? {}) as Record<string, number>).filter(
      ([, n]) => n > 0,
    );
    lines.push(
      `Pending decisions on ${a.anchor}: ${byNature.length === 0 ? "none" : byNature.map(([k, n]) => `${k} ${n}`).join(", ")}.`,
    );
  }
  if (a.unread) {
    const columns = ((a.unread.columns ?? []) as Json[]).map((c) => (typeof c === "string" ? c : c.name));
    // Calls to outside libraries are counted gaps nobody has to read: they would crowd out the gaps that matter.
    const rows = ((a.unread.rows ?? []) as Json[])
      .filter((r) => cell(r, columns, "reason") !== "external_dependency")
      .slice(0, 3)
      .map((r) => {
        const ext = cell(r, columns, "extension");
        return `${cell(r, columns, "graph")} ${cell(r, columns, "kind")} ${cell(r, columns, "reason")}${ext ? ` .${ext}` : ""} x${cell(r, columns, "gap_nodes")}`;
      });
    lines.push(
      `Not read (view:unread_material, top 3): ${rows.length === 0 ? "nothing" : rows.join("; ")}. Detail: kanopai status --parts.`,
    );
  }
  return lines.slice(0, 6);
}

/** A refused connection: nothing listens on the hub's port, the hub is stopped (known at once, unlike a slow hub). */
function refused(e: unknown): boolean {
  const cause = (e as { cause?: { code?: string; errors?: { code?: string }[] } })?.cause;
  return cause?.code === "ECONNREFUSED" || (cause?.errors ?? []).some((x) => x?.code === "ECONNREFUSED");
}

/** The one line of a stopped hub: the agent says it and does not try the hub's tools. */
export function stoppedLine(root: string, windows = process.platform === "win32"): string {
  const launcher = join(root, windows ? "kanopai.cmd" : "kanopai.sh").replaceAll("\\", "/");
  return `KanopAI hub is not running: \`${launcher} start\` starts it (the consultant's choice); its tools fail until then.`;
}

/** The status of the hub at <root>: one line when it is stopped, [] when not configured, refusing or past the budget. */
export async function hubStatus(root: string, now = new Date(), budgetMs = STATUS_BUDGET_MS): Promise<string[]> {
  const envFile = join(root, "config", "kanopai.env");
  if (!existsSync(envFile)) return [];
  const kv = envOf(readFileSync(envFile, "utf8"));
  const key = kv.KANOPAI_KEY_READER;
  if (!key) return [];
  const bind = kv.KANOPAI_BIND_ADDRESS || "127.0.0.1";
  const host = bind === "0.0.0.0" || bind === "::" ? "127.0.0.1" : bind;
  const base = `http://${host}:${kv.KANOPAI_PORT || "3000"}`;
  const url = `${base}/mcp`;
  let version = "dev";
  try {
    version = JSON.parse(readFileSync(join(root, "VERSIONS.json"), "utf8")).kanopai ?? "dev";
  } catch {}
  const signal = AbortSignal.timeout(budgetMs);
  const platform = kv.KANOPAI_PLATFORM || kv.KANOPAI_APP;
  const anchor = platform ? `application:${platform}` : null;
  const optional = (p: Promise<Json>) => p.catch(() => null);
  try {
    const [applications, graphs, pending, unread] = await Promise.all([
      call(url, key, "find_anchors", { anchor_type: "application", limit: 100 }, signal),
      call(url, key, "list_graphs", { limit: 100 }, signal),
      anchor ? optional(call(url, key, "list_pending_decisions", { anchor_id: anchor, limit: 1 }, signal)) : null,
      anchor
        ? optional(
            call(url, key, "run_view", { view: "view:unread_material", parameters: { application: anchor } }, signal),
          )
        : null,
    ]);
    return statusLines({ version, url: base, at: now, applications, graphs, anchor, pending, unread });
  } catch (e) {
    return refused(e) ? [stoppedLine(root)] : [];
  }
}

// --- guard -------------------------------------------------------------------------------------------------------

const KEY_FILE = /(^|[\\/\s"'=:])kanopai\.env\b/i;
const KEY_VARIABLE =
  /\b(KANOPAI_API_KEY|KANOPAI_PRODUCER_KEY|KANOPAI_KEY_[A-Z0-9_]+|NEO4J_PASSWORD|KANOPAI_READER_PASSWORD)\b/;
/** The one form that hands the agent's own key to a command without showing it (docs: AGENT.md, nobody at the keyboard). */
const OWN_KEY_HANDOVER =
  /KANOPAI_API_KEY="\$\(sed -n 's\/\^KANOPAI_KEY_AGENT=\/\/p' (?:"[^"]*kanopai\.env"|'[^']*kanopai\.env'|[^\s"')]*kanopai\.env)\)"/g;
const ENV_GLOB = /\*[^\s"';|&]*\.env\b|kanopai[^\s"';|&]*\*|\.env\*/i;
const PRINTS =
  /^(?:sudo\s+)?(?:echo|printf|print|printenv|cat|type|more|less|head|tail|write-output|write-host|out-host|say)\b/i;
const SCRIPT_PRINTS = /console\.log|process\.stdout|\bprint\s*\(|\bputs\b|System\.out/;
const ENV_DUMP =
  /^(?:sudo\s+)?(?:env|printenv|set|export(?:\s+-p)?|declare(?:\s+-[a-zA-Z]+)*|typeset|compgen\s+-v|get-variable|gv)\s*$/i;
const PS_ENV_DRIVE = /\b(?:get-childitem|gci|dir|ls|get-item|gi|get-content|gc)\s+env:/i;

const INSTEAD_FILE =
  "Instead: `kanopai status` for the state of the hub, `kanopai keys` for the principals without their keys. Your key is " +
  "KANOPAI_API_KEY in your terminal, set by the consultant. With nobody at the keyboard, hand your own key to one command " +
  "without showing it: KANOPAI_API_KEY=\"$(sed -n 's/^KANOPAI_KEY_AGENT=//p' <hub>/config/kanopai.env)\" <command>.";
const INSTEAD_PRINT = 'Instead, check that a key is set without showing it: [ -n "$KANOPAI_API_KEY" ] && echo set.';

const refusal = (what: string, instead: string) =>
  `KanopAI key guard: ${what}; a key read into the conversation leaves the client's machine with it. ${instead}`;

function within(child: string, parent: string): boolean {
  const c = resolve(child).replaceAll("\\", "/").toLowerCase();
  const p = resolve(parent).replaceAll("\\", "/").toLowerCase();
  return c === p || c.startsWith(p.endsWith("/") ? p : `${p}/`);
}

function segments(command: string): string[] {
  return command
    .split(/\|\|?|&&|;|\r?\n|`|\$\(|\)/)
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

/** Why a command would show a key, or null. */
export function commandRefusal(command: string): string | null {
  const rest = command.replace(OWN_KEY_HANDOVER, "KANOPAI_API_KEY=x");
  if (KEY_FILE.test(rest))
    return refusal("this command reads config/kanopai.env, the file of the hub's keys", INSTEAD_FILE);
  for (const s of segments(rest)) {
    if (/\bkeys\b.*--show\b/i.test(s))
      return refusal(
        "`kanopai keys --show` prints every key; the consultant runs it at his own terminal",
        INSTEAD_FILE,
      );
    if (ENV_DUMP.test(s) || PS_ENV_DRIVE.test(s))
      return refusal("this command prints the environment, which holds your key", INSTEAD_PRINT);
    if (KEY_VARIABLE.test(s) && (PRINTS.test(s) || SCRIPT_PRINTS.test(s) || /^\$env:\w+$/i.test(s)))
      return refusal("this command prints a key variable", INSTEAD_PRINT);
  }
  return null;
}

/** Why a tool call would read a key, or null. Paths are resolved against the session's folder. */
export function guardRefusal(input: Json, hubRoot: string): string | null {
  const tool = String(input?.tool_name ?? "");
  const args = input?.tool_input ?? {};
  const cwd = typeof input?.cwd === "string" ? input.cwd : process.cwd();
  const keyFile = (p: unknown) => typeof p === "string" && /(^|[\\/])kanopai\.env/i.test(p.trim());
  if (tool === "Bash" || tool === "PowerShell") {
    if (typeof args.command !== "string") return null;
    // A glob that names the key file without its name: refused in the hub's config folder, or next to "config".
    if (
      ENV_GLOB.test(args.command) &&
      (within(cwd, join(hubRoot, "config")) || /(^|[\\/\s"'])config\b/.test(args.command))
    )
      return refusal(
        "this command reads the .env files of the hub's config folder, kanopai.env among them",
        INSTEAD_FILE,
      );
    return commandRefusal(args.command);
  }
  if (tool === "Read" && keyFile(args.file_path))
    return refusal(`${args.file_path} holds the hub's keys`, INSTEAD_FILE);
  if (tool === "Grep") {
    if (keyFile(args.path) || keyFile(args.glob)) return refusal("this search reads config/kanopai.env", INSTEAD_FILE);
    const searched = typeof args.path === "string" && args.path !== "" ? args.path : cwd;
    const abs = isAbsolute(searched) ? searched : resolve(cwd, searched);
    if (within(join(hubRoot, "config"), abs))
      return refusal(
        "this search covers the hub's config folder, where config/kanopai.env holds the keys",
        "Instead: search a narrower folder (the project, or <hub>/app, <hub>/docs, <hub>/skills).",
      );
  }
  return null;
}

// --- the settings of the consultant's project ----------------------------------------------------------------------

export const SETTINGS_FILE = "settings.local.json";
/** What the project's settings held before the first install, to put back on uninstall. */
export const SETTINGS_BACKUP = "kanopai-settings-before.json";
const OURS = "agent-hooks.ts";

/** The exec form of a hook (`args`) exists since this Claude Code version; an older one would not run the hooks. */
export const HOOKS_MIN_CLAUDE = "2.1.139";

/** Whether `claude --version` names a version that runs the hooks; null when the text names no version. */
export function claudeRunsHooks(versionText: string): boolean | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(versionText);
  if (m === null) return null;
  const have = m.slice(1, 4).map(Number);
  const need = HOOKS_MIN_CLAUDE.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (have[i] !== need[i]) return (have[i] as number) > (need[i] as number);
  return true;
}

/**
 * The two hooks in exec form (`command` + `args`, no shell): a path with spaces and node.exe need no quoting, the same
 * entry works whether Claude Code runs Git Bash or PowerShell. No `onFailure: "block"`: a hook that cannot run (the hub
 * folder moved or deleted) lets the tool call go, so the consultant's session keeps working without the hub.
 */
export function hookEntries(node: string, hooksFile: string): Record<string, Json[]> {
  const slash = (p: string) => p.replaceAll("\\", "/");
  const handler = (name: string) => ({
    type: "command",
    command: slash(node),
    args: ["--disable-warning=ExperimentalWarning", slash(hooksFile), name],
    timeout: 5,
  });
  return {
    SessionStart: [{ matcher: "startup|resume|clear|compact", hooks: [handler("status")] }],
    PreToolUse: [{ matcher: "Bash|PowerShell|Read|Grep", hooks: [handler("guard")] }],
  };
}

const isObject = (v: unknown): v is Record<string, Json> => v !== null && typeof v === "object" && !Array.isArray(v);
const ours = (handler: Json) => JSON.stringify(handler).includes(OURS);

/** The settings without our hooks; groups and events left empty by the removal go too. Null when the shape is not ours to edit. */
export function withoutOurHooks(doc: Json): Json | null {
  if (!isObject(doc)) return null;
  if (doc.hooks === undefined) return doc;
  if (!isObject(doc.hooks)) return null;
  const hooks: Record<string, Json[]> = {};
  for (const [event, groups] of Object.entries(doc.hooks)) {
    if (!Array.isArray(groups)) return null;
    const kept: Json[] = [];
    for (const g of groups) {
      if (!isObject(g) || !Array.isArray(g.hooks)) {
        kept.push(g);
        continue;
      }
      const left = g.hooks.filter((h: Json) => !ours(h));
      if (left.length === g.hooks.length) kept.push(g);
      else if (left.length > 0) kept.push({ ...g, hooks: left });
    }
    if (kept.length > 0) hooks[event] = kept;
  }
  const { hooks: _, ...rest } = doc;
  return Object.keys(hooks).length > 0 ? { ...rest, hooks } : rest;
}

export type MergeState = "written" | "merged" | "unchanged" | "unreadable";

/** The project's settings with our two hooks, the consultant's own entries kept; a reinstall replaces ours only. */
export function mergeSettings(
  existing: string | null,
  entries: Record<string, Json[]>,
): { text: string | null; state: MergeState } {
  const render = (doc: Json) => `${JSON.stringify(doc, null, 2)}\n`;
  let doc: Json = {};
  if (existing !== null && existing.trim() !== "") {
    try {
      doc = JSON.parse(existing);
    } catch {
      return { text: null, state: "unreadable" };
    }
  }
  const clean = withoutOurHooks(doc);
  if (clean === null) return { text: null, state: "unreadable" };
  const hooks: Record<string, Json[]> = { ...(clean.hooks ?? {}) };
  for (const [event, groups] of Object.entries(entries)) hooks[event] = [...(hooks[event] ?? []), ...groups];
  const text = render({ ...clean, hooks });
  if (existing === null) return { text, state: "written" };
  return text === existing ? { text: null, state: "unchanged" } : { text, state: "merged" };
}

/**
 * The settings after an uninstall: exactly the text kept before the first install when nothing else changed since (null
 * text and `remove` when there was no file), else the current settings without our hooks.
 */
export function unmergeSettings(
  current: string | null,
  before: { existed: boolean; text: string } | null,
): { text: string | null; remove: boolean; state: "restored" | "cleaned" | "absent" | "unreadable" } {
  if (current === null) return { text: null, remove: false, state: "absent" };
  let doc: Json;
  try {
    doc = JSON.parse(current);
  } catch {
    return { text: null, remove: false, state: "unreadable" };
  }
  const clean = withoutOurHooks(doc);
  if (clean === null) return { text: null, remove: false, state: "unreadable" };
  if (before !== null) {
    let original: Json = {};
    try {
      original = before.existed && before.text.trim() !== "" ? JSON.parse(before.text) : {};
    } catch {
      original = undefined;
    }
    if (JSON.stringify(clean) === JSON.stringify(original))
      return before.existed
        ? { text: before.text, remove: false, state: "restored" }
        : { text: null, remove: true, state: "restored" };
  }
  return { text: `${JSON.stringify(clean, null, 2)}\n`, remove: false, state: "cleaned" };
}

// --- entry point -------------------------------------------------------------------------------------------------

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/** Exit code and output of a hook. Any failure of the hook itself lets the session go on (exit 0, nothing printed). */
export async function runHook(
  name: string,
  root: string,
  stdin: () => Promise<string>,
): Promise<{ code: number; out: string; err: string }> {
  try {
    if (name === "status") {
      const lines = await hubStatus(root);
      return { code: 0, out: lines.length > 0 ? `${lines.join("\n")}\n` : "", err: "" };
    }
    if (name === "guard") {
      const why = guardRefusal(JSON.parse(await stdin()), root);
      return why === null ? { code: 0, out: "", err: "" } : { code: 2, out: "", err: `${why}\n` };
    }
  } catch {}
  return { code: 0, out: "", err: "" };
}

if (import.meta.main) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  // The budget of the status is checked here too: whatever hangs, the hook ends silently.
  const timer = setTimeout(() => process.exit(0), STATUS_BUDGET_MS + 500);
  const r = await runHook(process.argv[2] ?? "", root, readStdin);
  clearTimeout(timer);
  process.stdout.write(r.out);
  process.stderr.write(r.err);
  process.exitCode = r.code;
}
