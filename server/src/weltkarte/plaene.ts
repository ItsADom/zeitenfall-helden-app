// Place plans (Ortspläne): a VTT scene's map layer, kept at a place on the
// world map. Concept: docs/concepts/world-map.md, "Ortsplan: the link between
// place and VTT".
//
// Every copy between scene and plan runs here, on the server. A player's
// browser never holds fogged cells or hidden images, so a copy made there
// would either drop them silently or would have had to ship them to the
// player. The merge rule itself (what the saver can't see is kept from the
// old plan) is pure and tested: planNachSpeichern in shared.
//
// Images are copied by bytes in both directions, never shared: a plan image
// is an asset of the plan's map (rolle 'plan:bild'), a scene image one of the
// board. Deleting either side never reaches into the other.
//
// Rights are NOT checked here; the callers (step 8 endpoints) decide who may
// save into or import from which plan.
import { decodeCellSet, encodeCellSet, nebelFuerImport, planNachSpeichern } from 'shared';
import type { PlanBeschriftung, PlanBild, PlanDaten, SzenenEbene } from 'shared';
import { assetsDb } from '../assets/db.js';
import { einzelAsset, ladeAsset, legeAssetAn, loescheAsset } from '../assets/store.js';
import { bumpRev, createImage, createScene, getBoardById, loadImages, loadOverlays, updateBoardSettings } from '../board.js';
import type { BoardRow } from '../board.js';
import { db } from '../db.js';

/** Asset role of a plan's images, apart from the map picture's 'original' and 'kachel:*'. */
export const PLAN_BILD_ROLLE = 'plan:bild';

export class PlanFehler extends Error {}

interface PlanZeile {
  cols: number;
  rows: number;
  seed: number;
  tiles_json: string;
  highlights_json: string;
  labels_json: string;
}

interface PlanBildZeile {
  asset_slug: string;
  modus: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  z: number;
  hidden: number;
}

/** The full plan, hidden images and secret labels included; null if the map has none yet. */
export function ladePlan(mapId: number): PlanDaten | null {
  const p = db
    .prepare('SELECT cols, rows, seed, tiles_json, highlights_json, labels_json FROM map_plans WHERE map_id = ?')
    .get(mapId) as PlanZeile | undefined;
  if (!p) return null;
  const bilder = db
    .prepare(
      `SELECT asset_slug, modus, x, y, w, h, rotation, opacity, z, hidden FROM map_plan_images
        WHERE map_id = ? ORDER BY z, id`,
    )
    .all(mapId) as PlanBildZeile[];
  return {
    cols: p.cols,
    rows: p.rows,
    seed: p.seed,
    felder: JSON.parse(p.tiles_json || '{}') as Record<string, string>,
    hervorhebungen: JSON.parse(p.highlights_json || '{}') as Record<string, string>,
    bilder: bilder.map((b) => ({
      assetSlug: b.asset_slug,
      modus: b.modus === 'hintergrund' ? 'hintergrund' : 'objekt',
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      rotation: b.rotation,
      opacity: b.opacity,
      z: b.z,
      hidden: !!b.hidden,
    })),
    beschriftungen: JSON.parse(p.labels_json || '[]') as PlanBeschriftung[],
  };
}

/** A scene's map layer, unredacted (the merge rule decides what counts). */
export function szenenEbene(board: BoardRow): SzenenEbene {
  return {
    cols: board.cols,
    rows: board.rows,
    seed: board.seed,
    felder: JSON.parse(board.tilesJson || '{}') as Record<string, string>,
    hervorhebungen: JSON.parse(board.highlightsJson || '{}') as Record<string, string>,
    bilder: loadImages(board.id).map((i) => ({
      assetSlug: i.assetSlug,
      modus: i.modus,
      x: i.x,
      y: i.y,
      w: i.w,
      h: i.h,
      rotation: i.rotation,
      opacity: i.opacity,
      z: i.z,
      hidden: i.hidden,
    })),
    beschriftungen: loadOverlays(board.id)
      .filter((o) => o.kind === 'label')
      .map((o) => {
        const d = o.data as { x?: unknown; y?: unknown; text?: unknown };
        return { x: Number(d.x) || 0, y: Number(d.y) || 0, text: String(d.text ?? '') };
      }),
  };
}

