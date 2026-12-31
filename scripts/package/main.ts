// Builds the field zip of one platform (docs/DELIVERY-BRIEF.md 3, 4):
//   node scripts/package/main.ts --platform <darwin-arm64|win-x64|linux-x64> [--out dist] [--version <v>] [--offline]
// Steps: frontend build, application tree with a hoisted production install, checksum-verified runtimes from the
// cache, configuration templates, skills, docs, licenses, layout check, zip.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { collectEntries, writeZip } from "../../packages/kit/src/zip.ts";
import { Cache, type Downloads, downloadAll } from "./download.ts";
import { checkLayout, folderName, neutraliseDevValues, PRODUCER_DIRS, zipFileName } from "./layout.ts";
import {
  CODEGRAPH_VERSION,
  isPlatform,
  NEO4J_VERSION,
  NODE_VERSION,
  type Platform,
  platformSpec,
} from "./platforms.ts";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TEMPLATE = join(REPO, "scripts", "package", "template");
const WIN = process.platform === "win32";

const log = (m: string) => console.log(`[package] ${m}`);

function run(cmd: string, args: string[], cwd: string): string {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", shell: WIN, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} failed (${r.status}):\n${r.stdout ?? ""}${r.stderr ?? ""}`);
  }
  return r.stdout ?? "";
}

function gitVersion(): string {
  return run("git", ["describe", "--tags", "--always"], REPO).trim();
}

/** tar reads .tar.gz everywhere and .zip as bsdtar (macOS, Windows); unzip is the fallback for a .zip. */
function extract(archive: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  const tar = WIN && existsSync("C:\\Windows\\System32\\tar.exe") ? "C:\\Windows\\System32\\tar.exe" : "tar";
  const args = archive.endsWith(".zip") ? ["-xf", archive, "-C", dest] : ["-xzf", archive, "-C", dest];
  const r = spawnSync(tar, args, { encoding: "utf8" });
  if (r.status === 0) return;
  if (archive.endsWith(".zip")) {
    const u = spawnSync("unzip", ["-q", "-o", archive, "-d", dest], { encoding: "utf8" });
    if (u.status === 0) return;
  }
  throw new Error(`cannot extract ${archive}: ${r.stderr}`);
}

/** The single top directory of an extracted archive. */
function topDir(dir: string): string {
  const entries = readdirSync(dir).filter((n) => !n.startsWith("."));
  if (entries.length !== 1) throw new Error(`${dir}: expected one top directory, found ${entries.join(", ")}`);
  return join(dir, entries[0] as string);
}

function copy(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, verbatimSymlinks: true });
}

// --- the application tree ----------------------------------------------------------------------------------------

/** Workspace links of the hoisted install, recorded in app/links.json and removed: a zip holds no link. */
export function stripLinks(app: string): { path: string; target: string }[] {
  const links: { path: string; target: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = lstatSync(p);
      if (st.isSymbolicLink()) {
        const target = resolve(dirname(p), readlinkSync(p));
        const inBin = dirname(p).endsWith(`${sep}.bin`);
        rmSync(p, { force: true });
        if (inBin) continue;
        const rel = relative(app, target);
        if (rel.startsWith("..")) throw new Error(`link ${p} points outside the application tree: ${target}`);
        links.push({ path: relative(app, p).split(sep).join("/"), target: rel.split(sep).join("/") });
      } else if (st.isDirectory()) {
        if (name === ".bin") {
          rmSync(p, { recursive: true, force: true });
          continue;
        }
        walk(p);
      }
    }
  };
  walk(app);
  return links.sort((a, b) => a.path.localeCompare(b.path));
}

