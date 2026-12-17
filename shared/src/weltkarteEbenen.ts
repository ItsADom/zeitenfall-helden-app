// World map phase 4: drawn layers ("Ebenen") of areas and lines with a legend.
// Pure rules, no I/O, like weltkarte.ts. Concept: docs/concepts/world-map.md,
// "Phase 4".
//
//  * A layer belongs to one map and holds shapes (area = polygon, line =
//    polyline) in original-image pixels, plus a legend (name + colour). A
//    shape points at one legend entry or none; reassigning it is how "the
//    winner takes over the region" works.
//  * A shape is known to a group at one of three levels: not at all
//    (Verborgen), as a bare outline (Umriss: geometry only, no name, no
//    legend entry), or fully (Bekannt).
//  * A layer reaches a group only if one of its shapes does; a legend entry
//    only if a shape the group knows fully points at it. An unrevealed
//    beast's name never leaves the server.
//
// v1: the GM draws. Shapes already carry an owner group (null = GM) like
// places, so group drawing can follow without a migration; the rules below
// treat a group shape like a group place (its group sees it fully, nobody
// else sees it at all).
import type { BetroffeneGruppen, KartenBetrachter, Punkt } from './weltkarte.js';

// ---------------------------------------------------------------------------
// Catalogs
// ---------------------------------------------------------------------------

export const FORM_ARTEN = ['flaeche', 'linie'] as const;
export type FormArt = (typeof FORM_ARTEN)[number];

/** How much of a shape a group knows. Ordered: index = level. */
export const FORM_STUFEN = ['umriss', 'bekannt'] as const;
export type FormStufe = (typeof FORM_STUFEN)[number];

export function istFormArt(v: unknown): v is FormArt {
  return typeof v === 'string' && (FORM_ARTEN as readonly string[]).includes(v);
}
export function istFormStufe(v: unknown): v is FormStufe {
  return typeof v === 'string' && (FORM_STUFEN as readonly string[]).includes(v);
}
/** Legend colours are stored as #rrggbb. */
export function istFarbe(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
}

/** Minimum corners per shape kind. */
export const MIN_PUNKTE: Record<FormArt, number> = { flaeche: 3, linie: 2 };
/** Upper bound per shape, so one request can't store a megabyte of corners. */
export const MAX_PUNKTE = 2000;

/** The higher of two levels; null = not known. */
function hoeher(a: FormStufe | null, b: FormStufe | null): FormStufe | null {
  if (a === null) return b;
  if (b === null) return a;
  return FORM_STUFEN.indexOf(a) >= FORM_STUFEN.indexOf(b) ? a : b;
}

// ---------------------------------------------------------------------------
// Full data (server side, never sent as is)
// ---------------------------------------------------------------------------

export interface LegendenEintragVoll {
  id: number;
  name: string;
  farbe: string;
  sort: number;
}

export interface FormVoll {
  id: number;
  art: FormArt;
  punkte: Punkt[];
  /** The shape's own name (the region), separate from who holds it. */
  name: string | null;
  legendeId: number | null;
  /** Owner: null = GM shape; a group id = that group's own shape (later). */
  gruppeId: number | null;
  /** Common knowledge: every fixed group knows the shape at least this well. */
  fuerAlleStufe: FormStufe | null;
  /** GM reveals per group. */
  aufgedeckt: { gruppeId: number; stufe: FormStufe }[];
}

export interface EbeneVoll {
  id: number;
  name: string;
  sort: number;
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
  /** GM view only. */
  gm?: { fuerAlleStufe: FormStufe | null; aufgedeckt: { gruppeId: number; stufe: FormStufe }[] };
}

