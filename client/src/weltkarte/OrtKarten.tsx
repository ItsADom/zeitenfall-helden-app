// "Karten" section of the place panel: the maps hanging on a place (floors,
// a city map, a cellar), with their order, draft state and own actions.
// The list comes from the page's map list, which the server already filtered
// for this view (docs/concepts/world-map.md, "Phase 2").
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { darfEntwurfSetzen, darfKarteBearbeiten } from 'shared';
import type { KartenBetrachter } from 'shared';
import { ConfirmDeleteButton } from '../components/ConfirmDeleteButton';
import type { Ansicht, KarteInfo, KartenGruppe } from './api';
import { aendereKarte, ladeKartenbildHoch, legeUnterkarteAn, loescheKarte, ordneKarten } from './api';
import { gruppenFarbe } from './darstellung';
import { KartenbildDialog } from './Dialoge';

export function OrtKarten({
  ortId,
  ortName,
  karten,
  ansicht,
  istGm,
  blick,
  gruppen,
  onOeffnen,
  onGeaendert,
  onFehler,
}: {
  ortId: number;
  ortName: string;
  /** The maps on this place, as the server lists them for this view. */
  karten: KarteInfo[];
  ansicht: Ansicht;
  istGm: boolean;
  /** GM lens: the group in view; maps it doesn't see are dimmed. */
  blick: number | null;
  gruppen: KartenGruppe[];
  onOeffnen: (id: number) => void;
  /** Refetch the map list after a write (the live ping does it for everyone else). */
  onGeaendert: () => Promise<void>;
  onFehler: (text: string) => void;
}) {
  const [anlegen, setAnlegen] = useState(false);
  const b: KartenBetrachter = { istGm, gruppeId: ansicht };
  const gmGesamt = istGm && ansicht === null;
  // The server lists, for the GM, which groups see each map (same rule as every route).
  const unbekannt = (k: KarteInfo) => blick !== null && !(k.sichtbarFuer ?? []).includes(blick);
  const liste = [...karten].sort((x, y) => x.sort - y.sort || x.id - y.id);
  const eigene = liste.filter((k) => darfKarteBearbeiten(k, b));
  const gruppenName = (id: number) => gruppen.find((g) => g.id === id)?.name ?? 'Gruppe';

  const ausfuehren = async (aufruf: () => Promise<unknown>) => {
    try {
      await aufruf();
      await onGeaendert();
    } catch (e) {
      onFehler(e instanceof Error ? e.message : 'Das hat nicht geklappt.');
    }
  };

  // Moves a map one step among the maps this view may edit.
  const verschiebe = (id: number, richtung: -1 | 1) => {
    const ids = eigene.map((k) => k.id);
    const i = ids.indexOf(id);
    const j = i + richtung;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    void ausfuehren(() => ordneKarten(ortId, ansicht, ids));
  };

  return (
    <>
      <div className="wk-abschnitt">Karten</div>
      {liste.length === 0 && <p className="wk-leer">Noch keine Karte zu diesem Ort.</p>}
      <ul className="wk-ortkarten">
        {liste.map((k) => {
          const pos = eigene.findIndex((e) => e.id === k.id);
          return (
            <li
              key={k.id}
              className={`${k.entwurf ? 'wk-ortkarte--entwurf' : ''}${unbekannt(k) ? ' wk-ortkarte--unbekannt' : ''}`.trim() || undefined}
              title={unbekannt(k) ? `Für ${gruppenName(blick!)} nicht sichtbar` : undefined}
            >
              <button type="button" className="small wk-ortkarte-name" onClick={() => onOeffnen(k.id)} title="Karte öffnen">
                🗺 {k.name}
              </button>
              <span className="wk-ortkarte-info">
                {k.gruppeId !== null && gmGesamt && (
                  <span className="wk-vis" style={{ ['--c' as string]: gruppenFarbe(k.gruppeId) }}>
                    {gruppenName(k.gruppeId)}
                  </span>
                )}
                {k.gruppeId === null && !gmGesamt && <span className="wk-vis wk-vis--sl">Spielleitung</span>}
                {k.art === 'plan' && <span className="wk-vis">Ortsplan</span>}
                {k.kachelVersion === 0 && <span className="muted">ohne Bild</span>}
                {darfEntwurfSetzen(k, b) ? (
                  <button
                    type="button"
                    className={`wk-vis${k.entwurf ? ' wk-vis--sl' : ' wk-vis--alle'}`}
                    aria-pressed={!k.entwurf}
                    title={k.entwurf ? 'Freigeben: sichtbar für alle, die den Ort kennen' : 'Zurück in den Entwurf: nur Spielleitung'}
                    onClick={() => void ausfuehren(() => aendereKarte(k.id, ansicht, { entwurf: !k.entwurf }))}
                  >
                    {k.entwurf ? 'Entwurf' : 'Freigegeben'}
                  </button>
                ) : null}
              </span>
              {pos >= 0 && (
                <span className="wk-ortkarte-aktionen">
                  {eigene.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="wk-linkknopf"
                        disabled={pos === 0}
                        title="Nach oben"
                        aria-label={`${k.name} nach oben`}
                        onClick={() => verschiebe(k.id, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="wk-linkknopf"
                        disabled={pos === eigene.length - 1}
                        title="Nach unten"
                        aria-label={`${k.name} nach unten`}
                        onClick={() => verschiebe(k.id, 1)}
                      >
                        ↓
                      </button>
                    </>
                  )}
                  <ConfirmDeleteButton
                    className="wk-linkknopf"
                    title={`Karte „${k.name}“ löschen`}
                    onConfirm={() => void ausfuehren(() => loescheKarte(k.id, ansicht))}
                  >
                    Löschen
                  </ConfirmDeleteButton>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" className="wk-linkknopf" onClick={() => setAnlegen(true)}>
        + Karte hinzufügen
      </button>
      {/* Portalled like the panel's other dialogs: the panel scrolls and clips. */}
      {createPortal(
      <KartenbildDialog
        offen={anlegen}
        neueKarte
        titel={`Karte zu „${ortName}“`}
        startName={ortName}
        hinweis={
          gmGesamt
            ? 'Die Karte bleibt ein Entwurf, bis sie freigegeben wird. Danach sieht sie jede Gruppe, die den Ort kennt.'
            : `Die Karte gehört ${gruppenName(ansicht ?? 0)}.`
        }
        onAbbrechen={() => setAnlegen(false)}
        onHochladen={async ({ name, datei }) => {
          const k = await legeUnterkarteAn(ortId, ansicht, name);
          try {
            await ladeKartenbildHoch(k.id, ansicht, datei);
          } finally {
            // The map exists either way; without an image it shows "ohne Bild".
            await onGeaendert();
          }
          setAnlegen(false);
        }}
      />,
        document.body,
      )}
    </>
  );
}
