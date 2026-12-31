// The Vues screen (VIEWS-BRIEF 8.4, decision 11): the showcase views as large cards, those the hub cannot fill
// greyed with their reason; under them the views written for this mission, and one line about the views that serve
// the agent only. The miniatures are schematics of each form, the same on every hub: drawing them from the data would
// run them all at each visit.
import { type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router";
import { useViews } from "../api/hooks.ts";
import type { TowerView } from "../api/types.ts";
import { useHubStatus, useTower } from "../context.tsx";
import { TowerPage } from "../Frame.tsx";
import { explorerPath, towerViewPath } from "../paths.ts";
import { Await, Empty } from "../ui/Await.tsx";
import { COLUMNS, Column, Columns } from "../ui/panels.tsx";
import {
  BODY,
  BORDER,
  Eyebrow,
  INK,
  LINK_BLUE,
  MONO,
  PageTitle,
  Quiet,
  SECONDARY,
  SectionHeader,
  TINT,
} from "../ui/text.tsx";
import { presentationWord } from "../words.ts";
import { othersLine, SHOWCASES, type Showcase, type ShowcaseId, showcaseReason } from "./showcase.ts";
import { authorLine, viewTitle } from "./views.ts";

/** Where a view of the gallery opens. */
export function openPath(v: Pick<TowerView, "key">): string {
  return v.key === "view:parts_map" ? explorerPath() : towerViewPath(v.key);
}

export function missionLine(n: number): string {
  return n === 0 ? "aucune écrite ici" : `${n} pour cette mission`;
}

const INKY = "#8a94ad";
const PALE = "#c6cee0";
const W = 466;
const H = 150;

/** Lifelines and arrows stepping down, one dashed. */
function SequenceMini() {
  const xs = [34, 92, 150, 208, 266, 324, 382, 432];
  const steps: [number, number, number, boolean][] = [
    [0, 1, 46, false],
    [1, 2, 60, false],
    [2, 3, 74, false],
    [1, 4, 92, true],
    [1, 5, 108, false],
    [5, 6, 122, false],
    [6, 7, 134, false],
  ];
  return (
    <>
      {xs.map((x) => (
        <g key={x}>
          <rect x={x - 19} y={14} width={38} height={9} rx={4.5} fill="#ffffff" stroke={PALE} />
          <line x1={x} y1={23} x2={x} y2={H - 8} stroke={PALE} strokeWidth={0.8} />
        </g>
      ))}
      <rect x={(xs[1] ?? 0) - 3} y={42} width={6} height={74} fill="#ffffff" stroke={INKY} strokeWidth={0.8} />
      <rect x={(xs[5] ?? 0) - 3} y={104} width={6} height={22} fill="#ffffff" stroke={INKY} strokeWidth={0.8} />
      {steps.map(([a, b, y, dashed]) => {
        const x1 = (xs[a] ?? 0) + 3;
        const x2 = (xs[b] ?? 0) - 4;
        const c = dashed ? "#be4d00" : "#5a6b8c";
        return (
          <g key={`${a}-${b}-${y}`}>
            <line
              x1={x1}
              y1={y}
              x2={x2}
              y2={y}
              stroke={c}
              strokeWidth={1}
              strokeDasharray={dashed ? "3 2" : undefined}
            />
            <path d={`M${x2} ${y - 2.4}L${x2 + 4} ${y}L${x2} ${y + 2.4}z`} fill={c} />
          </g>
        );
      })}
    </>
  );
}

/** Columns of boxes, one link each to the next column, a dashed band at the bottom. */
function MapMini() {
  const columns = [1, 3, 3, 5, 6, 8];
  const boxes: { id: string; x: number; y: number }[] = [];
  let d = "";
  columns.forEach((n, c) => {
    for (let r = 0; r < n; r++) boxes.push({ id: `${c}.${r}`, x: 24 + c * 72, y: 60 - ((n - 1) * 11) / 2 + r * 11 });
  });
  for (const a of boxes) {
    const [c = 0, r = 0] = a.id.split(".").map(Number);
    const next = columns[c + 1];
    if (next === undefined) continue;
    const b = boxes.find((x) => x.id === `${c + 1}.${(r * 2) % next}`);
    if (b !== undefined) d += `M${a.x + 40} ${a.y + 3}H${a.x + 50}V${b.y + 3}H${b.x}`;
  }
  return (
    <>
      <path d={d} fill="none" stroke={PALE} strokeWidth={0.8} />
      {boxes.map((p) => (
        <rect key={p.id} x={p.x} y={p.y} width={40} height={6} rx={2} fill="#ffffff" stroke={INKY} strokeWidth={0.8} />
      ))}
      <line x1={20} y1={118} x2={W - 20} y2={118} stroke={PALE} strokeWidth={0.8} />
      {[24, 74, 124, 174].map((x) => (
        <rect
          key={x}
          x={x}
          y={128}
          width={40}
          height={6}
          rx={2}
          fill="none"
          stroke={INKY}
          strokeWidth={0.8}
          strokeDasharray="2 2"
        />
      ))}
    </>
  );
}

/** Two lanes, an event, tasks, gateways and right-angled flows. */
function ProcessMini() {
  const y = 98;
  const task = (x: number, yy: number, code = true) => (
    <g key={`${x}-${yy}`}>
      <rect
        x={x}
        y={yy - 8}
        width={30}
        height={16}
        rx={3}
        fill="#ffffff"
        stroke={code ? INKY : PALE}
        strokeDasharray={code ? undefined : "2 2"}
      />
      {code && <line x1={x + 4} y1={yy + 5} x2={x + 22} y2={yy + 5} stroke={LINK_BLUE} strokeWidth={1.4} />}
    </g>
  );
  const diamond = (x: number, yy: number) => (
    <path key={`d${x}`} d={`M${x} ${yy}l8 -8l8 8l-8 8z`} fill="#ffffff" stroke={INKY} strokeWidth={0.8} />
  );
  return (
    <>
      <rect x={10} y={10} width={W - 20} height={44} rx={4} fill="#eef1f6" />
      <rect x={10} y={58} width={W - 20} height={84} rx={4} fill="#eef1f6" />
      <path
        d={`M48 32H70M100 32H120V${y - 8}M150 ${y}H170M186 ${y}H206M236 ${y}H256M272 ${y}H292M322 ${y}H342M358 ${y}H378M408 ${y}H424M264 ${y + 8}V124H292M322 124H346M178 ${y + 8}V134H430V${y + 7}`}
        fill="none"
        stroke={PALE}
        strokeWidth={0.8}
      />
      <circle cx={42} cy={32} r={6} fill="#ffffff" stroke={INKY} strokeWidth={0.8} />
      {task(70, 32, false)}
      {task(120, y)}
      {diamond(170, y)}
      {task(206, y)}
      {diamond(256, y)}
      {task(292, y)}
      {task(292, 124)}
      {diamond(342, y)}
      {task(378, y, false)}
      <circle cx={430} cy={y} r={6} fill="#ffffff" stroke={INKY} strokeWidth={1.4} />
      <circle cx={352} cy={124} r={5} fill="#ffffff" stroke={INKY} strokeWidth={1.2} />
    </>
  );
}

/** Four layers: requests, code groups, batch jobs, the table in red and the tables linked to it. */
function ChangeMini() {
  const rows = (x: number, n: number, w: number, c: string, top = 16, pitch = 7.5) =>
    Array.from({ length: n }, (_, i) => top + i * pitch).map((y) => (
      <rect key={`${x}-${y}`} x={x} y={y} width={w} height={3} rx={1.5} fill={c} />
    ));
  return (
    <>
      <path
        d="M90 40L150 40M90 70L150 100M90 110L150 124M296 34L378 74M296 104L378 76M330 50L378 76M330 66L378 76M330 82L378 76M330 98L378 76M424 74L446 22M424 74L446 128"
        fill="none"
        stroke={PALE}
        strokeWidth={0.8}
      />
      {rows(24, 16, 30, INKY)}
      {rows(60, 16, 28, PALE)}
      <rect x={150} y={16} width={146} height={78} rx={4} fill="#ffffff" stroke={PALE} />
      {rows(162, 6, 60, PALE, 30, 9)}
      <rect x={150} y={100} width={146} height={10} rx={5} fill="#ffffff" stroke={PALE} />
      <rect x={150} y={118} width={146} height={10} rx={5} fill="#ffffff" stroke={PALE} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect
          key={i}
          x={306}
          y={44 + i * 12}
          width={24}
          height={8}
          rx={2}
          fill="none"
          stroke="#e0a77f"
          strokeWidth={0.8}
          strokeDasharray="2 2"
        />
      ))}
      <rect x={378} y={66} width={46} height={18} rx={4} fill="#ffffff" stroke="#e9041e" strokeWidth={1.2} />
      <line x1={386} y1={75} x2={414} y2={75} stroke="#e9041e" strokeWidth={2} />
      {rows(446, 15, 18, PALE, 18, 7.5)}
    </>
  );
}

