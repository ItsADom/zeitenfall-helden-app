// In-game calendar REST API, mounted at /api/kalender below the instance gate.
// See docs/concepts/calendar.md.
//
// Access like the world map: only fixed groups; a player only for a group
// they have a character in; the GM for every fixed group. Not allowed = 404.
// The GM's private entries never leave the server for a player.
import { Router } from 'express';
import type { Request, Response } from 'express';
import { MAX_REISETAGE, TAGE_PRO_JAHR, istUhrzeit, karteSichtbar, wetterBrauchtZweiten } from 'shared';
import type { ExpressionRollPayload, KalenderAntwort, KalenderEintrag, KalenderNotiz, KalenderReise, KalenderWetter } from 'shared';
import { requireAuth, requireGm } from '../auth.js';
import type { SessionUser } from '../auth.js';
import { db } from '../db.js';
import { rollD20 } from '../dice.js';
import { insertFeedRoll } from '../feed.js';
import { ladeKartenBaum } from '../weltkarte/daten.js';
import { meldeAllenKalendern, meldeKalenderAenderung } from './live.js';
import { anzeigeVon, datumSetzen, istFesteGruppe, kalenderVon, mitgliederVon, neuerTag, reihenfolgeVon } from './zeit.js';

export const kalenderApi = Router();
kalenderApi.use(requireAuth);

const MAX_EINTRAG = 4000;
const MAX_NOTIZ = 2000;
const MAX_REISE_NAME = 120;
const MAX_REISE_TEXT = 500;
/** Days stay within ±100000 years: plenty, and far from any integer trouble. */
const MAX_TAG = 100_000 * TAGE_PRO_JAHR;

function nutzer(req: Request): SessionUser {
  return req.user!;
}

function idParam(v: unknown): number | null {
  return typeof v === 'string' && /^\d{1,10}$/.test(v) ? Number(v) : null;
}

function tagWert(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= MAX_TAG ? v : null;
}

function nichtGefunden(res: Response): void {
  res.status(404).json({ error: 'Nicht gefunden' });
}

function ungueltig(res: Response, error = 'Ungültige Angaben'): void {
  res.status(400).json({ error });
}

function istMitglied(userId: number, groupId: number): boolean {
  return !!db.prepare('SELECT 1 FROM characters WHERE owner_user_id = ? AND group_id = ?').get(userId, groupId);
}

/** The group of `:gruppeId` if this user may see its calendar, else null (answer 404). */
function gruppeFuer(req: Request): number | null {
  const id = idParam(req.params.gruppeId);
  if (id === null || !istFesteGruppe(id)) return null;
  const u = nutzer(req);
  return u.isGm || istMitglied(u.id, id) ? id : null;
}

/** Groups this user may open the calendar for. */
kalenderApi.get('/gruppen', (req, res) => {
  const u = nutzer(req);
  const gruppen = u.isGm
    ? db.prepare('SELECT id, name FROM groups WHERE is_temp = 0 ORDER BY name COLLATE NOCASE').all()
    : db
        .prepare(
          `SELECT DISTINCT g.id, g.name FROM characters c JOIN groups g ON g.id = c.group_id
            WHERE c.owner_user_id = ? AND g.is_temp = 0 ORDER BY g.name COLLATE NOCASE`,
        )
        .all(u.id);
  res.json({ gruppen });
});

// ---------------------------------------------------------------------------
// Places a group knows (for links from entries)

interface OrtKurz {
  id: number;
  kartenId: number;
  kartenName: string;
  name: string;
}

/** Every place group `g` can see on the map, under the name the group knows it by. */
function bekannteOrte(g: number): OrtKurz[] {
  const roh = db
    .prepare(
      `SELECT p.id, p.map_id AS kartenId, m.name AS kartenName,
              CASE WHEN p.owner_group_id IS NULL THEN COALESCE(NULLIF(TRIM(r.label), ''), p.name) ELSE p.name END AS name
         FROM map_places p
         JOIN maps m ON m.id = p.map_id AND m.geloescht_at IS NULL
         LEFT JOIN map_place_reveals r ON r.place_id = p.id AND r.group_id = ?
        WHERE p.geloescht_at IS NULL
          AND (p.owner_group_id = ? OR (p.owner_group_id IS NULL AND (p.fuer_alle = 1 OR r.group_id IS NOT NULL)))
        ORDER BY name COLLATE NOCASE`,
    )
    .all(g, g) as OrtKurz[];
  const baum = ladeKartenBaum();
  return roh.filter((o) => karteSichtbar(o.kartenId, baum, { istGm: false, gruppeId: g }));
}

