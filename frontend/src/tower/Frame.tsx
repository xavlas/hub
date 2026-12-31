// The frame of every tower screen (SPEC 2.2 and the addendum of the tower mockups, parts/frame.html): the 4 px
// gradient bar, the 65 px header, the icon rail of the four entries and its drawer, the breadcrumb line with the status
// line (a link to Hub), the content box and the provenance line. TowerFrame is the route layout; each screen renders
// one TowerPage, which fills the breadcrumb, the content box and the provenance of its own.

import { type ReactNode, useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router";
import { NewVersion } from "../components/NewVersion.tsx";
import { codeReadAt, TowerProvider, useTower } from "./context.tsx";
import { lotsToSort, lotWords } from "./hub/model.ts";
import { TOWER_PATHS, type TowerEntry } from "./paths.ts";
import { since } from "./words.ts";
import "./tower.css";

interface EntryDef {
  id: TowerEntry;
  name: string;
  line: string;
  to: string;
  icon: ReactNode;
}

const ICON = {
  width: 20,
  height: 20,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export const ENTRIES: readonly EntryDef[] = [
  {
    id: "explorer",
    name: "Explorateur",
    line: "Les applications de la plateforme et leurs liens",
    to: TOWER_PATHS.explorer,
    icon: (
      <svg {...ICON} aria-hidden="true">
        <circle cx="6" cy="7" r="2.2" />
        <circle cx="18" cy="6" r="2.2" />
        <circle cx="12" cy="17.5" r="2.6" />
        <path d="M8.2 6.8l7.6-.6M7.2 9l3.6 6.3M16.9 8l-3.6 7.3" />
      </svg>
    ),
  },
  {
    id: "views",
    name: "Vues",
    line: "Les vues écrites pour la mission et celles du hub",
    to: TOWER_PATHS.views,
    icon: (
      <svg {...ICON} aria-hidden="true">
        <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
        <path d="M3.5 10h17M10 10v9.5" />
      </svg>
    ),
  },
  {
    id: "catalog",
    name: "Catalogue",
    line: "Les ontologies et leurs types",
    to: TOWER_PATHS.catalog,
    icon: (
      <svg {...ICON} aria-hidden="true">
        <path d="M12 3.5 3.5 8 12 12.5 20.5 8z" />
        <path d="M3.5 12 12 16.5 20.5 12" />
        <path d="M3.5 16 12 20.5 20.5 16" />
      </svg>
    ),
  },
  {
    id: "hub",
    name: "Hub",
    line: "Ce qui attend, les graphes, les clés",
    to: TOWER_PATHS.hub,
    icon: (
      <svg {...ICON} aria-hidden="true">
        <ellipse cx="12" cy="6" rx="7.5" ry="2.5" />
        <path d="M4.5 6v12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5V6" />
        <path d="M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5" />
      </svg>
    ),
  },
];

export function entryOf(pathname: string): TowerEntry {
  if (pathname.startsWith(TOWER_PATHS.views)) return "views";
  if (pathname.startsWith(TOWER_PATHS.catalog)) return "catalog";
  if (pathname.startsWith(TOWER_PATHS.hub)) return "hub";
  return "explorer";
}

function Header() {
  const { platforms, platform, setPlatform } = useTower();
  return (
    <header className="kt-header">
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ fontSize: 18, fontWeight: 500, color: "#121a38" }}>KanopAI</span>
        {platform !== null && (
          <>
            <span aria-hidden="true" style={{ width: 1, height: 20, background: "#dde3ee" }} />
            <span style={{ fontSize: 14, color: "#4a5675" }}>{platform.name}</span>
          </>
        )}
      </div>
      <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
        {platforms.length > 0 && <span style={{ fontSize: 12, color: "#6b7590" }}>Plateforme</span>}
        {platforms.map((p) => (
          <button
            key={p.key}
            type="button"
            className="kt-platform-pill"
            aria-current={p.key === platform?.key ? "true" : undefined}
            onClick={() => setPlatform(p.key)}
          >
            {p.slug}
          </button>
        ))}
      </div>
      <span className="kt-tower-badge">
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="1.5" y="1.5" width="4.5" height="4.5" rx="1" />
          <rect x="8" y="1.5" width="4.5" height="4.5" rx="1" />
          <rect x="1.5" y="8" width="4.5" height="4.5" rx="1" />
          <rect x="8" y="8" width="4.5" height="4.5" rx="1" />
        </svg>
        Tour de contrôle
      </span>
    </header>
  );
}

