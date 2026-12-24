// World map phase 2: sub-maps and place plans. Pure rules, no I/O, like
// weltkarte.ts. Concept: docs/concepts/world-map.md, "Phase 2".
//
//  * Sub-maps hang on a place, any depth. A map is visible exactly when the
//    place it hangs on is visible to the viewer's group, all the way up.
//  * A group may own a sub-map (shared notebook, like its places); a GM map
//    may be a draft (GM only while it is prepared).
//  * A place plan ("Ortsplan") is a VTT scene's map layer kept at a place.
import { cellKey, overlayCell } from './board.js';
import type { KartenBetrachter, KartenOrtVoll } from './weltkarte.js';
import { ortSichtbar } from './weltkarte.js';

// ---------------------------------------------------------------------------
// The map tree
// ---------------------------------------------------------------------------

export type KartenArt = 'bild' | 'plan';

/** A map with just what the visibility rules need. */
export interface KarteKnoten {
  id: number;
  /** The place it hangs on; null = top-level map (the world map). */
  ortId: number | null;
  /** Owner group; null = GM map. */
  gruppeId: number | null;
  /** GM maps only: hidden from every group while true. */
  entwurf: boolean;
  geloescht: boolean;
}

/** A place with just what the visibility rules need. */
export type OrtKnoten = Pick<KartenOrtVoll, 'id' | 'gruppeId' | 'fuerAlle' | 'aufgedeckt'> & {
  mapId: number;
  geloescht: boolean;
};

export interface KartenBaum {
  karten: ReadonlyMap<number, KarteKnoten>;
  orte: ReadonlyMap<number, OrtKnoten>;
}

const istGmGesamt = (b: KartenBetrachter) => b.istGm && b.gruppeId === null;

/** Guards against a broken parent chain (a cycle can't be created through the API, but data is data). */
const MAX_TIEFE = 32;

/**
 * May this viewer see map `id` at all? The one rule every route uses: map
 * list, places, tiles, plan data and the live socket. Hidden = 404.
 *
 *  - deleted maps, and maps under a deleted place, are gone for everyone;
 *  - the GM's full view sees everything else, drafts included;
 *  - a group map is seen by its group only (a GM preview of that group too);
 *  - a draft is seen by the GM's full view only;
 *  - a sub-map needs its place visible to the viewer's group, and that
 *    place's map visible in turn.
 */
export function karteSichtbar(id: number, baum: KartenBaum, b: KartenBetrachter): boolean {
  let aktuell = id;
  for (let tiefe = 0; tiefe < MAX_TIEFE; tiefe++) {
    const k = baum.karten.get(aktuell);
    if (!k || k.geloescht) return false;
    if (!istGmGesamt(b)) {
      if (b.gruppeId === null) return false;
      if (k.gruppeId !== null && k.gruppeId !== b.gruppeId) return false;
      if (k.gruppeId === null && k.entwurf) return false;
    }
    if (k.ortId === null) return true;
    const ort = baum.orte.get(k.ortId);
    if (!ort || ort.geloescht) return false;
    if (!istGmGesamt(b) && !ortSichtbar(ort, b.gruppeId!)) return false;
    aktuell = ort.mapId;
  }
  return false;
}

/**
 * Groups (out of `gruppen`) whose players see map `id`: for live pings after
 * a map changes. Call it before and after the change and ping the union, so
 * a group that just lost the map refetches too.
 */
export function gruppenMitKarte(id: number, baum: KartenBaum, gruppen: readonly number[]): Set<number> {
  return new Set(gruppen.filter((g) => karteSichtbar(id, baum, { istGm: false, gruppeId: g })));
}

/** The chain from the top-level map down to `id` (inclusive), for the breadcrumb. Empty if broken. */
export function kartenPfad(id: number, baum: KartenBaum): { mapId: number; ortId: number | null }[] {
  const pfad: { mapId: number; ortId: number | null }[] = [];
  let aktuell = id;
  for (let tiefe = 0; tiefe < MAX_TIEFE; tiefe++) {
    const k = baum.karten.get(aktuell);
    if (!k) return [];
    pfad.unshift({ mapId: k.id, ortId: k.ortId });
    if (k.ortId === null) return pfad;
    const ort = baum.orte.get(k.ortId);
    if (!ort) return [];
    aktuell = ort.mapId;
  }
  return [];
}

