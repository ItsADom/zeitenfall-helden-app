import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { istSucheAus, itemOrt, sucheItems, type SucheAus } from '@shared/itemSuche';
import type { Item } from '@shared/items';
import { apiGet } from '../api';
import { useAuth } from '../App';
import { useKataloge } from '../live/kataloge';
import { pool } from '../live/teile';
import { useGeteilt } from '../live/useGeteilt';
import { BogenItemDialog } from './BogenItemDialog';
import { CharCtx, bogenKontext, useCharSheet, type CharSheetState } from './charSheet';
import { Dialog } from './Dialog';
import { POOL, poolKategorien, poolZiele, type GruppenPool } from './gruppenPool';
import type { SuchZiel } from './InventarSuche';
import type { MoveTarget } from './itemDialogs';
import { PoolItemDialog } from './PoolItemDialog';

const HOECHSTENS = 40;

interface Props {
  ziel: SuchZiel;
  /** The search itself is showing (not the item dialog that follows it). */
  offen: boolean;
  onZu: () => void;
  /** Closed and everything is saved: this component can go. */
  onFertig: () => void;
}

export default function InventarSucheFenster(props: Props) {
  return props.ziel.charId === null ? <Fenster {...props} sheet={null} groupId={props.ziel.groupId} /> : <MitCharakter {...props} charId={props.ziel.charId} />;
}

function MitCharakter({ charId, ...props }: Props & { charId: number }) {
  const sheet = useCharSheet(charId, undefined, undefined, true);
  // The home group, not the open room: only it has a shared inventory.
  return <Fenster {...props} sheet={sheet} groupId={sheet.info?.groupId ?? sheet.info?.companion?.groupId ?? null} />;
}

type Wahl = { quelle: 'charakter' | 'gruppe'; uid: string };

