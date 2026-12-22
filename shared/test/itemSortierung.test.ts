import { expect, it } from 'vitest';
import { itemsSortiert, makeItem } from '../src/index.js';

const items = [
  makeItem({ uid: 'seil', name: 'Seil', anzahl: 1, gewicht: 2 }),
  makeItem({ uid: 'pfeil', name: 'Pfeil', anzahl: 30, gewicht: 0.1 }),
  makeItem({ uid: 'oel', name: 'Öl', anzahl: 1, gewicht: 2 }),
];
const uids = (art: Parameters<typeof itemsSortiert>[1]) => itemsSortiert(items, art).map((x) => x.uid);

it('sorts a container by name, weight of the row or amount, and leaves the list alone', () => {
  expect(uids('')).toEqual(['seil', 'pfeil', 'oel']);
  expect(uids('name')).toEqual(['oel', 'pfeil', 'seil']);
  expect(uids('gewicht')).toEqual(['pfeil', 'oel', 'seil']);
  expect(uids('anzahl')).toEqual(['pfeil', 'oel', 'seil']);
  expect(items.map((x) => x.uid)).toEqual(['seil', 'pfeil', 'oel']);
});
