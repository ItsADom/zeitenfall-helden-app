import { describe, expect, it } from 'vitest';
import { abgleichen, istBlockSpeicherung } from '../src/abgleich';

describe('abgleichen', () => {
  it('objects: each side keeps its own changed fields', () => {
    const basis = { le: { aktuell: 30, kauf: 2 }, ase: { aktuell: 20, kauf: 0 } };
    const lokal = { ...basis, ase: { aktuell: 15, kauf: 0 } };
    const server = { ...basis, le: { aktuell: 12, kauf: 2 } };
    expect(abgleichen(basis, lokal, server)).toEqual({ le: { aktuell: 12, kauf: 2 }, ase: { aktuell: 15, kauf: 0 } });
  });

  it('the same value changed on both sides: the local edit wins', () => {
    expect(abgleichen({ a: 1 }, { a: 2 }, { a: 3 })).toEqual({ a: 2 });
  });

  it('returns the local reference when there is no news', () => {
    const lokal = { a: [1, { b: 2 }] };
    expect(abgleichen({ a: [] }, lokal, { a: [1, { b: 2 }] })).toBe(lokal);
    expect(abgleichen({ a: [] }, lokal, { a: [] })).toBe(lokal);
  });

  describe('lists with a key', () => {
    const z = (uid: string, wert = 0, texte: { uid: string; text: string }[] = []) => ({ uid, wert, texte });

    it('keeps a row the other side added and an edit made here', () => {
      expect(abgleichen([z('a'), z('b')], [z('a', 5), z('b')], [z('a'), z('neu'), z('b')])).toEqual([z('a', 5), z('neu'), z('b')]);
    });
    it('a deletion on either side counts, an addition here stays in place', () => {
      expect(abgleichen([z('a'), z('b'), z('c')], [z('a'), z('neu'), z('c')], [z('a'), z('b')])).toEqual([z('a'), z('neu')]);
    });
    it('a row removed there stays removed although it was edited here (an item moved away must not come back)', () => {
      expect(abgleichen([z('a'), z('b')], [z('a', 5), z('b')], [z('b')])).toEqual([z('b')]);
    });
    it('keeps a local reorder and fits in rows added elsewhere', () => {
      expect(abgleichen([z('a'), z('b')], [z('b'), z('a')], [z('a'), z('x'), z('b')]).map((r) => r.uid)).toEqual(['b', 'a', 'x']);
    });
    it('merges nested keyed lists', () => {
      const t = (uid: string, text: string) => ({ uid, text });
      expect(abgleichen([z('a', 0, [t('1', '')])], [z('a', 9, [t('1', '')])], [z('a', 0, [t('1', 'Runen'), t('2', 'neu')])])).toEqual([
        z('a', 9, [t('1', 'Runen'), t('2', 'neu')]),
      ]);
    });
    it('takes over the server id of a row that was just saved', () => {
      const r = (id: number, name: string) => ({ id, uid: 'u', name });
      expect(abgleichen([r(0, 'A')], [r(0, 'AB')], [r(7, 'A')])).toEqual([r(7, 'AB')]);
    });
    it('uses talentId for talents', () => {
      const t = (talentId: number, taw: number) => ({ talentId, taw });
      expect(abgleichen([t(1, 1), t(2, 1)], [t(1, 9), t(2, 1)], [t(2, 4), t(1, 1)])).toEqual([t(2, 4), t(1, 9)]);
    });
  });

  describe('lists without a key', () => {
    const r = (name: string, n = 0) => ({ name, n });
    it('merges edits to different rows and appended rows', () => {
      expect(abgleichen([r('a'), r('b'), r('c')], [r('a', 1), r('b'), r('c'), r('l')], [r('a'), r('b'), r('c', 3), r('s')])).toEqual([
        r('a', 1), r('b'), r('c', 3), r('s'), r('l'),
      ]);
    });
    it('merges edits to different fields of one row', () => {
      expect(abgleichen([r('a')], [r('a', 1)], [r('x')])).toEqual([r('x', 1)]);
    });
    it('deletes a row here while another one is edited there', () => {
      expect(abgleichen([r('a'), r('b'), r('c')], [r('b'), r('c')], [r('a'), r('b'), r('c', 2)])).toEqual([r('b'), r('c', 2)]);
    });
    it('never drops typed text when a deletion meets an edit', () => {
      expect(abgleichen([r('a'), r('b')], [r('a', 7), r('b', 7)], [r('b', 3)])).toEqual(expect.arrayContaining([r('a', 7), r('b', 7), r('b', 3)]));
    });
    it('ignores reassigned ids', () => {
      const p = (id: number, name: string, n: number) => ({ id, name, n });
      expect(abgleichen([p(1, 'x', 1), p(2, 'y', 1)], [p(1, 'x', 5), p(2, 'y', 1), p(0, 'neu', 0)], [p(8, 'x', 1), p(9, 'y', 4)])).toEqual([
        p(8, 'x', 5), p(9, 'y', 4), p(0, 'neu', 0),
      ]);
    });
    it('merges string lists', () => {
      expect(abgleichen(['a', 'b'], ['a', 'b', 'l'], ['s', 'a', 'b'])).toEqual(['s', 'a', 'b', 'l']);
    });
  });

  it('merging in either place converges: client view equals what the server stored', () => {
    // Pseudo-random, but fixed: edits on both sides of a keyed and a keyless list.
    let s = 7;
    const zufall = (n: number) => (s = (s * 1103515245 + 12345) % 2147483648) % n;
    for (let lauf = 0; lauf < 400; lauf++) {
      const basis = Array.from({ length: zufall(5) }, (_, i) => ({ uid: `b${i}`, a: 0, b: 0 }));
      const aendern = (praefix: string) =>
        basis
          .filter(() => zufall(5) > 0)
          .map((r) => ({ ...r, a: zufall(3), b: zufall(3) }))
          .concat(zufall(2) ? [{ uid: `${praefix}neu`, a: 1, b: 1 }] : []);
      const lokal = aendern('l');
      const server = aendern('s');
      for (const kopf of [(r: (typeof basis)[0]) => r, ({ a, b }: (typeof basis)[0]) => ({ a, b })]) {
        const [b, l, v] = [basis, lokal, server].map((x) => x.map(kopf));
        const gespeichert = abgleichen(b, l, v);
        // Nothing left to say: merging again with the stored state changes nothing.
        expect(abgleichen(l, l, gespeichert)).toEqual(gespeichert);
      }
      // Own and foreign additions both survive.
      const ids = abgleichen(basis, lokal, server).map((r) => r.uid);
      for (const r of [...lokal, ...server]) if (r.uid.endsWith('neu')) expect(ids).toContain(r.uid);
    }
  });
});

describe('istBlockSpeicherung', () => {
  it('recognizes only the exact shape', () => {
    expect(istBlockSpeicherung({ basis: [], neu: [] })).toBe(true);
    expect(istBlockSpeicherung([])).toBe(false);
    expect(istBlockSpeicherung({ neu: 1 })).toBe(false);
  });
});
