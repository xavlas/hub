// The navy column of the catalogue: the ontology and the version shown, its graphs in this hub with the version each
// follows and how far behind it is, then the version's counts and what its description adds, or the chosen type's
// natural key and attributes, or the chosen link's ends and attributes, what is new marked. At rest, under them, the
// example requests this hub can answer, each with « Copier » (docs/AGENTIC-BRIEF.md, the catalogue).

import { useState } from "react";
import type { CatalogEntry, Coverage } from "../api/types.ts";
import { GhostNavyButton } from "../ui/controls.tsx";
import { NavyPanel } from "../ui/panels.tsx";
import { Eyebrow, MONO, NavyTitle, ON_NAVY } from "../ui/text.tsx";
import { statusWord } from "../words.ts";
import type { Selection } from "./SchemaBox.tsx";
import { type AttributeDef, lagOf, marksOf, newSentences, type OntologySchema, type VersionDiff } from "./versions.ts";

export interface GraphHere {
  id: string;
  /** The ontology version the graph follows. */
  version: string;
  coverage: Coverage;
  excludes: string[];
}

const CARD = "#1c2547";
const DARK = "#0e1430";
const NEW_DOT = "#8fbaff";

export function CatalogPanel({
  ontology,
  examples,
  graphs,
  versions,
  view,
}: {
  ontology: string;
  examples: CatalogEntry["examples"];
  graphs: GraphHere[];
  versions: string[];
  view: {
    doc: OntologySchema;
    before: OntologySchema | null;
    diff: VersionDiff;
    compare: boolean;
    selection: Selection | null;
    onClose: () => void;
  } | null;
}) {
  return (
    <NavyPanel label="L'ontologie" style={{ gap: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <Eyebrow navy>L'ontologie</Eyebrow>
        <NavyTitle>
          <span style={{ fontFamily: MONO, overflowWrap: "anywhere" }}>{ontology}</span>
        </NavyTitle>
        {view !== null && (
          <div style={{ fontSize: 12, color: ON_NAVY.mono }}>
            version <span style={{ fontFamily: MONO }}>{view.doc.version}</span> ·{" "}
            <span>{statusWord(view.doc.status)}</span>
          </div>
        )}
      </div>
      <Graphs graphs={graphs} versions={versions} />
      {view !== null &&
        (view.selection?.kind === "type" ? (
          <TypeSheet
            doc={view.doc}
            diff={view.compare ? view.diff : null}
            id={view.selection.id}
            onClose={view.onClose}
          />
        ) : view.selection?.kind === "link" ? (
          <LinkSheet
            doc={view.doc}
            diff={view.compare ? view.diff : null}
            id={view.selection.id}
            onClose={view.onClose}
          />
        ) : (
          <>
            <ThisVersion doc={view.doc} before={view.before} />
            <Examples examples={examples} />
          </>
        ))}
    </NavyPanel>
  );
}

function lagWords(n: number): string {
  return n === 1 ? "une version de retard" : `${n} versions de retard`;
}

function Graphs({ graphs, versions }: { graphs: GraphHere[]; versions: string[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Eyebrow navy>Ses graphes dans ce hub</Eyebrow>
      {graphs.length === 0 && <div style={{ fontSize: 13, color: ON_NAVY.mono }}>aucun graphe ici</div>}
      {graphs.map((g) => {
        const lag = lagOf(g.version, versions);
        return (
          <div
            key={g.id}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: 6,
              padding: "10px 12px",
              borderRadius: 10,
              background: CARD,
            }}
          >
            <span style={{ fontFamily: MONO, fontSize: 12, color: "#ffffff", overflowWrap: "anywhere" }}>{g.id}</span>
            <span style={{ fontSize: 12, color: ON_NAVY.mono }}>
              suit <span style={{ fontFamily: MONO }}>{g.version}</span>
              {lag === 0 && " · la dernière"}
              {lag !== null && lag > 0 && (
                <>
                  {" · "}
                  <span style={{ color: ON_NAVY.hypothesis }}>{lagWords(lag)}</span>
                </>
              )}
              {lag === null && (
                <>
                  {" · "}
                  <span style={{ color: ON_NAVY.hypothesis }}>version absente du catalogue</span>
                </>
              )}
            </span>
            {g.coverage === "partial" && g.excludes.length > 0 && (
              // the readers' exclusions can fill a page: two lines here, the whole text on hover
              <span
                title={g.excludes.join(" ; ")}
                style={{
                  fontSize: 12,
                  lineHeight: 1.45,
                  color: ON_NAVY.eyebrow,
                  display: "-webkit-box",
                  WebkitBoxOrient: "vertical",
                  WebkitLineClamp: 2,
                  overflow: "hidden",
                }}
              >
                partiel, exclut : {g.excludes.join(" ; ")}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Tile({ n, label }: { n: number; label: string }) {
  return (
    <div style={{ padding: 12, borderRadius: 12, background: CARD }}>
      <div style={{ fontSize: 28, fontWeight: 300, lineHeight: 1, color: "#ffffff" }}>{n}</div>
      <div style={{ marginTop: 6, fontSize: 12, color: ON_NAVY.mono }}>{label}</div>
    </div>
  );
}

function ThisVersion({ doc, before }: { doc: OntologySchema; before: OntologySchema | null }) {
  const attributes =
    doc.types.reduce((a, t) => a + t.attributes.length, 0) + doc.links.reduce((a, l) => a + l.attributes.length, 0);
  const adds = newSentences(before?.description ?? null, doc.description, doc.version);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <Eyebrow navy>Cette version</Eyebrow>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
        <Tile n={doc.types.length} label={doc.types.length > 1 ? "types" : "type"} />
        <Tile n={doc.links.length} label={doc.links.length > 1 ? "liens" : "lien"} />
        <Tile n={attributes} label={attributes > 1 ? "attributs" : "attribut"} />
      </div>
      {(doc.types.length > 0 || doc.links.length > 0) && (
        <div style={{ fontSize: 12, lineHeight: 1.5, color: ON_NAVY.eyebrow }}>
          Cliquer un type ou un nom de lien du schéma pour lire ses attributs.
        </div>
      )}
      {/* Keyed by its text: another version starts closed. */}
      <DescriptionAdds key={adds.join("\n")} sentences={adds} />
    </div>
  );
}

/**
 * What the version's description says that the previous one did not, quoted as written: in English, so closed. The
 * sentences above it already say in French what the version changes.
 */
function DescriptionAdds({ sentences }: { sentences: string[] }) {
  const [open, setOpen] = useState(false);
  if (sentences.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{
          alignSelf: "flex-start",
          padding: 0,
          border: 0,
          background: "transparent",
          fontSize: 12,
          color: NEW_DOT,
          cursor: "pointer",
        }}
      >
        {open ? "Fermer la description" : "Lire ce que sa description ajoute (en anglais)"}
      </button>
      {open && (
        <div
          lang="en"
          style={{ fontSize: 12.5, lineHeight: "19px", fontStyle: "italic", fontWeight: 300, color: ON_NAVY.text }}
        >
          {sentences.map((x) => `« ${x} »`).join(" ")}
        </div>
      )}
    </div>
  );
}

function SheetTop({
  label,
  name,
  isNew,
  onClose,
}: {
  label: string;
  name: string;
  isNew: boolean;
  onClose: () => void;
}) {
  return (
    <>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <Eyebrow navy>{label}</Eyebrow>
        <button
          type="button"
          className="kt-ghost-navy"
          onClick={onClose}
          style={{
            padding: "2px 10px",
            borderRadius: 999,
            border: "1px solid #2f3a66",
            background: "transparent",
            fontFamily: "inherit",
            fontSize: 12,
            lineHeight: "16px",
            color: ON_NAVY.text,
            cursor: "pointer",
          }}
        >
          fermer
        </button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontFamily: MONO, fontSize: 15, color: "#ffffff", overflowWrap: "anywhere" }}>{name}</span>
        {isNew && (
          <span
            style={{
              padding: "1px 8px",
              borderRadius: 999,
              background: "#0058ab",
              fontSize: 11,
              lineHeight: "16px",
              color: "#ffffff",
            }}
          >
            nouveau
          </span>
        )}
      </div>
    </>
  );
}

function Dot({ label = "nouveau" }: { label?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      style={{ width: 6, height: 6, flex: "none", borderRadius: "50%", background: NEW_DOT }}
    />
  );
}

/** One attribute: a dot when new or modified, its type (an enum: how many values), « requis », and what changed under it. */
function AttributeRow({ a, isNew, change }: { a: AttributeDef; isNew: boolean; change: string | null }) {
  const type = a.values !== null ? `${a.values.length} valeurs` : a.type;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <div
        style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: MONO, fontSize: 11.5, lineHeight: "18px" }}
      >
        {isNew && <Dot />}
        {!isNew && change !== null && <Dot label="modifié" />}
        <span style={{ flex: 1, minWidth: 0, color: ON_NAVY.text, overflowWrap: "anywhere" }}>
          {a.name}
          {!isNew && change !== null && (
            <span style={{ marginLeft: 6, fontFamily: "Ubuntu, sans-serif", fontSize: 11, color: NEW_DOT }}>
              modifié
            </span>
          )}
        </span>
        <span style={{ color: ON_NAVY.eyebrow }}>{type}</span>
        {a.required && (
          <span style={{ fontFamily: "Ubuntu, sans-serif", fontSize: 11, color: ON_NAVY.mono }}>requis</span>
        )}
      </div>
      {change !== null && <div style={{ fontSize: 11.5, lineHeight: "15px", color: NEW_DOT }}>{change}</div>}
    </div>
  );
}

function changeOf(diff: VersionDiff | null, owner: string, attribute: string): string | null {
  if (diff === null || diff.first) return null;
  const words: string[] = [];
  const v = diff.values[`${owner}.${attribute}`];
  if (v !== undefined && v.added.length > 0) words.push(`accepte ${v.added.join(", ")}`);
  if (v !== undefined && v.removed.length > 0) words.push(`n'accepte plus ${v.removed.join(", ")}`);
  const r = diff.required[`${owner}.${attribute}`];
  if (r !== undefined) words.push(r ? "devient requis" : "devient facultatif");
  return words.length === 0 ? null : words.join(" ; ");
}

function TypeSheet({
  doc,
  diff,
  id,
  onClose,
}: {
  doc: OntologySchema;
  diff: VersionDiff | null;
  id: string;
  onClose: () => void;
}) {
  const t = doc.types.find((x) => x.name === id);
  if (t === undefined) return null;
  const marks = marksOf(diff);
  const added = marks.added.get(id) ?? [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <SheetTop label="Type" name={id} isNew={marks.newTypes.has(id)} onClose={onClose} />
      {t.key !== null && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 11, color: ON_NAVY.eyebrow }}>
            clé naturelle
            {diff?.keys.includes(id) && <span style={{ color: NEW_DOT }}> · modifiée</span>}
          </span>
          <span
            style={{
              padding: "4px 6px",
              borderRadius: 4,
              background: DARK,
              fontFamily: MONO,
              fontSize: 11,
              lineHeight: "15px",
              color: ON_NAVY.mono,
              overflowWrap: "anywhere",
            }}
          >
            {t.key}
          </span>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <div
          style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, paddingBottom: 3 }}
        >
          <span style={{ fontSize: 11, color: ON_NAVY.eyebrow }}>attributs</span>
          <span style={{ fontSize: 12, color: ON_NAVY.eyebrow }}>{t.attributes.length}</span>
        </div>
        {t.attributes.map((a) => (
          <AttributeRow key={a.name} a={a} isNew={added.includes(a.name)} change={changeOf(diff, id, a.name)} />
        ))}
      </div>
    </div>
  );
}

