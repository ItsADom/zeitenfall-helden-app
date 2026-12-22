// Saving a freshly drawn shape (phase 4, GM): name, legend entry (an existing
// one, none, or a new one made on the spot) and, in the canon, who sees it.
// Under the lens the shape goes into that group's timeline only.
import { useLayoutEffect, useRef, useState } from 'react';
import type { FormArt, FormStufe, KartenEbene } from 'shared';
import { Dialog } from '../components/Dialog';
import { useGeaendert } from '../components/useGeaendert';
import { NEUER_EINTRAG, NeuerEintragFelder, freieFarbe } from './NeuerEintrag';

const GRENZE_NAME = 120;
// The dialog opens on the click that closes an area; when that click was the
// first half of a double-click, the second half lands on the backdrop. Close
// requests this soon after opening are that, not a decision.
const SCHUTZ_MS = 450;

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
  const [neuFarbe, setNeuFarbe] = useState(() => freieFarbe([]));
  const [stufe, setStufe] = useState<'' | FormStufe>('');
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  const eintraege = ebene?.legende ?? [];
  const offenSeit = useRef(0);
  const abbrechen = () => {
    if (Date.now() - offenSeit.current >= SCHUTZ_MS) onAbbrechen();
  };
  useLayoutEffect(() => {
    if (!offen) return;
    offenSeit.current = Date.now();
    setName('');
    setFehler('');
    setNeuName('');
    setNeuFarbe(freieFarbe(eintraege));
    // Keep the last choice for the next neighbouring region, if it still exists.
    setLegende((alt) => (alt === NEUER_EINTRAG || (alt && !eintraege.some((l) => String(l.id) === alt)) ? '' : alt));
    // eintraege changes identity with every layer reload; only opening resets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen]);
  const geaendert = useGeaendert(offen, [name, legende, neuName, neuFarbe, stufe]);

  const neu = legende === NEUER_EINTRAG;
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
      geaendert={geaendert}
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
            <option value={NEUER_EINTRAG}>Neuer Eintrag …</option>
          </select>
        </label>
        {neu && (
          <NeuerEintragFelder name={neuName} setName={setNeuName} farbe={neuFarbe} setFarbe={setNeuFarbe} />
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
