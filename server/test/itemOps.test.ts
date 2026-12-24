// applyItemOps against a real database. The property CLAUDE.md calls critical:
// a client can never touch a row it was never shown. shared/test/items.test.ts
// covers diffItems on the client side; this covers the server side of it.
import { describe, expect, it } from 'vitest';
import { diffItems, duplicateItem, makeItem, ohneVerborgeneItems, verwendeLadung } from 'shared';
import type { Item } from 'shared';
import { applyItemOps, loadItems } from '../src/characterData.js';
import { createCharacter, createUser } from './helpers.js';

const spieler = createUser();

function neuerHeld(): number {
  return createCharacter(spieler.id);
}

/** What a player's client holds: the server's view with hidden data stripped. */
const spielerSicht = (charId: number): Item[] => ohneVerborgeneItems(loadItems(charId));

describe('applyItemOps', () => {
  it('adds, patches, reorders and removes by uid', () => {
    const id = neuerHeld();
    const a = makeItem({ uid: 'a', name: 'Seil' });
    const b = makeItem({ uid: 'b', name: 'Fackel', anzahl: 3 });
    applyItemOps(id, [{ op: 'add', item: a }, { op: 'add', item: b }], false);
    expect(loadItems(id).map((i) => i.name)).toEqual(['Seil', 'Fackel']);

    applyItemOps(id, [{ op: 'patch', uid: 'b', patch: { anzahl: 2 } }, { op: 'reorder', uids: ['b', 'a'] }], false);
    expect(loadItems(id).map((i) => [i.name, i.anzahl])).toEqual([['Fackel', 2], ['Seil', 1]]);

    applyItemOps(id, [{ op: 'remove', uid: 'a' }], false);
    expect(loadItems(id).map((i) => i.uid)).toEqual(['b']);
  });

  it('keeps item ids stable across patches (rows are updated in place)', () => {
    const id = neuerHeld();
    applyItemOps(id, [{ op: 'add', item: makeItem({ uid: 'x', name: 'Dolch' }) }], false);
    const vorher = loadItems(id)[0].id;
    applyItemOps(id, [{ op: 'patch', uid: 'x', patch: { name: 'Langdolch' } }], false);
    expect(loadItems(id)[0]).toMatchObject({ id: vorher, name: 'Langdolch' });
  });

  it('treats a repeated add (network retry) as a patch, not a second row', () => {
    const id = neuerHeld();
    const item = makeItem({ uid: 'r', name: 'Brot' });
    applyItemOps(id, [{ op: 'add', item }], false);
    applyItemOps(id, [{ op: 'add', item: { ...item, anzahl: 5 } }], false);
    expect(loadItems(id)).toHaveLength(1);
    expect(loadItems(id)[0].anzahl).toBe(5);
  });

  it('ignores ops on uids that do not exist (deleted meanwhile by someone else)', () => {
    const id = neuerHeld();
    applyItemOps(id, [{ op: 'patch', uid: 'gibtsnicht', patch: { name: 'X' } }, { op: 'remove', uid: 'auchnicht' }], false);
    expect(loadItems(id)).toEqual([]);
  });

  it('a player save never drops a hidden bonus row it was never shown', () => {
    const id = neuerHeld();
    // GM adds a ring with one visible and one hidden bonus.
    applyItemOps(
      id,
      [
        {
          op: 'add',
          item: makeItem({
            uid: 'ring',
            name: 'Ring',
            bonusse: [
              { uid: 'offen', kind: 'attr', code: 'MU', feld: '', wert: 1, verborgen: false },
              { uid: 'geheim', kind: 'attr', code: 'KL', feld: '', wert: 2, verborgen: true },
            ],
          }),
        },
      ],
      true,
    );
    const gespeichert = loadItems(id)[0];
    expect(gespeichert.bonusse.map((b) => b.uid)).toEqual(['offen', 'geheim']);

    // The player only ever sees the visible row, edits the item and saves.
    const vorher = spielerSicht(id);
    expect(vorher[0].bonusse.map((b) => b.uid)).toEqual(['offen']);
    const nachher = vorher.map((it) => ({ ...it, name: 'Ring des Mutes', bonusse: [] }));
    applyItemOps(id, diffItems(vorher, nachher), false);

    const danach = loadItems(id)[0];
    expect(danach.name).toBe('Ring des Mutes');
    // The visible bonus the player removed is gone; the hidden one is untouched.
    expect(danach.bonusse.map((b) => [b.uid, b.wert, b.verborgen])).toEqual([['geheim', 2, true]]);
  });

  it('a player cannot patch, remove or reveal a hidden bonus even when guessing its uid', () => {
    const id = neuerHeld();
    applyItemOps(
      id,
      [{ op: 'add', item: makeItem({ uid: 'amulett', bonusse: [{ uid: 'g', kind: 'attr', code: 'KL', feld: '', wert: 3, verborgen: true }] }) }],
      true,
    );
    applyItemOps(
      id,
      [
        { op: 'patchBonus', itemUid: 'amulett', bonusUid: 'g', patch: { wert: 99, verborgen: false } },
        { op: 'removeBonus', itemUid: 'amulett', bonusUid: 'g' },
        { op: 'addBonus', itemUid: 'amulett', bonus: { uid: 'g', kind: 'attr', code: 'KL', feld: '', wert: 50, verborgen: false } },
      ],
      false,
    );
    expect(loadItems(id)[0].bonusse).toEqual([{ uid: 'g', kind: 'attr', code: 'KL', feld: '', wert: 3, verborgen: true }]);
  });

  it('a player cannot change a hidden armour value, nor hide anything', () => {
    const id = neuerHeld();
    applyItemOps(id, [{ op: 'add', item: makeItem({ uid: 'kette', name: 'Kettenhemd', rs: 4, rsVerborgen: true }) }], true);
    applyItemOps(id, [{ op: 'patch', uid: 'kette', patch: { rs: 9, rsVerborgen: false, name: 'Hemd' } }], false);
    expect(loadItems(id)[0]).toMatchObject({ name: 'Hemd', rs: 4, rsVerborgen: true });

    // A player's own new item can never start hidden.
    applyItemOps(id, [{ op: 'add', item: makeItem({ uid: 'neu', rs: 1, rsVerborgen: true }) }], false);
    expect(loadItems(id).find((i) => i.uid === 'neu')?.rsVerborgen).toBe(false);
  });

  it('revealing is one-way: once visible, not even the GM can hide it again', () => {
    const id = neuerHeld();
    applyItemOps(id, [{ op: 'add', item: makeItem({ uid: 's', rs: 2, rsVerborgen: true }) }], true);
    applyItemOps(id, [{ op: 'patch', uid: 's', patch: { rsVerborgen: false } }], true);
    expect(loadItems(id)[0].rsVerborgen).toBe(false);
    applyItemOps(id, [{ op: 'patch', uid: 's', patch: { rsVerborgen: true } }], true);
    expect(loadItems(id)[0].rsVerborgen).toBe(false);
  });

  describe('revealable texts', () => {
    const anlegen = (id: number) =>
      applyItemOps(id, [{ op: 'add', item: makeItem({ uid: 'schwert', name: 'Schwert', anzahl: 2, ladungMax: 3, ladungAktuell: 3, texte: [
        { uid: 'offen', text: 'Runen', verborgen: false, andeuten: false },
        { uid: 'teaser', text: 'Geheimer Name', verborgen: true, andeuten: true },
        { uid: 'geheim', text: 'Verflucht', verborgen: true, andeuten: false },
      ] }) }], true);

    it('players get revealed texts, an empty teaser, and nothing of the rest', () => {
      const id = neuerHeld();
      anlegen(id);
      const sicht = spielerSicht(id);
      expect(sicht[0].texte.map((t) => [t.uid, t.text])).toEqual([['offen', 'Runen'], ['teaser', '']]);
      expect(JSON.stringify(sicht)).not.toMatch(/Geheimer Name|Verflucht/);
    });

    it('the GM reveals one text at a time, one-way, through diffItems', () => {
      const id = neuerHeld();
      anlegen(id);
      const setze = (verborgen: boolean) => {
        const vorher = loadItems(id);
        const nachher = vorher.map((it) => ({ ...it, texte: it.texte.map((t) => (t.uid === 'geheim' ? { ...t, verborgen } : t)) }));
        applyItemOps(id, diffItems(vorher, nachher), true);
      };
      setze(false);
      expect(spielerSicht(id)[0].texte.map((t) => t.text)).toEqual(['Runen', '', 'Verflucht']);
      setze(true);
      expect(loadItems(id)[0].texte[2].verborgen).toBe(false);
    });

    it('the GM can edit and remove texts, and toggling the teaser does not reveal', () => {
      const id = neuerHeld();
      anlegen(id);
      applyItemOps(id, [
        { op: 'removeText', itemUid: 'schwert', textUid: 'offen' },
        { op: 'patchText', itemUid: 'schwert', textUid: 'geheim', patch: { text: 'Gesegnet', andeuten: true } },
      ], true);
      expect(loadItems(id)[0].texte).toEqual([
        { uid: 'teaser', text: 'Geheimer Name', verborgen: true, andeuten: true },
        { uid: 'geheim', text: 'Gesegnet', verborgen: true, andeuten: true },
      ]);
    });

    it('players cannot add, change, reveal or remove any text', () => {
      const id = neuerHeld();
      anlegen(id);
      const vorher = loadItems(id)[0].texte;
      applyItemOps(id, [
        { op: 'patchText', itemUid: 'schwert', textUid: 'geheim', patch: { verborgen: false } },
        { op: 'patchText', itemUid: 'schwert', textUid: 'offen', patch: { text: 'X' } },
        { op: 'removeText', itemUid: 'schwert', textUid: 'offen' },
        { op: 'addText', itemUid: 'schwert', text: { uid: 'neu', text: 'X', verborgen: false, andeuten: false } },
        { op: 'addText', itemUid: 'schwert', text: { uid: 'geheim', text: 'X', verborgen: false, andeuten: false } },
        { op: 'patch', uid: 'schwert', patch: { texte: [], notiz: 'eigene Notiz' } },
      ], false);
      expect(loadItems(id)[0]).toMatchObject({ notiz: 'eigene Notiz', texte: vorher });
    });

    it('a copy split off by a player keeps the texts the player cannot see', () => {
      const id = neuerHeld();
      anlegen(id);
      const vorher = spielerSicht(id);
      applyItemOps(id, diffItems(vorher, verwendeLadung(vorher, 'schwert')), false);
      const [a, b] = loadItems(id);
      const inhalt = (it: Item) => it.texte.map(({ uid: _uid, ...t }) => t);
      expect(inhalt(b)).toEqual(inhalt(a));
      expect(b.texte.some((t) => a.texte.some((x) => x.uid === t.uid))).toBe(false);
      expect(b.kopieVon).toBeUndefined();
    });
  });

  it('a copy made by a player keeps hidden bonuses, armour, durability and weapon values', () => {
    const id = neuerHeld();
    applyItemOps(id, [{ op: 'add', item: makeItem({
      uid: 'axt', name: 'Axt', waffenArt: 'nah', rs: 4, rsVerborgen: true, haltbarkeitMax: 9, haltbarkeitAktuell: 7, haltbarkeitVerborgen: true,
      bonusse: [
        { uid: 'offen', kind: 'attr', code: 'MU', feld: '', wert: 1, verborgen: false },
        { uid: 'geheim', kind: 'attr', code: 'KL', feld: '', wert: 2, verborgen: true },
      ],
      waffenStats: [
        { uid: 's1', feld: 'schaden', wert: '1W6', verborgen: false },
        { uid: 's2', feld: 'at', wert: '3', verborgen: true },
      ],
    }) }], true);
    const vorher = spielerSicht(id);
    applyItemOps(id, diffItems(vorher, [...vorher, duplicateItem(vorher[0])]), false);

    const [a, b] = loadItems(id);
    const ohneUid = (rows: readonly { uid: string }[]) => rows.map(({ uid: _uid, ...r }) => r);
    expect(b).toMatchObject({ rs: 4, rsVerborgen: true, haltbarkeitMax: 9, haltbarkeitAktuell: 7, haltbarkeitVerborgen: true });
    expect(ohneUid(b.bonusse)).toEqual(ohneUid(a.bonusse));
    expect(ohneUid(b.waffenStats)).toEqual(ohneUid(a.waffenStats));
    const uids = [...a.bonusse, ...b.bonusse, ...a.waffenStats, ...b.waffenStats].map((r) => r.uid);
    expect(new Set(uids).size).toBe(uids.length);
    // And the copy gives nothing away.
    const kopie = spielerSicht(id)[1];
    expect(kopie).toMatchObject({ rs: 0, haltbarkeitMax: 0 });
    expect(kopie.bonusse.map((x) => x.code)).toEqual(['MU']);
    expect(kopie.waffenStats.map((x) => x.wert)).toEqual(['1W6', '']);
  });

  it('ops on one character never reach another character', () => {
    const a = neuerHeld();
    const b = neuerHeld();
    applyItemOps(b, [{ op: 'add', item: makeItem({ uid: 'fremd', name: 'Fremd' }) }], false);
    applyItemOps(a, [{ op: 'remove', uid: 'fremd' }, { op: 'patch', uid: 'fremd', patch: { name: 'Gekapert' } }], false);
    expect(loadItems(b).map((i) => i.name)).toEqual(['Fremd']);
  });

  it('survives junk input without throwing', () => {
    const id = neuerHeld();
    expect(() => applyItemOps(id, null, false)).not.toThrow();
    expect(() => applyItemOps(id, 'kaputt', false)).not.toThrow();
    expect(() => applyItemOps(id, [null, 42, { op: 'unbekannt' }, { op: 'add' }], false)).not.toThrow();
  });
});
