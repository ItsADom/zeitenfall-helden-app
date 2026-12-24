import { Fragment, useState } from 'react';
import type { Item, ItemLocation } from '@shared/items';
import { containerFuellungAnzeige, itemGewicht, itemNotizGesamt, itemsInContainer, makeItem, mitPatch, reorderItems } from '@shared/items';
import { BogenItemDialog } from '../components/BogenItemDialog';
import type { BogenItemZustand } from '../components/BogenItemDialog';
import { CategoryManagerDialog } from '../components/CategoryManagerDialog';
import { AlwaysEditable, useDialogeOffen } from '../components/displayMode';
import { AddContainerDialog } from '../components/itemDialogs';
import { Field, NumInput } from '../components/inputs';
import { ItemTexteAnzeige } from '../components/ItemTexte';
import { CollapsedText } from '../components/notes';
import { SortierAuswahl, useItemSortierung } from '../components/itemSortierung';
import { usePersistedState } from '../components/persist';
import { TraglastPanel } from '../components/TraglastPanel';
import { useSearchHeight } from '../components/stickyChrome';
import { useChar } from '../pages/Character';

// Inventar (Cluster 5b): verfolgt nur, was IN Behältern steckt (plus einen losen
// Alt-Topf aus der Migration). Getragene Ausrüstung lebt im Ausrüstungs-Reiter.
// Innerhalb eines Behälters sind die Gegenstände nach Kategorie gruppiert (kleine
// Kopfzeile, keine Spalte); Ziehen zwischen den Kategorie-Gruppen ordnet um.
// Ziehen und die Anzahl wirken sofort, alles andere läuft über Dialoge: der
// Reiter kennt keinen Bearbeiten-Modus.

const kg = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 3 });

// Ladung (TODO.md "Potion charges"): direkt in der Liste sichtbar statt nur im
// Bearbeiten-Dialog — betrifft hier hauptsächlich Proviant/Tränke (Spieler-
// Feedback), aber generisch für jedes Item mit ladungMax > 0.
const ladungBadge = (it: Pick<Item, 'ladungMax' | 'ladungAktuell'>) =>
  it.ladungMax > 0 ? (
    <span
      className={`item-ladung${it.ladungAktuell / it.ladungMax <= 0.25 ? ' item-ladung--low' : ''}`}
      title="Ladung"
      style={{ marginLeft: 6 }}
    >
      ⚡{it.ladungAktuell}/{it.ladungMax}
    </span>
  ) : null;

interface DropTarget {
  location: ItemLocation;
  containerUid?: string;
  kategorie?: string; // gesetzt: Wurf ändert zusätzlich die Kategorie
}
const dropKey = (t: DropTarget) => `${t.location}:${t.containerUid ?? ''}:${t.kategorie ?? ' '}`;

// Kategorien einer Gegenstandsliste in Anzeigereihenfolge (alphabetisch, „ohne" zuletzt).
function catsOf(list: Item[]): string[] {
  const set = new Set(list.map((it) => it.kategorie));
  const named = [...set].filter(Boolean).sort((a, b) => a.localeCompare(b, 'de'));
  return set.has('') ? [...named, ''] : named;
}

