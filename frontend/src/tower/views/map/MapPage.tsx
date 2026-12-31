// « Qui appelle qui » (/vues/appels?liens=tous): the platform's applications by floors, or a monolith's declared
// components on a rank above their shared component. The subject is the platform; there is no picker.
import { useMemo } from "react";
import { useSearchParams } from "react-router";
import { usePartsMap } from "../../api/hooks.ts";
import type { PartReadInPart } from "../../api/types.ts";
import { partsReadInPart, useTower } from "../../context.tsx";
import { buildModel } from "../../explorer/model.ts";
import { TowerPage } from "../../Frame.tsx";
import { TOWER_PATHS } from "../../paths.ts";
import { Await } from "../../ui/Await.tsx";
import { usePlatformShape } from "../components.ts";
import { rankNeeded, sharedOf } from "./layout.ts";
import { MapScreen } from "./MapDrawing.tsx";

const TITLE = "Qui appelle qui";

/** The sentence beside the band of the parts read in part, from why each is read in part. */
export function partialSentence(parts: readonly PartReadInPart[]): string {
  return parts.length > 0 && parts.every((p) => p.reason === "no_entry_point")
    ? "Aucun point d'entrée trouvé : ce qu'elles appellent n'est pas connu."
    : "Points d'entrée et appels non lus : ce qu'elles appellent n'est pas connu.";
}

export function MapPage() {
  const [query, setQuery] = useSearchParams();
  const { platform, status } = useTower();
  const shape = usePlatformShape();
  const map = usePartsMap(platform?.key ?? null);
  const readInPart = partsReadInPart(status.data, platform) ?? [];
  const readKey = readInPart
    .map((p) => p.part)
    .sort()
    .join(",");
  const all = query.get("liens") === "tous";
  const onAll = (v: boolean) => {
    const q = new URLSearchParams(query);
    if (v) q.set("liens", "tous");
    else q.delete("liens");
    setQuery(q, { replace: true });
  };

  const view = useMemo(() => {
    if (shape.data === undefined) return null;
    if (shape.data.kind === "monolith") {
      const model = buildModel(shape.data.components);
      return { model, shared: sharedOf(model.edges), components: shape.data.components, part: shape.data.part };
    }
    if (map.data === undefined) return null;
    const model = buildModel(map.data, new Set(readKey === "" ? [] : readKey.split(",")));
    return { model, shared: null, components: null, part: null };
  }, [shape.data, map.data, readKey]);

  if (view === null) {
    return (
      <TowerPage crumbs={[{ label: "Vues", to: TOWER_PATHS.views }, { label: TITLE }]} provenance="Lu dans le hub.">
        {shape.data === undefined ? (
          <Await state={shape} loading="Lecture des composants…">
            {() => null}
          </Await>
        ) : (
          <Await state={map}>{() => null}</Await>
        )}
      </TowerPage>
    );
  }

  const slug = platform?.slug ?? "";
  const { model, shared, components } = view;
  if (components !== null) {
    const others = model.apps.filter((a) => a.id !== shared);
    const largest = model.loops[0] ?? [];
    const loop = largest.filter((id) => id !== shared).length;
    // the Explorer counts the loop with the shared component in it: say it, so that the two screens agree
    const withShared = shared !== null && largest.includes(shared) ? `, ${loop + 1} avec ${shared}` : "";
    const callers = new Set(model.edges.filter((e) => e.target === shared && e.source !== shared).map((e) => e.source));
    const rank = rankNeeded(model, shared);
    const docs = new Map(components.components.map((c) => [c.name, c.document]));
    return (
      <MapScreen
        title={TITLE}
        subject={`${model.apps.length} composants`}
        sentence={
          <>
            {rank
              ? `${loop} composants s'appellent en boucle${withShared}. Dans le sens des liens les plus forts, ceux qui appellent sont en haut, ceux qui sont appelés en bas.`
              : "Du composant qui appelle, à gauche, jusqu'à ceux qui n'en appellent aucun autre, à droite."}
            {shared !== null &&
              ` ${callers.size === others.length ? "Tous" : `${callers.size} sur ${others.length}`} appellent ${shared}, posé en socle sous ${others.length > 1 ? "eux" : "lui"}.`}
          </>
        }
        provenance={`Lu dans le hub : view:part_components (application=${slug}, part=${view.part}). ${
          rank ? "Rang" : "Étages"
        }, socle et composant partagé calculés à l'écran.`}
        model={model}
        shared={shared}
        components
        documentOf={(id) => docs.get(id) ?? null}
        all={all}
        onAll={onAll}
      />
    );
  }
  const floors = model.maxFloor + 1;
  return (
    <MapScreen
      title={TITLE}
      subject={`${model.apps.length}\u00a0${model.apps.length > 1 ? "applications" : "application"}, ${floors}\u00a0${floors > 1 ? "étages" : "étage"}`}
      sentence="De l'entrée, à gauche, jusqu'aux applications qui n'en appellent aucune autre, à droite."
      provenance={`Lu dans le hub : view:parts_map (application=${slug}). Étages calculés à l'écran.`}
      model={model}
      shared={null}
      components={false}
      all={all}
      onAll={onAll}
      partialSentence={partialSentence(readInPart)}
    />
  );
}
