// The integrity check for one backup file. Its own module on purpose: it must
// import NOTHING that opens a database (db.js, assets/db.js, or anything that
// pulls them in). The restore drill (sicherungsprobe.ts) imports it statically,
// and a hoisted import of db.js would open the REAL helden.db before the drill
// can point HELDEN_DB at its scratch copy.
import fs from 'node:fs';
import Database from 'better-sqlite3';
import type { Database as DatenbankTyp } from 'better-sqlite3';
import type { SicherungsPruefung } from 'shared';

/**
 * Checks one backup file: does SQLite consider it intact? Opened read-only, so
 * the check itself cannot change it. Used by backup.ts and by the restore drill (sicherungsprobe.ts).
 *
 * `foreign_key_check` is counted but does NOT fail the backup: the live
 * database may carry old orphan rows from before a constraint existed, and a
 * check that rejects every backup for that would protect nothing. Only a failed
 * `integrity_check` (a damaged file) does.
 */
export function pruefeSicherung(datei: string): Omit<SicherungsPruefung, 'datei' | 'zeit'> {
  // Only sidecars this check creates get removed afterwards. Ones that were
  // already there belong to whoever has the file open (pointed at a live
  // database by mistake, its -wal holds committed data that is not in the
  // main file yet) and must never be touched.
  const sidecars = ['-wal', '-shm'].map((s) => datei + s).filter((f) => !fs.existsSync(f));
  let pruefling: DatenbankTyp | null = null;
  try {
    pruefling = new Database(datei, { readonly: true, fileMustExist: true });
    const zeilen = (pruefling.pragma('integrity_check') as { integrity_check: string }[]).map((z) => z.integrity_check);
    const ok = zeilen.length === 1 && zeilen[0] === 'ok';
    const fkVerstoesse = (pruefling.pragma('foreign_key_check') as unknown[]).length;
    return { ok, meldung: ok ? '' : zeilen.slice(0, 5).join('\n'), fkVerstoesse };
  } catch (e) {
    return { ok: false, meldung: e instanceof Error ? e.message : String(e), fkVerstoesse: 0 };
  } finally {
    pruefling?.close();
    // Opening a WAL-mode file leaves -wal/-shm next to it even read-only (on
    // Windows a read-only connection cannot remove them). The ones created here
    // are empty, and would otherwise travel along under the final name after
    // the rename.
    for (const f of sidecars) fs.rmSync(f, { force: true });
  }
}
