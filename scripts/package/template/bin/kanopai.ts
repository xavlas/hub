// The KanopAI field launcher (docs/DELIVERY-BRIEF.md section 3): one command surface over the bundled Neo4j, the
// server and the producers of the unzipped folder. It runs on the bundled Node (kanopai.sh, kanopai.cmd) and uses
// Node built-ins only, plus the yaml package of app/node_modules for `keys`.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  closeSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  unwatchFile,
  watchFile,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { totalmem } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  claudeRunsHooks,
  HOOKS_MIN_CLAUDE,
  hookEntries,
  mergeSettings,
  SETTINGS_BACKUP,
  SETTINGS_FILE,
  unmergeSettings,
} from "./agent-hooks.ts";

type Env = Record<string, string | undefined>;

// biome-ignore lint/suspicious/noExplicitAny: untyped JSON of the MCP, read field by field
type Json = any;

const WINDOWS = process.platform === "win32";

// --- layout ------------------------------------------------------------------------------------------------------

export interface Layout {
  root: string;
  java: string;
  javaHome: string;
  neo4jHome: string;
  codegraphShim: string;
  app: string;
  config: string;
  envFile: string;
  principals: string;
  neo4jTemplate: string;
  data: string;
  neo4jDir: string;
  neo4jConfDir: string;
  neo4jDataDir: string;
  kanopaiData: string;
  work: string;
  logs: string;
  run: string;
  skills: string;
  versions: string;
  mission: string;
  missionTemplate: string;
}

/** Where everything sits in the unzipped folder (docs/DELIVERY-BRIEF.md 3). */
export function layout(root: string, windows = WINDOWS): Layout {
  const data = join(root, "data");
  const neo4jDir = join(data, "neo4j");
  return {
    root,
    java: join(root, "runtime", "jre", "bin", windows ? "java.exe" : "java"),
    javaHome: join(root, "runtime", "jre"),
    neo4jHome: join(root, "runtime", "neo4j"),
    codegraphShim: join(root, "runtime", "codegraph", "node_modules", "@colbymchenry", "codegraph", "npm-shim.js"),
    app: join(root, "app"),
    config: join(root, "config"),
    envFile: join(root, "config", "kanopai.env"),
    principals: join(root, "config", "principals.yaml"),
    neo4jTemplate: join(root, "config", "neo4j.conf"),
    data,
    neo4jDir,
    neo4jConfDir: join(neo4jDir, "conf"),
    neo4jDataDir: join(neo4jDir, "data"),
    kanopaiData: join(data, "kanopai"),
    work: join(data, "work"),
    logs: join(data, "logs"),
    run: join(data, "run"),
    skills: join(root, "skills"),
    versions: join(root, "VERSIONS.json"),
    mission: join(root, "mission"),
    missionTemplate: join(root, "config", "mission"),
  };
}

// --- mission/ ----------------------------------------------------------------------------------------------------

/** The folders of the mission folder, the same in every mission (docs/AGENTIC-BRIEF.md 8.7). */
export const MISSION_DIRS = [
  "code",
  "docs/architecture",
  "docs/functional",
  "docs/operations",
  "database",
  "workshops",
  "misc",
  "survey",
  "deliverables",
] as const;

/** The files put in the mission folder when absent, from config/mission: the folder's README and the fiche. */
export const MISSION_FILES = ["README.md", "MISSION.md"] as const;

/**
 * Creates what is missing of the mission folder; returns what it created, relative to it ("" for the folder itself).
 * Never overwrites nor empties anything: the folder is the consultant's, and an update moves it into the new folder.
 * Created at start rather than shipped in the zip, so that moving an existing one in never meets an empty copy.
 */
export function ensureMissionFolder(mission: string, template: string): string[] {
  const created: string[] = [];
  if (!existsSync(mission)) created.push("");
  for (const d of MISSION_DIRS) {
    const at = join(mission, ...d.split("/"));
    if (existsSync(at)) continue;
    mkdirSync(at, { recursive: true });
    created.push(`${d}/`);
  }
  for (const f of MISSION_FILES) {
    const at = join(mission, f);
    const from = join(template, f);
    if (existsSync(at) || !existsSync(from)) continue;
    copyFileSync(from, at);
    created.push(f);
  }
  return created;
}

// --- config/kanopai.env ------------------------------------------------------------------------------------------

/** The variables of config/kanopai.env besides the keys, with their defaults (docs/DELIVERY-BRIEF.md 3). */
export const ENV_DEFAULTS: Readonly<Record<string, string>> = {
  KANOPAI_PORT: "3000",
  NEO4J_BOLT_PORT: "7687",
  NEO4J_HTTP_PORT: "7474",
  KANOPAI_BIND_ADDRESS: "127.0.0.1",
  KANOPAI_APP: "",
  KANOPAI_SOURCE_ROOT: "",
  KANOPAI_SUBMIT_EXCLUDE_DIRS: "",
  // The language of the validation queue (list_pending_decisions): the field clients read French; a kanopai.env
  // written before the variable existed gets it from here.
  KANOPAI_LANGUAGE: "fr",
};

/**
 * A random secret of 32 bytes, base64url: 43 characters, no character that a shell or a YAML file would mangle. Never
 * a leading "-": neo4j-admin takes the password as an argument and would read it as an option.
 */
export function randomSecret(): string {
  for (;;) {
    const s = randomBytes(32).toString("base64url");
    if (!s.startsWith("-")) return s;
  }
}

/** The api_key_env names of principals.yaml, in file order (a line scan: the file format is ours). */
export function keyVariables(principalsYaml: string): string[] {
  const names: string[] = [];
  for (const m of principalsYaml.matchAll(/^\s*api_key_env:\s*["']?([A-Za-z_][A-Za-z0-9_]*)["']?\s*(?:#.*)?$/gm)) {
    const name = m[1] as string;
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/** The first config/kanopai.env: two passwords, one key per principal, the defaults with the given overrides. */
export function generateEnv(
  keyVars: readonly string[],
  options: { secret?: () => string; now?: Date; overrides?: Readonly<Record<string, string>> } = {},
): string {
  const secret = options.secret ?? randomSecret;
  const values = { ...ENV_DEFAULTS, ...(options.overrides ?? {}) };
  const lines = [
    `# KanopAI hub configuration, generated by "kanopai start" on ${(options.now ?? new Date()).toISOString()}.`,
    "# Read at every start: edit a value by hand, then restart (kanopai stop, kanopai start). Never share this file:",
    "# it holds the Neo4j passwords and the API key of every principal of config/principals.yaml.",
    "",
    "# Neo4j admin password: applied at the first start only (neo4j-admin set-initial-password).",
    `NEO4J_PASSWORD=${secret()}`,
    "# Password of the read-only Neo4j user kanopai_reader (Neo4j Browser, Bolt).",
    `KANOPAI_READER_PASSWORD=${secret()}`,
    "",
    "# API keys, one per principal (api_key_env of config/principals.yaml): Authorization: Bearer <key>.",
    ...keyVars.map((v) => `${v}=${secret()}`),
    "",
    "# Ports and listen address. 127.0.0.1 keeps the hub on this machine.",
    `KANOPAI_PORT=${values.KANOPAI_PORT}`,
    `NEO4J_BOLT_PORT=${values.NEO4J_BOLT_PORT}`,
    `NEO4J_HTTP_PORT=${values.NEO4J_HTTP_PORT}`,
    `KANOPAI_BIND_ADDRESS=${values.KANOPAI_BIND_ADDRESS}`,
    "",
    '# Current application (set by "kanopai app add <name>") and the code shown in /app excerpts (set by "kanopai index").',
    `KANOPAI_APP=${values.KANOPAI_APP}`,
    `KANOPAI_SOURCE_ROOT=${values.KANOPAI_SOURCE_ROOT}`,
    "",
    '# Directories left out of the submission by "kanopai submit" (comma-separated names or paths from the code root, e.g.',
    "# test,tools,out or src/generated): their files, symbols and edges are dropped; the index itself is untouched.",
    `KANOPAI_SUBMIT_EXCLUDE_DIRS=${values.KANOPAI_SUBMIT_EXCLUDE_DIRS}`,
    "",
    "# Language of the reasons and suggested actions of the validation queue, for people and agents alike: fr or en.",
    `KANOPAI_LANGUAGE=${values.KANOPAI_LANGUAGE}`,
    "",
  ];
  return lines.join("\n");
}

/** KEY=VALUE lines; comments and blank lines ignored; one pair of surrounding quotes removed. */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0])) {
      value = value.slice(1, -1);
    }
    out[line.slice(0, eq).trim()] = value;
  }
  return out;
}

/** The key variables of principals.yaml that kanopai.env does not hold yet (a hub started from an older zip). */
export function missingKeys(envText: string, keyVars: readonly string[]): string[] {
  const kv = parseEnv(envText);
  return keyVars.filter((v) => !kv[v]);
}

/** Replaces the line of key, or appends it; comments and the order of the other lines are kept. */
export function setEnvValue(text: string, key: string, value: string): string {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex((l) => l.trim().startsWith(`${key}=`));
  if (i >= 0) lines[i] = `${key}=${value}`;
  else {
    if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    lines.push(`${key}=${value}`, "");
  }
  return lines.join("\n");
}

// --- neo4j.conf --------------------------------------------------------------------------------------------------

/** Settings the launcher writes itself: a value for them in config/neo4j.conf is dropped. */
export const MANAGED_NEO4J_SETTINGS: readonly string[] = [
  "server.directories.data",
  "server.directories.logs",
  "server.directories.run",
  "server.directories.import",
  "server.default_listen_address",
  "server.default_advertised_address",
  "server.bolt.enabled",
  "server.bolt.listen_address",
  "server.bolt.advertised_address",
  "server.http.enabled",
  "server.http.listen_address",
  "server.http.advertised_address",
  "server.https.enabled",
];

// --- memory sizes ------------------------------------------------------------------------------------------------

const GB = 1024 ** 3;

/** From this much RAM the hub gets the larger sizes (a graph of 2 to 3 times the pilot's on a 4-core machine). */
export const LARGE_MACHINE_BYTES = 16 * GB;

export interface MemorySizes {
  tier: "small" | "large";
  heapInitial: string;
  heapMax: string;
  pageCache: string;
  serverNodeOptions: string;
}

/** The sizes of Neo4j and of the server for a machine; the small tier is the one of config/neo4j.conf. */
export function memorySizes(totalBytes: number): MemorySizes {
  if (totalBytes >= LARGE_MACHINE_BYTES)
    return {
      tier: "large",
      heapInitial: "2g",
      heapMax: "2g",
      pageCache: "1g",
      serverNodeOptions: "--max-old-space-size=1536",
    };
  return {
    tier: "small",
    heapInitial: "512m",
    heapMax: "1g",
    pageCache: "512m",
    serverNodeOptions: "--max-old-space-size=768",
  };
}

/** The sizes kept in kanopai.env, or null when one is missing (the first start since they exist). */
export function storedMemory(kv: Readonly<Record<string, string>>): MemorySizes | null {
  const { NEO4J_HEAP_INITIAL: heapInitial, NEO4J_HEAP_MAX: heapMax, NEO4J_PAGECACHE: pageCache } = kv;
  const serverNodeOptions = kv.KANOPAI_SERVER_NODE_OPTIONS;
  if (!heapInitial || !heapMax || !pageCache || !serverNodeOptions) return null;
  const tier = kv.KANOPAI_MEMORY_TIER === "large" ? "large" : "small";
  return { tier, heapInitial, heapMax, pageCache, serverNodeOptions };
}

/** One line for the start and status commands. */
export function memoryLine(m: MemorySizes): string {
  const node = m.serverNodeOptions.replace("--max-old-space-size=", "");
  return `${m.tier} machine, Neo4j heap ${m.heapInitial}/${m.heapMax}, page cache ${m.pageCache}, server ${node} MB`;
}

export interface Neo4jPlaces {
  data: string;
  logs: string;
  run: string;
  import: string;
  bind: string;
  boltPort: string;
  httpPort: string;
  /** Replaces the heap and page cache settings of the template when given. */
  memory?: MemorySizes;
}

const MEMORY_NEO4J_SETTINGS: readonly string[] = [
  "server.memory.heap.initial_size",
  "server.memory.heap.max_size",
  "server.memory.pagecache.size",
];

/** Forward slashes: Java takes them on Windows, and a backslash is an escape in some settings readers. */
function slashes(p: string): string {
  return p.replaceAll("\\", "/");
}

/** config/neo4j.conf without the managed settings, then the managed settings of this folder. */
export function renderNeo4jConf(template: string, p: Neo4jPlaces): string {
  const kept = template.split(/\r?\n/).filter((line) => {
    const t = line.trim();
    if (t.startsWith("#")) return true;
    const eq = t.indexOf("=");
    if (eq < 0) return true;
    const name = t.slice(0, eq).trim();
    return !MANAGED_NEO4J_SETTINGS.includes(name) && !(p.memory && MEMORY_NEO4J_SETTINGS.includes(name));
  });
  const memory = p.memory
    ? [
        "",
        `# Sized to this machine at the first start (${p.memory.tier}); the values are NEO4J_HEAP_* and NEO4J_PAGECACHE in config/kanopai.env.`,
        `server.memory.heap.initial_size=${p.memory.heapInitial}`,
        `server.memory.heap.max_size=${p.memory.heapMax}`,
        `server.memory.pagecache.size=${p.memory.pageCache}`,
      ]
    : [];
  while (kept.length > 0 && kept[kept.length - 1]?.trim() === "") kept.pop();
  return [
    ...kept,
    ...memory,
    "",
    "# Written by the launcher at every start from config/kanopai.env (do not edit here: data/neo4j/conf is rewritten).",
    `server.directories.data=${slashes(p.data)}`,
    `server.directories.logs=${slashes(p.logs)}`,
    `server.directories.run=${slashes(p.run)}`,
    `server.directories.import=${slashes(p.import)}`,
    `server.default_listen_address=${p.bind}`,
    "server.default_advertised_address=localhost",
    "server.bolt.enabled=true",
    `server.bolt.listen_address=:${p.boltPort}`,
    `server.bolt.advertised_address=:${p.boltPort}`,
    "server.http.enabled=true",
    `server.http.listen_address=:${p.httpPort}`,
    `server.http.advertised_address=:${p.httpPort}`,
    "server.https.enabled=false",
    "",
  ].join("\n");
}

/** The last value of a setting in a neo4j.conf text, or null. */
function setting(conf: string, name: string): string | null {
  let found: string | null = null;
  for (const line of conf.split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith(`${name}=`)) found = t.slice(name.length + 1).trim();
  }
  return found;
}

/**
 * The java command line of Neo4j's own bootloader (`neo4j console --dry-run` of 5.26), without the bootloader JVM:
 * class path plugins, conf, lib; every server.jvm.additional; UTF-8; the heap sizes; CommunityEntryPoint.
 */
export function neo4jJavaArgs(conf: string, home: string, confDir: string, pathDelimiter = delimiter): string[] {
  const additional = conf
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("server.jvm.additional="))
    .map((l) => l.slice("server.jvm.additional=".length).trim())
    .filter((v) => v !== "");
  const heap: string[] = [];
  const initial = setting(conf, "server.memory.heap.initial_size");
  const max = setting(conf, "server.memory.heap.max_size");
  if (initial) heap.push(`-Xms${initial}`);
  if (max) heap.push(`-Xmx${max}`);
  return [
    "-cp",
    [join(home, "plugins", "*"), join(confDir, "*"), join(home, "lib", "*")].join(pathDelimiter),
    ...additional,
    "-Dfile.encoding=UTF-8",
    ...heap,
    "org.neo4j.server.CommunityEntryPoint",
    `--home-dir=${home}`,
    `--config-dir=${confDir}`,
    "--console-mode",
  ];
}

// --- the server's environment ------------------------------------------------------------------------------------

/** The loopback address to reach a service listening on bind. */
export function localAddress(bind: string): string {
  return bind === "0.0.0.0" || bind === "::" || bind === "" ? "127.0.0.1" : bind;
}

/** The environment of node app/server/src/main.ts, derived from config/kanopai.env (compose/podman-compose.yml). */
export function serverEnv(l: Layout, kv: Readonly<Record<string, string>>, version: string): Record<string, string> {
  const v = (k: string) => kv[k] ?? ENV_DEFAULTS[k] ?? "";
  const bolt = v("NEO4J_BOLT_PORT");
  const keys = Object.fromEntries(Object.entries(kv).filter(([k]) => k.startsWith("KANOPAI_KEY_")));
  return {
    ...keys,
    NEO4J_URI: `bolt://${localAddress(v("KANOPAI_BIND_ADDRESS"))}:${bolt}`,
    NEO4J_USER: "neo4j",
    NEO4J_PASSWORD: v("NEO4J_PASSWORD"),
    KANOPAI_READER_USER: "kanopai_reader",
    KANOPAI_READER_PASSWORD: v("KANOPAI_READER_PASSWORD"),
    KANOPAI_READ_LAYER_URL: `bolt://localhost:${bolt}`,
    KANOPAI_PRINCIPALS: l.principals,
    KANOPAI_AUDIENCES: join(l.config, "audiences.yaml"),
    KANOPAI_BRANDING: join(l.config, "branding.yaml"),
    KANOPAI_FRONTEND_DIR: join(l.app, "frontend", "dist"),
    KANOPAI_SOURCE_ROOT: v("KANOPAI_SOURCE_ROOT"),
    KANOPAI_LANGUAGE: v("KANOPAI_LANGUAGE"),
    KANOPAI_SEED_FILE: join(l.config, "seed-anchors.yaml"),
    KANOPAI_SEED_PRINCIPAL: "steward",
    KANOPAI_SEED_REVIEWER: "steward-2",
    KANOPAI_CATALOG: join(l.app, "catalog"),
    KANOPAI_DATA: l.kanopaiData,
    KANOPAI_PORT: v("KANOPAI_PORT"),
    KANOPAI_HOST: v("KANOPAI_BIND_ADDRESS"),
    KANOPAI_REQUIRE_KEYS: "1",
    KANOPAI_INSTANCE: kv.KANOPAI_INSTANCE || "field",
    KANOPAI_VERSION: version,
    NODE_OPTIONS: kv.KANOPAI_SERVER_NODE_OPTIONS || memorySizes(0).serverNodeOptions,
  };
}

