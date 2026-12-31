// The white sheet at the right of the Explorer: the platform when nothing is chosen, else the chosen circle, element,
// member, line, list or unresolved names. Hovering a row lights its circle; every row is a button.
import { Fragment, type ReactNode, useMemo, useState } from "react";
import { GhostButton, Row } from "../ui/controls.tsx";
import { type GaugeItem, Gauges } from "../ui/Gauges.tsx";
import { SheetHead, SideSheet, SourceChips } from "../ui/panels.tsx";
import { ALERT, BODY, BORDER, Eyebrow, HYPOTHESIS, INK, Mono, SECONDARY, Section } from "../ui/text.tsx";
import { CALLS_ONLY, CITED, DATABASE_CODE, freshness, kindWord, linkWord, number, since } from "../words.ts";
import { apart, Told, told } from "./apart.tsx";
import { type Composition, count, plural } from "./compose.ts";
import { CODE, DATABASE, elementKind, elementKinds, heldWord, isPath, relationWord } from "./graphs.ts";
import { type Edge, edgesBetween, floorRows, kindOf, type Links, visible } from "./level.ts";
import type { Library } from "./model.ts";
import { type Atlas, type Contents, isLarge, type Place } from "./places.ts";
import {
  first,
  isLink,
  type MemberThread,
  NO_SURE_LINK,
  type Packet,
  type Relation,
  relationsOf,
  SHARED,
  SHARED_WHY,
  sharedRelations,
} from "./thread.ts";
import type { World, WorldLink } from "./world.ts";

/** What view:parts_status says of an application: its technologies and the references it leaves unresolved. */
export interface PartStatus {
  technologies: string[];
  gaps: number;
}

export type Chosen =
  | { kind: "none" }
  | { kind: "place"; place: Place }
  | { kind: "list"; title: string; eyebrow: string; places: readonly Place[] }
  | { kind: "line"; edge: Edge; source: Place; target: Place }
  | { kind: "ghost"; of: Place; count: number; names: string[] };

export interface SheetProps {
  chosen: Chosen;
  atlas: Atlas;
  drawing: Composition;
  /** The opened places. */
  path: readonly Place[];
  links: Links;
  allLinks: readonly WorldLink[];
  /** Why the links are not all there: names are kept then, and no number that counts links is said. */
  missing: string | null;
  platform: string;
  codeReadAt: string | null;
  status: ReadonlyMap<string, PartStatus>;
  partial: ReadonlySet<string>;
  libraries: readonly Library[];
  external: readonly string[];
  notDrawn: string | null;
  members: ReadonlyMap<string, Contents>;
  membersFailed: boolean;
  hidden: ReadonlySet<number>;
  /** The links of the member looked at; null while they are read. */
  member: { thread: MemberThread | null; failed: boolean; retry: () => void };
  /** Some links are left out by the chips or by Certitude. */
  filtered: boolean;
  /** « Le fil » is on screen: the sheet is that of its centre. */
  threading: boolean;
  /** How far the thread goes: what it meets for sure is not in doubt here either. */
  steps: number;
  /** « Tout voir » is on screen. */
  everything: boolean;
  /** Back to the names found, when a search is on. */
  onResults: (() => void) | null;
  onThread: (id: string) => void;
  /** Lists the neighbours of a packet. */
  onPacket: (p: Packet) => void;
  /** The links between applications, of a hub that holds several. */
  apps: readonly Edge[];
  onChoose: (id: string) => void;
  onOpen: (id: string) => void;
  /** Opens the place that holds an element or a member, and chooses it. */
  onFind: (id: string) => void;
  onList: (title: string, eyebrow: string, places: readonly Place[]) => void;
  onHover: (id: string | null) => void;
  onOnly: (graph: number) => void;
  onLoops: () => void;
  onHypotheses: () => void;
}

const ROWS = 8;
const LINKS_SHOWN = 60;
const LIST_MAX = 200;
/** The eyebrow of a list made from links: as long as some are missing, it is not all there. */
export const LINKS = "Liens";

const Line = ({ children }: { children: ReactNode }) => (
  <div style={{ marginTop: -6, fontSize: 13, lineHeight: 1.5, color: BODY }}>{children}</div>
);
const Quiet = ({ children }: { children: ReactNode }) => (
  <div style={{ padding: "0 10px", fontSize: 12, lineHeight: 1.45, color: SECONDARY }}>{children}</div>
);
const Dot = ({ color }: { color: string }) => (
  <span
    aria-hidden="true"
    style={{ display: "inline-block", width: 9, height: 9, marginRight: 8, borderRadius: "50%", background: color }}
  />
);

function Hover({ id, onHover, children }: { id: string; onHover: (id: string | null) => void; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hovering a row only lights its circle; the row is the button
    <div onMouseEnter={() => onHover(id)} onMouseLeave={() => onHover(null)}>
      {children}
    </div>
  );
}

const source = (file: string | null, line: number | null): string[] =>
  file === null ? [] : [`${file.split("/").pop() ?? file}${line === null ? "" : `:${line}`}`];

function Source({ file, line }: { file: string | null; line: number | null }) {
  if (file === null) return null;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Eyebrow>Source</Eyebrow>
      <div title={file}>
        <SourceChips sources={source(file, line)} />
      </div>
    </section>
  );
}

/** `alone` when no number stands before it. */
export const sureness = (hypotheses: number, confirmed: number, count: number, alone = false): ReactNode =>
  hypotheses === count ? (
    <span style={{ color: HYPOTHESIS }}>{alone ? "" : " · "}hypothèse</span>
  ) : confirmed === count ? (
    `${alone ? "" : " · "}confirmé`
  ) : null;