/** Copies an image's bytes to a new asset of another owner; null if the source is gone. */
function kopiereBild(slug: string, ziel: { ownerType: 'map' | 'board'; ownerId: number; rolle?: string }, wer: Uploader): string | null {
  const quelle = ladeAsset(slug);
  if (!quelle) return null;
  // One row, not assetsFuer(): a map's assets include every tile of its picture.
  const titel =
    (assetsDb()?.prepare('SELECT titel FROM assets WHERE slug = ?').get(slug) as { titel: string } | undefined)?.titel ||
    'Bild';
  return legeAssetAn({
    ownerType: ziel.ownerType,
    ownerId: ziel.ownerId,
    rolle: ziel.rolle,
    titel,
    mime: quelle.mime,
    data: quelle.data,
    uploaderUserId: wer.id,
    uploaderName: wer.name,
  });
}

export interface Uploader {
  id: number;
  name: string;
}

/** The plan's own image assets (to tell a kept plan image from a scene image). */
function planAssets(mapId: number): Set<string> {
  return new Set(
    (
      db.prepare("SELECT asset_slug FROM map_plan_images WHERE map_id = ?").all(mapId) as { asset_slug: string }[]
    ).map((r) => r.asset_slug),
  );
}

/**
 * A new plan map on a place (no plan data yet; the first save fills it).
 * Owner and draft state follow the same rules as picture maps.
 */
export function legePlanKarteAn(ortId: number, name: string, gruppeId: number | null, entwurf: boolean, userId: number): number {
  return Number(
    db
      .prepare(
        `INSERT INTO maps (name, ort_id, gruppe_id, art, entwurf, sort, erstellt_von)
         VALUES (?, ?, ?, 'plan', ?, (SELECT COALESCE(MAX(sort), -1) + 1 FROM maps WHERE ort_id = ?), ?)`,
      )
      .run(name, ortId, gruppeId, gruppeId === null && entwurf ? 1 : 0, ortId, userId).lastInsertRowid,
  );
}

/**
 * Saves a scene into a plan map (creating the plan data on the first save)
 * and links the scene to it. `istGm`: the saver sees everything; otherwise
 * the scene's fog and hidden images are what the saver can't see, and the
 * old plan keeps its content there.
 *
 * Order across the two databases: new image copies first, then the plan in
 * one transaction, then the old plan images nobody references any more. A
 * crash in between leaves at worst an unreferenced asset, never a plan that
 * points at a missing image.
 */