/**
 * The producers the launcher runs, their directory under app/producers, the key variable they submit with, and whether
 * they are a shipped reader: a reader writes as its own principal (producerKey), the others as their caller.
 */
export const PRODUCERS: Readonly<Record<string, { dir: string; key: string | null; reader: boolean }>> = {
  codegraph: { dir: "codegraph", key: "KANOPAI_KEY_CODEGRAPH", reader: true },
  database: { dir: "database", key: "KANOPAI_KEY_DDL", reader: true },
  "data-access": { dir: "data-access", key: "KANOPAI_KEY_SCAN", reader: true },
  descriptors: { dir: "descriptors", key: "KANOPAI_KEY_SCAN", reader: true },
  functional: { dir: "functional", key: "KANOPAI_KEY_FUNCTIONAL", reader: false },
  elevation: { dir: "elevation", key: "KANOPAI_KEY_ELEVATION", reader: false },
  // The process CLI picks KANOPAI_KEY_PROCESS or KANOPAI_KEY_READER per command itself.
  process: { dir: "process", key: null, reader: false },
  // The workshop signs human evidence: the consultant's person key.
  workshop: { dir: "workshop", key: "KANOPAI_KEY_OPERATOR", reader: false },
  "web-ui": { dir: "web-ui", key: "KANOPAI_KEY_WEBUI", reader: true },
  "transaction-engine": { dir: "transaction-engine", key: "KANOPAI_KEY_TX", reader: true },
  // Start points outside HTTP (schedules, message consumers, commands, mains) and the queues (batch 1.0.0).
  batch: { dir: "batch", key: "KANOPAI_KEY_BATCH", reader: true },
};

/** The variable that gives a shipped reader another key than its own; KANOPAI_API_KEY never does. */
export const PRODUCER_KEY_OVERRIDE = "KANOPAI_PRODUCER_KEY";

/**
 * The key a producer submits with. A shipped reader (and "kanopai submit", the code reader) writes as its own principal
 * whatever KANOPAI_API_KEY the terminal holds: that variable is the agent's key for .mcp.json, which may not write the
 * readers' graphs. KANOPAI_PRODUCER_KEY overrides it. The other producers (the journey writer, the chain, the process
 * and workshop commands) write as their caller: the terminal's KANOPAI_API_KEY, else their own key. The chain
 * ("producer elevation chain", asReader) is derived from the readers' graphs and written like them, with its own key.
 * Returns the variable of kanopai.env to read (null when the key comes from the terminal) and whether a terminal key
 * was set aside, never a key.
 */
export function producerKey(
  name: string,
  terminal: Readonly<Record<string, string | undefined>>,
  asReader = PRODUCERS[name]?.reader ?? false,
): { from: "own" | "terminal" | "override"; variable: string | null; setAside: boolean } {
  const spec = PRODUCERS[name];
  if (!spec?.key) return { from: "terminal", variable: null, setAside: false };
  if (asReader) {
    if (terminal[PRODUCER_KEY_OVERRIDE]) return { from: "override", variable: null, setAside: false };
    return { from: "own", variable: spec.key, setAside: Boolean(terminal.KANOPAI_API_KEY) };
  }
  if (terminal.KANOPAI_API_KEY) return { from: "terminal", variable: null, setAside: false };
  return { from: "own", variable: spec.key, setAside: false };
}

// --- small helpers -----------------------------------------------------------------------------------------------

class LauncherError extends Error {}

function fail(message: string): never {
  throw new LauncherError(message);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function readText(file: string): string {
  return readFileSync(file, "utf8");
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function pidFile(l: Layout, name: string): string {
  return join(l.run, `${name}.pid`);
}

function readPid(l: Layout, name: string): number | null {
  const file = pidFile(l, name);
  if (!existsSync(file)) return null;
  const pid = Number.parseInt(readText(file).trim(), 10);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

function runningPid(l: Layout, name: string): number | null {
  const pid = readPid(l, name);
  return pid !== null && isAlive(pid) ? pid : null;
}

/** The error code of a failed listen, or null when the port is free. */
export function portError(host: string, port: number): Promise<string | null> {
  return new Promise((resolvePromise) => {
    const s = createServer();
    s.once("error", (e: NodeJS.ErrnoException) => resolvePromise(e.code ?? e.message));
    s.listen(port, host, () => s.close(() => resolvePromise(null)));
  });
}

/** Only EADDRINUSE means that something else holds the port; EPERM, EACCES or EADDRNOTAVAIL do not. */
export function portMessage(bind: string, port: number | string, code: string, hint: string): string {
  return code === "EADDRINUSE"
    ? `port ${bind}:${port} is in use: ${hint}`
    : `cannot listen on ${bind}:${port} (${code})`;
}

export const KEYS_HINT = 'The keys of every principal: "kanopai keys --show".';

/**
 * The operator key is printed only to a person at a terminal: an agent, a pipe or a log gets the file that holds it
 * (decision 30.12), so a key never lands in a tool result or a log file.
 */
export function operatorKeyNotice(key: string, interactive = true, envFile = "config/kanopai.env"): string {
  if (!interactive)
    return `\nThe operator key is in ${envFile} (KANOPAI_KEY_OPERATOR): not printed, the output is not a terminal.`;
  return `\nThe operator key (the person who runs the hub; also in config/kanopai.env):\n  ${key}`;
}

/** Standard output is a person's terminal (not an agent's tool, a pipe or a log). */
function interactiveOutput(): boolean {
  return process.stdout.isTTY === true;
}

function tail(file: string, lines: number): string {
  if (!existsSync(file)) return "";
  const size = statSync(file).size;
  const length = Math.min(size, 64 * 1024);
  const buf = Buffer.alloc(length);
  const fd = openSync(file, "r");
  try {
    readSync(fd, buf, 0, length, size - length);
  } finally {
    closeSync(fd);
  }
  return buf
    .toString("utf8")
    .split(/\r?\n/)
    .slice(-lines - 1)
    .join("\n");
}

function startDetached(l: Layout, name: string, command: string, args: string[], env: Env, logFile: string): number {
  mkdirSync(l.run, { recursive: true });
  mkdirSync(dirname(logFile), { recursive: true });
  const out = openSync(logFile, "a");
  try {
    const child = spawn(command, args, {
      cwd: l.root,
      env,
      detached: true,
      stdio: ["ignore", out, out],
      windowsHide: true,
    });
    if (child.pid === undefined) fail(`cannot start ${name}: ${command}`);
    child.unref();
    writeFileSync(pidFile(l, name), `${child.pid}\n`);
    return child.pid;
  } finally {
    closeSync(out);
  }
}

async function waitFor(what: string, pid: number, logFile: string, timeoutMs: number, ok: () => Promise<boolean>) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await ok()) return;
    if (!isAlive(pid)) fail(`${what} exited during startup; last lines of ${logFile}:\n${tail(logFile, 30)}`);
    if (Date.now() > deadline) fail(`${what} not ready after ${timeoutMs / 1000} s; see ${logFile}`);
    await sleep(1000);
  }
}

async function httpOk(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

async function stopPid(l: Layout, name: string, timeoutMs: number): Promise<boolean> {
  const pid = runningPid(l, name);
  rmSyncQuiet(pidFile(l, name), pid === null);
  if (pid === null) return false;
  if (WINDOWS) {
    // No signal reaches a detached console process on Windows: the tree is ended. The server resumes an interrupted
    // apply at its next start, and Neo4j recovers from its transaction log.
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } else {
    process.kill(pid, "SIGTERM");
  }
  const deadline = Date.now() + timeoutMs;
  while (isAlive(pid) && Date.now() < deadline) await sleep(500);
  if (isAlive(pid)) {
    if (WINDOWS) spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else process.kill(pid, "SIGKILL");
    await sleep(1000);
  }
  rmSyncQuiet(pidFile(l, name), true);
  return true;
}

function rmSyncQuiet(file: string, when: boolean): void {
  if (when) rmSync(file, { force: true });
}

/** The executable bits a zip extractor may have dropped (POSIX only). */
function ensureExecutable(l: Layout): void {
  if (WINDOWS) return;
  const files = [l.java, join(l.neo4jHome, "bin", "neo4j"), join(l.neo4jHome, "bin", "neo4j-admin")];
  const cg = join(l.root, "runtime", "codegraph", "node_modules", "@colbymchenry");
  if (existsSync(cg)) {
    for (const d of readdirSync(cg)) files.push(join(cg, d, "bin", "codegraph"), join(cg, d, "node"));
  }
  const jreBin = join(l.javaHome, "bin");
  if (existsSync(jreBin)) for (const f of readdirSync(jreBin)) files.push(join(jreBin, f));
  const jspawn = join(l.javaHome, "lib", "jspawnhelper");
  files.push(jspawn);
  for (const f of files) {
    if (!existsSync(f)) continue;
    const mode = statSync(f).mode;
    if ((mode & 0o111) !== 0o111) chmodSync(f, mode | 0o755);
  }
}

/**
 * The workspace links of app/ (app/links.json, written by the build): pnpm links @kanopai/* packages into the
 * node_modules of their dependents, and a zip holds no link. A junction on Windows (no privilege needed), a
 * relative symbolic link elsewhere. Node resolves them to app/<package>/src, outside node_modules, so type
 * stripping applies.
 */
export function ensureLinks(app: string, windows = WINDOWS): number {
  const file = join(app, "links.json");
  if (!existsSync(file)) return 0;
  const links = JSON.parse(readText(file)) as { path: string; target: string }[];
  let made = 0;
  for (const link of links) {
    const at = join(app, link.path);
    const target = join(app, link.target);
    // A Windows junction holds an absolute path: once the folder is moved or unzipped elsewhere, it points to the old
    // place. A link that does not lead to its target is replaced; a real folder at its place is left alone.
    let present = false;
    try {
      present = !lstatSync(at).isSymbolicLink() || realpathSync(at) === realpathSync(target);
    } catch {
      present = false;
    }
    if (present) continue;
    rmSync(at, { force: true });
    mkdirSync(dirname(at), { recursive: true });
    if (windows) symlinkSync(target, at, "junction");
    else symlinkSync(relativeTo(dirname(at), target), at, "dir");
    made++;
  }
  return made;
}

function relativeTo(from: string, to: string): string {
  const a = resolve(from).split(/[\\/]/);
  const b = resolve(to).split(/[\\/]/);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/") || ".";
}

// --- MCP ---------------------------------------------------------------------------------------------------------

export class McpError extends Error {
  code: string;
  constructor(tool: string, code: string, message: string) {
    super(`${tool}: ${code}: ${message}`);
    this.code = code;
  }
}

/** One stateless JSON-RPC tools/call (README "Connect an agent to the MCP"): the structured result, or McpError. */
export async function mcpCall(url: string, key: string, tool: string, args: Record<string, unknown>): Promise<Json> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) throw new McpError(tool, res.status === 401 ? "UNAUTHENTICATED" : `HTTP_${res.status}`, text);
  const json = text.trimStart().startsWith("{")
    ? JSON.parse(text)
    : JSON.parse(
        text
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5))
          .join(""),
      );
  if (json.error) throw new McpError(tool, "RPC", JSON.stringify(json.error));
  const result = json.result ?? {};
  if (result.isError) {
    const raw = result.content?.[0]?.text ?? "";
    try {
      const e = JSON.parse(raw);
      const err = e.error ?? e;
      throw new McpError(tool, err.code ?? "ERROR", err.message ?? raw);
    } catch (e) {
      if (e instanceof McpError) throw e;
      throw new McpError(tool, "ERROR", raw);
    }
  }
  return result.structuredContent ?? JSON.parse(result.content?.[0]?.text ?? "{}");
}

// --- the hub -----------------------------------------------------------------------------------------------------

interface Hub {
  l: Layout;
  kv: Record<string, string>;
  version: string;
}

function readVersions(l: Layout): Record<string, string> {
  try {
    return JSON.parse(readText(l.versions)) as Record<string, string>;
  } catch {
    return {};
  }
}

function loadHub(l: Layout): Hub {
  if (!existsSync(l.envFile)) fail(`${l.envFile} does not exist yet: run "kanopai start" once`);
  return { l, kv: parseEnv(readText(l.envFile)), version: readVersions(l).kanopai ?? "dev" };
}

function mcpUrl(h: Hub): string {
  return `http://${localAddress(h.kv.KANOPAI_BIND_ADDRESS ?? "127.0.0.1")}:${h.kv.KANOPAI_PORT ?? "3000"}/mcp`;
}

function baseUrl(h: Hub): string {
  return mcpUrl(h).replace(/\/mcp$/, "");
}

function key(h: Hub, variable: string): string {
  const k = h.kv[variable];
  if (!k) fail(`${variable} is not set in ${h.l.envFile}`);
  return k;
}

interface PrincipalsDoc {
  solo_reviewer?: string;
  principals: { id: string; kind: string; team?: string; roles?: string[]; api_key_env?: string }[];
}

function principalsDoc(l: Layout): PrincipalsDoc {
  const require = createRequire(join(l.app, "package.json"));
  const yaml = require("yaml") as { parse(text: string): Json };
  return yaml.parse(readText(l.principals)) as PrincipalsDoc;
}

/**
 * The solo reviewer of principals.yaml (DESIGN.md 5.7) and the variable of his key in kanopai.env, or null when the
 * file declares none (a hub run by several people, or a principals.yaml written before v0.26).
 */
export function soloReviewer(doc: PrincipalsDoc): { id: string; team: string; keyVar: string } | null {
  const id = doc.solo_reviewer;
  if (!id) return null;
  const p = doc.principals.find((x) => x.id === id);
  if (!p?.api_key_env) fail(`solo_reviewer ${id} is not a principal of config/principals.yaml with an api_key_env`);
  return { id, team: p.team ?? "", keyVar: p.api_key_env };
}

function soloReviewerOf(h: Hub): ReturnType<typeof soloReviewer> {
  return soloReviewer(principalsDoc(h.l));
}

function updateEnvFile(l: Layout, values: Record<string, string>): void {
  let text = readText(l.envFile);
  for (const [k, v] of Object.entries(values)) text = setEnvValue(text, k, v);
  writeFileSync(l.envFile, text, { mode: 0o600 });
}

/** Writes config/kanopai.env when absent; true when it did (the first run). */
function ensureEnvFile(l: Layout, overrides: Record<string, string>): boolean {
  if (existsSync(l.envFile)) {
    const missing = missingKeys(readText(l.envFile), keyVariables(readText(l.principals)));
    const added = Object.fromEntries(missing.map((v) => [v, randomSecret()]));
    if (Object.keys(overrides).length + missing.length > 0) updateEnvFile(l, { ...added, ...overrides });
    if (missing.length > 0) console.log(`config: added a key for ${missing.join(", ")} (new principals of this zip)`);
    return false;
  }
  const vars = keyVariables(readText(l.principals));
  writeFileSync(l.envFile, generateEnv(vars, { overrides }), { mode: 0o600 });
  return true;
}

/** Sizes Neo4j and the server to this machine once; later starts keep the stored values (hand edits included). */
function sizeMemory(l: Layout): void {
  if (storedMemory(parseEnv(readText(l.envFile)))) return;
  const m = memorySizes(totalmem());
  updateEnvFile(l, {
    KANOPAI_MEMORY_TIER: m.tier,
    NEO4J_HEAP_INITIAL: m.heapInitial,
    NEO4J_HEAP_MAX: m.heapMax,
    NEO4J_PAGECACHE: m.pageCache,
    KANOPAI_SERVER_NODE_OPTIONS: m.serverNodeOptions,
  });
  console.log(`memory: ${memoryLine(m)} (${(totalmem() / GB).toFixed(1)} GB of RAM)`);
}

