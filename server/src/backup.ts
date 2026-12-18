import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import type { Database as DatenbankTyp } from 'better-sqlite3';
import type { SicherungsPruefung, SicherungsReihe } from 'shared';
import { db } from './db.js';
import { assetsDb } from './assets/db.js';

// Sicherung der SQLite-Dateien über die Online-Backup-API von better-sqlite3:
// läuft im laufenden Betrieb und ist WAL-sicher — ein bloßes Kopieren der
// .db-Datei wäre es nicht.
//
// ZWEI Zeitpläne, nicht einer. helden.db ist klein, ändert sich ständig und
// wird täglich gesichert. helden-assets.db enthält Bilder: groß, selten
// geändert — täglich mitzukopieren würde jede Tagessicherung vervielfachen.
// Deshalb wöchentlich, mit eigenem Dateinamen-Präfix und eigenem
// Aufbewahrungsfenster.
//
// Die beiden Aufräum-Regeln dürfen sich nicht in die Quere kommen: jeder Plan
// bekommt einen eigenen Ausdruck, der NUR seine eigenen Dateien trifft
// (helden-2026-08-17.db vs. helden-assets-2026-08-17.db).

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');

const BACKUP_DIR = process.env.BACKUP_DIR ?? path.join(dataDir, 'backups');

const dayStamp = (d = new Date()) => d.toISOString().slice(0, 10); // YYYY-MM-DD

export interface SicherungsPlan {
  /** Dateiname-Präfix, zugleich der Name im Protokoll. */
  prefix: string;
  /** Wird erst beim Lauf geholt: die Bilddatenbank öffnet sich träge. */
  quelle: () => DatenbankTyp | null;
  keep: number;
  intervalHours: number;
}

// Genau der eigene Präfix, nicht mehr: 'helden' darf 'helden-assets-…' nicht
// mitzählen, sonst löschen sich die beiden Fenster gegenseitig auf.
const dateiMuster = (prefix: string) => new RegExp(`^${prefix}-\\d{4}-\\d{2}-\\d{2}\\.db$`);

function prune(prefix: string, keep: number): void {
  const muster = dateiMuster(prefix);
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => muster.test(f))
    .sort(); // Dateiname sortiert = chronologisch
  for (const f of files.slice(0, Math.max(0, files.length - keep))) {
    // Sidecars mitnehmen, falls die Sicherung zwischenzeitlich geöffnet wurde
    for (const suffix of ['', '-wal', '-shm']) {
      fs.rmSync(path.join(BACKUP_DIR, f + suffix), { force: true });
    }
  }
}


