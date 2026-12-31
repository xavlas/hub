// One view opened, at /vues/<slug>?<parameter>=<value> (SPEC 2.4, 2.5 and addendum B, F of the tower mockups). The
// view is found in the list the hub gives (its name, author, form, parameters), run with the values of the address
// (an application parameter left out takes the current platform), and drawn by its form: floors for a diagram whose
// rows link two applications of the platform, else the form it declares. Exporter and Supprimer act on it; Supprimer
// only on a view written for the mission, and only after a second click.
import { type ReactNode, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useAction, usePartsMap, useRunView, useViews } from "../api/hooks.ts";
import { deleteView, exportView, viewSlug } from "../api/http.ts";
import { type MapPart, type PartsMap, readPartsMap } from "../api/mcp.ts";
import type { TowerView } from "../api/types.ts";
import { canWrite, partsReadInPart, useTower } from "../context.tsx";
import { buildModel } from "../explorer/model.ts";
import { TowerPage } from "../Frame.tsx";
import { TOWER_PATHS, towerViewPath } from "../paths.ts";
import { Await, Empty, ErrorNote, Loading } from "../ui/Await.tsx";
import { GhostButton, GhostNavyButton } from "../ui/controls.tsx";
import { COLUMNS, Column, Columns } from "../ui/panels.tsx";
import { BODY, BORDER, Eyebrow, INK, MONO, ON_NAVY, PageTitle, SECONDARY } from "../ui/text.tsx";
import { type Form, formOf } from "./form.ts";
import { ResultForm, ResultHead } from "./forms.tsx";
import { MapScreen } from "./map/MapDrawing.tsx";
import { partialSentence } from "./map/MapPage.tsx";
import { ReachPage } from "./reach/ReachPage.tsx";
import { byLine, type Parameter, parseParameters, runValues, type Values, viewTitle } from "./views.ts";

/** The first sentence of a description; the rest on demand, so that the choices under it stay on screen. */
function Description({ text }: { text: string }) {
  const first = /^.*?[.!?](?=\s)/s.exec(text)?.[0] ?? text;
  const rest = text.slice(first.length).trim();
  if (rest === "") return text;
  return (
    <>
      {first}
      <details style={{ marginTop: 6 }}>
        <summary style={{ cursor: "pointer", fontSize: 12.5, color: SECONDARY }}>
          Ce que la vue compte et laisse
        </summary>
        <div style={{ marginTop: 6, fontSize: 12.5 }}>{rest}</div>
      </details>
    </>
  );
}

/**
 * The rows of a diagram as a map of the platform, when every row links two of its applications (null otherwise): a
 * library is left out, as on the Explorer (under every floor, it would lift them all by one), and the applications
 * read in part are kept to be shown apart.
 */
export function viewMap(
  rows: PartsMap,
  platformParts: readonly MapPart[],
  readInPart: readonly string[],
): PartsMap | null {
  if (rows.links.length === 0) return null;
  const known = new Map(platformParts.map((p) => [p.slug, p]));
  if (!rows.links.every((l) => known.has(l.source) && known.has(l.target))) return null;
  const library = (slug: string) => known.get(slug)?.kind === "library";
  const links = rows.links.filter((l) => l.link !== "uses_library" && !library(l.source) && !library(l.target));
  if (links.length === 0) return null;
  const slugs = new Set<string>();
  for (const l of links) for (const s of [l.source, l.target]) slugs.add(s);
  for (const s of readInPart) if (known.has(s) && !library(s)) slugs.add(s);
  const parts = [...slugs].sort().map((s) => known.get(s) as MapPart);
  return { parts, links, notDrawn: null, noParts: false };
}

/** A shipped view's description is written in English for the agent: its French title says what it shows. */
const descriptionOf = (v: TowerView): string => (v.shipped ? "" : v.description);

/** What the deletion answered: gone (the page leaves), or waiting for another person. */
type Deletion = "waiting" | null;