/** The circles a place needs, or is needed by, the most linked first. */
interface Near {
  id: string;
  name: string;
  edge: Edge;
}

/** The circles of one level and their links. */
type Level = Pick<Composition, "circles" | "edges" | "places">;

function nearOf(drawing: Level, id: string): { deps: Near[]; users: Near[] } {
  const name = (x: string) => drawing.places.get(x)?.name ?? x;
  const order = (a: Near, b: Near) => b.edge.count - a.edge.count || (a.name < b.name ? -1 : 1);
  return {
    deps: drawing.edges
      .filter((e) => e.source === id && e.target !== id)
      .map((edge) => ({ id: edge.target, name: name(edge.target), edge }))
      .sort(order),
    users: drawing.edges
      .filter((e) => e.target === id && e.source !== id)
      .map((edge) => ({ id: edge.source, name: name(edge.source), edge }))
      .sort(order),
  };
}

/** Where the rows of one list come from, for those that read the same. */
const tell = (atlas: Atlas, places: readonly (Place | undefined)[], said: (i: number) => string) =>
  apart(
    places.map((p, i) => {
      const e = p?.kind === "element" ? atlas.world.elements[p.items[0] as number] : undefined;
      const at = e ?? p?.member ?? { file: p?.file ?? p?.folder ?? null, line: p?.line ?? null };
      return { said: said(i), file: at.file, line: at.line };
    }),
  );

function NearRows({ label, rows, props }: { label: string; rows: readonly Near[]; props: SheetProps }) {
  if (rows.length === 0) return null;
  const shown = rows.slice(0, ROWS);
  const where = tell(
    props.atlas,
    shown.map((n) => props.drawing.places.get(n.id)),
    (i) => shown[i]?.name ?? "",
  );
  return (
    <Section label={label} {...(props.missing === null ? { count: rows.length } : {})}>
      {shown.map((n, i) => (
        <Hover key={n.id} id={n.id} onHover={props.onHover}>
          <Row
            label={<Told name={n.name} where={where[i]} />}
            title={n.name}
            mono={!isLarge(props.drawing.places.get(n.id) ?? props.atlas.hub)}
            right={
              <span style={{ fontSize: 12, color: SECONDARY, whiteSpace: "nowrap" }}>
                {n.id.startsWith("app:") || n.id.startsWith("ext:")
                  ? [...new Set(n.edge.kinds.map(linkWord))].slice(0, 2).join(" · ")
                  : props.missing === null && plural(n.edge.count, "lien")}
                {props.missing === null && sureness(n.edge.hypotheses, n.edge.confirmed, n.edge.count)}
              </span>
            }
            onClick={() => props.onChoose(n.id)}
          />
        </Hover>
      ))}
      {rows.length > ROWS && (
        <Row
          mono={false}
          label={props.missing === null ? `Voir les ${rows.length}` : "Voir les autres"}
          onClick={() =>
            props.onList(
              label,
              LINKS,
              rows.flatMap((n) => props.drawing.places.get(n.id) ?? []),
            )
          }
        />
      )}
    </Section>
  );
}

/** « Les résultats », then what one does with an element or a member. */
function Actions({ props, id, drawn }: { props: SheetProps; id: string; drawn: boolean }) {
  const opened = props.path.at(-1)?.id === id;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {!props.threading && (
        <GhostButton small onClick={() => props.onThread(id)}>
          Suivre le fil
        </GhostButton>
      )}
      {!props.threading && !opened && id.startsWith("el:") && (
        <GhostButton small onClick={() => props.onOpen(id)}>
          Ouvrir
        </GhostButton>
      )}
      {(props.threading || props.everything || (!drawn && !opened)) && (
        <GhostButton small onClick={() => props.onFind(id)}>
          Montrer sur la carte
        </GhostButton>
      )}
    </div>
  );
}

const NO_LINK = "Le hub ne lui voit aucun lien. À relier, ou à laisser seul.";
const NO_LINK_KEPT = "Aucun lien avec les graphes et la certitude choisis.";

