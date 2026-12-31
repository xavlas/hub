// Inspector of the VISION 10 scenario over the in-memory store.
import { fakeDb } from "./fake-store.ts";
import type { Inspector } from "./scenario.ts";

export function fakeInspector(): Inspector {
  return {
    node: async (id) => fakeDb().nodes.get(id) ?? null,
    link: async (id) => fakeDb().links.get(id)?.props ?? null,
    events: async (elementId) => [...fakeDb().events.values()].filter((e) => e.element_id === elementId),
    notifications: async (audience) =>
      [...fakeDb().events.values()].filter((e) => e.kind === "notification" && e.audience === audience),
    totals: async () => ({ nodes: fakeDb().nodes.size, links: fakeDb().links.size }),
  };
}
