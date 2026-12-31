// « Le fil » on screen: the trail, what reaches the centre, the centre, what it reaches. One packet is open on each
// side. A line joins each packet to the centre, in the colour of its graph, dashed when it is only hypotheses.
import { Fragment, type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { BODY, BORDER, HYPOTHESIS, INK, MONO, SECONDARY } from "../ui/text.tsx";
import { Told, told } from "./apart.tsx";
import { type Composition, count, plural } from "./compose.ts";
import { sureness } from "./ExplorerSheet.tsx";
import type { Breadth } from "./level.ts";
import type { Bounds } from "./physics.ts";
import {
  HELD,
  HOLDS,
  type Neighbour,
  NO_SURE_LINK,
  type Packet,
  SHARED,
  SHARED_WHY,
  type Side,
  type Thread,
} from "./thread.ts";
import type { World } from "./world.ts";

export interface Centre {
  id: string;
  name: string;
  full: string;
  /** « Table ». */
  kind: string;
  color: string;
  /** « dans Facturation › Règles ». */
  within: string | null;
}

export function Trail({
  steps,
  onStep,
}: {
  steps: readonly { id: string; name: string }[];
  onStep: (i: number) => void;
}) {
  return (
    <nav
      aria-label="Le fil"
      style={{ minWidth: 0, display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 5, fontSize: 14 }}
    >
      <span style={{ marginRight: 4, color: SECONDARY }}>Le fil</span>
      {steps.map((s, i) => (
        <Fragment key={s.id}>
          {i > 0 && (
            <span aria-hidden="true" style={{ color: SECONDARY }}>
              ›
            </span>
          )}
          {i === steps.length - 1 ? (
            <span aria-current="step" style={{ color: INK, fontWeight: 500 }}>
              {s.name}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onStep(i)}
              style={{ padding: 0, border: 0, background: "none", color: "#0058ab", fontSize: 14, cursor: "pointer" }}
            >
              {s.name}
            </button>
          )}
        </Fragment>
      ))}
    </nav>
  );
}

const TITLES: Readonly<Record<Side, string>> = { into: "Ce qui arrive ici", out: "Ce qui en part" };

