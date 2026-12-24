// World map phase 4: the layer API (layers, legend entries, shapes), mounted at
// /api/weltkarte next to router.ts. Concept: docs/concepts/world-map.md,
// "Phase 4" and "Timelines".
//
// Reading is for everyone who may see the map; the shared rules
// (ebenenFuerBetrachter) decide what each viewer receives. Writing is the
// GM's (v1): only the GM draws.
//
// Timelines. Every shape write takes an optional `zeitlinie` (a fixed group):
//  * absent/null: the canon is changed, for every group;
//  * a group id:  the change happens in that group's world only. On a canon
//    shape it becomes a deviation on the group's row (map_shape_reveals); on
//    a shape that exists in that timeline only, the shape itself changes. A
//    value equal to the canon is stored as "no deviation", so a corner dragged
//    back where it was doesn't leave a deviation marker behind.
// Deleting under a timeline marks a canon shape `ungueltig` for that group
// (it no longer exists there) instead of deleting it for everyone.
//
// Status codes as in router.ts: hidden -> 404, not editable -> 403, bad
// input -> 400.
import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  betroffeneGruppenEbene,
  ebeneGilt,
  ebenenFuerBetrachter,
  flaecheKreuztSich,
  formPunkteGueltig,
  istFarbe,
  istFormArt,
  istFormStufe,
  istZeilenStufe,
  rundePunkt,
} from 'shared';
import type { BetroffeneGruppen, EbeneVoll, FormArt, FormStufe, FormVoll, KartenBetrachter, Punkt, ZeilenStufe } from 'shared';
import { requireAuth, requireGm } from '../auth.js';
import { db } from '../db.js';
// Statements below are prepared at import time, so the tables must exist
// first; index.ts imports the schema only after the routes.
import './schema.js';
import {
  GRENZEN,
  betrachter,
  idParam,
  nichtGefunden,
  nutzer,
  sichtbareKarte,
  textFeld,
  ungueltig,
} from './anfrage.js';
import type { KarteZeile } from './daten.js';
import { ebeneVonForm, ebeneVonLegende, ladeEbenenVoll, mapVonEbene } from './daten.js';
import { meldeKartenAenderung } from './live.js';
import { betrachterFuer } from './zugriff.js';

export const ebenenApi = Router();

const GM: KartenBetrachter = { istGm: true, gruppeId: null };
/** Most shapes one batch may touch (a linked drag touches a handful). */
const MAX_BATCH = 200;
/** Most layers / legend entries one reorder may name. */
const MAX_REIHE = 500;

// ── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Points rounded to 1/100 px: small JSON, and linked corners stay identical.
 * The client rounds with the same shared function, so its copies match.
 */
const runde = (p: readonly Punkt[]): Punkt[] => p.map(rundePunkt);
const gleichePunkte = (a: readonly Punkt[], b: readonly Punkt[]) =>
  a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);

/** The layer as the GM receives it: the answer to every write. */
function ebeneAntwort(mapId: number, ebeneId: number) {
  return { ebene: ebenenFuerBetrachter(ladeEbenenVoll(mapId, ebeneId), GM)[0] ?? null };
}

/**
 * A layer changed: every group that received it before or receives it now
 * refetches (coarse on purpose, see betroffeneGruppenEbene); the GM always.
 */
function ebeneGeaendert(mapId: number, vorher: EbeneVoll | undefined, ebeneId: number): void {
  const nachher = ladeEbenenVoll(mapId, ebeneId)[0];
  meldeKartenAenderung(mapId, betroffeneGruppenEbene(vorher, nachher));
}

/** A visible map for the GM's writes; answers 404 itself. */
function karteFuerGm(id: number | null | undefined, res: Response): KarteZeile | null {
  const karte = sichtbareKarte(id, GM);
  if (!karte) nichtGefunden(res);
  return karte ?? null;
}

/** A live layer with its map, loaded in full; answers 404 itself. */
function ebeneFuerGm(id: number | null, res: Response): { karte: KarteZeile; ebene: EbeneVoll } | null {
  const mapId = id === null ? undefined : mapVonEbene(id);
  const karte = mapId === undefined ? undefined : sichtbareKarte(mapId, GM);
  const ebene = karte ? ladeEbenenVoll(karte.id, id!)[0] : undefined;
  if (!karte || !ebene) {
    nichtGefunden(res);
    return null;
  }
  return { karte, ebene };
}

