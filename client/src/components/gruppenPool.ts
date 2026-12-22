import type { Item } from '@shared/items';
import type { MoveTarget } from './itemDialogs';

/** The part of GET /api/groups/:id that the group's inventory needs (group page, InventarSuche). */
export interface GruppenPool {
  characters: { id: number; name: string }[];
  itemPool: Item[];
  itemCategories: string[];
  houses: string[];
  roomsByHaus: Record<string, string[]>;
}

/** Where the items sit in it (see `pool` in live/teile.ts). */
export const POOL = {
  lese: (d: GruppenPool) => d.itemPool,
  schreibe: <T extends GruppenPool>(d: T, itemPool: Item[]): T => ({ ...d, itemPool }),
};

export const poolKategorien = (d: GruppenPool): string[] =>
  [...new Set([...d.itemCategories, ...d.itemPool.map((it) => it.kategorie).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'de'));

/** „Verschieben nach…": every character of the group and the GM's pool; the group itself is the source. */
export const poolZiele = (d: GruppenPool): MoveTarget[] => [
  ...d.characters.map((c) => ({ key: `char:${c.id}`, label: c.name, toOwnerType: 'character' as const, toOwnerId: c.id })),
  { key: 'gm', label: 'Spielleiter-Vorrat', toOwnerType: 'gm' as const, toOwnerId: 0 },
];