export function ExplorerSheet(props: SheetProps) {
  const { chosen } = props;
  if (chosen.kind === "none")
    return (
      <SideSheet label="Fiche" key="platform">
        <Platform {...props} />
      </SideSheet>
    );
  if (chosen.kind === "list")
    return (
      <SideSheet label="Fiche" key={`list:${chosen.title}`}>
        <SheetHead
          eyebrow={chosen.eyebrow}
          title={chosen.title}
          {...(chosen.eyebrow === LINKS && props.missing !== null
            ? {}
            : { subtitle: plural(chosen.places.length, "élément") })}
        />
        {chosen.eyebrow === LINKS && props.missing !== null && <Quiet>{props.missing}</Quiet>}
        <List places={chosen.places} props={props} whole={chosen.eyebrow !== LINKS || props.missing === null} />
      </SideSheet>
    );
  if (chosen.kind === "line")
    return (
      <SideSheet label="Fiche" key={`line:${chosen.edge.source}>${chosen.edge.target}`}>
        <LineBody {...props} edge={chosen.edge} source={chosen.source} target={chosen.target} />
      </SideSheet>
    );
  if (chosen.kind === "ghost")
    return (
      <SideSheet label="Fiche" key={`ghost:${chosen.of.id}`}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <Eyebrow style={{ color: ALERT }}>Non résolu</Eyebrow>
          <div style={{ fontSize: 20, lineHeight: 1.25, color: INK }}>
            {plural(chosen.count, "référence")} sans cible
          </div>
          <div style={{ fontSize: 12, color: SECONDARY }}>nommées dans son code, qu'aucun graphe ne résout</div>
        </div>
        <Section label="Depuis">
          <Row label={chosen.of.name} onClick={() => props.onChoose(chosen.of.id)} />
        </Section>
        {chosen.names.length > 0 && (
          <Section
            label="Noms cherchés"
            count={chosen.names.length < chosen.count ? `les ${chosen.names.length} premiers` : undefined}
          >
            {chosen.names.map((n) => (
              <Row key={n} label={n} title={n} />
            ))}
          </Section>
        )}
      </SideSheet>
    );
  const { place } = chosen;
  const opened = props.path.at(-1)?.id === place.id;
  if (place.others !== undefined)
    return (
      <SideSheet label="Fiche" key={place.id}>
        <SheetHead
          eyebrow={opened ? "Ouverts ici" : "Non dessinés ici"}
          title={place.name.replace(/^\+ /, "")}
          subtitle={opened ? undefined : "Largeur en montre plus."}
        />
        {!opened && place.others.some(isLarge) && (
          <div>
            <GhostButton small onClick={() => props.onOpen(place.id)}>
              Les dessiner
            </GhostButton>
          </div>
        )}
        <List places={place.others} props={props} />
      </SideSheet>
    );
  return (
    <SideSheet label="Fiche" key={place.id}>
      {props.onResults !== null && (
        <div>
          <GhostButton small onClick={props.onResults}>
            ← Les noms trouvés
          </GhostButton>
        </div>
      )}
      {place.member !== undefined ? (
        <MemberBody {...props} place={place} />
      ) : place.kind === "element" ? (
        <ElementBody {...props} place={place} />
      ) : (
        <CircleBody {...props} place={place} />
      )}
    </SideSheet>
  );
}

