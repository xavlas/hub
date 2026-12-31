// The layout of the unzipped folder (docs/DELIVERY-BRIEF.md 3): what must be there, what must never be, checked on
// the assembled tree before it is zipped.
import { existsSync, lstatSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Platform, type PlatformSpec, platformSpec } from "./platforms.ts";

export function folderName(version: string, platform: Platform): string {
  return `kanopai-${version}-${platform}`;
}

export function zipFileName(version: string, platform: Platform): string {
  return `${folderName(version, platform)}.zip`;
}

/** The files and directories the launcher and the docs rely on, relative to the folder. */
export function requiredPaths(spec: PlatformSpec): string[] {
  return [
    spec.windows ? "kanopai.cmd" : "kanopai.sh",
    "bin/kanopai.ts",
    "bin/agent-hooks.ts",
    `runtime/node/${spec.nodeBinary}`,
    `runtime/jre/${spec.javaBinary}`,
    "runtime/neo4j/lib",
    "runtime/neo4j/conf/server-logs.xml",
    "runtime/neo4j/conf/user-logs.xml",
    "runtime/codegraph/node_modules/@colbymchenry/codegraph/npm-shim.js",
    `runtime/codegraph/node_modules/${spec.codegraphPackage}/package.json`,
    spec.windows
      ? `runtime/codegraph/node_modules/${spec.codegraphPackage}/node.exe`
      : `runtime/codegraph/node_modules/${spec.codegraphPackage}/bin/codegraph`,
    "app/package.json",
    "app/links.json",
    "app/node_modules",
    "app/server/src/main.ts",
    "app/server/package.json",
    "app/catalog/anchors/1.0.0.yaml",
    "app/frontend/dist/index.html",
    ...PRODUCER_DIRS.map((p) => `app/producers/${p}/src/main.ts`),
    "app/packages/bpmn/src",
    "app/packages/kit/src",
    "app/packages/workshop-session/src",
    "config/principals.yaml",
    "config/audiences.yaml",
    "config/examples.yaml",
    "config/branding.yaml",
    "config/seed-anchors.yaml",
    "config/seed-views.ndjson",
    "config/neo4j.conf",
    "config/mission/README.md",
    "config/mission/MISSION.md",
    "skills",
    "docs/README-FIRST.md",
    "docs/DESIGN.md",
    "docs/READ-LAYER.md",
    "docs/PRODUCER-GUIDE.md",
    "docs/USE-CASE-CARDS.md",
    "LICENSES/README.md",
    "VERSIONS.json",
  ];
}

export const PRODUCER_DIRS = [
  "codegraph",
  "database",
  "data-access",
  "descriptors",
  "functional",
  "elevation",
  "process",
  "workshop",
  "web-ui",
  "transaction-engine",
  "batch",
] as const;

/** Paths of the repository that never enter the zip (docs/DELIVERY-BRIEF.md 1, decision 3). */
export function forbiddenPath(rel: string): string | null {
  const p = rel.replaceAll("\\", "/");
  if (p === "config/kanopai.env") return "a filled kanopai.env (it is generated on the client machine)";
  if (p === "data" || p.startsWith("data/")) return "hub data";
  if (p === "mission" || p.startsWith("mission/"))
    return "the mission folder (created at the first start, holds client material)";
  if (/(^|\/)codebasetest(\/|$)/.test(p)) return "the test codebase";
  if (p === "local" || p.startsWith("local/")) return "local client material";
  if (p === "project-skills" || p.startsWith("project-skills/"))
    return "the hub's project skills (written on site, never shipped)";
  if (/(^|\/)producers\/[^/]+\/runs(\/|$)/.test(p)) return "producer runs (client text)";
  if (/(^|\/)\.env$/.test(p) || /(^|\/)compose\/\.env/.test(p)) return "an .env file";
  if (/(^|\/)\.codegraph(\/|$)/.test(p)) return "a CodeGraph index";
  if (/^(app\/)?demo(\/|$)/.test(p)) return "demo-only code (docs/OFBIZ-DEMO-BRIEF.md decision 2)";
  return null;
}

/** Dev key values of compose/.env.example ("dev-...-key"): never in a shipped configuration file. */
export const DEV_KEY = /\bdev-[a-z0-9-]*-key\b/;
/** Dev passwords of the compose file ("kanopai-dev-neo4j", "kanopai-dev-reader"). */
export const DEV_PASSWORD = /\bkanopai-dev-[a-z0-9-]*\b/;

/** The shipped files whose examples may cite dev values: the repository docs and the producer READMEs. */
function citesDevValues(rel: string): boolean {
  return rel.startsWith("docs/") || /^app\/producers\/[^/]+\/README\.md$/.test(rel);
}

/**
 * Rewrites the dev key values and passwords cited by the shipped docs into placeholders (product owner, 2026-10-19):
 * those values do not exist on a field hub, whose keys are generated at the first start. Returns the files rewritten.
 */
export function neutraliseDevValues(dir: string): string[] {
  const rewritten: string[] = [];
  const walk = (abs: string, rel: string) => {
    for (const name of readdirSync(abs)) {
      const a = join(abs, name);
      const r = rel === "" ? name : `${rel}/${name}`;
      if (statSync(a).isDirectory()) {
        if (
          r === "docs" ||
          r === "app" ||
          r === "app/producers" ||
          r.startsWith("app/producers/") ||
          r.startsWith("docs/")
        )
          walk(a, r);
        continue;
      }
      if (!citesDevValues(r)) continue;
      const text = readFileSync(a, "utf8");
      const out = text
        .replace(new RegExp(DEV_KEY.source, "g"), "<your-key>")
        .replace(new RegExp(DEV_PASSWORD.source, "g"), "<your-password>");
      if (out !== text) {
        writeFileSync(a, out);
        rewritten.push(r);
      }
    }
  };
  walk(dir, "");
  return rewritten.sort();
}

export interface LayoutReport {
  missing: string[];
  forbidden: string[];
  symlinks: string[];
  devKeys: string[];
  files: number;
  longestPath: number;
}

/** Walks the assembled folder: missing paths, forbidden ones, symbolic links, dev keys in config/, bin/ and the docs. */
export function checkLayout(dir: string, platform: Platform): LayoutReport {
  const spec = platformSpec(platform);
  const report: LayoutReport = { missing: [], forbidden: [], symlinks: [], devKeys: [], files: 0, longestPath: 0 };
  for (const p of requiredPaths(spec)) if (!existsSync(join(dir, p))) report.missing.push(p);
  const walk = (abs: string, rel: string) => {
    for (const name of readdirSync(abs)) {
      const a = join(abs, name);
      const r = rel === "" ? name : `${rel}/${name}`;
      const why = forbiddenPath(r);
      if (why) report.forbidden.push(`${r}: ${why}`);
      const st = lstatSync(a);
      if (st.isSymbolicLink()) report.symlinks.push(r);
      else if (st.isDirectory()) walk(a, r);
      else {
        report.files++;
        report.longestPath = Math.max(report.longestPath, r.length);
        if (
          (r.startsWith("config/") || r.startsWith("bin/") || citesDevValues(r)) &&
          DEV_KEY.test(readFileSync(a, "utf8"))
        )
          report.devKeys.push(r);
      }
    }
  };
  walk(dir, "");
  return report;
}
