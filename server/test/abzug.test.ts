// The ammunition counter (abzug.ts), through the real room socket.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { FeedEntry, ServerToClientMessage, Verbrauch } from 'shared';
import { attachWsServer } from '../src/ws.js';
import { db, createCharacter, createGroup, createUser, startServer, type TestServer, type TestUser } from './helpers.js';

let s: TestServer;
let wsServer: http.Server;
const offen: WebSocket[] = [];
const gm = createUser({ gm: true });
const spieler = createUser();
const mitspieler = createUser();
const gruppe = createGroup();
const held = createCharacter(spieler.id, gruppe);
createCharacter(mitspieler.id, gruppe);
let bogen = 0;
let dolch = 0;

beforeAll(async () => {
  s = await startServer();
  wsServer = http.createServer();
  attachWsServer(wsServer);
  await new Promise<void>((r) => wsServer.listen(0, '127.0.0.1', r));
  const r = await s.api('POST', `/characters/${held}/items/ops`, spieler, [
    { op: 'add', item: { uid: 'pfeil', name: 'Jagdpfeile', kategorie: 'Munition', anzahl: 2 } },
    { op: 'add', item: { uid: 'bogen', name: 'Bogen', waffenArt: 'fern', waffenStats: [{ feld: 'munitionUid', wert: 'pfeil' }] } },
    { op: 'add', item: { uid: 'dolch', name: 'Wurfdolch', waffenArt: 'fern' } },
  ]);
  expect(r.status).toBe(200);
  const id = (uid: string) => (db.prepare('SELECT id FROM char_items WHERE uid = ?').get(uid) as { id: number }).id;
  bogen = id('bogen');
  dolch = id('dolch');
});
afterAll(async () => {
  for (const ws of offen) ws.terminate();
  wsServer.close();
  await s.close();
});

const bestand = () => (db.prepare("SELECT anzahl FROM char_items WHERE uid = 'pfeil'").get() as { anzahl: number }).anzahl;
const schalter = (an: boolean, wer = spieler) => s.api('PUT', '/me/abzug', wer, { munition: an });
beforeEach(async () => {
  await schalter(false);
  db.prepare("UPDATE char_items SET anzahl = 2 WHERE uid = 'pfeil'").run();
});

let n = 0;
async function raum(user: TestUser) {
  const ws = new WebSocket(`ws://127.0.0.1:${(wsServer.address() as AddressInfo).port}/ws/groups/${gruppe}`, { headers: { cookie: `helden_session=${user.token}` } });
  offen.push(ws);
  const alles: ServerToClientMessage[] = [];
  ws.on('message', (d) => alles.push(JSON.parse(String(d)) as ServerToClientMessage));
  await new Promise<void>((r, x) => ws.once('open', r).once('error', x));
  return {
    /** Sends and waits for the answer; an error comes back as its text. */
    async sende(m: Record<string, unknown>): Promise<string> {
      const reqId = `r${++n}`;
      ws.send(JSON.stringify({ ...m, reqId }));
      const antwort = () => alles.find((a) => (a.type === 'ack' || a.type === 'error') && a.reqId === reqId);
      await expect.poll(antwort).toBeTruthy();
      const a = antwort()!;
      return a.type === 'error' ? a.message : 'ok';
    },
    /** The latest roll this person was sent. */
    wurf(): FeedEntry | undefined {
      return alles.flatMap((a) => (a.type === 'feed.append' || a.type === 'feed.update' ? [a.entry] : [])).at(-1);
    },
    anfrage: () => alles.flatMap((a) => (a.type === 'roll.pending.created' ? [a.request.id] : [])).at(-1),
  };
}
const verbrauch = (e: FeedEntry | undefined): Verbrauch | undefined => (e?.kind === 'roll' && e.roll.mode === 'probe' ? e.roll.verbrauch : undefined);
const schuss = (itemId = bogen) => ({ type: 'roll.probe', charId: held, visibility: 'public', source: { kind: 'weapon', itemId, probe: 'fk' } });

