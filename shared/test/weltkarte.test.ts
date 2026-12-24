import { describe, expect, it } from 'vitest';
import {
  berechneReise,
  betroffeneGruppen,
  gruppenDieSehen,
  mussNachladen,
  darfEintragAnlegen,
  darfEintragBearbeiten,
  darfOrtBearbeiten,
  eintragBekannt,
  eintragFach,
  eintragSichtbar,
  fuerBetrachter,
  istEintragKategorie,
  istOrtTyp,
  kmProPxAusKalibrierung,
  ortBekannt,
  ortInZeitlinie,
  ortInZeitlinieFuer,
  ortLabel,
  ortNameFuer,
  ortSichtbar,
  streckeInPx,
} from '../src/weltkarte.js';
import type { KartenBetrachter, KartenEintragVoll, KartenOrtVoll } from '../src/weltkarte.js';

const G1 = 1;
const G2 = 2;
const G3 = 3;
const spieler = (gruppeId: number): KartenBetrachter => ({ istGm: false, gruppeId });
const SL: KartenBetrachter = { istGm: true, gruppeId: null };
const vorschau = (gruppeId: number): KartenBetrachter => ({ istGm: true, gruppeId });

let nextId = 1;
function eintrag(p: Partial<KartenEintragVoll> = {}): KartenEintragVoll {
  return {
    id: nextId++,
    ortId: 0,
    kategorie: 'allgemein',
    titel: 'Titel',
    text: 'Text',
    autorName: 'Spielleitung',
    gruppeId: null,
    fuerAlle: false,
    gruppen: [],
    ungueltigFuer: [],
    aktualisiertAm: '2026-12-10T00:00:00Z',
    ...p,
  };
}
function ort(p: Partial<KartenOrtVoll> = {}): KartenOrtVoll {
  return { id: nextId++, x: 10, y: 20, typ: 'stadt', name: 'Echter Name', gruppeId: null, fuerAlle: false, aufgedeckt: [], abweichungen: [], eintraege: [], ...p };
}

// A small world covering every case at once.
function welt() {
  const gareth = ort({
    name: 'Gareth',
    fuerAlle: true,
    eintraege: [
      eintrag({ titel: 'für alle', fuerAlle: true }),
      eintrag({ titel: 'GEHEIM-SL', text: 'nur die Spielleitung' }),
      eintrag({ titel: 'für g1 aufgedeckt', gruppen: [G1] }),
      eintrag({ titel: 'g1-notiz', gruppeId: G1, autorName: 'Olaf' }),
      eintrag({ titel: 'g2-notiz', gruppeId: G2, autorName: 'Khazar' }),
    ],
  });
  const turm = ort({
    name: 'Turm des Morcan',
    aufgedeckt: [{ gruppeId: G1, label: 'Der schwarze Turm' }],
    eintraege: [eintrag({ titel: 'GEHEIM-Morcan' }), eintrag({ titel: 'aus der Ferne', gruppen: [G1] })],
  });
  const bucht = ort({ name: 'Schmugglerbucht', eintraege: [eintrag({ titel: 'GEHEIM-Bucht' })] });
  const lagerG1 = ort({ name: 'Unser Lager', gruppeId: G1, eintraege: [eintrag({ titel: 'vorrat', gruppeId: G1 })] });
  // A group place with stray flags must still stay inside its group.
  const taverneG2 = ort({ name: 'Taverne', gruppeId: G2, fuerAlle: true, aufgedeckt: [{ gruppeId: G1, label: null }] });
  return { gareth, turm, bucht, lagerG1, taverneG2, alle: [gareth, turm, bucht, lagerG1, taverneG2] };
}

describe('catalog guards', () => {
  it('accept known keys only', () => {
    expect(istOrtTyp('stadt')).toBe(true);
    expect(istOrtTyp('person')).toBe(false);
    expect(istEintragKategorie('person')).toBe(true);
    expect(istEintragKategorie('stadt')).toBe(false);
    expect(istOrtTyp(undefined)).toBe(false);
  });
});

