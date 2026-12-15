import { describe, expect, it } from 'vitest';
import {
  ABILITY_GRADE_MAX,
  abilityGrade,
  abilityGradeLabel,
  diffAbilities,
  faehigkeitenOf,
  groupAbilities,
  istTrivial,
  magiepunkte,
  magierEligibility,
  spellPunkte,
  zauberOf,
} from '../src/abilities.js';
import type { Ability } from '../src/abilities.js';

let nextId = 1;
function ability(partial: Partial<Ability>): Ability {
  return {
    id: nextId++,
    uid: `a${nextId}`,
    magisch: true,
    passiv: false,
    signatur: false,
    name: 'x',
    element: '',
    kategorien: [],
    stufe: 1,
    komplexitaet: 1,
    kosten: '',
    probe: '',
    effekt: '',
    fortschritt: 0,
    notiz: '',
    favorit: false,
    derivedFrom: '',
    ...partial,
  };
}

describe('spellPunkte / istTrivial', () => {
  it('Punkte = Stufe × Komplexität', () => {
    expect(spellPunkte({ stufe: 5, komplexitaet: 1 })).toBe(5);
    expect(spellPunkte({ stufe: 2, komplexitaet: 3 })).toBe(6);
    expect(spellPunkte({ stufe: 0, komplexitaet: 4 })).toBe(0);
  });
  it('trivial = Stufe 1 UND Komplexität 1', () => {
    expect(istTrivial({ stufe: 1, komplexitaet: 1 })).toBe(true);
    expect(istTrivial({ stufe: 1, komplexitaet: 2 })).toBe(false);
    expect(istTrivial({ stufe: 2, komplexitaet: 1 })).toBe(false);
  });
});

describe('magiepunkte (Trivial-Deckel)', () => {
  it('zählt Nicht-Triviales voll, Triviales nur bis 10×(Rang−1)', () => {
    const spells = [
      ability({ stufe: 5, komplexitaet: 1 }), // 5, nicht trivial
      ability({ stufe: 2, komplexitaet: 3 }), // 6, nicht trivial
      ...Array.from({ length: 15 }, () => ability({ stufe: 1, komplexitaet: 1 })), // 15 triviale
    ];
    // Rang 2 → Deckel 10: 11 (nicht trivial) + 10 (gedeckelt) = 21
    const r2 = magiepunkte(spells, 2);
    expect(r2.trivialGesamt).toBe(15);
    expect(r2.trivialCap).toBe(10);
    expect(r2.trivialGezaehlt).toBe(10);
    expect(r2.summe).toBe(21);
    // Rang 3 → Deckel 20: alle 15 triviale zählen → 11 + 15 = 26
    expect(magiepunkte(spells, 3).summe).toBe(26);
  });
  it('bei Rang 1 und 0 ist der Trivial-Deckel 0', () => {
    const spells = [ability({ stufe: 1, komplexitaet: 1 }), ability({ stufe: 3, komplexitaet: 2 })];
    expect(magiepunkte(spells, 1).summe).toBe(6); // nur der Nicht-Triviale (6), trivial gedeckelt auf 0
    expect(magiepunkte(spells, 0).trivialCap).toBe(0);
  });
  it('ignoriert mundane Fähigkeiten', () => {
    const spells = [ability({ magisch: false, stufe: 3, komplexitaet: 3 }), ability({ stufe: 2, komplexitaet: 2 })];
    expect(magiepunkte(spells, 5).summe).toBe(4);
  });
});

describe('magierEligibility', () => {
  it('prüft den nächsten Rang und meldet Fortschritt je Bedingung', () => {
    const r = magierEligibility(1, { koerper: 18, selbst: 22, magiekunde: 20, krypto: 12, psyche: 88, magiepunkte: 28 });
    expect(r.naechsteStufe).toBe(2);
    const koerper = r.bedingungen.find((b) => b.key === 'koerper')!;
    expect(koerper.ist).toBe(18);
    expect(koerper.soll).toBe(20);
    expect(koerper.erfuellt).toBe(false); // 18 < 20
    expect(r.erfuellt).toBe(false); // Körper + Magiepunkte fehlen
  });
  it('erfüllt, wenn alle sechs Bedingungen halten', () => {
    const r = magierEligibility(1, { koerper: 20, selbst: 20, magiekunde: 20, krypto: 10, psyche: 80, magiepunkte: 16 });
    expect(r.erfuellt).toBe(true);
  });
  it('kein nächster Rang oberhalb von Stufe 5', () => {
    const r = magierEligibility(5, { koerper: 99, selbst: 99, magiekunde: 99, krypto: 99, psyche: 100, magiepunkte: 999 });
    expect(r.naechsteStufe).toBeNull();
    expect(r.erfuellt).toBe(false);
  });
});

