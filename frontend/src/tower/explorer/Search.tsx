// The search of the Explorer: its field in the top row, and the names found, by graph, in the sheet.
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { KanopaiError } from "../../mcp/client.ts";
import { errorTitle } from "../ui/Await.tsx";
import { GhostButton, Row } from "../ui/controls.tsx";
import { SheetHead, SideSheet } from "../ui/panels.tsx";
import { ALERT, BODY, BORDER, INK, SECONDARY, Section } from "../ui/text.tsx";
import { apart, Told } from "./apart.tsx";
import { count, plural } from "./compose.ts";
import { BEST, type Further } from "./reads.ts";
import { FEWEST, type Found, type Group, type Hit } from "./search.ts";
import type { World } from "./world.ts";

export function SearchField({
  words,
  hint,
  onWords,
  onEnter,
  onFocus,
}: {
  words: string;
  hint: string;
  onWords: (words: string) => void;
  onEnter: () => void;
  onFocus: () => void;
}) {
  // the address follows the typing a moment later: the field keeps its own text
  const [text, setText] = useState(words);
  // what was typed and is not in the address yet: when it comes late, the letters typed since are not lost
  const sent = useRef<string[]>([]);
  useEffect(() => {
    const at = sent.current.indexOf(words);
    if (at >= 0) sent.current.splice(0, at + 1);
    else {
      sent.current = [];
      setText(words);
    }
  }, [words]);
  const write = (v: string) => {
    if (v !== words || sent.current.length > 0) sent.current.push(v);
    setText(v);
    onWords(v);
  };
  return (
    <span style={{ position: "relative", flex: "1 1 280px", maxWidth: 420, display: "inline-flex" }}>
      <input
        type="search"
        className="kt-search"
        aria-label="Chercher"
        placeholder={hint}
        value={text}
        onChange={(e) => write(e.target.value)}
        onFocus={onFocus}
        onKeyDown={(e) => {
          if (e.key === "Enter") onEnter();
          if (e.key === "Escape") write("");
        }}
        style={{
          width: "100%",
          boxSizing: "border-box",
          padding: "6px 32px 6px 14px",
          border: `1px solid ${BORDER}`,
          borderRadius: 999,
          fontFamily: "inherit",
          fontSize: 13,
          lineHeight: "16px",
          color: INK,
          background: "#ffffff",
        }}
      />
      {text !== "" && (
        <button
          type="button"
          aria-label="Effacer la recherche"
          title="Effacer la recherche"
          onClick={() => write("")}
          style={{
            position: "absolute",
            right: 5,
            top: 4,
            width: 22,
            height: 22,
            padding: 0,
            border: 0,
            background: "none",
            color: BODY,
            fontSize: 16,
            lineHeight: "20px",
            cursor: "pointer",
          }}
        >
          ×
        </button>
      )}
    </span>
  );
}

/** What is found in the graphs shown. */
export const shownGroups = (found: Found, hidden: ReadonlySet<number>): Found["groups"] =>
  found.groups.filter((g) => !hidden.has(g.graph));

export function SearchResults({
  world,
  words,
  found,
  error,
  onRetry,
  hidden,
  searched,
  within,
  onHit,
  further,
  onMore,
}: {
  world: World;
  words: string;
  found: Found | null;
  error: KanopaiError | null;
  onRetry: () => void;
  hidden: ReadonlySet<number>;
  /** The names of the graphs shown. */
  searched: readonly string[];
  /** The application or the component an element is in; said for the names that several share. */
  within: (id: string) => string;
  onHit: (hit: Hit) => void;
  further: ReadonlyMap<number, Further>;
  onMore: (graph: number) => void;
}) {
  const asked = words.trim();
  const groups = found === null ? [] : shownGroups(found, hidden);
  const total = groups.reduce((s, g) => s + g.total, 0);
  const elsewhere = found === null ? 0 : found.groups.reduce((s, g) => s + g.total, 0) - total;
  return (
    <SideSheet label="Résultats">
      <SheetHead
        eyebrow="Recherche"
        title={<span style={{ overflowWrap: "anywhere" }}>« {asked} »</span>}
        {...(found === null ? {} : { subtitle: plural(total, "nom trouvé", "noms trouvés") })}
      />
      {asked.length < FEWEST ? (
        <Say>Tapez au moins {FEWEST} lettres.</Say>
      ) : error !== null ? (
        <div role="alert" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: ALERT }}>
          <span title={errorTitle(error)}>La recherche n'a pas abouti.</span>
          <GhostButton small onClick={onRetry}>
            Réessayer
          </GhostButton>
        </div>
      ) : found === null ? (
        <Say>Recherche…</Say>
      ) : total === 0 ? (
        <Say>
          {/\s/.test(asked) ? "Aucun nom ne contient tous ces mots" : `Aucun nom ne contient « ${asked} »`}. Cherché
          dans : {searched.join(", ")}.
        </Say>
      ) : (
        groups.map((g) => (
          <Names
            key={g.graph}
            name={world.graphs[g.graph]?.name ?? ""}
            color={world.graphs[g.graph]?.color}
            further={further.get(g.graph) ?? { group: g, shown: BEST, reading: false, error: null }}
            within={within}
            onHit={onHit}
            onMore={() => onMore(g.graph)}
          />
        ))
      )}
      {elsewhere > 0 && <Say>{plural(elsewhere, "autre nom", "autres noms")} dans les graphes masqués.</Say>}
    </SideSheet>
  );
}