function Fenster({ offen, onZu, onFertig, sheet, groupId }: Props & { sheet: CharSheetState | null; groupId: number | null }) {
  const { user } = useAuth();
  const catalogs = useKataloge();
  const url = groupId === null ? null : `/api/groups/${groupId}`;
  const g = useGeteilt<GruppenPool & { group: { name: string } }>({
    schluessel: url,
    themen: groupId === null ? [] : [`gruppe:${groupId}`],
    laden: () => apiGet(url!),
  });
  const vorrat = pool<GruppenPool & { group: { name: string } }>(g, POOL, `${url}/items`);
  const ctx = sheet && bogenKontext(sheet);
  const eigene = ctx?.data.items ?? [];

  const [wahl, setWahl] = useState<Wahl | null>(null);

  // --- After the item dialog ---
  // Unlike a sheet, nothing here stays open that would finish a save or show
  // that it failed. So this waits for both before it goes away.
  const [ausstehend, setAusstehend] = useState(0);
  const [zugFehler, setZugFehler] = useState('');
  const zuege = useRef<Promise<void>[]>([]);
  const mitZug = (p: Promise<void>) => {
    const sicher = p.catch((e: unknown) => setZugFehler(e instanceof Error ? e.message : 'Verschieben fehlgeschlagen'));
    zuege.current.push(sicher);
    return sicher;
  };
  const dialogZu = () => {
    setWahl(null);
    setAusstehend((n) => n + 1);
    const laufende = zuege.current;
    zuege.current = [];
    void Promise.all([...laufende, sheet?.flush(), g.sichern()]).finally(() => setAusstehend((n) => n - 1));
  };
  const speicherFehler = [sheet?.status, g.status].flatMap((s) => (s?.art === 'fehler' ? [s.text] : []))[0];
  const fehler = zugFehler || speicherFehler || '';
  const laeuft = sheet?.status.art === 'laeuft' || g.status.art === 'laeuft';
  useEffect(() => {
    if (!offen && !wahl && ausstehend === 0 && !fehler && !laeuft) onFertig();
  });

  // Someone else removed the item while its dialog was open.
  const geladen = wahl?.quelle === 'charakter' ? ctx !== null : g.daten !== null;
  const weg = wahl !== null && geladen && !(wahl.quelle === 'charakter' ? eigene : vorrat.items).some((it) => it.uid === wahl.uid);
  useEffect(() => {
    if (weg) dialogZu();
  });

  const waehle = (w: Wahl) => {
    setZugFehler('');
    setWahl(w);
    onZu();
  };

  return (
    <>
      {offen && (
        <SuchDialog
          bereiche={[
            ...(sheet ? [{ quelle: 'charakter' as const, titel: sheet.info?.name ?? 'Charakter', items: eigene }] : []),
            ...(groupId !== null ? [{ quelle: 'gruppe' as const, titel: g.daten ? `Gruppeninventar (${g.daten.group.name})` : 'Gruppeninventar', items: vorrat.items, aus: g.daten?.sucheAus }] : []),
          ]}
          laedt={(sheet !== null && !ctx && (sheet.loading || sheet.access === 'edit')) || (groupId !== null && g.daten === null && !g.fehler)}
          fehler={sheet?.error || g.fehler || (sheet?.info && sheet.access !== 'edit' ? 'Dieser Charakter lässt sich nicht bearbeiten.' : '')}
          onWahl={waehle}
          onClose={onZu}
        />
      )}
      {ctx && (
        <CharCtx.Provider value={{ ...ctx, moveItem: (uid, ziel) => mitZug(ctx.moveItem(uid, ziel)) }}>
          <BogenItemDialog zustand={wahl?.quelle === 'charakter' ? { uid: wahl.uid } : null} onClose={dialogZu} />
        </CharCtx.Provider>
      )}
      {g.daten && catalogs && (
        <PoolItemDialog
          uid={wahl?.quelle === 'gruppe' ? wahl.uid : null}
          onClose={dialogZu}
          items={vorrat.items}
          categories={poolKategorien(g.daten)}
          houses={g.daten.houses}
          roomsByHaus={g.daten.roomsByHaus}
          talents={catalogs.talents}
          specialEnergies={catalogs.specialEnergies}
          isGm={user.isGm}
          moveTargets={poolZiele(g.daten)}
          onSave={vorrat.patch}
          onDuplicate={vorrat.duplicate}
          onDelete={vorrat.remove}
          onUseLadung={vorrat.useLadung}
          onMove={(uid: string, ziel: MoveTarget, patch: Partial<Item>) => void mitZug(vorrat.move(uid, ziel, patch))}
        />
      )}
      {!offen && !wahl && ausstehend === 0 && fehler &&
        createPortal(
          <div className="inv-suche-fehler" role="alert">
            <span>Die Änderung am Gegenstand wurde nicht gespeichert: {fehler}</span>
            {speicherFehler && (
              <button type="button" className="small" onClick={() => void Promise.all([sheet?.flush(), g.sichern()])}>
                Erneut versuchen
              </button>
            )}
            <button type="button" className="small" onClick={onFertig}>
              Schließen
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}

interface Bereich {
  quelle: Wahl['quelle'];
  titel: string;
  items: Item[];
  aus?: SucheAus[];
}

function SuchDialog({ bereiche, laedt, fehler, onWahl, onClose }: { bereiche: Bereich[]; laedt: boolean; fehler: string; onWahl: (w: Wahl) => void; onClose: () => void }) {
  const [eingabe, setEingabe] = useState('');
  const [aktiv, setAktiv] = useState(0);
  // Hidden rooms are shown for as long as the search stays open.
  const [zeigeAus, setZeigeAus] = useState(false);
  const id = useId();
  const liste = useRef<HTMLDivElement>(null);

  // `ab`: position of the group's first hit in the whole list.
  let gesamt = 0;
  let versteckt = 0;
  const gruppen = bereiche.map((b) => {
    const gefunden = sucheItems(b.items, eingabe);
    const alle = zeigeAus ? gefunden : gefunden.filter((it) => !istSucheAus(it, b.items, b.aus ?? []));
    versteckt += gefunden.length - alle.length;
    const treffer = alle.slice(0, HOECHSTENS);
    const ab = gesamt;
    gesamt += treffer.length;
    return { ...b, treffer, ab, weitere: alle.length - treffer.length };
  });
  const flach: Wahl[] = gruppen.flatMap((b) => b.treffer.map((it) => ({ quelle: b.quelle, uid: it.uid })));
  const markiert = Math.min(aktiv, flach.length - 1);

  useEffect(() => {
    liste.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [markiert, eingabe]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || flach.length === 0) return;
    const schritt = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (schritt !== 0) {
      e.preventDefault();
      setAktiv((markiert + schritt + flach.length) % flach.length);
    } else if (e.key === 'Enter') {
      e.preventDefault(); // or it would also press something in the item dialog
      onWahl(flach[markiert]);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Inventar durchsuchen"
      footer={
        <>
          <span className="dlg-foot-left muted inv-suche-tasten">↑ ↓ auswählen, Enter öffnet</span>
          <button type="button" className="small" onClick={onClose}>
            Schließen
          </button>
        </>
      }
    >
      <input
        className="inv-suche-feld"
        type="text"
        autoFocus
        autoComplete="off"
        value={eingabe}
        onChange={(e) => {
          setEingabe(e.target.value);
          setAktiv(0);
        }}
        onKeyDown={onKeyDown}
        placeholder="Name oder Kategorie"
        role="combobox"
        aria-label="Name oder Kategorie"
        aria-expanded={flach.length > 0}
        aria-controls={`${id}-liste`}
        aria-activedescendant={flach.length > 0 ? `${id}-${markiert}` : undefined}
      />
      {fehler && <p className="error">{fehler}</p>}
      <div className="inv-suche-liste" id={`${id}-liste`} role="listbox" aria-label="Gefundene Gegenstände" ref={liste}>
        {gruppen.map(
          (b) =>
            b.treffer.length > 0 && (
              <div key={b.quelle} role="group" aria-label={b.titel}>
                <div className="inv-suche-gruppe">{b.titel}</div>
                {b.treffer.map((it, i) => (
                  <button
                    key={it.uid}
                    id={`${id}-${b.ab + i}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={b.ab + i === markiert}
                    className="inv-suche-treffer"
                    onMouseMove={() => setAktiv(b.ab + i)}
                    onClick={() => onWahl({ quelle: b.quelle, uid: it.uid })}
                  >
                    <span className="inv-suche-name">
                      {it.name || 'Ohne Namen'}
                      {it.anzahl !== 1 && <span className="muted"> ×{it.anzahl}</span>}
                      {it.ladungMax > 0 && (
                        <span className="muted" title="Ladung">
                          {' '}
                          ⚡{it.ladungAktuell}/{it.ladungMax}
                        </span>
                      )}
                    </span>
                    <span className="inv-suche-ort muted">{[it.kategorie, itemOrt(it, b.items)].filter(Boolean).join(' · ')}</span>
                  </button>
                ))}
                {b.weitere > 0 && <p className="muted inv-suche-hinweis">{b.weitere} weitere Treffer. Ein genauerer Begriff grenzt sie ein.</p>}
              </div>
            ),
        )}
      </div>
      {versteckt > 0 && (
        <p className="muted inv-suche-hinweis">
          {versteckt} Treffer in ausgeblendeten Räumen{' '}
          <button type="button" className="small" onClick={() => setZeigeAus(true)}>
            Anzeigen
          </button>
        </p>
      )}
      {laedt ? (
        <p className="muted inv-suche-hinweis">Lade…</p>
      ) : (
        !fehler && flach.length === 0 && (
          <p className="muted inv-suche-hinweis">
            {eingabe.trim() !== '' ? (versteckt > 0 ? 'Sonst nichts gefunden.' : 'Nichts gefunden.') : `Durchsucht: ${bereiche.map((b) => b.titel).join(', ')}`}
          </p>
        )
      )}
    </Dialog>
  );
}