describe('Sichten & Gruppieren', () => {
  const list = [
    ability({ magisch: true, kategorien: ['Heilmagie'], element: 'Licht' }),
    ability({ magisch: true, kategorien: ['Heilmagie', 'Kampfmagie'], element: 'Neutral' }),
    ability({ magisch: true, kategorien: ['Kampfmagie'], element: 'Licht' }),
    ability({ magisch: false, kategorien: ['Kampffertigkeiten'], element: '' }),
  ];
  it('zauberOf / faehigkeitenOf trennen nach magisch', () => {
    expect(zauberOf(list)).toHaveLength(3);
    expect(faehigkeitenOf(list)).toHaveLength(1);
  });
  it('groupAbilities gruppiert nach Feld, Reihenfolge = erstes Auftreten', () => {
    const byKategorie = groupAbilities(zauberOf(list), 'kategorie');
    expect([...byKategorie.keys()]).toEqual(['Heilmagie', 'Kampfmagie']);
    expect(byKategorie.get('Heilmagie')).toHaveLength(2);
    const byElement = groupAbilities(zauberOf(list), 'element');
    expect([...byElement.keys()]).toEqual(['Licht', 'Neutral']);
    expect(byElement.get('Licht')).toHaveLength(2);
  });
  it('groupAbilities zählt einen Eintrag mit mehreren Kategorien in jeder davon', () => {
    const byKategorie = groupAbilities(zauberOf(list), 'kategorie');
    // der zweite Zauber steht in Heilmagie UND Kampfmagie zugleich
    expect(byKategorie.get('Kampfmagie')).toHaveLength(2);
  });
});

describe('abilityGrade (gestufte/aufgewertete Zauber & Fähigkeiten)', () => {
  it('Grad 1 ("Basis") ohne derivedFrom', () => {
    const a = ability({ uid: 'base', derivedFrom: '' });
    expect(abilityGrade(a, new Map([['base', a]]))).toBe(1);
  });
  it('jede Stufe der Kette zählt einen Grad mehr', () => {
    const base = ability({ uid: 'base', derivedFrom: '' });
    const auf = ability({ uid: 'auf', derivedFrom: 'base' });
    const pot = ability({ uid: 'pot', derivedFrom: 'auf' });
    const byUid = new Map([base, auf, pot].map((a) => [a.uid, a]));
    expect(abilityGrade(base, byUid)).toBe(1);
    expect(abilityGrade(auf, byUid)).toBe(2);
    expect(abilityGrade(pot, byUid)).toBe(3);
    expect(abilityGradeLabel(1)).toBe('Basis');
    expect(abilityGradeLabel(2)).toBe('Aufgewertet');
    expect(abilityGradeLabel(3)).toBe('Potenzial');
  });
  it('bricht bei einem Zyklus ab statt zu hängen, statt ABILITY_GRADE_MAX zu überschreiten', () => {
    const a = ability({ uid: 'a', derivedFrom: 'b' });
    const b = ability({ uid: 'b', derivedFrom: 'a' });
    const byUid = new Map([a, b].map((x) => [x.uid, x]));
    expect(abilityGrade(a, byUid)).toBeLessThanOrEqual(ABILITY_GRADE_MAX);
    expect(abilityGrade(b, byUid)).toBeLessThanOrEqual(ABILITY_GRADE_MAX);
  });
  it('bricht ab, wenn das Ziel unbekannt ist (gelöscht/nie gespeichert)', () => {
    const a = ability({ uid: 'a', derivedFrom: 'ghost' });
    expect(abilityGrade(a, new Map([['a', a]]))).toBe(1);
  });
});

describe('diffAbilities', () => {
  it('no change, no ops', () => {
    const a = ability({ uid: 'a' });
    expect(diffAbilities([a], [{ ...a }])).toEqual([]);
  });
  it('patch carries only the changed fields', () => {
    const a = ability({ uid: 'a', fortschritt: 3 });
    expect(diffAbilities([a], [{ ...a, fortschritt: 5 }])).toEqual([{ op: 'patch', uid: 'a', patch: { fortschritt: 5 } }]);
  });
  it('kategorien compared by value, not by reference', () => {
    const a = ability({ uid: 'a', kategorien: ['x'] });
    expect(diffAbilities([a], [{ ...a, kategorien: ['x'] }])).toEqual([]);
    expect(diffAbilities([a], [{ ...a, kategorien: ['x', 'y'] }])).toEqual([{ op: 'patch', uid: 'a', patch: { kategorien: ['x', 'y'] } }]);
  });
  it('add and remove', () => {
    const a = ability({ uid: 'a' });
    const b = ability({ uid: 'b' });
    expect(diffAbilities([a], [b])).toEqual([{ op: 'remove', uid: 'a' }, { op: 'add', ability: b }]);
  });
  it('an add alone is not a reorder', () => {
    const a = ability({ uid: 'a' });
    const b = ability({ uid: 'b' });
    expect(diffAbilities([a], [b, a]).map((o) => o.op)).toEqual(['add']);
  });
  it('reorder among common entries', () => {
    const a = ability({ uid: 'a' });
    const b = ability({ uid: 'b' });
    expect(diffAbilities([a, b], [b, a])).toEqual([{ op: 'reorder', uids: ['b', 'a'] }]);
  });
  it('never touches an entry the client never had', () => {
    // The server holds a, b, c; this client only ever saw a and b.
    const a = ability({ uid: 'a' });
    const b = ability({ uid: 'b' });
    const ops = diffAbilities([a, b], [{ ...a, name: 'neu' }]);
    const touched = ops.flatMap((o) => (o.op === 'add' ? [o.ability.uid] : o.op === 'reorder' ? o.uids : [o.uid]));
    expect(touched).not.toContain('c');
    expect(ops).toEqual([{ op: 'remove', uid: 'b' }, { op: 'patch', uid: 'a', patch: { name: 'neu' } }]);
  });
});
