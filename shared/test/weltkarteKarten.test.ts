import { describe, expect, it } from 'vitest';
import {
  besitzerNeuerKarte,
  darfEntwurfSetzen,
  darfKarteBearbeiten,
  gruppenMitKarte,
  darfUnterkarteAnlegen,
  karteSichtbar,
  kartenPfad,
  kmProPxFuerPlan,
  massstabStufe,
  nebelFuerImport,
  planFuerWeltkarte,
  planNachSpeichern,
  planPxProFeld,
  streckeText,
} from '../src/weltkarteKarten.js';
import type { KarteKnoten, KartenBaum, OrtKnoten, PlanDaten, SzenenEbene } from '../src/weltkarteKarten.js';
import type { KartenBetrachter } from '../src/weltkarte.js';

const G1 = 1;
const G2 = 2;
const spieler = (gruppeId: number): KartenBetrachter => ({ istGm: false, gruppeId });
const SL: KartenBetrachter = { istGm: true, gruppeId: null };
const vorschau = (gruppeId: number): KartenBetrachter => ({ istGm: true, gruppeId });

function karte(id: number, p: Partial<KarteKnoten> = {}): KarteKnoten {
  return { id, ortId: null, gruppeId: null, entwurf: false, geloescht: false, ...p };
}
function ort(id: number, mapId: number, p: Partial<OrtKnoten> = {}): OrtKnoten {
  return { id, mapId, gruppeId: null, fuerAlle: false, aufgedeckt: [], geloescht: false, ...p };
}
function baum(karten: KarteKnoten[], orte: OrtKnoten[]): KartenBaum {
  return { karten: new Map(karten.map((k) => [k.id, k])), orte: new Map(orte.map((o) => [o.id, o])) };
}

// World (1) › Gareth (place 10, revealed to G1) › city map (2)
//   › tavern (place 20 on map 2, for all) › cellar plan (3)
//   › secret vault (place 30 on map 3, GM only) › vault plan (4)
const welt = () =>
  baum(
    [karte(1), karte(2, { ortId: 10 }), karte(3, { ortId: 20 }), karte(4, { ortId: 30 })],
    [
      ort(10, 1, { aufgedeckt: [{ gruppeId: G1, label: null }] }),
      ort(20, 2, { fuerAlle: true }),
      ort(30, 3),
    ],
  );

