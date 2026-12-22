// The safety net under the cleanup hooks.
//
// SQLite has no cross-database foreign key, so deleting a wiki page or a
// character cannot cascade into helden-assets.db. Explicit hooks do that job —
// and hooks get missed: a delete path added later, a crash between the two
// writes, a row inserted by hand. This sweep is what makes „missed" mean „gone
// next week" instead of „never".
//
// It lives here rather than in assets/store.ts because it is the one piece that
// must know BOTH databases: the store deliberately knows nothing about
// helden.db, and gets handed the live id set instead.
//
// Soft-deleted wiki pages still have their row in wiki_pages, so a page in the
// trash keeps its pictures — restoring it has to bring them back.
//
// The sweep trusts helden.db to say which owners exist. That is only safe if
// helden.db is the RIGHT one, so three guards sit in front of every image it
// touches (each one for a case that has happened or nearly happened):
//
//  1. Pair marker. Both files carry the same random id (helden.db in app_meta,
//     helden-assets.db in its own meta table). A mismatch, or a marker missing
//     on one side while the image file holds images, means "these two files do
//     not belong together" (HELDEN_DB pointed at an empty or throwaway database,
//     an old backup from before the marker): the sweep does nothing. A missing
//     marker is only filled in on its own where the image file is empty, since
//     there is nothing to lose then; otherwise an admin confirms the pair in the
//     Wartung tab.
//  2. Brake. A run that would orphan more than BREMSE_ANTEIL of all owners (and
//     more than BREMSE_MIN) does nothing either: no real delete path removes a
//     quarter of all characters, pages and maps between two runs. Owners are
//     counted, not images, so one deleted map with its hundreds of tiles counts
//     once. An admin can run it once without the brake.
//  3. Quarantine. Even a run that passes both moves orphans into
//     assets_quarantaene instead of deleting them, and only deletes them for
//     good after ASSETS_QUARANTAENE_TAGE days. This is what covers a restore of
//     an older helden.db (the pair matches, the numbers look normal, and every
//     image newer than the backup is an "orphan"): they stay recoverable, and
//     because nothing reads the quarantine table, an owner id that helden.db
//     hands out again later never inherits somebody else's picture.
import { randomUUID } from 'node:crypto';
import type { AufraeumLauf, BilderAufraeumStatus } from 'shared';
import { db } from '../db.js';
import { assetsDb } from './db.js';
import type { OwnerTyp } from './store.js';
import {
  besitzerMitBildern,
  bilderAnzahl,
  leereQuarantaene,
  leseAssetsMeta,
  quarantaeneInhalt,
  schreibeAssetsMeta,
  stelleUnterQuarantaene,
} from './store.js';

const BREMSE_ANTEIL = 0.25;
const BREMSE_MIN = 5;
const MAX_GELISTET = 50;
const TAG_MS = 24 * 60 * 60 * 1000;

// `|| 30` like the other env reads: an empty or broken value must never turn
// into 0, which would switch the quarantine off without anyone noticing.
export const quarantaeneTage = (): number => {
  const n = Number(process.env.ASSETS_QUARANTAENE_TAGE);
  return Number.isFinite(n) && n > 0 ? n : 30;
};

const ids = (sql: string): Set<number> =>
  new Set((db.prepare(sql).all() as { id: number }[]).map((r) => r.id));

/**
 * Which ids exist, per owner type. Every type that can own an image must be
 * here: a type missing from this list is never swept (safe), a wrong query
 * would orphan a whole type (which the brake catches).
 */
const BESITZER: [OwnerTyp, string][] = [
  ['wiki', 'SELECT id FROM wiki_pages'],
  ['character', 'SELECT id FROM characters'],
  ['group', 'SELECT id FROM groups'],
  // Nutzer besitzen kein Bild, aber ihren eigenen Benachrichtigungston.
  ['user', 'SELECT id FROM users'],
  // Sicherheitsnetz hinter den Lösch-Hooks in board.ts/routes.ts, siehe die
  // owner_type-Kommentar in assets/store.ts.
  ['board', 'SELECT id FROM boards'],
  // Häuser behalten ihre id (verwalteHaeuser aktualisiert in place), sonst wäre
  // das hier ein Löschauftrag für jede Galerie nach jedem Speichern.
  ['house', 'SELECT id FROM group_houses'],
  // Weltkarte: ALLE Zeilen, auch weich gelöschte — eine Karte, die sich
  // wiederherstellen lässt, muss mit ihrem Bild zurückkommen.
  ['map', 'SELECT id FROM maps'],
];

