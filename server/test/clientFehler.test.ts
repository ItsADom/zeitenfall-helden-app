// Errors reported by browsers: who may send and read them, that repeats are
// counted instead of piling up, and that a stack is translated to source lines.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { loeseStackAuf } from '../src/clientFehler.js';
import { createUser, db, startServer } from './helpers.js';
import type { TestServer } from './helpers.js';

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(() => s.close());
beforeEach(() => void db.exec('DELETE FROM client_fehler'));

const fehler = (meldung: string) => ({ meldung, stack: `${meldung}\n    at X (http://h/assets/fehlt-1.js:1:2)`, pfad: '/charakter/1' });

it('counts repeats, and only admins read the list', async () => {
  const spieler = createUser();
  const gm = createUser({ gm: true });
  const admin = createUser({ admin: true });
  expect((await s.api('POST', '/client-fehler', null, fehler('A'))).status).toBe(401);
  await s.api('POST', '/client-fehler', spieler, fehler('A'));
  await s.api('POST', '/client-fehler', gm, fehler('A'));
  await s.api('POST', '/client-fehler', spieler, fehler('B'));
  expect((await s.api('POST', '/client-fehler', spieler, { meldung: 7 })).status).toBe(200);

  expect((await s.api('GET', '/admin/client-fehler', spieler)).status).toBe(403);
  expect((await s.api('GET', '/admin/client-fehler', gm)).status).toBe(403);
  const { body } = await s.api('GET', '/admin/client-fehler', admin);
  expect(body.map((f: { meldung: string; anzahl: number }) => [f.meldung, f.anzahl])).toEqual([['B', 1], ['A', 2]]);
  expect(body[1].nutzer).toBe(gm.username);

  expect((await s.api('DELETE', '/admin/client-fehler', gm)).status).toBe(403);
  await s.api('DELETE', '/admin/client-fehler', admin);
  expect((await s.api('GET', '/admin/client-fehler', admin)).body).toEqual([]);
});

it('drops reports beyond the limit instead of growing', async () => {
  const u = createUser();
  for (let i = 0; i < 60; i++) expect((await s.api('POST', '/client-fehler', u, fehler(`F${i}`))).status).toBe(200);
  expect((db.prepare('SELECT COUNT(*) AS n FROM client_fehler').get() as { n: number }).n).toBeLessThanOrEqual(50);
});

it('translates positions with a source map and leaves the others alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karten-'));
  // AAAA = generated column 0 is line 1, column 1 of the first source
  fs.writeFileSync(path.join(dir, 'index-Ab1.js.map'), JSON.stringify({ version: 3, sources: ['../../src/tabs/X.tsx'], names: [], mappings: 'AAAA' }));
  const roh = 'at a (https://h/assets/index-Ab1.js:1:1)\nat b (https://h/assets/alt-Zz9.js:1:1)';
  expect(loeseStackAuf(roh, dir)).toBe('at a (src/tabs/X.tsx:1:1)\nat b (https://h/assets/alt-Zz9.js:1:1)');
  fs.rmSync(dir, { recursive: true });
});
