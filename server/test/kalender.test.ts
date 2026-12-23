// Diary entries (time of day) and journeys over the real routes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCharacter, createGroup, createUser, startServer } from './helpers.js';
import type { TestServer, TestUser } from './helpers.js';

let s: TestServer;
let spieler: TestUser;
let gm: TestUser;
let gruppe: number;

beforeAll(async () => {
  s = await startServer();
  spieler = createUser();
  gm = createUser({ gm: true });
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

describe('journeys', () => {
  const pfad = (id?: number) => `/kalender/${gruppe}/reisen${id === undefined ? '' : `/${id}`}`;
  const reise = { startTag: 23, tage: 2, name: 'A → B' };
  const letzte = (body: any) => body.reisen.reduce((a: any, b: any) => (b.id > a.id ? b : a));

  it('any member may change and delete one, outsiders see nothing', async () => {
    const zweiter = createUser();
    createCharacter(zweiter.id, gruppe);
    const r = await s.api('POST', pfad(), spieler, { ...reise, text: ' 50 km ' });
    const neu = letzte(r.body);
    expect(neu).toMatchObject({ ...reise, text: '50 km', privat: false, autorId: spieler.id });
    const p = await s.api('PATCH', pfad(neu.id), zweiter, { tage: 1 });
    expect(letzte(p.body)).toMatchObject({ startTag: 23, tage: 1, name: 'A → B', text: '50 km' });
    expect((await s.api('PATCH', pfad(neu.id), createUser(), { tage: 3 })).status).toBe(404);
    const andere = createGroup();
    createCharacter(zweiter.id, andere);
    expect((await s.api('PATCH', `/kalender/${andere}/reisen/${neu.id}`, zweiter, { tage: 3 })).status).toBe(404);
    const d = await s.api('DELETE', pfad(neu.id), zweiter);
    expect(d.body.reisen).toEqual([]);
    expect((await s.api('PATCH', pfad(neu.id), spieler, { tage: 3 })).status).toBe(404);
  });

  it('refuses invalid spans and names', async () => {
    for (const falsch of [{ tage: 0 }, { tage: 1.5 }, { tage: 99999 }, { startTag: '23' }, { name: '  ' }, { text: 5 }]) {
      expect((await s.api('POST', pfad(), spieler, { ...reise, ...falsch })).status).toBe(400);
    }
    expect((await s.api('POST', pfad(), spieler, { startTag: 1, tage: 1 })).status).toBe(400);
  });

  it('a private one never reaches a player, and only its own GM can hide one', async () => {
    const geheim = letzte((await s.api('POST', pfad(), gm, { ...reise, name: 'Heer', privat: true })).body);
    expect(geheim.privat).toBe(true);
    expect((await s.api('GET', `/kalender/${gruppe}`, spieler)).text).not.toContain('Heer');
    expect((await s.api('PATCH', pfad(geheim.id), spieler, { tage: 1 })).status).toBe(404);
    expect((await s.api('DELETE', pfad(geheim.id), spieler)).status).toBe(404);
    const offen = letzte((await s.api('POST', pfad(), spieler, { ...reise, privat: true })).body);
    expect(offen.privat).toBe(false);
    expect((await s.api('PATCH', pfad(offen.id), spieler, { privat: true })).status).toBe(400);
    expect((await s.api('PATCH', pfad(offen.id), gm, { privat: true })).status).toBe(400);
  });
});
