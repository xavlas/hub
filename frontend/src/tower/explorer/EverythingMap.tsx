// « Tout voir »: a point for everything the hub holds, inside the circles of the map. The points are on a canvas, a
// hundred thousand of them being too many for the page; circles, links between circles and names are SVG, as on the
// map. Nothing moves by itself: zooming and dragging only change the view.
import { type PointerEvent, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import { HYPOTHESIS, INK, MONO, SECONDARY } from "../ui/text.tsx";
import { count, wrapped } from "./compose.ts";
import type { MapHandle } from "./ExplorerMap.tsx";
import { edgePath } from "./geometry.ts";
import type { Bounds } from "./physics.ts";
import { type Cloud, type CloudCircle, NAME, type PacketName, packetNames } from "./points.ts";
import { type Line, pale } from "./scene.ts";
import type { World } from "./world.ts";

export interface View {
  k: number;
  x: number;
  y: number;
}

/** What the choice or the search lights; the other points turn pale. */
export interface Marks {
  /** By point: 1 when lit. */
  lit: Uint8Array;
  /** The chosen point, with its links. */
  from: number | null;
  links: readonly { to: number; hypothesis: boolean }[];
}

/** From this distance between two points, on screen, a click takes the point at once, its circle chosen or not. */
const CLICKABLE = 9;
/** A click this near a point is for it. */
const REACH = 12;
const LINK = "#0058ab";
const HALO = { stroke: "#f4f6fa", strokeWidth: 3, strokeLinejoin: "round", paintOrder: "stroke" } as const;

export function EverythingMap({
  world,
  cloud,
  circles,
  hidden,
  lines,
  marks,
  chosen,
  inside,
  over,
  subs,
  bounds,
  view,
  nameOf,
  onBounds,
  onCircle,
  onPoint,
  onNothing,
  onLine,
  handle,
}: {
  world: World;
  cloud: Cloud;
  /** The circles drawn: those with something in a graph shown. */
  circles: readonly CloudCircle[];
  hidden: ReadonlySet<number>;
  /** The links between circles, as the map draws them. */
  lines: readonly Line[];
  marks: Marks | null;
  /** The chosen circle. */
  chosen: string | null;
  /** The circle whose points a click takes: the chosen one, or the one of the chosen point. */
  inside: string | null;
  /** The point of the row looked at in the sheet. */
  over: number | null;
  /** Under the name of each circle. */
  subs: ReadonlyMap<string, string>;
  bounds: Bounds;
  /** Kept by the page, so that the thread comes back to the same view. */
  view: { current: View | null };
  nameOf: (point: number) => string;
  onBounds: (b: Bounds) => void;
  onCircle: (id: string) => void;
  onPoint: (point: number) => void;
  onNothing: () => void;
  onLine: (line: Line) => void;
  handle: { current: MapHandle | null };
}) {
  const uid = useId().replace(/:/g, "");
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const els = useRef({
    circles: new Map<string, SVGCircleElement>(),
    names: new Map<string, SVGGElement>(),
    lines: new Map<string, SVGPathElement>(),
    hits: new Map<string, SVGPathElement>(),
  });
  const label = useRef<SVGTextElement>(null);
  const hand = useRef<{ x: number; y: number; view: View; travel: number } | null>(null);
  const travelled = useRef(0);
  const raf = useRef<number | null>(null);
  const pointed = useRef<number | null>(null);
  const latest = useRef({ circles, lines, marks, over, bounds });
  latest.current = { circles, lines, marks, over, bounds };

  /** The points of each graph shown: they are painted one colour at a time. */
  const byGraph = useMemo(() => {
    const out = new Map<number, number[]>();
    for (let p = 0; p < cloud.x.length; p++) {
      const g = world.elements[cloud.owner[p] as number]?.graph as number;
      if (hidden.has(g)) continue;
      const list = out.get(g);
      if (list === undefined) out.set(g, [p]);
      else list.push(p);
    }
    return [...out].map(([g, points]) => ({ color: world.graphs[g]?.color ?? "#5a6b8c", points }));
  }, [world, cloud, hidden]);
  /** The names of the packets at the last zoom: sliding the drawing keeps them. */
  const written = useRef<{ k: number; of: typeof byGraph; names: PacketName[] } | null>(null);
  const namesAt = useRef((_k: number): PacketName[] => []);
  namesAt.current = (k) => {
    // on the whole, one name here and there would say nothing
    if (k < Math.min(4, home().k * 1.5)) return [];
    if (written.current?.k !== k || written.current.of !== byGraph)
      written.current = { k, of: byGraph, names: packetNames(cloud, world, k, hidden) };
    return written.current.names;
  };
  const groups = useRef(byGraph);
  groups.current = byGraph;

  const home = useCallback((): View => {
    const b = latest.current.bounds;
    // the names of the lowest circles stand under them
    const k = Math.min((b.width - 40) / Math.max(1, cloud.width), (b.height - 70) / Math.max(1, cloud.height));
    return { k: Math.max(k, 0.01), x: b.width / 2, y: (b.height - 44) / 2 };
  }, [cloud]);

  const paint = useCallback(() => {
    const { circles: shown, lines: links, marks: m, over: row, bounds: b } = latest.current;
    if (view.current === null) view.current = home();
    const v = view.current;
    const e = els.current;
    const disc = new Map(
      shown.map((c) => [c.place.id, { x: v.x + c.x * v.k, y: v.y + c.y * v.k, r: Math.max(3, c.r * v.k) }]),
    );
    for (const [id, d] of disc) {
      const el = e.circles.get(id);
      el?.setAttribute("cx", d.x.toFixed(1));
      el?.setAttribute("cy", d.y.toFixed(1));
      el?.setAttribute("r", d.r.toFixed(1));
      e.names.get(id)?.setAttribute("transform", `translate(${d.x.toFixed(1)},${footOf(d, b).toFixed(1)})`);
    }
    for (const l of links) {
      const [a, z] = [disc.get(l.edge.source), disc.get(l.edge.target)];
      const d = a === undefined || z === undefined ? "" : edgePath(a, z, l.edge.two ? 18 : 0);
      e.lines.get(l.key)?.setAttribute("d", d);
      e.hits.get(l.key)?.setAttribute("d", d);
    }

    const el = canvas.current;
    const c = el?.getContext("2d") ?? null;
    if (el !== null && c !== null) {
      const dense = globalThis.devicePixelRatio || 1;
      const [w, h] = [Math.round(b.width * dense), Math.round(b.height * dense)];
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      c.setTransform(dense, 0, 0, dense, 0, 0);
      c.clearRect(0, 0, b.width, b.height);
      const size = Math.max(0.9, Math.min(v.k * 0.74, 22));
      const at = (p: number) => ({ x: v.x + (cloud.x[p] as number) * v.k, y: v.y + (cloud.y[p] as number) * v.k });
      const draw = (points: readonly number[], color: string, big: number, only: 0 | 1 | null) => {
        c.fillStyle = color;
        c.beginPath();
        for (const p of points) {
          if (only !== null && m !== null && m.lit[p] !== only) continue;
          const x = v.x + (cloud.x[p] as number) * v.k;
          const y = v.y + (cloud.y[p] as number) * v.k;
          if (x < -big || y < -big || x > b.width + big || y > b.height + big) continue;
          if (big < 3.5) c.rect(x - big / 2, y - big / 2, big, big);
          else {
            c.moveTo(x + big / 2, y);
            c.arc(x, y, big / 2, 0, 2 * Math.PI);
          }
        }
        c.fill();
      };
      for (const g of groups.current)
        if (m === null) draw(g.points, g.color, size, null);
        else draw(g.points, pale(g.color, 0.78), size, 0);
      if (m !== null) {
        const from = m.from === null ? null : at(m.from);
        if (from !== null)
          for (const hypothesis of [false, true]) {
            c.beginPath();
            for (const l of m.links) {
              if (l.hypothesis !== hypothesis) continue;
              const z = at(l.to);
              c.moveTo(from.x, from.y);
              c.quadraticCurveTo(
                (from.x + z.x) / 2 - (z.y - from.y) * 0.12,
                (from.y + z.y) / 2 + (z.x - from.x) * 0.12,
                z.x,
                z.y,
              );
            }
            c.strokeStyle = hypothesis ? HYPOTHESIS : LINK;
            c.globalAlpha = m.links.length > 1000 ? 0.12 : m.links.length > 100 ? 0.3 : 0.6;
            c.lineWidth = 1;
            c.setLineDash(hypothesis ? [5, 4] : []);
            c.stroke();
          }
        c.globalAlpha = 1;
        c.setLineDash([]);
        for (const g of groups.current) draw(g.points, g.color, Math.max(size, 3), 1);
        if (m.from !== null) {
          draw([m.from], "#e9041e", Math.max(size, 7), null);
          ring(c, at(m.from), Math.max(size / 2, 3.5) + 3, INK);
        }
      }
      // over the points, under nothing: where the name of a circle stands, those of its packets give way
      const low = shown.flatMap((s) => {
        const d = disc.get(s.place.id);
        if (d === undefined) return [];
        const lines = wrapped(s.place.name);
        const y = footOf(d, b);
        const half = Math.max(90, ...lines.map((l) => l.length * 6.4)) / 2;
        return [{ x1: d.x - half, x2: d.x + half, y1: y - 12, y2: y + lines.length * 13 + 4 }];
      });
      c.font = `${NAME.size}px ${MONO}`;
      c.textAlign = "center";
      for (const n of namesAt.current(v.k)) {
        const [x, y] = [v.x + n.x * v.k, v.y + n.y * v.k];
        const half = n.width / 2;
        if (x < -half || x > b.width + half || y < 0 || y > b.height + NAME.height) continue;
        if (low.some((o) => o.x1 < x + half && x - half < o.x2 && o.y1 < y && y - NAME.height < o.y2)) continue;
        let on = m === null;
        for (let p = n.packet.first; !on && p < n.packet.first + n.packet.count; p++) on = m?.lit[p] === 1;
        // read over the points of the next packets
        c.fillStyle = "rgba(244, 246, 250, 0.88)";
        c.fillRect(x - half - 3, y - NAME.size, n.width + 6, NAME.height + 2);
        c.fillStyle = on ? INK : "#a3adbf";
        c.fillText(n.text, x, y);
      }
      for (const p of [row, pointed.current]) if (p !== null) ring(c, at(p), Math.max(size / 2, 2) + 3, INK);
    }
    const text = label.current;
    if (text !== null) {
      const p = pointed.current;
      if (p === null) text.setAttribute("visibility", "hidden");
      else {
        const [x, y] = [v.x + (cloud.x[p] as number) * v.k, v.y + (cloud.y[p] as number) * v.k];
        const right = x > b.width * 0.6;
        const off = 12 + Math.min(v.k * 0.74, 22) / 2;
        text.setAttribute("visibility", "visible");
        text.setAttribute("x", (x + (right ? -off : off)).toFixed(1));
        text.setAttribute("y", (y + 4).toFixed(1));
        text.setAttribute("text-anchor", right ? "end" : "start");
      }
    }
  }, [cloud, home, view]);

  const later = useCallback(() => {
    if (typeof requestAnimationFrame !== "function") return paint();
    if (raf.current !== null) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = null;
      paint();
    });
  }, [paint]);
  useEffect(
    () => () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
    },
    [],
  );

  // the frame changes size: the whole stays whole, a view one has chosen stays
  const framed = useRef<View | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: home reads the bounds of the last render
  useLayoutEffect(() => {
    const now = home();
    const v = view.current;
    const f = framed.current;
    if (v === null || (f !== null && v.k === f.k && v.x === f.x && v.y === f.y)) view.current = now;
    framed.current = now;
  }, [home, view, bounds]);
  useLayoutEffect(() => paint());

  useEffect(() => {
    const el = wrap.current;
    if (el === null) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width < 50 || r.height < 50) return;
      const now = latest.current.bounds;
      if (Math.abs(r.width - now.width) >= 1 || Math.abs(r.height - now.height) >= 1)
        onBounds({ width: r.width, height: r.height });
    };
    measure();
    if (typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onBounds]);

  const zoomAt = useCallback(
    (by: number, px: number, py: number) => {
      const v = view.current ?? home();
      const least = home().k;
      // up to where a point is as large as a small circle of the map
      const k = Math.max(least * 0.5, Math.min(Math.max(40, least * 2), v.k * by));
      view.current = { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
      later();
    },
    [home, later, view],
  );
  handle.current = {
    recentre: () => {
      view.current = home();
      paint();
    },
    zoom: (by) => zoomAt(by, bounds.width / 2, bounds.height / 2),
  };
  useEffect(() => {
    const el = wrap.current;
    if (el === null) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.002), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  /** The point under the pointer, when a click would take it. */
  const pointAt = (c: CloudCircle, e: { clientX: number; clientY: number }): number | null => {
    const v = view.current;
    const r = wrap.current?.getBoundingClientRect();
    if (v === null || r === undefined || (c.place.id !== inside && v.k < CLICKABLE)) return null;
    const [x, y] = [(e.clientX - r.left - v.x) / v.k, (e.clientY - r.top - v.y) / v.k];
    let best: number | null = null;
    let least = (REACH / v.k) ** 2;
    for (let p = c.first; p < c.first + c.count; p++) {
      const d = ((cloud.x[p] as number) - x) ** 2 + ((cloud.y[p] as number) - y) ** 2;
      if (d > least || hidden.has(world.elements[cloud.owner[p] as number]?.graph as number)) continue;
      least = d;
      best = p;
    }
    return best;
  };
  const point = (p: number | null) => {
    if (p === pointed.current) return;
    pointed.current = p;
    if (label.current !== null) label.current.textContent = p === null ? "" : nameOf(p);
    later();
  };

  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    travelled.current = 0;
    hand.current = { x: e.clientX, y: e.clientY, view: { ...(view.current ?? home()) }, travel: 0 };
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const h = hand.current;
    if (h === null) return;
    const [dx, dy] = [e.clientX - h.x, e.clientY - h.y];
    travelled.current = Math.max(travelled.current, Math.abs(dx) + Math.abs(dy));
    if (travelled.current <= 4) return;
    pointed.current = null;
    view.current = { ...h.view, x: h.view.x + dx, y: h.view.y + dy };
    later();
  };
  const onUp = () => {
    hand.current = null;
  };

  const into =
    <T extends SVGElement>(map: Map<string, T>, key: string) =>
    (el: T | null) => {
      if (el === null) map.delete(key);
      else map.set(key, el);
    };
  const colours = [...new Set(lines.filter((l) => l.arrow).map((l) => l.color))];
  const marker = (c: string) => `ke${uid}-${c.replace("#", "")}`;
  return (
    <div
      ref={wrap}
      data-everything={cloud.x.length}
      data-lit={marks === null ? undefined : marks.lit.reduce((s, x) => s + x, 0)}
      data-linked={marks?.links.length}
      style={{ position: "absolute", inset: 0 }}
    >
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a background click clears the choice; the keyboard reaches each circle, and its points through the sheet */}
      <svg
        width="100%"
        height="100%"
        style={{ display: "block", cursor: "grab", touchAction: "none", userSelect: "none" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={onUp}
        onClick={() => {
          if (travelled.current <= 4) onNothing();
        }}
      >
        <title>Tout ce que contient la plateforme, un point par élément</title>
        <defs>
          {colours.map((c) => (
            <marker
              key={c}
              id={marker(c)}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path d="M0,1 L9,5 L0,9 z" fill={c} />
            </marker>
          ))}
        </defs>
        {lines.map((l) => (
          <g key={l.key}>
            <path
              ref={into(els.current.lines, l.key)}
              data-line={l.key}
              fill="none"
              stroke={l.color}
              strokeWidth={l.width}
              strokeDasharray={l.dash ?? undefined}
              opacity={l.opacity * (marks?.from != null ? 0.25 : 1)}
              markerEnd={l.arrow ? `url(#${marker(l.color)})` : undefined}
              style={{ pointerEvents: "none" }}
            />
            {l.opacity > 0.1 && (
              // biome-ignore lint/a11y/noStaticElementInteractions: a wider, invisible line to click on; the sheet lists the same links as buttons
              <path
                ref={into(els.current.hits, l.key)}
                fill="none"
                stroke="transparent"
                strokeWidth={11}
                style={{ cursor: "pointer" }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (travelled.current <= 4) onLine(l);
                }}
              />
            )}
          </g>
        ))}
        {circles.map((c) => {
          const id = c.place.id;
          const own = c.place.graph === null ? "#5a6b8c" : (world.graphs[c.place.graph]?.color ?? "#5a6b8c");
          return (
            // biome-ignore lint/a11y/useSemanticElements: a circle of the drawing cannot be a button element
            <circle
              key={id}
              ref={into(els.current.circles, id)}
              role="button"
              tabIndex={0}
              aria-label={`${c.place.name}, ${subs.get(id) ?? ""}`}
              aria-pressed={id === chosen}
              data-circle={id}
              fill={pale(own, 0.92)}
              stroke={id === chosen ? "#e9041e" : pale(own, 0.65)}
              strokeWidth={id === chosen ? 2.4 : 1.2}
              style={{ cursor: "pointer" }}
              onClick={(e) => {
                e.stopPropagation();
                if (travelled.current > 4) return;
                // the point named under the pointer is the one taken
                const p = pointed.current ?? pointAt(c, e);
                if (p === null) onCircle(id);
                else onPoint(p);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                onCircle(id);
              }}
              onPointerMove={(e) => {
                if (hand.current === null) point(pointAt(c, e));
              }}
              onPointerLeave={() => point(null)}
            />
          );
        })}
      </svg>
      <canvas
        ref={canvas}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
      />
      <svg
        aria-hidden="true"
        width="100%"
        height="100%"
        style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      >
        {circles.map((c) => {
          const names = wrapped(c.place.name);
          const sub = subs.get(c.place.id);
          return (
            <g key={c.place.id} ref={into(els.current.names, c.place.id)}>
              <text textAnchor="middle" fontSize={11.5} fill={INK} {...HALO}>
                {names.map((n, i) => (
                  <tspan key={n} x={0} y={i * 13}>
                    {n}
                  </tspan>
                ))}
                {sub !== undefined && (
                  <tspan x={0} y={names.length * 13} fill={SECONDARY} fontSize={10.5}>
                    {sub}
                  </tspan>
                )}
              </text>
            </g>
          );
        })}
        <text ref={label} visibility="hidden" fontSize={12} fontWeight={500} fill={INK} {...HALO} />
      </svg>
    </div>
  );
}

/** Where the name of a circle stands: under it, or at the bottom of the frame when one looks inside. */
function footOf(d: { y: number; r: number }, b: Bounds): number {
  const low = d.y + d.r + 14;
  return d.y - d.r < b.height - 60 ? Math.min(low, Math.max(b.height - 34, d.y - d.r + 14)) : low;
}

function ring(c: CanvasRenderingContext2D, at: { x: number; y: number }, r: number, color: string) {
  c.beginPath();
  c.arc(at.x, at.y, r, 0, 2 * Math.PI);
  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.stroke();
}

/** « 12 300 », under a circle. */
export const saysHow = (n: number, words: string | null): string =>
  words === null ? count(n) : `${count(n)} ${words}`;
