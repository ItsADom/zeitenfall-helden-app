import { describe, expect, it } from 'vitest';
import {
  betroffeneGruppenEbene,
  darfEbeneBearbeiten,
  darfFormBearbeiten,
  ebenenFuerBetrachter,
  flaecheKreuztSich,
  formPunkteGueltig,
  formStufe,
  formStufeFuer,
  gruppenDieEbeneSehen,
  gruppenDieFormSehen,
  gruppenDieLegendeSehen,
  istFarbe,
  istFormArt,
  istFormStufe,
  labelPunkt,
} from '../src/weltkarteEbenen.js';
import type { EbeneVoll, FormVoll } from '../src/weltkarteEbenen.js';
import type { KartenBetrachter, Punkt } from '../src/weltkarte.js';

const G1 = 1;
const G2 = 2;
const G3 = 3;
const spieler = (gruppeId: number): KartenBetrachter => ({ istGm: false, gruppeId });
const SL: KartenBetrachter = { istGm: true, gruppeId: null };
const vorschau = (gruppeId: number): KartenBetrachter => ({ istGm: true, gruppeId });

const QUADRAT: Punkt[] = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

let nextId = 100;
function form(p: Partial<FormVoll> = {}): FormVoll {
  return {
    id: nextId++,
    art: 'flaeche',
    punkte: QUADRAT,
    name: 'Sturmklippen',
    legendeId: null,
    gruppeId: null,
    fuerAlleStufe: null,
    aufgedeckt: [],
    ...p,
  };
}

/** The beast example: three legend entries, regions at mixed levels. */
function bestien(): { ebene: EbeneVoll; greif: FormVoll; mutter: FormVoll; geheim: FormVoll; schleier: FormVoll } {
  const greif = form({ name: 'Sturmklippen', legendeId: 1, fuerAlleStufe: 'bekannt' });
  const mutter = form({ name: 'Aschental', legendeId: 2, fuerAlleStufe: 'umriss', aufgedeckt: [{ gruppeId: G2, stufe: 'bekannt' }] });
  const geheim = form({ name: 'Schlund', legendeId: 3 });
  const schleier = form({ name: null, legendeId: null, aufgedeckt: [{ gruppeId: G1, stufe: 'bekannt' }] });
  return {
    greif,
    mutter,
    geheim,
    schleier,
    ebene: {
      id: 7,
      name: 'Bestienreviere',
      sort: 0,
      legende: [
        { id: 2, name: 'Die Aschenmutter', farbe: '#aa3300', sort: 1 },
        { id: 1, name: 'Sturmgreif', farbe: '#3366cc', sort: 0 },
        { id: 3, name: 'Der Schlundwurm', farbe: '#225522', sort: 2 },
      ],
      formen: [greif, mutter, geheim, schleier],
    },
  };
}

describe('catalog guards', () => {
  it('accepts known kinds, levels and colours only', () => {
    expect(istFormArt('flaeche')).toBe(true);
    expect(istFormArt('kreis')).toBe(false);
    expect(istFormStufe('umriss')).toBe(true);
    expect(istFormStufe('verborgen')).toBe(false);
    expect(istFarbe('#a0B1c2')).toBe(true);
    expect(istFarbe('red')).toBe(false);
    expect(istFarbe('#abc')).toBe(false);
  });
});

describe('shape level', () => {
  it('GM shape: hidden without fuer_alle or reveal', () => {
    expect(formStufe(form(), G1)).toBeNull();
  });
  it('the higher of fuer_alle and reveal wins, both ways', () => {
    const f = form({ fuerAlleStufe: 'umriss', aufgedeckt: [{ gruppeId: G1, stufe: 'bekannt' }] });
    expect(formStufe(f, G1)).toBe('bekannt');
    expect(formStufe(f, G2)).toBe('umriss');
    const g = form({ fuerAlleStufe: 'bekannt', aufgedeckt: [{ gruppeId: G1, stufe: 'umriss' }] });
    expect(formStufe(g, G1)).toBe('bekannt');
  });
  it('group shape: its group fully, nobody else, whatever the other fields say', () => {
    const f = form({ gruppeId: G1, fuerAlleStufe: 'bekannt', aufgedeckt: [{ gruppeId: G2, stufe: 'bekannt' }] });
    expect(formStufe(f, G1)).toBe('bekannt');
    expect(formStufe(f, G2)).toBeNull();
  });
});

