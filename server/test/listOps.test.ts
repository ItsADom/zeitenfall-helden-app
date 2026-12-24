// applyAbilityOps / applyVorteilOps against a real database: ids stay stable,
// concurrent edits by two clients both survive, and the whole-list rules
// (one Markenzeichen, valid derivedFrom chains) hold after every batch.
import { describe, expect, it } from 'vitest';
import { diffAbilities, diffVorteile, makeVorteil } from 'shared';
import type { Ability } from 'shared';
import { applyAbilityOps, applyVorteilOps, loadAbilities, loadVorteile } from '../src/characterData.js';
import { createCharacter, createUser } from './helpers.js';

const spieler = createUser();

function faehigkeit(over: Partial<Ability>): Ability {
  return {
    id: 0, uid: '', magisch: false, passiv: false, signatur: false, name: '', element: '', kategorien: [],
    stufe: 1, komplexitaet: 0, kosten: '', probe: '', effekt: '', fortschritt: 0, notiz: '', favorit: false,
    derivedFrom: '', ...over,
  };
}

describe('applyAbilityOps', () => {
  it('keeps database ids stable across patches and reorders', () => {
    const id = createCharacter(spieler.id);
    applyAbilityOps(id, [
      { op: 'add', ability: faehigkeit({ uid: 'a', name: 'Feuerball', magisch: true }) },
      { op: 'add', ability: faehigkeit({ uid: 'b', name: 'Schleichen' }) },
    ]);
    const ids = new Map(loadAbilities(id).map((a) => [a.uid, a.id]));

    applyAbilityOps(id, [{ op: 'patch', uid: 'a', patch: { stufe: 3 } }, { op: 'reorder', uids: ['b', 'a'] }]);
    const danach = loadAbilities(id);
    expect(danach.map((a) => a.uid)).toEqual(['b', 'a']);
    for (const a of danach) expect(a.id).toBe(ids.get(a.uid));
    expect(danach.find((a) => a.uid === 'a')?.stufe).toBe(3);
  });

  it('two clients editing different entries at once both keep their change', () => {
    const id = createCharacter(spieler.id);
    applyAbilityOps(id, [
      { op: 'add', ability: faehigkeit({ uid: 'a', name: 'A' }) },
      { op: 'add', ability: faehigkeit({ uid: 'b', name: 'B' }) },
    ]);
    const stand = loadAbilities(id);
    // Both start from the same snapshot; neither has seen the other's change.
    const vonSl = diffAbilities(stand, stand.map((a) => (a.uid === 'a' ? { ...a, notiz: 'SL' } : a)));
    const vonSpieler = diffAbilities(stand, [...stand.map((a) => (a.uid === 'b' ? { ...a, name: 'B2' } : a)), faehigkeit({ uid: 'c', name: 'C' })]);
    applyAbilityOps(id, vonSl);
    applyAbilityOps(id, vonSpieler);

    const ende = loadAbilities(id);
    expect(ende.map((a) => [a.uid, a.name, a.notiz])).toEqual([
      ['a', 'A', 'SL'],
      ['b', 'B2', ''],
      ['c', 'C', ''],
    ]);
  });

  it('allows only one Markenzeichen; the newest one wins', () => {
    const id = createCharacter(spieler.id);
    applyAbilityOps(id, [
      { op: 'add', ability: faehigkeit({ uid: 'a', signatur: true }) },
      { op: 'add', ability: faehigkeit({ uid: 'b' }) },
    ]);
    applyAbilityOps(id, [{ op: 'patch', uid: 'b', patch: { signatur: true } }]);
    expect(loadAbilities(id).filter((a) => a.signatur).map((a) => a.uid)).toEqual(['b']);
  });

  it('drops invalid derivedFrom links: cycles, unknown uids, spell-from-ability', () => {
    const id = createCharacter(spieler.id);
    applyAbilityOps(id, [
      { op: 'add', ability: faehigkeit({ uid: 'basis', magisch: true }) },
      { op: 'add', ability: faehigkeit({ uid: 'stufe2', magisch: true, derivedFrom: 'basis' }) },
      { op: 'add', ability: faehigkeit({ uid: 'waise', magisch: true, derivedFrom: 'gibtsnicht' }) },
      { op: 'add', ability: faehigkeit({ uid: 'mischling', magisch: false, derivedFrom: 'basis' }) },
      { op: 'add', ability: faehigkeit({ uid: 'k1', derivedFrom: 'k2' }) },
      { op: 'add', ability: faehigkeit({ uid: 'k2', derivedFrom: 'k1' }) },
    ]);
    const von = Object.fromEntries(loadAbilities(id).map((a) => [a.uid, a.derivedFrom]));
    expect(von).toEqual({ basis: '', stufe2: 'basis', waise: '', mischling: '', k1: '', k2: '' });
  });

  it('caps a chain at ABILITY_GRADE_MAX', () => {
    const id = createCharacter(spieler.id);
    applyAbilityOps(id, [
      { op: 'add', ability: faehigkeit({ uid: 'g1' }) },
      { op: 'add', ability: faehigkeit({ uid: 'g2', derivedFrom: 'g1' }) },
      { op: 'add', ability: faehigkeit({ uid: 'g3', derivedFrom: 'g2' }) },
      { op: 'add', ability: faehigkeit({ uid: 'g4', derivedFrom: 'g3' }) },
    ]);
    const von = Object.fromEntries(loadAbilities(id).map((a) => [a.uid, a.derivedFrom]));
    expect(von).toEqual({ g1: '', g2: 'g1', g3: 'g2', g4: '' });
  });
});