/** One screen, its code in the middle, the tables it can write dark and those it can read pale. */
function ReachMini() {
  const tables = Array.from({ length: 13 }, (_, i) => 16 + i * 9.5);
  return (
    <>
      <path
        d={`M74 75H150M250 48H300M250 102H300${tables.map((y) => `M300 ${y < 72 ? 48 : 102}V${y + 2}H330`).join("")}`}
        fill="none"
        stroke={PALE}
        strokeWidth={0.8}
      />
      <rect x={24} y={58} width={50} height={34} rx={4} fill="#ffffff" stroke="#e9041e" strokeWidth={1.2} />
      <line x1={32} y1={68} x2={58} y2={68} stroke="#e9041e" strokeWidth={2} />
      <rect x={150} y={24} width={100} height={48} rx={4} fill="#ffffff" stroke={PALE} />
      <rect x={150} y={82} width={100} height={40} rx={4} fill="#ffffff" stroke={PALE} />
      {tables.map((y, i) => (
        <rect key={y} x={330} y={y} width={i % 3 === 1 ? 88 : 66} height={4} rx={2} fill={i < 5 ? INKY : PALE} />
      ))}
    </>
  );
}

const MINIATURES: Record<ShowcaseId, () => ReactNode> = {
  sequence: SequenceMini,
  map: MapMini,
  process: ProcessMini,
  change: ChangeMini,
  reach: ReachMini,
};

