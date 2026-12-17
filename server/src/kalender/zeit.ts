// Moving time in the calendar, and the resets that come with a new day.
//
// „Neuer Spieltag" (group overview) and „Neuer Tag" (calendar page) are one
// action: the resets below, plus, for a fixed group with a date, one day on
// and the next Wettermacher. A jump forwards runs the resets once (they refill
// to the maximum, so several skipped days are no different from one) and also
// moves the rotation on by exactly one. A jump backwards is a correction: no
// resets; the rotation returns to that day's Wettermacher if it had one. See docs/concepts/calendar.md.
import { datumText, naechsterWettermacher, wetterReihenfolge } from 'shared';
import type { KalenderAnzeige } from 'shared';
import type { SessionUser } from '../auth.js';
import { db } from '../db.js';
import { insertFeedMessage } from '../feed.js';
import { pushSchicksalspunkte } from '../ws.js';
import { meldeKalenderAenderung } from './live.js';

// „Neuer Spieltag" für eine Gruppe — siehe die Route unten. Eigene Funktion,
// weil der Kalender („Neuer Tag", ein Sprung nach vorn) dieselben Resets auslöst.
// Wie buildGroupOverview: UNION aus fester Mitgliedschaft (group_id) und
// additiver Event-Gruppen-Mitgliedschaft (temp_group_members), damit „Neuer
// Spieltag" auch auf einer Event-Gruppe alle Beteiligten trifft statt
// stillschweigend niemanden zu finden.
export function neuerSpieltagFuerGruppe(groupId: number): void {
  const affected = db
    .prepare(
      `SELECT c.id AS charId, c.owner_user_id AS ownerUserId, m.schicksalspunkteMax AS max
       FROM characters c JOIN char_meta m ON m.character_id = c.id WHERE c.group_id = ?
       UNION
       SELECT c.id AS charId, c.owner_user_id AS ownerUserId, m.schicksalspunkteMax AS max
       FROM characters c
       JOIN char_meta m ON m.character_id = c.id
       JOIN temp_group_members tgm ON tgm.character_id = c.id
       WHERE tgm.temp_group_id = ?`,
    )
    .all(groupId, groupId) as { charId: number; ownerUserId: number; max: number }[];
  // trainingLeseHeute läuft am selben Reset mit — kein eigener Knopf, siehe
  // TODO-Konzept: dieselbe „Neuer Spieltag"-Aktion setzt beides zurück.
  db.prepare(
    `UPDATE char_meta SET schicksalspunkteAktuell = schicksalspunkteMax, trainingLeseHeute = 0
     WHERE character_id IN (
       SELECT id FROM characters WHERE group_id = ?
       UNION
       SELECT character_id FROM temp_group_members WHERE temp_group_id = ?
     )`,
  ).run(groupId, groupId);
  // Weitere Formen haben ihre eigene char_meta-Zeile (trainingLeseHeute ist Bogen-Sache).
  db.prepare(
    `UPDATE char_meta SET trainingLeseHeute = 0
     WHERE character_id IN (
       SELECT f.character_id FROM character_forms f WHERE f.base_character_id IN (
         SELECT id FROM characters WHERE group_id = ?
         UNION
         SELECT character_id FROM temp_group_members WHERE temp_group_id = ?
       )
     )`,
  ).run(groupId, groupId);
  // Companions of the group's characters (and those handed to the GM from this
  // group) start a new day too: their training counter only, no Schicksalspunkte.
  db.prepare(
    `UPDATE char_meta SET trainingLeseHeute = 0
     WHERE character_id IN (
       SELECT companion_id FROM character_companions WHERE group_id = ? OR owner_id IN (
         SELECT id FROM characters WHERE group_id = ?
         UNION
         SELECT character_id FROM temp_group_members WHERE temp_group_id = ?
       )
     )`,
  ).run(groupId, groupId, groupId);
  // Reset passiert per REST in der GM-Session — die betroffenen Spieler
  // sitzen in ihrer eigenen Session und würden es sonst erst beim nächsten
  // Laden der Räume sehen (Dock-Buttons blieben bis dahin fälschlich aus).
  for (const a of affected) pushSchicksalspunkte(groupId, a.ownerUserId, a.charId, a.max, a.max);
}

export interface KalenderZeile {
  group_id: number;
  heute: number | null;
  jahr_name: string;
  jahr_versatz: number;
  untertitel_json: string;
  wetter_reihenfolge_json: string;
  wettermacher_id: number | null;
}

export interface Mitglied {
  id: number;
  name: string;
  ownerUserId: number;
}

export function istFesteGruppe(groupId: number): boolean {
  return !!db.prepare('SELECT 1 FROM groups WHERE id = ? AND is_temp = 0').get(groupId);
}

/** The group's calendar row, created with defaults on first use. Only call for a fixed group. */
export function kalenderVon(groupId: number): KalenderZeile {
  db.prepare('INSERT OR IGNORE INTO kalender_gruppen (group_id) VALUES (?)').run(groupId);
  return db.prepare('SELECT * FROM kalender_gruppen WHERE group_id = ?').get(groupId) as KalenderZeile;
}