describe('place visibility', () => {
  const w = welt();
  it('common places are visible to every group', () => {
    expect(ortSichtbar(w.gareth, G1)).toBe(true);
    expect(ortSichtbar(w.gareth, G3)).toBe(true);
  });
  it('GM places are hidden until revealed to that group', () => {
    expect(ortSichtbar(w.turm, G1)).toBe(true);
    expect(ortSichtbar(w.turm, G2)).toBe(false);
    expect(ortSichtbar(w.bucht, G1)).toBe(false);
  });
  it('a group place belongs to its group alone, whatever its flags say', () => {
    expect(ortSichtbar(w.lagerG1, G1)).toBe(true);
    expect(ortSichtbar(w.lagerG1, G2)).toBe(false);
    expect(ortSichtbar(w.taverneG2, G1)).toBe(false);
    expect(ortSichtbar(w.taverneG2, G3)).toBe(false);
  });
  it('a reveal label replaces the name for that group only', () => {
    expect(ortLabel(w.turm, G1)).toBe('Der schwarze Turm');
    expect(ortLabel(ort({ aufgedeckt: [{ gruppeId: G1, label: '  ' }] }), G1)).toBe('Echter Name');
    expect(ortLabel(ort({ aufgedeckt: [{ gruppeId: G1, label: null }] }), G1)).toBe('Echter Name');
  });
});

describe('entry visibility', () => {
  it('GM entries: GM-only by default, then per reveal or for all', () => {
    expect(eintragSichtbar(eintrag(), G1)).toBe(false);
    expect(eintragSichtbar(eintrag({ gruppen: [G2] }), G1)).toBe(false);
    expect(eintragSichtbar(eintrag({ gruppen: [G2] }), G2)).toBe(true);
    expect(eintragSichtbar(eintrag({ fuerAlle: true }), G3)).toBe(true);
  });
  it('group entries stay inside their group, whatever their flags say', () => {
    expect(eintragSichtbar(eintrag({ gruppeId: G1 }), G1)).toBe(true);
    expect(eintragSichtbar(eintrag({ gruppeId: G1, fuerAlle: true, gruppen: [G2] }), G2)).toBe(false);
  });
});

describe('fuerBetrachter: what a player receives', () => {
  const w = welt();
  const g1 = fuerBetrachter(w.alle, spieler(G1));
  const g2 = fuerBetrachter(w.alle, spieler(G2));
  const json1 = JSON.stringify(g1);
  const json2 = JSON.stringify(g2);

  it('contains exactly the visible places', () => {
    expect(g1.map((o) => o.name).sort()).toEqual(['Der schwarze Turm', 'Gareth', 'Unser Lager']);
    expect(g2.map((o) => o.name).sort()).toEqual(['Gareth', 'Taverne']);
  });

  it('never carries a secret, another group, or the real name behind a label', () => {
    for (const geheim of ['GEHEIM', 'Turm des Morcan', 'Schmugglerbucht']) expect(json1).not.toContain(geheim);
    expect(json1).not.toContain('g2-notiz');
    expect(json1).not.toContain('Khazar');
    expect(json1).not.toContain('Taverne');
    expect(json2).not.toContain('g1-notiz');
    expect(json2).not.toContain('für g1 aufgedeckt');
    expect(json2).not.toContain('Unser Lager');
    expect(json2).not.toContain('schwarze Turm');
  });

  it('carries no GM fields and no list of other groups', () => {
    for (const o of g1) {
      expect(o.gm).toBeUndefined();
      expect(o).not.toHaveProperty('aufgedeckt');
      expect(o).not.toHaveProperty('fuerAlle');
      for (const e of o.eintraege) {
        expect(e.gm).toBeUndefined();
        expect(e).not.toHaveProperty('gruppen');
      }
    }
    expect(json1).not.toContain(`"gruppeId":${G2}`);
  });

  it('does not tell "revealed to us" apart from "known to all"', () => {
    const turm = g1.find((o) => o.name === 'Der schwarze Turm')!;
    const gareth = g1.find((o) => o.name === 'Gareth')!;
    expect(turm.herkunft).toBe('bekannt');
    expect(gareth.herkunft).toBe('bekannt');
    expect(g1.find((o) => o.name === 'Unser Lager')!.herkunft).toBe('gruppe');
  });

  it('lists the right entries per place, with edit rights for own notes only', () => {
    const gareth = g1.find((o) => o.name === 'Gareth')!;
    expect(gareth.eintraege.map((e) => e.titel)).toEqual(['für alle', 'für g1 aufgedeckt', 'g1-notiz']);
    expect(gareth.eintraege.map((e) => e.bearbeitbar)).toEqual([false, false, true]);
    expect(gareth.eintraege.map((e) => e.sichtbarkeit)).toEqual(['alle', 'gruppe', 'gruppe']);
    expect(gareth.bearbeitbar).toBe(false);
    expect(g1.find((o) => o.name === 'Unser Lager')!.bearbeitbar).toBe(true);
  });

  it('a player without a group gets nothing', () => {
    expect(fuerBetrachter(w.alle, { istGm: false, gruppeId: null })).toEqual([]);
  });
});