function stageApp(app: string): void {
  const pkgDirs = [
    "server",
    ...PRODUCER_DIRS.map((p) => `producers/${p}`),
    "packages/bpmn",
    "packages/kit",
    "packages/workshop-session",
  ];
  for (const d of pkgDirs) {
    copy(join(REPO, d, "package.json"), join(app, d, "package.json"));
    copy(join(REPO, d, "src"), join(app, d, "src"));
    if (existsSync(join(REPO, d, "README.md"))) copy(join(REPO, d, "README.md"), join(app, d, "README.md"));
  }
  copy(join(REPO, "catalog"), join(app, "catalog"));
  copy(join(REPO, "frontend", "dist"), join(app, "frontend", "dist"));
  copy(join(REPO, "package.json"), join(app, "package.json"));
  copy(join(REPO, "pnpm-lock.yaml"), join(app, "pnpm-lock.yaml"));
  // The frontend is shipped built: its workspace entry (React, Vite and the test tools) is left out of the install.
  const workspace = readFileSync(join(REPO, "pnpm-workspace.yaml"), "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "- frontend")
    .join("\n");
  writeFileSync(join(app, "pnpm-workspace.yaml"), workspace);
  log("hoisted production install of the application tree");
  run(
    WIN ? "pnpm.cmd" : "pnpm",
    ["install", "--prod", "--frozen-lockfile", "--config.node-linker=hoisted", "--prefer-offline", "--ignore-scripts"],
    app,
  );
  for (const f of [".modules.yaml", ".pnpm-workspace-state-v1.json", ".pnpm-workspace-state.json"])
    rmSync(join(app, "node_modules", f), { force: true });
  const links = stripLinks(app);
  writeFileSync(join(app, "links.json"), `${JSON.stringify(links, null, 2)}\n`);
  log(`${links.length} workspace links recorded in app/links.json (the launcher recreates them)`);
}

// --- runtimes ----------------------------------------------------------------------------------------------------

/**
 * Replaces each symbolic link under dir by a copy of what it points to (the Linux JRE links its legal notices to
 * java.base's): a zip holds no link. A link that leaves dir is an error.
 */
export function materializeLinks(dir: string): number {
  let count = 0;
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const st = lstatSync(p);
      if (st.isSymbolicLink()) {
        const target = resolve(dirname(p), readlinkSync(p));
        if (relative(dir, target).startsWith("..")) throw new Error(`link ${p} points outside ${dir}: ${target}`);
        rmSync(p, { force: true });
        cpSync(target, p, { recursive: true, dereference: true });
        count++;
      } else if (st.isDirectory()) walk(p);
    }
  };
  walk(dir);
  return count;
}

function stageRuntimes(folder: string, platform: Platform, d: Downloads, cache: Cache, scratch: string): void {
  const spec = platformSpec(platform);
  const runtime = join(folder, "runtime");
  const licenses = join(folder, "LICENSES");

  const nodeX = join(scratch, "node");
  extract(cache.path(d.node), nodeX);
  const nodeTop = join(nodeX, spec.nodeTopDir);
  copy(join(nodeTop, spec.nodeBinary), join(runtime, "node", spec.nodeBinary));
  copy(join(nodeTop, "LICENSE"), join(licenses, "node", "LICENSE"));

  const jreX = join(scratch, "jre");
  extract(cache.path(d.jre), jreX);
  const jreTop = topDir(jreX);
  const jreHome = existsSync(join(jreTop, "Contents", "Home")) ? join(jreTop, "Contents", "Home") : jreTop;
  renameSync(jreHome, join(runtime, "jre"));
  for (const f of ["NOTICE", "release"])
    if (existsSync(join(runtime, "jre", f))) copy(join(runtime, "jre", f), join(licenses, "temurin", f));

  const neoX = join(scratch, "neo4j");
  extract(cache.path(d.neo4j), neoX);
  renameSync(topDir(neoX), join(runtime, "neo4j"));
  for (const f of ["LICENSE.txt", "LICENSES.txt", "NOTICE.txt"])
    copy(join(runtime, "neo4j", f), join(licenses, "neo4j", f));

  const cgModules = join(runtime, "codegraph", "node_modules");
  for (const [entry, pkg] of [
    [d.codegraph, "@colbymchenry/codegraph"],
    [d.codegraphPlatform, spec.codegraphPackage],
  ] as const) {
    const x = join(scratch, pkg.replace("/", "_"));
    extract(cache.path(entry), x);
    copy(join(x, "package"), join(cgModules, ...pkg.split("/")));
  }
  mkdirSync(join(licenses, "codegraph"), { recursive: true });
  const copied = materializeLinks(runtime);
  if (copied > 0) log(`${copied} symbolic links of the runtimes replaced by copies`);
  writeFileSync(
    join(licenses, "codegraph", "NOTICE.md"),
    `CodeGraph ${CODEGRAPH_VERSION} (npm packages @colbymchenry/codegraph and ${spec.codegraphPackage}), by Colby ` +
      "McHenry, MIT license (the license field of their package.json), https://github.com/colbymchenry/codegraph.\n" +
      "Its platform bundle carries its own Node runtime (MIT, Node.js license in LICENSES/node).\n",
  );
}