export function speichereSzeneAlsPlan(
  boardId: number,
  mapId: number,
  sicht: { istGm: boolean },
  wer: Uploader,
): PlanDaten {
  const board = getBoardById(boardId);
  const karte = db.prepare("SELECT art FROM maps WHERE id = ? AND geloescht_at IS NULL").get(mapId) as
    | { art: string }
    | undefined;
  if (!board) throw new PlanFehler('Szene nicht gefunden.');
  if (!karte || karte.art !== 'plan') throw new PlanFehler('Das ist kein Ortsplan.');

  const alt = ladePlan(mapId);
  const nebel = decodeCellSet(JSON.parse(board.fogJson || '[]') as string[]);
  const plan = planNachSpeichern(alt, szenenEbene(board), { istGm: sicht.istGm, nebel });

  // Images: kept plan images stay as they are; scene images get a copy.
  const vorhanden = planAssets(mapId);
  const bilder: PlanBild[] = [];
  for (const b of plan.bilder) {
    if (vorhanden.has(b.assetSlug)) bilder.push(b);
    else {
      const slug = kopiereBild(b.assetSlug, { ownerType: 'map', ownerId: mapId, rolle: PLAN_BILD_ROLLE }, wer);
      if (slug) bilder.push({ ...b, assetSlug: slug });
    }
  }
  const neu: PlanDaten = { ...plan, bilder };

  db.transaction(() => {
    db.prepare(
      `INSERT INTO map_plans (map_id, cols, rows, seed, tiles_json, highlights_json, labels_json, aktualisiert_von, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT (map_id) DO UPDATE SET cols = excluded.cols, rows = excluded.rows, seed = excluded.seed,
         tiles_json = excluded.tiles_json, highlights_json = excluded.highlights_json,
         labels_json = excluded.labels_json, aktualisiert_von = excluded.aktualisiert_von, updated_at = excluded.updated_at`,
    ).run(
      mapId,
      neu.cols,
      neu.rows,
      neu.seed,
      JSON.stringify(neu.felder),
      JSON.stringify(neu.hervorhebungen),
      JSON.stringify(neu.beschriftungen),
      wer.id,
    );
    db.prepare('DELETE FROM map_plan_images WHERE map_id = ?').run(mapId);
    const ein = db.prepare(
      `INSERT INTO map_plan_images (map_id, asset_slug, modus, x, y, w, h, rotation, opacity, z, hidden)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const b of neu.bilder) {
      ein.run(mapId, b.assetSlug, b.modus, b.x, b.y, b.w, b.h, b.rotation, b.opacity, b.z, b.hidden ? 1 : 0);
    }
    db.prepare("UPDATE maps SET updated_at = datetime('now') WHERE id = ?").run(mapId);
    db.prepare('UPDATE boards SET plan_map_id = ? WHERE id = ?').run(mapId, boardId);
  })();

  const behalten = new Set(neu.bilder.map((b) => b.assetSlug));
  for (const slug of vorhanden) if (!behalten.has(slug)) loescheAsset(slug);
  return neu;
}

/**
 * Writes a plan's layer into a scene: grid, seed, tiles, highlights, images
 * (fresh copies, hidden flags kept) and labels. The scene's tokens and
 * measurements stay; its fog stays too, plus the cells of the plan's secret
 * labels (so a reload never shows them to players). Replaces the scene's
 * previous images and labels.
 */
function schreibePlanInSzene(board: BoardRow, plan: PlanDaten, mapId: number, nebelKomplett: boolean, wer: Uploader): void {
  const kopien = plan.bilder
    .map((b) => ({ b, slug: kopiereBild(b.assetSlug, { ownerType: 'board', ownerId: board.id }, wer) }))
    .filter((k): k is { b: PlanBild; slug: string } => k.slug !== null);
  const alteBilder = loadImages(board.id).map((i) => i.assetSlug);

  const nebel = decodeCellSet(JSON.parse(board.fogJson || '[]') as string[]);
  for (const k of nebelFuerImport(plan, nebelKomplett)) nebel.add(k);

  db.transaction(() => {
    db.prepare(
      `UPDATE boards SET cols = ?, rows = ?, seed = ?, tiles_json = ?, highlights_json = ?, fog_json = ?, plan_map_id = ?
        WHERE id = ?`,
    ).run(
      plan.cols,
      plan.rows,
      plan.seed,
      JSON.stringify(plan.felder),
      JSON.stringify(plan.hervorhebungen),
      JSON.stringify(encodeCellSet(nebel)),
      mapId,
      board.id,
    );
    db.prepare('DELETE FROM board_images WHERE board_id = ?').run(board.id);
    const ein = db.prepare(
      `INSERT INTO board_images (board_id, asset_slug, modus, x, y, w, h, rotation, opacity, z, hidden)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const { b, slug } of kopien) {
      ein.run(board.id, slug, b.modus, b.x, b.y, b.w, b.h, b.rotation, b.opacity, b.z, b.hidden ? 1 : 0);
    }
    db.prepare("DELETE FROM board_overlays WHERE board_id = ? AND kind = 'label'").run(board.id);
    const label = db.prepare("INSERT INTO board_overlays (board_id, kind, data_json) VALUES (?, 'label', ?)");
    for (const l of plan.beschriftungen) label.run(board.id, JSON.stringify({ x: l.x, y: l.y, text: l.text }));
  })();
  bumpRev(board.id);
  for (const slug of alteBilder) loescheAsset(slug);
}