export interface KartenEbene {
  id: number;
  name: string;
  sort: number;
  /** Only the entries this viewer may know of, in legend order. */
  legende: KartenLegendenEintrag[];
  formen: KartenForm[];
  bearbeitbar: boolean;
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

const istGmGesamt = (b: KartenBetrachter) => b.istGm && b.gruppeId === null;

/** How well group `gruppeId` knows this shape; null = not at all. */
export function formStufe(
  f: Pick<FormVoll, 'gruppeId' | 'fuerAlleStufe' | 'aufgedeckt'>,
  gruppeId: number,
): FormStufe | null {
  if (f.gruppeId !== null) return f.gruppeId === gruppeId ? 'bekannt' : null;
  const reveal = f.aufgedeckt.find((a) => a.gruppeId === gruppeId)?.stufe ?? null;
  return hoeher(f.fuerAlleStufe, reveal);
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

const nachSort = <T extends { sort: number; id: number }>(a: T, b: T) => a.sort - b.sort || a.id - b.id;

/**
 * Reduces a map's layers to exactly what one viewer may receive. Objects are
 * built field by field, never spread, so a field added to the full types
 * later cannot leak by accident (same rule as fuerBetrachter).
 */
export function ebenenFuerBetrachter(ebenen: EbeneVoll[], b: KartenBetrachter): KartenEbene[] {
  const sortiert = [...ebenen].sort(nachSort);
  if (istGmGesamt(b)) {
    return sortiert.map((e) => ({
      id: e.id,
      name: e.name,
      sort: e.sort,
      legende: [...e.legende].sort(nachSort).map((l) => ({ id: l.id, name: l.name, farbe: l.farbe, sort: l.sort })),
      formen: e.formen.map((f) => ({
        id: f.id,
        art: f.art,
        punkte: kopiePunkte(f.punkte),
        stufe: 'bekannt' as const,
        name: f.name,
        legendeId: f.legendeId,
        gruppeId: f.gruppeId,
        bearbeitbar: true,
        gm: {
          fuerAlleStufe: f.fuerAlleStufe,
          aufgedeckt: f.aufgedeckt.map((a) => ({ gruppeId: a.gruppeId, stufe: a.stufe })),
        },
      })),
      bearbeitbar: true,
    }));
  }
  const g = b.gruppeId;
  if (g === null) return [];
  const ergebnis: KartenEbene[] = [];
  for (const e of sortiert) {
    const formen: KartenForm[] = [];
    for (const f of e.formen) {
      const stufe = formStufe(f, g);
      if (stufe === null) continue;
      const voll = stufe === 'bekannt';
      formen.push({
        id: f.id,
        art: f.art,
        punkte: kopiePunkte(f.punkte),
        stufe,
        name: voll ? f.name : null,
        legendeId: voll ? f.legendeId : null,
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
      legende: [...e.legende]
        .sort(nachSort)
        .filter((l) => genutzt.has(l.id))
        .map((l) => ({ id: l.id, name: l.name, farbe: l.farbe, sort: l.sort })),
      formen,
      bearbeitbar: false,
    });
  }
  return ergebnis;
}

// ---------------------------------------------------------------------------
// GM lens ("Gruppe im Blick")
// ---------------------------------------------------------------------------

/** How well group `gruppeId` knows a shape, from the GM's full payload. Player payloads: null. */
export function formStufeFuer(f: KartenForm, gruppeId: number): FormStufe | null {
  if (!f.gm) return null;
  return formStufe({ gruppeId: f.gruppeId, fuerAlleStufe: f.gm.fuerAlleStufe, aufgedeckt: f.gm.aufgedeckt }, gruppeId);
}

// ---------------------------------------------------------------------------
// Live updates: who has to refetch
// ---------------------------------------------------------------------------

function vereinige(a: BetroffeneGruppen, b: BetroffeneGruppen): BetroffeneGruppen {
  if (a === 'alle' || b === 'alle') return 'alle';
  return new Set([...a, ...b]);
}

/** Groups that know this shape at least at level `mindestens`. */
export function gruppenDieFormSehen(f: FormVoll | undefined, mindestens: FormStufe = 'umriss'): BetroffeneGruppen {
  if (!f) return new Set();
  if (f.gruppeId !== null) return new Set([f.gruppeId]);
  const reicht = (s: FormStufe | null) => s !== null && FORM_STUFEN.indexOf(s) >= FORM_STUFEN.indexOf(mindestens);
  if (reicht(f.fuerAlleStufe)) return 'alle';
  return new Set(f.aufgedeckt.filter((a) => reicht(a.stufe)).map((a) => a.gruppeId));
}

/** Groups that receive the layer at all (name, order). */
export function gruppenDieEbeneSehen(e: EbeneVoll | undefined): BetroffeneGruppen {
  if (!e) return new Set();
  return e.formen.reduce<BetroffeneGruppen>((acc, f) => vereinige(acc, gruppenDieFormSehen(f)), new Set());
}

/** Groups that receive legend entry `legendeId` (they know a shape pointing at it fully). */
export function gruppenDieLegendeSehen(e: EbeneVoll | undefined, legendeId: number): BetroffeneGruppen {
  if (!e) return new Set();
  return e.formen
    .filter((f) => f.legendeId === legendeId)
    .reduce<BetroffeneGruppen>((acc, f) => vereinige(acc, gruppenDieFormSehen(f, 'bekannt')), new Set());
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
