import { apiGet } from '../api';
import { useCollapsed } from './collapse';
import { useDicePanel } from './dice/DicePanelProvider';
import RequestProbePicker from './dice/RequestProbePicker';
import { GmNoteField, VITAL_LABELS, vitalClass } from './gmRoster';
import { usePersistedState } from './persist';
import { gmNotizTeil } from '../live/teile';
import { useGeteilt } from '../live/useGeteilt';

// Die Spielleiter-Seitenleiste des virtuellen Tisches: dieselben Daten wie
// GroupOverview.tsx, aber eine schmale Spalte statt einer eigenen Seite — die
// Spielleitung hat am Tisch keinen eigenen Charakterbogen, braucht also den
// Rundblick über die Gruppe statt einer Heldenbrief-Seitenleiste. Bewusst
// NICHT die volle Übersichtsseite eingebettet: Portrait, Stufe, der SP-Reset-
// Knopf, Attribut- und angepinnte Talent-Chips bleiben der großen Seite
// vorbehalten — hier zählt nur, was man WÄHREND des Spiels am Tisch
// braucht: Vitalwerte, Schwellen, Merkmale, die GM-Notiz und „Probe anfordern".

interface RosterChar {
  id: number;
  name: string;
  ownerUserId: number;
  ownerName: string;
  vitals: { key: string; aktuell: number; max: number }[];
  thresholds: { wund: number; tod: number };
  tags: { id: number; name: string }[];
  gmNotiz: string;
  /** Set for a companion (Begleiter); it follows its owner in the list. */
  companion?: { ownerId: number | null; ownerName: string; rollsBy: 'gm' | 'player' };
}
interface RosterData {
  group: { id: number; name: string; isTemp: boolean };
  characters: RosterChar[];
}

const MIN_W = 240;
const MAX_W = 460;
const DEFAULT_W = 280;
const clampW = (n: number): number => Math.min(MAX_W, Math.max(MIN_W, Math.round(n)));

