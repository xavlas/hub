// « Séquence d'un parcours » (/vues/parcours?point=<entry key>&niveau=classes): what one entry point sets off, call by
// call in the order of the code. Applications or classes on a platform (view:remote_sequence); declared components or
// classes on a monolith (view:code_sequence). Both levels are computed from the same rows, so their counts agree.
import { type ReactNode, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { type Loaded, useRunView } from "../../api/hooks.ts";
import type { ViewResult } from "../../api/mcp.ts";
import { useTower } from "../../context.tsx";
import { buildModel } from "../../explorer/model.ts";
import { TowerPage } from "../../Frame.tsx";
import { explorerPath, TOWER_PATHS } from "../../paths.ts";
import { Await, Empty } from "../../ui/Await.tsx";
import { Segmented } from "../../ui/controls.tsx";
import { BODY, DISABLED, Eyebrow, INK, LINK_BLUE, MONO, SECONDARY, TINT } from "../../ui/text.tsx";
import { type DeclaredComponent, methodName, type PlatformShape, usePlatformShape } from "../components.ts";
import { sharedOf } from "../map/layout.ts";
import { Breakable } from "../shell/Breakable.tsx";
import { CALLED_BY, CALLS, HYPOTHESIS_STROKE } from "../shell/look.ts";
import { SubjectPicker } from "../shell/SubjectPicker.tsx";
import { ViewShell } from "../shell/ViewShell.tsx";
import { SequenceDrawing } from "./SequenceDrawing.tsx";
import {
  CLASS_CAP,
  captionOf,
  chainOf,
  entryOf,
  entryText,
  type Level,
  lastSegment,
  type Message,
  rankEntries,
  readEntries,
  readSequenceRows,
  type Sequence,
  type SequenceContext,
  type SequenceRow,
  sequenceOf,
  startWords,
} from "./sequence.ts";

const TITLE = "Séquence d'un parcours";

const ENTRIES_LIMIT = 500;
const REMOTE_LIMIT = 500;
const CODE_LIMIT = 1000;

function Waiting({ children }: { children: ReactNode }) {
  return (
    <TowerPage crumbs={[{ label: "Vues", to: TOWER_PATHS.views }, { label: TITLE }]} provenance="Lu dans le hub.">
      {children}
    </TowerPage>
  );
}

export function SequencePage() {
  const shape = usePlatformShape();
  const { platform } = useTower();
  // asked at the same time as the shape: neither needs the other
  const entries = useRunView(
    platform === null ? null : "sequence_entries",
    { application: platform?.key ?? "" },
    ENTRIES_LIMIT,
  );
  if (shape.data === undefined)
    return (
      <Waiting>
        <Await state={shape} loading="Lecture des composants…">
          {() => null}
        </Await>
      </Waiting>
    );
  return <WithShape shape={shape.data} entries={entries} />;
}

function WithShape({ shape, entries }: { shape: PlatformShape; entries: Loaded<ViewResult> }) {
  const { platform } = useTower();
  const [query, setQuery] = useSearchParams();
  const application = platform?.key ?? "";
  const ctx = useMemo<SequenceContext>(() => {
    if (shape.kind !== "monolith") return { components: null, shared: null };
    const components: DeclaredComponent[] = shape.components.components.map((c) => ({ name: c.name, paths: c.paths }));
    return { components, shared: sharedOf(buildModel(shape.components).edges) };
  }, [shape]);
  const ranked = useMemo(() => {
    const list = entries.data === undefined ? null : readEntries(entries.data);
    return list === null ? null : rankEntries(list, ctx);
  }, [entries.data, ctx]);
  const point = query.get("point") ?? ranked?.[0]?.key ?? null;
  const view = shape.kind === "monolith" ? "code_sequence" : "remote_sequence";
  const limit = shape.kind === "monolith" ? CODE_LIMIT : REMOTE_LIMIT;
  const run = useRunView(point === null ? null : view, { application, entry: point ?? "" }, limit);

  const set = (name: string, value: string | null) => {
    const q = new URLSearchParams(query);
    if (value === null) q.delete(name);
    else q.set(name, value);
    setQuery(q, { replace: true });
  };

  if (ranked === null || point === null) {
    return (
      <Waiting>
        {entries.data !== undefined && ranked === null ? (
          <Empty>La vue des points d'entrée ne rend pas les colonnes attendues.</Empty>
        ) : ranked !== null && ranked.length === 0 ? (
          <Empty>Aucun point d'entrée lu dans ce hub : il n'y a pas de parcours à dessiner.</Empty>
        ) : (
          <Await state={entries}>{() => null}</Await>
        )}
      </Waiting>
    );
  }
  if (run.data === undefined)
    return (
      <Waiting>
        <Await state={run}>{() => null}</Await>
      </Waiting>
    );
  const rows = readSequenceRows(run.data);
  if (rows === null)
    return (
      <Waiting>
        <Empty>La vue de la séquence ne rend pas les colonnes attendues.</Empty>
      </Waiting>
    );
  return (
    <SequenceScreen
      key={point}
      rows={rows}
      truncated={run.data.truncated || run.data.rows.length >= limit}
      ctx={ctx}
      monolith={shape.kind === "monolith"}
      point={point}
      screen={ranked.find((e) => e.key === point)?.screen ?? null}
      label={
        ranked.find((e) => e.key === point)?.label ??
        rows.find((r) => r.caller.natural_key === point)?.caller.label ??
        ""
      }
      options={ranked.map((e) => ({
        value: e.key,
        label: entryText(e.key, e.label),
        hint:
          shape.kind === "monolith"
            ? `${e.methods} méthodes`
            : e.remote > 0
              ? `${e.remote} ${e.remote > 1 ? "appels distants" : "appel distant"}`
              : "aucun appel distant",
      }))}
      onPoint={(v) => set("point", v)}
      classes={query.get("niveau") === "classes"}
      onClasses={(v) => set("niveau", v ? "classes" : null)}
      provenance={`Lu dans le hub : view:${view} (application=${application}, entry=${point}). Niveaux calculés à l'écran.`}
    />
  );
}

interface ScreenProps {
  rows: SequenceRow[];
  truncated: boolean;
  ctx: SequenceContext;
  monolith: boolean;
  point: string;
  /** The entry point's own label, and the screen that sends it when the hub knows one. */
  label: string;
  screen: string | null;
  options: { value: string; label: string; hint?: string }[];
  onPoint: (v: string) => void;
  classes: boolean;
  onClasses: (v: boolean) => void;
  provenance: string;
}

function SequenceScreen(p: ScreenProps) {
  const [chosen, setChosen] = useState<number | null>(null);
  const top: Level = p.monolith ? "components" : "parts";
  const coarse = useMemo(() => sequenceOf(p.rows, top, p.ctx), [p.rows, top, p.ctx]);
  const fine = useMemo(() => sequenceOf(p.rows, "classes", p.ctx), [p.rows, p.ctx]);
  const seq = p.classes ? fine : coarse;
  const entry = entryOf({ natural_key: p.point, label: "" });
  const caption = captionOf(p.point, p.label);
  const calls = coarse.messages.reduce((s, m) => s + m.rows.length, 0);
  const lifelines = coarse.participants.filter((x) => x.kind === "part" || x.kind === "component").length;
  const hypotheses = p.rows.filter((r) => r.level === "hypothesis").length;
  const services = p.rows.filter((r) => (r.services?.length ?? 0) > 0).length;
  const chosenMessage = chosen === null ? null : (seq.messages.find((m) => m.n === chosen) ?? null);
  const empty = seq.messages.length === 0;

  const footer = (
    <span style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span>Ordre des appels lu dans le hub (ligne de chaque appel) ; ni retours, ni branches réellement prises.</span>
      {p.ctx.shared !== null && seq.sharedTotal > 0 && (
        <span>
          {seq.sharedTotal} {seq.sharedTotal > 1 ? "appels" : "appel"} vers {p.ctx.shared}
          {seq.level === "classes" ? " sont comptés, pas dessinés" : ", en gris, ne sont pas suivis plus loin"} :{" "}
          {seq.sharedCalls.map((s) => `${s.count} depuis ${s.from}`).join(", ")}.
        </span>
      )}
      {seq.hidden > 0 && (
        <span>
          + {seq.hidden} {seq.hidden > 1 ? "appels non dessinés" : "appel non dessiné"} : au-delà de {CLASS_CAP}, le
          niveau Composants les compte tous.
        </span>
      )}
    </span>
  );

  return (
    <ViewShell
      title={TITLE}
      subject={caption?.caption ?? lastSegment(entry.path)}
      sentence={
        <>
          Ce que déclenche {caption !== null && <span style={{ color: INK }}>« {caption.caption} »</span>}
          {caption !== null && p.screen !== null && (
            <>
              {" "}
              de l'écran <span style={{ color: INK }}>« {p.screen} »</span>
            </>
          )}
          {caption?.code != null && " ("}
          {(caption === null || caption.code !== null) && (
            <span style={{ fontFamily: MONO, fontSize: 12, color: INK, overflowWrap: "anywhere" }}>
              <Breakable text={caption?.code ?? entryText(p.point)} />
            </span>
          )}
          {caption?.code != null && ")"}, appel par appel, dans l'ordre du code.
        </>
      }
      choices={
        <>
          <SubjectPicker label="Point d'entrée" options={p.options} value={p.point} onChange={p.onPoint} />
          <Segmented
            label="Niveau"
            onWhite
            options={[
              { value: "top", label: p.monolith ? "Composants" : "Applications" },
              { value: "classes", label: "Classes" },
            ]}
            value={p.classes ? "classes" : "top"}
            onChange={(v) => {
              setChosen(null);
              p.onClasses(v === "classes");
            }}
          />
          <Reading />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
            <Tile value={p.truncated ? `${calls}+` : calls} label={calls > 1 ? "appels" : "appel"} />
            <Tile
              value={p.truncated ? `${lifelines}+` : lifelines}
              label={p.monolith ? "composants" : "applications"}
            />
            {p.monolith ? (
              // none in the part that was read says nothing of the rest
              <Tile value={!p.truncated ? services : services > 0 ? `${services}+` : "?"} label="services" />
            ) : (
              <Tile value={hypotheses} label="hypothèses" colour={hypotheses > 0 ? HYPOTHESIS_STROKE : INK} />
            )}
          </div>
          {p.truncated && (
            <div role="note" style={{ fontSize: 12.5, lineHeight: 1.5, color: HYPOTHESIS_STROKE }}>
              Parcours coupé : le hub en a rendu les {p.rows.length} premières lignes, la suite n'est ni dessinée ni
              comptée.
            </div>
          )}
        </>
      }
      legend={<Legend seq={seq} />}
      sheet={
        chosenMessage === null ? null : (
          <MessageSheet seq={seq} m={chosenMessage} monolith={p.monolith} onChoose={setChosen} />
        )
      }
      onCloseSheet={() => setChosen(null)}
      provenance={p.provenance}
      footer={footer}
    >
      {(box) =>
        empty ? (
          <Empty>Ce point d'entrée ne déclenche aucun appel lu dans le hub.</Empty>
        ) : (
          <SequenceDrawing seq={seq} chosen={chosen} onChoose={setChosen} box={box} />
        )
      }
    </ViewShell>
  );
}

function Tile({ value, label, colour = INK }: { value: number | string; label: string; colour?: string }) {
  return (
    <div style={{ padding: "10px 10px 9px", borderRadius: 12, background: TINT }}>
      <div style={{ fontSize: 24, fontWeight: 300, letterSpacing: "-0.02em", lineHeight: 1, color: colour }}>
        {value}
      </div>
      <div style={{ marginTop: 5, fontSize: 11.5, color: BODY }}>{label}</div>
    </div>
  );
}

/** Technique only: no business journey is read in a hub yet, so Métier is shown and greyed with its reason. */
function Reading() {
  const button = (on: boolean) => ({
    padding: "4px 10px",
    border: 0,
    borderRadius: 999,
    background: on ? INK : "transparent",
    color: on ? "#ffffff" : DISABLED,
    fontSize: 12,
    lineHeight: "14px",
    cursor: on ? "default" : "not-allowed",
  });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <fieldset
        aria-label="Lecture"
        style={{
          margin: 0,
          border: 0,
          display: "inline-flex",
          alignSelf: "flex-start",
          alignItems: "center",
          padding: 3,
          gap: 2,
          borderRadius: 999,
          background: TINT,
        }}
      >
        <span style={{ padding: "0 4px 0 8px", fontSize: 12, color: SECONDARY }}>Lecture</span>
        <button type="button" aria-pressed="true" style={button(true)}>
          Technique
        </button>
        <button type="button" aria-pressed="false" disabled style={button(false)}>
          Métier
        </button>
      </fieldset>
      <div style={{ paddingLeft: 8, fontSize: 12, lineHeight: "16px", color: SECONDARY }}>
        Aucun parcours métier lu dans ce hub.
      </div>
    </div>
  );
}