/** A new scene of `groupId` from a plan, linked to it. Does NOT switch the table to it. */
export function szeneAusPlan(
  mapId: number,
  groupId: number,
  opt: { name: string; nebelKomplett: boolean },
  wer: Uploader,
): BoardRow {
  const plan = ladePlan(mapId);
  if (!plan) throw new PlanFehler('Der Ortsplan ist noch leer.');
  const board = createScene(groupId, opt.name);
  schreibePlanInSzene(board, plan, mapId, opt.nebelKomplett, wer);
  return getBoardById(board.id)!;
}

/** "Aus dem Ortsplan neu laden": replaces a linked scene's map layer, keeps fog and tokens. */
export function szeneNeuLaden(boardId: number, wer: Uploader): BoardRow {
  const board = getBoardById(boardId);
  if (!board) throw new PlanFehler('Szene nicht gefunden.');
  const mapId = (db.prepare('SELECT plan_map_id FROM boards WHERE id = ?').get(boardId) as { plan_map_id: number | null })
    .plan_map_id;
  if (mapId === null) throw new PlanFehler('Die Szene ist mit keinem Ortsplan verbunden.');
  const plan = ladePlan(mapId);
  if (!plan) throw new PlanFehler('Der Ortsplan ist noch leer.');
  schreibePlanInSzene(board, plan, mapId, false, wer);
  return getBoardById(boardId)!;
}

/** Largest side, in fields, up to which a picture map comes to the table at its true scale. */
const BILD_MAX_FELDER = 200;
/** Width in fields of a picture map without a usable scale. */
const BILD_STANDARD_FELDER = 40;

/**
 * A new scene of `groupId` with a picture map as its background image. At its
 * true scale (1 field = 1 m) when the map has one and it fits; otherwise
 * fitted to a 40-field-wide grid. Not linked: a picture map is no plan, so
 * there is nothing to sync. Does NOT switch the table to it.
 */
export function szeneAusKartenbild(mapId: number, groupId: number, name: string, wer: Uploader): BoardRow {
  const karte = db.prepare("SELECT breite, hoehe, km_pro_px, kachel_version, art FROM maps WHERE id = ? AND geloescht_at IS NULL").get(mapId) as
    | { breite: number; hoehe: number; km_pro_px: number | null; kachel_version: number; art: string }
    | undefined;
  if (!karte || karte.art !== 'bild') throw new PlanFehler('Das ist keine Bildkarte.');
  const original = karte.kachel_version > 0 ? einzelAsset('map', mapId, 'original') : null;
  if (!original || karte.breite <= 0 || karte.hoehe <= 0) throw new PlanFehler('Diese Karte hat noch kein Bild.');

  const meterProPx = karte.km_pro_px ? karte.km_pro_px * 1000 : 0;
  let w = karte.breite * meterProPx;
  let h = karte.hoehe * meterProPx;
  if (!(w >= 1 && h >= 1 && w <= BILD_MAX_FELDER && h <= BILD_MAX_FELDER)) {
    w = BILD_STANDARD_FELDER;
    h = (BILD_STANDARD_FELDER * karte.hoehe) / karte.breite;
  }
  const cols = Math.max(1, Math.ceil(w - 1e-9));
  const rows = Math.max(1, Math.ceil(h - 1e-9));

  const board = createScene(groupId, name);
  updateBoardSettings(board.id, { cols, rows });
  const titel =
    (assetsDb()?.prepare("SELECT titel FROM assets WHERE owner_type = 'map' AND owner_id = ? AND rolle = 'original'").get(mapId) as
      | { titel: string }
      | undefined)?.titel || 'Karte';
  const slug = legeAssetAn({
    ownerType: 'board',
    ownerId: board.id,
    titel,
    mime: original.mime,
    data: original.data,
    breite: karte.breite,
    hoehe: karte.hoehe,
    uploaderUserId: wer.id,
    uploaderName: wer.name,
  });
  if (!slug) throw new PlanFehler('Das Bild konnte nicht kopiert werden.');
  createImage(board.id, { assetSlug: slug, modus: 'hintergrund', x: 0, y: 0, w, h, rotation: 0, opacity: 1 });
  return getBoardById(board.id)!;
}
