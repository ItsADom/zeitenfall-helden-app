import { expect, it } from 'vitest';
import { begleiterArt, fremdeFelder, steckbriefGruppen, steckbriefZusammenfassung } from '../src/index.js';

const keys = (art: 'tier' | 'humanoid' | null) =>
  [...steckbriefGruppen(art).flatMap((g) => [...(g.singles ?? []), ...(g.pairs ?? []).flat()]), ...fremdeFelder(art)].map(([k]) => k);

it('takes the kind from the body type until one was chosen', () => {
  expect(begleiterArt('', 'vierbeiner')).toBe('tier');
  expect(begleiterArt(undefined, 'schlank')).toBe('humanoid');
  expect(begleiterArt('humanoid', 'vierbeiner')).toBe('humanoid');
});

it('leaves no field out, whichever kind is chosen', () => {
  expect(keys('tier').sort()).toEqual(keys('humanoid').sort());
  expect(new Set(keys('tier')).size).toBe(keys('tier').length);
  expect(fremdeFelder(null)).toEqual([]);
});

it('labels the summary by kind and skips empty fields', () => {
  expect(steckbriefZusammenfassung({ haarfarbe: 'grau', kultur: 'Rudel', rasseMod: 'x', zucht: ' ' }, 'tier')).toEqual([
    { label: 'Fell/Gefieder', wert: 'grau' },
    { label: 'Kultur', wert: 'Rudel' },
  ]);
});
