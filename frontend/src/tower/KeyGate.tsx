// The key gate: asks the person key once, checks it with whoami (the cheapest read), keeps it in sessionStorage. A key
// the hub refuses later brings the gate back. Drawn on the white board of the tower, with its ghost button.
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { call, KanopaiError } from "../mcp/client.ts";
import { clearKey, onKeyRejected, readKey, storeKey } from "../mcp/key.ts";
import { errorTitle } from "./ui/Await.tsx";
import { GhostButton } from "./ui/controls.tsx";
import { ALERT, BODY, BORDER, Eyebrow, INK, MONO, PageTitle, SECONDARY } from "./ui/text.tsx";
import "./tower.css";

type GateState = { phase: "checking" } | { phase: "asking"; error: KanopaiError | null } | { phase: "open" };

export function KeyGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>(() =>
    readKey() === null ? { phase: "asking", error: null } : { phase: "checking" },
  );
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => onKeyRejected(() => setState({ phase: "asking", error: null })), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: checks the stored key once, at opening
  useEffect(() => {
    if (state.phase !== "checking") return;
    call("whoami", {}).then(
      () => setState({ phase: "open" }),
      (e: unknown) => setState({ phase: "asking", error: e instanceof KanopaiError ? e : null }),
    );
  }, []);

  const submit = async (ev?: FormEvent) => {
    ev?.preventDefault();
    const key = draft.trim();
    if (key === "" || busy) return;
    setBusy(true);
    try {
      await call("whoami", {}, { key });
      storeKey(key);
      setDraft("");
      setState({ phase: "open" });
    } catch (e) {
      clearKey();
      setState({ phase: "asking", error: e instanceof KanopaiError ? e : new KanopaiError("INTERNAL", String(e), "") });
    } finally {
      setBusy(false);
    }
  };

  if (state.phase === "open") return <>{children}</>;
  const error = state.phase === "asking" ? state.error : null;
  return (
    <div className="kt-board" style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div aria-hidden="true" className="kt-bar" />
      {state.phase === "checking" ? (
        <div role="status">
          <Eyebrow>Connexion au hub…</Eyebrow>
        </div>
      ) : (
        <form
          onSubmit={(e) => void submit(e)}
          style={{ width: 380, display: "flex", flexDirection: "column", gap: 16 }}
        >
          <Eyebrow>KanopAI · Tour de contrôle</Eyebrow>
          <PageTitle size={30}>Ouvrir le hub</PageTitle>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: BODY }}>
            <span>Clé personnelle</span>
            <input
              type="password"
              autoComplete="off"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={busy}
              // biome-ignore lint/a11y/noAutofocus: the only field of the page
              autoFocus
              style={{
                padding: "8px 12px",
                border: `1px solid ${BORDER}`,
                borderRadius: 8,
                fontFamily: MONO,
                fontSize: 13,
                color: INK,
              }}
            />
          </label>
          <div style={{ fontSize: 12, lineHeight: 1.5, color: SECONDARY }}>
            Elle reste dans cet onglet et part avec lui.
          </div>
          {error !== null && (
            <div role="alert" style={{ fontSize: 13, color: ALERT }}>
              {/* the hub's message and hint are in English and speak to an agent: not shown to a person */}
              {error.code === "UNAUTHENTICATED" ? "Clé inconnue du hub." : errorTitle(error)}
            </div>
          )}
          <div>
            <GhostButton onClick={() => void submit()} disabled={busy || draft.trim() === ""}>
              Ouvrir
            </GhostButton>
          </div>
        </form>
      )}
    </div>
  );
}
