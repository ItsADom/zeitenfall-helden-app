import { describe, expect, it } from 'vitest';
import { diffItems, duplicateItem, makeItem, ohneVerborgeneItems, SCHAERFE_UNBEKANNT, schaerfbar, schaerfeBonus, schaerfeSchlaege } from '../src/index.js';

describe('sharpened weapons', () => {
  const schwert = makeItem({ waffenArt: 'nah', haltbarkeitMax: 100, haltbarkeitAktuell: 41 });
  it('rounds up, both the damage and the hits', () => {
    expect([1, 10, 11, 0, -3].map(schaerfeBonus)).toEqual([1, 1, 2, 0, 0]);
    expect([100, 41, 40, 1, 0].map((haltbarkeitAktuell) => schaerfeSchlaege({ haltbarkeitAktuell }))).toEqual([5, 3, 2, 1, 0]);
  });
  it('only for melee weapons with a durability', () => {
    expect(schaerfbar(schwert)).toBe(true);
    expect(schaerfbar({ ...schwert, waffenArt: 'fern' })).toBe(false);
    expect(schaerfbar({ ...schwert, haltbarkeitMax: 0 })).toBe(false);
  });
  it('does not give a hidden durability away, is never saved by a client and not copied', () => {
    const scharf = { ...schwert, schaerfe: 3 };
    expect(ohneVerborgeneItems([scharf])[0].schaerfe).toBe(3);
    expect(ohneVerborgeneItems([{ ...scharf, haltbarkeitVerborgen: true }])[0].schaerfe).toBe(SCHAERFE_UNBEKANNT);
    expect(diffItems([schwert], [scharf])).toEqual([]);
    expect(duplicateItem(scharf).schaerfe).toBe(0);
  });
});
