// Every version of one ontology, read with get_ontology (about 40 ms each, six at most for the largest), oldest first.
import { call } from "../../mcp/client.ts";
import { type Loaded, useLoad } from "../api/hooks.ts";
import { type OntologySchema, readSchema, sortVersions } from "./versions.ts";

export function useVersions(name: string, versions: readonly string[]): Loaded<OntologySchema[]> {
  const sorted = sortVersions(versions);
  return useLoad(
    (signal) =>
      Promise.all(
        sorted.map(async (version) => {
          const r = await call("get_ontology", { name, version, format: "json" }, { signal });
          const s = readSchema(r.document, r.status);
          return { ...s, name: s.name || name, version: s.version || version };
        }),
      ),
    `versions:${name}:${sorted.join(",")}`,
  );
}
