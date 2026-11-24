import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Attributes } from '@shared/types';
import type { DynTab } from '@shared/dynamicSections';
import type { Item } from '@shared/items';
import { duplicateItem, makeItem, reorderItems, verwendeLadung } from '@shared/items';
import type { CoinPouch } from '@shared/currency';
import type { MoveTarget } from '../components/itemDialogs';
import { apiDelete, apiGet, apiPost, apiPut } from '../api';
import { useAuth } from '../App';
import { applyCategoryCascade, CategoryManagerDialog } from '../components/CategoryManagerDialog';
import CharacterCard from '../components/CharacterCard';
import type { Catalogs } from '../components/charSheet';
import { Dialog } from '../components/Dialog';
import { DisplayModeProvider } from '../components/displayMode';
import { GeldPanel } from '../components/GeldPanel';
import { applyHouseCascade, HouseManagerDialog } from '../components/HouseManagerDialog';
import PoolInventory from '../components/PoolInventory';
import { useGroupPouch } from '../components/useGroupPouch';
import { Portrait } from '../components/Portrait';
import { useTabsHeight } from '../components/stickyChrome';
import { usePoolItems } from '../components/usePoolItems';
import ContentTabView from '../tabs/Sektionen';

// Item movement log (TODO.md, 2026-09-03): GM-only audit trail of every
// cross-owner move touching this group's pool — logged server-side by
// moveItem, this dialog just reads it back. Same lazy-load-on-open shape as
// AbilityLookupDialog (GroupOverview.tsx): reused nowhere else, so it lives
// right next to its one caller instead of its own file.
interface ItemMoveLogEntry {
  id: number;
  ts: number;
  itemName: string;
  anzahl: number;
  fromLabel: string;
  toLabel: string;
  actingUser: string;
}