describe('karteSichtbar', () => {
  it('shows a top-level map to everyone with a view', () => {
    const b = welt();
    expect(karteSichtbar(1, b, SL)).toBe(true);
    expect(karteSichtbar(1, b, spieler(G1))).toBe(true);
    expect(karteSichtbar(1, b, spieler(G2))).toBe(true);
  });

  it('inherits the place visibility, all the way up the chain', () => {
    const b = welt();
    expect(karteSichtbar(2, b, spieler(G1))).toBe(true);
    expect(karteSichtbar(2, b, spieler(G2))).toBe(false);
    // the tavern is "for all", but G2 doesn't know Gareth, so not its cellar either
    expect(karteSichtbar(3, b, spieler(G1))).toBe(true);
    expect(karteSichtbar(3, b, spieler(G2))).toBe(false);
    // the vault place is GM-only
    expect(karteSichtbar(4, b, spieler(G1))).toBe(false);
    expect(karteSichtbar(4, b, SL)).toBe(true);
  });

  it('gives a GM preview exactly the group view', () => {
    const b = welt();
    expect(karteSichtbar(2, b, vorschau(G1))).toBe(true);
    expect(karteSichtbar(2, b, vorschau(G2))).toBe(false);
    expect(karteSichtbar(4, b, vorschau(G1))).toBe(false);
  });

  it('keeps a group map to its group', () => {
    const b = baum([karte(1), karte(5, { ortId: 10, gruppeId: G1 })], [ort(10, 1, { fuerAlle: true })]);
    expect(karteSichtbar(5, b, spieler(G1))).toBe(true);
    expect(karteSichtbar(5, b, spieler(G2))).toBe(false);
    expect(karteSichtbar(5, b, vorschau(G2))).toBe(false);
    expect(karteSichtbar(5, b, SL)).toBe(true);
  });

  it('hides a GM draft from every group and the preview', () => {
    const b = baum([karte(1), karte(5, { ortId: 10, entwurf: true })], [ort(10, 1, { fuerAlle: true })]);
    expect(karteSichtbar(5, b, spieler(G1))).toBe(false);
    expect(karteSichtbar(5, b, vorschau(G1))).toBe(false);
    expect(karteSichtbar(5, b, SL)).toBe(true);
  });

  it('hides a draft further up the chain too', () => {
    const b = baum(
      [karte(1), karte(2, { ortId: 10, entwurf: true }), karte(3, { ortId: 20 })],
      [ort(10, 1, { fuerAlle: true }), ort(20, 2, { fuerAlle: true })],
    );
    expect(karteSichtbar(3, b, spieler(G1))).toBe(false);
  });

  it('drops maps under a deleted place, and deleted or missing maps, for everyone', () => {
    const b = baum(
      [karte(1), karte(2, { ortId: 10 }), karte(3, { geloescht: true })],
      [ort(10, 1, { fuerAlle: true, geloescht: true })],
    );
    expect(karteSichtbar(2, b, SL)).toBe(false);
    expect(karteSichtbar(2, b, spieler(G1))).toBe(false);
    expect(karteSichtbar(3, b, SL)).toBe(false);
    expect(karteSichtbar(99, b, SL)).toBe(false);
  });

  it('refuses a player without a group and survives a cycle', () => {
    expect(karteSichtbar(1, welt(), { istGm: false, gruppeId: null })).toBe(false);
    const zyklus = baum([karte(1, { ortId: 10 })], [ort(10, 1, { fuerAlle: true })]);
    expect(karteSichtbar(1, zyklus, SL)).toBe(false);
  });

  it('lets a group see a sub-map on its own place', () => {
    const b = baum([karte(1), karte(5, { ortId: 10, gruppeId: G1 })], [ort(10, 1, { gruppeId: G1 })]);
    expect(karteSichtbar(5, b, spieler(G1))).toBe(true);
    expect(karteSichtbar(5, b, spieler(G2))).toBe(false);
  });
});

describe('gruppenMitKarte', () => {
  it('lists the groups that see a map', () => {
    const b = welt();
    expect([...gruppenMitKarte(1, b, [G1, G2])]).toEqual([G1, G2]);
    expect([...gruppenMitKarte(3, b, [G1, G2])]).toEqual([G1]);
    expect([...gruppenMitKarte(4, b, [G1, G2])]).toEqual([]);
  });
});

describe('kartenPfad', () => {
  it('lists the chain from the top', () => {
    expect(kartenPfad(4, welt())).toEqual([
      { mapId: 1, ortId: null },
      { mapId: 2, ortId: 10 },
      { mapId: 3, ortId: 20 },
      { mapId: 4, ortId: 30 },
    ]);
    expect(kartenPfad(99, welt())).toEqual([]);
  });
});

