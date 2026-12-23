// The real Express app (createApp) against an in-memory database: login,
// who may read or write a character, and the rule that hidden data is never
// SENT to a player, not merely not rendered.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeItem } from 'shared';
import { applyItemOps, loadItems } from '../src/characterData.js';
import { db, createCharacter, createGroup, createUser, startServer } from './helpers.js';
import type { TestServer } from './helpers.js';

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(async () => {
  await s.close();
});

describe('login', () => {
  it('rejects a wrong password and accepts the right one, case-insensitive name', async () => {
    const u = createUser({ name: 'Alrik', password: 'richtig' });
    const falsch = await s.api('POST', '/login', null, { username: 'alrik', password: 'falsch' });
    expect(falsch.status).toBe(401);

    const res = await fetch(s.url + '/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'ALRIK', password: 'richtig' }),
    });
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^helden_session=[0-9a-f]{64};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');

    const me = await fetch(s.url + '/api/me', { headers: { cookie: cookie.split(';')[0] } });
    expect((await me.json()).id).toBe(u.id);
  });

  it('locks an account out after repeated failures', async () => {
    createUser({ name: 'Ziel', password: 'richtig' });
    const status: number[] = [];
    for (let i = 0; i < 9; i++) status.push((await s.api('POST', '/login', null, { username: 'ziel', password: 'x' })).status);
    expect(status.slice(0, 8).every((c) => c === 401)).toBe(true);
    expect(status[8]).toBe(429);
    // Even the right password is refused while locked.
    expect((await s.api('POST', '/login', null, { username: 'ziel', password: 'richtig' })).status).toBe(429);
  });

  it('logout ends the session', async () => {
    const u = createUser();
    expect((await s.api('GET', '/me', u)).status).toBe(200);
    await s.api('POST', '/logout', u);
    expect((await s.api('GET', '/me', u)).status).toBe(401);
  });
});

describe('character access', () => {
  const gruppe = createGroup();
  const besitzer = createUser();
  const mitspieler = createUser();
  const fremder = createUser();
  const sl = createUser({ gm: true });
  const verwaltung = createUser({ admin: true });
  const held = createCharacter(besitzer.id, gruppe);
  createCharacter(mitspieler.id, gruppe); // makes mitspieler a group member

  it('anonymous requests are refused', async () => {
    expect((await s.api('GET', `/characters/${held}`)).status).toBe(401);
  });

  it('owner and GM get the full sheet', async () => {
    for (const u of [besitzer, sl]) {
      const r = await s.api('GET', `/characters/${held}`, u);
      expect(r.status).toBe(200);
      expect(r.body.access).toBe('edit');
      expect(r.body.data).toBeTruthy();
    }
  });

  it('a group member gets the summary only, never the full data', async () => {
    const r = await s.api('GET', `/characters/${held}`, mitspieler);
    expect(r.status).toBe(200);
    expect(r.body.access).toBe('summary');
    expect(r.body.data).toBeUndefined();
  });

  it('an admin without GM rights may inspect but not edit', async () => {
    const r = await s.api('GET', `/characters/${held}`, verwaltung);
    expect(r.body.access).toBe('inspect');
    const w = await s.api('POST', `/characters/${held}/items/ops`, verwaltung, [{ op: 'add', item: makeItem({ uid: 'v' }) }]);
    expect(w.status).toBe(404);
  });

  it('a stranger sees nothing: 404, not 403, so the id leaks nothing', async () => {
    const r = await s.api('GET', `/characters/${held}`, fremder);
    expect(r.status).toBe(404);
  });

  it('only owner and GM can write; others change nothing', async () => {
    for (const u of [mitspieler, fremder]) {
      const r = await s.api('POST', `/characters/${held}/items/ops`, u, [{ op: 'add', item: makeItem({ uid: `von-${u.id}` }) }]);
      expect(r.status).toBe(404);
    }
    expect(loadItems(held)).toEqual([]);
    const ok = await s.api('POST', `/characters/${held}/items/ops`, besitzer, [{ op: 'add', item: makeItem({ uid: 'eigen', name: 'Eigenes' }) }]);
    expect(ok.status).toBe(200);
    expect(loadItems(held).map((i) => i.uid)).toEqual(['eigen']);
  });

  it('GM-only routes refuse players', async () => {
    expect((await s.api('GET', `/groups/${gruppe}/overview`, besitzer)).status).toBe(403);
    expect((await s.api('GET', `/groups/${gruppe}/overview`, sl)).status).toBe(200);
  });

  it('the GM overview shows the training of the day', async () => {
    db.prepare('UPDATE char_meta SET trainingLeseHeute = 3 WHERE character_id = ?').run(held);
    const { characters } = (await s.api('GET', `/groups/${gruppe}/overview`, sl)).body as { characters: { id: number; training: number }[] };
    expect(characters.find((c) => c.id === held)?.training).toBe(3);
  });

  it('hidden item values never leave the server for the owning player', async () => {
    const geheim = createCharacter(besitzer.id, gruppe);
    applyItemOps(
      geheim,
      [
        {
          op: 'add',
          item: makeItem({
            uid: 'ruestung',
            name: 'Alte Rüstung',
            rs: 7357,
            rsVerborgen: true,
            bonusse: [{ uid: 'b', kind: 'attr', code: 'KL', feld: '', wert: 4242, verborgen: true }],
          }),
        },
      ],
      true,
    );
    const sheet = await s.api('GET', `/characters/${geheim}`, besitzer);
    expect(sheet.status).toBe(200);
    expect(sheet.text).toContain('Alte Rüstung');
    expect(sheet.text).not.toContain('7357');
    expect(sheet.text).not.toContain('4242');

    // The ops answer goes back to the same player: same rule.
    const ops = await s.api('POST', `/characters/${geheim}/items/ops`, besitzer, [{ op: 'patch', uid: 'ruestung', patch: { notiz: 'rostig' } }]);
    expect(ops.text).toContain('rostig');
    expect(ops.text).not.toContain('7357');
    expect(ops.text).not.toContain('4242');

    // The GM still sees the real values.
    const slSicht = await s.api('GET', `/characters/${geheim}`, sl);
    expect(slSicht.text).toContain('7357');
    expect(slSicht.text).toContain('4242');
  });
});

