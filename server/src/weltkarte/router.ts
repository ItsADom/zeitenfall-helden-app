// World map REST API, mounted at /api/weltkarte below the instance gate.
//
// Every read and every write resolves the viewer first (zugriff.ts), loads
// the affected places in full (daten.ts), and lets the shared rules decide
// (shared/src/weltkarte.ts). Players name the group they look as with
// `?gruppe=<id>` on every request; a GM without it sees everything.
//
// Status codes: something the viewer may not see -> 404 (never confirm it
// exists); something visible but not editable -> 403.
import express, { Router } from 'express';
import sharp from 'sharp';
import type { Request, Response } from 'express';
import {
  betroffeneGruppen,
  darfEintragAnlegen,
  darfEintragBearbeiten,
  darfOrtBearbeiten,
  eintragSichtbar,
  fuerBetrachter,
  istEintragKategorie,
  istOrtTyp,
  ortSichtbar,
  KARTENBILD_MAX_MB,
  besitzerNeuerKarte,
  darfEntwurfSetzen,
  darfKarteBearbeiten,
  darfUnterkarteAnlegen,
  gruppenMitKarte,
  karteSichtbar,
  kmProPxFuerPlan,
  planFuerWeltkarte,
  planPxProFeld,
} from 'shared';
import type { KartenBetrachter, KartenOrtVoll } from 'shared';
import { requireAuth, requireGm } from '../auth.js';
import type { SessionUser } from '../auth.js';
import { db } from '../db.js';
import { karteInfo, ladeKarte, ladeKartenBaum, ladeOrteVoll, listeKarten, mapVonOrt, ortVonEintrag } from './daten.js';
import type { KarteZeile } from './daten.js';
import { KartenBildFehler, KartenMasseGeaendert, ladeKachel, speichereKartenbild } from './kacheln.js';
import { meldeKartenAenderung, pruefeAbos } from './live.js';
import { ladeAsset } from '../assets/store.js';
import { ladePlan } from './plaene.js';
import { betrachterFuer, kartenGruppenFuer } from './zugriff.js';
import {
  GRENZEN,
  betrachter,
  idParam,
  istGmGesamt,
  koordinate,
  nichtGefunden,
  nutzer,
  sichtbareKarte,
  textFeld,
  ungueltig,
  verboten,
} from './anfrage.js';

export const weltkarteApi = Router();

/**
 * For tiles, which carry no group in their URL (they are cached per URL, and
 * an image is the same for every group that may see it): visible if ANY view
 * this user has may see the map. That is no more than switching the group
 * selector would show.
 */
function karteFuerNutzerSichtbar(id: number, user: SessionUser): boolean {
  const baum = ladeKartenBaum();
  if (user.isGm) return karteSichtbar(id, baum, { istGm: true, gruppeId: null });
  return kartenGruppenFuer(user).some((g) => karteSichtbar(id, baum, { istGm: false, gruppeId: g.id }));
}

function sichtbar(ort: KartenOrtVoll, b: KartenBetrachter): boolean {
  return fuerBetrachter([ort], b).length > 0;
}

/** The place as this viewer receives it — the answer to every write. */
function ortAntwort(mapId: number, ortId: number, b: KartenBetrachter) {
  return { ort: fuerBetrachter(ladeOrteVoll(mapId, ortId), b)[0] ?? null };
}

const festeGruppen = () => kartenGruppenFuer({ id: 0, isGm: true }).map((g) => g.id);

/** Groups that see this map now; taken before a change, for karteGeaendert. */
export function gruppenVorher(mapId: number): Set<number> {
  return gruppenMitKarte(mapId, ladeKartenBaum(), festeGruppen());
}

/**
 * A map changed (image, scale, name, draft flag, order, created, deleted).
 * Its own viewers refetch. A sub-map is also listed in its place's panel on
 * the parent map, so the parent's viewers whose view may differ (the groups
 * that saw it before or see it now) get a ping there, and subscribers who
 * lost it are dropped.
 */
export function karteGeaendert(mapId: number, vorher: Set<number> = new Set()): void {
  meldeKartenAenderung(mapId, 'alle');
  const karte = db.prepare('SELECT ort_id FROM maps WHERE id = ?').get(mapId) as { ort_id: number | null } | undefined;
  if (karte?.ort_id == null) return;
  const eltern = mapVonOrt(karte.ort_id);
  if (eltern !== undefined) {
    const nachher = gruppenMitKarte(mapId, ladeKartenBaum(), festeGruppen());
    meldeKartenAenderung(eltern, new Set([...vorher, ...nachher]));
  }
  pruefeAbos();
}

/** Parses a map's draft flag from a body; undefined = absent, null = invalid. */
function wahrheitswert(v: unknown): boolean | undefined | null {
  if (v === undefined) return undefined;
  return typeof v === 'boolean' ? v : null;
}

/**
 * A place (or one entry on it) changed. `vorher` is the full place as loaded
 * before the write; the state after is loaded here. Only groups whose view
 * may differ get a ping, including those that just lost sight of it.
 */
function ortGeaendert(mapId: number, vorher: KartenOrtVoll | undefined, ortId: number, eintragId?: number): void {
  const nachher = ladeOrteVoll(mapId, ortId)[0];
  meldeKartenAenderung(mapId, betroffeneGruppen(vorher, nachher, eintragId));
  // A place's visibility decides the sub-maps hanging on it: drop live
  // subscribers who just lost sight of one (REST answers 404 to them anyway).
  pruefeAbos();
}

/**
 * `aufdecken` in a create body: the group the GM's lens is on, revealed to in
 * the same step. null = none; undefined = the request was answered (refused).
 * GM full view only, and only a fixed group.
 */
function anfangsGruppe(req: Request, res: Response, b: KartenBetrachter): number | null | undefined {
  const roh: unknown = req.body?.aufdecken;
  if (roh === undefined || roh === null) return null;
  if (!istGmGesamt(b)) {
    verboten(res);
    return undefined;
  }
  if (!Number.isInteger(roh) || (roh as number) <= 0 || !betrachterFuer(nutzer(req), roh as number)) {
    nichtGefunden(res, 'Gruppe nicht gefunden');
    return undefined;
  }
  return roh as number;
}

function beruehreOrt(ortId: number): void {
  db.prepare("UPDATE map_places SET updated_at = datetime('now') WHERE id = ?").run(ortId);
}

// ── Groups & maps ───────────────────────────────────────────────────────────

weltkarteApi.get('/gruppen', requireAuth, (req, res) => {
  res.json({ gruppen: kartenGruppenFuer(nutzer(req)) });
});

