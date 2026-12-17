// Editing geometry for drawn layers (phase 4, step 5): snapping, linked
// corners, inserting and removing corners, picking a shape under a click.
// Pure functions on plain point lists, shared so the rules are tested once.
// Concept: docs/concepts/world-map.md, "Drawing and editing".
//
// Linked = identical coordinates. Points are stored rounded to 1/100 map
// pixel (the server rounds on write), so everything here compares and
// produces rounded points; a corner the client computes (an edge projection)
// equals the one the server stores, and the next drag still finds the link.
//
// All functions work on the geometry of ONE timeline (the GM's lens picks it
// via formenDerZeitlinie): a border moved under A's lens moves for A only.
import type { Punkt } from './weltkarte.js';
import { MIN_PUNKTE } from './weltkarteEbenen.js';
import type { FormArt } from './weltkarteEbenen.js';

/** A shape as far as geometry is concerned. */
export interface GeoForm {
  id: number;
  art: FormArt;
  punkte: readonly Punkt[];
}

/** One corner of one shape. */
export interface EckenRef {
  formId: number;
  index: number;
}

const rundeZahl = (v: number) => Math.round(v * 100) / 100;
/** A point as the server stores it (1/100 map pixel). */
export const rundePunkt = (p: Punkt): Punkt => ({ x: rundeZahl(p.x), y: rundeZahl(p.y) });
/** Same corner after rounding (the definition of "linked"). */
export const gleicherPunkt = (a: Punkt, b: Punkt) => rundeZahl(a.x) === rundeZahl(b.x) && rundeZahl(a.y) === rundeZahl(b.y);

/** Every corner of `formen` at exactly `p`: the corners linked to it. */
export function eckenBei(formen: readonly GeoForm[], p: Punkt): EckenRef[] {
  const refs: EckenRef[] = [];
  for (const f of formen) f.punkte.forEach((q, index) => gleicherPunkt(q, p) && refs.push({ formId: f.id, index }));
  return refs;
}

/** The edges of a shape as index pairs (an area's closing edge included). */
function kanten(f: GeoForm): [number, number][] {
  const n = f.punkte.length;
  const k: [number, number][] = [];
  for (let i = 0; i < n - 1; i++) k.push([i, i + 1]);
  if (f.art === 'flaeche' && n > 2) k.push([n - 1, 0]);
  return k;
}

/** The point of segment a–b nearest to `p`, and its squared distance. */
function lotpunkt(p: Punkt, a: Punkt, b: Punkt): { punkt: Punkt; q: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = dx * dx + dy * dy;
  const t = l === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
  const punkt = { x: a.x + dx * t, y: a.y + dy * t };
  return { punkt, q: (p.x - punkt.x) ** 2 + (p.y - punkt.y) ** 2 };
}

/**
 * Where a placed or dropped corner snaps to: the nearest corner within
 * `radius` (map pixels), else the nearest point on an edge within `radius`
 * (`formId` / `nach`: the corner then gets inserted after index `nach` of
 * that shape, so the two stay linked). `bewegt`: the corners being dragged;
 * they and the edges they move are ignored. null = nothing near.
 */
export type Einrasten =
  | { art: 'ecke'; punkt: Punkt }
  | { art: 'kante'; punkt: Punkt; formId: number; nach: number };

export function rasteEin(p: Punkt, formen: readonly GeoForm[], radius: number, bewegt: readonly EckenRef[] = []): Einrasten | null {
  const istBewegt = (formId: number, index: number) => bewegt.some((r) => r.formId === formId && r.index === index);
  const r2 = radius * radius;
  let beste: { punkt: Punkt; q: number } | null = null;
  for (const f of formen) {
    f.punkte.forEach((q, i) => {
      if (istBewegt(f.id, i)) return;
      const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
      if (d <= r2 && (!beste || d < beste.q)) beste = { punkt: q, q: d };
    });
  }
  if (beste) return { art: 'ecke', punkt: rundePunkt((beste as { punkt: Punkt }).punkt) };
  let kante: { punkt: Punkt; q: number; formId: number; nach: number } | null = null;
  for (const f of formen) {
    for (const [i, j] of kanten(f)) {
      if (istBewegt(f.id, i) || istBewegt(f.id, j)) continue;
      const l = lotpunkt(p, f.punkte[i], f.punkte[j]);
      if (l.q <= r2 && (!kante || l.q < kante.q)) kante = { ...l, formId: f.id, nach: i };
    }
  }
  if (!kante) return null;
  const k = kante as { punkt: Punkt; formId: number; nach: number };
  return { art: 'kante', punkt: rundePunkt(k.punkt), formId: k.formId, nach: k.nach };
}

/** Removes consecutive duplicate corners (also across an area's closing edge). */
function ohneDoppelte(art: FormArt, punkte: Punkt[]): Punkt[] {
  const r = punkte.filter((p, i) => i === 0 || !gleicherPunkt(p, punkte[i - 1]));
  if (art === 'flaeche') while (r.length > 1 && gleicherPunkt(r[0], r[r.length - 1])) r.pop();
  return r;
}