function ShowcaseCard({
  showcase,
  reason,
  platform,
}: {
  showcase: Showcase;
  reason: string | null;
  platform: string | null;
}) {
  const [hover, setHover] = useState(false);
  // the ring only for a keyboard focus (:focus-visible), not after a click
  const [ring, setRing] = useState(false);
  const greyed = reason !== null;
  const lit = (hover || ring) && !greyed;
  const Mini = MINIATURES[showcase.id];
  const body = (
    <>
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${W} ${H}`}
        style={{
          width: "100%",
          height: 150,
          flex: "none",
          borderRadius: 10,
          background: "#f6f8fb",
          opacity: greyed ? 0.45 : 1,
          filter: greyed ? "grayscale(1)" : undefined,
        }}
      >
        <Mini />
      </svg>
      <div style={{ marginTop: 14, display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <span style={{ fontSize: 17, fontWeight: 400, lineHeight: "22px", color: greyed ? SECONDARY : INK }}>
          {showcase.name}
        </span>
        {lit && <span style={{ fontSize: 13, color: LINK_BLUE }}>Ouvrir →</span>}
      </div>
      <div style={{ marginTop: 2, fontSize: 13, lineHeight: "18px", color: greyed ? SECONDARY : BODY }}>
        {showcase.question}
      </div>
      <div style={{ marginTop: "auto", display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        {greyed ? (
          <span style={{ fontSize: 12.5, color: SECONDARY }}>{reason}</span>
        ) : (
          <>
            <span style={{ fontSize: 12, color: SECONDARY, whiteSpace: "nowrap" }}>s'ouvre sur</span>
            <span
              style={{
                padding: "2px 10px",
                borderRadius: 999,
                background: TINT,
                fontSize: 12,
                lineHeight: "16px",
                color: BODY,
                whiteSpace: "nowrap",
              }}
            >
              {showcase.opensOn}
            </span>
          </>
        )}
        {platform !== null && (
          <span
            style={{
              marginLeft: "auto",
              padding: "2px 10px",
              borderRadius: 999,
              border: `1px solid ${BORDER}`,
              fontFamily: MONO,
              fontSize: 11.5,
              lineHeight: "16px",
              color: greyed ? SECONDARY : BODY,
              whiteSpace: "nowrap",
            }}
          >
            {platform}
          </span>
        )}
      </div>
    </>
  );
  const style = {
    display: "flex",
    flexDirection: "column",
    boxSizing: "border-box",
    height: 264,
    padding: 12,
    border: `1px solid ${lit ? LINK_BLUE : BORDER}`,
    borderRadius: 14,
    background: "#ffffff",
    color: INK,
    textDecoration: "none",
    cursor: greyed ? "default" : "pointer",
    outline: ring && !greyed ? `2px solid ${LINK_BLUE}` : "none",
    outlineOffset: 3,
    transform: lit ? "translateY(-2px)" : "none",
    boxShadow: lit ? "0 8px 22px rgba(0,88,171,0.10)" : "none",
    transition: "border-color .15s, transform .15s, box-shadow .15s",
  } as const;
  if (greyed)
    return (
      <article aria-label={showcase.name} aria-disabled="true" style={style}>
        {body}
      </article>
    );
  return (
    <Link
      to={showcase.path}
      aria-label={showcase.name}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={(e) => setRing(e.currentTarget.matches(":focus-visible"))}
      onBlur={() => setRing(false)}
      style={style}
    >
      {body}
    </Link>
  );
}

function MissionRow({ view }: { view: TowerView }) {
  return (
    <Link
      to={towerViewPath(view.key)}
      className="kt-row"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        boxSizing: "border-box",
        padding: "8px 10px",
        margin: "0 -10px",
        borderRadius: 8,
        color: INK,
        textDecoration: "none",
      }}
    >
      <span style={{ flex: 1, minWidth: 0, fontSize: 13 }}>{viewTitle(view)}</span>
      <span
        style={{
          padding: "2px 10px",
          borderRadius: 999,
          border: `1px solid ${BORDER}`,
          fontSize: 12,
          lineHeight: "16px",
          color: BODY,
        }}
      >
        {presentationWord(view.presentation)}
      </span>
      <span style={{ fontSize: 12, color: SECONDARY, whiteSpace: "nowrap" }}>{authorLine(view)}</span>
    </Link>
  );
}

export function ViewsPage() {
  const views = useViews();
  const status = useHubStatus();
  const { platform } = useTower();
  const { widths, gaps } = COLUMNS.gallery;
  const held = useMemo(
    () => (views.data === undefined ? null : new Set([...views.data.shipped, ...views.data.mission].map((v) => v.key))),
    [views.data],
  );
  const reasons = SHOWCASES.map((s) => showcaseReason(s.id, status.data, held));
  const fillable = reasons.filter((r) => r === null).length;
  const mission = views.data?.mission.length;
  const others = views.data === undefined ? null : othersLine(views.data.shipped);
  return (
    <TowerPage
      crumbs={[{ label: "Vues" }]}
      provenance={
        mission === undefined
          ? "Lu dans le hub : graphe views et état du hub."
          : `Lu dans le hub : graphe views et état du hub (ses graphes disent quelles vues il peut remplir). ${fillable} ${fillable > 1 ? "vues à montrer" : "vue à montrer"} sur ${SHOWCASES.length}, ${mission} ${mission > 1 ? "écrites" : "écrite"} pour cette mission.`
      }
    >
      <Columns>
        <Column width={widths[0]}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Eyebrow>Tour de contrôle · Vues</Eyebrow>
            <PageTitle
              em={
                status.data === undefined || views.data === undefined
                  ? undefined
                  : `${fillable} sur ${SHOWCASES.length} à montrer`
              }
            >
              Les vues
            </PageTitle>
            <Quiet>Une vue se demande à l'agent.</Quiet>
          </div>
        </Column>
        <Column width={widths[1]} gap={gaps[0]} scroll>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 1004 }}>
            <SectionHeader
              label="À montrer"
              count={
                status.data === undefined || views.data === undefined
                  ? undefined
                  : `${fillable} sur ${SHOWCASES.length}`
              }
            />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "16px 24px" }}>
              {SHOWCASES.map((s, i) => (
                <ShowcaseCard key={s.id} showcase={s} reason={reasons[i] ?? null} platform={platform?.slug ?? null} />
              ))}
            </div>
            <div
              style={{
                marginTop: 24,
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: "0 24px",
              }}
            >
              <section
                aria-label="Écrites pour cette mission"
                style={{ display: "flex", flexDirection: "column", gap: 8 }}
              >
                <SectionHeader label="Écrites pour cette mission" count={mission} />
                <Await state={views}>
                  {(data) =>
                    data.mission.length === 0 ? (
                      <Empty>Aucune vue n'a encore été écrite pour cette mission.</Empty>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column" }}>
                        {data.mission.map((v) => (
                          <MissionRow key={v.key} view={v} />
                        ))}
                      </div>
                    )
                  }
                </Await>
              </section>
              {others !== null && (
                <div style={{ paddingTop: 26, fontSize: 12, lineHeight: 1.5, color: SECONDARY }}>{others}</div>
              )}
            </div>
          </div>
        </Column>
      </Columns>
    </TowerPage>
  );
}
