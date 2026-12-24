// The live channel and the saves behind it: who hears about what, that every
// write route has a rule, and that two people editing one block both win.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { LiveMeldung } from 'shared';
import { db, createCharacter, createGroup, createUser, startServer, type TestServer, type TestUser } from './helpers.js';
import { destroySession } from '../src/auth.js';
import { api as apiRouter } from '../src/routes.js';
import { hatRegel } from '../src/live/themen.js';
import { liveUpgrade } from '../src/live/hub.js';
import { kalenderApi } from '../src/kalender/router.js';
import { wikiApi } from '../src/wiki/router.js';
import { weltkarteApi } from '../src/weltkarte/router.js';
import { ebenenApi } from '../src/weltkarte/ebenen.js';
import { tischApi } from '../src/weltkarte/tisch.js';

let s: TestServer;
let wsServer: http.Server;
let gm: TestUser;
let spieler: TestUser;
let fremder: TestUser;
let admin: TestUser;
let gruppe: number;
let held: number;
const offen: WebSocket[] = [];

beforeAll(async () => {
  s = await startServer();
  wsServer = http.createServer();
  wsServer.on('upgrade', (req, socket, head) => {
    if (!liveUpgrade(req, socket, head, new URL(req.url!, 'http://x'))) socket.destroy();
  });
  await new Promise<void>((r) => wsServer.listen(0, '127.0.0.1', r));
  gm = createUser({ gm: true });
  spieler = createUser();
  fremder = createUser();
  admin = createUser({ admin: true });
  gruppe = createGroup();
  held = createCharacter(spieler.id, gruppe);
});
afterAll(async () => {
  for (const ws of offen) ws.terminate();
  wsServer.close();
  await s.close();
});

/** A tab: collects what it hears. */
async function tab(user: TestUser, themen: string[]) {
  const ws = new WebSocket(`ws://127.0.0.1:${(wsServer.address() as AddressInfo).port}/ws/live`, { headers: { cookie: `helden_session=${user.token}` } });
  offen.push(ws);
  const alles: LiveMeldung[] = [];
  let zu: number | null = null;
  ws.on('message', (d) => alles.push(JSON.parse(String(d)) as LiveMeldung));
  ws.on('close', (code) => (zu = code));
  await new Promise<void>((r, x) => ws.once('open', r).once('error', x));
  /** Everything sent before this has arrived. */
  const abwarten = async () => {
    await new Promise((r) => setTimeout(r, 20));
    if (ws.readyState !== ws.OPEN) return;
    const n = alles.filter((m) => m.t === 'pong').length;
    ws.send(JSON.stringify({ ping: 1 }));
    await expect.poll(() => alles.filter((m) => m.t === 'pong').length).toBeGreaterThan(n);
  };
  const nimm = async (t: 'neu' | 'bereit' | 'weg') => {
    await abwarten();
    const out = alles.flatMap((m) => (m.t === t ? [m.thema] : []));
    for (let i = alles.length - 1; i >= 0; i--) if (alles[i].t === t) alles.splice(i, 1);
    return [...new Set(out)].sort();
  };
  ws.send(JSON.stringify({ abo: themen }));
  return { ws, nimm, zu: () => zu };
}

describe('route rules', () => {
  it('every write route has a rule', () => {
    interface Schicht {
      route?: { path: string | string[]; methods: Record<string, boolean> };
    }
    const fehlt: string[] = [];
    let n = 0;
    for (const [praefix, router] of [
      ['', apiRouter], ['/kalender', kalenderApi], ['/wiki', wikiApi], ['/weltkarte', weltkarteApi], ['/weltkarte', ebenenApi], ['/weltkarte/tisch', tischApi],
    ] as const) {
      for (const { route } of (router as unknown as { stack: Schicht[] }).stack) {
        if (!route || !['post', 'put', 'patch', 'delete'].some((m) => route.methods[m])) continue;
        for (const p of [route.path].flat()) {
          n++;
          if (!hatRegel(praefix + p)) fehlt.push(praefix + p);
        }
      }
    }
    expect(n).toBeGreaterThan(150);
    expect(fehlt).toEqual([]);
  });
});