export default function InventarTab() {
  const { data, update, reload, charId } = useChar();
  const kannAnlegen = useDialogeOffen();
  const items = data.items;
  const byUid = new Map(items.map((it) => [it.uid, it]));
  const [over, setOver] = useState<string | null>(null);
  const [addContainerOpen, setAddContainerOpen] = useState(false);
  const [catDialogOpen, setCatDialogOpen] = useState(false);
  const [itemDlg, setItemDlg] = useState<BogenItemZustand>(null);
  const [collapsed, setCollapsed] = usePersistedState<string[]>('inv:collapsed', []);
  const sortierung = useItemSortierung('inv:sort');
  const isColl = (k: string) => collapsed.includes(k);
  const toggleColl = (k: string) => setCollapsed((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  // Suche (Spieler-Feedback, große Gruppeninventare): dasselbe Muster wie
  // Talente.tsx — sticky Suchleiste, klebende Höhe gemessen, Groß-/Kleinschreibung
  // egal. Ein Treffer im Behälter- oder Kategorie-Namen öffnet die Suche
  // trotzdem NICHT dessen Kollaps-Zustand dauerhaft, nur solange gesucht wird.
  const [search, setSearch] = useState('');
  const searchRef = useSearchHeight();
  const q = search.trim().toLowerCase();
  const matches = (it: Item) => it.name.toLowerCase().includes(q) || itemNotizGesamt(it).toLowerCase().includes(q);
  const setItems = (next: Item[]) => update('items', next);
  const patchItem = (uid: string, patch: Partial<Item>) => setItems(mitPatch(items, uid, patch));
  const ancestors = (uid: string): Set<string> => {
    const seen = new Set<string>();
    let cur = byUid.get(uid);
    while (cur && cur.location === 'behaelter' && cur.containerUid) {
      if (seen.has(cur.containerUid)) break;
      seen.add(cur.containerUid);
      cur = byUid.get(cur.containerUid);
    }
    return seen;
  };
  // beforeUid gesetzt: reines Umsortieren INNERHALB der Zielgruppe (siehe
  // reorderItems) — das gezogene Item landet direkt vor beforeUid, statt nur
  // irgendwo in der Kategorie/dem Behälter. Wird ausschließlich von row() als
  // Wurf-Ziel auf sich selbst benutzt (moveToRow unten).
  const moveTo = (uid: string, t: DropTarget, beforeUid?: string) => {
    if (t.location === 'behaelter' && t.containerUid) {
      if (t.containerUid === uid || ancestors(t.containerUid).has(uid)) return;
    }
    const patch: Partial<Item> = { location: t.location, zone: '', containerUid: t.location === 'behaelter' ? t.containerUid ?? '' : '' };
    if (t.kategorie !== undefined) patch.kategorie = t.kategorie;
    const base = beforeUid ? reorderItems(items, uid, beforeUid) : items;
    setItems(base.map((it) => (it.uid === uid ? { ...it, ...patch } : it)));
  };

  const isOver = (t: DropTarget, beforeUid?: string) => over === dropKey(t) + (beforeUid ? `::vor:${beforeUid}` : '');
  // Ziehen funktioniert auch im Nur-Lesen-Modus. stopPropagation: der innerste
  // Bereich (Zeile/Kategorie) gewinnt, nicht der Behälter darum herum.
  const dropHandlers = (t: DropTarget, beforeUid?: string) => {
    const key = dropKey(t) + (beforeUid ? `::vor:${beforeUid}` : '');
    return {
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (over !== key) setOver(key);
      },
      onDragLeave: () => setOver((o) => (o === key ? null : o)),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(null);
        const uid = e.dataTransfer.getData('text/plain');
        if (uid) moveTo(uid, t, beforeUid);
      },
    };
  };
  const dropProps = (t: DropTarget) => ({ className: `drop-zone${isOver(t) ? ' over' : ''}`, ...dropHandlers(t) });

  const storageConts = items.filter((it) => it.istBehaelter && it.containerArt === 'storage');
  const loose = items.filter((it) => it.location === 'inventar' && !it.istBehaelter);
  const colgroup = (
    <colgroup>
      <col style={{ width: 28 }} />
      <col style={{ width: '22em' }} />
      <col style={{ width: 72 }} />
      <col style={{ width: 78 }} />
      <col style={{ width: 78 }} />
      <col />
    </colgroup>
  );
  const cols = 6;

  // Eine Gegenstandszeile. `target` macht die Zeile zum Wurf-Ziel (ihre Kategorie
  // + ihr Behälter), sodass ein Wurf auf eine Zeile in die passende Gruppe geht.
  // Die Zeile selbst öffnet per Klick den Bearbeiten-Dialog (Name, Gewicht, RS,
  // Haltbarkeit, Behälter, Notiz, Boni, Duplizieren, Löschen) — auch im
  // Nur-Lesen-Modus, wie Ziehen und Anzahl. Nur die Anzahl bleibt in der Zeile
  // selbst editierbar (stoppt die Ausbreitung, damit ein Klick hinein nicht den
  // Dialog öffnet); der Ziehgriff stoppt sie ebenfalls, damit ein bloßer Klick
  // darauf nicht versehentlich den Dialog aufreißt.
  // `vor`: drop in front of this row; not while sorted, the own order isn't visible then.
  const row = (it: Item, target: DropTarget, vor?: string) => (
    <tr
      key={it.uid}
      className={`inv-row${vor && isOver(target, vor) ? ' inv-row-drop-before' : ''}`}
      title="Klicken für Details — Bearbeiten, Duplizieren, Löschen"
      onClick={() => setItemDlg({ uid: it.uid })}
      {...dropHandlers(target, vor)}
    >
      <td className="grip-cell" onClick={(e) => e.stopPropagation()}>
        <span
          className="row-grip"
          draggable
          title="Ziehen zum Verschieben (Kategorie / Behälter / Zu Ausrüstung)"
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', it.uid);
          }}
        >
          ⠿
        </span>
      </td>
      <td>
        <span className="static-value static-text">
          {it.name || ' '}
          {ladungBadge(it)}
        </span>
      </td>
      <td className="num" onClick={(e) => e.stopPropagation()}>
        <AlwaysEditable>
          <NumInput value={it.anzahl} min={0} onChange={(v) => patchItem(it.uid, { anzahl: v })} />
        </AlwaysEditable>
      </td>
      <td className="num">
        <span className="static-value static-num">{it.gewicht}</span>
      </td>
      <td className="computed">{kg(itemGewicht(it))}</td>
      <td>
        <CollapsedText text={it.notiz} className="static-value static-text" />
        <ItemTexteAnzeige texte={it.texte} />
      </td>
    </tr>
  );

  // Kategorie-Gruppen einer Liste als Tabellenzeilen (kleine Kopfzeile je Gruppe,
  // die zugleich Wurf-Ziel für das Umkategorisieren ist). Die Kopfzeile klappt
  // ihre Gruppe ein/aus — wie die Behälter selbst, über denselben persistierten
  // Speicher (Schlüssel je Behälter + Kategorie, damit gleichnamige Kategorien in
  // verschiedenen Behältern unabhängig bleiben). Eingeklappt bleibt die Kopfzeile
  // sichtbar und weiter Wurf-Ziel, nur die Gegenstandszeilen entfallen.
  const groupedRows = (list: Item[], base: DropTarget) => {
    const keyBase = base.containerUid || '__loose';
    return catsOf(list).map((cat) => {
      const rows = sortierung.sortiert(keyBase, list.filter((it) => it.kategorie === cat));
      const sum = rows.reduce((s, it) => s + itemGewicht(it), 0);
      const target: DropTarget = { ...base, kategorie: cat };
      const catKey = `cat:${keyBase}:${cat}`;
      const open = q !== '' || !isColl(catKey);
      return (
        <Fragment key={cat || '__none'}>
          <tr className={`subtle-head cat-head-row${isOver(target) ? ' drop-into' : ''}`} {...dropHandlers(target)}>
            <td colSpan={cols}>
              <button
                type="button"
                className="cat-toggle"
                aria-expanded={open}
                onClick={() => toggleColl(catKey)}
                title={open ? 'Kategorie einklappen' : 'Kategorie ausklappen'}
              >
                <span className="cat-chev" aria-hidden>{open ? '▾' : '▸'}</span>
                <span className="sticky-label">
                  {cat || 'Ohne Kategorie'} <span className="muted">· {rows.length} · {kg(sum)} kg</span>
                </span>
              </button>
            </td>
          </tr>
          {open && rows.map((it) => row(it, target, sortierung.art(keyBase) === '' ? it.uid : undefined))}
        </Fragment>
      );
    });
  };

  const looseFiltered = q ? loose.filter(matches) : loose;
  const contVisible = (c: Item) => q === '' || matches(c) || itemsInContainer(items, c.uid).some(matches);
  const visibleConts = q ? storageConts.filter(contVisible) : storageConts;
  const nothingFound = q !== '' && visibleConts.length === 0 && looseFiltered.length === 0;

  return (
    <>
      <div className="talent-search" ref={searchRef}>
        <Field label="Gegenstand suchen" className="notch-search" active={search !== ''}>
          <input type="text" placeholder="Name, Notiz…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </Field>
        {search && (
          <button className="small" onClick={() => setSearch('')} title="Suche zurücksetzen">
            ✕
          </button>
        )}
      </div>
      <TraglastPanel />

      {/* Zu Ausrüstung — auch im Nur-Lesen-Modus (Ziehen ist erlaubt). Klebt oben
          (siehe .inv-equip-drop): sonst ist die Ablage außer Sicht, sobald man
          einen Gegenstand tief unten aus einem Behälter zieht — nativer DnD
          scrollt nicht mit, und man müsste zum Erreichen herauszoomen. */}
      <div className="panel inv-equip-drop">
        <div {...dropProps({ location: 'bench' })}>
          <span className="zone-empty">
            ⇐ Zu Ausrüstung — Gegenstand hierher ziehen; er landet unter „Nicht getragen" im Ausrüstungs-Reiter.
          </span>
        </div>
      </div>

      {kannAnlegen && (
        <div className="panel inv-toolbar">
          <button className="small" onClick={() => setAddContainerOpen(true)}>
            + Behälter
          </button>
          <button className="small" onClick={() => setCatDialogOpen(true)}>
            Kategorien verwalten
          </button>
        </div>
      )}
      <CategoryManagerDialog
        open={catDialogOpen}
        onClose={() => setCatDialogOpen(false)}
        endpoint={`/api/characters/${charId}/item-categories/manage`}
        onSaved={() => void reload()}
      />

      {q === '' && storageConts.length === 0 && loose.length === 0 && (
        <p className="muted">
          Noch nichts verstaut.{kannAnlegen && ' Über „+ Behälter“ lässt sich ein Behälter für Gegenstände anlegen.'}
        </p>
      )}
      {nothingFound && <p className="muted">Kein Gegenstand gefunden.</p>}

      {visibleConts.map((c) => {
        const inside = itemsInContainer(items, c.uid);
        const insideFiltered = q ? inside.filter(matches) : inside;
        // Gegen das Fassungsvermögen zählt bei Gewicht-Behältern das effektive
        // (reduzierte) Gewicht, bei Stück-Behältern die Stückzahl des Inhalts.
        const stueck = c.kapazitaetArt === 'stueck';
        const fuell = containerFuellungAnzeige(items, c);
        const voll = c.kapazitaet > 0 && fuell > c.kapazitaet;
        const open = q !== '' || !isColl(c.uid);
        const base: DropTarget = { location: 'behaelter', containerUid: c.uid };
        return (
          <div className={`panel${isOver(base) ? ' drop-over' : ''}`} key={c.uid} {...dropHandlers(base)}>
            <h3
              className="collapsible"
              role="button"
              tabIndex={0}
              onClick={() => toggleColl(c.uid)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleColl(c.uid);
                }
              }}
              title={open ? 'Behälter einklappen' : 'Behälter ausklappen'}
            >
              <span className="panel-title"> {c.name || '(ohne Name)'}</span>
              <span className={`panel-info${voll ? ' over' : ''}`}>
                {inside.length} · {stueck ? fuell : kg(fuell)}
                {c.kapazitaet > 0 ? ` / ${stueck ? c.kapazitaet : kg(c.kapazitaet)}` : ''} {stueck ? 'Stück' : 'kg'}
                {!stueck && c.gewichtsreduktion > 0 && ` · ${c.gewichtsreduktion}% Reduktion`}
              </span>
              <span className="head-rule" aria-hidden />
              <span className="panel-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                {open && <SortierAuswahl behaelter={c.uid} name={c.name} sortierung={sortierung} />}
                {kannAnlegen && (
                  <button type="button" className="small" onClick={() => setItemDlg({ uid: c.uid })}>
                    Bearbeiten
                  </button>
                )}
              </span>
              <span className="chev" aria-hidden>{open ? '▾' : '▸'}</span>
            </h3>
            {open && (
              <>
                <div className="table-wrap">
                  <table className="sheet inv-table">
                    {colgroup}
                    <tbody>
                      {insideFiltered.length === 0 && (
                        <tr>
                          <td colSpan={cols} className="muted">
                            {q !== '' ? 'Kein Treffer in diesem Behälter' : `Leer — Gegenstände hierher ziehen${kannAnlegen ? ' oder unten hinzufügen' : ''}`}
                          </td>
                        </tr>
                      )}
                      {groupedRows(insideFiltered, base)}
                    </tbody>
                  </table>
                </div>
                {kannAnlegen && (
                  <div className="inv-add-trigger">
                    <button className="small" onClick={() => setItemDlg({ neu: { location: 'behaelter', containerUid: c.uid } })}>
                      + Gegenstand
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}

      {looseFiltered.length > 0 && (
        <div className="panel">
          <h3
            className="collapsible"
            role="button"
            tabIndex={0}
            onClick={() => toggleColl('__loose')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleColl('__loose');
              }
            }}
            title={isColl('__loose') ? 'Ausklappen' : 'Einklappen'}
          >
            <span className="panel-title">Nicht in einem Behälter</span>
            <span className="panel-info">
              Alt-Bestand und frisch zugeschobene Gegenstände — in einen Behälter ziehen oder zu Ausrüstung
            </span>
            <span className="head-rule" aria-hidden />
            {(q !== '' || !isColl('__loose')) && (
              <span className="panel-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <SortierAuswahl behaelter="__loose" name="Nicht in einem Behälter" sortierung={sortierung} />
              </span>
            )}
            <span className="chev" aria-hidden>{q !== '' || !isColl('__loose') ? '▾' : '▸'}</span>
          </h3>
          {(q !== '' || !isColl('__loose')) && (
            <div className="table-wrap">
              <table className="sheet inv-table">
                {colgroup}
                <tbody>{groupedRows(looseFiltered, { location: 'inventar' })}</tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <AddContainerDialog
        open={addContainerOpen}
        onClose={() => setAddContainerOpen(false)}
        onAdd={(fields) => setItems([...items, makeItem(fields)])}
      />
      <BogenItemDialog zustand={itemDlg} onClose={() => setItemDlg(null)} />
    </>
  );
}