/**
 * `zeitlinie` from a body or query: null = the canon. undefined = the request
 * was answered (bad value or unknown group). Fixed groups only, like every
 * other per-group thing on the map.
 */
function zeitlinieAus(req: Request, res: Response, roh: unknown): number | null | undefined {
  if (roh === undefined || roh === null || roh === '') return null;
  const n = typeof roh === 'string' && /^\d{1,10}$/.test(roh) ? Number(roh) : roh;
  if (!Number.isInteger(n) || (n as number) <= 0 || !betrachterFuer(nutzer(req), n as number)) {
    nichtGefunden(res, 'Gruppe nicht gefunden');
    return undefined;
  }
  return n as number;
}

/** Validates a shape's points for its kind on this map; returns the rounded points or an error text. */
function pruefePunkte(art: FormArt, roh: unknown, karte: KarteZeile): Punkt[] | string {
  if (!formPunkteGueltig(art, roh, karte.breite, karte.hoehe)) {
    return art === 'flaeche'
      ? 'Eine Fläche braucht mindestens drei Punkte innerhalb der Karte.'
      : 'Eine Linie braucht mindestens zwei Punkte innerhalb der Karte.';
  }
  const punkte = runde(roh);
  if (art === 'flaeche' && flaecheKreuztSich(punkte)) return 'Die Fläche überschneidet sich selbst.';
  return punkte;
}

/** A legend id from a body: a live entry of `ebene`, or null. undefined = invalid. */
function legendeAus(roh: unknown, ebene: EbeneVoll): number | null | undefined {
  if (roh === null) return null;
  if (!Number.isInteger(roh)) return undefined;
  return ebene.legende.some((l) => l.id === roh) ? (roh as number) : undefined;
}

/** Where a write to shape `f` under timeline `zl` goes. */
type Ziel = { art: 'form' } | { art: 'zeile'; gruppeId: number } | { fehler: string };
function zielFuer(f: FormVoll, zl: number | null): Ziel {
  const eigen = f.gruppeId ?? f.zeitlinieGruppeId;
  if (zl === null) return { art: 'form' };
  if (eigen !== null) return eigen === zl ? { art: 'form' } : { fehler: 'Diese Form gehört zu einer anderen Zeitlinie.' };
  if (f.zeilen.find((z) => z.gruppeId === zl)?.ungueltig) {
    return { fehler: 'Diese Form existiert in dieser Zeitlinie nicht.' };
  }
  return { art: 'zeile', gruppeId: zl };
}

const zeileAnlegen = db.prepare('INSERT INTO map_shape_reveals (shape_id, group_id) VALUES (?, ?) ON CONFLICT DO NOTHING');
/** Drops a row that says nothing any more (no level, no deviation). */
const zeileAufraeumen = db.prepare(
  `DELETE FROM map_shape_reveals WHERE shape_id = ? AND group_id = ?
     AND stufe IS NULL AND ungueltig = 0 AND points_json IS NULL AND name IS NULL AND legend_id IS NULL`,
);
const formBeruehren = db.prepare("UPDATE map_shapes SET updated_at = datetime('now') WHERE id = ?");

/** One shape's change in a batch, validated. undefined fields stay as they are. */
interface FormAenderung {
  form: FormVoll;
  punkte?: Punkt[];
  name?: string | null;
  legendeId?: number | null;
  fuerAlleStufe?: FormStufe | null;
}