describe('live channel', () => {
  it('refuses a socket without a session', async () => {
    await expect(tab({ ...spieler, token: 'x' }, [])).rejects.toThrow();
  });

  it('subscribes only to what the user may load', async () => {
    const themen = [`charakter:${held}`, `gruppe:${gruppe}`, `uebersicht:${gruppe}`, 'gm', 'anfragen', 'liste', `kalender:${gruppe}`, 'quatsch', 'charakter:x'];
    expect(await (await tab(gm, themen)).nimm('bereit')).toEqual(themen.slice(0, 7).sort());
    expect(await (await tab(spieler, themen)).nimm('bereit')).toEqual([`charakter:${held}`, `gruppe:${gruppe}`, `kalender:${gruppe}`, 'liste'].sort());
    const f = await tab(fremder, themen);
    expect(await f.nimm('weg')).toHaveLength(8);
    expect(await f.nimm('bereit')).toEqual(['liste']);
    expect(await (await tab(admin, themen)).nimm('bereit')).toEqual([`charakter:${held}`, 'anfragen', 'liste'].sort());
  });

  it('a save reaches the sheet and the GM overview, a failed one nobody', async () => {
    const g = await tab(gm, [`charakter:${held}`, `uebersicht:${gruppe}`, `gruppe:${gruppe}`, 'liste']);
    await s.api('PUT', `/characters/${held}/section/bio`, spieler, { basis: {}, neu: {} });
    expect(await g.nimm('neu')).toEqual([`charakter:${held}`, `uebersicht:${gruppe}`].sort());
    expect((await s.api('PUT', `/characters/${held}/section/bio`, fremder, {})).status).toBe(404);
    expect(await g.nimm('neu')).toEqual([]);
    await s.api('PUT', `/characters/${held}/name`, spieler, { name: 'Neu' });
    expect(await g.nimm('neu')).toEqual([`charakter:${held}`, `gruppe:${gruppe}`, 'liste', `uebersicht:${gruppe}`].sort());
  });

  it('GM notes do not reach the player', async () => {
    const p = await tab(spieler, [`charakter:${held}`, `gruppe:${gruppe}`]);
    const g = await tab(gm, [`uebersicht:${gruppe}`]);
    expect((await s.api('PUT', `/characters/${held}/gm-notiz`, gm, { notiz: 'x' })).status).toBe(200);
    expect(await g.nimm('neu')).toEqual([`uebersicht:${gruppe}`]);
    expect(await p.nimm('neu')).toEqual([]);
  });

  it('a moved item is announced on both sides', async () => {
    const zweiter = createCharacter(fremder.id, gruppe);
    const uid = 'umzug1';
    await s.api('POST', `/characters/${held}/items/ops`, spieler, [{ op: 'add', item: { uid, name: 'Seil' } }]);
    const f = await tab(fremder, [`charakter:${zweiter}`]);
    const r = await s.api('POST', `/characters/${held}/items/${uid}/move`, spieler, { toOwnerType: 'character', toOwnerId: zweiter });
    expect(r.status).toBe(200);
    expect(await f.nimm('neu')).toEqual([`charakter:${zweiter}`]);
  });

  it('leaving a group and deleting reach those who had it; access ends', async () => {
    const h = createCharacter(fremder.id, gruppe);
    const g = await tab(gm, [`gruppe:${gruppe}`, `charakter:${h}`]);
    const f = await tab(fremder, [`gruppe:${gruppe}`]);
    const andere = createGroup();
    // `fremder` still has a character here from the test above: take all of them out.
    for (const { id } of db.prepare('SELECT id FROM characters WHERE owner_user_id = ?').all(fremder.id) as { id: number }[]) {
      const c = db.prepare('SELECT name FROM characters WHERE id = ?').get(id) as { name: string };
      const r = await s.api('PUT', `/characters/${id}`, gm, { name: c.name, ownerUserId: fremder.id, groupId: andere });
      expect(r.status).toBe(200);
    }
    expect(await g.nimm('neu')).toContain(`gruppe:${gruppe}`);
    expect(await f.nimm('weg')).toEqual([`gruppe:${gruppe}`]);
    await s.api('DELETE', `/characters/${h}`, gm);
    expect(await g.nimm('weg')).toEqual([`charakter:${h}`]);
  });

  it('a new day reaches every sheet of the group', async () => {
    const p = await tab(spieler, [`charakter:${held}`]);
    expect((await s.api('POST', `/groups/${gruppe}/schicksalspunkte/reset`, gm)).status).toBe(200);
    expect(await p.nimm('neu')).toEqual([`charakter:${held}`]);
  });

  it('setting the date reaches the sheets too: a jump ahead resets them', async () => {
    const p = await tab(spieler, [`charakter:${held}`]);
    expect((await s.api('PUT', `/kalender/${gruppe}/heute`, gm, { tag: 500 })).status).toBe(200);
    expect(await p.nimm('neu')).toEqual([`charakter:${held}`]);
  });

  it('private calendar entries stay unannounced to players', async () => {
    const p = await tab(spieler, [`kalender:${gruppe}`]);
    const g = await tab(gm, [`kalender:${gruppe}`]);
    const r = await s.api('POST', `/kalender/${gruppe}/eintraege`, gm, { tag: 5, text: 'geheim', privat: true });
    expect(r.status).toBeLessThan(300);
    expect(await g.nimm('neu')).toEqual([`kalender:${gruppe}`]);
    expect(await p.nimm('neu')).toEqual([]);
  });

  it('logging out ends the channel', async () => {
    const u = createUser();
    const t = await tab(u, ['liste']);
    await t.nimm('bereit');
    destroySession(u.token);
    await s.api('PUT', `/characters/${held}/name`, spieler, { name: 'Nochmal' });
    await expect.poll(t.zu).toBe(4401);
    expect(await t.nimm('neu')).toEqual([]);
  });
});

