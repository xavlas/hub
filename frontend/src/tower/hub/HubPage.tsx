// Hub: « mon graphe est-il bien rempli, et qu'attend-on de moi ? » (docs/HUB-TAB-BRIEF.md). Left, the filled graphs, the
// writes of the day, and folded the keys and the state of the server; right, what waits. Read from GET /app/api/hub
// (shared with the status line), then list_graphs, the submission of each reading and the writes of the day.
import { type GraphView, LIMITS } from "@kanopai/server/contract";
import { call } from "../../mcp/client.ts";
import { type Loaded, useLoad } from "../api/hooks.ts";
import type { HubStatus } from "../api/types.ts";
import { codeReadAt, type Platform, partsReadInPart, useTower } from "../context.tsx";
import { TowerPage } from "../Frame.tsx";
import { explorerPath } from "../paths.ts";
import { Await, Empty } from "../ui/Await.tsx";
import { COLUMNS, Column, Columns } from "../ui/panels.tsx";
import { BODY, INK, LINK_BLUE, SECONDARY, Section } from "../ui/text.tsx";
import { count, plural, since } from "../words.ts";
import { type GraphDetails, GraphsTable } from "./GraphsTable.tsx";
import { KeysPanel } from "./KeysPanel.tsx";
import { type ActivityRow, activityRows, healthLine, isToday, leftOut, waiting, waitLine } from "./model.ts";
import { Fold } from "./parts.tsx";
import { graphRows, type Tool } from "./readings.ts";
import { WaitingPanel } from "./WaitingPanel.tsx";

const [, RIGHT] = COLUMNS.hub.widths;
const [GAP] = COLUMNS.hub.gaps;

/** The counts by kind and the reader of each graph, read again when a graph was written. */
function useDetails(status: HubStatus | undefined): Loaded<GraphDetails> {
  return useLoad(
    async (signal) => {
      const views: GraphView[] = [];
      let cursor: string | null = null;
      do {
        const page: { items: GraphView[]; next_cursor: string | null } = await call(
          "list_graphs",
          { limit: LIMITS.graphsPageMax, ...(cursor === null ? {} : { cursor }) },
          { signal },
        );
        views.push(...page.items);
        cursor = page.next_cursor;
      } while (cursor !== null);
      const tools = await Promise.all(
        views.map(async (g): Promise<[string, Tool]> => {
          if (g.last_replace === null) return [g.id, null];
          // a reading whose submission is no longer kept leaves its source unsaid
          const s = await call("get_submission", { submission_id: g.last_replace.submission_id }, { signal }).catch(
            () => null,
          );
          return [g.id, s?.tool ?? null];
        }),
      );
      return { views: new Map(views.map((g) => [g.id, g])), tools: new Map(tools) };
    },
    status === undefined ? null : JSON.stringify(status.graphs.map((g) => [g.id, g.last_write_at])),
  );
}

function Writes({ rows }: { rows: ActivityRow[] }) {
  return (
    <>
      {rows.map((a) => (
        <div
          key={a.id}
          style={{ display: "flex", gap: 14, padding: "5px 10px", fontSize: 13, lineHeight: "18px", color: INK }}
        >
          <span style={{ flex: "none", width: 62, color: SECONDARY }}>{a.at}</span>
          <span style={{ flex: 1, minWidth: 0 }}>{a.what}</span>
          <span style={{ flex: "none", color: BODY }}>{a.by}</span>
        </div>
      ))}
    </>
  );
}

