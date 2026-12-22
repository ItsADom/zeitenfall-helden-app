import type { Item } from '@shared/items';
import type { SucheAus } from '@shared/itemSuche';
import { charakterZiele, type MoveTarget, type ZielCharakter } from './itemDialogs';

/** The part of GET /api/groups/:id that the group's inventory needs (group page, InventarSuche). */
export interface GruppenPool {
  characters: ZielCharakter[];
  itemPool: Item[];
  itemCategories: string[];
  houses: string[];
  roomsByHaus: Record<string, string[]>;
  /** Houses and rooms the inventory search leaves out. */
  sucheAus: SucheAus[];
}

/** Where the items sit in it (see `pool` in live/teile.ts). */
export const POOL = {
  lese: (d: GruppenPool) => d.itemPool,
  schreibe: <T extends GruppenPool>(d: T, itemPool: Item[]): T => ({ ...d, itemPool }),
};

export const poolKategorien = (d: GruppenPool): string[] =>
  [...new Set([...d.itemCategories, ...d.itemPool.map((it) => it.kategorie).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'de'));

/** „Verschieben nach…": every character of the group, their companions and the GM's pool; the group itself is the source. */
export const poolZiele = (d: GruppenPool): MoveTarget[] => [
  ...charakterZiele(d.characters),
  { key: 'gm', label: 'Spielleiter-Vorrat', toOwnerType: 'gm' as const, toOwnerId: 0 },
];