/** A list with a filter; the first two hundred that match. */
function List({ places, props, whole = true }: { places: readonly Place[]; props: SheetProps; whole?: boolean }) {
  const [asked, setAsked] = useState("");
  const { world } = props.atlas;
  const words = asked.trim().toLowerCase();
  const found = useMemo(
    () => (words === "" ? places : places.filter((p) => p.name.toLowerCase().includes(words))),
    [places, words],
  );
  const shown = useMemo(() => found.slice(0, LIST_MAX), [found]);
  const where = useMemo(() => tell(props.atlas, shown, (i) => shown[i]?.name ?? ""), [props.atlas, shown]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {places.length > ROWS && (
        <input
          type="search"
          aria-label="Filtrer la liste"
          placeholder="Filtrer par nom"
          value={asked}
          onChange={(e) => setAsked(e.target.value)}
          style={{
            padding: "8px 12px",
            border: `1px solid ${BORDER}`,
            borderRadius: 10,
            fontSize: 13,
            color: INK,
            background: "#ffffff",
          }}
        />
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {shown.map((p, i) => (
          <Hover key={p.id} id={p.id} onHover={props.onHover}>
            <Row
              label={<Told name={p.name} where={where[i]} />}
              title={p.name}
              mono={!isLarge(p)}
              right={
                p.kind === "element"
                  ? elementKind(world.elements[p.items[0] as number]?.kind ?? "")
                  : p.member !== undefined
                    ? elementKind(p.member.kind)
                    : p.kind === "member"
                      ? undefined
                      : plural(p.items.length, "élément")
              }
              onClick={() => props.onChoose(p.id)}
            />
          </Hover>
        ))}
        {found.length === 0 && <Quiet>Aucun nom ne contient « {asked.trim()} ».</Quiet>}
        {found.length > LIST_MAX && (
          <Quiet>
            Les {LIST_MAX} premiers{whole && ` sur ${plural(found.length, "nom")}`}. Filtrez pour trouver les autres.
          </Quiet>
        )}
      </div>
    </div>
  );
}

function Platform(props: SheetProps) {
  const { atlas, drawing, links, allLinks, hidden, missing } = props;
  const { world } = atlas;
  const counts = useMemo(() => {
    const n = world.graphs.map(() => 0);
    for (const e of world.elements) n[e.graph] = (n[e.graph] as number) + 1;
    return n;
  }, [world]);
  const total = useMemo(
    () => (missing === null ? allLinks.reduce((s, l) => s + (l.level === "shared" ? 0 : l.count), 0) : 0),
    [allLinks, missing],
  );
  const most = useMemo(() => (missing === null ? mostUsed(drawing) : []), [drawing, missing]);
  const loops = useMemo(
    () => (missing === null ? floorRows(world, drawing.circles, drawing.edges).loops : []),
    [world, drawing, missing],
  );
  const look = useMemo(
    () =>
      missing === null ? toLook(world, allLinks) : { untouched: [], cited: [], missing: [], hypotheses: 0, shared: 0 },
    [world, allLinks, missing],
  );
  const apps = drawing.circles.filter((c) => c.kind === "app").length;
  const name = (id: string) => drawing.places.get(id)?.name ?? id;
  const only = world.graphs.length - hidden.size === 1;
  const shownElements = counts.reduce((s, n, i) => (hidden.has(i) ? s : s + n), 0);
  const shownLinks = links.list.reduce((s, l) => s + l.count, 0);
  const gauges: GaugeItem[] = [
    { value: String(Math.max(1, apps)), label: apps > 1 ? "applications" : "application", ratio: 1 },
    {
      value: number(shownElements),
      label: shownElements > 1 ? "éléments" : "élément",
      ratio: shownElements / Math.max(1, world.elements.length),
    },
    ...(total === 0
      ? []
      : [{ value: number(shownLinks), label: shownLinks > 1 ? "liens" : "lien", ratio: shownLinks / total }]),
    ...(props.codeReadAt === null
      ? []
      : [{ value: null, label: `relu ${since(props.codeReadAt)}`, ratio: freshness(props.codeReadAt) }]),
  ];
  return (
    <>
      <SheetHead eyebrow="Plateforme" title={props.platform} />
      <Gauges
        summary={[
          plural(Math.max(1, apps), "application"),
          plural(world.elements.length, "élément"),
          total === 0 ? null : plural(total, "lien"),
          props.codeReadAt === null ? null : `relu ${since(props.codeReadAt)}`,
        ]
          .filter((x) => x !== null)
          .join(" · ")}
        items={gauges}
      />
      <Section label="Ce qu'elle contient">
        {world.graphs.map((g, i) =>
          (counts[i] as number) === 0 ? null : (
            <Row
              key={g.id}
              mono={false}
              title={only && !hidden.has(i) ? "Montrer tous les graphes" : `Ne garder que : ${g.name}`}
              label={
                <>
                  <Dot color={g.color} />
                  {g.name}
                </>
              }
              right={plural(counts[i] as number, "élément")}
              onClick={() => props.onOnly(i)}
            />
          ),
        )}
      </Section>
      {missing !== null && <Quiet>{missing}</Quiet>}
      {most.length > 0 && (
        <Section label={apps > 1 ? "Les plus utilisées" : "Les plus utilisés"}>
          {most.map((m) => (
            <Hover key={m.id} id={m.id} onHover={props.onHover}>
              <Row
                label={name(m.id)}
                title={name(m.id)}
                mono={apps > 1}
                right={`par ${m.n}`}
                onClick={() => props.onChoose(m.id)}
              />
            </Hover>
          ))}
        </Section>
      )}
      {loops.length > 0 && (
        <Section
          label={loops.length > 1 ? "Boucles" : "Boucle"}
          count={<span style={{ color: ALERT }}>{loops.length}</span>}
        >
          {loops.slice(0, 4).map((l) => (
            <Row
              key={l.join()}
              mono={false}
              title={l.map(name).join(" ⇄ ")}
              label={l.map(name).join(" ⇄ ")}
              right={l.length > 2 ? String(l.length) : undefined}
              onClick={props.onLoops}
            />
          ))}
          {loops.length > 4 && <Quiet>+ {loops.length - 4}</Quiet>}
        </Section>
      )}
      {(look.untouched.length > 0 || look.hypotheses > 0 || look.shared > 0 || look.missing.length > 0) && (
        <Section label="À regarder">
          {look.untouched.length > 0 && (
            <Row
              mono={false}
              label="tables sans accès vu dans le code"
              right={String(look.untouched.length)}
              onClick={() =>
                props.onList("Tables sans accès vu dans le code", "À regarder", look.untouched.map(atlas.element))
              }
            />
          )}
          {look.cited.length > 0 && (
            <Row
              mono={false}
              label="dont citées par du code de la base"
              title="Une procédure, un paquet ou un déclencheur les cite : à vérifier."
              right={String(look.cited.length)}
              onClick={() =>
                props.onList(
                  "Sans accès vu, citées par du code de la base",
                  "À vérifier",
                  look.cited.map(atlas.element),
                )
              }
            />
          )}
          {look.missing.length > 0 && (
            <Row
              mono={false}
              label="nommés, jamais trouvés"
              right={String(look.missing.length)}
              onClick={() => props.onList("Nommés, jamais trouvés", "À regarder", look.missing.map(atlas.element))}
            />
          )}
          {look.hypotheses > 0 && (
            <Row
              mono={false}
              label="liens encore en hypothèse"
              right={count(look.hypotheses)}
              onClick={props.onHypotheses}
            />
          )}
          {look.shared > 0 && (
            <Row
              mono={false}
              label="seulement par un programme partagé"
              title={SHARED_WHY}
              right={count(look.shared)}
            />
          )}
        </Section>
      )}
      {props.external.length > 0 && !atlas.several && (
        <Quiet>
          Échange avec{" "}
          {props.external.map((e, i) => (
            <span key={e}>
              {i > 0 && ", "}
              <Mono style={{ color: INK }}>{e}</Mono>
            </span>
          ))}
        </Quiet>
      )}
      {props.libraries.map((l) => {
        const own = atlas.application(l.slug);
        return (
          <Row
            key={l.slug}
            label={l.slug}
            right={`bibliothèque, ${plural(l.users, "application")}`}
            {...(own === null ? {} : { onClick: () => props.onChoose(own.id) })}
          />
        );
      })}
      {props.notDrawn !== null && (
        <Quiet>
          Non dessinées : <Mono>{props.notDrawn}</Mono>
        </Quiet>
      )}
      {links.list.length < allLinks.length && (
        <Quiet>Les nombres d'éléments et de liens comptent tout, filtres compris.</Quiet>
      )}
    </>
  );
}

export function mostUsed(drawing: Composition, n = 5): { id: string; n: number }[] {
  const users = new Map<string, Set<string>>();
  for (const e of drawing.edges) {
    const s = users.get(e.target) ?? new Set<string>();
    s.add(e.source);
    users.set(e.target, s);
  }
  return [...users]
    .map(([id, s]) => ({ id, n: s.size }))
    .sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : 1))
    .slice(0, n);
}

