import { expect, it } from 'vitest';
import { effektiveRd, makeItem, munitionsZusatz, munitionsZusatzText, type Item } from '../src/index.js';

const mit = (rd: string, munitionRd: string, rest: Partial<Item> = {}) => {
  const pfeil = makeItem({ uid: 'p', name: 'Pfeil', kategorie: 'Munition', munitionRd, ...rest });
  const stat = (feld: 'rd' | 'munitionUid', wert: string) => ({ uid: feld, feld, wert, verborgen: false });
  return [makeItem({ waffenArt: 'fern', waffenStats: [stat('rd', rd), stat('munitionUid', 'p')] }), [pfeil]] as const;
};

it('adds the RD of the ammunition to that of the weapon', () => {
  expect(effektiveRd(...mit('5', '+2'))).toBe('7');
  expect(effektiveRd(...mit('5', '-1'))).toBe('4');
  expect(effektiveRd(...mit('', '2'))).toBe('2');
  expect(effektiveRd(...mit('1,5', '1'))).toBe('2,5');
  expect(effektiveRd(...mit('5', ''))).toBe('5');
  expect(effektiveRd(...mit('1W6', '2'))).toBe('1W6+2');
});

it('names what the ammunition adds, and nothing if it adds nothing', () => {
  expect(munitionsZusatzText(munitionsZusatz(...mit('5', '2', { munitionSchaden: '1W3' }))!)).toBe('Pfeil: Schaden +1W3, RD +2');
  expect(munitionsZusatz(...mit('5', ''))).toBeUndefined();
});
