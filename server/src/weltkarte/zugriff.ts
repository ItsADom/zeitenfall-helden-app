// Who looks at the world map, as which group. The counterpart to
// wiki/zugriff.ts. Rules:
//
//  * Only FIXED groups (groups.is_temp = 0) take part; event groups use the
//    VTT and have no map knowledge (concept decision).
//  * Membership is derived like everywhere else: owning a character whose
//    group_id is that group. Queried here instead of importing
//    isGroupMember from routes.ts, which imports this router (cycle).
//  * A player always looks as exactly ONE group, named per request. Never a
//    union: a player with characters in two groups must not carry knowledge
//    from one table to the other.
//  * A GM without a group sees everything; a GM with a group gets that
//    group's view, read-only (preview).
//  * A pure Admin gets no GM insight, same as in the wiki.
//  * Not allowed = 404, so the answer never confirms that a group or a
//    hidden place exists.
import type { KartenBetrachter } from 'shared';
import type { SessionUser } from '../auth.js';
import { db } from '../db.js';

export interface KartenGruppe {
  id: number;
  name: string;
}

function istFesteGruppe(gruppeId: number): boolean {
  return !!db.prepare('SELECT 1 FROM groups WHERE id = ? AND is_temp = 0').get(gruppeId);
}

function istMitglied(userId: number, gruppeId: number): boolean {
  return !!db
    .prepare(
      `SELECT 1 FROM characters c JOIN groups g ON g.id = c.group_id
        WHERE c.owner_user_id = ? AND c.group_id = ? AND g.is_temp = 0`,
    )
    .get(userId, gruppeId);
}

/** The groups this user may pick in the map's group selector. */
export function kartenGruppenFuer(user: Pick<SessionUser, 'id' | 'isGm'>): KartenGruppe[] {
  if (user.isGm) {
    return db.prepare('SELECT id, name FROM groups WHERE is_temp = 0 ORDER BY name COLLATE NOCASE').all() as KartenGruppe[];
  }
  return db
    .prepare(
      `SELECT DISTINCT g.id, g.name FROM characters c JOIN groups g ON g.id = c.group_id
        WHERE c.owner_user_id = ? AND g.is_temp = 0 ORDER BY g.name COLLATE NOCASE`,
    )
    .all(user.id) as KartenGruppe[];
}

/** Parses `?gruppe=`; anything that isn't a positive integer counts as absent. */
export function gruppeAusAnfrage(wert: unknown): number | null {
  const s = Array.isArray(wert) ? wert[0] : wert;
  if (typeof s !== 'string' || !/^\d{1,10}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

/**
 * The viewer for this request, or null = answer 404. `gruppe` is the group
 * the client says it is looking as.
 */
export function betrachterFuer(user: Pick<SessionUser, 'id' | 'isGm'>, gruppe: number | null): KartenBetrachter | null {
  if (user.isGm) {
    if (gruppe === null) return { istGm: true, gruppeId: null };
    return istFesteGruppe(gruppe) ? { istGm: true, gruppeId: gruppe } : null;
  }
  if (gruppe === null || !istMitglied(user.id, gruppe)) return null;
  return { istGm: false, gruppeId: gruppe };
}
