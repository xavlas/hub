// Schéma d'un processus (VIEWS-BRIEF 8.4): one process of the platform's process graph, its lanes, events, tasks and
// gateways, and for each task whether code realises it. A chosen task opens its sheet: the methods that realise it
// (view:task_code_paths), the screens and requests, the tables they reach.
import type { ViewCell, ViewElementRef } from "@kanopai/server/contract";
import { type ReactNode, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useRunView } from "../../api/hooks.ts";
import { rowsOf } from "../../api/mcp.ts";
import { useHubStatus, useTower } from "../../context.tsx";
import { explorerPath } from "../../paths.ts";
import { Await, Empty, ErrorNote } from "../../ui/Await.tsx";
import { BODY, BORDER, Eyebrow, HYPOTHESIS, INK, LINK_BLUE, MONO, SECONDARY } from "../../ui/text.tsx";
import { levelWord } from "../../words.ts";
import { isRef } from "../cells.ts";
import { componentOf, type DeclaredComponent, fileOfKey, methodName, usePlatformShape } from "../components.ts";
import { Breakable } from "../shell/Breakable.tsx";
import { CALLED_BY, CALLS, CHOSEN, DIMMED } from "../shell/look.ts";
import { SubjectPicker } from "../shell/SubjectPicker.tsx";
import { ViewShell } from "../shell/ViewShell.tsx";
import {
  EVENT_R,
  GATE_D,
  layoutProcess,
  type NodeBox,
  type ProcessLayout,
  type ProcessRow,
  readProcessRows,
  STRIP,
  TASK_W,
} from "./flow.ts";

const TITLE = "Schéma d'un processus";
const THIN = "Le hub ne tient que cette partie du processus ; ce qui précède et ce qui suit n'est pas lu.";
const SLATE = "#5a6b8c";
const REST_FLOW = "#8a94ad";
const HEAD = 44;

type Role = "rest" | "chosen" | "before" | "after" | "dim";

function rolesOf(layout: ProcessLayout, chosen: string | null): (key: string) => Role {
  if (chosen === null) return () => "rest";
  const before = new Set(layout.flows.filter((f) => f.target === chosen).map((f) => f.source));
  const after = new Set(layout.flows.filter((f) => f.source === chosen).map((f) => f.target));
  return (k) => (k === chosen ? "chosen" : before.has(k) ? "before" : after.has(k) ? "after" : "dim");
}

const ringOf = (r: Role): string | null =>
  r === "chosen" ? CHOSEN : r === "before" ? CALLED_BY : r === "after" ? CALLS : null;