function Actions({ view, values, navy }: { view: TowerView; values: Values; navy: boolean }) {
  const navigate = useNavigate();
  const { status, me } = useTower();
  const may = me.data === undefined || canWrite(me.data);
  const [confirm, setConfirm] = useState(false);
  const [deletion, setDeletion] = useState<Deletion>(null);
  const exporting = useAction(() => exportView(view.key, values));
  const deleting = useAction(async () => {
    const r = await deleteView(view.key);
    status.reload();
    if (r.deleted) navigate(TOWER_PATHS.views);
    else setDeletion("waiting");
    return r;
  });
  const Button = navy ? GhostNavyButton : GhostButton;
  const extra = navy ? { pinned: false } : {};
  const error = exporting.error ?? deleting.error;
  return (
    <>
      {error !== undefined && <ErrorNote error={error} navy={navy} />}
      {deletion === "waiting" && (
        <div style={{ fontSize: 12, lineHeight: 1.5, color: navy ? ON_NAVY.text : BODY }}>
          Suppression en attente d'une autre personne.
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button {...extra} onClick={() => void exporting.run()} disabled={exporting.busy}>
          Exporter
        </Button>
        {may &&
          !view.shipped &&
          deletion === null &&
          (confirm ? (
            <>
              <Button {...extra} onClick={() => void deleting.run()} disabled={deleting.busy}>
                Confirmer la suppression
              </Button>
              <Button {...extra} onClick={() => setConfirm(false)} disabled={deleting.busy}>
                Annuler
              </Button>
            </>
          ) : (
            <Button {...extra} onClick={() => setConfirm(true)}>
              Supprimer
            </Button>
          ))}
      </div>
      <Button {...extra} onClick={() => navigate(TOWER_PATHS.views)}>
        ← Toutes les vues
      </Button>
    </>
  );
}

/** The values a required parameter still needs; « Lancer » puts them in the address. */
function ParameterForm({ view, missing, query }: { view: TowerView; missing: Parameter[]; query: URLSearchParams }) {
  const navigate = useNavigate();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const ready = missing.every((p) => (typed[p.name] ?? "").trim() !== "");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <Eyebrow>Valeurs à donner</Eyebrow>
      {missing.map((p) => (
        <label key={p.name} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: BODY }}>
          <span style={{ fontFamily: MONO }}>
            {p.name} · {p.type}
          </span>
          <input
            value={typed[p.name] ?? ""}
            onChange={(e) => setTyped((t) => ({ ...t, [p.name]: e.target.value }))}
            style={{
              padding: "7px 10px",
              border: `1px solid ${BORDER}`,
              borderRadius: 8,
              fontFamily: MONO,
              fontSize: 12,
              color: INK,
            }}
          />
        </label>
      ))}
      <div>
        <GhostButton
          disabled={!ready}
          onClick={() =>
            navigate(towerViewPath(view.key, { ...Object.fromEntries(query), ...trimmed(typed, missing) }))
          }
        >
          Lancer
        </GhostButton>
      </div>
    </div>
  );
}

const trimmed = (typed: Record<string, string>, missing: Parameter[]) =>
  Object.fromEntries(missing.map((p) => [p.name, (typed[p.name] ?? "").trim()]));

function valuesLine(values: Values): string {
  return Object.entries(values)
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(", ");
}