// The maps this viewer may see: top-level maps and every sub-map whose chain
// of places is visible (phase 2). Players name their group like everywhere.
weltkarteApi.get('/karten', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const baum = ladeKartenBaum();
  // The GM's lens needs to know which groups see each map; by the same rule
  // every route uses, so it can't drift from what players get.
  const gruppen = istGmGesamt(b) ? festeGruppen() : null;
  const mitSicht = (info: ReturnType<typeof karteInfo>) =>
    gruppen ? { ...info, sichtbarFuer: [...gruppenMitKarte(info.id, baum, gruppen)] } : info;
  const karten = listeKarten()
    .filter((k) => karteSichtbar(k.id, baum, b))
    .map((k) => {
      const ort = k.ort_id === null ? undefined : baum.orte.get(k.ort_id);
      if (!ort) return mitSicht(karteInfo(k));
      // The place under the name this viewer knows (a reveal label), never more.
      const gesehen = fuerBetrachter(ladeOrteVoll(ort.mapId, ort.id), b)[0];
      return mitSicht(karteInfo(k, { elternId: ort.mapId, ortName: gesehen?.name ?? '' }));
    });
  res.json({ karten });
});

weltkarteApi.post('/karten', requireAuth, requireGm, (req, res) => {
  const name = textFeld(req.body?.name, GRENZEN.name, true);
  if (!name) return ungueltig(res, 'Name fehlt oder ist zu lang.');
  // A new top-level map (continent, plane, …) goes to the end of the order.
  // Never a draft: top-level maps are visible to every group at once.
  const id = Number(
    db
      .prepare(
        `INSERT INTO maps (name, erstellt_von, sort)
         VALUES (?, ?, (SELECT COALESCE(MAX(sort) + 1, 0) FROM maps WHERE ort_id IS NULL AND geloescht_at IS NULL))`,
      )
      .run(name, nutzer(req).id).lastInsertRowid,
  );
  res.status(201).json({ karte: karteInfo(ladeKarte(id)!) });
});

// Rename, scale, draft flag. The GM's full view edits every map; a group its
// own sub-maps (shared notebook); a GM preview nothing.
weltkarteApi.patch('/karten/:id', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const karte = sichtbareKarte(idParam(req.params.id), b);
  if (!karte) return nichtGefunden(res);
  const knoten = { gruppeId: karte.gruppe_id, ortId: karte.ort_id };
  if (!darfKarteBearbeiten(knoten, b)) return verboten(res);
  const name = textFeld(req.body?.name, GRENZEN.name, false);
  if (name === null || name === '') return ungueltig(res, 'Name fehlt oder ist zu lang.');
  const km = req.body?.kmProPx;
  if (km !== undefined && km !== null && !(typeof km === 'number' && Number.isFinite(km) && km > 0)) {
    return ungueltig(res, 'Ungültiger Maßstab.');
  }
  // A plan's scale follows from its grid (1 field = 1 Schritt = 1 m).
  if (km !== undefined && karte.art !== 'bild') return ungueltig(res, 'Ein Ortsplan hat einen festen Maßstab.');
  const entwurf = wahrheitswert(req.body?.entwurf);
  if (entwurf === null) return ungueltig(res, 'Ungültiger Entwurfsstatus.');
  if (entwurf !== undefined && !darfEntwurfSetzen(knoten, b)) return verboten(res);
  const vorher = gruppenVorher(karte.id);
  db.prepare(
    `UPDATE maps SET name = COALESCE(?, name), km_pro_px = CASE WHEN ? THEN ? ELSE km_pro_px END,
                     entwurf = COALESCE(?, entwurf), updated_at = datetime('now') WHERE id = ?`,
  ).run(name ?? null, km !== undefined ? 1 : 0, km ?? null, entwurf === undefined ? null : entwurf ? 1 : 0, karte.id);
  karteGeaendert(karte.id, vorher);
  res.json({ karte: karteInfo(ladeKarte(karte.id)!) });
});

// A map is deleted softly, like places: whatever hangs below it (its
// places, their maps) disappears with it and comes back on a restore.
// A top-level map goes too, as long as another one is left.
weltkarteApi.delete('/karten/:id', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const karte = sichtbareKarte(idParam(req.params.id), b);
  if (!karte) return nichtGefunden(res);
  if (!darfKarteBearbeiten({ gruppeId: karte.gruppe_id }, b)) return verboten(res);
  if (karte.ort_id === null) {
    if (!istGmGesamt(b)) return verboten(res);
    const andere = db
      .prepare('SELECT COUNT(*) AS n FROM maps WHERE ort_id IS NULL AND geloescht_at IS NULL AND id != ?')
      .get(karte.id) as { n: number };
    if (andere.n === 0) return ungueltig(res, 'Die letzte Karte lässt sich nicht löschen.');
  }
  const vorher = gruppenVorher(karte.id);
  db.prepare("UPDATE maps SET geloescht_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(karte.id);
  karteGeaendert(karte.id, vorher);
  res.json({ ok: true });
});

weltkarteApi.put(
  '/karten/:id/bild',
  requireAuth,
  // Own body parser like the other image uploads; a whole world map at full
  // resolution needs far more than the 3 MB of a wiki picture. A reverse
  // proxy in front needs the same size (DEPLOYMENT.md, nginx server block).
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: `${KARTENBILD_MAX_MB}mb` }),
  async (req, res) => {
    const b = betrachter(req, res);
    if (!b) return;
    const karte = sichtbareKarte(idParam(req.params.id), b);
    if (!karte) return nichtGefunden(res);
    if (!darfKarteBearbeiten({ gruppeId: karte.gruppe_id }, b)) return verboten(res);
    // A plan's picture is rendered from the plan (phase 2, step 7), not uploaded.
    if (karte.art !== 'bild') return ungueltig(res, 'Das Bild eines Ortsplans entsteht aus dem Plan.');
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return ungueltig(res, 'Kein Bild erhalten (PNG, JPEG oder WebP).');
    }
    try {
      const u = nutzer(req);
      const ergebnis = await speichereKartenbild(karte.id, req.body, String(req.headers['content-type']), {
        id: u.id,
        name: u.displayName,
      });
      karteGeaendert(karte.id, gruppenVorher(karte.id));
      res.json({ karte: karteInfo(ladeKarte(karte.id)!), kacheln: ergebnis.kacheln });
    } catch (err) {
      if (err instanceof KartenMasseGeaendert) return void res.status(409).json({ error: err.message });
      if (err instanceof KartenBildFehler) return ungueltig(res, err.message);
      console.error('[weltkarte] Upload fehlgeschlagen:', err);
      res.status(500).json({ error: 'Das Bild konnte nicht verarbeitet werden.' });
    }
  },
);

