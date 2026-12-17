// Saving a freshly drawn shape (phase 4, GM): name, legend entry (an existing
// one, none, or a new one made on the spot) and, in the canon, who sees it.
// Under the lens the shape goes into that group's timeline only.
import { useEffect, useRef, useState } from 'react';
import type { FormArt, FormStufe, KartenEbene } from 'shared';
import { Dialog } from '../components/Dialog';

const GRENZE_NAME = 120;
const NEU = 'neu';
// Defaults for a new legend entry: the first one the layer doesn't use yet.
// The dialog opens on the click that closes an area; when that click was the
// first half of a double-click, the second half lands on the backdrop. Close
// requests this soon after opening are that, not a decision.
const SCHUTZ_MS = 450;
const FARBEN = ['#3a6fb5', '#b5452f', '#3f7d3f', '#d4a017', '#7a4fa0', '#c07a1a', '#2a8a8a', '#a03a6f'];

export interface FormDaten {
  name: string;
  /** An existing entry's id, a new entry, or none. */
  legende: number | { name: string; farbe: string } | null;
  fuerAlleStufe: FormStufe | null;
}

export function FormDialog({
  offen,
  art,
  ebene,
  zeitlinie,
  onAbbrechen,
  onSpeichern,
}: {
  offen: boolean;
  art: FormArt;
  ebene: KartenEbene | null;
  /** The lens group's name: the shape exists in its timeline only. */
  zeitlinie: string | null;
  onAbbrechen: () => void;
  onSpeichern: (d: FormDaten) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [legende, setLegende] = useState('');
  const [neuName, setNeuName] = useState('');
  const [neuFarbe, setNeuFarbe] = useState(FARBEN[0]);
  const [stufe, setStufe] = useState<'' | FormStufe>('');
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  const eintraege = ebene?.legende ?? [];
  const offenSeit = useRef(0);
  const abbrechen = () => {
    if (Date.now() - offenSeit.current >= SCHUTZ_MS) onAbbrechen();
  };
  useEffect(() => {
    if (!offen) return;
    offenSeit.current = Date.now();
    setName('');
    setFehler('');
    setNeuName('');
    const benutzt = new Set(eintraege.map((l) => l.farbe.toLowerCase()));
    setNeuFarbe(FARBEN.find((f) => !benutzt.has(f)) ?? FARBEN[0]);
    // Keep the last choice for the next neighbouring region, if it still exists.
    setLegende((alt) => (alt === NEU || (alt && !eintraege.some((l) => String(l.id) === alt)) ? '' : alt));
    // eintraege changes identity with every layer reload; only opening resets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen]);

  const neu = legende === NEU;
  const bereit = !laeuft && (!neu || neuName.trim() !== '');
  const speichern = async () => {
    if (!bereit) return;
    setLaeuft(true);
    try {
      await onSpeichern({
        name: name.trim(),
        legende: neu ? { name: neuName.trim(), farbe: neuFarbe } : legende ? Number(legende) : null,
        fuerAlleStufe: zeitlinie !== null || !stufe ? null : stufe,
      });
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <Dialog
      open={offen}
      onClose={abbrechen}
      title={art === 'flaeche' ? 'Neue Fläche' : 'Neue Linie'}
      footer={
        <>
          <button type="button" className="small" onClick={abbrechen}>Abbrechen</button>
          <button type="button" className="primary" disabled={!bereit} onClick={speichern}>
            Speichern
          </button>
        </>
      }
    >
      <form
        className="wk-formular"
        onSubmit={(e) => {
          e.preventDefault();
          void speichern();
        }}
      >
        <label>
          Name (optional)
          <input autoFocus value={name} maxLength={GRENZE_NAME} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Legende
          <select value={legende} onChange={(e) => setLegende(e.target.value)}>
            <option value="">Ohne Zuordnung</option>
            {eintraege.map((l) => (
              <option key={l.id} value={String(l.id)}>{l.name}</option>
            ))}
            <option value={NEU}>Neuer Eintrag …</option>
          </select>
        </label>
        {neu && (
          <div className="wk-formular-zeile">
            <label className="wk-formular-wachsen">
              Neuer Eintrag
              <input value={neuName} maxLength={GRENZE_NAME} onChange={(e) => setNeuName(e.target.value)} />
            </label>
            <label>
              Farbe
              <input type="color" className="wk-farbwahl" value={neuFarbe} onChange={(e) => setNeuFarbe(e.target.value)} />
            </label>
          </div>
        )}
        {zeitlinie === null ? (
          <label>
            Für alle Gruppen
            <select value={stufe} onChange={(e) => setStufe(e.target.value as '' | FormStufe)}>
              <option value="">Verborgen</option>
              <option value="umriss">Nur Umriss</option>
              <option value="bekannt">Bekannt</option>
            </select>
          </label>
        ) : (
          <p className="wk-dialog-hinweis">Nur in der Zeitlinie von {zeitlinie}.</p>
        )}
        {fehler && <p className="wk-fehler">{fehler}</p>}
      </form>
    </Dialog>
  );
}
