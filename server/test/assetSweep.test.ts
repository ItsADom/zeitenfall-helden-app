// The orphan image sweep and its three guards: pair marker, brake, quarantine.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assetsDb } from '../src/assets/db.js';
import { assetsFuer, ladeAsset } from '../src/assets/store.js';
import { aufraeumStatus, bestaetigePaar, fegeVerwaisteBilder } from '../src/assets/sweep.js';
import { createCharacter, createUser, db, startServer } from './helpers.js';
import type { TestServer } from './helpers.js';

const bilder = () => assetsDb()!;
const besitzer = createUser();

function bild(ownerType: string, ownerId: number, slug = `bild-${randomUUID().slice(0, 8)}`): string {
  bilder()
    .prepare('INSERT INTO assets (slug, owner_type, owner_id, mime, bytes, data) VALUES (?, ?, ?, ?, ?, ?)')
    .run(slug, ownerType, ownerId, 'image/png', 3, Buffer.from([1, 2, 3]));
  return slug;
}

const anzahl = (tabelle: 'assets' | 'assets_quarantaene') =>
  (bilder().prepare(`SELECT COUNT(*) AS n FROM ${tabelle}`).get() as { n: number }).n;
const heldenPaar = () => (db.prepare("SELECT value FROM app_meta WHERE key = 'assets:paar'").get() as { value: string } | undefined)?.value;
const bilderPaar = () => (bilder().prepare("SELECT value FROM meta WHERE key = 'paar'").get() as { value: string } | undefined)?.value;

/** Five living characters, each with a picture: a baseline the brake measures against. */
function lebendigeHelden(n = 5): number[] {
  return Array.from({ length: n }, () => {
    const id = createCharacter(besitzer.id);
    bild('character', id);
    return id;
  });
}

beforeEach(() => {
  bilder().exec('DELETE FROM assets; DELETE FROM assets_quarantaene; DELETE FROM meta;');
  db.exec("DELETE FROM app_meta WHERE key LIKE 'assets:%'");
});

describe('pair marker', () => {
  it('pairs both files on the very first run', () => {
    expect(fegeVerwaisteBilder().art).toBe('aufgeraeumt');
    expect(heldenPaar()).toBeTruthy();
    expect(heldenPaar()).toBe(bilderPaar());
  });

  it('a helden.db without marker next to an image file with images: nothing is touched', () => {
    lebendigeHelden();
    fegeVerwaisteBilder(); // pairs
    bild('character', 99_001); // a real orphan
    db.exec("DELETE FROM app_meta WHERE key = 'assets:paar'"); // e.g. HELDEN_DB pointed at another database

    const lauf = fegeVerwaisteBilder();
    expect(lauf.art).toBe('paar');
    expect(anzahl('assets_quarantaene')).toBe(0);
    expect(heldenPaar()).toBeUndefined(); // and it did not "adopt" the marker either
  });

  it('different markers: nothing is touched, until an admin confirms the pair', () => {
    lebendigeHelden();
    fegeVerwaisteBilder();
    bild('character', 99_002);
    db.prepare("UPDATE app_meta SET value = 'eine-andere' WHERE key = 'assets:paar'").run();

    expect(fegeVerwaisteBilder().art).toBe('paar');
    expect(anzahl('assets_quarantaene')).toBe(0);
    expect(aufraeumStatus().paarOk).toBe(false);

    bestaetigePaar();
    expect(heldenPaar()).toBe(bilderPaar());
    expect(fegeVerwaisteBilder().art).toBe('aufgeraeumt');
    expect(anzahl('assets_quarantaene')).toBe(1);
  });

  it('an empty image file simply joins an existing pair (nothing to lose)', () => {
    db.prepare("INSERT INTO app_meta (key, value) VALUES ('assets:paar', 'bestehend')").run();
    expect(fegeVerwaisteBilder().art).toBe('aufgeraeumt');
    expect(bilderPaar()).toBe('bestehend');
  });

  it('the status check itself never writes a marker', () => {
    aufraeumStatus();
    expect(heldenPaar()).toBeUndefined();
    expect(bilderPaar()).toBeUndefined();
  });
});

describe('quarantine', () => {
  it('moves the images of a vanished owner out of sight, keeping where they came from', () => {
    const lebend = lebendigeHelden();
    const verwaist = bild('character', 99_003);
    const lauf = fegeVerwaisteBilder();

    expect(lauf).toMatchObject({ art: 'aufgeraeumt', verwaistAnzahl: 1, bilderVerschoben: 1 });
    expect(lauf.verwaist).toEqual([{ ownerType: 'character', ownerId: 99_003 }]);
    // Gone for every normal reader, so a reused id could never inherit it …
    expect(ladeAsset(verwaist)).toBeNull();
    expect(assetsFuer('character', 99_003)).toEqual([]);
    // … but still there, with its origin.
    expect(aufraeumStatus().quarantaene).toMatchObject([{ ownerType: 'character', ownerId: 99_003, bilder: 1 }]);
    // Living owners keep theirs.
    expect(assetsFuer('character', lebend[0])).toHaveLength(1);
  });

  it('deletes for good only what has been in quarantine longer than the period', () => {
    lebendigeHelden();
    bild('character', 99_004);
    fegeVerwaisteBilder();
    expect(anzahl('assets_quarantaene')).toBe(1);

    fegeVerwaisteBilder(); // a second run soon after: still kept
    expect(anzahl('assets_quarantaene')).toBe(1);

    bilder().prepare('UPDATE assets_quarantaene SET quarantaene_seit = ?').run(Date.now() - 31 * 24 * 60 * 60 * 1000);
    const lauf = fegeVerwaisteBilder();
    expect(lauf.endgueltigGeloescht).toBe(1);
    expect(anzahl('assets_quarantaene')).toBe(0);
  });

  it('covers every owner type, not just characters (here: a map whose row is gone)', () => {
    lebendigeHelden();
    fegeVerwaisteBilder();
    bild('map', 99_005);
    expect(fegeVerwaisteBilder().verwaist).toEqual([{ ownerType: 'map', ownerId: 99_005 }]);
  });
});