describe('fuerBetrachter: GM', () => {
  const w = welt();
  it('the full view has everything, with owner classes and GM fields', () => {
    const alles = fuerBetrachter(w.alle, SL);
    expect(alles).toHaveLength(5);
    const nach = Object.fromEntries(alles.map((o) => [o.name, o]));
    expect(nach['Gareth'].herkunft).toBe('alle');
    expect(nach['Turm des Morcan'].herkunft).toBe('aufgedeckt');
    expect(nach['Schmugglerbucht'].herkunft).toBe('geheim');
    expect(nach['Unser Lager'].herkunft).toBe('gruppe');
    expect(nach['Turm des Morcan'].gm?.aufgedeckt).toEqual([{ gruppeId: G1, label: 'Der schwarze Turm' }]);
    expect(nach['Gareth'].eintraege).toHaveLength(5);
    expect(nach['Gareth'].eintraege.find((e) => e.titel === 'GEHEIM-SL')!.sichtbarkeit).toBe('sl');
  });
  it('the preview is byte-identical to the player payload, except it is read-only', () => {
    const p = fuerBetrachter(w.alle, spieler(G1));
    const v = fuerBetrachter(w.alle, vorschau(G1));
    const ohneRechte = (xs: typeof p) =>
      xs.map((o) => ({ ...o, bearbeitbar: false, eintraege: o.eintraege.map((e) => ({ ...e, bearbeitbar: false })) }));
    expect(v).toEqual(ohneRechte(p));
    expect(v.some((o) => o.bearbeitbar || o.eintraege.some((e) => e.bearbeitbar))).toBe(false);
  });
  it('does not mutate its input', () => {
    const vorher = JSON.stringify(w.alle);
    fuerBetrachter(w.alle, SL)[0].gm!.aufgedeckt.push({ gruppeId: 99, label: 'x' });
    expect(JSON.stringify(w.alle)).toBe(vorher);
  });
});

describe('GM lens', () => {
  // The lens must mark exactly what fuerBetrachter sends that group: the
  // same places, under the same names, with the same entries.
  it('marks exactly what each group receives', () => {
    const w = welt();
    const gm = fuerBetrachter(w.alle, SL);
    for (const g of [G1, G2, G3]) {
      const echt = fuerBetrachter(w.alle, spieler(g));
      const bekannt = gm.filter((o) => ortBekannt(o, g));
      expect(bekannt.map((o) => o.id)).toEqual(echt.map((o) => o.id));
      for (const o of bekannt) {
        const e = echt.find((x) => x.id === o.id)!;
        expect(ortNameFuer(o, g)).toBe(e.name);
        expect(o.eintraege.filter((x) => eintragBekannt(x, g)).map((x) => x.id)).toEqual(e.eintraege.map((x) => x.id));
      }
    }
  });
  it('knows nothing on a payload without GM fields', () => {
    const [o] = fuerBetrachter([welt().gareth], spieler(G1));
    expect(ortBekannt(o, G1)).toBe(false);
    expect(eintragBekannt(o.eintraege[0], G1)).toBe(false);
    expect(ortNameFuer(o, G1)).toBe(o.name);
  });
});

