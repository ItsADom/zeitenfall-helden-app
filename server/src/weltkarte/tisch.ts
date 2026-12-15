// Place plans at the table (world map phase 2, step 8): the VTT's "Szenen"
// flyout lists places and their maps, loads a map into a new scene, saves the
// active scene into a plan and reloads a linked scene from its plan.
//
// Only explicit actions copy anything. The table's own continuous saving
// never touches a plan: a plan changes when someone presses "Als Ortsplan
// speichern" / "Änderungen übernehmen", and only then is its picture redrawn
// (by the client, right after this answer). See docs/concepts/world-map.md.
//
// Who looks as whom:
//  * GM: the full world map view (all places, drafts included), at every
//    table, event groups too.
//  * Player: the table's group view, behind the table right "Ortspläne"
//    (perm_plans). Event groups have no world map knowledge, so players get
//    nothing there.
import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  besitzerNeuerKarte,
  darfKarteBearbeiten,
  darfUnterkarteAnlegen,
  fuerBetrachter,
  kartenPfad,
  karteSichtbar,
} from 'shared';
import type { KartenArt, KartenBetrachter, KartenOrt, KartenOrtVoll, OrtTyp } from 'shared';
import { requireAuth } from '../auth.js';
import type { SessionUser } from '../auth.js';
import { getOrCreateBoard, setActiveScene } from '../board.js';
import type { BoardRow } from '../board.js';
import { canUsePlans } from '../boardAccess.js';
import { db } from '../db.js';
import { insertFeedMessage } from '../feed.js';
import { isRoomMember } from '../routes.js';
import { broadcastBoardSettings, broadcastScene } from '../ws.js';
import { karteInfo, ladeKarte, ladeKartenBaum, ladeOrteVoll, listeKarten, mapVonOrt } from './daten.js';
import type { KarteZeile } from './daten.js';
import { PlanFehler, legePlanKarteAn, speichereSzeneAlsPlan, szeneAusKartenbild, szeneAusPlan, szeneNeuLaden } from './plaene.js';
import type { Uploader } from './plaene.js';
import { gruppenVorher, karteGeaendert } from './router.js';
import { betrachterFuer } from './zugriff.js';

export const tischApi = Router();

const NAME_MAX = 120;

interface TischKarte {
  id: number;
  name: string;
  art: KartenArt;
  /** Plan maps: plan data exists (a fresh plan map is empty until its first save). */
  hatPlan: boolean;
  /** Picture maps: an image is uploaded. */
  hatBild: boolean;
  entwurf: boolean;
  /** Owned by a group (a group's own map), not the GM. */
  gruppenKarte: boolean;
  /** This viewer may save the scene into it. */
  darfSpeichern: boolean;
}

interface TischOrt {
  id: number;
  name: string;
  typ: OrtTyp;
  /** As the world map colours the marker (its origin as this viewer sees it, and the owner group). */
  herkunft: KartenOrt['herkunft'];
  gruppeId: number | null;
  /** Map the place lies on (for the world map link). */
  mapId: number;
  /** Breadcrumb down to the place's map: map and place names, top first. */
  pfad: string[];
  karten: TischKarte[];
  /** This viewer may add a new plan here. */
  darfPlanAnlegen: boolean;
}

interface Zugang {
  user: SessionUser;
  gruppeId: number;
  board: BoardRow;
  b: KartenBetrachter;
  wer: Uploader;
  /** `?gruppe=` for world map calls of this viewer (picture redraw, links). */
  ansicht: number | null;
}

function idParam(v: unknown): number | null {
  if (typeof v === 'number' && Number.isInteger(v) && v > 0) return v;
  return typeof v === 'string' && /^\d{1,10}$/.test(v) ? Number(v) : null;
}

/** Room member (or GM) with the plan right; answers itself and returns null otherwise. */
function zugang(req: Request, res: Response): Zugang | null {
  const user = req.user as SessionUser;
  const gruppeId = idParam(req.params.gruppe);
  const gibtEs = gruppeId !== null && !!db.prepare('SELECT 1 FROM groups WHERE id = ?').get(gruppeId);
  if (!gibtEs || !(user.isGm || isRoomMember(user.id, gruppeId!))) {
    res.status(404).json({ error: 'Nicht gefunden' });
    return null;
  }
  const board = getOrCreateBoard(gruppeId!);
  const wer = { id: user.id, name: user.displayName };
  if (user.isGm) return { user, gruppeId: gruppeId!, board, b: { istGm: true, gruppeId: null }, wer, ansicht: null };
  if (!canUsePlans(board, { userId: user.id, isGm: false }, gruppeId!)) {
    res.status(403).json({ error: 'Ortspläne sind an diesem Tisch der Spielleitung vorbehalten.' });
    return null;
  }
  const b = betrachterFuer(user, gruppeId!);
  if (!b) {
    res.status(403).json({ error: 'An diesem Tisch gibt es keine Ortspläne.' });
    return null;
  }
  return { user, gruppeId: gruppeId!, board, b, wer, ansicht: gruppeId! };
}

