// « Schéma technique » of what a screen or a job touches: its entry points, the code they go through grouped by domain,
// the tables. The look, the lists and the lit links are those of « Ce qu'un changement touche ».
import { useMemo } from "react";
import { Link as RouterLink } from "react-router";
import { changePath } from "../../paths.ts";
import { BODY, BORDER, Eyebrow, HYPOTHESIS, INK, LINK_BLUE, MONO, SECONDARY } from "../../ui/text.tsx";
import {
  Block,
  bottomOf,
  colourOf,
  Head,
  MoreButton,
  monoLine,
  opacityOf,
  placeGroups,
} from "../change/ChangePage.tsx";
import type { ChangeRole, CodeGroup } from "../change/layers.ts";
import { CLASS_PITCH, classH, MONO_LINE, MORE_H, requestH, stack } from "../change/rows.ts";
import { accessOf, commonLine, counted, unsure } from "../change/use.ts";
import { codeName, type DeclaredComponent } from "../components.ts";
import { Breakable } from "../shell/Breakable.tsx";
import { CHOSEN } from "../shell/look.ts";
import { canBe, doubtWords, groupsOf, type Link, type SubjectKind, type SubjectReach, TABLE } from "./reach.ts";

export type Picked = { kind: "act" | "group" | "table"; key: string };
export type ReachList = "acts" | "groups" | "tables" | "doubtful";

const AX = 0;
const AW = 276;
const BX = AX + AW + 48;
const BW = 264;
const CX = BX + BW + 48;
const CW = 300;
const WIDTH = CX + CW;
const Y0 = 152;
const LINE = "#cdd5e4";
const id = (p: Picked): string => `${p.kind}:${p.key}`;

export interface Drawn {
  links: Link[];
  acts: SubjectReach["acts"];
  tables: SubjectReach["tables"];
  groups: CodeGroup[];
}

/** What is drawn: the certain links that write, or those that only read. */
export function drawnOf(reach: SubjectReach, writers: boolean, components: readonly DeclaredComponent[] | null): Drawn {
  const kept = new Set(reach.tables.filter((t) => t.writes === writers).map((t) => t.key));
  const links = reach.links.filter((l) => l.confirmed && kept.has(l.table) && (!writers || l.writes));
  const from = new Set(links.map((l) => l.act));
  return {
    links,
    acts: reach.acts.filter((a) => from.has(a.key)),
    tables: reach.tables.filter((t) => kept.has(t.key)),
    groups: groupsOf(links, components),
  };
}

/** The links that go through what is chosen. */
const through = (links: readonly Link[], p: Picked): Link[] =>
  links.filter((l) =>
    p.kind === "act" ? l.act === p.key : p.kind === "table" ? l.table === p.key : l.domains.includes(p.key),
  );

function rolesOf(drawn: Drawn, chosen: Picked | null): Map<string, ChangeRole> {
  const out = new Map<string, ChangeRole>();
  if (chosen === null) return out;
  const order = { act: 0, group: 1, table: 2 };
  for (const a of drawn.acts) out.set(id({ kind: "act", key: a.key }), "dim");
  for (const g of drawn.groups) out.set(id({ kind: "group", key: g.name }), "dim");
  for (const t of drawn.tables) out.set(id({ kind: "table", key: t.key }), "dim");
  const light = (p: Picked) => out.set(id(p), order[p.kind] <= order[chosen.kind] ? "up" : "down");
  for (const l of through(drawn.links, chosen)) {
    light({ kind: "act", key: l.act });
    for (const d of l.domains) light({ kind: "group", key: d });
    light({ kind: "table", key: l.table });
  }
  out.set(id(chosen), "chosen");
  return out;
}