/** Applies validated changes under timeline `zl`. Call inside a transaction. */
function wendeAn(aenderungen: FormAenderung[], zl: number | null): void {
  for (const a of aenderungen) {
    const ziel = zielFuer(a.form, zl);
    if ('fehler' in ziel) throw new Error(ziel.fehler); // validated before; never reached
    if (ziel.art === 'form') {
      const sets: string[] = [];
      const werte: unknown[] = [];
      const setze = (spalte: string, wert: unknown) => {
        sets.push(`${spalte} = ?`);
        werte.push(wert);
      };
      if (a.punkte !== undefined) setze('points_json', JSON.stringify(a.punkte));
      if (a.name !== undefined) setze('name', a.name);
      if (a.legendeId !== undefined) setze('legend_id', a.legendeId);
      if (a.fuerAlleStufe !== undefined) setze('fuer_alle_stufe', a.fuerAlleStufe);
      if (!sets.length) continue;
      db.prepare(`UPDATE map_shapes SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...werte, a.form.id);
      continue;
    }
    // A deviation on the group's row. Equal to the canon = no deviation.
    const f = a.form;
    zeileAnlegen.run(f.id, ziel.gruppeId);
    const sets: string[] = [];
    const werte: unknown[] = [];
    if (a.punkte !== undefined) {
      sets.push('points_json = ?');
      werte.push(gleichePunkte(a.punkte, f.punkte) ? null : JSON.stringify(a.punkte));
    }
    if (a.name !== undefined) {
      sets.push('name = ?');
      werte.push(a.name === null || a.name === f.name ? null : a.name);
    }
    if (a.legendeId !== undefined) {
      sets.push('legend_id = ?');
      werte.push(a.legendeId === null || a.legendeId === f.legendeId ? null : a.legendeId);
    }
    if (sets.length) {
      db.prepare(`UPDATE map_shape_reveals SET ${sets.join(', ')} WHERE shape_id = ? AND group_id = ?`).run(
        ...werte,
        f.id,
        ziel.gruppeId,
      );
    }
    zeileAufraeumen.run(f.id, ziel.gruppeId);
    formBeruehren.run(f.id);
  }
}

/**
 * Validates one shape change from a body against `ebene`, under timeline
 * `zl`. Returns the change or an error text.
 */
function pruefeAenderung(roh: unknown, ebene: EbeneVoll, karte: KarteZeile, zl: number | null): FormAenderung | string {
  if (!roh || typeof roh !== 'object') return 'Ungültige Änderung.';
  const r = roh as Record<string, unknown>;
  const form = ebene.formen.find((f) => f.id === r.id);
  if (!form) return 'Form nicht gefunden.';
  const ziel = zielFuer(form, zl);
  if ('fehler' in ziel) return ziel.fehler;
  const a: FormAenderung = { form };
  if (r.punkte !== undefined) {
    const p = pruefePunkte(form.art, r.punkte, karte);
    if (typeof p === 'string') return p;
    a.punkte = p;
  }
  if (r.name !== undefined) {
    const n = r.name === null ? '' : textFeld(r.name, GRENZEN.name, false);
    if (n === null || n === undefined) return 'Der Name ist zu lang.';
    a.name = n || null;
  }
  if (r.legendeId !== undefined) {
    const l = legendeAus(r.legendeId, ebene);
    if (l === undefined) return 'Unbekannter Legendeneintrag.';
    a.legendeId = l;
  }
  if (r.fuerAlleStufe !== undefined) {
    if (ziel.art !== 'form' || form.zeitlinieGruppeId !== null || form.gruppeId !== null) {
      return '„Für alle" gilt nur für Formen des Kanons.';
    }
    if (r.fuerAlleStufe !== null && !istFormStufe(r.fuerAlleStufe)) return 'Unbekannte Stufe.';
    a.fuerAlleStufe = r.fuerAlleStufe as FormStufe | null;
  }
  return a;
}

/** Reorders rows of `tabelle` belonging to `elternSpalte = elternId` by an id list. */
function ordne(req: Request, res: Response, tabelle: 'map_layers' | 'map_legend_entries', elternSpalte: string, elternId: number, gueltig: Set<number>): boolean {
  const ids: unknown = req.body?.ids;
  if (!Array.isArray(ids) || ids.length > MAX_REIHE || !ids.every((i) => Number.isInteger(i) && gueltig.has(i as number))) {
    ungueltig(res, 'Ungültige Reihenfolge.');
    return false;
  }
  const setze = db.prepare(`UPDATE ${tabelle} SET sort = ?, updated_at = datetime('now') WHERE id = ? AND ${elternSpalte} = ?`);
  db.transaction(() => ids.forEach((id, i) => setze.run(i, id, elternId)))();
  return true;
}

// ── Reading ─────────────────────────────────────────────────────────────────

ebenenApi.get('/karten/:id/ebenen', requireAuth, (req, res) => {
  const b = betrachter(req, res);
  if (!b) return;
  const karte = sichtbareKarte(idParam(req.params.id), b);
  if (!karte) return nichtGefunden(res);
  res.json({ ebenen: ebenenFuerBetrachter(ladeEbenenVoll(karte.id), b) });
});

// ── Layers ──────────────────────────────────────────────────────────────────

const ausnahmeAn = db.prepare('INSERT INTO map_layer_exceptions (layer_id, group_id) VALUES (?, ?) ON CONFLICT DO NOTHING');
const ausnahmeWeg = db.prepare('DELETE FROM map_layer_exceptions WHERE layer_id = ? AND group_id = ?');

/** Replaces which groups a layer concerns (call inside a transaction). */
function setzeGeltung(ebeneId: number, alle: boolean, ausnahmen: readonly number[]): void {
  if (alle) db.prepare('DELETE FROM map_layer_limits WHERE layer_id = ?').run(ebeneId);
  else db.prepare('INSERT INTO map_layer_limits (layer_id) VALUES (?) ON CONFLICT DO NOTHING').run(ebeneId);
  db.prepare('DELETE FROM map_layer_exceptions WHERE layer_id = ?').run(ebeneId);
  for (const g of ausnahmen) ausnahmeAn.run(ebeneId, g);
}

ebenenApi.post('/karten/:id/ebenen', requireAuth, requireGm, (req, res) => {
  const karte = karteFuerGm(idParam(req.params.id), res);
  if (!karte) return;
  const name = textFeld(req.body?.name, GRENZEN.name, true);
  if (!name) return ungueltig(res, 'Name fehlt oder ist zu lang.');
  // Made under a group's lens: the layer concerns that group only.
  const zl = zeitlinieAus(req, res, req.body?.zeitlinie);
  if (zl === undefined) return;
  const sort =
    (db.prepare('SELECT MAX(sort) AS m FROM map_layers WHERE map_id = ? AND geloescht_at IS NULL').get(karte.id) as { m: number | null })
      .m ?? -1;
  const id = db.transaction(() => {
    const neu = Number(
      db
        .prepare('INSERT INTO map_layers (map_id, name, sort, erstellt_von) VALUES (?, ?, ?, ?)')
        .run(karte.id, name, sort + 1, nutzer(req).id).lastInsertRowid,
    );
    if (zl !== null) setzeGeltung(neu, false, [zl]);
    return neu;
  })();
  // An empty layer reaches no group; the GM refetches on any ping.
  meldeKartenAenderung(karte.id, new Set());
  res.status(201).json(ebeneAntwort(karte.id, id));
});

ebenenApi.patch('/ebenen/:id', requireAuth, requireGm, (req, res) => {
  const geladen = ebeneFuerGm(idParam(req.params.id), res);
  if (!geladen) return;
  const name = textFeld(req.body?.name, GRENZEN.name, true);
  if (!name) return ungueltig(res, 'Name fehlt oder ist zu lang.');
  db.prepare("UPDATE map_layers SET name = ?, updated_at = datetime('now') WHERE id = ?").run(name, geladen.ebene.id);
  ebeneGeaendert(geladen.karte.id, geladen.ebene, geladen.ebene.id);
  res.json(ebeneAntwort(geladen.karte.id, geladen.ebene.id));
});

// Which groups the layer concerns, as a whole: { alle, ausnahmen: groupId[] }.
ebenenApi.put('/ebenen/:id/gilt', requireAuth, requireGm, (req, res) => {
  const geladen = ebeneFuerGm(idParam(req.params.id), res);
  if (!geladen) return;
  const alle: unknown = req.body?.alle;
  const ausnahmen: unknown = req.body?.ausnahmen;
  if (typeof alle !== 'boolean' || !Array.isArray(ausnahmen) || ausnahmen.length > MAX_REIHE) return ungueltig(res, 'Ungültige Auswahl.');
  if (!ausnahmen.every((g) => Number.isInteger(g) && g > 0 && betrachterFuer(nutzer(req), g))) return nichtGefunden(res, 'Gruppe nicht gefunden');
  db.transaction(() => setzeGeltung(geladen.ebene.id, alle, ausnahmen as number[]))();
  ebeneGeaendert(geladen.karte.id, geladen.ebene, geladen.ebene.id);
  res.json(ebeneAntwort(geladen.karte.id, geladen.ebene.id));
});

// One group only: { gilt }. Leaves the default and every other group alone.
ebenenApi.put('/ebenen/:id/gilt/:gruppeId', requireAuth, requireGm, (req, res) => {
  const geladen = ebeneFuerGm(idParam(req.params.id), res);
  if (!geladen) return;
  const g = zeitlinieAus(req, res, req.params.gruppeId);
  if (g === undefined) return;
  if (g === null || typeof req.body?.gilt !== 'boolean') return ungueltig(res, 'Ungültige Auswahl.');
  if (ebeneGilt(geladen.ebene.gilt, g) !== req.body.gilt) {
    (geladen.ebene.gilt.ausnahmen.includes(g) ? ausnahmeWeg : ausnahmeAn).run(geladen.ebene.id, g);
  }
  ebeneGeaendert(geladen.karte.id, geladen.ebene, geladen.ebene.id);
  res.json(ebeneAntwort(geladen.karte.id, geladen.ebene.id));
});

ebenenApi.delete('/ebenen/:id', requireAuth, requireGm, (req, res) => {
  const geladen = ebeneFuerGm(idParam(req.params.id), res);
  if (!geladen) return;
  db.prepare("UPDATE map_layers SET geloescht_at = datetime('now') WHERE id = ?").run(geladen.ebene.id);
  ebeneGeaendert(geladen.karte.id, geladen.ebene, geladen.ebene.id);
  res.json({ ok: true });
});

ebenenApi.put('/karten/:id/ebenen/reihenfolge', requireAuth, requireGm, (req, res) => {
  const karte = karteFuerGm(idParam(req.params.id), res);
  if (!karte) return;
  const ebenen = ladeEbenenVoll(karte.id);
  if (!ordne(req, res, 'map_layers', 'map_id', karte.id, new Set(ebenen.map((e) => e.id)))) return;
  // Order is visible to every group that receives any layer.
  const betroffen = ebenen.reduce<BetroffeneGruppen>((acc, e) => {
    const g = betroffeneGruppenEbene(e, undefined);
    return acc === 'alle' || g === 'alle' ? 'alle' : new Set([...acc, ...g]);
  }, new Set());
  meldeKartenAenderung(karte.id, betroffen);
  res.json({ ebenen: ebenenFuerBetrachter(ladeEbenenVoll(karte.id), GM) });
});

// ── Legend ──────────────────────────────────────────────────────────────────

ebenenApi.post('/ebenen/:id/legende', requireAuth, requireGm, (req, res) => {
  const geladen = ebeneFuerGm(idParam(req.params.id), res);
  if (!geladen) return;
  const name = textFeld(req.body?.name, GRENZEN.name, true);
  if (!name) return ungueltig(res, 'Name fehlt oder ist zu lang.');
  if (!istFarbe(req.body?.farbe)) return ungueltig(res, 'Ungültige Farbe.');
  const sort = geladen.ebene.legende.reduce((m, l) => Math.max(m, l.sort), -1) + 1;
  db.prepare('INSERT INTO map_legend_entries (layer_id, name, farbe, sort) VALUES (?, ?, ?, ?)').run(
    geladen.ebene.id,
    name,
    (req.body.farbe as string).toLowerCase(),
    sort,
  );
  // A new entry has no shape pointing at it yet: no group receives it.
  meldeKartenAenderung(geladen.karte.id, new Set());
  res.status(201).json(ebeneAntwort(geladen.karte.id, geladen.ebene.id));
});

/** A live legend entry with its layer, for a GM write; answers 404 itself. */
function legendeFuerGm(req: Request, res: Response): { karte: KarteZeile; ebene: EbeneVoll; legendeId: number } | null {
  const id = idParam(req.params.id);
  const wo = id === null ? undefined : ebeneVonLegende(id);
  const geladen = wo ? ebeneFuerGm(wo.ebeneId, res) : (nichtGefunden(res), null);
  return geladen ? { ...geladen, legendeId: id! } : null;
}

ebenenApi.patch('/legende/:id', requireAuth, requireGm, (req, res) => {
  const geladen = legendeFuerGm(req, res);
  if (!geladen) return;
  const name = textFeld(req.body?.name, GRENZEN.name, false);
  const farbe: unknown = req.body?.farbe;
  if (name === null || name === '') return ungueltig(res, 'Name fehlt oder ist zu lang.');
  if (farbe !== undefined && !istFarbe(farbe)) return ungueltig(res, 'Ungültige Farbe.');
  db.prepare(
    `UPDATE map_legend_entries SET name = COALESCE(?, name), farbe = COALESCE(?, farbe), updated_at = datetime('now')
      WHERE id = ?`,
  ).run(name ?? null, farbe === undefined ? null : (farbe as string).toLowerCase(), geladen.legendeId);
  ebeneGeaendert(geladen.karte.id, geladen.ebene, geladen.ebene.id);
  res.json(ebeneAntwort(geladen.karte.id, geladen.ebene.id));
});

// Soft delete: shapes pointing at the entry read as having none (grey) until
// it is restored; nothing else is touched (ladeEbenenVoll).
ebenenApi.delete('/legende/:id', requireAuth, requireGm, (req, res) => {
  const geladen = legendeFuerGm(req, res);
  if (!geladen) return;
  db.prepare("UPDATE map_legend_entries SET geloescht_at = datetime('now') WHERE id = ?").run(geladen.legendeId);
  ebeneGeaendert(geladen.karte.id, geladen.ebene, geladen.ebene.id);
  res.json(ebeneAntwort(geladen.karte.id, geladen.ebene.id));
});

ebenenApi.put('/ebenen/:id/legende/reihenfolge', requireAuth, requireGm, (req, res) => {
  const geladen = ebeneFuerGm(idParam(req.params.id), res);
  if (!geladen) return;
  if (!ordne(req, res, 'map_legend_entries', 'layer_id', geladen.ebene.id, new Set(geladen.ebene.legende.map((l) => l.id)))) return;
  ebeneGeaendert(geladen.karte.id, geladen.ebene, geladen.ebene.id);
  res.json(ebeneAntwort(geladen.karte.id, geladen.ebene.id));
});

// ── Shapes ──────────────────────────────────────────────────────────────────

// Create. With `zeitlinie` the shape exists in that group's world only (a
// conquered strip); it has no fuer_alle level then.
ebenenApi.post('/ebenen/:id/formen', requireAuth, requireGm, (req, res) => {
  const geladen = ebeneFuerGm(idParam(req.params.id), res);
  if (!geladen) return;
  const { karte, ebene } = geladen;
  const zl = zeitlinieAus(req, res, req.body?.zeitlinie);
  if (zl === undefined) return;
  const art: unknown = req.body?.art;
  if (!istFormArt(art)) return ungueltig(res, 'Unbekannte Formart.');
  const punkte = pruefePunkte(art, req.body?.punkte, karte);
  if (typeof punkte === 'string') return ungueltig(res, punkte);
  const name = textFeld(req.body?.name ?? '', GRENZEN.name, false);
  if (name === null) return ungueltig(res, 'Der Name ist zu lang.');
  const legendeId = req.body?.legendeId === undefined ? null : legendeAus(req.body.legendeId, ebene);
  if (legendeId === undefined) return ungueltig(res, 'Unbekannter Legendeneintrag.');
  const fuerAlle: unknown = req.body?.fuerAlleStufe ?? null;
  if (fuerAlle !== null && (!istFormStufe(fuerAlle) || zl !== null)) {
    return ungueltig(res, zl !== null ? '„Für alle" gilt nur für Formen des Kanons.' : 'Unbekannte Stufe.');
  }
  // Neighbours whose edge a new corner snapped onto get that corner too, in
  // the same transaction and the same timeline (only their points).
  const nachbarRoh: unknown = req.body?.nachbarn ?? [];
  if (!Array.isArray(nachbarRoh) || nachbarRoh.length > MAX_BATCH) return ungueltig(res, 'Ungültige Nachbarn.');
  const nachbarn: FormAenderung[] = [];
  for (const n of nachbarRoh) {
    if (!n || typeof n !== 'object' || Object.keys(n).some((k) => k !== 'id' && k !== 'punkte')) return ungueltig(res, 'Ungültige Nachbarn.');
    const a = pruefeAenderung(n, ebene, karte, zl);
    if (typeof a === 'string') return ungueltig(res, a);
    if (nachbarn.some((x) => x.form.id === a.form.id)) return ungueltig(res, 'Eine Form ist doppelt genannt.');
    nachbarn.push(a);
  }
  const id = db.transaction(() => {
    const neu = Number(
      db
        .prepare(
          `INSERT INTO map_shapes (layer_id, art, points_json, name, legend_id, zeitlinie_gruppe_id, fuer_alle_stufe, erstellt_von)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(ebene.id, art, JSON.stringify(punkte), name || null, legendeId, zl, fuerAlle, nutzer(req).id).lastInsertRowid,
    );
    wendeAn(nachbarn, zl);
    return neu;
  })();
  ebeneGeaendert(karte.id, ebene, ebene.id);
  res.status(201).json({ ...ebeneAntwort(karte.id, ebene.id), formId: id });
});