describe('quarantine period', () => {
  it('an empty or zero ASSETS_QUARANTAENE_TAGE falls back to 30 days instead of switching quarantine off', async () => {
    const { quarantaeneTage } = await import('../src/assets/sweep.js');
    for (const wert of ['', '0', 'abc', '-3']) {
      process.env.ASSETS_QUARANTAENE_TAGE = wert;
      expect(quarantaeneTage()).toBe(30);
    }
    process.env.ASSETS_QUARANTAENE_TAGE = '7';
    expect(quarantaeneTage()).toBe(7);
    delete process.env.ASSETS_QUARANTAENE_TAGE;
  });
});

describe('brake', () => {
  it('refuses a run that would orphan implausibly many owners at once', () => {
    lebendigeHelden(5);
    fegeVerwaisteBilder();
    for (let i = 0; i < 6; i++) bild('character', 99_100 + i); // 6 of 11 owners missing

    const lauf = fegeVerwaisteBilder();
    expect(lauf).toMatchObject({ art: 'gebremst', verwaistAnzahl: 6, besitzerGesamt: 11, bilderVerschoben: 0 });
    expect(anzahl('assets_quarantaene')).toBe(0);
    expect(anzahl('assets')).toBe(11);
  });

  it('counts owners, not images: one owner with many tiles is one owner', () => {
    lebendigeHelden(5);
    fegeVerwaisteBilder();
    for (let i = 0; i < 200; i++) bild('map', 99_200);
    expect(fegeVerwaisteBilder()).toMatchObject({ art: 'aufgeraeumt', verwaistAnzahl: 1, bilderVerschoben: 200 });
  });

  it('a few orphans in a small installation are not braked', () => {
    lebendigeHelden(2);
    fegeVerwaisteBilder();
    for (let i = 0; i < 5; i++) bild('character', 99_300 + i); // 5 of 7, but not more than BREMSE_MIN
    expect(fegeVerwaisteBilder().art).toBe('aufgeraeumt');
  });

  it('an admin can run once without the brake, still only into quarantine', () => {
    lebendigeHelden(5);
    fegeVerwaisteBilder();
    for (let i = 0; i < 6; i++) bild('character', 99_400 + i);
    expect(fegeVerwaisteBilder().art).toBe('gebremst');
    expect(fegeVerwaisteBilder({ ohneBremse: true })).toMatchObject({ art: 'aufgeraeumt', bilderVerschoben: 6 });
    expect(anzahl('assets_quarantaene')).toBe(6);
  });
});

describe('admin routes', () => {
  let s: TestServer;
  beforeAll(async () => {
    s = await startServer();
  });
  afterAll(async () => {
    await s.close();
  });

  it('only the Verwaltung may see or lift the guards', async () => {
    const spieler = createUser();
    const sl = createUser({ gm: true });
    const verwaltung = createUser({ admin: true });
    for (const u of [spieler, sl]) {
      expect((await s.api('GET', '/admin/bilder-aufraeumen', u)).status).toBe(403);
      expect((await s.api('POST', '/admin/bilder-aufraeumen/paar', u)).status).toBe(403);
      expect((await s.api('POST', '/admin/bilder-aufraeumen/ohne-bremse', u)).status).toBe(403);
    }
    const r = await s.api('GET', '/admin/bilder-aufraeumen', verwaltung);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ quarantaeneTage: 30, quarantaene: [] });
  });

  it('confirming the pair runs the sweep and answers with the new state', async () => {
    const verwaltung = createUser({ admin: true });
    lebendigeHelden();
    fegeVerwaisteBilder();
    bild('character', 99_500);
    db.prepare("UPDATE app_meta SET value = 'falsch' WHERE key = 'assets:paar'").run();
    expect(fegeVerwaisteBilder().art).toBe('paar');

    const r = await s.api('POST', '/admin/bilder-aufraeumen/paar', verwaltung);
    expect(r.status).toBe(200);
    expect(r.body.paarOk).toBe(true);
    expect(r.body.letzterLauf.art).toBe('aufgeraeumt');
    expect(r.body.quarantaene).toMatchObject([{ ownerType: 'character', ownerId: 99_500 }]);
  });
});
