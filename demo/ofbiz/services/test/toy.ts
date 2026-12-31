// The toy OFBiz checkout (fixtures/toy-ofbiz) and the technical graph CodeGraph would make of its Java: one class, two
// methods, and the Groovy script ToyScripts.groovy as a file with no symbol (a script defines no class).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryTechnicalIndex, type TechFile, type TechSymbol } from "@kanopai/producer-data-access/hub";
import { codegraphQualifiedName, readJava } from "@kanopai/producer-web-ui/java";

export const TOY_ROOT = fileURLToPath(new URL("../../../../fixtures/toy-ofbiz/", import.meta.url)).replace(/\/$/, "");
export const TECHNICAL_GRAPH = "technical/ofbiz";

export const JAVA = "applications/toy/src/main/java/org/apache/ofbiz/toy/service/ToyServices.java";
export const GROOVY = "applications/toy/src/main/groovy/org/apache/ofbiz/toy/ToyScripts.groovy";

export function toyFiles(): Record<string, Omit<TechFile, "key">> {
  const j = readJava(readFileSync(join(TOY_ROOT, JAVA), "utf8"));
  const symbols: TechSymbol[] = [];
  for (const t of j.types) {
    const cls = codegraphQualifiedName(j.pkg, t.name);
    symbols.push({
      key: `class:${JAVA}#${cls}`,
      type: "class",
      name: t.name,
      qualifiedName: cls,
      startLine: t.startLine,
      endLine: t.endLine,
    });
    for (const m of t.methods) {
      const qn = codegraphQualifiedName(j.pkg, t.name, m.name);
      symbols.push({
        key: `method:${JAVA}#${qn}`,
        type: "method",
        name: m.name,
        qualifiedName: qn,
        startLine: m.startLine,
        endLine: m.endLine,
      });
    }
  }
  return { [JAVA]: { symbols, truncated: false }, [GROOVY]: { symbols: [], truncated: false } };
}

export const toyTechnical = () => new MemoryTechnicalIndex(TECHNICAL_GRAPH, toyFiles());

/** The type of a node of the toy technical graph, by natural key. */
export function technicalType(key: string): string | null {
  for (const f of Object.values(toyFiles())) {
    const s = f.symbols.find((x) => x.key === key);
    if (s) return s.type;
  }
  return key.startsWith("file:") ? "file" : null;
}