// Change one or several shapes of a layer at once, in one transaction: a
// linked-corner drag moves every shape with a corner at that spot, and
// neighbours must never end up half moved. Body: { zeitlinie?, formen: [
// { id, punkte?, name?, legendeId?, fuerAlleStufe? } ] }.
ebenenApi.patch('/ebenen/:id/formen', requireAuth, requireGm, (req, res) => {
  const geladen = ebeneFuerGm(idParam(req.params.id), res);
  if (!geladen) return;
  const { karte, ebene } = geladen;
  const zl = zeitlinieAus(req, res, req.body?.zeitlinie);
  if (zl === undefined) return;
  const roh: unknown = req.body?.formen;
  if (!Array.isArray(roh) || roh.length === 0 || roh.length > MAX_BATCH) return ungueltig(res, 'Ungültige Änderungen.');
  const aenderungen: FormAenderung[] = [];
  const gesehen = new Set<number>();
  for (const r of roh) {
    const a = pruefeAenderung(r, ebene, karte, zl);
    if (typeof a === 'string') return ungueltig(res, a);
    if (gesehen.has(a.form.id)) return ungueltig(res, 'Eine Form ist doppelt genannt.');
    gesehen.add(a.form.id);
    aenderungen.push(a);
  }
  db.transaction(() => wendeAn(aenderungen, zl))();
  ebeneGeaendert(karte.id, ebene, ebene.id);
  res.json(ebeneAntwort(karte.id, ebene.id));
});