describe('moving items to and from companions', () => {
  const gruppe = createGroup();
  const besitzer = createUser();
  const mitspieler = createUser();
  const allein = createUser();
  const held = createCharacter(besitzer.id, gruppe);
  const freund = createCharacter(mitspieler.id, gruppe);
  const einzelgaenger = createCharacter(allein.id);
  const fremderOhneGruppe = createCharacter(createUser().id);
  let wolf = 0;
  let rabe = 0;
  let n = 0;

  beforeAll(async () => {
    wolf = (await s.api('POST', `/characters/${held}/companions`, besitzer, { name: 'Wolf', template: 'tier' })).body.id;
    rabe = (await s.api('POST', `/characters/${einzelgaenger}/companions`, allein, { name: 'Rabe', template: 'tier' })).body.id;
  });

  it('knows whether it is an animal, and shows the group only the personal fields', async () => {
    const bio = async () => (await s.api('GET', `/characters/${wolf}`, besitzer)).body.data.bio;
    expect((await bio()).begleiterArt).toBe('tier');
    const speichere = async (neu: Record<string, string>) =>
      expect((await s.api('PUT', `/characters/${wolf}/section/bio`, besitzer, { ...(await bio()), ...neu })).status).toBe(200);
    const sicht = async () => (await s.api('GET', `/characters/${wolf}`, mitspieler)).body.summary;

    await speichere({ tierart: 'Wolf', kultur: 'Rudel', haarfarbe: 'grau', sidebarNotiz: 'GEHEIM', unterhalt: 'KNOCHEN' });
    const zeige = (art: string) => ({
      titel: art,
      felder: expect.arrayContaining([{ label: 'Tierart', wert: 'Wolf' }, { label: 'Kultur', wert: 'Rudel' }]),
    });
    expect((await sicht()).steckbrief).toEqual(zeige('Steckbrief'));
    expect(JSON.stringify(await sicht())).not.toMatch(/GEHEIM|KNOCHEN/);

    await speichere({ begleiterArt: 'humanoid' });
    expect((await sicht()).steckbrief).toEqual(zeige('Person'));
    await speichere({ begleiterArt: 'drache' });
    expect((await bio()).begleiterArt).toBe('');
  });

  /** Gives `von` a new item and moves it; the status, and where the item is afterwards. */
  const ziehe = async (wer: ReturnType<typeof createUser>, von: number, ziel: { toOwnerType: string; toOwnerId: number }) => {
    const uid = `zug${++n}`;
    expect((await s.api('POST', `/characters/${von}/items/ops`, wer, [{ op: 'add', item: { uid, name: 'Seil' } }])).status).toBe(200);
    const { status } = await s.api('POST', `/characters/${von}/items/${uid}/move`, wer, ziel);
    const { t, id } = db.prepare('SELECT owner_type AS t, owner_id AS id FROM char_items WHERE uid = ?').get(uid) as { t: string; id: number };
    return `${status} ${t} ${id}`;
  };
  const an = (id: number) => ({ toOwnerType: 'character', toOwnerId: id });

  it('the group lists companions below their character', async () => {
    const r = await s.api('GET', `/groups/${gruppe}`, mitspieler);
    expect(r.body.characters.map((c: { id: number; companions: unknown }) => [c.id, c.companions])).toEqual(
      expect.arrayContaining([[held, [{ id: wolf, name: 'Wolf' }]], [freund, []]]),
    );
  });

  it('works both ways, for the owner, the group and its pool', async () => {
    expect(await ziehe(besitzer, held, an(wolf))).toBe(`200 character ${wolf}`);
    expect(await ziehe(besitzer, wolf, an(held))).toBe(`200 character ${held}`);
    expect(await ziehe(mitspieler, freund, an(wolf))).toBe(`200 character ${wolf}`);
    expect(await ziehe(besitzer, wolf, { toOwnerType: 'group', toOwnerId: gruppe })).toBe(`200 group ${gruppe}`);
  });

  it('works without a group, but only within the family', async () => {
    expect(await ziehe(allein, einzelgaenger, an(rabe))).toBe(`200 character ${rabe}`);
    expect(await ziehe(allein, rabe, an(einzelgaenger))).toBe(`200 character ${einzelgaenger}`);
    expect(await ziehe(allein, einzelgaenger, an(fremderOhneGruppe))).toBe(`400 character ${einzelgaenger}`);
    expect(await ziehe(allein, einzelgaenger, an(wolf))).toBe(`400 character ${einzelgaenger}`);
    expect(await ziehe(besitzer, held, an(rabe))).toBe(`400 character ${held}`);
  });
});

