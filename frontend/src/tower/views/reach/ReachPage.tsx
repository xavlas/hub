// The finished form « ce qu'un écran ou un traitement touche »: any stored view whose rows have the columns of
// reach.ts is drawn here, the hub's own as one an agent wrote. The view is read twice: without its optional parameter it
// lists what can be chosen, with it what the choice touches. Nothing here names a view.
import { type ReactNode, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useWholeView } from "../../api/hooks.ts";
import type { ViewParameters } from "../../api/mcp.ts";
import { Await, Empty } from "../../ui/Await.tsx";
import { Segmented } from "../../ui/controls.tsx";
import { BODY, HYPOTHESIS, SECONDARY } from "../../ui/text.tsx";
import { CALLS_ONLY } from "../../words.ts";
import { fresh, LegendLine } from "../change/ChangePage.tsx";
import { READS, WRITES } from "../change/DomainView.tsx";
import { usePlatformComponents } from "../components.ts";
import { CALLED_BY, CALLS } from "../shell/look.ts";
import { SubjectPicker } from "../shell/SubjectPicker.tsx";
import { ViewShell } from "../shell/ViewShell.tsx";
import { ReachDomains } from "./ReachDomains.tsx";
import { drawnOf, type Picked, ReachDrawing, type ReachList, ReachSheet, reachWidth } from "./ReachDrawing.tsx";
import { KINDS, NOUN, readSubjectReach, readSubjects, type SubjectKind } from "./reach.ts";