async function startNeo4j(h: Hub): Promise<void> {
  const { l, kv } = h;
  const bind = kv.KANOPAI_BIND_ADDRESS || "127.0.0.1";
  const httpPort = kv.NEO4J_HTTP_PORT || "7474";
  const boltPort = kv.NEO4J_BOLT_PORT || "7687";
  const logFile = join(l.logs, "neo4j-console.log");
  const check = () => httpOk(`http://${localAddress(bind)}:${httpPort}/`);
  if (runningPid(l, "neo4j") !== null) {
    console.log(`neo4j: already running (pid ${runningPid(l, "neo4j")})`);
    return;
  }
  for (const port of [boltPort, httpPort]) {
    const code = await portError(bind, Number(port));
    if (code) fail(portMessage(bind, port, code, `stop what uses it, or change the port in ${l.envFile}`));
  }
  for (const d of [l.neo4jConfDir, l.neo4jDataDir, join(l.neo4jDir, "run"), join(l.neo4jDir, "import"), l.logs])
    mkdirSync(d, { recursive: true });
  const conf = renderNeo4jConf(readText(l.neo4jTemplate), {
    data: l.neo4jDataDir,
    logs: join(l.logs, "neo4j"),
    run: join(l.neo4jDir, "run"),
    import: join(l.neo4jDir, "import"),
    bind,
    boltPort,
    httpPort,
    memory: storedMemory(kv) ?? undefined,
  });
  writeFileSync(join(l.neo4jConfDir, "neo4j.conf"), conf);
  for (const xml of ["server-logs.xml", "user-logs.xml"]) {
    const target = join(l.neo4jConfDir, xml);
    if (!existsSync(target)) copyFileSync(join(l.neo4jHome, "conf", xml), target);
  }
  const env: Env = { ...process.env, NEO4J_HOME: l.neo4jHome, NEO4J_CONF: l.neo4jConfDir, JAVA_HOME: l.javaHome };
  if (!existsSync(join(l.neo4jDataDir, "databases"))) {
    console.log("neo4j: first start, setting the admin password");
    const r = spawnSync(
      l.java,
      [
        "-cp",
        join(l.neo4jHome, "lib", "*"),
        `-Dbasedir=${l.neo4jHome}`,
        "org.neo4j.server.startup.Neo4jAdminBoot",
      ].concat(["dbms", "set-initial-password", key(h, "NEO4J_PASSWORD")]),
      { env, encoding: "utf8", windowsHide: true },
    );
    if (r.status !== 0)
      fail(`neo4j-admin set-initial-password failed: ${r.error?.message ?? ""}${r.stdout}${r.stderr}`);
    // Printed here, not at the end of start: a start that fails later must not lose the key, and this state (no
    // databases yet) lasts until Neo4j has started once, so the next start prints it again.
    console.log(operatorKeyNotice(key(h, "KANOPAI_KEY_OPERATOR"), interactiveOutput(), l.envFile));
  }
  const started = Date.now();
  const pid = startDetached(l, "neo4j", l.java, neo4jJavaArgs(conf, l.neo4jHome, l.neo4jConfDir), env, logFile);
  await waitFor("neo4j", pid, logFile, 180_000, check);
  console.log(
    `neo4j: started in ${((Date.now() - started) / 1000).toFixed(1)} s (pid ${pid}, bolt ${bind}:${boltPort})`,
  );
}

async function startServer(h: Hub): Promise<void> {
  const { l, kv } = h;
  const logFile = join(l.logs, "server.log");
  const bind = kv.KANOPAI_BIND_ADDRESS || "127.0.0.1";
  const port = kv.KANOPAI_PORT || "3000";
  if (runningPid(l, "server") !== null) {
    console.log(`server: already running (pid ${runningPid(l, "server")})`);
    return;
  }
  const code = await portError(bind, Number(port));
  if (code) fail(portMessage(bind, port, code, `stop what uses it, or change KANOPAI_PORT in ${l.envFile}`));
  ensureLinks(l.app);
  mkdirSync(l.kanopaiData, { recursive: true });
  const env: Env = { ...process.env, ...serverEnv(l, kv, h.version) };
  const started = Date.now();
  const args = ["--disable-warning=ExperimentalWarning", join(l.app, "server", "src", "main.ts")];
  const pid = startDetached(l, "server", process.execPath, args, env, logFile);
  await waitFor("server", pid, logFile, 300_000, () => httpOk(`${baseUrl(h)}/health`));
  console.log(`server: started in ${((Date.now() - started) / 1000).toFixed(1)} s (pid ${pid})`);
}

async function waitSubmission(h: Hub, id: string, timeoutMs: number): Promise<Json> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const s = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_STEWARD"), "get_submission", { submission_id: id });
    if (!["open", "instructing", "approved", "applying"].includes(s.status)) return s;
    if (Date.now() > deadline) fail(`submission ${id} still ${s.status} after ${timeoutMs / 1000} s`);
    await sleep(1000);
  }
}

/**
 * Who submits and who approves what the launcher writes: in solo review mode the solo reviewer does both (recorded
 * as a delegated go, DESIGN.md 5.7); otherwise steward submits and steward-2 approves (nobody approves their own).
 */
function launcherActors(h: Hub): { submitKey: string; reviewKey: string; label: string } {
  const solo = soloReviewerOf(h);
  if (solo) {
    const k = key(h, solo.keyVar);
    return { submitKey: k, reviewKey: k, label: `submitted and approved by ${solo.id}, solo reviewer` };
  }
  return {
    submitKey: key(h, "KANOPAI_KEY_STEWARD"),
    reviewKey: key(h, "KANOPAI_KEY_STEWARD2"),
    label: "submitted by steward, approved by steward-2",
  };
}

/**
 * Submits and approves as launcherActors says, waits for the apply; returns the submission id, who decided and the
 * diff. A submitter (the landscape principal) submits instead of the launcher's steward; a person still approves
 * when the kernel asks for a review.
 */
async function submitApproved(
  h: Hub,
  header: Record<string, unknown>,
  items: unknown[],
  what: string,
  submitter?: { key: string; label: string },
): Promise<{ id: string; label: string; diff: Json }> {
  const actors = launcherActors(h);
  const submitted = await mcpCall(mcpUrl(h), submitter?.key ?? actors.submitKey, "submit", { header, items });
  let s = await waitSubmission(h, submitted.id, 300_000);
  const reviewed = s.status === "pending_review";
  for (let attempt = 0; s.status === "pending_review" && attempt < 3; attempt++) {
    await mcpCall(mcpUrl(h), actors.reviewKey, "review_submission", {
      submission_id: s.id,
      decision: "approve",
      comment: `${what} (kanopai launcher)`,
      ...(s.diff_hash ? { diff_hash: s.diff_hash } : {}),
    });
    s = await waitSubmission(h, s.id, 300_000);
  }
  if (s.status !== "applied") fail(`${what}: submission ${s.id} is ${s.status}${s.failure ? `: ${s.failure}` : ""}`);
  const label = !submitter
    ? actors.label
    : reviewed
      ? `${submitter.label}, approved by ${actors.label.split("approved by ")[1] ?? "a steward"}`
      : `${submitter.label}, auto-approved`;
  return { id: s.id as string, label, diff: s.diff ?? null };
}

/** The seed views of a file that the hub does not hold yet, by key (a retired one counts as held: never revived). */
export function missingSeedViews<T extends { key?: string }>(items: readonly T[], held: ReadonlySet<string>): T[] {
  return items.filter((i) => typeof i.key === "string" && !held.has(i.key));
}

/** A view the hub holds: retired or not, and its attributes. */
export interface HeldView {
  retired: boolean;
  attributes: Record<string, unknown>;
}

/** The held views whose shipped attributes differ from the hub's (retired ones are never touched). */
export function changedSeedViews<T extends { key?: string; attributes?: Record<string, unknown> }>(
  items: readonly T[],
  held: ReadonlyMap<string, HeldView>,
): T[] {
  return items.filter((i) => {
    const v = typeof i.key === "string" ? held.get(i.key) : undefined;
    if (!v || v.retired) return false;
    return Object.entries(i.attributes ?? {}).some(([k, x]) => JSON.stringify(x) !== JSON.stringify(v.attributes[k]));
  });
}

/**
 * Of the changed seed views, those the zip revises: their text was last written by a submission of the launcher (an id
 * of data/kanopai/seed-views.applied); the others were changed by a person or an agent and are kept, with who did it.
 */
export function revisedSeedViews<T extends { key?: string }>(
  changed: readonly T[],
  lastWriter: ReadonlyMap<string, { submission: string; principal: string }>,
  launcherSubmissions: ReadonlySet<string>,
): { revised: T[]; kept: { key: string; by: string }[] } {
  const revised: T[] = [];
  const kept: { key: string; by: string }[] = [];
  for (const v of changed) {
    const w = lastWriter.get(v.key as string);
    if (w && launcherSubmissions.has(w.submission)) revised.push(v);
    else kept.push({ key: v.key as string, by: w?.principal ?? "unknown" });
  }
  return { revised, kept };
}

/** The views of the views graph by key, retired ones included; null while the graph does not exist. */
async function heldViews(h: Hub): Promise<Map<string, HeldView> | null> {
  const held = new Map<string, HeldView>();
  let cursor: string | null = null;
  try {
    do {
      const page: Json = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_READER"), "find_elements", {
        graph_id: "views",
        kind: "node",
        type: "view",
        include_retired: true,
        limit: 200,
        ...(cursor ? { cursor } : {}),
      });
      for (const e of page.items ?? [])
        held.set(e.natural_key, { retired: e.retired === true, attributes: e.attributes ?? {} });
      cursor = page.next_cursor ?? null;
    } while (cursor);
  } catch (e) {
    if (e instanceof McpError && e.code === "NOT_FOUND") return null;
    throw e;
  }
  return held;
}

/** The submission and principal of the last write of a view's text (its creation or its last update). */
async function lastTextWriter(h: Hub, viewKey: string): Promise<{ submission: string; principal: string } | null> {
  let last: { submission: string; principal: string } | null = null;
  let cursor: string | null = null;
  do {
    const page: Json = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_READER"), "get_history", {
      ref: { key: viewKey, graph: "views" },
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    for (const e of page.items ?? [])
      if (e.kind === "created" || e.kind === "updated") last = { submission: e.submission_id, principal: e.principal };
    cursor = page.next_cursor ?? null;
  } while (cursor);
  return last;
}

/**
 * The seed views of config/seed-views.ndjson, at every start: the ones the hub does not hold yet, by key, so that a hub
 * started before a new zip receives its new views; and the ones this zip revised, when the hub's text is still the one
 * the launcher wrote. A view the consultant or an agent changed, or retired, is never touched: changed ones are named.
 */
async function seedViews(h: Hub): Promise<void> {
  const marker = join(h.l.kanopaiData, "seed-views.applied");
  const file = join(h.l.config, "seed-views.ndjson");
  if (!existsSync(file)) return;
  const lines = readText(file)
    .split(/\r?\n/)
    .filter((x) => x.trim() !== "")
    .map((x) => JSON.parse(x));
  const header = lines[0]?.header;
  if (!header) fail(`${file}: the first line is not {"header": ...}`);
  try {
    const held = existsSync(marker) ? await heldViews(h) : null;
    const shipped = lines.slice(1);
    const missing = missingSeedViews(shipped, new Set(held?.keys() ?? []));
    const changed = held ? changedSeedViews(shipped, held) : [];
    const writers = new Map<string, { submission: string; principal: string }>();
    for (const v of changed) {
      const w = await lastTextWriter(h, v.key);
      if (w) writers.set(v.key, w);
    }
    const ours = new Set(
      existsSync(marker)
        ? readText(marker)
            .split(/\r?\n/)
            .filter((x) => x.trim() !== "")
        : [],
    );
    const { revised, kept } = revisedSeedViews(changed, writers, ours);
    if (kept.length > 0)
      console.log(
        `views: kept as changed on this hub, this zip's revision not applied: ${kept.map((k) => `${k.key} (${k.by})`).join(", ")}`,
      );
    const items = [...missing, ...revised];
    if (items.length === 0) return;
    const { id, label } = await submitApproved(h, header, items, "seed views");
    appendFileSync(marker, `${id}\n`);
    console.log(`views: ${missing.length} seed views applied, ${revised.length} revised by this zip (${id}: ${label})`);
  } catch (e) {
    console.warn(`views: the seed views were not applied (${(e as Error).message}); the next start tries again`);
  }
}

function openBrowser(url: string): void {
  const [cmd, args] = WINDOWS
    ? ["cmd", ["/c", "start", '""', url]]
    : process.platform === "darwin"
      ? ["open", [url]]
      : ["xdg-open", [url]];
  spawn(cmd as string, args as string[], { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

// --- commands ----------------------------------------------------------------------------------------------------

interface Parsed {
  positionals: string[];
  options: Record<string, string | true>;
}

function parse(args: readonly string[]): Parsed {
  const positionals: string[] = [];
  const options: Record<string, string | true> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) options[a.slice(2, eq)] = a.slice(eq + 1);
      else if (i + 1 < args.length && !(args[i + 1] as string).startsWith("--") && VALUE_OPTIONS.has(a.slice(2)))
        options[a.slice(2)] = args[++i] as string;
      else options[a.slice(2)] = true;
    } else positionals.push(a);
  }
  return { positionals, options };
}

const VALUE_OPTIONS = new Set([
  "port",
  "bolt-port",
  "http-port",
  "lines",
  "in",
  "from",
  "go",
  "diff-hash",
  "producer",
  "principals",
  "families",
]);

/**
 * KANOPAI_SOURCE_ROOT after an update by copying data/ and kanopai.env: still the work copy of the old package folder,
 * which may be deleted. When it lies in another folder's data/work and the same folder exists in this one, this one's.
 */
export function movedSourceRoot(value: string, root: string, exists: (p: string) => boolean): string | null {
  const v = value.replaceAll("\\", "/").replace(/\/+$/, "");
  const at = v.lastIndexOf("/data/work/");
  if (at < 0) return null;
  const oldRoot = v.slice(0, at);
  if (resolve(oldRoot) === resolve(root)) return null;
  const here = join(root, ...v.slice(at + 1).split("/"));
  return exists(here) ? here : null;
}

async function cmdStart(l: Layout, p: Parsed): Promise<number> {
  const overrides: Record<string, string> = {};
  for (const [opt, variable] of [
    ["port", "KANOPAI_PORT"],
    ["bolt-port", "NEO4J_BOLT_PORT"],
    ["http-port", "NEO4J_HTTP_PORT"],
  ] as const) {
    const v = p.options[opt];
    if (typeof v === "string") {
      if (!/^\d{1,5}$/.test(v) || Number(v) > 65535) fail(`--${opt} ${v} is not a port`);
      overrides[variable] = v;
    }
  }
  if (ensureEnvFile(l, overrides))
    console.log(`config: wrote ${l.envFile} (passwords and one key per principal, generated on this machine)`);
  ensureExecutable(l);
  sizeMemory(l);
  const mission = ensureMissionFolder(l.mission, l.missionTemplate);
  if (mission[0] === "")
    console.log(`mission: created ${l.mission} (the code, the documents and the fiche go there; read its README.md)`);
  else if (mission.length > 0) console.log(`mission: added ${mission.join(", ")} to ${l.mission}`);
  const source = parseEnv(readText(l.envFile)).KANOPAI_SOURCE_ROOT ?? "";
  const moved = source ? movedSourceRoot(source, l.root, existsSync) : null;
  if (moved) {
    updateEnvFile(l, { KANOPAI_SOURCE_ROOT: moved });
    console.log(`config: KANOPAI_SOURCE_ROOT pointed to another package folder (${source}), now ${moved}`);
  }
  const h = loadHub(l);
  await startNeo4j(h);
  await startServer(h);
  await seedViews(h);
  const appUrl = `${baseUrl(h)}/app`;
  console.log(`\nKanopAI is running: ${appUrl}`);
  console.log(`MCP endpoint: ${mcpUrl(h)} (Authorization: Bearer <key>)`);
  console.log(KEYS_HINT);
  if (!h.kv.KANOPAI_APP)
    console.log(
      '\nNext: drop the code and the documents in mission/, fill mission/MISSION.md, run "kanopai skills install mission"' +
        " and start the agent there for the survey (docs/README-FIRST.md).",
    );
  if (p.options.open) openBrowser(appUrl);
  return 0;
}

async function cmdStop(l: Layout): Promise<number> {
  const server = await stopPid(l, "server", 30_000);
  console.log(server ? "server: stopped" : "server: not running");
  const neo4j = await stopPid(l, "neo4j", 90_000);
  console.log(neo4j ? "neo4j: stopped" : "neo4j: not running");
  return 0;
}

function dirSize(dir: string): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) total += dirSize(p);
    else if (e.isFile()) total += statSync(p).size;
  }
  return total;
}

