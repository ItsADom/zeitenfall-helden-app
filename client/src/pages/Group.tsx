import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Attributes } from '@shared/types';
import type { DynTab } from '@shared/dynamicSections';
import type { Item } from '@shared/items';
import { duplicateItem, makeItem, verwendeLadung } from '@shared/items';
import type { CoinPouch } from '@shared/currency';
import type { MoveTarget } from '../components/itemDialogs';
import { apiDelete, apiGet, apiPost, apiPut } from '../api';
import { useAuth } from '../App';
import { CategoryManagerDialog } from '../components/CategoryManagerDialog';
import CharacterCard from '../components/CharacterCard';
import { Dialog } from '../components/Dialog';
import { GeldPanel } from '../components/GeldPanel';
import { HouseGalleryDialog } from '../components/HouseGalleryDialog';
import { HouseManagerDialog } from '../components/HouseManagerDialog';
import PoolInventory from '../components/PoolInventory';
import { Portrait } from '../components/Portrait';
import { useTabsHeight } from '../components/stickyChrome';
import { KASSE_LEER, blockSenden, pool, sektionsSpeicher, useKataloge } from '../live/teile';
import { statusText, useGeteilt, type Teil } from '../live/useGeteilt';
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
  const url = `/api/groups/${groupId}/item-move-log`;
  const { daten, fehler: error } = useGeteilt<{ entries: ItemMoveLogEntry[] }>({ schluessel: url, themen: [`gruppe:${groupId}`], laden: () => apiGet(url) });
  const entries = daten?.entries;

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

// Where the separately saved parts sit in GroupData.
const POOL = {
  lese: (d: GroupData) => d.itemPool,
  schreibe: (d: GroupData, itemPool: Item[]) => ({ ...d, itemPool }),
};
const TABS = {
  lese: (d: GroupData) => d.tabs,
  schreibe: (d: GroupData, tabs: DynTab[]) => ({ ...d, tabs }),
};
const kasseTeil = (basePath: string): Teil<GroupData, CoinPouch> => ({
  name: 'pouch',
  lese: (d) => d.pouch ?? KASSE_LEER,
  schreibe: (d, pouch) => ({ ...d, pouch }),
  sende: blockSenden(`${basePath}/pouch`),
});