describe('edit rights', () => {
  const w = welt();
  const [, , , g1notiz, g2notiz] = w.gareth.eintraege;
  it('places: GM always, players only their group places, preview never', () => {
    expect(darfOrtBearbeiten(w.gareth, SL)).toBe(true);
    expect(darfOrtBearbeiten(w.gareth, spieler(G1))).toBe(false);
    expect(darfOrtBearbeiten(w.lagerG1, spieler(G1))).toBe(true);
    expect(darfOrtBearbeiten(w.lagerG1, spieler(G2))).toBe(false);
    expect(darfOrtBearbeiten(w.lagerG1, vorschau(G1))).toBe(false);
  });
  it('new entries: on any place the group can see', () => {
    expect(darfEintragAnlegen(w.gareth, spieler(G2))).toBe(true);
    expect(darfEintragAnlegen(w.turm, spieler(G1))).toBe(true);
    expect(darfEintragAnlegen(w.turm, spieler(G2))).toBe(false);
    expect(darfEintragAnlegen(w.bucht, spieler(G1))).toBe(false);
    expect(darfEintragAnlegen(w.gareth, vorschau(G1))).toBe(false);
    expect(darfEintragAnlegen(w.bucht, SL)).toBe(true);
  });
  it('entries: players edit their own group notes, never GM text revealed to them', () => {
    const aufgedeckt = w.gareth.eintraege[2];
    expect(darfEintragBearbeiten(g1notiz, w.gareth, spieler(G1))).toBe(true);
    expect(darfEintragBearbeiten(g2notiz, w.gareth, spieler(G1))).toBe(false);
    expect(darfEintragBearbeiten(aufgedeckt, w.gareth, spieler(G1))).toBe(false);
    expect(darfEintragBearbeiten(g1notiz, w.gareth, vorschau(G1))).toBe(false);
    expect(darfEintragBearbeiten(g2notiz, w.gareth, SL)).toBe(true);
  });
  it('a note on a place the group lost sight of can no longer be edited', () => {
    const versteckt = ort({ eintraege: [] });
    const notiz = eintrag({ gruppeId: G1 });
    expect(darfEintragBearbeiten(notiz, versteckt, spieler(G1))).toBe(false);
  });
});

describe('live updates: who refetches', () => {
  const w = welt();
  const menge = (x: ReturnType<typeof gruppenDieSehen>) => (x === 'alle' ? 'alle' : [...x].sort());
  it('places: common -> all, GM secret -> revealed groups, group place -> its group', () => {
    expect(menge(gruppenDieSehen(w.gareth))).toBe('alle');
    expect(menge(gruppenDieSehen(w.turm))).toEqual([G1]);
    expect(menge(gruppenDieSehen(w.bucht))).toEqual([]);
    expect(menge(gruppenDieSehen(w.taverneG2))).toEqual([G2]);
    expect(menge(gruppenDieSehen(undefined))).toEqual([]);
  });
  it('entries narrow it down to who sees both place and entry', () => {
    const [frei, geheim, fuerG1, g1notiz, g2notiz] = w.gareth.eintraege;
    expect(menge(gruppenDieSehen(w.gareth, frei.id))).toBe('alle');
    expect(menge(gruppenDieSehen(w.gareth, geheim.id))).toEqual([]);
    expect(menge(gruppenDieSehen(w.gareth, fuerG1.id))).toEqual([G1]);
    expect(menge(gruppenDieSehen(w.gareth, g1notiz.id))).toEqual([G1]);
    expect(menge(gruppenDieSehen(w.gareth, g2notiz.id))).toEqual([G2]);
    expect(menge(gruppenDieSehen(w.turm, 999999))).toEqual([]);
    // an entry revealed to G2 on a place only G1 sees: nobody else notices
    const turm = ort({ aufgedeckt: [{ gruppeId: G1, label: null }], eintraege: [eintrag({ id: 777, gruppen: [G1, G2] })] });
    expect(menge(gruppenDieSehen(turm, 777))).toEqual([G1]);
  });
  it('a group that loses sight must refetch too', () => {
    const vorher = ort({ id: 5, aufgedeckt: [{ gruppeId: G1, label: null }, { gruppeId: G2, label: null }] });
    const nachher = ort({ id: 5, aufgedeckt: [{ gruppeId: G2, label: null }] });
    expect(menge(betroffeneGruppen(vorher, nachher))).toEqual([G1, G2]);
    expect(menge(betroffeneGruppen(vorher, undefined))).toEqual([G1, G2]);
    expect(menge(betroffeneGruppen(undefined, w.gareth))).toBe('alle');
  });
  it('a GM-only edit pings only the GM', () => {
    const [, geheim] = w.gareth.eintraege;
    const b = betroffeneGruppen(w.gareth, w.gareth, geheim.id);
    expect(mussNachladen(b, SL)).toBe(true);
    expect(mussNachladen(b, spieler(G1))).toBe(false);
    expect(mussNachladen(b, vorschau(G1))).toBe(false);
    expect(mussNachladen('alle', spieler(G3))).toBe(true);
    expect(mussNachladen(new Set([G1]), vorschau(G1))).toBe(true);
  });
});

