// Errors that happened in somebody's browser, for the Wartung tab. Without this
// a crash is only ever known to the player who saw it.
//
// Same error again = one row with a counter; only the newest MAX_ZEILEN are kept.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { SourceMap } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClientFehler } from 'shared';
import { db } from './db.js';

const MAX_ZEILEN = 50;

// Written by the client build (client/vite.config.ts), next to client/dist and
// not inside it: that directory is public, the source is not.
const KARTEN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'dist-karten');

// Reading one takes up to 100 ms, and a broken release crashes for everybody at once.
const karten = new Map<string, SourceMap>();
const MAX_KARTEN = 4;

const kurz = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

/**
 * Turns `/assets/index-Ab12.js:6:11611` into `src/tabs/Waffen.tsx:120:8`. A
 * position without a source map (a tab still on an older version, the dev
 * server) stays as it is.
 */
export function loeseStackAuf(stack: string, verzeichnis = KARTEN): string {
  const karte = (datei: string) => {
    const pfad = path.join(verzeichnis, `${datei}.map`);
    let k = karten.get(pfad);
    if (k) return k;
    try {
      k = new SourceMap(JSON.parse(fs.readFileSync(pfad, 'utf8')));
    } catch {
      return null;
    }
    if (karten.size >= MAX_KARTEN) karten.delete(karten.keys().next().value!);
    karten.set(pfad, k);
    return k;
  };
  return stack.replace(/https?:\/\/[^\s()]*\/assets\/([\w-]+\.js):(\d+):(\d+)/g, (roh, datei: string, zeile: string, spalte: string) => {
    const e = karte(datei)?.findEntry(Number(zeile) - 1, Number(spalte) - 1);
    if (!e || !('originalSource' in e) || !e.originalSource) return roh;
    return `${e.originalSource.replace(/^(\.\.\/)+/, '')}:${e.originalLine + 1}:${e.originalColumn + 1}`;
  });
}

export function merkeClientFehler(meldung: unknown, nutzer: string, browser: string): void {
  const m = (meldung ?? {}) as Record<string, unknown>;
  const text = kurz(m.meldung, 500);
  if (text === '') return;
  const stack = loeseStackAuf(kurz(m.stack, 4000));
  // Without the positions of the message's own data: the same bug in the same place.
  const schluessel = createHash('sha1').update(`${text}\n${stack.split('\n').slice(0, 4).join('\n')}`).digest('hex');
  const jetzt = Date.now();
  db.prepare(
    `INSERT INTO client_fehler (schluessel, meldung, stack, pfad, browser, nutzer, anzahl, zuerst, zuletzt)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(schluessel) DO UPDATE SET anzahl = anzahl + 1, zuletzt = excluded.zuletzt,
       pfad = excluded.pfad, browser = excluded.browser, nutzer = excluded.nutzer`,
  ).run(schluessel, text, stack, kurz(m.pfad, 200), browser.slice(0, 300), nutzer, jetzt, jetzt);
  db.prepare('DELETE FROM client_fehler WHERE id NOT IN (SELECT id FROM client_fehler ORDER BY zuletzt DESC, id DESC LIMIT ?)').run(MAX_ZEILEN);
}

export function clientFehler(): ClientFehler[] {
  return db
    .prepare('SELECT id, meldung, stack, pfad, browser, nutzer, anzahl, zuerst, zuletzt FROM client_fehler ORDER BY zuletzt DESC, id DESC')
    .all() as ClientFehler[];
}

export function leereClientFehler(): void {
  db.prepare('DELETE FROM client_fehler').run();
}
