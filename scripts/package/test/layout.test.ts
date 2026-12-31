import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { collectEntries, writeZip } from "../../../packages/kit/src/zip.ts";
import { shasumOf, verify } from "../download.ts";
import { checkLayout, folderName, forbiddenPath, neutraliseDevValues, requiredPaths, zipFileName } from "../layout.ts";
import { materializeLinks, stripLinks } from "../main.ts";
import { platformSpec } from "../platforms.ts";

// Symbolic links need a privilege on Windows: the tests that create one run on POSIX.
const POSIX = process.platform !== "win32";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-package-"));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

function touch(path: string, text = "x"): void {
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path)) writeFileSync(path, text);
}

describe("layout", () => {
  it("names the folder and the zip after the version and the platform", () => {
    expect(folderName("v0.9", "win-x64")).toBe("kanopai-v0.9-win-x64");
    expect(zipFileName("v0.9-3-gabc", "darwin-arm64")).toBe("kanopai-v0.9-3-gabc-darwin-arm64.zip");
  });

  it("requires the platform's wrapper and runtimes", () => {
    const win = requiredPaths(platformSpec("win-x64"));
    expect(win).toContain("kanopai.cmd");
    expect(win).toContain("runtime/node/node.exe");
    expect(win).toContain("runtime/jre/bin/java.exe");
    expect(win).not.toContain("kanopai.sh");
    const mac = requiredPaths(platformSpec("darwin-arm64"));
    expect(mac).toContain("kanopai.sh");
    expect(mac).toContain("runtime/codegraph/node_modules/@colbymchenry/codegraph-darwin-arm64/bin/codegraph");
    for (const p of ["config/principals.yaml", "config/neo4j.conf", "app/links.json", "docs/README-FIRST.md"])
      expect(mac).toContain(p);
    for (const p of ["docs/USE-CASE-CARDS.md", "docs/PRODUCER-GUIDE.md"]) expect(mac).toContain(p);
  });

  it("refuses what never leaves the repository", () => {
    expect(forbiddenPath("config/kanopai.env")).not.toBeNull();
    expect(forbiddenPath("data/neo4j")).not.toBeNull();
    expect(forbiddenPath("app/codebasetest/x.c")).not.toBeNull();
    expect(forbiddenPath("local/analysis.md")).not.toBeNull();
    expect(forbiddenPath("project-skills/billing/SKILL.md")).not.toBeNull();
    expect(forbiddenPath("skills/kanopai-use/SKILL.md")).toBeNull();
    expect(forbiddenPath("app/producers/functional/runs/SPEC.ndjson")).not.toBeNull();
    expect(forbiddenPath("compose/.env")).not.toBeNull();
    expect(forbiddenPath("app/.codegraph/codegraph.db")).not.toBeNull();
    expect(forbiddenPath("app/producers/functional/src/main.ts")).toBeNull();
    expect(forbiddenPath("config/branding.yaml")).toBeNull();
    expect(forbiddenPath("mission")).not.toBeNull();
    expect(forbiddenPath("mission/code/shop/pom.xml")).not.toBeNull();
    expect(forbiddenPath("config/mission/MISSION.md")).toBeNull();
  });

  it.skipIf(!POSIX)("reports missing paths, links and dev keys of an assembled folder", () => {
    for (const p of requiredPaths(platformSpec("darwin-arm64"))) {
      if (p.includes(".")) touch(join(tmp, p));
      else mkdirSync(join(tmp, p), { recursive: true });
    }
    expect(checkLayout(tmp, "darwin-arm64")).toMatchObject({ missing: [], forbidden: [], symlinks: [], devKeys: [] });
    writeFileSync(join(tmp, "config", "principals.yaml"), "key: dev-steward-key\n");
    symlinkSync(join(tmp, "app"), join(tmp, "app-link"));
    rmSync(join(tmp, "VERSIONS.json"));
    mkdirSync(join(tmp, "data"));
    const r = checkLayout(tmp, "darwin-arm64");
    expect(r.missing).toEqual(["VERSIONS.json"]);
    expect(r.symlinks).toEqual(["app-link"]);
    expect(r.devKeys).toEqual(["config/principals.yaml"]);
    expect(r.forbidden).toEqual(["data: hub data"]);
  });
});

