// « En attente », the grey panel of Hub: first what is granted or refused here (a second click confirms), then the
// questions to ask, one open at a time, or the reading the agent has to sort, with the request to give it.
import { useState } from "react";
import { call } from "../../mcp/client.ts";
import { type Loaded, useAction, useLoad } from "../api/hooks.ts";
import { decideProposal, reviewSubmission } from "../api/mcp.ts";
import { canDecide, canWrite, useTower } from "../context.tsx";
import { Await, Empty, ErrorNote } from "../ui/Await.tsx";
import { GhostButton, Tag } from "../ui/controls.tsx";
import { BODY, BORDER, Eyebrow, INK, SECONDARY, TINT } from "../ui/text.tsx";
import { plural } from "../words.ts";
import type { GraphDetails } from "./GraphsTable.tsx";
import {
  type Grantable,
  type LeftOut,
  type PendingRow,
  questionFields,
  sortRequest,
  type ToSort,
  toSortWords,
  type Waiting,
} from "./model.ts";
import { CopyButton, Fold } from "./parts.tsx";
import { graphName } from "./readings.ts";

type Verdict = "accordé" | "refusé";

async function decide(grant: NonNullable<Grantable>, yes: boolean): Promise<Verdict> {
  if (grant.kind === "submission") await reviewSubmission(grant.id, yes ? "approve" : "reject");
  else await decideProposal(grant.id, yes ? "approved" : "rejected");
  return yes ? "accordé" : "refusé";
}

const card = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
  padding: "12px 14px",
  borderRadius: 10,
  border: `1px solid ${BORDER}`,
  background: "#ffffff",
} as const;
const title = { fontSize: 20, fontWeight: 300, lineHeight: 1.2, color: INK } as const;
const text = { fontSize: 13, lineHeight: "19px", color: BODY } as const;

function Grant({ row, may, onDecided }: { row: PendingRow; may: boolean; onDecided: () => void }) {
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  /** The decision being confirmed: true to grant, false to refuse. */
  const [asking, setAsking] = useState<boolean | null>(null);
  const action = useAction(decide);
  const go = async (yes: boolean) => {
    if (row.grant === null) return;
    const v = await action.run(row.grant, yes);
    if (v !== undefined) {
      setVerdict(v);
      onDecided();
    } else setAsking(null);
  };
  return (
    <div style={card}>
      <span style={{ fontSize: 13, lineHeight: "18px", color: INK, overflowWrap: "anywhere" }}>{row.what}</span>
      {(row.graph !== null || row.since !== null) && (
        <span style={{ fontSize: 12, color: SECONDARY }}>
          {[row.graph === null ? null : graphName(row.graph.split("/")[0] as string), row.since]
            .filter((x) => x !== null)
            .join(" · ")}
        </span>
      )}
      {verdict !== null && (
        <span>
          <Tag>{verdict}</Tag>
        </span>
      )}
      {!may && <span style={text}>Votre clé ne peut pas en décider.</span>}
      {may && verdict === null && asking === null && (
        <span style={{ display: "flex", gap: 6 }}>
          <GhostButton small onClick={() => setAsking(true)} aria-label={`Accorder : ${row.what}`}>
            Accorder
          </GhostButton>
          <GhostButton small onClick={() => setAsking(false)} aria-label={`Refuser : ${row.what}`}>
            Refuser
          </GhostButton>
        </span>
      )}
      {/* a grant writes the graph and cannot be taken back: like a revocation, it takes a second click */}
      {verdict === null && asking !== null && (
        <span style={{ display: "flex", gap: 6 }}>
          <GhostButton
            small
            disabled={action.busy}
            onClick={() => go(asking)}
            aria-label={`${asking ? "Confirmer l'accord" : "Confirmer le refus"} : ${row.what}`}
          >
            {asking ? "Confirmer l'accord" : "Confirmer le refus"}
          </GhostButton>
          <GhostButton small disabled={action.busy} onClick={() => setAsking(null)}>
            Annuler
          </GhostButton>
        </span>
      )}
      {action.error !== undefined && <ErrorNote error={action.error} />}
    </div>
  );
}

