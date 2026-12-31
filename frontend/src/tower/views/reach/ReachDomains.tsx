// « Par domaine » of what a screen or a job touches: the drawing of « Ce qu'un changement touche » (DomainRows), the
// tables it can write on the left, those it can only read on the right, one row per domain of the code that touches them.
import { Link } from "react-router";
import { changePath } from "../../paths.ts";
import { BODY, Eyebrow, HYPOTHESIS, NavyTitle, ON_NAVY } from "../../ui/text.tsx";
import {
  type AsideGroup,
  cutNote,
  DomainRows,
  ForDevelopers,
  NavyLine,
  PanelFrame,
  SHARED_ONLY,
} from "../change/DomainView.tsx";
import { actWords, can, commonLine, counted, type UseItem } from "../change/use.ts";
import { ACTION, NOUN, OUTSIDE, reachHeadline, type SubjectKind, type SubjectReach, TABLE } from "./reach.ts";

function TablePanel({
  item,
  kind,
  domainWord,
  onClose,
}: {
  item: UseItem;
  kind: SubjectKind;
  domainWord: string;
  onClose: () => void;
}) {
  const only = item.acts[0];
  const common = item.acts.flatMap((a) => (a.confirmed && a.launchers !== null ? [a.launchers] : []));
  const note = { fontSize: 12.5, lineHeight: 1.5, color: ON_NAVY.text } as const;
  return (
    <PanelFrame of={item.key} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingRight: 32, overflowWrap: "anywhere" }}>
        <Eyebrow navy>{item.sub === null ? "table" : "vue de la base"}</Eyebrow>
        <NavyTitle>{item.title}</NavyTitle>
        <span style={{ fontSize: 13, color: ON_NAVY.text }}>
          {domainWord} du code qui y accède : {item.domain ?? OUTSIDE.toLowerCase()}
        </span>
      </div>
      {kind === "screen" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <Eyebrow navy>
            {counted(item.acts.length, ACTION)} de l'écran {can(item.acts.length)} l'atteindre
          </Eyebrow>
          {item.acts.map((a) => (
            <NavyLine key={a.key} label={a.label} {...actWords(a)} />
          ))}
        </div>
      ) : (
        only !== undefined && <NavyLine label={only.label} {...actWords(only)} />
      )}
      {item.through !== null && item.confirmed && (
        <div style={note}>Par un autre traitement, que celui-ci demande.</div>
      )}
      {item.acts.some((a) => !a.confirmed) && (
        <div style={note}>
          Le chemin passe par un programme que beaucoup de traitements partagent. Le hub ne sait pas ce qu'il fait ici.
        </div>
      )}
      {common.length > 0 && (
        <div style={note}>
          Le chemin passe par un {commonLine(Math.max(...common))}. Le hub sait ce que ce programme peut faire, mais pas
          s'il le fait ici. La table reste comptée.
        </div>
      )}
      {item.acts.some((a) => a.confirmed && a.level === "hypothesis") && (
        <div style={note}>
          Un lien « à confirmer » peut aussi être une hypothèse : il est déduit du code, sans preuve directe.
        </div>
      )}
      {item.acts.some((a) => a.confirmed && a.mayWrite) && (
        <div style={note}>Une écriture existe aussi par un programme partagé : elle reste à confirmer.</div>
      )}
      <Link to={changePath({ table: item.title })} style={{ fontSize: 13, color: "#ffffff" }}>
        Voir tout ce qui touche cette table →
      </Link>
      <ForDevelopers key={item.key} item={item} />
    </PanelFrame>
  );
}

export function ReachDomains({
  reach,
  kind,
  platform,
  own,
}: {
  reach: SubjectReach;
  kind: SubjectKind;
  platform: boolean;
  own: boolean;
}) {
  const domainWord = platform ? "Application" : "Domaine";
  const written = reach.tables.filter((t) => t.writes).length;
  const read = reach.tables.length - written;
  const cut = reach.cut ? cutNote(NOUN[kind].this.toLowerCase()) : null;
  if (reach.tables.length + reach.doubtful.length === 0 && cut === null)
    return (
      <div style={{ fontSize: 14, lineHeight: 1.5, color: BODY, paddingRight: 40 }}>
        {own ? "Dans cette vue, le hub" : "Le hub"} ne relie {NOUN[kind].this.toLowerCase()} à aucune table. Son code
        peut passer par un chemin que le hub ne suit pas, ou qui n'a pas été lu.
      </div>
    );
  const asides: AsideGroup[] =
    reach.doubtful.length === 0
      ? []
      : [
          {
            title: SHARED_ONLY,
            count: counted(reach.doubtful.length, TABLE),
            colour: HYPOTHESIS,
            why: "Le seul chemin connu vers ces tables passe par un programme que beaucoup de traitements lancent, et qui choisit quoi faire selon le traitement reçu. Le hub ne sait pas distinguer ces cas : une partie de ces liens est sans doute fausse. Rien ici n'est compté ci-dessus.",
            groups: [{ title: "Tables", items: reach.doubtful, right: (i) => i.domain ?? OUTSIDE }],
          },
        ];
  const only = (i: UseItem) => (kind === "screen" ? counted(i.acts.filter((a) => a.confirmed).length, ACTION) : "");
  return (
    <DomainRows
      headline={reachHeadline(reach, kind, own)}
      cut={cut}
      domainWord={domainWord}
      rows={reach.rows}
      left={
        written === 0
          ? null
          : {
              head: `Peut écrire dans ${counted(written, TABLE)}`,
              note: "qu'il les lise aussi ou non",
              label: (all) => (all === 0 ? "" : String(all)),
              many: "tables qu'il peut écrire",
            }
      }
      jobs={
        read === 0
          ? null
          : {
              head: `Peut lire ${counted(read, TABLE)}`,
              note: "sans écriture vue",
              label: (all) => (all === 0 ? "" : String(all)),
              many: "tables qu'il peut lire",
            }
      }
      groupsOf={(r) => [
        { title: "Peut écrire", items: r.left },
        { title: "Peut lire", items: r.jobs },
      ]}
      rightOf={only}
      none={null}
      asides={asides}
      panel={(item, onClose) => <TablePanel item={item} kind={kind} domainWord={domainWord} onClose={onClose} />}
    />
  );
}
