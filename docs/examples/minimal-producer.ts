// A complete producer: three nodes, two links, each with evidence. Run it against the dev compose:
//   KANOPAI_API_KEY=dev-agent-key node docs/examples/minimal-producer.ts
// It writes to graph functional/pilot (catalog/functional/1.0.0.yaml) as principal "agent", on behalf of "operator".
const doc = { family: "document", target: { element: { key: "document:EXAMPLE1" } }, citation: "EXAMPLE1.docx" };
export const header = { graph: "functional/pilot", ontology: "functional@1.0.0", title: "Minimal producer example",
  scope: ["application:pilot"], on_behalf_of: { person: "operator" }, tool: { name: "minimal-producer", version: "0.1.0" } };
export const items = [
  { op: "upsert_node", key: "document:EXAMPLE1", type: "document", evidence: [doc],
    attributes: { reference: "EXAMPLE1", title: "Example specification", version: "1.0", file_name: "EXAMPLE1.docx" } },
  { op: "upsert_node", key: "module:example", type: "module", attributes: { title: "Example" }, evidence: [doc] },
  { op: "upsert_node", key: "screen:example-list", type: "screen", evidence: [doc],
    attributes: { title: "Example list", module: "Example", screen_kind: "list" } },
  { op: "upsert_link", type: "module_member", source: { key: "module:example" }, target: { key: "screen:example-list" }, evidence: [doc] },
  { op: "upsert_link", type: "concerns", source: { key: "document:EXAMPLE1" }, target: { key: "screen:example-list" },
    attributes: { role: "subject" }, evidence: [doc] },
];

export async function run(url: string, key: string): Promise<void> {
  const call = async <R>(name: string, args: object): Promise<R> => {
    const res = await fetch(url, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${key}` } });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    const { result } = (await res.json()) as { result: { isError?: boolean; content: { text: string }[]; structuredContent: R } };
    if (result.isError) throw new Error(result.content[0]?.text);
    return result.structuredContent;
  };
  const found = await call<{ items: unknown[] }>("search_existing", { anchor_id: "application:pilot", type: "screen", text: "Example list" });
  console.log("already declared:", found.items); // reuse what matches before creating (the keys here are fixed, so re-running is safe)
  const check = await call<{ valid: boolean; errors: unknown[] }>("validate_delta", { header, items }); // creates nothing
  if (!check.valid) throw new Error(JSON.stringify(check.errors, null, 2));
  const s = await call<{ id: string; status: string; review: { required: boolean; reasons: string[] } }>("submit", { header, items });
  console.log(s.id, s.status, "review required:", s.review.required, s.review.reasons); // applied, or pending_review for a person to decide
}

if (import.meta.main) await run(process.env.KANOPAI_MCP_URL ?? "http://localhost:3000/mcp", process.env.KANOPAI_API_KEY ?? "dev-agent-key");