/** What is worth a look: tables the hub sees no code touch (and those code of the database names), elements named and never found, hypotheses. */
export function toLook(
  world: World,
  links: readonly WorldLink[],
): { untouched: number[]; cited: number[]; missing: number[]; hypotheses: number; shared: number } {
  const isData = (at: number) => world.graphs[world.elements[at]?.graph as number]?.ontology === DATABASE;
  const touched = new Set<number>();
  const named = new Set<number>();
  let [hypotheses, shared] = [0, 0];
  for (const l of links) {
    if (l.level === "hypothesis") hypotheses += l.count;
    if (l.level === "shared") shared += l.count;
    if (isData(l.target) && !isData(l.source)) touched.add(l.target);
    if (l.kind === "references" && DATABASE_CODE.has(world.elements[l.source]?.kind ?? "")) named.add(l.target);
  }
  const by = (a: number, b: number) => ((world.elements[a]?.name ?? "") < (world.elements[b]?.name ?? "") ? -1 : 1);
  // nothing links the code to the database: that is not a fact about the tables
  const untouched =
    touched.size === 0
      ? []
      : world.elements
          .filter((e) => e.kind === "table" && isData(e.at) && !e.gap && !touched.has(e.at))
          .map((e) => e.at)
          .sort(by);
  return {
    untouched,
    cited: untouched.filter((at) => named.has(at)),
    missing: world.elements
      .filter((e) => e.gap)
      .map((e) => e.at)
      .sort(by),
    hypotheses,
    shared,
  };
}

const WHY: Readonly<Record<string, string>> = {
  family: "Des éléments qui se lient surtout entre eux. Une piste à discuter, pas un découpage déclaré.",
  "Socle technique":
    "Utilisés par beaucoup d'autres, sans accès vu à une table : mis à part pour que les familles se voient.",
  "Objets métier partagés":
    "Utilisés par beaucoup d'autres, et ils touchent des tables : mis à part pour que les familles se voient.",
  "Socle commun": "Utilisés par beaucoup d'autres : mis à part pour que les familles se voient.",
};

const SharedHead = () => (
  <div title={SHARED_WHY} style={{ fontSize: 13, lineHeight: 1.45, color: HYPOTHESIS }}>
    {SHARED}
  </div>
);

function CircleBody(props: SheetProps & { place: Place }) {
  const { place, atlas, drawing, path } = props;
  const [allPaths, setAllPaths] = useState(false);
  const { world } = atlas;
  const graph = place.graph === null ? null : world.graphs[place.graph];
  const opened = path.at(-1)?.id === place.id;
  // an opened place, or one of the path, is read among the circles of the level above it
  const step = path.findIndex((p) => p.id === place.id);
  const level = useMemo((): Level => {
    if (step < 0) return drawing;
    const above = step === 0 ? atlas.hub : (path[step - 1] as Place);
    const circles = visible(world, atlas.contents(above), props.hidden);
    if (!circles.some((c) => c.id === place.id)) return { circles: [], edges: [], places: new Map() };
    return {
      circles,
      edges: step === 0 && atlas.several ? [...props.apps] : edgesBetween(world, props.links, circles),
      places: new Map(circles.map((c) => [c.id, c])),
    };
  }, [step, drawing, atlas, path, place, world, props.hidden, props.apps, props.links]);
  const { deps, users } = nearOf(level, place.id);
  const kinds = useMemo(() => {
    const n = new Map<string, number>();
    let members = 0;
    for (const at of place.items) {
      const e = world.elements[at];
      if (e === undefined) continue;
      n.set(e.kind, (n.get(e.kind) ?? 0) + 1);
      members += e.members;
    }
    return { list: [...n].sort((a, b) => b[1] - a[1]), members };
  }, [place, world]);
  const levels = useMemo(
    () =>
      props.missing !== null || level.circles.length > 400
        ? null
        : floorRows(world, level.circles, level.edges, props.partial),
    [world, level, props.partial, props.missing],
  );
  const loop = levels?.loops.find((l) => l.includes(place.id)) ?? null;
  const floor = levels?.levelOf.get(place.id);
  const status = place.kind === "app" ? props.status.get(place.name) : undefined;
  const inLevel = level.places.has(place.id);
  const kind =
    place.kind === "app"
      ? place.appKind === "library"
        ? "Bibliothèque"
        : "Application"
      : place.kind === "external"
        ? "Système externe"
        : ({
            component: "Composant",
            graph: "Graphe",
            folder: "Dossier",
            kind: "Genre",
            schema: "Schéma",
            family: "Famille",
            base: "Socle",
          }[place.kind as string] ?? kindOf(world, place));
  const why = WHY[place.kind] ?? WHY[place.name.replace(/ \(.*\)$/, "")];
  return (
    <>
      <SheetHead
        eyebrow={graph === null || graph === undefined || graph.name === place.name ? kind : `${kind} · ${graph.name}`}
        title={<span style={{ overflowWrap: "anywhere" }}>{place.name}</span>}
        subtitle={
          place.kind === "app" || place.kind === "external"
            ? [kindWord(place.appKind ?? ""), ...(status?.technologies ?? [])].join(" · ")
            : place.app !== null
              ? `dans ${place.app}`
              : undefined
        }
      />
      {why !== undefined && <Line>{why}</Line>}
      <Line>
        {inLevel && props.missing === null && (
          <>
            dépend de {deps.length} · utilisé{place.kind === "app" ? "e" : ""} par {users.length}
            {floor !== undefined && ` · étage ${floor}`}
          </>
        )}
        {props.missing}
        {props.partial.has(place.id) && <span style={{ color: "#b4233a" }}> · lue en partie</span>}
        {loop !== null && <span style={{ color: ALERT }}> · dans une boucle de {loop.length}</span>}
      </Line>
      {place.items.length > 0 && (
        <div style={{ display: "flex", gap: 8 }}>
          {!opened && (
            <GhostButton small onClick={() => props.onOpen(place.id)}>
              Ouvrir
            </GhostButton>
          )}
          <GhostButton
            small
            onClick={() => props.onList(place.name, "Tout ce qu'il contient", place.items.map(atlas.element))}
          >
            Tout lister
          </GhostButton>
        </div>
      )}
      {kinds.list.length > 0 && (
        <Section label="Contient" count={plural(place.items.length, "élément")}>
          {kinds.list.slice(0, ROWS).map(([k, n]) => (
            <Row
              key={k}
              mono={false}
              label={elementKinds(k)}
              right={count(n)}
              onClick={() =>
                props.onList(
                  `${elementKinds(k)} de ${place.name}`,
                  kind,
                  place.items.filter((at) => world.elements[at]?.kind === k).map(atlas.element),
                )
              }
            />
          ))}
          {kinds.members > 0 && (
            <Quiet>
              {plural(kinds.members, "membre")} :{" "}
              {graph?.ontology === CODE ? "méthodes et champs" : "ce que ces éléments contiennent"}.
            </Quiet>
          )}
        </Section>
      )}
      <NearRows label="Dépend de" rows={deps} props={props} />
      <NearRows label={place.kind === "app" ? "Utilisée par" : "Utilisé par"} rows={users} props={props} />
      {status !== undefined && status.gaps > 0 && (
        <Section label="Non résolu" count={<span style={{ color: ALERT }}>{status.gaps}</span>}>
          <Row
            mono={false}
            label={`${plural(status.gaps, "référence")} sans cible`}
            onClick={() => props.onChoose(`gap:${place.id}`)}
          />
        </Section>
      )}
      {place.component !== undefined && (
        <Section label={place.component.paths.length > 1 ? "Chemins" : "Chemin"} count={place.component.paths.length}>
          {place.component.paths.slice(0, allPaths ? undefined : 5).map((x) => (
            <Row key={x} label={x || "."} title={x} />
          ))}
          {!allPaths && place.component.paths.length > 5 && (
            <Row mono={false} label={`Voir les ${place.component.paths.length}`} onClick={() => setAllPaths(true)} />
          )}
        </Section>
      )}
      {place.folder !== undefined && place.folder !== "" && (
        <Section label="Chemin">
          <Row label={place.folder} title={place.folder} />
        </Section>
      )}
      {place.component?.document != null && (
        <Section label="Document">
          <Quiet>{place.component.document}</Quiet>
        </Section>
      )}
    </>
  );
}