const zeitText = (ts: number) =>
  new Date(ts).toLocaleString('de-DE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function ItemMoveLogDialog({ groupId, onClose }: { groupId: number; onClose: () => void }) {
  const [entries, setEntries] = useState<ItemMoveLogEntry[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setEntries(null);
    setError('');
    apiGet<{ entries: ItemMoveLogEntry[] }>(`/api/groups/${groupId}/item-move-log`)
      .then((d) => setEntries(d.entries))
      .catch((e) => setError(e instanceof Error ? e.message : 'Fehler beim Laden.'));
  }, [groupId]);

  return (
    <Dialog
      open
      onClose={onClose}
      title="Verlauf: Gruppeninventar"
      wide
      footer={
        <button className="small" onClick={onClose}>
          Schließen
        </button>
      }
    >
      {error && <p className="error">{error}</p>}
      {!error && !entries && <p className="muted">Lade…</p>}
      {entries && entries.length === 0 && <p className="muted">Noch keine Bewegungen protokolliert.</p>}
      {entries && entries.length > 0 && (
        // Dieselbe scroll-box-Falle wie bei AbilityLookupDialog: `.table-wrap
        // scroll-box` allein macht die Box noch nicht scrollend, erst
        // maxHeight+overflowY zusammen mit der Klasse ergeben einen sticky
        // thead, der wirklich zur eigenen Box statt zum Dialog gehört.
        <div className="table-wrap scroll-box" style={{ maxHeight: '60vh', overflowY: 'auto' }}>
          <table className="sheet">
            <thead>
              <tr>
                <th>Zeitpunkt</th>
                <th>Gegenstand</th>
                <th>Anzahl</th>
                <th>Von</th>
                <th>Nach</th>
                <th>Wer</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="muted">{zeitText(e.ts)}</td>
                  <td>{e.itemName}</td>
                  <td className="num">{e.anzahl}</td>
                  <td>{e.fromLabel}</td>
                  <td>{e.toLabel}</td>
                  <td className="muted">{e.actingUser}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}

interface GroupData {
  group: { id: number; name: string; portrait: boolean; isTemp: boolean };
  members: { id: number; username: string; displayName: string }[];
  characters: { id: number; name: string; displayName?: string; ownerName: string; access: 'edit' | 'summary' | null; portrait: boolean }[];
  tabs: DynTab[];
  itemPool: Item[];
  itemCategories: string[];
  houses: string[];
  /** name -> group_houses.id (stable), what a house's image gallery hangs off. */
  houseIds: Record<string, number>;
  roomsByHaus: Record<string, string[]>;
  pouch: CoinPouch | null;
}

// Stabiler Platzhalter, bis data.pouch geladen ist (data ist anfangs null) —
// useGroupPouch braucht eine echte Referenz, siehe NO_ITEMS oben für denselben
// Grund (kein neues Objekt bei jedem Render, sonst Endlosschleife im Effekt).
const EMPTY_POUCH: CoinPouch = { id: 0, name: 'Gruppenkasse', systemId: null, kapazitaet: 0, coins: {}, bank: false };

// Gruppeninhalte haben keine Attribute — Probe-Spalten gibt es hier nicht,
// der Wert wird nur gebraucht, weil die Sektions-Ansicht ihn erwartet.
const NO_ATTRIBUTES = {} as Attributes;
// Fester, nicht löschbarer Reiter in derselben Leiste wie die frei angelegten
// „Gemeinsames"-Tabs — dasselbe Muster wie „Heldenbrief" auf dem Charakterbogen
// (FIXED_TAB_KEYS in shared/src/tabOrder.ts), nur ohne die dortige Reihenfolge-
// Persistenz: ein einzelner fester Reiter braucht kein eigenes Sortiersystem,
// er steht einfach immer zuerst.
const POOL_TAB_KEY = 'Gruppeninventar';
// Stabile Referenz für "noch nicht geladen" — `data?.itemPool ?? []` würde bei
// jedem Render, solange data noch null ist, ein NEUES Array anlegen; usePoolItems'
// Effekt hängt an genau dieser Referenz und würde dadurch in einer Endlosschleife
// (setState im Effekt ändert die Prop-Referenz nie, aber der Fallback hier schon)
// immer wieder feuern ("Maximum update depth exceeded").
const NO_ITEMS: Item[] = [];

export default function GroupPage() {
  const { user } = useAuth();
  const { id } = useParams();
  // Die Reiterleiste klebt oben — was darunter ebenfalls klebt (die
  // Tabellenköpfe in den Sektionen), braucht ihre GEMESSENE Höhe. Ohne diese
  // Referenz blieb `--tabs-h` hier ungesetzt, und die Tabellenköpfe rechneten
  // mit dem Ersatzwert 45px: richtig bei einer Reihe Reiter, um eine ganze
  // Zeile daneben, sobald sie umbrechen.
  const tabsRef = useTabsHeight();
  const groupId = Number(id);
  const [data, setData] = useState<GroupData | null>(null);
  const [error, setError] = useState('');
  const [activeKey, setActiveKey] = useState<string>(POOL_TAB_KEY);
  // Nur-Lesen ist der Normalfall für das Gruppeninventar, wie beim Charakterbogen —
  // absichtlich NICHT gemerkt, jedes Öffnen fängt wieder geschützt an.
  const [poolEditing, setPoolEditing] = useState(false);
  const [catDialogOpen, setCatDialogOpen] = useState(false);
  const [houseDialogOpen, setHouseDialogOpen] = useState(false);
  const [moveLogOpen, setMoveLogOpen] = useState(false);
  // Geht in den React-Key des aktiven Tabs ein; bei stiller Aktualisierung
  // hochgezählt, damit ContentTabView (hält Zeilen in eigenem State) die
  // frischen Serverdaten übernimmt.
  const [reloadTick, setReloadTick] = useState(0);
  const dynDirty = useRef(false); // aktiver Tab hat ungespeicherte Zeilen?

  // Gruppen-Inventar (Shared Inventories):
  // talents/specialEnergies fürs Boni-Feld im Item-Dialog — die Gruppenseite
  // hat, anders als der Charakterbogen, keinen eigenen Katalog-Ladepfad, daher
  // hier direkt der generische /api/catalogs-Weg.
  const [catalogs, setCatalogs] = useState<Pick<Catalogs, 'talents' | 'specialEnergies' | 'currencies'> | null>(null);
  useEffect(() => {
    apiGet<Catalogs>('/api/catalogs').then((c) =>
      setCatalogs({ talents: c.talents, specialEnergies: c.specialEnergies, currencies: c.currencies }),
    );
  }, []);
  const { items: itemPool, setItems: setItemPool, replace: replaceItemPool } = usePoolItems(
    `/api/groups/${groupId}/items`,
    data?.itemPool ?? NO_ITEMS,
    // Ein beim Speichern neu angelegtes Haus/Raum steht in der Antwort.
    (res) => {
      const r = res as { houses?: string[]; houseIds?: Record<string, number>; roomsByHaus?: Record<string, string[]> };
      if (r.houses && r.houseIds && r.roomsByHaus) {
        setData((d) => (d ? { ...d, houses: r.houses!, houseIds: r.houseIds!, roomsByHaus: r.roomsByHaus! } : d));
      }
    },
  );
  const { pouch, setPouch } = useGroupPouch(`/api/groups/${groupId}/pouch`, data?.pouch ?? EMPTY_POUCH);

  // Lädt die Gruppe. quiet=true: stille Hintergrund-Aktualisierung ohne
  // Lade-Anzeige — der bisherige Stand bleibt stehen, bis neue Daten da sind.
  const loadGroup = useCallback(
    (quiet = false) => {
      if (!quiet) setData(null);
      return apiGet<GroupData>(`/api/groups/${groupId}`)
        .then((d) => {
          setData(d);
          // Aktiven Reiter behalten, falls es ihn noch gibt — sonst zurück auf
          // den festen Gruppeninventar-Reiter (nie auf einen frei angelegten
          // Tab, der inzwischen gelöscht sein könnte).
          setActiveKey((prev) => (prev === POOL_TAB_KEY || d.tabs.some((t) => String(t.id) === prev) ? prev : POOL_TAB_KEY));
          if (quiet) setReloadTick((t) => t + 1);
        })
        .catch((e) => {
          if (!quiet) setError(e instanceof Error ? e.message : 'Fehler');
        });
    },
    [groupId],
  );

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

  // Bei Rückkehr auf den Tab/ins Fenster still nachladen — so sehen
  // Gruppenmitglieder Änderungen der anderen an den gemeinsamen Inhalten, ohne
  // neu zu laden. Nicht während eigener ungespeicherter Zeilen (dynDirty).
  useEffect(() => {
    const maybeReload = () => {
      if (document.visibilityState !== 'visible') return;
      if (dynDirty.current) return;
      void loadGroup(true);
    };
    window.addEventListener('focus', maybeReload);
    document.addEventListener('visibilitychange', maybeReload);
    return () => {
      window.removeEventListener('focus', maybeReload);
      document.removeEventListener('visibilitychange', maybeReload);
    };
  }, [loadGroup]);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Lade…</p>;

  const basePath = `/api/groups/${groupId}`;
  const tabs = data.tabs;
  const setTabs = (fn: (t: DynTab[]) => DynTab[]) => setData((prev) => (prev ? { ...prev, tabs: fn(prev.tabs) } : prev));
  const current = activeKey === POOL_TAB_KEY ? null : tabs.find((t) => String(t.id) === activeKey) ?? null;

  const addTab = async () => {
    const { id: newId } = await apiPost<{ id: number }>(`${basePath}/tabs`, { name: 'Neuer Tab' });
    setTabs((t) => [...t, { id: newId, name: 'Neuer Tab', locked: false, pos: t.length, sections: [] }]);
    setActiveKey(String(newId));
  };
  const renameTab = async (tid: number, name: string) => {
    setTabs((t) => t.map((x) => (x.id === tid ? { ...x, name } : x)));
    await apiPut(`${basePath}/tabs/${tid}`, { name });
  };
  const deleteTab = async (tid: number) => {
    await apiDelete(`${basePath}/tabs/${tid}`);
    setTabs((t) => t.filter((x) => x.id !== tid));
    setActiveKey(POOL_TAB_KEY);
  };
  const moveTab = async (index: number, dir: -1 | 1) => {
    const j = index + dir;
    if (j < 0 || j >= tabs.length) return;
    const next = tabs.slice();
    [next[index], next[j]] = [next[j], next[index]];
    setTabs(() => next);
    await apiPut(`${basePath}/tabs/reorder`, { order: next.map((t) => t.id) });
  };

  // Gruppeninventar: Ziele fürs „Verschieben nach…" sind alle Charaktere
  // DIESER Gruppe plus der GM-Pool (nicht die Gruppeninventar-Option selbst —
  // die ist ja bereits die Quelle). data.characters ist schon geladen, ein
  // zweiter Fetch wie useMoveTargets ihn für den Charakterbogen braucht
  // entfällt hier.
  const poolMoveTargets: MoveTarget[] = [
    ...data.characters.map((c) => ({ key: `char:${c.id}`, label: c.name, toOwnerType: 'character' as const, toOwnerId: c.id })),
    { key: 'gm', label: 'Spielleiter-Vorrat', toOwnerType: 'gm' as const, toOwnerId: 0 },
  ];
  const poolCatOptions = [...new Set([...data.itemCategories, ...itemPool.map((it) => it.kategorie).filter(Boolean)])].sort((a, b) =>
    a.localeCompare(b, 'de'),
  );
  const patchPoolItem = (uid: string, patch: Partial<Item>) =>
    setItemPool(itemPool.map((it) => (it.uid === uid ? { ...it, ...patch } : it)));
  // Ziehen INNERHALB des Pools (siehe PoolInventory.tsx) — kombiniert
  // Umsortieren (beforeUid) und Umeinordnen in einem Aufruf, damit beides über
  // denselben diffItems-Abgleich läuft statt über zwei Zustandsänderungen
  // nacheinander.
  const moveWithinPool = (uid: string, patch: Partial<Item>, beforeUid?: string) => {
    const base = beforeUid ? reorderItems(itemPool, uid, beforeUid) : itemPool;
    setItemPool(base.map((it) => (it.uid === uid ? { ...it, ...patch } : it)));
  };
  const movePoolItem = (uid: string, target: MoveTarget) =>
    void apiPost<{ items: Item[] }>(`${basePath}/items/${uid}/move`, { toOwnerType: target.toOwnerType, toOwnerId: target.toOwnerId }).then(
      (res) => replaceItemPool(res.items),
    );

  return (
    <>
      <div className="group-head">
        <Portrait kind="group" id={groupId} initialHasImage={data.group.portrait} />
        <div>
          <h1>{data.group.isTemp ? 'Event' : 'Gruppe'}: {data.group.name}</h1>
          <p className="muted">Mitglieder: {data.members.map((m) => m.displayName).join(', ') || '—'}</p>
          <p>
            <Link to={`/${data.group.isTemp ? 'event' : 'gruppe'}/${groupId}/tisch`}>Virtueller Tisch →</Link>
          </p>
          {user.isGm && (
            <p>
              <Link to={`/${data.group.isTemp ? 'event' : 'gruppe'}/${groupId}/uebersicht`}>Spielleiter-Übersicht →</Link>
            </p>
          )}
        </div>
      </div>

      <div className="cardlist">
        {data.characters.map((c) => (
          <CharacterCard
            key={c.id}
            id={c.id}
            name={c.displayName ?? c.name}
            portrait={c.portrait}
            subtitle={
              <>
                Spieler: {c.ownerName}
                {c.access === 'edit' ? ' · bearbeitbar' : ''}
              </>
            }
          />
        ))}
        {data.characters.length === 0 && (
          <p className="muted">Keine Charaktere in dieser {data.group.isTemp ? 'Event-Gruppe' : 'Gruppe'}.</p>
        )}
      </div>

      {/* Event-Gruppen bekommen bewusst keine gemeinsamen Inhalte — siehe
          editableGroup in server/src/routes.ts. Ohne diesen Block bleibt
          --tabs-h für die Event-Seite unmessbar; das ist hier richtig, nicht
          nur ein Fallback, weil gar keine Reiterleiste gerendert wird. */}
      {!data.group.isTemp && (
        <>
          <h2>Gemeinsames</h2>
          <div className="tabs" ref={tabsRef}>
            {/* Fester Reiter, immer zuerst, nicht umbenennbar/löschbar — siehe
                POOL_TAB_KEY. „Gruppeninventar" statt „Gruppenpool" (Entscheidung
                2026-09-02), seit Häuser/Räume den
                Pool auch als „wo im Haus liegt was" zeigen — der Name passt
                jetzt besser. Kollidiert im Tab-Bild mit dem älteren, frei
                getippten „Gruppen-Inventar"-Tab, den manche Gruppen schon haben
                (STANDARD_GROUP_TABS in server/src/dynSections.ts erzeugt ihn
                für neue Gruppen nicht mehr, bestehende behalten ihn) — bewusst
                in Kauf genommen, siehe die Konzept-Notiz. */}
            <button className={activeKey === POOL_TAB_KEY ? 'active' : ''} onClick={() => setActiveKey(POOL_TAB_KEY)}>
              Gruppeninventar
            </button>
            {tabs.map((t) => (
              <button key={t.id} className={String(t.id) === activeKey ? 'active' : ''} onClick={() => setActiveKey(String(t.id))}>
                {t.name}
              </button>
            ))}
            <button className="small" onClick={addTab} title="Neuen Tab anlegen" style={{ alignSelf: 'center' }}>
              + Tab
            </button>
          </div>

          {activeKey === POOL_TAB_KEY ? (
            <DisplayModeProvider mode={poolEditing ? 'edit' : 'readonly'}>
              <div className="panel">
                <p className="muted" style={{ marginTop: 0 }}>
                  Gemeinsamer Besitz der Gruppe — gewichtslos, an Charaktere oder den Spielleiter-Vorrat verschiebbar.
                </p>
                <button
                  className={poolEditing ? 'btn-action' : 'primary'}
                  onClick={() => setPoolEditing((v) => !v)}
                  title={
                    poolEditing ?
                      'Bearbeiten beenden — der Pool ist danach wieder geschützt'
                    : 'Pool bearbeiten. Verschieben und Anzahl ändern gehen auch ohne das.'
                  }
                >
                  {poolEditing ? '🔓 Fertig' : '🔒 Bearbeiten'}
                </button>
                <button className="small" onClick={() => setCatDialogOpen(true)}>
                  Kategorien verwalten
                </button>
                <button className="small" onClick={() => setHouseDialogOpen(true)}>
                  Häuser verwalten
                </button>
                {user.isGm && (
                  <button className="small" onClick={() => setMoveLogOpen(true)}>
                    Verlauf
                  </button>
                )}
              </div>
              <CategoryManagerDialog
                open={catDialogOpen}
                onClose={() => setCatDialogOpen(false)}
                categories={data.itemCategories}
                endpoint={`/api/groups/${groupId}/item-categories/manage`}
                onSaved={(cats, cascade) => {
                  setData((d) => (d ? { ...d, itemCategories: cats } : d));
                  setItemPool(applyCategoryCascade(itemPool, cascade));
                }}
              />
              <HouseManagerDialog
                open={houseDialogOpen}
                onClose={() => setHouseDialogOpen(false)}
                groupId={groupId}
                houses={data.houses}
                roomsByHaus={data.roomsByHaus}
                onSaved={(houses, roomsByHaus, cascade, houseIds) => {
                  setData((d) => (d ? { ...d, houses, houseIds, roomsByHaus } : d));
                  setItemPool(applyHouseCascade(itemPool, cascade));
                }}
              />
              {moveLogOpen && <ItemMoveLogDialog groupId={groupId} onClose={() => setMoveLogOpen(false)} />}
              {catalogs ? (
                <PoolInventory
                  storageKey={`grouppool:${groupId}`}
                  items={itemPool}
                  categories={poolCatOptions}
                  houses={data.houses}
                  houseIds={data.houseIds}
                  onEnsureHouse={async (name) => {
                    const r = await apiPost<{ id: number; houses: string[]; houseIds: Record<string, number> }>(
                      `/api/groups/${groupId}/houses/ensure`,
                      { name },
                    );
                    setData((d) => (d ? { ...d, houses: r.houses, houseIds: r.houseIds } : d));
                    return r.id;
                  }}
                  groupId={groupId}
                  roomsByHaus={data.roomsByHaus}
                  talents={catalogs.talents}
                  specialEnergies={catalogs.specialEnergies}
                  isGm={user.isGm}
                  moveTargets={poolMoveTargets}
                  onAdd={(fields) => setItemPool([...itemPool, makeItem(fields)])}
                  onSave={(uid, patch) => patchPoolItem(uid, patch)}
                  onDuplicate={(uid) => {
                    const it = itemPool.find((x) => x.uid === uid);
                    if (it) setItemPool([...itemPool, duplicateItem(it)]);
                  }}
                  onDelete={(uid) =>
                    setItemPool(
                      itemPool
                        .filter((it) => it.uid !== uid)
                        .map((it) => (it.containerUid === uid ? { ...it, location: 'inventar', containerUid: '' } : it)),
                    )
                  }
                  onUseLadung={(uid) => setItemPool(verwendeLadung(itemPool, uid))}
                  onPatchAnzahl={(uid, anzahl) => patchPoolItem(uid, { anzahl })}
                  onMove={movePoolItem}
                  onMoveWithin={moveWithinPool}
                />
              ) : (
                <p className="muted">Lade…</p>
              )}
              {catalogs && (
                <GeldPanel pouches={[pouch]} systems={catalogs.currencies} setPouches={(next) => setPouch(next[0])} fixed />
              )}
            </DisplayModeProvider>
          ) : current ? (
            <ContentTabView
              key={`${current.id}:${reloadTick}`}
              basePath={basePath}
              tab={current}
              attributes={NO_ATTRIBUTES}
              isFirst={tabs.indexOf(current) === 0}
              isLast={tabs.indexOf(current) === tabs.length - 1}
              showVisibility={false}
              allowProbe={false}
              onDirtyChange={(d) => {
                dynDirty.current = d;
              }}
              onSectionsChange={(secs) =>
                setTabs((t) => t.map((x) => (x.id === current.id ? { ...x, sections: secs } : x)))
              }
              onRenameTab={(name) => renameTab(current.id, name)}
              onDeleteTab={() => deleteTab(current.id)}
              onMoveTab={(dir) => moveTab(tabs.indexOf(current), dir)}
            />
          ) : (
            <p className="muted">Noch keine Tabs. Lege einen an, um gemeinsame Inhalte zu sammeln.</p>
          )}
        </>
      )}
    </>
  );
}
