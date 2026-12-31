import type { Confidence, ElementView, Status } from "@kanopai/server/contract";
import { statusLabel } from "../labels.ts";

/** A kernel status, or `confirmed` (an asserted element whose level is confirmed), or `neutral` for anything else. */
export type DisplayStatus = Status | "confirmed" | "neutral";

/** What the chip shows for an element: confirmed when asserted at level confirmed, else its status. */
export function displayStatus(element: { status: Status | null; confidence?: Confidence }): DisplayStatus {
  if (element.status === null) return "neutral";
  if (element.status === "asserted" && element.confidence === "confirmed") return "confirmed";
  return element.status;
}

/** The status in French (affirmé, hypothèse, trou...), the hub's term in the tooltip; `label` replaces the text. */
export function StatusChip({ status, label }: { status: DisplayStatus; label?: string }) {
  return (
    <span className={`chip st-${status}`} title={status === "neutral" ? undefined : status}>
      {label ?? statusLabel(status)}
    </span>
  );
}

/** What lifts an asserted element: the code through an implements link, which is verified or still a guess. */
export type Realisation = "verified" | "unverified";

export const REALISATION_LABELS: Record<Realisation, string> = {
  verified: `${statusLabel("asserted")} · réalisé par le code`,
  unverified: `${statusLabel("asserted")} · non vérifié`,
};

/**
 * The realisation behind an asserted level, from the explanation's level basis (docs/DECISIONS.md 25.1): a task the
 * code realises through a link an agent only guessed does not wear the chip of a node the code reads. Null for
 * anything else, a confirmed element included (a person confirmed it, whatever raised it before).
 */
export function realisationOf(
  e: Pick<ElementView, "status" | "confidence"> & { explanation?: Pick<ElementView["explanation"], "level_basis"> },
): Realisation | null {
  if (e.status !== "asserted" || e.confidence === "confirmed") return null;
  const basis = e.explanation?.level_basis;
  if (basis === "realized_unverified") return "unverified";
  return basis === "realized" ? "verified" : null;
}

/**
 * The status chip of an element, the realisation told apart: « affirmé · non vérifié » is not read as « the
 * code shows it ». The kernel's own explanation (status rule, next step) is folded under « Pourquoi ce statut ? » by the
 * screens that show it (StatusWhy), never printed beside the chip.
 */
export function ElementStatus({ element }: { element: ElementView }) {
  const realisation = realisationOf(element);
  if (realisation === null) return <StatusChip status={displayStatus(element)} />;
  return (
    <span className={`element-status element-status-${realisation}`}>
      <span className={`chip st-asserted realisation-${realisation}`} title="asserted">
        {REALISATION_LABELS[realisation]}
      </span>
    </span>
  );
}