/** A live shape with its layer, for a GM write; answers 404 itself. */
function formFuerGm(req: Request, res: Response): { karte: KarteZeile; ebene: EbeneVoll; form: FormVoll } | null {
  const id = idParam(req.params.id);
  const wo = id === null ? undefined : ebeneVonForm(id);
  const geladen = wo ? ebeneFuerGm(wo.ebeneId, res) : (nichtGefunden(res), null);
  if (!geladen) return null;
  const form = geladen.ebene.formen.find((f) => f.id === id);
  if (!form) {
    nichtGefunden(res);
    return null;
  }
  return { ...geladen, form };
}

// Delete. Without `?zeitlinie=` (or for a shape of that timeline itself) the
// shape is deleted softly for everyone; with it, a canon shape is marked as
// not existing in that group's world.
ebenenApi.delete('/formen/:id', requireAuth, requireGm, (req, res) => {
  const geladen = formFuerGm(req, res);
  if (!geladen) return;
  const { karte, ebene, form } = geladen;
  const zl = zeitlinieAus(req, res, req.query.zeitlinie);
  if (zl === undefined) return;
  const ziel = zielFuer(form, zl);
  if ('fehler' in ziel) return ungueltig(res, ziel.fehler);
  if (ziel.art === 'form') {
    db.prepare("UPDATE map_shapes SET geloescht_at = datetime('now') WHERE id = ?").run(form.id);
  } else {
    db.transaction(() => {
      zeileAnlegen.run(form.id, ziel.gruppeId);
      db.prepare('UPDATE map_shape_reveals SET ungueltig = 1 WHERE shape_id = ? AND group_id = ?').run(form.id, ziel.gruppeId);
      formBeruehren.run(form.id);
    })();
  }
  ebeneGeaendert(karte.id, ebene, ebene.id);
  res.json(ebeneAntwort(karte.id, ebene.id));
});