describe('ebenenFuerBetrachter: what a player receives', () => {
  it('outline shapes lose name and legend entry', () => {
    const { ebene, mutter } = bestien();
    const [e] = ebenenFuerBetrachter([ebene], spieler(G1));
    const m = e.formen.find((f) => f.id === mutter.id)!;
    expect(m.stufe).toBe('umriss');
    expect(m.name).toBeNull();
    expect(m.legendeId).toBeNull();
    expect(m.punkte).toEqual(mutter.punkte);
    expect(m.gm).toBeUndefined();
  });

  it('hidden shapes are not sent at all', () => {
    const { ebene, geheim } = bestien();
    for (const g of [G1, G2, G3]) {
      const [e] = ebenenFuerBetrachter([ebene], spieler(g));
      expect(e.formen.some((f) => f.id === geheim.id)).toBe(false);
    }
  });

  it('legend entries only for shapes the group knows fully', () => {
    const { ebene } = bestien();
    const g1 = ebenenFuerBetrachter([ebene], spieler(G1))[0];
    expect(g1.legende.map((l) => l.name)).toEqual(['Sturmgreif']);
    const g2 = ebenenFuerBetrachter([ebene], spieler(G2))[0];
    expect(g2.legende.map((l) => l.name)).toEqual(['Sturmgreif', 'Die Aschenmutter']);
  });

  it('an unrevealed legend name appears nowhere in the payload', () => {
    const { ebene } = bestien();
    for (const g of [G1, G2, G3]) {
      const json = JSON.stringify(ebenenFuerBetrachter([ebene], spieler(g)));
      expect(json).not.toContain('Schlundwurm');
      expect(json).not.toContain('Schlund');
    }
    expect(JSON.stringify(ebenenFuerBetrachter([ebene], spieler(G1)))).not.toContain('Aschen');
  });

  it('a shroud area reaches only the group it was revealed to', () => {
    const { ebene, schleier } = bestien();
    const g1 = ebenenFuerBetrachter([ebene], spieler(G1))[0];
    expect(g1.formen.find((f) => f.id === schleier.id)?.stufe).toBe('bekannt');
    const g2 = ebenenFuerBetrachter([ebene], spieler(G2))[0];
    expect(g2.formen.some((f) => f.id === schleier.id)).toBe(false);
  });

  it('a layer without a visible shape is not sent, name included', () => {
    const leer: EbeneVoll = { id: 9, name: 'Geheime Pfade', sort: 1, legende: [], formen: [form()] };
    expect(ebenenFuerBetrachter([leer], spieler(G1))).toEqual([]);
  });

  it('players and previews cannot edit GM layers or shapes', () => {
    const { ebene } = bestien();
    for (const b of [spieler(G1), vorschau(G1)]) {
      const [e] = ebenenFuerBetrachter([ebene], b);
      expect(e.bearbeitbar).toBe(false);
      expect(e.formen.every((f) => !f.bearbeitbar)).toBe(true);
    }
  });

  it('a preview gets exactly the player payload', () => {
    const { ebene } = bestien();
    expect(ebenenFuerBetrachter([ebene], vorschau(G2))).toEqual(ebenenFuerBetrachter([ebene], spieler(G2)));
  });

  it('a player without a group gets nothing', () => {
    expect(ebenenFuerBetrachter([bestien().ebene], { istGm: false, gruppeId: null })).toEqual([]);
  });

  it('group shapes: own group sees and edits them, others never see them', () => {
    const eigen = form({ gruppeId: G1, name: 'Vermutete Grenze', art: 'linie', punkte: QUADRAT.slice(0, 2) });
    const ebene: EbeneVoll = { id: 11, name: 'Notizen', sort: 0, legende: [], formen: [eigen] };
    const [e] = ebenenFuerBetrachter([ebene], spieler(G1));
    expect(e.formen[0]).toMatchObject({ gruppeId: G1, bearbeitbar: true, stufe: 'bekannt' });
    expect(ebenenFuerBetrachter([ebene], spieler(G2))).toEqual([]);
  });

  it('does not share point arrays with the full data', () => {
    const { ebene, greif } = bestien();
    const [e] = ebenenFuerBetrachter([ebene], spieler(G1));
    expect(e.formen.find((f) => f.id === greif.id)!.punkte).not.toBe(greif.punkte);
  });
});

describe('ebenenFuerBetrachter: GM', () => {
  it('gets everything with gm fields, layers and legend sorted', () => {
    const { ebene } = bestien();
    const zweite: EbeneVoll = { ...ebene, id: 8, name: 'Grenzen', sort: -1, formen: [] };
    const res = ebenenFuerBetrachter([ebene, zweite], SL);
    expect(res.map((e) => e.name)).toEqual(['Grenzen', 'Bestienreviere']);
    const b = res[1];
    expect(b.legende.map((l) => l.id)).toEqual([1, 2, 3]);
    expect(b.formen).toHaveLength(4);
    expect(b.formen.every((f) => f.stufe === 'bekannt' && f.bearbeitbar && f.gm)).toBe(true);
    expect(b.bearbeitbar).toBe(true);
  });
});

describe('GM lens', () => {
  it('marks exactly the level each group receives', () => {
    const { ebene } = bestien();
    const [gm] = ebenenFuerBetrachter([ebene], SL);
    for (const g of [G1, G2, G3]) {
      const spielerEbene = ebenenFuerBetrachter([ebene], spieler(g))[0];
      for (const f of gm.formen) {
        const erhalten = spielerEbene?.formen.find((x) => x.id === f.id)?.stufe ?? null;
        expect(formStufeFuer(f, g)).toBe(erhalten);
      }
    }
  });
  it('says null on a player payload', () => {
    const [e] = ebenenFuerBetrachter([bestien().ebene], spieler(G1));
    expect(formStufeFuer(e.formen[0], G1)).toBeNull();
  });
});