describe('travel', () => {
  it('measures polylines in pixels', () => {
    expect(streckeInPx([])).toBe(0);
    expect(streckeInPx([{ x: 0, y: 0 }])).toBe(0);
    expect(streckeInPx([{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 3, y: 10 }])).toBe(11);
  });

  it('derives the scale from a calibration line', () => {
    expect(kmProPxAusKalibrierung(370, 274)).toBeCloseTo(0.7405, 4);
    expect(kmProPxAusKalibrierung(0, 10)).toBeNull();
    expect(kmProPxAusKalibrierung(10, -1)).toBeNull();
    expect(kmProPxAusKalibrierung(Number.NaN, 10)).toBeNull();
  });

  it('Gareth → Perricum on foot lands near the official 9.5 days', () => {
    // 310 miles by road, 4 km/h, 8 h a day
    const r = berechneReise([{ km: 310, kmh: 4, stundenProTag: 8, gelaende: 1 }]);
    expect(r.stunden).toBeCloseTo(77.5);
    expect(r.reisetage).toBeCloseTo(9.6875);
    expect(r.rasttage).toBe(0);
  });

  it('adds legs with their own hours per day and terrain', () => {
    const r = berechneReise([
      { km: 100, kmh: 4, stundenProTag: 8, gelaende: 0.5 }, // 50 h, 6.25 days
      { km: 168, kmh: 7, stundenProTag: 24, gelaende: 1 }, // 24 h, 1 day
    ]);
    expect(r.km).toBe(268);
    expect(r.stunden).toBeCloseTo(74);
    expect(r.reisetage).toBeCloseTo(7.25);
    expect(r.etappen.map((e) => e.reisetage)).toEqual([6.25, 1]);
  });

  it('puts rest days between travel days only', () => {
    const tage = (d: number, n: number) => berechneReise([{ km: d * 8 * 4, kmh: 4, stundenProTag: 8, gelaende: 1 }], n).rasttage;
    expect(tage(6, 3)).toBe(1);
    expect(tage(6.5, 3)).toBe(2);
    expect(tage(3, 3)).toBe(0);
    expect(tage(2, 3)).toBe(0);
    expect(tage(6, 0)).toBe(0);
    expect(tage(6, -2)).toBe(0);
    expect(berechneReise([{ km: 6 * 32, kmh: 4, stundenProTag: 8, gelaende: 1 }], 3).tage).toBeCloseTo(7);
  });

  it('clamps hours per day and survives unusable speeds', () => {
    expect(berechneReise([{ km: 48, kmh: 2, stundenProTag: 48, gelaende: 1 }]).reisetage).toBe(1); // 24 h max
    expect(berechneReise([{ km: 8, kmh: 1, stundenProTag: 0, gelaende: 1 }]).reisetage).toBe(8); // 1 h min
    const kaputt = berechneReise([{ km: 10, kmh: 0, stundenProTag: 8, gelaende: 1 }], 3);
    expect(kaputt.stunden).toBe(Infinity);
    expect(kaputt.rasttage).toBe(0);
    expect(berechneReise([{ km: 0, kmh: 0, stundenProTag: 8, gelaende: 1 }]).stunden).toBe(0);
    expect(berechneReise([]).tage).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Timelines (phase 4): places and entries
// ---------------------------------------------------------------------------

/** Group A (G1) burned the village; B (G2) and C (G3) still know it as it was. */
function dorfBrennt() {
  const einwohner = eintrag({ titel: '200 Einwohner', fuerAlle: true, ungueltigFuer: [G1] });
  const keller = eintrag({ titel: 'Geheimer Keller' });
  const asche = eintrag({ titel: 'Nur noch Asche', gruppen: [G1] });
  const notizA = eintrag({ titel: 'Wir haben es angezündet', gruppeId: G1 });
  const notizB = eintrag({ titel: 'Der Schmied verkauft Waffen', gruppeId: G2 });
  const dorf = ort({
    name: 'Kleinhausen',
    typ: 'dorf',
    fuerAlle: true,
    abweichungen: [{ gruppeId: G1, typ: 'ruine', x: null, y: null }],
    eintraege: [einwohner, keller, asche, notizA, notizB],
  });
  return { dorf, einwohner, keller, asche, notizA, notizB };
}

describe('timelines: places', () => {
  it('the village is a ruin for A and a village for B', () => {
    const { dorf } = dorfBrennt();
    expect(fuerBetrachter([dorf], spieler(G1))[0].typ).toBe('ruine');
    expect(fuerBetrachter([dorf], spieler(G2))[0].typ).toBe('dorf');
  });

  it('a position deviates only with both coordinates', () => {
    const o = ort({ fuerAlle: true, abweichungen: [{ gruppeId: G1, typ: null, x: 99, y: null }, { gruppeId: G2, typ: null, x: 5, y: 6 }] });
    expect(ortInZeitlinie(o, G1)).toMatchObject({ x: 10, y: 20, abweichend: false });
    expect(ortInZeitlinie(o, G2)).toMatchObject({ x: 5, y: 6, abweichend: true });
  });

  it('a canon rename reaches A unless A has a label', () => {
    const { dorf } = dorfBrennt();
    dorf.name = 'Kleinhausen am See';
    expect(fuerBetrachter([dorf], spieler(G1))[0].name).toBe('Kleinhausen am See');
    dorf.aufgedeckt = [{ gruppeId: G1, label: 'Aschenhausen' }];
    expect(fuerBetrachter([dorf], spieler(G1))[0].name).toBe('Aschenhausen');
    expect(fuerBetrachter([dorf], spieler(G2))[0].name).toBe('Kleinhausen am See');
  });

  it('a label alone is knowledge, not a deviation', () => {
    const o = ort({ aufgedeckt: [{ gruppeId: G1, label: 'Der schwarze Turm' }] });
    expect(ortInZeitlinie(o, G1).abweichend).toBe(false);
  });

  it('a deviation never reveals: the place stays hidden without a reveal', () => {
    const o = ort({ abweichungen: [{ gruppeId: G1, typ: 'ruine', x: null, y: null }] });
    expect(fuerBetrachter([o], spieler(G1))).toEqual([]);
  });

  it('a group place ignores deviations', () => {
    const o = ort({ gruppeId: G1, abweichungen: [{ gruppeId: G1, typ: 'ruine', x: 1, y: 1 }] });
    expect(ortInZeitlinie(o, G1)).toMatchObject({ typ: 'stadt', x: 10, y: 20, abweichend: false });
  });

  it("a player never receives another group's deviations or the canon where its own deviates", () => {
    const { dorf } = dorfBrennt();
    dorf.abweichungen.push({ gruppeId: G2, typ: 'burg', x: 1, y: 2 });
    const a = JSON.stringify(fuerBetrachter([dorf], spieler(G1)));
    expect(a).not.toContain('burg');
    expect(a).not.toContain('"dorf"');
    expect(a).not.toContain('abweichungen');
  });

  it('the GM payload carries the deviations', () => {
    const { dorf } = dorfBrennt();
    expect(fuerBetrachter([dorf], SL)[0].gm!.abweichungen).toEqual([{ gruppeId: G1, typ: 'ruine', x: null, y: null }]);
  });
});

describe('timelines: entries', () => {
  it('„gilt nicht für A" hides an entry from A although it is für alle', () => {
    const { dorf, einwohner } = dorfBrennt();
    const a = fuerBetrachter([dorf], spieler(G1))[0].eintraege.map((e) => e.titel);
    expect(a).not.toContain(einwohner.titel);
    expect(fuerBetrachter([dorf], spieler(G2))[0].eintraege.map((e) => e.titel)).toContain(einwohner.titel);
  });

  it('„gilt nicht für A" beats a reveal too', () => {
    const e = eintrag({ gruppen: [G1], ungueltigFuer: [G1] });
    expect(eintragSichtbar(e, G1)).toBe(false);
  });

  it('does not apply to a group note', () => {
    const e = eintrag({ gruppeId: G1, ungueltigFuer: [G1] });
    expect(eintragSichtbar(e, G1)).toBe(true);
  });
});

describe('timelines: GM lens', () => {
  it("place: shows exactly what each group receives", () => {
    const { dorf } = dorfBrennt();
    dorf.abweichungen.push({ gruppeId: G2, typ: null, x: 1, y: 2 });
    dorf.aufgedeckt = [{ gruppeId: G3, label: 'Brandstätte' }];
    const [gm] = fuerBetrachter([dorf], SL);
    for (const g of [G1, G2, G3]) {
      const [p] = fuerBetrachter([dorf], spieler(g));
      expect(ortInZeitlinieFuer(gm, g)).toMatchObject({ name: p.name, typ: p.typ, x: p.x, y: p.y });
    }
    const [player] = fuerBetrachter([dorf], spieler(G1));
    expect(ortInZeitlinieFuer(player, G1)).toBeNull();
  });

  it("three bins under A's lens", () => {
    const w = dorfBrennt();
    const [gm] = fuerBetrachter([w.dorf], SL);
    const fach = (titel: string) => eintragFach(gm.eintraege.find((e) => e.titel === titel)!, gm, G1);
    expect(fach(w.asche.titel)).toBe('bekannt');
    expect(fach(w.notizA.titel)).toBe('bekannt');
    expect(fach(w.keller.titel)).toBe('unbekannt');
    expect(fach(w.einwohner.titel)).toBe('andere');
    expect(fach(w.notizB.titel)).toBe('andere');
  });

  it("'bekannt' bin = exactly the entries the group receives", () => {
    const w = dorfBrennt();
    const [gm] = fuerBetrachter([w.dorf], SL);
    for (const g of [G1, G2, G3]) {
      const erhalten = fuerBetrachter([w.dorf], spieler(g))[0].eintraege.map((e) => e.id).sort();
      const bekannt = gm.eintraege.filter((e) => eintragFach(e, gm, g) === 'bekannt').map((e) => e.id).sort();
      expect(bekannt).toEqual(erhalten);
    }
  });

  it('a place the group does not know: nothing in the known bin', () => {
    const w = dorfBrennt();
    w.dorf.fuerAlle = false;
    const [gm] = fuerBetrachter([w.dorf], SL);
    expect(gm.eintraege.some((e) => eintragFach(e, gm, G3) === 'bekannt')).toBe(false);
    expect(eintragFach(gm.eintraege.find((e) => e.titel === w.keller.titel)!, gm, G3)).toBe('unbekannt');
  });

  it('a player payload: everything in the known bin', () => {
    const w = dorfBrennt();
    const [p] = fuerBetrachter([w.dorf], spieler(G1));
    expect(p.eintraege.every((e) => eintragFach(e, p, G1) === 'bekannt')).toBe(true);
  });
});
