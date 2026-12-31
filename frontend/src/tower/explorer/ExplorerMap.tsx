// The Explorer's living map, in SVG (true curves, hulls, wheel zoom). React draws what each thing looks like, at the
// places board.ts gives; a small simulation lets a circle be dragged, the others stepping aside and coming back, and
// writes the positions straight into the elements, so a frame costs no React render.
import { type PointerEvent, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import { BODY, INK, MONO, SECONDARY } from "../ui/text.tsx";
import type { LoopBox } from "./board.ts";
import { type Composition, count, type Disc, tail } from "./compose.ts";
import { edgeAt, edgePath, hullPath, type LabelAsk, labelWidth, placeLabels } from "./geometry.ts";
import type { Bounds } from "./physics.ts";
import { type Line, pale, type Scene } from "./scene.ts";

export const DEFAULT_BOUNDS: Bounds = { width: 900, height: 560 };
/** The stroke of a hull: half of it lies outside its members. */
const HULL = 44;
const LOOSE_NAME = 26;

interface View {
  k: number;
  x: number;
  y: number;
}
interface Spot {
  x: number;
  y: number;
}

interface Sim {
  at: Map<string, Spot>;
  /** Where a circle was dragged, until the drawing changes. */
  moved: Map<string, Spot>;
  view: View;
  home: View;
  tween: { from: View; frame: number } | null;
  dragged: string | null;
  travel: number;
  last: [number, number];
  pan: { x: number; y: number; view: View } | null;
  raf: number | null;
}

const homeOf = (spread: number, b: Bounds): View => {
  const k = 1 / spread;
  return { k, x: (b.width / 2) * (1 - k), y: (b.height / 2) * (1 - k) };
};

const still = (): boolean =>
  typeof requestAnimationFrame !== "function" ||
  typeof matchMedia !== "function" ||
  matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where names go where there is room, a family goes by the name of its first element alone. */
const short = (full: string): string => tail(full.replace(/^(.*, a|A)utour de /, ""), LOOSE_NAME);

export interface MapHandle {
  recentre: () => void;
  zoom: (by: number) => void;
}

export function ExplorerMap({
  drawing,
  scene,
  bounds,
  color,
  chosen,
  ghost,
  onBounds,
  onChoose,
  onOpen,
  onLine,
  onHover,
  handle,
}: {
  drawing: Composition;
  scene: Scene;
  bounds: Bounds;
  /** The colour of the opened place. */
  color: string;
  chosen: string | null;
  /** What the chosen circle names and no graph resolves. */
  ghost: { id: string; of: string; text: string } | null;
  onBounds: (b: Bounds) => void;
  onChoose: (id: string | null) => void;
  onOpen: (id: string) => void;
  onLine: (line: Line) => void;
  onHover: (id: string | null) => void;
  handle: { current: MapHandle | null };
}) {
  const uid = useId().replace(/:/g, "");
  const wrap = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const zoom = useRef<SVGGElement>(null);
  const gap = useRef<{ group: SVGGElement | null; lead: SVGPathElement | null }>({ group: null, lead: null });
  const els = useRef({
    discs: new Map<string, SVGGElement>(),
    names: new Map<string, SVGGElement>(),
    lines: new Map<string, SVGPathElement>(),
    hits: new Map<string, SVGPathElement>(),
    counts: new Map<string, SVGTextElement>(),
    small: new Map<string, SVGTextElement>(),
  });
  const sim = useRef<Sim>({
    at: new Map(),
    moved: new Map(),
    view: { k: 1, x: 0, y: 0 },
    home: { k: 1, x: 0, y: 0 },
    tween: null,
    dragged: null,
    travel: 0,
    last: [0, 0],
    pan: null,
    raf: null,
  });
  const latest = useRef({ drawing, scene, bounds, ghost });
  latest.current = { drawing, scene, bounds, ghost };
  /** Where each small circle is drawn: its blob and its place in it. */
  const small = useMemo(
    () =>
      new Map(
        drawing.discs.flatMap((d) =>
          (d.inner ?? []).map((i) => [i.place.id, { blob: d.place.id, x: i.x, y: i.y, r: i.r }] as const),
        ),
      ),
    [drawing],
  );

  const paint = useCallback(() => {
    const s = sim.current;
    const { drawing: d, scene: sc, bounds: b, ghost: g } = latest.current;
    const e = els.current;
    const at = (id: string): Spot | null => s.at.get(id) ?? null;
    zoom.current?.setAttribute("transform", `translate(${s.view.x},${s.view.y}) scale(${s.view.k})`);
    // names keep their size on screen, whatever the zoom; far out they shrink with the map
    const text = Math.min(1 / s.view.k, 1.25 / s.home.k);
    const size = new Map<string, number>(d.discs.map((x) => [x.place.id, x.r]));
    const discs: { x: number; y: number; r: number }[] = [];
    const taken: [number, number, number, number][] = [];
    const asks: LabelAsk[] = [];
    // in a family, names come with the zoom, and around the dot looked at
    const near = (id: string) => sc.looks.get(id)?.state === "d1" || sc.looks.get(id)?.state === "chosen";
    const close = s.view.k / s.home.k > 1.7;
    const named = (id: string, p: Spot, q: Spot) => {
      if (near(id)) return true;
      if (!close || sc.looks.get(id)?.state === "faded") return false;
      const sx = (p.x + q.x) * s.view.k + s.view.x;
      const sy = (p.y + q.y) * s.view.k + s.view.y;
      return sx > 0 && sy > 0 && sx < b.width && sy < b.height;
    };
    for (const [i, x] of d.discs.entries()) {
      const p = at(x.place.id);
      if (p === null) continue;
      e.discs.get(x.place.id)?.setAttribute("transform", `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
      const name = e.names.get(x.place.id);
      name?.setAttribute("transform", `translate(${p.x.toFixed(1)},${p.y.toFixed(1)}) scale(${text.toFixed(3)})`);
      if (x.inner === null) discs.push({ ...p, r: x.r });
      else for (const q of x.inner) discs.push({ x: p.x + q.x, y: p.y + q.y, r: q.r });
      if (x.loose) {
        const state = sc.looks.get(x.place.id)?.state;
        asks.push({
          id: x.place.id,
          ...p,
          r: x.r,
          width: labelWidth(short(x.place.name), x.mono) * text,
          priority: state === "chosen" ? 1 : state === "d1" ? 4 : state === "faded" ? 7 : i < 40 ? 5 : 6,
        });
      } else if (x.beside !== null) {
        const w = labelWidth(x.side, x.mono, x.sub ?? "") * text;
        const edge = p.x + x.beside * (x.r + 4);
        taken.push([
          x.beside === 1 ? edge : edge - w,
          p.y - 7 * text,
          x.beside === 1 ? edge + w : edge,
          p.y + 7 * text,
        ]);
      } else {
        const w = (Math.max(...x.lines.map((l) => labelWidth(l, x.mono))) / 2 + 2) * text;
        const h = (x.lines.length + (x.inner === null && x.sub !== null ? 1 : 0)) * 13 * text;
        taken.push(
          x.inner === null
            ? [p.x - w, p.y + x.r, p.x + w, p.y + x.r + h]
            : [p.x - w, p.y - x.r - (7 + 13 * x.lines.length) * text, p.x + w, p.y - x.r],
        );
      }
      if (x.inner !== null)
        for (const [k, q] of x.inner.entries())
          if (x.swarm === null ? q.place.kind !== "rest" || near(q.place.id) : named(q.place.id, p, q))
            asks.push({
              id: q.place.id,
              x: p.x + q.x,
              y: p.y + q.y,
              r: q.r,
              width: labelWidth(short(q.place.name), true) * text,
              priority:
                sc.looks.get(q.place.id)?.state === "chosen" ? 1 : near(q.place.id) ? 4 : k === 0 ? 4 : 5 + k / 100,
            });
    }
    const spots =
      asks.length === 0
        ? null
        : placeLabels(asks, discs, b.width, text, taken, [
            -s.home.x / s.home.k,
            (b.width - s.home.x) / s.home.k,
            -s.home.y / s.home.k,
          ]);
    for (const [id, t] of e.small) {
      const spot = spots?.get(id);
      const seen = t.getAttribute("visibility") !== "hidden";
      if (seen !== (spot !== undefined)) t.setAttribute("visibility", spot === undefined ? "hidden" : "visible");
      if (spot === undefined) continue;
      t.setAttribute("transform", `translate(${spot.x.toFixed(1)},${spot.y.toFixed(1)}) scale(${text.toFixed(3)})`);
      t.setAttribute("text-anchor", spot.anchor);
    }
    const place = d.place.id;
    const region = d.board.region;
    const end = (id: string): { x: number; y: number; r: number } | null => {
      const own = small.get(id);
      if (own !== undefined) {
        const p = at(own.blob);
        return p === null ? null : { x: p.x + own.x, y: p.y + own.y, r: own.r };
      }
      const p = at(id);
      return p === null ? null : { ...p, r: size.get(id) ?? 0 };
    };
    /** A line to the opened place itself stops on its rim. */
    const rim = (from: { x: number; y: number }) => {
      if (region === null) return null;
      const a = Math.atan2((from.y - region.y) / region.ry, (from.x - region.x) / region.rx);
      return { x: region.x + Math.cos(a) * region.rx, y: region.y + Math.sin(a) * region.ry, r: 0 };
    };
    // the ghost stands at the corner of its circle where it covers least
    const of = g === null ? null : end(g.of);
    if (g !== null && of !== null) {
      const w = (labelWidth(g.text, false) + 20) * text;
      const corners = ([1, -1] as const).flatMap((sy) =>
        ([1, -1] as const).map((sx) => {
          const x = of.x + sx * (of.r + 24 * text);
          const y = of.y - sy * (of.r + 8 * text);
          const box = [
            sx > 0 ? x - 8 * text : x - w,
            y - 9 * text,
            sx > 0 ? x + w : x + 8 * text,
            y + 9 * text,
          ] as const;
          const hits =
            discs.filter((q) => q.x + q.r > box[0] && q.x - q.r < box[2] && q.y + q.r > box[1] && q.y - q.r < box[3])
              .length + taken.filter((q) => q[2] > box[0] && q[0] < box[2] && q[3] > box[1] && q[1] < box[3]).length;
          return { x, y, sx, box, hits };
        }),
      );
      const best = corners.reduce((m, c) => (c.hits < m.hits ? c : m));
      taken.push([...best.box]);
      gap.current.group?.setAttribute(
        "transform",
        `translate(${best.x.toFixed(1)},${best.y.toFixed(1)}) scale(${text.toFixed(3)})`,
      );
      const words = gap.current.group?.querySelector("text");
      words?.setAttribute("x", String(best.sx * 11));
      words?.setAttribute("text-anchor", best.sx > 0 ? "start" : "end");
      gap.current.lead?.setAttribute("d", edgePath(of, { x: best.x, y: best.y, r: 6.5 * text }, 0));
    }
    const numbers: (Spot & { half: number })[] = [];
    for (const l of sc.lines) {
      let a = l.edge.source === place ? null : end(l.edge.source);
      let z = l.edge.target === place ? null : end(l.edge.target);
      if (a === null && z !== null && l.edge.source === place) a = rim(z);
      if (z === null && a !== null && l.edge.target === place) z = rim(a);
      const path = e.lines.get(l.key);
      if (a === null || z === null) {
        path?.setAttribute("d", "");
        continue;
      }
      // on a band, a line between two circles of one row passes over those that stand between them
      const far = Math.abs(a.x - z.x);
      const row = d.board.bands.length + d.board.floors.length > 0 && Math.abs(a.y - z.y) < 6;
      const over = Math.min(2.3 * (Math.max(a.r, z.r) + 6), far * 0.2) * (l.edge.two && a.x < z.x ? 0.6 : 1);
      const bow = row ? (a.x < z.x ? -over : over) : l.edge.two ? 18 : 0;
      const line = edgePath(a, z, bow);
      path?.setAttribute("d", line);
      path?.setAttribute("opacity", String(l.opacity));
      e.hits.get(l.key)?.setAttribute("d", line);
      const count = l.label === null ? undefined : e.counts.get(l.key);
      if (count === undefined) continue;
      // each number stands where its line is clear of the circles and of the other numbers
      const [from, to] = [a, z];
      const half = labelWidth(l.label ?? "", false) / 2 + 3;
      const w = half * text;
      const h = 6 * text;
      /** What a number at `t` would cover: another number is the worst, then a circle, then a name. */
      const cost = (t: number) => {
        const p = edgeAt(from, to, bow, t);
        const near = (q: Spot, across: number, down: number) =>
          Math.abs(p.x - q.x) < across + w && Math.abs(p.y - q.y) < down + h;
        return (
          9 * numbers.filter((q) => near(q, q.half, 7 * text)).length +
          3 * discs.filter((q) => near(q, q.r, q.r)).length +
          taken.filter((q) => p.x + w > q[0] && p.x - w < q[2] && p.y + h > q[1] && p.y - h < q[3]).length
        );
      };
      const tries = l.edge.two
        ? [0.38, 0.28, 0.48, 0.6, 0.7, 0.2, 0.8, 0.33, 0.43, 0.54, 0.65, 0.75]
        : [0.5, 0.4, 0.62, 0.3, 0.72, 0.22, 0.8, 0.45, 0.56, 0.35, 0.67, 0.26];
      let t = tries[0] as number;
      let least = Number.POSITIVE_INFINITY;
      for (const at of tries) {
        const c = cost(at);
        if (c < least) {
          least = c;
          t = at;
        }
        if (c === 0) break;
      }
      const m = edgeAt(a, z, bow, t);
      numbers.push({ ...m, half: w });
      const move = `translate(${m.x.toFixed(1)},${(m.y + 3).toFixed(1)}) scale(${text.toFixed(3)})`;
      count.setAttribute("transform", move);
    }
  }, [small]);

  const run = useCallback(() => {
    const s = sim.current;
    if (still()) {
      for (const [id, p] of latest.current.drawing.board.at) s.at.set(id, { ...(s.moved.get(id) ?? p) });
      if (s.tween !== null) s.view = { ...s.home };
      s.tween = null;
      paint();
      return;
    }
    if (s.raf !== null) return;
    const frame = () => {
      s.raf = null;
      const { board, discs } = latest.current.drawing;
      let active = s.dragged !== null;
      if (s.tween !== null) {
        s.tween.frame += 1;
        const u = Math.min(1, s.tween.frame / 36);
        const k = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
        const f = s.tween.from;
        s.view = { k: f.k + (s.home.k - f.k) * k, x: f.x + (s.home.x - f.x) * k, y: f.y + (s.home.y - f.y) * k };
        if (u >= 1) s.tween = null;
        else active = true;
      }
      const pushing =
        s.dragged === null ? null : { p: s.at.get(s.dragged), r: discs.find((d) => d.place.id === s.dragged)?.r ?? 0 };
      for (const d of discs) {
        const id = d.place.id;
        const p = s.at.get(id);
        const to = s.moved.get(id) ?? board.at.get(id);
        if (p === undefined || to === undefined || id === s.dragged) continue;
        const dx = to.x - p.x;
        const dy = to.y - p.y;
        if (Math.abs(dx) + Math.abs(dy) > 0.2) {
          p.x += dx * 0.14;
          p.y += dy * 0.14;
          active = true;
        }
        // a dragged circle pushes the others aside; they come back
        if (pushing?.p !== undefined) {
          const ex = p.x - pushing.p.x;
          const ey = p.y - pushing.p.y;
          const far = Math.hypot(ex, ey) || 1;
          const need = pushing.r + d.r + 12;
          if (far < need) {
            p.x += (ex / far) * (need - far) * 0.5;
            p.y += (ey / far) * (need - far) * 0.5;
          }
        }
      }
      paint();
      if (active) s.raf = requestAnimationFrame(frame);
    };
    s.raf = requestAnimationFrame(frame);
  }, [paint]);

  useEffect(
    () => () => {
      const s = sim.current;
      if (s.raf !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(s.raf);
      s.raf = null;
    },
    [],
  );

  // a new drawing stands at its final places at once, whole in the frame; only a dragged circle and « Recentrer » move.
  // The same level drawn again (the members of the chosen class have come) keeps the zoom and what was dragged.
  const shape = `${drawing.place.id}|${drawing.grouping}`;
  const before = useRef<{ shape: string; at: ReadonlyMap<string, Spot> } | null>(null);
  useLayoutEffect(() => {
    const s = sim.current;
    const { at, spread } = drawing.board;
    const old = before.current?.at;
    for (const [id] of s.moved) {
      const [p, q] = [old?.get(id), at.get(id)];
      if (p === undefined || q === undefined || p.x !== q.x || p.y !== q.y) s.moved.delete(id);
    }
    s.at = new Map([...at].map(([id, p]) => [id, { ...(s.moved.get(id) ?? p) }]));
    const home = homeOf(spread, bounds);
    if (before.current?.shape !== shape || home.k !== s.home.k || home.x !== s.home.x || home.y !== s.home.y) {
      s.home = home;
      s.view = { ...home };
      s.tween = null;
    }
    before.current = { shape, at };
  }, [drawing, bounds, shape]);

  // every render draws the positions the simulation holds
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
      const s = sim.current;
      const k = Math.max(s.home.k * 0.5, Math.min(6, s.view.k * by));
      const wx = (px - s.view.x) / s.view.k;
      const wy = (py - s.view.y) / s.view.k;
      s.view = { k, x: px - wx * k, y: py - wy * k };
      s.tween = null;
      paint();
    },
    [paint],
  );
  handle.current = {
    recentre: () => {
      const s = sim.current;
      s.tween = { from: { ...s.view }, frame: 0 };
      run();
    },
    zoom: (by) => zoomAt(by, bounds.width / 2, bounds.height / 2),
  };

  // wheel zoom around the pointer; a native listener, since React's is passive
  useEffect(() => {
    const el = svg.current;
    if (el === null) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.002), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const onDown = (id: string) => (e: PointerEvent<SVGGElement>) => {
    e.stopPropagation();
    const s = sim.current;
    s.dragged = id;
    s.travel = 0;
    s.last = [e.clientX, e.clientY];
  };
  const onBackground = (e: PointerEvent<SVGSVGElement>) => {
    const s = sim.current;
    s.travel = 0;
    s.last = [e.clientX, e.clientY];
    s.pan = { x: e.clientX, y: e.clientY, view: { ...s.view } };
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const s = sim.current;
    if (s.dragged === null && s.pan === null) return;
    const dx = e.clientX - s.last[0];
    const dy = e.clientY - s.last[1];
    s.travel += Math.abs(dx) + Math.abs(dy);
    s.last = [e.clientX, e.clientY];
    if (s.dragged !== null) {
      if (s.travel <= 4) return;
      const p = s.at.get(s.dragged);
      if (p === undefined) return;
      p.x += dx / s.view.k;
      p.y += dy / s.view.k;
      s.moved.set(s.dragged, { ...p });
      run();
    } else if (s.pan !== null) {
      s.view = { ...s.pan.view, x: s.pan.view.x + e.clientX - s.pan.x, y: s.pan.view.y + e.clientY - s.pan.y };
      s.tween = null;
      paint();
    }
  };
  const onUp = () => {
    const s = sim.current;
    s.dragged = null;
    if (s.pan !== null) {
      s.pan = null;
      if (s.travel <= 4) onChoose(null);
    }
  };
  const pick = (id: string) => (e: { detail: number; stopPropagation: () => void }) => {
    e.stopPropagation();
    const s = sim.current;
    if (s.travel > 4) {
      s.travel = 0;
      return;
    }
    if (e.detail >= 2) onOpen(id);
    else onChoose(id);
  };

  const into =
    <T extends SVGElement>(map: Map<string, T>, key: string) =>
    (el: T | null) => {
      if (el === null) map.delete(key);
      else map.set(key, el);
    };
  const acts = (id: string, name: string, blobId: string | null = null) => ({
    role: "button",
    tabIndex: 0,
    "aria-label": name,
    "aria-pressed": id === chosen,
    "data-circle": id,
    style: { cursor: "pointer" },
    onClick: pick(id),
    onKeyDown: (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Enter") onOpen(id);
      else onChoose(id);
    },
    onPointerEnter: () => onHover(id),
    onPointerLeave: () => onHover(blobId),
  });
  const colours = [...new Set(scene.lines.filter((l) => l.arrow).map((l) => l.color))];
  const marker = (c: string) => `kx${uid}-${c.replace("#", "")}`;
  const { board } = drawing;
  const text = board.spread;
  const west = (bounds.width * (1 - board.spread)) / 2;

  const blob = (disc: Disc) => {
    const look = scene.looks.get(disc.place.id);
    const inner = disc.inner ?? [];
    const hull = hullPath(inner);
    return (
      <>
        {disc.swarm !== null && (
          <>
            <circle
              r={disc.r}
              fill={look?.fill}
              stroke={look?.stroke}
              strokeWidth={chosen === disc.place.id ? 2.4 : 1.2}
            />
            <path
              d={disc.swarm.web}
              fill="none"
              stroke="#5a6b8c"
              strokeWidth={0.5}
              opacity={look?.state === "faded" ? 0.05 : 0.16}
              style={{ pointerEvents: "none" }}
            />
          </>
        )}
        {disc.swarm === null && chosen === disc.place.id && (
          <path d={hull} fill="none" stroke="#e9041e" strokeWidth={HULL + 3} strokeLinejoin="round" />
        )}
        {disc.swarm === null && (
          <path d={hull} fill={look?.fill} stroke={look?.fill} strokeWidth={HULL} strokeLinejoin="round" />
        )}
        {inner.map((i) => {
          const l = scene.looks.get(i.place.id);
          if (l === undefined) return null;
          return (
            <g
              key={i.place.id}
              transform={`translate(${i.x.toFixed(1)},${i.y.toFixed(1)})`}
              {...acts(i.place.id, i.place.name, disc.place.id)}
            >
              <title>{i.place.full ?? i.place.name}</title>
              {Array.from({ length: i.dots }, (_, k) => {
                const a = -Math.PI / 2 + (k * 2 * Math.PI) / i.dots;
                return (
                  <circle
                    // biome-ignore lint/suspicious/noArrayIndexKey: dots on a rim, all alike
                    key={k}
                    cx={Math.cos(a) * (i.r + 5)}
                    cy={Math.sin(a) * (i.r + 5)}
                    r={1.8}
                    fill={l.fill}
                    opacity={0.7}
                  />
                );
              })}
              <circle
                r={i.r}
                fill={l.fill}
                stroke={l.stroke}
                strokeWidth={disc.swarm !== null && l.dash === null ? 0 : l.strokeWidth}
                strokeDasharray={l.dash ?? undefined}
                opacity={l.opacity}
              />
            </g>
          );
        })}
      </>
    );
  };

  return (
    <div ref={wrap} style={{ position: "absolute", inset: 0 }}>
      <svg
        ref={svg}
        width="100%"
        height="100%"
        data-map
        style={{ display: "block", cursor: "grab", touchAction: "none", userSelect: "none" }}
        onPointerDown={onBackground}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={onUp}
      >
        <title>Carte de l'Explorateur</title>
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
        <g ref={zoom}>
          {board.region !== null && (
            <ellipse
              data-region
              cx={board.region.x}
              cy={board.region.y}
              rx={board.region.rx}
              ry={board.region.ry}
              fill={pale(color, 0.9)}
              stroke={pale(color, 0.6)}
              strokeWidth={1.2}
            />
          )}
          {board.bands.map((b, i) => (
            <g key={b.key} data-band={b.key}>
              {i > 0 && (
                <line
                  x1={west}
                  x2={west + bounds.width * board.spread}
                  y1={b.y - 3}
                  y2={b.y - 3}
                  stroke="rgba(18, 26, 56, 0.09)"
                />
              )}
              <g transform={`translate(${west},${b.y + b.height / 2}) scale(${text})`}>
                <text
                  y={b.sub === null ? 4 : -2}
                  fontSize={12}
                  fontWeight={500}
                  fill={b.key === "level:partial" ? "#b4233a" : INK}
                >
                  {b.title}
                </text>
                {b.sub !== null && (
                  <text y={12} fontSize={10.5} fill={SECONDARY}>
                    {b.sub}
                  </text>
                )}
              </g>
            </g>
          ))}
          {board.floors.map((f) => (
            <g key={f.key} data-floor={f.key}>
              {f.ys.map((y) => (
                <line
                  key={y}
                  x1={west + (y === f.ys[0] ? 0 : 74) * text}
                  x2={west + bounds.width * text}
                  y1={y}
                  y2={y}
                  stroke="rgba(18, 26, 56, 0.09)"
                />
              ))}
              <text
                transform={`translate(${west},${(f.ys[0] as number) - 5 * text}) scale(${text})`}
                fontSize={10}
                fill={f.key === "level:partial" ? "#b4233a" : SECONDARY}
              >
                {f.title}
              </text>
            </g>
          ))}
          {board.loops.map((l) => (
            <g key={l.key} data-loop={l.key}>
              <rect
                x={l.x}
                y={l.y}
                width={l.width}
                height={l.height}
                rx={14}
                fill="#fdeaec"
                stroke="#e9041e"
                strokeOpacity={0.55}
                strokeWidth={1.2}
              />
              {l.rows !== null && <Rows loop={l} text={text} />}
            </g>
          ))}
          {drawing.discs
            .filter((d) => d.inner !== null)
            .map((d) => (
              <g
                key={d.place.id}
                ref={into(els.current.discs, d.place.id)}
                onPointerDown={onDown(d.place.id)}
                {...acts(d.place.id, d.place.name)}
              >
                <title>{d.place.full ?? d.place.name}</title>
                {blob(d)}
              </g>
            ))}
          <g>
            {scene.lines.map((l) => (
              <path
                key={l.key}
                ref={into(els.current.lines, l.key)}
                data-line={l.key}
                fill="none"
                stroke={l.color}
                strokeWidth={l.width}
                strokeDasharray={l.dash ?? undefined}
                markerEnd={l.arrow ? `url(#${marker(l.color)})` : undefined}
                style={{ transition: "stroke .35s", pointerEvents: "none" }}
              />
            ))}
            {scene.lines
              .filter((l) => l.opacity > 0.1)
              .map((l) => (
                // biome-ignore lint/a11y/noStaticElementInteractions: a wider, invisible line to click on; the sheet lists the same links as buttons
                <path
                  key={l.key}
                  ref={into(els.current.hits, l.key)}
                  data-hit={l.key}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={11}
                  style={{ cursor: "pointer" }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (sim.current.travel <= 4) onLine(l);
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                />
              ))}
          </g>
          {drawing.discs
            .filter((d) => d.inner === null)
            .map((d) => {
              const look = scene.looks.get(d.place.id);
              if (look === undefined) return null;
              return (
                <g
                  key={d.place.id}
                  ref={into(els.current.discs, d.place.id)}
                  onPointerDown={onDown(d.place.id)}
                  {...acts(d.place.id, d.place.name)}
                >
                  <title>{d.place.full ?? d.place.name}</title>
                  <circle
                    r={d.r}
                    fill={look.fill}
                    stroke={look.stroke}
                    strokeWidth={look.strokeWidth}
                    strokeDasharray={look.dash ?? undefined}
                    opacity={look.opacity}
                    style={{ transition: "fill .35s, stroke .35s" }}
                  />
                  {look.loop && (
                    <circle
                      data-in-loop
                      r={d.r + 2.6}
                      fill="none"
                      stroke="#e9041e"
                      strokeWidth={1.8}
                      opacity={look.state === "faded" ? 0.25 : 0.9}
                    />
                  )}
                  {look.state === "chosen" && (
                    <circle r={d.r + (look.loop ? 6 : 4)} fill="none" stroke={INK} strokeWidth={1.4} />
                  )}
                  <Ring r={d.r} ring={look.ring} faded={look.state === "faded"} />
                </g>
              );
            })}
          {ghost !== null && (
            <g>
              <path
                ref={(el) => {
                  gap.current.lead = el;
                }}
                fill="none"
                stroke="#e9041e"
                strokeWidth={1.2}
                strokeDasharray="2 4"
              />
              <g
                ref={(el) => {
                  gap.current.group = el;
                }}
                onPointerDown={(e) => e.stopPropagation()}
                {...acts(ghost.id, ghost.text)}
              >
                <circle r={6.5} fill="#ffffff" stroke="#e9041e" strokeWidth={1.5} strokeDasharray="3 2" />
                <text x={11} y={4} fontSize={10.5} fontStyle="italic" fill={SECONDARY} {...HALO}>
                  {ghost.text}
                </text>
              </g>
            </g>
          )}
          <g style={{ pointerEvents: "none" }}>
            {scene.lines
              .filter((l) => l.label !== null)
              .map((l) => (
                <text
                  key={l.key}
                  ref={into(els.current.counts, l.key)}
                  data-count={l.key}
                  textAnchor="middle"
                  fontSize={10.5}
                  fill={BODY}
                  stroke="#f4f6fa"
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {l.label}
                </text>
              ))}
            {drawing.discs.map((d) =>
              d.loose ? (
                <Small
                  key={d.place.id}
                  id={d.place.id}
                  name={d.place.name}
                  mono={d.mono}
                  scene={scene}
                  into={into(els.current.small, d.place.id)}
                />
              ) : (
                <g key={d.place.id} ref={into(els.current.names, d.place.id)}>
                  <Name disc={foundIn(d, scene)} scale={text} fill={scene.looks.get(d.place.id)?.text ?? BODY} />
                </g>
              ),
            )}
            {drawing.discs.flatMap((d) =>
              (d.inner ?? []).map((i) => (
                <Small
                  key={i.place.id}
                  id={i.place.id}
                  name={i.place.name}
                  mono
                  scene={scene}
                  into={into(els.current.small, i.place.id)}
                />
              )),
            )}
          </g>
        </g>
      </svg>
    </div>
  );
}

/** The colours of the graphs an application holds, around its circle. */
function Ring({ r, ring, faded }: { r: number; ring: readonly { color: string; share: number }[]; faded: boolean }) {
  const round = 2 * Math.PI * (r - 1);
  let from = 0;
  return ring.map((s) => {
    const length = s.share * round;
    const start = from;
    from += length;
    return (
      <circle
        key={s.color}
        r={r - 1}
        fill="none"
        stroke={s.color}
        strokeWidth={4}
        opacity={faded ? 0.25 : 1}
        strokeDasharray={`${Math.max(0.1, length - (ring.length > 1 ? 1 : 0))} ${round}`}
        strokeDashoffset={-start}
        transform="rotate(-90)"
      />
    );
  });
}

const HALO = { stroke: "#f4f6fa", strokeWidth: 3, strokeLinejoin: "round", paintOrder: "stroke" } as const;

/** The rows inside a loop: a line each, and which end is up. */
function Rows({ loop, text }: { loop: LoopBox; text: number }) {
  const rows = loop.rows ?? [];
  const [top, bottom] = [rows[0]?.y ?? 0, rows.at(-1)?.y ?? 0];
  const x = loop.x + 14;
  return (
    <g data-rows={rows.length}>
      {rows.map((r) => (
        <line
          key={r.y}
          x1={loop.inside[0] - 4}
          x2={loop.x + loop.width - 10}
          y1={r.y}
          y2={r.y}
          stroke="rgba(18, 26, 56, 0.08)"
        />
      ))}
      <path
        d={`M${x},${top + 12}V${bottom - 14}m-3,-5l3,5l3,-5`}
        fill="none"
        stroke={SECONDARY}
        strokeWidth={1}
        opacity={0.6}
      />
      {[
        [top, "plutôt en haut"],
        [bottom, "plutôt en bas"],
      ].map(([y, words]) => (
        <text
          key={words}
          transform={`translate(${x - 3},${Number(y) + 4}) scale(${text})`}
          fontSize={11}
          fill={SECONDARY}
        >
          {words}
        </text>
      ))}
    </g>
  );
}

/** During a search, a circle says how many names were found in it instead of what it holds. */
function foundIn(disc: Disc, scene: Scene): Disc {
  const n = scene.looks.get(disc.place.id)?.found ?? null;
  return n === null ? disc : { ...disc, sub: n === 0 ? null : `${count(n)} ${n > 1 ? "trouvés" : "trouvé"}` };
}

/** The name under a circle, or above a blob, with what it holds. */
function Name({ disc, scale, fill }: { disc: Disc; scale: number; fill: string }) {
  if (disc.inner !== null)
    return (
      <text textAnchor="middle" fontSize={11.5} fill={fill} {...HALO}>
        {disc.lines.map((l, i) => (
          <tspan
            key={l}
            x={0}
            y={-(disc.r + 4) / scale - 13 * (disc.lines.length - 1 - i)}
            fontWeight={i === 0 ? 500 : 400}
          >
            {l}
          </tspan>
        ))}
        <tspan dx={5} fill={SECONDARY} fontWeight={400}>
          {disc.sub}
        </tspan>
      </text>
    );
  if (disc.beside !== null)
    return (
      <text
        x={disc.beside * (disc.r / scale + 5)}
        y={4}
        textAnchor={disc.beside === 1 ? "start" : "end"}
        fontFamily={disc.mono ? MONO : undefined}
        fontSize={disc.mono ? 10.5 : 11.5}
        fill={fill}
        {...HALO}
      >
        {disc.side}
        {disc.sub !== null && (
          <tspan dx={5} fill={SECONDARY} fontSize={10.5}>
            {disc.sub}
          </tspan>
        )}
      </text>
    );
  const top = disc.r / scale + 14;
  return (
    <text
      textAnchor="middle"
      fontFamily={disc.mono ? MONO : undefined}
      fontSize={disc.mono ? 10.5 : 11.5}
      fill={fill}
      {...HALO}
    >
      {disc.lines.map((l, i) => (
        <tspan key={l} x={0} y={top + i * 13}>
          {l}
        </tspan>
      ))}
      {disc.sub !== null && (
        <tspan x={0} y={top + disc.lines.length * 13} fill={SECONDARY} fontSize={10.5}>
          {disc.sub}
        </tspan>
      )}
    </text>
  );
}

function Small({
  id,
  name,
  mono,
  scene,
  into,
}: {
  id: string;
  name: string;
  mono: boolean;
  scene: Scene;
  into: (el: SVGTextElement | null) => void;
}) {
  const look = scene.looks.get(id);
  return (
    <text
      ref={into}
      visibility="hidden"
      fontFamily={mono ? MONO : undefined}
      fontSize={mono ? 10.5 : 11.5}
      fill={look?.text ?? BODY}
      opacity={look?.state === "faded" ? 0.5 : 1}
      {...HALO}
    >
      {short(name)}
    </text>
  );
}