describe.skipIf(!POSIX)("stripLinks", () => {
  it("records the workspace links, drops the .bin links and leaves no link", () => {
    const app = join(tmp, "app");
    touch(join(app, "server", "package.json"));
    touch(join(app, "node_modules", "yaml", "index.js"));
    mkdirSync(join(app, "producers", "codegraph", "node_modules", "@kanopai"), { recursive: true });
    symlinkSync("../../../../server", join(app, "producers", "codegraph", "node_modules", "@kanopai", "server"));
    mkdirSync(join(app, "node_modules", ".bin"));
    symlinkSync("../yaml/index.js", join(app, "node_modules", ".bin", "yaml"));
    expect(stripLinks(app)).toEqual([{ path: "producers/codegraph/node_modules/@kanopai/server", target: "server" }]);
    expect(existsSync(join(app, "node_modules", ".bin"))).toBe(false);
    expect(checkLayout(app, "darwin-arm64").symlinks).toEqual([]);
  });

  it("refuses a link that leaves the application tree", () => {
    const app = join(tmp, "app");
    mkdirSync(join(app, "node_modules"), { recursive: true });
    symlinkSync(tmp, join(app, "node_modules", "outside"));
    expect(() => stripLinks(app)).toThrow(/outside the application tree/);
  });
});

describe.skipIf(!POSIX)("materializeLinks", () => {
  it("replaces the links of a runtime by copies of their targets", () => {
    const jre = join(tmp, "jre");
    touch(join(jre, "legal", "java.base", "LICENSE"), "GPLv2 with the Classpath Exception\n");
    mkdirSync(join(jre, "legal", "java.xml"), { recursive: true });
    symlinkSync("../java.base/LICENSE", join(jre, "legal", "java.xml", "LICENSE"));
    expect(materializeLinks(jre)).toBe(1);
    expect(readFileSync(join(jre, "legal", "java.xml", "LICENSE"), "utf8")).toContain("Classpath");
    expect(checkLayout(jre, "linux-x64").symlinks).toEqual([]);
    symlinkSync(tmp, join(jre, "outside"));
    expect(() => materializeLinks(jre)).toThrow(/points outside/);
  });
});

/** The central directory of a zip written by writeZip: name, POSIX mode, content. */
function readZip(file: string): { name: string; mode: number; madeBy: number; data: Buffer }[] {
  const buf = readFileSync(file);
  const end = buf.length - 22;
  expect(buf.readUInt32LE(end)).toBe(0x06054b50);
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(at)).toBe(0x02014b50);
    const madeBy = buf.readUInt16LE(at + 4) >> 8;
    const method = buf.readUInt16LE(at + 10);
    const csize = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const mode = buf.readUInt32LE(at + 38) >>> 16;
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    out.push({ name, mode, madeBy, data: method === 8 ? inflateRawSync(raw) : Buffer.from(raw) });
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return out;
}