const KANON_FELDER = { punkte: 'points_json = NULL', name: 'name = NULL', legende: 'legend_id = NULL', ungueltig: 'ungueltig = 0' } as const;
type KanonFeld = keyof typeof KANON_FELDER;

// „Zurück zum Kanon": clears a group's deviations on a shape. Body
// { felder?: ('punkte' | 'name' | 'legende' | 'ungueltig')[] }, all if absent.
// The group's knowledge (its level) stays as it is.
ebenenApi.delete('/formen/:id/zeitlinie/:gruppeId', requireAuth, requireGm, (req, res) => {
  const geladen = formFuerGm(req, res);
  if (!geladen) return;
  const { karte, ebene, form } = geladen;
  const zl = zeitlinieAus(req, res, req.params.gruppeId);
  if (!zl) return zl === null ? nichtGefunden(res, 'Gruppe nicht gefunden') : undefined;
  const roh: unknown = req.body?.felder;
  const felder: KanonFeld[] =
    roh === undefined ? (Object.keys(KANON_FELDER) as KanonFeld[]) : Array.isArray(roh) ? (roh as KanonFeld[]) : [];
  if (!felder.length || !felder.every((f) => f in KANON_FELDER)) return ungueltig(res, 'Unbekannte Felder.');
  db.transaction(() => {
    db.prepare(`UPDATE map_shape_reveals SET ${felder.map((f) => KANON_FELDER[f]).join(', ')} WHERE shape_id = ? AND group_id = ?`).run(
      form.id,
      zl,
    );
    zeileAufraeumen.run(form.id, zl);
    formBeruehren.run(form.id);
  })();
  ebeneGeaendert(karte.id, ebene, ebene.id);
  res.json(ebeneAntwort(karte.id, ebene.id));
});

