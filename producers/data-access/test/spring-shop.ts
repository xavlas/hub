// A small Spring Boot service written for the Spring Data tests (test/spring-shop): a controller, a service interface
// and its implementation, two repositories (one through a base interface of the code), two entities, and a MongoDB
// repository that is not read. Its technical graph is what CodeGraph 1.6 makes of such code, as measured on Train
// Ticket: the symbols of every Java file; the controller's calls resolved to the methods of the service interface; the
// implementation `implements` the interface; a call to a method the repository declares resolved to it; a call to a
// method it inherits (save, findById) an unresolved reference.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { codegraphQualifiedName, readJava } from "../../web-ui/src/java.ts";
import { MemoryTechnicalIndex, type TechFile, type TechSymbol } from "../src/hub.ts";

export const SHOP_ROOT = fileURLToPath(new URL("./spring-shop/", import.meta.url)).replace(/\/$/, "");
export const SHOP_TECHNICAL_GRAPH = "technical/shop";
const J = "src/main/java/shop";

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const abs = join(dir, e.name);
    if (e.isDirectory()) walk(abs, out);
    else out.push(relative(SHOP_ROOT, abs).split(sep).join("/"));
  }
  return out;
}

export function shopTechnicalFiles(): Record<string, Omit<TechFile, "key">> {
  const files: Record<string, Omit<TechFile, "key">> = {};
  for (const path of walk(SHOP_ROOT)) {
    const j = readJava(readFileSync(join(SHOP_ROOT, path), "utf8"));
    const symbols: TechSymbol[] = [];
    const add = (type: string, qn: string, name: string, startLine: number, endLine: number) =>
      symbols.push({ key: `${type}:${path}#${qn}`, type, name, qualifiedName: qn, startLine, endLine });
    for (const t of j.types) {
      add(
        t.kind === "interface" ? "interface" : "class",
        codegraphQualifiedName(j.pkg, t.name),
        t.name,
        t.startLine,
        t.endLine,
      );
      for (const f of t.fields) add("field", codegraphQualifiedName(j.pkg, t.name, f.name), f.name, f.line, f.line);
      for (const m of t.methods)
        add("method", codegraphQualifiedName(j.pkg, t.name, m.name), m.name, m.startLine, m.endLine);
    }
    files[path] = { symbols, truncated: false };
  }
  return files;
}

export function shopTechnical(): MemoryTechnicalIndex {
  return new MemoryTechnicalIndex(SHOP_TECHNICAL_GRAPH, shopTechnicalFiles());
}

/** Key of a symbol of the shop: S("service/OrderServiceImpl", "OrderServiceImpl::create"). */
export function S(file: string, qn: string, type = qn.includes("::") ? "method" : "class"): string {
  const pkg = `shop.${file.slice(0, file.indexOf("/"))}`;
  return `${type}:${J}/${file}.java#${pkg}::${qn}`;
}

/** The links CodeGraph makes between the shop's symbols that the chain follows (contains comes from the files). */
export const SHOP_CALLS: readonly { type: string; source: string; target: string }[] = [
  ...["get:find", "create:create", "byAccount:byAccount", "cancel:cancel"].map((p) => {
    const [from, to] = p.split(":") as [string, string];
    return {
      type: "calls",
      source: S("web/OrderController", `OrderController::${from}`),
      target: S("service/OrderService", `OrderService::${to}`, "method"),
    };
  }),
  {
    type: "implements",
    source: S("service/OrderServiceImpl", "OrderServiceImpl"),
    target: S("service/OrderService", "OrderService", "interface"),
  },
  {
    type: "extends",
    source: S("service/OrderServiceImpl", "OrderServiceImpl"),
    target: S("service/AuditedService", "AuditedService"),
  },
  {
    type: "calls",
    source: S("service/OrderServiceImpl", "OrderServiceImpl::byAccount"),
    target: S("repository/OrderRepository", "OrderRepository::findByAccountId", "method"),
  },
  {
    type: "references",
    source: S("service/OrderServiceImpl", "OrderServiceImpl::create"),
    target: S("entity/Order", "Order"),
  },
  ...[
    ["find", "orderRepository.findById"],
    ["create", "orderRepository.save"],
    ["cancel", "orderRepository.deleteById"],
    ["cancel", "auditRepository.save"],
  ].map(([from, name]) => ({
    type: "unresolved_calls",
    source: S("service/OrderServiceImpl", `OrderServiceImpl::${from}`),
    target: `unresolved:${name}`,
  })),
];
