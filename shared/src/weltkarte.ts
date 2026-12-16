// World map ("Weltkarte"): catalogs, wire types, the visibility rules and the
// travel calculation. See docs/concepts/world-map.md.
//
// The visibility rules live here, as pure functions, on purpose: the server
// loads a map's places and entries in one query and reduces them to what one
// viewer may receive with `fuerBetrachter()`. A map has no paging, so there is
// no reason to express the rules as SQL, and these functions are covered by
// tests while a hand-written WHERE clause would not be.
//
// The one rule everything else serves: a group never receives anything about
// another group's knowledge. Not another group's places or entries, not the
// GM's secret entries, not the canonical name of a place it only knows under
// a label, not the list of which other groups a place was revealed to.

// ---------------------------------------------------------------------------
// Catalogs (fixed lists, decided with the developer)
// ---------------------------------------------------------------------------

/**
 * Largest uploaded map image in MB: the server's body limit, the upload
 * dialog's check and its label all read this one number. The bytes are not
 * the real cost: the pixel cap (MAX_KANTE in server/src/weltkarte/kacheln.ts)
 * bounds the decoded image in memory, so a detailed PNG that compresses badly
 * may be large on disk long before it reaches that cap.
 */
export const KARTENBILD_MAX_MB = 100;

/** Place type = the marker's icon. */
export const ORT_TYPEN = [
  { key: 'stadt', name: 'Stadt' },
  { key: 'dorf', name: 'Dorf' },
  { key: 'hafen', name: 'Hafen' },
  { key: 'burg', name: 'Burg / Festung' },
  { key: 'tempel', name: 'Tempel' },
  { key: 'ruine', name: 'Ruine' },
  { key: 'gasthaus', name: 'Gasthaus' },
  { key: 'lager', name: 'Lager' },
  { key: 'versteck', name: 'Versteck' },
  { key: 'landschaft', name: 'Landschaft' },
  { key: 'sonstiges', name: 'Sonstiges' },
] as const;
export type OrtTyp = (typeof ORT_TYPEN)[number]['key'];

/** Entry category = what a piece of knowledge is about. */
export const EINTRAG_KATEGORIEN = [
  { key: 'allgemein', name: 'Allgemein' },
  { key: 'person', name: 'Person' },
  { key: 'geschichte', name: 'Geschichte' },
  { key: 'geruecht', name: 'Gerücht' },
  { key: 'handel', name: 'Handel' },
  { key: 'gefahr', name: 'Gefahr' },
  { key: 'auftrag', name: 'Auftrag' },
] as const;
export type EintragKategorie = (typeof EINTRAG_KATEGORIEN)[number]['key'];

export function istOrtTyp(v: unknown): v is OrtTyp {
  return typeof v === 'string' && ORT_TYPEN.some((t) => t.key === v);
}
export function istEintragKategorie(v: unknown): v is EintragKategorie {
  return typeof v === 'string' && EINTRAG_KATEGORIEN.some((k) => k.key === v);
}

/** Travel mode presets; every value stays editable per leg. */
export const REISEMODI = [
  { key: 'fuss', name: 'Zu Fuß', kmh: 4, stundenProTag: 8 },
  { key: 'pferd', name: 'Pferd', kmh: 6, stundenProTag: 8 },
  { key: 'wagen', name: 'Wagen / Kutsche', kmh: 3.5, stundenProTag: 8 },
  { key: 'flussboot', name: 'Flussboot', kmh: 5, stundenProTag: 12 },
  { key: 'schiff', name: 'Segelschiff', kmh: 7, stundenProTag: 24 },
] as const;
export type ReisemodusKey = (typeof REISEMODI)[number]['key'];

/** Terrain/road factor: multiplies the speed. */
export const GELAENDE = [
  { faktor: 1, name: 'Straße' },
  { faktor: 0.8, name: 'Offenes Land' },
  { faktor: 0.6, name: 'Wald / Hügel' },
  { faktor: 0.5, name: 'Gebirge' },
  { faktor: 0.4, name: 'Sumpf / Wildnis' },
] as const;

// ---------------------------------------------------------------------------
// Full data (server side, never sent as is)
// ---------------------------------------------------------------------------

/**
 * A knowledge entry as stored. Ownership and visibility are separate:
 *  - `gruppeId` is the OWNER: null = written by the GM (read-only for
 *    players), a group id = that group's notebook (every member may edit).
 *  - visibility = the owner group, plus everyone if `fuerAlle`, plus every
 *    group in `gruppen` (GM reveals). A GM entry with neither is GM-only.
 */
export interface KartenEintragVoll {
  id: number;
  ortId: number;
  kategorie: EintragKategorie;
  titel: string;
  text: string;
  autorName: string;
  gruppeId: number | null;
  fuerAlle: boolean;
  gruppen: number[];
  aktualisiertAm: string;
}

