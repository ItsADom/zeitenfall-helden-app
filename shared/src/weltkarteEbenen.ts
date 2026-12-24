// World map phase 4: drawn layers ("Ebenen") of areas and lines with a legend.
// Pure rules, no I/O, like weltkarte.ts. Concept: docs/concepts/world-map.md,
// "Phase 4" and its "Timelines" section.
//
//  * A layer belongs to one map and holds shapes (area = polygon, line =
//    polyline) in original-image pixels, plus a legend (name + colour). A
//    shape points at one legend entry or none; reassigning it is how "the
//    winner takes over the region" works.
//  * KNOWLEDGE: a group knows a shape not at all (Verborgen), as a bare
//    outline (Umriss: geometry only, no name, no legend entry), or fully
//    (Bekannt).
//  * STATE: every group lives in its own timeline. The shape's own fields are
//    the canon; the group's row (FormZeile) may deviate from it (geometry,
//    name, legend entry) or say the shape doesn't exist in that group's world
//    (`ungueltig`). A shape may also exist in one group's timeline only
//    (`zeitlinieGruppeId`). Fields a row does not set follow the canon.
//  * A layer reaches a group only if one of its shapes does; a legend entry
//    only if a shape the group knows fully points at it (after deviations).
//    An unrevealed beast's name never leaves the server.
//  * A layer may not concern every campaign (`gilt`): a group it doesn't
//    apply to never receives it, whatever its shapes say, and the GM's lens
//    leaves it out. It reveals nothing by itself and changes no shape.
//
// v1: the GM draws. Shapes already carry an owner group (null = GM) like
// places, so group drawing can follow without a migration; a group shape is
// that group's alone (fully known to it, invisible to everyone else, no
// deviations).
import type { BetroffeneGruppen, KartenBetrachter, Punkt } from './weltkarte.js';

// ---------------------------------------------------------------------------
// Catalogs
// ---------------------------------------------------------------------------

export const FORM_ARTEN = ['flaeche', 'linie'] as const;
export type FormArt = (typeof FORM_ARTEN)[number];

/** How much of a shape a group knows. Ordered: index = level. */
export const FORM_STUFEN = ['umriss', 'bekannt'] as const;
export type FormStufe = (typeof FORM_STUFEN)[number];

/** A level a group's row may set explicitly: also down to "not known". */
export const ZEILEN_STUFEN = ['verborgen', ...FORM_STUFEN] as const;
export type ZeilenStufe = (typeof ZEILEN_STUFEN)[number];

export function istFormArt(v: unknown): v is FormArt {
  return typeof v === 'string' && (FORM_ARTEN as readonly string[]).includes(v);
}
export function istFormStufe(v: unknown): v is FormStufe {
  return typeof v === 'string' && (FORM_STUFEN as readonly string[]).includes(v);
}
export function istZeilenStufe(v: unknown): v is ZeilenStufe {
  return typeof v === 'string' && (ZEILEN_STUFEN as readonly string[]).includes(v);
}
/** Legend colours are stored as #rrggbb. */
export function istFarbe(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
}

/** Minimum corners per shape kind. */
export const MIN_PUNKTE: Record<FormArt, number> = { flaeche: 3, linie: 2 };
/** Upper bound per shape, so one request can't store a megabyte of corners. */
export const MAX_PUNKTE = 2000;

const mindestens = (s: FormStufe | null, min: FormStufe) =>
  s !== null && FORM_STUFEN.indexOf(s) >= FORM_STUFEN.indexOf(min);

// ---------------------------------------------------------------------------
// Full data (server side, never sent as is)
// ---------------------------------------------------------------------------

export interface LegendenEintragVoll {
  id: number;
  name: string;
  farbe: string;
  sort: number;
}

/**
 * One group's row on a shape: what it knows (`stufe`) and how its timeline
 * deviates from the canon. Every null field means "as the canon".
 */
export interface FormZeile {
  gruppeId: number;
  /** null = the shape's `fuerAlleStufe` applies. Overrides it either way. */
  stufe: ZeilenStufe | null;
  /** The shape does not exist in this group's timeline. */
  ungueltig: boolean;
  punkte: Punkt[] | null;
  name: string | null;
  /** Cannot say "no entry": null = not deviated (a layer uses e.g. „Herrenlos"). */
  legendeId: number | null;
}

