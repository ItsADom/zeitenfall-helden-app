import { describe, expect, it } from 'vitest';
import {
  betroffeneGruppenEbene,
  darfEbeneBearbeiten,
  darfFormBearbeiten,
  ebenenFuerBetrachter,
  flaecheKreuztSich,
  formInZeitlinie,
  formInZeitlinieFuer,
  formPunkteGueltig,
  formenDerZeitlinie,
  formStufe,
  formStufeFuer,
  gruppenDieEbeneSehen,
  gruppenDieFormSehen,
  gruppenDieLegendeSehen,
  istFarbe,
  istFormArt,
  istFormStufe,
  istZeilenStufe,
  labelPunkt,
  zeileWeichtAb,
} from '../src/weltkarteEbenen.js';
import { GILT_FUER_ALLE, ebeneGilt, ebenenImBlick, sichtbareFormenFuer } from '../src/weltkarteEbenen.js';
import type { EbeneVoll, FormVoll, FormZeile } from '../src/weltkarteEbenen.js';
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
function zeile(gruppeId: number, p: Partial<FormZeile> = {}): FormZeile {
  return { gruppeId, stufe: null, ungueltig: false, punkte: null, name: null, legendeId: null, ...p };
}
function form(p: Partial<FormVoll> = {}): FormVoll {
  return {
    id: nextId++,
    art: 'flaeche',
    punkte: QUADRAT,
    name: 'Sturmklippen',
    legendeId: null,
    gruppeId: null,
    zeitlinieGruppeId: null,
    fuerAlleStufe: null,
    zeilen: [],
    ...p,
  };
}

/** The beast example: three legend entries, regions at mixed levels. */
function bestien(): { ebene: EbeneVoll; greif: FormVoll; mutter: FormVoll; geheim: FormVoll; schleier: FormVoll } {
  const greif = form({ name: 'Sturmklippen', legendeId: 1, fuerAlleStufe: 'bekannt' });
  const mutter = form({ name: 'Aschental', legendeId: 2, fuerAlleStufe: 'umriss', zeilen: [zeile(G2, { stufe: 'bekannt' })] });
  const geheim = form({ name: 'Schlund', legendeId: 3 });
  const schleier = form({ name: null, legendeId: null, zeilen: [zeile(G1, { stufe: 'bekannt' })] });
  return {
    greif,
    mutter,
    geheim,
    schleier,
    ebene: {
      id: 7,
      name: 'Bestienreviere',
      sort: 0,
      gilt: GILT_FUER_ALLE,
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
    expect(istZeilenStufe('verborgen')).toBe(true);
    expect(istZeilenStufe('weg')).toBe(false);
    expect(istFarbe('#a0B1c2')).toBe(true);
    expect(istFarbe('red')).toBe(false);
    expect(istFarbe('#abc')).toBe(false);
  });
});