describe('ammunition counter', () => {
  it('is off by default and changes nothing', async () => {
    expect((await s.api('GET', '/me/abzug', createUser())).body).toEqual({ munition: false, energie: false });
    const p = await raum(spieler);
    expect(await p.sende(schuss())).toBe('ok');
    expect(bestand()).toBe(2);
    expect(verbrauch(p.wurf())).toBeUndefined();
  });

  it('counts down to 0 and still lets one roll', async () => {
    await schalter(true);
    const p = await raum(spieler);
    const gesehen: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      expect(await p.sende(schuss())).toBe('ok');
      const v = verbrauch(p.wurf())!;
      gesehen.push([v.rest, !!v.leer]);
    }
    expect(gesehen).toEqual([[1, false], [0, false], [0, true]]);
    expect(bestand()).toBe(0);
  });

  it('leaves damage rolls and weapons without ammunition alone', async () => {
    await schalter(true);
    const p = await raum(spieler);
    expect(await p.sende(schuss(dolch))).toBe('ok');
    expect(verbrauch(p.wurf())).toBeUndefined();
    await p.sende({ type: 'roll.weaponDamage', charId: held, itemId: bogen, visibility: 'public' });
    expect(bestand()).toBe(2);
  });

  it('only the roller and the GM are told, live and in the history', async () => {
    await schalter(true);
    const [p, m, g] = [await raum(spieler), await raum(mitspieler), await raum(gm)];
    await p.sende(schuss());
    await expect.poll(() => m.wurf()?.id === p.wurf()?.id && g.wurf()?.id === p.wurf()?.id).toBe(true);
    expect([p, m, g].map((x) => verbrauch(x.wurf())?.rest)).toEqual([1, undefined, 1]);
    const verlauf = async (u: TestUser) => (await s.api('GET', `/groups/${gruppe}/feed`, u)).text.includes('Jagdpfeile');
    expect([await verlauf(spieler), await verlauf(mitspieler), await verlauf(gm)]).toEqual([true, false, true]);
  });

  it('putting back works once, for the roller and the GM only', async () => {
    await schalter(true);
    const [p, m, g] = [await raum(spieler), await raum(mitspieler), await raum(gm)];
    await p.sende(schuss());
    const erster = p.wurf()!.id;
    expect(await m.sende({ type: 'roll.zuruecklegen', entryId: erster })).toBe('Wurf nicht gefunden');
    expect(await p.sende({ type: 'roll.zuruecklegen', entryId: erster })).toBe('ok');
    expect(verbrauch(p.wurf())).toMatchObject({ rest: 2, zurueck: true });
    expect(await p.sende({ type: 'roll.zuruecklegen', entryId: erster })).not.toBe('ok');
    expect(bestand()).toBe(2);
    await p.sende(schuss());
    expect(await g.sende({ type: 'roll.zuruecklegen', entryId: p.wurf()!.id })).toBe('ok');
    expect(bestand()).toBe(2);
  });

  it("a requested or forced roll follows the player's switch, not the GM's", async () => {
    const [p, g] = [await raum(spieler), await raum(gm)];
    const frage = { type: 'roll.pending.request', targetUserId: spieler.id, targetCharId: held, source: { kind: 'weapon', itemId: bogen, probe: 'fk' } };
    await schalter(true, gm);
    await g.sende(frage);
    await expect.poll(p.anfrage).toBeTruthy();
    expect(await p.sende({ type: 'roll.pending.accept', requestId: p.anfrage() })).toBe('ok');
    expect(bestand()).toBe(2);
    await schalter(true);
    for (const wie of ['accept', 'force']) {
      const alt = p.anfrage();
      await g.sende(frage);
      await expect.poll(() => p.anfrage() !== alt).toBe(true);
      expect(await (wie === 'accept' ? p : g).sende({ type: `roll.pending.${wie}`, requestId: p.anfrage() })).toBe('ok');
    }
    expect(bestand()).toBe(0);
  });
});

