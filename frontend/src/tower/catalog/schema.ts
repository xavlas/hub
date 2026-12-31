// The ontology the catalogue opens on. The schema itself is placed by placement.ts and compared by versions.ts.
import type { CatalogEntry } from "../api/types.ts";

/** The one asked, else the first with a graph, else the first. */
export function chooseOntology(list: readonly CatalogEntry[], asked: string | null): CatalogEntry | null {
  return (list.find((o) => o.name === asked) ??
    list.find((o) => o.graphs.length > 0) ??
    (list.length > 0 ? list[0] : null)) as CatalogEntry | null;
}