async function cmdStatus(l: Layout): Promise<number> {
  const v = readVersions(l);
  console.log(
    `KanopAI ${v.kanopai ?? "?"} (${v.platform ?? process.platform}): Node ${process.versions.node}, ` +
      `Neo4j ${v.neo4j ?? "?"}, JRE ${v.jre ?? "?"}, CodeGraph ${v.codegraph ?? "?"}`,
  );
  if (!existsSync(l.envFile)) {
    console.log('not configured yet: run "kanopai start"');
    return 1;
  }
  const h = loadHub(l);
  const neo4j = runningPid(l, "neo4j");
  const server = runningPid(l, "server");
  const bind = h.kv.KANOPAI_BIND_ADDRESS || "127.0.0.1";
  console.log(
    `neo4j:  ${neo4j ? `running (pid ${neo4j})` : "stopped"}, bolt ${bind}:${h.kv.NEO4J_BOLT_PORT}, ` +
      `browser http://${localAddress(bind)}:${h.kv.NEO4J_HTTP_PORT}/`,
  );
  const healthy = await httpOk(`${baseUrl(h)}/health`);
  console.log(
    `server: ${server ? `running (pid ${server})` : "stopped"}, ${baseUrl(h)}/app, /health ${healthy ? "ok" : "down"}`,
  );
  const memory = storedMemory(h.kv);
  console.log(`memory: ${memory ? memoryLine(memory) : "not sized yet (first start)"}`);
  console.log(`application: ${h.kv.KANOPAI_APP || "none (kanopai app add <name>)"}`);
  if (healthy) {
    try {
      let count = 0;
      let cursor: string | null = null;
      do {
        const page: Json = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_READER"), "list_graphs", {
          limit: 100,
          ...(cursor ? { cursor } : {}),
        });
        count += page.items.length;
        cursor = page.next_cursor;
      } while (cursor);
      console.log(`graphs: ${count}`);
    } catch (e) {
      console.log(`graphs: unknown (${(e as Error).message})`);
    }
  }
  console.log(`data/: ${(dirSize(l.data) / 1024 / 1024).toFixed(1)} MB`);
  if (!healthy) console.log('the hub is not running: "kanopai start" (exit code 1)');
  return neo4j && server && healthy ? 0 : 1;
}

async function cmdKeys(l: Layout, p: Parsed): Promise<number> {
  const h = loadHub(l);
  const doc = principalsDoc(l);
  const show = p.options.show === true && interactiveOutput();
  for (const pr of doc.principals) {
    const variable = pr.api_key_env ?? "(api_key_sha256)";
    const roles = pr.roles && pr.roles.length > 0 ? pr.roles.join(",") : "-";
    const value = show && pr.api_key_env ? `  ${h.kv[pr.api_key_env] ?? "(unset)"}` : "";
    console.log(`${pr.id.padEnd(12)} ${pr.kind.padEnd(7)} ${roles.padEnd(17)} ${variable}${value}`);
  }
  if (p.options.show && !show)
    console.log(`\nkey values not printed: the output is not a terminal. They are in ${l.envFile}.`);
  else if (!p.options.show) console.log("\n--show prints the key values (config/kanopai.env)");
  if (doc.solo_reviewer) console.log(`solo review mode: ${doc.solo_reviewer} approves on his explicit go`);
  return 0;
}

const SLUG = /^[a-z0-9][a-z0-9._-]{0,62}$/;

async function anchorExists(h: Hub, anchor: string): Promise<boolean> {
  try {
    const el = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_READER"), "get_element", { ref: { anchor } });
    return el.retired !== true;
  } catch (e) {
    if (e instanceof McpError && e.code === "NOT_FOUND") return false;
    throw e;
  }
}

/** As the dev seed does: the version the anchors graph is pinned to, or the published one for a new graph. */
async function anchorsOntology(h: Hub): Promise<{ ref: string; exists: boolean }> {
  try {
    const g = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_READER"), "get_graph", { graph_id: "anchors" });
    return { ref: `anchors@${g.ontology_version}`, exists: true };
  } catch (e) {
    if (!(e instanceof McpError) || e.code !== "NOT_FOUND") throw e;
  }
  const catalog = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_READER"), "get_catalog", {});
  // A new anchors graph starts at the latest published version (the list is ascending): 1.1.0 holds application_contains,
  // and a graph written in 1.0.0 cannot be migrated (replace is none).
  const published = (catalog.ontologies as { name: string; ref: string; status: string }[]).filter(
    (o) => o.name === "anchors" && o.status === "published",
  );
  const latest = published[published.length - 1];
  if (!latest) fail("the catalog has no published anchors ontology");
  return { ref: latest.ref, exists: false };
}

/** The repository of a platform: the one repository node reached from it, or a message saying why there is not one. */
export function platformRepository(platform: string, nodes: readonly { type: string; natural_key: string }[]): string {
  const repos = nodes.filter((n) => n.type === "repository").map((n) => n.natural_key);
  if (repos.length === 0)
    fail(`application:${platform} has no repository: declare it first with "kanopai app add ${platform}"`);
  if (repos.length > 1) fail(`application:${platform} has several repositories (${repos.join(", ")}): cannot choose`);
  return repos[0] as string;
}

/** A sub-application of a platform: the application, its link to the platform's repository, and the containment. */
export function subApplicationItems(
  name: string,
  platform: string,
  repo: string,
  hasApp: boolean,
  evidence: unknown[],
): unknown[] {
  const app = `application:${name}`;
  const items: unknown[] = [];
  if (!hasApp)
    items.push({
      op: "upsert_node",
      key: app,
      type: "application",
      attributes: {
        name,
        aliases: [name],
        description: `Application ${name}, part of ${platform}, declared on site with kanopai app add --in ${platform}.`,
      },
      evidence,
    });
  items.push(
    { op: "upsert_link", type: "application_has_repository", source: { key: app }, target: { key: repo }, evidence },
    {
      op: "upsert_link",
      type: "application_contains",
      source: { key: `application:${platform}` },
      target: { key: app },
      evidence,
    },
  );
  return items;
}

/**
 * A part of a platform with its own repository (--own-repo): the application and its repository when they do not
 * exist, their link, and the containment. Each part then has its own graphs, loaded like any application.
 */
export function ownRepositoryPartItems(
  name: string,
  platform: string,
  has: { app: boolean; repo: boolean },
  evidence: unknown[],
): unknown[] {
  const app = `application:${name}`;
  const repo = `repository:${name}`;
  const items: unknown[] = [];
  if (!has.app)
    items.push({
      op: "upsert_node",
      key: app,
      type: "application",
      attributes: {
        name,
        aliases: [name],
        description: `Application ${name}, part of ${platform} with its own repository, declared on site with kanopai app add --in ${platform} --own-repo.`,
      },
      evidence,
    });
  if (!has.repo) items.push({ op: "upsert_node", key: repo, type: "repository", attributes: { name }, evidence });
  items.push(
    { op: "upsert_link", type: "application_has_repository", source: { key: app }, target: { key: repo }, evidence },
    {
      op: "upsert_link",
      type: "application_contains",
      source: { key: `application:${platform}` },
      target: { key: app },
      evidence,
    },
  );
  return items;
}

// --- the survey's applications.json (kanopai app add --from) -----------------------------------------------------
//
// Docs/AGENTIC-SETUP-DESIGN.md sections 2, 3 and 5. One file declares the platform, its parts and its libraries in one
// go: one anchors submission (reviewed by a person, as every anchors write) and one landscape submission (replace of
// the graph, by the landscape principal). A faulty line is named and left out; the others are applied. A re-run of the
// same file creates nothing in anchors (only what is missing is submitted) and reaffirms the landscape.

export const SURVEY_FORMAT = "kanopai-survey/1";
export const APPLICATION_KINDS = ["service", "front", "batch", "worker", "function", "cli", "server"] as const;
const SURVEY_STATUSES = ["proposed", "confirmed", "kept", "discarded"] as const;
const YES_NO = ["yes", "no", "unknown"];
/** Windows caps one environment variable at 32,767 characters, name included. */
export const APPLICATION_PATHS_MAX = 32_000;

export interface PlannedPart {
  slug: string;
  name: string;
  /** An application kind of the survey, or "library". */
  kind: string;
  repository: string;
  paths: string[];
  technologies: string[];
  built?: string;
  deployed?: string;
  status: "proposed" | "confirmed" | "kept";
  aliases: string[];
  evidenceFiles: string[];
  mergedFrom: string[];
  /** Libraries only: the applications that use it, after merges and discards. */
  usedBy: string[];
  /** The components the survey declares inside the part (a monolith's modules, in the client's words). */
  components: PlannedComponent[];
}

/** A component of a part (landscape@1.1.0): its name, its paths, and the client document it comes from, if any. */
export interface PlannedComponent {
  name: string;
  paths: string[];
  document?: string;
}

/** The landscape@1.1.0 encoding of a component: name|document|path|path... (document empty when none). */
export function componentText(c: PlannedComponent): string {
  return [c.name, c.document ?? "", ...c.paths].join("|");
}

/** A path is under another (or is it); the empty path is the repository root. */
const under = (path: string, root: string): boolean => root === "" || path === root || path.startsWith(`${root}/`);

/**
 * How a repository is loaded (design section 2, last paragraph): "own" holds one application, loaded under it; the
 * first repository by id that holds several (or only libraries) is loaded under the platform; any other such
 * repository under an application named after it, contained in the platform.
 */
export interface PlannedRepository {
  id: string;
  location: string;
  mode: "own" | "platform" | "named";
  /** The application whose graphs hold this repository's code (APP of the readers). */
  application: string;
}

export interface SurveyPlan {
  platform: { slug: string; name: string };
  repositories: PlannedRepository[];
  parts: PlannedPart[];
  discarded: string[];
  faults: { slug: string; message: string }[];
  warnings: string[];
  /** What the command cannot do simply, said to the consultant instead of built. */
  limits: string[];
}

