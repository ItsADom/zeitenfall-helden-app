// Automatic deductions („Automatisch abziehen" in the settings), off unless the
// character's own player switched it on. So far: one piece of ammunition per
// ranged probe, hit or miss. Never blocks a roll; an empty stock only gives a
// hint. Costs of spells will get their own switch (TODO.md).
import { munitionFuer } from 'shared';
import type { Item, ProbeSource, ProbeRollPayload, RollFeedEntry, Verbrauch } from 'shared';
import { loadItems } from './characterData.js';
import { db } from './db.js';
import { updateFeedRoll } from './feed.js';
import { meldeCharakter } from './live/themen.js';

export interface AbzugEinstellung {
  munition: boolean;
}

export function ladeAbzug(userId: number): AbzugEinstellung {
  const row = db.prepare('SELECT abzug_munition AS munition FROM users WHERE id = ?').get(userId) as { munition: number } | undefined;
  return { munition: !!row?.munition };
}

export function speichereAbzug(userId: number, roh: unknown): AbzugEinstellung {
  const munition = (roh as { munition?: unknown } | null)?.munition === true;
  db.prepare('UPDATE users SET abzug_munition = ? WHERE id = ?').run(munition ? 1 : 0, userId);
  return { munition };
}

/** What a probe costs, taken off right away; spread into the roll. The PLAYER's switch counts, whoever rolls. */
export function verbrauche(charId: number, source: ProbeSource): Pick<ProbeRollPayload, 'verbrauch'> {
  if (source.kind !== 'weapon' || source.probe !== 'fk') return {};
  const besitzer = db.prepare('SELECT owner_user_id AS id FROM characters WHERE id = ?').get(charId) as { id: number } | undefined;
  if (!besitzer || !ladeAbzug(besitzer.id).munition) return {};
  const items = loadItems(charId);
  const waffe = items.find((it) => it.id === source.itemId);
  const munition = waffe && munitionFuer(waffe, items);
  if (!munition) return {};
  const verbrauch: Verbrauch = { charId, uid: munition.uid, name: munition.name || 'Munition', rest: munition.anzahl };
  if (munition.anzahl <= 0) return { verbrauch: { ...verbrauch, leer: true } };
  return { verbrauch: { ...verbrauch, rest: aendere(charId, munition, -1) } };
}

function aendere(charId: number, item: Item, um: number): number {
  const rest = Math.max(0, item.anzahl + um);
  db.prepare('UPDATE char_items SET anzahl = ? WHERE id = ?').run(rest, item.id);
  meldeCharakter(charId);
  return rest;
}

/** „Zurücklegen": the shot didn't happen. An error text, or null when done. */
export function legeZurueck(entry: RollFeedEntry, groupId: number): string | null {
  const v = entry.roll.mode === 'probe' ? entry.roll.verbrauch : undefined;
  if (!v || v.leer || v.zurueck) return 'Hier gibt es nichts zurückzulegen';
  const item = loadItems(v.charId).find((it) => it.uid === v.uid);
  if (!item) return `${v.name}: nicht mehr im Inventar`;
  const rest = aendere(v.charId, item, 1);
  updateFeedRoll(entry.id, groupId, { ...(entry.roll as ProbeRollPayload), verbrauch: { ...v, rest, zurueck: true } });
  return null;
}