kalenderApi.get('/:gruppeId/orte', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  res.json({ orte: bekannteOrte(g) });
});

/** Parses an optional place link; undefined = absent, null = remove, false = not a place this group knows. */
function ortFeld(v: unknown, g: number): number | null | undefined | false {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'number' || !Number.isInteger(v)) return false;
  return bekannteOrte(g).some((o) => o.id === v) ? v : false;
}

// ---------------------------------------------------------------------------
// Reading

interface EintragZeile {
  id: number;
  tag: number;
  autor_user_id: number | null;
  autor_name: string;
  text: string;
  uhrzeit: string | null;
  privat: number;
  ort_id: number | null;
  created_at: string;
  updated_at: string;
}

function ladeReisen(g: number, u: SessionUser): KalenderReise[] {
  const zeilen = db
    .prepare(
      `SELECT id, start_tag AS startTag, tage, name, text, privat, autor_user_id AS autorId, autor_name AS autorName FROM kalender_reisen
        WHERE group_id = ? AND geloescht_at IS NULL ${u.isGm ? '' : 'AND privat = 0'} ORDER BY start_tag, id`,
    )
    .all(g) as (Omit<KalenderReise, 'privat'> & { privat: number })[];
  return zeilen.map((z) => ({ ...z, privat: !!z.privat }));
}

function ladeAntwort(g: number, u: SessionUser): KalenderAntwort {
  const k = kalenderVon(g);
  const gruppe = db.prepare('SELECT id, name FROM groups WHERE id = ?').get(g) as { id: number; name: string };
  const tage = db
    .prepare('SELECT tag, wettermacher_id, wettermacher_name, wurf, zweiter, gewuerfelt_von FROM kalender_tage WHERE group_id = ?')
    .all(g) as {
    tag: number;
    wettermacher_id: number | null;
    wettermacher_name: string | null;
    wurf: number | null;
    zweiter: number | null;
    gewuerfelt_von: string | null;
  }[];
  const wetter: Record<number, KalenderWetter> = {};
  for (const t of tage) {
    wetter[t.tag] = {
      wettermacherId: t.wettermacher_id,
      wettermacherName: t.wettermacher_name,
      wurf: t.wurf,
      zweiter: t.zweiter,
      gewuerfeltVon: t.gewuerfelt_von,
    };
  }
  // Within a day: entries without a time first (NULL sorts first), then by time.
  const zeilen = db
    .prepare(
      `SELECT id, tag, autor_user_id, autor_name, text, uhrzeit, privat, ort_id, created_at, updated_at FROM kalender_eintraege
        WHERE group_id = ? AND geloescht_at IS NULL ${u.isGm ? '' : 'AND privat = 0'} ORDER BY tag, uhrzeit, id`,
    )
    .all(g) as EintragZeile[];
  const notizen = db
    .prepare(
      `SELECT n.id, n.eintrag_id, n.autor_user_id, n.autor_name, n.text, n.created_at FROM kalender_notizen n
         JOIN kalender_eintraege e ON e.id = n.eintrag_id
        WHERE e.group_id = ? AND n.geloescht_at IS NULL ORDER BY n.id`,
    )
    .all(g) as { id: number; eintrag_id: number; autor_user_id: number | null; autor_name: string; text: string; created_at: string }[];
  const notizenVon = new Map<number, KalenderNotiz[]>();
  for (const n of notizen) {
    const liste = notizenVon.get(n.eintrag_id) ?? [];
    liste.push({ id: n.id, autorId: n.autor_user_id, autorName: n.autor_name, text: n.text, erstelltAm: n.created_at });
    notizenVon.set(n.eintrag_id, liste);
  }
  const orte = new Map(bekannteOrte(g).map((o) => [o.id, o]));
  const eintraege: KalenderEintrag[] = zeilen.map((z) => {
    const o = z.ort_id !== null ? orte.get(z.ort_id) : undefined;
    return {
      id: z.id,
      tag: z.tag,
      autorId: z.autor_user_id,
      autorName: z.autor_name,
      text: z.text,
      uhrzeit: z.uhrzeit,
      privat: !!z.privat,
      ort: o ? { id: o.id, kartenId: o.kartenId, name: o.name } : null,
      notizen: notizenVon.get(z.id) ?? [],
      erstelltAm: z.created_at,
      geaendertAm: z.updated_at,
    };
  });
  return {
    gruppe,
    anzeige: anzeigeVon(k),
    heute: k.heute,
    reihenfolge: reihenfolgeVon(k),
    wettermacherHeute: k.wettermacher_id,
    wetter,
    eintraege,
    reisen: ladeReisen(g, u),
  };
}