function Opened({ view }: { view: TowerView }) {
  const [query] = useSearchParams();
  const { platform, status } = useTower();
  const parameters = parseParameters(view.parameters);
  const { values, missing } = runValues(parameters, query, platform?.key ?? null);
  // the columns say the form; once known, the form reads the view itself
  const [form, setForm] = useState<Form | null>(null);
  const run = useRunView(missing.length === 0 && form === null ? view.key : null, values, 1000);
  const found = run.data === undefined ? null : formOf(run.data.columns, parameters);
  if (form === null && found !== null) setForm(found);
  const diagram = view.presentation === "diagram" && missing.length === 0;
  const map = usePartsMap(diagram && platform !== null ? platform.key : null);
  const readInPart = partsReadInPart(status.data, platform) ?? [];
  const { widths, gaps } = COLUMNS.gallery;
  const shownValues = valuesLine(values);
  const read = `Lu dans le hub : ${view.key}${shownValues === "" ? "" : ` (${shownValues})`}`;

  // a map when the rows link two applications of the platform; the map of the platform says which ends are
  const partial = readInPart.map((p) => p.part).join(",");
  const linked = useMemo(
    () =>
      diagram && run.data !== undefined && map.data !== undefined
        ? viewMap(readPartsMap(run.data), map.data.parts, partial === "" ? [] : partial.split(","))
        : null,
    [diagram, run.data, map.data, partial],
  );
  const [all, setAll] = useState(false);
  const waitsForMap = diagram && platform !== null && map.loading && map.data === undefined;
  const crumbs = [{ label: "Vues", to: TOWER_PATHS.views }, { label: viewTitle(view) }];

  if (form !== null)
    return (
      <ReachPage
        view={view.key}
        title={viewTitle(view)}
        sentence={descriptionOf(view) === "" ? null : <Description text={descriptionOf(view)} />}
        own={!view.shipped}
        values={values}
        subject={form.subject}
        more={view.shipped ? undefined : <Actions view={view} values={values} navy={false} />}
      />
    );

  if (linked !== null) {
    const model = buildModel(linked, new Set(readInPart.map((p) => p.part)));
    return (
      <MapScreen
        title={viewTitle(view)}
        subject={byLine(view)}
        sentence={
          descriptionOf(view) === "" ? (
            `${model.apps.length} ${model.apps.length > 1 ? "applications" : "application"} de ${platform?.name ?? "la plateforme"}, par étages.`
          ) : (
            <span
              title={view.description}
              style={{
                display: "-webkit-box",
                WebkitLineClamp: 4,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}
            >
              {view.description}
            </span>
          )
        }
        more={<Actions view={view} values={values} navy={false} />}
        provenance={`${read} ; les étages sont calculés par l'écran.`}
        model={model}
        shared={null}
        components={false}
        all={all}
        onAll={setAll}
        partialSentence={partialSentence(readInPart)}
      />
    );
  }
  return (
    <TowerPage crumbs={crumbs} provenance={`${read}.`}>
      <Columns>
        <Column width={widths[0]} scroll>
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <Eyebrow>Tour de contrôle · Vues</Eyebrow>
              <PageTitle size={30} em={byLine(view)}>
                {viewTitle(view)}
              </PageTitle>
            </div>
            {descriptionOf(view) !== "" && (
              <div
                title={view.description}
                style={{
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: BODY,
                  // a view's description is written for the agent and can run to a page: four lines here, all on hover
                  display: "-webkit-box",
                  WebkitLineClamp: 4,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                }}
              >
                {view.description}
              </div>
            )}
            {shownValues !== "" && (
              <div style={{ fontFamily: MONO, fontSize: 11, color: SECONDARY, overflowWrap: "anywhere" }}>
                {shownValues}
              </div>
            )}
            {missing.length > 0 && (
              <ParameterForm
                key={query.toString()}
                view={view}
                missing={parameters.filter((p) => missing.includes(p.name))}
                query={query}
              />
            )}
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
              <Actions view={view} values={values} navy={false} />
            </div>
          </div>
        </Column>
        <Column width={widths[1]} gap={gaps[0]} scroll>
          {missing.length > 0 ? (
            <Empty>La vue attend une valeur pour {missing.join(", ")}.</Empty>
          ) : waitsForMap ? (
            <Loading />
          ) : (
            <Await state={run}>
              {(result) => (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <ResultHead result={result} />
                  <ResultForm result={result} values={values} />
                </div>
              )}
            </Await>
          )}
        </Column>
      </Columns>
    </TowerPage>
  );
}

export function ViewPage() {
  const { slug = "" } = useParams();
  const views = useViews();
  const found = views.data && [...views.data.mission, ...views.data.shipped].find((v) => viewSlug(v.key) === slug);
  if (found !== undefined) return <Opened key={found.key} view={found} />;
  return (
    <TowerPage
      crumbs={[{ label: "Vues", to: TOWER_PATHS.views }, { label: slug }]}
      provenance="Lu dans le hub : graphe views."
    >
      <Await state={views}>{() => <NotFound slug={slug} />}</Await>
    </TowerPage>
  );
}

function NotFound({ slug }: { slug: string }): ReactNode {
  const navigate = useNavigate();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
      <Empty>
        Ce hub n'a pas de vue <span style={{ fontFamily: MONO }}>view:{slug}</span>.
      </Empty>
      <GhostButton onClick={() => navigate(TOWER_PATHS.views)}>← Toutes les vues</GhostButton>
    </div>
  );
}
