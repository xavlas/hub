// Checksum-verified downloads of the third-party runtimes, cached under dist/cache/ (docs/DELIVERY-BRIEF.md 2).
// Every file of the cache is recorded in dist/cache/manifest.json with its digest, so that --offline can check a
// complete cache without the network.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  CODEGRAPH_VERSION,
  JRE_MAJOR,
  NEO4J_VERSION,
  NODE_VERSION,
  type Platform,
  type PlatformSpec,
  platformSpec,
} from "./platforms.ts";

/** A digest written as "sha256:<hex>" or "sha512-<base64>" (npm's integrity form). */
export interface CachedFile {
  file: string;
  digest: string;
  version: string;
  url: string;
}

export type Manifest = Record<string, CachedFile>;

export interface Downloads {
  node: CachedFile;
  jre: CachedFile;
  neo4j: CachedFile;
  codegraph: CachedFile;
  codegraphPlatform: CachedFile;
}

export function fileDigest(file: string, algorithm: "sha256" | "sha512"): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const h = createHash(algorithm);
    createReadStream(file)
      .on("data", (d) => h.update(d))
      .on("error", reject)
      .on("end", () => resolvePromise(algorithm === "sha256" ? h.digest("hex") : h.digest("base64")));
  });
}

/** True when the file matches its recorded digest. */
export async function verify(file: string, digest: string): Promise<boolean> {
  if (!existsSync(file)) return false;
  if (digest.startsWith("sha256:")) return (await fileDigest(file, "sha256")) === digest.slice(7).toLowerCase();
  if (digest.startsWith("sha512-")) return (await fileDigest(file, "sha512")) === digest.slice(7);
  throw new Error(`unknown digest form ${digest}`);
}