function ElementBody(props: SheetProps & { place: Place }) {
  const { place, atlas, links, members, drawing } = props;
  const { world } = atlas;
  const at = place.items[0] as number;
  const e = world.elements[at] as World["elements"][number];
  const { out, into } = useMemo(() => relationsOf(links.list, at), [links, at]);
  const shared = useMemo(
    () => (props.missing === null ? sharedRelations(links, at, props.steps) : []),
    [links, at, props.missing, props.steps],
  );
  const above = useMemo(() => atlas.pathTo(at).slice(0, -1), [atlas, at]);
  const absent = useMemo(() => {
    if (e.kind !== "table" || props.missing !== null) return null;
    const look = toLook(world, props.allLinks);
    return look.untouched.includes(at) ? { cited: look.cited.includes(at) } : null;
  }, [world, props.allLinks, props.missing, e, at]);
  const own = members.get(place.id);
  const drawn =
    drawing.board.at.has(place.id) || drawing.discs.some((d) => d.inner?.some((i) => i.place.id === place.id));
  const section = (r: Relation, side: string) => {
    const shown = r.rows.slice(0, ROWS);
    const where = tell(
      atlas,
      shown.map((x) => atlas.element(x.at)),
      (i) => world.elements[shown[i]?.at ?? -1]?.name ?? "",
    );
    return (
      <Section key={`${side}${r.key}`} label={r.word} {...(props.missing === null ? { count: r.rows.length } : {})}>
        {shown.map((x, i) => (
          <Hover key={x.at} id={atlas.element(x.at).id} onHover={props.onHover}>
            <Row
              label={
                <>
                  <Dot color={world.graphs[world.elements[x.at]?.graph as number]?.color ?? BODY} />
                  <Told name={world.elements[x.at]?.name} where={where[i]} />
                </>
              }
              title={world.elements[x.at]?.full ?? ""}
              {...(props.missing === null || props.threading
                ? {
                    right: (
                      <span style={{ fontSize: 12, color: SECONDARY, whiteSpace: "nowrap" }}>
                        {props.missing === null && count(x.count)}
                        {sureness(x.hypotheses, x.confirmed, x.count, props.missing !== null)}
                      </span>
                    ),
                  }
                : {})}
              onClick={() => props.onChoose(atlas.element(x.at).id)}
            />
          </Hover>
        ))}
        {r.rows.length > ROWS && (
          <Row
            mono={false}
            label={props.missing === null ? `Voir les ${r.rows.length}` : "Voir les autres"}
            onClick={() =>
              props.onList(
                `${e.name} : ${r.word}`,
                LINKS,
                r.rows.map((x) => atlas.element(x.at)),
              )
            }
          />
        )}
      </Section>
    );
  };
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <Eyebrow>
          {elementKind(e.kind)} · {world.graphs[e.graph]?.name}
        </Eyebrow>
        <Mono style={{ fontSize: 19, lineHeight: 1.25, color: INK, overflowWrap: "anywhere" }}>{e.name}</Mono>
        {above.length > 0 && (
          <div style={{ fontSize: 12, color: SECONDARY }}>dans {above.map((p) => p.name).join(" › ")}</div>
        )}
        {e.gap && <div style={{ fontSize: 12, color: ALERT }}>Nommé, jamais trouvé : sa source manque au hub.</div>}
      </div>
      <Line>
        {props.missing ??
          ((links.degree[at] ?? 0) > 0
            ? plural(links.degree[at] as number, "élément lié", "éléments liés")
            : props.filtered
              ? NO_LINK_KEPT
              : shared.length > 0
                ? NO_SURE_LINK
                : NO_LINK)}
        {props.missing === null && e.members > 0 && (links.degree[at] ?? 0) > 0 && (
          <>. Ses liens comptent ceux {heldWord(world.graphs[e.graph]?.ontology ?? "", e.kind)}.</>
        )}
      </Line>
      {!props.threading && [...out, ...into, ...shared].some((r) => isPath(r.word)) && <Line>{CALLS_ONLY}</Line>}
      {absent !== null && <Line>Le hub ne voit aucun code y accéder.{absent.cited && ` ${CITED}`}</Line>}
      <Actions props={props} id={place.id} drawn={drawn} />
      {/* what changes it comes first, as in the thread */}
      {[...out.map((r) => [r, "out:"] as const), ...into.map((r) => [r, "into:"] as const)]
        .sort(([a], [b]) => first(a.word) - first(b.word))
        .map(([r, side]) => section(r, side))}
      {shared.length > 0 && <SharedHead />}
      {shared.map((r) => section(r, "shared:"))}
      {own === undefined ? (
        <Quiet>{props.membersFailed ? "Ses membres n'ont pas pu être lus." : "Lecture de ses membres…"}</Quiet>
      ) : (
        <>
          {own.unresolved > 0 && (
            <Section label="Non résolu" count={<span style={{ color: ALERT }}>{own.unresolved}</span>}>
              <Row
                mono={false}
                label={`${plural(own.unresolved, "référence")} sans cible`}
                onClick={() => props.onChoose(`gap:${place.id}`)}
              />
            </Section>
          )}
          {own.members.length > 0 && (
            <Section label="Membres" count={own.total}>
              {told(own.members.slice(0, 12)).map(([m, where]) => (
                <Row
                  key={m.key}
                  label={<Told name={m.name} where={where} />}
                  title={m.name}
                  right={elementKind(m.kind)}
                  onClick={() => props.onChoose(`mem:${place.id}|${m.key}`)}
                />
              ))}
              {own.members.length > 12 && (
                <Row
                  mono={false}
                  label={
                    own.total > own.members.length
                      ? `Voir les ${own.members.length} premiers`
                      : `Voir les ${own.members.length}`
                  }
                  onClick={() =>
                    props.onList(
                      `Membres de ${e.name}`,
                      own.total > own.members.length
                        ? `${elementKind(e.kind)} · les ${own.members.length} premiers sur ${count(own.total)}, les plus liés d'abord`
                        : elementKind(e.kind),
                      own.members.map(
                        (m): Place => ({
                          id: `mem:${place.id}|${m.key}`,
                          kind: "member",
                          name: m.name,
                          graph: e.graph,
                          items: [],
                          app: e.part,
                          member: m,
                        }),
                      ),
                    )
                  }
                />
              )}
            </Section>
          )}
        </>
      )}
      <Source file={e.file} line={e.line} />
    </>
  );
}

