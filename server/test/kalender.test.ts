// Diary entries over the real routes: the optional time of day.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCharacter, createGroup, createUser, startServer } from './helpers.js';
import type { TestServer, TestUser } from './helpers.js';

let s: TestServer;
let spieler: TestUser;
let gruppe: number;

beforeAll(async () => {
  s = await startServer();
  spieler = createUser();
  gruppe = createGroup();
  createCharacter(spieler.id, gruppe);
});
afterAll(() => s.close());

const neu = (body: object) => s.api('POST', `/kalender/${gruppe}/eintraege`, spieler, body);
const zeiten = (body: any, tag: number) =>
  body.eintraege.filter((e: any) => e.tag === tag).map((e: any) => [e.text, e.uhrzeit]);

describe('Uhrzeit of calendar entries', () => {
  it('is optional and sorts the day, entries without one first', async () => {
    await neu({ tag: 1, text: 'abends', uhrzeit: '20:15' });
    await neu({ tag: 1, text: 'früh', uhrzeit: '06:00' });
    const r = await neu({ tag: 1, text: 'ohne' });
    expect(r.status).toBe(200);
    expect(zeiten(r.body, 1)).toEqual([['ohne', null], ['früh', '06:00'], ['abends', '20:15']]);
  });

  it('refuses anything that is not HH:MM', async () => {
    for (const uhrzeit of ['24:00', '9:30', '12:60', 'abends', '', 930]) {
      expect((await neu({ tag: 2, text: 'x', uhrzeit })).status).toBe(400);
    }
  });

  it('a patch without it keeps it, null removes it', async () => {
    const r = await neu({ tag: 3, text: 'a', uhrzeit: '12:00' });
    const pfad = `/kalender/${gruppe}/eintraege/${r.body.eintraege.find((e: any) => e.tag === 3).id}`;
    expect(zeiten((await s.api('PATCH', pfad, spieler, { text: 'b' })).body, 3)).toEqual([['b', '12:00']]);
    expect((await s.api('PATCH', pfad, spieler, { uhrzeit: '25:00' })).status).toBe(400);
    expect(zeiten((await s.api('PATCH', pfad, spieler, { uhrzeit: null })).body, 3)).toEqual([['b', null]]);
  });
});
