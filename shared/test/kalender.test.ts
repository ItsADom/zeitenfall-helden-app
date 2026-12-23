import { describe, expect, it } from 'vitest';
import {
  blockVon,
  blockName,
  datumText,
  kalenderBlock,
  montagFuer,
  tagAusWochenZaehler,
  wochenZaehler,
  naechsterWettermacher,
  reiseBaender,
  reiseEnde,
  reiseName,
  reisetagAm,
  reisetageGerundet,
  tagNummer,
  wetterBrauchtZweiten,
  wetterReihenfolge,
  wochentag,
  zerlegeTag,
  type KalenderAnzeige,
} from '../src/kalender';

const anzeige: KalenderAnzeige = { montagTag: 0, jahrName: 'BF', jahrVersatz: 0, untertitel: ['Firun', '', '', '', '', '', 'Praios', '', '', '', '', 'Hesinde'] };

describe('Tagnummer', () => {
  it('round-trips every day of a few years, including negative ones', () => {
    for (let n = -800; n < 1200; n++) expect(tagNummer(zerlegeTag(n))).toBe(n);
  });

  it('starts the year on 1. Juli', () => {
    expect(zerlegeTag(1049 * 365)).toEqual({ jahr: 1049, art: 'monat', monat: 6, tag: 1 });
    expect(zerlegeTag(1049 * 365 - 1)).toEqual({ jahr: 1048, art: 'monat', monat: 5, tag: 30 });
  });

  it('puts the Namenlose Tage between Dezember and Januar, in the year of that Dezember', () => {
    const dez30 = tagNummer({ jahr: 1049, art: 'monat', monat: 11, tag: 30 });
    expect(zerlegeTag(dez30 + 1)).toEqual({ jahr: 1049, art: 'namenlos', tag: 1 });
    expect(zerlegeTag(dez30 + 5)).toEqual({ jahr: 1049, art: 'namenlos', tag: 5 });
    expect(zerlegeTag(dez30 + 6)).toEqual({ jahr: 1049, art: 'monat', monat: 0, tag: 1 });
  });

  it('refuses dates that do not exist', () => {
    expect(() => tagNummer({ jahr: 1, art: 'namenlos', tag: 6 })).toThrow();
    expect(() => tagNummer({ jahr: 1, art: 'monat', monat: 12, tag: 1 })).toThrow();
    expect(() => tagNummer({ jahr: 1, art: 'monat', monat: 0, tag: 31 })).toThrow();
  });
});

describe('Wochentag', () => {
  it('leaves the Namenlose Tage out of the week', () => {
    // Pick an anchor so that 30. Dezember is a Dienstag.
    const dez30 = tagNummer({ jahr: 1049, art: 'monat', monat: 11, tag: 30 });
    const montag = dez30 - 1;
    expect(wochentag(dez30, montag)).toBe(1);
    for (let i = 1; i <= 5; i++) expect(wochentag(dez30 + i, montag)).toBeNull();
    expect(wochentag(dez30 + 6, montag)).toBe(2); // 1. Januar: Mittwoch
  });

  it('runs on across years and before the anchor', () => {
    const anker = 1049 * 365;
    expect(wochentag(anker, anker)).toBe(0);
    expect(wochentag(anker - 1, anker)).toBe(6);
    expect(wochentag(anker + 7, anker)).toBe(0);
    // A full year has 360 week-bearing days = 51 weeks + 3 days.
    expect(wochentag(anker + 365, anker)).toBe(3);
    expect(wochentag(anker - 365, anker)).toBe(4);
  });
});

describe('Anker', () => {
  it('inverts the week counter', () => {
    for (let n = -400; n < 800; n++) {
      const w = wochenZaehler(n);
      if (w !== null) expect(tagAusWochenZaehler(w)).toBe(n);
    }
  });

  it('turns "today is weekday X" into a Montag', () => {
    const jan3 = tagNummer({ jahr: 1049, art: 'monat', monat: 0, tag: 3 });
    for (let wt = 0; wt < 7; wt++) expect(wochentag(jan3, montagFuer(jan3, wt)!)).toBe(wt);
    expect(montagFuer(jan3 - 5, 0)).toBeNull();
  });
});

describe('Blöcke', () => {
  it('lists 13 blocks per year in year order', () => {
    expect(kalenderBlock(1049, 0)).toMatchObject({ art: 'monat', monat: 6, erster: 1049 * 365, laenge: 30 });
    expect(kalenderBlock(1049, 6)).toMatchObject({ art: 'namenlos', laenge: 5 });
    expect(kalenderBlock(1049, 7)).toMatchObject({ art: 'monat', monat: 0 });
    expect(kalenderBlock(1049, 13)).toMatchObject({ jahr: 1050, index: 0 });
    expect(kalenderBlock(1049, -1)).toMatchObject({ jahr: 1048, index: 12, monat: 5 });
  });

  it('finds the block of a day', () => {
    for (let n = 1049 * 365; n < 1050 * 365; n++) {
      const b = blockVon(n);
      expect(n).toBeGreaterThanOrEqual(b.erster);
      expect(n).toBeLessThan(b.erster + b.laenge);
    }
  });
});

