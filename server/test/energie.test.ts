// Costs of spells and abilities (abzug.ts), through the real room socket and
// with fixed dice: MU is 10, so a 5 succeeds, a 15 fails, a 20 needs a
// confirmation (10+ makes it a critical failure).
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { EnergieKosten, FeedEntry, ServerToClientMessage } from 'shared';
import { createForm, setActiveSheet } from '../src/sheets.js';
import { attachWsServer } from '../src/ws.js';
import { db, createCharacter, createGroup, createUser, startServer, type TestServer, type TestUser } from './helpers.js';

// The room's message limit would stop a test that clicks faster than any person.
vi.mock('../src/rateLimit.js', async (original) => ({ ...(await original<object>()), createTokenBucket: () => ({ take: () => true }) }));

let s: TestServer;
let wsServer: http.Server;
const offen: WebSocket[] = [];
const gm = createUser({ gm: true });
const spieler = createUser();
const mitspieler = createUser();
const gruppe = createGroup();
const held = createCharacter(spieler.id, gruppe);
createCharacter(mitspieler.id, gruppe);
const tier = createCharacter(spieler.id);
db.prepare("INSERT INTO character_companions (companion_id, owner_id, group_id, rolls_by) VALUES (?, ?, ?, 'gm')").run(tier, held, gruppe);

let wuerfel: number[] = [];
const zufall = crypto.randomInt.bind(crypto) as (a: number, b: number) => number;
vi.spyOn(crypto, 'randomInt').mockImplementation(((a: number, b: number) => (b === 21 && wuerfel.length ? wuerfel.shift()! : zufall(a, b))) as never);

const faehigkeit = (uid: string, kosten: string, magisch = true, element = '') => ({ op: 'add', ability: { uid, name: uid, magisch, kosten, element, probe: 'MU' } });
const id = (uid: string, wer = held) => (db.prepare('SELECT id FROM char_abilities WHERE uid = ? AND character_id = ?').get(uid, wer) as { id: number }).id;

beforeAll(async () => {
  s = await startServer();
  wsServer = http.createServer();
  attachWsServer(wsServer);
  await new Promise<void>((r) => wsServer.listen(0, '127.0.0.1', r));
  const r = await s.api('POST', `/characters/${held}/abilities/ops`, spieler, [
    faehigkeit('strahl', '5'),
    faehigkeit('nebel', '4 bis X'),
    faehigkeit('blut', '5 AP + 2 LP + 3 Chi'),
    faehigkeit('rede', '1 AP pro Satz'),
    faehigkeit('hieb', '8 AU', false),
    faehigkeit('glut', '5 ASP', true, 'Feuer'),
  ]);
  expect(r.status).toBe(200);
  expect((await s.api('POST', `/characters/${tier}/abilities/ops`, gm, [faehigkeit('knurren', '5 AU', false)])).status).toBe(200);
  await s.api('POST', `/characters/${held}/items/ops`, spieler, [
    { op: 'add', item: { uid: 'ring', name: 'Ring', location: 'getragen', bonusse: [{ uid: 'b', kind: 'element', code: 'Feuer', feld: 'ase', wert: -2, verborgen: false }] } },
  ]);
  db.prepare("UPDATE char_attributes SET akt = 10 WHERE attr = 'MU'").run();
});
afterAll(async () => {
  vi.restoreAllMocks();
  for (const ws of offen) ws.terminate();
  wsServer.close();
  await s.close();
});

const schalter = (an: boolean) => s.api('PUT', '/me/abzug', spieler, { energie: an });
const stand = (key: string, wer = held) => (db.prepare('SELECT aktuell FROM char_resources WHERE character_id = ? AND key = ?').get(wer, key) as { aktuell: number }).aktuell;
const chi = () => (db.prepare("SELECT aktuell FROM char_special_resources WHERE character_id = ? AND name = 'Chi'").get(held) as { aktuell: number }).aktuell;
beforeEach(async () => {
  wuerfel = [];
  await schalter(true);
  setActiveSheet(held, held);
  db.prepare('UPDATE char_resources SET aktuell = 20').run();
  db.prepare('DELETE FROM char_special_resources').run();
  db.prepare("INSERT INTO char_special_resources (character_id, name, max, aktuell) VALUES (?, 'Chi', 10, 10)").run(held);
});

