// « Graphes de <plateforme> »: one row per filled graph, opened on its kinds; then the internal graphs, folded.
import type { GraphView } from "@kanopai/server/contract";
import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { type Loaded, useCatalog } from "../api/hooks.ts";
import { elementKinds, relationWord } from "../explorer/graphs.ts";
import { Await, Empty } from "../ui/Await.tsx";
import { BODY, BORDER, INK, SECONDARY, Section, TINT } from "../ui/text.tsx";
import { number, plural } from "../words.ts";
import { Fold } from "./parts.tsx";
import { type GraphRow, type GraphRows, kindsOf, sourceOf, type Tool, unknownNodes } from "./readings.ts";

export interface GraphDetails {
  views: ReadonlyMap<string, GraphView>;
  tools: ReadonlyMap<string, Tool>;
}

const GRID = "minmax(150px, 1.2fr) 118px 66px minmax(210px, 1.7fr) 148px 136px";
const line = { display: "grid", gridTemplateColumns: GRID, columnGap: 14, padding: "9px 10px" } as const;
const right = { textAlign: "right" } as const;

function Kinds({ title, rows }: { title: string; rows: [string, number][] }) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 12, color: SECONDARY, marginBottom: 4 }}>{title}</div>
      {rows.map(([k, n]) => (
        <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12, lineHeight: "20px" }}>
          <span>{k}</span>
          <span>{number(n)}</span>
        </div>
      ))}
    </div>
  );
}

function Opened({ row, view, explorer }: { row: GraphRow; view: GraphView | undefined; explorer: string | null }) {
  const catalog = useCatalog();
  const unknown = view === undefined ? null : unknownNodes(view.counts);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        margin: "0 10px 10px",
        padding: "12px 14px",
        borderRadius: 10,
        background: TINT,
        fontSize: 12.5,
        color: BODY,
      }}
    >
      <Await state={catalog}>
        {(c) => {
          const model = c.ontologies.find((o) => o.name === row.ontology);
          if (view === undefined || model === undefined) return <Empty>Le détail par type n'est pas disponible.</Empty>;
          const kinds = kindsOf(view.counts, new Set(model.link_types.map((l) => l.name)));
          const links = kinds.links.map(([k, n]): [string, number] => [linkKind(k), n]);
          return (
            <div style={{ display: "flex", gap: 36 }}>
              <Kinds title="Nœuds" rows={kinds.nodes.map(([k, n]) => [nodeKinds(k), n])} />
              <Kinds title="Liens" rows={[...merged(links)]} />
            </div>
          );
        }}
      </Await>
      {unknown !== null && <div>{unknown.meaning}</div>}
      {row.excludes.length > 0 && (
        <div>
          <div style={{ fontSize: 12, color: SECONDARY, marginBottom: 4 }}>Ce que le lecteur dit ne pas lire</div>
          <ul style={{ margin: 0, paddingLeft: 16, lineHeight: "18px" }}>
            {row.excludes.map((e) => (
              <li key={e.text} lang={e.french ? undefined : "en"}>
                {e.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        {explorer !== null && (
          <>
            <Link to={explorer}>Ouvrir dans l'Explorateur</Link> ·{" "}
          </>
        )}
        <span style={{ color: SECONDARY }}>modèle {row.model}</span>
      </div>
    </div>
  );
}

/** The graph counts in one kind the real message queues and the requests an application keeps itself; the Explorer tells them apart. */
const nodeKinds = (k: string): string => (k === "channel" ? "Files et demandes de traitement" : elementKinds(k));

// external libraries included: the target is outside the graph, not always missing
const linkKind = (k: string): string =>
  k.startsWith("unresolved_") ? `${relationWord(k.slice("unresolved_".length))} : cible non reconnue` : relationWord(k);

/** Two kinds of link can share their words (« lit ou écrit »): one line, their sum. */
function merged(rows: [string, number][]): Map<string, number> {
  const out = new Map<string, number>();
  for (const [k, n] of rows) out.set(k, (out.get(k) ?? 0) + n);
  return out;
}

function Row({ row, details, explorer }: { row: GraphRow; details: Loaded<GraphDetails>; explorer: string | null }) {
  const [open, setOpen] = useState(false);
  const tool = details.data?.tools.get(row.id);
  const view = details.data?.views.get(row.id);
  const unknown = view === undefined ? null : unknownNodes(view.counts);
  return (
    <div style={{ borderTop: `1px solid ${BORDER}` }}>
      <button
        type="button"
        className="kt-row"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{
          ...line,
          width: "100%",
          border: 0,
          textAlign: "left",
          fontSize: 13,
          lineHeight: "18px",
          cursor: "pointer",
        }}
      >
        <span style={{ fontWeight: 500, color: INK }}>
          <span aria-hidden="true" style={{ display: "inline-block", width: 16, fontWeight: 400, color: SECONDARY }}>
            {open ? "−" : "+"}
          </span>
          {row.name}
        </span>
        <span style={{ ...right, display: "flex", flexDirection: "column" }}>
          <span>{number(row.nodes)}</span>
          {unknown !== null && <span style={{ fontSize: 12, color: SECONDARY }}>{unknown.words}</span>}
        </span>
        <span style={right}>{number(row.links)}</span>
        <span style={{ display: "flex", flexDirection: "column" }}>
          <span>{row.read}</span>
          {row.aside !== "" && <span style={{ fontSize: 12, color: SECONDARY }}>{row.aside}</span>}
          {row.uncounted !== undefined && <span style={{ fontSize: 12, color: SECONDARY }}>{row.uncounted}</span>}
        </span>
        <span title={tool?.name} style={{ color: BODY }}>
          {details.data === undefined && details.loading ? "…" : sourceOf(tool)}
        </span>
        <span style={{ color: BODY }}>{row.written}</span>
      </button>
      {open && <Opened row={row} view={view} explorer={explorer} />}
    </div>
  );
}

export function GraphsTable({
  platform,
  rows,
  details,
  explorer,
  note,
}: {
  platform: string;
  rows: GraphRows;
  details: Loaded<GraphDetails>;
  /** The Explorer on this platform; null when the hub knows no application. */
  explorer: string | null;
  note?: ReactNode;
}) {
  return (
    <section aria-label="Graphes">
      <Section label={`Graphes de ${platform}`}>
        {rows.filled.length === 0 ? (
          <div style={{ padding: "8px 10px" }}>
            <Empty>Aucun graphe rempli : l'agent les crée en lisant le code.</Empty>
          </div>
        ) : (
          <>
            <div style={{ ...line, padding: "4px 10px 6px", fontSize: 12, color: SECONDARY }}>
              <span style={{ paddingLeft: 16 }}>Graphe</span>
              <span style={right}>Nœuds</span>
              <span style={right}>Liens</span>
              <span>Ce qui a été lu</span>
              <span>Source</span>
              <span>Dernière écriture</span>
            </div>
            {rows.filled.map((r) => (
              <Row key={r.id} row={r} details={details} explorer={explorer} />
            ))}
          </>
        )}
        {note}
        {rows.internal.length > 0 && (
          <Fold
            label={plural(rows.internal.length, "graphe interne", "graphes internes")}
            note={rows.internal.length > 1 ? ", utiles au fonctionnement du hub" : ", utile au fonctionnement du hub"}
          >
            {() =>
              rows.internal.map((g) => (
                <div key={g.id} style={{ fontSize: 13, lineHeight: "22px", color: BODY }}>
                  <span style={{ color: INK }}>{g.name}</span> : {g.line} ({number(g.nodes)})
                </div>
              ))
            }
          </Fold>
        )}
      </Section>
    </section>
  );
}
