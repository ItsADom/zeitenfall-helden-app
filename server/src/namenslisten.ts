// "Kategorien verwalten" and "Häuser verwalten": lists of names that items
// carry as plain text (char_items.kategorie/haus/raum), so a rename or removal
// here has to be applied to the items as well.
//
// The dialogs load rows with a uid and save { basis, neu } like any other
// shared block (shared/src/abgleich.ts). What happened to a name follows from
// comparing the stored rows with the merged ones, never from what a client
// claims: a dialog left open can't undo someone else's rename or removal.
import { abgleichen, istBlockSpeicherung, type HausZeile, type ItemOwnerType, type NamensZeile } from 'shared';
import { loescheAssetsFuer } from './assets/store.js';
import { db } from './db.js';
import { ersetzeZeilen } from './zeilen.js';

const MAX_NAME = 200;
const MAX_ZEILEN = 200;

interface DbZeile {
  id: number;
  name: string;
  sucheAus?: number;
}
const alsZeile = (r: DbZeile): NamensZeile => ({ uid: String(r.id), name: r.name });
const alsOrt = (r: DbZeile): NamensZeile => ({ ...alsZeile(r), sucheAus: !!r.sucheAus });

function zeilenAus(raw: unknown): NamensZeile[] {
  const gesehen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((r: Partial<NamensZeile> | null) => {
    const uid = String(r?.uid ?? '');
    if (!uid || gesehen.has(uid)) return [];
    gesehen.add(uid);
    return [{ uid, name: String(r?.name ?? '').trim().slice(0, MAX_NAME), sucheAus: r?.sucheAus === true }];
  });
}

interface Ergebnis<T> {
  /** What to store, in order; `id` only for rows that exist already. */
  zeilen: { id?: number; name: string; quelle: T }[];
  /** Stored name -> new name, '' for a removed one. */
  neueNamen: Map<string, string>;
}

/** Tidies the merged list and works out what became of every stored name. */
function auswerten<T extends NamensZeile>(gespeichert: readonly DbZeile[], zusammen: readonly T[]): Ergebnis<T> {
  const alt = new Map(gespeichert.map((r) => [String(r.id), r]));
  const zeilen: Ergebnis<T>['zeilen'] = [];
  const nachName = new Map<string, number>();
  const nameVon = new Map<number, string>();
  for (const z of zusammen) {
    const vorher = alt.get(z.uid);
    const name = z.name || (vorher?.name ?? ''); // an emptied field is not a removal
    if (!name) continue;
    if (vorher) nameVon.set(vorher.id, name);
    // Two rows of the same name become one; a stored row wins over a new one,
    // because things hang off its id (a house's gallery).
    const i = nachName.get(name);
    if (i !== undefined) {
      if (vorher && zeilen[i].id === undefined) zeilen[i] = { ...zeilen[i], id: vorher.id };
      continue;
    }
    if (!vorher && zeilen.length >= MAX_ZEILEN) continue;
    nachName.set(name, zeilen.length);
    zeilen.push({ id: vorher?.id, name, quelle: z });
  }
  const neueNamen = new Map<string, string>();
  for (const r of gespeichert) if (!neueNamen.has(r.name)) neueNamen.set(r.name, nameVon.get(r.id) ?? '');
  return { zeilen, neueNamen };
}

/** Applies all renames at once: A->B together with B->C or B->A must not mix the two up. */
function umbenennen(neueNamen: Map<string, string>, setze: (von: string, nach: string) => void): void {
  const anders = [...neueNamen].filter(([alt, neu]) => alt !== neu);
  anders.forEach(([alt], i) => setze(alt, `\u0001${i}`));
  anders.forEach(([, neu], i) => setze(`\u0001${i}`, neu));
}

// --- item categories (character, group pool, GM pool) ---

const kategorienDb = (ownerType: ItemOwnerType, ownerId: number) =>
  db.prepare('SELECT id, name FROM char_item_categories WHERE owner_type = ? AND owner_id = ? ORDER BY pos, id').all(ownerType, ownerId) as DbZeile[];

export const ladeKategorien = (ownerType: ItemOwnerType, ownerId: number): NamensZeile[] => kategorienDb(ownerType, ownerId).map(alsZeile);

/** null: not a { basis, neu } body. */
export function verwalteKategorien(ownerType: ItemOwnerType, ownerId: number, body: unknown): NamensZeile[] | null {
  if (!istBlockSpeicherung(body)) return null;
  db.transaction(() => {
    const gespeichert = kategorienDb(ownerType, ownerId);
    const { zeilen, neueNamen } = auswerten(gespeichert, abgleichen(zeilenAus(body.basis), zeilenAus(body.neu), gespeichert.map(alsZeile)));
    const items = db.prepare('UPDATE char_items SET kategorie = ? WHERE owner_type = ? AND owner_id = ? AND kategorie = ?');
    umbenennen(neueNamen, (von, nach) => items.run(nach, ownerType, ownerId, von));
    ersetzeZeilen('char_item_categories', { owner_type: ownerType, owner_id: ownerId }, zeilen.map(({ id, name }) => ({ id, werte: { name } })));
  })();
  return ladeKategorien(ownerType, ownerId);
}