/** A path of the survey as the helper reads it: forward slashes, no "./", no leading or trailing "/". */
export function surveyPath(path: string): string {
  let p = path.replaceAll("\\", "/").replace(/\/{2,}/g, "/");
  while (p.startsWith("./")) p = p.slice(2);
  p = p.replace(/^\/+/, "").replace(/\/+$/, "");
  return p === "." ? "" : p;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The repository's id -> the folder its location names, when one exists on this machine. */
export type LocateRepository = (id: string, location: string) => string | null;

/** A location as written by the survey, absolute or relative to where the survey ran (cwd, or around the file). */
export function repositoryLocator(file: string, cwd = process.cwd()): LocateRepository {
  const here = dirname(resolve(file));
  return (_id, location) => {
    if (!location) return null;
    for (const base of [cwd, here, dirname(here)]) {
      const dir = resolve(base, location);
      if (existsSync(dir) && statSync(dir).isDirectory()) return dir;
    }
    return null;
  };
}

/**
 * Reads and checks applications.json. Throws (LauncherError) for what makes the whole file unusable; a faulty line
 * goes to `faults` and is left out of the plan. `locate` finds a repository on disk to check the paths; a repository
 * not found is a warning (paths not checked), never a fault: the set-up may run on another machine than the survey.
 */
export function planFromSurvey(text: string, locate: LocateRepository = () => null): SurveyPlan {
  let doc: Json;
  try {
    doc = JSON.parse(text.replace(/^﻿/, ""));
  } catch (e) {
    fail(`applications.json is not valid JSON: ${(e as Error).message}`);
  }
  if (doc?.format !== SURVEY_FORMAT)
    fail(`applications.json: format is ${JSON.stringify(doc?.format)}, expected "${SURVEY_FORMAT}"`);
  const macros: Json[] = Array.isArray(doc.macro_applications) ? doc.macro_applications : [];
  if (macros.length !== 1)
    fail(
      `applications.json declares ${macros.length} macro applications: one file declares one platform. ` +
        "Split the file, one per macro application, and run the command once per file.",
    );
  const macro = macros[0];
  const platform = { slug: str(macro.slug), name: str(macro.name) || str(macro.slug) };
  if (!SLUG.test(platform.slug)) fail(`macro application slug ${JSON.stringify(platform.slug)} is not a valid slug`);

  const repoDocs: Json[] = Array.isArray(doc.repositories) ? doc.repositories : [];
  if (repoDocs.length === 0) fail("applications.json has no repository");
  const repoIds = new Set<string>();
  const roots = new Map<string, string | null>();
  const locations = new Map<string, string>();
  const warnings: string[] = [];
  for (const r of repoDocs) {
    const id = str(r.id);
    if (!SLUG.test(id)) fail(`repository id ${JSON.stringify(id)} is not a valid slug`);
    if (repoIds.has(id)) fail(`repository ${id} is listed twice`);
    repoIds.add(id);
    locations.set(id, str(r.location));
    const root = locate(id, str(r.location));
    roots.set(id, root);
    if (!root)
      warnings.push(
        `repository ${id}: location ${JSON.stringify(str(r.location))} not found on this machine, paths not checked: ` +
          "write the folder of this code here (the survey may have run elsewhere)",
      );
  }

  const faults: { slug: string; message: string }[] = [];
  const fault = (slug: string, message: string) => faults.push({ slug, message });
  const seen = new Set<string>();
  type Raw = PlannedPart & { mergedInto: string; discardedLine: boolean; library: boolean; rawComponents: Json[] };
  const raw: Raw[] = [];
  const read = (line: Json, library: boolean) => {
    const slug = str(line?.slug);
    const where = slug || `(${library ? "library" : "application"} without slug)`;
    if (!SLUG.test(slug)) return fault(where, "slug must match [a-z0-9][a-z0-9._-]{0,62}");
    if (seen.has(slug)) return fault(slug, "slug used twice (applications and libraries share one namespace)");
    seen.add(slug);
    const kind = library ? "library" : str(line.kind);
    if (!library && !(APPLICATION_KINDS as readonly string[]).includes(kind))
      return fault(slug, `kind ${JSON.stringify(kind)} is not one of ${APPLICATION_KINDS.join(", ")}`);
    if (!library && str(line.macro) !== platform.slug)
      return fault(
        slug,
        `macro ${JSON.stringify(str(line.macro))} is not the file's macro application ${platform.slug}`,
      );
    const repository = str(line.repository);
    if (!repoIds.has(repository)) return fault(slug, `repository ${JSON.stringify(repository)} is not in repositories`);
    const status = library ? "kept" : str(line.status) || "proposed";
    if (!(SURVEY_STATUSES as readonly string[]).includes(status))
      return fault(slug, `status ${JSON.stringify(status)} is not one of ${SURVEY_STATUSES.join(", ")}`);
    const paths = [...new Set(strings(line.paths).map(surveyPath))];
    if (status !== "discarded" && !str(line.merged_into) && paths.length === 0) return fault(slug, "no path");
    raw.push({
      slug,
      name: str(line.name) || slug,
      kind,
      repository,
      paths,
      technologies: strings(line.technologies),
      ...(YES_NO.includes(str(line.built)) ? { built: str(line.built) } : {}),
      ...(YES_NO.includes(str(line.deployed)) ? { deployed: str(line.deployed) } : {}),
      status: status === "discarded" ? "kept" : (status as PlannedPart["status"]),
      aliases: strings(line.aliases),
      evidenceFiles: (Array.isArray(line.evidence) ? line.evidence : [])
        .map((e: Json) => surveyPath(str(e?.file)))
        .filter((f: string) => f !== ""),
      mergedFrom: [],
      usedBy: library ? strings(line.used_by) : [],
      components: [],
      rawComponents: Array.isArray(line.components) ? line.components : [],
      mergedInto: str(line.merged_into),
      discardedLine: status === "discarded",
      library,
    });
  };
  for (const a of Array.isArray(doc.applications) ? doc.applications : []) read(a, false);
  for (const lib of Array.isArray(doc.libraries) ? doc.libraries : []) read(lib, true);

  const bySlug = new Map(raw.map((p) => [p.slug, p]));
  const discarded = raw.filter((p) => p.discardedLine).map((p) => p.slug);
  // A merged line gives its paths to the part it is merged into; one level, no chain.
  const redirect = new Map<string, string>();
  for (const p of raw.filter((x) => x.mergedInto && !x.discardedLine)) {
    const into = bySlug.get(p.mergedInto);
    if (!into || into.discardedLine || into.mergedInto || into.library !== p.library) {
      fault(p.slug, `merged_into ${p.mergedInto} is not a kept ${p.library ? "library" : "application"} of the file`);
      p.discardedLine = true;
      continue;
    }
    if (into.repository !== p.repository) {
      fault(p.slug, `merged_into ${p.mergedInto}, which is in another repository`);
      p.discardedLine = true;
      continue;
    }
    into.paths = [...new Set([...into.paths, ...p.paths])];
    into.rawComponents.push(...p.rawComponents);
    into.mergedFrom.push(p.slug);
    into.evidenceFiles = [...new Set([...into.evidenceFiles, ...p.evidenceFiles])];
    redirect.set(p.slug, into.slug);
  }
  let kept = raw.filter((p) => !p.discardedLine && !p.mergedInto);
  const proposed = kept.filter((p) => !p.library && p.status === "proposed").map((p) => p.slug);
  if (proposed.length > 0)
    warnings.push(
      `${proposed.length} line${proposed.length === 1 ? " is" : "s are"} still proposed, never confirmed with the consultant ` +
        `(${proposed.slice(0, 5).join(", ")}${proposed.length > 5 ? ", ..." : ""}): set status to confirmed, kept or discarded`,
    );
  // Components (landscape@1.1.0): a faulty component is named and left out, its part is applied without it.
  for (const p of kept) p.components = readComponents(p, roots.get(p.repository) ?? null, fault, warnings);
  const faulty = new Set(faults.map((f) => f.slug));

  // Paths: at least one exists when the repository is here; one path never in two parts (nested ones are fine:
  // the longest prefix wins).
  const owner = new Map<string, string>();
  kept = kept.filter((p) => {
    const root = roots.get(p.repository);
    if (root) {
      const missing = p.paths.filter((x) => !existsSync(join(root, x)));
      if (missing.length === p.paths.length) {
        fault(p.slug, `no path exists in repository ${p.repository} (${p.paths.join(", ")})`);
        return false;
      }
      if (missing.length > 0) warnings.push(`${p.slug}: path not found in ${p.repository}: ${missing.join(", ")}`);
    }
    for (const x of p.paths) {
      const other = owner.get(`${p.repository}\u0000${x}`);
      if (other) {
        fault(p.slug, `path ${JSON.stringify(x || ".")} is already in ${other}`);
        return false;
      }
    }
    for (const x of p.paths) owner.set(`${p.repository}\u0000${x}`, p.slug);
    return true;
  });

  const apps = new Set(kept.filter((p) => !p.library).map((p) => p.slug));
  kept = kept.filter((p) => {
    if (!p.library) return true;
    const users: string[] = [];
    for (const u of p.usedBy) {
      const target = redirect.get(u) ?? u;
      if (apps.has(target)) users.push(target);
      else if (discarded.includes(u)) warnings.push(`${p.slug}: used_by ${u}, discarded, dropped`);
      else if (faulty.has(target) || bySlug.has(target))
        warnings.push(`${p.slug}: used_by ${u}, which is not applied, dropped`);
      else {
        fault(p.slug, `used_by names ${u}, which is no application of the file`);
        return false;
      }
    }
    p.usedBy = [...new Set(users)].sort();
    return true;
  });
  if (seen.has(platform.slug) && !apps.has(platform.slug) && bySlug.get(platform.slug)?.library)
    fail(`the macro application ${platform.slug} has the slug of a library: rename one of them`);

  const parts: PlannedPart[] = kept
    .map(({ mergedInto: _m, discardedLine: _d, library: _l, rawComponents: _c, ...part }) => part)
    .sort((a, b) => (a.slug < b.slug ? -1 : 1));

  const repositories: PlannedRepository[] = [];
  const limits: string[] = [];
  let platformTaken = false;
  for (const id of [...repoIds].sort()) {
    const here = parts.filter((p) => p.repository === id);
    const hereApps = here.filter((p) => p.kind !== "library");
    let mode: PlannedRepository["mode"];
    let application: string;
    if (hereApps.length === 1) {
      mode = "own";
      application = (hereApps[0] as PlannedPart).slug;
    } else if (here.length === 0) {
      warnings.push(`repository ${id}: no part is applied in it, nothing to load`);
      continue;
    } else if (!platformTaken) {
      mode = "platform";
      application = platform.slug;
      platformTaken = true;
    } else {
      mode = "named";
      application = id;
      if (seen.has(id) || id === platform.slug)
        fail(
          `repository ${id} is a second shared repository: it is loaded under an application named after it, ` +
            `but ${id} is already a part or the platform. Rename the repository id in the file.`,
        );
      limits.push(
        `repository ${id} is loaded under application:${id}, contained in ${platform.slug}: its code and the code ` +
          "of the other repositories are in different graphs, so a call between them is an unresolved reference.",
      );
    }
    repositories.push({ id, location: locations.get(id) ?? "", mode, application });
  }
  for (const lib of parts.filter((p) => p.kind === "library")) {
    const elsewhere = lib.usedBy.filter((u) => parts.find((p) => p.slug === u)?.repository !== lib.repository);
    if (elsewhere.length > 0)
      limits.push(
        `library ${lib.slug} (repository ${lib.repository}) is used from other repositories (${elsewhere.join(", ")}): ` +
          "those calls cross graphs and stay unresolved references; the landscape still records the use.",
      );
  }
  if (repositories.length > 1)
    limits.push(
      "several repositories: make each one's application current before indexing it, e.g. " +
        (WINDOWS
          ? '"set APP=<application>" then "kanopai index <location>"'
          : '"APP=<application> kanopai index <location>"') +
        ", then submit and run the readers with the same APP.",
    );
  return { platform, repositories, parts, discarded, faults, warnings, limits };
}

/**
 * The components of one part from the survey's lines: each has a name, at least one path under the part's paths, and
 * may name the client document it comes from. "|" is refused in a name, a path or a document: it separates the fields
 * of the stored text. A name used twice, or a path already in another component of the part, is a fault.
 */
function readComponents(
  part: { slug: string; paths: string[]; rawComponents: Json[] },
  root: string | null,
  fault: (slug: string, message: string) => void,
  warnings: string[],
): PlannedComponent[] {
  const out: PlannedComponent[] = [];
  const owner = new Map<string, string>();
  /** The component of one line, or why it is left out. */
  const one = (line: Json, name: string): PlannedComponent | string => {
    if (name === "") return "no name";
    if (name.includes("|")) return 'a name cannot hold "|"';
    if (out.some((c) => c.name === name)) return "name used twice in this part";
    const paths = [...new Set(strings(line.paths).map(surveyPath))];
    if (paths.length === 0) return "no path";
    const bad = paths.find((x) => x.includes("|"));
    if (bad !== undefined) return `path ${JSON.stringify(bad)}: a path cannot hold "|"`;
    const outside = paths.filter((x) => !part.paths.some((r) => under(x, r)));
    if (outside.length > 0)
      return `path ${outside.map((x) => JSON.stringify(x || ".")).join(", ")} is not under the paths of ${part.slug}`;
    const taken = paths.find((x) => owner.has(x));
    if (taken !== undefined) return `path ${JSON.stringify(taken || ".")} is already in ${owner.get(taken)}`;
    const document = str(line.document).trim();
    if (document.includes("|")) return 'a document reference cannot hold "|"';
    if (root && paths.every((x) => !existsSync(join(root, x)))) return `no path exists (${paths.join(", ")})`;
    return { name, paths, ...(document === "" ? {} : { document }) };
  };
  for (const [i, line] of part.rawComponents.entries()) {
    const name = str(line?.name).trim();
    const where = `${part.slug} component ${name === "" ? `#${i + 1}` : JSON.stringify(name)}`;
    const c = one(line, name);
    if (typeof c === "string") {
      fault(where, c);
      continue;
    }
    const missing = root ? c.paths.filter((x) => !existsSync(join(root, x))) : [];
    if (missing.length > 0) warnings.push(`${where}: path not found: ${missing.join(", ")}`);
    for (const x of c.paths) owner.set(x, c.name);
    out.push(c);
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * The landscape version to write: 1.1.0 when a part carries components or the graph is already in 1.1.0 (never back);
 * else 1.0.0, so that a landscape without components keeps exactly its version.
 */
export function landscapeOntology(plan: SurveyPlan, heldVersion: string | null): string {
  return plan.parts.some((p) => p.components.length > 0) || heldVersion === "1.1.0"
    ? "landscape@1.1.0"
    : "landscape@1.0.0";
}

/** The keys of the anchors and links the plan needs, for the existing state to be compared with. */
export function linkKey(type: string, source: string, target: string): string {
  return `${type}|${source}|${target}`;
}

/**
 * The anchors items of the plan that the hub does not hold yet: the platform, the repositories, one application per
 * application part (never per library), application_has_repository and application_contains. Nothing for what exists,
 * so that a re-run submits nothing, and an application declared before keeps its name and description.
 */
export function surveyAnchorItems(
  plan: SurveyPlan,
  held: { nodes: ReadonlySet<string>; links: ReadonlySet<string> },
  evidence: unknown[],
): unknown[] {
  const nodes: unknown[] = [];
  const links: unknown[] = [];
  const done = new Set<string>();
  const M = `application:${plan.platform.slug}`;
  const node = (key: string, type: string, attributes: Record<string, unknown>) => {
    if (held.nodes.has(key) || done.has(key)) return;
    done.add(key);
    nodes.push({ op: "upsert_node", key, type, attributes, evidence });
  };
  const link = (type: string, source: string, target: string) => {
    const k = linkKey(type, source, target);
    if (held.links.has(k) || done.has(k)) return;
    done.add(k);
    links.push({ op: "upsert_link", type, source: { key: source }, target: { key: target }, evidence });
  };
  node(M, "application", {
    name: plan.platform.name,
    aliases: [plan.platform.slug],
    description: `Platform ${plan.platform.name}, declared on site with kanopai app add --from (the survey's applications.json).`,
  });
  for (const r of plan.repositories) {
    const repo = `repository:${r.id}`;
    node(repo, "repository", { name: r.id });
    if (r.mode === "platform") link("application_has_repository", M, repo);
    if (r.mode === "named") {
      node(`application:${r.application}`, "application", {
        name: r.application,
        aliases: [r.application],
        description: `The code of repository ${r.id}, shared by several parts of ${plan.platform.slug}.`,
      });
      link("application_has_repository", `application:${r.application}`, repo);
      link("application_contains", M, `application:${r.application}`);
    }
  }
  for (const p of plan.parts.filter((x) => x.kind !== "library")) {
    const app = `application:${p.slug}`;
    node(app, "application", {
      name: p.name,
      aliases: [...new Set([p.slug, ...p.aliases])],
      description: `Part ${p.slug} (${p.kind}) of ${plan.platform.slug}, declared on site with kanopai app add --from.`,
    });
    link("application_has_repository", app, `repository:${p.repository}`);
    if (p.slug !== plan.platform.slug) link("application_contains", M, app);
  }
  return [...nodes, ...links];
}

/** The landscape items: every applied part, and uses_library from each application to the libraries it uses. */
export function surveyLandscapeItems(plan: SurveyPlan): unknown[] {
  const items: unknown[] = [];
  for (const p of plan.parts) {
    const attributes: Record<string, unknown> = {
      name: p.name,
      kind: p.kind,
      paths: p.paths,
      repository: p.repository,
      technologies: p.technologies,
      survey_status: p.status,
      aliases: p.aliases,
      evidence_files: p.evidenceFiles,
      merged_from: p.mergedFrom,
    };
    if (p.built) attributes.built = p.built;
    if (p.deployed) attributes.deployed = p.deployed;
    if (p.components.length > 0) attributes.components = p.components.map(componentText);
    items.push({
      op: "upsert_node",
      key: `part:${p.slug}`,
      type: "part",
      ...(p.kind === "library" ? {} : { anchor_ref: `application:${p.slug}` }),
      attributes,
      evidence: [{ ref: "survey" }],
    });
  }
  for (const lib of plan.parts.filter((p) => p.kind === "library"))
    for (const user of lib.usedBy)
      items.push({
        op: "upsert_link",
        type: "uses_library",
        source: { key: `part:${user}` },
        target: { key: `part:${lib.slug}` },
        evidence: [{ ref: "survey_used_by" }],
      });
  return items;
}

/** A part as the launcher reads it back from the landscape graph. */
export interface LandscapePart {
  slug: string;
  kind: string;
  repository: string;
  paths: string[];
  usedBy: string[];
}

/** The repositories of a landscape, by the rule of planFromSurvey (repositories taken in id order). */
export function landscapeRepositories(platform: string, parts: readonly LandscapePart[]): PlannedRepository[] {
  const out: PlannedRepository[] = [];
  let platformTaken = false;
  for (const id of [...new Set(parts.map((p) => p.repository))].sort()) {
    const here = parts.filter((p) => p.repository === id);
    const apps = here.filter((p) => p.kind !== "library");
    if (apps.length === 1) out.push({ id, location: "", mode: "own", application: (apps[0] as LandscapePart).slug });
    else if (!platformTaken) {
      platformTaken = true;
      out.push({ id, location: "", mode: "platform", application: platform });
    } else out.push({ id, location: "", mode: "named", application: id });
  }
  return out;
}

/**
 * The APPLICATION_PATHS text (server/src/contract/applications.ts) for one repository: its applications and its
 * libraries, used_by restricted to the applications of that repository (the others are in other graphs).
 */
export function applicationPathsText(parts: readonly LandscapePart[], repository: string): string {
  const here = parts.filter((p) => p.repository === repository);
  const apps = here.filter((p) => p.kind !== "library");
  const names = new Set(apps.map((p) => p.slug));
  const applications = Object.fromEntries(apps.map((p) => [p.slug, p.paths]));
  const libraries = Object.fromEntries(
    here
      .filter((p) => p.kind === "library")
      .map((p) => [p.slug, { paths: p.paths, used_by: p.usedBy.filter((u) => names.has(u)) }]),
  );
  const text = JSON.stringify({ applications, libraries });
  if (text.length > APPLICATION_PATHS_MAX)
    fail(
      `the map of repository ${repository} is ${text.length} characters, over the ${APPLICATION_PATHS_MAX} an ` +
        "environment variable holds on Windows: shorten the paths of its parts (a folder rather than its files)",
    );
  return text;
}

/** The lines of "kanopai app add --from --check": what would be declared, what is left out and why. */
export function surveyPlanLines(plan: SurveyPlan): string[] {
  const apps = plan.parts.filter((p) => p.kind !== "library");
  const libs = plan.parts.filter((p) => p.kind === "library");
  const lines = [
    `platform application:${plan.platform.slug} (${plan.platform.name}): ${apps.length} applications, ${libs.length} libraries`,
  ];
  for (const r of plan.repositories)
    lines.push(
      `repository:${r.id}: ${
        r.mode === "own"
          ? `loaded under its one application ${r.application}`
          : r.mode === "platform"
            ? `shared, loaded under the platform ${r.application}`
            : `shared, loaded under application:${r.application}, contained in the platform`
      } (APP=${r.application}${r.id === r.application ? "" : ` REPO=${r.id}`})`,
    );
  for (const p of plan.parts) {
    lines.push(
      `  ${p.kind === "library" ? "library" : p.kind.padEnd(7)} ${p.slug}  ${p.paths.join(", ") || "."}` +
        (p.usedBy.length > 0 ? `  used by ${p.usedBy.length}` : "") +
        (p.mergedFrom.length > 0 ? `  merged from ${p.mergedFrom.join(", ")}` : "") +
        (p.components.length > 0 ? `  ${p.components.length} component${p.components.length === 1 ? "" : "s"}` : ""),
    );
    for (const c of p.components)
      lines.push(
        `    component ${c.name}  ${c.paths.join(", ") || "."}${c.document === undefined ? "" : `  (document: ${c.document})`}`,
      );
  }
  if (plan.discarded.length > 0)
    lines.push(`discarded (not declared, an existing anchor is kept): ${plan.discarded.join(", ")}`);
  for (const w of plan.warnings) lines.push(`warning: ${w}`);
  for (const x of plan.limits) lines.push(`note: ${x}`);
  for (const f of plan.faults) lines.push(`error: ${f.slug}: ${f.message}`);
  lines.push(
    plan.faults.length === 0
      ? "0 errors"
      : `${plan.faults.length} error(s): ${plan.faults.length === 1 ? "this line is" : "these lines are"} left out, ` +
          "the others are declared. Correct applications.json and run the same command again: what is declared stays, " +
          "a re-run adds only what is missing.",
  );
  return lines;
}

async function cmdAppAddIn(h: Hub, name: string, platform: string, ownRepo: boolean): Promise<number> {
  if (!SLUG.test(platform)) fail(`--in ${platform} is not an application name`);
  if (platform === name) fail(`${name} cannot be in itself`);
  if (!(await anchorExists(h, `application:${platform}`)))
    fail(`application:${platform} does not exist: declare the platform first with "kanopai app add ${platform}"`);
  if (ownRepo) return cmdAppAddOwnRepo(h, name, platform);
  const reached: Json = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_READER"), "traverse", {
    start: { anchor: `application:${platform}` },
    classes: ["contains"],
    direction: "out",
    depth: 1,
    graphs: ["anchors"],
    include_link_types: ["application_has_repository"],
  });
  const repo = platformRepository(platform, reached.nodes);
  const pinned = await anchorsOntology(h);
  const evidence = [{ ref: "launcher" }];
  const header = {
    graph: "anchors",
    ontology: pinned.ref,
    title: `Anchors of application ${name} in ${platform} (kanopai app add --in)`,
    evidence_catalog: {
      launcher: {
        family: "human",
        target: { uri: "kanopai:launcher/app-add" },
        note: `Declared by the consultant with "kanopai app add ${name} --in ${platform}" on ${new Date().toISOString().slice(0, 10)}.`,
      },
    },
  };
  const items = subApplicationItems(name, platform, repo, await anchorExists(h, `application:${name}`), evidence);
  const { id, label } = await submitApproved(h, header, items, `anchors of ${name} in ${platform}`);
  console.log(
    `application:${name} applied, linked to ${repo} and contained in application:${platform} (${id}: ${label})`,
  );
  console.log(`current application unchanged (${h.kv.KANOPAI_APP || "none"})`);
  return 0;
}

/** The part becomes the current application: its code is the next one indexed and read. */
async function cmdAppAddOwnRepo(h: Hub, name: string, platform: string): Promise<number> {
  const app = `application:${name}`;
  const repo = `repository:${name}`;
  const pinned = await anchorsOntology(h);
  const evidence = [{ ref: "launcher" }];
  const header = {
    graph: "anchors",
    ontology: pinned.ref,
    title: `Anchors of application ${name} in ${platform}, own repository (kanopai app add --in --own-repo)`,
    evidence_catalog: {
      launcher: {
        family: "human",
        target: { uri: "kanopai:launcher/app-add" },
        note: `Declared by the consultant with "kanopai app add ${name} --in ${platform} --own-repo" on ${new Date().toISOString().slice(0, 10)}.`,
      },
    },
  };
  const has = { app: await anchorExists(h, app), repo: await anchorExists(h, repo) };
  const items = ownRepositoryPartItems(name, platform, has, evidence);
  const { id, label } = await submitApproved(h, header, items, `anchors of ${name} in ${platform}`);
  console.log(`${app} and ${repo} applied, contained in application:${platform} (${id}: ${label})`);
  updateEnvFile(h.l, { KANOPAI_APP: name });
  console.log(`current application: ${name} (KANOPAI_APP in config/kanopai.env)`);
  return 0;
}

async function cmdAppAdd(l: Layout, p: Parsed): Promise<number> {
  if (p.options.from !== undefined) {
    if (typeof p.options.from !== "string" || p.positionals.length > 0 || p.options.in !== undefined)
      fail("usage: kanopai app add --from <applications.json> [--check]");
    return cmdAppAddFrom(l, p.options.from, p.options.check !== undefined);
  }
  const name = p.positionals[0];
  if (!name || !SLUG.test(name))
    fail(
      "usage: kanopai app add <name> [--in <platform> [--own-repo]], with a-z, 0-9, '.', '_' and '-' (e.g. billing)",
    );
  if (p.options["own-repo"] !== undefined && p.options.in === undefined)
    fail("usage: kanopai app add <name> --in <platform> --own-repo: --own-repo declares a part of a platform");
  const h = loadHub(l);
  if (!(await httpOk(`${baseUrl(h)}/health`))) fail('the hub is not running: "kanopai start" first');
  if (p.options.in !== undefined) {
    if (typeof p.options.in !== "string") fail("usage: kanopai app add <name> --in <platform> [--own-repo]");
    return cmdAppAddIn(h, name, p.options.in, p.options["own-repo"] !== undefined);
  }
  const app = `application:${name}`;
  const repo = `repository:${name}`;
  const [hasApp, hasRepo] = [await anchorExists(h, app), await anchorExists(h, repo)];
  if (hasApp && hasRepo) console.log(`anchors ${app} and ${repo} already exist`);
  else {
    const pinned = await anchorsOntology(h);
    const evidence = [{ ref: "launcher" }];
    const items: unknown[] = [];
    if (!hasApp)
      items.push({
        op: "upsert_node",
        key: app,
        type: "application",
        attributes: {
          name,
          aliases: [name],
          description: `Application ${name}, declared on site with kanopai app add.`,
        },
        evidence,
      });
    if (!hasRepo) items.push({ op: "upsert_node", key: repo, type: "repository", attributes: { name }, evidence });
    items.push({
      op: "upsert_link",
      type: "application_has_repository",
      source: { key: app },
      target: { key: repo },
      evidence,
    });
    const header = {
      graph: "anchors",
      ontology: pinned.ref,
      ...(pinned.exists ? {} : { scope: [] }),
      title: `Anchors of application ${name} (kanopai app add)`,
      evidence_catalog: {
        launcher: {
          family: "human",
          target: { uri: "kanopai:launcher/app-add" },
          note: `Declared by the consultant with "kanopai app add ${name}" on ${new Date().toISOString().slice(0, 10)}.`,
        },
      },
    };
    const { id, label } = await submitApproved(h, header, items, `anchors of ${name}`);
    console.log(`anchors ${app} and ${repo} applied (${id}: ${label})`);
  }
  updateEnvFile(l, { KANOPAI_APP: name });
  console.log(`current application: ${name} (KANOPAI_APP in config/kanopai.env)`);
  return 0;
}

/** One line of a diff's totals: what a submission changed, or that it changed nothing. */
export function diffLine(diff: Json): string {
  const t = diff?.totals;
  if (!t) return "no diff";
  const changed = (c: Json) => (c?.created ?? 0) + (c?.updated ?? 0) + (c?.revived ?? 0) + (c?.retired ?? 0);
  if (changed(t.nodes) + changed(t.links) === 0) return "nothing changed";
  const part = (c: Json, what: string) =>
    `${what} ${c?.created ?? 0} created, ${c?.updated ?? 0} updated, ${c?.retired ?? 0} retired`;
  return `${part(t.nodes, "nodes")}; ${part(t.links, "links")}`;
}

/** The anchors the hub already holds around the platform: what surveyAnchorItems must not submit again. */
async function heldSurveyAnchors(h: Hub, plan: SurveyPlan): Promise<{ nodes: Set<string>; links: Set<string> }> {
  const nodes = new Set<string>();
  const links = new Set<string>();
  try {
    const reached: Json = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_READER"), "traverse", {
      start: { anchor: `application:${plan.platform.slug}` },
      classes: ["contains"],
      direction: "out",
      depth: 2,
      graphs: ["anchors"],
      include_link_types: ["application_has_repository", "application_contains"],
      limit: 2000,
    });
    nodes.add(`application:${plan.platform.slug}`);
    for (const n of reached.nodes ?? []) if (!n.retired) nodes.add(n.natural_key);
    for (const x of reached.links ?? [])
      if (!x.retired && x.source && x.target) links.add(linkKey(x.type, x.source.natural_key, x.target.natural_key));
  } catch (e) {
    if (!(e instanceof McpError && e.code === "NOT_FOUND")) throw e;
  }
  // An application or repository declared before, outside the platform, keeps its own name: not upserted again.
  const wanted = [
    ...plan.parts.filter((p) => p.kind !== "library").map((p) => `application:${p.slug}`),
    ...plan.repositories.map((r) => `repository:${r.id}`),
    ...plan.repositories.filter((r) => r.mode === "named").map((r) => `application:${r.application}`),
  ];
  for (const anchor of wanted) if (!nodes.has(anchor) && (await anchorExists(h, anchor))) nodes.add(anchor);
  return { nodes, links };
}