/**
 * Checks one backup file: does SQLite consider it intact? Opened read-only, so
 * the check itself cannot change it. Exported for the restore drill
 * (scripts/sicherungsprobe.ts), which runs the same check before anything else.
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

// The last check per series, kept in app_meta so the Wartung tab still shows it
// after a restart (a restart on a day that already has its backup checks nothing).
const pruefSchluessel = (prefix: string) => `sicherung:pruefung:${prefix}`;

function merkePruefung(prefix: string, pruefung: SicherungsPruefung): void {
  db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    pruefSchluessel(prefix),
    JSON.stringify(pruefung),
  );
}

export function letztePruefung(prefix: string): SicherungsPruefung | null {
  const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(pruefSchluessel(prefix)) as { value: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value) as SicherungsPruefung;
  } catch {
    return null;
  }
}

// Sicherung für den heutigen Tag anlegen. Eine bereits vorhandene wird bewusst
// NICHT überschrieben: sonst könnte ein Neustart mit beschädigtem Stand die
// gute Kopie des Tages ersetzen.
//
// Every new file is checked BEFORE it gets its final name, and the old backups
// are only pruned after a check passed. Without that, a database that is
// quietly damaged would push the last good copies out of the window within
// BACKUP_KEEP days. A failed check keeps the file as `<name>.defekt` for
// inspection (the pattern ignores it, so it is neither counted nor pruned nor
// copied to OneDrive) and leaves today's slot empty, so the next run tries again.
export async function backupNow(plan: SicherungsPlan): Promise<string | null> {
  const quelle = plan.quelle();
  if (!quelle) return null;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const name = `${plan.prefix}-${dayStamp()}.db`;
  const target = path.join(BACKUP_DIR, name);
  if (fs.existsSync(target)) return null;

  // Erst in eine temporäre Datei sichern, dann umbenennen — so entsteht nie
  // eine halbfertige Datei unter dem endgültigen Namen.
  const tmp = `${target}.part`;
  fs.rmSync(tmp, { force: true }); // Rest eines abgebrochenen Laufs
  await quelle.backup(tmp);

  const pruefung: SicherungsPruefung = { datei: name, zeit: Date.now(), ...pruefeSicherung(tmp) };
  merkePruefung(plan.prefix, pruefung);
  if (!pruefung.ok) {
    const defekt = `${target}.defekt`;
    fs.rmSync(defekt, { force: true });
    fs.renameSync(tmp, defekt);
    throw new Error(`Sicherung ${name} ist beschädigt und wurde als ${path.basename(defekt)} beiseitegelegt: ${pruefung.meldung}`);
  }
  if (pruefung.fkVerstoesse > 0) {
    console.warn(`[sicherung] ${name}: ${pruefung.fkVerstoesse} Fremdschlüssel-Verstöße (Datei ist trotzdem intakt)`);
  }
  fs.renameSync(tmp, target);
  prune(plan.prefix, plan.keep);
  return target;
}

export function scheduleBackup(plan: SicherungsPlan): void {
  const run = () =>
    void backupNow(plan)
      .then((file) => {
        if (file) console.log(`Sicherung angelegt: ${file}`);
      })
      .catch((e) => console.error(`Sicherung (${plan.prefix}) fehlgeschlagen:`, e));
  run();
  setInterval(run, plan.intervalHours * 60 * 60 * 1000).unref();
  console.log(
    `Sicherungen ${plan.prefix}: ${BACKUP_DIR} (alle ${plan.intervalHours} h, ${plan.keep} Stück aufbewahrt)`,
  );
}

/** Both series: helden.db daily, helden-assets.db weekly. Read once, at first use. */
function plaene(): SicherungsPlan[] {
  return [
    {
      prefix: 'helden',
      quelle: () => db,
      keep: Number(process.env.BACKUP_KEEP) || 3,
      intervalHours: Number(process.env.BACKUP_INTERVAL_HOURS) || 24,
    },
    {
      prefix: 'helden-assets',
      quelle: assetsDb,
      // 8 Wochensicherungen ≈ zwei Monate. Bilder ändern sich selten; eine
      // versehentlich gelöschte Karte fällt eher nach Wochen auf als nach Tagen.
      keep: Number(process.env.BACKUP_ASSETS_KEEP) || 8,
      intervalHours: Number(process.env.BACKUP_ASSETS_INTERVAL_HOURS) || 168,
    },
  ];
}

export function startBackupSchedule(): void {
  for (const plan of plaene()) scheduleBackup(plan);
}

/** What the Wartung tab shows: the files of each series and its last check. */
export function sicherungsStatus(): SicherungsReihe[] {
  const alle = fs.existsSync(BACKUP_DIR) ? fs.readdirSync(BACKUP_DIR) : [];
  return plaene().map((plan) => {
    const muster = dateiMuster(plan.prefix);
    const neuesteZuerst = (a: string, b: string) => b.localeCompare(a);
    return {
      prefix: plan.prefix,
      intervalHours: plan.intervalHours,
      keep: plan.keep,
      dateien: alle
        .filter((f) => muster.test(f))
        .sort(neuesteZuerst)
        .map((datei) => ({ datei, bytes: fs.statSync(path.join(BACKUP_DIR, datei)).size })),
      defekt: alle.filter((f) => f.endsWith('.defekt') && muster.test(f.slice(0, -'.defekt'.length))).sort(neuesteZuerst),
      letztePruefung: letztePruefung(plan.prefix),
    };
  });
}