describe('shape level', () => {
  it('GM shape: hidden without fuer_alle or reveal', () => {
    expect(formStufe(form(), G1)).toBeNull();
  });
  it("a row's level wins over fuer_alle, up and down", () => {
    const f = form({ fuerAlleStufe: 'umriss', zeilen: [zeile(G1, { stufe: 'bekannt' })] });
    expect(formStufe(f, G1)).toBe('bekannt');
    expect(formStufe(f, G2)).toBe('umriss');
    const g = form({ fuerAlleStufe: 'bekannt', zeilen: [zeile(G1, { stufe: 'umriss' }), zeile(G2, { stufe: 'verborgen' })] });
    expect(formStufe(g, G1)).toBe('umriss');
    expect(formStufe(g, G2)).toBeNull();
    expect(formStufe(g, G3)).toBe('bekannt');
  });
  it('a row without a level keeps the fuer_alle level', () => {
    const f = form({ fuerAlleStufe: 'umriss', zeilen: [zeile(G1, { name: 'Abweichend' })] });
    expect(formStufe(f, G1)).toBe('umriss');
  });
  it('group shape: its group fully, nobody else, whatever the other fields say', () => {
    const f = form({ gruppeId: G1, fuerAlleStufe: 'bekannt', zeilen: [zeile(G2, { stufe: 'bekannt' })] });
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
    const leer: EbeneVoll = { id: 9, name: 'Geheime Pfade', sort: 1, gilt: GILT_FUER_ALLE, legende: [], formen: [form()] };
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
    const ebene: EbeneVoll = { id: 11, name: 'Notizen', sort: 0, gilt: GILT_FUER_ALLE, legende: [], formen: [eigen] };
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
    const vorher: EbeneVoll = { id: 1, name: 'x', sort: 0, gilt: GILT_FUER_ALLE, legende: [], formen: [form({ zeilen: [zeile(G1, { stufe: 'umriss' })] })] };
    const nachher: EbeneVoll = { ...vorher, formen: [form({ zeilen: [zeile(G2, { stufe: 'bekannt' })] })] };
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

// ---------------------------------------------------------------------------
// Timelines
// ---------------------------------------------------------------------------

/**
 * The war case: two kingdoms share a border (corner (10,0)-(10,10)). Group A
 * conquers a strip, so in A's timeline the border moves to x = 14 on both
 * sides; group B still sees the old border.
 */
function krieg() {
  const west = form({ name: 'Westreich', legendeId: 1, fuerAlleStufe: 'bekannt', punkte: [
    { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 },
  ] });
  const ost = form({ name: 'Ostreich', legendeId: 2, fuerAlleStufe: 'bekannt', punkte: [
    { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 10, y: 10 },
  ] });
  west.zeilen = [zeile(G1, { punkte: [{ x: 0, y: 0 }, { x: 14, y: 0 }, { x: 14, y: 10 }, { x: 0, y: 10 }] })];
  ost.zeilen = [zeile(G1, { punkte: [{ x: 14, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 14, y: 10 }] })];
  const ebene: EbeneVoll = {
    id: 20,
    name: 'Reiche',
    sort: 0,
    gilt: GILT_FUER_ALLE,
    legende: [
      { id: 1, name: 'Königreich West', farbe: '#336699', sort: 0 },
      { id: 2, name: 'Königreich Ost', farbe: '#993333', sort: 1 },
    ],
    formen: [west, ost],
  };
  return { ebene, west, ost };
}

describe('timelines: shape state per group', () => {
  it('war case: the border moves for A only', () => {
    const { ebene, west, ost } = krieg();
    const a = ebenenFuerBetrachter([ebene], spieler(G1))[0];
    const b = ebenenFuerBetrachter([ebene], spieler(G2))[0];
    expect(a.formen.find((f) => f.id === west.id)!.punkte[1]).toEqual({ x: 14, y: 0 });
    expect(a.formen.find((f) => f.id === ost.id)!.punkte[0]).toEqual({ x: 14, y: 0 });
    expect(b.formen.find((f) => f.id === west.id)!.punkte[1]).toEqual({ x: 10, y: 0 });
    expect(b.formen.find((f) => f.id === ost.id)!.punkte[0]).toEqual({ x: 10, y: 0 });
  });

  it("beast case: A's victory reassigns the region for A only", () => {
    const { ebene, greif } = bestien();
    ebene.legende.push({ id: 4, name: 'Gruppe A', farbe: '#ffcc00', sort: 3 });
    greif.zeilen = [zeile(G1, { legendeId: 4 })];
    const a = ebenenFuerBetrachter([ebene], spieler(G1))[0];
    expect(a.formen.find((f) => f.id === greif.id)!.legendeId).toBe(4);
    expect(a.legende.map((l) => l.name)).toEqual(['Gruppe A']);
    const b = ebenenFuerBetrachter([ebene], spieler(G2))[0];
    expect(b.formen.find((f) => f.id === greif.id)!.legendeId).toBe(1);
    expect(JSON.stringify(b)).not.toContain('Gruppe A');
  });

  it("a player never receives the canon where its row deviates, nor another group's row", () => {
    const { ebene } = krieg();
    ebene.formen[0].zeilen.push(zeile(G2, { name: 'Geheimer Name von B' }));
    const json = JSON.stringify(ebenenFuerBetrachter([ebene], spieler(G1)));
    expect(json).not.toContain('"x":10');
    expect(json).not.toContain('Geheimer Name');
    expect(json).not.toContain('zeilen');
  });

  it('fields a row does not set follow the canon, also after a canon edit', () => {
    const { ebene, west } = krieg();
    west.name = 'Westreich (umbenannt)';
    const a = ebenenFuerBetrachter([ebene], spieler(G1))[0];
    expect(a.formen.find((f) => f.id === west.id)!.name).toBe('Westreich (umbenannt)');
    west.zeilen[0].name = 'Neu-West';
    const a2 = ebenenFuerBetrachter([ebene], spieler(G1))[0];
    expect(a2.formen.find((f) => f.id === west.id)!.name).toBe('Neu-West');
  });

  it('ungueltig: the shape does not exist in that timeline, although fuer_alle', () => {
    const { ebene, ost } = krieg();
    ost.zeilen = [zeile(G2, { ungueltig: true })];
    expect(formInZeitlinie(ost, G2)).toBeNull();
    expect(ebenenFuerBetrachter([ebene], spieler(G2))[0].formen.some((f) => f.id === ost.id)).toBe(false);
    expect(formStufe(ost, G3)).toBe('bekannt');
  });

  it('ungueltig is state, verborgen is knowledge: different for the lens', () => {
    const f = form({ fuerAlleStufe: 'bekannt', zeilen: [zeile(G1, { ungueltig: true }), zeile(G2, { stufe: 'verborgen' })] });
    expect(formInZeitlinie(f, G1)).toBeNull(); // not in A's world
    expect(formInZeitlinie(f, G2)).toMatchObject({ stufe: null }); // in B's world, B doesn't know it
  });

  it("timeline-only shape: its group knows it fully, nobody else receives it", () => {
    const streifen = form({ name: 'Eroberter Streifen', zeitlinieGruppeId: G1, fuerAlleStufe: 'bekannt' });
    const ebene: EbeneVoll = { id: 21, name: 'Reiche', sort: 0, gilt: GILT_FUER_ALLE, legende: [], formen: [streifen] };
    expect(ebenenFuerBetrachter([ebene], spieler(G1))[0].formen[0]).toMatchObject({ stufe: 'bekannt', name: 'Eroberter Streifen', gruppeId: null, bearbeitbar: false });
    expect(ebenenFuerBetrachter([ebene], spieler(G2))).toEqual([]);
    streifen.zeilen = [zeile(G1, { stufe: 'umriss' })];
    expect(formStufe(streifen, G1)).toBe('umriss');
  });

  it('knowledge rows are not deviations', () => {
    expect(zeileWeichtAb(zeile(G1, { stufe: 'bekannt' }))).toBe(false);
    expect(zeileWeichtAb(zeile(G1, { ungueltig: true }))).toBe(true);
    expect(zeileWeichtAb(zeile(G1, { legendeId: 3 }))).toBe(true);
  });
});

describe('timelines: GM lens', () => {
  /** Everything from every fixture, so the pin covers deviations, ungueltig and timeline-only shapes. */
  function alles(): EbeneVoll {
    const { ebene: k } = krieg();
    const { ebene: b } = bestien();
    k.formen[1].zeilen.push(zeile(G2, { ungueltig: true }), zeile(G3, { stufe: 'umriss', name: 'Ost (G3)' }));
    b.formen[0].zeilen = [zeile(G2, { legendeId: 3, stufe: 'bekannt' })];
    const streifen = form({ zeitlinieGruppeId: G1, legendeId: 1, name: 'Streifen' });
    return { ...k, legende: [...k.legende, ...b.legende.filter((l) => l.id > 2)], formen: [...k.formen, ...b.formen, streifen] };
  }

  it('shows each group exactly what that group receives', () => {
    const ebene = alles();
    const [gm] = ebenenFuerBetrachter([ebene], SL);
    for (const g of [G1, G2, G3]) {
      const erhalten = ebenenFuerBetrachter([ebene], spieler(g))[0]?.formen ?? [];
      const linse = formenDerZeitlinie(gm, g).filter((z) => z.stufe !== null);
      expect(linse.map((z) => z.form.id).sort()).toEqual(erhalten.map((f) => f.id).sort());
      for (const z of linse) {
        const f = erhalten.find((x) => x.id === z.form.id)!;
        expect(z.stufe).toBe(f.stufe);
        expect(z.punkte).toEqual(f.punkte);
        if (f.stufe === 'bekannt') {
          expect(z.name).toBe(f.name);
          expect(z.legendeId).toBe(f.legendeId);
        }
      }
    }
  });

  it("under A's lens: A's geometry, other timelines and ungueltig shapes left out, unknown shapes kept for dimming", () => {
    const ebene = alles();
    const [gm] = ebenenFuerBetrachter([ebene], SL);
    const a = formenDerZeitlinie(gm, G1);
    expect(a.find((z) => z.name === 'Westreich')!.punkte[1]).toEqual({ x: 14, y: 0 });
    expect(a.find((z) => z.name === 'Westreich')!.abweichend).toBe(true);
    expect(a.some((z) => z.name === 'Streifen')).toBe(true);
    expect(a.find((z) => z.name === 'Schlund')).toMatchObject({ stufe: null });
    const b = formenDerZeitlinie(gm, G2);
    expect(b.some((z) => z.name === 'Ostreich')).toBe(false); // ungueltig for B
    expect(b.some((z) => z.name === 'Streifen')).toBe(false); // A's timeline only
  });

  it('canon view: canon geometry, no timeline-only shapes, deviating groups listed', () => {
    const ebene = alles();
    const [gm] = ebenenFuerBetrachter([ebene], SL);
    const kanon = formenDerZeitlinie(gm, null);
    expect(kanon.some((z) => z.name === 'Streifen')).toBe(false);
    const west = kanon.find((z) => z.name === 'Westreich')!;
    expect(west.punkte[1]).toEqual({ x: 10, y: 0 });
    expect(west.abweichendFuer).toEqual([G1]);
    expect(kanon.find((z) => z.name === 'Ostreich')!.abweichendFuer.sort()).toEqual([G1, G2, G3]);
  });

  it('says null on a player payload', () => {
    const [e] = ebenenFuerBetrachter([krieg().ebene], spieler(G1));
    expect(formInZeitlinieFuer(e.formen[0], G1)).toBeNull();
    expect(formenDerZeitlinie(e, G1)).toEqual([]);
  });
});

describe('timelines: live updates', () => {
  it('a timeline-only shape pings its group only', () => {
    const f = form({ zeitlinieGruppeId: G1 });
    expect([...(gruppenDieFormSehen(f) as Set<number>)]).toEqual([G1]);
  });
  it('legend entry reached through a deviation pings that group', () => {
    const { ebene, mutter } = bestien();
    mutter.zeilen.push(zeile(G3, { stufe: 'bekannt', legendeId: 3 }));
    expect([...(gruppenDieLegendeSehen(ebene, 3) as Set<number>)]).toEqual([G3]);
  });
  it('a group that loses a shape through ungueltig refetches', () => {
    const vorher = krieg().ebene;
    const nachher = krieg().ebene;
    nachher.formen[1].zeilen.push(zeile(G2, { ungueltig: true }));
    expect(betroffeneGruppenEbene(vorher, nachher)).toBe('alle');
  });
});

describe('layers that concern only some groups', () => {
  const nurG1 = { alle: false, ausnahmen: [G1] };
  const ohneG1 = { alle: true, ausnahmen: [G1] };

  it('exceptions flip the default; future groups follow the default', () => {
    expect([G1, G2, 99].map((g) => ebeneGilt(GILT_FUER_ALLE, g))).toEqual([true, true, true]);
    expect([G1, G2, 99].map((g) => ebeneGilt(nurG1, g))).toEqual([true, false, false]);
    expect([G1, G2, 99].map((g) => ebeneGilt(ohneG1, g))).toEqual([false, true, true]);
  });

  it('a group it does not concern receives nothing, even with shapes known to all or revealed to it', () => {
    const { ebene } = bestien();
    ebene.gilt = nurG1;
    expect(ebenenFuerBetrachter([ebene], spieler(G2))).toEqual([]);
    expect(ebenenFuerBetrachter([ebene], vorschau(G2))).toEqual([]);
    expect(ebenenFuerBetrachter([ebene], spieler(G1))).toHaveLength(1);
  });

  it('concerning a group reveals nothing by itself', () => {
    const ebene: EbeneVoll = { id: 9, name: 'Geheim', sort: 0, gilt: nurG1, legende: [], formen: [form()] };
    expect(ebenenFuerBetrachter([ebene], spieler(G1))).toEqual([]);
  });

  it('players never learn which groups a layer concerns', () => {
    const { ebene } = bestien();
    ebene.gilt = { alle: false, ausnahmen: [G1, G2] };
    const [e] = ebenenFuerBetrachter([ebene], spieler(G1));
    expect(e).not.toHaveProperty('gm');
    expect(e).not.toHaveProperty('gilt');
  });

  it('the lens shows exactly the layers that concern the group; the canon shows all', () => {
    const { ebene } = bestien();
    const e = ebenenFuerBetrachter([{ ...ebene, gilt: nurG1 }, { ...ebene, id: 8, gilt: ohneG1 }], SL);
    expect(ebenenImBlick(e, null)).toHaveLength(2);
    expect(ebenenImBlick(e, G1).map((x) => x.id)).toEqual([ebene.id]);
    expect(ebenenImBlick(e, G2).map((x) => x.id)).toEqual([8]);
  });

  it('counts what a group would see at once if the layer were added', () => {
    const { ebene } = bestien();
    const [offen] = ebenenFuerBetrachter([ebene], spieler(G2));
    const [gm] = ebenenFuerBetrachter([{ ...ebene, gilt: nurG1 }], SL);
    expect(sichtbareFormenFuer(gm, G2).map((f) => f.id)).toEqual(offen.formen.map((f) => f.id));
  });

  it('a change of the setting pings the group that gains or loses the layer', () => {
    const f = form({ zeilen: [zeile(G1, { stufe: 'bekannt' })] });
    const vorher: EbeneVoll = { id: 9, name: 'x', sort: 0, gilt: GILT_FUER_ALLE, legende: [], formen: [f] };
    expect([...(betroffeneGruppenEbene(vorher, { ...vorher, gilt: ohneG1 }) as Set<number>)]).toEqual([G1]);
  });
});
