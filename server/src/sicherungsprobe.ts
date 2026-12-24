// Restore drill: does this backup actually come back?
//
//   npm run backup:probe -- <helden-JJJJ-MM-TT.db> [--bilder <helden-assets-….db>] [--behalten]
//
// Works on a COPY in a fresh scratch folder and never on the file it is given:
//   1. integrity check of the copy (same check backup.ts runs on every backup)
//   2. row counts per table, as stored
//   3. a full boot against the copy: schema migrations, seed, the re-derive
//      passes (nachziehen.ts), exactly what index.ts runs, so the drill is a
//      migration test of the CURRENT code against REAL old data
//   4. integrity check again, row counts again, side by side
//
// The image database is a scratch file too (empty, or a copy of --bilder), so
// nothing here can reach the real helden-assets.db. The asset sweep, the backup
// schedule and the Discord mirror are never started: they live in index.ts,
// which this script does not import.
//
// Exit code 0 = the backup restores, 1 = it does not (or bad arguments).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
// Static imports run BEFORE the env below is set, so none of them may open a
// database: sicherungPruefen.ts imports nothing that does. Everything that
// touches db.js comes in through the dynamic imports further down.
import { pruefeSicherung } from './sicherungPruefen.js';

interface Zaehlung {
  userVersion: number;
  zeilen: Map<string, number>;
}

function zaehle(datenbank: Database.Database): Zaehlung {
  const tabellen = datenbank
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string; sql: string | null }[];
  // FTS5 keeps its index in shadow tables (<name>_data, _idx, …): noise here.
  const virtuell = tabellen.filter((t) => /^CREATE VIRTUAL TABLE/i.test(t.sql ?? '')).map((t) => t.name);
  const zeilen = new Map<string, number>();
  for (const t of tabellen) {
    if (virtuell.some((v) => t.name.startsWith(v + '_'))) continue;
    const n = (datenbank.prepare(`SELECT COUNT(*) AS n FROM "${t.name.replace(/"/g, '""')}"`).get() as { n: number }).n;
    zeilen.set(t.name, n);
  }
  return { userVersion: Number(datenbank.pragma('user_version', { simple: true })), zeilen };
}

function argumente(argv: string[]): { datei: string; bilder: string | null; behalten: boolean } | null {
  let datei: string | null = null;
  let bilder: string | null = null;
  let behalten = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--behalten') behalten = true;
    else if (a === '--bilder') bilder = argv[++i] ?? null;
    else if (!a.startsWith('--') && !datei) datei = a;
    else return null;
  }
  if (!datei) return null;
  // `npm run … -w server` runs in server/; resolve against where it was typed.
  const basis = process.env.INIT_CWD ?? process.cwd();
  return { datei: path.resolve(basis, datei), bilder: bilder ? path.resolve(basis, bilder) : null, behalten };
}