describe('wiki GM regions', () => {
  const sl = createUser({ gm: true });
  const spieler = createUser();
  const GEHEIM = 'Drachenhortgeheimnis';
  let slug = '';

  beforeAll(async () => {
    const neu = await s.api('POST', '/wiki/seiten', sl, { titel: 'Die alte Mine' });
    expect(neu.status).toBe(200);
    slug = neu.body.slug;
    const quelle = await s.api('GET', `/wiki/seiten/${slug}/quelle`, sl);
    const text = ['Eine verlassene Mine.', '', '```gm', `Unten liegt das ${GEHEIM}.`, '```', '', 'Ende.'].join('\n');
    const put = await s.api('PUT', `/wiki/seiten/${slug}`, sl, { text, basisRev: quelle.body.seite.revisionId });
    expect(put.status).toBe(200);
  });

  it('a player reading the page receives no GM text at all', async () => {
    const r = await s.api('GET', `/wiki/seiten/${slug}`, spieler);
    expect(r.status).toBe(200);
    expect(r.text).toContain('verlassene Mine');
    expect(r.text).not.toContain(GEHEIM);
  });

  it('the GM still reads it', async () => {
    const r = await s.api('GET', `/wiki/seiten/${slug}`, sl);
    expect(r.text).toContain(GEHEIM);
  });

  it('search does not find the page by GM-only words for a player', async () => {
    const spielerSuche = await s.api('GET', `/wiki/suche?q=${GEHEIM}`, spieler);
    // (The answer echoes the query itself back in `q`, so only the hits count.)
    expect(spielerSuche.body.treffer).toEqual([]);
    const slSuche = await s.api('GET', `/wiki/suche?q=${GEHEIM}`, sl);
    expect(slSuche.body.treffer.length).toBeGreaterThan(0);
  });

  it("a player's edit keeps the GM region it never saw", async () => {
    const quelle = await s.api('GET', `/wiki/seiten/${slug}/quelle`, spieler);
    expect(quelle.status).toBe(200);
    expect(quelle.text).not.toContain(GEHEIM);
    expect(quelle.body.seite.text).toContain('[[gm:1]]');

    const neu = quelle.body.seite.text.replace('Ende.', 'Ende. Ein Spieler war hier.');
    const put = await s.api('PUT', `/wiki/seiten/${slug}`, spieler, { text: neu, basisRev: quelle.body.seite.revisionId });
    expect(put.status).toBe(200);
    // The answer to the player's save is the player's view again.
    expect(put.text).not.toContain(GEHEIM);

    const slSicht = await s.api('GET', `/wiki/seiten/${slug}/quelle`, sl);
    expect(slSicht.body.seite.text).toContain(GEHEIM);
    expect(slSicht.body.seite.text).toContain('Ein Spieler war hier.');
  });
});
