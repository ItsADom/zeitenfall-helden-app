import { describe, expect, it } from 'vitest';
import {
  eckeEinfuegen,
  eckeEntfernen,
  eckenBei,
  gleicherPunkt,
  kantenVerknuepfen,
  naechsterTreffer,
  rasteEin,
  rundePunkt,
  trefferTest,
  verschiebeEcken,
} from '../src/weltkarteBearbeiten.js';
import type { GeoForm } from '../src/weltkarteBearbeiten.js';
import type { Punkt } from '../src/weltkarte.js';

const P = (...xy: number[]): Punkt[] => {
  const r: Punkt[] = [];
  for (let i = 0; i < xy.length; i += 2) r.push({ x: xy[i], y: xy[i + 1] });
  return r;
};
// Two squares sharing the border x = 100 (corners (100,0) and (100,100)),
// a shroud over both, and a line.
const links: GeoForm = { id: 1, art: 'flaeche', punkte: P(0, 0, 100, 0, 100, 100, 0, 100) };
const rechts: GeoForm = { id: 2, art: 'flaeche', punkte: P(100, 0, 200, 0, 200, 100, 100, 100) };
const schleier: GeoForm = { id: 3, art: 'flaeche', punkte: P(-10, -10, 210, -10, 210, 110, -10, 110) };
const fluss: GeoForm = { id: 4, art: 'linie', punkte: P(50, 150, 150, 150) };
const alle = [links, rechts, schleier, fluss];

describe('rounding and linked corners', () => {
  it('rounds to 1/100 pixel, like the server stores', () => {
    expect(rundePunkt({ x: 1.23456, y: 7.891 })).toEqual({ x: 1.23, y: 7.89 });
    expect(gleicherPunkt({ x: 1.231, y: 2 }, { x: 1.229, y: 2 })).toBe(true);
    expect(gleicherPunkt({ x: 1.24, y: 2 }, { x: 1.23, y: 2 })).toBe(false);
  });
  it('finds every corner at a spot', () => {
    expect(eckenBei(alle, { x: 100, y: 0 })).toEqual([
      { formId: 1, index: 1 },
      { formId: 2, index: 0 },
    ]);
    expect(eckenBei(alle, { x: 100, y: 1 })).toEqual([]);
  });
});

describe('snapping', () => {
  it('prefers a corner over an edge within the radius', () => {
    expect(rasteEin({ x: 103, y: 4 }, alle, 6)).toEqual({ art: 'ecke', punkt: { x: 100, y: 0 } });
  });
  it('snaps onto an edge, rounded, with where to insert', () => {
    const r = rasteEin({ x: 153.337, y: 2 }, [links, rechts], 5);
    expect(r).toEqual({ art: 'kante', punkt: { x: 153.34, y: 0 }, formId: 2, nach: 0 });
  });
  it('snaps onto an area closing edge too', () => {
    const r = rasteEin({ x: 102, y: 50 }, [rechts], 5);
    expect(r).toMatchObject({ art: 'kante', formId: 2, nach: 3, punkt: { x: 100, y: 50 } });
  });
  it('ignores what is far away', () => {
    expect(rasteEin({ x: 50, y: 50 }, [links, rechts], 5)).toBeNull();
  });
  it('ignores the corners being dragged and the edges they move', () => {
    const bewegt = eckenBei([links, rechts], { x: 100, y: 0 });
    // Near the dragged corner itself: nothing (its own edges move with it).
    expect(rasteEin({ x: 101, y: 1 }, [links, rechts], 5, bewegt)).toBeNull();
    // The other shared corner is still a target.
    expect(rasteEin({ x: 99, y: 97 }, [links, rechts], 5, bewegt)).toEqual({ art: 'ecke', punkt: { x: 100, y: 100 } });
  });
});

