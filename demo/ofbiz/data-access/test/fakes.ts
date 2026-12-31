// The hub as the scan sees it for fixtures/toy-ofbiz: the entity model of the toy in database/ofbiz, and what CodeGraph
// would make of its Java (a class and its methods, with their line ranges, read from the source) in technical/ofbiz.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  DatabaseIndex,
  type DbNode,
  MemoryTechnicalIndex,
  type TechFile,
  type TechSymbol,
} from "@kanopai/producer-data-access/hub";

export const TOY_ROOT = fileURLToPath(new URL("../../../../fixtures/toy-ofbiz/", import.meta.url)).replace(/\/$/, "");
export const TOY_TECHNICAL_GRAPH = "technical/ofbiz";
export const TOY_DATABASE_GRAPH = "database/ofbiz";
export const ORDER_SERVICES = "applications/toy/src/main/java/com/toy/OrderServices.java";
export const TOY_ORDERS = "applications/toy/src/main/groovy/ToyOrders.groovy";

/** The fixtures' own widget and service definition files belong to other packages: these tests leave them out. */
export const TOY_EXCLUDE = ["applications/toy/widget", "applications/toy/servicedef", "applications/toy/webapp"];

export function toyDatabaseNodes(): DbNode[] {
  const n = (type: string, key: string, gap = false): DbNode => ({
    graph: TOY_DATABASE_GRAPH,
    key,
    type,
    gap,
    attributes: {},
  });
  return [
    n("table", "table:OrderHeader"),
    n("table", "table:OrderItem"),
    n("table", "table:OrderNote"),
    n("view", "view:OrderHeaderAndItems"),
  ];
}

export function toyDatabase(): DatabaseIndex {
  return new DatabaseIndex(TOY_DATABASE_GRAPH, toyDatabaseNodes());
}

/** The methods of a Java source as CodeGraph reports them: qualified "<package>::<Type>::<member>", 1-based line range. */
export function javaSymbols(path: string, text: string): TechSymbol[] {
  const lines = text.split("\n");
  const pkg = /^package\s+([\w.]+);/m.exec(text)?.[1] ?? "";
  const type = /^public (?:final )?class (\w+)/m.exec(text)?.[1] ?? "";
  const symbols: TechSymbol[] = [
    {
      key: `class:${path}#${pkg}::${type}`,
      type: "class",
      name: type,
      qualifiedName: `${pkg}::${type}`,
      startLine: lines.findIndex((l) => l.startsWith("public ")) + 1,
      endLine: lines.length,
    },
  ];
  lines.forEach((l, i) => {
    const m = /^ {4}(?:public|private|protected) (?:static )?[\w<>, ?]+ (\w+)\(/.exec(l);
    if (m === null) return;
    const end = lines.findIndex((x, j) => j > i && x === "    }") + 1;
    symbols.push({
      key: `method:${path}#${pkg}::${type}::${m[1]}`,
      type: "method",
      name: m[1] as string,
      qualifiedName: `${pkg}::${type}::${m[1]}`,
      startLine: i + 1,
      endLine: end,
    });
  });
  return symbols;
}

export function toyTechnicalFiles(withGroovy = false): Record<string, Omit<TechFile, "key">> {
  const files: Record<string, Omit<TechFile, "key">> = {
    [ORDER_SERVICES]: {
      symbols: javaSymbols(ORDER_SERVICES, readFileSync(`${TOY_ROOT}/${ORDER_SERVICES}`, "utf8")),
      truncated: false,
    },
  };
  if (withGroovy) files[TOY_ORDERS] = { symbols: [], truncated: false };
  return files;
}

export function toyTechnical(withGroovy = false): MemoryTechnicalIndex {
  return new MemoryTechnicalIndex(TOY_TECHNICAL_GRAPH, toyTechnicalFiles(withGroovy));
}
