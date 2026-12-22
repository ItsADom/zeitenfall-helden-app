// Sorting the items inside a container (Inventar, PoolInventory): a view only.
import { itemGewicht, type Item } from './items.js';

export type ItemSortierung = '' | 'name' | 'gewicht' | 'anzahl';

export const ITEM_SORTIERUNGEN: readonly { art: ItemSortierung; label: string }[] = [
  { art: '', label: 'Eigene Reihenfolge' },
  { art: 'name', label: 'Nach Name' },
  { art: 'gewicht', label: 'Nach Gewicht' },
  { art: 'anzahl', label: 'Nach Anzahl' },
];

/** Name from A, weight (of the whole row) and amount from the largest; equal ones by name. */
export function itemsSortiert(items: readonly Item[], art: ItemSortierung): Item[] {
  const nachName = (a: Item, b: Item) => a.name.localeCompare(b.name, 'de', { numeric: true });
  if (art === 'name') return [...items].sort(nachName);
  if (art === 'gewicht') return [...items].sort((a, b) => itemGewicht(b) - itemGewicht(a) || nachName(a, b));
  if (art === 'anzahl') return [...items].sort((a, b) => b.anzahl - a.anzahl || nachName(a, b));
  return [...items];
}