// --- configuration, skills, docs ---------------------------------------------------------------------------------

/** The documents of docs/ the zip ships next to README-FIRST.md: the reference, the producer guide and the use case
 * cards. The method and the guides of the first field versions stay in the repository as history. */
export const SHIPPED_DOCS = ["DESIGN.md", "READ-LAYER.md", "PRODUCER-GUIDE.md", "USE-CASE-CARDS.md"] as const;

function stageTemplate(folder: string, platform: Platform): void {
  const spec = platformSpec(platform);
  const wrapper = spec.windows ? "kanopai.cmd" : "kanopai.sh";
  copyFileSync(join(TEMPLATE, wrapper), join(folder, wrapper));
  if (!spec.windows) chmodSync(join(folder, wrapper), 0o755);
  for (const f of ["kanopai.ts", "agent-hooks.ts"]) copy(join(TEMPLATE, "bin", f), join(folder, "bin", f));
  for (const f of readdirSync(join(TEMPLATE, "config"))) copy(join(TEMPLATE, "config", f), join(folder, "config", f));
  for (const f of ["audiences.yaml", "examples.yaml", "seed-views.ndjson"])
    copy(join(REPO, "compose", "config", f), join(folder, "config", f));
  copy(join(REPO, "compose", "config", "branding.yaml.example"), join(folder, "config", "branding.yaml.example"));
  copy(join(REPO, "skills"), join(folder, "skills"));
  copy(join(TEMPLATE, "docs", "README-FIRST.md"), join(folder, "docs", "README-FIRST.md"));
  for (const f of SHIPPED_DOCS) copy(join(REPO, "docs", f), join(folder, "docs", f));
  copy(join(REPO, "docs", "examples"), join(folder, "docs", "examples"));
}

function writeLicensesReadme(folder: string, d: Downloads): void {
  mkdirSync(join(folder, "LICENSES"), { recursive: true });
  const lines = [
    "# Third-party components of this folder",
    "",
    "| Component | Version | License | Where |",
    "|---|---|---|---|",
    `| Neo4j Community | ${d.neo4j.version} | GPLv3 | runtime/neo4j; LICENSES/neo4j |`,
    `| Eclipse Temurin JRE | ${d.jre.version} | GPLv2 with the Classpath Exception | runtime/jre (runtime/jre/legal); LICENSES/temurin |`,
    `| Node.js | ${d.node.version} | MIT and the licenses of LICENSES/node/LICENSE | runtime/node; LICENSES/node |`,
    `| CodeGraph | ${d.codegraph.version} | MIT | runtime/codegraph; LICENSES/codegraph |`,
    "| npm dependencies of the server and producers | see each package | see each package | app/node_modules/*/LICENSE* |",
    "",
    "Sources: Neo4j https://github.com/neo4j/neo4j, Temurin https://github.com/adoptium, Node.js https://nodejs.org,",
    "CodeGraph https://github.com/colbymchenry/codegraph. Downloads were verified against their published checksums.",
    "",
  ];
  writeFileSync(join(folder, "LICENSES", "README.md"), lines.join("\n"));
}

// --- main --------------------------------------------------------------------------------------------------------

