// bpmn-js is a chunk of its own (docs/FRONTEND-ROUND3-BRIEF.md decision 4): no module statically reachable from the
// entry imports bpmn-js or the minimap; only LazyBpmnViewer, which the processus form of an opened view uses, loads them on demand. The
// walk reads the static imports of the sources (type-only imports and import() are not followed), which is what Vite
// puts in the entry chunk.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

// jsdom gives the test an http import.meta.url: the sources are found from the working directory (the repo root under
// pnpm test:unit, frontend/ when vitest runs there).
const SRC = `${existsSync(resolve("frontend", "src", "App.tsx")) ? resolve("frontend", "src") : resolve("src")}${sep}`;

const IMPORT = /(?:^|\n)\s*import\s+(type\s+)?(?:[\w*{}\s,]+?\s+from\s+)?["']([^"']+)["']/g;
const EXPORT_FROM = /(?:^|\n)\s*export\s+(type\s+)?(?:\*|\{[\w\s,]*\})\s+from\s+["']([^"']+)["']/g;

/** Every module reached by static imports from `entry`, and the packages they import. */
function staticGraph(entry: string): { modules: Set<string>; packages: Set<string> } {
  const modules = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (modules.has(file)) return;
    modules.add(file);
    const text = readFileSync(file, "utf8");
    for (const re of [IMPORT, EXPORT_FROM]) {
      for (const m of text.matchAll(re)) {
        if (m[1] !== undefined) continue;
        const spec = m[2] as string;
        if (!spec.startsWith(".")) {
          packages.add(spec);
          continue;
        }
        if (/\.(ts|tsx)$/.test(spec)) visit(resolve(dirname(file), spec));
      }
    }
  };
  visit(resolve(SRC, entry));
  return { modules, packages };
}

const drawsBpmn = (p: string) => p.startsWith("bpmn-js") || p.startsWith("diagram-js");
const rel = (files: Iterable<string>) => [...files].map((f) => f.slice(SRC.length));

describe("bpmn-js loaded on demand", () => {
  it("is not reachable from the entry by static imports", () => {
    const { modules, packages } = staticGraph("main.tsx");
    expect([...packages].filter(drawsBpmn)).toEqual([]);
    expect(rel(modules)).not.toContain("components/bpmn/BpmnViewer.tsx");
    expect(rel(modules)).toContain("tower/views/forms.tsx");
  });

  it("is reachable from the viewer itself (the walk sees it when it is there)", () => {
    expect([...staticGraph("components/bpmn/BpmnViewer.tsx").packages].filter(drawsBpmn)).toContain(
      "bpmn-js/lib/NavigatedViewer",
    );
  });
});
