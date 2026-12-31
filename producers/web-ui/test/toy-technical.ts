// The technical graph the tests of the field producers resolve against: what CodeGraph 1.6.2 would make of the Java
// sources of fixtures/toy-webapp and of one of its two Vue components, built in memory from the sources. Keys follow
// the technical ontology ("<kind>:<path>#<qualified name>[~n]", Java qualified names "<package>::<Type>::<member>").
// Two of the four Spring routes have a route node (CustomerController), the other two do not; OrderStatus.vue has a
// component node, CustomerBadge.vue has none. What CodeGraph really makes of routes is measured on the local hub.
// The Apache CXF endpoints (OrderResource, BillingPort and its implementation) have no route node: CodeGraph reads
// them as classes and methods only, which the symbols built here from every Java source already are.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryTechnicalIndex, type TechFile, type TechSymbol } from "@kanopai/producer-data-access/hub";
import { codegraphQualifiedName, type JavaTypeKind, readJava } from "../src/java.ts";

export const TOY_ROOT = fileURLToPath(new URL("../../../fixtures/toy-webapp/", import.meta.url)).replace(/\/$/, "");
export const TOY_TECHNICAL_GRAPH = "technical/toyapp";

const KIND: Record<JavaTypeKind, string> = {
  class: "class",
  interface: "interface",
  enum: "enum",
  record: "class",
  annotation: "interface",
};

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const abs = join(dir, e.name);
    if (e.isDirectory()) walk(abs, out);
    else out.push(relative(TOY_ROOT, abs).split(sep).join("/"));
  }
  return out;
}

/** Routes CodeGraph is assumed to read in the toy: path -> HTTP method and path of the route. */
const ROUTES: Record<string, Record<string, string>> = {
  "src/main/java/com/toyapp/web/CustomerController.java": {
    search: "GET /customers/search",
    card: "GET /customers/{id}",
  },
};

export function toyTechnicalFiles(): Record<string, Omit<TechFile, "key">> {
  const files: Record<string, Omit<TechFile, "key">> = {};
  for (const path of walk(TOY_ROOT)) {
    if (path.endsWith(".java")) {
      const j = readJava(readFileSync(join(TOY_ROOT, path), "utf8"));
      const symbols: TechSymbol[] = [];
      const seen = new Map<string, number>();
      const add = (kind: string, qn: string, name: string, startLine: number, endLine: number) => {
        const base = `${kind}:${path}#${qn}`;
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        symbols.push({ key: n === 0 ? base : `${base}~${n}`, type: kind, name, qualifiedName: qn, startLine, endLine });
      };
      for (const t of j.types) {
        add(KIND[t.kind], codegraphQualifiedName(j.pkg, t.name), t.name, t.startLine, t.endLine);
        for (const f of t.fields) add("field", codegraphQualifiedName(j.pkg, t.name, f.name), f.name, f.line, f.line);
        for (const m of t.methods) {
          add("method", codegraphQualifiedName(j.pkg, t.name, m.name), m.name, m.startLine, m.endLine);
          const route = ROUTES[path]?.[m.name];
          if (route) {
            const at = m.annotations[0]?.line ?? m.startLine;
            add("route", route, route.slice(route.indexOf(" ") + 1), at, at);
          }
        }
      }
      files[path] = { symbols, truncated: false };
    }
  }
  const vue = "src/main/webapp/js/components/OrderStatus.vue";
  const lines = readFileSync(join(TOY_ROOT, vue), "utf8").split("\n").length;
  files[vue] = {
    symbols: [
      {
        key: `component:${vue}#${vue}::OrderStatus`,
        type: "component",
        name: "OrderStatus",
        qualifiedName: "OrderStatus",
        startLine: 1,
        endLine: lines,
      },
    ],
    truncated: false,
  };
  return files;
}

export function toyTechnical(): MemoryTechnicalIndex {
  return new MemoryTechnicalIndex(TOY_TECHNICAL_GRAPH, toyTechnicalFiles());
}