function LegendRow({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span style={{ flex: "none", width: 28, display: "flex", justifyContent: "center" }}>{mark}</span>
      {children}
    </span>
  );
}

function Line({ colour, dash }: { colour: string; dash?: string }) {
  return (
    <svg width="28" height="8" aria-hidden="true">
      <line x1="0" y1="4" x2="21" y2="4" stroke={colour} strokeDasharray={dash} />
      <polygon points="28,4 21,0.5 21,7.5" fill={colour} />
    </svg>
  );
}

function Legend({ seq }: { seq: Sequence }) {
  const hyp = seq.messages.some((m) => m.hypothesis);
  const outside = seq.messages.find((m) => m.outside);
  const shared = seq.messages.some((m) => m.shared);
  return (
    <>
      <LegendRow mark={<Line colour="#5a6b8c" />}>appel, lu dans le code</LegendRow>
      {hyp && <LegendRow mark={<Line colour={HYPOTHESIS_STROKE} dash="4 3" />}>appel tenu pour hypothèse</LegendRow>}
      {outside !== undefined && (
        <LegendRow mark={<Line colour="#5a6b8c" dash="2 3" />}>service lancé après un autre</LegendRow>
      )}
      {shared && <LegendRow mark={<Line colour="#aab3c7" />}>vers le composant partagé, compté</LegendRow>}
      <LegendRow
        mark={
          <span
            style={{
              width: 6,
              height: 16,
              boxSizing: "border-box",
              border: "1px solid #aab3c7",
              background: "#eef1f7",
            }}
          />
        }
      >
        en train de répondre
      </LegendRow>
      <LegendRow
        mark={
          <span
            style={{
              minWidth: 16,
              height: 14,
              borderRadius: 999,
              background: TINT,
              fontSize: 10,
              lineHeight: "14px",
              textAlign: "center",
              color: BODY,
            }}
          >
            8
          </span>
        }
      >
        ordre, ligne après ligne
      </LegendRow>
      <span style={{ paddingTop: 9, borderTop: "1px solid #eef1f6", color: SECONDARY }}>
        Choisir un appel : en rouge ; ce qui l'appelle en bleu, ce qu'il appelle en vert d'eau.
      </span>
    </>
  );
}

