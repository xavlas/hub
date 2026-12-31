// A code name that may wrap at the break points of breakable(), drawn with <wbr> rather than zero-width spaces so
// the text on screen stays the name itself: find in page, copy and paste and a search by text all see it whole.
import { Fragment } from "react";
import { breakable } from "../components.ts";

export function Breakable({ text }: { text: string }) {
  const parts = breakable(text).split("\u200b");
  return (
    <>
      {parts.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one fixed name, never reordered
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {p}
        </Fragment>
      ))}
    </>
  );
}
