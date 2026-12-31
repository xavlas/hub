// What a drawing really looks like, read in the page: runs in the browser, so it uses nothing from outside itself.

export interface Geometry {
  /** Texts that leave their button, or the card. */
  outside: string[];
  /** Two texts one over the other. */
  over: string[];
  /** Part of the card's width used by what it draws, from 0 to 1. */
  used: number;
  /** Width of the centre column, and of each side. */
  columns: number[];
  /** Bars per unit counted, in pixels: equal when both sides share one scale. */
  scale: number[];
}

export function geometry(): Geometry {
  const card = document.querySelector('section[aria-label="Dessin de la vue"]') as HTMLElement;
  const box = (e: Element) => e.getBoundingClientRect();
  const c = box(card);
  const up = (e: Element, test: (p: Element) => boolean): Element | null => {
    for (let p: Element | null = e; p !== null && p !== card; p = p.parentElement) if (test(p)) return p;
    return null;
  };
  const fixed = (e: Element) => up(e, (p) => getComputedStyle(p).position === "sticky") !== null;
  const scrolled = (e: Element, r: DOMRect) => {
    const list = up(e, (p) => getComputedStyle(p).overflowY === "auto");
    return list !== null && (r.bottom <= box(list).top + 1 || r.top >= box(list).bottom - 1);
  };
  const texts: { text: string; e: Element; r: DOMRect; fixed: boolean }[] = [];
  const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
    const e = n.parentElement as Element;
    if ((n.textContent ?? "").trim() === "") continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects())
      if (r.width > 0 && !scrolled(e, r))
        texts.push({ text: (n.textContent ?? "").slice(0, 60), e, r, fixed: fixed(e) });
  }
  const outside = texts
    .filter(({ e, r }) => {
      const b = e.closest("button");
      const within = b !== null && card.contains(b) ? box(b) : c;
      return (
        r.left < within.left - 1 || r.right > within.right + 1 || r.top < within.top - 2 || r.bottom > within.bottom + 2
      );
    })
    .map((t) => t.text);
  const over: string[] = [];
  texts.forEach((a, i) => {
    for (const b of texts.slice(i + 1)) {
      // rows slide under the headings
      if (a.fixed !== b.fixed) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 2 && h > 4) over.push(`${a.text} | ${b.text}`);
    }
  });
  const bars = [...card.querySelectorAll("[data-bar]")];
  const drawn = [...bars.map(box), ...texts.map((t) => t.r)];
  const row = card.querySelector("button[aria-expanded]");
  return {
    outside,
    over,
    used: (Math.max(...drawn.map((r) => r.right)) - Math.min(...drawn.map((r) => r.left))) / c.width,
    columns: row === null ? [] : getComputedStyle(row).gridTemplateColumns.split(" ").map(Number.parseFloat),
    scale: bars
      .map((b) => ({ w: box(b).width, n: Number.parseInt(b.nextElementSibling?.textContent ?? "", 10) }))
      // a short bar has a minimum width
      .filter((b) => b.w > 12)
      .map((b) => b.w / b.n),
  };
}
