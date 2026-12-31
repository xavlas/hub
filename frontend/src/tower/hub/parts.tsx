// The two small pieces the blocks of Hub share: a line that opens (« + 4 graphes internes… ») and a copy button.
import { type ReactNode, useState } from "react";
import { GhostButton } from "../ui/controls.tsx";
import { BODY, INK, SECONDARY } from "../ui/text.tsx";

export function Fold({ label, note, children }: { label: string; note?: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{
          display: "flex",
          gap: 8,
          padding: "6px 10px",
          border: 0,
          background: "transparent",
          fontSize: 13,
          lineHeight: "18px",
          color: INK,
          textAlign: "left",
          cursor: "pointer",
        }}
      >
        <span aria-hidden="true" style={{ flex: "none", width: 10, color: SECONDARY }}>
          {open ? "−" : "+"}
        </span>
        <span>
          {label}
          {note !== undefined && <span style={{ color: BODY }}>{note}</span>}
        </span>
      </button>
      {open && <div style={{ padding: "4px 10px 8px 28px" }}>{children()}</div>}
    </div>
  );
}

/** Copies `text`; when the browser refuses, the text is shown to be selected. */
export function CopyButton({ text, label, done = "Copié" }: { text: string; label: string; done?: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
      <GhostButton small onClick={copy}>
        {copied === true ? done : label}
      </GhostButton>
      {copied === false && (
        <span role="alert" style={{ fontSize: 12, color: BODY }}>
          Le navigateur refuse la copie : sélectionnez le texte.
        </span>
      )}
    </div>
  );
}