describe('map rights', () => {
  it('lets the GM edit everything, a group only its own maps, a preview nothing', () => {
    expect(darfKarteBearbeiten({ gruppeId: null }, SL)).toBe(true);
    expect(darfKarteBearbeiten({ gruppeId: G1 }, SL)).toBe(true);
    expect(darfKarteBearbeiten({ gruppeId: G1 }, spieler(G1))).toBe(true);
    expect(darfKarteBearbeiten({ gruppeId: G1 }, spieler(G2))).toBe(false);
    expect(darfKarteBearbeiten({ gruppeId: null }, spieler(G1))).toBe(false);
    expect(darfKarteBearbeiten({ gruppeId: G1 }, vorschau(G1))).toBe(false);
  });

  it('lets a group hang maps on places it can see', () => {
    const gm = ort(10, 1, { aufgedeckt: [{ gruppeId: G1, label: 'Turm' }] });
    expect(darfUnterkarteAnlegen(gm, spieler(G1))).toBe(true);
    expect(darfUnterkarteAnlegen(gm, spieler(G2))).toBe(false);
    expect(darfUnterkarteAnlegen(gm, vorschau(G1))).toBe(false);
    expect(darfUnterkarteAnlegen(gm, SL)).toBe(true);
    expect(darfUnterkarteAnlegen({ ...gm, geloescht: true }, SL)).toBe(false);
  });

  it('allows the draft flag on GM sub-maps in the full view only', () => {
    expect(darfEntwurfSetzen({ gruppeId: null, ortId: 10 }, SL)).toBe(true);
    expect(darfEntwurfSetzen({ gruppeId: null, ortId: null }, SL)).toBe(false);
    expect(darfEntwurfSetzen({ gruppeId: G1, ortId: 10 }, SL)).toBe(false);
    expect(darfEntwurfSetzen({ gruppeId: null, ortId: 10 }, vorschau(G1))).toBe(false);
    expect(darfEntwurfSetzen({ gruppeId: G1, ortId: 10 }, spieler(G1))).toBe(false);
  });

  it('makes GM maps in the full view and group maps otherwise', () => {
    expect(besitzerNeuerKarte(SL)).toBeNull();
    expect(besitzerNeuerKarte(spieler(G2))).toBe(G2);
  });
});

describe('units', () => {
  it('formats metres below 1 km', () => {
    expect(streckeText(0.85)).toBe('850 m');
    expect(streckeText(0.0004)).toBe('0 m');
    expect(streckeText(12.34)).toBe('12,3 km');
    expect(streckeText(Infinity)).toBe('–');
  });

  it('derives a plan scale from its grid', () => {
    expect(planPxProFeld(40, 30)).toBe(48);
    expect(planPxProFeld(400, 30)).toBe(20); // 8192 / 400
    expect(kmProPxFuerPlan(48)).toBeCloseTo(0.001 / 48, 12);
  });

  it('picks round scale bar steps in m and km', () => {
    // a plan at 1:1 (48 px per metre): ~120 px ≈ 2.5 m → 2 m
    expect(massstabStufe(kmProPxFuerPlan(48), 120).text).toBe('2 m');
    // the world map at zoom -2.5 (0.74 km/px / 0.177)
    const s = massstabStufe(0.74 / Math.pow(2, -2.5), 120);
    expect(s.text).toBe('500 km');
    expect(s.px).toBeCloseTo(500 / (0.74 / Math.pow(2, -2.5)), 6);
  });
});

// ---------------------------------------------------------------------------
// Place plans
// ---------------------------------------------------------------------------

const bild = (slug: string, hidden = false) => ({
  assetSlug: slug,
  modus: 'objekt' as const,
  x: 1,
  y: 1,
  w: 2,
  h: 2,
  rotation: 0,
  opacity: 1,
  z: 0,
  hidden,
});

function szene(p: Partial<SzenenEbene> = {}): SzenenEbene {
  return {
    cols: 10,
    rows: 8,
    seed: 7,
    felder: { '0,0': 'stein', '5,5': 'holz', '9,7': 'wasser-tief' },
    hervorhebungen: { '5,5': '#ff000080' },
    bilder: [bild('offen'), bild('versteckt', true)],
    beschriftungen: [
      { x: 0.5, y: 0.5, text: 'Eingang' },
      { x: 5.2, y: 5.7, text: 'Falle' },
    ],
    ...p,
  };
}

