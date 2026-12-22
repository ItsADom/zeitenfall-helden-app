// The inventory search that opens on every page (client/src/components/InventarSuche.tsx).
import type { Item } from './items.js';

const wortAnfang = (text: string, q: string) => text.split(/[\s\-/(),.]+/).some((w) => w.startsWith(q));

/**
 * Items whose name or category contains every word of `eingabe`, best match
 * first: name starts with it, a word in the name does, the name contains it,
 * only the category matches. Notes are left out on purpose. An empty input
 * finds nothing.
 */
export function sucheItems(items: readonly Item[], eingabe: string): Item[] {
  const q = eingabe.trim().toLowerCase();
  if (q === '') return [];
  const woerter = q.split(/\s+/);
  const treffer: { it: Item; rang: number }[] = [];
  for (const it of items) {
    const name = it.name.toLowerCase();
    const alles = `${name} ${it.kategorie.toLowerCase()}`;
    if (!woerter.every((w) => alles.includes(w))) continue;
    const rang = name.startsWith(q) ? 0 : wortAnfang(name, woerter[0]) ? 1 : woerter.some((w) => name.includes(w)) ? 2 : 3;
    treffer.push({ it, rang });
  }
  return treffer.sort((a, b) => a.rang - b.rang || a.it.name.localeCompare(b.it.name, 'de')).map((t) => t.it);
}

/** Where an item is, in words: container, body zone or (pool) house and room. '' = lying loose. */
export function itemOrt(item: Item, items: readonly Item[]): string {
  if (item.location === 'behaelter') return items.find((x) => x.uid === item.containerUid)?.name ?? '';
  if (item.location === 'getragen') return item.zone ? `Getragen: ${item.zone}` : 'Getragen';
  if (item.location === 'bench') return 'Nicht getragen';
  return [item.haus, item.raum].filter(Boolean).join(', ');
}