export async function build(argv: string[]): Promise<string> {
  const { values } = parseArgs({
    args: argv,
    options: {
      platform: { type: "string" },
      out: { type: "string", default: "dist" },
      version: { type: "string" },
      offline: { type: "boolean", default: false },
      "skip-frontend": { type: "boolean", default: false },
    },
    strict: true,
  });
  const platform = values.platform ?? "";
  if (!isPlatform(platform)) throw new Error("--platform must be darwin-arm64, win-x64 or linux-x64");
  const version = values.version ?? gitVersion();
  const out = resolve(REPO, values.out as string);
  const started = Date.now();
  const cache = new Cache(join(out, "cache"), values.offline as boolean, log);
  const work = join(out, "build", platform);
  const folder = join(work, folderName(version, platform));
  const scratch = join(work, "extract");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });

  log(
    `KanopAI ${version} for ${platform}: Node ${NODE_VERSION}, Neo4j ${NEO4J_VERSION}, CodeGraph ${CODEGRAPH_VERSION}`,
  );
  const downloads = await downloadAll(cache, platform);
  log(`runtimes verified in ${cache.dir} (Temurin ${downloads.jre.version})`);

  if (!values["skip-frontend"]) {
    log("frontend build");
    run(WIN ? "pnpm.cmd" : "pnpm", ["--filter", "./frontend", "build"], REPO);
  }
  if (!existsSync(join(REPO, "frontend", "dist", "index.html"))) throw new Error("frontend/dist/index.html is missing");

  stageApp(join(folder, "app"));
  stageRuntimes(folder, platform, downloads, cache, scratch);
  stageTemplate(folder, platform);
  const neutralised = neutraliseDevValues(folder);
  log(`dev values replaced by placeholders in ${neutralised.length} shipped docs`);
  writeLicensesReadme(folder, downloads);
  const versions = {
    kanopai: version,
    platform,
    node: downloads.node.version,
    neo4j: downloads.neo4j.version,
    jre: downloads.jre.version,
    codegraph: downloads.codegraph.version,
    commit: run("git", ["rev-parse", "HEAD"], REPO).trim(),
    built_at: new Date().toISOString(),
  };
  writeFileSync(join(folder, "VERSIONS.json"), `${JSON.stringify(versions, null, 2)}\n`);
  rmSync(scratch, { recursive: true, force: true });

  const report = checkLayout(folder, platform);
  const problems = [
    ...report.missing.map((p) => `missing ${p}`),
    ...report.forbidden.map((p) => `forbidden ${p}`),
    ...report.symlinks.map((p) => `symbolic link ${p}`),
    ...report.devKeys.map((p) => `dev key value in ${p}`),
  ];
  if (problems.length > 0) throw new Error(`layout check failed:\n  ${problems.join("\n  ")}`);
  const prefixLength = folderName(version, platform).length + 1;
  log(`layout checked: ${report.files} files, longest path ${prefixLength + report.longestPath} characters`);
  if (prefixLength + report.longestPath > 200)
    log("warning: paths beyond 200 characters; unzip near the root of a Windows drive (MAX_PATH is 260)");

  const zip = join(out, zipFileName(version, platform));
  log(`zip ${zip}`);
  const entries = collectEntries(folder, folderName(version, platform));
  const bytes = writeZip(zip, entries, !platformSpec(platform).windows);
  const seconds = ((Date.now() - started) / 1000).toFixed(0);
  log(`${zip}: ${(bytes / 1024 / 1024).toFixed(1)} MB, ${entries.length} entries, built in ${seconds} s`);
  log(`unpacked size ${(dirBytes(folder) / 1024 / 1024).toFixed(0)} MB (the staged folder stays in ${work})`);
  return zip;
}

function dirBytes(dir: string): number {
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) total += dirBytes(p);
    else if (e.isFile()) total += statSync(p).size;
  }
  return total;
}

if (import.meta.main) {
  try {
    await build(process.argv.slice(2));
  } catch (e) {
    console.error(`[package] ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
}