describe('two people save one block', () => {
  const lade = async () => (await s.api('GET', `/characters/${held}`, gm)).body.data;
  const put = (u: TestUser, pfad: string, basis: unknown, neu: unknown) => s.api('PUT', `/characters/${held}${pfad}`, u, { basis, neu });

  it('resources: LE and AsE', async () => {
    const { resources: r } = await lade();
    await put(gm, '/section/resources', r, { ...r, le: { ...r.le, aktuell: 12 } });
    const antwort = await put(spieler, '/section/resources', r, { ...r, ase: { ...r.ase, aktuell: 7 } });
    expect(antwort.body.wert.le.aktuell).toBe(12);
    const nachher = (await lade()).resources;
    expect([nachher.le.aktuell, nachher.ase.aktuell]).toEqual([12, 7]);
  });

  it('a stale meta save does not bring back spent Schicksalspunkte', async () => {
    const { meta } = await lade();
    db.prepare('UPDATE char_meta SET schicksalspunkteAktuell = 3 WHERE character_id = ?').run(held);
    await put(spieler, '/section/meta', { ...meta, schicksalspunkteAktuell: 9 }, { ...meta, schicksalspunkteAktuell: 9, ap: 55 });
    const n = (await lade()).meta;
    expect([n.schicksalspunkteAktuell, n.ap]).toEqual([3, 55]);
  });

  it('pouches keep their ids, and both changes survive', async () => {
    await put(spieler, '/pouches', [], [{ id: 0, name: 'Gürtel', systemId: null, kapazitaet: 5, coins: {}, bank: false }]);
    const { pouches: a } = await lade();
    const gm1 = a.map((p: any) => (p.bank ? p : { ...p, name: 'Beutel' }));
    const sp1 = [...a.map((p: any) => (p.bank ? p : { ...p, kapazitaet: 9 })), { id: 0, name: 'Stiefel', systemId: null, kapazitaet: 1, coins: {}, bank: false }];
    await put(gm, '/pouches', a, gm1);
    await put(spieler, '/pouches', a, sp1);
    const b = (await lade()).pouches;
    const guertel = a.find((p: any) => !p.bank);
    expect(b.find((p: any) => p.id === guertel.id)).toMatchObject({ name: 'Beutel', kapazitaet: 9 });
    expect(b.filter((p: any) => p.name === 'Stiefel')).toHaveLength(1);
    expect(b.filter((p: any) => p.bank)).toHaveLength(1);
  });

  it('rows of a free table keep their ids; edits to two rows both survive', async () => {
    const { body: t } = await s.api('POST', `/characters/${held}/tabs`, spieler, { name: 'T' });
    const { body: sek } = await s.api('POST', `/characters/${held}/sections`, spieler, {
      tabId: t.id, name: 'S', type: 'table', columns: [{ key: 'n', label: 'N', type: 'text' }],
    });
    const pfad = `/sections/${sek.id}/rows`;
    const { body: r1 } = await put(spieler, pfad, [], [{ n: 'a' }, { n: 'b' }, { n: 'c' }]);
    const basis = r1.wert;
    expect(basis.every((z: any) => z.id > 0)).toBe(true);
    await put(gm, pfad, basis, [{ ...basis[0], n: 'A' }, basis[1], basis[2]]);
    const { body: r2 } = await put(spieler, pfad, basis, [basis[0], { ...basis[2], n: 'C' }, { n: 'd' }]);
    expect(r2.wert.map((z: any) => z.n)).toEqual(['A', 'C', 'd']);
    expect(r2.wert[1].id).toBe(basis[2].id);
    // A plain list still replaces everything (imports, older clients).
    const { body: r3 } = await s.api('PUT', `/characters/${held}${pfad}`, spieler, [{ n: 'x' }]);
    expect(r3.wert.map((z: any) => z.n)).toEqual(['x']);
  });

  it('visibility and columns: only the own change is applied', async () => {
    const { visibility: v } = await lade();
    const [k1, k2] = Object.keys(v);
    await put(gm, '/visibility', v, { ...v, [k1]: !v[k1] });
    await put(spieler, '/visibility', v, { ...v, [k2]: !v[k2] });
    const n = (await lade()).visibility;
    expect([n[k1], n[k2]]).toEqual([!v[k1], !v[k2]]);
  });

  describe('managing categories and houses', () => {
    const lese = async (pfad: string) => (await s.api('GET', pfad, spieler)).body.zeilen as any[];
    const sende = (u: TestUser, pfad: string, basis: unknown, neu: unknown) => s.api('PUT', pfad, u, { basis, neu });
    const neu = (name: string, mehr = {}) => ({ uid: `neu-${name}`, name, ...mehr });
    const gegenstand = (uid: string, mehr: object) =>
      s.api('POST', `/groups/${gruppe}/items/ops`, gm, [{ op: 'add', item: { uid, name: uid, anzahl: 1, location: 'inventar', ...mehr } }]);
    const item = async (uid: string) => ((await s.api('GET', `/groups/${gruppe}`, gm)).body.itemPool as any[]).find((i) => i.uid === uid);

    it('categories: renames, removals and additions of two people all count', async () => {
      const pfad = `/groups/${gruppe}/item-categories/manage`;
      await sende(gm, pfad, await lese(pfad), ['A', 'B', 'C', 'D'].map((n) => neu(n)));
      const basis = await lese(pfad);
      const [a, b, c, d] = basis;
      expect(basis.map((z) => z.name)).toEqual(['A', 'B', 'C', 'D']);
      await gegenstand('ka', { kategorie: 'A' });
      await gegenstand('kb', { kategorie: 'B' });
      await gegenstand('kc', { kategorie: 'C' });
      await sende(gm, pfad, basis, [{ ...a, name: 'A1' }, c, d, neu('E')]); // rename A, remove B, add E
      const { body } = await sende(spieler, pfad, basis, [a, b, { ...c, name: 'C1' }, d, neu('F')]);
      expect(body.zeilen.map((z: any) => z.name)).toEqual(['A1', 'C1', 'D', 'F', 'E']);
      expect([(await item('ka')).kategorie, (await item('kb')).kategorie, (await item('kc')).kategorie]).toEqual(['A1', '', 'C1']);
      // Both rename the same one: the later save counts, and items follow.
      await sende(spieler, pfad, basis, [{ ...a, name: 'A2' }, b, c, d]);
      expect((await item('ka')).kategorie).toBe('A2');
    });

    it('swapping two names swaps the items', async () => {
      const pfad = `/groups/${gruppe}/item-categories/manage`;
      await sende(gm, pfad, await lese(pfad), [neu('X'), neu('Y')]);
      const basis = await lese(pfad);
      await gegenstand('kx', { kategorie: 'X' });
      await gegenstand('ky', { kategorie: 'Y' });
      await sende(gm, pfad, basis, [{ ...basis[0], name: 'Y' }, { ...basis[1], name: 'X' }]);
      expect([(await item('kx')).kategorie, (await item('ky')).kategorie]).toEqual(['Y', 'X']);
    });

    it('a category saved along with items keeps its row', async () => {
      const pfad = `/characters/${held}/item-categories/manage`;
      const basis = await lese(pfad);
      const namen = basis.map((z) => z.name);
      await put(spieler, '/item-categories', namen, [...namen, 'Neu']);
      expect((await lese(pfad)).slice(0, basis.length)).toEqual(basis);
    });

    it('houses and rooms: both sides count, ids stay, items follow', async () => {
      const pfad = `/groups/${gruppe}/houses/manage`;
      await sende(gm, pfad, await lese(pfad), [neu('Turm', { raeume: [neu('Keller'), neu('Dach')] }), neu('Hof', { raeume: [] }), neu('Stall', { raeume: [] })]);
      const basis = await lese(pfad);
      const [turm, hof, stall] = basis;
      await gegenstand('hk', { haus: 'Turm', raum: 'Keller' });
      await gegenstand('hs', { haus: 'Stall' });
      // The GM renames the house and removes the stable; the player, dialog still open, works on its rooms.
      await sende(gm, pfad, basis, [{ ...turm, name: 'Alter Turm' }, hof]);
      const { body } = await sende(spieler, pfad, basis, [
        { ...turm, raeume: [{ ...turm.raeume[0], name: 'Verlies' }, turm.raeume[1], neu('Bad')] }, hof, stall,
      ]);
      expect(body.zeilen.map((h: any) => [h.uid, h.name, h.raeume.map((r: any) => r.name)])).toEqual([
        [turm.uid, 'Alter Turm', ['Verlies', 'Dach', 'Bad']],
        [hof.uid, 'Hof', []],
      ]);
      expect(await item('hk')).toMatchObject({ haus: 'Alter Turm', raum: 'Verlies' });
      expect(await item('hs')).toMatchObject({ haus: '', raum: '' });
    });

    it('leaving a room out of the search outlives a rename and an older client', async () => {
      const pfad = `/groups/${gruppe}/houses/manage`;
      const aus = async () => (await s.api('GET', `/groups/${gruppe}`, spieler)).body.sucheAus;
      const alt = await lese(pfad);
      await sende(gm, pfad, alt, [...alt, neu('Bank', { raeume: [neu('Fach', { sucheAus: true }), neu('Halle')] })]);
      expect(await aus()).toEqual([{ haus: 'Bank', raum: 'Fach' }]);
      const basis = await lese(pfad);
      const ohne = (h: any) => ({ uid: h.uid, name: h.name, raeume: h.raeume.map((r: any) => ({ uid: r.uid, name: r.name })) });
      const bank = basis.at(-1) as any;
      const umbenannt = { ...ohne(bank), name: 'Nordbank', raeume: [{ ...ohne(bank).raeume[0], name: 'Schließfach' }, ohne(bank).raeume[1]] };
      await sende(gm, pfad, basis.map(ohne), [...basis.slice(0, -1).map(ohne), umbenannt]);
      expect(await aus()).toEqual([{ haus: 'Nordbank', raum: 'Schließfach' }]);
      const jetzt = await lese(pfad);
      await sende(gm, pfad, jetzt, jetzt.map((h: any) => (h.name === 'Nordbank' ? { ...h, sucheAus: true } : h)));
      expect(await aus()).toEqual([{ haus: 'Nordbank', raum: '' }, { haus: 'Nordbank', raum: 'Schließfach' }]);
    });

    it('refuses the body of an older client and outsiders', async () => {
      const pfad = `/groups/${gruppe}/houses/manage`;
      const vorher = await lese(pfad);
      expect((await s.api('PUT', pfad, spieler, { order: [], renames: [], removes: [] })).status).toBe(400);
      expect((await s.api('GET', pfad, fremder)).status).toBeGreaterThanOrEqual(403);
      expect(await lese(pfad)).toEqual(vorher);
    });
  });
});