// --- helden.db side of the bookkeeping (app_meta) ---

const PAAR_SCHLUESSEL = 'assets:paar';
const LAUF_SCHLUESSEL = 'assets:aufraeumen';

function leseAppMeta(key: string): string | null {
  return (db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
}

function schreibeAppMeta(key: string, value: string): void {
  db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

// --- 1. Pair marker ---

export type PaarErgebnis = { ok: true } | { ok: false; meldung: string };

/**
 * Do helden.db and helden-assets.db belong together? Fills in a missing marker
 * where that is safe (see the header). Writes nothing when the answer is no.
 */
export function pruefePaar(): PaarErgebnis {
  if (!assetsDb()) return { ok: false, meldung: 'Die Bilddatenbank ist nicht geöffnet.' };
  const helden = leseAppMeta(PAAR_SCHLUESSEL);
  const bilder = leseAssetsMeta('paar');
  const { aktiv, quarantaene } = bilderAnzahl();
  const bilderLeer = aktiv + quarantaene === 0;

  if (helden && bilder) {
    return helden === bilder
      ? { ok: true }
      : { ok: false, meldung: 'helden.db und helden-assets.db tragen verschiedene Paar-Kennungen: Die Bilder gehören zu einer anderen helden.db.' };
  }
  if (!helden && !bilder) {
    // First run with markers at all (right after the update that brought them),
    // or a brand-new installation. The brake still stands behind this.
    const neu = randomUUID();
    schreibeAppMeta(PAAR_SCHLUESSEL, neu);
    schreibeAssetsMeta('paar', neu);
    return { ok: true };
  }
  if (bilderLeer) {
    // One side has a marker, and the image file holds nothing: nothing to lose,
    // so the image file simply joins the pair (or helden.db joins it).
    const id = (helden ?? bilder)!;
    schreibeAppMeta(PAAR_SCHLUESSEL, id);
    schreibeAssetsMeta('paar', id);
    return { ok: true };
  }
  return helden
    ? { ok: false, meldung: 'Die Bilddatenbank enthält Bilder, aber keine Paar-Kennung (etwa ein älterer Stand von vor der Kennung).' }
    : {
        ok: false,
        meldung: 'helden.db hat keine Paar-Kennung, die Bilddatenbank schon: helden.db ist neu, leer, eine andere oder ein älterer Stand.',
      };
}

/**
 * The admin's "these two files belong together" (Wartung tab), for a pair the
 * check refused: the image file's marker wins (or a new one for both).
 */
export function bestaetigePaar(): void {
  if (!assetsDb()) throw new Error('Die Bilddatenbank ist nicht geöffnet.');
  const id = leseAssetsMeta('paar') ?? randomUUID();
  schreibeAppMeta(PAAR_SCHLUESSEL, id);
  schreibeAssetsMeta('paar', id);
  console.warn('[assets] Paar von Hand bestätigt: helden.db und helden-assets.db gelten jetzt als zusammengehörig');
}

// --- the run ---

function merke(lauf: AufraeumLauf): AufraeumLauf {
  try {
    schreibeAppMeta(LAUF_SCHLUESSEL, JSON.stringify(lauf));
  } catch (err) {
    console.error('[assets] Ergebnis des Aufräumens ließ sich nicht speichern:', err);
  }
  return lauf;
}

/** One sweep. `ohneBremse` is only ever set by an admin's explicit "trotzdem aufräumen". */
export function fegeVerwaisteBilder({ ohneBremse = false }: { ohneBremse?: boolean } = {}): AufraeumLauf {
  const leer = { verwaist: [], verwaistAnzahl: 0, besitzerGesamt: 0, bilderVerschoben: 0, endgueltigGeloescht: 0, meldung: '' };
  try {
    const paar = pruefePaar();
    if (!paar.ok) {
      // Loud on purpose, and every time: until someone looks, nothing is cleaned up.
      console.warn(`[assets] Aufräumen übersprungen: ${paar.meldung}`);
      return merke({ ...leer, zeit: Date.now(), art: 'paar', meldung: paar.meldung });
    }

    let besitzerGesamt = 0;
    const verwaistJeTyp: [OwnerTyp, number[]][] = [];
    for (const [typ, sql] of BESITZER) {
      const mitBildern = besitzerMitBildern(typ);
      besitzerGesamt += mitBildern.length;
      if (mitBildern.length === 0) continue;
      const lebend = ids(sql);
      const verwaist = mitBildern.filter((id) => !lebend.has(id));
      if (verwaist.length > 0) verwaistJeTyp.push([typ, verwaist]);
    }
    const verwaistAnzahl = verwaistJeTyp.reduce((n, [, l]) => n + l.length, 0);
    const verwaist = verwaistJeTyp.flatMap(([ownerType, l]) => l.map((ownerId) => ({ ownerType, ownerId }))).slice(0, MAX_GELISTET);
    const basis = { verwaist, verwaistAnzahl, besitzerGesamt };

    if (!ohneBremse && verwaistAnzahl > BREMSE_MIN && verwaistAnzahl > besitzerGesamt * BREMSE_ANTEIL) {
      const meldung =
        `${verwaistAnzahl} von ${besitzerGesamt} Bild-Besitzern fehlen in helden.db. So viele verschwinden nicht ` +
        'auf einmal: Es wurde nichts verschoben.';
      console.warn(`[assets] Aufräumen gebremst: ${meldung}`);
      return merke({ ...leer, ...basis, zeit: Date.now(), art: 'gebremst', meldung });
    }

    const jetzt = Date.now();
    let bilderVerschoben = 0;
    for (const [typ, l] of verwaistJeTyp) bilderVerschoben += stelleUnterQuarantaene(typ, l, jetzt);
    const endgueltigGeloescht = leereQuarantaene(jetzt - quarantaeneTage() * TAG_MS);

    // Loud on purpose: a sweeper that quietly moves things is indistinguishable
    // from a bug that quietly moves things.
    for (const [typ, l] of verwaistJeTyp) {
      console.log(`[assets] verwaiste Bilder in Quarantäne (${typ}: ${l.join(', ')})`);
    }
    if (bilderVerschoben > 0) console.log(`[assets] ${bilderVerschoben} Bild(er) in Quarantäne verschoben`);
    if (endgueltigGeloescht > 0) {
      console.log(`[assets] ${endgueltigGeloescht} Bild(er) nach ${quarantaeneTage()} Tagen Quarantäne endgültig gelöscht`);
    }
    return merke({ ...leer, ...basis, zeit: jetzt, art: 'aufgeraeumt', bilderVerschoben, endgueltigGeloescht });
  } catch (err) {
    console.error('[assets] Aufräumen verwaister Bilder fehlgeschlagen:', err);
    return merke({ ...leer, zeit: Date.now(), art: 'fehler', meldung: err instanceof Error ? err.message : String(err) });
  }
}

/** What the Wartung tab shows. Read-only: checking the pair here never writes a marker. */
export function aufraeumStatus(): BilderAufraeumStatus {
  let letzterLauf: AufraeumLauf | null = null;
  try {
    const roh = leseAppMeta(LAUF_SCHLUESSEL);
    letzterLauf = roh ? (JSON.parse(roh) as AufraeumLauf) : null;
  } catch {
    letzterLauf = null;
  }
  const offen = assetsDb() !== null;
  const helden = leseAppMeta(PAAR_SCHLUESSEL);
  const bilder = offen ? leseAssetsMeta('paar') : null;
  const paarOk = !offen ? null : !!helden && helden === bilder;
  return {
    paarOk,
    paarMeldung: paarOk === false ? (letzterLauf?.art === 'paar' ? letzterLauf.meldung : 'Die Paar-Kennungen stimmen nicht überein.') : '',
    letzterLauf,
    bilder: bilderAnzahl().aktiv,
    quarantaeneTage: quarantaeneTage(),
    quarantaene: quarantaeneInhalt(),
  };
}

/** Weekly, alongside the images' own backup — they change on the same rhythm. */
export function startAssetSweep(): void {
  const stunden = Number(process.env.BACKUP_ASSETS_INTERVAL_HOURS) || 168;
  fegeVerwaisteBilder();
  setInterval(() => fegeVerwaisteBilder(), stunden * 60 * 60 * 1000).unref();
}
