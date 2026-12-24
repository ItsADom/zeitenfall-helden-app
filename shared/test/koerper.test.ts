import { describe, expect, it } from 'vitest';
import {
  ANSICHTEN_JE_FAMILIE,
  KOERPERFORMEN,
  KOERPERTEILE,
  diffKoerper,
  familieVon,
  makeKoerperEintrag,
  normalizeKoerperEintrag,
  passtZurForm,
  teilZone,
  wundZahlen,
  wundenAngleichen,
} from '../src/koerper.js';
import type { KoerperEintrag } from '../src/koerper.js';
import { BODY_ZONES } from '../src/items.js';
import { aufBild, koerperBild, pfadBox, spiegelPfad, vonBild } from '../src/koerperGeometrie.js';

let n = 0;
const uid = () => `n${++n}`;
const wunde = (over: Partial<KoerperEintrag> = {}) => makeKoerperEintrag({ uid: uid(), art: 'wunde', ...over });

describe('wundZahlen', () => {
  it('counts wounds by severity, ignores other entries', () => {
    const list = [wunde(), wunde({ schwere: 'schwer' }), wunde(), makeKoerperEintrag({ art: 'narbe', schwere: 'schwer' })];
    expect(wundZahlen(list)).toEqual({ small: 2, big: 1 });
  });
});

describe('wundenAngleichen', () => {
  it('more: appends fresh wounds without a place', () => {
    const out = wundenAngleichen([], { small: 2, big: 1 }, uid);
    expect(wundZahlen(out)).toEqual({ small: 2, big: 1 });
    expect(out.every((e) => e.ansicht === '' && e.zustand === 'frisch')).toBe(true);
  });
  it('fewer: a bare wound without place disappears first, newest first', () => {
    const placed = wunde({ ansicht: 'vorne', teil: 'kopf' });
    const bareOld = wunde();
    const bareNew = wunde();
    const out = wundenAngleichen([placed, bareOld, bareNew], { small: 2, big: 0 }, uid);
    expect(out.map((e) => e.uid)).toEqual([placed.uid, bareOld.uid]);
  });
  it('fewer: a wound with a place or text becomes a scar instead of vanishing', () => {
    const placed = wunde({ ansicht: 'vorne', teil: 'kopf' });
    const described = wunde({ herkunft: 'Sitzung 3' });
    const out = wundenAngleichen([placed, described], { small: 0, big: 0 }, uid);
    expect(out.map((e) => e.art)).toEqual(['narbe', 'narbe']);
    expect(out[1].herkunft).toBe('Sitzung 3');
  });
  it('severities are independent', () => {
    const out = wundenAngleichen([wunde(), wunde({ schwere: 'schwer' })], { small: 1, big: 0 }, uid);
    expect(wundZahlen(out)).toEqual({ small: 1, big: 0 });
  });
  it('is not capped at the old 20', () => {
    expect(wundZahlen(wundenAngleichen([], { small: 25, big: 0 }, uid)).small).toBe(25);
  });
  it('same counts: list unchanged', () => {
    const list = [wunde(), makeKoerperEintrag({ uid: uid() })];
    expect(wundenAngleichen(list, wundZahlen(list), uid)).toEqual(list);
  });
});

describe('diffKoerper', () => {
  it('changing the type is a patch of `art` only; every field stays present', () => {
    const e = wunde({ ansicht: 'hinten', teil: 'torso' });
    expect(diffKoerper([e], [{ ...e, art: 'narbe' }])).toEqual([{ op: 'patch', uid: e.uid, patch: { art: 'narbe' } }]);
  });
  it('moving a point to a line patches the end', () => {
    const e = wunde({ ansicht: 'vorne', teil: 'kopf' });
    expect(diffKoerper([e], [{ ...e, u2: 0.2, v2: 0.3 }])).toEqual([{ op: 'patch', uid: e.uid, patch: { u2: 0.2, v2: 0.3 } }]);
  });
});