// What a group knows of a shape. Body { stufe: 'verborgen' | 'umriss' |
// 'bekannt' | null }; null = as „für alle" says. Knowledge only: deviations on
// the same row stay. Not for a shape of another timeline (or a group's own).
ebenenApi.put('/formen/:id/gruppen/:gruppeId', requireAuth, requireGm, (req, res) => {
  const geladen = formFuerGm(req, res);
  if (!geladen) return;
  const { karte, ebene, form } = geladen;
  const zl = zeitlinieAus(req, res, req.params.gruppeId);
  if (!zl) return zl === null ? nichtGefunden(res, 'Gruppe nicht gefunden') : undefined;
  if (form.gruppeId !== null) return ungueltig(res, 'Eine Gruppenform bleibt bei ihrer Gruppe.');
  if (form.zeitlinieGruppeId !== null && form.zeitlinieGruppeId !== zl) {
    return ungueltig(res, 'Diese Form gehört zu einer anderen Zeitlinie.');
  }
  const stufe: unknown = req.body?.stufe ?? null;
  if (stufe !== null && !istZeilenStufe(stufe)) return ungueltig(res, 'Unbekannte Stufe.');
  db.transaction(() => {
    zeileAnlegen.run(form.id, zl);
    db.prepare('UPDATE map_shape_reveals SET stufe = ?, revealed_at = datetime(\'now\') WHERE shape_id = ? AND group_id = ?').run(
      stufe as ZeilenStufe | null,
      form.id,
      zl,
    );
    zeileAufraeumen.run(form.id, zl);
    formBeruehren.run(form.id);
  })();
  ebeneGeaendert(karte.id, ebene, ebene.id);
  res.json(ebeneAntwort(karte.id, ebene.id));
});