describe('sharpened weapons', () => {
  const pfad = (uid: string) => `/characters/${held}/items/${uid}/schaerfe`;
  const stand = async (uid: string) => ((await s.api('GET', `/characters/${held}`, spieler)).body.data.items as { uid: string; schaerfe: number }[]).find((i) => i.uid === uid)!.schaerfe;

  it('adds 10% to each damage roll until the hits are used up', async () => {
    await s.api('POST', `/characters/${held}/items/ops`, spieler, [
      { op: 'add', item: { uid: 'axt', name: 'Axt', waffenArt: 'nah', haltbarkeitMax: 60, haltbarkeitAktuell: 21, schaerfe: 9, waffenStats: [{ feld: 'schaden', wert: '1W6+20' }] } },
    ]);
    expect(await stand('axt')).toBe(0);
    expect((await s.api('PUT', pfad('axt'), mitspieler, { an: true })).status).toBeGreaterThanOrEqual(403);
    expect((await s.api('PUT', pfad('axt'), spieler, { an: true })).status).toBe(200);
    expect(await stand('axt')).toBe(2);
    const { id } = db.prepare("SELECT id FROM char_items WHERE uid = 'axt'").get() as { id: number };
    const p = await raum(spieler);
    const gesehen: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      expect(await p.sende({ type: 'roll.weaponDamage', charId: held, itemId: id, visibility: 'public' })).toBe('ok');
      const e = p.wurf();
      if (e?.kind !== 'roll' || e.roll.mode !== 'expr') throw new Error('no damage roll');
      gesehen.push([e.roll.schaerfe, e.roll.adjustedSum - e.roll.rawSum, await stand('axt')]);
    }
    expect(gesehen).toEqual([[3, 3, 1], [3, 3, 0], [undefined, 0, 0]]);
  });

  it('refuses ranged weapons, and can be ended by hand', async () => {
    expect((await s.api('PUT', pfad('bogen'), spieler, { an: true })).status).toBe(400);
    await s.api('PUT', pfad('axt'), spieler, { an: true });
    expect((await s.api('PUT', pfad('axt'), spieler, { an: false })).status).toBe(200);
    expect(await stand('axt')).toBe(0);
  });
});

describe('damage from ammunition', () => {
  it('adds damage and RD, and tells only the roller and the GM where they come from', async () => {
    await s.api('POST', `/characters/${held}/items/ops`, spieler, [
      { op: 'add', item: { uid: 'spitz', name: 'Panzerbrecher', kategorie: 'Munition', anzahl: 5, munitionSchaden: '2', munitionRd: '+3' } },
      { op: 'add', item: { uid: 'langbogen', name: 'Langbogen', waffenArt: 'fern', waffenStats: [{ feld: 'schaden', wert: '1W6+5' }, { feld: 'rd', wert: '4' }, { feld: 'munitionUid', wert: 'spitz' }] } },
    ]);
    const { id } = db.prepare("SELECT id FROM char_items WHERE uid = 'langbogen'").get() as { id: number };
    const [p, m, g] = [await raum(spieler), await raum(mitspieler), await raum(gm)];
    expect(await p.sende({ type: 'roll.weaponDamage', charId: held, itemId: id, visibility: 'public' })).toBe('ok');
    await expect.poll(() => m.wurf()?.id === p.wurf()?.id && g.wurf()?.id === p.wurf()?.id).toBe(true);
    const roll = (e: FeedEntry | undefined) => (e?.kind === 'roll' && e.roll.mode === 'expr' ? e.roll : undefined);
    const munition = { name: 'Panzerbrecher', schaden: '+2', rd: '+3' };
    expect(roll(p.wurf())).toMatchObject({ rd: '7', munition });
    expect(roll(p.wurf())!.rawSum).toBe(roll(p.wurf())!.dice[0] + 7);
    expect(roll(g.wurf())).toMatchObject({ munition });
    expect(roll(m.wurf())).toMatchObject({ rd: '7' });
    expect(roll(m.wurf())!.munition).toBeUndefined();
    expect((await s.api('GET', `/groups/${gruppe}/feed`, mitspieler)).text).not.toContain('Panzerbrecher');
  });
});
