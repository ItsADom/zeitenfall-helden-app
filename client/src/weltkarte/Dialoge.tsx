// The map's small dialogs, all on the app's shared <Dialog> (no prompt()).
import { useLayoutEffect, useState } from 'react';
import { EINTRAG_KATEGORIEN, KARTENBILD_MAX_MB, ORT_TYPEN } from 'shared';
import type { EintragKategorie, OrtTyp } from 'shared';
import { Dialog } from '../components/Dialog';
import { useGeaendert } from '../components/useGeaendert';
import type { EintragDaten } from './api';

const GRENZEN = { name: 120, titel: 200, text: 20000 };

/** New place, or renaming/retyping an existing one. */
export function OrtDialog({
  offen,
  titel,
  start,
  hinweis,
  onAbbrechen,
  onSpeichern,
}: {
  offen: boolean;
  titel: string;
  start: { name: string; typ: OrtTyp };
  hinweis?: string;
  onAbbrechen: () => void;
  onSpeichern: (d: { name: string; typ: OrtTyp }) => Promise<void>;
}) {
  const [name, setName] = useState(start.name);
  const [typ, setTyp] = useState<OrtTyp>(start.typ);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  useLayoutEffect(() => {
    if (offen) {
      setName(start.name);
      setTyp(start.typ);
      setFehler('');
    }
  }, [offen, start.name, start.typ]);
  const geaendert = useGeaendert(offen, [name, typ], [start.name, start.typ]);

  const speichern = async () => {
    if (!name.trim()) return;
    setLaeuft(true);
    try {
      await onSpeichern({ name: name.trim(), typ });
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <Dialog
      open={offen}
      onClose={onAbbrechen}
      geaendert={geaendert}
      title={titel}
      footer={
        <>
          <button type="button" className="small" onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" className="primary" disabled={!name.trim() || laeuft} onClick={speichern}>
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
          Name
          <input autoFocus value={name} maxLength={GRENZEN.name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Ortstyp
          <select value={typ} onChange={(e) => setTyp(e.target.value as OrtTyp)}>
            {ORT_TYPEN.map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        {hinweis && <p className="wk-dialog-hinweis">{hinweis}</p>}
        {fehler && <p className="wk-fehler">{fehler}</p>}
      </form>
    </Dialog>
  );
}

/** GM: reveal a place to a group, optionally under another name. */
export function AufdeckenDialog({
  offen,
  gruppe,
  ortName,
  onAbbrechen,
  onSpeichern,
}: {
  offen: boolean;
  gruppe: string;
  ortName: string;
  onAbbrechen: () => void;
  onSpeichern: (label: string) => Promise<void>;
}) {
  const [label, setLabel] = useState('');
  const [fehler, setFehler] = useState('');
  useLayoutEffect(() => {
    if (offen) {
      setLabel('');
      setFehler('');
    }
  }, [offen]);
  const geaendert = useGeaendert(offen, label);
  const speichern = async () => {
    try {
      await onSpeichern(label.trim());
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
    }
  };
  return (
    <Dialog
      open={offen}
      onClose={onAbbrechen}
      title={`Für ${gruppe} aufdecken`}
      geaendert={geaendert}
      footer={
        <>
          <button type="button" className="small" onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" className="primary" onClick={speichern}>Aufdecken</button>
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
          Name, unter dem die Gruppe den Ort kennt
          <input autoFocus value={label} maxLength={GRENZEN.name} placeholder={ortName} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <p className="wk-dialog-hinweis">Leer lassen, damit der echte Name „{ortName}“ angezeigt wird.</p>
        {fehler && <p className="wk-fehler">{fehler}</p>}
      </form>
    </Dialog>
  );
}

/** Editing an existing entry (also: adopting a group note, with its own title, hint and button). */
export function EintragDialog({
  offen,
  start,
  titel,
  hinweis,
  knopf,
  onAbbrechen,
  onSpeichern,
}: {
  offen: boolean;
  start: EintragDaten;
  titel?: string;
  hinweis?: string;
  knopf?: string;
  onAbbrechen: () => void;
  onSpeichern: (d: EintragDaten) => Promise<void>;
}) {
  const [d, setD] = useState(start);
  const [fehler, setFehler] = useState('');
  useLayoutEffect(() => {
    if (offen) {
      setD(start);
      setFehler('');
    }
    // start is a fresh object per render; the entry's fields are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen, start.kategorie, start.titel, start.text]);
  const geaendert = useGeaendert(offen, d, [start.kategorie, start.titel, start.text]);
  const leer = !d.titel.trim() && !d.text.trim();
  const speichern = async () => {
    if (leer) return;
    try {
      await onSpeichern({ kategorie: d.kategorie, titel: d.titel.trim(), text: d.text.trim() });
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
    }
  };
  return (
    <Dialog
      open={offen}
      onClose={onAbbrechen}
      title={titel ?? 'Eintrag bearbeiten'}
      geaendert={geaendert}
      footer={
        <>
          <button type="button" className="small" onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" className="primary" disabled={leer} onClick={speichern}>{knopf ?? 'Speichern'}</button>
        </>
      }
    >
      <div className="wk-formular">
        {hinweis && <p className="wk-dialog-hinweis">{hinweis}</p>}
        <label>
          Kategorie
          <select value={d.kategorie} onChange={(e) => setD({ ...d, kategorie: e.target.value as EintragKategorie })}>
            {EINTRAG_KATEGORIEN.map((k) => (
              <option key={k.key} value={k.key}>
                {k.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Titel
          <input autoFocus value={d.titel} maxLength={GRENZEN.titel} onChange={(e) => setD({ ...d, titel: e.target.value })} />
        </label>
        <label>
          Text
          <textarea rows={6} value={d.text} maxLength={GRENZEN.text} onChange={(e) => setD({ ...d, text: e.target.value })} />
        </label>
        {fehler && <p className="wk-fehler">{fehler}</p>}
      </div>
    </Dialog>
  );
}

/** Asks before a step that can't be undone; the lines say what will happen. */
export function BestaetigenDialog({
  offen,
  titel,
  zeilen,
  knopf,
  onAbbrechen,
  onBestaetigen,
}: {
  offen: boolean;
  titel: string;
  zeilen: string[];
  knopf: string;
  onAbbrechen: () => void;
  onBestaetigen: () => Promise<void>;
}) {
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  useLayoutEffect(() => {
    if (offen) {
      setLaeuft(false);
      setFehler('');
    }
  }, [offen]);
  const los = async () => {
    setLaeuft(true);
    setFehler('');
    try {
      await onBestaetigen();
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Das hat nicht geklappt.');
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <Dialog
      open={offen}
      onClose={onAbbrechen}
      title={titel}
      footer={
        <>
          <button type="button" className="small" onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" className="primary" disabled={laeuft} onClick={los}>{knopf}</button>
        </>
      }
    >
      <div className="wk-formular">
        {zeilen.map((z) => (
          <p key={z} className="wk-bestaetigen-zeile">{z}</p>
        ))}
        {fehler && <p className="wk-fehler">{fehler}</p>}
      </div>
    </Dialog>
  );
}

/** Create a map (the world map, or a map of a place) or replace its image. */
export function KartenbildDialog({
  offen,
  neueKarte,
  titel,
  startName = 'Weltkarte',
  hinweis,
  onAbbrechen,
  onHochladen,
}: {
  offen: boolean;
  neueKarte: boolean;
  titel?: string;
  startName?: string;
  hinweis?: string;
  onAbbrechen: () => void;
  onHochladen: (d: { name: string; datei: File }) => Promise<void>;
}) {
  const [name, setName] = useState(startName);
  const [datei, setDatei] = useState<File | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  useLayoutEffect(() => {
    if (offen) {
      setDatei(null);
      setFehler('');
      setName(startName);
    }
  }, [offen, startName]);
  const geaendert = useGeaendert(offen, [name, datei?.name], [startName]);
  const zuGross = !!datei && datei.size > KARTENBILD_MAX_MB * 1024 * 1024;
  const hochladen = async () => {
    if (!datei || zuGross) return;
    setLaeuft(true);
    setFehler('');
    try {
      await onHochladen({ name: name.trim() || startName, datei });
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Hochladen fehlgeschlagen.');
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <Dialog
      open={offen}
      onClose={laeuft ? () => {} : onAbbrechen}
      title={titel ?? (neueKarte ? 'Neue Karte anlegen' : 'Kartenbild ersetzen')}
      geaendert={geaendert && !laeuft}
      footer={
        <>
          <button type="button" className="small" disabled={laeuft} onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" className="primary" disabled={!datei || zuGross || laeuft} onClick={hochladen}>
            {laeuft ? 'Wird verarbeitet …' : 'Hochladen'}
          </button>
        </>
      }
    >
      <div className="wk-formular">
        {neueKarte && (
          <label>
            Name der Karte
            <input value={name} maxLength={GRENZEN.name} onChange={(e) => setName(e.target.value)} />
          </label>
        )}
        <label>
          Bilddatei (PNG, JPEG oder WebP, höchstens {KARTENBILD_MAX_MB} MB)
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setDatei(e.target.files?.[0] ?? null)} />
        </label>
        {hinweis && <p className="wk-dialog-hinweis">{hinweis}</p>}
        {!neueKarte && (
          <p className="wk-dialog-hinweis">
            Solange Orte gesetzt sind, muss das neue Bild dieselben Maße haben, sonst würden alle Orte verrutschen.
          </p>
        )}
        {zuGross && <p className="wk-fehler">Die Datei ist größer als {KARTENBILD_MAX_MB} MB.</p>}
        {laeuft && <p className="wk-dialog-hinweis">Das Bild wird in Kacheln zerlegt. Das dauert einige Sekunden.</p>}
        {fehler && <p className="wk-fehler">{fehler}</p>}
      </div>
    </Dialog>
  );
}

/** Scale calibration: the GM measured a line on the map and enters its real length. */
export function MassstabDialog({
  px,
  kmProPx,
  startEinheit = 'km',
  onAbbrechen,
  onSpeichern,
}: {
  /** Length of the measured line in image pixels; null = closed. */
  px: number | null;
  kmProPx: number | null;
  /** Maps of a place are measured in m, the world in km. */
  startEinheit?: 'km' | 'm';
  onAbbrechen: () => void;
  onSpeichern: (kmProPx: number) => Promise<void>;
}) {
  const [laenge, setLaenge] = useState('');
  const [einheit, setEinheit] = useState<'km' | 'm'>(startEinheit);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  useLayoutEffect(() => {
    if (px !== null) {
      setEinheit(startEinheit);
      const bisher = kmProPx ? px * kmProPx * (startEinheit === 'm' ? 1000 : 1) : null;
      setLaenge(bisher === null ? '' : String(Math.round(bisher)));
      setFehler('');
    }
  }, [px, kmProPx, startEinheit]);
  const geaendert = useGeaendert(px !== null, [laenge, einheit], [px, kmProPx, startEinheit]);
  const wert = Number(laenge.replace(',', '.')) / (einheit === 'm' ? 1000 : 1);
  const neu = px && laenge !== '' && Number.isFinite(wert) && wert > 0 ? wert / px : null;
  const zahl = (v: number) => v.toLocaleString('de-DE', { maximumSignificantDigits: 4 });
  const proPx = (kmWert: number) => (einheit === 'm' ? `${zahl(kmWert * 1000)} m` : `${zahl(kmWert)} km`);

  const speichern = async () => {
    if (neu === null) return;
    setLaeuft(true);
    try {
      await onSpeichern(neu);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <Dialog
      open={px !== null}
      onClose={onAbbrechen}
      title="Maßstab festlegen"
      geaendert={geaendert}
      footer={
        <>
          <button type="button" className="small" onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" className="primary" disabled={neu === null || laeuft} onClick={speichern}>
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
        <p className="wk-dialog-hinweis">Die gemessene Strecke ist {Math.round(px ?? 0).toLocaleString('de-DE')} Bildpunkte lang.</p>
        <div className="wk-feldzeile">
          <label>
            Echte Länge
            <input autoFocus inputMode="decimal" value={laenge} onChange={(e) => setLaenge(e.target.value)} />
          </label>
          <label>
            Einheit
            <select value={einheit} onChange={(e) => setEinheit(e.target.value as 'km' | 'm')}>
              <option value="km">km</option>
              <option value="m">m (Schritt)</option>
            </select>
          </label>
        </div>
        <p className="wk-dialog-hinweis">
          {neu !== null ? `Neuer Maßstab: ${proPx(neu)} pro Bildpunkt` : 'Die Länge muss über 0 liegen.'}
          {kmProPx ? ` (bisher ${proPx(kmProPx)})` : ''}
        </p>
        {fehler && <p className="wk-fehler">{fehler}</p>}
      </form>
    </Dialog>
  );
}

/** Rename a map. */
export function NameDialog({
  offen,
  titel,
  start,
  onAbbrechen,
  onSpeichern,
}: {
  offen: boolean;
  titel: string;
  start: string;
  onAbbrechen: () => void;
  onSpeichern: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(start);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  useLayoutEffect(() => {
    if (offen) {
      setName(start);
      setFehler('');
    }
  }, [offen, start]);
  const geaendert = useGeaendert(offen, name, [start]);
  const speichern = async () => {
    if (!name.trim()) return;
    setLaeuft(true);
    try {
      await onSpeichern(name.trim());
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <Dialog
      open={offen}
      onClose={onAbbrechen}
      geaendert={geaendert}
      title={titel}
      footer={
        <>
          <button type="button" className="small" onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" className="primary" disabled={!name.trim() || laeuft} onClick={speichern}>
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
          Name
          <input autoFocus value={name} maxLength={GRENZEN.name} onChange={(e) => setName(e.target.value)} />
        </label>
        {fehler && <p className="wk-fehler">{fehler}</p>}
      </form>
    </Dialog>
  );
}
