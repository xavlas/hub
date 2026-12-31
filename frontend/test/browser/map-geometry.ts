// What the Explorer's map looks like once drawn, read in the page: runs in the browser, so it uses nothing from
// outside itself.

export interface MapGeometry {
  /** Texts that leave the frame of the map. */
  outside: string[];
  /** Two texts one over the other. */
  over: string[];
  /** Names that lie on a circle which is not theirs. */
  covered: string[];
  /** Part of the frame's width used by the circles and the texts, from 0 to 1. */
  used: number;
  circles: number;
  lines: number;
}

export function mapGeometry(): MapGeometry {
  const map = document.querySelector("svg[data-map]") as SVGSVGElement;
  const frame = map.getBoundingClientRect();
  const texts = [...map.querySelectorAll("text")]
    .filter((t) => (t.textContent ?? "").trim() !== "" && getComputedStyle(t).visibility !== "hidden")
    .map((t) => ({ text: t.textContent as string, r: t.getBoundingClientRect() }));
  const discs = [...map.querySelectorAll("[data-circle]")].flatMap((g) => {
    const c = g.querySelector(":scope > circle");
    return c === null || g.querySelector("[data-circle]") !== null ? [] : [c.getBoundingClientRect()];
  });
  const over: string[] = [];
  texts.forEach((a, i) => {
    for (const b of texts.slice(i + 1)) {
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      // the line box of a text is taller than its letters
      if (w > 3 && h > 5) over.push(`${a.text} | ${b.text}`);
    }
  });
  const covered = texts
    .filter(({ r }) => {
      const x = (r.left + r.right) / 2;
      const y = (r.top + r.bottom) / 2;
      return discs.some((d) => Math.hypot(x - (d.left + d.right) / 2, y - (d.top + d.bottom) / 2) < d.width / 2 - 2);
    })
    .map((t) => t.text);
  const all = [...discs, ...texts.map((t) => t.r)];
  return {
    outside: texts
      .filter(
        ({ r }) =>
          r.left < frame.left - 1 || r.right > frame.right + 1 || r.top < frame.top - 2 || r.bottom > frame.bottom + 2,
      )
      .map((t) => t.text),
    over,
    covered,
    used: (Math.max(...all.map((r) => r.right)) - Math.min(...all.map((r) => r.left))) / frame.width,
    circles: discs.length,
    lines: map.querySelectorAll("[data-line]").length,
  };
}
