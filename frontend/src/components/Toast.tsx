// The toast of a failed call: the hub's code, message and hint, so the consultant knows what to do next.
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";
import { KanopaiError } from "../mcp/client.ts";

interface ToastItem {
  id: number;
  code: string;
  message: string;
  hint: string;
}

interface ToastApi {
  /** Shows an error; anything that is not a KanopaiError shows as INTERNAL. */
  error: (e: unknown) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const DISMISS_MS = 10_000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), []);
  const error = useCallback(
    (e: unknown) => {
      const id = next.current++;
      const item =
        e instanceof KanopaiError
          ? { id, code: e.code, message: e.message, hint: e.hint }
          : { id, code: "INTERNAL", message: e instanceof Error ? e.message : String(e), hint: "" };
      setItems((all) => [...all.slice(-3), item]);
      setTimeout(() => dismiss(id), DISMISS_MS);
    },
    [dismiss],
  );
  const api = useMemo(() => ({ error, dismiss }), [error, dismiss]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts">
        {items.map((t) => (
          <div key={t.id} className="toast" role="alert">
            <div className="toast-head">
              <span className="mono">{t.code}</span>
              <button type="button" className="toast-close" aria-label="Fermer" onClick={() => dismiss(t.id)}>
                ×
              </button>
            </div>
            <div className="toast-message">{t.message}</div>
            {t.hint !== "" && <div className="toast-hint muted">{t.hint}</div>}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (api === null) throw new Error("useToast needs a ToastProvider");
  return api;
}
