// The page every showcase view shares (VIEWS-BRIEF 8.4, "Common page of a view"): a 248 px left column (eyebrow, the
// view's name, its subject in italic blue, one sentence, the choices, the legend), the drawing on a white card with a
// « plein écran » button, one honest line under the drawing, and the provenance. A chosen element's sheet takes the
// place of the left column (under the choice between two drawings, which stays), so that it never hides what must stay lit at the drawing's right edge; in full screen the
// left column goes and an open sheet sits at the drawing's left edge, the drawing shifted to its right.
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { TowerPage } from "../../Frame.tsx";
import { TOWER_PATHS } from "../../paths.ts";
import { IconButton, RecentreIcon } from "../../ui/controls.tsx";
import { BODY, BORDER, Eyebrow, INK, LINK_BLUE, SECONDARY } from "../../ui/text.tsx";
import { Breakable } from "./Breakable.tsx";

export interface DrawingBox {
  width: number;
  height: number;
  full: boolean;
}

export const LEFT_WIDTH = 248;
export const SHEET_WIDTH = 300;
const GAP = 24;
const PAD = 20;

function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
    </svg>
  );
}

function Sheet({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <aside
      aria-label="Fiche de l'élément choisi"
      className="kt-scroll"
      style={{
        position: "relative",
        height: "100%",
        boxSizing: "border-box",
        padding: "18px 18px 18px 18px",
        display: "flex",
        flexDirection: "column",
        gap: 16,
        background: "#ffffff",
        border: `1px solid ${BORDER}`,
        borderRadius: 12,
        overflowY: "auto",
      }}
    >
      <IconButton label="Fermer la fiche" onClick={onClose} style={{ position: "absolute", top: 14, right: 14 }}>
        <CloseIcon />
      </IconButton>
      {children}
    </aside>
  );
}

/** The subject in italic blue: large when it is a short name, smaller as it grows, never cut. */
function subjectSize(subject: ReactNode): number {
  if (typeof subject !== "string") return 30;
  return subject.length <= 14 ? 38 : subject.length <= 26 ? 30 : 22;
}

/** Measures the element the drawing is drawn in: its size is what the drawing lays itself out for. */
function useBox(): [RefObject<HTMLDivElement | null>, { width: number; height: number }] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      setSize((s) =>
        Math.round(r.width) === s.width && Math.round(r.height) === s.height
          ? s
          : { width: Math.round(r.width), height: Math.round(r.height) },
      );
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, size];
}

export function ViewShell({
  title,
  subject,
  top,
  sentence,
  choices,
  legend,
  sheet,
  onCloseSheet,
  provenance,
  footer,
  children,
}: {
  title: string;
  subject: ReactNode;
  /** A choice between two drawings of the same subject, above the title. */
  top?: ReactNode;
  sentence: ReactNode;
  choices?: ReactNode;
  legend?: ReactNode;
  sheet: ReactNode | null;
  onCloseSheet: () => void;
  provenance: string;
  footer?: ReactNode;
  children: (box: DrawingBox) => ReactNode;
}) {
  const [full, setFull] = useState(false);
  const [ref, size] = useBox();
  const open = sheet !== null;

  // Escape closes the sheet first, then leaves full screen.
  const latest = useRef({ open, full, onCloseSheet });
  latest.current = { open, full, onCloseSheet };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (latest.current.open) latest.current.onCloseSheet();
      else if (latest.current.full) setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const sheetInCard = full && open;
  return (
    <TowerPage crumbs={[{ label: "Vues", to: TOWER_PATHS.views }, { label: title }]} provenance={provenance}>
      <div style={{ display: "flex", height: "100%", minHeight: 0 }}>
        {!full && (
          <div
            style={{
              flex: "none",
              width: LEFT_WIDTH,
              height: "100%",
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            {top !== undefined && (
              <div style={{ flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
                <Eyebrow>Tour de contrôle · Vues</Eyebrow>
                <div>{top}</div>
              </div>
            )}
            {open ? (
              <div style={{ flex: 1, minHeight: 0 }}>
                <Sheet onClose={onCloseSheet}>{sheet}</Sheet>
              </div>
            ) : (
              <div
                className="kt-scroll"
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: 20,
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {top === undefined && <Eyebrow>Tour de contrôle · Vues</Eyebrow>}
                  <h1
                    style={{
                      margin: 0,
                      fontSize: title.length > 18 ? 28 : 38,
                      fontWeight: 300,
                      letterSpacing: "-0.02em",
                      lineHeight: 1.12,
                      color: INK,
                    }}
                  >
                    {title}
                    <br />
                    <em
                      style={{
                        display: "block",
                        marginTop: 4,
                        fontSize: subjectSize(subject),
                        fontWeight: 300,
                        color: LINK_BLUE,
                        overflowWrap: "break-word",
                      }}
                    >
                      {typeof subject === "string" ? <Breakable text={subject} /> : subject}
                    </em>
                  </h1>
                </div>
                <div style={{ fontSize: 14, lineHeight: 1.5, color: BODY }}>{sentence}</div>
                {choices !== undefined && (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
                    {choices}
                  </div>
                )}
                {legend !== undefined && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <Eyebrow>Légende</Eyebrow>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12.5, color: BODY }}>
                      {legend}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        <section
          aria-label="Dessin de la vue"
          style={{
            position: "relative",
            flex: 1,
            minWidth: 0,
            marginLeft: full ? 0 : GAP,
            height: "100%",
            boxSizing: "border-box",
            background: "#ffffff",
            border: `1px solid ${BORDER}`,
            borderRadius: 12,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex" }}>
            {sheetInCard && (
              <div style={{ flex: "none", width: SHEET_WIDTH, padding: 12, boxSizing: "border-box", height: "100%" }}>
                <Sheet onClose={onCloseSheet}>{sheet}</Sheet>
              </div>
            )}
            <div
              ref={ref}
              className="kt-scroll"
              style={{ position: "relative", flex: 1, minWidth: 0, margin: PAD, overflow: "auto" }}
            >
              {/* a test document measures nothing: the drawing then lays itself out for the mockups' card */}
              {children({ width: size.width || 1030, height: size.height || 680, full })}
            </div>
          </div>
          {footer !== undefined && (
            <div style={{ flex: "none", padding: `0 ${PAD}px 14px`, fontSize: 12, lineHeight: 1.5, color: SECONDARY }}>
              {footer}
            </div>
          )}
          <IconButton
            label={full ? "Quitter le plein écran" : "Plein écran"}
            onClick={() => setFull((f) => !f)}
            style={{ position: "absolute", top: 12, right: 12, zIndex: 2 }}
          >
            <RecentreIcon />
          </IconButton>
        </section>
      </div>
    </TowerPage>
  );
}