describe('normalizeKoerperEintrag', () => {
  it('drops an unknown part and with it the place', () => {
    const e = normalizeKoerperEintrag({ art: 'narbe', ansicht: 'vorne', teil: 'flügel', u: 0.4, v: 0.4, u2: 1, v2: 1 });
    expect([e.ansicht, e.teil, e.u2, e.v2]).toEqual(['', '', null, null]);
  });
  it('a part of the other family does not fit the view', () => {
    expect(normalizeKoerperEintrag({ ansicht: 'links', teil: 'arm-l' }).teil).toBe('');
    expect(normalizeKoerperEintrag({ ansicht: 'links', teil: 'vb-l' }).teil).toBe('vb-l');
  });
  it('clamps coordinates and fills defaults', () => {
    const e = normalizeKoerperEintrag({ art: 'quatsch', ansicht: 'vorne', teil: 'kopf', u: 9, v: 'x' });
    expect(e).toMatchObject({ art: 'sonst', schwere: 'leicht', zustand: 'frisch', u: 2, v: 0.5, u2: null });
  });
});

describe('passtZurForm', () => {
  it('a humanoid mark does not fit a quadruped body, and comes back on switching back', () => {
    const e = makeKoerperEintrag({ ansicht: 'vorne', teil: 'arm-l' });
    expect(passtZurForm(e, 'vierbeiner')).toBe(false);
    expect(passtZurForm(e, 'kraeftig')).toBe(true);
    expect(passtZurForm(makeKoerperEintrag(), 'schlank')).toBe(false);
  });
});

describe('teilZone', () => {
  it('humanoid zones are Ausrüstung body zones', () => {
    for (const a of ANSICHTEN_JE_FAMILIE.zweibeiner) {
      for (const t of KOERPERTEILE.zweibeiner) expect(BODY_ZONES as readonly string[]).toContain(teilZone(a, t));
    }
  });
  it('torso is chest in front, back from behind; sides are the character\'s', () => {
    expect(teilZone('vorne', 'torso')).toBe('Brust');
    expect(teilZone('hinten', 'torso')).toBe('Rücken');
    expect(teilZone('rechts', 'hb-r')).toBe('Hinterbein rechts');
  });
});

describe('koerperBild', () => {
  it('every body type draws exactly its family\'s parts in both views', () => {
    for (const form of KOERPERFORMEN) {
      const fam = familieVon(form);
      for (const a of ANSICHTEN_JE_FAMILIE[fam]) {
        const keys = koerperBild(form, a).teile.map((t) => t.teil).sort();
        expect(keys).toEqual([...KOERPERTEILE[fam]].sort());
      }
    }
  });
  it('humanoid front: the character\'s right arm is drawn on the viewer\'s left', () => {
    const teile = koerperBild('schlank', 'vorne').teile;
    const armR = teile.find((t) => t.teil === 'arm-r')!.box;
    const armL = teile.find((t) => t.teil === 'arm-l')!.box;
    expect(armR.x).toBeLessThan(armL.x);
    const back = koerperBild('schlank', 'hinten').teile;
    expect(back.find((t) => t.teil === 'arm-l')!.box.x).toBeLessThan(back.find((t) => t.teil === 'arm-r')!.box.x);
  });
  it('the quadruped\'s right view is the mirror image with sides swapped', () => {
    const l = koerperBild('vierbeiner', 'links').teile.find((t) => t.teil === 'vb-l')!;
    const r = koerperBild('vierbeiner', 'rechts').teile.find((t) => t.teil === 'vb-r')!;
    expect(l.fern).toBe(false);
    expect(r.fern).toBe(false);
    expect(r.box.x).toBeCloseTo(300 - (l.box.x + l.box.w), 5);
  });
  it('boxes come from the path numbers and round-trip u/v', () => {
    expect(pfadBox('M0 0 L10 0 C10 20 0 20 0 5 Z')).toEqual({ x: 0, y: 0, w: 10, h: 20 });
    expect(spiegelPfad('M10 5 L20 6 Z', 100)).toBe('M 90 5 L 80 6 Z');
    const box = { x: 10, y: 20, w: 40, h: 80 };
    const p = aufBild(box, 0.25, 0.5);
    expect(vonBild(box, p.x, p.y)).toEqual({ u: 0.25, v: 0.5 });
  });
});