kalenderApi.get('/:gruppeId', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  res.json(ladeAntwort(g, nutzer(req)));
});

// ---------------------------------------------------------------------------
// Time (GM)

kalenderApi.post('/:gruppeId/neuer-tag', requireGm, (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  if (kalenderVon(g).heute === null) return ungueltig(res, 'Es ist noch kein Datum gesetzt.');
  neuerTag(g, nutzer(req));
  res.json(ladeAntwort(g, nutzer(req)));
});

kalenderApi.put('/:gruppeId/heute', requireGm, (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const tag = tagWert((req.body ?? {}).tag);
  if (tag === null) return ungueltig(res);
  datumSetzen(g, tag, nutzer(req));
  res.json(ladeAntwort(g, nutzer(req)));
});

/** Year count, month subtitles and rotation order of one group. */
kalenderApi.put('/:gruppeId/einstellungen', requireGm, (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const k = kalenderVon(g);
  let jahrName = k.jahr_name;
  let jahrVersatz = k.jahr_versatz;
  let untertitel = k.untertitel_json;
  let reihenfolge = k.wetter_reihenfolge_json;
  if (b.jahrName !== undefined) {
    if (typeof b.jahrName !== 'string' || b.jahrName.trim().length > 30) return ungueltig(res);
    jahrName = b.jahrName.trim();
  }
  if (b.jahrVersatz !== undefined) {
    if (typeof b.jahrVersatz !== 'number' || !Number.isInteger(b.jahrVersatz) || Math.abs(b.jahrVersatz) > 100_000) return ungueltig(res);
    jahrVersatz = b.jahrVersatz;
  }
  if (b.untertitel !== undefined) {
    const u = b.untertitel;
    if (!Array.isArray(u) || u.length !== 12 || u.some((x) => typeof x !== 'string' || x.trim().length > 30)) return ungueltig(res);
    untertitel = JSON.stringify(u.map((x: string) => x.trim()));
  }
  if (b.reihenfolge !== undefined) {
    const r = b.reihenfolge;
    const mitglieder = new Set(mitgliederVon(g).map((m) => m.id));
    if (!Array.isArray(r) || r.some((x) => !Number.isInteger(x) || !mitglieder.has(x as number))) return ungueltig(res);
    reihenfolge = JSON.stringify(r);
  }
  db.prepare(
    'UPDATE kalender_gruppen SET jahr_name = ?, jahr_versatz = ?, untertitel_json = ?, wetter_reihenfolge_json = ? WHERE group_id = ?',
  ).run(jahrName, jahrVersatz, untertitel, reihenfolge, g);
  meldeKalenderAenderung(g);
  res.json(ladeAntwort(g, nutzer(req)));
});

/** Which day is a Montag: one setting for every group (the week is world-wide). */
kalenderApi.put('/:gruppeId/montag', requireGm, (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const tag = tagWert((req.body ?? {}).tag);
  if (tag === null) return ungueltig(res);
  const imJahr = tag - Math.floor(tag / TAGE_PRO_JAHR) * TAGE_PRO_JAHR;
  if (imJahr >= 180 && imJahr < 185) return ungueltig(res, 'Ein Namenloser Tag hat keinen Wochentag.');
  db.prepare('UPDATE kalender_einstellungen SET montag_tag = ? WHERE id = 1').run(tag);
  meldeAllenKalendern();
  res.json(ladeAntwort(g, nutzer(req)));
});

// ---------------------------------------------------------------------------
// Weather

/**
 * Rolls the weather of a day: the Wettermacher's player, or the GM standing in.
 * A d20; on a 1 or a 20 a second d20 that is only noted. Goes to the feed.
 */