/**
 * A place as stored. `gruppeId` null = GM place, hidden until `fuerAlle` or a
 * reveal row; otherwise the place belongs to that group alone (a group place
 * is never shown to anyone else, whatever its other fields say).
 */
export interface KartenOrtVoll {
  id: number;
  x: number;
  y: number;
  typ: OrtTyp;
  name: string;
  gruppeId: number | null;
  fuerAlle: boolean;
  /** GM reveals; `label` = the name this group knows the place by (null = real name). */
  aufgedeckt: { gruppeId: number; label: string | null }[];
  eintraege: KartenEintragVoll[];
}

// ---------------------------------------------------------------------------
// Wire types (what a client receives)
// ---------------------------------------------------------------------------

/**
 * Who is looking. `gruppeId` null is only valid for a GM and means "see
 * everything". A GM with a group id gets exactly the payload a player of that
 * group gets ("Vorschau"), read-only.
 */
export interface KartenBetrachter {
  istGm: boolean;
  gruppeId: number | null;
}

/** Owner class shown to a player: never distinguishes "revealed to us" from "known to all". */
export type HerkunftSpieler = 'bekannt' | 'gruppe';
/** Owner class in the GM's full view. */
export type HerkunftGm = 'alle' | 'aufgedeckt' | 'geheim' | 'gruppe';

export interface KartenEintrag {
  id: number;
  kategorie: EintragKategorie;
  titel: string;
  text: string;
  autorName: string;
  aktualisiertAm: string;
  /** Player view: whether every group can read it, or only this group. */
  sichtbarkeit: 'alle' | 'gruppe' | 'sl';
  bearbeitbar: boolean;
  /** GM view only. */
  gm?: { gruppeId: number | null; fuerAlle: boolean; gruppen: number[] };
}

