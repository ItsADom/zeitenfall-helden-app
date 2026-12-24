import { describe, expect, it } from 'vitest';
import { attrBonusKey, makeItem, TRAGLAST_BONUS_KEY, wornBoni } from '../src/items.js';
import type { ItemBonus } from '../src/items.js';
import { bogenBoni, diffVorteile, makeVorteil } from '../src/vorteile.js';

const bonus = (over: Partial<ItemBonus>): ItemBonus => ({ uid: 'b', kind: 'attr', code: 'KO', feld: '', wert: 1, verborgen: false, ...over });

describe('diffVorteile', () => {
  it('no change, no ops', () => {
    const v = makeVorteil({ uid: 'a', name: 'Zäh' });
    expect(diffVorteile([v], [{ ...v }])).toEqual([]);
  });
  it('patch carries only the changed fields', () => {
    const v = makeVorteil({ uid: 'a', name: 'Zäh' });
    expect(diffVorteile([v], [{ ...v, wert: '2' }])).toEqual([{ op: 'patch', uid: 'a', patch: { wert: '2' } }]);
  });
  it('a changed bonus list travels whole in the patch', () => {
    const v = makeVorteil({ uid: 'a', boni: [bonus({ wert: 1 })] });
    const boni = [bonus({ wert: 2 })];
    expect(diffVorteile([v], [{ ...v, boni }])).toEqual([{ op: 'patch', uid: 'a', patch: { boni } }]);
    expect(diffVorteile([v], [{ ...v, boni: [bonus({ wert: 1 })] }])).toEqual([]);
  });
  it('add, remove and reorder', () => {
    const a = makeVorteil({ uid: 'a' });
    const b = makeVorteil({ uid: 'b' });
    const c = makeVorteil({ uid: 'c' });
    expect(diffVorteile([a], [b])).toEqual([{ op: 'remove', uid: 'a' }, { op: 'add', vorteil: b }]);
    expect(diffVorteile([a, b], [b, a, c]).map((o) => o.op)).toEqual(['add', 'reorder']);
  });
  it('switching the type is a patch', () => {
    const v = makeVorteil({ uid: 'a', art: 'vorteil' });
    expect(diffVorteile([v], [{ ...v, art: 'nachteil' }])).toEqual([{ op: 'patch', uid: 'a', patch: { art: 'nachteil' } }]);
  });
});

describe('bogenBoni', () => {
  it('adds Vorteile to worn items; unworn items still do not count', () => {
    const items = [
      makeItem({ uid: 'i1', name: 'Gürtel', location: 'getragen', bonusse: [bonus({ code: 'KO', wert: 1 })] }),
      makeItem({ uid: 'i2', name: 'Im Rucksack', location: 'inventar', bonusse: [bonus({ code: 'KO', wert: 5 })] }),
    ];
    const vorteile = [
      makeVorteil({ name: 'Zäh', boni: [bonus({ code: 'KO', wert: 2 })] }),
      makeVorteil({ name: 'Schwächlich', art: 'nachteil', boni: [bonus({ kind: 'traglast', code: '', wert: -10 })] }),
    ];
    const boni = bogenBoni(items, vorteile);
    expect(boni.attrs.KO).toBe(3);
    expect(boni.traglast).toBe(-10);
    expect(boni.quellen[attrBonusKey('KO')]).toEqual(['Gürtel (+1)', 'Zäh (+2)']);
    expect(boni.quellen[TRAGLAST_BONUS_KEY]).toEqual(['Schwächlich (-10)']);
  });
  it('without Vorteile it equals wornBoni', () => {
    const items = [makeItem({ uid: 'i1', name: 'Ring', location: 'getragen', bonusse: [bonus({ code: 'MU', wert: 1 })] })];
    expect(bogenBoni(items, [])).toEqual(wornBoni(items));
  });
});