describe('edit rights', () => {
  it('layers: GM full view only', () => {
    expect(darfEbeneBearbeiten(SL)).toBe(true);
    expect(darfEbeneBearbeiten(vorschau(G1))).toBe(false);
    expect(darfEbeneBearbeiten(spieler(G1))).toBe(false);
  });
  it('shapes: GM, or the owning group', () => {
    expect(darfFormBearbeiten(form(), SL)).toBe(true);
    expect(darfFormBearbeiten(form(), spieler(G1))).toBe(false);
    expect(darfFormBearbeiten(form({ gruppeId: G1 }), spieler(G1))).toBe(true);
    expect(darfFormBearbeiten(form({ gruppeId: G1 }), spieler(G2))).toBe(false);
    expect(darfFormBearbeiten(form({ gruppeId: G1 }), vorschau(G1))).toBe(false);
  });
});

describe('live updates: who refetches', () => {
  it('shape: by minimum level', () => {
    const { mutter, geheim, greif } = bestien();
    expect(gruppenDieFormSehen(mutter)).toBe('alle');
    expect([...(gruppenDieFormSehen(mutter, 'bekannt') as Set<number>)]).toEqual([G2]);
    expect([...(gruppenDieFormSehen(geheim) as Set<number>)]).toEqual([]);
    expect(gruppenDieFormSehen(greif, 'bekannt')).toBe('alle');
    expect([...(gruppenDieFormSehen(form({ gruppeId: G3 })) as Set<number>)]).toEqual([G3]);
  });
  it('legend entry: groups that know a pointing shape fully', () => {
    const { ebene } = bestien();
    expect(gruppenDieLegendeSehen(ebene, 1)).toBe('alle');
    expect([...(gruppenDieLegendeSehen(ebene, 2) as Set<number>)]).toEqual([G2]);
    expect([...(gruppenDieLegendeSehen(ebene, 3) as Set<number>)]).toEqual([]);
  });
  it('layer: union over its shapes, before and after', () => {
    const vorher: EbeneVoll = { id: 1, name: 'x', sort: 0, legende: [], formen: [form({ aufgedeckt: [{ gruppeId: G1, stufe: 'umriss' }] })] };
    const nachher: EbeneVoll = { ...vorher, formen: [form({ aufgedeckt: [{ gruppeId: G2, stufe: 'bekannt' }] })] };
    expect([...(gruppenDieEbeneSehen(vorher) as Set<number>)]).toEqual([G1]);
    expect([...(betroffeneGruppenEbene(vorher, nachher) as Set<number>)].sort()).toEqual([G1, G2]);
    expect(betroffeneGruppenEbene(undefined, bestien().ebene)).toBe('alle');
    expect([...(betroffeneGruppenEbene(undefined, undefined) as Set<number>)]).toEqual([]);
  });
});

describe('geometry', () => {
  it('validates points per kind and map size', () => {
    expect(formPunkteGueltig('flaeche', QUADRAT, 100, 100)).toBe(true);
    expect(formPunkteGueltig('flaeche', QUADRAT.slice(0, 2), 100, 100)).toBe(false);
    expect(formPunkteGueltig('linie', QUADRAT.slice(0, 2), 100, 100)).toBe(true);
    expect(formPunkteGueltig('linie', [{ x: 0, y: 0 }, { x: 101, y: 0 }], 100, 100)).toBe(false);
    expect(formPunkteGueltig('linie', [{ x: 0, y: 0 }, { x: NaN, y: 0 }], 100, 100)).toBe(false);
    expect(formPunkteGueltig('linie', [{ x: 0, y: 0 }, null], 100, 100)).toBe(false);
    expect(formPunkteGueltig('linie', 'nope', 100, 100)).toBe(false);
  });

  it('detects self-crossing areas', () => {
    expect(flaecheKreuztSich(QUADRAT)).toBe(false);
    const schleife = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ];
    expect(flaecheKreuztSich(schleife)).toBe(true);
    const konkav = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 5, y: 3 },
      { x: 0, y: 10 },
    ];
    expect(flaecheKreuztSich(konkav)).toBe(false);
  });

  it('puts the label inside a concave shape, where the centroid is not', () => {
    // A "U": the centroid falls into the open notch.
    const u: Punkt[] = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 30 },
      { x: 20, y: 30 },
      { x: 20, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 30 },
      { x: 0, y: 30 },
    ];
    const p = labelPunkt(u, 0.5);
    const imSchlitz = p.x > 10 && p.x < 20 && p.y > 10;
    expect(imSchlitz).toBe(false);
    expect(p.x >= 0 && p.x <= 30 && p.y >= 0 && p.y <= 30).toBe(true);
  });

  it('puts the label in the middle of a square', () => {
    const p = labelPunkt(QUADRAT, 0.1);
    expect(p.x).toBeCloseTo(5, 0);
    expect(p.y).toBeCloseTo(5, 0);
  });
});
