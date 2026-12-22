// Sharpened weapons (Geschärft): switched on by hand on the weapon, +10% damage
// until the hits are used up. char_items.schaerfe holds the hits left. Only this
// file writes it, never an item op: how many hits there are follows from the
// durability, which can be hidden from the player.
import { schaerfbar, schaerfeSchlaege, waffenStatWert } from 'shared';
import type { Item } from 'shared';
import { db } from './db.js';
import { meldeCharakter } from './live/themen.js';

/** An error text, or null when done. */
export function setzeSchaerfe(item: Item, an: boolean): string | null {
  if (an) {
    const talent = db.prepare('SELECT name, gruppe FROM talents_catalog WHERE id = ?').get(Number(waffenStatWert(item, 'talentId')) || 0) as
      | { name: string; gruppe: string }
      | undefined;
    if (!schaerfbar(item, talent)) return 'Diese Waffe lässt sich nicht schärfen';
    if (schaerfeSchlaege(item) === 0) return 'Die Haltbarkeit der Waffe ist aufgebraucht';
  }
  db.prepare('UPDATE char_items SET schaerfe = ? WHERE id = ?').run(an ? schaerfeSchlaege(item) : 0, item.id);
  return null;
}

/** One damage roll with this weapon; true if it was still sharp for it. */
export function verbraucheSchaerfe(charId: number, item: Item): boolean {
  if (db.prepare('UPDATE char_items SET schaerfe = schaerfe - 1 WHERE id = ? AND schaerfe > 0').run(item.id).changes === 0) return false;
  meldeCharakter(charId);
  return true;
}