export function ThreadView({
  world,
  thread,
  centre,
  breadth,
  empty,
  incomplete,
  onFollow,
  onMore,
  children,
}: {
  world: World;
  /** Null while the links are read. */
  thread: Thread | null;
  centre: Centre;
  breadth: Breadth;
  /** What a side without a link says: nothing is known, or nothing is read yet. */
  empty: string;
  /** Some links are not read: names without numbers, and nothing said of how sure they are. */
  incomplete: boolean;
  onFollow: (n: Neighbour) => void;
  onMore: (p: Packet) => void;
  /** Under the centre: the way back to the map. */
  children: ReactNode;
}) {
  const [opened, setOpened] = useState<Partial<Record<Side, string | null>>>({});
  const box = useRef<HTMLDivElement>(null);
  const heart = useRef<HTMLDivElement>(null);
  const packets = useRef(new Map<string, HTMLElement>());
  const [lines, setLines] = useState<{ key: string; d: string }[]>([]);

  const measure = useCallback(() => {
    const frame = box.current?.getBoundingClientRect();
    const middle = heart.current?.getBoundingClientRect();
    if (frame === undefined || middle === undefined) return;
    const y = middle.top + middle.height / 2 - frame.top;
    const next = [...packets.current].flatMap(([key, el]) => {
      const r = el.getBoundingClientRect();
      const at = r.top + r.height / 2 - frame.top;
      // scrolled out of its column
      if (at < 24 || at > frame.height) return [];
      const left = key.startsWith("into:");
      const from = left ? r.right - frame.left : r.left - frame.left;
      const to = left ? middle.left - frame.left - 6 : middle.right - frame.left + 6;
      const bend = (from + to) / 2;
      return [
        {
          key,
          d: `M${from.toFixed(1)},${at.toFixed(1)}C${bend.toFixed(1)},${at.toFixed(1)} ${bend.toFixed(1)},${y.toFixed(1)} ${to.toFixed(1)},${y.toFixed(1)}`,
        },
      ];
    });
    setLines((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  }, []);
  // after every render: a packet that opens moves the others
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    if (box.current === null || typeof ResizeObserver !== "function") return;
    const watch = new ResizeObserver(measure);
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [measure]);

  const all = thread?.packets ?? [];
  const byKey = new Map(all.map((p) => [p.key, p]));
  const most = breadth === "all" ? Number.POSITIVE_INFINITY : breadth;

  // what an element holds is read apart from its links
  const bare = (p: Packet) => incomplete && p.word !== HOLDS && p.word !== HELD;

  const packet = (p: Packet, open: boolean) => {
    const color = world.graphs[p.graph]?.color ?? BODY;
    const far = p.step > 1 || p.shared;
    const list = far && p.rows.length > 0;
    return (
      <div
        key={p.key}
        ref={(el) => {
          if (el === null || far) packets.current.delete(p.key);
          else packets.current.set(p.key, el);
        }}
        style={{
          flex: "none",
          borderRadius: 12,
          background: far ? "transparent" : "#ffffff",
          border: `1px ${p.hypothesis || p.shared ? "dashed" : "solid"} ${far ? BORDER : color}`,
        }}
      >
        <button
          type="button"
          aria-expanded={far ? undefined : open}
          disabled={far && !list}
          title={world.graphs[p.graph]?.name}
          onClick={() => (far ? onMore(p) : setOpened((o) => ({ ...o, [p.side]: open ? null : p.key })))}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            width: "100%",
            padding: far ? "5px 11px" : "8px 11px",
            border: 0,
            background: "none",
            textAlign: "left",
            fontSize: 13,
            lineHeight: "17px",
            color: INK,
            cursor: far && !list ? "default" : "pointer",
          }}
        >
          <span
            aria-hidden="true"
            style={{ flex: "none", width: 9, height: 9, borderRadius: "50%", background: color }}
          />
          <span style={{ flex: 1, minWidth: 0 }}>
            {(p.word !== null || p.shared) && <span style={{ color: SECONDARY }}>{p.word ?? `à ${p.step} pas`} /</span>}{" "}
            {p.type}
            {!bare(p) && ` · ${count(p.total)}`}
          </span>
          {p.hypothesis && <span style={{ fontSize: 12, color: "#be4d00" }}>hypothèse</span>}
          {!far && (
            <span aria-hidden="true" style={{ color: SECONDARY }}>
              {open ? "−" : "+"}
            </span>
          )}
        </button>
        {open && !far && (
          <div style={{ padding: "0 5px 6px", display: "flex", flexDirection: "column" }}>
            {told(p.rows.slice(0, most)).map(([n, where]) => (
              <button
                key={n.id ?? n.full}
                type="button"
                className="kt-row"
                disabled={n.id === null}
                title={n.full}
                onClick={() => onFollow(n)}
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: 8,
                  width: "100%",
                  padding: "4px 7px",
                  border: 0,
                  borderRadius: 7,
                  textAlign: "left",
                  color: INK,
                  cursor: n.id === null ? "default" : "pointer",
                }}
              >
                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontFamily: MONO,
                    fontSize: 12,
                  }}
                >
                  <Told name={n.name} where={where} />
                </span>{" "}
                <span style={{ flex: "none", fontSize: 12, color: SECONDARY }}>
                  {!bare(p) && n.count > 1 && count(n.count)}
                  {/* the packet already says it when they all are */}
                  {!p.hypothesis &&
                    n.count > 0 &&
                    sureness(n.hypotheses, n.confirmed, n.count, bare(p) || n.count === 1)}
                </span>
              </button>
            ))}
            {p.total > Math.min(most, p.rows.length) && (
              <button
                type="button"
                className="kt-row"
                onClick={() => onMore(p)}
                style={{
                  padding: "4px 7px",
                  border: 0,
                  borderRadius: 7,
                  textAlign: "left",
                  fontSize: 12.5,
                  color: "#0058ab",
                  cursor: "pointer",
                }}
              >
                {bare(p) ? "Voir les autres" : `+ ${plural(p.total - Math.min(most, p.rows.length), "autre")}`}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const reached = (side: Side, step: number) =>
    all.filter((p) => p.side === side && p.step === step && !p.shared).reduce((s, p) => s + p.total, 0);
  const far = (side: Side, step: number) => `à ${step} pas${incomplete ? "" : ` · ${count(reached(side, step))}`}`;
  const column = (side: Side) => {
    const own = all.filter((p) => p.side === side && !p.shared);
    // what else leads to them may be in the links not read yet
    const shared = incomplete ? [] : all.filter((p) => p.side === side && p.shared);
    const doubts = shared.filter((p) => p.step === 1).reduce((s, p) => s + p.total, 0);
    const near = own.filter((p) => p.step === 1);
    const settled = thread === null ? 0 : thread.settled[side];
    const asked = opened[side];
    const open = asked === undefined || (asked !== null && !byKey.has(asked)) ? near[0]?.key : asked;
    return (
      <section
        aria-label={TITLES[side]}
        style={{
          flex: "1 1 0",
          minWidth: 0,
          maxWidth: 520,
          height: "100%",
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 8,
            fontSize: 14,
            lineHeight: "18px",
            color: INK,
          }}
        >
          {TITLES[side]}
          {/* the farther ones stand below the others, sometimes out of sight */}
          <span style={{ fontSize: 12.5, color: SECONDARY }}>
            {doubts > 0 && <span style={{ color: HYPOTHESIS }}>{count(doubts)} à confirmer</span>}
            {doubts > 0 && [2, 3].some((s) => reached(side, s) > 0) && ", "}
            {[2, 3].flatMap((s) => (reached(side, s) === 0 ? [] : far(side, s))).join(", ")}
          </span>
        </div>
        {/* next to the number that went down, not below the others */}
        {!incomplete && settled !== 0 && (
          <div style={{ fontSize: 12.5, lineHeight: 1.35, color: SECONDARY }}>
            {settled === null
              ? "D'autres, à confirmer à 1 pas, sont maintenant atteints par un chemin sûr."
              : plural(
                  settled,
                  "autre, à confirmer à 1 pas, est maintenant atteint par un chemin sûr.",
                  "autres, à confirmer à 1 pas, sont maintenant atteints par un chemin sûr.",
                )}
          </div>
        )}
        <div
          className="kt-scroll"
          onScroll={measure}
          style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 7 }}
        >
          {near.map((p) => packet(p, p.key === open))}
          {near.length === 0 && (
            <div style={{ fontSize: 13, color: SECONDARY }}>{shared.length > 0 ? NO_SURE_LINK : empty}</div>
          )}
          {shared.length > 0 && (
            <section aria-label={SHARED} style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              <div title={SHARED_WHY} style={{ marginTop: 6, fontSize: 12.5, color: HYPOTHESIS }}>
                {SHARED}
              </div>
              {shared.map((p) => packet(p, false))}
            </section>
          )}
          {[2, 3].map((step) => {
            const beyond = own.filter((p) => p.step === step);
            if (beyond.length === 0) return null;
            return (
              <Fragment key={step}>
                <div style={{ marginTop: 6, fontSize: 12.5, color: SECONDARY }}>{far(side, step)}</div>
                {beyond.map((p) => packet(p, false))}
              </Fragment>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div
      ref={box}
      data-thread={centre.id}
      style={{ position: "absolute", inset: 0, display: "flex", justifyContent: "center", gap: 56, cursor: "default" }}
    >
      <svg
        aria-hidden="true"
        width="100%"
        height="100%"
        style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      >
        {lines.map((l) => {
          const p = byKey.get(l.key);
          return p === undefined ? null : (
            <path
              key={l.key}
              d={l.d}
              fill="none"
              stroke={world.graphs[p.graph]?.color ?? BODY}
              strokeWidth={bare(p) ? 1.5 : Math.min(5, 1 + Math.log2(1 + p.total) * 0.45)}
              strokeDasharray={p.hypothesis ? "5 4" : undefined}
              opacity={0.55}
            />
          );
        })}
      </svg>
      {column("into")}
      <div
        style={{
          flex: "none",
          width: 200,
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
        }}
      >
        <div style={{ flex: 1, minHeight: 0 }} />
        <div ref={heart} style={{ width: 62, height: 62, borderRadius: "50%", background: centre.color }} />
        <div
          title={centre.full}
          style={{
            marginTop: 10,
            fontFamily: MONO,
            fontSize: 14,
            lineHeight: 1.3,
            color: INK,
            overflowWrap: "anywhere",
          }}
        >
          {centre.name}
        </div>
        <div style={{ marginTop: 3, fontSize: 12.5, lineHeight: 1.4, color: SECONDARY, overflowWrap: "anywhere" }}>
          {centre.kind}
          {centre.within !== null && (
            <>
              <br />
              {centre.within}
            </>
          )}
        </div>
        <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "flex-end" }}>{children}</div>
      </div>
      {column("out")}
    </div>
  );
}

/** The way back, with the map one left, small, the circle that holds the centre in red. */
export function BackToMap({
  world,
  drawing,
  bounds,
  within,
  words,
  onBack,
}: {
  world: World;
  drawing: Composition;
  bounds: Bounds;
  within: string | null;
  words: string;
  onBack: () => void;
}) {
  const spread = drawing.board.spread;
  const [w, h] = [bounds.width * spread, bounds.height * spread];
  return (
    <button
      type="button"
      onClick={onBack}
      className="kt-ghost"
      style={{
        padding: "7px 9px 8px",
        borderRadius: 12,
        background: "#ffffff",
        color: INK,
        fontSize: 12.5,
        cursor: "pointer",
      }}
    >
      <svg
        aria-hidden="true"
        width={160}
        height={96}
        viewBox={`${(bounds.width - w) / 2} ${(bounds.height - h) / 2} ${w} ${h}`}
        style={{ display: "block", marginBottom: 5 }}
      >
        {drawing.discs.map((d) => {
          const at = drawing.board.at.get(d.place.id);
          const color = d.place.graph === null ? null : world.graphs[d.place.graph]?.color;
          return at === undefined ? null : (
            <circle
              key={d.place.id}
              cx={at.x}
              cy={at.y}
              r={Math.max(d.r, (w / 160) * 3)}
              fill={d.place.id === within ? "#e9041e" : d.place.kind === "rest" ? "#ffffff" : (color ?? "#5a6b8c")}
              stroke={d.place.kind === "rest" ? BORDER : "none"}
            />
          );
        })}
      </svg>
      {words}
    </button>
  );
}
