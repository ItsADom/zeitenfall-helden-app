// Which groups a layer concerns (GM). Two ways in: under the lens one click
// per layer in the sidebar (WeitereEbenen brings a layer back), and in the
// layer's edit mode a dialog for all groups at once.
import { useLayoutEffect, useState } from 'react';
import { ebeneGilt, sichtbareFormenFuer } from 'shared';
import type { EbenenGeltung, KartenEbene } from 'shared';
import type { KartenGruppe } from './api';
import { Dialog } from '../components/Dialog';
import { useGeaendert } from '../components/useGeaendert';
import { BestaetigenDialog } from './Dialoge';

/** "3 Gebiete und 1 Linie": what the group would see at once; null = nothing. */
function sofortSichtbar(e: KartenEbene, gruppeId: number): { text: string; anzahl: number } | null {
  const formen = sichtbareFormenFuer(e, gruppeId);
  const f = formen.filter((x) => x.art === 'flaeche').length;
  const l = formen.length - f;
  const teile = [f && `${f} ${f === 1 ? 'Gebiet' : 'Gebiete'}`, l && `${l} ${l === 1 ? 'Linie' : 'Linien'}`].filter(Boolean);
  return teile.length ? { text: teile.join(' und '), anzahl: formen.length } : null;
}

/** Short note for a layer that doesn't concern every group; null = it does. */
export function geltungText(g: EbenenGeltung, gruppen: KartenGruppe[]): string | null {
  const namen = gruppen.filter((x) => g.ausnahmen.includes(x.id)).map((x) => x.name);
  if (g.alle) return namen.length ? `nicht für ${namen.join(', ')}` : null;
  return namen.length ? `nur für ${namen.join(', ')}` : 'für keine Gruppe';
}

/** Lens: the layers that don't concern the group in view, folded away below the list. */
export function WeitereEbenen({
  ebenen,
  gruppe,
  onHinzu,
}: {
  ebenen: KartenEbene[];
  gruppe: KartenGruppe;
  onHinzu: (ebeneId: number) => Promise<void>;
}) {
  const [offen, setOffen] = useState(false);
  const [frage, setFrage] = useState<KartenEbene | null>(null);
  if (!ebenen.length) return null;
  const sichtbar = frage && sofortSichtbar(frage, gruppe.id);
  return (
    <div className="wk-weitere-ebenen">
      <button type="button" className="wk-linkknopf" aria-expanded={offen} onClick={() => setOffen(!offen)}>
        {offen ? '▾' : '▸'} {ebenen.length === 1 ? '1 weitere Ebene' : `${ebenen.length} weitere Ebenen`}
      </button>
      {offen &&
        ebenen.map((e) => (
          <div key={e.id} className="wk-weitere-ebene">
            <span className="wk-ebene-name" title={e.name}>{e.name}</span>
            <button
              type="button"
              className="wk-mini wk-ebene-dazu"
              title={`Für ${gruppe.name} hinzufügen`}
              aria-label={`„${e.name}“ für ${gruppe.name} hinzufügen`}
              onClick={() => (sofortSichtbar(e, gruppe.id) ? setFrage(e) : void onHinzu(e.id))}
            >
              +
            </button>
          </div>
        ))}
      <BestaetigenDialog
        offen={frage !== null}
        titel="Ebene hinzufügen"
        zeilen={
          frage && sichtbar
            ? [`„${frage.name}“ gilt dann auch für ${gruppe.name}. ${sichtbar.text} ${sichtbar.anzahl === 1 ? 'wird' : 'werden'} für die Gruppe sofort sichtbar.`]
            : []
        }
        knopf="Hinzufügen"
        onAbbrechen={() => setFrage(null)}
        onBestaetigen={async () => {
          if (frage) await onHinzu(frage.id);
          setFrage(null);
        }}
      />
    </div>
  );
}

/** All groups at once: a tick per group, and whether later groups get the layer too. */
export function GeltungDialog({
  offen,
  ebene,
  gruppen,
  onAbbrechen,
  onSpeichern,
}: {
  offen: boolean;
  ebene: KartenEbene;
  gruppen: KartenGruppe[];
  onAbbrechen: () => void;
  onSpeichern: (g: EbenenGeltung) => Promise<void>;
}) {
  const gilt = ebene.gm?.gilt;
  const [an, setAn] = useState<ReadonlySet<number>>(new Set());
  const [kuenftige, setKuenftige] = useState(true);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  useLayoutEffect(() => {
    if (!offen || !gilt) return;
    setAn(new Set(gruppen.filter((g) => ebeneGilt(gilt, g.id)).map((g) => g.id)));
    setKuenftige(gilt.alle);
    setFehler('');
    // Only opening resets: a live reload must not undo ticks being made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen]);
  const geaendert = useGeaendert(offen, [[...an].sort((a, b) => a - b), kuenftige]);
  if (!gilt) return null;
  const speichern = async () => {
    setLaeuft(true);
    try {
      // Exceptions = the groups that differ from what later groups get.
      await onSpeichern({ alle: kuenftige, ausnahmen: gruppen.filter((g) => an.has(g.id) !== kuenftige).map((g) => g.id) });
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <Dialog
      open={offen}
      geaendert={geaendert}
      onClose={onAbbrechen}
      title={`„${ebene.name}“ gilt für`}
      footer={
        <>
          <button type="button" className="small" onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" className="primary" disabled={laeuft} onClick={() => void speichern()}>Speichern</button>
        </>
      }
    >
      <div className="wk-formular wk-geltung">
        <div className="wk-geltung-schnell">
          <button type="button" className="small" onClick={() => setAn(new Set(gruppen.map((g) => g.id)))}>Alle</button>
          <button type="button" className="small" onClick={() => setAn(new Set())}>Keine</button>
        </div>
        {gruppen.map((g) => {
          const neu = an.has(g.id) && !ebeneGilt(gilt, g.id) ? sofortSichtbar(ebene, g.id) : null;
          return (
            <label key={g.id} className="wk-geltung-zeile">
              <input
                type="checkbox"
                checked={an.has(g.id)}
                onChange={(e) => {
                  const s = new Set(an);
                  if (e.target.checked) s.add(g.id);
                  else s.delete(g.id);
                  setAn(s);
                }}
              />
              <span>
                {g.name}
                {neu && <small>{neu.text} sofort sichtbar</small>}
              </span>
            </label>
          );
        })}
        <label className="wk-geltung-zeile wk-geltung-kuenftige">
          <input type="checkbox" checked={kuenftige} onChange={(e) => setKuenftige(e.target.checked)} />
          <span>Auch für künftige Gruppen</span>
        </label>
        {fehler && <p className="wk-fehler">{fehler}</p>}
      </div>
    </Dialog>
  );
}
