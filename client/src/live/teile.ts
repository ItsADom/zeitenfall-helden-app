// The ways a part of shared data is saved. Both send only what was changed
// here: lists with a uid as targeted ops, everything else as { basis, neu },
// which the server merges into its current state (shared/src/abgleich.ts).
import type { CoinPouch } from '@shared/currency';
import type { DynColumn, DynRow, DynSection, DynTab } from '@shared/dynamicSections';
import { diffItems, dupliziereIn, entferneAus, mitPatch, reorderItems, verwendeLadung, type Item } from '@shared/items';
import { apiPost, apiPut } from '../api';
import type { MoveTarget } from '../components/itemDialogs';
import type { Geteilt, Teil } from './useGeteilt';

export const blockSenden =
  <P>(url: string) =>
  (basis: P, neu: P): Promise<P> =>
    apiPut<{ wert: P }>(url, { basis, neu }).then((r) => r.wert);

export const opsSenden =
  <P>(url: string, feld: string, diff: (basis: P, neu: P) => unknown[]) =>
  async (basis: P, neu: P): Promise<P> => {
    const ops = diff(basis, neu);
    return ops.length === 0 ? neu : (await apiPost<Record<string, P>>(url, ops))[feld];
  };

/** Items of a pool; `url` is the owner's items route. */
export const itemsSenden = (url: string) => opsSenden<Item[]>(`${url}/ops`, 'items', diffItems);

/** A shared pool of items (group, GM) inside T, with the changes its pages make. */
export function pool<T>(g: Pick<Geteilt<T>, 'daten' | 'setze' | 'uebernimm' | 'sichern'>, zugriff: Pick<Teil<T, Item[]>, 'lese' | 'schreibe'>, url: string) {
  const teil: Teil<T, Item[]> = { name: 'items', ...zugriff, sende: itemsSenden(url) };
  const items = g.daten === null ? [] : teil.lese(g.daten);
  const setItems = (next: Item[]) => g.setze(teil, next);
  return {
    items,
    setItems,
    patch: (uid: string, patch: Partial<Item>) => setItems(mitPatch(items, uid, patch)),
    // The item dialog's actions, each with the dialog's unsaved changes.
    duplicate: (uid: string, patch: Partial<Item>) => setItems(dupliziereIn(mitPatch(items, uid, patch), uid)),
    useLadung: (uid: string, patch: Partial<Item>) => setItems(verwendeLadung(mitPatch(items, uid, patch), uid)),
    remove: (uid: string) => setItems(entferneAus(items, uid)),
    // Dragging INSIDE the pool (PoolInventory.tsx): new order and new place in one change.
    moveWithin: (uid: string, patch: Partial<Item>, beforeUid?: string) =>
      setItems(mitPatch(beforeUid ? reorderItems(items, uid, beforeUid) : items, uid, patch)),
    move: (uid: string, target: MoveTarget, patch: Partial<Item>) => {
      setItems(mitPatch(items, uid, patch)); // verschiebeItem saves it before moving
      return verschiebeItem(g, teil, url, uid, target);
    },
  };
}

/** To another owner: a request of its own (moveItem in server/src/characterData.ts), not an op. */
export async function verschiebeItem<T>(
  g: Pick<Geteilt<T>, 'uebernimm' | 'sichern'>,
  teil: Teil<T, Item[]>,
  url: string,
  uid: string,
  target: MoveTarget,
): Promise<void> {
  await g.sichern(); // or the item would leave without its latest edits
  const res = await apiPost<{ items: Item[] }>(`${url}/${uid}/move`, { toOwnerType: target.toOwnerType, toOwnerId: target.toOwnerId });
  g.uebernimm(teil, res.items);
}

export const KASSE_LEER: CoinPouch = { id: 0, name: 'Gruppenkasse', systemId: null, kapazitaet: 0, coins: {}, bank: false };

/** Everything a page with free tables and notes (tabs/Sektionen.tsx) needs to save them. */
export interface SektionsSpeicher {
  zeilen: (sektionId: number, rows: DynRow[]) => void;
  spalten: (sektionId: number, columns: DynColumn[]) => void;
  /** After a request of its own (new section, rename, order). */
  nachladen: () => Promise<void>;
}

/** `tabs`: where the owner's tabs sit in T. `url`: the owner's route. */
export function sektionsSpeicher<T>(
  g: Pick<Geteilt<T>, 'setze' | 'nachladen'>,
  tabs: { lese: (d: T) => DynTab[]; schreibe: (d: T, t: DynTab[]) => T },
  url: string,
  query = '',
): SektionsSpeicher {
  const teil = <K extends 'rows' | 'columns'>(id: number, feld: K, sende: Teil<T, DynSection[K]>['sende']): Teil<T, DynSection[K]> => ({
    name: `${feld}:${id}`,
    lese: (d) => tabs.lese(d).flatMap((t) => t.sections).find((s) => s.id === id)?.[feld] ?? ([] as DynSection[K]),
    schreibe: (d, wert) =>
      tabs.schreibe(
        d,
        tabs.lese(d).map((t) => (t.sections.some((s) => s.id === id) ? { ...t, sections: t.sections.map((s) => (s.id === id ? { ...s, [feld]: wert } : s)) } : t)),
      ),
    sende,
  });
  return {
    zeilen: (id, rows) => g.setze(teil(id, 'rows', blockSenden(`${url}/sections/${id}/rows${query}`)), rows),
    spalten: (id, columns) =>
      g.setze(
        teil(id, 'columns', (basis, neu) => apiPut<{ wert: DynColumn[] }>(`${url}/sections/${id}${query}`, { basis, columns: neu }).then((r) => r.wert)),
        columns,
      ),
    nachladen: g.nachladen,
  };
}

/** The GM's note on a character, in any list of characters that carries it. */
export function gmNotizTeil<T extends { characters: { id: number; gmNotiz: string }[] }>(charId: number): Teil<T, string> {
  return {
    name: `gmNotiz:${charId}`,
    lese: (d) => d.characters.find((c) => c.id === charId)?.gmNotiz ?? '',
    schreibe: (d, gmNotiz) => ({ ...d, characters: d.characters.map((c) => (c.id === charId ? { ...c, gmNotiz } : c)) }),
    sende: async (_basis, notiz) => {
      await apiPut(`/api/characters/${charId}/gm-notiz`, { notiz });
      return notiz;
    },
  };
}