// A map's image is the same for everyone who may see the map; places are
// what's secret. The version in the path makes each URL immutable, so
// browsers may keep tiles. Sub-maps (phase 2) are checked like every route.
weltkarteApi.get('/karten/:id/kacheln/:v/:z/:x/:y', requireAuth, (req, res) => {
  const [id, v, z, x, y] = [req.params.id, req.params.v, req.params.z, req.params.x, req.params.y].map(idParam);
  if (id === null || v === null || z === null || x === null || y === null) return nichtGefunden(res);
  if (!karteFuerNutzerSichtbar(id, nutzer(req))) return nichtGefunden(res);
  const karte = ladeKarte(id);
  if (!karte || karte.kachel_version !== v) return nichtGefunden(res);
  const daten = ladeKachel(id, v, z, x, y);
  if (!daten) return nichtGefunden(res);
  res.set('Content-Type', 'image/webp');
  res.set('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(daten);
});

// ── Place plans (phase 2) ───────────────────────────────────────────────────
//
// What the world map shows of a plan: player-visible data only (no hidden
// images, no secret labels), for everyone who may see the map. The browser
// renders the picture from it (client/src/weltkarte/planBild.ts); the same
// data gives the same picture whoever renders it.

/** A visible plan map, or undefined (answer 404). */
function sichtbarerPlan(req: Request, b: KartenBetrachter): KarteZeile | undefined {
  const karte = sichtbareKarte(idParam(req.params.id), b);
  return karte?.art === 'plan' ? karte : undefined;
}

weltkarteApi.get('/karten/:id/plan', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const karte = sichtbarerPlan(req, b);
  if (!karte) return nichtGefunden(res);
  const plan = ladePlan(karte.id);
  res.json({
    plan: plan ? planFuerWeltkarte(plan) : null,
    pxProFeld: plan ? planPxProFeld(plan.cols, plan.rows) : null,
  });
});

// The bytes of a plan image, for the renderer. Only images of this plan that
// the picture shows (never a hidden one), only for viewers of the map.
weltkarteApi.get('/karten/:id/plan/bilder/:slug', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const karte = sichtbarerPlan(req, b);
  const slug = String(req.params.slug);
  const zeile = karte
    ? (db.prepare('SELECT hidden FROM map_plan_images WHERE map_id = ? AND asset_slug = ?').get(karte.id, slug) as
        | { hidden: number }
        | undefined)
    : undefined;
  const asset = zeile && !zeile.hidden ? ladeAsset(slug) : null;
  if (!asset || asset.ownerType !== 'map' || asset.ownerId !== karte!.id) return nichtGefunden(res);
  res.set('Content-Type', asset.mime);
  res.set('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(asset.data);
});

// "Bild erneuern": the rendered picture of a plan. Editors of the map only
// (a viewer could otherwise replace a GM plan's picture with anything). The
// size must match the plan's grid at its fixed px per field, so the scale is
// exact and set here, not calibrated.
weltkarteApi.put(
  '/karten/:id/planbild',
  requireAuth,
  express.raw({ type: ['image/png', 'image/webp'], limit: '32mb' }),
  async (req, res) => {
    const b = betrachter(req, res);
    if (!b) return;
    const karte = sichtbarerPlan(req, b);
    if (!karte) return nichtGefunden(res);
    if (!darfKarteBearbeiten({ gruppeId: karte.gruppe_id }, b)) return verboten(res);
    const plan = ladePlan(karte.id);
    if (!plan) return ungueltig(res, 'Der Ortsplan ist noch leer.');
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return ungueltig(res, 'Kein Bild erhalten.');
    const pxProFeld = planPxProFeld(plan.cols, plan.rows);
    const soll = { breite: plan.cols * pxProFeld, hoehe: plan.rows * pxProFeld };
    const ist = await sharp(req.body).metadata().catch(() => null);
    if (!ist || ist.width !== soll.breite || ist.height !== soll.hoehe) {
      return ungueltig(res, `Das Bild muss ${soll.breite}×${soll.hoehe} Bildpunkte groß sein.`);
    }
    try {
      const u = nutzer(req);
      const vorher = gruppenVorher(karte.id);
      await speichereKartenbild(karte.id, req.body, String(req.headers['content-type']), { id: u.id, name: u.displayName }, {
        kmProPx: kmProPxFuerPlan(pxProFeld),
      });
      karteGeaendert(karte.id, vorher);
      res.json({ karte: karteInfo(ladeKarte(karte.id)!) });
    } catch (err) {
      if (err instanceof KartenBildFehler) return ungueltig(res, err.message);
      console.error('[weltkarte] Planbild fehlgeschlagen:', err);
      res.status(500).json({ error: 'Das Bild konnte nicht verarbeitet werden.' });
    }
  },
);

// ── Places ──────────────────────────────────────────────────────────────────

weltkarteApi.get('/karten/:id/orte', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const karte = sichtbareKarte(idParam(req.params.id), b);
  if (!karte) return nichtGefunden(res);
  res.json({ orte: fuerBetrachter(ladeOrteVoll(karte.id), b) });
});

