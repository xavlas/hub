// A tab left open across an update of the hub keeps running the interface it loaded: when it comes back to the front,
// it compares its own script with the one the hub now serves (/app/index.html is never cached, the script's name
// changes with its content) and offers to reload. It never reloads on its own: a choice on screen would be lost.
import { useEffect, useState } from "react";
import { GhostButton } from "../tower/ui/controls.tsx";
import { BORDER, INK } from "../tower/ui/text.tsx";

/** The script that starts the interface, as the page names it; null when it names none. */
export function entryScript(doc: Document): string | null {
  return doc.querySelector('script[type="module"][src]')?.getAttribute("src") ?? null;
}

async function servedScript(signal: AbortSignal): Promise<string | null> {
  const res = await fetch(import.meta.env.BASE_URL, { cache: "no-store", signal });
  if (!res.ok) return null;
  return entryScript(new DOMParser().parseFromString(await res.text(), "text/html"));
}

export function NewVersion() {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const running = entryScript(document);
    if (running === null || stale) return;
    const abort = new AbortController();
    let asking = false;
    const check = () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      // a hub that does not answer says nothing about versions: ask again next time
      servedScript(abort.signal)
        .then((served) => {
          if (!abort.signal.aborted && served !== null && served !== running) setStale(true);
        })
        .catch(() => {})
        .finally(() => {
          asking = false;
        });
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      abort.abort();
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [stale]);
  if (!stale) return null;
  return (
    <div
      role="status"
      style={{
        position: "fixed",
        left: "50%",
        bottom: 24,
        transform: "translateX(-50%)",
        zIndex: 100,
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "10px 12px 10px 18px",
        background: "#ffffff",
        border: `1px solid ${BORDER}`,
        borderRadius: 999,
        boxShadow: "0 6px 24px rgba(18, 26, 56, 0.18)",
        fontSize: 13,
        color: INK,
        whiteSpace: "nowrap",
      }}
    >
      Nouvelle version de l'interface
      <GhostButton small onClick={() => window.location.reload()}>
        Recharger
      </GhostButton>
    </div>
  );
}