export function ReachDrawing({
  reach,
  drawn,
  kind,
  writers,
  chosen,
  choose,
  showList,
  scale,
  limit,
}: {
  reach: SubjectReach;
  drawn: Drawn;
  kind: SubjectKind;
  writers: boolean;
  chosen: Picked | null;
  choose: (p: Picked) => void;
  showList: (l: ReachList) => void;
  scale: number;
  limit: number;
}) {
  const roles = useMemo(() => rolesOf(drawn, chosen), [drawn, chosen]);
  const role = (p: Picked): ChangeRole => roles.get(id(p)) ?? "rest";
  const acts = stack(drawn.acts, Y0, 0, limit, (a) => requestH(named(a)));
  const { boxes, hidden } = placeGroups(drawn.groups, limit);
  const tables = stack(drawn.tables, Y0, 0, limit, (t) => requestH(t.title));
  const yAct = new Map(acts.shown.map((p) => [p.item.key, p.y + p.h / 2]));
  const yTable = new Map(tables.shown.map((p) => [p.item.key, p.y + p.h / 2]));
  const box = new Map(boxes.map((b) => [b.group.name, b]));
  // one line per pair of neighbours, however many ways go through it
  const wires = new Map<string, { d: string; dashed: boolean; lit: boolean; head: [number, number] }>();
  const lit = chosen === null ? null : new Set(through(drawn.links, chosen));
  const add = (key: string, d: string, l: Link, head: [number, number]) => {
    const dashed = l.level === "hypothesis" || l.launchers !== null;
    const w = wires.get(key);
    if (w === undefined) wires.set(key, { d, dashed, head, lit: lit?.has(l) ?? false });
    else {
      w.dashed &&= dashed;
      w.lit ||= lit?.has(l) ?? false;
    }
  };
  // a group with no room of its own is behind the button under the others: its lines go there, none is left out
  const under = bottomOf(boxes) + 19;
  const at = (name: string | undefined) => {
    const b = box.get(name ?? "");
    return b === undefined ? { name: "+", y: under } : { name: b.group.name, y: b.y + 22 };
  };
  for (const l of drawn.links) {
    const [first, last] = [at(l.domains[0]), at(l.domains[l.domains.length - 1])];
    const [a, t] = [yAct.get(l.act), yTable.get(l.table)];
    if (a !== undefined)
      add(`a:${l.act}:${first.name}`, `M${AX + AW + 2} ${a}H${BX - 24}V${first.y}H${BX - 1}`, l, [BX, first.y]);
    if (t !== undefined)
      add(
        `t:${l.table}:${last.name}`,
        `M${BX + (last.name === "+" ? 150 : BW)} ${last.y}H${CX - 24}V${t}H${CX - 5}`,
        l,
        [CX - 4, t],
      );
  }
  const height = Math.max(
    acts.end + (acts.shown.length < drawn.acts.length ? MORE_H : 0),
    bottomOf(boxes) + (hidden > 0 ? MORE_H : 0),
    tables.end + (tables.shown.length < drawn.tables.length ? MORE_H : 0),
  );
  const classes = drawn.groups.reduce((n, g) => n + g.classes.length, 0);
  const n = drawn.tables.length;
  const tableWords = writers ? canBe(n) : `${n > 1 ? "peuvent être lues" : "peut être lue"}, sans écriture vue`;
  const least = reach.cut ? "+" : "";
  const figures = [
    {
      x: AX,
      n: `${drawn.acts.length}${least}`,
      text:
        kind === "screen"
          ? `${drawn.acts.length > 1 ? "actions y mènent" : "action y mène"}${doubtWords(drawn.acts.filter((a) => a.launchers !== null).length, drawn.acts.length)}`
          : "point de départ",
      head: kind === "screen" ? "Actions de l'écran" : "Départ",
    },
    {
      x: BX,
      n: `${classes}${least}`,
      text: `${classes > 1 ? "classes ou programmes traversés" : "classe ou programme traversé"}, sur le chemin retenu`,
      head: `Code · ${counted(drawn.groups.length, { one: "groupe", many: "groupes", feminine: false })}`,
    },
    {
      x: CX,
      n: `${n}${least}`,
      text: `${n > 1 ? TABLE.many : TABLE.one} ${tableWords}${doubtWords(unsure(drawn.tables), n)}`,
      head: "Tables",
    },
  ];
  const line = (
    p: Picked,
    label: string,
    y: number,
    h: number,
    x: number,
    w: number,
    dot: boolean,
    dashed: boolean,
  ) => {
    const r = role(p);
    return (
      <button
        key={p.key}
        type="button"
        aria-pressed={r === "chosen"}
        onClick={() => choose(p)}
        style={{
          position: "absolute",
          left: x,
          top: y,
          width: w,
          height: h,
          padding: 0,
          display: "flex",
          alignItems: "center",
          gap: 8,
          border: 0,
          background: "transparent",
          fontFamily: p.kind === "table" ? MONO : undefined,
          fontSize: p.kind === "table" ? 11.5 : 12.5,
          lineHeight: `${MONO_LINE}px`,
          color: r === "chosen" ? CHOSEN : INK,
          opacity: opacityOf(r),
          cursor: "pointer",
          textAlign: "left",
        }}
      >
        <span
          aria-hidden="true"
          style={{
            flex: "none",
            width: 7,
            height: 7,
            boxSizing: "border-box",
            borderRadius: "50%",
            background: dot ? "#4a5675" : "#ffffff",
            border: "1.2px solid #4a5675",
          }}
        />
        <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
          <Breakable text={label} />
          {dashed && <span style={{ fontFamily: "Ubuntu, sans-serif", color: HYPOTHESIS }}> à confirmer</span>}
        </span>
      </button>
    );
  };
  return (
    <div style={{ width: WIDTH * scale, height: height * scale, position: "relative", margin: "0 auto" }}>
      <div style={{ position: "absolute", width: WIDTH, height, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
        {figures.map((f) => (
          <div key={f.x} style={{ position: "absolute", left: f.x, top: 0, width: 250 }}>
            <div style={{ fontSize: 30, fontWeight: 300, lineHeight: "36px", color: INK }}>{f.n}</div>
            <div style={{ marginTop: 6, fontSize: 13, lineHeight: "18px", color: BODY }}>{f.text}</div>
            <Eyebrow style={{ position: "absolute", left: 0, top: 118, whiteSpace: "nowrap" }}>{f.head}</Eyebrow>
          </div>
        ))}
        <div style={{ position: "absolute", left: 0, top: 100, width: WIDTH, height: 1, background: BORDER }} />
        <svg
          aria-hidden="true"
          width={WIDTH}
          height={height}
          style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}
        >
          {[...wires]
            .sort((a, b) => Number(a[1].lit) - Number(b[1].lit))
            .map(([key, w]) => {
              const up = key.startsWith("a:");
              const c = w.lit
                ? colourOf(chosen?.kind === "table" || (chosen?.kind === "group" && up) ? "up" : "down")
                : w.dashed
                  ? "#e0a77f"
                  : LINE;
              return (
                <g key={key} opacity={chosen !== null && !w.lit ? 0.25 : 1}>
                  <path
                    d={w.d}
                    fill="none"
                    stroke={c}
                    strokeWidth={w.lit ? 1.6 : 1}
                    strokeDasharray={w.dashed ? "4 3" : undefined}
                  />
                  <path d={`M${w.head[0]} ${w.head[1]}l-6 -3.5v7z`} fill={w.lit ? c : "#b9c3da"} />
                </g>
              );
            })}
        </svg>
        {acts.shown.map(({ item: a, y, h }) =>
          line({ kind: "act", key: a.key }, named(a), y, h, AX, AW, a.writes, a.launchers !== null),
        )}
        {acts.shown.length < drawn.acts.length && (
          <MoreButton left={AX + 12} top={acts.end + 5} onClick={() => showList("acts")}>
            + {drawn.acts.length - acts.shown.length} autres
          </MoreButton>
        )}
        {boxes.map((b) => {
          const p: Picked = { kind: "group", key: b.group.name };
          const r = role(p);
          const quiet = r === "rest" || r === "dim";
          return (
            <button
              key={b.group.name}
              type="button"
              aria-pressed={r === "chosen"}
              aria-label={b.group.name}
              onClick={() => choose(p)}
              style={{
                position: "absolute",
                left: BX,
                top: b.y,
                width: BW,
                height: b.h,
                padding: "12px 14px",
                boxSizing: "border-box",
                display: "flex",
                flexDirection: "column",
                alignItems: "stretch",
                textAlign: "left",
                background: "#ffffff",
                border: `${r === "chosen" ? 2 : 1}px solid ${quiet ? BORDER : colourOf(r)}`,
                borderRadius: 10,
                opacity: opacityOf(r),
                cursor: "pointer",
              }}
            >
              <span style={{ fontSize: 15, lineHeight: "20px", color: INK }}>{b.group.name}</span>
              <span style={{ marginTop: 2, fontSize: 12, lineHeight: "16px", color: BODY }}>
                {b.group.methods} {b.group.methods > 1 ? "méthodes ou fonctions" : "méthode ou fonction"}
              </span>
              <span style={{ height: 14 }} />
              {b.shown.map((c) => (
                <span
                  key={c.name}
                  style={{
                    height: classH(c.name),
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontFamily: MONO,
                    fontSize: 11.5,
                    lineHeight: `${MONO_LINE}px`,
                    color: INK,
                  }}
                >
                  <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                    <Breakable text={c.name} />
                  </span>
                  <span style={{ flex: "none", width: 22, textAlign: "right", color: BODY }}>{c.count}</span>
                </span>
              ))}
              {b.more > 0 && (
                <span style={{ height: CLASS_PITCH, fontSize: 12, lineHeight: `${CLASS_PITCH}px`, color: SECONDARY }}>
                  + {b.more} dans {b.more > 1 ? "d'autres classes" : "une autre classe"}
                </span>
              )}
            </button>
          );
        })}
        {hidden > 0 && (
          <MoreButton left={BX} top={bottomOf(boxes) + 8} onClick={() => showList("groups")}>
            + {hidden} {hidden > 1 ? "autres groupes" : "autre groupe"}
          </MoreButton>
        )}
        {tables.shown.map(({ item: t, y, h }) =>
          line({ kind: "table", key: t.key }, t.title, y, h, CX, CW, t.writes, t.launchers !== null),
        )}
        {tables.shown.length < drawn.tables.length && (
          <MoreButton left={CX + 12} top={tables.end + 5} onClick={() => showList("tables")}>
            + {drawn.tables.length - tables.shown.length} autres
          </MoreButton>
        )}
      </div>
    </div>
  );
}

export const reachWidth = WIDTH;

function Lines({
  items,
  choose,
}: {
  items: { p: Picked; label: string; hint: string }[];
  choose: (p: Picked) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {items.map((i) => (
        <button
          key={i.p.key}
          type="button"
          className="kt-row"
          onClick={() => choose(i.p)}
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 10,
            padding: "5px 6px",
            margin: "0 -6px",
            border: 0,
            borderRadius: 6,
            background: "transparent",
            textAlign: "left",
            cursor: "pointer",
          }}
        >
          <span
            style={{ flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: "17px", color: INK, overflowWrap: "anywhere" }}
          >
            <Breakable text={i.label} />
          </span>
          {i.hint !== "" && <span style={{ flex: "none", fontSize: 11.5, color: SECONDARY }}>{i.hint}</span>}
        </button>
      ))}
    </div>
  );
}

