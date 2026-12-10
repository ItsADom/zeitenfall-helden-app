// World map data access. Loads places in their FULL form (KartenOrtVoll);
// what a viewer may see is decided afterwards by the pure rules in
// shared/src/weltkarte.ts, never by WHERE clauses here. One authority for
// visibility, and it is the tested one.
import type { EintragKategorie, KartenEintragVoll, KartenOrtVoll, OrtTyp } from 'shared';
import { db } from '../db.js';

export interface KarteZeile {
  id: number;
  name: string;
  breite: number;
  hoehe: number;
  kachel_groesse: number;
  max_zoom: number;
  kachel_version: number;
  km_pro_px: number | null;
}

/** The map as the client gets it; identical for everyone (the image is not secret). */
export interface KarteInfo {
  id: number;
  name: string;
  breite: number;
  hoehe: number;
  kachelGroesse: number;
  maxZoom: number;
  kachelVersion: number;
  kmProPx: number | null;
}

export function karteInfo(k: KarteZeile): KarteInfo {
  return {
    id: k.id,
    name: k.name,
    breite: k.breite,
    hoehe: k.hoehe,
    kachelGroesse: k.kachel_groesse,
    maxZoom: k.max_zoom,
    kachelVersion: k.kachel_version,
    kmProPx: k.km_pro_px,
  };
}

const KARTE_SPALTEN = 'id, name, breite, hoehe, kachel_groesse, max_zoom, kachel_version, km_pro_px';

export function ladeKarte(id: number): KarteZeile | undefined {
  return db.prepare(`SELECT ${KARTE_SPALTEN} FROM maps WHERE id = ? AND geloescht_at IS NULL`).get(id) as
    | KarteZeile
    | undefined;
}

export function listeKarten(): KarteZeile[] {
  return db.prepare(`SELECT ${KARTE_SPALTEN} FROM maps WHERE geloescht_at IS NULL ORDER BY id`).all() as KarteZeile[];
}

interface OrtRoh {
  id: number;
  map_id: number;
  x: number;
  y: number;
  typ: string;
  name: string;
  owner_group_id: number | null;
  fuer_alle: number;
}
interface EintragRoh {
  id: number;
  place_id: number;
  kategorie: string;
  titel: string;
  text: string;
  owner_group_id: number | null;
  fuer_alle: number;
  autor: string | null;
  updated_at: string;
}

/**
 * Full places of a map — or one place, when `ortId` is given. Soft-deleted
 * places and entries are left out; they exist for nobody until restored.
 */
export function ladeOrteVoll(mapId: number, ortId?: number): KartenOrtVoll[] {
  const nurEiner = ortId !== undefined;
  const orte = db
    .prepare(
      `SELECT id, map_id, x, y, typ, name, owner_group_id, fuer_alle FROM map_places
        WHERE map_id = ? AND geloescht_at IS NULL ${nurEiner ? 'AND id = ?' : ''} ORDER BY id`,
    )
    .all(...(nurEiner ? [mapId, ortId] : [mapId])) as OrtRoh[];
  if (orte.length === 0) return [];

  const filter = nurEiner ? 'p.id = ?' : 'p.map_id = ?';
  const arg = nurEiner ? ortId : mapId;
  const reveals = db
    .prepare(
      `SELECT r.place_id, r.group_id, r.label FROM map_place_reveals r
         JOIN map_places p ON p.id = r.place_id WHERE ${filter} ORDER BY r.group_id`,
    )
    .all(arg) as { place_id: number; group_id: number; label: string | null }[];
  const eintraege = db
    .prepare(
      `SELECT e.id, e.place_id, e.kategorie, e.titel, e.text, e.owner_group_id, e.fuer_alle,
              u.display_name AS autor, e.updated_at
         FROM map_entries e JOIN map_places p ON p.id = e.place_id
         LEFT JOIN users u ON u.id = e.autor_user_id
        WHERE ${filter} AND e.geloescht_at IS NULL ORDER BY e.id`,
    )
    .all(arg) as EintragRoh[];
  const eintragGruppen = db
    .prepare(
      `SELECT g.entry_id, g.group_id FROM map_entry_groups g
         JOIN map_entries e ON e.id = g.entry_id JOIN map_places p ON p.id = e.place_id
        WHERE ${filter} ORDER BY g.group_id`,
    )
    .all(arg) as { entry_id: number; group_id: number }[];

  const gruppenJeEintrag = new Map<number, number[]>();
  for (const g of eintragGruppen) {
    const l = gruppenJeEintrag.get(g.entry_id) ?? [];
    l.push(g.group_id);
    gruppenJeEintrag.set(g.entry_id, l);
  }
  const eintraegeJeOrt = new Map<number, KartenEintragVoll[]>();
  for (const e of eintraege) {
    const l = eintraegeJeOrt.get(e.place_id) ?? [];
    l.push({
      id: e.id,
      ortId: e.place_id,
      kategorie: e.kategorie as EintragKategorie,
      titel: e.titel,
      text: e.text,
      // A GM entry's author is shown as the GM role, not by account name.
      autorName: e.owner_group_id === null ? 'Spielleitung' : (e.autor ?? ''),
      gruppeId: e.owner_group_id,
      fuerAlle: !!e.fuer_alle,
      gruppen: gruppenJeEintrag.get(e.id) ?? [],
      aktualisiertAm: e.updated_at,
    });
    eintraegeJeOrt.set(e.place_id, l);
  }
  const revealsJeOrt = new Map<number, { gruppeId: number; label: string | null }[]>();
  for (const r of reveals) {
    const l = revealsJeOrt.get(r.place_id) ?? [];
    l.push({ gruppeId: r.group_id, label: r.label });
    revealsJeOrt.set(r.place_id, l);
  }

  return orte.map((o) => ({
    id: o.id,
    x: o.x,
    y: o.y,
    typ: o.typ as OrtTyp,
    name: o.name,
    gruppeId: o.owner_group_id,
    fuerAlle: !!o.fuer_alle,
    aufgedeckt: revealsJeOrt.get(o.id) ?? [],
    eintraege: eintraegeJeOrt.get(o.id) ?? [],
  }));
}

/** The place an entry belongs to, plus its map — for checking writes on an entry. */
export function ortVonEintrag(eintragId: number): { mapId: number; ortId: number } | undefined {
  return db
    .prepare(
      `SELECT p.map_id AS mapId, p.id AS ortId FROM map_entries e JOIN map_places p ON p.id = e.place_id
        WHERE e.id = ? AND e.geloescht_at IS NULL AND p.geloescht_at IS NULL`,
    )
    .get(eintragId) as { mapId: number; ortId: number } | undefined;
}

export function mapVonOrt(ortId: number): number | undefined {
  const r = db.prepare('SELECT map_id FROM map_places WHERE id = ? AND geloescht_at IS NULL').get(ortId) as
    | { map_id: number }
    | undefined;
  return r?.map_id;
}
