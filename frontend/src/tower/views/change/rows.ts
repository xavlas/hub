// The rows of the four columns of « Ce qu'un changement touche »: how high each is for the name it holds, and how many
// fit in the card. Pure, so that the tests can check that no row runs into the next.
import { codeName, wrappedLines } from "../components.ts";
import type { Entry } from "./layers.ts";

/** Room kept under a list for its « + n autres » button. */
export const MORE_H = 30;
export const CLASS_PITCH = 18;
export const MONO_LINE = 15;

// A code name is never shortened: it wraps, and its row grows. The characters a line holds are counted at 7 px each
// (mono 11.5 px, rounded up), so a row is at least as high as what the browser draws in it.
export const screenH = (s: { label: string }): number => 7 + wrappedLines(s.label, 34) * MONO_LINE;
export const requestH = (label: string): number => 4 + wrappedLines(label, 36) * MONO_LINE;
export const classH = (name: string): number => CLASS_PITCH + (wrappedLines(name, 24) - 1) * MONO_LINE;
export const jobH = (j: Entry): number => 27 + wrappedLines(jobName(j), 27) * MONO_LINE;

export interface Placed<T> {
  item: T;
  y: number;
  h: number;
}

/** The rows of a list from `top` down to `limit`; when they do not all fit, those that leave room for « + n autres ». */
export function stack<T>(items: readonly T[], top: number, gap: number, limit: number, heightOf: (t: T) => number) {
  let y = top;
  const all: Placed<T>[] = items.map((item) => {
    const h = heightOf(item);
    const p = { item, y, h };
    y += h + gap;
    return p;
  });
  const fits = (max: number) => all.filter((p) => p.y + p.h <= max);
  const shown = fits(limit).length === all.length ? all : fits(limit - MORE_H);
  const kept = shown.length > 0 ? shown : all.slice(0, 1);
  const last = kept[kept.length - 1];
  return { shown: kept, end: last === undefined ? top : last.y + last.h + gap };
}

/**
 * A batch job is named by the service it runs when the hub knows it (an OFBiz job's own name is its number); a key
 * that carries a file is the code it starts, the main of a program, and says less than the job's own name.
 */
export const jobName = (j: Entry): string =>
  j.method !== null && !j.method.includes("#") ? codeName(j.method) : j.label;