export interface FormVoll {
  id: number;
  art: FormArt;
  /** Canon geometry. */
  punkte: Punkt[];
  /** The region's own name, separate from who holds it. */
  name: string | null;
  legendeId: number | null;
  /** Owner: null = GM shape; a group id = that group's own shape (later). */
  gruppeId: number | null;
  /** GM shape that exists in this group's timeline only (never in the canon). */
  zeitlinieGruppeId: number | null;
  /** Common knowledge: every fixed group knows the shape this well unless its row says otherwise. */
  fuerAlleStufe: FormStufe | null;
  zeilen: FormZeile[];
}

/**
 * Which groups a layer concerns: the default for every group, future ones
 * included, and the groups for which the opposite holds.
 */
export interface EbenenGeltung {
  alle: boolean;
  ausnahmen: number[];
}
export const GILT_FUER_ALLE: Readonly<EbenenGeltung> = { alle: true, ausnahmen: [] };

export interface EbeneVoll {
  id: number;
  name: string;
  sort: number;
  gilt: EbenenGeltung;
  legende: LegendenEintragVoll[];
  formen: FormVoll[];
}

// ---------------------------------------------------------------------------
// Wire types (what a client receives)
// ---------------------------------------------------------------------------

export interface KartenLegendenEintrag {
  id: number;
  name: string;
  farbe: string;
  sort: number;
}

export interface KartenForm {
  id: number;
  art: FormArt;
  /** Players: the geometry in their timeline. GM: the canon. */
  punkte: Punkt[];
  /** How well this viewer knows the shape. The GM's full view: always 'bekannt'. */
  stufe: FormStufe;
  /** null for an outline, or when the shape has no name. */
  name: string | null;
  /** null for an outline, or when the shape has no legend entry. */
  legendeId: number | null;
  /** Set for group shapes only (in a player view: always the viewer's group). */
  gruppeId: number | null;
  bearbeitbar: boolean;
  /** GM view only: the canon's visibility, the timeline-only owner and every group's row. */
  gm?: { fuerAlleStufe: FormStufe | null; zeitlinieGruppeId: number | null; zeilen: FormZeile[] };
}