kalenderApi.post('/:gruppeId/wetter', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const u = nutzer(req);
  const tag = tagWert((req.body ?? {}).tag);
  if (tag === null) return ungueltig(res);
  const zeile = db
    .prepare(
      `SELECT t.wettermacher_id, t.wettermacher_name, t.wurf, c.owner_user_id, c.name AS char_name
         FROM kalender_tage t LEFT JOIN characters c ON c.id = t.wettermacher_id
        WHERE t.group_id = ? AND t.tag = ?`,
    )
    .get(g, tag) as
    | { wettermacher_id: number | null; wettermacher_name: string | null; wurf: number | null; owner_user_id: number | null; char_name: string | null }
    | undefined;
  if (!zeile) return ungueltig(res, 'Für diesen Tag steht kein Wetterwurf an.');
  if (zeile.wurf !== null) return res.status(409).json({ error: 'Das Wetter ist schon gewürfelt.' });
  const eigener = zeile.owner_user_id === u.id && zeile.wettermacher_id !== null;
  if (!eigener && !u.isGm) return res.status(403).json({ error: 'Nur der Wettermacher des Tages oder die Spielleitung würfelt.' });
  const wurf = rollD20();
  const zweiter = wetterBrauchtZweiten(wurf) ? rollD20() : null;
  const von = eigener ? (zeile.char_name ?? u.displayName) : u.displayName;
  // Guarded: a double click cannot roll twice.
  const r = db
    .prepare(
      `UPDATE kalender_tage SET wurf = ?, zweiter = ?, gewuerfelt_von = ?, gewuerfelt_am = datetime('now')
        WHERE group_id = ? AND tag = ? AND wurf IS NULL`,
    )
    .run(wurf, zweiter, von, g, tag);
  if (r.changes === 0) return res.status(409).json({ error: 'Das Wetter ist schon gewürfelt.' });
  const fuer = !eigener && zeile.wettermacher_name ? ` für ${zeile.wettermacher_name}` : '';
  const roll: ExpressionRollPayload = {
    mode: 'expr',
    label: `Wetter${fuer}`,
    expression: { kind: 'dice', count: 1, sides: 20 },
    dice: [wurf],
    // No confirmation: the second die is only noted (concept), shown as text.
    confirmations: [],
    pending: [],
    resolved: true,
    rawSum: wurf,
    adjustedSum: wurf,
    flagged: false,
    ...(zweiter !== null ? { outcomeLabel: `Zweiter Wurf: ${zweiter}` } : {}),
  };
  insertFeedRoll(g, { userId: u.id, charId: eigener ? zeile.wettermacher_id : null, name: von }, null, 'public', roll);
  meldeKalenderAenderung(g);
  res.json(ladeAntwort(g, u));
});

/** GM correction of a stored roll; wurf null clears it (the day can be rolled again). */
kalenderApi.put('/:gruppeId/wetter/:tag', requireGm, (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const tag = Number(req.params.tag);
  if (!Number.isInteger(tag) || Math.abs(tag) > MAX_TAG) return ungueltig(res);
  const b = (req.body ?? {}) as { wurf?: unknown; zweiter?: unknown };
  const w20 = (v: unknown) => v === null || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 20);
  if (!w20(b.wurf) || (b.zweiter !== undefined && !w20(b.zweiter))) return ungueltig(res);
  const wurf = b.wurf as number | null;
  const zweiter = wurf === null ? null : ((b.zweiter as number | null | undefined) ?? null);
  const r = db
    .prepare(
      `UPDATE kalender_tage SET wurf = ?, zweiter = ?, gewuerfelt_von = ?, gewuerfelt_am = CASE WHEN ? IS NULL THEN NULL ELSE datetime('now') END
        WHERE group_id = ? AND tag = ?`,
    )
    .run(wurf, zweiter, wurf === null ? null : nutzer(req).displayName, wurf, g, tag);
  if (r.changes === 0) return ungueltig(res, 'Für diesen Tag gibt es keinen Wetterwurf.');
  meldeKalenderAenderung(g);
  res.json(ladeAntwort(g, nutzer(req)));
});

// ---------------------------------------------------------------------------
// Entries and notes

function textWert(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t && t.length <= max ? t : null;
}

/** Parses an optional time of day; undefined = absent, null = remove, false = not a time. */
function uhrzeitFeld(v: unknown): string | null | undefined | false {
  if (v === undefined || v === null) return v;
  return istUhrzeit(v) ? v : false;
}

kalenderApi.post('/:gruppeId/eintraege', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const u = nutzer(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const tag = tagWert(b.tag);
  const text = textWert(b.text, MAX_EINTRAG);
  const ort = ortFeld(b.ortId, g);
  const uhrzeit = uhrzeitFeld(b.uhrzeit);
  if (tag === null || text === null || ort === false || uhrzeit === false) return ungueltig(res);
  // Only the GM has private entries.
  const privat = u.isGm && b.privat === true ? 1 : 0;
  db.prepare('INSERT INTO kalender_eintraege (group_id, tag, autor_user_id, autor_name, text, uhrzeit, privat, ort_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    g,
    tag,
    u.id,
    u.displayName,
    text,
    uhrzeit ?? null,
    privat,
    ort ?? null,
  );
  meldeKalenderAenderung(g, privat === 1);
  res.json(ladeAntwort(g, u));
});