describe('linking into neighbours', () => {
  it('inserts a point lying on a neighbour edge', () => {
    const neu = kantenVerknuepfen([links, rechts], [{ x: 150, y: 0 }], new Set([1]));
    expect(neu.get(2)).toEqual(P(100, 0, 150, 0, 200, 0, 200, 100, 100, 100));
    expect(neu.has(1)).toBe(false);
  });
  it('leaves shapes alone that already have the corner or no edge there', () => {
    expect(kantenVerknuepfen([links, rechts], [{ x: 100, y: 0 }], new Set()).size).toBe(0);
    expect(kantenVerknuepfen([links], [{ x: 150, y: 0 }], new Set()).size).toBe(0);
  });
  it('inserts several points on one edge in order', () => {
    const neu = kantenVerknuepfen([rechts], [{ x: 170, y: 0 }, { x: 130, y: 0 }], new Set());
    expect(neu.get(2)).toEqual(P(100, 0, 130, 0, 170, 0, 200, 0, 200, 100, 100, 100));
  });
  it('accepts a rounded edge projection on a slanted edge', () => {
    const schraeg: GeoForm = { id: 9, art: 'linie', punkte: P(0, 0, 300, 100) };
    const r = rasteEin({ x: 100, y: 37 }, [schraeg], 10);
    expect(r?.art).toBe('kante');
    expect(kantenVerknuepfen([schraeg], [r!.punkt], new Set()).get(9)).toHaveLength(3);
  });
});

describe('moving and editing corners', () => {
  it('moves linked corners of both shapes together', () => {
    const refs = eckenBei([links, rechts], { x: 100, y: 0 });
    const neu = verschiebeEcken([links, rechts], refs, { x: 110.004, y: -5 });
    expect(neu).toBeInstanceOf(Map);
    const m = neu as Map<number, Punkt[]>;
    expect(m.get(1)![1]).toEqual({ x: 110, y: -5 });
    expect(m.get(2)![0]).toEqual({ x: 110, y: -5 });
  });
  it('detaching moves only one corner', () => {
    const m = verschiebeEcken([links, rechts], [{ formId: 1, index: 1 }], { x: 90, y: 0 }) as Map<number, Punkt[]>;
    expect([...m.keys()]).toEqual([1]);
  });
  it('merges a corner dropped on its own neighbour, refusing below the minimum', () => {
    const m = verschiebeEcken([links], [{ formId: 1, index: 1 }], { x: 0, y: 0 }) as Map<number, Punkt[]>;
    expect(m.get(1)).toEqual(P(0, 0, 100, 100, 0, 100));
    const dreieck: GeoForm = { id: 5, art: 'flaeche', punkte: P(0, 0, 10, 0, 0, 10) };
    expect(typeof verschiebeEcken([dreieck], [{ formId: 5, index: 1 }], { x: 0, y: 0 })).toBe('string');
  });
  it('inserts and removes corners within the minimum', () => {
    expect(eckeEinfuegen(fluss.punkte, 0, { x: 100, y: 140.555 })).toEqual(P(50, 150, 100, 140.56, 150, 150));
    expect(typeof eckeEntfernen('linie', fluss.punkte, 0)).toBe('string');
    expect(eckeEntfernen('flaeche', links.punkte, 0)).toEqual(P(100, 0, 100, 100, 0, 100));
  });
});

describe('picking a shape', () => {
  it('puts lines first, then the smallest area', () => {
    expect(trefferTest({ x: 50, y: 50 }, alle, 3)).toEqual([1, 3]);
    expect(trefferTest({ x: 80, y: 151 }, alle, 3)).toEqual([4]);
    expect(trefferTest({ x: 500, y: 500 }, alle, 3)).toEqual([]);
  });
  it('cycles through overlapping shapes on repeated clicks', () => {
    expect(naechsterTreffer([1, 3], null)).toBe(1);
    expect(naechsterTreffer([1, 3], 1)).toBe(3);
    expect(naechsterTreffer([1, 3], 3)).toBe(1);
    expect(naechsterTreffer([1, 3], 2)).toBe(1);
    expect(naechsterTreffer([], 1)).toBeNull();
  });
});