/** A point lies on an edge (rounding tolerance) without being one of its ends. */
const KANTEN_EPS = 0.05;

/**
 * Links `punkte` (corners just placed or dropped) into neighbouring shapes:
 * every shape (other than `ausser`) with an edge through such a point and no
 * corner there gets the point inserted on that edge. Returns the changed
 * shapes' new point lists. This is what keeps an edge snap linked, both while
 * drawing and when dragging.
 */
export function kantenVerknuepfen(formen: readonly GeoForm[], punkte: readonly Punkt[], ausser: ReadonlySet<number>): Map<number, Punkt[]> {
  const neu = new Map<number, Punkt[]>();
  for (const f of formen) {
    if (ausser.has(f.id)) continue;
    let liste = [...f.punkte];
    for (const p of punkte) {
      if (liste.some((q) => gleicherPunkt(q, p))) continue;
      const g: GeoForm = { id: f.id, art: f.art, punkte: liste };
      const k = kanten(g).find(([i, j]) => lotpunkt(p, liste[i], liste[j]).q <= KANTEN_EPS * KANTEN_EPS);
      if (!k) continue;
      liste = [...liste.slice(0, k[0] + 1), rundePunkt(p), ...liste.slice(k[0] + 1)];
    }
    if (liste.length !== f.punkte.length) neu.set(f.id, liste);
  }
  return neu;
}

/**
 * Moves the corners `refs` to `nach`. A corner that lands on its own shape's
 * neighbour corner merges with it. Returns the changed shapes, or a text when
 * a shape would fall below its minimum of corners.
 */
export function verschiebeEcken(formen: readonly GeoForm[], refs: readonly EckenRef[], nach: Punkt): Map<number, Punkt[]> | string {
  const ziel = rundePunkt(nach);
  const neu = new Map<number, Punkt[]>();
  for (const f of formen) {
    const meine = refs.filter((r) => r.formId === f.id);
    if (!meine.length) continue;
    const liste = f.punkte.map((p, i) => (meine.some((r) => r.index === i) ? ziel : p));
    const bereinigt = ohneDoppelte(f.art, liste);
    if (bereinigt.length < MIN_PUNKTE[f.art]) return zuWenig(f.art);
    neu.set(f.id, bereinigt);
  }
  return neu;
}

const zuWenig = (art: FormArt) =>
  art === 'flaeche' ? 'Eine Fläche braucht mindestens drei Punkte.' : 'Eine Linie braucht mindestens zwei Punkte.';

/** Inserts `p` after corner `nach` (a midpoint handle dragged out). */
export function eckeEinfuegen(punkte: readonly Punkt[], nach: number, p: Punkt): Punkt[] {
  return [...punkte.slice(0, nach + 1), rundePunkt(p), ...punkte.slice(nach + 1)];
}

/** Removes corner `index`; a text when the shape would fall below its minimum. */
export function eckeEntfernen(art: FormArt, punkte: readonly Punkt[], index: number): Punkt[] | string {
  if (punkte.length - 1 < MIN_PUNKTE[art]) return zuWenig(art);
  return punkte.filter((_, i) => i !== index);
}

function innen(p: Punkt, ring: readonly Punkt[]): boolean {
  let drin = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) drin = !drin;
  }
  return drin;
}

function flaecheninhalt(ring: readonly Punkt[]): number {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  return Math.abs(s) / 2;
}

/**
 * The shapes a click at `p` hits, best first: lines within `toleranz` (map
 * pixels) by distance, then areas containing `p`, smallest first. Regions
 * overlap (a shroud over several beast territories), so a smallest-first
 * order plus cycling through repeated clicks reaches every one of them.
 */
export function trefferTest(p: Punkt, formen: readonly GeoForm[], toleranz: number): number[] {
  const linien: { id: number; q: number }[] = [];
  const flaechen: { id: number; a: number }[] = [];
  for (const f of formen) {
    if (f.art === 'linie') {
      let q = Infinity;
      for (const [i, j] of kanten(f)) q = Math.min(q, lotpunkt(p, f.punkte[i], f.punkte[j]).q);
      if (q <= toleranz * toleranz) linien.push({ id: f.id, q });
    } else if (innen(p, f.punkte)) {
      flaechen.push({ id: f.id, a: flaecheninhalt(f.punkte) });
    }
  }
  return [...linien.sort((a, b) => a.q - b.q).map((l) => l.id), ...flaechen.sort((a, b) => a.a - b.a).map((f) => f.id)];
}

/** The next shape to select at a spot: the first hit, or the one after the current selection (cycling). */
export function naechsterTreffer(treffer: readonly number[], gewaehlt: number | null): number | null {
  if (!treffer.length) return null;
  const i = gewaehlt === null ? -1 : treffer.indexOf(gewaehlt);
  return treffer[(i + 1) % treffer.length];
}