function MemberBody(props: SheetProps & { place: Place }) {
  const { place, atlas, drawing } = props;
  const { world } = atlas;
  const m = place.member as NonNullable<Place["member"]>;
  const parent = place.id.slice(4, place.id.length - m.key.length - 1);
  const element = world.byId.get(parent.slice(3));
  const { thread, failed, retry } = props.member;
  const packets = (thread?.packets ?? []).filter((p) => p.step === 1 && isLink(p));
  const firstShared = packets.find((p) => p.shared);
  const linked = packets.some((p) => !p.shared) ? (thread?.reach[0] ?? 0) : 0;
  const above =
    element === undefined
      ? []
      : atlas
          .pathTo(element.at)
          .slice(0, -1)
          .map((p) => p.name);
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <Eyebrow>
          {elementKind(m.kind)}
          {element !== undefined && ` · ${world.graphs[element.graph]?.name}`}
        </Eyebrow>
        <Mono style={{ fontSize: 19, lineHeight: 1.25, color: INK, overflowWrap: "anywhere" }}>{m.name}</Mono>
        {element !== undefined && (
          <div style={{ fontSize: 12, color: SECONDARY }}>dans {[...above, element.name].join(" › ")}</div>
        )}
      </div>
      {failed ? (
        <div role="alert" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: ALERT }}>
          Ses liens n'ont pas pu être lus.
          <GhostButton small onClick={retry}>
            Réessayer
          </GhostButton>
        </div>
      ) : (
        <Line>
          {thread === null
            ? "Lecture de ses liens…"
            : linked > 0
              ? plural(linked, "élément lié", "éléments liés")
              : props.filtered
                ? NO_LINK_KEPT
                : firstShared !== undefined
                  ? NO_SURE_LINK
                  : NO_LINK}
        </Line>
      )}
      {!props.threading && packets.some((p) => isPath(p.word)) && <Line>{CALLS_ONLY}</Line>}
      <Actions
        props={props}
        id={place.id}
        drawn={
          drawing.board.at.has(place.id) || drawing.discs.some((d) => d.inner?.some((i) => i.place.id === place.id))
        }
      />
      {packets.map((p) => (
        <Fragment key={p.key}>
          {p === firstShared && <SharedHead />}
          <Section label={`${p.word} / ${p.type}`} count={count(p.total)}>
            {told(p.rows.slice(0, ROWS)).map(([n, where]) => (
              <Row
                key={n.id ?? n.full}
                title={n.full}
                label={
                  <>
                    <Dot color={world.graphs[p.graph]?.color ?? BODY} />
                    <Told name={n.name} where={where} />
                  </>
                }
                right={
                  <span style={{ fontSize: 12, color: SECONDARY, whiteSpace: "nowrap" }}>
                    {count(n.count)}
                    {sureness(n.hypotheses, n.confirmed, n.count)}
                  </span>
                }
                {...(n.id === null ? {} : { onClick: () => props.onChoose(n.id as string) })}
              />
            ))}
            {p.total > ROWS && (
              <Row mono={false} label={`Voir les ${count(p.total)}`} onClick={() => props.onPacket(p)} />
            )}
          </Section>
        </Fragment>
      ))}
      {element !== undefined && (
        <Section label="Dans">
          <Row label={element.name} right={elementKind(element.kind)} onClick={() => props.onChoose(parent)} />
        </Section>
      )}
      {m.unresolved > 0 && (
        <Section label="Non résolu" count={<span style={{ color: ALERT }}>{m.unresolved}</span>}>
          {m.names.map((n) => (
            <Row key={n} label={n} title={n} />
          ))}
        </Section>
      )}
      <Source file={m.file} line={m.line} />
    </>
  );
}

