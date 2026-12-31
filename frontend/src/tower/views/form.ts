// Which finished form draws a stored view: its columns say it, never its name, so that a view an agent writes is drawn
// like the hub's own. A view whose rows have no form's columns keeps the plain result its presentation names.
import { isReach } from "./reach/reach.ts";
import type { Parameter } from "./views.ts";

/** What a screen or a job touches: the rows of reach/reach.ts, and the optional parameter that takes the choice. */
export interface Form {
  drawing: "reach";
  subject: string;
}

export function formOf(columns: readonly string[], parameters: readonly Parameter[]): Form | null {
  const subject = parameters.find((p) => p.optional && p.type === "string");
  return subject !== undefined && isReach(columns) ? { drawing: "reach", subject: subject.name } : null;
}