export function ReachPage({
  view,
  title,
  sentence,
  values,
  subject: parameter,
  own = false,
  more,
}: {
  view: string;
  title: string;
  /** What the view's author says of it; null for the words of the form. */
  sentence: ReactNode | null;
  /** The view's other parameters, already bound. */
  values: ViewParameters;
  /** The optional parameter that takes the choice. */
  subject: string;
  /** Written for the mission: it may keep some of the tables only, and the headline says so. */
  own?: boolean;
  more?: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const declared = usePlatformComponents();
  const { [parameter]: _, ...others } = values;
  const choices = useWholeView(view, others);
  const subjects = useMemo(() => (choices.data === undefined ? [] : readSubjects(choices.data)), [choices.data]);
  const asked = params.get(parameter);
  const current = subjects.find((s) => s.id === asked) ?? (asked === null ? subjects[0] : undefined);
  const wanted = asked ?? current?.id ?? null;
  const [tab, setTab] = useState<SubjectKind | null>(null);
  const kind = current?.kind ?? "screen";
  const shownKind = tab ?? kind;
  const kinds = KINDS.filter((k) => subjects.some((s) => s.kind === k));
  const technical = params.get("vue") === "schema";
  const access = params.get("acces");
  const setParam = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes))
      if (v === null) next.delete(k);
      else next.set(k, v);
    setParams(next);
  };
  const read = fresh(useWholeView(wanted === null ? null : view, { ...others, [parameter]: wanted ?? "" }));
  const components = declared.data;
  const reach = useMemo(
    () => (read.data === undefined || components === undefined ? null : readSubjectReach(read.data, components)),
    [read.data, components],
  );
  const writers = access === "ecrit" || (access !== "lit" && (reach === null || reach.tables.some((t) => t.writes)));
  const drawn = useMemo(
    () => (reach === null || components === undefined ? null : drawnOf(reach, writers, components)),
    [reach, writers, components],
  );
  const [chosen, setChosen] = useState<Picked | null>(null);
  const [list, setList] = useState<ReachList | null>(null);
  const clear = () => {
    setChosen(null);
    setList(null);
  };
  const choose = (p: Picked) => {
    setList(null);
    setChosen((c) => (c !== null && c.kind === p.kind && c.key === p.key ? null : p));
  };
  const showList = (l: ReachList) => {
    setChosen(null);
    setList((c) => (c === l ? null : l));
  };
  const options = useMemo(
    () =>
      subjects
        .filter((s) => s.kind === shownKind)
        .map((s) => ({
          value: s.id,
          label: s.sub === null ? s.title : `${s.title} (${s.sub})`,
          ...(s.tables === null ? {} : { hint: `jusqu'à ${s.tables} ${s.tables > 1 ? "tables" : "table"}` }),
        })),
    [subjects, shownKind],
  );
  const doubts = reach?.doubtful.length ?? 0;
  const swatch = (background: string) => <span style={{ width: 18, height: 10, borderRadius: 2, background }} />;
  const rule = (c: string, dashed = false) => (
    <span style={{ width: 20, borderTop: dashed ? `1px dashed ${c}` : `2px solid ${c}` }} />
  );
  return (
    <ViewShell
      title={title}
      subject={current?.title ?? (choices.data !== undefined && asked === null ? "rien à choisir" : "…")}
      top={
        <Segmented
          label="Vue"
          onWhite
          wide
          options={[
            { value: "domaine", label: "Par domaine" },
            { value: "schema", label: "Schéma technique" },
          ]}
          value={technical ? "schema" : "domaine"}
          onChange={(v) => {
            clear();
            setParam({ vue: v === "schema" ? v : null });
          }}
        />
      }
      sentence={sentence ?? "Ce que l'on peut atteindre en partant d'ici, à travers le code, jusqu'aux tables."}
      choices={
        <>
          {kinds.length > 1 && (
            <Segmented
              label="Départ"
              onWhite
              wide
              options={kinds.map((k) => ({ value: k, label: NOUN[k].tab }))}
              value={shownKind}
              onChange={(v) => {
                clear();
                setTab(v as SubjectKind);
                const first = subjects.find((s) => s.kind === v);
                if (first !== undefined) setParam({ [parameter]: first.id });
              }}
            />
          )}
          {options.length > 0 && (
            <SubjectPicker
              label={NOUN[shownKind].one}
              options={options}
              value={wanted}
              onChange={(v) => {
                clear();
                setParam({ [parameter]: v });
              }}
            />
          )}
          {technical && (
            <Segmented
              label="Tables"
              onWhite
              wide
              options={[
                { value: "w", label: "peut écrire" },
                { value: "r", label: "peut lire" },
              ]}
              value={writers ? "w" : "r"}
              onChange={(v) => {
                clear();
                setParam({ acces: v === "w" ? "ecrit" : "lit" });
              }}
            />
          )}
          {technical && doubts > 0 && (
            <button
              type="button"
              className="kt-ghost"
              onClick={() => showList("doubtful")}
              style={{
                padding: "5px 12px",
                borderRadius: 14,
                background: "#ffffff",
                fontSize: 12.5,
                lineHeight: "17px",
                color: HYPOTHESIS,
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              {doubts} à confirmer, non {doubts > 1 ? "comptées" : "comptée"} : seulement par un programme partagé
            </button>
          )}
          {more}
        </>
      }
      legend={
        <>
          {technical ? (
            <>
              <LegendLine mark={rule("#e0a77f", true)}>hypothèse, ou lien à confirmer</LegendLine>
              <LegendLine mark={rule(CALLED_BY)}>ce qui mène au choix</LegendLine>
              <LegendLine mark={rule(CALLS)}>ce que le choix atteint</LegendLine>
            </>
          ) : (
            <>
              <LegendLine mark={swatch(WRITES)}>table où il peut écrire</LegendLine>
              <LegendLine mark={swatch(READS)}>table qu'il peut lire, sans écriture vue</LegendLine>
            </>
          )}
          <span style={{ marginTop: 6, fontSize: 12, lineHeight: 1.5, color: SECONDARY }}>
            Le domaine est celui du code qui touche la table. Seul ce que le hub a lu est compté : ces nombres sont un
            minimum. {CALLS_ONLY}
          </span>
        </>
      }
      sheet={
        !technical || reach === null || drawn === null || (chosen === null && list === null) ? null : (
          <ReachSheet reach={reach} drawn={drawn} chosen={chosen} list={list} choose={choose} />
        )
      }
      onCloseSheet={clear}
      provenance={`Lu dans le hub : ${view}${components ? ", composants par les chemins déclarés de l'application" : ""}. Regroupement et chiffres calculés à l'écran.`}
      footer={
        technical
          ? "Le hub retient un seul chemin entre une action et une table : d'autres peuvent exister."
          : undefined
      }
    >
      {(box) => {
        if (choices.data === undefined) return <Await state={choices}>{() => null}</Await>;
        if (wanted === null) return <Empty>Le hub ne voit aucun écran ni aucun traitement dont partir.</Empty>;
        if (read.data === undefined) return <Await state={read}>{() => null}</Await>;
        if (components === undefined)
          return (
            <Await state={declared} loading="Lecture des composants…">
              {() => null}
            </Await>
          );
        if (reach === null || drawn === null) return <Empty>Cette vue ne rend pas les colonnes attendues.</Empty>;
        if (current === undefined && reach.links.length === 0)
          return <Empty>Le hub ne connaît pas ce point de départ : il a pu changer depuis la dernière lecture.</Empty>;
        if (!technical || reach.tables.length === 0)
          return <ReachDomains key={wanted} reach={reach} kind={kind} platform={components === null} own={own} />;
        if (drawn.tables.length === 0)
          return (
            <div style={{ fontSize: 14, color: BODY }}>
              Le hub ne voit aucune table {writers ? "écrite" : "seulement lue"} depuis ce point de départ.
            </div>
          );
        const scale = Math.min(1, (box.width - 8) / reachWidth);
        return (
          <ReachDrawing
            reach={reach}
            drawn={drawn}
            kind={kind}
            writers={writers}
            chosen={chosen}
            choose={choose}
            showList={showList}
            scale={scale}
            limit={Math.max(520, (box.height - 4) / scale)}
          />
        );
      }}
    </ViewShell>
  );
}