describe('applyVorteilOps', () => {
  it('adds, patches and removes by uid with stable ids', () => {
    const id = createCharacter(spieler.id);
    applyVorteilOps(id, [
      { op: 'add', vorteil: makeVorteil({ uid: 'v1', art: 'vorteil', name: 'Glück' }) },
      { op: 'add', vorteil: makeVorteil({ uid: 'n1', art: 'nachteil', name: 'Jähzorn' }) },
    ]);
    const idVorher = loadVorteile(id).find((v) => v.uid === 'v1')!.id;
    applyVorteilOps(id, [{ op: 'patch', uid: 'v1', patch: { wert: '2' } }, { op: 'remove', uid: 'n1' }]);
    const danach = loadVorteile(id);
    expect(danach.map((v) => [v.uid, v.name, v.wert])).toEqual([['v1', 'Glück', '2']]);
    expect(danach[0].id).toBe(idVorher);
  });

  it('two clients editing at once both keep their change', () => {
    const id = createCharacter(spieler.id);
    applyVorteilOps(id, [
      { op: 'add', vorteil: makeVorteil({ uid: 'a', name: 'A' }) },
      { op: 'add', vorteil: makeVorteil({ uid: 'b', name: 'B' }) },
    ]);
    const stand = loadVorteile(id);
    applyVorteilOps(id, diffVorteile(stand, stand.map((v) => (v.uid === 'a' ? { ...v, notiz: 'eins' } : v))));
    applyVorteilOps(id, diffVorteile(stand, stand.filter((v) => v.uid !== 'b')));
    expect(loadVorteile(id).map((v) => [v.uid, v.notiz])).toEqual([['a', 'eins']]);
  });

  it('never stores a hidden bonus on a Vorteil and drops unknown bonus kinds', () => {
    const id = createCharacter(spieler.id);
    applyVorteilOps(id, [
      {
        op: 'add',
        vorteil: makeVorteil({
          uid: 'v',
          boni: [
            { uid: 'ok', kind: 'attr', code: 'MU', feld: '', wert: 1, verborgen: true },
            // @ts-expect-error: deliberately invalid input
            { uid: 'kaputt', kind: 'quatsch', code: '', feld: '', wert: 1, verborgen: false },
          ],
        }),
      },
    ]);
    expect(loadVorteile(id)[0].boni).toEqual([{ uid: 'ok', kind: 'attr', code: 'MU', feld: '', wert: 1, verborgen: false }]);
  });
});
