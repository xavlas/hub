// What every tower screen shares: the platform shown in the header (an application anchor that contains the parts,
// or a stand-alone application) and the hub status the status line and Hub read (GET /app/api/hub, read again every
// minute and after a write that changes it).
import { type ElementView, LIMITS, type ToolOutputs } from "@kanopai/server/contract";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { call } from "../mcp/client.ts";
import { type Loaded, useLoad } from "./api/hooks.ts";
import { fetchHubStatus } from "./api/http.ts";
import type { HubStatus, PartReadInPart } from "./api/types.ts";

const PLATFORM_KEY = "kanopai.platform";
const STATUS_EVERY_MS = 60_000;

export interface Platform {
  /** "application:<slug>", what view:parts_map takes. */
  key: string;
  slug: string;
  name: string;
  /** Its slug and those of every application it contains, at any depth. */
  applications: string[];
}

export type Me = ToolOutputs["whoami"]["principal"];

export interface Tower {
  /** Top-level applications: those no other application contains. */
  platforms: Platform[];
  /** null while the applications are read, or when the hub holds none. */
  platform: Platform | null;
  platformsLoading: boolean;
  setPlatform: (key: string) => void;
  status: Loaded<HubStatus>;
  /** Whose key it is. The hub refuses by itself: this only spares a button that would lead to its refusal. */
  me: Loaded<Me>;
  /** The hub or its database does not answer: the status line says « hub injoignable ». */
  unreachable: boolean;
}

const TowerContext = createContext<Tower | null>(null);

export function useTower(): Tower {
  const t = useContext(TowerContext);
  if (t === null) throw new Error("useTower needs a TowerProvider");
  return t;
}

/** The hub status, shared with the status line. */
export function useHubStatus(): Loaded<HubStatus> {
  return useTower().status;
}

/** A tool never grants nor refuses (canReview in the server); a person may, and the hub says when it is not theirs. */
export const canDecide = (me: Me): boolean => me.kind !== "tool";
/** A key created here with « lit les graphes » writes no graph. */
export const canWrite = (me: Me): boolean => me.write.graphs.length > 0;

/**
 * When the code itself was read. A hub from before the rule gives the latest write of any graph read from the code
 * (data accesses, screens): the code's own graph bounds it.
 */
export function codeReadAt(status: HubStatus): string | null {
  const code = status.graphs.filter((g) => g.ontology === "technical").map((g) => g.last_write_at);
  if (status.code_read_at === null || code.length === 0) return status.code_read_at;
  const last = code.reduce((a, b) => (a > b ? a : b));
  return last < status.code_read_at ? last : status.code_read_at;
}

/** The applications of the current platform the web reader reads in part; null when unknown. */
export function partsReadInPart(status: HubStatus | undefined, platform: Platform | null): PartReadInPart[] | null {
  if (status === undefined || status.parts_read_in_part === null) return null;
  if (platform === null) return status.parts_read_in_part;
  return status.parts_read_in_part.filter((p) => p.platform === platform.key);
}

export function platformsOf(anchors: ElementView[], containment: ElementView[]): Platform[] {
  const keys = new Set(anchors.map((a) => a.natural_key));
  const contained = new Set<string>();
  const contents = new Map<string, string[]>();
  for (const l of containment) {
    const s = l.source?.natural_key;
    const t = l.target?.natural_key;
    if (s === undefined || t === undefined || s === t || !keys.has(s) || !keys.has(t)) continue;
    contained.add(t);
    contents.set(s, [...(contents.get(s) ?? []), t]);
  }
  const within = (key: string): string[] => {
    const seen = new Set([key]);
    for (const k of seen) for (const c of contents.get(k) ?? []) seen.add(c);
    return [...seen].map((k) => k.replace(/^application:/, ""));
  };
  // a platform that contains applications first: it is the one the tower opens on
  const top = anchors.filter((a) => !contained.has(a.natural_key));
  return [...top.filter((a) => contents.has(a.natural_key)), ...top.filter((a) => !contents.has(a.natural_key))].map(
    (a) => {
      const slug = a.natural_key.replace(/^application:/, "");
      return { key: a.natural_key, slug, name: a.label || slug, applications: within(a.natural_key) };
    },
  );
}

function remembered(): string | null {
  try {
    return localStorage.getItem(PLATFORM_KEY);
  } catch {
    return null;
  }
}

export function TowerProvider({ children }: { children: ReactNode }) {
  const status = useLoad((signal) => fetchHubStatus({ signal }), "hub");
  const { reload } = status;
  useEffect(() => {
    const t = setInterval(reload, STATUS_EVERY_MS);
    return () => clearInterval(t);
  }, [reload]);

  const anchors = useLoad(async (signal) => {
    const [a, l] = await Promise.all([
      call("find_anchors", { anchor_type: "application", limit: LIMITS.graphsPageMax }, { signal }),
      call(
        "find_elements",
        { graph_id: "anchors", kind: "link", type: "application_contains", limit: LIMITS.pageMax },
        { signal },
      ),
    ]);
    return platformsOf(a.items, l.items);
  }, "platforms");

  const me = useLoad(async (signal) => (await call("whoami", {}, { signal })).principal, "whoami");

  const [chosen, setChosen] = useState<string | null>(remembered);
  const setPlatform = useCallback((key: string) => {
    setChosen(key);
    try {
      localStorage.setItem(PLATFORM_KEY, key);
    } catch {
      // a convenience only
    }
  }, []);

  const tower = useMemo<Tower>(() => {
    const platforms = anchors.data ?? [];
    const platform = platforms.find((p) => p.key === chosen) ?? platforms[0] ?? null;
    const code = status.error?.code;
    const httpStatus = status.error?.status ?? null;
    const unreachable =
      code === "NETWORK" || (httpStatus !== null && httpStatus >= 500) || status.data?.neo4j === false;
    return { platforms, platform, platformsLoading: anchors.loading, setPlatform, status, me, unreachable };
  }, [anchors.data, anchors.loading, chosen, setPlatform, status, me]);

  return <TowerContext.Provider value={tower}>{children}</TowerContext.Provider>;
}
