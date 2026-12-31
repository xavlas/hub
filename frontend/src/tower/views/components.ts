// What every showcase view needs to know about the platform's shape: a platform of several applications, or one
// application (a monolith) whose survey declared components. The rule is the Explorer's: one own part (not an external
// system) whose view:part_components gives components is a monolith; anything else is a platform of applications.
import { useMemo } from "react";
import { type Loaded, useDeclaredComponents, usePartComponents, usePartsMap } from "../api/hooks.ts";
import type { ComponentsMap, PartsMap } from "../api/mcp.ts";
import { useTower } from "../context.tsx";

export interface DeclaredComponent {
  name: string;
  paths: string[];
}

/** The component whose path is the longest prefix of the file (the rule of view:part_components); null outside all. */
export function componentOf(file: string | null, components: readonly DeclaredComponent[]): string | null {
  if (file === null || file === "") return null;
  let best: string | null = null;
  let length = -1;
  for (const c of components) {
    for (const p of c.paths) {
      if (p !== "" && file.startsWith(p) && p.length > length) {
        best = c.name;
        length = p.length;
      }
    }
  }
  return best;
}

const CODE_KEY =
  /^(?:method|function|class|struct|interface|trait|protocol|enum|enum_member|union|type_alias|module|component|constant|variable|field|property):([^#]+)#/;

/** method:<file>#…, class:<file>#… or file:<file> → <file>; null for a key that carries no file. */
export function fileOfKey(naturalKey: string): string | null {
  if (naturalKey.startsWith("file:")) return naturalKey.slice(5) || null;
  return CODE_KEY.exec(naturalKey)?.[1] ?? null;
}

/** « pkg::Class::method » or a method key → « Class.method ». */
export function methodName(keyOrLabel: string): string {
  const tail = keyOrLabel.includes("#") ? keyOrLabel.slice(keyOrLabel.indexOf("#") + 1) : keyOrLabel;
  const parts = tail.split("::");
  return parts.length >= 2 ? `${parts[parts.length - 2]}.${parts[parts.length - 1]}` : tail;
}

/** A code element's name for the screen: « Class.method » for a method, the name without its type otherwise. */
export function codeName(key: string): string {
  return key.startsWith("method:") ? methodName(key) : key.replace(/^[a-z_]+:/, "");
}

/**
 * Break points after « / », « . », « - », « _ », « # », « : » and before the capital of a camel-case name, so that a
 * long code name wraps there and is never cut in the middle of a word.
 */
export function breakable(name: string): string {
  return name.replace(/([./#:_-])(?=.)/g, "$1\u200b").replace(/([a-z0-9])(?=[A-Z])/g, "$1\u200b");
}

/** How many lines a name takes in a column of `columns` characters, wrapped at the break points of breakable() and at spaces. */
export function wrappedLines(name: string, columns: number): number {
  let lines = 1;
  let used = 0;
  for (const piece of breakable(name).split(/\u200b|(?<= )/)) {
    const width = piece.trimEnd().length;
    if (used > 0 && used + width > columns) {
      lines += 1;
      used = 0;
    }
    if (width > columns) lines += Math.ceil(width / columns) - 1;
    used = width > columns ? width % columns || columns : used + piece.length;
  }
  return lines;
}

/** The style that goes with breakable(): wrap only at its break points, unless a single piece cannot fit at all. */
export const WRAP_AT_BREAKS = { overflowWrap: "break-word", wordBreak: "normal" } as const;

export type PlatformShape = { kind: "parts" } | { kind: "monolith"; part: string; components: ComponentsMap };

/** The one application of a platform that has a single one; null otherwise, or while the map is read. */
function onlyPart(map: PartsMap | undefined): string | null {
  const own = map?.parts.filter((p) => p.kind !== "external_system" && p.kind !== "library") ?? [];
  return own.length === 1 ? (own[0]?.slug ?? null) : null;
}

/** The declared components of a monolith, null on a platform of applications: for a screen that draws no link. */
export function usePlatformComponents(): Loaded<DeclaredComponent[] | null> {
  const { platform } = useTower();
  const map = usePartsMap(platform?.key ?? null);
  const only = onlyPart(map.data);
  const own = useDeclaredComponents(platform?.key ?? null, only);
  return useMemo<Loaded<DeclaredComponent[] | null>>(() => {
    const reload = () => {
      map.reload();
      own.reload();
    };
    if (map.data === undefined) return { data: undefined, error: map.error, loading: map.loading, reload };
    if (only === null) return { data: null, error: undefined, loading: false, reload };
    if (own.data === undefined) return { data: undefined, error: own.error, loading: own.error === undefined, reload };
    return { data: own.data.length > 0 ? own.data : null, error: undefined, loading: false, reload };
  }, [map.data, map.error, map.loading, map.reload, only, own.data, own.error, own.reload]);
}

export function usePlatformShape(): Loaded<PlatformShape> {
  const { platform } = useTower();
  const map = usePartsMap(platform?.key ?? null);
  const only = onlyPart(map.data);
  const comps = usePartComponents(platform?.key ?? null, only);
  return useMemo<Loaded<PlatformShape>>(() => {
    const reload = () => {
      map.reload();
      comps.reload();
    };
    if (map.data === undefined) return { data: undefined, error: map.error, loading: map.loading, reload };
    if (only === null) return { data: { kind: "parts" }, error: undefined, loading: false, reload };
    // a refusal is not « no component »: drawn as one application, the platform would look read when it is not
    if (comps.data === undefined)
      return { data: undefined, error: comps.error, loading: comps.error === undefined, reload };
    const data: PlatformShape =
      comps.data.components.length > 0 ? { kind: "monolith", part: only, components: comps.data } : { kind: "parts" };
    return { data, error: undefined, loading: false, reload };
  }, [map.data, map.error, map.loading, map.reload, only, comps.data, comps.error, comps.reload]);
}