/** The line of SHASUMS256.txt for one file name. */
export function shasumOf(shasums: string, name: string): string | null {
  for (const line of shasums.split(/\r?\n/)) {
    const m = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (m && m[2] === name) return (m[1] as string).toLowerCase();
  }
  return null;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`);
  return res.text();
}

async function fetchToFile(url: string, dest: string): Promise<void> {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`GET ${url}: HTTP ${res.status}`);
  const part = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(part));
  renameSync(part, dest);
}

export class Cache {
  readonly dir: string;
  readonly offline: boolean;
  private manifest: Manifest;
  private readonly log: (m: string) => void;

  constructor(dir: string, offline: boolean, log: (m: string) => void) {
    this.dir = dir;
    this.offline = offline;
    this.log = log;
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "manifest.json");
    this.manifest = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Manifest) : {};
  }

  private async save(): Promise<void> {
    await writeFile(join(this.dir, "manifest.json"), `${JSON.stringify(this.manifest, null, 2)}\n`);
  }

  /** The cached entry when its file verifies, else null. */
  private async hit(id: string): Promise<CachedFile | null> {
    const e = this.manifest[id];
    if (e && (await verify(join(this.dir, e.file), e.digest))) return e;
    return null;
  }

  private miss(id: string): never {
    throw new Error(`--offline: ${id} is not in ${this.dir} (or fails its checksum); run once without --offline`);
  }

  /** Downloads url as file unless the cache holds it, checks the digest, records it. */
  private async get(id: string, entry: CachedFile): Promise<CachedFile> {
    const target = join(this.dir, entry.file);
    if (!(await verify(target, entry.digest))) {
      this.log(`download ${entry.url}`);
      await fetchToFile(entry.url, target);
      if (!(await verify(target, entry.digest))) {
        rmSync(target, { force: true });
        throw new Error(`checksum mismatch for ${entry.url} (expected ${entry.digest})`);
      }
    }
    this.manifest[id] = entry;
    await this.save();
    return entry;
  }

  async node(spec: PlatformSpec): Promise<CachedFile> {
    const id = `node-${NODE_VERSION}-${spec.platform}`;
    const cached = await this.hit(id);
    if (cached) return cached;
    if (this.offline) this.miss(id);
    const base = `https://nodejs.org/dist/v${NODE_VERSION}`;
    const sum = shasumOf(await fetchText(`${base}/SHASUMS256.txt`), spec.nodeArchive);
    if (!sum) throw new Error(`${spec.nodeArchive} is not in ${base}/SHASUMS256.txt`);
    return this.get(id, {
      file: spec.nodeArchive,
      digest: `sha256:${sum}`,
      version: NODE_VERSION,
      url: `${base}/${spec.nodeArchive}`,
    });
  }

  async neo4j(spec: PlatformSpec): Promise<CachedFile> {
    const id = `neo4j-${NEO4J_VERSION}-${spec.windows ? "windows" : "unix"}`;
    const cached = await this.hit(id);
    if (cached) return cached;
    if (this.offline) this.miss(id);
    const url = `https://dist.neo4j.org/${spec.neo4jArchive}`;
    const sum = (await fetchText(`${url}.sha256`)).trim().split(/\s+/)[0]?.toLowerCase() ?? "";
    if (!/^[0-9a-f]{64}$/.test(sum)) throw new Error(`no sha256 at ${url}.sha256`);
    return this.get(id, { file: spec.neo4jArchive, digest: `sha256:${sum}`, version: NEO4J_VERSION, url });
  }

  /** The latest Temurin JRE 21 GA of the Adoptium API; its release name is recorded as the version. */
  async jre(spec: PlatformSpec): Promise<CachedFile> {
    const id = `temurin-jre-${JRE_MAJOR}-${spec.adoptiumOs}-${spec.adoptiumArch}`;
    const cached = await this.hit(id);
    if (cached) return cached;
    if (this.offline) this.miss(id);
    const api =
      `https://api.adoptium.net/v3/assets/latest/${JRE_MAJOR}/hotspot?architecture=${spec.adoptiumArch}` +
      `&image_type=jre&os=${spec.adoptiumOs}&vendor=eclipse`;
    const assets = JSON.parse(await fetchText(api)) as {
      release_name: string;
      binary: { package: { name: string; link: string; checksum: string } };
    }[];
    const a = assets[0];
    if (!a) throw new Error(`no Temurin JRE ${JRE_MAJOR} for ${spec.adoptiumOs}/${spec.adoptiumArch} at ${api}`);
    const p = a.binary.package;
    return this.get(id, { file: p.name, digest: `sha256:${p.checksum}`, version: a.release_name, url: p.link });
  }

  /** npm pack of an exact version, checked against the registry's integrity (npm view). */
  async npm(pkg: string): Promise<CachedFile> {
    const id = `npm-${pkg}@${CODEGRAPH_VERSION}`;
    const cached = await this.hit(id);
    if (cached) return cached;
    if (this.offline) this.miss(id);
    const spec = `${pkg}@${CODEGRAPH_VERSION}`;
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    const view = spawnSync(npm, ["view", spec, "dist.integrity", "dist.tarball", "--json"], {
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    if (view.status !== 0) throw new Error(`npm view ${spec} failed: ${view.stderr}`);
    const meta = JSON.parse(view.stdout) as { "dist.integrity": string; "dist.tarball": string };
    this.log(`npm pack ${spec}`);
    const pack = spawnSync(npm, ["pack", spec, "--pack-destination", this.dir, "--json"], {
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    if (pack.status !== 0) throw new Error(`npm pack ${spec} failed: ${pack.stderr}`);
    const packed = (JSON.parse(pack.stdout) as { filename: string }[])[0];
    if (!packed) throw new Error(`npm pack ${spec} wrote nothing`);
    const entry = {
      file: packed.filename,
      digest: meta["dist.integrity"],
      version: CODEGRAPH_VERSION,
      url: meta["dist.tarball"],
    };
    if (!(await verify(join(this.dir, entry.file), entry.digest)))
      throw new Error(`npm pack ${spec}: integrity mismatch with ${entry.digest}`);
    this.manifest[id] = entry;
    await this.save();
    return entry;
  }

  path(e: CachedFile): string {
    return join(this.dir, e.file);
  }
}

export async function downloadAll(cache: Cache, platform: Platform): Promise<Downloads> {
  const spec = platformSpec(platform);
  return {
    node: await cache.node(spec),
    jre: await cache.jre(spec),
    neo4j: await cache.neo4j(spec),
    codegraph: await cache.npm("@colbymchenry/codegraph"),
    codegraphPlatform: await cache.npm(spec.codegraphPackage),
  };
}
