// readGraph on the synthetic process read from a fake hub: every element read through paged find_elements and the
// evidence of each, then grouped in one process by @kanopai/bpmn, whose own tests cover the layout and the XML.
import type { McpCallClient } from "@kanopai/producer-functional";
import { describe, expect, it } from "vitest";
import { processesOf, readGraph } from "../src/read.ts";
import { fakeHub } from "./fake-hub.ts";
import { HEADER, ITEMS, P } from "./sample.ts";

export function memoryClient(handlers: Record<string, (args: Record<string, unknown>) => unknown>): McpCallClient {
  return {
    call: async (tool, args) => {
      const h = handlers[tool];
      if (h === undefined) throw new Error(`no tool ${tool}`);
      return h(args as Record<string, unknown>) as never;
    },
    close: async () => undefined,
  };
}

describe("readGraph", () => {
  it("reads every element through paged find_elements and groups them in one process", async () => {
    const hub = fakeHub(HEADER, ITEMS, { pageSize: 7 });
    const read = await readGraph(memoryClient(hub.handlers), HEADER.graph);
    expect(read.nodes).toHaveLength(ITEMS.filter((i) => i.op === "upsert_node").length);
    expect(read.links).toHaveLength(ITEMS.filter((i) => i.op === "upsert_link").length);
    expect(read.evidence.size).toBe(read.nodes.length + read.links.length);
    const [p, ...rest] = processesOf(read);
    expect(rest).toHaveLength(0);
    expect(p?.id).toBe(P);
    expect(p?.lanes.map((l) => l.natural_key)).toEqual([
      `lane:${P}/broker`,
      `lane:${P}/back-office`,
      `lane:${P}/pilot`,
    ]);
    expect([p?.flowNodes.length, p?.sequenceFlows.length, p?.messageFlows.length, p?.dataAssociations.length]).toEqual([
      10, 10, 1, 2,
    ]);
  });
});
