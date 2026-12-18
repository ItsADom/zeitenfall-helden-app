// backup.ts: every new backup is checked before it gets its final name, and the
// old ones are only pruned after a check passed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database as DatenbankTyp } from 'better-sqlite3';
import type * as BackupModul from '../src/backup.js';
import { pruefeSicherung } from '../src/sicherungPruefen.js';

// BACKUP_DIR is read when backup.ts is imported, so it is set first and the
// module is imported dynamically (static imports would be hoisted above this).
const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'helden-backup-test-'));
process.env.BACKUP_DIR = ordner;
let b: typeof BackupModul;
beforeAll(async () => {
  await import('./helpers.js');
  b = await import('../src/backup.js');
});
afterAll(() => {
  fs.rmSync(ordner, { recursive: true, force: true });
});

const heute = new Date().toISOString().slice(0, 10);
const dateien = () => fs.readdirSync(ordner).sort();
const leeren = () => {
  for (const f of fs.readdirSync(ordner)) fs.rmSync(path.join(ordner, f));
};

function quellDatenbank(): DatenbankTyp {
  const d = new Database(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'helden-quelle-')), 'quelle.db'));
  d.pragma('journal_mode = WAL');
  d.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, x TEXT); INSERT INTO t (x) VALUES (\'eins\'), (\'zwei\');');
  return d;
}

/** A plain SQLite file, then pages 2+ overwritten with junk: opens, but is damaged. */
function beschaedigteDatei(ziel: string): void {
  const d = new Database(ziel);
  d.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, x TEXT); CREATE INDEX i ON t (x);');
  const ins = d.prepare('INSERT INTO t (x) VALUES (?)');
  d.transaction(() => {
    for (let i = 0; i < 2000; i++) ins.run(`zeile ${i} `.repeat(5));
  })();
  d.close();
  const fd = fs.openSync(ziel, 'r+');
  fs.writeSync(fd, Buffer.alloc(4096 * 3, 0xab), 0, 4096 * 3, 4096 * 2);
  fs.closeSync(fd);
}

describe('pruefeSicherung', () => {
  it('passes an intact file and leaves no sidecars behind', async () => {
    const datei = path.join(ordner, 'pruef-ok.db');
    await quellDatenbank().backup(datei);
    expect(pruefeSicherung(datei)).toEqual({ ok: true, meldung: '', fkVerstoesse: 0 });
    expect(fs.existsSync(datei + '-wal') || fs.existsSync(datei + '-shm')).toBe(false);
    leeren();
  });

  it('fails a damaged file and says why', () => {
    const datei = path.join(ordner, 'pruef-kaputt.db');
    beschaedigteDatei(datei);
    const r = pruefeSicherung(datei);
    expect(r.ok).toBe(false);
    expect(r.meldung).not.toBe('');
    leeren();
  });

  it("never removes sidecars it did not create (a live database's WAL)", async () => {
    const datei = path.join(ordner, 'pruef-live.db');
    await quellDatenbank().backup(datei);
    fs.writeFileSync(datei + '-wal', '');
    pruefeSicherung(datei);
    expect(fs.existsSync(datei + '-wal')).toBe(true);
    leeren();
  });

  it('fails a file that is not a database at all', () => {
    const datei = path.join(ordner, 'pruef-text.db');
    fs.writeFileSync(datei, 'das ist keine Datenbank, sondern nur Text '.repeat(200));
    expect(pruefeSicherung(datei).ok).toBe(false);
    leeren();
  });
});

describe('backupNow', () => {
  it('writes a checked backup, records the check and prunes to `keep`', async () => {
    leeren();
    for (const tag of ['2020-01-01', '2020-01-02', '2020-01-03']) fs.writeFileSync(path.join(ordner, `probe-${tag}.db`), 'alt');
    const quelle = quellDatenbank();
    const ziel = await b.backupNow({ prefix: 'probe', quelle: () => quelle, keep: 2, intervalHours: 24 });
    expect(ziel).toBe(path.join(ordner, `probe-${heute}.db`));
    expect(dateien()).toEqual(['probe-2020-01-03.db', `probe-${heute}.db`]);
    expect(b.letztePruefung('probe')).toMatchObject({ datei: `probe-${heute}.db`, ok: true });

    // The backup really holds the data.
    const kopie = new Database(ziel!, { readonly: true });
    expect(kopie.prepare('SELECT COUNT(*) AS n FROM t').get()).toEqual({ n: 2 });
    kopie.close();

    // A second run on the same day changes nothing.
    expect(await b.backupNow({ prefix: 'probe', quelle: () => quelle, keep: 2, intervalHours: 24 })).toBeNull();
  });

  it('sets a damaged backup aside and keeps every older backup', async () => {
    leeren();
    for (const tag of ['2020-01-01', '2020-01-02', '2020-01-03']) fs.writeFileSync(path.join(ordner, `kaputt-${tag}.db`), 'alt');
    // A source whose backup comes out damaged, as a failing disk would produce.
    const quelle = { backup: async (ziel: string) => beschaedigteDatei(ziel) } as unknown as DatenbankTyp;
    await expect(b.backupNow({ prefix: 'kaputt', quelle: () => quelle, keep: 1, intervalHours: 24 })).rejects.toThrow(/beschädigt/);

    expect(dateien()).toEqual([
      'kaputt-2020-01-01.db',
      'kaputt-2020-01-02.db',
      'kaputt-2020-01-03.db',
      `kaputt-${heute}.db.defekt`,
    ]);
    expect(b.letztePruefung('kaputt')).toMatchObject({ datei: `kaputt-${heute}.db`, ok: false });
  });
});

describe('sicherungsStatus', () => {
  it('lists both series newest first, with the broken files apart', () => {
    leeren();
    for (const f of ['helden-2020-01-01.db', 'helden-2020-01-02.db', 'helden-assets-2020-01-01.db', 'helden-2020-01-03.db.defekt', 'fremd.txt']) {
      fs.writeFileSync(path.join(ordner, f), 'x');
    }
    const [daten, bilder] = b.sicherungsStatus();
    expect(daten.prefix).toBe('helden');
    expect(daten.dateien.map((d) => d.datei)).toEqual(['helden-2020-01-02.db', 'helden-2020-01-01.db']);
    expect(daten.defekt).toEqual(['helden-2020-01-03.db.defekt']);
    expect(bilder.prefix).toBe('helden-assets');
    expect(bilder.dateien.map((d) => d.datei)).toEqual(['helden-assets-2020-01-01.db']);
    expect(bilder.defekt).toEqual([]);
  });
});
