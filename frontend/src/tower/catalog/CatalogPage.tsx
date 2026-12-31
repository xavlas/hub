// The catalogue with versions (docs/VIEWS-BRIEF.md 8.4 « Catalogue », mockup W/parts/Catalogue): at left the
// ontologies with their current version and how many versions they have; at centre the versions of the chosen one,
// what the chosen version brings (computed from the difference with the one before, decision 14) and its schema with
// the marks of what is new (placed automatically, decision 15); at right its graphs in this hub and how far behind
// they are, the version's counts, or a chosen type's or link's attributes. Read only. Reads ?ontologie= and ?version=.
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { useCatalog } from "../api/hooks.ts";
import type { CatalogEntry } from "../api/types.ts";
import { useHubStatus } from "../context.tsx";
import { TowerPage } from "../Frame.tsx";
import { Await } from "../ui/Await.tsx";
import { COLUMNS, Column, Columns } from "../ui/panels.tsx";
import { BODY, Eyebrow, INK, MONO, PageTitle, SECONDARY } from "../ui/text.tsx";
import { CatalogPanel, type GraphHere } from "./CatalogPanel.tsx";
import { SchemaCentre, type Selection } from "./SchemaBox.tsx";
import { chooseOntology } from "./schema.ts";
import { useVersions } from "./useVersions.ts";
import { type OntologySchema, sortVersions, versionDiff } from "./versions.ts";

const [LEFT, , RIGHT] = COLUMNS.catalog.widths;
const [GAP_CENTRE, GAP_RIGHT] = COLUMNS.catalog.gaps;

export function CatalogPage() {
  const catalog = useCatalog();
  return (
    <TowerPage
      crumbs={[{ label: "Catalogue" }]}
      provenance="Lu dans le hub : catalogue des ontologies et chacune de leurs versions. Différences entre versions et placement du schéma calculés à l'écran."
    >
      <Await state={catalog} isEmpty={(c) => c.ontologies.length === 0} empty="Le hub ne publie aucune ontologie.">
        {(c) => <Catalog ontologies={c.ontologies} />}
      </Await>
    </TowerPage>
  );
}

function Catalog({ ontologies }: { ontologies: CatalogEntry[] }) {
  const [params, setParams] = useSearchParams();
  const ontology = chooseOntology(ontologies, params.get("ontologie")) as CatalogEntry;
  const withGraph = ontologies.filter((o) => o.graphs.length > 0).length;
  const status = useHubStatus();
  const graphs: GraphHere[] = (status.data?.graphs ?? [])
    .filter((g) => g.ontology === ontology.name)
    .map((g) => ({ id: g.id, version: g.ontology_version, coverage: g.coverage, excludes: g.excludes }));
  const askedVersion = params.get("version");
  const pickVersion = (v: string) => setParams({ ontologie: ontology.name, version: v });

  return (
    <Columns>
      <Column width={LEFT as number} scroll>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Eyebrow>Tour de contrôle · Catalogue</Eyebrow>
            <PageTitle size={30} em={`${withGraph} sur ${ontologies.length} ont un graphe`}>
              Le catalogue
            </PageTitle>
          </div>
          <OntologyList ontologies={ontologies} chosen={ontology.name} onChoose={(n) => setParams({ ontologie: n })} />
        </div>
      </Column>
      <OntologyVersions
        key={ontology.name}
        ontology={ontology}
        asked={askedVersion}
        graphs={graphs}
        onPickVersion={pickVersion}
      />
    </Columns>
  );
}