function LineBody(props: SheetProps & { edge: Edge; source: Place; target: Place }) {
  const { edge, source: a, target: b, atlas, links } = props;
  const { world } = atlas;
  const rows = useMemo(() => {
    const from = new Set(a.items);
    const to = new Set(b.items);
    // « X, le reste » and an opened place share nothing with the other end
    return links.list
      .filter((l) => from.has(l.source) && to.has(l.target))
      .sort((x, y) => y.count - x.count || x.source - y.source || x.target - y.target);
  }, [a, b, links]);
  const where = useMemo(() => {
    const shown = rows.slice(0, LINKS_SHOWN);
    const name = (x: number) => world.elements[x]?.name;
    const by = (end: "source" | "target") =>
      apart(
        shown.map((l) => ({
          said: `${name(l.source)} ${l.kind} ${name(l.target)} ${l.level}`,
          file: world.elements[l[end]]?.file ?? null,
        })),
      );
    const [from, to] = [by("source"), by("target")];
    return shown.map((_, i) => [from[i], to[i]].filter((x) => x != null).join(" → ") || null);
  }, [rows, world]);
  const app = rows.length === 0;
  return (
    <>
      <SheetHead
        eyebrow="Liens"
        title={
          <span style={{ overflowWrap: "anywhere" }}>
            {a.name} vers {b.name}
          </span>
        }
        {...(props.missing === null ? { subtitle: plural(edge.count, "lien") } : {})}
      />
      <Line>
        {props.missing ?? (
          <>
            {edge.hypotheses > 0 ? (
              <span style={{ color: HYPOTHESIS }}>{plural(edge.hypotheses, "hypothèse")}</span>
            ) : (
              "aucune hypothèse"
            )}
            {" · "}
            {plural(edge.confirmed, "confirmé")}
          </>
        )}
      </Line>
      {rows.slice(0, LINKS_SHOWN).some((l) => isPath(relationWord(l.kind))) && <Line>{CALLS_ONLY}</Line>}
      <Section label="De, vers">
        <Row label={a.name} mono={!isLarge(a)} onClick={() => props.onChoose(a.id)} />
        <Row label={b.name} mono={!isLarge(b)} onClick={() => props.onChoose(b.id)} />
      </Section>
      {app ? (
        <Section label="Nature">
          {[...new Set(edge.kinds.map(linkWord))].map((k) => (
            <Row key={k} mono={false} label={k} />
          ))}
        </Section>
      ) : (
        <Section
          label={
            rows.length <= LINKS_SHOWN
              ? "Un par un"
              : `Les ${LINKS_SHOWN} premiers${props.missing === null ? ` sur ${count(rows.length)}` : ""}`
          }
        >
          {rows.slice(0, LINKS_SHOWN).map((l, i) => {
            const x = world.elements[l.source];
            const y = world.elements[l.target];
            return (
              <Row
                key={`${l.source}>${l.target}:${l.kind}:${l.level}`}
                title={`${x?.full} ${relationWord(l.kind)} ${y?.full}`}
                label={
                  <>
                    {x?.name}
                    <span style={{ fontFamily: "Ubuntu, sans-serif", color: SECONDARY }}> {relationWord(l.kind)} </span>
                    <Told name={y?.name} where={where[i]} />
                  </>
                }
                right={
                  l.level === "hypothesis" ? (
                    <span style={{ fontSize: 12, color: HYPOTHESIS }}>hypothèse</span>
                  ) : l.count > 1 && props.missing === null ? (
                    String(l.count)
                  ) : undefined
                }
                onClick={() => props.onChoose(atlas.element(l.source).id)}
              />
            );
          })}
        </Section>
      )}
    </>
  );
}