describe('planNachSpeichern', () => {
  const nebel = new Set(['5,5']);

  it('takes everything from the GM, marking labels under fog as secret', () => {
    const p = planNachSpeichern(null, szene(), { istGm: true, nebel });
    expect(p.felder).toEqual(szene().felder);
    expect(p.hervorhebungen).toEqual(szene().hervorhebungen);
    expect(p.bilder.map((b) => b.assetSlug)).toEqual(['offen', 'versteckt']);
    expect(p.beschriftungen).toEqual([
      { x: 0.5, y: 0.5, text: 'Eingang', verborgen: false },
      { x: 5.2, y: 5.7, text: 'Falle', verborgen: true },
    ]);
    expect([p.cols, p.rows, p.seed]).toEqual([10, 8, 7]);
  });

  it('never carries fogged or hidden scene content into a plan through a player', () => {
    const p = planNachSpeichern(null, szene(), { istGm: false, nebel });
    expect(p.felder).toEqual({ '0,0': 'stein', '9,7': 'wasser-tief' });
    expect(p.hervorhebungen).toEqual({});
    expect(p.bilder.map((b) => b.assetSlug)).toEqual(['offen']);
    expect(p.beschriftungen.map((l) => l.text)).toEqual(['Eingang']);
  });

  it('keeps what a player cannot see from the old plan', () => {
    const alt: PlanDaten = {
      cols: 10,
      rows: 8,
      seed: 1,
      felder: { '5,5': 'alt-boden', '1,1': 'wird-geloescht' },
      hervorhebungen: { '5,5': '#00ff0080' },
      bilder: [bild('alt-offen'), bild('alt-versteckt', true)],
      beschriftungen: [
        { x: 5.5, y: 5.5, text: 'Alte Notiz im Nebel', verborgen: false },
        { x: 2, y: 2, text: 'Geheim', verborgen: true },
        { x: 3, y: 3, text: 'Sichtbar, wird ersetzt', verborgen: false },
      ],
    };
    const p = planNachSpeichern(alt, szene(), { istGm: false, nebel });
    // fogged cell: old value; visible cells: the scene (1,1 erased by the player)
    expect(p.felder).toEqual({ '0,0': 'stein', '9,7': 'wasser-tief', '5,5': 'alt-boden' });
    expect(p.hervorhebungen).toEqual({ '5,5': '#00ff0080' });
    // visible images come from the scene, hidden ones stay from the plan
    expect(p.bilder.map((b) => b.assetSlug)).toEqual(['offen', 'alt-versteckt']);
    expect(p.beschriftungen.map((l) => l.text)).toEqual(['Eingang', 'Alte Notiz im Nebel', 'Geheim']);
    expect([p.cols, p.rows, p.seed]).toEqual([10, 8, 7]);
  });

  it('lets the GM overwrite the old plan completely', () => {
    const alt: PlanDaten = { ...planNachSpeichern(null, szene(), { istGm: true, nebel }), felder: { '3,3': 'x' } };
    const p = planNachSpeichern(alt, szene({ felder: {} }), { istGm: true, nebel: new Set() });
    expect(p.felder).toEqual({});
    expect(p.beschriftungen.every((l) => !l.verborgen)).toBe(true);
  });
});

describe('plan output', () => {
  const plan = planNachSpeichern(null, szene(), { istGm: true, nebel: new Set(['5,5']) });

  it('leaves hidden images and secret labels out of the world map view', () => {
    const w = planFuerWeltkarte(plan);
    expect(w.bilder.map((b) => b.assetSlug)).toEqual(['offen']);
    expect(w.beschriftungen.map((l) => l.text)).toEqual(['Eingang']);
    expect(w.felder).toEqual(plan.felder);
    // a copy, not the same objects
    w.felder['0,0'] = 'anders';
    expect(plan.felder['0,0']).toBe('stein');
  });

  it('fogs the cells of secret labels on import, or the whole grid on request', () => {
    expect([...nebelFuerImport(plan, false)]).toEqual(['5,5']);
    const alles = nebelFuerImport(plan, true);
    expect(alles.size).toBe(80);
    expect(alles.has('9,7')).toBe(true);
  });
});
