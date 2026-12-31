// The forms an opened view is drawn in, besides the floors: tableau (a sortable table), chemins (chains grouped by
// their first element), carte (the elements by type), schéma (a layered drawing when it fits, else a table) and
// processus (the process viewer, loaded on demand). They take the run_view result as the hub gives it.
import type { ViewCell } from "@kanopai/server/contract";
import { useMemo, useState } from "react";
import { LazyBpmnViewer } from "../../components/bpmn/LazyBpmnViewer.tsx";
import type { ViewResult } from "../api/mcp.ts";
import { Empty } from "../ui/Await.tsx";
import { GhostButton, Tag } from "../ui/controls.tsx";
import { BODY, BORDER, Eyebrow, INK, MONO, SECONDARY, Section, TINT } from "../ui/text.tsx";
import { cellText, keyed, type SortDirection, sortRows } from "./cells.ts";
import { diagramRowsOf, edgeLabel, fitDiagram } from "./diagram.ts";
import { graphParameter, processesOf } from "./processes.ts";
import { chainsOf, mapGroups } from "./shapes.ts";
import type { Values } from "./views.ts";

const NO_ROWS = "La vue ne renvoie aucune ligne avec ces valeurs.";

export function TableForm({ columns, rows }: { columns: readonly string[]; rows: readonly ViewCell[][] }) {
  const [sort, setSort] = useState<{ column: number; direction: SortDirection } | null>(null);
  const shown = useMemo(
    () => (sort === null ? rows : sortRows(rows, (r) => r[sort.column] ?? null, sort.direction)),
    [rows, sort],
  );
  if (rows.length === 0) return <Empty>{NO_ROWS}</Empty>;
  const th = { padding: "8px 10px", textAlign: "left", borderBottom: `1px solid ${BORDER}` } as const;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, color: INK }}>
      <thead>
        <tr>
          {columns.map((c, i) => {
            const on = sort?.column === i;
            const ariaSort = on ? (sort?.direction === "asc" ? "ascending" : "descending") : undefined;
            return (
              <th key={c} scope="col" aria-sort={ariaSort} style={th}>
                <button
                  type="button"
                  onClick={() =>
                    setSort(
                      on && sort?.direction === "asc"
                        ? { column: i, direction: "desc" }
                        : { column: i, direction: "asc" },
                    )
                  }
                  style={{
                    padding: 0,
                    border: 0,
                    background: "transparent",
                    fontFamily: MONO,
                    fontSize: 11,
                    fontWeight: 400,
                    color: on ? INK : SECONDARY,
                    cursor: "pointer",
                  }}
                >
                  {c}
                  {on && (sort?.direction === "asc" ? " ↑" : " ↓")}
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {keyed(shown, (r) => r.map(cellText).join("\u0000")).map(({ key, item }) => (
          <tr key={key} className="kt-row">
            {columns.map((c, i) => (
              <td
                key={c}
                title={cellText(item[i] ?? null)}
                style={{
                  padding: "6px 10px",
                  borderBottom: `1px solid ${TINT}`,
                  verticalAlign: "top",
                  color: BODY,
                  // one line per row: a list or a long text is cut, and read whole on hover
                  maxWidth: 320,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {cellText(item[i] ?? null)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PathsForm({ columns, rows }: { columns: readonly string[]; rows: readonly ViewCell[][] }) {
  const groups = useMemo(() => chainsOf(columns, rows), [columns, rows]);
  if (groups.length === 0) return <Empty>{NO_ROWS}</Empty>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {groups.map((g) => (
        <Section key={g.head.id} label={g.head.label} count={g.chains.length === 0 ? "rien ne suit" : g.chains.length}>
          {g.chains.map((c) => (
            <div
              key={c.steps.map((s) => s.ref.id).join(">")}
              style={{ padding: "6px 10px", fontSize: 13, lineHeight: 1.5, color: INK }}
            >
              {c.steps.map((s, i) => (
                <span key={s.ref.id}>
                  {i > 0 && <span style={{ color: SECONDARY }}> → </span>}
                  {s.via !== null && <span style={{ fontFamily: MONO, fontSize: 11, color: SECONDARY }}>{s.via} </span>}
                  <span title={s.ref.natural_key}>{s.ref.label}</span>
                </span>
              ))}
            </div>
          ))}
        </Section>
      ))}
    </div>
  );
}

export function MapForm({ result }: { result: ViewResult }) {
  const groups = useMemo(() => mapGroups(result.elements ?? { nodes: [], links: [] }), [result.elements]);
  if (groups.length === 0) return <Empty>{NO_ROWS}</Empty>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 20 }}>
      {groups.map((g) => (
        <Section key={g.type} label={<span style={{ fontFamily: MONO }}>{g.type}</span>} count={g.nodes.length}>
          {g.nodes.map(({ ref, links }) => (
            <div
              key={ref.id}
              title={ref.natural_key}
              style={{ display: "flex", gap: 8, padding: "6px 10px", fontSize: 13, color: INK }}
            >
              <span
                style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              >
                {ref.label}
              </span>
              <span style={{ fontSize: 12, color: SECONDARY }}>{links}</span>
            </div>
          ))}
        </Section>
      ))}
    </div>
  );
}

/** A diagram that is not of applications: drawn in columns by rank when it fits, else the table and why. */
export function DiagramForm({ columns, rows }: { columns: readonly string[]; rows: readonly ViewCell[][] }) {
  const fit = useMemo(() => fitDiagram(diagramRowsOf(columns, rows)), [columns, rows]);
  if (rows.length === 0) return <Empty>{NO_ROWS}</Empty>;
  if (!fit.drawn) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontSize: 12, color: SECONDARY }}>{fit.reason}</div>
        <TableForm columns={columns} rows={rows} />
      </div>
    );
  }
  const { layout } = fit;
  return (
    <svg
      role="img"
      aria-label="Schéma de la vue"
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      style={{ width: "100%", maxWidth: layout.width, height: "auto", display: "block" }}
    >
      <defs>
        <marker id="kt-view-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,1 L9,5 L0,9 z" fill="#8a94ad" />
        </marker>
      </defs>
      {layout.edges.map((e) => (
        <g key={e.key}>
          <path d={e.path} fill="none" stroke="#8a94ad" strokeWidth={e.width} markerEnd="url(#kt-view-arrow)" />
          {edgeLabel(e) !== "" && (
            <text x={e.lx} y={e.ly} textAnchor="middle" fontSize={10.5} fill={SECONDARY}>
              {edgeLabel(e)}
            </text>
          )}
        </g>
      ))}
      {layout.nodes.map((n) => (
        <g key={n.name}>
          <title>{n.name}</title>
          <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={10} fill="#ffffff" stroke={BORDER} />
          <text
            x={n.x + n.w / 2}
            y={n.y + n.h / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={12.5}
            fill={INK}
          >
            {n.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** How many process diagrams are drawn without being asked. */
const BPMN_OPEN_FIRST = 3;

export function BpmnForm({ result, values }: { result: ViewResult; values: Values }) {
  const processes = useMemo(
    () =>
      processesOf(
        result.columns,
        result.rows,
        result.process_ids ?? [],
        graphParameter(result.view.parameters, values),
      ),
    [result, values],
  );
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(processes.slice(0, BPMN_OPEN_FIRST).map((p) => p.id)),
  );
  if (processes.length === 0) return <Empty>La vue ne renvoie aucun processus avec ces valeurs.</Empty>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {processes.map((p) => {
        const shown = open.has(p.id);
        return (
          <section
            key={p.id}
            aria-label={`Processus ${p.id}`}
            style={{ display: "flex", flexDirection: "column", gap: 8 }}
          >
            <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
              <span style={{ fontSize: 13.5, fontWeight: 500, color: INK }}>{p.label}</span>
              <span style={{ fontFamily: MONO, fontSize: 11, color: SECONDARY }}>
                {p.id}
                {p.graphId !== null && ` · ${p.graphId}`}
              </span>
              <span style={{ marginLeft: "auto" }}>
                <GhostButton
                  small
                  onClick={() =>
                    setOpen((s) => {
                      const next = new Set(s);
                      if (!next.delete(p.id)) next.add(p.id);
                      return next;
                    })
                  }
                >
                  {shown ? "Masquer" : "Afficher"}
                </GhostButton>
              </span>
            </div>
            {shown &&
              (p.graphId === null ? (
                <Empty>Le graphe de ce processus n'est pas connu : le schéma ne peut pas être lu.</Empty>
              ) : (
                <LazyBpmnViewer graphId={p.graphId} processId={p.id} />
              ))}
          </section>
        );
      })}
    </div>
  );
}

/** The form of a result that is not drawn as floors. */
export function ResultForm({ result, values }: { result: ViewResult; values: Values }) {
  const { columns, rows } = result;
  switch (result.view.presentation) {
    case "paths":
      return <PathsForm columns={columns} rows={rows} />;
    case "map":
      return <MapForm result={result} />;
    case "diagram":
      return <DiagramForm columns={columns} rows={rows} />;
    case "bpmn":
      return <BpmnForm result={result} values={values} />;
    default:
      return <TableForm columns={columns} rows={rows} />;
  }
}

/** « 1 000 lignes · résultat tronqué » above a result. */
export function ResultHead({ result }: { result: ViewResult }) {
  const n = result.rows.length;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <Eyebrow>{`${n.toLocaleString("fr-FR")} ${n > 1 ? "lignes" : "ligne"}`}</Eyebrow>
      {result.truncated && <Tag partial>résultat tronqué</Tag>}
    </div>
  );
}
