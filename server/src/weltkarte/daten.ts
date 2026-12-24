// World map data access. Loads places in their FULL form (KartenOrtVoll);
// what a viewer may see is decided afterwards by the pure rules in
// shared/src/weltkarte.ts, never by WHERE clauses here. One authority for
// visibility, and it is the tested one.
import type {
  EbeneVoll,
  FormArt,
  FormStufe,
  FormVoll,
  FormZeile,
  Punkt,
  ZeilenStufe,
} from 'shared';
import type { EintragKategorie, KarteKnoten, KartenArt, KartenBaum, KartenEintragVoll, KartenOrtVoll, OrtAbweichung, OrtKnoten, OrtTyp } from 'shared';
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
  ort_id: number | null;
  gruppe_id: number | null;
  art: KartenArt;
  entwurf: number;
  sort: number;
}

/**
 * The map as the client gets it. Only ever sent to viewers who may see the
 * map (karteSichtbar); its fields hold nothing beyond that.
 */
export interface KarteInfo {
  id: number;
  name: string;
  breite: number;
  hoehe: number;
  kachelGroesse: number;
  maxZoom: number;
  kachelVersion: number;
  kmProPx: number | null;
  /** The place it hangs on; null = top-level map. */
  ortId: number | null;
  /** Owner group; null = GM map. */
  gruppeId: number | null;
  art: KartenArt;
  entwurf: boolean;
  sort: number;
  /** Sub-maps in the map list: the map their place lies on (breadcrumb). */
  elternId: number | null;
  /** Sub-maps in the map list: their place's name as this viewer knows it. */
  ortName: string | null;
  /** GM full view only: the fixed groups that see this map (the GM's lens dims by it). */
  sichtbarFuer?: number[];
}

export function karteInfo(k: KarteZeile, pfad?: { elternId: number; ortName: string }): KarteInfo {
  return {
    id: k.id,
    name: k.name,
    breite: k.breite,
    hoehe: k.hoehe,
    kachelGroesse: k.kachel_groesse,
    maxZoom: k.max_zoom,
    kachelVersion: k.kachel_version,
    kmProPx: k.km_pro_px,
    ortId: k.ort_id,
    gruppeId: k.gruppe_id,
    art: k.art,
    entwurf: !!k.entwurf,
    sort: k.sort,
    elternId: pfad?.elternId ?? null,
    ortName: pfad?.ortName ?? null,
  };
}

const KARTE_SPALTEN =
  'id, name, breite, hoehe, kachel_groesse, max_zoom, kachel_version, km_pro_px, ort_id, gruppe_id, art, entwurf, sort';

export function ladeKarte(id: number): KarteZeile | undefined {
  return db.prepare(`SELECT ${KARTE_SPALTEN} FROM maps WHERE id = ? AND geloescht_at IS NULL`).get(id) as
    | KarteZeile
    | undefined;
}

export function listeKarten(): KarteZeile[] {
  return db
    .prepare(`SELECT ${KARTE_SPALTEN} FROM maps WHERE geloescht_at IS NULL ORDER BY ort_id IS NOT NULL, sort, id`)
    .all() as KarteZeile[];
}

/**
 * Everything karteSichtbar (shared) walks: every map, and every place that
 * has a map hanging on it, with its reveals. Small (one row per map), loaded
 * per request rather than cached, so a reveal or delete counts at once.
 */