// ------------------------------------------------------------------------------------------------------------------
// The sheet of a chosen call

const LINK_WORDS: Record<string, string> = {
  routes_to: "route de la passerelle",
  calls_remote: "appel distant",
  calls: "appel dans le code",
};

const linkWords = (row: SequenceRow): string =>
  row.link === "code_implements"
    ? `${startWords(row.entry_kind).one} traitée par ce code`
    : (LINK_WORDS[row.link] ?? row.link);

function endName(row: SequenceRow, side: "caller" | "callee"): string {
  const ref = row[side];
  if (ref.natural_key.startsWith("method:") || ref.natural_key.includes("::")) return methodName(ref.natural_key);
  if (ref.natural_key.startsWith("entry_point:")) return entryText(ref.natural_key, ref.label);
  return ref.label || ref.natural_key;
}

function fileLine(file: string | null, line: number | null): string | null {
  if (file === null) return null;
  return line === null ? file : `${file}:${line}`;
}

function Side({
  title,
  part,
  name,
  where,
  colour,
}: {
  title: string;
  part: string | null;
  name: string;
  where: string | null;
  colour: string;
}) {
  return (
    <div style={{ display: "flex", gap: 10 }}>
      <span style={{ flex: "none", width: 3, borderRadius: 2, background: colour }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
        <Eyebrow>{title}</Eyebrow>
        {part !== null && <span style={{ fontSize: 12.5, color: BODY }}>{part}</span>}
        <span
          style={{
            fontFamily: MONO,
            fontSize: 12,
            lineHeight: "16px",
            color: INK,
            whiteSpace: "pre-line",
            overflowWrap: "anywhere",
          }}
        >
          <Breakable text={name} />
        </span>
        {where !== null && (
          <span
            style={{ fontFamily: MONO, fontSize: 10.5, lineHeight: "14px", color: SECONDARY, overflowWrap: "anywhere" }}
          >
            <Breakable text={where} />
          </span>
        )}
      </div>
    </div>
  );
}

function Chip({ n, colour, onChoose }: { n: number; colour: string; onChoose: (n: number) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChoose(n)}
      style={{
        padding: "2px 8px",
        border: `1px solid ${colour}`,
        borderRadius: 999,
        background: "#ffffff",
        color: colour,
        fontSize: 12,
        cursor: "pointer",
      }}
    >
      {n}
    </button>
  );
}

