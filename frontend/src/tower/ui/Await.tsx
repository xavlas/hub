// The three states every read of the tower can be in besides its data, drawn once for all screens: being read (a
// quiet eyebrow line), refused or unreachable (what happened in French, the hub's own message folded, « Réessayer »),
// and empty (the screen's own sentence). Data already read stays shown while it is read again.
import type { ReactNode } from "react";
import type { KanopaiError } from "../../mcp/client.ts";
import type { Loaded } from "../api/hooks.ts";
import { GhostButton } from "./controls.tsx";
import { ALERT, BODY, Eyebrow, MONO, ON_NAVY, SECONDARY } from "./text.tsx";

/** What happened, in the screen's words; the hub's own message stays in English, folded under « Détail technique ». */
export function errorTitle(error: KanopaiError): string {
  if ((error.details as { refusal?: unknown } | undefined)?.refusal === "timeout")
    return "Le hub a dépassé le temps accordé à cette lecture.";
  switch (error.code) {
    case "NETWORK":
      return "Le hub ne répond pas.";
    case "UNAUTHENTICATED":
      return "Le hub ne reconnaît pas cette clé.";
    case "FORBIDDEN":
      return "Cette clé n'y a pas droit.";
    case "NOT_FOUND":
      return "Le hub ne le trouve pas.";
    case "CONFLICT":
      return "Ce nom est déjà pris.";
    case "INVALID_STATE":
      return "Ce n'est pas possible dans son état actuel.";
    case "INVALID_ARGUMENT":
      return "Le hub refuse cette demande.";
    case "PROTOCOL":
      return "Le hub a répondu dans un format inattendu.";
    default:
      return error.status !== null && error.status >= 500 ? "Le hub est en erreur." : "Le hub a refusé.";
  }
}

export function Loading({ children = "Lecture du hub…", navy = false }: { children?: ReactNode; navy?: boolean }) {
  return (
    <div role="status" aria-live="polite">
      <Eyebrow navy={navy}>{children}</Eyebrow>
    </div>
  );
}

export function ErrorNote({
  error,
  onRetry,
  navy = false,
}: {
  error: KanopaiError;
  onRetry?: () => void;
  navy?: boolean;
}) {
  return (
    <div role="alert" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
      <div style={{ fontSize: 13, color: navy ? ON_NAVY.gap : ALERT }}>{errorTitle(error)}</div>
      <details style={{ fontSize: 11, color: navy ? ON_NAVY.mono : SECONDARY }}>
        <summary style={{ cursor: "pointer" }}>Détail technique</summary>
        <div style={{ marginTop: 4, fontFamily: MONO, wordBreak: "break-word" }}>
          {error.code} · {error.message}
        </div>
      </details>
      {onRetry !== undefined && (
        <GhostButton small onClick={onRetry}>
          Réessayer
        </GhostButton>
      )}
    </div>
  );
}

export function Empty({ children, navy = false }: { children: ReactNode; navy?: boolean }) {
  return <div style={{ fontSize: 13, lineHeight: 1.5, color: navy ? ON_NAVY.eyebrow : BODY }}>{children}</div>;
}

/**
 * Draws `children(data)` once read; until then the loading line, or the error with a retry. `isEmpty` and `empty`
 * draw the screen's sentence for a read that found nothing.
 */
export function Await<T>({
  state,
  children,
  isEmpty,
  empty,
  loading,
  navy = false,
}: {
  state: Loaded<T>;
  children: (data: T) => ReactNode;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  loading?: ReactNode;
  navy?: boolean;
}) {
  if (state.data !== undefined) {
    if (isEmpty?.(state.data) && empty !== undefined) return <Empty navy={navy}>{empty}</Empty>;
    return <>{children(state.data)}</>;
  }
  if (state.error !== undefined) return <ErrorNote error={state.error} onRetry={state.reload} navy={navy} />;
  if (state.loading) return <Loading navy={navy}>{loading}</Loading>;
  return null;
}
