// The legend of a layer in edit mode (phase 4, step 5, GM): rename, recolour,
// reorder and delete entries, and rename or delete the layer itself. The
// legend is shared by every timeline, so nothing here depends on the lens.
// Deleting an entry is a soft delete: its shapes read as unassigned.
import { useEffect, useRef, useState } from 'react';
import type { KartenEbene } from 'shared';
import type { KartenGruppe } from './api';
import { aendereEbene, aendereLegende, loescheEbene, loescheLegende, ordneLegende, setzeEbenenGeltung } from './api';
import { BestaetigenDialog, NameDialog } from './Dialoge';
import { GeltungDialog } from './EbeneGeltung';

/** A colour well that saves once the colour has settled, not on every drag step. */
function FarbFeld({ farbe, name, onWahl }: { farbe: string; name: string; onWahl: (f: string) => void }) {
  const [wert, setWert] = useState(farbe);
  const zuletzt = useRef(farbe);
  useEffect(() => {
    setWert(farbe);
    zuletzt.current = farbe;
  }, [farbe]);
  useEffect(() => {
    if (wert === zuletzt.current) return;
    const t = window.setTimeout(() => {
      zuletzt.current = wert;
      onWahl(wert);
    }, 400);
    return () => window.clearTimeout(t);
  }, [wert, onWahl]);
  return (
    <input
      type="color"
      className="wk-farbfeld-wahl"
      value={wert}
      aria-label={`Farbe von „${name}“`}
      onChange={(e) => setWert(e.target.value)}
    />
  );
}

function NamensFeld({ name, onName }: { name: string; onName: (n: string) => void }) {
  const [wert, setWert] = useState(name);
  useEffect(() => setWert(name), [name]);
  const fertig = () => {
    const neu = wert.trim();
    if (!neu) setWert(name);
    else if (neu !== name) onName(neu);
  };
  return (
    <input
      className="wk-legende-namefeld"
      value={wert}
      maxLength={120}
      aria-label="Name des Eintrags"
      onChange={(e) => setWert(e.target.value)}
      onBlur={fertig}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setWert(name);
          e.stopPropagation();
        }
      }}
    />
  );
}

export function LegendenEditor({
  ebene,
  gruppen,
  onErsetzt,
  onGeloescht,
  onFehler,
}: {
  ebene: KartenEbene;
  gruppen: KartenGruppe[];
  onErsetzt: (e: KartenEbene) => void;
  onGeloescht: () => void;
  onFehler: (text: string) => void;
}) {
  const [umbenennen, setUmbenennen] = useState(false);
  const [ebeneWeg, setEbeneWeg] = useState(false);
  const [geltung, setGeltung] = useState(false);
  const [eintragWeg, setEintragWeg] = useState<number | null>(null);
  const los = async (aufruf: () => Promise<KartenEbene>) => {
    try {
      onErsetzt(await aufruf());
    } catch (e) {
      onFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
    }
  };
  const ids = ebene.legende.map((l) => l.id);
  const schieben = (i: number, um: -1 | 1) => {
    const neu = [...ids];
    [neu[i], neu[i + um]] = [neu[i + um], neu[i]];
    void los(() => ordneLegende(ebene.id, neu));
  };
  const weg = ebene.legende.find((l) => l.id === eintragWeg);
  // Shapes using the entry in the canon or in any timeline.
  const wegAnzahl = weg
    ? ebene.formen.filter((f) => f.legendeId === weg.id || f.gm?.zeilen.some((z) => z.legendeId === weg.id)).length
    : 0;

  return (
    <div className="wk-legenden-editor">
      <div className="wk-legenden-editor-ebene">
        <button type="button" className="wk-linkknopf" onClick={() => setUmbenennen(true)}>
          Umbenennen
        </button>
        <button type="button" className="wk-linkknopf" onClick={() => setGeltung(true)}>
          Gilt für …
        </button>
        <button type="button" className="wk-linkknopf wk-linkknopf--gefahr" onClick={() => setEbeneWeg(true)}>
          Ebene löschen
        </button>
      </div>
      {ebene.legende.length === 0 && <p className="wk-dialog-hinweis">Noch keine Einträge. Neue entstehen beim Zeichnen oder Bearbeiten einer Form.</p>}
      {ebene.legende.map((l, i) => (
        <div key={l.id} className="wk-legenden-editor-zeile">
          <FarbFeld farbe={l.farbe} name={l.name} onWahl={(farbe) => void los(() => aendereLegende(l.id, { farbe }))} />
          <NamensFeld name={l.name} onName={(name) => void los(() => aendereLegende(l.id, { name }))} />
          <button type="button" className="wk-mini" title="Nach oben" aria-label={`„${l.name}“ nach oben`} disabled={i === 0} onClick={() => schieben(i, -1)}>
            ↑
          </button>
          <button
            type="button"
            className="wk-mini"
            title="Nach unten"
            aria-label={`„${l.name}“ nach unten`}
            disabled={i === ebene.legende.length - 1}
            onClick={() => schieben(i, 1)}
          >
            ↓
          </button>
          <button type="button" className="wk-mini" title="Löschen" aria-label={`„${l.name}“ löschen`} onClick={() => setEintragWeg(l.id)}>
            ×
          </button>
        </div>
      ))}
      <NameDialog
        offen={umbenennen}
        titel="Ebene umbenennen"
        start={ebene.name}
        onAbbrechen={() => setUmbenennen(false)}
        onSpeichern={async (name) => {
          onErsetzt(await aendereEbene(ebene.id, name));
          setUmbenennen(false);
        }}
      />
      <GeltungDialog
        offen={geltung}
        ebene={ebene}
        gruppen={gruppen}
        onAbbrechen={() => setGeltung(false)}
        onSpeichern={async (g) => {
          onErsetzt(await setzeEbenenGeltung(ebene.id, g));
          setGeltung(false);
        }}
      />
      <BestaetigenDialog
        offen={ebeneWeg}
        titel="Ebene löschen"
        zeilen={[
          ebene.formen.length === 0
            ? `„${ebene.name}“ wird gelöscht.`
            : `„${ebene.name}“ wird mit ${ebene.formen.length === 1 ? 'ihrer Form' : `allen ${ebene.formen.length} Formen`} gelöscht, in allen Zeitlinien.`,
        ]}
        knopf="Löschen"
        onAbbrechen={() => setEbeneWeg(false)}
        onBestaetigen={async () => {
          await loescheEbene(ebene.id);
          setEbeneWeg(false);
          onGeloescht();
        }}
      />
      <BestaetigenDialog
        offen={weg !== undefined}
        titel="Eintrag löschen"
        zeilen={
          weg
            ? [
                wegAnzahl > 0
                  ? `„${weg.name}“ verschwindet aus der Legende. ${wegAnzahl === 1 ? 'Eine Form ist' : `${wegAnzahl} Formen sind`} danach ohne Zuordnung.`
                  : `„${weg.name}“ verschwindet aus der Legende.`,
              ]
            : []
        }
        knopf="Löschen"
        onAbbrechen={() => setEintragWeg(null)}
        onBestaetigen={async () => {
          if (weg) onErsetzt(await loescheLegende(weg.id));
          setEintragWeg(null);
        }}
      />
    </div>
  );
}