function Question({ q, open, onToggle }: { q: Waiting["questions"][number]; open: boolean; onToggle: () => void }) {
  // the queue holds the label only: the whole text is read when the question is opened
  const element = useLoad(
    (signal) => call("get_element", { ref: { id: q.element?.id as string } }, { signal }),
    open && q.element !== null ? q.element.id : null,
  );
  const whole = typeof element.data?.attributes.text === "string" ? element.data.attributes.text : q.what;
  const fields = questionFields(whole);
  // the first line, without its label, is the title of a question written with labels
  const heading = questionFields(q.what)[0]?.value || q.what;
  return (
    <div style={card}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        style={{
          padding: 0,
          border: 0,
          background: "transparent",
          textAlign: "left",
          fontSize: 13,
          lineHeight: "18px",
          cursor: "pointer",
        }}
      >
        <span aria-hidden="true" style={{ color: SECONDARY }}>
          {open ? "− " : "+ "}
        </span>
        {heading}
      </button>
      {open && element.loading && <span style={text}>Lecture de la question…</span>}
      {open && element.error !== undefined && <ErrorNote error={element.error} onRetry={element.reload} />}
      {open && !element.loading && (
        <>
          {fields.length === 0 && whole !== heading && <span style={{ ...text, whiteSpace: "pre-line" }}>{whole}</span>}
          {fields.map((f) => (
            <div key={f.label} style={text}>
              <div style={{ fontSize: 12, color: SECONDARY }}>{f.label}</div>
              <div style={{ color: INK }}>{f.value || "non précisé"}</div>
            </div>
          ))}
          <CopyButton text={whole} label="Copier la question" done="Question copiée" />
        </>
      )}
    </div>
  );
}

const toSortLine = (g: { gaps: number; deduced: number }, check = ", à vérifier"): string =>
  [
    ...(g.gaps > 0 ? [plural(g.gaps, "point non résolu", "points non résolus")] : []),
    ...(g.deduced > 0 ? [`${plural(g.deduced, "lien déduit", "liens déduits")}${check}`] : []),
  ].join(" ; ");

function ByGraph({ toSort }: { toSort: ToSort }) {
  return (
    <>
      {toSort.graphs.map((g) => (
        <div key={g.id} style={text}>
          <span style={{ color: INK }}>{g.name}</span> : {toSortLine(g)}
        </div>
      ))}
    </>
  );
}

