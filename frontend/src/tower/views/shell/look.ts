// The colours every showcase drawing shares (W/SPEC.md, "Calm at rest"): hairlines and slate at rest; once something
// is chosen, the chosen thing in red, what it calls in teal, what calls it in blue, the rest dimmed.
export const CHOSEN = "#e9041e";
export const CALLS = "#0f8a8a";
export const CALLED_BY = "#0058ab";
export const HAIRLINE = "#d5dcea";
export const DIMMED = 0.25;

/** A hypothesis is dashed in this orange, on every drawing. */
export const HYPOTHESIS_STROKE = "#be4d00";
export const HYPOTHESIS_DASH = "4 3";

export type Role = "rest" | "chosen" | "calls" | "calledBy" | "dimmed";

export function roleStroke(role: Role): string {
  switch (role) {
    case "chosen":
      return CHOSEN;
    case "calls":
      return CALLS;
    case "calledBy":
      return CALLED_BY;
    default:
      return HAIRLINE;
  }
}

export function roleOpacity(role: Role): number {
  return role === "dimmed" ? DIMMED : 1;
}