function Ends({ label, ends, fresh }: { label: string; ends: string[]; fresh: string[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 11, color: ON_NAVY.eyebrow }}>{label}</span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {ends.map((e) => (
          <span
            key={e}
            style={{
              padding: "2px 6px",
              borderRadius: 4,
              background: DARK,
              fontFamily: MONO,
              fontSize: 11,
              lineHeight: "15px",
              color: ON_NAVY.mono,
              overflowWrap: "anywhere",
            }}
          >
            {e}
            {fresh.includes(e) && <span style={{ color: NEW_DOT }}> +</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

function LinkSheet({
  doc,
  diff,
  id,
  onClose,
}: {
  doc: OntologySchema;
  diff: VersionDiff | null;
  id: string;
  onClose: () => void;
}) {
  const l = doc.links.find((x) => x.name === id);
  if (l === undefined) return null;
  const marks = marksOf(diff);
  const added = marks.added.get(id) ?? [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <SheetTop label="Lien" name={id} isNew={marks.newLinks.has(id)} onClose={onClose} />
      <span style={{ fontSize: 12, color: ON_NAVY.mono }}>
        classe <span style={{ fontFamily: MONO }}>{l.class}</span>
      </span>
      <Ends label="depuis" ends={l.sources} fresh={diff?.sources[id]?.added ?? []} />
      <Ends label="vers" ends={l.targets} fresh={diff?.targets[id]?.added ?? []} />
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <span style={{ fontSize: 11, color: ON_NAVY.eyebrow, paddingBottom: 3 }}>attributs</span>
        {l.attributes.map((a) => (
          <AttributeRow key={a.name} a={a} isNew={added.includes(a.name)} change={changeOf(diff, id, a.name)} />
        ))}
        {l.attributes.length === 0 && <span style={{ fontSize: 12, color: ON_NAVY.mono }}>aucun</span>}
      </div>
    </div>
  );
}

type Copied = { index: number; ok: boolean } | null;

/** The requests to ask the agent; one this hub cannot answer is greyed, with the ontologies it lacks graphs of. */
function Examples({ examples }: { examples: CatalogEntry["examples"] }) {
  const [copied, setCopied] = useState<Copied>(null);
  if (examples.length === 0) return null;
  const copy = async (index: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied({ index, ok: true });
    } catch {
      setCopied({ index, ok: false });
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Eyebrow navy>À demander à l'agent</Eyebrow>
      {examples.map((x, i) => (
        <div
          key={x.request}
          style={{
            display: "flex",
            // the copy control stands on the first line of the request
            alignItems: "flex-start",
            gap: 10,
            padding: "7px 10px 7px 12px",
            borderRadius: 10,
            background: CARD,
          }}
        >
          <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 13, lineHeight: "18px", color: x.answerable ? ON_NAVY.text : "#6b7590" }}>
              {x.request}
            </span>
            {!x.answerable && (
              <span style={{ fontSize: 11, color: ON_NAVY.eyebrow }}>
                sans graphe ici : <span style={{ fontFamily: MONO }}>{x.missing.join(", ")}</span>
              </span>
            )}
          </span>
          {x.answerable && (
            <GhostNavyButton
              pinned={false}
              onClick={() => void copy(i, x.request)}
              style={{ flex: "none", padding: "1px 10px", fontSize: 12 }}
            >
              {copied?.index === i ? (copied.ok ? "Copié" : "Non copié") : "Copier"}
            </GhostNavyButton>
          )}
        </div>
      ))}
    </div>
  );
}
