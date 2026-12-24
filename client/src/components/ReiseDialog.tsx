// Create or edit a journey in a group's calendar. Opened from the calendar and
// from the travel calculator, which prefills it. See docs/concepts/calendar.md,
// "Journeys".
import { useEffect, useState } from 'react';
import { MAX_REISETAGE, datumText, reiseEnde, reiseName } from 'shared';
import type { KalenderAntwort, KalenderReise } from 'shared';
import { apiGet, apiPatch, apiPost } from '../api';
import { DatumWahl } from './DatumWahl';
import { Dialog } from './Dialog';
import { useGeaendert } from './useGeaendert';

/** What the travel calculator knows. Places go along as ids: the names come from what the chosen group knows. */
export interface ReiseVorlage {
  vonOrt: number | null;
  nachOrt: number | null;
  tage: number;
  text: string;
}

interface Geladen {
  gruppeId: number;
  daten: KalenderAntwort;
  orte: { id: number; name: string }[];
}

export function ReiseDialog({
  gruppen,
  gruppeStart,
  tagStart,
  reise,
  vorlage,
  istGm,
  userId,
  onClose,
  onGespeichert,
}: {
  gruppen: { id: number; name: string }[];
  /** null = has to be picked. */
  gruppeStart: number | null;
  /** Suggested start day; absent = the group's today. */
  tagStart?: number;
  /** The journey to edit; absent = a new one. */
  reise?: KalenderReise;
  vorlage?: ReiseVorlage;
  istGm: boolean;
  userId: number;
  onClose: () => void;
  onGespeichert: (gruppeId: number, antwort: KalenderAntwort, startTag: number) => void;
}) {
  // As it was on opening: a save sends only what changed since then.
  const [vorher] = useState(reise);
  const [gruppeId, setGruppeId] = useState(gruppeStart);
  // null = untouched, the suggestion applies.
  const [startHand, setStartHand] = useState<{ tag: number | null } | null>(null);
  const [nameHand, setNameHand] = useState<string | null>(vorher?.name ?? null);
  const [tage, setTage] = useState(String(vorher?.tage ?? vorlage?.tage ?? 1));
  const [text, setText] = useState(vorher?.text ?? vorlage?.text ?? '');
  const [privat, setPrivat] = useState(vorher?.privat ?? false);
  const [geladen, setGeladen] = useState<Geladen | null>(null);
  const [fehler, setFehler] = useState<{ gruppeId: number | null; text: string } | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const geaendert = useGeaendert(true, [gruppeId, startHand, nameHand, tage, text, privat]);

  useEffect(() => {
    if (gruppeId === null) return;
    let aktuell = true;
    Promise.all([apiGet<KalenderAntwort>(`/api/kalender/${gruppeId}`), apiGet<Pick<Geladen, 'orte'>>(`/api/kalender/${gruppeId}/orte`)])
      .then(([daten, { orte }]) => aktuell && setGeladen({ gruppeId, daten, orte }))
      .catch((e) => aktuell && setFehler({ gruppeId, text: e instanceof Error ? e.message : 'Laden fehlgeschlagen.' }));
    return () => {
      aktuell = false;
    };
  }, [gruppeId]);

  const g = geladen && geladen.gruppeId === gruppeId ? geladen : null;
  const ortName = (id: number | null) => (id === null ? null : (g?.orte.find((o) => o.id === id)?.name ?? null));
  const name = nameHand ?? (vorlage && g ? reiseName(ortName(vorlage.vonOrt), ortName(vorlage.nachOrt)) : '');
  const startVorschlag = vorher?.startTag ?? tagStart ?? g?.daten.heute ?? null;
  const start = startHand ? startHand.tag : startVorschlag;
  const tageZahl = Number(tage);
  const tageGueltig = tage.trim() !== '' && Number.isInteger(tageZahl) && tageZahl >= 1 && tageZahl <= MAX_REISETAGE;
  const bereit = g !== null && start !== null && tageGueltig && name.trim() !== '' && !laeuft;

  const speichern = async () => {
    if (!bereit || gruppeId === null || start === null) return;
    setLaeuft(true);
    setFehler(null);
    const werte = { name: name.trim(), text: text.trim(), startTag: start, tage: tageZahl, privat };
    const pfad = `/api/kalender/${gruppeId}/reisen`;
    try {
      const antwort = vorher
        ? await apiPatch<KalenderAntwort>(
            `${pfad}/${vorher.id}`,
            Object.fromEntries(Object.entries(werte).filter(([k, v]) => vorher[k as keyof typeof werte] !== v)),
          )
        : await apiPost<KalenderAntwort>(pfad, werte);
      onGespeichert(gruppeId, antwort, start);
    } catch (e) {
      setFehler({ gruppeId, text: e instanceof Error ? e.message : 'Das hat nicht geklappt.' });
      setLaeuft(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={vorher ? 'Reise bearbeiten' : 'Reise in den Kalender'}
      geaendert={geaendert}
      footer={
        <>
          <button type="button" className="small" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="primary" disabled={!bereit} onClick={() => void speichern()}>
            {vorher ? 'Speichern' : 'Eintragen'}
          </button>
        </>
      }
    >
      <div className="kal-reise-form">
        {!vorher && (gruppen.length > 1 || gruppeStart === null) && (
          <label>
            Gruppe
            <select
              value={gruppeId ?? ''}
              onChange={(e) => {
                setGruppeId(Number(e.target.value));
                setStartHand(null); // every group is at its own date
              }}
            >
              {gruppeId === null && <option value="">Gruppe wählen …</option>}
              {gruppen.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {g && (
          <>
            <label>
              Name
              <input type="text" value={name} maxLength={120} placeholder="z. B. Birkenfurt → Hohenwacht" onChange={(e) => setNameHand(e.target.value)} />
            </label>
            <fieldset>
              <legend>Aufbruch</legend>
              <DatumWahl key={g.gruppeId} anzeige={g.daten.anzeige} start={startVorschlag} onChange={(tag) => setStartHand({ tag })} />
              {start === null && <p className="muted kal-hinweis">Ohne gültiges Jahr gibt es keinen Aufbruchstag.</p>}
            </fieldset>
            <label className="kal-reise-tage">
              Reisetage
              <input type="number" min={1} max={MAX_REISETAGE} step={1} value={tage} onChange={(e) => setTage(e.target.value)} />
            </label>
            {start !== null && tageGueltig && (
              <p className="kal-hinweis">Ankunft: {datumText(reiseEnde({ startTag: start, tage: tageZahl }), g.daten.anzeige)}</p>
            )}
            <label>
              Bemerkung
              <input type="text" value={text} maxLength={500} placeholder="z. B. Strecke und Reiseart" onChange={(e) => setText(e.target.value)} />
            </label>
            {istGm && (!vorher || vorher.autorId === userId) && (
              <label className="kal-privat">
                <input type="checkbox" checked={privat} onChange={(e) => setPrivat(e.target.checked)} /> Nur für mich
              </label>
            )}
          </>
        )}
        {gruppeId !== null && !g && !fehler && <p className="muted">Lade…</p>}
        {fehler && fehler.gruppeId === gruppeId && <p className="error">{fehler.text}</p>}
      </div>
    </Dialog>
  );
}