function sichtbareKarte(id: number | null, b: KartenBetrachter): KarteZeile | undefined {
  if (id === null) return undefined;
  const karte = ladeKarte(id);
  return karte && karteSichtbar(id, ladeKartenBaum(), b) ? karte : undefined;
}

/** The place as this viewer knows it, if visible and on a visible map. */
function sichtbarerOrt(
  ortId: number | null,
  b: KartenBetrachter,
): { ort: KartenOrt; voll: KartenOrtVoll; mapId: number } | undefined {
  if (ortId === null) return undefined;
  const mapId = mapVonOrt(ortId);
  if (mapId === undefined || !sichtbareKarte(mapId, b)) return undefined;
  const voll = ladeOrteVoll(mapId, ortId)[0];
  const ort = voll ? fuerBetrachter([voll], b)[0] : undefined;
  return ort && voll ? { ort, voll, mapId } : undefined;
}

/**
 * May this viewer add a plan on the place? Built from the place's own row:
 * ladeKartenBaum() only holds places that already have a map, so a fresh
 * place would always look forbidden there.
 */
function darfPlanAnlegen(voll: KartenOrtVoll, mapId: number, b: KartenBetrachter): boolean {
  return darfUnterkarteAnlegen({ ...voll, mapId, geloescht: false }, b);
}

function fehler(res: Response, err: unknown): void {
  if (err instanceof PlanFehler) {
    res.status(400).json({ error: err.message });
    return;
  }
  console.error('[weltkarte] Tisch:', err);
  res.status(500).json({ error: 'Das hat nicht geklappt.' });
}

// The picker's list: every place this viewer sees, with its maps. Loaded when
// the picker opens and again when the window regains focus; no live channel.
tischApi.get('/:gruppe/auswahl', requireAuth, (req, res) => {
  const z = zugang(req, res);
  if (!z) return;
  const baum = ladeKartenBaum();
  const karten = listeKarten().filter((k) => karteSichtbar(k.id, baum, z.b));
  const mitPlan = new Set(
    (db.prepare('SELECT map_id FROM map_plans').all() as { map_id: number }[]).map((r) => r.map_id),
  );

  // Places as this viewer knows them, per visible map.
  const orteJeKarte = new Map<number, KartenOrt[]>();
  const vollJeOrt = new Map<number, KartenOrtVoll>();
  const ortName = new Map<number, string>();
  for (const k of karten) {
    const alleVoll = ladeOrteVoll(k.id);
    for (const v of alleVoll) vollJeOrt.set(v.id, v);
    const orte = fuerBetrachter(alleVoll, z.b);
    orteJeKarte.set(k.id, orte);
    for (const o of orte) ortName.set(o.id, o.name);
  }
  const kartenName = new Map(karten.map((k) => [k.id, k.name]));
  const pfadZu = (mapId: number): string[] =>
    kartenPfad(mapId, baum).flatMap((p) => [
      ...(p.ortId !== null ? [ortName.get(p.ortId) ?? '?'] : []),
      kartenName.get(p.mapId) ?? '?',
    ]);
  const kartenAmOrt = new Map<number, KarteZeile[]>();
  for (const k of karten) {
    if (k.ort_id === null) continue;
    kartenAmOrt.set(k.ort_id, [...(kartenAmOrt.get(k.ort_id) ?? []), k]);
  }

  const orte: TischOrt[] = [];
  for (const k of karten) {
    const pfad = pfadZu(k.id);
    for (const o of orteJeKarte.get(k.id) ?? []) {
      orte.push({
        id: o.id,
        name: o.name,
        typ: o.typ,
        herkunft: o.herkunft,
        gruppeId: o.gruppeId,
        mapId: k.id,
        pfad,
        karten: (kartenAmOrt.get(o.id) ?? []).map((m) => ({
          id: m.id,
          name: m.name,
          art: m.art,
          hatPlan: mitPlan.has(m.id),
          hatBild: m.kachel_version > 0,
          entwurf: !!m.entwurf,
          gruppenKarte: m.gruppe_id !== null,
          darfSpeichern: m.art === 'plan' && darfKarteBearbeiten({ gruppeId: m.gruppe_id }, z.b),
        })),
        darfPlanAnlegen: darfPlanAnlegen(vollJeOrt.get(o.id)!, k.id, z.b),
      });
    }
  }
  res.json({ ansicht: z.ansicht, orte });
});

