// « Les clés » of Hub. The referent sees them all: people, keys created here, tools, revoked ones folded; it creates a
// key, gives one a new value (shown this once, with a copy button) or revokes it after a confirmation. Any other key is
// refused the list by the hub and sees who manages the keys, its own name and its own rights. A value lives in this
// component's state only and is dropped when its card is closed: the hub keeps no copy of it.
import { useState } from "react";
import { useAction, useKeys } from "../api/hooks.ts";
import { createKey, replaceKey, revokeKey } from "../api/http.ts";
import type { CreatedKey, KeyRights } from "../api/types.ts";
import { useTower } from "../context.tsx";
import { Await, Empty, ErrorNote } from "../ui/Await.tsx";
import { GhostButton, Segmented } from "../ui/controls.tsx";
import { ALERT, BODY, BORDER, INK, MONO, SECONDARY, TINT } from "../ui/text.tsx";
import { plural } from "../words.ts";
import { type KeyRow, keyRows, ownRights, validKeyName } from "./model.ts";
import { CopyButton, Fold } from "./parts.tsx";

const GRID = "minmax(130px, 1fr) minmax(170px, 1.2fr) minmax(170px, 1.2fr) 120px 176px";
const box = {
  display: "flex",
  flexDirection: "column",
  gap: 10,
  padding: "12px 14px",
  borderRadius: 10,
  background: TINT,
} as const;

const ASK = {
  replace: ["Donner une nouvelle valeur à cette clé ? L'ancienne cesse aussitôt.", "Remplacer", "le remplacement"],
  revoke: ["Révoquer cette clé ? Elle ne servira plus.", "Révoquer", "la révocation"],
} as const;

interface On {
  /** false on a hub from before the replacement. */
  replaces: boolean;
  onChanged: () => void;
  onValue: (k: CreatedKey) => void;
}

function Line({ row, replaces, onChanged, onValue }: { row: KeyRow } & On) {
  const [asking, setAsking] = useState<keyof typeof ASK | null>(null);
  const act = useAction(async (what: keyof typeof ASK) => {
    if (what === "replace") onValue(await replaceKey(row.name));
    else await revokeKey(row.name);
    return true;
  });
  const go = async () => {
    if (asking === null || (await act.run(asking)) === undefined) return;
    setAsking(null);
    onChanged();
  };
  return (
    <div style={{ borderTop: `1px solid ${BORDER}`, padding: "8px 0", opacity: row.revoked ? 0.6 : 1 }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: GRID,
          columnGap: 12,
          alignItems: "baseline",
          fontSize: 13,
          color: BODY,
        }}
      >
        <span
          style={{ fontFamily: MONO, fontSize: 12, color: INK, overflowWrap: "anywhere" }}
          title={row.who ?? undefined}
        >
          {row.name}
        </span>
        <span>{row.rights}</span>
        <span>{row.created}</span>
        <span>{row.last}</span>
        <span style={{ display: "flex", gap: 6 }}>
          {row.editable && asking === null && (
            <>
              {replaces && (
                <GhostButton small onClick={() => setAsking("replace")} aria-label={`Remplacer ${row.name}`}>
                  Remplacer
                </GhostButton>
              )}
              <GhostButton small onClick={() => setAsking("revoke")} aria-label={`Révoquer ${row.name}`}>
                Révoquer
              </GhostButton>
            </>
          )}
        </span>
      </div>
      {asking !== null && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, fontSize: 13, color: INK }}>
          <span>{ASK[asking][0]}</span>
          <GhostButton small disabled={act.busy} onClick={go} aria-label={`Confirmer ${ASK[asking][2]} de ${row.name}`}>
            {ASK[asking][1]}
          </GhostButton>
          <GhostButton small disabled={act.busy} onClick={() => setAsking(null)}>
            Annuler
          </GhostButton>
        </div>
      )}
      {act.error !== undefined && <ErrorNote error={act.error} />}
    </div>
  );
}

const RIGHTS: { value: KeyRights; label: string }[] = [
  { value: "read", label: "lit" },
  { value: "read_propose", label: "lit et propose" },
];

function CreateForm({ onCreated, onCancel }: { onCreated: (k: CreatedKey) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [rights, setRights] = useState<KeyRights>("read");
  const create = useAction(createKey);
  const ok = validKeyName(name);
  const submit = async () => {
    const k = await create.run(name, rights);
    if (k !== undefined) onCreated(k);
  };
  return (
    <div style={box}>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: BODY }}>
        Nom de la clé
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          spellCheck={false}
          autoComplete="off"
          maxLength={40}
          style={{
            width: 220,
            padding: "6px 10px",
            borderRadius: 8,
            border: `1px solid ${name !== "" && !ok ? ALERT : BORDER}`,
            background: "#ffffff",
            color: INK,
            fontFamily: MONO,
            fontSize: 12,
          }}
        />
      </label>
      {name !== "" && !ok && (
        <span style={{ fontSize: 12, color: ALERT }}>minuscules, chiffres, - et _ ; une lettre d'abord</span>
      )}
      <span>
        <Segmented label="Droits" options={RIGHTS} value={rights} onChange={setRights} wide />
      </span>
      <span style={{ display: "flex", gap: 8 }}>
        <GhostButton small onClick={submit} disabled={!ok || create.busy}>
          Créer
        </GhostButton>
        <GhostButton small onClick={onCancel} disabled={create.busy}>
          Annuler
        </GhostButton>
      </span>
      {create.error !== undefined && <ErrorNote error={create.error} />}
    </div>
  );
}