weltkarteApi.post('/karten/:id/orte', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const karte = sichtbareKarte(idParam(req.params.id), b);
  if (!karte) return nichtGefunden(res);
  // A GM preview is read-only; a GM creates places in the full view.
  if (b.istGm && b.gruppeId !== null) return verboten(res);
  const x = koordinate(req.body?.x, karte.breite);
  const y = koordinate(req.body?.y, karte.hoehe);
  const name = textFeld(req.body?.name, GRENZEN.name, true);
  const typ = req.body?.typ ?? 'sonstiges';
  if (x === null || y === null) return ungueltig(res, 'Position liegt außerhalb der Karte.');
  if (!name) return ungueltig(res, 'Name fehlt oder ist zu lang.');
  if (!istOrtTyp(typ)) return ungueltig(res, 'Unbekannter Ortstyp.');
  if (req.body?.fuerAlle !== undefined && !istGmGesamt(b)) return verboten(res);
  const aufdecken = anfangsGruppe(req, res, b);
  if (aufdecken === undefined) return;
  const ortId = db.transaction(() => {
    const id = Number(
      db
        .prepare(
          `INSERT INTO map_places (map_id, x, y, typ, name, owner_group_id, fuer_alle, erstellt_von)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        // GM places have no owner; a player's place belongs to the group they look as.
        .run(karte.id, x, y, typ, name, b.gruppeId, req.body?.fuerAlle ? 1 : 0, nutzer(req).id).lastInsertRowid,
    );
    // Created with the GM's lens on: revealed to that group in the same step.
    if (aufdecken !== null) db.prepare('INSERT INTO map_place_reveals (place_id, group_id) VALUES (?, ?)').run(id, aufdecken);
    return id;
  })();
  ortGeaendert(karte.id, undefined, ortId);
  res.status(201).json(ortAntwort(karte.id, ortId, b));
});

/** Loads a place for a write: 404 if missing or hidden from this viewer. */
function ortFuerSchreiben(req: Request, res: Response, b: KartenBetrachter): KartenOrtVoll | null {
  const ortId = idParam(req.params.id);
  const mapId = ortId === null ? undefined : mapVonOrt(ortId);
  const ort = mapId === undefined || !sichtbareKarte(mapId, b) ? undefined : ladeOrteVoll(mapId, ortId!)[0];
  if (!ort || !sichtbar(ort, b)) {
    nichtGefunden(res);
    return null;
  }
  return ort;
}

weltkarteApi.patch('/orte/:id', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const ort = ortFuerSchreiben(req, res, b);
  if (!ort) return;
  if (!darfOrtBearbeiten(ort, b)) return verboten(res);
  const mapId = mapVonOrt(ort.id)!;
  const karte = ladeKarte(mapId);
  if (!karte) return nichtGefunden(res);

  const body = req.body ?? {};
  if (body.zeitlinie !== undefined && body.zeitlinie !== null) return ortInZeitlinieAendern(req, res, ort, karte, b);
  const x = body.x === undefined ? ort.x : koordinate(body.x, karte.breite);
  const y = body.y === undefined ? ort.y : koordinate(body.y, karte.hoehe);
  const name = textFeld(body.name, GRENZEN.name, false);
  const typ = body.typ ?? ort.typ;
  if (x === null || y === null) return ungueltig(res, 'Position liegt außerhalb der Karte.');
  if (name === null || name === '') return ungueltig(res, 'Name fehlt oder ist zu lang.');
  if (!istOrtTyp(typ)) return ungueltig(res, 'Unbekannter Ortstyp.');
  if (body.fuerAlle !== undefined) {
    if (!istGmGesamt(b)) return verboten(res);
    if (ort.gruppeId !== null) return ungueltig(res, 'Ein Gruppenort bleibt bei seiner Gruppe.');
  }
  const fuerAlle = body.fuerAlle === undefined ? ort.fuerAlle : !!body.fuerAlle;
  db.prepare(
    `UPDATE map_places SET x = ?, y = ?, typ = ?, name = ?, fuer_alle = ?, updated_at = datetime('now')
      WHERE id = ?`,
  ).run(x, y, typ, name ?? ort.name, fuerAlle ? 1 : 0, ort.id);
  ortGeaendert(mapId, ort, ort.id);
  res.json(ortAntwort(mapId, ort.id, b));
});

/**
 * A place edit under the GM's lens (phase 4, 2b): type and position become
 * the group's deviation (equal to the canon = none), a name becomes the
 * group's label (which needs the group to know the place). Nothing in the
 * canon changes. GM places only: a group place lives in its group's timeline
 * alone and is edited directly.
 */
function ortInZeitlinieAendern(req: Request, res: Response, ort: KartenOrtVoll, karte: KarteZeile, b: KartenBetrachter): void {
  if (!istGmGesamt(b)) return verboten(res);
  const body = req.body ?? {};
  const g = gruppeAusParam(req, res, body.zeitlinie);
  if (g === undefined) return;
  if (ort.gruppeId !== null) return ungueltig(res, 'Ein Gruppenort hat keine Zeitlinien.');
  if (body.fuerAlle !== undefined) return ungueltig(res, 'Sichtbarkeit gilt nicht pro Zeitlinie.');
  const alt = ort.abweichungen.find((a) => a.gruppeId === g);
  let typ = alt?.typ ?? null;
  let lx = alt?.x ?? null;
  let ly = alt?.y ?? null;
  if (body.typ !== undefined) {
    if (!istOrtTyp(body.typ)) return ungueltig(res, 'Unbekannter Ortstyp.');
    typ = body.typ === ort.typ ? null : body.typ;
  }
  if ((body.x === undefined) !== (body.y === undefined)) return ungueltig(res, 'Position braucht x und y.');
  if (body.x !== undefined) {
    const x = koordinate(body.x, karte.breite);
    const y = koordinate(body.y, karte.hoehe);
    if (x === null || y === null) return ungueltig(res, 'Position liegt außerhalb der Karte.');
    const gleich = x === ort.x && y === ort.y;
    lx = gleich ? null : x;
    ly = gleich ? null : y;
  }
  let label: string | null | undefined;
  if (body.name !== undefined) {
    const name = textFeld(body.name, GRENZEN.label, false);
    if (!name) return ungueltig(res, 'Name fehlt oder ist zu lang.');
    if (!ortSichtbar(ort, g)) return ungueltig(res, 'Die Gruppe kennt den Ort noch nicht.');
    label = name === ort.name ? null : name;
  }
  db.transaction(() => {
    if (typ === null && lx === null) {
      db.prepare('DELETE FROM map_place_deviations WHERE place_id = ? AND group_id = ?').run(ort.id, g);
    } else {
      db.prepare(
        `INSERT INTO map_place_deviations (place_id, group_id, typ, x, y) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (place_id, group_id) DO UPDATE
             SET typ = excluded.typ, x = excluded.x, y = excluded.y, updated_at = datetime('now')`,
      ).run(ort.id, g, typ, lx, ly);
    }
    // The label lives on the reveal row. A real label on a place the group
    // knows through fuer_alle creates one (shown on its chip); back to the
    // canon name never does, or a hidden reveal would outlive fuer_alle.
    if (label === null) {
      db.prepare('UPDATE map_place_reveals SET label = NULL WHERE place_id = ? AND group_id = ?').run(ort.id, g);
    } else if (label !== undefined) {
      db.prepare(
        `INSERT INTO map_place_reveals (place_id, group_id, label) VALUES (?, ?, ?)
           ON CONFLICT (place_id, group_id) DO UPDATE SET label = excluded.label`,
      ).run(ort.id, g, label);
    }
    beruehreOrt(ort.id);
  })();
  const mapId = mapVonOrt(ort.id)!;
  ortGeaendert(mapId, ort, ort.id);
  res.json(ortAntwort(mapId, ort.id, b));
}

/** A fixed group from a request value; undefined = answered (404). */
function gruppeAusParam(req: Request, res: Response, roh: unknown): number | undefined {
  const n = typeof roh === 'string' && /^\d{1,10}$/.test(roh) ? Number(roh) : roh;
  if (!Number.isInteger(n) || (n as number) <= 0 || !betrachterFuer(nutzer(req), n as number)) {
    nichtGefunden(res, 'Gruppe nicht gefunden');
    return undefined;
  }
  return n as number;
}

const ORT_KANON_FELDER = ['typ', 'lage', 'eintraege', 'name'] as const;
type OrtKanonFeld = (typeof ORT_KANON_FELDER)[number];

// „Zurück zum Kanon" for a place in one group's timeline. Body
// { felder?: ('typ' | 'lage' | 'eintraege' | 'name')[] }; without it: type,
// position and the entries marked „gilt nicht für" (the name is the group's
// label, knowledge rather than state, and is only cleared when asked for).
weltkarteApi.delete('/orte/:id/zeitlinie/:gruppeId', requireAuth, requireGm, (req, res) => {
  const b: KartenBetrachter = { istGm: true, gruppeId: null };
  const ort = ortFuerSchreiben(req, res, b);
  if (!ort) return;
  const g = gruppeAusParam(req, res, req.params.gruppeId);
  if (g === undefined) return;
  const roh: unknown = req.body?.felder;
  const felder: OrtKanonFeld[] = roh === undefined ? ['typ', 'lage', 'eintraege'] : Array.isArray(roh) ? (roh as OrtKanonFeld[]) : [];
  if (!felder.length || !felder.every((f) => (ORT_KANON_FELDER as readonly string[]).includes(f))) {
    return ungueltig(res, 'Unbekannte Felder.');
  }
  db.transaction(() => {
    const sets = [...(felder.includes('typ') ? ['typ = NULL'] : []), ...(felder.includes('lage') ? ['x = NULL', 'y = NULL'] : [])];
    if (sets.length) {
      db.prepare(`UPDATE map_place_deviations SET ${sets.join(', ')} WHERE place_id = ? AND group_id = ?`).run(ort.id, g);
      db.prepare('DELETE FROM map_place_deviations WHERE place_id = ? AND group_id = ? AND typ IS NULL AND x IS NULL').run(ort.id, g);
    }
    if (felder.includes('eintraege')) {
      db.prepare(
        'DELETE FROM map_entry_invalid WHERE group_id = ? AND entry_id IN (SELECT id FROM map_entries WHERE place_id = ?)',
      ).run(g, ort.id);
    }
    if (felder.includes('name')) db.prepare('UPDATE map_place_reveals SET label = NULL WHERE place_id = ? AND group_id = ?').run(ort.id, g);
    beruehreOrt(ort.id);
  })();
  const mapId = mapVonOrt(ort.id)!;
  ortGeaendert(mapId, ort, ort.id);
  res.json(ortAntwort(mapId, ort.id, b));
});

// „Gilt nicht für": GM entries of this place that stop (or start again) being
// true in one group's world. Body { ungueltig?: number[], gueltig?: number[] }.
// One request for the cleanup checklist, so it lands as one change.
weltkarteApi.put('/orte/:id/zeitlinie/:gruppeId/eintraege', requireAuth, requireGm, (req, res) => {
  const b: KartenBetrachter = { istGm: true, gruppeId: null };
  const ort = ortFuerSchreiben(req, res, b);
  if (!ort) return;
  const g = gruppeAusParam(req, res, req.params.gruppeId);
  if (g === undefined) return;
  const liste = (v: unknown): number[] | null =>
    v === undefined ? [] : Array.isArray(v) && v.every((n) => Number.isInteger(n)) ? (v as number[]) : null;
  const aus = liste(req.body?.ungueltig);
  const an = liste(req.body?.gueltig);
  if (!aus || !an || !aus.length && !an.length) return ungueltig(res, 'Keine Einträge angegeben.');
  const gmEintraege = new Set(ort.eintraege.filter((e) => e.gruppeId === null).map((e) => e.id));
  if (![...aus, ...an].every((id) => gmEintraege.has(id))) return ungueltig(res, 'Nur Einträge der Spielleitung an diesem Ort.');
  db.transaction(() => {
    const setze = db.prepare('INSERT INTO map_entry_invalid (entry_id, group_id) VALUES (?, ?) ON CONFLICT DO NOTHING');
    const loesche = db.prepare('DELETE FROM map_entry_invalid WHERE entry_id = ? AND group_id = ?');
    for (const id of aus) setze.run(id, g);
    for (const id of an) loesche.run(id, g);
    beruehreOrt(ort.id);
  })();
  const mapId = mapVonOrt(ort.id)!;
  ortGeaendert(mapId, ort, ort.id);
  res.json(ortAntwort(mapId, ort.id, b));
});

weltkarteApi.delete('/orte/:id', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const ort = ortFuerSchreiben(req, res, b);
  if (!ort) return;
  if (!darfOrtBearbeiten(ort, b)) return verboten(res);
  const mapId = mapVonOrt(ort.id)!;
  db.prepare("UPDATE map_places SET geloescht_at = datetime('now') WHERE id = ?").run(ort.id);
  ortGeaendert(mapId, ort, ort.id);
  res.json({ ok: true });
});

// Reveal a GM place to one group (optionally under another name), or take it back.
weltkarteApi.put('/orte/:id/aufdeckung/:gruppeId', requireAuth, requireGm, (req, res) => {
  const b: KartenBetrachter = { istGm: true, gruppeId: null };
  const ort = ortFuerSchreiben(req, res, b);
  if (!ort) return;
  const gruppeId = idParam(req.params.gruppeId);
  if (gruppeId === null || !betrachterFuer(nutzer(req), gruppeId)) return nichtGefunden(res);
  if (ort.gruppeId !== null) return ungueltig(res, 'Ein Gruppenort bleibt bei seiner Gruppe.');
  const label = textFeld(req.body?.label ?? '', GRENZEN.label, false);
  if (label === null) return ungueltig(res, 'Der Name ist zu lang.');
  db.prepare(
    `INSERT INTO map_place_reveals (place_id, group_id, label) VALUES (?, ?, ?)
       ON CONFLICT (place_id, group_id) DO UPDATE SET label = excluded.label`,
  ).run(ort.id, gruppeId, label || null);
  beruehreOrt(ort.id);
  const mapId = mapVonOrt(ort.id)!;
  ortGeaendert(mapId, ort, ort.id);
  res.json(ortAntwort(mapId, ort.id, b));
});

weltkarteApi.delete('/orte/:id/aufdeckung/:gruppeId', requireAuth, requireGm, (req, res) => {
  const b: KartenBetrachter = { istGm: true, gruppeId: null };
  const ort = ortFuerSchreiben(req, res, b);
  if (!ort) return;
  const gruppeId = idParam(req.params.gruppeId);
  if (gruppeId === null) return nichtGefunden(res);
  db.prepare('DELETE FROM map_place_reveals WHERE place_id = ? AND group_id = ?').run(ort.id, gruppeId);
  beruehreOrt(ort.id);
  const mapId = mapVonOrt(ort.id)!;
  ortGeaendert(mapId, ort, ort.id);
  res.json(ortAntwort(mapId, ort.id, b));
});

// ── Adopting group content (phase 3, round 2) ───────────────────────────────
//
// The GM makes something a group created part of the GM's content, so it can
// be shared without copies. The rule all three keep: at the moment of the
// operation no group gains sight of anything it couldn't see before.

/**
 * GM entries that hung on a group place were, in practice, visible to that
 * group at most (nobody else sees a group place). Before they leave that
 * shelter (merge) or the place opens up (convert), narrow their stored
 * visibility to exactly that: the group if it saw them, else nobody. Covers
 * soft-deleted entries too, so nothing wakes up wider later.
 */
function engeGmEintraegeEin(ortId: number, gruppeId: number): void {
  const gm = db
    .prepare('SELECT id, fuer_alle FROM map_entries WHERE place_id = ? AND owner_group_id IS NULL')
    .all(ortId) as { id: number; fuer_alle: number }[];
  const hatGruppe = db.prepare('SELECT 1 FROM map_entry_groups WHERE entry_id = ? AND group_id = ?');
  const loesche = db.prepare('DELETE FROM map_entry_groups WHERE entry_id = ?');
  const fuege = db.prepare('INSERT INTO map_entry_groups (entry_id, group_id) VALUES (?, ?)');
  const setze = db.prepare('UPDATE map_entries SET fuer_alle = 0 WHERE id = ?');
  for (const e of gm) {
    const sah = e.fuer_alle === 1 || !!hatGruppe.get(e.id, gruppeId);
    loesche.run(e.id);
    if (sah) fuege.run(e.id, gruppeId);
    setze.run(e.id);
  }
}

/** A live group place for an adopting operation, or null (answered). */
function gruppenortFuerUebernahme(req: Request, res: Response): KartenOrtVoll | null {
  const b: KartenBetrachter = { istGm: true, gruppeId: null };
  const ort = ortFuerSchreiben(req, res, b);
  if (!ort) return null;
  if (ort.gruppeId === null) {
    ungueltig(res, 'Das ist bereits ein Ort der Spielleitung.');
    return null;
  }
  return ort;
}

// Merge a group place into a GM place on the same map: its entries and maps
// move over, the group gets a reveal under the name it used, and the group
// place is deleted for real (decided: nothing is left behind to come back to).
weltkarteApi.post('/orte/:id/zusammenfuehren', requireAuth, requireGm, (req, res) => {
  const quelle = gruppenortFuerUebernahme(req, res);
  if (!quelle) return;
  const gruppeId = quelle.gruppeId!;
  const mapId = mapVonOrt(quelle.id)!;
  const zielId = idParam(String(req.body?.ziel ?? ''));
  const ziel = zielId === null || mapVonOrt(zielId) !== mapId ? undefined : ladeOrteVoll(mapId, zielId)[0];
  if (!ziel) return nichtGefunden(res, 'Zielort nicht gefunden');
  if (ziel.gruppeId !== null) return ungueltig(res, 'Ziel muss ein Ort der Spielleitung sein.');

  const karten = db.prepare('SELECT id, gruppe_id FROM maps WHERE ort_id = ?').all(quelle.id) as {
    id: number;
    gruppe_id: number | null;
  }[];
  const kartenVorher = new Map(karten.map((k) => [k.id, gruppenVorher(k.id)]));
  db.transaction(() => {
    engeGmEintraegeEin(quelle.id, gruppeId);
    // Every entry moves, soft-deleted ones included: deleting the place
    // cascades to whatever is left on it.
    db.prepare("UPDATE map_entries SET place_id = ?, updated_at = datetime('now') WHERE place_id = ?").run(ziel.id, quelle.id);
    // A GM map was seen by this group only; on the target others might see
    // it, so it goes back to draft. Group maps stay their group's.
    db.prepare('UPDATE maps SET entwurf = 1 WHERE ort_id = ? AND gruppe_id IS NULL').run(quelle.id);
    db.prepare('UPDATE maps SET ort_id = ? WHERE ort_id = ?').run(ziel.id, quelle.id);
    // An existing reveal of this group is kept as it is.
    const label = quelle.name.trim() === ziel.name.trim() ? null : quelle.name;
    db.prepare(
      'INSERT INTO map_place_reveals (place_id, group_id, label) VALUES (?, ?, ?) ON CONFLICT (place_id, group_id) DO NOTHING',
    ).run(ziel.id, gruppeId, label);
    db.prepare('DELETE FROM map_places WHERE id = ?').run(quelle.id);
  })();
  beruehreOrt(ziel.id);
  ortGeaendert(mapId, quelle, quelle.id);
  ortGeaendert(mapId, ziel, ziel.id);
  for (const k of karten) karteGeaendert(k.id, kartenVorher.get(k.id));
  res.json(ortAntwort(mapId, ziel.id, { istGm: true, gruppeId: null }));
});

// Turn a group place into a GM place where it is; the group keeps seeing it
// under its name (a reveal with that label), its notes and maps stay its own.
weltkarteApi.post('/orte/:id/umwandeln', requireAuth, requireGm, (req, res) => {
  const ort = gruppenortFuerUebernahme(req, res);
  if (!ort) return;
  const gruppeId = ort.gruppeId!;
  const mapId = mapVonOrt(ort.id)!;
  db.transaction(() => {
    engeGmEintraegeEin(ort.id, gruppeId);
    db.prepare("UPDATE map_places SET owner_group_id = NULL, fuer_alle = 0, updated_at = datetime('now') WHERE id = ?").run(
      ort.id,
    );
    db.prepare(
      'INSERT INTO map_place_reveals (place_id, group_id, label) VALUES (?, ?, ?) ON CONFLICT (place_id, group_id) DO NOTHING',
    ).run(ort.id, gruppeId, ort.name);
  })();
  ortGeaendert(mapId, ort, ort.id);
  res.json(ortAntwort(mapId, ort.id, { istGm: true, gruppeId: null }));
});

// Adopt a group note as GM knowledge: the GM may reword it on the way; it
// becomes a GM entry the group keeps seeing (one visibility row) but can no
// longer edit. The original author stays stored.
weltkarteApi.post('/eintraege/:id/uebernehmen', requireAuth, requireGm, (req, res) => {
  const b: KartenBetrachter = { istGm: true, gruppeId: null };
  const gefunden = eintragFuerSchreiben(req, res, b);
  if (!gefunden) return;
  const { mapId, ort, eintrag } = gefunden;
  if (eintrag.gruppeId === null) return ungueltig(res, 'Das ist bereits Wissen der Spielleitung.');
  const body = req.body ?? {};
  const kategorie = body.kategorie ?? eintrag.kategorie;
  const titel = textFeld(body.titel, GRENZEN.titel, false);
  const text = textFeld(body.text, GRENZEN.text, false);
  if (!istEintragKategorie(kategorie)) return ungueltig(res, 'Unbekannte Kategorie.');
  if (titel === null || text === null) return ungueltig(res, 'Titel oder Text ist zu lang.');
  const neuTitel = titel ?? eintrag.titel;
  const neuText = text ?? eintrag.text;
  if (!neuTitel && !neuText) return ungueltig(res, 'Der Eintrag ist leer.');
  db.transaction(() => {
    db.prepare(
      `UPDATE map_entries SET owner_group_id = NULL, fuer_alle = 0, kategorie = ?, titel = ?, text = ?,
              updated_at = datetime('now') WHERE id = ?`,
    ).run(kategorie, neuTitel, neuText, eintrag.id);
    db.prepare('DELETE FROM map_entry_groups WHERE entry_id = ?').run(eintrag.id);
    db.prepare('INSERT INTO map_entry_groups (entry_id, group_id) VALUES (?, ?)').run(eintrag.id, eintrag.gruppeId);
  })();
  beruehreOrt(ort.id);
  ortGeaendert(mapId, ort, ort.id, eintrag.id);
  res.json(ortAntwort(mapId, ort.id, b));
});

// ── Sub-maps of a place ─────────────────────────────────────────────────────

// A new picture map on a place (the image follows via PUT /karten/:id/bild).
// The GM's full view makes a GM map, as a draft unless `entwurf: false`; a
// player makes a map of the group they look as.
weltkarteApi.post('/orte/:id/karten', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const ort = ortFuerSchreiben(req, res, b);
  if (!ort) return;
  const mapId = mapVonOrt(ort.id)!;
  if (!darfUnterkarteAnlegen({ ...ort, mapId, geloescht: false }, b)) return verboten(res);
  const name = textFeld(req.body?.name, GRENZEN.name, true);
  if (!name) return ungueltig(res, 'Name fehlt oder ist zu lang.');
  const entwurfRoh = wahrheitswert(req.body?.entwurf);
  if (entwurfRoh === null) return ungueltig(res, 'Ungültiger Entwurfsstatus.');
  const gruppeId = besitzerNeuerKarte(b);
  if (entwurfRoh !== undefined && gruppeId !== null) return verboten(res);
  const entwurf = gruppeId === null ? (entwurfRoh ?? true) : false;
  const id = Number(
    db
      .prepare(
        `INSERT INTO maps (name, ort_id, gruppe_id, art, entwurf, sort, erstellt_von)
         VALUES (?, ?, ?, 'bild', ?, (SELECT COALESCE(MAX(sort), -1) + 1 FROM maps WHERE ort_id = ?), ?)`,
      )
      .run(name, ort.id, gruppeId, entwurf ? 1 : 0, ort.id, nutzer(req).id).lastInsertRowid,
  );
  karteGeaendert(id);
  res.status(201).json({ karte: karteInfo(ladeKarte(id)!) });
});

// Order of the top-level maps (GM's full view): `ids` names all of them.
weltkarteApi.put('/karten/reihenfolge', requireAuth, requireGm, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  if (!istGmGesamt(b)) return verboten(res);
  const roh: unknown = req.body?.ids;
  if (!Array.isArray(roh) || !roh.every((i) => Number.isInteger(i) && i > 0) || new Set(roh).size !== roh.length) {
    return ungueltig(res, 'Ungültige Reihenfolge.');
  }
  const ids = roh as number[];
  const alle = new Set(
    (db.prepare('SELECT id FROM maps WHERE ort_id IS NULL AND geloescht_at IS NULL').all() as { id: number }[]).map((k) => k.id),
  );
  if (ids.length !== alle.size || !ids.every((i) => alle.has(i))) return ungueltig(res, 'Die Liste passt nicht zu den Karten.');
  db.transaction(() => {
    const setze = db.prepare('UPDATE maps SET sort = ? WHERE id = ?');
    ids.forEach((id, i) => setze.run(i, id));
  })();
  for (const id of ids) karteGeaendert(id, gruppenVorher(id));
  res.json({ ok: true });
});

// Order of the maps on a place (floors). `ids` must name exactly the maps on
// the place this viewer may edit; they swap among their own positions, so a
// group reordering its maps never moves a GM map or one it can't see.
weltkarteApi.put('/orte/:id/karten/reihenfolge', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const ort = ortFuerSchreiben(req, res, b);
  if (!ort) return;
  const roh: unknown = req.body?.ids;
  if (!Array.isArray(roh) || !roh.every((i) => Number.isInteger(i) && i > 0) || new Set(roh).size !== roh.length) {
    return ungueltig(res, 'Ungültige Reihenfolge.');
  }
  const ids = roh as number[];
  const baum = ladeKartenBaum();
  const alle = db
    .prepare('SELECT id, gruppe_id FROM maps WHERE ort_id = ? AND geloescht_at IS NULL ORDER BY sort, id')
    .all(ort.id) as { id: number; gruppe_id: number | null }[];
  const eigene = alle.filter((k) => karteSichtbar(k.id, baum, b) && darfKarteBearbeiten({ gruppeId: k.gruppe_id }, b));
  if (eigene.length === 0) return verboten(res);
  const eigeneIds = new Set(eigene.map((k) => k.id));
  if (ids.length !== eigeneIds.size || !ids.every((i) => eigeneIds.has(i))) {
    return ungueltig(res, 'Die Liste passt nicht zu den Karten dieses Ortes.');
  }
  // Positions = the index in the full order (distinct even if old sort values
  // collide); the viewer's own maps take their own positions in the new order.
  const positionen = alle.map((k, i) => (eigeneIds.has(k.id) ? i : -1)).filter((i) => i >= 0);
  const neu = new Map<number, number>(alle.map((k, i) => [k.id, i]));
  ids.forEach((id, i) => neu.set(id, positionen[i]));
  db.transaction(() => {
    const setze = db.prepare('UPDATE maps SET sort = ? WHERE id = ?');
    for (const [id, pos] of neu) setze.run(pos, id);
  })();
  for (const k of eigene) karteGeaendert(k.id, gruppenVorher(k.id));
  res.json({ ok: true });
});

// ── Entries ─────────────────────────────────────────────────────────────────

weltkarteApi.post('/orte/:id/eintraege', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const ort = ortFuerSchreiben(req, res, b);
  if (!ort) return;
  if (!darfEintragAnlegen(ort, b)) return verboten(res);
  const kategorie = req.body?.kategorie ?? 'allgemein';
  const titel = textFeld(req.body?.titel ?? '', GRENZEN.titel, false);
  const text = textFeld(req.body?.text ?? '', GRENZEN.text, false);
  if (!istEintragKategorie(kategorie)) return ungueltig(res, 'Unbekannte Kategorie.');
  if (titel === null || text === null) return ungueltig(res, 'Titel oder Text ist zu lang.');
  if (!titel && !text) return ungueltig(res, 'Der Eintrag ist leer.');
  if (req.body?.fuerAlle !== undefined && !istGmGesamt(b)) return verboten(res);
  const aufdecken = anfangsGruppe(req, res, b);
  if (aufdecken === undefined) return;
  const eintragId = db.transaction(() => {
    const id = Number(
      db
        .prepare(
          `INSERT INTO map_entries (place_id, kategorie, titel, text, owner_group_id, fuer_alle, autor_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(ort.id, kategorie, titel, text, b.gruppeId, req.body?.fuerAlle ? 1 : 0, nutzer(req).id).lastInsertRowid,
    );
    // Created with the GM's lens on: visible to that group in the same step.
    if (aufdecken !== null) db.prepare('INSERT INTO map_entry_groups (entry_id, group_id) VALUES (?, ?)').run(id, aufdecken);
    return id;
  })();
  beruehreOrt(ort.id);
  const mapId = mapVonOrt(ort.id)!;
  ortGeaendert(mapId, ort, ort.id, eintragId);
  res.status(201).json(ortAntwort(mapId, ort.id, b));
});

/** Loads an entry and its place for a write: 404 unless both are visible to this viewer. */
function eintragFuerSchreiben(req: Request, res: Response, b: KartenBetrachter) {
  const eintragId = idParam(req.params.id);
  const wo = eintragId === null ? undefined : ortVonEintrag(eintragId);
  const ort = wo && sichtbareKarte(wo.mapId, b) ? ladeOrteVoll(wo.mapId, wo.ortId)[0] : undefined;
  const eintrag = ort?.eintraege.find((e) => e.id === eintragId);
  const sieht = !!ort && !!eintrag && sichtbar(ort, b) && (b.gruppeId === null || eintragSichtbar(eintrag, b.gruppeId));
  if (!sieht) {
    nichtGefunden(res);
    return null;
  }
  return { mapId: wo!.mapId, ort: ort!, eintrag: eintrag! };
}

weltkarteApi.patch('/eintraege/:id', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const gefunden = eintragFuerSchreiben(req, res, b);
  if (!gefunden) return;
  const { mapId, ort, eintrag } = gefunden;
  if (!darfEintragBearbeiten(eintrag, ort, b)) return verboten(res);
  const body = req.body ?? {};
  const kategorie = body.kategorie ?? eintrag.kategorie;
  const titel = textFeld(body.titel, GRENZEN.titel, false);
  const text = textFeld(body.text, GRENZEN.text, false);
  if (!istEintragKategorie(kategorie)) return ungueltig(res, 'Unbekannte Kategorie.');
  if (titel === null || text === null) return ungueltig(res, 'Titel oder Text ist zu lang.');
  if (body.fuerAlle !== undefined) {
    if (!istGmGesamt(b)) return verboten(res);
    if (eintrag.gruppeId !== null) return ungueltig(res, 'Ein Gruppeneintrag bleibt bei seiner Gruppe.');
  }
  const neuTitel = titel ?? eintrag.titel;
  const neuText = text ?? eintrag.text;
  if (!neuTitel && !neuText) return ungueltig(res, 'Der Eintrag ist leer.');
  db.prepare(
    `UPDATE map_entries SET kategorie = ?, titel = ?, text = ?, fuer_alle = ?, updated_at = datetime('now')
      WHERE id = ?`,
  ).run(kategorie, neuTitel, neuText, (body.fuerAlle ?? eintrag.fuerAlle) ? 1 : 0, eintrag.id);
  beruehreOrt(ort.id);
  ortGeaendert(mapId, ort, ort.id, eintrag.id);
  res.json(ortAntwort(mapId, ort.id, b));
});