// Load a map into a NEW scene. GM: the table switches to it. Player: the
// scene is only added to the list and the chat says so; switching stays
// with the GM.
tischApi.post('/:gruppe/laden', requireAuth, (req, res) => {
  const z = zugang(req, res);
  if (!z) return;
  const karte = sichtbareKarte(idParam(req.body?.mapId), z.b);
  if (!karte || karte.ort_id === null) return res.status(404).json({ error: 'Karte nicht gefunden' });
  const ort = sichtbarerOrt(karte.ort_id, z.b);
  const ortName = ort?.ort.name ?? '';
  const name = ortName ? `${ortName} · ${karte.name}` : karte.name;
  try {
    const szene =
      karte.art === 'plan'
        ? szeneAusPlan(karte.id, z.gruppeId, { name, nebelKomplett: req.body?.nebelKomplett === true }, z.wer)
        : szeneAusKartenbild(karte.id, z.gruppeId, name, z.wer);
    if (z.user.isGm) {
      setActiveScene(z.gruppeId, szene.id);
      broadcastScene(z.gruppeId);
    } else {
      const was = karte.art === 'plan' ? 'den Plan' : 'die Karte';
      insertFeedMessage(
        z.gruppeId,
        { userId: z.user.id, charId: null, name: z.user.displayName },
        `hat ${was} „${karte.name}“${ortName ? ` (${ortName})` : ''} als Szene bereitgelegt.`,
        true,
      );
    }
    res.status(201).json({ szene: { id: szene.id, name: szene.name }, aktiv: z.user.isGm });
  } catch (err) {
    fehler(res, err);
  }
});

// Save the ACTIVE scene into a plan: an existing one (`mapId`) or a new one
// on a place (`ortId` + `name`). The client redraws the picture right after.
tischApi.post('/:gruppe/speichern', requireAuth, (req, res) => {
  const z = zugang(req, res);
  if (!z) return;
  let mapId: number;
  let vorher: Set<number> = new Set();
  if (req.body?.mapId !== undefined) {
    const karte = sichtbareKarte(idParam(req.body.mapId), z.b);
    if (!karte) return res.status(404).json({ error: 'Karte nicht gefunden' });
    if (karte.art !== 'plan') return res.status(400).json({ error: 'In eine Bildkarte lässt sich keine Szene speichern.' });
    if (!darfKarteBearbeiten({ gruppeId: karte.gruppe_id }, z.b)) return res.status(403).json({ error: 'Keine Berechtigung' });
    mapId = karte.id;
    vorher = gruppenVorher(mapId);
  } else {
    const gefunden = sichtbarerOrt(idParam(req.body?.ortId), z.b);
    if (!gefunden) return res.status(404).json({ error: 'Ort nicht gefunden' });
    if (!darfPlanAnlegen(gefunden.voll, gefunden.mapId, z.b)) return res.status(403).json({ error: 'Keine Berechtigung' });
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > NAME_MAX) return res.status(400).json({ error: 'Name fehlt oder ist zu lang.' });
    const gruppeId = besitzerNeuerKarte(z.b);
    // Like every new GM sub-map: a draft until the GM releases it on the world map.
    mapId = legePlanKarteAn(gefunden.ort.id, name, gruppeId, gruppeId === null, z.user.id);
  }
  try {
    speichereSzeneAlsPlan(z.board.id, mapId, { istGm: z.user.isGm }, z.wer);
  } catch (err) {
    return fehler(res, err);
  }
  karteGeaendert(mapId, vorher);
  broadcastBoardSettings(z.gruppeId);
  res.json({ karte: karteInfo(ladeKarte(mapId)!), ansicht: z.ansicht });
});

// "Aus dem Ortsplan neu laden": the active scene's map layer from its plan;
// fog, tokens and measurements stay.
tischApi.post('/:gruppe/neu-laden', requireAuth, (req, res) => {
  const z = zugang(req, res);
  if (!z) return;
  const karte = sichtbareKarte(z.board.planMapId, z.b);
  if (!karte || karte.art !== 'plan') return res.status(404).json({ error: 'Der verbundene Ortsplan ist nicht (mehr) sichtbar.' });
  try {
    szeneNeuLaden(z.board.id, z.wer);
  } catch (err) {
    return fehler(res, err);
  }
  broadcastScene(z.gruppeId);
  res.json({ ok: true });
});