function Activity({ status }: { status: HubStatus }) {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const today = useLoad(
    (signal) =>
      call("list_submissions", { since: midnight.toISOString(), limit: LIMITS.submissionsPageMax }, { signal }),
    JSON.stringify([midnight.toISOString(), status.recent_submissions[0]?.id ?? null]),
  );
  const earlier = activityRows(
    status.recent_submissions.filter((s) => !isToday(s.created_at)),
    status,
  );
  return (
    <section aria-label="Activité du jour">
      <Section label="Activité du jour">
        <Await
          state={today}
          isEmpty={(d) => d.items.length === 0}
          empty={<span style={{ paddingLeft: 10 }}>Aucune écriture aujourd'hui.</span>}
        >
          {(d) => <Writes rows={activityRows(d.items, status)} />}
        </Await>
        {earlier.length > 0 && (
          <Fold label="Avant aujourd'hui, dans les 10 dernières écritures">{() => <Writes rows={earlier} />}</Fold>
        )}
      </Section>
    </section>
  );
}

function Server({ status }: { status: HubStatus }) {
  const read = codeReadAt(status);
  return (
    <div style={{ fontSize: 13, lineHeight: "20px", color: BODY }}>
      <div>{healthLine(status)}</div>
      <div>
        {status.queue_length === 0
          ? "Aucune écriture en attente de traitement."
          : `${plural(status.queue_length, "écriture")} en attente de traitement.`}
      </div>
      {read !== null && <div>Dernière lecture du code : {since(read)}.</div>}
    </div>
  );
}

function Content({ status, platform, reload }: { status: HubStatus; platform: Platform | null; reload: () => void }) {
  const { platforms } = useTower();
  const details = useDetails(status);
  const here = new Set(platform?.applications ?? []);
  const others = platforms.flatMap((p) => p.applications).filter((slug) => !here.has(slug));
  const rows = graphRows(status.graphs, others);
  const w = waiting(status);
  const name = platform?.name ?? "ce hub";
  const left = details.data === undefined ? [] : leftOut(status, rows.filled, details.data.views);
  const inPart = partsReadInPart(status, platform);
  return (
    <Columns>
      <Column width="fill" scroll>
        <div style={{ display: "flex", flexDirection: "column", gap: 24, paddingBottom: 24 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h1
              style={{
                margin: 0,
                fontSize: 30,
                fontWeight: 300,
                letterSpacing: "-0.025em",
                lineHeight: 1.15,
                color: INK,
              }}
            >
              {platform?.name ?? "Le hub"} : {plural(rows.filled.length, "graphe rempli", "graphes remplis")},{" "}
              <em style={{ fontWeight: 300, color: LINK_BLUE }}>{waitLine(w)}</em>
            </h1>
            <div style={{ fontSize: 13.5, lineHeight: "20px", color: BODY }}>
              Le Catalogue montre les modèles disponibles. Ici, vous voyez ce qui a réellement été rempli pour vos
              applications.
            </div>
          </div>
          <GraphsTable
            platform={name}
            rows={rows}
            details={details}
            explorer={platform === null ? null : explorerPath(platform.slug)}
            note={
              inPart !== null &&
              inPart.length > 0 && (
                <div style={{ padding: "8px 10px", fontSize: 13, color: BODY }}>
                  {plural(inPart.length, "application lue en partie", "applications lues en partie")} :{" "}
                  {inPart.map((p) => p.part).join(", ")}.
                </div>
              )
            }
          />
          <Activity status={status} />
          <Fold label="Accès et technique">
            {() => (
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                <KeysPanel />
                <Server status={status} />
              </div>
            )}
          </Fold>
        </div>
      </Column>
      <Column width={RIGHT as number} gap={GAP as number}>
        <WaitingPanel platform={name} waiting={w} details={details} left={left} onDecided={reload} />
      </Column>
    </Columns>
  );
}

export function HubPage() {
  const { status, platform, platformsLoading } = useTower();
  const provenance = status.data
    ? `Lu dans le hub : ${count(status.data.graphs.length, "graphe")}, ce qui est en attente et les dernières écritures.`
    : "Lu dans le hub : état du serveur.";
  return (
    <TowerPage crumbs={[{ label: "Hub" }]} provenance={provenance}>
      <Await state={status}>
        {(s) =>
          platformsLoading && platform === null ? (
            <Empty>Lecture du hub…</Empty>
          ) : (
            <Content status={s} platform={platform} reload={status.reload} />
          )
        }
      </Await>
    </TowerPage>
  );
}