/** The entry if this user may change it (its author, or the GM). */
function eigenerEintrag(req: Request, g: number): { id: number; privat: number; autor_user_id: number | null } | null {
  const id = idParam(req.params.id);
  if (id === null) return null;
  const u = nutzer(req);
  const e = db
    .prepare('SELECT id, autor_user_id, privat FROM kalender_eintraege WHERE id = ? AND group_id = ? AND geloescht_at IS NULL')
    .get(id, g) as { id: number; autor_user_id: number | null; privat: number } | undefined;
  if (!e || (e.privat && !u.isGm)) return null;
  return u.isGm || e.autor_user_id === u.id ? e : null;
}

kalenderApi.patch('/:gruppeId/eintraege/:id', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const e = eigenerEintrag(req, g);
  if (!e) return nichtGefunden(res);
  const u = nutzer(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const text = b.text === undefined ? undefined : textWert(b.text, MAX_EINTRAG);
  const ort = ortFeld(b.ortId, g);
  const tag = b.tag === undefined ? undefined : tagWert(b.tag);
  const uhrzeit = uhrzeitFeld(b.uhrzeit);
  if (text === null || ort === false || tag === null || uhrzeit === false) return ungueltig(res);
  // Only the GM's own entries can be private: a player's entry must never vanish from its author.
  if (b.privat !== undefined && (typeof b.privat !== 'boolean' || !u.isGm || e.autor_user_id !== u.id)) return ungueltig(res);
  db.prepare(
    `UPDATE kalender_eintraege SET text = COALESCE(?, text), tag = COALESCE(?, tag),
       ort_id = CASE WHEN ? THEN ? ELSE ort_id END, uhrzeit = CASE WHEN ? THEN ? ELSE uhrzeit END, privat = COALESCE(?, privat), updated_at = datetime('now')
     WHERE id = ?`,
  ).run(text ?? null, tag ?? null, ort !== undefined ? 1 : 0, ort ?? null, uhrzeit !== undefined ? 1 : 0, uhrzeit ?? null, b.privat === undefined ? null : b.privat ? 1 : 0, e.id);
  // Private before and after: only the GM's view changed.
  meldeKalenderAenderung(g, !!e.privat && b.privat !== false);
  res.json(ladeAntwort(g, u));
});

kalenderApi.delete('/:gruppeId/eintraege/:id', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const e = eigenerEintrag(req, g);
  if (!e) return nichtGefunden(res);
  db.prepare("UPDATE kalender_eintraege SET geloescht_at = datetime('now') WHERE id = ?").run(e.id);
  meldeKalenderAenderung(g, !!e.privat);
  res.json(ladeAntwort(g, nutzer(req)));
});

kalenderApi.post('/:gruppeId/eintraege/:id/notizen', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const u = nutzer(req);
  const id = idParam(req.params.id);
  const e =
    id === null
      ? undefined
      : (db.prepare('SELECT id, privat FROM kalender_eintraege WHERE id = ? AND group_id = ? AND geloescht_at IS NULL').get(id, g) as
          | { id: number; privat: number }
          | undefined);
  if (!e || (e.privat && !u.isGm)) return nichtGefunden(res);
  const text = textWert((req.body ?? {}).text, MAX_NOTIZ);
  if (text === null) return ungueltig(res);
  db.prepare('INSERT INTO kalender_notizen (eintrag_id, autor_user_id, autor_name, text) VALUES (?, ?, ?, ?)').run(e.id, u.id, u.displayName, text);
  meldeKalenderAenderung(g, !!e.privat);
  res.json(ladeAntwort(g, u));
});

