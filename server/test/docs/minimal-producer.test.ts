// docs/examples/minimal-producer.ts is the example of docs/PRODUCER-GUIDE.md: it must pass the kernel's own item
// validation against the published ontology and run end to end against the MCP HTTP server.
import { readdirSync, readFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { header, items, run } from "../../../docs/examples/minimal-producer.ts";
import type { DeltaItem, Principal, SubmissionHeader } from "../../src/contract/index.ts";
import { createHttpServer } from "../../src/mcp/index.ts";
import { catalogFromFiles, validateHeader, validateItem } from "../../src/ontology/index.ts";
import { type Call, fakeContext } from "../mcp/fakes.ts";

const CATALOG = fileURLToPath(new URL("../../../catalog/", import.meta.url));
const AGENT: Principal = {
  id: "agent",
  kind: "tool",
  team: "platform",
  roles: [],
  evidence_families: ["inference", "document", "code", "configuration", "contract"],
  write: { graphs: ["functional/*"], anchors: ["*"] },
  acts_for: ["operator"],
};

const servers: Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise((resolve) => s.close(resolve));
  }
});

describe("minimal producer example", () => {
  it("validates against the published functional ontology", () => {
    const catalog = catalogFromFiles(
      readdirSync(CATALOG).flatMap((dir) =>
        readdirSync(join(CATALOG, dir))
          .filter((f) => f.endsWith(".yaml"))
          .map((f) => ({ file: join(CATALOG, dir, f), text: readFileSync(join(CATALOG, dir, f), "utf8") })),
      ),
    );
    const ontology = catalog.get("functional", "1.0.0");
    expect(validateHeader(header as SubmissionHeader, catalog, AGENT)).toEqual([]);
    const errors = (items as DeltaItem[]).flatMap(
      (item, index) =>
        validateItem(item, {
          ontology,
          catalog,
          graphId: header.graph,
          seq: 0,
          index,
          evidenceCatalog: {},
          principal: AGENT,
          importing: false,
        }).errors,
    );
    expect(errors).toEqual([]);
    expect(items.filter((i) => i.op === "upsert_node")).toHaveLength(3);
    expect(items.filter((i) => i.op === "upsert_link")).toHaveLength(2);
  });

  it("searches, validates, then submits, as plain JSON-RPC calls with a bearer key", async () => {
    const calls: Call[] = [];
    const ctx = fakeContext({
      calls,
      submissions: {
        validateDelta: async () => ({
          valid: true,
          errors: [],
          warnings: [],
          unknown_anchors: [],
          endpoint_resolution: [],
          evidence_resolution: [],
        }),
      },
    });
    const server = createHttpServer(ctx);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
    await run(url, "dev-operator-key");
    const methods = calls.map((c) => c.method).filter((m) => ["validateDelta", "submit"].includes(m));
    expect(methods).toEqual(["validateDelta", "submit"]);
    expect(calls.some((c) => c.method === "searchExisting")).toBe(true);
    await expect(run(url, "wrong-key")).rejects.toThrow(/HTTP 401/);
  });
});