weltkarteApi.delete('/eintraege/:id', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const gefunden = eintragFuerSchreiben(req, res, b);
  if (!gefunden) return;
  const { mapId, ort, eintrag } = gefunden;
  if (!darfEintragBearbeiten(eintrag, ort, b)) return verboten(res);
  db.prepare("UPDATE map_entries SET geloescht_at = datetime('now') WHERE id = ?").run(eintrag.id);
  beruehreOrt(ort.id);
  ortGeaendert(mapId, ort, ort.id, eintrag.id);
  res.json(ortAntwort(mapId, ort.id, b));
});

// Which groups a GM entry is revealed to (replaces the whole set).
weltkarteApi.put('/eintraege/:id/gruppen', requireAuth, requireGm, (req, res) => {
  const b: KartenBetrachter = { istGm: true, gruppeId: null };
  const gefunden = eintragFuerSchreiben(req, res, b);
  if (!gefunden) return;
  const { mapId, ort, eintrag } = gefunden;
  if (eintrag.gruppeId !== null) return ungueltig(res, 'Ein Gruppeneintrag bleibt bei seiner Gruppe.');
  const roh: unknown = req.body?.gruppen;
  if (!Array.isArray(roh) || !roh.every((g) => Number.isInteger(g) && g > 0)) {
    return ungueltig(res, 'Ungültige Gruppenliste.');
  }
  const gruppen = [...new Set(roh as number[])];
  if (!gruppen.every((g) => betrachterFuer(nutzer(req), g))) return nichtGefunden(res, 'Gruppe nicht gefunden');
  db.transaction(() => {
    db.prepare('DELETE FROM map_entry_groups WHERE entry_id = ?').run(eintrag.id);
    const ein = db.prepare('INSERT INTO map_entry_groups (entry_id, group_id) VALUES (?, ?)');
    for (const g of gruppen) ein.run(eintrag.id, g);
    db.prepare("UPDATE map_entries SET updated_at = datetime('now') WHERE id = ?").run(eintrag.id);
  })();
  beruehreOrt(ort.id);
  ortGeaendert(mapId, ort, ort.id, eintrag.id);
  res.json(ortAntwort(mapId, ort.id, b));
});
