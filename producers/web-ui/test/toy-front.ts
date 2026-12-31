// The second toy repository, fixtures/toy-front, for the tests of calls_remote: what CodeGraph would make of it (Java
// types and methods, the exported functions of the TypeScript), the entry points of web_ui/toyapp it calls, and the
// parse of the front against them. Shared by remote.test.ts and remote.itest.ts.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryTechnicalIndex, type TechFile, type TechSymbol } from "@kanopai/producer-data-access/hub";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem } from "@kanopai/server/contract";
import { configFromEnv } from "../src/config.ts";
import { codegraphQualifiedName, readJava } from "../src/java.ts";
import { parseToDelta } from "../src/pipeline.ts";
import type { RemoteEntry } from "../src/remote.ts";
import { scanCodebase } from "../src/scan.ts";
import { TOY_ROOT, toyTechnical } from "./toy-technical.ts";

export const FRONT = fileURLToPath(new URL("../../../fixtures/toy-front/", import.meta.url)).replace(/\/$/, "");
export const FRONT_GRAPH = "technical/toyfront";

function files(root: string, dir = root, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, e.name);
    if (e.isDirectory()) files(root, abs, out);
    else out.push(relative(root, abs).split(sep).join("/"));
  }
  return out.sort();
}

const lines = (x: { startLine: number; endLine: number }) => ({ startLine: x.startLine, endLine: x.endLine });

export function frontTechnicalFiles(): Record<string, Omit<TechFile, "key">> {
  const out: Record<string, Omit<TechFile, "key">> = {};
  for (const path of files(FRONT)) {
    const text = readFileSync(join(FRONT, path), "utf8");
    const symbols: TechSymbol[] = [];
    if (path.endsWith(".java")) {
      const j = readJava(text);
      for (const t of j.types) {
        const qn = codegraphQualifiedName(j.pkg, t.name);
        symbols.push({ key: `${t.kind}:${path}#${qn}`, type: t.kind, name: t.name, qualifiedName: qn, ...lines(t) });
        for (const m of t.methods) {
          const mq = codegraphQualifiedName(j.pkg, t.name, m.name);
          symbols.push({ key: `method:${path}#${mq}`, type: "method", name: m.name, qualifiedName: mq, ...lines(m) });
        }
      }
    } else if (path.endsWith(".ts")) {
      const ls = text.split("\n");
      ls.forEach((l, k) => {
        const m = /^export async function (\w+)/.exec(l);
        if (!m) return;
        const end = ls.findIndex((x, i) => i > k && x === "}");
        const name = m[1] as string;
        symbols.push({
          key: `function:${path}#${name}`,
          type: "function",
          name,
          qualifiedName: name,
          startLine: k + 1,
          endLine: end + 1,
        });
      });
    } else continue;
    out[path] = { symbols, truncated: false };
  }
  return out;
}

export function frontTechnical(): MemoryTechnicalIndex {
  return new MemoryTechnicalIndex(FRONT_GRAPH, frontTechnicalFiles());
}

/** The entry points the reader writes in web_ui/toyapp, as find_elements would return them. */
export async function toyRemoteEntries(): Promise<RemoteEntry[]> {
  const toy = await scanCodebase({
    ...configFromEnv({ APP: "toyapp", CODEBASE: TOY_ROOT, OPENAPI_CONTRACTS: "**/openapi/*.json" }),
    technical: toyTechnical(),
  });
  return toy.entries.map((e) => ({
    graph: "web_ui/toyapp",
    own: false,
    key: e.key,
    url: e.url,
    httpMethod: e.httpMethod,
  }));
}

export async function parseFront(dir: string, env: Record<string, string>, entries: RemoteEntry[]) {
  const c = configFromEnv({ APP: "toyfront", CODEBASE: FRONT, ON_BEHALF_OF: "operator", ...env });
  const r = await parseToDelta({
    ...c,
    deltaFile: join(dir, `front-${Object.values(env).join("-").replace(/\W/g, "_")}.ndjson`),
    technical: frontTechnical(),
    ontology: env.ONTOLOGY ?? "web_ui@1.3.0",
    remoteEntries: entries,
    now: new Date("2026-12-02T12:00:00Z"),
  });
  const ls = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  const header = (JSON.parse(ls[0] as string) as { header: SubmissionHeader }).header;
  const items = ls.slice(1).map((l) => JSON.parse(l) as DeltaItem);
  return { r, header, items, links: items.filter((i): i is UpsertLinkItem => i.op === "upsert_link") };
}