const Say = ({ children }: { children: ReactNode }) => (
  <div style={{ padding: "0 10px", fontSize: 12.5, lineHeight: 1.5, color: SECONDARY }}>{children}</div>
);

/** The names found in one graph: the best first, the next ones on demand. */
function Names({
  name,
  color,
  further: { group, shown, reading, error },
  within,
  onHit,
  onMore,
}: {
  name: string;
  color: string | undefined;
  further: Further;
  within: (id: string) => string;
  onHit: (hit: Hit) => void;
  onMore: () => void;
}) {
  const best = group.hits.slice(0, shown);
  const same = new Map<string, number>();
  for (const h of best) same.set(h.name, (same.get(h.name) ?? 0) + 1);
  const places = best.map((h) => h.inside ?? ((same.get(h.name) ?? 0) > 1 ? within(h.id) : ""));
  const where = apart(best.map((h, i) => ({ said: `${h.name}\n${places[i]}\n${h.kind}`, file: h.file, line: h.line })));
  const box = useRef<HTMLDivElement>(null);
  const rest = left(group, shown);
  // the button that is gone had the focus: the first name it brought takes it
  const from = useRef<number | null>(null);
  useEffect(() => {
    if (reading || from.current === null || shown <= from.current) return;
    if (!rest) box.current?.querySelectorAll<HTMLElement>(".kt-row")[from.current]?.focus();
    from.current = null;
  }, [reading, shown, rest]);
  return (
    <div ref={box}>
      <Section label={name} count={count(group.total)}>
        {best.map((h, i) => {
          const place = places[i] as string;
          return (
            <Row
              key={h.id}
              title={h.inside === null ? h.full : `${h.full}, dans ${h.inside}`}
              label={
                <>
                  <span
                    aria-hidden="true"
                    style={{
                      display: "inline-block",
                      width: 9,
                      height: 9,
                      marginRight: 8,
                      borderRadius: "50%",
                      background: color,
                    }}
                  />
                  <Told
                    name={
                      <>
                        {h.name}
                        {place !== "" && <span style={{ color: SECONDARY }}> · {place}</span>}
                      </>
                    }
                    where={where[i]}
                  />
                </>
              }
              right={h.kind}
              onClick={() => onHit(h)}
            />
          );
        })}
        {rest && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 10px", fontSize: 12.5 }}>
            <GhostButton
              small
              aria-label={`${error === null ? "Voir plus" : "Réessayer"} : ${name}`}
              onClick={() => {
                from.current = shown;
                onMore();
              }}
            >
              {reading ? "Lecture…" : error === null ? "Voir plus" : "Réessayer"}
            </GhostButton>
            {error === null ? (
              <span style={{ color: SECONDARY }}>
                {count(best.length)} sur {count(group.total)}
              </span>
            ) : (
              <span role="alert" title={errorTitle(error)} style={{ color: ALERT }}>
                La suite n'a pas pu être lue.
              </span>
            )}
          </div>
        )}
      </Section>
    </div>
  );
}

/** Names are left to show, here or in the hub. */
const left = (g: Group, shown: number): boolean => shown < g.total && (g.hits.length > shown || g.read < g.held);