// --- houses and their rooms (group pool only) ---

const haeuserDb = (groupId: number) =>
  db.prepare('SELECT id, name, suche_aus AS sucheAus FROM group_houses WHERE group_id = ? ORDER BY pos, id').all(groupId) as DbZeile[];
const raeumeDb = (groupId: number) =>
  db.prepare('SELECT id, haus, name, suche_aus AS sucheAus FROM group_rooms WHERE group_id = ? ORDER BY pos, id').all(groupId) as (DbZeile & { haus: string })[];

export function ladeHaeuser(groupId: number): HausZeile[] {
  const raeume = raeumeDb(groupId);
  return haeuserDb(groupId).map((h) => ({ ...alsOrt(h), raeume: raeume.filter((r) => r.haus === h.name).map(alsOrt) }));
}

function haeuserAus(raw: unknown): HausZeile[] {
  const raeume = new Map((Array.isArray(raw) ? raw : []).map((h: Partial<HausZeile> | null) => [String(h?.uid ?? ''), h?.raeume]));
  return zeilenAus(raw).map((h) => ({ ...h, raeume: zeilenAus(raeume.get(h.uid)) }));
}

/** null: not a { basis, neu } body. */
export function verwalteHaeuser(groupId: number, body: unknown): HausZeile[] | null {
  if (!istBlockSpeicherung(body)) return null;
  const weg = db.transaction(() => {
    const gespeichert = haeuserDb(groupId);
    const alteRaeume = raeumeDb(groupId);
    const zusammen = abgleichen(haeuserAus(body.basis), haeuserAus(body.neu), ladeHaeuser(groupId));
    const { zeilen, neueNamen } = auswerten(gespeichert, zusammen);
    const nameDesHauses = new Map(gespeichert.map((h) => [String(h.id), h.name]));

    // Rooms first, while the items still carry the stored house names.
    const raum = db.prepare("UPDATE char_items SET raum = ? WHERE owner_type = 'group' AND owner_id = ? AND haus = ? AND raum = ?");
    const raeume: { id?: number; haus: string; name: string; sucheAus: boolean }[] = [];
    for (const h of zusammen) {
      const alt = nameDesHauses.get(h.uid);
      const haus = (alt !== undefined && neueNamen.get(alt)) || h.name;
      if (!haus) continue;
      const r = auswerten(alteRaeume.filter((x) => x.haus === alt), h.raeume);
      if (alt !== undefined) umbenennen(r.neueNamen, (von, nach) => raum.run(nach, groupId, alt, von));
      // Houses that became one bring their rooms together.
      for (const z of r.zeilen) if (!raeume.some((x) => x.haus === haus && x.name === z.name)) raeume.push({ id: z.id, haus, name: z.name, sucheAus: !!z.quelle.sucheAus });
    }
    // Rows whose house has no row of its own aren't shown in the dialog: leave them.
    raeume.push(...alteRaeume.filter((r) => !gespeichert.some((h) => h.name === r.haus)).map((r) => ({ ...r, sucheAus: !!r.sucheAus })));

    const hausWeg = db.prepare("UPDATE char_items SET haus = '', raum = '' WHERE owner_type = 'group' AND owner_id = ? AND haus = ?");
    const hausNeu = db.prepare("UPDATE char_items SET haus = ? WHERE owner_type = 'group' AND owner_id = ? AND haus = ?");
    umbenennen(neueNamen, (von, nach) => (nach ? hausNeu.run(nach, groupId, von) : hausWeg.run(groupId, von)));

    // Written in place: a house keeps its id for life, its gallery hangs off it.
    const ids = new Set(ersetzeZeilen('group_houses', { group_id: groupId }, zeilen.map(({ id, name, quelle }) => ({ id, werte: { name, suche_aus: quelle.sucheAus ? 1 : 0 } }))));
    ersetzeZeilen('group_rooms', { group_id: groupId }, raeume.map(({ id, haus, name, sucheAus }) => ({ id, werte: { haus, name, suche_aus: sucheAus ? 1 : 0 } })));
    return gespeichert.filter((h) => !ids.has(h.id)).map((h) => h.id);
  })();
  // The images live in helden-assets.db, outside the transaction.
  for (const id of weg) loescheAssetsFuer('house', id);
  return ladeHaeuser(groupId);
}