kalenderApi.delete('/:gruppeId/notizen/:id', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const u = nutzer(req);
  const id = idParam(req.params.id);
  const n =
    id === null
      ? undefined
      : (db
          .prepare(
            `SELECT n.id, n.autor_user_id, e.privat FROM kalender_notizen n JOIN kalender_eintraege e ON e.id = n.eintrag_id
              WHERE n.id = ? AND e.group_id = ? AND n.geloescht_at IS NULL AND e.geloescht_at IS NULL`,
          )
          .get(id, g) as { id: number; autor_user_id: number | null; privat: number } | undefined);
  if (!n || (n.privat && !u.isGm) || (!u.isGm && n.autor_user_id !== u.id)) return nichtGefunden(res);
  db.prepare("UPDATE kalender_notizen SET geloescht_at = datetime('now') WHERE id = ?").run(n.id);
  meldeKalenderAenderung(g, !!n.privat);
  res.json(ladeAntwort(g, u));
});

// ---------------------------------------------------------------------------
// Journeys. A shared plan: every member may change or delete one, unlike an
// entry, which belongs to its author.

/** The given fields of a journey, checked; null = something is invalid. */
function reiseFelder(b: Record<string, unknown>): { startTag?: number; tage?: number; name?: string; text?: string } | null {
  const f: { startTag?: number; tage?: number; name?: string; text?: string } = {};
  if (b.startTag !== undefined) {
    const t = tagWert(b.startTag);
    if (t === null) return null;
    f.startTag = t;
  }
  if (b.tage !== undefined) {
    if (typeof b.tage !== 'number' || !Number.isInteger(b.tage) || b.tage < 1 || b.tage > MAX_REISETAGE) return null;
    f.tage = b.tage;
  }
  if (b.name !== undefined) {
    const n = textWert(b.name, MAX_REISE_NAME);
    if (n === null) return null;
    f.name = n;
  }
  if (b.text !== undefined) {
    if (typeof b.text !== 'string' || b.text.trim().length > MAX_REISE_TEXT) return null;
    f.text = b.text.trim();
  }
  return f;
}

/** The journey of `:id` if this user can see it, else null (answer 404). */
function reiseFuer(req: Request, g: number): { id: number; privat: number; autor_user_id: number | null } | null {
  const id = idParam(req.params.id);
  if (id === null) return null;
  const z = db
    .prepare('SELECT id, privat, autor_user_id FROM kalender_reisen WHERE id = ? AND group_id = ? AND geloescht_at IS NULL')
    .get(id, g) as { id: number; privat: number; autor_user_id: number | null } | undefined;
  return !z || (z.privat && !nutzer(req).isGm) ? null : z;
}

kalenderApi.post('/:gruppeId/reisen', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const u = nutzer(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const f = reiseFelder(b);
  if (!f || f.startTag === undefined || f.tage === undefined || f.name === undefined) return ungueltig(res);
  const privat = u.isGm && b.privat === true ? 1 : 0;
  db.prepare(
    'INSERT INTO kalender_reisen (group_id, start_tag, tage, name, text, privat, autor_user_id, autor_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(g, f.startTag, f.tage, f.name, f.text ?? '', privat, u.id, u.displayName);
  meldeKalenderAenderung(g, privat === 1);
  res.json(ladeAntwort(g, u));
});

kalenderApi.patch('/:gruppeId/reisen/:id', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const z = reiseFuer(req, g);
  if (!z) return nichtGefunden(res);
  const u = nutzer(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const f = reiseFelder(b);
  if (!f) return ungueltig(res);
  // Only the GM's own journeys can be private: a player's must never vanish from the group.
  if (b.privat !== undefined && (typeof b.privat !== 'boolean' || !u.isGm || z.autor_user_id !== u.id)) return ungueltig(res);
  db.prepare(
    `UPDATE kalender_reisen SET start_tag = COALESCE(?, start_tag), tage = COALESCE(?, tage), name = COALESCE(?, name),
       text = COALESCE(?, text), privat = COALESCE(?, privat), updated_at = datetime('now') WHERE id = ?`,
  ).run(f.startTag ?? null, f.tage ?? null, f.name ?? null, f.text ?? null, b.privat === undefined ? null : b.privat ? 1 : 0, z.id);
  meldeKalenderAenderung(g, !!z.privat && b.privat !== false);
  res.json(ladeAntwort(g, u));
});

kalenderApi.delete('/:gruppeId/reisen/:id', (req, res) => {
  const g = gruppeFuer(req);
  if (g === null) return nichtGefunden(res);
  const z = reiseFuer(req, g);
  if (!z) return nichtGefunden(res);
  db.prepare("UPDATE kalender_reisen SET geloescht_at = datetime('now') WHERE id = ?").run(z.id);
  meldeKalenderAenderung(g, !!z.privat);
  res.json(ladeAntwort(g, nutzer(req)));
});