/** An action without a label is told from the others by what the code calls it. */
const named = (a: { label: string; id: string | null }): string => (a.id === null ? a.label : `${a.label} (${a.id})`);

const hintOf = (x: { writes: boolean; launchers: number | null }): string =>
  `${accessOf(x.writes)}${x.launchers === null ? "" : ", à confirmer"}`;

export function ReachSheet({
  reach,
  drawn,
  chosen,
  list,
  choose,
}: {
  reach: SubjectReach;
  drawn: Drawn;
  chosen: Picked | null;
  list: ReachList | null;
  choose: (p: Picked) => void;
}) {
  const actLines = (keys: ReadonlySet<string>) =>
    drawn.acts
      .filter((a) => keys.has(a.key))
      .map((a) => ({ p: { kind: "act" as const, key: a.key }, label: named(a), hint: hintOf(a) }));
  const tableLines = (keys: ReadonlySet<string>) =>
    drawn.tables
      .filter((t) => keys.has(t.key))
      .map((t) => ({ p: { kind: "table" as const, key: t.key }, label: t.title, hint: hintOf(t) }));
  if (list === "doubtful")
    return (
      <>
        <Head eyebrow="À confirmer" title="Seulement par un programme partagé" />
        <div style={{ fontSize: 13, lineHeight: 1.5, color: BODY }}>
          Le seul chemin connu vers ces tables passe par un programme que beaucoup de traitements lancent, et qui
          choisit quoi faire selon le traitement reçu : une partie de ces liens est sans doute fausse.
        </div>
        <Block label="Tables" count={reach.doubtful.length}>
          {reach.doubtful.map((t) => monoLine(t.title))}
        </Block>
      </>
    );
  if (list !== null) {
    const items =
      list === "acts"
        ? actLines(new Set(drawn.acts.map((a) => a.key)))
        : list === "tables"
          ? tableLines(new Set(drawn.tables.map((t) => t.key)))
          : drawn.groups.map((g) => ({
              p: { kind: "group" as const, key: g.name },
              label: g.name,
              hint: counted(g.classes.length, { one: "classe", many: "classes", feminine: true }),
            }));
    return (
      <>
        <Head eyebrow="Toute la liste" title={list === "acts" ? "Actions" : list === "tables" ? "Tables" : "Code"} />
        <Block label={`${items.length} au total`}>
          <Lines items={items} choose={choose} />
        </Block>
      </>
    );
  }
  if (chosen === null) return null;
  const links = through(drawn.links, chosen);
  const acts = actLines(new Set(links.map((l) => l.act)));
  const tables = tableLines(new Set(links.map((l) => l.table)));
  if (chosen.kind === "group") {
    const g = drawn.groups.find((x) => x.name === chosen.key);
    if (g === undefined) return null;
    return (
      <>
        <Head eyebrow="Code" title={g.name} />
        <Block label="Classes et programmes" count={g.classes.length}>
          {g.classes.map((c) => monoLine(c.name))}
        </Block>
        <Block label="Tables atteintes par ce code" count={tables.length}>
          <Lines items={tables} choose={choose} />
        </Block>
      </>
    );
  }
  if (chosen.kind === "act") {
    const a = drawn.acts.find((x) => x.key === chosen.key);
    if (a === undefined) return null;
    return (
      <>
        <Head eyebrow="Point de départ" title={a.label} />
        {a.launchers !== null && (
          <div style={{ fontSize: 13, lineHeight: 1.5, color: HYPOTHESIS }}>Par un {commonLine(a.launchers)}.</div>
        )}
        <Block label="Tables atteintes" count={tables.length}>
          <Lines items={tables} choose={choose} />
        </Block>
        {a.file !== null && <Block label="Déclaré dans">{monoLine(a.file)}</Block>}
      </>
    );
  }
  const t = drawn.tables.find((x) => x.key === chosen.key);
  const shortest = [...links].sort((a, b) => a.path.length - b.path.length)[0];
  if (t === undefined || shortest === undefined) return null;
  return (
    <>
      <Head eyebrow={t.sub === null ? "Table" : "Vue de la base"} title={t.title} mono />
      <Block label="Actions qui peuvent l'atteindre" count={acts.length}>
        <Lines items={acts} choose={choose} />
      </Block>
      <Block label="Le chemin le plus court">{shortest.path.slice(1, -1).map((k) => monoLine(codeName(k)))}</Block>
      <RouterLink
        to={changePath({ table: t.title })}
        style={{ fontSize: 13, color: LINK_BLUE, textDecoration: "none" }}
      >
        Voir tout ce qui touche cette table →
      </RouterLink>
    </>
  );
}
