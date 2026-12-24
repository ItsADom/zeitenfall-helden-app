// Calendar topics on the live channel (live/hub.ts): `kalender:<gruppeId>`.
//
// A change that only the GM can see (a private entry) is announced only to
// GMs, so players cannot even learn WHEN the GM writes private notes.
import { db } from '../db.js';
import { melde, registriereThema } from '../live/hub.js';

registriereThema('kalender', (user, gruppeId) => {
  if (!db.prepare('SELECT 1 FROM groups WHERE id = ? AND is_temp = 0').get(gruppeId)) return null;
  if (user.isGm) return true;
  return db.prepare('SELECT 1 FROM characters WHERE owner_user_id = ? AND group_id = ?').get(user.id, gruppeId) ? true : null;
});

/** Tells everyone looking at this group's calendar to refetch; `nurGm` for changes only the GM sees. */
export function meldeKalenderAenderung(gruppeId: number, nurGm = false): void {
  melde('kalender', gruppeId, (_k, user) => !nurGm || user.isGm);
}

/** For the global weekday anchor: every open calendar refetches. */
export function meldeAllenKalendern(): void {
  melde('kalender', 'alle');
}