// Gruppeninhalte haben keine Attribute — Probe-Spalten gibt es hier nicht,
// der Wert wird nur gebraucht, weil die Sektions-Ansicht ihn erwartet.
const NO_ATTRIBUTES = {} as Attributes;
// Fester, nicht löschbarer Reiter in derselben Leiste wie die frei angelegten
// „Gemeinsames"-Tabs — dasselbe Muster wie „Heldenbrief" auf dem Charakterbogen
// (FIXED_TAB_KEYS in shared/src/tabOrder.ts), nur ohne die dortige Reihenfolge-
// Persistenz: ein einzelner fester Reiter braucht kein eigenes Sortiersystem,
// er steht einfach immer zuerst.
const POOL_TAB_KEY = 'Gruppeninventar';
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
  const basePath = `/api/groups/${groupId}`;
  const g = useGeteilt<GroupData>({ schluessel: basePath, themen: [`gruppe:${groupId}`], laden: () => apiGet<GroupData>(basePath) });
  const { daten: data, fehler: error } = g;
  const catalogs = useKataloge();
  const [activeKey, setActiveKey] = useState<string>(POOL_TAB_KEY);
  // Kein Bearbeiten-Schalter mehr für das Gruppeninventar (Entwickler-Entscheidung
  // 2026-12-18): wie der SL-Vorrat immer bearbeitbar, die Hinzufügen-Knöpfe sind
  // immer da.
  const [galerieOpen, setGalerieOpen] = useState(false);
  // Das im Gruppeninventar gerade betrachtete Haus — Vorgabe für die Galerie.
  const [poolHaus, setPoolHaus] = useState<string | null>(null);
  const [catDialogOpen, setCatDialogOpen] = useState(false);
  const [houseDialogOpen, setHouseDialogOpen] = useState(false);
  const [moveLogOpen, setMoveLogOpen] = useState(false);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Lade…</p>;

  const vorrat = pool(g, POOL, `${basePath}/items`);
  const { items: itemPool, setItems: setItemPool, patch: patchPoolItem } = vorrat;
  const sektionen = sektionsSpeicher(g, TABS, basePath);
  const tabs = data.tabs;
  const current = activeKey === POOL_TAB_KEY ? null : tabs.find((t) => String(t.id) === activeKey) ?? null;

  const addTab = async () => {
    const { id: newId } = await apiPost<{ id: number }>(`${basePath}/tabs`, { name: 'Neuer Tab' });
    await g.nachladen();
    setActiveKey(String(newId));
  };
  const renameTab = async (tid: number, name: string) => {
    await apiPut(`${basePath}/tabs/${tid}`, { name });
    await g.nachladen();
  };
  const deleteTab = async (tid: number) => {
    await apiDelete(`${basePath}/tabs/${tid}`);
    await g.nachladen();
    setActiveKey(POOL_TAB_KEY);
  };
  const moveTab = async (index: number, dir: -1 | 1) => {
    const j = index + dir;
    if (j < 0 || j >= tabs.length) return;
    const next = tabs.slice();
    [next[index], next[j]] = [next[j], next[index]];
    await apiPut(`${basePath}/tabs/reorder`, { order: next.map((t) => t.id) });
    await g.nachladen();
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
            <>
              <div className="panel">
                <p className="muted" style={{ marginTop: 0 }}>
                  Gemeinsamer Besitz der Gruppe — gewichtslos, an Charaktere oder den Spielleiter-Vorrat verschiebbar.
                </p>
                <button className="small" onClick={() => setCatDialogOpen(true)}>
                  Kategorien verwalten
                </button>
                <button className="small" onClick={() => setHouseDialogOpen(true)}>
                  Häuser verwalten
                </button>
                <button className="small" onClick={() => setGalerieOpen(true)} title="Bilder zu den Häusern (Grundrisse, Fotos)">
                  Galerie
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
                onSaved={() => void g.nachladen()}
              />
              <HouseManagerDialog
                open={houseDialogOpen}
                onClose={() => setHouseDialogOpen(false)}
                groupId={groupId}
                houses={data.houses}
                roomsByHaus={data.roomsByHaus}
                onSaved={() => void g.nachladen()}
              />
              {galerieOpen && (
                <HouseGalleryDialog
                  open
                  onClose={() => setGalerieOpen(false)}
                  groupId={groupId}
                  houseIds={data.houseIds}
                  initialHouse={poolHaus}
                  isGm={user.isGm}
                />
              )}
              {moveLogOpen && <ItemMoveLogDialog groupId={groupId} onClose={() => setMoveLogOpen(false)} />}
              {catalogs ? (
                <PoolInventory
                  storageKey={`grouppool:${groupId}`}
                  items={itemPool}
                  categories={poolCatOptions}
                  houses={data.houses}
                  roomsByHaus={data.roomsByHaus}
                  onActiveHausChange={setPoolHaus}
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
                  onMove={(uid, target) => void vorrat.move(uid, target)}
                  onMoveWithin={vorrat.moveWithin}
                />
              ) : (
                <p className="muted">Lade…</p>
              )}
              {catalogs && (
                <GeldPanel pouches={[data.pouch ?? KASSE_LEER]} systems={catalogs.currencies} setPouches={(next) => g.setze(kasseTeil(basePath), next[0])} fixed />
              )}
            </>
          ) : current ? (
            <ContentTabView
              key={current.id}
              basePath={basePath}
              tab={current}
              attributes={NO_ATTRIBUTES}
              isFirst={tabs.indexOf(current) === 0}
              isLast={tabs.indexOf(current) === tabs.length - 1}
              showVisibility={false}
              allowProbe={false}
              speicher={sektionen}
              saveState={statusText(g.status)}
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