async function cmdAppAddFrom(l: Layout, file: string, check: boolean): Promise<number> {
  const path = resolve(file);
  if (!existsSync(path)) fail(`${path} does not exist`);
  const text = readText(path);
  const plan = planFromSurvey(text, repositoryLocator(path));
  for (const line of surveyPlanLines(plan)) console.log(line);
  const status = plan.faults.length === 0 ? 0 : 1;
  if (check) return status;
  if (plan.parts.length === 0) fail("nothing to declare: every line is discarded or in error");
  const h = loadHub(l);
  if (!(await httpOk(`${baseUrl(h)}/health`))) fail('the hub is not running: "kanopai start" first');
  const M = plan.platform.slug;
  const today = new Date().toISOString().slice(0, 10);

  const items = surveyAnchorItems(plan, await heldSurveyAnchors(h, plan), [{ ref: "launcher" }]);
  if (items.length === 0) console.log("anchors: every anchor and link is already held, nothing submitted");
  else {
    const pinned = await anchorsOntology(h);
    const header = {
      graph: "anchors",
      ontology: pinned.ref,
      ...(pinned.exists ? {} : { scope: [] }),
      title: `Anchors of platform ${M} and its ${plan.parts.filter((p) => p.kind !== "library").length} parts (kanopai app add --from)`,
      evidence_catalog: {
        launcher: {
          family: "human",
          target: { uri: "kanopai:launcher/app-add-from" },
          note: `Declared by the consultant with "kanopai app add --from applications.json" on ${today}, after correcting the survey's list.`,
        },
      },
    };
    const { id, label } = await submitApproved(h, header, items, `anchors of ${M} and its parts`);
    console.log(`anchors: ${items.length} items applied in one submission (${id}: ${label})`);
  }

  const sha = createHash("sha256").update(text).digest("hex");
  let heldVersion: string | null = null;
  try {
    const g: Json = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_READER"), "get_graph", { graph_id: `landscape/${M}` });
    heldVersion = typeof g.ontology_version === "string" ? g.ontology_version : null;
  } catch (e) {
    if (!(e instanceof McpError && e.code === "NOT_FOUND")) throw e;
  }
  const header = {
    graph: `landscape/${M}`,
    ontology: landscapeOntology(plan, heldVersion),
    scope: [`application:${M}`],
    title: `Landscape of ${M}: ${plan.parts.length} parts from the survey's applications.json`,
    replace_scope: "graph",
    keep_contributions: true,
    on_behalf_of: { person: "operator" },
    evidence_catalog: {
      survey: {
        family: "tool",
        target: { uri: `kanopai-survey:applications.json?sha256=${sha}` },
        note: `The survey's list of applications (${SURVEY_FORMAT}), corrected by the consultant, applied on ${today}.`,
      },
      survey_used_by: {
        family: "inference",
        target: { uri: `kanopai-survey:applications.json?sha256=${sha}#used_by` },
        note: "The survey's used_by of a library: what the agent read in the build files, not checked by a reader.",
      },
    },
  };
  const landscape = await submitApproved(h, header, surveyLandscapeItems(plan), `landscape of ${M}`, {
    key: key(h, "KANOPAI_KEY_LANDSCAPE"),
    label: "submitted by landscape",
  });
  console.log(`landscape/${M}: ${diffLine(landscape.diff)} (${landscape.id}: ${landscape.label})`);

  const first = plan.repositories[0] as PlannedRepository;
  updateEnvFile(l, { KANOPAI_PLATFORM: M, KANOPAI_APP: first.application });
  console.log(`current application: ${first.application} (KANOPAI_APP), platform ${M} (KANOPAI_PLATFORM)`);
  console.log(
    `Next: "kanopai index ${first.location || "<code dir>"}", "kanopai submit", the readers, then "kanopai status --parts".`,
  );
  if (status !== 0) console.log(`${plan.faults.length} line(s) left out: see the errors above.`);
  return status;
}

/** The landscape of the platform, read back: the parts with their paths (find_elements, 200 per page). */
async function landscapeParts(h: Hub, platform: string): Promise<LandscapePart[] | null> {
  const parts: LandscapePart[] = [];
  const byKey = new Map<string, LandscapePart>();
  const reader = key(h, "KANOPAI_KEY_READER");
  try {
    let cursor: string | null = null;
    do {
      const page: Json = await mcpCall(mcpUrl(h), reader, "find_elements", {
        graph_id: `landscape/${platform}`,
        kind: "node",
        type: "part",
        limit: 200,
        ...(cursor ? { cursor } : {}),
      });
      for (const n of page.items ?? []) {
        const a = n.attributes ?? {};
        const part = {
          slug: String(n.natural_key).slice("part:".length),
          kind: String(a.kind ?? ""),
          repository: String(a.repository ?? ""),
          paths: Array.isArray(a.paths) ? a.paths.map(String) : [],
          usedBy: [],
        };
        parts.push(part);
        byKey.set(n.natural_key, part);
      }
      cursor = page.next_cursor ?? null;
    } while (cursor);
    cursor = null;
    do {
      const page: Json = await mcpCall(mcpUrl(h), reader, "find_elements", {
        graph_id: `landscape/${platform}`,
        kind: "link",
        type: "uses_library",
        limit: 200,
        ...(cursor ? { cursor } : {}),
      });
      for (const x of page.items ?? []) {
        const lib = byKey.get(x.target?.natural_key);
        const user = byKey.get(x.source?.natural_key);
        if (lib && user) (lib.usedBy as string[]).push(user.slug);
      }
      cursor = page.next_cursor ?? null;
    } while (cursor);
  } catch (e) {
    if (e instanceof McpError && e.code === "NOT_FOUND") return null;
    throw e;
  }
  return parts;
}

/**
 * APPLICATION_PATHS and REPO for a reader run on application `app`: from the landscape of the platform, the
 * repository loaded under `app` and its map. Empty when no platform was declared from a survey, or `app` loads no
 * repository of it: the readers then behave exactly as before lot 2. A REPO or APPLICATION_PATHS of the terminal wins.
 */
async function readerScope(h: Hub, app: string): Promise<Record<string, string>> {
  const platform = h.kv.KANOPAI_PLATFORM;
  if (!platform || !app || process.env.APPLICATION_PATHS !== undefined) return {};
  if (!(await httpOk(`${baseUrl(h)}/health`)))
    fail(
      `the hub at ${baseUrl(h)} is not reachable: "kanopai start" first; the readers take the parts of ` +
        `platform ${platform} from it (APPLICATION_PATHS set in the terminal does without)`,
    );
  const parts = await landscapeParts(h, platform);
  if (!parts) return {};
  const repo = landscapeRepositories(platform, parts).find((r) => r.application === app);
  if (!repo) return {};
  const text = applicationPathsText(parts, repo.id);
  await checkApplicationPaths(h.l, text);
  return { APPLICATION_PATHS: text, ...(process.env.REPO ? {} : { REPO: repo.id }) };
}

/**
 * REMOTE_GRAPHS of the web-ui reader on a repository several applications share: without it the calls from one to the
 * other are not read, and nothing on the screen says so. The terminal's own value wins.
 */
export function sharedRepositoryCalls(
  reader: string,
  app: string,
  map: string | undefined,
  own: string | undefined,
): Record<string, string> {
  if (reader !== "web-ui" || map === undefined || own !== undefined) return {};
  const { applications } = JSON.parse(map) as { applications: Record<string, unknown> };
  return Object.keys(applications).length > 1 ? { REMOTE_GRAPHS: `web_ui/${app}` } : {};
}

/** For "kanopai index", which runs without the server: the map when the hub answers, else none, said once. */
async function readerScopeOrNothing(h: Hub, app: string): Promise<Record<string, string>> {
  if (!h.kv.KANOPAI_PLATFORM || !(await httpOk(`${baseUrl(h)}/health`))) {
    if (h.kv.KANOPAI_PLATFORM) console.log("index: the hub is not running, the index gets no APPLICATION_PATHS");
    return {};
  }
  return readerScope(h, app);
}

/** The map is checked by the readers' own parser before any reader sees it: a bad map is a launcher bug, said here. */
async function checkApplicationPaths(l: Layout, text: string): Promise<void> {
  const file = join(l.app, "server", "src", "contract", "applications.ts");
  if (!existsSync(file)) return;
  const helper = (await import(pathToFileURL(file).href)) as { parseApplicationPaths(t: string): unknown };
  helper.parseApplicationPaths(text);
}

/**
 * Technology ids of the survey (skills/kanopai-survey/references/kanopai-reads.md section 3) that make a reader expected
 * on a part: its entry points (web-ui), its start points (batch), its data links (data-access). A test keeps them in
 * that file's list.
 */
export const WEB_TECHNOLOGIES = [
  "spring-mvc",
  "jax-rs",
  "jax-ws",
  "servlet",
  "servlet-dispatch",
  "cxf",
  "openapi",
  "jsp",
  "freemarker",
  "velocity",
  "vue",
  "gateway-routes",
] as const;
export const START_TECHNOLOGIES = [
  "messaging-rabbitmq",
  "messaging-kafka",
  "messaging-jms",
  "spring-scheduling",
  "quartz",
  "cron",
] as const;
export const DATA_TECHNOLOGIES = ["jdbc", "hibernate", "jpa", "spring-data"] as const;
/** Ids of the same list that no shipped reader reads (needs a new reader), by what they would bring. */
export const UNREAD_WEB_TECHNOLOGIES = [
  "python-web",
  "node-web",
  "dotnet-web",
  "go-web",
  "html-pages",
  "angular",
  "react",
  "struts",
  "jsf",
  "grpc",
  "thrift",
  "gateway-other",
] as const;
export const UNREAD_START_TECHNOLOGIES = ["messaging-cloud", "spring-batch"] as const;
export const UNREAD_DATA_TECHNOLOGIES = [
  "python-data",
  "node-data",
  "dotnet-data",
  "go-data",
  "mybatis",
  "mongodb",
] as const;

/**
 * "kanopai status --parts": what is missing for one part, from its kind, its technologies and its counts. A part the
 * survey gave technologies is judged by them: a shipped reader to run, or no reader for what it uses; a part without
 * technologies by its kind alone.
 */
export function partMissing(row: {
  kind: string;
  technologies?: readonly string[];
  files: number;
  entry_points: number;
  start_points: number;
  data_links: number;
}): string[] {
  const missing: string[] = [];
  const tech = row.technologies ?? [];
  const uses = (ids: readonly string[]) => ids.some((t) => tech.includes(t));
  const unread = (ids: readonly string[]) => {
    const id = tech.find((t) => ids.includes(t));
    return id ? `no reader for ${id}: skill kanopai-read` : null;
  };
  const note = (what: string, read: readonly string[], unreadIds: readonly string[], byKind: boolean) => {
    if (uses(read)) missing.push(what);
    else {
      const none = unread(unreadIds);
      if (none) missing.push(none);
      else if (byKind) missing.push(what);
    }
  };
  if (row.kind === "library") return row.files === 0 ? ["files (check its paths, or kanopai index and submit)"] : [];
  if (row.files === 0) return ["files (check its paths, or kanopai index and submit)"];
  const known = tech.length > 0;
  if (row.entry_points === 0)
    note(
      "entry points (web-ui reader)",
      // A worker often carries the web framework for its health page only: no route is not something to read.
      row.kind === "worker" ? [] : WEB_TECHNOLOGIES,
      UNREAD_WEB_TECHNOLOGIES,
      !known && ["service", "front", "server"].includes(row.kind),
    );
  // A service that consumes messages or runs schedules has start points too, besides its entry points.
  if (row.start_points === 0)
    note(
      "start points (batch reader)",
      START_TECHNOLOGIES,
      UNREAD_START_TECHNOLOGIES,
      ["batch", "worker", "cli"].includes(row.kind),
    );
  if (row.data_links === 0) note("data links (data-access reader)", DATA_TECHNOLOGIES, UNREAD_DATA_TECHNOLOGIES, false);
  return missing;
}

