// applyItemOps against a real database. The property CLAUDE.md calls critical:
// a client can never touch a row it was never shown. shared/test/items.test.ts
// covers diffItems on the client side; this covers the server side of it.
import { describe, expect, it } from 'vitest';
import { diffItems, makeItem, ohneVerborgeneItems } from 'shared';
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