function Diagram({
  layout,
  chosen,
  onChoose,
  scale,
}: {
  layout: ProcessLayout;
  chosen: string | null;
  onChoose: (key: string) => void;
  scale: number;
}) {
  const role = rolesOf(layout, chosen);
  const flowRole = (s: string, t: string): Role =>
    chosen === null ? "rest" : t === chosen ? "before" : s === chosen ? "after" : "dim";
  const { width, height } = layout;
  return (
    <div style={{ width: width * scale, height: height * scale, position: "relative", flex: "none" }}>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width,
          height,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
          border: `1px solid ${BORDER}`,
          borderRadius: 8,
          overflow: "hidden",
          boxSizing: "border-box",
        }}
      >
        {layout.lanes.map((l, i) => (
          <div
            key={l.key}
            style={{
              position: "absolute",
              left: 0,
              top: l.y,
              width,
              height: l.height,
              background: i % 2 === 0 ? "#fafbfd" : "#ffffff",
              borderTop: i === 0 ? 0 : `1px solid ${BORDER}`,
              boxSizing: "border-box",
            }}
          >
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: STRIP,
                height: "100%",
                borderRight: `1px solid ${BORDER}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <span
                style={{
                  writingMode: "vertical-rl",
                  transform: "rotate(180deg)",
                  fontSize: 12,
                  color: BODY,
                  whiteSpace: "nowrap",
                  maxHeight: l.height - 12,
                }}
              >
                {l.label}
              </span>
            </div>
          </div>
        ))}
        <svg
          aria-hidden="true"
          width={width}
          height={height}
          style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}
        >
          {layout.flows.map((f) => {
            const r = flowRole(f.source, f.target);
            const c = r === "before" ? CALLED_BY : r === "after" ? CALLS : REST_FLOW;
            const pts = f.points;
            const [bx, by] = pts[pts.length - 1] ?? [0, 0];
            const [ax, ay] = pts[pts.length - 2] ?? [0, 0];
            const dx = Math.sign(bx - ax);
            const dy = Math.sign(by - ay);
            const end: [number, number] = [bx - dx * 7, by - dy * 7];
            const d = `M${[...pts.slice(0, -1), end].map(([x, y]) => `${x} ${y}`).join("L")}`;
            const head =
              dx !== 0
                ? `M${bx} ${by}L${bx - dx * 7} ${by - 3.5}L${bx - dx * 7} ${by + 3.5}z`
                : `M${bx} ${by}L${bx - 3.5} ${by - dy * 7}L${bx + 3.5} ${by - dy * 7}z`;
            return (
              <g key={`${f.source}>${f.target}`} opacity={r === "dim" ? DIMMED : 1}>
                <path d={d} fill="none" stroke={c} strokeWidth={r === "rest" || r === "dim" ? 1 : 1.6} />
                <path d={head} fill={c} />
              </g>
            );
          })}
        </svg>
        {layout.flows.map((f) =>
          f.label === null ? null : (
            <div
              key={`c:${f.source}>${f.target}`}
              style={{
                position: "absolute",
                left: f.label.x,
                top: f.label.y,
                width: f.label.width,
                transform: f.label.side === "above" ? "translateY(-100%)" : undefined,
                fontSize: 11,
                lineHeight: "14px",
                fontStyle: "italic",
                textAlign: f.label.align,
                color: BODY,
                opacity: flowRole(f.source, f.target) === "dim" ? DIMMED : 1,
              }}
            >
              {f.condition}
            </div>
          ),
        )}
        {layout.nodes.map((n) => (
          <Shape key={n.key} node={n} role={role(n.key)} onChoose={onChoose} laneTop={laneTopOf(layout, n)} />
        ))}
      </div>
    </div>
  );
}

const laneTopOf = (layout: ProcessLayout, n: NodeBox): number => layout.lanes.find((l) => l.key === n.lane)?.y ?? 0;

function Shape({
  node: n,
  role,
  onChoose,
  laneTop,
}: {
  node: NodeBox;
  role: Role;
  onChoose: (key: string) => void;
  laneTop: number;
}) {
  const ring = ringOf(role);
  const opacity = role === "dim" ? DIMMED : 1;
  const pressed = role === "chosen";
  if (n.kind === "task") {
    const code = n.methods > 0;
    return (
      <button
        type="button"
        aria-pressed={pressed}
        aria-label={n.label}
        onClick={() => onChoose(n.key)}
        style={{
          position: "absolute",
          left: n.x - n.width / 2,
          top: n.y - n.height / 2,
          width: n.width,
          height: n.height,
          padding: 0,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          background: "#ffffff",
          border: `${pressed ? 2 : 1}px solid ${ring ?? "#c9d1e1"}`,
          borderRadius: 8,
          boxShadow: pressed ? "0 6px 18px rgba(233,4,30,0.12)" : "none",
          opacity,
          cursor: "pointer",
          textAlign: "left",
          transition: "opacity .2s, border-color .2s",
        }}
      >
        <span
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            padding: "6px 10px",
            fontSize: 12.5,
            lineHeight: "16px",
            color: INK,
          }}
        >
          {n.label}
        </span>
        <span
          style={{
            flex: "none",
            padding: "5px 10px 6px",
            borderTop: code ? `1px solid ${BORDER}` : "1px dashed #c9d1e1",
            fontSize: 11,
            lineHeight: "13px",
            color: code ? LINK_BLUE : SECONDARY,
          }}
        >
          {code
            ? `réalisée par ${n.methods} ${n.methods > 1 ? "éléments de code" : "élément de code"}`
            : "aucun code relié"}
        </span>
      </button>
    );
  }
  const labelStyle = (w: number, align: "center" | "left") =>
    ({
      position: "absolute",
      width: w,
      fontSize: 11.5,
      lineHeight: "15px",
      color: n.kind === "event" && n.sub === "start" ? BODY : INK,
      textAlign: align,
      opacity,
      pointerEvents: "none",
    }) as const;
  if (n.kind === "gateway") {
    const s = GATE_D / Math.SQRT2;
    return (
      <>
        <button
          type="button"
          aria-pressed={pressed}
          aria-label={n.label}
          onClick={() => onChoose(n.key)}
          style={{
            position: "absolute",
            left: n.x - s / 2,
            top: n.y - s / 2,
            width: s,
            height: s,
            padding: 0,
            transform: "rotate(45deg)",
            background: "#ffffff",
            border: `${pressed ? 2 : 1}px solid ${ring ?? SLATE}`,
            borderRadius: 3,
            opacity,
            cursor: "pointer",
          }}
        />
        <div
          style={{
            ...labelStyle(96, "center"),
            left: n.x - 48,
            top: n.labelAt === "below" ? n.y + GATE_D / 2 + 6 : undefined,
            bottom: undefined,
            ...(n.labelAt === "below" ? {} : { top: n.y - GATE_D / 2 - 6, transform: "translateY(-100%)" }),
          }}
        >
          {n.label}
        </div>
      </>
    );
  }
  const start = n.sub === "start";
  return (
    <>
      <button
        type="button"
        aria-pressed={pressed}
        aria-label={n.label}
        onClick={() => onChoose(n.key)}
        style={{
          position: "absolute",
          left: n.x - EVENT_R,
          top: n.y - EVENT_R,
          width: EVENT_R * 2,
          height: EVENT_R * 2,
          padding: 0,
          boxSizing: "border-box",
          borderRadius: "50%",
          background: "#ffffff",
          border: `${start ? 1.5 : 3}px solid ${ring ?? (start ? SLATE : INK)}`,
          opacity,
          cursor: "pointer",
        }}
      />
      {start ? (
        <div style={{ ...labelStyle(TASK_W * 4, "left"), left: n.x - EVENT_R, top: laneTop + 16 }}>{n.label}</div>
      ) : (
        <div
          style={{
            ...labelStyle(104, "center"),
            left: n.x - 52,
            ...(n.labelAt === "above"
              ? { top: n.y - EVENT_R - 6, transform: "translateY(-100%)" }
              : { top: n.y + EVENT_R + 6 }),
          }}
        >
          {n.label}
        </div>
      )}
    </>
  );
}

// ---- the sheet

interface Realiser {
  ref: ViewElementRef;
  tables: Set<string>;
}

function realisersOf(rows: Record<string, ViewCell>[]): Realiser[] {
  const by = new Map<string, Realiser>();
  for (const r of rows) {
    const who = r.realiser;
    if (who === undefined || !isRef(who)) continue;
    const entry = by.get(who.id) ?? { ref: who, tables: new Set<string>() };
    const data = r.data;
    if (data !== undefined && isRef(data)) entry.tables.add(data.natural_key);
    by.set(who.id, entry);
  }
  return [...by.values()];
}

const SCREEN_TYPES = new Set(["template", "entry_point", "screen", "form", "page"]);

function SheetSection({ label, count, children }: { label: string; count?: number; children: ReactNode }) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <Eyebrow>{label}</Eyebrow>
        {count !== undefined && <span style={{ fontSize: 12, color: SECONDARY }}>{count}</span>}
      </div>
      {children}
    </section>
  );
}

function LevelTag({ level }: { level: string }) {
  const h = level === "hypothesis";
  return (
    <span
      style={{
        alignSelf: "flex-start",
        padding: "1px 9px",
        borderRadius: 999,
        border: `1px solid ${h ? "#f0c9ad" : BORDER}`,
        background: h ? "#fff4ec" : "#ffffff",
        fontSize: 12,
        color: h ? HYPOTHESIS : BODY,
      }}
    >
      {levelWord(level)}
    </span>
  );
}

function MethodCard({ name, component }: { name: string; component: string | null }) {
  return (
    <div style={{ padding: "8px 10px", borderRadius: 8, background: "#eef3fa" }}>
      <div style={{ fontFamily: MONO, fontSize: 12.5, lineHeight: "17px", color: INK }}>
        <Breakable text={name} />
      </div>
      {component !== null && (
        <div style={{ marginTop: 3, display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: BODY }}>
          <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: LINK_BLUE }} />
          {component}
        </div>
      )}
    </div>
  );
}

function TaskSheet({
  node,
  graph,
  laneLabel,
  components,
}: {
  node: NodeBox;
  graph: string;
  laneLabel: string;
  components: readonly DeclaredComponent[];
}) {
  const paths = useRunView("task_code_paths", { graph, task: node.key }, 1000);
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingRight: 32 }}>
        <Eyebrow>Tâche{node.sub !== null ? ` · ${node.sub === "user" ? "utilisateur" : node.sub}` : ""}</Eyebrow>
        <div style={{ fontSize: 22, lineHeight: 1.2, color: INK }}>{node.label}</div>
        <LevelTag level={node.level} />
        <div style={{ fontSize: 13, color: BODY }}>{laneLabel}</div>
      </div>
      <Await state={paths}>
        {(result) => {
          const all = realisersOf(rowsOf(result));
          const methods = all.filter((r) => r.ref.type === "method");
          const screens = all.filter((r) => SCREEN_TYPES.has(r.ref.type));
          const others = all.filter((r) => r.ref.type !== "method" && !SCREEN_TYPES.has(r.ref.type));
          const tables = new Set(all.flatMap((r) => [...r.tables]));
          return (
            <>
              <SheetSection label="Réalisée par" count={methods.length}>
                {methods.length === 0 ? (
                  <Empty>Aucune méthode n'est reliée à cette tâche dans le hub.</Empty>
                ) : (
                  methods.map((m) => (
                    <MethodCard
                      key={m.ref.id}
                      name={methodName(m.ref.natural_key)}
                      component={componentOf(fileOfKey(m.ref.natural_key), components)}
                    />
                  ))
                )}
              </SheetSection>
              {screens.length + others.length > 0 && (
                <SheetSection label="Écrans et requêtes" count={screens.length + others.length}>
                  {[...screens, ...others].map((s) => (
                    <div key={s.ref.id} style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                      <span style={{ fontFamily: MONO, fontSize: 12.5, lineHeight: "17px", color: INK }}>
                        <Breakable text={s.ref.label || s.ref.natural_key} />
                      </span>
                      <span style={{ fontSize: 11.5, color: SECONDARY }}>
                        {s.ref.type === "template" ? "écran" : s.ref.type === "entry_point" ? "requête" : s.ref.type}
                      </span>
                    </div>
                  ))}
                </SheetSection>
              )}
              <SheetSection label="Données">
                <div style={{ fontSize: 13, color: INK }}>
                  {tables.size === 0
                    ? "aucune table vue"
                    : `${tables.size} ${tables.size > 1 ? "tables atteintes" : "table atteinte"}`}
                </div>
                {tables.size > 0 && (
                  <div style={{ fontSize: 12, lineHeight: 1.5, color: SECONDARY }}>
                    Les accès par le moteur d'entités ne sont pas lus : ce nombre est un minimum.
                  </div>
                )}
              </SheetSection>
              <Link
                to={taskExplorerPath(
                  methods.map((m) => m.ref),
                  components,
                )}
                style={{ marginTop: "auto", fontSize: 13, color: LINK_BLUE, textDecoration: "none" }}
              >
                Voir dans l'Explorateur →
              </Link>
            </>
          );
        }}
      </Await>
    </>
  );
}

/**
 * Where the Explorer shows a task's code: on a monolith, the component holding most of its methods; otherwise the
 * application whose graph holds most of them. Unfolded one level, so that the classes are on screen.
 */
export function taskExplorerPath(methods: readonly ViewElementRef[], components: readonly DeclaredComponent[]): string {
  const count = new Map<string, number>();
  for (const m of methods) {
    const where =
      components.length > 0
        ? componentOf(fileOfKey(m.natural_key), components)
        : m.graph_id.includes("/") && !m.graph_id.startsWith("process/")
          ? m.graph_id.slice(m.graph_id.indexOf("/") + 1)
          : null;
    if (where !== null) count.set(where, (count.get(where) ?? 0) + 1);
  }
  const best = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (best === undefined) return explorerPath();
  return explorerPath(best, 2, components.length > 0 ? "component" : "application");
}

function GatewaySheet({
  node,
  laneLabel,
  components,
}: {
  node: NodeBox;
  laneLabel: string;
  components: readonly DeclaredComponent[];
}) {
  const key = node.realized_by === null ? null : node.realized_by.slice(node.realized_by.indexOf("::") + 2);
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingRight: 32 }}>
        <Eyebrow>
          Branchement{node.sub === "exclusive" ? " exclusif" : node.sub === "parallel" ? " parallèle" : ""}
        </Eyebrow>
        <div style={{ fontSize: 22, lineHeight: 1.2, color: INK }}>{node.label}</div>
        <LevelTag level={node.level} />
        <div style={{ fontSize: 13, color: BODY }}>{laneLabel}</div>
      </div>
      <SheetSection label="Décidé par" count={key === null ? 0 : 1}>
        {key === null ? (
          <Empty>Le hub ne dit pas quelle méthode décide de ce branchement.</Empty>
        ) : (
          <MethodCard name={methodName(key)} component={componentOf(fileOfKey(key), components)} />
        )}
      </SheetSection>
    </>
  );
}

function EventSheet({ node, laneLabel }: { node: NodeBox; laneLabel: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingRight: 32 }}>
      <Eyebrow>{node.sub === "start" ? "Début" : node.sub === "end" ? "Fin" : "Événement"}</Eyebrow>
      <div style={{ fontSize: 22, lineHeight: 1.2, color: INK }}>{node.label}</div>
      <LevelTag level={node.level} />
      <div style={{ fontSize: 13, color: BODY }}>{laneLabel}</div>
    </div>
  );
}

// ---- the page

/** The process graph of the current platform: process/<slug>, else the first process graph of the hub. */
export function processGraphOf(
  graphs: readonly { id: string; ontology: string }[],
  slug: string | null,
): string | null {
  const all = graphs.filter((g) => g.ontology === "process");
  return (all.find((g) => g.id === `process/${slug}`) ?? all[0])?.id ?? null;
}

function processOptions(rows: Record<string, ViewCell>[]): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (const r of rows)
    for (const c of Object.values(r))
      if (isRef(c) && c.type === "process" && !out.some((o) => o.value === c.natural_key))
        out.push({ value: c.natural_key, label: c.label || c.natural_key });
  return out;
}

function LegendShape({ children, mark }: { children: ReactNode; mark: ReactNode }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span aria-hidden="true" style={{ width: 22, display: "flex", justifyContent: "center", flex: "none" }}>
        {mark}
      </span>
      {children}
    </span>
  );
}

export function ProcessPage() {
  const [params, setParams] = useSearchParams();
  const status = useHubStatus();
  const { platform } = useTower();
  const shape = usePlatformShape();
  const graph = status.data === undefined ? null : processGraphOf(status.data.graphs, platform?.slug ?? null);
  const asked = params.get("processus");
  const list = useRunView(graph === null ? null : "process_bpmn", graph === null ? {} : { graph }, 100);
  const flow = useRunView(
    graph === null ? null : "process_flow",
    graph === null ? {} : { graph, ...(asked === null ? {} : { process: asked }) },
    1000,
  );
  const rows = useMemo<ProcessRow[] | null>(
    () => (flow.data === undefined ? null : readProcessRows(flow.data)),
    [flow.data],
  );
  const layout = useMemo(() => (rows === null || rows.length === 0 ? null : layoutProcess(rows)), [rows]);
  const options = useMemo(() => (list.data === undefined ? [] : processOptions(rowsOf(list.data))), [list.data]);
  const [chosen, setChosen] = useState<string | null>(null);
  const node = layout?.nodes.find((n) => n.key === chosen) ?? null;
  const components = shape.data?.kind === "monolith" ? shape.data.components.components : [];
  const processLabel = rows?.[0]?.process ?? "";
  const elements = rows?.filter((r) => r.kind !== "lane").length ?? 0;
  const allHypotheses =
    rows !== null &&
    rows.length > 0 &&
    rows.every((r) => r.kind === "task" || r.kind === "gateway" || r.level === "hypothesis") &&
    rows.every((r) => r.flows.every((f) => f.level === "hypothesis"));
  const laneLabel = (n: NodeBox) => layout?.lanes.find((l) => l.key === n.lane)?.label ?? "";
  const choose = (k: string) => setChosen((c) => (c === k ? null : k));
  const noGraph = status.data !== undefined && graph === null;

  const sheet =
    node === null || graph === null ? null : node.kind === "task" ? (
      <TaskSheet key={node.key} node={node} graph={graph} laneLabel={laneLabel(node)} components={components} />
    ) : node.kind === "gateway" ? (
      <GatewaySheet node={node} laneLabel={laneLabel(node)} components={components} />
    ) : (
      <EventSheet node={node} laneLabel={laneLabel(node)} />
    );

  const sentence = (
    <>
      Les tâches d'un processus, dans quel ordre elles s'enchaînent, et le code qui réalise chacune.
      {options.length <= 1 && elements > 0 && elements < 20 && (
        <span style={{ display: "block", marginTop: 8 }}>{THIN}</span>
      )}
    </>
  );

  return (
    <ViewShell
      title={TITLE}
      subject={processLabel === "" ? (noGraph ? "aucun processus" : "…") : processLabel}
      sentence={sentence}
      choices={
        options.length > 1 ? (
          <SubjectPicker
            label="Processus"
            options={options}
            value={asked ?? options[0]?.value ?? null}
            onChange={(v) => {
              setChosen(null);
              setParams({ processus: v });
            }}
          />
        ) : undefined
      }
      legend={
        layout === null ? undefined : (
          <>
            <LegendShape
              mark={<span style={{ width: 14, height: 14, borderRadius: "50%", border: `1.5px solid ${SLATE}` }} />}
            >
              début, fin
            </LegendShape>
            <LegendShape
              mark={
                <span
                  style={{
                    width: 11,
                    height: 11,
                    transform: "rotate(45deg)",
                    border: `1px solid ${SLATE}`,
                    borderRadius: 2,
                  }}
                />
              }
            >
              branchement
            </LegendShape>
            <LegendShape mark={<span style={{ width: 20, height: 2, background: LINK_BLUE }} />}>
              tâche réalisée par du code
            </LegendShape>
            <LegendShape mark={<span style={{ width: 20, borderTop: "1px dashed #9aa5bd" }} />}>
              tâche sans code relié
            </LegendShape>
            <LegendShape mark={<span style={{ width: 20, height: 2, background: CALLED_BY }} />}>
              ce qui mène au choix
            </LegendShape>
            <LegendShape mark={<span style={{ width: 20, height: 2, background: CALLS }} />}>
              ce qui suit le choix
            </LegendShape>
            {allHypotheses && (
              <span style={{ marginTop: 4, fontSize: 12, lineHeight: 1.5, color: SECONDARY }}>
                Couloirs, événements et enchaînements sont tous tenus pour hypothèse : ils ne sont pas tracés en tirets.
              </span>
            )}
          </>
        )
      }
      sheet={sheet}
      onCloseSheet={() => setChosen(null)}
      provenance={
        graph === null
          ? "Lu dans le hub : état du hub (aucun graphe process)."
          : `Lu dans le hub : view:process_flow (graph=${graph})${node?.kind === "task" ? " et view:task_code_paths pour la tâche choisie" : ""}. Disposition calculée à l'écran${components.length > 0 ? " ; composant des méthodes par les chemins déclarés de l'application" : ""}.`
      }
      footer={
        <>
          Ordre des tâches lu dans les enchaînements du hub ; ni durées, ni volumes, ni échanges avec d'autres
          processus.
          {shape.error !== undefined && (
            <span style={{ display: "block", marginTop: 6 }}>
              Les composants de l'application n'ont pas été lus : les fiches ne les nomment pas.
              <ErrorNote error={shape.error} onRetry={shape.reload} />
            </span>
          )}
        </>
      }
    >
      {(box) => {
        if (noGraph) return <Empty>Aucun processus n'est lu dans ce hub.</Empty>;
        return (
          <Await state={flow}>
            {() => {
              if (rows === null) return <Empty>Cette vue ne rend pas les colonnes d'un processus.</Empty>;
              if (layout === null) return <Empty>Ce graphe ne tient aucun processus.</Empty>;
              const room = box.height - HEAD;
              const scale = Math.min(1, box.width / layout.width, room / layout.height);
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
                  <div
                    style={{
                      alignSelf: "stretch",
                      height: HEAD - 12,
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      paddingRight: 52,
                    }}
                  >
                    <span style={{ fontSize: 17, color: INK }}>{processLabel}</span>
                    {allHypotheses && (
                      <span
                        style={{
                          padding: "1px 9px",
                          borderRadius: 999,
                          background: "#fff4ec",
                          fontSize: 12,
                          color: HYPOTHESIS,
                        }}
                      >
                        hypothèse
                      </span>
                    )}
                    <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 12, color: SECONDARY }}>
                      {graph}
                    </span>
                  </div>
                  <Diagram layout={layout} chosen={chosen} onChoose={choose} scale={scale} />
                </div>
              );
            }}
          </Await>
        );
      }}
    </ViewShell>
  );
}