function jsonListe<T>(text: string): T[] {
  try {
    const v = JSON.parse(text) as unknown;
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

export function anzeigeVon(k: KalenderZeile): KalenderAnzeige {
  const montag = db.prepare('SELECT montag_tag FROM kalender_einstellungen WHERE id = 1').get() as { montag_tag: number } | undefined;
  const u = jsonListe<unknown>(k.untertitel_json);
  return {
    montagTag: montag?.montag_tag ?? 0,
    jahrName: k.jahr_name,
    jahrVersatz: k.jahr_versatz,
    untertitel: Array.from({ length: 12 }, (_, i) => (typeof u[i] === 'string' ? (u[i] as string) : '')),
  };
}

/**
 * The group's characters (companions and forms have no group_id, so they never
 * appear), in the default weather order: alphabetically by player name, then
 * by character name for a player with more than one.
 */
export function mitgliederVon(groupId: number): Mitglied[] {
  return db
    .prepare(
      `SELECT c.id, c.name, c.owner_user_id AS ownerUserId FROM characters c JOIN users u ON u.id = c.owner_user_id
        WHERE c.group_id = ? ORDER BY u.display_name COLLATE NOCASE, c.name COLLATE NOCASE, c.id`,
    )
    .all(groupId) as Mitglied[];
}

/** The rotation as it stands: stored order minus leavers plus newcomers. */
export function reihenfolgeVon(k: KalenderZeile): Mitglied[] {
  const mitglieder = mitgliederVon(k.group_id);
  const ids = wetterReihenfolge(
    jsonListe<unknown>(k.wetter_reihenfolge_json).filter((x): x is number => Number.isInteger(x)),
    mitglieder.map((m) => m.id),
  );
  const nachId = new Map(mitglieder.map((m) => [m.id, m]));
  return ids.map((id) => nachId.get(id)!);
}

/**
 * Makes `tag` today with the next Wettermacher, and announces it in the feed.
 * A day row that already has a roll (the GM went back and forth) keeps it.
 */
function betreteTag(k: KalenderZeile, tag: number, gm: SessionUser, anlass: string): void {
  const reihe = reihenfolgeVon(k);
  const naechster = naechsterWettermacher(
    reihe.map((m) => m.id),
    k.wettermacher_id,
  );
  const name = reihe.find((m) => m.id === naechster)?.name ?? null;
  db.prepare('UPDATE kalender_gruppen SET heute = ?, wettermacher_id = ? WHERE group_id = ?').run(tag, naechster, k.group_id);
  db.prepare(
    `INSERT INTO kalender_tage (group_id, tag, wettermacher_id, wettermacher_name) VALUES (?, ?, ?, ?)
     ON CONFLICT (group_id, tag) DO UPDATE SET wettermacher_id = excluded.wettermacher_id,
       wettermacher_name = excluded.wettermacher_name
     WHERE kalender_tage.wurf IS NULL`,
  ).run(k.group_id, tag, naechster, name);
  const text = `${anlass}: ${datumText(tag, anzeigeVon(k))}.${name ? ` Wettermacher: ${name}.` : ''}`;
  insertFeedMessage(k.group_id, { userId: gm.id, charId: null, name: gm.displayName }, text, false);
}

/**
 * „Neuer Spieltag" / „Neuer Tag": the resets for every group, and for a fixed
 * group with a date one day on. Returns the new day, or null if no date moved.
 */
export function neuerTag(groupId: number, gm: SessionUser): number | null {
  const tag = db.transaction(() => {
    neuerSpieltagFuerGruppe(groupId);
    if (!istFesteGruppe(groupId)) return null;
    const k = kalenderVon(groupId);
    if (k.heute === null) return null;
    betreteTag(k, k.heute + 1, gm, 'Neuer Tag');
    return k.heute + 1;
  })();
  if (tag !== null) meldeKalenderAenderung(groupId);
  return tag;
}

/**
 * „Datum setzen". The first date starts the calendar (and the rotation) without
 * resets; later, forwards = resets + one rotation step, backwards = correction.
 */
export function datumSetzen(groupId: number, tag: number, gm: SessionUser): void {
  db.transaction(() => {
    const k = kalenderVon(groupId);
    if (k.heute === null) {
      betreteTag(k, tag, gm, 'Kalender beginnt');
    } else if (tag > k.heute) {
      neuerSpieltagFuerGruppe(groupId);
      betreteTag(k, tag, gm, 'Zeitsprung');
    } else if (tag < k.heute) {
      // Correction: no resets. If the day already had a Wettermacher (e.g. an
      // accidental „Neuer Tag" is being undone), the rotation goes back to
      // them, so the next „Neuer Tag" gives the following day to the same
      // person as before instead of skipping one.
      const zeile = db.prepare('SELECT wettermacher_id FROM kalender_tage WHERE group_id = ? AND tag = ?').get(groupId, tag) as
        | { wettermacher_id: number | null }
        | undefined;
      db.prepare('UPDATE kalender_gruppen SET heute = ?, wettermacher_id = ? WHERE group_id = ?').run(
        tag,
        zeile ? zeile.wettermacher_id : k.wettermacher_id,
        groupId,
      );
    }
  })();
  meldeKalenderAenderung(groupId);
}