function Left({ rows }: { rows: readonly LeftOut[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={text}>Rien ne vous est demandé : ces points tiennent aux limites des lecteurs.</span>
      {rows.map((g) => (
        <div key={g.id} style={text}>
          <span style={{ color: INK }}>{g.name}</span> :{" "}
          {[
            ...(g.gaps + g.deduced > 0 ? [toSortLine(g, "")] : []),
            ...(g.external > 0
              ? [`${plural(g.external, "référence externe", "références externes")} (bibliothèques), normal`]
              : []),
          ].join(" ; ")}
        </div>
      ))}
    </div>
  );
}

/** What the agent settled as needing nobody: its notes are read when the line is opened. */
function Dismissed({ graphs }: { graphs: { id: string; name: string; n: number }[] }) {
  const notes = useLoad(
    async (signal) =>
      Promise.all(
        graphs.map(async (g) => ({
          ...g,
          items: (await call("find_elements", { graph_id: g.id, verdict: "unresolvable", limit: 10 }, { signal }))
            .items,
        })),
      ),
    JSON.stringify(graphs),
  );
  return (
    <Await state={notes}>
      {(all) =>
        all.map((g) => (
          <div key={g.id} style={{ ...text, marginBottom: 6 }}>
            <div style={{ color: INK }}>
              {g.name} : {plural(g.n, "point")}
            </div>
            {g.items.map((e) => (
              <div key={e.id} style={{ fontSize: 12, overflowWrap: "anywhere" }}>
                {e.label}
                {e.verdict?.note ? ` : ${e.verdict.note}` : ""}
              </div>
            ))}
            {g.n > g.items.length && <div style={{ fontSize: 12, color: SECONDARY }}>…</div>}
          </div>
        ))
      }
    </Await>
  );
}

/** What a key that writes no graph reads in place of the request: its agent could not sort either. */
const SORTED_BY = "Tri à faire par une personne qui peut écrire dans le hub.";

/** In these graphs a point the agent cannot settle comes back as a question: it is not set aside. */
const ASKED_BACK: ReadonlySet<string> = new Set(["process", "functional", "initiative"]);

export function WaitingPanel({
  platform,
  waiting: w,
  details,
  left,
  onDecided,
}: {
  platform: string;
  waiting: Waiting;
  details: Loaded<GraphDetails>;
  left: readonly LeftOut[];
  onDecided: () => void;
}) {
  const { me } = useTower();
  const may = me.data === undefined || canDecide(me.data);
  const writes = me.data === undefined || canWrite(me.data);
  const [opened, setOpened] = useState<string | null>(null);
  const sorted = w.questions.length > 0;
  const current = opened ?? w.questions[0]?.id ?? null;
  const dismissed = [...(details.data?.views.values() ?? [])].flatMap((g) => {
    const n = ASKED_BACK.has(g.ontology) ? 0 : (g.counts.unresolvable?.total ?? 0);
    return n > 0 ? [{ id: g.id, name: graphName(g.ontology), n }] : [];
  });
  const total = dismissed.reduce((sum, g) => sum + g.n, 0);
  const nothing = w.grants.length + w.questions.length + w.others.length + w.toSort.graphs.length === 0;
  const request = sortRequest(platform);
  const lots = toSortWords(w.toSort);
  return (
    <section
      aria-label="En attente"
      className="kt-scroll"
      style={{
        height: "100%",
        boxSizing: "border-box",
        padding: "18px 18px 24px",
        display: "flex",
        flexDirection: "column",
        gap: 16,
        borderRadius: 16,
        background: TINT,
      }}
    >
      <Eyebrow>En attente</Eyebrow>
      {nothing && <Empty>Rien n'attend de décision.</Empty>}
      {w.grants.length > 0 && (
        <>
          <div style={title}>{plural(w.grants.length, "accord à donner", "accords à donner")}</div>
          {w.grants.map((r) => (
            <Grant key={r.id} row={r} may={may} onDecided={onDecided} />
          ))}
        </>
      )}
      {sorted && (
        <>
          <div style={title}>{plural(w.questions.length, "question à poser", "questions à poser")}</div>
          {w.questions.map((q) => (
            <Question
              key={q.id}
              q={q}
              open={q.id === current}
              onToggle={() => setOpened(q.id === current ? "" : q.id)}
            />
          ))}
        </>
      )}
      {!sorted && w.toSort.graphs.length > 0 && (
        <>
          <div style={title}>{lots}</div>
          <div style={text}>
            Les lecteurs ont laissé des points ouverts. Un lot réunit ceux d'un même graphe ouverts pour la même raison.{" "}
            {writes ? "Votre agent écarte ceux qui sont normaux et vous rapporte les vraies questions." : SORTED_BY}
          </div>
          {writes && (
            <div style={card}>
              <span style={{ fontSize: 12, color: SECONDARY }}>À demander à votre agent</span>
              <span style={{ ...text, color: INK }}>« {request.split("\n")[0]} »</span>
              <CopyButton text={request} label="Copier la demande" done="Demande copiée" />
              <Fold label="Voir toute la demande">
                {() => <span style={{ ...text, whiteSpace: "pre-line" }}>{request}</span>}
              </Fold>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 12, color: SECONDARY }}>
              {writes ? "Points à trier par votre agent" : "Points à trier"}
            </span>
            <ByGraph toSort={w.toSort} />
          </div>
        </>
      )}
      {total > 0 && (
        <Fold label={`${plural(total, "point écarté", "points écartés")} par votre agent`}>
          {() => <Dismissed graphs={dismissed} />}
        </Fold>
      )}
      {sorted && w.toSort.graphs.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 13, color: INK }}>{lots} :</span>
          <ByGraph toSort={w.toSort} />
          {writes ? (
            <CopyButton text={request} label="Copier la demande" done="Demande copiée" />
          ) : (
            <span style={text}>{SORTED_BY}</span>
          )}
        </div>
      )}
      {left.length > 0 && <Fold label="Autres points non résolus, hors tri">{() => <Left rows={left} />}</Fold>}
      {w.others.length > 0 && (
        <Fold label={plural(w.others.length, "autre point suivi", "autres points suivis")}>
          {() =>
            w.others.map((r) => (
              <div key={r.id} style={{ ...text, marginBottom: 6 }}>
                <span style={{ color: SECONDARY }}>{r.nature}</span> : {r.what}
              </div>
            ))
          }
        </Fold>
      )}
      {w.hidden > 0 && (
        <span style={{ fontSize: 12, color: SECONDARY }}>
          {plural(w.hidden, "autre point n'est pas listé", "autres points ne sont pas listés")} ici.
        </span>
      )}
    </section>
  );
}