function OntologyList({
  ontologies,
  chosen,
  onChoose,
}: {
  ontologies: CatalogEntry[];
  chosen: string;
  onChoose: (name: string) => void;
}) {
  return (
    <nav aria-label="Ontologies" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 8,
          padding: "0 10px 6px",
        }}
      >
        <Eyebrow>Ontologies</Eyebrow>
        <span style={{ fontSize: 12, color: SECONDARY }}>version actuelle</span>
      </div>
      {ontologies.map((o) => {
        const on = o.name === chosen;
        const n = o.versions.length;
        return (
          <button
            key={o.name}
            type="button"
            className={on ? undefined : "kt-row"}
            aria-pressed={on}
            onClick={() => onChoose(o.name)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              width: "100%",
              minHeight: 34,
              boxSizing: "border-box",
              padding: "0 10px",
              border: 0,
              borderRadius: 8,
              background: on ? INK : "transparent",
              color: on ? "#ffffff" : INK,
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <span
              style={{
                flex: 1,
                minWidth: 0,
                fontFamily: MONO,
                fontSize: 13,
                fontWeight: on ? 500 : 400,
                color: on ? "#ffffff" : o.graphs.length > 0 ? INK : SECONDARY,
                overflowWrap: "anywhere",
              }}
            >
              {o.name}
            </span>
            <span style={{ fontFamily: MONO, fontSize: 12, color: on ? "#dfe5f3" : BODY }}>{o.version}</span>
            <span style={{ width: 68, fontSize: 12, color: on ? "#b9c3da" : SECONDARY, textAlign: "right" }}>
              {n} {n > 1 ? "versions" : "version"}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function OntologyVersions({
  ontology,
  asked,
  graphs,
  onPickVersion,
}: {
  ontology: CatalogEntry;
  asked: string | null;
  graphs: GraphHere[];
  onPickVersion: (v: string) => void;
}) {
  const loaded = useVersions(ontology.name, ontology.versions.length > 0 ? ontology.versions : [ontology.version]);
  // the centre and the panel share the « Comparer » switch and the chosen type or link
  const [compare, setCompare] = useState(true);
  const [selection, setSelection] = useState<Selection | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelection(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const docs = loaded.data ?? [];
  const view = docs.length === 0 ? null : chosenVersion(ontology, docs, asked, selection);
  return (
    <>
      <Column width="fill" gap={GAP_CENTRE} scroll>
        <Await state={loaded} isEmpty={(d) => d.length === 0} empty="Le hub ne rend aucune version de cette ontologie.">
          {() =>
            view === null ? null : (
              <SchemaCentre
                audience={ontology.audience}
                docs={docs}
                doc={view.doc}
                before={view.before}
                diff={view.diff}
                compare={compare}
                onCompare={setCompare}
                followed={new Set(graphs.map((g) => g.version))}
                onPickVersion={(v) => {
                  setSelection(null);
                  onPickVersion(v);
                }}
                selection={view.selection}
                onSelect={setSelection}
              />
            )
          }
        </Await>
      </Column>
      <Column width={RIGHT as number} gap={GAP_RIGHT}>
        <CatalogPanel
          ontology={ontology.name}
          examples={ontology.examples}
          graphs={graphs}
          versions={sortVersions(ontology.versions)}
          view={
            view === null
              ? null
              : {
                  doc: view.doc,
                  before: view.before,
                  diff: view.diff,
                  compare,
                  selection: view.selection,
                  onClose: () => setSelection(null),
                }
          }
        />
      </Column>
    </>
  );
}

/** The version asked when the hub holds it, else the current one; the one before it; a selection it still has. */
function chosenVersion(
  ontology: CatalogEntry,
  docs: readonly OntologySchema[],
  asked: string | null,
  selection: Selection | null,
) {
  const want = asked !== null && docs.some((d) => d.version === asked) ? asked : ontology.version;
  const found = docs.findIndex((d) => d.version === want);
  const index = found < 0 ? docs.length - 1 : found;
  const doc = docs[index] as OntologySchema;
  const before = index > 0 ? (docs[index - 1] as OntologySchema) : null;
  const kept =
    selection !== null &&
    (selection.kind === "type"
      ? doc.types.some((t) => t.name === selection.id)
      : doc.links.some((l) => l.name === selection.id));
  return { doc, before, diff: versionDiff(before, doc), selection: kept ? selection : null };
}