describe('Text', () => {
  it('formats a date with weekday, year count and the group\'s own month name', () => {
    const jan1 = tagNummer({ jahr: 1049, art: 'monat', monat: 0, tag: 1 });
    const text = datumText(jan1, { ...anzeige, montagTag: jan1 });
    expect(text).toBe('Montag, 1. Firun 1049 BF');
    expect(blockName(blockVon(jan1), anzeige)).toBe('Firun');
    // No name of its own: the usual one stays.
    expect(datumText(jan1 + 30, anzeige, false)).toBe('1. Februar 1049 BF');
    expect(datumText(jan1 - 2, anzeige)).toBe('4. Namenloser Tag 1049 BF');
    expect(datumText(jan1, { ...anzeige, montagTag: jan1, jahrVersatz: 3, jahrName: '' }, false)).toBe('1. Firun 1052');
  });
});

describe('Wetter', () => {
  it('asks for a second die only on 1 and 20', () => {
    expect(wetterBrauchtZweiten(1)).toBe(true);
    expect(wetterBrauchtZweiten(20)).toBe(true);
    expect(wetterBrauchtZweiten(10)).toBe(false);
  });

  it('goes round the rotation', () => {
    expect(naechsterWettermacher([3, 1, 2], null)).toBe(3);
    expect(naechsterWettermacher([3, 1, 2], 3)).toBe(1);
    expect(naechsterWettermacher([3, 1, 2], 2)).toBe(3);
    expect(naechsterWettermacher([3, 1, 2], 99)).toBe(3);
    expect(naechsterWettermacher([], 1)).toBeNull();
  });

  it('keeps the stored order, drops leavers, puts newcomers where they belong', () => {
    expect(wetterReihenfolge([3, 1, 2], [1, 2, 3])).toEqual([3, 1, 2]);
    expect(wetterReihenfolge([3, 1, 2], [1, 3, 4])).toEqual([3, 1, 4]);
    // Members given alphabetically (10 = Anna, 20 = Ben, 30 = Clara, 40 = Dora):
    // a newcomer slots in alphabetically, not at the end.
    expect(wetterReihenfolge([10, 30, 40], [10, 20, 30, 40])).toEqual([10, 20, 30, 40]);
    expect(wetterReihenfolge([20, 30], [10, 20, 30])).toEqual([10, 20, 30]);
    expect(wetterReihenfolge([10, 20], [10, 20, 30])).toEqual([10, 20, 30]);
    expect(wetterReihenfolge([], [5, 4])).toEqual([5, 4]);
    expect(wetterReihenfolge([2, 2, 1], [1, 2])).toEqual([2, 1]);
  });

  it('gives a newcomer a turn only when the rotation reaches them', () => {
    // Ben is Wettermacher today; Clara joins (alphabetically after Ben): she is next.
    const mitClara = wetterReihenfolge([10, 20, 40], [10, 20, 30, 40]);
    expect(naechsterWettermacher(mitClara, 20)).toBe(30);
    // Dora is Wettermacher today; Ben joins before her: the round goes on to Anna, Ben comes after.
    const mitBen = wetterReihenfolge([10, 30, 40], [10, 20, 30, 40]);
    expect(naechsterWettermacher(mitBen, 40)).toBe(10);
    expect(naechsterWettermacher(mitBen, 10)).toBe(20);
  });
});

describe('Reisen', () => {
  const r = (id: number, startTag: number, tage: number) => ({ id, startTag, tage });

  it('counts the departure day as travel day 1', () => {
    expect(reiseEnde(r(1, 23, 2))).toBe(24);
    expect([22, 23, 24, 25].map((t) => reisetagAm(r(1, 23, 2), t))).toEqual([null, 1, 2, null]);
  });

  it('rounds up to whole days, at least one', () => {
    expect([0.1, 1, 1.6, 2 + 1e-12, 3.01].map(reisetageGerundet)).toEqual([1, 1, 2, 2, 4]);
  });

  it('stacks overlapping journeys and keeps neighbours apart by colour', () => {
    const b = reiseBaender([r(3, 5, 2), r(1, 1, 4), r(2, 3, 5), r(4, 20, 1)]);
    expect(b.map((x) => [x.reise.id, x.bahn, x.farbe])).toEqual([[1, 0, 0], [2, 1, 1], [3, 0, 2], [4, 0, 0]]);
  });

  it('names a journey only by places it was given', () => {
    expect(reiseName('A', 'B')).toBe('A → B');
    expect(reiseName('A', 'A')).toBe('Rundreise ab A');
    expect(reiseName(null, 'B')).toBe('Reise nach B');
    expect(reiseName('A', null)).toBe('Reise ab A');
    expect(reiseName(null, null)).toBe('Reise');
  });
});