export interface KartenOrt {
  id: number;
  x: number;
  y: number;
  typ: OrtTyp;
  /** The name this viewer knows the place by. */
  name: string;
  herkunft: HerkunftSpieler | HerkunftGm;
  /** Set for group places only (in a player view: always the viewer's group). */
  gruppeId: number | null;
  bearbeitbar: boolean;
  eintraege: KartenEintrag[];
  /** GM view only. */
  gm?: { fuerAlle: boolean; aufgedeckt: { gruppeId: number; label: string | null }[] };
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

const istGmGesamt = (b: KartenBetrachter) => b.istGm && b.gruppeId === null;

/** May group `gruppeId` see this place at all? */
export function ortSichtbar(ort: Pick<KartenOrtVoll, 'gruppeId' | 'fuerAlle' | 'aufgedeckt'>, gruppeId: number): boolean {
  if (ort.gruppeId !== null) return ort.gruppeId === gruppeId;
  return ort.fuerAlle || ort.aufgedeckt.some((a) => a.gruppeId === gruppeId);
}

/** The name group `gruppeId` knows a visible place by. */
export function ortLabel(ort: Pick<KartenOrtVoll, 'gruppeId' | 'name' | 'aufgedeckt'>, gruppeId: number): string {
  if (ort.gruppeId !== null) return ort.name;
  const label = ort.aufgedeckt.find((a) => a.gruppeId === gruppeId)?.label?.trim();
  return label || ort.name;
}

/** May group `gruppeId` read this entry? (Assumes the place itself is visible.) */
export function eintragSichtbar(e: Pick<KartenEintragVoll, 'gruppeId' | 'fuerAlle' | 'gruppen'>, gruppeId: number): boolean {
  if (e.gruppeId !== null) return e.gruppeId === gruppeId;
  return e.fuerAlle || e.gruppen.includes(gruppeId);
}

/** May this viewer change or delete the place (name, type, position)? */
export function darfOrtBearbeiten(ort: KartenOrtVoll, b: KartenBetrachter): boolean {
  if (istGmGesamt(b)) return true;
  if (b.istGm) return false; // preview is read-only
  return b.gruppeId !== null && ort.gruppeId === b.gruppeId;
}

/** May this viewer add an entry to the place? */
export function darfEintragAnlegen(ort: KartenOrtVoll, b: KartenBetrachter): boolean {
  if (istGmGesamt(b)) return true;
  if (b.istGm || b.gruppeId === null) return false;
  return ortSichtbar(ort, b.gruppeId);
}

/** May this viewer change or delete the entry? Players: only their group's own entries. */
export function darfEintragBearbeiten(e: KartenEintragVoll, ort: KartenOrtVoll, b: KartenBetrachter): boolean {
  if (istGmGesamt(b)) return true;
  if (b.istGm || b.gruppeId === null) return false;
  return ortSichtbar(ort, b.gruppeId) && e.gruppeId === b.gruppeId;
}

function herkunftGm(ort: KartenOrtVoll): HerkunftGm {
  if (ort.gruppeId !== null) return 'gruppe';
  if (ort.fuerAlle) return 'alle';
  return ort.aufgedeckt.length ? 'aufgedeckt' : 'geheim';
}

/**
 * Reduces a map's full data to exactly what one viewer may receive. The
 * returned objects are built field by field, never spread from the full
 * data, so a field added to the full type later cannot leak by accident.
 */
export function fuerBetrachter(orte: KartenOrtVoll[], b: KartenBetrachter): KartenOrt[] {
  if (istGmGesamt(b)) {
    return orte.map((o) => ({
      id: o.id,
      x: o.x,
      y: o.y,
      typ: o.typ,
      name: o.name,
      herkunft: herkunftGm(o),
      gruppeId: o.gruppeId,
      bearbeitbar: true,
      eintraege: o.eintraege.map((e) => ({
        id: e.id,
        kategorie: e.kategorie,
        titel: e.titel,
        text: e.text,
        autorName: e.autorName,
        aktualisiertAm: e.aktualisiertAm,
        sichtbarkeit: e.fuerAlle ? 'alle' : e.gruppeId !== null || e.gruppen.length ? 'gruppe' : 'sl',
        bearbeitbar: true,
        gm: { gruppeId: e.gruppeId, fuerAlle: e.fuerAlle, gruppen: [...e.gruppen] },
      })),
      gm: { fuerAlle: o.fuerAlle, aufgedeckt: o.aufgedeckt.map((a) => ({ gruppeId: a.gruppeId, label: a.label })) },
    }));
  }
  const g = b.gruppeId;
  if (g === null) return []; // a player always views as one group
  return orte
    .filter((o) => ortSichtbar(o, g))
    .map((o) => ({
      id: o.id,
      x: o.x,
      y: o.y,
      typ: o.typ,
      name: ortLabel(o, g),
      herkunft: o.gruppeId === g ? 'gruppe' : 'bekannt',
      gruppeId: o.gruppeId === g ? g : null,
      bearbeitbar: darfOrtBearbeiten(o, b),
      eintraege: o.eintraege
        .filter((e) => eintragSichtbar(e, g))
        .map((e) => ({
          id: e.id,
          kategorie: e.kategorie,
          titel: e.titel,
          text: e.text,
          autorName: e.autorName,
          aktualisiertAm: e.aktualisiertAm,
          sichtbarkeit: e.gruppeId === null && e.fuerAlle ? 'alle' : 'gruppe',
          bearbeitbar: darfEintragBearbeiten(e, o, b),
        })),
    }));
}

// ---------------------------------------------------------------------------
// GM lens ("Gruppe im Blick")
// ---------------------------------------------------------------------------
//
// The GM always holds the full payload; the lens only marks what one group
// knows. These read the GM-only `gm` fields and go through the same rules as
// fuerBetrachter, so the lens marks exactly what that group receives (pinned
// by a test). On a payload without `gm` fields (a player's) they say false.

/** Does group `gruppeId` know this place (from the GM's full payload)? */
export function ortBekannt(o: KartenOrt, gruppeId: number): boolean {
  if (!o.gm) return false;
  return ortSichtbar({ gruppeId: o.gruppeId, fuerAlle: o.gm.fuerAlle, aufgedeckt: o.gm.aufgedeckt }, gruppeId);
}

/** The name group `gruppeId` knows a place by (from the GM's full payload). */
export function ortNameFuer(o: KartenOrt, gruppeId: number): string {
  if (!o.gm) return o.name;
  return ortLabel({ gruppeId: o.gruppeId, name: o.name, aufgedeckt: o.gm.aufgedeckt }, gruppeId);
}

/** Does group `gruppeId` read this entry? (Assumes the place is known to it.) */
export function eintragBekannt(e: KartenEintrag, gruppeId: number): boolean {
  if (!e.gm) return false;
  return eintragSichtbar(e.gm, gruppeId);
}

// ---------------------------------------------------------------------------
// Live updates: who has to refetch
// ---------------------------------------------------------------------------

/** Groups that may notice a change: every fixed group, or exactly these. */
export type BetroffeneGruppen = 'alle' | ReadonlySet<number>;

/**
 * Groups that see this place — or, with `eintragId`, that entry on it. An
 * entry that isn't (or is no longer) on the place is seen by nobody.
 */
export function gruppenDieSehen(ort: KartenOrtVoll | undefined, eintragId?: number): BetroffeneGruppen {
  if (!ort) return new Set();
  const ortGruppen: BetroffeneGruppen =
    ort.gruppeId !== null ? new Set([ort.gruppeId]) : ort.fuerAlle ? 'alle' : new Set(ort.aufgedeckt.map((a) => a.gruppeId));
  if (eintragId === undefined) return ortGruppen;
  const e = ort.eintraege.find((x) => x.id === eintragId);
  if (!e) return new Set();
  const eintragGruppen: BetroffeneGruppen =
    e.gruppeId !== null ? new Set([e.gruppeId]) : e.fuerAlle ? 'alle' : new Set(e.gruppen);
  if (ortGruppen === 'alle') return eintragGruppen;
  if (eintragGruppen === 'alle') return ortGruppen;
  return new Set([...ortGruppen].filter((g) => eintragGruppen.has(g)));
}

/**
 * Groups whose view of a place may have changed between `vorher` and
 * `nachher` (either may be missing: created, deleted). The union matters: a
 * group that just LOST sight of something must refetch too, or its map keeps
 * showing what it may no longer see.
 */
export function betroffeneGruppen(
  vorher: KartenOrtVoll | undefined,
  nachher: KartenOrtVoll | undefined,
  eintragId?: number,
): BetroffeneGruppen {
  const a = gruppenDieSehen(vorher, eintragId);
  const b = gruppenDieSehen(nachher, eintragId);
  if (a === 'alle' || b === 'alle') return 'alle';
  return new Set([...a, ...b]);
}

/** Whether a live viewer has to refetch. The GM's full view always does. */
export function mussNachladen(betroffen: BetroffeneGruppen, b: KartenBetrachter): boolean {
  if (istGmGesamt(b)) return true;
  if (b.gruppeId === null) return false;
  return betroffen === 'alle' || betroffen.has(b.gruppeId);
}

// ---------------------------------------------------------------------------
// Travel
// ---------------------------------------------------------------------------

export interface Punkt {
  x: number;
  y: number;
}

/** Length of a polyline in image pixels. */
export function streckeInPx(punkte: readonly Punkt[]): number {
  let px = 0;
  for (let i = 1; i < punkte.length; i++) px += Math.hypot(punkte[i].x - punkte[i - 1].x, punkte[i].y - punkte[i - 1].y);
  return px;
}

/** Scale from a calibration line: km per image pixel, or null if the input is unusable. */
export function kmProPxAusKalibrierung(px: number, km: number): number | null {
  if (!(px > 0) || !(km > 0) || !Number.isFinite(px) || !Number.isFinite(km)) return null;
  return km / px;
}

export interface Etappe {
  km: number;
  kmh: number;
  stundenProTag: number;
  /** Terrain/road factor on the speed (1 = road). */
  gelaende: number;
}

export interface EtappenErgebnis {
  km: number;
  /** Hours on the move; Infinity if the leg has no usable speed. */
  stunden: number;
  /** Travel days at this leg's hours per day (fractional). */
  reisetage: number;
}

export interface Reiseergebnis {
  km: number;
  stunden: number;
  reisetage: number;
  rasttage: number;
  /** reisetage + rasttage */
  tage: number;
  etappen: EtappenErgebnis[];
}

/**
 * Plain calculation, no rules engine: each leg takes km / (kmh × terrain)
 * hours, spread over its own hours per day. Rest days fall BETWEEN travel
 * days (none after arriving): with a rest every 3 days, a 6-day trip gets one,
 * a 6.5-day trip two. `rastAlle` 0 or less = no rest days.
 */
export function berechneReise(etappen: readonly Etappe[], rastAlle = 0): Reiseergebnis {
  const ergebnisse = etappen.map((e): EtappenErgebnis => {
    const km = Math.max(0, Number.isFinite(e.km) ? e.km : 0);
    const tempo = e.kmh * e.gelaende;
    const proTag = Math.min(24, Math.max(1, e.stundenProTag || 0));
    if (!(tempo > 0)) return { km, stunden: km > 0 ? Infinity : 0, reisetage: km > 0 ? Infinity : 0 };
    const stunden = km / tempo;
    return { km, stunden, reisetage: stunden / proTag };
  });
  const km = ergebnisse.reduce((s, e) => s + e.km, 0);
  const stunden = ergebnisse.reduce((s, e) => s + e.stunden, 0);
  const reisetage = ergebnisse.reduce((s, e) => s + e.reisetage, 0);
  const n = Math.floor(rastAlle);
  const rasttage =
    n > 0 && Number.isFinite(reisetage) && reisetage > 0 ? Math.max(0, Math.ceil(reisetage / n - 1e-9) - 1) : 0;
  return { km, stunden, reisetage, rasttage, tage: reisetage + rasttage, etappen: ergebnisse };
}

/**
 * The only message on the map's live socket (/ws/weltkarte/<mapId>?gruppe=).
 * Deliberately content-free: the client refetches over REST, where the
 * visibility rules apply. A socket never carries place data.
 */
export interface WeltkarteLiveNachricht {
  type: 'weltkarte.geaendert';
  mapId: number;
}