/**
 * May this viewer change a map (rename, reorder, image, plan, draft flag,
 * delete)? Assumes the map is visible. GM preview is read-only, like places.
 */
export function darfKarteBearbeiten(k: Pick<KarteKnoten, 'gruppeId'>, b: KartenBetrachter): boolean {
  if (istGmGesamt(b)) return true;
  if (b.istGm || b.gruppeId === null) return false;
  return k.gruppeId === b.gruppeId;
}

/**
 * May this viewer hang a new map on this place? Players: on any place their
 * group can see (the map then belongs to the group). Assumes the place's own
 * map is visible.
 */
export function darfUnterkarteAnlegen(ort: OrtKnoten, b: KartenBetrachter): boolean {
  if (ort.geloescht) return false;
  if (istGmGesamt(b)) return true;
  if (b.istGm || b.gruppeId === null) return false;
  return ortSichtbar(ort, b.gruppeId);
}

/**
 * May this viewer set a map's draft flag? GM full view, on GM sub-maps only:
 * a group map has no draft state (its group sees it at once), and a draft
 * top-level map would hide the whole world.
 */
export function darfEntwurfSetzen(k: Pick<KarteKnoten, 'gruppeId' | 'ortId'>, b: KartenBetrachter): boolean {
  return istGmGesamt(b) && k.gruppeId === null && k.ortId !== null;
}

/** Owner of a map created by this viewer: the GM's full view makes GM maps, a player their group's. */
export function besitzerNeuerKarte(b: KartenBetrachter): number | null {
  return istGmGesamt(b) ? null : b.gruppeId;
}

// ---------------------------------------------------------------------------
// Units and scale
// ---------------------------------------------------------------------------

/** One VTT field is one Schritt, one Schritt is one metre (developer decision for this app). */
export const METER_PRO_SCHRITT = 1;

/** Picture resolution of a plan, in px per field, and the cap on its longer side. */
export const PLAN_PX_PRO_FELD = 48;
export const PLAN_MAX_PX = 8192;

/** px per field for a plan of this grid: the default, shrunk only where the picture would exceed the cap. */
export function planPxProFeld(cols: number, rows: number): number {
  const seite = Math.max(1, cols, rows);
  return Math.max(1, Math.min(PLAN_PX_PRO_FELD, Math.floor(PLAN_MAX_PX / seite)));
}

/** Scale of a plan picture: km per image pixel. */
export function kmProPxFuerPlan(pxProFeld: number): number {
  return (METER_PRO_SCHRITT / 1000) / pxProFeld;
}

const zahl = (v: number, stellen: number) => v.toLocaleString('de-DE', { maximumFractionDigits: stellen });

/** "850 m" below 1 km, "12,3 km" above. */
export function streckeText(km: number): string {
  if (!Number.isFinite(km)) return '–';
  if (km < 1) return `${zahl(Math.round(km * 1000), 0)} m`;
  return `${zahl(km, 1)} km`;
}

/** Round lengths a scale bar may show, in km. */
export const MASSSTAB_STUFEN_KM = [
  0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 250, 500, 1000, 2000,
];

/** The scale bar for a zoom: a round length close to `zielPx` screen pixels. */
export function massstabStufe(kmProBildschirmPx: number, zielPx: number): { km: number; px: number; text: string } {
  const ziel = zielPx * kmProBildschirmPx;
  const km = MASSSTAB_STUFEN_KM.find((v) => v >= ziel * 0.6) ?? MASSSTAB_STUFEN_KM[MASSSTAB_STUFEN_KM.length - 1];
  return { km, px: km / kmProBildschirmPx, text: streckeText(km) };
}

// ---------------------------------------------------------------------------
// Place plans
// ---------------------------------------------------------------------------

export interface PlanBild {
  assetSlug: string;
  modus: 'objekt' | 'hintergrund';
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  z: number;
  /** GM-hidden on the table; never part of the plan's picture. */
  hidden: boolean;
}

export interface PlanBeschriftung {
  x: number;
  y: number;
  text: string;
  /**
   * Players couldn't see it when the plan was saved (it stood under fog: a
   * VTT label has no hidden flag of its own, fog is how a GM keeps one
   * secret). Left out of the picture; its cell is fogged when the plan is
   * brought to a table, so it stays secret there too.
   */
  verborgen: boolean;
}

