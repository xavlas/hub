// The hooks the tower screens read and write with. A read is a Loaded<T>: the last data, the last error, whether a
// read is running, and reload; <Await> (ui/Await.tsx) draws its loading, empty and error states, the same on every
// screen. A write is an Action: run it, it is busy until it ends, its error stays until the next run.
import { useCallback, useEffect, useRef, useState } from "react";
import { KanopaiError } from "../../mcp/client.ts";
import { fetchCatalog, fetchKeys, fetchViews } from "./http.ts";
import {
  type ComponentsMap,
  declaredComponents,
  type PartsMap,
  partComponents,
  partsMap,
  readComponentsMap,
  runView,
  runWholeView,
  type ViewParameters,
  type ViewResult,
} from "./mcp.ts";
import type { Catalog, KeysList, ViewsList } from "./types.ts";

export interface Loaded<T> {
  data: T | undefined;
  error: KanopaiError | undefined;
  loading: boolean;
  reload: () => void;
}

export function asKanopaiError(e: unknown): KanopaiError {
  return e instanceof KanopaiError ? e : new KanopaiError("INTERNAL", e instanceof Error ? e.message : String(e), "");
}

/**
 * Runs `load` when `key` changes (null: not yet, a parameter is missing), aborts it when the key changes again or the
 * component goes. `load` is read at each run, so it may close over the values `key` is made of.
 */
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, key: string | null): Loaded<T> {
  const [state, setState] = useState<{ data?: T; error?: KanopaiError; loading: boolean }>({ loading: key !== null });
  const [round, setRound] = useState(0);
  const latest = useRef(load);
  latest.current = load;
  // biome-ignore lint/correctness/useExhaustiveDependencies: key names what is read; round forces a reload
  useEffect(() => {
    if (key === null) {
      setState({ loading: false });
      return;
    }
    const abort = new AbortController();
    setState((s) => ({ ...s, loading: true }));
    latest.current(abort.signal).then(
      (data) => {
        if (!abort.signal.aborted) setState({ data, loading: false });
      },
      (e: unknown) => {
        if (!abort.signal.aborted) setState({ error: asKanopaiError(e), loading: false });
      },
    );
    return () => abort.abort();
  }, [key, round]);
  const reload = useCallback(() => setRound((r) => r + 1), []);
  return { data: state.data, error: state.error, loading: state.loading, reload };
}

export interface Action<A extends unknown[], R> {
  /** Resolves with the result, or with undefined when it failed (the error is then in `error`). */
  run: (...args: A) => Promise<R | undefined>;
  busy: boolean;
  error: KanopaiError | undefined;
  reset: () => void;
}

export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>): Action<A, R> {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<KanopaiError | undefined>(undefined);
  const latest = useRef(fn);
  latest.current = fn;
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const run = useCallback(async (...args: A) => {
    setBusy(true);
    setError(undefined);
    try {
      return await latest.current(...args);
    } catch (e) {
      if (live.current) setError(asKanopaiError(e));
      return undefined;
    } finally {
      if (live.current) setBusy(false);
    }
  }, []);
  const reset = useCallback(() => setError(undefined), []);
  return { run, busy, error, reset };
}

export function useCatalog(): Loaded<Catalog> {
  return useLoad((signal) => fetchCatalog({ signal }), "catalog");
}

export function useViews(): Loaded<ViewsList> {
  return useLoad((signal) => fetchViews({ signal }), "views");
}

export function useKeys(): Loaded<KeysList> {
  return useLoad((signal) => fetchKeys({ signal }), "keys");
}

/** One stored view run with its parameters; `view` null waits. */
export function useRunView(view: string | null, parameters: ViewParameters = {}, limit?: number): Loaded<ViewResult> {
  const key = view === null ? null : JSON.stringify([view, parameters, limit ?? null]);
  return useLoad(
    (signal) => runView(view as string, parameters, { ...(limit === undefined ? {} : { limit }), signal }),
    key,
  );
}

/** Every row of a stored view, read page after page; `view` null waits. */
export function useWholeView(view: string | null, parameters: ViewParameters = {}): Loaded<ViewResult> {
  return useLoad(
    (signal) => runWholeView(view as string, parameters, signal),
    view === null ? null : JSON.stringify([view, parameters, "whole"]),
  );
}

/** The map of a platform ("application:<slug>" or its slug); null waits. */
export function usePartsMap(platform: string | null): Loaded<PartsMap> {
  return useLoad((signal) => partsMap(platform as string, signal), platform === null ? null : `parts_map:${platform}`);
}

/** The components of one application of a platform; null waits. */
export function usePartComponents(platform: string | null, part: string | null): Loaded<ComponentsMap> {
  const ready = platform !== null && part !== null;
  return useLoad(
    (signal) =>
      partComponents(platform as string, part as string, signal).catch((e: unknown) => {
        // a hub without the view declares no component; any other refusal (a timeout) is an error the screens show
        if (e instanceof KanopaiError && e.code === "NOT_FOUND") return readComponentsMap({ columns: [], rows: [] });
        throw e;
      }),
    ready ? JSON.stringify(["part_components", platform, part]) : null,
  );
}

/** What one application declares as its components, without the links between them; null waits. */
export function useDeclaredComponents(
  platform: string | null,
  part: string | null,
): Loaded<{ name: string; paths: string[] }[]> {
  const ready = platform !== null && part !== null;
  return useLoad(
    (signal) =>
      declaredComponents(platform as string, part as string, signal).catch((e: unknown) => {
        if (e instanceof KanopaiError && e.code === "NOT_FOUND") return [];
        throw e;
      }),
    ready ? JSON.stringify(["declared_components", platform, part]) : null,
  );
}