function cell(row: Json, columns: readonly string[], name: string): Json {
  if (Array.isArray(row)) return row[columns.indexOf(name)];
  return row?.[name];
}

/** One line per part of view:parts_status: what is loaded, what is missing. */
export function partsStatusLines(columns: readonly string[], rows: readonly Json[]): string[] {
  const n = (row: Json, name: string) => Number(cell(row, columns, name) ?? 0);
  const lines: string[] = [];
  for (const row of rows) {
    const kind = String(cell(row, columns, "kind") ?? "");
    const counts = {
      kind,
      technologies: (cell(row, columns, "technologies") ?? []) as string[],
      files: n(row, "files"),
      entry_points: n(row, "entry_points"),
      start_points: n(row, "start_points"),
      data_links: n(row, "data_links"),
    };
    const missing = partMissing(counts);
    lines.push(
      `${String(cell(row, columns, "part")).padEnd(32)} ${kind.padEnd(8)} files ${counts.files}, symbols ${n(row, "symbols")}, ` +
        `entry points ${counts.entry_points}, start points ${counts.start_points}, data links ${counts.data_links}, ` +
        `gaps ${n(row, "gaps")}; missing: ${missing.length === 0 ? "nothing" : missing.join(", ")}`,
    );
  }
  return lines;
}

async function cmdStatusParts(l: Layout): Promise<number> {
  const h = loadHub(l);
  const platform = h.kv.KANOPAI_PLATFORM;
  if (!platform) fail('no platform declared from a survey: "kanopai app add --from applications.json" first');
  if (!(await httpOk(`${baseUrl(h)}/health`))) fail('the hub is not running: "kanopai start" first');
  let result: Json;
  try {
    result = await mcpCall(mcpUrl(h), key(h, "KANOPAI_KEY_READER"), "run_view", {
      view: "view:parts_status",
      parameters: { application: `application:${platform}` },
    });
  } catch (e) {
    if (e instanceof McpError && e.code === "NOT_FOUND")
      fail('view:parts_status is not in the hub yet: "kanopai stop" then "kanopai start" applies the seed views');
    throw e;
  }
  const columns = (result.columns ?? []).map((c: Json) => (typeof c === "string" ? c : c.name));
  const lines = partsStatusLines(columns, result.rows ?? []);
  console.log(`platform ${platform}: ${lines.length} parts`);
  for (const line of lines) console.log(line);
  return lines.length > 0 ? 0 : 1;
}

function currentApp(h: Hub): string {
  const app = process.env.APP || h.kv.KANOPAI_APP;
  if (!app) fail('no current application: run "kanopai app add <name>" first');
  return app;
}

function runNode(script: string, args: string[], env: Env, cwd: string): number {
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script, ...args], {
    env,
    stdio: "inherit",
    cwd,
    windowsHide: true,
  });
  if (r.error) fail(`cannot run ${script}: ${r.error.message}`);
  return r.status ?? 1;
}

function producerScript(l: Layout, dir: string): string {
  return join(l.app, "producers", dir, "src", "main.ts");
}

/** CodeGraph through its npm shim on the bundled Node, never downloaded at run time (DESIGN.md 8.1). */
function codegraphEnv(h: Hub, app: string): Env {
  return {
    ...process.env,
    APP: app,
    WORKDIR: h.l.work,
    COPY_TOOL: process.env.COPY_TOOL || "node",
    CODEGRAPH_BIN: process.env.CODEGRAPH_BIN || h.l.codegraphShim,
    CODEGRAPH_NO_DOWNLOAD: "1",
    DO_NOT_TRACK: "1",
    CODEGRAPH_NO_DAEMON: "1",
    CODEGRAPH_NO_WATCH: "1",
  };
}

async function cmdIndex(l: Layout, p: Parsed): Promise<number> {
  const dir = p.positionals[0];
  if (!dir) fail("usage: kanopai index <codebase-dir> [--adopt]");
  const codebase = resolve(dir);
  if (!existsSync(codebase) || !statSync(codebase).isDirectory()) fail(`${codebase} is not a directory`);
  const h = loadHub(l);
  const app = currentApp(h);
  ensureLinks(l.app);
  ensureExecutable(l);
  mkdirSync(l.work, { recursive: true });
  const env = {
    ...codegraphEnv(h, app),
    ...(await readerScopeOrNothing(h, app)),
    CODEBASE: codebase,
    NODE_OPTIONS: process.env.NODE_OPTIONS || "--max-old-space-size=1024",
    // --adopt: take the codebase's own .codegraph/ when it is a valid index of this very code (producers/codegraph README).
    ...(p.options.adopt ? { ADOPT_INDEX: "1" } : {}),
  };
  const code = runNode(producerScript(l, "codegraph"), ["index"], env, l.root);
  if (code === 0 && !h.kv.KANOPAI_SOURCE_ROOT) {
    updateEnvFile(l, { KANOPAI_SOURCE_ROOT: join(l.work, app) });
    // The server reads its source root once, at start: restarting it here would cut the sessions that use the hub.
    console.log(
      `KANOPAI_SOURCE_ROOT set to the indexed copy ${join(l.work, app)}: code excerpts of the screens (/app/source) work after the ` +
        'next "kanopai stop" then "kanopai start"; the loads and the readers do not need it',
    );
  }
  return code;
}

/**
 * The hub's exclusions: SUBMIT_EXCLUDE_DIRS of the submit command and of every reader (added to its own EXCLUDE_DIRS).
 * The terminal wins, under either name, then KANOPAI_SUBMIT_EXCLUDE_DIRS of kanopai.env.
 */
export function submitExcludeDirs(
  kv: Readonly<Record<string, string>>,
  env: Readonly<Record<string, string | undefined>>,
): string {
  return env.SUBMIT_EXCLUDE_DIRS ?? env.KANOPAI_SUBMIT_EXCLUDE_DIRS ?? kv.KANOPAI_SUBMIT_EXCLUDE_DIRS ?? "";
}

/** producerKey resolved against this hub, with one line when the terminal's key is set aside (never the key). */
function producerApiKey(h: Hub, name: string, asReader?: boolean): string {
  const k = producerKey(name, process.env, asReader);
  if (k.from === "override") return process.env[PRODUCER_KEY_OVERRIDE] as string;
  if (k.from === "terminal") return process.env.KANOPAI_API_KEY as string;
  if (k.setAside) {
    console.error(
      `kanopai: the terminal's KANOPAI_API_KEY is set aside: the ${name} reader writes with its own key ` +
        `(${k.variable} of config/kanopai.env; ${PRODUCER_KEY_OVERRIDE} gives it another)`,
    );
  }
  return key(h, k.variable as string);
}

/** A reader that failed against a stopped hub says "fetch failed": the launcher says what it means and what to do. */
async function afterReader(h: Hub, code: number): Promise<number> {
  if (code !== 0 && !(await httpOk(`${baseUrl(h)}/health`)))
    console.error(
      `kanopai: the hub at ${baseUrl(h)} is not reachable: "kanopai start", then the same command again ` +
        "(a reader replaces its graph whole, nothing is doubled); a parse or scan needs no hub",
    );
  return code;
}

async function cmdSubmit(l: Layout): Promise<number> {
  const h = loadHub(l);
  const app = currentApp(h);
  ensureLinks(l.app);
  const env = {
    ...codegraphEnv(h, app),
    ...(await readerScope(h, app)),
    KANOPAI_MCP_URL: mcpUrl(h),
    KANOPAI_API_KEY: producerApiKey(h, "codegraph"),
    ON_BEHALF_OF: process.env.ON_BEHALF_OF || "operator",
    SUBMIT_EXCLUDE_DIRS: submitExcludeDirs(h.kv, process.env),
    // compose/podman-compose.yml: 8 MB semi-spaces keep the streamed items near 250 MB.
    NODE_OPTIONS: process.env.NODE_OPTIONS || "--max-old-space-size=384 --max-semi-space-size=8",
  };
  return afterReader(h, runNode(producerScript(l, "codegraph"), ["submit"], env, l.root));
}

async function cmdProducer(l: Layout, rest: string[]): Promise<number> {
  const name = rest[0];
  const spec = name ? PRODUCERS[name] : undefined;
  if (!name || !spec) fail(`usage: kanopai producer <${Object.keys(PRODUCERS).join("|")}> [args...]`);
  const h = loadHub(l);
  ensureLinks(l.app);
  const codegraph = name === "codegraph";
  const app = codegraph ? currentApp(h) : process.env.APP || h.kv.KANOPAI_APP || "";
  // Variables set in the terminal pass through; the hub's address is always this folder's.
  const env: Env = codegraph ? codegraphEnv(h, app) : { ...process.env };
  Object.assign(env, {
    KANOPAI_MCP_URL: mcpUrl(h),
    KANOPAI_KEY_READER: process.env.KANOPAI_KEY_READER || h.kv.KANOPAI_KEY_READER,
    ON_BEHALF_OF: process.env.ON_BEHALF_OF || "operator",
    WORKDIR: process.env.WORKDIR || (codegraph ? l.work : join(l.work, name)),
    DO_NOT_TRACK: "1",
    SUBMIT_EXCLUDE_DIRS: submitExcludeDirs(h.kv, process.env),
  });
  if (app) env.APP = app;
  // The other producers read the code of the technical graph: the indexed copy, unless CODEBASE says otherwise.
  if (!codegraph && !process.env.CODEBASE && app && existsSync(join(l.work, app))) env.CODEBASE = join(l.work, app);
  if (name === "process") env.KANOPAI_KEY_PROCESS = process.env.KANOPAI_KEY_PROCESS || h.kv.KANOPAI_KEY_PROCESS;
  const chain = name === "elevation" && rest[1] === "chain";
  if (spec.key) env.KANOPAI_API_KEY = producerApiKey(h, name, spec.reader || chain);
  if (spec.reader && app) {
    const scope = await readerScope(h, app);
    Object.assign(env, scope, sharedRepositoryCalls(name, app, scope.APPLICATION_PATHS, process.env.REMOTE_GRAPHS));
  }
  mkdirSync(env.WORKDIR as string, { recursive: true });
  // The chain's own default file is under app/producers/elevation/runs: a package keeps app/ as shipped.
  const args =
    chain && rest[2] && !rest[3] && app
      ? [...rest.slice(1), join(env.WORKDIR as string, `chain-${app}.ndjson`)]
      : rest.slice(1);
  return afterReader(h, runNode(producerScript(l, spec.dir), args, env, process.cwd()));
}

async function cmdLogs(l: Layout, p: Parsed): Promise<number> {
  const which = p.positionals[0] ?? "server";
  const file =
    which === "server"
      ? join(l.logs, "server.log")
      : which === "neo4j"
        ? join(l.logs, "neo4j", "neo4j.log")
        : fail("usage: kanopai logs [neo4j|server]");
  const lines = typeof p.options.lines === "string" ? Number(p.options.lines) : 50;
  if (!existsSync(file)) fail(`${file} does not exist yet`);
  process.stdout.write(`${tail(file, lines)}\n`);
  if (p.options["no-follow"]) return 0;
  let offset = statSync(file).size;
  watchFile(file, { interval: 1000 }, (cur) => {
    if (cur.size < offset) offset = 0;
    if (cur.size === offset) return;
    const fd = openSync(file, "r");
    const buf = Buffer.alloc(cur.size - offset);
    readSync(fd, buf, 0, buf.length, offset);
    closeSync(fd);
    offset = cur.size;
    process.stdout.write(buf);
  });
  await new Promise<void>((r) => process.once("SIGINT", () => r()));
  unwatchFile(file);
  return 0;
}

// --- the consultant's project: skills, instructions, hooks (docs/AGENTIC-SKILLS-DESIGN.md 2 and 3) -----------------

export const SECTION_BEGIN = "<!-- kanopai:begin -->";
export const SECTION_END = "<!-- kanopai:end -->";
/** The instruction file of skills/_kit, written between the markers of the project's CLAUDE.md and AGENTS.md. */
export const AGENT_FILE = "AGENT.md";

/** The marked section of a file's text: [start, end) offsets, the end past the end marker's line break; null when none. */
function sectionBounds(text: string): [number, number] | null {
  const begin = text.indexOf(SECTION_BEGIN);
  if (begin < 0) return null;
  const end = text.indexOf(SECTION_END, begin);
  if (end < 0) fail(`${SECTION_BEGIN} has no ${SECTION_END}: fix the file by hand`);
  let after = end + SECTION_END.length;
  if (text[after] === "\r") after++;
  if (text[after] === "\n") after++;
  return [begin, after];
}

/**
 * Puts the section between the markers into a file's text: replaces the marked section when there is one, else appends
 * it; the rest of the text is left byte for byte. A begin marker without its end is an error (nothing is guessed).
 */
export function withSection(existing: string | null, section: string): string {
  const block = `${SECTION_BEGIN}\n${section.trim()}\n${SECTION_END}\n`;
  if (existing === null || existing.trim() === "") return block;
  const b = sectionBounds(existing);
  if (b === null) return `${existing}${existing.endsWith("\n") ? "" : "\n"}\n${block}`;
  return `${existing.slice(0, b[0])}${block}${existing.slice(b[1])}`;
}

/** The text without the marked section and the blank line withSection put before it; null when nothing is left. */
export function withoutSection(existing: string): string | null {
  const b = sectionBounds(existing);
  if (b === null) return existing;
  let start = b[0];
  if (start > 0 && existing[start - 1] === "\n" && (start === 1 || existing[start - 2] === "\n")) start--;
  const out = `${existing.slice(0, start)}${existing.slice(b[1])}`;
  return out.trim() === "" ? null : out;
}

/** The Node the hooks run on: the package's own (runtime/node), else the one running this command (a repository). */
function hookNode(l: Layout): string {
  const own = join(l.root, "runtime", "node", WINDOWS ? "node.exe" : join("bin", "node"));
  return existsSync(own) ? own : process.execPath;
}

/** The hub's folder and launcher as the instruction file names them, with forward slashes. */
function instructions(l: Layout, text: string): string {
  const slash = (p: string) => p.replaceAll("\\", "/");
  return text
    .split("{{hub}}")
    .join(slash(l.root))
    .split("{{kanopai}}")
    .join(slash(join(l.root, WINDOWS ? "kanopai.cmd" : "kanopai.sh")));
}

const SKILLS_USAGE = "usage: kanopai skills install <project-dir> [--port N] | kanopai skills uninstall <project-dir>";

/** The skill folders of the hub (skills/_kit holds the instruction files, it is not a skill). */
function hubSkills(l: Layout): string[] {
  if (!existsSync(l.skills)) fail(`${l.skills} does not exist`);
  return readdirSync(l.skills, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("_"))
    .map((e) => e.name)
    .sort();
}

/** The two hooks merged into <project>/.claude/settings.local.json; false when the file could not be edited. */
/** `claude --version` when it answers within 3 s, else null (not installed, not on the PATH, or slow). */
function claudeVersion(): string | null {
  const r = spawnSync("claude", ["--version"], { encoding: "utf8", timeout: 3000, windowsHide: true });
  return r.status === 0 ? r.stdout : null;
}

function installHooks(l: Layout, dir: string): boolean {
  const version = claudeVersion();
  if (version !== null && claudeRunsHooks(version) === false) {
    console.log(
      `the hooks are NOT installed: this Claude Code is ${version.trim()}, the hooks need ${HOOKS_MIN_CLAUDE} or later ` +
        "(their exec form). Update Claude Code, then run this command again; the skills work without them.",
    );
    return true;
  }
  const claudeDir = join(dir, ".claude");
  const file = join(claudeDir, SETTINGS_FILE);
  const backup = join(claudeDir, SETTINGS_BACKUP);
  const existing = existsSync(file) ? readText(file) : null;
  const entries = hookEntries(hookNode(l), join(l.root, "bin", "agent-hooks.ts"));
  const r = mergeSettings(existing, entries);
  if (r.state === "unreadable") {
    console.log(
      `${file} is not a JSON object with a hooks object and was left as it is: the hooks are NOT installed. ` +
        `Fix the file, then run this command again; the expected entries of hooks:\n${JSON.stringify(entries, null, 2)}`,
    );
    return false;
  }
  // the first install keeps what was there, so that an uninstall puts it back
  if (!existsSync(backup))
    writeFileSync(backup, `${JSON.stringify({ existed: existing !== null, text: existing ?? "" }, null, 2)}\n`);
  if (r.text !== null) writeFileSync(file, r.text);
  const said = {
    written: `${file} written with the two hooks`,
    merged: `${file}: the two hooks added, the other settings kept`,
    unchanged: `${file} already holds the two hooks`,
  };
  console.log(
    `${said[r.state]}: the hub's state at the start of a session, and a guard that refuses to show a key ` +
      `(Claude Code ${HOOKS_MIN_CLAUDE} or later runs them${version === null ? "; its version was not read here" : ""}).`,
  );
  return true;
}

async function cmdSkills(l: Layout, p: Parsed): Promise<number> {
  const [sub, project] = p.positionals;
  if ((sub !== "install" && sub !== "uninstall") || !project) fail(SKILLS_USAGE);
  const dir = resolve(project);
  return sub === "install" ? skillsInstall(l, dir, p) : skillsUninstall(l, dir);
}