/** A scene's map layer. No tokens, fog, initiative or measurements: those are play state. */
export interface PlanDaten {
  cols: number;
  rows: number;
  seed: number;
  felder: Record<string, string>;
  hervorhebungen: Record<string, string>;
  bilder: PlanBild[];
  beschriftungen: PlanBeschriftung[];
}

/** A scene's map layer as the server holds it: labels without the plan's flag. */
export type SzenenEbene = Omit<PlanDaten, 'beschriftungen'> & { beschriftungen: { x: number; y: number; text: string }[] };

const zelleVon = (p: { x: number; y: number }) => {
  const c = overlayCell(p);
  return cellKey(c.x, c.y);
};

/** What the world map may show of a plan (its picture, and what a group receives). */
export function planFuerWeltkarte(p: PlanDaten): PlanDaten {
  return {
    cols: p.cols,
    rows: p.rows,
    seed: p.seed,
    felder: { ...p.felder },
    hervorhebungen: { ...p.hervorhebungen },
    bilder: p.bilder.filter((b) => !b.hidden).map((b) => ({ ...b })),
    beschriftungen: p.beschriftungen.filter((l) => !l.verborgen).map((l) => ({ ...l })),
  };
}

/**
 * The plan after saving a scene into it. Rule: what the saver can't see is
 * kept from the plan as it was (CLAUDE.md, no data loss; the same reasoning
 * as item ops: a client must not overwrite what it was never shown).
 *
 *  - The GM sees everything: the plan becomes the scene's layer, hidden images
 *    included. Labels standing under fog are saved as `verborgen`.
 *  - A player sees what isn't fogged and isn't hidden. Cells, highlights and
 *    labels under fog come from the old plan; hidden images of the old plan
 *    stay; everything the player does see comes from the scene. Fogged
 *    content of the scene never reaches the plan through a player.
 *
 * Grid size and seed always follow the scene.
 */
export function planNachSpeichern(
  alt: PlanDaten | null,
  szene: SzenenEbene,
  sicht: { istGm: boolean; nebel: ReadonlySet<string> },
): PlanDaten {
  const { istGm, nebel } = sicht;
  const zellen = (neu: Record<string, string>, vorher: Record<string, string> | undefined) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(neu)) if (istGm || !nebel.has(k)) out[k] = v;
    if (!istGm && vorher) for (const [k, v] of Object.entries(vorher)) if (nebel.has(k)) out[k] = v;
    return out;
  };
  const sichtbareLabels = szene.beschriftungen
    .filter((l) => istGm || !nebel.has(zelleVon(l)))
    .map((l) => ({ x: l.x, y: l.y, text: l.text, verborgen: nebel.has(zelleVon(l)) }));
  const behalteneLabels = istGm
    ? []
    : (alt?.beschriftungen ?? []).filter((l) => l.verborgen || nebel.has(zelleVon(l))).map((l) => ({ ...l }));
  const bilder = istGm
    ? szene.bilder.map((b) => ({ ...b }))
    : [...szene.bilder.filter((b) => !b.hidden), ...(alt?.bilder ?? []).filter((b) => b.hidden)].map((b) => ({ ...b }));
  return {
    cols: szene.cols,
    rows: szene.rows,
    seed: szene.seed,
    felder: zellen(szene.felder, alt?.felder),
    hervorhebungen: zellen(szene.hervorhebungen, alt?.hervorhebungen),
    bilder,
    beschriftungen: [...sichtbareLabels, ...behalteneLabels],
  };
}

/**
 * Fog for a scene created from a plan: every field when the GM chose
 * "Komplett im Nebel starten", otherwise just the cells of labels that were
 * secret in the plan (so loading a plan never shows them to players).
 */
export function nebelFuerImport(p: PlanDaten, komplett: boolean): Set<string> {
  const out = new Set<string>();
  if (komplett) {
    for (let y = 0; y < p.rows; y++) for (let x = 0; x < p.cols; x++) out.add(cellKey(x, y));
    return out;
  }
  for (const l of p.beschriftungen) if (l.verborgen) out.add(zelleVon(l));
  return out;
}