function NewValue({ created, onClose }: { created: CreatedKey; onClose: () => void }) {
  return (
    <section aria-label="Nouvelle valeur" style={box}>
      <span style={{ fontSize: 13, color: INK }}>
        Valeur de <span style={{ fontFamily: MONO, fontSize: 12 }}>{created.key.name}</span> : elle ne sera plus jamais
        affichée, copiez-la maintenant.
      </span>
      <input
        readOnly
        aria-label="Valeur de la clé"
        value={created.value}
        onFocus={(e) => e.currentTarget.select()}
        style={{
          padding: "7px 10px",
          borderRadius: 8,
          border: `1px solid ${BORDER}`,
          fontFamily: MONO,
          fontSize: 12,
          color: INK,
        }}
      />
      <span style={{ display: "flex", gap: 8 }}>
        <CopyButton key={created.value} text={created.value} label="Copier" done="Copiée" />
        <GhostButton small onClick={onClose}>
          Fermer
        </GhostButton>
      </span>
    </section>
  );
}

/** What a key that does not manage the keys sees. */
function OwnKey({ referent, reserved }: { referent: string | null; reserved: boolean }) {
  const { me } = useTower();
  return (
    <div style={{ fontSize: 13, lineHeight: "20px", color: BODY }}>
      <div>
        {referent === null
          ? "Aucune personne n'est désignée pour gérer les clés de ce hub."
          : `Les clés de ce hub sont gérées par ${referent}${reserved ? ", qui seul en voit la liste" : ""}.`}
      </div>
      <Await state={me}>
        {(p) => (
          <div>
            Votre clé : <span style={{ color: INK }}>{p.kind === "tool" ? p.id : (p.display_name ?? p.id)}</span>,{" "}
            {ownRights(p)}.
          </div>
        )}
      </Await>
    </div>
  );
}

const referentOf = (details: unknown): string | null => {
  const r = (details as { referent?: unknown } | undefined)?.referent;
  return typeof r === "string" ? r : null;
};

function Group({ title, rows, ...on }: { title: string; rows: KeyRow[] } & On) {
  if (rows.length === 0) return null;
  return (
    <section aria-label={title}>
      <div style={{ padding: "2px 0 6px", fontSize: 12, color: SECONDARY }}>{title}</div>
      {rows.map((r) => (
        <Line key={r.name} row={r} {...on} />
      ))}
    </section>
  );
}

export function KeysPanel() {
  const keys = useKeys();
  const [creating, setCreating] = useState(false);
  const [shown, setShown] = useState<CreatedKey | null>(null);
  // a hub from before the rule lists the keys to everyone and says manage false: its list is not drawn
  if (keys.data?.manage === false)
    return <OwnKey referent={keys.data.keys.find((k) => k.referent)?.name ?? null} reserved={false} />;
  if (keys.error?.code === "FORBIDDEN") return <OwnKey referent={referentOf(keys.error.details)} reserved />;
  return (
    <section aria-label="Clés" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <Await state={keys}>
        {(d) => {
          const rows = keyRows(d.keys);
          const on = { replaces: d.manage === undefined, onChanged: keys.reload, onValue: setShown };
          return (
            <>
              {shown !== null && <NewValue created={shown} onClose={() => setShown(null)} />}
              {creating ? (
                <CreateForm
                  onCancel={() => setCreating(false)}
                  onCreated={(k) => {
                    setCreating(false);
                    setShown(k);
                    keys.reload();
                  }}
                />
              ) : (
                <span>
                  <GhostButton small onClick={() => setCreating(true)}>
                    Créer une clé
                  </GhostButton>
                </span>
              )}
              {d.keys.length === 0 && <Empty>Aucune clé déclarée.</Empty>}
              <Group title="Personnes" rows={rows.people} {...on} />
              <Group title="Clés créées ici" rows={rows.created} {...on} />
              <Group title="Outils" rows={rows.tools} {...on} />
              <div style={{ fontSize: 12, color: SECONDARY }}>
                Les clés déclarées à l'installation se changent dans la configuration du hub, qu'il faut ensuite
                redémarrer.
                {!on.replaces &&
                  " Remplacer la valeur d'une clé créée ici viendra avec la prochaine mise à jour du hub."}
              </div>
              {rows.revoked.length > 0 && (
                <Fold label={plural(rows.revoked.length, "clé révoquée", "clés révoquées")}>
                  {() => rows.revoked.map((r) => <Line key={r.name} row={r} {...on} />)}
                </Fold>
              )}
            </>
          );
        }}
      </Await>
    </section>
  );
}