export function ladeKartenBaum(): KartenBaum {
  const karten = db
    .prepare('SELECT id, ort_id, gruppe_id, entwurf, geloescht_at FROM maps')
    .all() as { id: number; ort_id: number | null; gruppe_id: number | null; entwurf: number; geloescht_at: string | null }[];
  const orte = db
    .prepare(
      `SELECT id, map_id, owner_group_id, fuer_alle, geloescht_at FROM map_places
        WHERE id IN (SELECT ort_id FROM maps WHERE ort_id IS NOT NULL)`,
    )
    .all() as { id: number; map_id: number; owner_group_id: number | null; fuer_alle: number; geloescht_at: string | null }[];
  const reveals = db
    .prepare(
      `SELECT place_id, group_id, label FROM map_place_reveals
        WHERE place_id IN (SELECT ort_id FROM maps WHERE ort_id IS NOT NULL)`,
    )
    .all() as { place_id: number; group_id: number; label: string | null }[];

  const kartenMap = new Map<number, KarteKnoten>();
  for (const k of karten) {
    kartenMap.set(k.id, {
      id: k.id,
      ortId: k.ort_id,
      gruppeId: k.gruppe_id,
      entwurf: !!k.entwurf,
      geloescht: k.geloescht_at !== null,
    });
  }
  const orteMap = new Map<number, OrtKnoten>();
  for (const o of orte) {
    orteMap.set(o.id, {
      id: o.id,
      mapId: o.map_id,
      gruppeId: o.owner_group_id,
      fuerAlle: !!o.fuer_alle,
      aufgedeckt: reveals.filter((r) => r.place_id === o.id).map((r) => ({ gruppeId: r.group_id, label: r.label })),
      geloescht: o.geloescht_at !== null,
    });
  }
  return { karten: kartenMap, orte: orteMap };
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
  const eintragUngueltig = db
    .prepare(
      `SELECT i.entry_id, i.group_id FROM map_entry_invalid i
         JOIN map_entries e ON e.id = i.entry_id JOIN map_places p ON p.id = e.place_id
        WHERE ${filter} ORDER BY i.group_id`,
    )
    .all(arg) as { entry_id: number; group_id: number }[];
  const abweichungen = db
    .prepare(
      `SELECT d.place_id, d.group_id, d.typ, d.x, d.y FROM map_place_deviations d
         JOIN map_places p ON p.id = d.place_id WHERE ${filter} ORDER BY d.group_id`,
    )
    .all(arg) as { place_id: number; group_id: number; typ: string | null; x: number | null; y: number | null }[];

  const ungueltigJeEintrag = new Map<number, number[]>();
  for (const u of eintragUngueltig) {
    const l = ungueltigJeEintrag.get(u.entry_id) ?? [];
    l.push(u.group_id);
    ungueltigJeEintrag.set(u.entry_id, l);
  }
  const abweichungenJeOrt = new Map<number, OrtAbweichung[]>();
  for (const d of abweichungen) {
    const l = abweichungenJeOrt.get(d.place_id) ?? [];
    l.push({ gruppeId: d.group_id, typ: d.typ as OrtTyp | null, x: d.x, y: d.y });
    abweichungenJeOrt.set(d.place_id, l);
  }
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
      ungueltigFuer: ungueltigJeEintrag.get(e.id) ?? [],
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
    // A group place has no timeline deviations: it is that group's own.
    abweichungen: o.owner_group_id === null ? (abweichungenJeOrt.get(o.id) ?? []) : [],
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

// ── Phase 4: drawn layers ────────────────────────────────────────────────────

/** Parses stored points; anything malformed reads as "no points" rather than throwing. */
function punkteAus(json: string | null): Punkt[] | null {
  if (json === null) return null;
  try {
    const v: unknown = JSON.parse(json);
    if (!Array.isArray(v)) return null;
    return v
      .filter((p): p is Punkt => !!p && typeof p === 'object' && Number.isFinite(p.x) && Number.isFinite(p.y))
      .map((p) => ({ x: p.x, y: p.y }));
  } catch {
    return null;
  }
}

/**
 * Full layers of a map, or one layer when `ebeneId` is given. Soft-deleted
 * layers, legend entries and shapes are left out. A shape (or a group's
 * deviation) pointing at a deleted legend entry reads as pointing at none,
 * so a deleted beast never reaches anyone through an old reference.
 */
export function ladeEbenenVoll(mapId: number, ebeneId?: number): EbeneVoll[] {
  const nurEine = ebeneId !== undefined;
  const ebenen = db
    .prepare(
      `SELECT id, name, sort FROM map_layers
        WHERE map_id = ? AND geloescht_at IS NULL ${nurEine ? 'AND id = ?' : ''} ORDER BY sort, id`,
    )
    .all(...(nurEine ? [mapId, ebeneId] : [mapId])) as { id: number; name: string; sort: number }[];
  if (ebenen.length === 0) return [];
  const ids = ebenen.map((e) => e.id);
  const platz = ids.map(() => '?').join(',');

  const legende = db
    .prepare(
      `SELECT id, layer_id, name, farbe, sort FROM map_legend_entries
        WHERE layer_id IN (${platz}) AND geloescht_at IS NULL ORDER BY sort, id`,
    )
    .all(...ids) as { id: number; layer_id: number; name: string; farbe: string; sort: number }[];
  const lebend = new Set(legende.map((l) => l.id));
  const legendeOk = (id: number | null) => (id !== null && lebend.has(id) ? id : null);

  const formen = db
    .prepare(
      `SELECT id, layer_id, art, points_json, name, legend_id, owner_group_id, zeitlinie_gruppe_id, fuer_alle_stufe
         FROM map_shapes WHERE layer_id IN (${platz}) AND geloescht_at IS NULL ORDER BY id`,
    )
    .all(...ids) as {
    id: number;
    layer_id: number;
    art: string;
    points_json: string;
    name: string | null;
    legend_id: number | null;
    owner_group_id: number | null;
    zeitlinie_gruppe_id: number | null;
    fuer_alle_stufe: string | null;
  }[];
  const zeilen = db
    .prepare(
      `SELECT r.shape_id, r.group_id, r.stufe, r.ungueltig, r.points_json, r.name, r.legend_id
         FROM map_shape_reveals r JOIN map_shapes s ON s.id = r.shape_id
        WHERE s.layer_id IN (${platz}) AND s.geloescht_at IS NULL ORDER BY r.group_id`,
    )
    .all(...ids) as {
    shape_id: number;
    group_id: number;
    stufe: string | null;
    ungueltig: number;
    points_json: string | null;
    name: string | null;
    legend_id: number | null;
  }[];

  const zeilenJeForm = new Map<number, FormZeile[]>();
  for (const z of zeilen) {
    const l = zeilenJeForm.get(z.shape_id) ?? [];
    l.push({
      gruppeId: z.group_id,
      stufe: z.stufe as ZeilenStufe | null,
      ungueltig: !!z.ungueltig,
      punkte: punkteAus(z.points_json),
      name: z.name,
      legendeId: legendeOk(z.legend_id),
    });
    zeilenJeForm.set(z.shape_id, l);
  }
  const formenJeEbene = new Map<number, FormVoll[]>();
  for (const f of formen) {
    const l = formenJeEbene.get(f.layer_id) ?? [];
    l.push({
      id: f.id,
      art: f.art as FormArt,
      punkte: punkteAus(f.points_json) ?? [],
      name: f.name,
      legendeId: legendeOk(f.legend_id),
      gruppeId: f.owner_group_id,
      zeitlinieGruppeId: f.zeitlinie_gruppe_id,
      fuerAlleStufe: f.fuer_alle_stufe as FormStufe | null,
      // A group's own shape has no deviations or reveals: it is that group's alone.
      zeilen: f.owner_group_id === null ? (zeilenJeForm.get(f.id) ?? []) : [],
    });
    formenJeEbene.set(f.layer_id, l);
  }
  const begrenzt = new Set(
    (db.prepare(`SELECT layer_id FROM map_layer_limits WHERE layer_id IN (${platz})`).all(...ids) as { layer_id: number }[]).map(
      (r) => r.layer_id,
    ),
  );
  const ausnahmen = db
    .prepare(`SELECT layer_id, group_id FROM map_layer_exceptions WHERE layer_id IN (${platz}) ORDER BY group_id`)
    .all(...ids) as { layer_id: number; group_id: number }[];
  return ebenen.map((e) => ({
    id: e.id,
    name: e.name,
    sort: e.sort,
    gilt: { alle: !begrenzt.has(e.id), ausnahmen: ausnahmen.filter((a) => a.layer_id === e.id).map((a) => a.group_id) },
    legende: legende
      .filter((l) => l.layer_id === e.id)
      .map((l) => ({ id: l.id, name: l.name, farbe: l.farbe, sort: l.sort })),
    formen: formenJeEbene.get(e.id) ?? [],
  }));
}

/** The map a layer belongs to (live layers only). */
export function mapVonEbene(ebeneId: number): number | undefined {
  const r = db.prepare('SELECT map_id FROM map_layers WHERE id = ? AND geloescht_at IS NULL').get(ebeneId) as
    | { map_id: number }
    | undefined;
  return r?.map_id;
}

/** Layer and map of a live shape on a live layer. */
export function ebeneVonForm(formId: number): { mapId: number; ebeneId: number } | undefined {
  return db
    .prepare(
      `SELECT l.map_id AS mapId, l.id AS ebeneId FROM map_shapes s JOIN map_layers l ON l.id = s.layer_id
        WHERE s.id = ? AND s.geloescht_at IS NULL AND l.geloescht_at IS NULL`,
    )
    .get(formId) as { mapId: number; ebeneId: number } | undefined;
}

/** Layer and map of a live legend entry on a live layer. */
export function ebeneVonLegende(legendeId: number): { mapId: number; ebeneId: number } | undefined {
  return db
    .prepare(
      `SELECT l.map_id AS mapId, l.id AS ebeneId FROM map_legend_entries e JOIN map_layers l ON l.id = e.layer_id
        WHERE e.id = ? AND e.geloescht_at IS NULL AND l.geloescht_at IS NULL`,
    )
    .get(legendeId) as { mapId: number; ebeneId: number } | undefined;
}