let n = 0;
async function raum(user: TestUser) {
  const ws = new WebSocket(`ws://127.0.0.1:${(wsServer.address() as AddressInfo).port}/ws/groups/${gruppe}`, { headers: { cookie: `helden_session=${user.token}` } });
  offen.push(ws);
  const alles: ServerToClientMessage[] = [];
  ws.on('message', (d) => alles.push(JSON.parse(String(d)) as ServerToClientMessage));
  await new Promise<void>((r, x) => ws.once('open', r).once('error', x));
  return {
    async sende(m: Record<string, unknown>): Promise<string> {
      const reqId = `r${++n}`;
      ws.send(JSON.stringify({ ...m, reqId }));
      const antwort = () => alles.find((a) => (a.type === 'ack' || a.type === 'error') && a.reqId === reqId);
      await expect.poll(antwort, { interval: 5 }).toBeTruthy();
      const a = antwort()!;
      return a.type === 'error' ? a.message : 'ok';
    },
    wurf: (): FeedEntry | undefined => alles.flatMap((a) => (a.type === 'feed.append' || a.type === 'feed.update' ? [a.entry] : [])).at(-1),
    pool: () => alles.flatMap((a) => (a.type === 'roll.coop.created' ? [a.pool.id] : [])).at(-1),
    anfrage: () => alles.flatMap((a) => (a.type === 'roll.pending.created' ? [a.request.id] : [])).at(-1),
  };
}
type Raum = Awaited<ReturnType<typeof raum>>;
const kosten = (r: Raum): EnergieKosten | undefined => {
  const e = r.wurf();
  return e?.kind === 'roll' && e.roll.mode === 'probe' ? e.roll.kosten : undefined;
};
const wirke = (r: Raum, uid: string, augen: number[], charId = held) => {
  wuerfel = augen;
  return r.sende({ type: 'roll.probe', charId, visibility: 'public', source: { kind: 'ability', abilityId: id(uid, charId) } });
};
const bestaetige = (r: Raum, augen: number) => {
  wuerfel = [augen];
  return r.sende({ type: 'roll.confirm', entryId: r.wurf()!.id, dieIndex: 0 });
};