export interface KartenEbene {
  id: number;
  name: string;
  sort: number;
  /** Only the entries this viewer may know of, in legend order. */
  legende: KartenLegendenEintrag[];
  formen: KartenForm[];
  bearbeitbar: boolean;
  /** GM view only: which groups the layer concerns. */
  gm?: { gilt: EbenenGeltung };
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

const istGmGesamt = (b: KartenBetrachter) => b.istGm && b.gruppeId === null;

/** Does the layer concern group `gruppeId`? */
export function ebeneGilt(g: EbenenGeltung, gruppeId: number): boolean {
  return g.alle !== g.ausnahmen.includes(gruppeId);
}

type FormKern = Pick<FormVoll, 'punkte' | 'name' | 'legendeId' | 'gruppeId' | 'zeitlinieGruppeId' | 'fuerAlleStufe' | 'zeilen'>;

/** A shape as it is in one group's timeline. */
export interface FormInZeitlinie {
  /** How well the group knows it; null = it exists in the group's world, but the group doesn't know it. */
  stufe: FormStufe | null;
  punkte: Punkt[];
  name: string | null;
  legendeId: number | null;
  /** The group's row deviates from the canon (geometry, name or legend entry). */
  abweichend: boolean;
}

/** Does this row deviate from the canon's state? (Knowledge, `stufe`, is not a deviation.) */
export function zeileWeichtAb(z: FormZeile): boolean {
  return z.ungueltig || z.punkte !== null || z.name !== null || z.legendeId !== null;
}

/**
 * The shape in group `gruppeId`'s timeline: its effective geometry, name and
 * legend entry, and how well the group knows it. null = the shape is not
 * part of that group's world at all (another group's shape, another
 * timeline's shape, or marked `ungueltig` for this group).
 */
export function formInZeitlinie(f: FormKern, gruppeId: number): FormInZeitlinie | null {
  if (f.gruppeId !== null) {
    if (f.gruppeId !== gruppeId) return null;
    return { stufe: 'bekannt', punkte: f.punkte, name: f.name, legendeId: f.legendeId, abweichend: false };
  }
  if (f.zeitlinieGruppeId !== null && f.zeitlinieGruppeId !== gruppeId) return null;
  const z = f.zeilen.find((x) => x.gruppeId === gruppeId);
  if (z?.ungueltig) return null;
  const grund: FormStufe | null = f.zeitlinieGruppeId !== null ? 'bekannt' : f.fuerAlleStufe;
  const stufe = z?.stufe == null ? grund : z.stufe === 'verborgen' ? null : z.stufe;
  return {
    stufe,
    punkte: z?.punkte ?? f.punkte,
    name: z?.name ?? f.name,
    legendeId: z?.legendeId ?? f.legendeId,
    abweichend: z ? zeileWeichtAb(z) : false,
  };
}

/** How well group `gruppeId` knows this shape; null = not at all. */
export function formStufe(f: FormKern, gruppeId: number): FormStufe | null {
  return formInZeitlinie(f, gruppeId)?.stufe ?? null;
}

/** Layers and legends are the GM's (v1); a preview is read-only. */
export function darfEbeneBearbeiten(b: KartenBetrachter): boolean {
  return istGmGesamt(b);
}

/** May this viewer change or delete the shape? A group shape: its own group (later). */
export function darfFormBearbeiten(f: Pick<FormVoll, 'gruppeId'>, b: KartenBetrachter): boolean {
  if (istGmGesamt(b)) return true;
  if (b.istGm || b.gruppeId === null) return false;
  return f.gruppeId === b.gruppeId;
}

const kopiePunkte = (p: readonly Punkt[]): Punkt[] => p.map((q) => ({ x: q.x, y: q.y }));

const kopieZeile = (z: FormZeile): FormZeile => ({
  gruppeId: z.gruppeId,
  stufe: z.stufe,
  ungueltig: z.ungueltig,
  punkte: z.punkte ? kopiePunkte(z.punkte) : null,
  name: z.name,
  legendeId: z.legendeId,
});

const nachSort = <T extends { sort: number; id: number }>(a: T, b: T) => a.sort - b.sort || a.id - b.id;

const kopieLegende = (l: LegendenEintragVoll): KartenLegendenEintrag => ({ id: l.id, name: l.name, farbe: l.farbe, sort: l.sort });

/**
 * Reduces a map's layers to exactly what one viewer may receive. Objects are
 * built field by field, never spread, so a field added to the full types
 * later cannot leak by accident (same rule as fuerBetrachter). A player gets
 * their timeline's state only: never the canon where it deviates, never
 * another group's row.
 */
export function ebenenFuerBetrachter(ebenen: EbeneVoll[], b: KartenBetrachter): KartenEbene[] {
  const sortiert = [...ebenen].sort(nachSort);
  if (istGmGesamt(b)) {
    return sortiert.map((e) => ({
      id: e.id,
      name: e.name,
      sort: e.sort,
      legende: [...e.legende].sort(nachSort).map(kopieLegende),
      formen: e.formen.map((f) => ({
        id: f.id,
        art: f.art,
        punkte: kopiePunkte(f.punkte),
        stufe: 'bekannt' as const,
        name: f.name,
        legendeId: f.legendeId,
        gruppeId: f.gruppeId,
        bearbeitbar: true,
        gm: { fuerAlleStufe: f.fuerAlleStufe, zeitlinieGruppeId: f.zeitlinieGruppeId, zeilen: f.zeilen.map(kopieZeile) },
      })),
      bearbeitbar: true,
      gm: { gilt: { alle: e.gilt.alle, ausnahmen: [...e.gilt.ausnahmen] } },
    }));
  }
  const g = b.gruppeId;
  if (g === null) return [];
  const ergebnis: KartenEbene[] = [];
  for (const e of sortiert) {
    if (!ebeneGilt(e.gilt, g)) continue;
    const formen: KartenForm[] = [];
    for (const f of e.formen) {
      const v = formInZeitlinie(f, g);
      if (!v || v.stufe === null) continue;
      const voll = v.stufe === 'bekannt';
      formen.push({
        id: f.id,
        art: f.art,
        punkte: kopiePunkte(v.punkte),
        stufe: v.stufe,
        name: voll ? v.name : null,
        legendeId: voll ? v.legendeId : null,
        gruppeId: f.gruppeId === g ? g : null,
        bearbeitbar: darfFormBearbeiten(f, b),
      });
    }
    if (!formen.length) continue;
    const genutzt = new Set(formen.map((f) => f.legendeId).filter((id): id is number => id !== null));
    ergebnis.push({
      id: e.id,
      name: e.name,
      sort: e.sort,
      legende: [...e.legende].sort(nachSort).filter((l) => genutzt.has(l.id)).map(kopieLegende),
      formen,
      bearbeitbar: false,
    });
  }
  return ergebnis;
}

// ---------------------------------------------------------------------------
// GM lens ("Gruppe im Blick") = the timeline switch
// ---------------------------------------------------------------------------
//
// The GM always holds the full payload. Without a lens the GM sees the canon;
// with a lens on group A, exactly A's world: A's deviations applied, shapes
// of other timelines and shapes `ungueltig` for A left out, shapes A doesn't
// know (yet) marked for dimming. These read the GM-only `gm` fields and go
// through formInZeitlinie, so the lens shows exactly what A receives (pinned
// by a test).

const kernAusGm = (f: KartenForm): FormKern | null =>
  f.gm
    ? {
        punkte: f.punkte,
        name: f.name,
        legendeId: f.legendeId,
        gruppeId: f.gruppeId,
        zeitlinieGruppeId: f.gm.zeitlinieGruppeId,
        fuerAlleStufe: f.gm.fuerAlleStufe,
        zeilen: f.gm.zeilen,
      }
    : null;

/** The shape in group `gruppeId`'s timeline, from the GM's full payload. Player payloads: null. */
export function formInZeitlinieFuer(f: KartenForm, gruppeId: number): FormInZeitlinie | null {
  const k = kernAusGm(f);
  return k ? formInZeitlinie(k, gruppeId) : null;
}

/** How well group `gruppeId` knows a shape, from the GM's full payload. Player payloads: null. */
export function formStufeFuer(f: KartenForm, gruppeId: number): FormStufe | null {
  return formInZeitlinieFuer(f, gruppeId)?.stufe ?? null;
}

/** The layers the GM's lens shows: all without a lens, else those that concern the group. Player payloads pass through. */
export function ebenenImBlick(ebenen: KartenEbene[], gruppeId: number | null): KartenEbene[] {
  return gruppeId === null ? ebenen : ebenen.filter((e) => !e.gm || ebeneGilt(e.gm.gilt, gruppeId));
}

/** The shapes group `gruppeId` sees as soon as the layer concerns it (whether or not it does now). GM payload only. */
export function sichtbareFormenFuer(e: KartenEbene, gruppeId: number): KartenForm[] {
  return e.formen.filter((f) => formStufeFuer(f, gruppeId) !== null);
}

/** A shape as the GM sees it in the timeline being shown. */
export interface ZeitlinienForm {
  form: KartenForm;
  punkte: Punkt[];
  name: string | null;
  legendeId: number | null;
  /** Lens on: how well the group knows it (null = dim it). Canon view: always 'bekannt'. */
  stufe: FormStufe | null;
  /** Lens on: deviates in this timeline. Canon view: the groups whose timelines deviate. */
  abweichend: boolean;
  abweichendFuer: number[];
}

/**
 * The shapes of one layer in the timeline the GM is looking at: `gruppeId`
 * null = the canon (timeline-only shapes left out), otherwise that group's
 * world. Linked corners (snapping, dragging) work on these geometries, so a
 * border moved under A's lens moves on both sides for A only.
 */
export function formenDerZeitlinie(e: KartenEbene, gruppeId: number | null): ZeitlinienForm[] {
  const ergebnis: ZeitlinienForm[] = [];
  for (const f of e.formen) {
    if (!f.gm) continue;
    if (gruppeId === null) {
      if (f.gm.zeitlinieGruppeId !== null) continue;
      ergebnis.push({
        form: f,
        punkte: f.punkte,
        name: f.name,
        legendeId: f.legendeId,
        stufe: 'bekannt',
        abweichend: false,
        abweichendFuer: f.gm.zeilen.filter(zeileWeichtAb).map((z) => z.gruppeId),
      });
      continue;
    }
    const v = formInZeitlinieFuer(f, gruppeId);
    if (!v) continue;
    ergebnis.push({
      form: f,
      punkte: v.punkte,
      name: v.name,
      legendeId: v.legendeId,
      stufe: v.stufe,
      abweichend: v.abweichend,
      abweichendFuer: v.abweichend ? [gruppeId] : [],
    });
  }
  return ergebnis;
}

// ---------------------------------------------------------------------------
// Live updates: who has to refetch
// ---------------------------------------------------------------------------
//
// Over-pinging is harmless (a ping carries no content), missing a group is
// not: these may name a group too many, never one too few.

function vereinige(a: BetroffeneGruppen, b: BetroffeneGruppen): BetroffeneGruppen {
  if (a === 'alle' || b === 'alle') return 'alle';
  return new Set([...a, ...b]);
}

/** Groups that receive this shape at least at level `min`. */
export function gruppenDieFormSehen(f: FormVoll | undefined, min: FormStufe = 'umriss'): BetroffeneGruppen {
  if (!f) return new Set();
  const eigen = f.gruppeId ?? f.zeitlinieGruppeId;
  if (eigen !== null) return mindestens(formStufe(f, eigen), min) ? new Set([eigen]) : new Set();
  if (mindestens(f.fuerAlleStufe, min)) return 'alle';
  return new Set(f.zeilen.filter((z) => mindestens(formStufe(f, z.gruppeId), min)).map((z) => z.gruppeId));
}

/**
 * Groups that receive the layer at all (name, order). Ignores `gilt`, so it may
 * name groups the layer doesn't concern: that way a change of `gilt` itself
 * reaches the group that gains or loses the layer.
 */
export function gruppenDieEbeneSehen(e: EbeneVoll | undefined): BetroffeneGruppen {
  if (!e) return new Set();
  return e.formen.reduce<BetroffeneGruppen>((acc, f) => vereinige(acc, gruppenDieFormSehen(f)), new Set());
}

/** Groups that receive legend entry `legendeId` (they know a shape pointing at it fully, in their timeline). */
export function gruppenDieLegendeSehen(e: EbeneVoll | undefined, legendeId: number): BetroffeneGruppen {
  if (!e) return new Set();
  let acc: BetroffeneGruppen = new Set();
  const pruefe = (f: FormVoll, g: number) => {
    const v = formInZeitlinie(f, g);
    if (v?.stufe === 'bekannt' && v.legendeId === legendeId) acc = vereinige(acc, new Set([g]));
  };
  for (const f of e.formen) {
    const eigen = f.gruppeId ?? f.zeitlinieGruppeId;
    if (eigen !== null) {
      pruefe(f, eigen);
      continue;
    }
    if (f.legendeId === legendeId && f.fuerAlleStufe === 'bekannt') acc = 'alle';
    for (const z of f.zeilen) pruefe(f, z.gruppeId);
  }
  return acc;
}

/**
 * Groups whose view of a layer may have changed between `vorher` and
 * `nachher` (either may be missing). Coarse on purpose: any group that
 * received the layer before or after refetches. That covers shapes moved
 * together (linked corners), a reassigned legend entry and lost sight alike.
 */
export function betroffeneGruppenEbene(vorher: EbeneVoll | undefined, nachher: EbeneVoll | undefined): BetroffeneGruppen {
  return vereinige(gruppenDieEbeneSehen(vorher), gruppenDieEbeneSehen(nachher));
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/**
 * Whether `punkte` is a storable shape of kind `art` on a map of the given
 * size: enough corners, not too many, finite and inside the image.
 */
export function formPunkteGueltig(art: FormArt, punkte: unknown, breite: number, hoehe: number): punkte is Punkt[] {
  if (!Array.isArray(punkte)) return false;
  if (punkte.length < MIN_PUNKTE[art] || punkte.length > MAX_PUNKTE) return false;
  return punkte.every(
    (p) =>
      p !== null &&
      typeof p === 'object' &&
      Number.isFinite((p as Punkt).x) &&
      Number.isFinite((p as Punkt).y) &&
      (p as Punkt).x >= 0 &&
      (p as Punkt).y >= 0 &&
      (p as Punkt).x <= breite &&
      (p as Punkt).y <= hoehe,
  );
}

function orientierung(a: Punkt, b: Punkt, c: Punkt): number {
  const v = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function aufStrecke(a: Punkt, p: Punkt, b: Punkt): boolean {
  return p.x <= Math.max(a.x, b.x) && p.x >= Math.min(a.x, b.x) && p.y <= Math.max(a.y, b.y) && p.y >= Math.min(a.y, b.y);
}

function streckenSchneiden(p1: Punkt, q1: Punkt, p2: Punkt, q2: Punkt): boolean {
  const o1 = orientierung(p1, q1, p2);
  const o2 = orientierung(p1, q1, q2);
  const o3 = orientierung(p2, q2, p1);
  const o4 = orientierung(p2, q2, q1);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && aufStrecke(p1, p2, q1)) return true;
  if (o2 === 0 && aufStrecke(p1, q2, q1)) return true;
  if (o3 === 0 && aufStrecke(p2, p1, q2)) return true;
  if (o4 === 0 && aufStrecke(p2, q1, q2)) return true;
  return false;
}

/**
 * Does the closed ring `punkte` cross itself? Edges that share a corner
 * (neighbours, and first/last) are not compared with each other. O(n²),
 * fine for hand-drawn shapes.
 */
export function flaecheKreuztSich(punkte: readonly Punkt[]): boolean {
  const n = punkte.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a1 = punkte[i];
    const a2 = punkte[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // edge n-1 shares corner 0 with edge 0
      if (streckenSchneiden(a1, a2, punkte[j], punkte[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** Signed distance from `p` to the ring's border: positive inside, negative outside. */
function abstandZumRand(p: Punkt, ring: readonly Punkt[]): number {
  let innen = false;
  let minQ = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) innen = !innen;
    minQ = Math.min(minQ, abstandZurStreckeQ(p, a, b));
  }
  return (innen ? 1 : -1) * Math.sqrt(minQ);
}

function abstandZurStreckeQ(p: Punkt, a: Punkt, b: Punkt): number {
  let x = a.x;
  let y = a.y;
  let dx = b.x - x;
  let dy = b.y - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b.x;
      y = b.y;
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p.x - x;
  dy = p.y - y;
  return dx * dx + dy * dy;
}

/**
 * Where an area's label goes: the pole of inaccessibility (the inside point
 * farthest from the border), so it stays inside concave shapes where a
 * centroid would not. Quadtree search after Mapbox's polylabel; `genauigkeit`
 * in map pixels.
 */
export function labelPunkt(ring: readonly Punkt[], genauigkeit = 1): Punkt {
  if (!ring.length) return { x: 0, y: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of ring) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const breite = maxX - minX;
  const hoehe = maxY - minY;
  const zelle = Math.min(breite, hoehe);
  if (zelle === 0) return { x: minX, y: minY };

  interface Zelle {
    x: number;
    y: number;
    h: number;
    d: number;
    max: number;
  }
  const neu = (x: number, y: number, h: number): Zelle => {
    const d = abstandZumRand({ x, y }, ring);
    return { x, y, h, d, max: d + h * Math.SQRT2 };
  };

  // Start with the centroid (often good already) and the bounding-box centre.
  let flaeche = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    const f = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * f;
    cy += (a.y + b.y) * f;
    flaeche += f * 3;
  }
  let beste = flaeche === 0 ? neu(ring[0].x, ring[0].y, 0) : neu(cx / flaeche, cy / flaeche, 0);
  const mitte = neu(minX + breite / 2, minY + hoehe / 2, 0);
  if (mitte.d > beste.d) beste = mitte;

  const offen: Zelle[] = [];
  const h = zelle / 2;
  for (let x = minX; x < maxX; x += zelle) {
    for (let y = minY; y < maxY; y += zelle) offen.push(neu(x + h, y + h, h));
  }
  // Highest potential first. A sorted array is plenty for hand-drawn shapes;
  // the iteration cap guards against pathological input.
  for (let runde = 0; offen.length && runde < 10000; runde++) {
    offen.sort((a, b) => a.max - b.max);
    const z = offen.pop()!;
    if (z.d > beste.d) beste = z;
    if (z.max - beste.d <= genauigkeit) continue;
    const k = z.h / 2;
    offen.push(neu(z.x - k, z.y - k, k), neu(z.x + k, z.y - k, k), neu(z.x - k, z.y + k, k), neu(z.x + k, z.y + k, k));
  }
  return { x: beste.x, y: beste.y };
}
