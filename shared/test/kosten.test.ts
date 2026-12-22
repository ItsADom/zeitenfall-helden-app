import { describe, expect, it } from 'vitest';
import { kostenMitBoni, kostenNachWurf, leseKosten, schreibeKosten } from '../src/kosten.js';

const teil = (betrag: number, energie: string, variabel = false) => ({ betrag, energie, variabel });

describe('leseKosten', () => {
  it.each([
    ['6', [teil(6, 'ase')]],
    ['5 AP', [teil(5, 'ase')]],
    ['2 AsP', [teil(2, 'ase')]],
    ['8 AU', [teil(8, 'aus')]],
    ['4 bis X', [teil(4, 'ase', true)]],
    ['4 AP bis X', [teil(4, 'ase', true)]],
    ['min 20', [teil(20, 'ase', true)]],
    ['min. 20 AP', [teil(20, 'ase', true)]],
    ['X AP', [teil(0, 'ase', true)]],
    ['5 AP + 2 LP', [teil(5, 'ase'), teil(2, 'le')]],
    ['5+2 LE', [teil(5, 'ase'), teil(2, 'le')]],
    ['3 seele/seelenenergie', [teil(3, 'Seele/Seelenenergie')]],
  ])('reads "%s"', (text, teile) => {
    expect(leseKosten(text, true, ['Seele/Seelenenergie'])).toEqual({ teile, zusatz: '' });
  });

  it.each(['1 AP pro Satz', '2 bis 5 AP', 'frei', '5 Mana', '5 AP, 2 LP', '99999', '5 AP + etwas'])('keeps "%s" as text', (text) => {
    expect(leseKosten(text, true)).toEqual({ teile: [], zusatz: text });
    expect(schreibeKosten(leseKosten(text, true))).toBe(text);
  });

  it('does not guess the energy of a bare number on an ability', () => {
    expect(leseKosten('5', false)).toEqual({ teile: [], zusatz: '5' });
    expect(leseKosten('5 AP', false).teile).toEqual([teil(5, 'ase')]);
  });

  it('reads energy names with brackets, digits or a plus back as they are', () => {
    const namen = ['Qi', 'Qi (dunkel)', 'Ki 2', 'Blut + 3 Asche'];
    for (const energie of namen)
      for (const variabel of [false, true])
        for (const zusatz of ['', 'je 2 Qi (dunkel)']) {
          const k = { teile: [teil(3, energie, variabel), teil(1, 'le')], zusatz };
          expect(leseKosten(schreibeKosten(k), true, namen)).toEqual(k);
        }
    expect(leseKosten('3 Qi (laut)', true, namen)).toEqual({ teile: [teil(3, 'Qi')], zusatz: 'laut' });
  });

  it('survives writing and reading', () => {
    for (const k of [
      { teile: [teil(5, 'ase'), teil(2, 'le', true), teil(1, 'Brutmenge/zustand')], zusatz: 'pro Satz (laut)' },
      { teile: [], zusatz: '(nur nachts)' },
      { teile: [], zusatz: '' },
      { teile: [teil(0, 'aus', true)], zusatz: '' },
    ]) expect(leseKosten(schreibeKosten(k), false, ['Brutmenge/zustand'])).toEqual(k);
  });
});

describe('amounts', () => {
  it('merges rows of one energy and applies bonuses, never below 1', () => {
    expect(kostenMitBoni([teil(3, 'ase'), teil(2, 'ase', true), teil(2, 'le')], { ase: -1, le: -5 })).toEqual([teil(4, 'ase', true), teil(1, 'le')]);
    expect(kostenMitBoni([teil(0, 'ase', true)], { ase: 2 })).toEqual([teil(0, 'ase', true)]);
  });
  it('halves only a plain failure, rounded up', () => {
    expect(kostenNachWurf(5, { success: false, criticalFailure: false })).toBe(3);
    expect(kostenNachWurf(5, { success: false, criticalFailure: true })).toBe(5);
    expect(kostenNachWurf(5, { success: true, criticalFailure: false })).toBe(5);
  });
});