function MessageSheet({
  seq,
  m,
  monolith,
  onChoose,
}: {
  seq: Sequence;
  m: Message;
  monolith: boolean;
  onChoose: (n: number) => void;
}) {
  const nameOf = (key: string) => {
    const x = seq.participants.find((y) => y.key === key);
    return x === undefined ? key : (x.group ?? x.label);
  };
  const chain = chainOf(seq, m.n);
  const parent = chain.up[chain.up.length - 1] ?? null;
  const next = seq.messages.filter((x) => x.parent === m.n - 1).map((x) => x.n);
  const first = m.rows[0] as SequenceRow;
  const one = m.rows.length === 1;
  const callee = first.callee_part ?? nameOf(m.to);
  const explorer = monolith ? null : explorerPath(callee);
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingRight: 32 }}>
        <Eyebrow>
          Appel {m.n} · profondeur {m.depth}
        </Eyebrow>
        <div style={{ fontFamily: MONO, fontSize: 13.5, lineHeight: "18px", color: INK, overflowWrap: "anywhere" }}>
          <span style={{ color: SECONDARY }}>{m.label.pre}</span>
          {m.label.verb}
          <span style={{ color: BODY }}>{m.label.rest}</span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, fontSize: 12, color: SECONDARY }}>
          <span>{one ? linkWords(first) : `${m.rows.length} appels regroupés`}</span>
          {m.hypothesis && <span style={{ color: HYPOTHESIS_STROKE }}>· hypothèse</span>}
          {!m.hypothesis && first.level === "confirmed" && <span>· confirmé</span>}
        </div>
        {m.outside && (
          <div style={{ fontSize: 12, lineHeight: 1.45, color: BODY }}>
            Déclaré hors de la méthode qui appelle ({first.sites?.join(", ")}) : le service est lancé après l'autre.
          </div>
        )}
        {m.shared && (
          <div style={{ fontSize: 12, lineHeight: 1.45, color: BODY }}>
            Vers le composant partagé : ces appels sont comptés ici, pas dessinés au niveau Classes, et ce qu'il appelle
            n'est pas suivi.
          </div>
        )}
      </div>
      {one ? (
        <>
          <Side
            title="Appelant"
            part={monolith ? nameOf(m.from) : first.caller_part}
            name={endName(first, "caller")}
            where={fileLine(first.caller_file, first.line)}
            colour={CALLED_BY}
          />
          <Side
            title="Appelé"
            part={monolith ? nameOf(m.to) : first.callee_part}
            name={
              first.callee_handler !== null
                ? `${endName(first, "callee")}\n${first.callee_handler}`
                : endName(first, "callee")
            }
            where={first.callee_file}
            colour={CALLS}
          />
          {(first.services?.length ?? 0) > 0 && (
            <div style={{ fontSize: 12.5, color: BODY }}>
              Service{(first.services?.length ?? 0) > 1 ? "s" : ""} :{" "}
              <span style={{ fontFamily: MONO, fontSize: 12 }}>{first.services?.join(", ")}</span>
            </div>
          )}
        </>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <Eyebrow>
            De {nameOf(m.from)} vers {nameOf(m.to)}
          </Eyebrow>
          {m.rows.slice(0, 8).map((r) => (
            <div
              key={`${r.caller.natural_key}>${r.callee.natural_key}:${r.line}`}
              style={{ fontSize: 11.5, lineHeight: "15px" }}
            >
              <span style={{ fontFamily: MONO, color: INK, overflowWrap: "anywhere" }}>
                {endName(r, "caller")} → {endName(r, "callee")}
              </span>
              {r.line !== null && <span style={{ color: SECONDARY }}> · ligne {r.line}</span>}
            </div>
          ))}
          {m.rows.length > 8 && <div style={{ fontSize: 12, color: SECONDARY }}>+ {m.rows.length - 8} autres</div>}
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <Eyebrow>Dans le parcours</Eyebrow>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, fontSize: 12.5, color: BODY }}>
          <span>appelé depuis</span>
          {parent === null ? (
            <span style={{ color: SECONDARY }}>le point d'entrée</span>
          ) : (
            <Chip n={parent} colour={CALLED_BY} onChoose={onChoose} />
          )}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, fontSize: 12.5, color: BODY }}>
          <span>appelle ensuite</span>
          {next.length === 0 ? (
            <span style={{ color: SECONDARY }}>rien de lu</span>
          ) : (
            next.slice(0, 12).map((n) => <Chip key={n} n={n} colour={CALLS} onChoose={onChoose} />)
          )}
          {next.length > 12 && <span style={{ color: SECONDARY }}>+ {next.length - 12}</span>}
        </div>
      </div>
      {explorer !== null && (
        <Link to={explorer} style={{ marginTop: "auto", fontSize: 13, color: LINK_BLUE, textDecoration: "none" }}>
          Voir {callee} dans l'Explorateur →
        </Link>
      )}
    </>
  );
}
