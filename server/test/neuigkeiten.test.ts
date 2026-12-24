// The "What's new" panel: private until its changelog entry has a version, once
// per account, GM slides only for the GM.
import { existsSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHANGELOG } from 'shared/src/changelog.js';
import { TOUR, folienFuer, neuigkeitBild, tourFrei } from '../src/neuigkeiten.js';
import { createUser, startServer } from './helpers.js';
import type { TestServer } from './helpers.js';

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(() => s.close());
beforeEach(() => vi.stubEnv('HELDEN_NEUIGKEITEN_ENTWURF', '1'));
afterEach(() => vi.unstubAllEnvs());

describe('release', () => {
  const eintrag = { date: '2026-01-01', title: 'x', tour: TOUR };
  it('comes with the version of the entry that names the tour, and outlasts smaller ones', () => {
    vi.stubEnv('HELDEN_NEUIGKEITEN_ENTWURF', '');
    expect(tourFrei([eintrag])).toBe(false);
    expect(tourFrei([{ ...eintrag, version: '9.0' }])).toBe(true);
    expect(tourFrei([{ date: '2026-01-02', title: 'y', version: '9.0.1' }, { ...eintrag, version: '9.0' }])).toBe(true);
    expect(tourFrei([{ ...eintrag, tour: undefined, version: '9.0' }])).toBe(false);
  });
  it('sends nothing before that', () => expect(folienFuer(true, false)).toEqual([]));
  it('one changelog entry names the tour', () => expect(CHANGELOG.filter((e) => e.tour === TOUR)).toHaveLength(1));
});

describe('slides and pictures', () => {
  it('every picture exists in both colour modes', () => {
    for (const { bild } of folienFuer(true)) {
      if (!bild) continue;
      for (const modus of ['hell', 'dunkel']) expect(existsSync(neuigkeitBild(`${bild}-${modus}`, true)!), `${bild}-${modus}`).toBe(true);
    }
  });
  it('the GM ones go to nobody else', async () => {
    const spieler = createUser();
    const gm = createUser({ gm: true });
    const r = await s.api('GET', '/neuigkeiten', spieler);
    expect(r.body.folien.length).toBeGreaterThan(0);
    expect(r.text).not.toMatch(/sl-karte|Neuer Spieltag|"sl"/);
    expect((await s.api('GET', '/neuigkeiten', gm)).text).toMatch(/sl-karte.*Neuer Spieltag/s);
    expect((await s.api('GET', '/neuigkeiten/bild/sl-karte-hell', spieler)).status).toBe(404);
    expect((await s.api('GET', '/neuigkeiten/bild/sl-karte-hell', gm)).status).toBe(200);
    expect((await s.api('GET', '/neuigkeiten/bild/karte-hell', null)).status).toBe(401);
    expect((await s.api('GET', '/neuigkeiten/bild/..%2Fkarte-hell', gm)).status).toBe(404);
  });
});

describe('seen', () => {
  const gesehen = async (u: Parameters<TestServer['api']>[2]) => (await s.api('GET', '/neuigkeiten', u)).body.gesehen;
  it('is remembered per account', async () => {
    const [a, b] = [createUser(), createUser()];
    expect(await gesehen(a)).toBe(false);
    expect((await s.api('POST', '/me/neuigkeiten-gesehen', a)).status).toBe(200);
    expect([await gesehen(a), await gesehen(b)]).toEqual([true, false]);
  });
  it('a new account starts with it seen', async () => {
    await s.api('POST', '/admin/users', createUser({ admin: true }), { username: 'frisch', password: 'geheim123' });
    const login = await fetch(`${s.url}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'frisch', password: 'geheim123' }) });
    const r = await fetch(`${s.url}/api/neuigkeiten`, { headers: { cookie: login.headers.getSetCookie()[0].split(';')[0] } });
    expect(((await r.json()) as { gesehen: boolean }).gesehen).toBe(true);
  });
});
