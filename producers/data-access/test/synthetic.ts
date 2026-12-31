// A scan of a few Java files written to a temporary directory, with a technical graph made from them: one class node
// per class, one method node per method (lines up to the next method), as CodeGraph would make for such small files.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { TOY_TECHNICAL_GRAPH } from "../../web-ui/test/toy-technical.ts";
import { configFromEnv } from "../src/config.ts";
import { type DatabaseIndex, MemoryTechnicalIndex, type TechSymbol } from "../src/hub.ts";
import { scanToDelta } from "../src/pipeline.ts";
import { toyDatabases } from "./toy-database.ts";

const dirs: string[] = [];

export function cleanSynthetic(): void {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
}

function symbolsOf(path: string, text: string): TechSymbol[] {
  const lines = text.split("\n");
  const pkg = /\bpackage\s+([\w.]+)\s*;/.exec(text)?.[1] ?? "";
  const ns = pkg.replace(/\./g, "::");
  const out: TechSymbol[] = [];
  let cls = "";
  const methods: { name: string; line: number; cls: string }[] = [];
  lines.forEach((l, i) => {
    const c = /\b(?:class|interface)\s+(\w+)/.exec(l);
    if (c && !/^\s*(\/\/|\*)/.test(l)) {
      cls = c[1] as string;
      out.push({
        key: `class:${path}#${ns}::${cls}`,
        type: "class",
        name: cls,
        qualifiedName: `${ns}::${cls}`,
        startLine: i + 1,
        endLine: lines.length,
      });
      return;
    }
    const m = /^\s*(?:public|protected|private)\s+(?:static\s+)?[\w<>[\],.? ]+\s+(\w+)\s*\(/.exec(l);
    if (m && cls !== "") methods.push({ name: m[1] as string, line: i + 1, cls });
  });
  methods.forEach((m, k) => {
    const end = (methods[k + 1]?.line ?? lines.length + 1) - 1;
    out.push({
      key: `method:${path}#${ns}::${m.cls}::${m.name}`,
      type: "method",
      name: m.name,
      qualifiedName: `${ns}::${m.cls}::${m.name}`,
      startLine: m.line,
      endLine: end,
    });
  });
  return out;
}

export async function scanFiles(
  files: Record<string, string>,
  env: Record<string, string> = {},
  database: DatabaseIndex = toyDatabases(),
) {
  const dir = mkdtempSync(join(tmpdir(), "da-synthetic-"));
  dirs.push(dir);
  const technical: Record<string, { symbols: TechSymbol[]; truncated: boolean }> = {};
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
    if (path.endsWith(".java")) technical[path] = { symbols: symbolsOf(path, text), truncated: false };
  }
  const r = await scanToDelta({
    ...configFromEnv({ APP: "toyapp", PROFILE: "java", CODEBASE: dir, ...env }),
    technical: new MemoryTechnicalIndex(TOY_TECHNICAL_GRAPH, technical),
    database,
    deltaFile: join(dir, ".delta.ndjson"),
    now: new Date("2026-10-21T12:00:00Z"),
  });
  const items = readFileSync(r.deltaFile, "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map((l) => JSON.parse(l) as DeltaItem);
  const links = (type: string) => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === type);
  const nodes = (type: string) => items.filter((i): i is UpsertNodeItem => i.op === "upsert_node" && i.type === type);
  /** The embedded_sql links as "<source suffix> -> <target key>" with their operations and host. */
  const sql = () =>
    links("embedded_sql")
      .map((l) => {
        const src = (l.source as { key: string }).key;
        const attributes = (l.attributes ?? {}) as { operations: string[]; host: string };
        return `${src.slice(src.indexOf("#") + 1)} -> ${(l.target as { key: string }).key} ${attributes.operations.join("+")} ${attributes.host}`;
      })
      .sort();
  return { items, links, nodes, sql, stats: r.stats };
}
