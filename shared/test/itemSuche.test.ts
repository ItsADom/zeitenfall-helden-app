import { describe, expect, it } from 'vitest';
import { entferneAus, itemOrt, makeItem, sucheItems } from '../src/index.js';

const tasche = makeItem({ uid: 't', name: 'Rucksack', istBehaelter: true });
const items = [
  makeItem({ uid: 'a', name: 'Großer Heiltrank', kategorie: 'Tränke', location: 'behaelter', containerUid: 't' }),
  makeItem({ uid: 'b', name: 'Heiltrank', kategorie: 'Tränke', notiz: 'Seil' }),
  makeItem({ uid: 'c', name: 'Unheilskarte', kategorie: 'Papiere' }),
  makeItem({ uid: 'd', name: 'Verband', kategorie: 'Heilmittel', location: 'getragen', zone: 'Gürtel' }),
  tasche,
];
const uids = (q: string) => sucheItems(items, q).map((x) => x.uid);

describe('sucheItems', () => {
  it('ranks start of name, start of a word, inside a word, category', () => expect(uids('heil')).toEqual(['b', 'a', 'c', 'd']));
  it('needs every word, in name or category', () => {
    expect(uids('groß tränke')).toEqual(['a']);
    expect(uids('groß papiere')).toEqual([]);
  });
  it('leaves notes out and finds nothing for an empty input', () => {
    expect(uids('seil')).toEqual([]);
    expect(uids('  ')).toEqual([]);
  });
});

it('itemOrt names container, zone, house and room', () => {
  expect(itemOrt(items[0], items)).toBe('Rucksack');
  expect(itemOrt(items[3], items)).toBe('Getragen: Gürtel');
  expect(itemOrt(makeItem({ haus: 'Villa', raum: 'Keller' }), [])).toBe('Villa, Keller');
  expect(itemOrt(tasche, items)).toBe('');
});

it('entferneAus frees what the removed container held', () => {
  const rest = entferneAus(items, 't');
  expect(rest).toHaveLength(4);
  expect(rest[0]).toMatchObject({ uid: 'a', location: 'inventar', containerUid: '' });
});