export default function VttRoster({ groupId, cols, rows }: { groupId: number; cols: number; rows: number }) {
  const [collapsed, toggle] = useCollapsed('vtt-roster', true);
  const [width, setWidth] = usePersistedState<number>('vtt-roster-w', DEFAULT_W);
  const w = clampW(width);
  const url = `/api/groups/${groupId}/overview`;
  const g = useGeteilt<RosterData>({ schluessel: url, themen: [`uebersicht:${groupId}`, 'kataloge'], laden: () => apiGet<RosterData>(url) });
  const data = g.daten;
  const { boardTokens, createToken } = useDicePanel();
  const onTable = (charId: number) => boardTokens.some((t) => t.characterId === charId);
  // A beast master may bring six at once: place all of a character's companions
  // that are not on the table yet in one go, in a row right of the centre.
  const placeCompanions = (ownerId: number) => {
    const missing = (data?.characters ?? []).filter((k) => k.companion?.ownerId === ownerId && !onTable(k.id));
    const cx = Math.floor(cols / 2);
    const cy = Math.floor(rows / 2);
    missing.forEach((k, i) => {
      const x = Math.min(cols - 1, cx + 1 + (i % 6));
      const y = Math.min(rows - 1, cy + Math.floor(i / 6));
      createToken({ kind: 'character', characterId: k.id, x, y });
    });
  };

  // Die Leiste sitzt links vom Kartenbereich (wie CharacterSidebar am Tisch),
  // also vergrößert ein Zug nach RECHTS die Breite.
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = w;
    const onMove = (ev: PointerEvent) => setWidth(clampW(startW - (startX - ev.clientX)));
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.classList.remove('resizing-col');
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    document.body.classList.add('resizing-col');
  };

  if (collapsed) {
    return (
      <aside className="char-sidebar collapsed side-left">
        <button className="side-expand" onClick={toggle} title="Gruppenübersicht ausklappen" aria-label="Gruppenübersicht ausklappen">
          <span className="side-expand-chev" aria-hidden>
            ›
          </span>
          <span className="side-expand-label" aria-hidden>
            Gruppe
          </span>
        </button>
      </aside>
    );
  }

  return (
    <aside className="char-sidebar side-left" style={{ '--sidebar-w': `${w}px` } as React.CSSProperties}>
      <div className="side-resize" onPointerDown={startResize} role="separator" aria-orientation="vertical" title="Breite ziehen" />
      <div className="side-scroll">
        <div className="side-head">
          <span className="side-title">Gruppenübersicht</span>
          <button className="side-toggle" onClick={toggle} title="Einklappen" aria-label="Gruppenübersicht einklappen">
            ‹
          </button>
        </div>

        {!data && <p className="muted">Lädt…</p>}
        {data?.characters.length === 0 && <p className="muted">Keine Charaktere in dieser Gruppe.</p>}
        {data?.characters.map((c) => (
          <div className="gm-card" key={c.id}>
            <div className="gm-card-head">
              <div className="gm-card-ident">
                <h3>{c.name}</h3>
                <span className="muted">
                  {c.companion
                    ? c.companion.ownerId != null
                      ? `Begleiter von ${c.companion.ownerName}`
                      : 'Begleiter ohne Besitzer'
                    : c.ownerName}
                </span>
              </div>
            </div>

            <div className="gm-chips">
              {c.vitals.map((v, i) => (
                <span className={`gm-chip gm-chip--vital ${vitalClass(v.key, v.aktuell, v.max)}`} key={`${v.key}-${i}`}>
                  <span className="gm-chip-label">{VITAL_LABELS[v.key] ?? v.key}</span>
                  <span className="gm-chip-val">
                    {v.aktuell}/{v.max}
                  </span>
                </span>
              ))}
            </div>

            <div className="gm-chips">
              <span className="gm-chip" title="Wundschwelle">
                <span className="gm-chip-label">Wund</span>
                <span className="gm-chip-val">{c.thresholds.wund}</span>
              </span>
              <span className="gm-chip" title="Todesschwelle">
                <span className="gm-chip-label">Tod</span>
                <span className="gm-chip-val">{c.thresholds.tod}</span>
              </span>
            </div>

            {c.tags.length > 0 && (
              <div className="gm-chips gm-chips--tags">
                {c.tags.map((t) => (
                  <span className="gm-chip gm-chip--tag" key={t.id}>
                    <span className="gm-chip-label">{t.name}</span>
                  </span>
                ))}
              </div>
            )}

            <div className="gm-chips">
              {onTable(c.id) ? (
                <span className="muted" style={{ fontSize: 11 }}>
                  Steht auf dem Tisch
                </span>
              ) : (
                <button
                  className="small"
                  onClick={() => createToken({ kind: 'character', characterId: c.id, x: cols / 2, y: rows / 2 })}
                  title="Eine Marke für diesen Charakter auf dem Tisch platzieren"
                >
                  Auf Tisch stellen
                </button>
              )}
              {!c.companion &&
                (() => {
                  const missing = (data?.characters ?? []).filter((k) => k.companion?.ownerId === c.id && !onTable(k.id)).length;
                  return missing > 0 ? (
                    <button className="small" onClick={() => placeCompanions(c.id)} title="Alle Begleiter dieses Charakters, die noch nicht auf dem Tisch stehen, neben die Mitte stellen">
                      {missing === 1 ? 'Begleiter aufstellen' : `${missing} Begleiter aufstellen`}
                    </button>
                  ) : null;
                })()}
            </div>

            {/* A GM-controlled companion is rolled by the GM from its sheet, never requested from its player. */}
            {c.companion?.rollsBy !== 'gm' && (
              <RequestProbePicker groupId={groupId} charId={c.id} targetUserId={c.ownerUserId} charName={c.name} />
            )}

            <GmNoteField value={c.gmNotiz} onChange={(x) => g.setze(gmNotizTeil(c.id), x)} />
          </div>
        ))}
      </div>
    </aside>
  );
}