async function main(): Promise<number> {
  const arg = argumente(process.argv.slice(2));
  if (!arg) {
    console.error('Aufruf: npm run backup:probe -- <helden-JJJJ-MM-TT.db> [--bilder <helden-assets-….db>] [--behalten]');
    return 1;
  }
  for (const f of [arg.datei, arg.bilder]) {
    if (f && !fs.existsSync(f)) {
      console.error(`Datei nicht gefunden: ${f}`);
      return 1;
    }
  }
  const wal = arg.datei + '-wal';
  if (fs.existsSync(wal) && fs.statSync(wal).size > 0) {
    console.warn(
      `Achtung: neben der Datei liegt eine nicht leere ${path.basename(wal)}. Das ist vermutlich eine laufende ` +
        'Datenbank und keine Sicherung; geprüft wird nur der Stand der Hauptdatei ohne die Änderungen in der WAL.',
    );
  }

  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'helden-sicherungsprobe-'));
  const kopie = path.join(ordner, 'helden.db');
  const bilderKopie = path.join(ordner, 'helden-assets.db');
  fs.copyFileSync(arg.datei, kopie);
  if (arg.bilder) fs.copyFileSync(arg.bilder, bilderKopie);
  console.log(`Sicherung:     ${arg.datei}`);
  if (arg.bilder) console.log(`Bilder:        ${arg.bilder}`);
  console.log(`Arbeitskopie:  ${ordner}`);

  let erfolgreich = false;
  try {
    // 1. Integrity of the copy, as stored.
    const vorPruefung = pruefeSicherung(kopie);
    if (!vorPruefung.ok) {
      console.error(`\n✗ Die Sicherung ist beschädigt:\n${vorPruefung.meldung}`);
      return 1;
    }
    if (arg.bilder) {
      const b = pruefeSicherung(bilderKopie);
      if (!b.ok) {
        console.error(`\n✗ Die Bilder-Sicherung ist beschädigt:\n${b.meldung}`);
        return 1;
      }
    }
    console.log(`\n✓ Datei intakt (${vorPruefung.fkVerstoesse} Fremdschlüssel-Verstöße)`);

    // 2. Counts as stored.
    const roh = new Database(kopie, { readonly: true });
    const vorher = zaehle(roh);
    roh.close();

    // 3. Boot against the copy. The env is set before the dynamic imports:
    //    db.ts and assets/db.ts open their file the moment they are loaded.
    process.env.HELDEN_DB = kopie;
    process.env.HELDEN_ASSETS_DB = bilderKopie;
    process.env.BACKUP_DIR = path.join(ordner, 'backups');
    // A backup always has users, so seed() creates no account; this only makes
    // sure an environment that happens to be set cannot add one to the copy.
    delete process.env.ADMIN_USER;
    delete process.env.ADMIN_PASSWORD;
    let db: Database.Database;
    try {
      ({ db } = await import('./db.js'));
      // Tripwire: if anything had loaded db.js / assets/db.js before the env
      // was set, these would name the REAL files. Stop before any migration runs.
      const { ASSETS_PFAD } = await import('./assets/db.js');
      if (path.resolve(db.name) !== path.resolve(kopie) || path.resolve(ASSETS_PFAD) !== path.resolve(bilderKopie)) {
        console.error(
          `\n✗ Abgebrochen: die Datenbank zeigt nicht auf die Arbeitskopie (${db.name}, ${ASSETS_PFAD}). ` +
            'Das ist ein Fehler im Skript. Seed und Nachziehen liefen nicht; db.ts hat beim Laden aber schon ' +
            'sein Schema auf diese Datei angewendet, so wie es jeder Serverstart tut.',
        );
        return 1;
      }
      await import('./schema.js');
      await import('./seed.js');
      const { datenNachziehen } = await import('./nachziehen.js');
      datenNachziehen();
    } catch (e) {
      console.error('\n✗ Der Start auf dieser Sicherung ist gescheitert (Migration oder Nachziehen):');
      console.error(e);
      return 1;
    }

    // 4. Integrity and counts after the boot.
    const nachIntegritaet = (db.pragma('integrity_check') as { integrity_check: string }[]).map((z) => z.integrity_check);
    const nachher = zaehle(db);
    db.close();

    console.log(`\nSchema-Version (user_version): ${vorher.userVersion} → ${nachher.userVersion}`);
    const namen = [...new Set([...vorher.zeilen.keys(), ...nachher.zeilen.keys()])].sort();
    const breite = Math.max(...namen.map((n) => n.length), 7);
    console.log(`\n${'Tabelle'.padEnd(breite)}  ${'vorher'.padStart(8)}  ${'nachher'.padStart(8)}`);
    const weniger: string[] = [];
    for (const n of namen) {
      const v = vorher.zeilen.get(n);
      const w = nachher.zeilen.get(n);
      if (!v && !w) continue; // empty both times: not worth a line
      let notiz = '';
      if (v === undefined) notiz = '  (neu)';
      else if (w === undefined) notiz = '  (entfernt)';
      else if (w < v) notiz = '  ← weniger';
      if (w !== undefined && v !== undefined && w < v) weniger.push(n);
      console.log(`${n.padEnd(breite)}  ${String(v ?? '–').padStart(8)}  ${String(w ?? '–').padStart(8)}${notiz}`);
    }

    if (!(nachIntegritaet.length === 1 && nachIntegritaet[0] === 'ok')) {
      console.error(`\n✗ Nach dem Start ist die Datenbank beschädigt:\n${nachIntegritaet.slice(0, 5).join('\n')}`);
      return 1;
    }
    if (weniger.length > 0) {
      // Not a failure on its own: a migration may legitimately fold rows
      // together (an old tab moved into a list). But it is what to look at.
      console.warn(`\nHinweis: weniger Zeilen nach dem Start in ${weniger.join(', ')}. Prüfen, ob das eine gewollte Migration ist.`);
    }
    console.log('\n✓ Die Sicherung lässt sich mit dem aktuellen Stand starten.');
    erfolgreich = true;
    return 0;
  } finally {
    if (arg.behalten || !erfolgreich) console.log(`\nArbeitskopie bleibt liegen: ${ordner}`);
    else fs.rmSync(ordner, { recursive: true, force: true });
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