describe('energy costs', () => {
  it('is off by default, and the two switches do not touch each other', async () => {
    const u = createUser();
    expect((await s.api('GET', '/me/abzug', u)).body).toEqual({ munition: false, energie: false });
    await s.api('PUT', '/me/abzug', u, { munition: true });
    expect((await s.api('PUT', '/me/abzug', u, { energie: true })).body).toEqual({ munition: true, energie: true });
    await schalter(false);
    const p = await raum(spieler);
    await wirke(p, 'strahl', [5]);
    expect([stand('ase'), kosten(p)]).toEqual([20, undefined]);
  });

  it('takes the full cost on success and half, rounded up, on a failure', async () => {
    const p = await raum(spieler);
    await wirke(p, 'strahl', [5]);
    expect(stand('ase')).toBe(15);
    await wirke(p, 'strahl', [15]);
    expect(stand('ase')).toBe(12);
    await wirke(p, 'hieb', [5]);
    expect(stand('aus')).toBe(12);
  });

  it('waits for the confirmation, then takes it once', async () => {
    const p = await raum(spieler);
    for (const [augen, danach] of [[12, 15], [3, 12]] as const) {
      const vorher = stand('ase');
      await wirke(p, 'strahl', [20]);
      expect([stand('ase'), kosten(p)?.offen]).toEqual([vorher, true]);
      expect(await p.sende({ type: 'roll.zuruecklegen', entryId: p.wurf()!.id })).not.toBe('ok');
      expect(await bestaetige(p, augen)).toBe('ok');
      expect([stand('ase'), kosten(p)?.offen]).toEqual([danach, undefined]);
    }
  });

  it('pays mixed costs, special energies included', async () => {
    await wirke(await raum(spieler), 'blut', [5]);
    expect([stand('ase'), stand('le'), chi()]).toEqual([15, 18, 7]);
  });

  it('counts item bonuses on the element', async () => {
    await wirke(await raum(spieler), 'glut', [5]);
    expect(stand('ase')).toBe(17);
  });

  it('leaves costs written as text alone', async () => {
    const p = await raum(spieler);
    await wirke(p, 'rede', [5]);
    expect([stand('ase'), kosten(p)]).toEqual([20, undefined]);
  });

  it('stops at 0 and gives back only what was taken, once', async () => {
    db.prepare("UPDATE char_resources SET aktuell = 2 WHERE key = 'ase'").run();
    const p = await raum(spieler);
    expect(await wirke(p, 'strahl', [5])).toBe('ok');
    expect(kosten(p)?.posten[0]).toMatchObject({ betrag: 5, genommen: 2, rest: 0 });
    const entryId = p.wurf()!.id;
    expect(await p.sende({ type: 'roll.zuruecklegen', entryId })).toBe('ok');
    expect(await p.sende({ type: 'roll.zuruecklegen', entryId })).not.toBe('ok');
    expect(stand('ase')).toBe(2);
    db.prepare("UPDATE char_resources SET aktuell = -3 WHERE key = 'ase'").run();
    await wirke(p, 'strahl', [5]);
    expect(stand('ase')).toBe(-3);
  });

  it('lets the amount really put in be entered, for fixed costs too', async () => {
    const [p, m] = [await raum(spieler), await raum(mitspieler)];
    await wirke(p, 'nebel', [5]);
    expect(stand('ase')).toBe(16);
    const setze = (r: Raum, betrag: unknown) => r.sende({ type: 'roll.kosten', entryId: p.wurf()!.id, index: 0, betrag });
    expect(await setze(m, 9)).toBe('Wurf nicht gefunden');
    for (const falsch of [-1, 1.5, '7', null, 1e9]) expect(await setze(p, falsch)).not.toBe('ok');
    expect(await setze(p, 9)).toBe('ok');
    expect(stand('ase')).toBe(11);
    expect(await setze(p, 6)).toBe('ok');
    expect(stand('ase')).toBe(14);
    await p.sende({ type: 'roll.zuruecklegen', entryId: p.wurf()!.id });
    expect(stand('ase')).toBe(20);
    expect(await setze(p, 9)).not.toBe('ok');
    await wirke(p, 'strahl', [5]);
    expect(await setze(p, 9)).toBe('ok');
    expect(stand('ase')).toBe(11);
    expect(await p.sende({ type: 'roll.kosten', entryId: p.wurf()!.id, index: 1, betrag: 1 })).not.toBe('ok');
  });

  it('halves the amount entered after a failure, not after a critical failure', async () => {
    const p = await raum(spieler);
    const setze = (betrag: number) => p.sende({ type: 'roll.kosten', entryId: p.wurf()!.id, index: 0, betrag });
    await wirke(p, 'nebel', [15]);
    expect(stand('ase')).toBe(18);
    expect(await setze(11)).toBe('ok');
    expect(kosten(p)?.posten[0]).toMatchObject({ voll: 11, betrag: 6, genommen: 6, rest: 14 });
    await p.sende({ type: 'roll.zuruecklegen', entryId: p.wurf()!.id });
    expect(stand('ase')).toBe(20);
    await wirke(p, 'nebel', [20]);
    await bestaetige(p, 12);
    expect(await setze(11)).toBe('ok');
    expect(stand('ase')).toBe(9);
  });

  it('only the roller and the GM are told, live and in the history, even while open', async () => {
    const [p, m, g] = [await raum(spieler), await raum(mitspieler), await raum(gm)];
    await wirke(p, 'strahl', [20]);
    await expect.poll(() => m.wurf()?.id === p.wurf()?.id && g.wurf()?.id === p.wurf()?.id).toBe(true);
    expect([p, m, g].map((r) => !!kosten(r))).toEqual([true, false, true]);
    const verlauf = async (u: TestUser) => (await s.api('GET', `/groups/${gruppe}/feed`, u)).text.includes('"kosten"');
    expect([await verlauf(spieler), await verlauf(mitspieler), await verlauf(gm)]).toEqual([true, false, true]);
  });

  it('uses the form that was active when the spell was cast', async () => {
    const form = createForm(held, 'Wolf', 'copy');
    if (!form.ok) throw new Error(form.error);
    const formId = (db.prepare('SELECT character_id AS id FROM character_forms WHERE base_character_id = ?').get(held) as { id: number }).id;
    db.prepare('UPDATE char_resources SET aktuell = 20 WHERE character_id = ?').run(formId);
    setActiveSheet(held, formId);
    const p = await raum(spieler);
    const abilityId = (db.prepare("SELECT id FROM char_abilities WHERE character_id = ? AND name = 'strahl'").get(formId) as { id: number }).id;
    wuerfel = [20];
    await p.sende({ type: 'roll.probe', charId: held, visibility: 'public', source: { kind: 'ability', abilityId } });
    setActiveSheet(held, held);
    await bestaetige(p, 12);
    expect([stand('ase', formId), stand('ase')]).toEqual([15, 20]);
  });

  it("works for a companion the GM rolls for, by its player's switch", async () => {
    const g = await raum(gm);
    expect(await wirke(g, 'knurren', [20], tier)).toBe('ok');
    expect(await bestaetige(g, 12)).toBe('ok');
    expect(stand('aus', tier)).toBe(15);
  });

  it('works for cooperation rolls', async () => {
    const p = await raum(spieler);
    expect(await p.sende({ type: 'roll.coop.propose', mode: 'coop', source: { kind: 'ability', abilityId: id('strahl') } })).toBe('ok');
    const poolId = p.pool();
    expect(await p.sende({ type: 'roll.coop.join', poolId, charId: held })).toBe('ok');
    wuerfel = [15];
    expect(await p.sende({ type: 'roll.coop.start', poolId })).toBe('ok');
    expect(stand('ase')).toBe(17);
  });

  it('works for requested, forced and group rolls', async () => {
    const [p, g] = [await raum(spieler), await raum(gm)];
    const source = { kind: 'ability', abilityId: id('strahl') };
    const fragen = [
      { type: 'roll.pending.request', targetUserId: spieler.id, targetCharId: held, source },
      { type: 'roll.pending.request', targetUserId: spieler.id, targetCharId: held, source },
      { type: 'roll.group.request', source },
    ];
    for (const [i, frage] of fragen.entries()) {
      const alt = p.anfrage();
      expect(await g.sende(frage)).toBe('ok');
      await expect.poll(() => p.anfrage() !== alt, { interval: 5 }).toBe(true);
      wuerfel = [5];
      expect(await (i === 1 ? g : p).sende({ type: `roll.pending.${i === 1 ? 'force' : 'accept'}`, requestId: p.anfrage() })).toBe('ok');
      expect(stand('ase')).toBe(15 - 5 * i);
    }
  });
});