function skillsInstall(l: Layout, dir: string, p: Parsed): number {
  const target = join(dir, ".claude", "skills");
  const names = hubSkills(l);
  const agentFile = join(l.skills, "_kit", AGENT_FILE);
  if (!existsSync(agentFile)) fail(`${agentFile} does not exist`);
  const section = instructions(l, readText(agentFile));
  // read before anything is written: a broken marker stops the install whole
  const texts = ["CLAUDE.md", "AGENTS.md"].map((f) => {
    const path = join(dir, f);
    return { path, text: withSection(existsSync(path) ? readText(path) : null, section) };
  });
  mkdirSync(target, { recursive: true });
  for (const n of names) {
    rmSync(join(target, n), { recursive: true, force: true });
    cpSync(join(l.skills, n), join(target, n), { recursive: true });
  }
  console.log(`${names.length} skills copied into ${target}: ${names.join(", ")}`);
  for (const t of texts) writeFileSync(t.path, t.text);
  console.log(
    `the agent's instructions written in CLAUDE.md and AGENTS.md of ${dir}, between the kanopai markers only`,
  );
  writeAgentWiring(l, dir, p.options.port);
  return installHooks(l, dir) ? 0 : 1;
}

function skillsUninstall(l: Layout, dir: string): number {
  let code = 0;
  const target = join(dir, ".claude", "skills");
  const removed = hubSkills(l).filter((n) => existsSync(join(target, n)));
  for (const n of removed) rmSync(join(target, n), { recursive: true, force: true });
  console.log(`${removed.length} skills removed from ${target}`);
  for (const f of ["CLAUDE.md", "AGENTS.md"]) {
    const path = join(dir, f);
    if (!existsSync(path)) continue;
    const text = withoutSection(readText(path));
    if (text === null) rmSync(path);
    else writeFileSync(path, text);
  }
  console.log(`the kanopai section removed from CLAUDE.md and AGENTS.md of ${dir} (a file left empty is removed)`);
  const file = join(dir, ".claude", SETTINGS_FILE);
  const backup = join(dir, ".claude", SETTINGS_BACKUP);
  let before: { existed: boolean; text: string } | null = null;
  try {
    before = existsSync(backup) ? JSON.parse(readText(backup)) : null;
  } catch {}
  const r = unmergeSettings(existsSync(file) ? readText(file) : null, before);
  if (r.state === "unreadable") {
    console.log(`${file} is not readable JSON and was left as it is: remove the two kanopai hooks by hand.`);
    code = 1;
  } else {
    if (r.remove) rmSync(file);
    else if (r.text !== null) writeFileSync(file, r.text);
    rmSync(backup, { force: true });
    const said = {
      restored: `${file} put back as it was before the install`,
      cleaned: `${file}: the two hooks removed, the settings changed since the install kept`,
      absent: `${file} is absent: no hook to remove`,
    };
    console.log(said[r.state]);
  }
  const mcp = join(dir, ".mcp.json");
  if (existsSync(mcp)) {
    try {
      const doc = JSON.parse(readText(mcp));
      const own = doc?.mcpServers?.kanopai;
      if (own && JSON.stringify(own) === JSON.stringify(agentMcpServer(String(own.url)))) {
        delete doc.mcpServers.kanopai;
        const empty = Object.keys(doc.mcpServers).length === 0 && Object.keys(doc).length === 1;
        if (empty) rmSync(mcp);
        else writeFileSync(mcp, `${JSON.stringify(doc, null, 2)}\n`);
        console.log(`${mcp}: server kanopai removed`);
      }
    } catch {
      console.log(`${mcp} is not readable JSON and was left as it is`);
    }
  }
  return code;
}

// --- approval on the consultant's go (DESIGN.md 5.7) ------------------------------------------------------------

export const REVIEW_USAGE =
  'usage: kanopai review <submission> approve|reject --go "<the consultant\'s words>" [--diff-hash <hash>]';
export const DECIDE_USAGE =
  'usage: kanopai decide <proposal> approve|reject --go "<the consultant\'s words>" [--producer <text>] [--principals <a,b>] [--families <a,b>]';

/** The consultant's go in his own words: required, never empty. */
export function goWords(p: Parsed, usage: string): string {
  const go = p.options.go;
  if (typeof go !== "string" || go.trim() === "")
    fail(`--go is required: the consultant's explicit go, in his own words. ${usage}`);
  return go.trim();
}

function decisionOf(p: Parsed, usage: string): { target: string; decision: "approve" | "reject" } {
  const [target, decision] = p.positionals;
  if (!target || (decision !== "approve" && decision !== "reject")) fail(usage);
  return { target, decision };
}

/** The solo reviewer and his key, read here so that the agent running the command never reads a key. */
function soloKey(h: Hub): { id: string; team: string; key: string } {
  const solo = soloReviewerOf(h);
  if (!solo)
    fail(
      "the solo review mode is off: config/principals.yaml declares no solo_reviewer. A second person reviews in the " +
        "Revue page, or the consultant adds solo_reviewer: operator to config/principals.yaml (docs/README-FIRST.md).",
    );
  return { id: solo.id, team: solo.team, key: key(h, solo.keyVar) };
}

async function cmdReview(l: Layout, p: Parsed): Promise<number> {
  const { target: id, decision } = decisionOf(p, REVIEW_USAGE);
  const go = goWords(p, REVIEW_USAGE);
  const h = loadHub(l);
  const solo = soloKey(h);
  const s = await mcpCall(mcpUrl(h), solo.key, "get_submission", { submission_id: id });
  if (s.status !== "pending_review") fail(`submission ${id} is ${s.status}, not pending_review`);
  const given = p.options["diff-hash"];
  const hash = typeof given === "string" ? given : s.diff_hash;
  await mcpCall(mcpUrl(h), solo.key, "review_submission", {
    submission_id: id,
    decision,
    comment: go,
    ...(decision === "approve" && hash ? { diff_hash: hash } : {}),
  });
  const done = decision === "approve" ? await waitSubmission(h, id, 300_000) : { status: "rejected" };
  console.log(`${id} on ${s.graph_id}: ${done.status}, ${decision} on the go of ${solo.id}: "${go}"`);
  if (done.status === "pending_review")
    console.log("The diff changed when it was instructed again: show the new diff and ask for the go again.");
  return done.status === "applied" || done.status === "rejected" ? 0 : 3;
}

function listOption(p: Parsed, name: string): string[] | undefined {
  const v = p.options[name];
  if (v === undefined) return undefined;
  if (typeof v !== "string" || v.trim() === "") fail(`--${name} takes a comma-separated list`);
  return v
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x !== "");
}

async function cmdDecide(l: Layout, p: Parsed): Promise<number> {
  const { target, decision } = decisionOf(p, DECIDE_USAGE);
  const go = goWords(p, DECIDE_USAGE);
  const h = loadHub(l);
  const solo = soloKey(h);
  const ref = /^n-[0-9a-f]+$/.test(target) ? { id: target } : { key: target, graph: "governance" };
  const args: Record<string, unknown> = {
    proposal: ref,
    outcome: decision === "approve" ? "approved" : "rejected",
    rationale: go,
  };
  if (decision === "approve") {
    // No ontology enters the catalog without a producer committed to fill it (VISION 7.3): by default the
    // consultant's agent, depositing the evidence families the proposal names.
    const proposal = await mcpCall(mcpUrl(h), solo.key, "get_element", { ref });
    const proposed = proposal.attributes?.evidence_families;
    const families = listOption(p, "families") ?? (Array.isArray(proposed) ? (proposed as string[]) : []);
    if (families.length === 0) fail(`the proposal names no evidence families: pass --families <a,b>. ${DECIDE_USAGE}`);
    const producer = p.options.producer;
    args.commitment = {
      producer: typeof producer === "string" ? producer : "the consultant's agent (KanopAI skills)",
      team: solo.team,
      principals: listOption(p, "principals") ?? ["agent"],
      evidence_families: families,
    };
  }
  const r = await mcpCall(mcpUrl(h), solo.key, "decide_proposal", args);
  console.log(`${target}: ${args.outcome as string} on the go of ${solo.id}: "${go}" (decision ${r.decision_id})`);
  console.log(`next step: ${r.next_step}`);
  return 0;
}

// --- the agent's wiring (M-002) ----------------------------------------------------------------------------------

/** The hub's MCP server for the agent: the key stays in the terminal's KANOPAI_API_KEY, never in the file. */
export function agentMcpServer(url: string): Record<string, unknown> {
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the agent's client expands the variable, not this code
  return { type: "http", url, headers: { Authorization: "Bearer ${KANOPAI_API_KEY}" } };
}

/**
 * The project's .mcp.json with the kanopai server: written when absent, added when the file declares other servers
 * only; a different kanopai entry or an unreadable file is left as it is (never overwritten silently).
 */
export function mergeMcpJson(
  existing: string | null,
  url: string,
): { text: string | null; state: "written" | "added" | "updated" | "unchanged" | "different" | "unreadable" } {
  const server = agentMcpServer(url);
  const render = (doc: unknown) => `${JSON.stringify(doc, null, 2)}\n`;
  if (existing === null) return { text: render({ mcpServers: { kanopai: server } }), state: "written" };
  let doc: Json;
  try {
    doc = JSON.parse(existing);
  } catch {
    return { text: null, state: "unreadable" };
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) return { text: null, state: "unreadable" };
  const servers = doc.mcpServers ?? {};
  if (typeof servers !== "object" || Array.isArray(servers)) return { text: null, state: "unreadable" };
  if (servers.kanopai === undefined)
    return { text: render({ ...doc, mcpServers: { ...servers, kanopai: server } }), state: "added" };
  if (JSON.stringify(servers.kanopai) === JSON.stringify(server)) return { text: null, state: "unchanged" };
  // an entry this command wrote for another port of the hub: only its url moves
  const own = servers.kanopai;
  if (
    own !== null &&
    typeof own === "object" &&
    typeof own.url === "string" &&
    JSON.stringify({ ...own, url }) === JSON.stringify(server)
  )
    return { text: render({ ...doc, mcpServers: { ...servers, kanopai: server } }), state: "updated" };
  return { text: null, state: "different" };
}

/** The hub's port for the agent: --port, else the one config/kanopai.env holds, else the default (said aloud). */
export function wiringPort(
  option: string | true | undefined,
  kv: Readonly<Record<string, string>>,
): { port: string; from: "option" | "config" | "default" } {
  if (typeof option === "string") {
    if (!/^\d{1,5}$/.test(option) || Number(option) > 65535) fail(`--port ${option} is not a port`);
    return { port: option, from: "option" };
  }
  if (kv.KANOPAI_PORT) return { port: kv.KANOPAI_PORT, from: "config" };
  return { port: ENV_DEFAULTS.KANOPAI_PORT ?? "3000", from: "default" };
}

function writeAgentWiring(l: Layout, dir: string, portOption: string | true | undefined): void {
  const kv = existsSync(l.envFile) ? parseEnv(readText(l.envFile)) : {};
  const bind = kv.KANOPAI_BIND_ADDRESS || "127.0.0.1";
  const { port, from } = wiringPort(portOption, kv);
  const url = `http://${localAddress(bind)}:${port}/mcp`;
  const file = join(dir, ".mcp.json");
  const r = mergeMcpJson(existsSync(file) ? readText(file) : null, url);
  if (r.text !== null) writeFileSync(file, r.text);
  const expected = JSON.stringify({ kanopai: agentMcpServer(url) }, null, 2);
  const messages = {
    written: `${file} written: server kanopai at ${url}`,
    added: `${file}: server kanopai added at ${url}, the other servers kept`,
    updated: `${file}: server kanopai moved to ${url}, the other servers kept`,
    unchanged: `${file} already declares server kanopai at ${url}`,
    different: `${file} declares another kanopai server and was left as it is; the expected entry of mcpServers:\n${expected}`,
    unreadable: `${file} is not a JSON object and was left as it is; the expected entry of mcpServers:\n${expected}`,
  };
  console.log(messages[r.state]);
  if (from === "default")
    console.log(
      `The hub is not configured yet (${l.envFile} is absent): port ${port} is the default. If you start the hub ` +
        "on another port, run this command again after the first start, or pass --port N.",
    );
  console.log(
    "The file holds no key: before starting the agent, set KANOPAI_API_KEY in its terminal to the agent's key " +
      "(given by the consultant, kanopai keys --show), then accept the kanopai server.",
  );
}

const READERS = Object.keys(PRODUCERS)
  .filter((n) => PRODUCERS[n]?.reader)
  .join(", ");

export const USAGE = `usage: kanopai <command>

  start [--open] [--port N --bolt-port N --http-port N]
                                     start Neo4j then the server; the first run writes config/kanopai.env;
                                     creates what is missing of mission/, never overwrites it
  stop                               stop the server, then Neo4j
  status [--parts]                   versions, ports, /health, graphs count, size of data/;
                                     --parts: one line per part of the platform, what is loaded and what is missing
  keys [--show]                      principals, roles and key variables; --show prints the values (at a terminal only)
  app add <name> [--in <platform> [--own-repo]]
                                     create the anchors application:<name> and repository:<name>; current application;
                                     with --in, create application:<name> in the platform's repository and contained
                                     in application:<platform>, and leave the current application unchanged;
                                     with --in and --own-repo, a part with its own repository:<name>, contained in
                                     application:<platform>, its own graphs, and the current application
  app add --from <applications.json> [--check]
                                     declare the survey's platform, its parts and libraries in one go: one anchors
                                     submission approved by a person, then landscape/<platform>; a faulty line is
                                     named and left out, a re-run adds only what is missing; --check writes nothing
  index <codebase-dir> [--adopt]     copy and index the code with CodeGraph into data/work/<app>;
                                     --adopt takes the codebase's own .codegraph/ when it is valid
  submit                             submit technical/<app> from the index, with the codegraph key
  producer <name> [args...]          run a producer (${Object.keys(PRODUCERS).join(", ")});
                                     a shipped reader (${READERS}), "elevation chain" and submit write
                                     with their own key of config/kanopai.env, whatever KANOPAI_API_KEY holds
                                     (${PRODUCER_KEY_OVERRIDE} gives them another); the others write with the
                                     terminal's KANOPAI_API_KEY, else their own key; "elevation chain" writes
                                     its delta to data/work/elevation/chain-<app>.ndjson unless a file is given
  logs [neo4j|server] [--lines N] [--no-follow]
                                     tail the log files of data/logs
  review <submission> approve|reject --go "<words>" [--diff-hash <hash>]
                                     solo review mode: decide a pending submission on the consultant's explicit go,
                                     recorded in his name with his words (the agent runs it, never without the go)
  decide <proposal> approve|reject --go "<words>" [--producer <text>] [--principals <a,b>] [--families <a,b>]
                                     solo review mode: decide an ontology proposal on the consultant's explicit go
  skills install <project-dir> [--port N]
                                     copy every skill into <project-dir>/.claude/skills, write the agent's
                                     instructions into <project-dir>/CLAUDE.md and AGENTS.md, between
                                     <!-- kanopai:begin --> and <!-- kanopai:end --> (a reinstall replaces that section
                                     only), declare the hub in <project-dir>/.mcp.json (key read from KANOPAI_API_KEY,
                                     never written) and merge two Claude Code hooks into .claude/settings.local.json
                                     (the hub's state at session start; a guard against showing a key)
  skills uninstall <project-dir>     remove all of it and put the project's settings back as they were

docs/README-FIRST.md explains a first session.`;

export async function main(argv: readonly string[], root: string): Promise<number> {
  const l = layout(root);
  const [command, ...rest] = argv;
  const asked = (word: string | undefined) => word === "--help" || word === "-h";
  // An agent tries "--help" first: it must never start, stop or write. A producer answers for its own options.
  if (command === "producer" ? asked(rest[0]) : rest.some(asked)) {
    console.log(USAGE);
    return 0;
  }
  const p = parse(rest);
  switch (command) {
    case "start":
      return cmdStart(l, p);
    case "stop":
      return cmdStop(l);
    case "status":
      return p.options.parts ? cmdStatusParts(l) : cmdStatus(l);
    case "keys":
      return cmdKeys(l, p);
    case "app":
      if (p.positionals[0] !== "add")
        fail(
          "usage: kanopai app add <name> [--in <platform> [--own-repo]] | kanopai app add --from <applications.json> [--check]",
        );
      return cmdAppAdd(l, { ...p, positionals: p.positionals.slice(1) });
    case "index":
      return cmdIndex(l, p);
    case "submit":
      return cmdSubmit(l);
    case "producer":
      return cmdProducer(l, rest);
    case "logs":
      return cmdLogs(l, p);
    case "review":
      return cmdReview(l, p);
    case "decide":
      return cmdDecide(l, p);
    case "skills":
      return cmdSkills(l, p);
    case undefined:
    case "help":
    case "--help":
    case "-h":
      console.log(USAGE);
      return command === undefined ? 2 : 0;
    default:
      console.error(`kanopai: unknown command ${command}\n\n${USAGE}`);
      return 2;
  }
}

if (import.meta.main) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  try {
    process.exitCode = await main(process.argv.slice(2), root);
  } catch (e) {
    console.error(`kanopai: ${e instanceof LauncherError ? e.message : ((e as Error).stack ?? String(e))}`);
    process.exitCode = 1;
  }
}
