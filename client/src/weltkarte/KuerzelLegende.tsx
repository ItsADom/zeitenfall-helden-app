// The control legend shown on the map while a drawing or editing mode is
// active (phase 4): the shortcuts of that mode, collapsible. Lists only what
// the mode actually supports.
import type { FormArt } from 'shared';

const KUERZEL: Record<FormArt | 'bearbeiten', [string, string][]> = {
  flaeche: [
    ['Klick', 'Punkt setzen'],
    ['Shift + Klick', 'ohne Einrasten'],
    ['Klick auf Startpunkt', 'Fläche schließen'],
    ['Doppelklick / Enter', 'Fläche schließen'],
    ['Rücktaste', 'letzten Punkt entfernen'],
    ['Esc', 'verwerfen, dann beenden'],
  ],
  linie: [
    ['Klick', 'Punkt setzen'],
    ['Shift + Klick', 'ohne Einrasten'],
    ['Doppelklick / Enter', 'Linie beenden'],
    ['Rücktaste', 'letzten Punkt entfernen'],
    ['Esc', 'verwerfen, dann beenden'],
  ],
  bearbeiten: [
    ['Klick', 'Form wählen, erneut: darunter'],
    ['Ziehen', 'Punkt verschieben'],
    ['Ziehen an Kantenmitte', 'Punkt einfügen'],
    ['Shift', 'ohne Einrasten'],
    ['Alt + Ziehen', 'gemeinsamen Punkt lösen'],
    ['Entf / Rechtsklick', 'Punkt löschen'],
    ['Esc', 'Auswahl aufheben, dann beenden'],
  ],
};

export function KuerzelLegende({
  modus,
  zu,
  setzeZu,
}: {
  modus: FormArt | 'bearbeiten';
  zu: boolean;
  setzeZu: (zu: boolean) => void;
}) {
  return (
    <div className={`wk-kuerzel${zu ? ' wk-kuerzel--zu' : ''}`}>
      <button type="button" className="wk-kuerzel-kopf" aria-expanded={!zu} onClick={() => setzeZu(!zu)}>
        <span className="wk-pfeil">▾</span>Tastenkürzel
      </button>
      {!zu && (
        <dl>
          {KUERZEL[modus].map(([taste, was]) => (
            <div key={taste}>
              <dt>{taste}</dt>
              <dd>{was}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