describe("writeZip", () => {
  it.skipIf(!POSIX)("keeps names, contents and the executable bits under one top directory", () => {
    const src = join(tmp, "src");
    touch(join(src, "kanopai.sh"), "#!/bin/sh\necho hi\n");
    chmodSync(join(src, "kanopai.sh"), 0o755);
    touch(join(src, "config", "principals.yaml"), "principals: []\n".repeat(50));
    touch(join(src, "empty.txt"), "");
    const zip = join(tmp, "out.zip");
    writeZip(zip, collectEntries(src, "kanopai-v1-darwin-arm64"), true);
    const entries = readZip(zip);
    expect(entries.map((e) => e.name)).toEqual([
      "kanopai-v1-darwin-arm64/",
      "kanopai-v1-darwin-arm64/config/",
      "kanopai-v1-darwin-arm64/config/principals.yaml",
      "kanopai-v1-darwin-arm64/empty.txt",
      "kanopai-v1-darwin-arm64/kanopai.sh",
    ]);
    const sh = entries.find((e) => e.name.endsWith("kanopai.sh"));
    expect(sh?.madeBy).toBe(3);
    expect((sh?.mode ?? 0) & 0o777).toBe(0o755);
    expect(sh?.data.toString()).toBe("#!/bin/sh\necho hi\n");
    expect(entries.find((e) => e.name.endsWith("principals.yaml"))?.data.toString()).toBe(
      "principals: []\n".repeat(50),
    );
  });

  it("writes MS-DOS attributes only for the Windows zip", () => {
    const src = join(tmp, "src");
    touch(join(src, "kanopai.cmd"), "@echo off\r\n");
    const zip = join(tmp, "win.zip");
    writeZip(zip, collectEntries(src, "k"), false);
    expect(readZip(zip).every((e) => e.madeBy === 0 && e.mode === 0)).toBe(true);
  });

  it.skipIf(!POSIX)("refuses a symbolic link", () => {
    const src = join(tmp, "src");
    touch(join(src, "kanopai.cmd"), "@echo off\r\n");
    symlinkSync(join(src, "kanopai.cmd"), join(src, "link"));
    expect(() => collectEntries(src, "k")).toThrow(/symbolic link/);
  });
});

describe("download checks", () => {
  it("reads SHASUMS256.txt and verifies sha256 and npm sha512 digests", async () => {
    const sums = `${"a".repeat(64)}  node-v24.18.0-darwin-arm64.tar.gz\n${"B".repeat(64)} *node-v24.18.0-win-x64.zip\n`;
    expect(shasumOf(sums, "node-v24.18.0-win-x64.zip")).toBe("b".repeat(64));
    expect(shasumOf(sums, "node-v24.18.0-linux-x64.tar.gz")).toBeNull();
    const f = join(tmp, "f.txt");
    writeFileSync(f, "kanopai\n");
    const sha256 = "sha256:2a1b0b3c1e5d3dd2ec4a3d9cc7b3a83cbbf1d2acfb0e40c5d71b40b2f76b5b7d";
    expect(await verify(f, sha256)).toBe(false);
    const { createHash } = await import("node:crypto");
    const hex = createHash("sha256").update("kanopai\n").digest("hex");
    const b64 = createHash("sha512").update("kanopai\n").digest("base64");
    expect(await verify(f, `sha256:${hex}`)).toBe(true);
    expect(await verify(f, `sha512-${b64}`)).toBe(true);
    expect(await verify(join(tmp, "absent"), `sha256:${hex}`)).toBe(false);
  });
});

describe("neutraliseDevValues", () => {
  it("replaces the dev keys and passwords of the shipped docs and producer READMEs, and nothing else", () => {
    const write = (rel: string, text: string) => {
      mkdirSync(dirname(join(tmp, rel)), { recursive: true });
      writeFileSync(join(tmp, rel), text);
    };
    write("docs/DESIGN.md", "Authorization: Bearer dev-agent-key; password kanopai-dev-reader; keep dev-only words");
    write("docs/examples/minimal-producer.ts", 'const KEY = "dev-codegraph-key";');
    write("app/producers/codegraph/README.md", "KANOPAI_API_KEY=dev-codegraph-key");
    write("app/producers/codegraph/src/main.ts", 'const fallback = "dev-reader-key";');
    write("skills/README.md", "dev-reader-key stays: the skills are not docs");
    expect(neutraliseDevValues(tmp)).toEqual([
      "app/producers/codegraph/README.md",
      "docs/DESIGN.md",
      "docs/examples/minimal-producer.ts",
    ]);
    expect(readFileSync(join(tmp, "docs/DESIGN.md"), "utf8")).toBe(
      "Authorization: Bearer <your-key>; password <your-password>; keep dev-only words",
    );
    expect(readFileSync(join(tmp, "app/producers/codegraph/src/main.ts"), "utf8")).toContain("dev-reader-key");
    expect(readFileSync(join(tmp, "skills/README.md"), "utf8")).toContain("dev-reader-key");
    expect(neutraliseDevValues(tmp)).toEqual([]);
  });
});