function Rail() {
  const { pathname } = useLocation();
  const current = entryOf(pathname);
  const [open, setOpen] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page closes the drawer
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <nav aria-label="Entrées de la tour" className="kt-rail-nav">
        <button
          type="button"
          className="kt-rail"
          aria-label="Ouvrir le menu"
          aria-expanded={open}
          title="Menu"
          onClick={() => setOpen((o) => !o)}
        >
          <svg {...ICON} aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        {ENTRIES.map((e) => (
          <Link
            key={e.id}
            className="kt-rail"
            to={e.to}
            aria-label={e.name}
            title={e.name}
            aria-current={e.id === current ? "page" : undefined}
          >
            {e.icon}
          </Link>
        ))}
      </nav>
      {open && (
        <>
          <button type="button" className="kt-scrim" aria-label="Fermer le menu" onClick={() => setOpen(false)} />
          <nav aria-label="Menu de la tour" className="kt-drawer">
            {ENTRIES.map((e) => (
              <Link
                key={e.id}
                className="kt-drawer-entry"
                to={e.to}
                aria-current={e.id === current ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                <span style={{ flex: "none", display: "flex", color: "#4a5675" }}>{e.icon}</span>
                <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span className="kt-drawer-name">{e.name}</span>
                  <span className="kt-drawer-line">{e.line}</span>
                </span>
              </Link>
            ))}
          </nav>
        </>
      )}
    </>
  );
}

const Dot = () => (
  <span aria-hidden="true" style={{ color: "#b9c3da" }}>
    ·
  </span>
);

/** « code relu il y a 2 h · 1 en attente · 12 lots à trier », plus « hub injoignable » when it is. */
export function StatusLine({ now }: { now?: Date }) {
  const { status, unreachable } = useTower();
  const s = status.data;
  const items: { text: ReactNode; alert?: boolean; say: string }[] = [];
  if (s !== undefined) {
    const read = codeReadAt(s);
    const fresh = read === null ? "code pas encore lu" : `code relu ${since(read, now)}`;
    items.push({ text: fresh, say: fresh });
    const lots = lotsToSort(s.pending) ?? 0;
    const rest = s.pending.total - lots;
    const waits: [number, string][] = [
      ...(rest > 0 || lots === 0 ? [[rest, "en attente"] as [number, string]] : []),
      ...(lots > 0 ? [[lots, lotWords(lots)] as [number, string]] : []),
    ];
    for (const [n, words] of waits)
      items.push({
        text: (
          <>
            <span style={{ fontWeight: 500, color: "#121a38" }}>{n}</span> {words}
          </>
        ),
        say: `${n} ${words}`,
      });
  } else if (status.loading) {
    items.push({ text: "lecture de l'état du hub…", say: "lecture de l'état du hub" });
  }
  if (unreachable) items.push({ text: "hub injoignable", alert: true, say: "hub injoignable" });
  if (items.length === 0) return null;
  return (
    <Link className="kt-strip" to={TOWER_PATHS.hub} aria-label={`État du hub : ${items.map((i) => i.say).join(", ")}`}>
      {items.map((item, i) => (
        <span key={item.say} style={{ display: "contents" }}>
          {i > 0 && <Dot />}
          <span className={item.alert ? "kt-strip-t kt-strip-alert" : "kt-strip-t"}>{item.text}</span>
        </span>
      ))}
    </Link>
  );
}

export interface Crumb {
  label: string;
  /** A link to go back to; the last crumb is the current page and never a link. */
  to?: string;
}

/**
 * One tower screen inside the frame: « TOUR DE CONTRÔLE › … » and the status line, the content box (fluid; place the
 * screen's columns with Columns and Column), the provenance line naming what was read.
 */
export function TowerPage({
  crumbs,
  provenance,
  children,
}: {
  crumbs: readonly Crumb[];
  provenance: ReactNode;
  children: ReactNode;
}) {
  const last = crumbs[crumbs.length - 1]?.label;
  useEffect(() => {
    document.title = last === undefined ? "KanopAI · Tour de contrôle" : `${last} · KanopAI`;
  }, [last]);
  return (
    <>
      <div className="kt-crumbs-line">
        <nav aria-label="Fil d'Ariane" className="kt-crumbs">
          <span style={{ fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase", color: "#6b7590" }}>
            Tour de contrôle
          </span>
          {crumbs.map((c, i) => {
            const isLast = i === crumbs.length - 1;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: crumbs are a fixed path; a label may repeat
              <span key={`${c.label}-${i}`} style={{ display: "contents" }}>
                <span aria-hidden="true" className="kt-crumb-sep">
                  ›
                </span>
                {c.to !== undefined && !isLast ? (
                  <Link className="kt-crumb-link" to={c.to}>
                    {c.label}
                  </Link>
                ) : (
                  <span className="kt-crumb-current" aria-current={isLast ? "page" : undefined}>
                    {c.label}
                  </span>
                )}
              </span>
            );
          })}
        </nav>
        <StatusLine />
      </div>
      <main className="kt-main">{children}</main>
      <footer className="kt-provenance">{provenance}</footer>
    </>
  );
}

/** The route layout of the tower: the frame around the current screen, with the shared platform and hub status. */
export function TowerFrame() {
  return (
    <TowerProvider>
      <div className="kt-board">
        <div aria-hidden="true" className="kt-bar" />
        <Header />
        <Rail />
        <Outlet />
        <NewVersion />
      </div>
    </TowerProvider>
  );
}
