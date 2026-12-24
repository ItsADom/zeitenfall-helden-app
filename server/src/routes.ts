import express, { Router } from 'express';
import { ACCESS_DENIED, abgleichen, blockWert, LIST_SECTION_IDS, MAX_TAB_KEYS, normalizeColumns, normalizeTabOrder, normalizeWidths, ohneVerborgeneItems } from 'shared';
import type { BilderAufraeumStatus, CoinPouch, Item, ItemOwnerType, SicherungsStatus, SucheAus, UserInfo } from 'shared';
import { MAX_CHIME_BYTES, istWavKopf } from 'shared';
import { instanceGate, mayEnter } from './accessGate.js';
import {
  createSession,
  destroySession,
  getSessionToken,
  hashPassword,
  invalidateSessionCache,
  requireAdmin,
  requireAuth,
  requireGm,
  requireGmOrAdmin,
  SESSION_TTL_DAYS,
  verifyPassword,
} from './auth.js';
import type { SessionUser } from './auth.js';
import { clientFehler, leereClientFehler, merkeClientFehler } from './clientFehler.js';
import { createAttemptLimiter, createTokenBucket, clientIp } from './rateLimit.js';
import { wikiApi } from './wiki/router.js';
import { weltkarteApi } from './weltkarte/router.js';
import { kalenderApi } from './kalender/router.js';
import { COMING_SOON, KNOWN_BUGS, veroeffentlichteEintraege } from 'shared/src/changelog.js';
import type { ChangelogAntwort } from 'shared';
import { ladeNeuigkeiten, merkeNeuigkeitenGesehen, neuigkeitBild } from './neuigkeiten.js';
import { neuerTag } from './kalender/zeit.js';
import { ladeHaeuser, ladeKategorien, verwalteHaeuser, verwalteKategorien } from './namenslisten.js';
import { ebenenApi } from './weltkarte/ebenen.js';
import { tischApi } from './weltkarte/tisch.js';
import { assetsFuer, ladeAsset, legeAssetAn, loescheAsset, loescheAssetsFuer, setzeAssetTitel } from './assets/store.js';
import { bildMasse } from './assets/masse.js';
import {
  hatGruppenPortrait,
  ladeGruppenPortrait,
  loescheGruppenPortrait,
  speichereGruppenPortrait,
  speichereGruppenPortraitOriginal,
} from './assets/portraits.js';
import { chimeInfo, ladeChime, loescheChime, speichereChime } from './assets/chimes.js';
import { db, initCharacterRows } from './db.js';
import { EASTER_EGG_CATALOG } from './easterEggs.js';
import { ladeAbzug, speichereAbzug } from './abzug.js';
import { loadFeedPage } from './feed.js';
import {
  MAX_FORMS,
  baseTabList,
  createForm,
  deleteAllForms,
  deleteForm,
  detachDomain,
  detachTab,
  linkDomain,
  linkTab,
  listSheets,
  releaseTabFollowers,
  renameSheet,
  resolveSheet,
  setActiveSheet,
} from './sheets.js';
import {
  companionGroupOf,
  companionOf,
  createCompanion,
  deleteCompanion,
  handCompanionsToGm,
  listCompanions,
  listOrphanCompanions,
  setCompanionOwner,
  setCompanionRollsBy,
  syncCompanionUsers,
} from './companions.js';
import { isSheetDomain } from 'shared';
import { setzeSchaerfe } from './schaerfe.js';
import { registriereThema } from './live/hub.js';
import { liveMeldung } from './live/themen.js';
import { canEditImages as canEditBoardImages } from './boardAccess.js';
import { createImage as createBoardImage, getBoard, getImageByAssetSlug, getOrCreateBoard, updateImage as updateBoardImage, listBoardsForGroup, loadBoardSnapshot, loadRoundTrackers, redactSnapshotForViewer } from './board.js';
import { listFavoriteProbes, listRollableProbes } from './diceSource.js';
import { broadcastBoardImageCreated, broadcastWartung, pushSchicksalspunkte, pushWoundsBoardSync } from './ws.js';
import { BOOT_ID, deployLaeuft, deployVerfuegbar, leseDeployStatus, stossDeployAn } from './deploy.js';
import { sicherungsStatus } from './backup.js';
import { aufraeumStatus, bestaetigePaar, fegeVerwaisteBilder } from './assets/sweep.js';
import {
  loadKoerperform,
  loadSection,
  loadVisibility,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_KEY,
  addCharTag,
  buildGroupOverview,
  buildSummary,
  removeCharTag,
  setGmNotiz,
  talentCatalogList,
  tagCatalogList,
  deletePortrait,
  savePortraitOriginal,
  NOT_A_SUB_SHEET,
  activeSheetId,
  displayName,
  importFullCharacter,
  instantiateStandardSections,
  loadAbilities,
  loadEquipmentPresets,
  loadFullCharacter,
  loadItemCategories,
  loadItemCategoriesForOwner,
  loadItems,
  loadItemsForOwner,
  loadHouses,
  loadHouseIds,
  loadRoomsForGroup,
  loadSucheAus,
  loadPouches,
  loadGroupPouch,
  saveGroupPouch,
  loescheItemsFuer,
  loeschePouchenFuer,
  hasPortrait,
  loadPortrait,
  loadTokenImage,
  saveTokenImage,
  deleteTokenImage,
  moveItem,
  loadItemMoveLog,
  savePortrait,
  applyAbilityOps,
  applyVorteilOps,
  loadVorteile,
  applyKoerperOps,
  loadKoerper,
  saveKoerperform,
  saveEquipmentPresets,
  saveItemCategories,
  saveItemCategoriesForOwner,
  seedItemCategoriesForOwner,
  applyItemOps,
  applyItemOpsForOwner,
  savePouches,
  saveSection,
  saveTabOrder,
  saveTableWidths,
  saveVisibility,
  saveWounds,
} from './characterData.js';
import {
  loadDynSection,
  GROUP_DYN,
  createDynSection,
  resolveTabTarget,
  createTab,
  deleteDynSection,
  deleteTab,
  instantiateGroupTabs,
  loadDynTabs,
  renameTab,
  reorderDynSections,
  reorderTabs,
  saveDynRows,
  sectionBelongsTo,
  tabBelongsTo,
  tabIsLocked,
  updateDynSection,
} from './dynSections.js';

export const api = Router();

// Liveness probe for the waiting screen of an admin-triggered redeploy — the
// one route deliberately registered ABOVE the instance gate, and the only one.
// On the dev instance that gate answers 403 to an authenticated player, and
// this endpoint has to keep working precisely when everything else is
// uncertain. It therefore carries no authentication and says as little as it
// possibly can: no commit, no version, no path. The boot id is a random value
// per process start and identifies nothing but "this is a different process
// than the one you were talking to".
//
// `wartung` is the single bit beyond liveness, and it earns its place: the
// announcement over the WebSocket necessarily goes out BEFORE anyone knows
// whether there is anything to deploy, so without it a run that ends in
// "already up to date" would leave every other browser waiting for a restart
// that never comes. It discloses nothing an observer could not see anyway by
// watching the site go briefly unavailable.
api.get('/health', (_req, res) => {
  res.json({ ok: true, boot: BOOT_ID, wartung: deployLaeuft() });
});

// Instance access gate — MUST stay the first middleware on the api router, and
// nothing but /health may be registered above it. A sub-router mounted above
// this line (api.use('/wiki', wikiApi), say) would bypass the gate entirely.
// Without RESTRICT_TO_ROLES this is a no-op, so nothing changes in production.
api.use(instanceGate);

// Tells open pages what a successful write changed (live/themen.ts). Above every
// sub-router, so no write route can be registered past it.
api.use(liveMeldung);

// Das Wiki bringt seine eigenen Routen, seinen eigenen Zugriffscheck und sein
// eigenes Schema mit (server/src/wiki/) und hängt sich hier mit einer Zeile ein
// — statt diese Datei weiter wachsen zu lassen.
api.use('/wiki', wikiApi);
// Weltkarte: gleiches Muster, eigener Zugriffscheck (server/src/weltkarte/).
api.use('/weltkarte/tisch', tischApi);
api.use('/weltkarte', weltkarteApi);
api.use('/weltkarte', ebenenApi);
// Kalender: gleiches Muster (server/src/kalender/).
api.use('/kalender', kalenderApi);

// Hinter einem HTTPS-Reverse-Proxy SECURE_COOKIES=1 setzen, damit das
// Sitzungs-Cookie nur über verschlüsselte Verbindungen übertragen wird.
const SECURE_COOKIES = /^(1|true)$/i.test(process.env.SECURE_COOKIES ?? '');
function sessionCookie(token: string, maxAgeSec: number): string {
  const parts = [`helden_session=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${maxAgeSec}`];
  if (SECURE_COOKIES) parts.push('Secure');
  return parts.join('; ');
}

interface CharRow {
  id: number;
  name: string;
  owner_user_id: number;
  // NULL, solange der Charakter keiner Gruppe angehört (Selbst-Anlage vor der
  // Freigabe oder eine abgelehnte Anfrage). requested_group_id trägt die vom
  // Spieler erbetene Gruppe, bis Spielleitung/Verwaltung entscheidet.
  group_id: number | null;
  active_form_id: number | null;
  base_form_label: string;
  requested_group_id: number | null;
  requested_at: number | null;
  theme: string;
  dice_shortcuts: string;
  chat_name: string;
}

function getChar(id: number): CharRow | undefined {
  return db.prepare('SELECT * FROM characters WHERE id = ?').get(id) as CharRow | undefined;
}

// Mitgliedschaft ist rein abgeleitet: wer einen Charakter in der Gruppe
// besitzt, ist Mitglied. Es gibt keine eigenständige Spieler-Gruppe-Zuordnung
// mehr (siehe Migration in db.ts).
export function isGroupMember(userId: number, groupId: number): boolean {
  return !!db.prepare('SELECT 1 FROM characters WHERE group_id = ? AND owner_user_id = ?').get(groupId, userId);
}

/** Additive Mitgliedschaft einer Event-Gruppe (temp_group_members) statt der festen characters.group_id. */
export function isTempGroupMember(userId: number, groupId: number): boolean {
  return !!db
    .prepare(
      `SELECT 1 FROM temp_group_members tgm JOIN characters c ON c.id = tgm.character_id
       WHERE tgm.temp_group_id = ? AND c.owner_user_id = ?`,
    )
    .get(groupId, userId);
}

/** Mitglied dieser Gruppe, egal ob fest oder additiv über eine Event-Gruppe. */
export function isRoomMember(userId: number, groupId: number): boolean {
  return isGroupMember(userId, groupId) || isTempGroupMember(userId, groupId);
}

// 'inspect': die Verwaltung (Admin) darf einen Bogen ansehen — vollständig,
// aber read-only und ohne jede GM-Sonderrolle (siehe auth.ts: ein Admin
// verwaltet Zugänge, ist aber ausdrücklich NICHT die Spielleitung). Anders als
// 'summary' (nur die vom Besitzer freigegebenen Bereiche) zeigt 'inspect'
// denselben vollen Bogen wie 'edit' — der Unterschied ist rein clientseitig
// (kein Bearbeiten-Knopf, DisplayMode 'inspect' statt 'readonly'/'edit'); jeder
// Schreib-Endpunkt prüft weiterhin explizit auf `=== 'edit'`, das schließt
// 'inspect' automatisch aus, ohne dass ein einziger davon angefasst werden muss.
type Access = 'edit' | 'summary' | 'inspect' | null;

function characterAccess(user: { id: number; isGm: boolean; isAdmin?: boolean }, char: CharRow): Access {
  if (user.isGm || char.owner_user_id === user.id) return 'edit';
  if (user.isAdmin) return 'inspect';
  // Gruppenlose Charaktere (group_id NULL) sind für Nicht-Besitzer unsichtbar.
  // A companion keeps group_id NULL (no roster lists it); it plays in its owner's group.
  const groupId = char.group_id ?? companionGroupOf(char.id);
  if (groupId != null && isGroupMember(user.id, groupId)) return 'summary';
  return null;
}

// Entwickler-Umschalter „Ansehen als": erlaubt einem Spielleiter, einen
// Charakter aus Sicht eines anderen Nutzers zu laden (Vorschau von
// Zusammenfassung bzw. „kein Zugriff"). Standardmäßig nur außerhalb der
// Produktion aktiv; per DEV_VIEW_AS=1 explizit einschaltbar. Wirkt rein lesend:
// er wählt nur die Ansicht, verleiht aber keine Schreibrechte.
const DEV_VIEW_AS = process.env.NODE_ENV !== 'production' || process.env.DEV_VIEW_AS === '1';

// The single place that builds the user record the client receives. Login and
// /api/me have to answer with the same shape: built separately, the login
// response silently omitted devViewAs, so a freshly logged-in GM saw no
// "Ansehen als" bar until a full page reload replaced the record via /api/me.
function userInfo(u: SessionUser): UserInfo {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    isGm: u.isGm,
    isAdmin: u.isAdmin,
    devViewAs: DEV_VIEW_AS,
  };
}

// Ermittelt den „Blickwinkel"-Nutzer für einen Request: normal req.user, im
// Ansehen-als-Modus (nur Spielleiter, nur wenn erlaubt) der gewählte Nutzer.
function viewerFor(
  req: import('express').Request,
): { viewer: { id: number; isGm: boolean; isAdmin?: boolean }; viewAs: { id: number; name: string } | null } {
  const asUserId = Number(req.query.asUser);
  if (DEV_VIEW_AS && req.user!.isGm && asUserId && asUserId !== req.user!.id) {
    const target = db.prepare('SELECT id, display_name, is_gm FROM users WHERE id = ?').get(asUserId) as
      | { id: number; display_name: string; is_gm: number }
      | undefined;
    // Die Vorschau simuliert immer eine gewöhnliche Spielersicht — nie mit
    // Verwaltungsrechten, unabhängig davon, ob das Zielkonto zufällig Admin ist.
    if (target) return { viewer: { id: target.id, isGm: !!target.is_gm, isAdmin: false }, viewAs: { id: target.id, name: target.display_name } };
  }
  return { viewer: { id: req.user!.id, isGm: req.user!.isGm, isAdmin: req.user!.isAdmin }, viewAs: null };
}

// Who may listen for changes (live/hub.ts): whoever may load the same data.
registriereThema('charakter', (user, id) => {
  const char = getChar(id);
  return char ? characterAccess(user, char) : null;
});
registriereThema('gruppe', (user, id) => (user.isGm || isRoomMember(user.id, id) ? true : null));
registriereThema('uebersicht', (user) => (user.isGm ? true : null));
registriereThema('gm', (user) => (user.isGm ? true : null));
registriereThema('anfragen', (user) => (user.isGm || user.isAdmin ? true : null));
// Names of characters, groups and users; and the catalogs.
registriereThema('liste', () => true);
registriereThema('kataloge', () => true);
registriereThema('wiki', () => true);

const SECTION_IDS = new Set(['bio', 'meta', 'attributes', 'baseValues', 'resources', 'special', 'attrExtern', 'talents', 'languages', 'naturalArmor', ...LIST_SECTION_IDS]);

// --- Auth ---

// Brute-Force-Bremse am Login. Zwei Fenster (10 min): pro Konto (IP+Name) eng,
// pro IP insgesamt weiter — so wird gezieltes Raten eines Kontos wie auch das
// Durchprobieren vieler Namen gebremst, ohne echte Nutzer zu sperren (nur
// FEHLversuche zählen, ein Erfolg setzt das Konto-Fenster zurück). Die Zahlen
// sind großzügig: ein Haushalt mit mehreren Spielern hinter einer IP tippt sich
// nicht versehentlich aus.
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const perAccount = createAttemptLimiter({ windowMs: LOGIN_WINDOW_MS, max: 8 });
const perIp = createAttemptLimiter({ windowMs: LOGIN_WINDOW_MS, max: 40 });

api.post('/login', (req, res) => {
  const { username, password } = (req.body ?? {}) as { username?: string; password?: string };
  const ip = clientIp(req);
  const acctKey = `${ip}|${(username ?? '').toLowerCase()}`;

  // Gesperrt? Die längere der beiden Wartezeiten melden.
  const retry = Math.max(perAccount.blocked(acctKey) || 0, perIp.blocked(ip) || 0);
  if (retry > 0) {
    res.setHeader('Retry-After', String(retry));
    res.status(429).json({ error: 'Zu viele Fehlversuche. Bitte in ein paar Minuten erneut versuchen.' });
    return;
  }

  // Groß-/Kleinschreibung ist beim Anmelden egal — Spieler tippen den Namen
  // nicht immer gleich. Ein case-insensitive UNIQUE-Index (siehe db.ts) hält
  // das eindeutig, sonst wäre diese Abfrage bei einem Duplikat mehrdeutig.
  const user = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username ?? '') as
    | { id: number; username: string; password_hash: string; display_name: string; is_gm: number; is_admin: number }
    | undefined;
  if (!user || !verifyPassword(password ?? '', user.password_hash)) {
    perAccount.fail(acctKey);
    perIp.fail(ip);
    res.status(401).json({ error: 'Benutzername oder Passwort falsch' });
    return;
  }
  // Restricted instance (dev): refuse before a session exists. Deliberately
  // above perAccount.reset() — the attempt counter only resets on a login that
  // actually goes through. This 403 does confirm that the credentials were
  // right, unlike the 401 above; accepted, because a bare "wrong password"
  // would leave a legitimate player guessing why they cannot get in.
  if (!mayEnter({ isGm: !!user.is_gm, isAdmin: !!user.is_admin })) {
    res.status(403).json({ error: ACCESS_DENIED });
    return;
  }
  perAccount.reset(acctKey);
  const token = createSession(user.id);
  res.setHeader('Set-Cookie', sessionCookie(token, SESSION_TTL_DAYS * 24 * 60 * 60));
  res.json(
    userInfo({
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      isGm: !!user.is_gm,
      isAdmin: !!user.is_admin,
    }),
  );
});

api.post('/logout', (req, res) => {
  const token = getSessionToken(req);
  if (token) destroySession(token);
  res.setHeader('Set-Cookie', sessionCookie('', 0));
  res.json({ ok: true });
});

api.get('/me', requireAuth, (req, res) => {
  res.json(userInfo(req.user!));
});

// Konto-weite Würfel-Favoriten ("Label: Ausdruck" pro Zeile, gleiches Format
// wie characters.dice_shortcuts) — gelten in jedem Chatraum, unabhängig vom
// dort gespielten Charakter. Vor allem für die Spielleitung gedacht, die
// keinen eigenen Charakter hat, an dem die Favoriten sonst hängen könnten.
api.get('/me/dice-shortcuts', requireAuth, (req, res) => {
  const row = db.prepare('SELECT dice_shortcuts AS diceShortcuts FROM users WHERE id = ?').get(req.user!.id) as
    | { diceShortcuts: string }
    | undefined;
  res.json({ diceShortcuts: row?.diceShortcuts ?? '' });
});

api.put('/me/dice-shortcuts', requireAuth, (req, res) => {
  const text = String((req.body as { text?: unknown })?.text ?? '').slice(0, 8000);
  db.prepare('UPDATE users SET dice_shortcuts = ? WHERE id = ?').run(text, req.user!.id);
  res.json({ diceShortcuts: text });
});

// Automatic deductions (abzug.ts), per account.
api.get('/me/abzug', requireAuth, (req, res) => {
  res.json(ladeAbzug(req.user!.id));
});

api.put('/me/abzug', requireAuth, (req, res) => {
  res.json(speichereAbzug(req.user!.id, req.body));
});

// --- Eigener Benachrichtigungston (WAV-Blob) ---
// Immer nur das EIGENE Konto: die Route trägt keine Nutzer-Id, also gibt es
// nichts, womit man den Ton eines anderen anfragen könnte.
//
// Die Bytes kommen fertig normalisiert aus dem Browser (mono, 16 Bit,
// höchstens MAX_CHIME_SEKUNDEN — siehe client/src/components/dice/wavEncode.ts).
// Der Server dekodiert nichts; er prüft nur, dass es wirklich das Format ist,
// das wir selbst erzeugen, und liefert es genau als solches wieder aus.

api.get('/me/chime/info', requireAuth, (req, res) => {
  // Eigene JSON-Route statt eines HEAD auf /me/chime: die Mehrheit hat keinen
  // eigenen Ton, und ein 404 bei jedem Seitenaufbau wäre nur Rauschen in der
  // Konsole.
  res.json(chimeInfo(req.user!.id));
});

api.get('/me/chime', requireAuth, (req, res) => {
  const ton = ladeChime(req.user!.id);
  if (!ton) {
    res.status(404).end();
    return;
  }
  res.type(ton.mime);
  res.setHeader('Cache-Control', 'no-cache');
  // Wir haben diese Bytes zwar selbst erzeugt, aber sie sind trotzdem durch
  // fremde Hände gegangen — der Browser soll den Typ nicht neu erraten dürfen.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(ton.data);
});

api.put(
  '/me/chime',
  requireAuth,
  express.raw({ type: 'audio/wav', limit: MAX_CHIME_BYTES }),
  (req, res) => {
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Kein Klang empfangen' });
      return;
    }
    // Die Längenbegrenzung kann nur der Browser prüfen (dort liegt der Decoder).
    // Das Format kann der Server prüfen, und tut es: gespeichert wird nur, was
    // als RIFF/WAVE erkennbar ist.
    if (!istWavKopf(buf)) {
      res.status(400).json({ error: 'Nur WAV-Daten aus der App werden angenommen.' });
      return;
    }
    if (!speichereChime(req.user!.id, buf)) {
      res.status(503).json({ error: 'Die Klangdatenbank ist gerade nicht verfügbar.' });
      return;
    }
    res.json({ ok: true, bytes: buf.length });
  },
);

api.delete('/me/chime', requireAuth, (req, res) => {
  loescheChime(req.user!.id);
  res.json({ ok: true });
});

api.put('/me/password', requireAuth, (req, res) => {
  const { password } = (req.body ?? {}) as { password?: string };
  if (!password || password.length < 6) {
    res.status(400).json({ error: 'Passwort muss mindestens 6 Zeichen haben' });
    return;
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), req.user!.id);
  res.json({ ok: true });
});

api.put('/me/displayName', requireAuth, (req, res) => {
  const displayName = (((req.body ?? {}) as { displayName?: string }).displayName ?? '').trim();
  if (!displayName) {
    res.status(400).json({ error: 'Anzeigename darf nicht leer sein' });
    return;
  }
  if (displayName.length > 60) {
    res.status(400).json({ error: 'Anzeigename darf höchstens 60 Zeichen haben' });
    return;
  }
  db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, req.user!.id);
  invalidateSessionCache();
  res.json({ displayName });
});

// --- Easter Eggs ---

// „/easteregg" (client/src/components/dice/FeedColumn.tsx): anders als die
// anderen vier Eier ist das hier ABSICHTLICH öffentlich und dauerhaft — die
// Nachricht, die der Chat davon zeigt, IST die Zählung, kein separater
// generischer Tracker nötig (der künftige Tracker aus TODO.md zählt ohnehin
// nur EINDEUTIGE Erstfunde pro Person; hier zählt JEDE Nutzung, auch
// wiederholt von derselben Person). Deshalb kein *_ENABLED-Schalter wie bei
// den anderen vieren — die hängen vom noch fehlenden generischen Tracker ab,
// dieses Ei nicht.
//
// Admins zählen NIE mit (hier wie beim generischen Tracker unten) — sie
// haben Code-Zugriff und könnten sich jeden Auslöser einfach nachlesen,
// statt ihn wie alle anderen zu suchen. `nummer: null` sagt dem Client, die
// Chat-Nachricht zu unterdrücken, statt eine ungezählte Admin-Zeile zu posten.
api.post('/easter-eggs/easteregg', requireAuth, (req, res) => {
  if (req.user!.isAdmin) {
    res.json({ nummer: null });
    return;
  }
  db.prepare('INSERT INTO easteregg_command_uses (user_id, used_at) VALUES (?, ?)').run(req.user!.id, Date.now());
  const row = db.prepare('SELECT COUNT(*) AS n FROM easteregg_command_uses').get() as { n: number };
  res.json({ nummer: row.n });
});

// Generischer Tracker (TODO.md), hinter reportEasterEggFound() in
// client/src/easterEggs.ts — von allen fünf Eiern an ihrem jeweiligen
// Auslöser aufgerufen. Das Konto zählt, nicht der gerade offene Charakter:
// req.user!.id kommt aus der Sitzung, unabhängig davon, welcher Charakter
// gerade geöffnet ist oder in wessen Namen zuletzt gewürfelt wurde.
//
// Admins werden absichtlich NICHT eingetragen: sie könnten sich per
// Code-Zugriff jeden Auslöser einfach nachlesen und echten Spielern so die
// Erstfund-Ehre wegschnappen, ohne wirklich gesucht zu haben. Antwortet
// trotzdem mit ok, damit reportEasterEggFound() (feuert-und-vergisst) das
// nicht als Fehler behandelt.
api.post('/easter-eggs/:key/found', requireAuth, (req, res) => {
  const { key } = req.params;
  if (!EASTER_EGG_CATALOG.some((e) => e.key === key)) {
    res.status(404).json({ error: 'Unbekanntes Easter Egg' });
    return;
  }
  if (!req.user!.isAdmin) {
    db.prepare('INSERT OR IGNORE INTO easter_egg_finds (egg_key, user_id, found_at) VALUES (?, ?, ?)').run(key, req.user!.id, Date.now());
  }
  res.json({ ok: true });
});

// Für die Tracker-Seite (client/src/pages/Changelog.tsx, ganz unten): NUR
// Eier mit mindestens einem Fund kommen mit Name/Beschreibung/Symbol zurück.
// Ein noch unentdecktes Ei darf nicht einmal in der Antwort auftauchen —
// sonst könnte es jeder über die Netzwerk-Ansicht vorab nachlesen, „nicht
// anzeigen" reicht nicht (gleiches Prinzip wie bei den GM-Blöcken im Wiki).
// moreToFind trägt nur noch die Ja/Nein-Information für die „???"-Zeile.
api.get('/easter-eggs', requireAuth, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT e.egg_key AS eggKey, e.found_at AS foundAt, u.display_name AS finderDisplayName
       FROM easter_egg_finds e
       JOIN users u ON u.id = e.user_id
       WHERE e.id IN (SELECT MIN(id) FROM easter_egg_finds GROUP BY egg_key)`,
    )
    .all() as { eggKey: string; foundAt: number; finderDisplayName: string }[];
  const byKey = new Map(rows.map((r) => [r.eggKey, r]));
  const found = EASTER_EGG_CATALOG.filter((e) => byKey.has(e.key))
    .map((e) => {
      const r = byKey.get(e.key)!;
      return {
        key: e.key,
        name: e.name,
        medallion: e.medallion,
        description: e.description,
        finderDisplayName: r.finderDisplayName,
        foundAt: r.foundAt,
      };
    })
    .sort((a, b) => a.foundAt - b.foundAt);
  res.json({ found, moreToFind: found.length < EASTER_EGG_CATALOG.length });
});

// --- Changelog ---

// Released entries only: the drafts stay on the server (shared/src/changelog.ts).
api.get('/changelog', requireAuth, (req, res) => {
  const eintraege = veroeffentlichteEintraege();
  const antwort: ChangelogAntwort =
    req.query.neueste === '1'
      ? { eintraege: eintraege.slice(0, 1), demnaechst: [], bekannteFehler: [] }
      : { eintraege, demnaechst: COMING_SOON, bekannteFehler: KNOWN_BUGS };
  res.json(antwort);
});

// --- "What's new" panel (neuigkeiten.ts) ---

api.get('/neuigkeiten', requireAuth, (req, res) => {
  res.json(ladeNeuigkeiten(req.user!));
});

api.get('/neuigkeiten/bild/:name', requireAuth, (req, res) => {
  const datei = neuigkeitBild(String(req.params.name), req.user!.isGm);
  if (!datei) {
    res.status(404).json({ error: 'Bild nicht gefunden' });
    return;
  }
  res.setHeader('Cache-Control', 'private, no-cache');
  res.sendFile(datei);
});

api.post('/me/neuigkeiten-gesehen', requireAuth, (req, res) => {
  merkeNeuigkeitenGesehen(req.user!.id);
  res.json({ ok: true });
});

// --- Kataloge ---

api.get('/catalogs', requireAuth, (_req, res) => {
  const talents = db.prepare('SELECT * FROM talents_catalog ORDER BY sort').all();
  const languages = db.prepare('SELECT * FROM languages_catalog ORDER BY sort').all();
  const languageScripts = db.prepare('SELECT sprache_id AS spracheId, schrift_id AS schriftId FROM language_scripts').all();
  const tags = db.prepare('SELECT * FROM tags_catalog ORDER BY sort').all();
  const races = db.prepare('SELECT * FROM races_catalog ORDER BY sort').all();
  const specialEnergies = db.prepare('SELECT * FROM special_energies_catalog ORDER BY sort').all();
  const currencies = currencySystemsList();
  res.json({ talents, languages, languageScripts, tags, races, specialEnergies, currencies });
});

// --- Dashboard / Gruppen ---

api.get('/overview', requireAuth, (req, res) => {
  const user = req.user!;
  // ?mine=1 zwingt auch den Spielleiter auf die eigenen Charaktere/Gruppen —
  // genutzt von der Einstellungen-Seite, damit der GM dort nicht die Konten
  // anderer Spieler umkonfigurieren kann.
  const allScope = user.isGm && req.query.mine !== '1';
  const characters = allScope
    ? (db.prepare(`SELECT * FROM characters WHERE ${NOT_A_SUB_SHEET()} ORDER BY name`).all() as { id: number; name: string }[])
    : (db
        .prepare(`SELECT * FROM characters WHERE owner_user_id = ? AND ${NOT_A_SUB_SHEET()} ORDER BY name`)
        .all(user.id) as { id: number; name: string }[]);
  // is_temp = 0 für den GM-Rundumblick: diese Übersicht ist die feste
  // Gruppenverwaltung — Event-Gruppen haben ihre eigene Verwaltung
  // (/admin/temp-groups) und würden hier nur als scheinbar leere/verwaiste
  // Gruppe auftauchen. Für einen Spieler gilt das nicht: eine Event-Gruppe ist
  // dort die einzige Stelle, an der er seine Mitgliedschaft überhaupt sieht
  // (bislang landete er nirgends — kein Menüpunkt führte zu /event/:id), also
  // zählt hier zusätzlich die additive temp_group_members-Mitgliedschaft.
  const groups = (
    allScope
      ? db.prepare('SELECT *, is_temp AS isTemp FROM groups WHERE is_temp = 0 ORDER BY name').all()
      : db
          .prepare(
            `SELECT DISTINCT g.*, g.is_temp AS isTemp FROM groups g
             LEFT JOIN characters c ON c.group_id = g.id AND c.owner_user_id = ?
             LEFT JOIN temp_group_members tgm ON tgm.temp_group_id = g.id
             LEFT JOIN characters tc ON tc.id = tgm.character_id AND tc.owner_user_id = ?
             WHERE c.id IS NOT NULL OR tc.id IS NOT NULL
             ORDER BY g.name`,
          )
          .all(user.id, user.id)
  ) as { id: number; name: string; isTemp: number }[];
  res.json({
    characters: characters.map((c) => ({ ...c, displayName: displayName(c.name, c.id), companions: listCompanions(c.id) })),
    // Begleiter, deren Besitzer gelöscht wurde: nur die Spielleitung sieht und vergibt sie neu.
    ...(allScope ? { orphanCompanions: listOrphanCompanions() } : {}),
    groups: groups.map((g) => ({ ...g, isTemp: !!g.isTemp })),
  });
});

// Alle Gruppennamen — damit ein Spieler bei der Selbst-Anlage eines Charakters
// eine beliebige bestehende Gruppe erbitten kann (die Freigabe ist die
// eigentliche Hürde, nicht die Sichtbarkeit der Namen). Bewusst nur id + name.
// is_temp = 0: eine Event-Gruppe ist keine gültige permanente Gruppe.
api.get('/groups/names', requireAuth, (_req, res) => {
  res.json(db.prepare('SELECT id, name FROM groups WHERE is_temp = 0 ORDER BY name').all());
});

// Nur die eigenen Gruppen (Mitgliedschaft, GM sieht alle) — für den
// Chatraum-Umschalter im Dice-Dock. Bewusst ein eigener, schlanker Endpunkt
// statt /api/overview mitzunutzen, der zusätzlich JEDEN Charakter mitliefert
// (bei einem Spielleiter potenziell die ganze Kampagne) und für einen simplen
// Raum-Umschalter unnötig schwer wäre.
api.get('/groups/mine', requireAuth, (req, res) => {
  const user = req.user!;
  // Wer in einer Gruppe postet, ist die Gruppe's eigener Charakter des Nutzers
  // (siehe DicePanelProvider — der Chatraum bestimmt, wer postet, nicht die
  // gerade betrachtete Seite) — nie ein Konto-Name, außer für die Spielleitung,
  // die grundsätzlich ohne Charakterbezug chattet.
  if (user.isGm) {
    // Feste und Event-Gruppen leben in derselben Tabelle (is_temp) — diese
    // Abfrage listet also automatisch beide, ohne sie unterscheiden zu müssen.
    const groups = db.prepare('SELECT id, name FROM groups ORDER BY name').all() as { id: number; name: string }[];
    // Für „SL-Wurf": wen die Spielleitung im Sichtbarkeits-Menü als Gegenüber
    // wählen kann. Charaktername (Chat-Anzeigename bevorzugt) statt Konto-
    // name, damit die Liste dieselben Namen zeigt wie der Rest des Docks. UNION
    // aus fester (group_id) und additiver (temp_group_members) Mitgliedschaft,
    // siehe charBelongsToRoom in ws.ts für dieselbe Überlegung.
    const memberRows = db
      .prepare(
        `SELECT c.group_id AS groupId, u.id AS userId, COALESCE(NULLIF(c.chat_name, ''), c.name, u.display_name) AS name
         FROM characters c JOIN users u ON u.id = c.owner_user_id WHERE c.group_id IS NOT NULL
         UNION
         SELECT tgm.temp_group_id AS groupId, u.id AS userId, COALESCE(NULLIF(c.chat_name, ''), c.name, u.display_name) AS name
         FROM temp_group_members tgm
         JOIN characters c ON c.id = tgm.character_id
         JOIN users u ON u.id = c.owner_user_id
         ORDER BY name`,
      )
      .all() as { groupId: number; userId: number; name: string }[];
    // Irgendein Charakter je Gruppe — die Spielleitung hat selbst keinen,
    // braucht aber trotzdem eine Probenliste für „/koop" (Katalog-Einträge
    // sind gruppenweit gleich, siehe RequestGroupProbePicker.tsx's anyCharId).
    const anyCharRows = db
      .prepare(
        `SELECT groupId, MIN(charId) AS anyCharId FROM (
           SELECT group_id AS groupId, id AS charId FROM characters WHERE group_id IS NOT NULL
           UNION ALL
           SELECT temp_group_id AS groupId, character_id AS charId FROM temp_group_members
         ) GROUP BY groupId`,
      )
      .all() as { groupId: number; anyCharId: number }[];
    // Eigene, kontoweite Würfel-Favoriten der Spielleitung (siehe
    // /me/dice-shortcuts) — gelten in jedem Raum gleich, da die Spielleitung
    // selbst keinen Charakter hat, an dem raumbezogene Favoriten hängen könnten.
    const gmShortcuts = (
      db.prepare('SELECT dice_shortcuts AS diceShortcuts FROM users WHERE id = ?').get(user.id) as
        | { diceShortcuts: string }
        | undefined
    )?.diceShortcuts ?? '';
    res.json(
      groups.map((g) => ({
        ...g,
        myCharacterId: null,
        myCharacterName: null,
        myDiceShortcuts: gmShortcuts,
        schicksalspunkteAktuell: 0,
        schicksalspunkteMax: 0,
        anyCharId: anyCharRows.find((r) => r.groupId === g.id)?.anyCharId ?? null,
        members: memberRows.filter((m) => m.groupId === g.id).map(({ userId, name }) => ({ userId, name })),
      })),
    );
    return;
  }
  // UNION aus fester Gruppe (group_id) und additiver Event-Gruppen-
  // Mitgliedschaft (temp_group_members) — ein Spieler bleibt in seiner festen
  // Gruppe UND sieht die Event-Gruppen, in denen sein Charakter mitläuft.
  const rows = db
    .prepare(
      `SELECT g.id, g.name AS name, c.id AS charId, c.name AS charName, c.chat_name AS charChatName,
              c.dice_shortcuts AS charShortcuts, cm.schicksalspunkteAktuell AS spAktuell, cm.schicksalspunkteMax AS spMax
       FROM groups g
       JOIN characters c ON c.group_id = g.id AND c.owner_user_id = ?
         -- Falls ein Nutzer ausnahmsweise mehrere Charaktere in derselben Gruppe
         -- hat, würde ohne diese Bedingung die Gruppe mehrfach auftauchen (ein
         -- Chatraum-Eintrag pro Charakter). Deterministisch auf den mit der
         -- kleinsten Charakter-ID einschränken, damit jede Gruppe genau einmal
         -- erscheint.
         AND c.id = (SELECT MIN(c2.id) FROM characters c2 WHERE c2.group_id = g.id AND c2.owner_user_id = ?)
       LEFT JOIN char_meta cm ON cm.character_id = c.id
       UNION
       SELECT g.id, g.name AS name, c.id AS charId, c.name AS charName, c.chat_name AS charChatName,
              c.dice_shortcuts AS charShortcuts, cm.schicksalspunkteAktuell AS spAktuell, cm.schicksalspunkteMax AS spMax
       FROM groups g
       JOIN temp_group_members tgm ON tgm.temp_group_id = g.id
       JOIN characters c ON c.id = tgm.character_id AND c.owner_user_id = ?
         AND c.id = (
           SELECT MIN(c2.id) FROM characters c2
           JOIN temp_group_members tgm2 ON tgm2.character_id = c2.id
           WHERE tgm2.temp_group_id = g.id AND c2.owner_user_id = ?
         )
       LEFT JOIN char_meta cm ON cm.character_id = c.id
       ORDER BY name`,
    )
    .all(user.id, user.id, user.id, user.id) as {
    id: number;
    name: string;
    charId: number | null;
    charName: string | null;
    charChatName: string | null;
    charShortcuts: string | null;
    spAktuell: number | null;
    spMax: number | null;
  }[];
  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      myCharacterId: r.charId,
      myCharacterName: r.charId ? displayName(r.charChatName || r.charName || '', r.charId) : null,
      myDiceShortcuts: r.charShortcuts ?? '',
      schicksalspunkteAktuell: r.spAktuell ?? 0,
      schicksalspunkteMax: r.spMax ?? 0,
      anyCharId: r.charId,
      // Nur die Spielleitung wählt ein Gegenüber (siehe oben) — ein Spieler
      // sieht dieses Feld gar nicht erst in seiner Sichtbarkeits-Auswahl.
      members: [] as { userId: number; name: string }[],
    })),
  );
});

// Bedient feste UND Event-Gruppen (isRoomMember statt isGroupMember, dieselbe
// UNION aus fester und additiver Mitgliedschaft wie beim Schicksalspunkte-Reset
// oben). „Gemeinsame Inhalte" (Tabs/Sektionen) bekommen Event-Gruppen bewusst
// NICHT — siehe Kommentar bei editableGroup weiter unten —, deshalb bleiben
// die Tabs für is_temp-Gruppen leer statt nachgezogen zu werden.
api.get('/groups/:id', requireAuth, (req, res) => {
  const groupId = Number(req.params.id);
  const user = req.user!;
  const group = db.prepare('SELECT *, is_temp AS isTemp FROM groups WHERE id = ?').get(groupId) as
    | { id: number; name: string; isTemp: number }
    | undefined;
  if (!group || (!user.isGm && !isRoomMember(user.id, groupId))) {
    res.status(404).json({ error: 'Gruppe nicht gefunden' });
    return;
  }
  const members = db
    .prepare(
      `SELECT DISTINCT u.id, u.username, u.display_name AS displayName
       FROM characters c JOIN users u ON u.id = c.owner_user_id WHERE c.group_id = ?
       UNION
       SELECT DISTINCT u.id, u.username, u.display_name AS displayName
       FROM characters c JOIN users u ON u.id = c.owner_user_id
       JOIN temp_group_members tgm ON tgm.character_id = c.id WHERE tgm.temp_group_id = ?`,
    )
    .all(groupId, groupId);
  const chars = db
    .prepare(
      `SELECT c.id, c.name, c.owner_user_id AS ownerUserId, u.display_name AS ownerName
       FROM characters c JOIN users u ON u.id = c.owner_user_id WHERE c.group_id = ?
       UNION
       SELECT c.id, c.name, c.owner_user_id AS ownerUserId, u.display_name AS ownerName
       FROM characters c JOIN users u ON u.id = c.owner_user_id
       JOIN temp_group_members tgm ON tgm.character_id = c.id WHERE tgm.temp_group_id = ?
       ORDER BY name`,
    )
    .all(groupId, groupId) as { id: number; name: string; ownerUserId: number; ownerName: string }[];
  const characters = chars.map((c) => {
    // Wer in dieser Auflistung steht, ist Mitglied dieses Raums (fest oder
    // additiv über die Event-Gruppe) — also mindestens „summary" füreinander,
    // auch wenn characterAccess (rein permanente Gruppe) allein null ergäbe.
    const access = characterAccess(user, getChar(c.id)!) ?? (user.isGm || isRoomMember(user.id, groupId) ? 'summary' : null);
    // Companions are no members, but items can be moved to them.
    const companions = listCompanions(c.id).map(({ id, name }) => ({ id, name }));
    return { ...c, displayName: displayName(c.name, c.id), access, portrait: hasPortrait(activeSheetId(c.id)), companions };
  });
  let tabs: ReturnType<typeof loadDynTabs> = [];
  // Gruppen-Inventar (Shared Inventories):
  // dieselbe Beschränkung wie die Tabs oben — Event-Gruppen bekommen bewusst
  // kein gemeinsames Inventar.
  let itemPool: Item[] = [];
  let itemCategories: string[] = [];
  // Houses: dieselbe Event-Gruppen-Beschränkung wie
  // der Gruppenpool oben — Event-Gruppen bekommen kein Haus.
  let houses: string[] = [];
  let houseIds: Record<string, number> = {};
  let roomsByHaus: Record<string, string[]> = {};
  let sucheAus: SucheAus[] = [];
  // Gruppenkasse: derselbe Event-Gruppen-Ausschluss wie Gruppenpool/Häuser
  // oben — Event-Gruppen bekommen keinen gemeinsamen Topf.
  let pouch: CoinPouch | null = null;
  if (!group.isTemp) {
    // Standard-Tabs nachziehen (idempotent) — so bekommen auch Gruppen,
    // die es vor diesem Feature schon gab, ihre Inhalte
    instantiateGroupTabs(groupId);
    tabs = loadDynTabs(groupId, GROUP_DYN);
    seedItemCategoriesForOwner('group', groupId);
    const items = loadItemsForOwner('group', groupId);
    itemPool = user.isGm ? items : ohneVerborgeneItems(items);
    itemCategories = loadItemCategoriesForOwner('group', groupId);
    houses = loadHouses(groupId);
    houseIds = loadHouseIds(groupId);
    roomsByHaus = loadRoomsForGroup(groupId);
    sucheAus = loadSucheAus(groupId);
    pouch = loadGroupPouch(groupId);
  }
  res.json({
    group: { ...group, isTemp: !!group.isTemp, portrait: hatGruppenPortrait(groupId) },
    members,
    characters,
    tabs,
    itemPool,
    itemCategories,
    houses,
    houseIds,
    roomsByHaus,
    sucheAus,
    pouch,
  });
});

// Spielleiter-Übersicht: alle Charaktere der Gruppe mit ihren wichtigsten
// Kennwerten für die chip-basierte Kartenansicht. Nur Spielleiter (requireGm).
// Bedient feste UND Event-Gruppen gleichermaßen (is_temp unterscheidet sie
// nur noch per Datenbankzeile, nicht mehr per Route) — buildGroupOverview
// findet die zugehörigen Charaktere für beide gleich.
api.get('/groups/:id/overview', requireAuth, requireGm, (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.prepare('SELECT id, name, is_temp AS isTemp FROM groups WHERE id = ?').get(groupId) as
    | { id: number; name: string; isTemp: number }
    | undefined;
  if (!group) {
    res.status(404).json({ error: 'Gruppe nicht gefunden' });
    return;
  }
  // GM-Pool (Shared Inventories): EIN
  // globaler Bestand, hier trotzdem je Gruppen-Übersicht mitgeliefert — der SL
  // bereitet Gegenstände typischerweise für DIE Gruppe vor, die er sich gerade
  // ansieht, auch wenn die Ablage selbst nicht pro Gruppe getrennt ist.
  seedItemCategoriesForOwner('gm', 0);
  res.json({
    group: { id: group.id, name: group.name, isTemp: !!group.isTemp },
    talentCatalog: talentCatalogList(),
    tagCatalog: tagCatalogList(),
    characters: buildGroupOverview(groupId),
    gmPool: loadItemsForOwner('gm', 0),
    gmPoolCategories: loadItemCategoriesForOwner('gm', 0),
  });
});

// Merkmal einem Charakter zuweisen/entziehen und die GM-Notiz setzen — bewusst
// eigene requireGm-Routen statt des generischen section-save-Wegs (dort hat der
// Charakterbesitzer 'edit'-Zugriff, hier soll ausschließlich der SL schreiben).
api.post('/characters/:id/tags', requireAuth, requireGm, (req, res) => {
  const charId = Number(req.params.id);
  const tagId = Number((req.body ?? {}).tagId);
  if (!tagId) {
    res.status(400).json({ error: 'tagId erforderlich' });
    return;
  }
  addCharTag(charId, tagId);
  res.json({ ok: true });
});

api.delete('/characters/:id/tags/:tagId', requireAuth, requireGm, (req, res) => {
  removeCharTag(Number(req.params.id), Number(req.params.tagId));
  res.json({ ok: true });
});

api.put('/characters/:id/gm-notiz', requireAuth, requireGm, (req, res) => {
  const notiz = String((req.body ?? {}).notiz ?? '');
  setGmNotiz(Number(req.params.id), notiz);
  res.json({ ok: true });
});

// Schicksalspunkte: eigener, schmaler Endpunkt statt des generischen
// section-save-Wegs — der schreibt IMMER die komplette char_meta-Zeile, ein
// Teil-Body von hier (nur aktuell/max) würde also stufe/ap/ruf/psyche/… mit
// num(undefined) auf 0 zurücksetzen. Der Charakterbesitzer darf NUR AUSGEBEN
// (aktuell sinken, nie über den bisherigen Stand steigen; max unveränderbar) —
// Gutschriften und Max-Änderungen sind Spielleitungssache, sonst könnte sich
// ein Spieler beliebig viele Neuwürfe selbst genehmigen. Das wird hier serverseitig
// erzwungen, nicht nur in der Oberfläche versteckt.
api.put('/characters/:id/schicksalspunkte', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  const current = db
    .prepare('SELECT schicksalspunkteAktuell, schicksalspunkteMax FROM char_meta WHERE character_id = ?')
    .get(char.id) as { schicksalspunkteAktuell: number; schicksalspunkteMax: number };
  const body = (req.body ?? {}) as { aktuell?: unknown; max?: unknown };
  const isGm = req.user!.isGm;

  const max = isGm && body.max !== undefined ? Math.max(0, Number(body.max) || 0) : current.schicksalspunkteMax;
  let aktuell = body.aktuell !== undefined ? Math.max(0, Number(body.aktuell) || 0) : current.schicksalspunkteAktuell;
  aktuell = Math.min(max, aktuell);
  if (!isGm) aktuell = Math.min(aktuell, current.schicksalspunkteAktuell); // Besitzer darf nur ausgeben, nie gutschreiben

  db.prepare('UPDATE char_meta SET schicksalspunkteAktuell = ?, schicksalspunkteMax = ? WHERE character_id = ?').run(
    aktuell,
    max,
    char.id,
  );
  res.json({ aktuell, max });
});

// Wunden (leicht/schwer), auch außerhalb des Tisches — bisher nur über die
// VTT-Marke (board.token.wounds.set) pflegbar, jetzt zusätzlich hier für die
// Seitenleiste des Charakterbogens (CharacterSidebar.tsx). Eigene Route statt
// über /section/meta: dieser Zähler wird live von der Marke aus geändert,
// während /section/meta die GANZE char_meta-Zeile aus dem zuletzt geladenen
// Bogen-Snapshot zurückschreibt — ein veralteter Bogen-Tab würde damit einen
// frischen Marken-Eintrag stillschweigend wieder überschreiben (dieselbe
// Klasse Bug wie beim alten Items-Voll-Save, siehe CLAUDE.md). Since the
// Körper tab the counters are derived from its list: saveWounds turns the
// counts into entries (wundenAngleichen). The sheet's own sidebar now edits
// the list through /koerper/ops; this route stays for older clients.
api.put('/characters/:id/wounds', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const body = (req.body ?? {}) as { small?: unknown; big?: unknown };
  const wounds = saveWounds(sheetId, { small: Number(body.small) || 0, big: Number(body.big) || 0 });
  if (char.group_id != null) pushWoundsBoardSync(char.group_id, char.id);
  res.json(wounds);
});

// GM-Sammel-Reset für eine ganze Gruppe („Neuer Spieltag") — setzt jeden
// Charakter der Gruppe auf sein eigenes Maximum zurück und schiebt bei einer
// festen Gruppe mit Datum den Kalender einen Tag weiter (kalender/zeit.ts).
api.post('/groups/:id/schicksalspunkte/reset', requireAuth, requireGm, (req, res) => {
  neuerTag(Number(req.params.id), req.user!);
  res.json({ ok: true });
});

// GM-Reset für einen einzelnen Charakter — dieselbe Aktion wie oben, nur auf
// eine Karte der GM-Übersicht beschränkt statt auf die ganze Gruppe.
api.post('/characters/:id/schicksalspunkte/reset', requireAuth, requireGm, (req, res) => {
  const charId = Number(req.params.id);
  const char = db.prepare('SELECT owner_user_id AS ownerUserId, group_id AS groupId FROM characters WHERE id = ?').get(charId) as
    | { ownerUserId: number; groupId: number | null }
    | undefined;
  if (!char) {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  db.prepare('UPDATE char_meta SET schicksalspunkteAktuell = schicksalspunkteMax, trainingLeseHeute = 0 WHERE character_id = ?').run(
    charId,
  );
  db.prepare(
    'UPDATE char_meta SET trainingLeseHeute = 0 WHERE character_id IN (SELECT character_id FROM character_forms WHERE base_character_id = ?)',
  ).run(charId);
  if (char.groupId !== null) {
    const max = (
      db.prepare('SELECT schicksalspunkteMax AS max FROM char_meta WHERE character_id = ?').get(charId) as { max: number }
    ).max;
    pushSchicksalspunkte(char.groupId, char.ownerUserId, charId, max, max);
  }
  res.json({ ok: true });
});

// --- Gemeinsame Gruppeninhalte (jedes Gruppenmitglied darf bearbeiten) ---

// Obergrenze pro Haus, damit eine Galerie nicht unbemerkt die Bilddatenbank füllt.
const MAX_HAUS_BILDER = 30;

function editableGroup(req: import('express').Request, res: import('express').Response): number | null {
  const groupId = Number(req.params.id);
  const user = req.user!;
  const exists = db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId);
  if (!exists || (!user.isGm && !isGroupMember(user.id, groupId))) {
    res.status(404).json({ error: 'Gruppe nicht gefunden' });
    return null;
  }
  return groupId;
}

// History page for the docked chat/roll panel — filtered through the SAME
// canSeeFeedEntry predicate used for live broadcast (server/src/ws.ts), so a
// hidden or GM+player roll can't leak into a page scrolled back into. Bewusst
// eigene Prüfung statt editableGroup (die ist auch für group_tabs/-sections
// zuständig, die Event-Gruppen nicht bekommen) — isRoomMember statt
// isGroupMember, damit additiv verbundene Event-Gruppen-Mitglieder auch die
// Feed-Historie laden können.
api.get('/groups/:id/feed', requireAuth, (req, res) => {
  const groupId = Number(req.params.id);
  const user = req.user!;
  const exists = db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId);
  if (!exists || (!user.isGm && !isRoomMember(user.id, groupId))) {
    res.status(404).json({ error: 'Gruppe nicht gefunden' });
    return;
  }
  const before = req.query.before != null ? Number(req.query.before) : null;
  const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
  const { entries, hasMore } = loadFeedPage(groupId, { userId: req.user!.id, isGm: req.user!.isGm }, before, limit);
  res.json({ entries, hasMore });
});

// Virtual-table snapshot. isRoomMember, same
// reasoning as the feed above — an event group's additive members read the
// board same as a permanent group's exclusive ones. Creates the board on
// first access (getOrCreateBoard), same idempotent-nachziehen shape as
// instantiateGroupTabs. redactSnapshotForViewer strips fogged tiles/
// highlights, hidden-or-fogged tokens, fogged labels and hidden images for
// anyone but the GM — the same redaction every live WS delta applies (see
// board.ts/ws.ts, "Realtime design"), so this REST fetch (initial load, and
// every reconnect refetch on a `rev` gap) never ships hidden state either.
api.get('/groups/:id/board', requireAuth, (req, res) => {
  const groupId = Number(req.params.id);
  const user = req.user!;
  const exists = db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId);
  if (!exists || (!user.isGm && !isRoomMember(user.id, groupId))) {
    res.status(404).json({ error: 'Gruppe nicht gefunden' });
    return;
  }
  const snapshot = redactSnapshotForViewer(loadBoardSnapshot(groupId), { userId: user.id, isGm: user.isGm });
  // Round trackers are fully private (see BoardRoundTracker's doc comment in
  // shared/src/boardProtocol.ts) — never part of the shared/GM-redacted
  // snapshot above, always just the caller's own rows, creatorUserId
  // stripped same as the WS path's toWireRoundTracker.
  const roundTrackers = loadRoundTrackers(snapshot.board.id, user.id).map((t) => ({ id: t.id, boardId: t.boardId, label: t.label, currentCount: t.currentCount }));
  res.json({ ...snapshot, roundTrackers });
});

// Image upload for the virtual table (Phase 12, "Images on the table") —
// bytes only. Placing the upload ON the board (x/y/w/h/modus) happens over
// WS via board.image.create, same REST-carries-bytes/WS-carries-state split
// as everything else (see "Server module layout" in the plan). Guarded by
// canEditImages (perm_images), not just room membership — a player without
// the right shouldn't even be able to fill the assets table. Own body parser
// like the wiki's /bilder route, since express.json lets non-JSON through
// and the image comes raw; 8 MB is generous for a hand-drawn map export.
api.post(
  '/groups/:id/board/images',
  requireAuth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '8mb' }),
  (req, res) => {
    const groupId = Number(req.params.id);
    const user = req.user!;
    const exists = db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId);
    if (!exists || (!user.isGm && !isRoomMember(user.id, groupId))) {
      res.status(404).json({ error: 'Gruppe nicht gefunden' });
      return;
    }
    const board = getOrCreateBoard(groupId);
    if (!canEditBoardImages(board, { userId: user.id, isGm: user.isGm }, groupId)) {
      res.status(403).json({ error: 'Keine Berechtigung, Bilder auf den Tisch zu legen' });
      return;
    }
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Kein Bild empfangen' });
      return;
    }
    const mime = String(req.headers['content-type'] ?? 'image/jpeg').split(';')[0].trim();
    const slug = legeAssetAn({
      ownerType: 'board',
      ownerId: board.id,
      titel: String(req.query.titel ?? 'Bild').slice(0, 120),
      mime,
      data: buf,
      uploaderUserId: user.id,
      uploaderName: user.displayName,
    });
    if (!slug) {
      res.status(503).json({ error: 'Die Bilddatenbank ist nicht verfügbar' });
      return;
    }
    // Real pixel dimensions, so the "Pixel pro Feld" alignment dialog has
    // something to divide by without a second round-trip.
    const { breite, hoehe } = bildMasse(buf, mime);
    res.json({ slug, breite, hoehe });
  },
);

// Serves one placed image's bytes. The slug carries randomness (same
// capability pattern as the wiki's /bilder/:slug — the URL is only ever
// handed to someone already allowed to see the board it's on), but a
// mismatched slug (wrong board, or not placed at all) is refused explicitly
// rather than trusted. `hidden` is the one all-or-nothing fog escape hatch
// for images (see "Fog over images is cosmetic" in the plan) — withheld from
// non-GM viewers entirely, same guarantee the snapshot/WS path already gives.
api.get('/groups/:id/board/images/:slug', requireAuth, (req, res) => {
  const groupId = Number(req.params.id);
  const user = req.user!;
  const exists = db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId);
  if (!exists || (!user.isGm && !isRoomMember(user.id, groupId))) {
    res.status(404).end();
    return;
  }
  const board = getBoard(groupId);
  const placed = board && getImageByAssetSlug(board.id, String(req.params.slug));
  if (!placed || (placed.hidden && !user.isGm)) {
    res.status(404).end();
    return;
  }
  const asset = ladeAsset(placed.assetSlug);
  if (!asset || asset.ownerType !== 'board') {
    res.status(404).end();
    return;
  }
  res.type(asset.mime);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(asset.data);
});

api.post('/groups/:id/tabs', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  const { name } = (req.body ?? {}) as { name?: string };
  res.json({ id: createTab(groupId, String(name ?? 'Neuer Tab'), false, GROUP_DYN) });
});

api.put('/groups/:id/tabs/reorder', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  const order = Array.isArray(req.body?.order) ? (req.body.order as unknown[]).map(Number) : [];
  reorderTabs(groupId, order, GROUP_DYN);
  res.json({ ok: true });
});

api.put('/groups/:id/tabs/:tid', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  const tid = Number(req.params.tid);
  if (!tabBelongsTo(tid, groupId, GROUP_DYN)) {
    res.status(404).json({ error: 'Tab nicht gefunden' });
    return;
  }
  const { name } = (req.body ?? {}) as { name?: string };
  if (name !== undefined) renameTab(tid, String(name), GROUP_DYN);
  res.json({ ok: true });
});

api.delete('/groups/:id/tabs/:tid', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  const tid = Number(req.params.tid);
  if (!tabBelongsTo(tid, groupId, GROUP_DYN)) {
    res.status(404).json({ error: 'Tab nicht gefunden' });
    return;
  }
  if (tabIsLocked(tid, GROUP_DYN)) {
    res.status(400).json({ error: 'Pflicht-Tab kann nicht gelöscht werden' });
    return;
  }
  deleteTab(tid, GROUP_DYN);
  res.json({ ok: true });
});

api.post('/groups/:id/sections', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  const { tabId, name, type, columns } = (req.body ?? {}) as { tabId?: number; name?: string; type?: string; columns?: unknown };
  if (!tabId || !tabBelongsTo(Number(tabId), groupId, GROUP_DYN)) {
    res.status(400).json({ error: 'Tab nicht gefunden' });
    return;
  }
  const id = createDynSection(
    groupId,
    Number(tabId),
    String(name ?? 'Neue Sektion'),
    type === 'notes' ? 'notes' : 'table',
    normalizeColumns(columns),
    GROUP_DYN,
  );
  res.json({ id });
});

api.put('/groups/:id/sections/reorder', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  const order = Array.isArray(req.body?.order) ? (req.body.order as unknown[]).map(Number) : [];
  reorderDynSections(groupId, order, GROUP_DYN);
  res.json({ ok: true });
});

api.put('/groups/:id/sections/:sid', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  const sid = Number(req.params.sid);
  if (!sectionBelongsTo(sid, groupId, GROUP_DYN)) {
    res.status(404).json({ error: 'Sektion nicht gefunden' });
    return;
  }
  const body = (req.body ?? {}) as { name?: string; columns?: unknown; basis?: unknown; visible?: boolean };
  const patch: { name?: string; columns?: ReturnType<typeof normalizeColumns>; visible?: boolean } = {};
  if (body.name !== undefined) patch.name = String(body.name);
  // `basis`: the columns the sender started from, so only their change is applied.
  if (body.columns !== undefined) patch.columns = normalizeColumns(body.basis === undefined ? body.columns : abgleichen<unknown>(body.basis, body.columns, loadDynSection(sid, GROUP_DYN)?.columns ?? []));
  if (body.visible !== undefined) patch.visible = !!body.visible;
  updateDynSection(sid, patch, GROUP_DYN);
  res.json({ wert: loadDynSection(sid, GROUP_DYN)?.columns ?? [] });
});

api.delete('/groups/:id/sections/:sid', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  const sid = Number(req.params.sid);
  if (!sectionBelongsTo(sid, groupId, GROUP_DYN)) {
    res.status(404).json({ error: 'Sektion nicht gefunden' });
    return;
  }
  deleteDynSection(sid, GROUP_DYN);
  res.json({ ok: true });
});

api.put('/groups/:id/sections/:sid/rows', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  const sid = Number(req.params.sid);
  if (!sectionBelongsTo(sid, groupId, GROUP_DYN)) {
    res.status(404).json({ error: 'Sektion nicht gefunden' });
    return;
  }
  speichereZeilen(sid, req, res, GROUP_DYN);
});

// Rows of a free table or note, for a group as for a character: only what the
// sender changed is applied to the stored rows (blockWert).
function speichereZeilen(sid: number, req: import('express').Request, res: import('express').Response, t?: typeof GROUP_DYN): void {
  const neu = blockWert(req.body, () => loadDynSection(sid, t)?.rows ?? []);
  saveDynRows(sid, Array.isArray(neu) ? (neu as Record<string, unknown>[]) : [], t);
  res.json({ wert: loadDynSection(sid, t)?.rows ?? [] });
}

// --- Charaktere ---

api.get('/characters/:id', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char) {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  const { viewer, viewAs } = viewerFor(req);
  const access = characterAccess(viewer, char);
  // Ohne Ansehen-als bleibt „kein Zugriff" ein 404 (nichts verraten). Im
  // Ansehen-als-Modus ist es dagegen ein gültiges Vorschau-Ergebnis.
  if (!access && !viewAs) {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  const owner = db.prepare('SELECT display_name FROM users WHERE id = ?').get(char.owner_user_id) as { display_name: string };
  const group = db.prepare('SELECT name FROM groups WHERE id = ?').get(char.group_id) as { name: string };
  // Event-Gruppen sind rein additiv (siehe temp_group_members) — der Charakter
  // steckt hier zusätzlich zu seiner festen Gruppe, für jeden mit Zugriff auf den
  // Bogen sichtbar (Besitzer wie Spielleitung), nicht nur die Spielleitung.
  const tempGroups = db
    .prepare(
      `SELECT g.id, g.name FROM groups g
       JOIN temp_group_members m ON m.temp_group_id = g.id
       WHERE m.character_id = ? ORDER BY g.name`,
    )
    .all(char.id) as { id: number; name: string }[];
  const info = {
    id: char.id,
    name: char.name,
    ownerUserId: char.owner_user_id,
    ownerName: owner?.display_name ?? '',
    groupId: char.group_id,
    groupName: group?.name ?? '',
    tempGroups,
    theme: char.theme ?? '',
    diceShortcuts: char.dice_shortcuts ?? '',
    chatName: char.chat_name ?? '',
    // Mehrere Bögen: name bleibt der Name der Identität, displayName trägt den Form-Zusatz.
    displayName: displayName(char.name, char.id),
    activeSheetId: activeSheetId(char.id),
    // Set only on a companion's sheet (Begleiter of another character).
    companion: companionOf(char.id),
  };
  if (!access) {
    res.json({ character: info, access: null, viewAs });
    return;
  }
  if (access === 'summary') {
    // Gruppenmitglieder sehen immer nur den aktiven Bogen.
    if (req.query.sheet !== undefined && Number(req.query.sheet) !== info.activeSheetId) {
      res.status(404).json({ error: 'Charakter nicht gefunden' });
      return;
    }
    res.json({ character: info, access, summary: buildSummary(char.id), viewAs });
    return;
  }
  // Betrachteter Bogen (?sheet=…) ist vom aktiven unabhängig: Besitzer und GM dürfen jede Form ansehen und bearbeiten.
  const viewedSheetId = resolveSheet(char.id, req.query.sheet);
  if (viewedSheetId === null) {
    res.status(400).json({ error: 'Unbekannter Bogen' });
    return;
  }
  res.json({
    character: {
      ...info,
      sheetId: viewedSheetId,
      sheets: listSheets(char.id),
      // Für den „Form anlegen"-Dialog: die selbst angelegten Reiter der Grundform.
      baseTabs: baseTabList(char.id),
      companions: listCompanions(char.id),
    },
    access,
    data: loadFullCharacter(viewedSheetId, viewer.isGm),
    viewAs,
  });
});

api.put('/characters/:id/section/:section', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const section = String(req.params.section);
  if (!SECTION_IDS.has(section)) {
    res.status(400).json({ error: `Unbekannte Sektion: ${section}` });
    return;
  }
  saveSection(sheetId, section, blockWert(req.body, () => loadSection(sheetId, section)));
  res.json({ wert: loadSection(sheetId, section) });
});

api.put('/characters/:id/visibility', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  saveVisibility(sheetId, (blockWert(req.body, () => loadVisibility(sheetId)) ?? {}) as Record<string, unknown>);
  res.json({ wert: loadVisibility(sheetId) });
});

// Spaltenbreiten einer eingebauten Tabelle (Talente, Waffen, feste Listen).
// Der Schlüssel steht im Rumpf statt im Pfad: er enthält Doppelpunkte und
// Tabellennamen wie „Körperliche Talente", die in einer URL nur Ärger machen.
// Normalisiert wird hier und nicht erst im Client — so liegen in der Datenbank
// ausschließlich Sätze, die sich auf 100 summieren, egal wer sie geschickt hat.
api.put('/characters/:id/table-widths', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const { key, widths } = (req.body ?? {}) as { key?: unknown; widths?: unknown };
  const tableKey = String(key ?? '').trim();
  if (!tableKey || tableKey.length > MAX_TABLE_KEY) {
    res.status(400).json({ error: 'Ungültiger Tabellen-Schlüssel' });
    return;
  }
  if (!Array.isArray(widths) || widths.length === 0 || widths.length > MAX_TABLE_COLUMNS) {
    res.status(400).json({ error: 'Ungültige Spaltenbreiten' });
    return;
  }
  const clean = normalizeWidths(widths as (number | undefined)[]);
  saveTableWidths(sheetId, tableKey, clean);
  res.json({ widths: clean });
});

// Reihenfolge der Reiter. Die Liste enthält eingebaute Reiter unter ihrem Namen
// und selbst angelegte als „c<id>“ — welche Schlüssel es gibt, entscheidet der
// Client. Hier wird nur gesäubert (Doppelte, Leeres, zu lange Einträge) und die
// bereinigte Liste zurückgegeben, damit Anzeige und Datenbank übereinstimmen.
api.put('/characters/:id/tab-order', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const { order } = (req.body ?? {}) as { order?: unknown };
  if (!Array.isArray(order) || order.length > MAX_TAB_KEYS) {
    res.status(400).json({ error: 'Ungültige Reiter-Reihenfolge' });
    return;
  }
  const clean = normalizeTabOrder(order);
  saveTabOrder(sheetId, clean);
  res.json({ order: clean });
});

// Umbenennen. Anders als PUT /characters/:id (nur Spielleiter, ändert auch
// Besitzer und Gruppe) genügt hier das Bearbeitungsrecht — die Spielerin darf
// ihren eigenen Charakter also selbst umbenennen. Zurück kommt der wirklich
// gespeicherte Name, damit die Anzeige nicht vom Datenbankstand abweicht.
const MAX_CHAR_NAME = 60;

api.put('/characters/:id/name', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  const name = String(((req.body ?? {}) as { name?: unknown }).name ?? '').trim();
  if (!name) {
    res.status(400).json({ error: 'Name darf nicht leer sein' });
    return;
  }
  if (name.length > MAX_CHAR_NAME) {
    res.status(400).json({ error: `Name darf höchstens ${MAX_CHAR_NAME} Zeichen lang sein` });
    return;
  }
  db.prepare('UPDATE characters SET name = ? WHERE id = ?').run(name, char.id);
  res.json({ name });
});

// Selbst-Anlage durch einen Spieler: jeder angemeldete Nutzer darf sich einen
// eigenen Charakter anlegen. Er startet gruppenlos und dem anlegenden Nutzer
// gehörend; eine optional erbetene Gruppe wird als requested_group_id gemerkt und
// muss von Spielleitung/Verwaltung freigegeben werden, bevor der Charakter dort
// auftaucht. Standard-Zeilen/-Sektionen wie bei der Verwaltungs-Anlage.
api.post('/characters', requireAuth, (req, res) => {
  const body = (req.body ?? {}) as { name?: unknown; requestedGroupId?: unknown };
  const name = String(body.name ?? '').trim();
  if (!name) {
    res.status(400).json({ error: 'Name darf nicht leer sein' });
    return;
  }
  if (name.length > MAX_CHAR_NAME) {
    res.status(400).json({ error: `Name darf höchstens ${MAX_CHAR_NAME} Zeichen lang sein` });
    return;
  }
  let requestedGroupId: number | null = null;
  if (body.requestedGroupId != null && body.requestedGroupId !== '') {
    requestedGroupId = Number(body.requestedGroupId);
    if (!Number.isInteger(requestedGroupId) || !db.prepare('SELECT 1 FROM groups WHERE id = ? AND is_temp = 0').get(requestedGroupId)) {
      res.status(400).json({ error: 'Gruppe unbekannt' });
      return;
    }
  }
  const r = db
    .prepare('INSERT INTO characters (name, owner_user_id, group_id, requested_group_id, requested_at) VALUES (?, ?, NULL, ?, ?)')
    .run(name, req.user!.id, requestedGroupId, requestedGroupId ? Date.now() : null);
  const newId = Number(r.lastInsertRowid);
  initCharacterRows(newId);
  instantiateStandardSections(newId);
  res.json({ id: newId });
});

// Gruppen-Anfrage eines gruppenlosen Charakters setzen, ändern oder zurückziehen
// (requestedGroupId = null). Nur der Besitzer, und nur solange der Charakter noch
// keiner Gruppe angehört — eine bereits freigegebene Zuordnung ändert weiter nur
// die Spielleitung/Verwaltung über PUT /characters/:id.
api.put('/characters/:id/request', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || char.owner_user_id !== req.user!.id) {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  if (char.group_id != null) {
    res.status(400).json({ error: 'Charakter ist bereits einer Gruppe zugeordnet' });
    return;
  }
  // A companion plays in its owner's group and must never become a group member itself.
  if (companionOf(char.id)) {
    res.status(400).json({ error: 'Begleiter gehören zur Gruppe ihres Charakters' });
    return;
  }
  const raw = ((req.body ?? {}) as { requestedGroupId?: unknown }).requestedGroupId;
  let requestedGroupId: number | null = null;
  if (raw != null && raw !== '') {
    requestedGroupId = Number(raw);
    if (!Number.isInteger(requestedGroupId) || !db.prepare('SELECT 1 FROM groups WHERE id = ? AND is_temp = 0').get(requestedGroupId)) {
      res.status(400).json({ error: 'Gruppe unbekannt' });
      return;
    }
  }
  db.prepare('UPDATE characters SET requested_group_id = ?, requested_at = ? WHERE id = ?').run(
    requestedGroupId,
    requestedGroupId ? Date.now() : null,
    char.id,
  );
  res.json({ requestedGroupId });
});

// --- Gegenstände (Cluster 5) ---
// Incremental: der Client schickt eine Liste gezielter Ops (add/patch/remove/
// reorder, plus addBonus/patchBonus/removeBonus für Boni-Zeilen) statt der
// ganzen Liste — siehe diffItems (shared/src/items.ts) und applyItemOps
// (characterData.ts) für die Begründung (Hidden/revealable Ausrüstung stats,
// TODO.md: ein Ganze-Liste-Ersatz kann nicht anders, als Daten zu verlieren,
// die ein Client strukturell nie zu Gesicht bekam). Antwort ist trotzdem der
// volle, gespeicherte Stand — der Client gleicht seinen lokalen Diff-
// Vergleichsstand darauf ab, damit serverseitige Normalisierung nicht bei der
// nächsten Änderung fälschlich als Diff auftaucht.
api.post('/characters/:id/items/ops', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  applyItemOps(char.id, req.body, req.user!.isGm);
  res.json({ items: req.user!.isGm ? loadItems(char.id) : ohneVerborgeneItems(loadItems(char.id)) });
});

// Sharpen a weapon, or end it by hand.
api.put('/characters/:id/items/:uid/schaerfe', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const item = loadItems(char.id).find((it) => it.uid === req.params.uid);
  if (!item) {
    res.status(404).json({ error: 'Waffe nicht gefunden' });
    return;
  }
  const fehler = setzeSchaerfe(item, (req.body ?? {}).an === true);
  if (fehler) res.status(400).json({ error: fehler });
  else res.json({ ok: true });
});

// Geldbeutel (Geld-Umbau) — ganze Liste ersetzen, wie /items.
api.put('/characters/:id/pouches', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  savePouches(char.id, blockWert(req.body, () => loadPouches(char.id)));
  res.json({ wert: loadPouches(char.id) });
});

// Ausrüstungs-Sets — ganze Liste
// ersetzen, wie /pouches; Anwenden selbst läuft NICHT hierüber, sondern über
// den normalen Items-Op-Pfad (/items/ops), siehe Ausruestung.tsx.
api.put('/characters/:id/equipment-presets', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  saveEquipmentPresets(char.id, blockWert(req.body, () => loadEquipmentPresets(char.id)));
  res.json({ wert: loadEquipmentPresets(char.id) });
});

api.put('/characters/:id/item-categories', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  saveItemCategories(char.id, blockWert(req.body, () => loadItemCategories(char.id)));
  res.json({ wert: loadItemCategories(char.id) });
});

// Kategorien mit Kaskade verwalten (Einstellungen-Seite): Umbenennen/Entfernen
// zieht die Gegenstände mit. Body: { order, renames:[{from,to}], removes:[name] }.
// The „… verwalten" dialogs (namenslisten.ts): rows with a uid, saved as
// { basis, neu }. null = some other body, e.g. from a client before that.
function namenslisteAntwort(res: import('express').Response, zeilen: unknown[] | null): void {
  if (zeilen) res.json({ zeilen });
  else res.status(400).json({ error: 'Veralteter Stand der Seite. Neuladen erforderlich.' });
}

api.get('/characters/:id/item-categories/manage', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (char) res.json({ zeilen: ladeKategorien('character', char.id) });
});

api.put('/characters/:id/item-categories/manage', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (char) namenslisteAntwort(res, verwalteKategorien('character', char.id, req.body));
});

// --- Shared inventories: cross-owner move ---
//
// Body: { toOwnerType: 'character'|'group'|'gm', toOwnerId?: number }. The
// SOURCE is whichever of the three routes below the request hits — a
// character's own items, a group's pool, or the GM's pool — never named in
// the body. This is deliberate (concept doc, 2.3): "the permission split is
// enforced by the source, not the target list" — you can only open a move
// dialog on an item you can already see, so there is no target-side rule to
// write beyond "is this a sane destination at all". `groupCtx` is the group a
// non-GM mover is scoped to (their character's group_id, or the group pool's
// own id); a non-GM may only aim at THAT group's pool or one of ITS
// characters, plus the GM pool (always allowed — "everyone may send to it",
// it is how an item is conserved out of a player's hands). A GM has no such
// restriction: they stand in for the whole game, not one group. A companion
// counts as part of its owner's group, and an owner and their companions can
// always hand things to each other, even without a group (`source`).
const familyOf = (id: number): number => companionOf(id)?.ownerId ?? id;

function resolveMoveTarget(
  body: unknown,
  isGm: boolean,
  groupCtx: number | null,
  source: number | null = null,
): { type: ItemOwnerType; id: number } | null {
  const b = (body ?? {}) as { toOwnerType?: unknown; toOwnerId?: unknown };
  const type = String(b.toOwnerType ?? '');
  if (type === 'gm') return { type: 'gm', id: 0 };
  if (type === 'group') {
    const id = Number(b.toOwnerId);
    if (!Number.isInteger(id) || (!isGm && id !== groupCtx)) return null;
    if (!db.prepare('SELECT 1 FROM groups WHERE id = ? AND is_temp = 0').get(id)) return null;
    return { type: 'group', id };
  }
  if (type === 'character') {
    const id = Number(b.toOwnerId);
    if (!Number.isInteger(id)) return null;
    const target = getChar(id);
    if (!target || id === source) return null;
    if (!isGm) {
      // Two characters without a group (both null) have nothing in common.
      const sameGroup = groupCtx !== null && (target.group_id ?? companionGroupOf(id)) === groupCtx;
      const sameFamily = source !== null && familyOf(id) === familyOf(source);
      if (!sameGroup && !sameFamily) return null;
    }
    return { type: 'character', id };
  }
  return null;
}

api.post('/characters/:id/items/:uid/move', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const target = resolveMoveTarget(req.body, req.user!.isGm, char.group_id ?? companionGroupOf(char.id), char.id);
  if (!target) {
    res.status(400).json({ error: 'Ungültiges Ziel' });
    return;
  }
  const moved = moveItem({ type: 'character', id: char.id }, target, String(req.params.uid), req.user!.displayName);
  if (!moved) {
    res.status(404).json({ error: 'Gegenstand nicht gefunden' });
    return;
  }
  res.json({ items: req.user!.isGm ? loadItems(char.id) : ohneVerborgeneItems(loadItems(char.id)) });
});

// --- Gruppen-Inventar ---
// Dieselbe Beschränkung wie die übrigen „Gemeinsamen Gruppeninhalte" oben
// (editableGroup, isGroupMember statt isRoomMember): Event-Gruppen bekommen
// bewusst KEIN gemeinsames Inventar, aus demselben Grund wie keine Tabs.
api.get('/groups/:id/items', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  seedItemCategoriesForOwner('group', groupId); // idempotent, wie instantiateGroupTabs oben
  const items = loadItemsForOwner('group', groupId);
  res.json({ items: req.user!.isGm ? items : ohneVerborgeneItems(items), categories: loadItemCategoriesForOwner('group', groupId) });
});

api.post('/groups/:id/items/ops', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  applyItemOpsForOwner('group', groupId, req.body, req.user!.isGm);
  const items = loadItemsForOwner('group', groupId);
  // Houses/Räume gleich mitliefern: ein beim Speichern neu angelegtes Haus oder
  // Raum soll in den Listen des Clients stehen, ohne dass er neu laden muss.
  res.json({
    items: req.user!.isGm ? items : ohneVerborgeneItems(items),
    houses: loadHouses(groupId),
    houseIds: loadHouseIds(groupId),
    roomsByHaus: loadRoomsForGroup(groupId),
  });
});

api.put('/groups/:id/item-categories', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  saveItemCategoriesForOwner('group', groupId, req.body);
  res.json({ categories: loadItemCategoriesForOwner('group', groupId) });
});

api.get('/groups/:id/item-categories/manage', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (groupId) res.json({ zeilen: ladeKategorien('group', groupId) });
});

api.put('/groups/:id/item-categories/manage', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (groupId) namenslisteAntwort(res, verwalteKategorien('group', groupId, req.body));
});

// Houses: dieselbe Zugriffsprüfung wie die
// Kategorien-Verwaltung oben (editableGroup) — jedes Gruppenmitglied darf
// Häuser/Räume anlegen und umbenennen, keine SL-Sonderrolle.
api.get('/groups/:id/houses/manage', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (groupId) res.json({ zeilen: ladeHaeuser(groupId) });
});

api.put('/groups/:id/houses/manage', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (groupId) namenslisteAntwort(res, verwalteHaeuser(groupId, req.body));
});

// Haus-Galerie: mehrere Bilder pro Haus (Grundrisse, Referenzfotos), im
// Bild-Store als owner_type 'house', owner_id = group_houses.id. Dieselbe
// flache Rechteverteilung wie die Häuser selbst (editableGroup): jedes
// Gruppenmitglied lädt hoch, sieht und löscht, keine SL-Sonderrolle.
// Bytes-Routen prüfen immer BEIDES: das Haus gehört zur Gruppe, und das Bild
// gehört zum Haus — ein Slug allein liefert nie ein fremdes Bild.
function hausDerGruppe(req: import('express').Request, res: import('express').Response): { groupId: number; houseId: number } | null {
  const groupId = editableGroup(req, res);
  if (!groupId) return null;
  const houseId = Number(req.params.hid);
  const row = db.prepare('SELECT 1 FROM group_houses WHERE id = ? AND group_id = ?').get(houseId, groupId);
  if (!row) {
    res.status(404).json({ error: 'Haus nicht gefunden' });
    return null;
  }
  return { groupId, houseId };
}

api.get('/groups/:id/houses/:hid/images', requireAuth, (req, res) => {
  const h = hausDerGruppe(req, res);
  if (!h) return;
  res.json({ bilder: assetsFuer('house', h.houseId) });
});

api.post(
  '/groups/:id/houses/:hid/images',
  requireAuth,
  // Eigener Body-Parser wie beim Wiki/Tisch: express.json lässt Nicht-JSON durch,
  // das Bild kommt roh (clientseitig auf 1600 px skaliert, siehe skaliereBild).
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }),
  (req, res) => {
    const h = hausDerGruppe(req, res);
    if (!h) return;
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Kein Bild empfangen' });
      return;
    }
    if (assetsFuer('house', h.houseId).length >= MAX_HAUS_BILDER) {
      res.status(400).json({ error: `Höchstens ${MAX_HAUS_BILDER} Bilder pro Haus` });
      return;
    }
    const user = req.user!;
    const mime = String(req.headers['content-type'] ?? 'image/jpeg').split(';')[0].trim();
    const slug = legeAssetAn({
      ownerType: 'house',
      ownerId: h.houseId,
      titel: String(req.query.titel ?? 'Bild').slice(0, 120),
      mime,
      data: buf,
      uploaderUserId: user.id,
      uploaderName: user.displayName,
    });
    if (!slug) {
      res.status(503).json({ error: 'Die Bilddatenbank ist nicht verfügbar' });
      return;
    }
    res.json({ slug });
  },
);

api.get('/groups/:id/houses/:hid/images/:slug', requireAuth, (req, res) => {
  const h = hausDerGruppe(req, res);
  if (!h) return;
  const asset = ladeAsset(String(req.params.slug));
  if (!asset || asset.ownerType !== 'house' || asset.ownerId !== h.houseId) {
    res.status(404).end();
    return;
  }
  res.type(asset.mime);
  // Ein Bild ändert sich nie unter derselben Adresse — der Slug ist einmalig.
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(asset.data);
});

// Haus-Bild auf den Tisch legen: KOPIERT die Bytes in ein neues 'board'-Asset
// der aktiven Szene (statt zu verlinken), damit die Besitzregeln des Tisches
// unverändert bleiben: ein Szenenlöschen räumt seine Bilder weg, das Entfernen
// eines Tischbilds löscht nur die Kopie, die Galerie bleibt unberührt. Dieselbe
// Berechtigung wie der Upload am Tisch (perm_images). Landet in der Mitte der
// Szene, 4 Felder lange Kante (wie DEFAULT_IMAGE_LONG_EDGE_CELLS im Client);
// die SL darf es verborgen ablegen.
const TISCH_BILD_LANGE_KANTE = 4;
api.post('/groups/:id/houses/:hid/images/:slug/to-table', requireAuth, (req, res) => {
  const h = hausDerGruppe(req, res);
  if (!h) return;
  const user = req.user!;
  const asset = ladeAsset(String(req.params.slug));
  if (!asset || asset.ownerType !== 'house' || asset.ownerId !== h.houseId) {
    res.status(404).json({ error: 'Bild nicht gefunden' });
    return;
  }
  const board = getOrCreateBoard(h.groupId);
  if (!canEditBoardImages(board, { userId: user.id, isGm: user.isGm }, h.groupId)) {
    res.status(403).json({ error: 'Keine Berechtigung, Bilder auf den Tisch zu legen' });
    return;
  }
  const info = assetsFuer('house', h.houseId).find((a) => a.slug === String(req.params.slug));
  const slug = legeAssetAn({
    ownerType: 'board',
    ownerId: board.id,
    titel: info?.titel ?? 'Bild',
    mime: asset.mime,
    data: asset.data,
    uploaderUserId: user.id,
    uploaderName: user.displayName,
  });
  if (!slug) {
    res.status(503).json({ error: 'Die Bilddatenbank ist nicht verfügbar' });
    return;
  }
  const breite = info?.breite ?? 0;
  const hoehe = info?.hoehe ?? 0;
  const scale = TISCH_BILD_LANGE_KANTE / Math.max(breite, hoehe, 1);
  const w = breite > 0 ? breite * scale : TISCH_BILD_LANGE_KANTE;
  const hh = hoehe > 0 ? hoehe * scale : TISCH_BILD_LANGE_KANTE;
  let image = createBoardImage(board.id, {
    assetSlug: slug,
    modus: 'objekt',
    x: board.cols / 2 - w / 2,
    y: board.rows / 2 - hh / 2,
    w,
    h: hh,
    rotation: 0,
    opacity: 1,
  });
  // Nur die SL darf verborgen ablegen (wie am Tisch selbst).
  if (user.isGm && (req.body ?? {}).hidden === true) image = updateBoardImage(image.id, { hidden: true }) ?? image;
  broadcastBoardImageCreated(h.groupId, image);
  res.json({ ok: true, imageId: image.id, hidden: image.hidden });
});

// Umbenennen: nur die Beschriftung, der Slug (die Adresse) bleibt.
api.put('/groups/:id/houses/:hid/images/:slug', requireAuth, (req, res) => {
  const h = hausDerGruppe(req, res);
  if (!h) return;
  const slug = String(req.params.slug);
  const asset = ladeAsset(slug);
  if (!asset || asset.ownerType !== 'house' || asset.ownerId !== h.houseId) {
    res.status(404).json({ error: 'Bild nicht gefunden' });
    return;
  }
  const titel = String((req.body ?? {}).titel ?? '').trim().slice(0, 120);
  if (!titel) {
    res.status(400).json({ error: 'Der Name darf nicht leer sein' });
    return;
  }
  setzeAssetTitel(slug, titel);
  res.json({ ok: true, titel });
});

api.delete('/groups/:id/houses/:hid/images/:slug', requireAuth, (req, res) => {
  const h = hausDerGruppe(req, res);
  if (!h) return;
  const slug = String(req.params.slug);
  const asset = ladeAsset(slug);
  if (!asset || asset.ownerType !== 'house' || asset.ownerId !== h.houseId) {
    res.status(404).json({ error: 'Bild nicht gefunden' });
    return;
  }
  loescheAsset(slug);
  res.json({ ok: true });
});

// Gruppenkasse: derselbe Zugriff wie Gruppen-Inventar/Häuser oben — jedes
// Mitglied darf den gemeinsamen Topf befüllen/leeren, keine SL-Sonderrolle.
api.put('/groups/:id/pouch', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  res.json({ wert: saveGroupPouch(groupId, blockWert(req.body, () => loadGroupPouch(groupId))) });
});

api.post('/groups/:id/items/:uid/move', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  const target = resolveMoveTarget(req.body, req.user!.isGm, groupId);
  if (!target) {
    res.status(400).json({ error: 'Ungültiges Ziel' });
    return;
  }
  const moved = moveItem({ type: 'group', id: groupId }, target, String(req.params.uid), req.user!.displayName);
  if (!moved) {
    res.status(404).json({ error: 'Gegenstand nicht gefunden' });
    return;
  }
  const items = loadItemsForOwner('group', groupId);
  res.json({ items: req.user!.isGm ? items : ohneVerborgeneItems(items) });
});

// Item movement log (TODO.md, 2026-09-03): GM-only audit trail of every
// cross-owner move touching this group's pool (either direction) — logged by
// moveItem itself, this just reads it back. requireGm, not editableGroup: a
// player has no business seeing who moved what, even in their own group (the
// acting user's real account name is deliberately part of the payload).
api.get('/groups/:id/item-move-log', requireAuth, requireGm, (req, res) => {
  const groupId = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId)) {
    res.status(404).json({ error: 'Gruppe nicht gefunden' });
    return;
  }
  res.json({ entries: loadItemMoveLog(groupId) });
});

// --- GM-Pool ---
// EIN globaler Pool (ownerId immer 0 — es gibt nur ein SL-Konto, eine
// Aufteilung je SL wäre tote Komplexität). Für Spieler write-only: sie dürfen
// hierher verschieben (siehe der move-Zweig oben, resolveMoveTarget erlaubt
// 'gm' immer), aber der Inhalt ist reiner SL-Bestand — kein Lese-/Ops-Zugriff
// für Nicht-SL, deshalb requireGm auf allen Routen hier.
api.get('/gm/items', requireAuth, requireGm, (_req, res) => {
  seedItemCategoriesForOwner('gm', 0);
  res.json({ items: loadItemsForOwner('gm', 0), categories: loadItemCategoriesForOwner('gm', 0) });
});

api.post('/gm/items/ops', requireAuth, requireGm, (req, res) => {
  applyItemOpsForOwner('gm', 0, req.body, true);
  res.json({ items: loadItemsForOwner('gm', 0) });
});

api.put('/gm/item-categories', requireAuth, requireGm, (req, res) => {
  saveItemCategoriesForOwner('gm', 0, req.body);
  res.json({ categories: loadItemCategoriesForOwner('gm', 0) });
});

api.get('/gm/item-categories/manage', requireAuth, requireGm, (_req, res) => {
  res.json({ zeilen: ladeKategorien('gm', 0) });
});

api.put('/gm/item-categories/manage', requireAuth, requireGm, (req, res) => {
  namenslisteAntwort(res, verwalteKategorien('gm', 0, req.body));
});

api.post('/gm/items/:uid/move', requireAuth, requireGm, (req, res) => {
  const target = resolveMoveTarget(req.body, true, null);
  if (!target) {
    res.status(400).json({ error: 'Ungültiges Ziel' });
    return;
  }
  const moved = moveItem({ type: 'gm', id: 0 }, target, String(req.params.uid), req.user!.displayName);
  if (!moved) {
    res.status(404).json({ error: 'Gegenstand nicht gefunden' });
    return;
  }
  res.json({ items: loadItemsForOwner('gm', 0) });
});

// --- Zauber & Fähigkeiten (Cluster 6) ---

// Incremental save: a batch of AbilityOps (see diffAbilities in
// shared/src/abilities.ts and applyAbilityOps), never a whole-list replace —
// otherwise of two people editing one sheet, the later save would overwrite
// the earlier one's changes.
api.post('/characters/:id/abilities/ops', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  applyAbilityOps(sheetId, req.body);
  res.json({ abilities: loadAbilities(sheetId) });
});

// Vorteile & Nachteile: incremental like the abilities (VorteilOp, see
// diffVorteile in shared/src/vorteile.ts and applyVorteilOps).
api.post('/characters/:id/vorteile/ops', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  applyVorteilOps(sheetId, req.body);
  res.json({ vorteile: loadVorteile(sheetId) });
});

// Körper tab (shared/src/koerper.ts): incremental like Vorteile. The wound
// entries ARE the wound counters, so a change of their counts refreshes open
// VTT views (same push as PUT .../wounds).
// The body list alone, for the VTT token editor: its "−" asks which wound
// heals (same dialog as the sheet) without loading the whole sheet. No
// ?sheet = the active sheet, i.e. the form the token stands for.
api.get('/characters/:id/koerper', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  res.json({ koerper: loadKoerper(sheetId) });
});

api.post('/characters/:id/koerper/ops', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const countsChanged = applyKoerperOps(sheetId, req.body);
  if (countsChanged && char.group_id != null) pushWoundsBoardSync(char.group_id, char.id);
  res.json({ koerper: loadKoerper(sheetId) });
});

// Body type of the viewed sheet. Own route, not /section/meta (see
// saveKoerperform); unknown values fall back to the default.
api.put('/characters/:id/koerperform', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  res.json({ wert: saveKoerperform(sheetId, blockWert(req.body, () => loadKoerperform(sheetId))) });
});

// Nur lesen, nur für die Spielleitung: die Gruppenübersicht bietet damit einen
// Schnell-Nachschlag auf Zauber/Fähigkeiten eines Charakters, ohne dessen
// ganzen Bogen zu öffnen. requireGm statt requireGmOrAdmin — eine Verwaltung
// sieht keine Charakterbögen (siehe requireAdmin-Kommentar in auth.ts).
api.get('/characters/:id/abilities', requireAuth, requireGm, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  res.json({ abilities: loadAbilities(sheetId) });
});

// Farbwelt des Charakters (per-Charakter-Theme). Server speichert die Id als
// kurze Zeichenkette; welche Ids gültig sind, weiß der Client (er kappt beim
// Anwenden auf seine Vorgabe). '' = keine eigene Farbwelt.
api.put('/characters/:id/theme', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const theme = String((req.body as { theme?: unknown })?.theme ?? '').slice(0, 40);
  db.prepare('UPDATE characters SET theme = ? WHERE id = ?').run(theme, char.id);
  res.json({ theme });
});

// Würfel-Favoriten des Charakters ("Label: Ausdruck" pro Zeile, siehe
// shared/src/dice.ts parseDiceShortcuts) — gleiche Rechte wie /theme.
api.put('/characters/:id/dice-shortcuts', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const text = String((req.body as { text?: unknown })?.text ?? '').slice(0, 8000);
  db.prepare('UPDATE characters SET dice_shortcuts = ? WHERE id = ?').run(text, char.id);
  res.json({ diceShortcuts: text });
});

// Kurzer, optionaler Anzeigename im Gruppen-Feed (Chat/Würfe) — überschreibt
// den vollen Charakternamen nur dort, wenn gesetzt ('' = voller Name).
api.put('/characters/:id/chat-name', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const chatName = String((req.body as { chatName?: unknown })?.chatName ?? '').trim().slice(0, 24);
  db.prepare('UPDATE characters SET chat_name = ? WHERE id = ?').run(chatName, char.id);
  res.json({ chatName });
});

// Alles, worauf dieser Charakter würfeln kann — Auswahlliste für „Probe
// anfordern" auf der Spielleiter-Übersicht UND für die Talent-Vorschläge im
// Würfel-Chat (siehe DicePanel.tsx). Bewusst auf Abruf statt mitgeladen: die
// Liste ist lang und wird selten gebraucht. GM sieht jeden Charakter, der
// Besitzer nur den eigenen — sonst könnte man fremde Proben-Listen abfragen.
api.get('/characters/:id/probes', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  res.json(listRollableProbes(char.id));
});

api.get('/characters/:id/dice-favorites', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  res.json(listFavoriteProbes(char.id));
});

// --- Datengesteuerte Sektionen (nur mit Bearbeitungsrecht) ---

/**
 * Der Bogen, auf den sich diese Anfrage bezieht: `?sheet=<id>` (Grundform oder
 * eine ihrer Formen), sonst der aktive. Gruppenmitglieder (kein Bearbeitungs-/
 * Einsichtsrecht) sehen nur den aktiven Bogen. Antwortet selbst, wenn nichts passt.
 */
function sheetOr400(req: import('express').Request, res: import('express').Response, char: CharRow): number | null {
  const sheetId = resolveSheet(char.id, req.query.sheet);
  if (sheetId === null) {
    res.status(400).json({ error: 'Unbekannter Bogen' });
    return null;
  }
  const access = characterAccess(req.user!, char);
  if (sheetId !== activeSheetId(char.id) && access !== 'edit' && access !== 'inspect') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return null;
  }
  return sheetId;
}

function editableChar(req: import('express').Request, res: import('express').Response): CharRow | null {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return null;
  }
  return char;
}

// --- Mehrere Bögen pro Charakter (docs/concepts/shapeshifting.md) ---
// Anlegen, Umbenennen, Löschen und der Wechsel des aktiven Bogens sind Sache des
// BESITZERS (nicht der Spielleitung). Ansehen und Bearbeiten einer Form läuft
// dagegen über die normalen Bogen-Routen mit ?sheet=<id> (Besitzer und GM).
function ownerChar(req: import('express').Request, res: import('express').Response): CharRow | null {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return null;
  }
  if (char.owner_user_id !== req.user!.id) {
    res.status(403).json({ error: 'Nur die Besitzerin oder der Besitzer verwaltet die Bögen' });
    return null;
  }
  return char;
}

function pushActiveSheetChange(char: CharRow): void {
  // Die Marke zeigt Bild, Wunden und Name des aktiven Bogens: neu aufbauen.
  if (char.group_id != null) pushWoundsBoardSync(char.group_id, char.id);
}

api.post('/characters/:id/forms', requireAuth, (req, res) => {
  const char = ownerChar(req, res);
  if (!char) return;
  if (companionOf(char.id)) {
    res.status(400).json({ error: 'Begleiter haben keine weiteren Formen' });
    return;
  }
  const { label, mode, plan } = (req.body ?? {}) as { label?: unknown; mode?: unknown; plan?: unknown };
  const result = createForm(char.id, label, mode === 'blank' ? 'blank' : 'copy', plan);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ id: result.id, sheets: listSheets(char.id), maxForms: MAX_FORMS });
});

api.put('/characters/:id/active-sheet', requireAuth, (req, res) => {
  const char = ownerChar(req, res);
  if (!char) return;
  const sheetId = Number((req.body ?? {}).sheetId);
  if (!Number.isInteger(sheetId) || !setActiveSheet(char.id, sheetId)) {
    res.status(400).json({ error: 'Unbekannter Bogen' });
    return;
  }
  pushActiveSheetChange(char);
  res.json({ sheets: listSheets(char.id), displayName: displayName(char.name, char.id) });
});

api.put('/characters/:id/sheets/:sheetId', requireAuth, (req, res) => {
  const char = ownerChar(req, res);
  if (!char) return;
  if (!renameSheet(char.id, Number(req.params.sheetId), (req.body ?? {}).label)) {
    res.status(400).json({ error: 'Formname ungültig' });
    return;
  }
  pushActiveSheetChange(char);
  res.json({ sheets: listSheets(char.id), displayName: displayName(char.name, char.id) });
});

// Entkoppeln und wieder Verknüpfen (Phase 2): geteilte Teile (Talente, Sprachen, Waffen-Listen,
// Zauber & Fähigkeiten) und aus der Grundform stammende Reiter, jeweils einer Form.
function sendChange(res: import('express').Response, char: CharRow, result: { ok: boolean; error?: string }) {
  if (!result.ok) {
    res.status(400).json({ error: result.error ?? 'Nicht möglich' });
    return;
  }
  res.json({ sheets: listSheets(char.id) });
}

api.post('/characters/:id/sheets/:sheetId/domains/:domain/detach', requireAuth, (req, res) => {
  const char = ownerChar(req, res);
  if (!char) return;
  const domain = String(req.params.domain);
  if (!isSheetDomain(domain)) {
    res.status(400).json({ error: 'Unbekannter Teil' });
    return;
  }
  sendChange(res, char, detachDomain(char.id, Number(req.params.sheetId), domain, !!(req.body ?? {}).resume));
});

api.post('/characters/:id/sheets/:sheetId/domains/:domain/link', requireAuth, (req, res) => {
  const char = ownerChar(req, res);
  if (!char) return;
  const domain = String(req.params.domain);
  if (!isSheetDomain(domain)) {
    res.status(400).json({ error: 'Unbekannter Teil' });
    return;
  }
  sendChange(res, char, linkDomain(char.id, Number(req.params.sheetId), domain));
});

api.post('/characters/:id/sheets/:sheetId/tabs/:tabId/detach', requireAuth, (req, res) => {
  const char = ownerChar(req, res);
  if (!char) return;
  sendChange(res, char, detachTab(char.id, Number(req.params.sheetId), Number(req.params.tabId), !!(req.body ?? {}).resume));
});

api.post('/characters/:id/sheets/:sheetId/tabs/:tabId/link', requireAuth, (req, res) => {
  const char = ownerChar(req, res);
  if (!char) return;
  sendChange(res, char, linkTab(char.id, Number(req.params.sheetId), Number(req.params.tabId)));
});

api.delete('/characters/:id/forms/:formId', requireAuth, (req, res) => {
  const char = ownerChar(req, res);
  if (!char) return;
  // Die Grundform ist die Quelle der Wahrheit und nie einzeln löschbar.
  if (!deleteForm(char.id, Number(req.params.formId))) {
    res.status(400).json({ error: 'Diese Form kann nicht gelöscht werden' });
    return;
  }
  pushActiveSheetChange(char);
  res.json({ sheets: listSheets(char.id), displayName: displayName(char.name, char.id) });
});

// --- Begleiter (docs/concepts/companions.md) ---
// Anlegen darf, wer den Charakter bearbeiten darf (Besitzer oder Spielleitung).
// Besitzerwechsel und Löschen sind Sache der Spielleitung, wie bei Charakteren.
api.post('/characters/:id/companions', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || characterAccess(req.user!, char) !== 'edit') {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  const { name, template } = (req.body ?? {}) as { name?: unknown; template?: unknown };
  const result = createCompanion(char.id, name, template);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ id: result.id, companions: listCompanions(char.id) });
});

api.put('/characters/:id/companion-owner', requireAuth, requireGm, (req, res) => {
  const ownerId = Number((req.body ?? {}).ownerId);
  if (!Number.isInteger(ownerId) || !setCompanionOwner(Number(req.params.id), ownerId)) {
    res.status(400).json({ error: 'Besitzer kann nicht gesetzt werden' });
    return;
  }
  res.json({ companion: companionOf(Number(req.params.id)) });
});

api.put('/characters/:id/companion-rolls', requireAuth, requireGm, (req, res) => {
  if (!setCompanionRollsBy(Number(req.params.id), (req.body ?? {}).rollsBy)) {
    res.status(400).json({ error: 'Unbekannter Begleiter oder Wert' });
    return;
  }
  res.json({ companion: companionOf(Number(req.params.id)) });
});

api.get('/companions/orphans', requireAuth, requireGm, (_req, res) => {
  res.json(listOrphanCompanions());
});

// --- Porträt (Bild-Blob) ---
// Anschauen darf jeder mit Zugriff (auch Gruppenmitglieder in der Zusammenfassung),
// setzen/löschen nur mit Bearbeitungsrecht.
// `/full` ist das größere Master-Bild für die Vergrößerungs-Ansicht (siehe
// assets/portraits.ts) — sonst identisch zur 512px-Anzeigegröße darüber.
api.get('/characters/:id/portrait/full', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || !characterAccess(req.user!, char)) {
    res.status(404).end();
    return;
  }
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const p = loadPortrait(sheetId, true);
  if (!p) {
    res.status(404).end();
    return;
  }
  res.type(p.mime);
  res.setHeader('Cache-Control', 'no-cache');
  res.send(p.data);
});

api.put(
  '/characters/:id/portrait/full',
  requireAuth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }),
  (req, res) => {
    const char = editableChar(req, res);
    if (!char) return;
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Kein Bild empfangen' });
      return;
    }
    const mime = String(req.headers['content-type'] ?? 'image/jpeg').split(';')[0].trim();
    const sheetId = sheetOr400(req, res, char);
    if (sheetId === null) return;
    savePortrait(sheetId, mime, buf, true);
    res.json({ ok: true });
  },
);

// Der unbeschnittene Original-Upload, wie ausgewählt bevor der CropEditor einen
// Ausschnitt wählt — nur geschrieben, nie eigenständig gelesen: die Vergrößerungs-
// Ansicht (`/portrait/full` oben) greift serverseitig darauf zu.
api.put(
  '/characters/:id/portrait/original',
  requireAuth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }),
  (req, res) => {
    const char = editableChar(req, res);
    if (!char) return;
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Kein Bild empfangen' });
      return;
    }
    const mime = String(req.headers['content-type'] ?? 'image/jpeg').split(';')[0].trim();
    const sheetId = sheetOr400(req, res, char);
    if (sheetId === null) return;
    savePortraitOriginal(sheetId, mime, buf);
    res.json({ ok: true });
  },
);

api.get('/characters/:id/portrait', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || !characterAccess(req.user!, char)) {
    res.status(404).end();
    return;
  }
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const p = loadPortrait(sheetId);
  if (!p) {
    res.status(404).end();
    return;
  }
  res.type(p.mime);
  res.setHeader('Cache-Control', 'no-cache');
  res.send(p.data);
});

api.put(
  '/characters/:id/portrait',
  requireAuth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }),
  (req, res) => {
    const char = editableChar(req, res);
    if (!char) return;
    const sheetId = sheetOr400(req, res, char);
    if (sheetId === null) return;
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Kein Bild empfangen' });
      return;
    }
    const mime = String(req.headers['content-type'] ?? 'image/jpeg').split(';')[0].trim();
    savePortrait(sheetId, mime, buf);
    res.json({ ok: true });
  },
);

// Löscht beide Größen (Anzeige + Master) in einem Zug — siehe deletePortrait.
api.delete('/characters/:id/portrait', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  deletePortrait(sheetId);
  res.json({ ok: true });
});

// --- Marken-Bild (VTT-Token-Bild) ---
// Eigenes Bild fürs Brett, getrennt vom Porträt oben (siehe TODO.md/
// Konzeptnotizen "VTT token appearance") — gleiche Zugriffsregel wie das
// Porträt (Ansehen darf jeder mit Zugriff, Setzen/Löschen nur mit
// Bearbeitungsrecht), aber nur eine Größe: der Token wird immer klein
// gezeigt, keine Vergrößerungs-Ansicht nötig.
api.get('/characters/:id/token-image', requireAuth, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || !characterAccess(req.user!, char)) {
    res.status(404).end();
    return;
  }
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const p = loadTokenImage(sheetId);
  if (!p) {
    res.status(404).end();
    return;
  }
  res.type(p.mime);
  res.setHeader('Cache-Control', 'no-cache');
  res.send(p.data);
});

api.put(
  '/characters/:id/token-image',
  requireAuth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }),
  (req, res) => {
    const char = editableChar(req, res);
    if (!char) return;
    const sheetId = sheetOr400(req, res, char);
    if (sheetId === null) return;
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Kein Bild empfangen' });
      return;
    }
    const mime = String(req.headers['content-type'] ?? 'image/jpeg').split(';')[0].trim();
    saveTokenImage(sheetId, mime, buf);
    res.json({ ok: true });
  },
);

api.delete('/characters/:id/token-image', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  deleteTokenImage(sheetId);
  res.json({ ok: true });
});

// --- Gruppen-Porträt: dieselbe Anzeige/Master-Aufteilung wie beim Charakter,
// aber „jedes Gruppenmitglied darf bearbeiten" statt nur der Besitzer (siehe
// editableGroup weiter unten) — genau wie bei Tabs/Sections der Gruppe.
function viewableGroup(req: import('express').Request, res: import('express').Response): number | null {
  const groupId = Number(req.params.id);
  const user = req.user!;
  const exists = db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId);
  if (!exists || (!user.isGm && !isGroupMember(user.id, groupId))) {
    res.status(404).end();
    return null;
  }
  return groupId;
}

api.get('/groups/:id/portrait/full', requireAuth, (req, res) => {
  const groupId = viewableGroup(req, res);
  if (groupId === null) return;
  const p = ladeGruppenPortrait(groupId, true);
  if (!p) {
    res.status(404).end();
    return;
  }
  res.type(p.mime);
  res.setHeader('Cache-Control', 'no-cache');
  res.send(p.data);
});

api.put(
  '/groups/:id/portrait/full',
  requireAuth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }),
  (req, res) => {
    const groupId = editableGroup(req, res);
    if (!groupId) return;
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Kein Bild empfangen' });
      return;
    }
    const mime = String(req.headers['content-type'] ?? 'image/jpeg').split(';')[0].trim();
    speichereGruppenPortrait(groupId, mime, buf, true);
    res.json({ ok: true });
  },
);

api.put(
  '/groups/:id/portrait/original',
  requireAuth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }),
  (req, res) => {
    const groupId = editableGroup(req, res);
    if (!groupId) return;
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Kein Bild empfangen' });
      return;
    }
    const mime = String(req.headers['content-type'] ?? 'image/jpeg').split(';')[0].trim();
    speichereGruppenPortraitOriginal(groupId, mime, buf);
    res.json({ ok: true });
  },
);

api.get('/groups/:id/portrait', requireAuth, (req, res) => {
  const groupId = viewableGroup(req, res);
  if (groupId === null) return;
  const p = ladeGruppenPortrait(groupId);
  if (!p) {
    res.status(404).end();
    return;
  }
  res.type(p.mime);
  res.setHeader('Cache-Control', 'no-cache');
  res.send(p.data);
});

api.put(
  '/groups/:id/portrait',
  requireAuth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }),
  (req, res) => {
    const groupId = editableGroup(req, res);
    if (!groupId) return;
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Kein Bild empfangen' });
      return;
    }
    const mime = String(req.headers['content-type'] ?? 'image/jpeg').split(';')[0].trim();
    speichereGruppenPortrait(groupId, mime, buf);
    res.json({ ok: true });
  },
);

api.delete('/groups/:id/portrait', requireAuth, (req, res) => {
  const groupId = editableGroup(req, res);
  if (!groupId) return;
  loescheGruppenPortrait(groupId);
  res.json({ ok: true });
});

// Tabs
api.post('/characters/:id/tabs', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const { name } = (req.body ?? {}) as { name?: string };
  const id = createTab(sheetId, String(name ?? 'Neuer Tab'), false);
  res.json({ id });
});

api.put('/characters/:id/tabs/reorder', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const order = Array.isArray(req.body?.order) ? (req.body.order as unknown[]).map(Number) : [];
  reorderTabs(sheetId, order);
  res.json({ ok: true });
});

api.put('/characters/:id/tabs/:tid', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const tid = Number(req.params.tid);
  if (!tabBelongsTo(tid, sheetId)) {
    res.status(404).json({ error: 'Tab nicht gefunden' });
    return;
  }
  const { name } = (req.body ?? {}) as { name?: string };
  if (name !== undefined) renameTab(tid, String(name));
  res.json({ ok: true });
});

api.delete('/characters/:id/tabs/:tid', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const tid = Number(req.params.tid);
  if (!tabBelongsTo(tid, sheetId)) {
    res.status(404).json({ error: 'Tab nicht gefunden' });
    return;
  }
  if (tabIsLocked(tid)) {
    res.status(400).json({ error: 'Pflicht-Tab kann nicht gelöscht werden' });
    return;
  }
  // Folgt eine Form diesem Reiter, behält sie vorher eine Kopie als eigenen Reiter.
  releaseTabFollowers(tid);
  deleteTab(tid);
  res.json({ ok: true });
});

// Sektionen (innerhalb eines Tabs)
api.post('/characters/:id/sections', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const { tabId, name, type, columns } = (req.body ?? {}) as { tabId?: number; name?: string; type?: string; columns?: unknown };
  if (!tabId || !tabBelongsTo(Number(tabId), sheetId)) {
    res.status(400).json({ error: 'Tab nicht gefunden' });
    return;
  }
  // Folgt dieser Reiter dem der Grundform, entsteht die Sektion dort (geteilt in beide Richtungen).
  const target = resolveTabTarget(Number(tabId)) ?? { ownerId: sheetId, tabId: Number(tabId) };
  const id = createDynSection(target.ownerId, target.tabId, String(name ?? 'Neue Sektion'), type === 'notes' ? 'notes' : 'table', normalizeColumns(columns));
  res.json({ id });
});

api.put('/characters/:id/sections/reorder', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const order = Array.isArray(req.body?.order) ? (req.body.order as unknown[]).map(Number) : [];
  reorderDynSections(sheetId, order);
  res.json({ ok: true });
});

api.put('/characters/:id/sections/:sid', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const sid = Number(req.params.sid);
  if (!sectionBelongsTo(sid, sheetId)) {
    res.status(404).json({ error: 'Sektion nicht gefunden' });
    return;
  }
  const body = (req.body ?? {}) as { name?: string; columns?: unknown; basis?: unknown; visible?: boolean };
  const patch: { name?: string; columns?: ReturnType<typeof normalizeColumns>; visible?: boolean } = {};
  if (body.name !== undefined) patch.name = String(body.name);
  // `basis`: the columns the sender started from, so only their change is applied.
  if (body.columns !== undefined) patch.columns = normalizeColumns(body.basis === undefined ? body.columns : abgleichen<unknown>(body.basis, body.columns, loadDynSection(sid)?.columns ?? []));
  if (body.visible !== undefined) patch.visible = !!body.visible;
  updateDynSection(sid, patch);
  res.json({ wert: loadDynSection(sid)?.columns ?? [] });
});

api.delete('/characters/:id/sections/:sid', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const sid = Number(req.params.sid);
  if (!sectionBelongsTo(sid, sheetId)) {
    res.status(404).json({ error: 'Sektion nicht gefunden' });
    return;
  }
  deleteDynSection(sid);
  res.json({ ok: true });
});

api.put('/characters/:id/sections/:sid/rows', requireAuth, (req, res) => {
  const char = editableChar(req, res);
  if (!char) return;
  const sheetId = sheetOr400(req, res, char);
  if (sheetId === null) return;
  const sid = Number(req.params.sid);
  if (!sectionBelongsTo(sid, sheetId)) {
    res.status(404).json({ error: 'Sektion nicht gefunden' });
    return;
  }
  speichereZeilen(sid, req, res);
});

// Zuordnung eines Charakters (Name/Besitzer/Gruppe) — Verwaltungssache, kein
// Blick in den Bogen. Darum Spielleitung ODER Verwaltung.
api.put('/characters/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char) {
    res.status(404).json({ error: 'Charakter nicht gefunden' });
    return;
  }
  const { name, ownerUserId, groupId } = (req.body ?? {}) as { name?: string; ownerUserId?: number; groupId?: number };
  const nextGroup = groupId ?? char.group_id;
  // Weist die Verwaltung/Spielleitung direkt eine Gruppe zu, ist eine etwaige
  // offene Anfrage damit erledigt — sonst bliebe der Charakter in „Offene
  // Anfragen" hängen, obwohl er schon in einer Gruppe steckt.
  const clearRequest = nextGroup != null;
  db.prepare(
    `UPDATE characters SET name = ?, owner_user_id = ?, group_id = ?${clearRequest ? ', requested_group_id = NULL, requested_at = NULL' : ''} WHERE id = ?`,
  ).run(name ?? char.name, ownerUserId ?? char.owner_user_id, nextGroup, char.id);
  syncCompanionUsers(char.id);
  res.json({ ok: true });
});

api.delete('/characters/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (deleteCompanion(id)) {
    res.json({ ok: true });
    return;
  }
  // Begleiter verschwinden nicht mit ihrem Besitzer: sie gehen an die Spielleitung.
  const gm = req.user!.isGm
    ? req.user!.id
    : ((db.prepare('SELECT id FROM users WHERE is_gm = 1 ORDER BY id LIMIT 1').get() as { id: number } | undefined)?.id ?? req.user!.id);
  handCompanionsToGm(id, gm);
  // Weitere Formen sind eigene characters-Zeilen und hängen nicht per Kaskade an
  // der Grundform; sie müssen mit, bevor die Grundform fällt.
  deleteAllForms(id);
  db.prepare('DELETE FROM characters WHERE id = ?').run(id);
  // Bilder liegen in einer ZWEITEN Datei (helden-assets.db), und SQLite kann
  // nicht über Dateigrenzen kaskadieren — der Haken muss von Hand gesetzt sein.
  // Betrifft inzwischen das Porträt; ein wöchentlicher Durchlauf fängt zusätzlich
  // ab, was hier durchrutscht.
  loescheAssetsFuer('character', id);
  // Gegenstände hängen seit den Shared Inventories nicht mehr per DB-Kaskade an character_id — dieselbe
  // manuelle Lücke wie bei den Assets oben, nur innerhalb derselben Datei.
  loescheItemsFuer('character', id);
  // Geldbeutel hängen seit der Gruppenkasse ebenfalls nicht mehr per
  // DB-Kaskade an character_id — dieselbe manuelle Lücke.
  loeschePouchenFuer('character', id);
  res.json({ ok: true });
});

// --- Verwaltung (nur Spielleiter) ---

// Anzahl verbleibender Admins — Grundlage für die „letzter Admin"-Sperre, die
// verhindert, dass sich die Verwaltung selbst aussperrt.
function adminCount(): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1').get() as { n: number }).n;
}

// Liste dürfen Spielleitung UND Verwaltung sehen (Onboarding bzw. Kontenpflege).
// Die Rollen-Flags reisen mit, damit die Oberfläche die passenden Bedienelemente
// zeigt; das sind reine Konto-Metadaten, keine Charakterdaten.
api.get('/admin/users', requireAuth, requireGmOrAdmin, (_req, res) => {
  res.json(
    db.prepare('SELECT id, username, display_name AS displayName, is_gm AS isGm, is_admin AS isAdmin FROM users ORDER BY username').all(),
  );
});

api.post('/admin/users', requireAuth, requireGmOrAdmin, (req, res) => {
  const { username, password, displayName, isGm, isAdmin } = (req.body ?? {}) as {
    username?: string;
    password?: string;
    displayName?: string;
    isGm?: boolean;
    isAdmin?: boolean;
  };
  if (!username || !password) {
    res.status(400).json({ error: 'Benutzername und Passwort erforderlich' });
    return;
  }
  // Rollen darf nur die Verwaltung vergeben. Eine Spielleitung ohne Admin-Rolle
  // legt ausschließlich einfache Spieler an — Flags aus dem Body werden ignoriert.
  const gm = req.user!.isAdmin ? !!isGm : false;
  const admin = req.user!.isAdmin ? !!isAdmin : false;
  try {
    const r = db
      .prepare('INSERT INTO users (username, password_hash, display_name, is_gm, is_admin) VALUES (?, ?, ?, ?, ?)')
      .run(username, hashPassword(password), displayName ?? username, gm ? 1 : 0, admin ? 1 : 0);
    merkeNeuigkeitenGesehen(Number(r.lastInsertRowid));
    res.json({ id: r.lastInsertRowid });
  } catch {
    res.status(400).json({ error: 'Benutzername bereits vergeben' });
  }
});

api.put('/admin/users/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { password, displayName, isGm, isAdmin } = (req.body ?? {}) as {
    password?: string;
    displayName?: string;
    isGm?: boolean;
    isAdmin?: boolean;
  };
  const target = db.prepare('SELECT id, is_gm AS isGm, is_admin AS isAdmin FROM users WHERE id = ?').get(id) as
    | { id: number; isGm: number; isAdmin: number }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Benutzer nicht gefunden' });
    return;
  }

  // Eine Spielleitung ohne Admin-Rolle darf nur EINFACHE Spieler betreuen
  // (Anzeigename/Passwort) und keinerlei Rollen ändern.
  if (!req.user!.isAdmin) {
    if (target.isGm || target.isAdmin) {
      res.status(403).json({ error: 'Nur die Verwaltung darf Spielleitungs-/Verwaltungskonten ändern' });
      return;
    }
    if (isGm !== undefined || isAdmin !== undefined) {
      res.status(403).json({ error: 'Rollen darf nur die Verwaltung vergeben' });
      return;
    }
    if (displayName !== undefined) db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, id);
    if (password) db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
    invalidateSessionCache();
    res.json({ ok: true });
    return;
  }

  // Verwaltung: darf alles — aber dem letzten Admin nicht die Admin-Rolle nehmen.
  if (isAdmin === false && target.isAdmin && adminCount() <= 1) {
    res.status(400).json({ error: 'Der letzte Admin kann seine Verwaltungsrolle nicht abgeben' });
    return;
  }
  if (displayName !== undefined) db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, id);
  if (isGm !== undefined) db.prepare('UPDATE users SET is_gm = ? WHERE id = ?').run(isGm ? 1 : 0, id);
  if (isAdmin !== undefined) db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(isAdmin ? 1 : 0, id);
  if (password) db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
  invalidateSessionCache();
  res.json({ ok: true });
});

// Konten löschen darf nur die Verwaltung. Drei Sicherungen: nicht sich selbst,
// nicht den letzten Admin, und nicht solange der Nutzer noch Charaktere besitzt
// (die müssten sonst verwaisen — höchstrangige Regel: kein stiller Datenverlust).
api.delete('/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user!.id) {
    res.status(400).json({ error: 'Das eigene Konto kann nicht gelöscht werden' });
    return;
  }
  const target = db.prepare('SELECT id, is_admin AS isAdmin FROM users WHERE id = ?').get(id) as
    | { id: number; isAdmin: number }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Benutzer nicht gefunden' });
    return;
  }
  if (target.isAdmin && adminCount() <= 1) {
    res.status(400).json({ error: 'Der letzte Admin kann nicht gelöscht werden' });
    return;
  }
  const owned = db.prepare(`SELECT COUNT(*) AS n FROM characters WHERE owner_user_id = ? AND ${NOT_A_SUB_SHEET()}`).get(id) as { n: number };
  if (owned.n > 0) {
    res.status(400).json({ error: 'Benutzer besitzt noch Charaktere' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  invalidateSessionCache(); // cascades to sessions
  // SQLite kennt kein CASCADE über Datenbankgrenzen: der eigene
  // Benachrichtigungston liegt in helden-assets.db und muss hier von Hand
  // mitgelöscht werden. Der wöchentliche Kehrbesen (assets/sweep.ts) ist das
  // Netz darunter, nicht der Mechanismus.
  loescheAssetsFuer('user', id);
  res.json({ ok: true });
});

// is_temp = 0: Event-Gruppen haben ihre eigene Verwaltung (/admin/temp-groups).
api.get('/admin/groups', requireAuth, requireGmOrAdmin, (_req, res) => {
  const groups = db.prepare('SELECT * FROM groups WHERE is_temp = 0 ORDER BY name').all() as { id: number; name: string }[];
  res.json(groups);
});

api.post('/admin/groups', requireAuth, requireGmOrAdmin, (req, res) => {
  const { name } = (req.body ?? {}) as { name?: string };
  if (!name) {
    res.status(400).json({ error: 'Name erforderlich' });
    return;
  }
  const r = db.prepare('INSERT INTO groups (name) VALUES (?)').run(name);
  const id = Number(r.lastInsertRowid);
  instantiateGroupTabs(id);
  seedItemCategoriesForOwner('group', id);
  res.json({ id });
});

api.put('/admin/groups/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { name } = (req.body ?? {}) as { name?: string };
  if (name) db.prepare('UPDATE groups SET name = ? WHERE id = ? AND is_temp = 0').run(name, id);
  res.json({ ok: true });
});

api.delete('/admin/groups/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const chars = db.prepare('SELECT COUNT(*) AS n FROM characters WHERE group_id = ?').get(id) as { n: number };
  if (chars.n > 0) {
    res.status(400).json({ error: 'Gruppe enthält noch Charaktere' });
    return;
  }
  // Board-Ids VOR dem Löschen holen: ON DELETE CASCADE räumt boards/
  // board_images innerhalb von helden.db weg, aber deren Bild-Bytes liegen
  // in helden-assets.db — dieselbe Zweite-Datei-Lücke wie beim Gruppenporträt
  // gleich darunter, siehe die owner_type-Kommentare in assets/store.ts.
  // ALLE Szenen, nicht nur die aktive, sonst bleiben die Bilder der übrigen liegen.
  const boardIds = listBoardsForGroup(id).map((b) => b.id);
  // Haus-Galerien: group_houses fällt per Kaskade, die Bilder liegen aber in
  // helden-assets.db — Ids VOR dem Löschen holen.
  const houseIds = Object.values(loadHouseIds(id));
  db.prepare('DELETE FROM groups WHERE id = ? AND is_temp = 0').run(id);
  for (const houseId of houseIds) loescheAssetsFuer('house', houseId);
  // Gruppenporträt liegt in helden-assets.db — dieselbe Zweite-Datei-Lücke wie
  // beim Charakter (siehe dort), muss also von Hand geschlossen werden.
  loescheAssetsFuer('group', id);
  for (const boardId of boardIds) loescheAssetsFuer('board', boardId);
  // Gruppen-Inventar (Shared Inventories)
  // hängt per owner_type/owner_id, nicht per DB-Kaskade — „enthält noch
  // Charaktere" oben schließt Items nicht mit ein, die Prüfung gilt nur
  // Charakteren, also muss dieser Aufruf hier stehen statt sich auf die
  // CASCADE zu verlassen.
  loescheItemsFuer('group', id);
  // Gruppenkasse hängt ebenfalls per owner_type/owner_id, gleiche Lücke.
  loeschePouchenFuer('group', id);
  res.json({ ok: true });
});

// --- Temporäre/Event-Gruppen (GM-only end-to-end, siehe TODO.md) ---
// Bewusst requireGm statt requireGmOrAdmin wie bei den festen Gruppen: die
// Verwaltung sieht/verwaltet feste Gruppen mit, Event-Gruppen bleiben Sache der
// Spielleitung. Mitgliedschaft ist additiv über Charakter-IDs, kein Ersatz für
// characters.group_id.

api.get('/admin/temp-groups', requireAuth, requireGm, (_req, res) => {
  const groups = db
    .prepare('SELECT id, name, created_by AS createdBy, created_at AS createdAt FROM groups WHERE is_temp = 1 ORDER BY created_at DESC')
    .all() as {
    id: number;
    name: string;
    createdBy: number;
    createdAt: number;
  }[];
  const members = db.prepare('SELECT temp_group_id, character_id FROM temp_group_members').all() as {
    temp_group_id: number;
    character_id: number;
  }[];
  res.json(
    groups.map((g) => ({
      ...g,
      memberCharacterIds: members.filter((m) => m.temp_group_id === g.id).map((m) => m.character_id),
    })),
  );
});

api.post('/admin/temp-groups', requireAuth, requireGm, (req, res) => {
  const { name } = (req.body ?? {}) as { name?: string };
  if (!name) {
    res.status(400).json({ error: 'Name erforderlich' });
    return;
  }
  const r = db.prepare('INSERT INTO groups (name, is_temp, created_by, created_at) VALUES (?, 1, ?, ?)').run(name, req.user!.id, Date.now());
  res.json({ id: Number(r.lastInsertRowid) });
});

api.put('/admin/temp-groups/:id', requireAuth, requireGm, (req, res) => {
  const id = Number(req.params.id);
  const { name, memberCharacterIds } = (req.body ?? {}) as { name?: string; memberCharacterIds?: number[] };
  if (name) db.prepare("UPDATE groups SET name = ? WHERE id = ? AND is_temp = 1").run(name, id);
  if (Array.isArray(memberCharacterIds)) {
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM temp_group_members WHERE temp_group_id = ?').run(id);
      const stmt = db.prepare('INSERT INTO temp_group_members (temp_group_id, character_id) VALUES (?, ?)');
      for (const cid of memberCharacterIds) stmt.run(id, Number(cid));
    });
    tx();
  }
  res.json({ ok: true });
});

// Löschen ist immer erlaubt (anders als feste Gruppen): die Zuordnung ist
// additiv, ON DELETE CASCADE räumt temp_group_members UND group_feed auf
// (beide haben eine echte FK auf groups(id)) — keine Charakterdaten
// betroffen, daher kein „enthält noch Charaktere"-Schutz nötig.
api.delete('/admin/temp-groups/:id', requireAuth, requireGm, (req, res) => {
  const id = Number(req.params.id);
  // Same cross-database gap as the permanent-group delete above — an event
  // group can have its own board too (boards.group_id has no room-kind
  // filter, see the plan). Every scene, not just the active one.
  const boardIds = listBoardsForGroup(id).map((b) => b.id);
  db.prepare('DELETE FROM groups WHERE id = ? AND is_temp = 1').run(id);
  for (const boardId of boardIds) loescheAssetsFuer('board', boardId);
  res.json({ ok: true });
});

// Eigene GM-Übersicht der Event-Gruppe gibt es nicht mehr getrennt — /groups/:id/overview
// bedient inzwischen beide Gruppenarten, siehe dort.

// --- Kataloge bearbeiten (nur Spielleiter) ---

const CATALOGS = {
  talents: {
    table: 'talents_catalog',
    refTable: 'char_talents',
    refCol: 'talent_id',
    cols: ['kategorie', 'gruppe', 'name', 'probe', 'ableiten', 'skill100', 'sort'],
  },
  languages: {
    table: 'languages_catalog',
    refTable: 'char_languages',
    refCol: 'language_id',
    cols: ['kind', 'familie', 'name', 'komplexitaet', 'sort'],
  },
  tags: {
    table: 'tags_catalog',
    refTable: 'char_tags',
    refCol: 'tag_id',
    cols: ['name', 'sort'],
  },
  races: {
    table: 'races_catalog',
    // Kein Join-Table: ein Charakter hat höchstens eine Rasse, char_bio.rasseId
    // zeigt direkt auf races_catalog(id) — der generische "wird verwendet"-
    // Check unten funktioniert unverändert auch gegen eine echte Spalte.
    refTable: 'char_bio',
    refCol: 'rasseId',
    cols: ['gruppe', 'name', 'beschreibung', 'spezialisierung', 'talente', 'le', 'au', 'ae', 'mr', 'ak', 'gs', 'psyche', 'resilienz', 'notiz', 'sort'],
    // Boni/Basiswert sind nullbare Zahlen (leer = „keine Werte-Tabelle in der
    // Quelle"), anders als bei den übrigen Katalogen, die reine Textspalten sind.
    numCols: ['le', 'au', 'ae', 'mr', 'ak', 'gs', 'psyche', 'resilienz'],
  },
  specialEnergies: {
    table: 'special_energies_catalog',
    refTable: 'char_special_resources',
    refCol: 'catalog_id',
    // formula bleibt Text (evaluateEnergyFormula in shared/src/rules.ts parst
    // sie selbst) — leer = rein manueller Eintrag ohne Formel-Maximum.
    // regeneration/umrechnung sind reiner Freitext, keine App-Berechnung.
    cols: ['name', 'formula', 'beschreibung', 'regeneration', 'umrechnung', 'sort'],
  },
} as const;

function catalogDef(type: string) {
  return type in CATALOGS ? CATALOGS[type as keyof typeof CATALOGS] : null;
}

// sort ist immer eine Zahl (Reihenfolge), numCols (falls vorhanden) sind
// nullbare Zahlen (leer/undefined → NULL), alles andere bleibt Text.
function catalogValue(def: (typeof CATALOGS)[keyof typeof CATALOGS], col: string, raw: unknown): unknown {
  if (col === 'sort') return Number(raw) || 0;
  const numCols = 'numCols' in def ? (def.numCols as readonly string[]) : [];
  if (numCols.includes(col)) {
    if (raw === '' || raw === null || raw === undefined) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return String(raw ?? '');
}

api.post('/admin/catalogs/:type', requireAuth, requireGmOrAdmin, (req, res) => {
  const def = catalogDef(String(req.params.type));
  if (!def) {
    res.status(400).json({ error: 'Unbekannter Katalog' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (!body.name) {
    res.status(400).json({ error: 'Name erforderlich' });
    return;
  }
  const values = def.cols.map((c) => catalogValue(def, c, body[c]));
  const r = db
    .prepare(`INSERT INTO ${def.table} (${def.cols.join(', ')}) VALUES (${def.cols.map(() => '?').join(', ')})`)
    .run(...values);
  res.json({ id: r.lastInsertRowid });
});

api.put('/admin/catalogs/:type/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const def = catalogDef(String(req.params.type));
  if (!def) {
    res.status(400).json({ error: 'Unbekannter Katalog' });
    return;
  }
  const id = Number(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const cols = def.cols.filter((c) => c in body);
  if (cols.length === 0) {
    res.status(400).json({ error: 'Keine Felder' });
    return;
  }
  const values = cols.map((c) => catalogValue(def, c, body[c]));
  db.prepare(`UPDATE ${def.table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...values, id);
  res.json({ ok: true });
});

api.delete('/admin/catalogs/:type/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const def = catalogDef(String(req.params.type));
  if (!def) {
    res.status(400).json({ error: 'Unbekannter Katalog' });
    return;
  }
  const id = Number(req.params.id);
  const used = db.prepare(`SELECT COUNT(*) AS n FROM ${def.refTable} WHERE ${def.refCol} = ?`).get(id) as { n: number };
  if (used.n > 0) {
    res.status(400).json({ error: `Eintrag wird von ${used.n} Charakter(en) verwendet` });
    return;
  }
  db.prepare(`DELETE FROM ${def.table} WHERE id = ?`).run(id);
  res.json({ ok: true });
});

// Verteilt `sort` in großen, gleichmäßigen Schritten neu (aktuelle Reihenfolge
// bleibt erhalten). Fallback für "vor/nach diesem Eintrag einfügen" (Admin.tsx),
// wenn der Lückenwert (Mittelwert zweier Nachbarn) numerisch keine
// unterscheidbare Zahl mehr zwischen ihnen findet — praktisch nur nach sehr
// vielen Einfügungen an derselben Stelle.
api.post('/admin/catalogs/:type/renumber', requireAuth, requireGmOrAdmin, (req, res) => {
  const def = catalogDef(String(req.params.type));
  if (!def) {
    res.status(400).json({ error: 'Unbekannter Katalog' });
    return;
  }
  const rows = db.prepare(`SELECT id FROM ${def.table} ORDER BY sort, id`).all() as { id: number }[];
  const upd = db.prepare(`UPDATE ${def.table} SET sort = ? WHERE id = ?`);
  db.transaction(() => {
    rows.forEach((r, i) => upd.run((i + 1) * 100, r.id));
  })();
  res.json({ ok: true });
});

// Sprache↔Schrift-Verknüpfung (TODO.md "Link spoken languages to their writing
// system"): eine echte m:n-Beziehung (siehe language_scripts in db.ts), passt
// nicht ins generische CATALOGS-Muster oben (eine Tabelle, flache Zeilen) —
// daher eigene Routen. Kein "wird verwendet"-Löschschutz wie bei den Katalog-
// Zeilen selbst nötig: die Verknüpfung ist rein informativ, nichts hält eine
// Referenz darauf außer der Anzeige.
api.post('/admin/language-scripts', requireAuth, requireGmOrAdmin, (req, res) => {
  const { spracheId, schriftId } = (req.body ?? {}) as { spracheId?: unknown; schriftId?: unknown };
  const s = Number(spracheId);
  const c = Number(schriftId);
  if (!s || !c) {
    res.status(400).json({ error: 'spracheId und schriftId erforderlich' });
    return;
  }
  db.prepare('INSERT OR IGNORE INTO language_scripts (sprache_id, schrift_id) VALUES (?, ?)').run(s, c);
  res.json({ ok: true });
});

api.delete('/admin/language-scripts/:spracheId/:schriftId', requireAuth, requireGmOrAdmin, (req, res) => {
  db.prepare('DELETE FROM language_scripts WHERE sprache_id = ? AND schrift_id = ?').run(
    Number(req.params.spracheId),
    Number(req.params.schriftId),
  );
  res.json({ ok: true });
});

// Währungs-Katalog (Geld-Umbau): zweistufig (System → Münzsorten), passt nicht
// in das generische CATALOGS-Muster oben (eine Tabelle, flache Zeilen) — daher
// eigene Routen. Löschen ist blockiert, solange ein Geldbeutel/eine Münzzeile
// noch darauf verweist, gleiche Prüfung wie bei den übrigen Katalogen.
function currencySystemsList() {
  const systems = db.prepare('SELECT * FROM currency_systems ORDER BY sort').all() as { id: number }[];
  const denominations = db.prepare('SELECT * FROM currency_denominations ORDER BY sort').all() as {
    id: number;
    system_id: number;
  }[];
  return systems.map((s) => ({ ...s, denominations: denominations.filter((d) => d.system_id === s.id) }));
}

api.post('/admin/currency-systems', requireAuth, requireGmOrAdmin, (req, res) => {
  const { name, notiz, sort } = (req.body ?? {}) as { name?: unknown; notiz?: unknown; sort?: unknown };
  if (!name) {
    res.status(400).json({ error: 'Name erforderlich' });
    return;
  }
  const r = db
    .prepare('INSERT INTO currency_systems (name, notiz, sort) VALUES (?, ?, ?)')
    .run(String(name), String(notiz ?? ''), sort === undefined ? 9999 : Number(sort) || 0);
  res.json({ id: r.lastInsertRowid });
});

api.put('/admin/currency-systems/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const cols = ['name', 'notiz', 'sort'].filter((c) => c in body);
  if (cols.length === 0) {
    res.status(400).json({ error: 'Keine Felder' });
    return;
  }
  const values = cols.map((c) => (c === 'sort' ? Number(body[c]) || 0 : String(body[c] ?? '')));
  db.prepare(`UPDATE currency_systems SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...values, id);
  res.json({ ok: true });
});

// Gleiche Idee wie oben bei den generischen Katalogen, nur für die zwei
// Währungs-Tabellen (Systeme flach, Münzsorten je System).
api.post('/admin/currency-systems/renumber', requireAuth, requireGmOrAdmin, (_req, res) => {
  const rows = db.prepare('SELECT id FROM currency_systems ORDER BY sort, id').all() as { id: number }[];
  const upd = db.prepare('UPDATE currency_systems SET sort = ? WHERE id = ?');
  db.transaction(() => {
    rows.forEach((r, i) => upd.run((i + 1) * 100, r.id));
  })();
  res.json({ ok: true });
});

api.delete('/admin/currency-systems/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const used = db.prepare('SELECT COUNT(*) AS n FROM char_pouches WHERE system_id = ?').get(id) as { n: number };
  if (used.n > 0) {
    res.status(400).json({ error: `Wird von ${used.n} Geldbeutel(n) verwendet` });
    return;
  }
  db.prepare('DELETE FROM currency_systems WHERE id = ?').run(id);
  res.json({ ok: true });
});

api.post('/admin/currency-denominations', requireAuth, requireGmOrAdmin, (req, res) => {
  const { systemId, code, name, faktor, sort } = (req.body ?? {}) as {
    systemId?: unknown;
    code?: unknown;
    name?: unknown;
    faktor?: unknown;
    sort?: unknown;
  };
  const sysId = Number(systemId);
  if (!sysId || !code || !name) {
    res.status(400).json({ error: 'Währungssystem, Code und Name erforderlich' });
    return;
  }
  if (!db.prepare('SELECT 1 FROM currency_systems WHERE id = ?').get(sysId)) {
    res.status(400).json({ error: 'Unbekanntes Währungssystem' });
    return;
  }
  const r = db
    .prepare('INSERT INTO currency_denominations (system_id, code, name, faktor, sort) VALUES (?, ?, ?, ?, ?)')
    .run(sysId, String(code), String(name), Number(faktor) || 1, sort === undefined ? 9999 : Number(sort) || 0);
  res.json({ id: r.lastInsertRowid });
});

api.put('/admin/currency-denominations/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const cols = ['code', 'name', 'faktor', 'sort'].filter((c) => c in body);
  if (cols.length === 0) {
    res.status(400).json({ error: 'Keine Felder' });
    return;
  }
  const values = cols.map((c) => (c === 'faktor' || c === 'sort' ? Number(body[c]) || 0 : String(body[c] ?? '')));
  db.prepare(`UPDATE currency_denominations SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...values, id);
  res.json({ ok: true });
});

// Münzsorten sortieren nur innerhalb ihres eigenen Systems neu — die anderen
// Systeme sind von einer Lücken-Erschöpfung hier nicht betroffen.
api.post('/admin/currency-denominations/renumber', requireAuth, requireGmOrAdmin, (req, res) => {
  const { systemId } = (req.body ?? {}) as { systemId?: unknown };
  const sysId = Number(systemId);
  if (!sysId) {
    res.status(400).json({ error: 'Währungssystem erforderlich' });
    return;
  }
  const rows = db.prepare('SELECT id FROM currency_denominations WHERE system_id = ? ORDER BY sort, id').all(sysId) as { id: number }[];
  const upd = db.prepare('UPDATE currency_denominations SET sort = ? WHERE id = ?');
  db.transaction(() => {
    rows.forEach((r, i) => upd.run((i + 1) * 100, r.id));
  })();
  res.json({ ok: true });
});

api.delete('/admin/currency-denominations/:id', requireAuth, requireGmOrAdmin, (req, res) => {
  const id = Number(req.params.id);
  const used = db.prepare('SELECT COUNT(*) AS n FROM char_pouch_coins WHERE denomination_id = ?').get(id) as { n: number };
  if (used.n > 0) {
    res.status(400).json({ error: `Wird von ${used.n} Geldbeutel(n) verwendet` });
    return;
  }
  db.prepare('DELETE FROM currency_denominations WHERE id = ?').run(id);
  res.json({ ok: true });
});

// Offene Gruppen-Anfragen selbst angelegter Charaktere (requested_group_id
// gesetzt, aber noch keiner Gruppe zugeordnet). Spielleitung ODER Verwaltung
// sieht und bearbeitet sie; die Zahl speist das Navigations-Abzeichen.
api.get('/admin/requests', requireAuth, requireGmOrAdmin, (_req, res) => {
  const requests = db
    .prepare(
      `SELECT c.id AS characterId, c.name, c.owner_user_id AS ownerUserId, u.display_name AS ownerName,
              c.requested_group_id AS requestedGroupId, g.name AS requestedGroupName, c.requested_at AS requestedAt
       FROM characters c
       JOIN users u ON u.id = c.owner_user_id
       JOIN groups g ON g.id = c.requested_group_id
       WHERE c.group_id IS NULL AND c.requested_group_id IS NOT NULL
       ORDER BY c.requested_at`,
    )
    .all();
  res.json({ requests });
});

// Anfrage annehmen: Charakter der erbetenen Gruppe zuordnen, Anfrage löschen.
// Gruppenmitgliedschaft ist rein abgeleitet (isGroupMember), braucht also
// keinen eigenen Eintrag mehr.
api.post('/admin/requests/:id/approve', requireAuth, requireGmOrAdmin, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || char.group_id != null || char.requested_group_id == null) {
    res.status(404).json({ error: 'Keine offene Anfrage' });
    return;
  }
  const groupId = char.requested_group_id;
  if (!db.prepare('SELECT 1 FROM groups WHERE id = ? AND is_temp = 0').get(groupId)) {
    res.status(400).json({ error: 'Erbetene Gruppe existiert nicht mehr' });
    return;
  }
  db.prepare('UPDATE characters SET group_id = ?, requested_group_id = NULL, requested_at = NULL WHERE id = ?').run(groupId, char.id);
  res.json({ ok: true, groupId });
});

// Anfrage ablehnen: nur die Anfrage zurücksetzen. Der Charakter bleibt
// gruppenlos erhalten (kein Datenverlust); der Spieler kann neu anfragen.
api.post('/admin/requests/:id/reject', requireAuth, requireGmOrAdmin, (req, res) => {
  const char = getChar(Number(req.params.id));
  if (!char || char.group_id != null || char.requested_group_id == null) {
    res.status(404).json({ error: 'Keine offene Anfrage' });
    return;
  }
  db.prepare('UPDATE characters SET requested_group_id = NULL, requested_at = NULL WHERE id = ?').run(char.id);
  res.json({ ok: true });
});

// Charakterliste NUR als Verwaltungs-Metadaten (Name/Besitzer/Gruppe) für die
// „Kataloge & Nutzer"-Seite — kein Bogen-Inhalt. Spielleitung ODER Verwaltung.
// Bewusst getrennt von /overview (das die persönliche Charakter-Startseite
// bedient), damit ein reiner Admin dort weiter nur seine eigenen sieht.
api.get('/admin/characters', requireAuth, requireGmOrAdmin, (_req, res) => {
  res.json(db.prepare(`SELECT id, name, owner_user_id, group_id FROM characters WHERE ${NOT_A_SUB_SHEET()} ORDER BY name`).all());
});

api.post('/admin/characters', requireAuth, requireGmOrAdmin, (req, res) => {
  const { name, ownerUserId, groupId } = (req.body ?? {}) as { name?: string; ownerUserId?: number; groupId?: number };
  if (!name || !ownerUserId || !groupId) {
    res.status(400).json({ error: 'Name, Besitzer und Gruppe erforderlich' });
    return;
  }
  const r = db.prepare('INSERT INTO characters (name, owner_user_id, group_id) VALUES (?, ?, ?)').run(name, ownerUserId, groupId);
  const newId = Number(r.lastInsertRowid);
  initCharacterRows(newId);
  instantiateStandardSections(newId);
  res.json({ id: newId });
});

// Charakter aus einer exportierten JSON-Datei anlegen. Immer als neuer
// Charakter (nie überschreibend), Name mit Zusatz „(Imported)“. Nur Spielleiter.
api.post('/admin/characters/import', requireAuth, requireGmOrAdmin, (req, res) => {
  const { ownerUserId, groupId, payload } = (req.body ?? {}) as {
    ownerUserId?: number;
    groupId?: number;
    payload?: { schema?: string; name?: string; data?: unknown };
  };
  if (!ownerUserId || !groupId) {
    res.status(400).json({ error: 'Besitzer und Gruppe erforderlich' });
    return;
  }
  if (!payload || payload.schema !== 'helden-character' || !payload.data || typeof payload.data !== 'object') {
    res.status(400).json({ error: 'Keine gültige Charakter-Datei' });
    return;
  }
  const owner = db.prepare('SELECT 1 FROM users WHERE id = ?').get(Number(ownerUserId));
  const group = db.prepare('SELECT 1 FROM groups WHERE id = ? AND is_temp = 0').get(Number(groupId));
  if (!owner || !group) {
    res.status(400).json({ error: 'Besitzer oder Gruppe unbekannt' });
    return;
  }
  const baseName = String(payload.name ?? 'Charakter').trim() || 'Charakter';
  try {
    const newId = importFullCharacter(
      `${baseName} (Imported)`,
      Number(ownerUserId),
      Number(groupId),
      payload.data as Parameters<typeof importFullCharacter>[3],
    );
    res.json({ id: newId });
  } catch (e) {
    res.status(400).json({ error: `Import fehlgeschlagen: ${e instanceof Error ? e.message : e}` });
  }
});

// ————————————————————————————————————————————————————————————————
// Maintenance: roll out a new version from the web interface
// ————————————————————————————————————————————————————————————————
//
// requireAdmin, NOT requireGmOrAdmin like nearly every other /admin/ route.
// Putting a new build on the machine is operations, not game mastering. The
// note is here because an unexplained deviation gets "unified" sooner or later.
//
// What gets deployed appears nowhere below: the branch hangs off the name of
// the systemd unit on the server (dev → develop, prod → main). These routes can
// only say "now", never "what".

api.get('/admin/deploy/status', requireAuth, requireAdmin, (_req, res) => {
  // boot rides along on EVERY answer, not just on /api/health. That way the
  // waiting browser notices the restart on the new process's first status
  // reply, without having to observe a connection drop that a fast restart may
  // never give it a chance to see.
  res.json({ verfuegbar: deployVerfuegbar(), boot: BOOT_ID, status: leseDeployStatus() });
});

// Errors in somebody's browser: reported by the page itself
// (client/src/fehlerMelden.ts), read by admins in the Wartung tab. One bucket
// for everybody: a broken release crashes for all at once, and the first few
// reports already say everything. Beyond it the report is dropped, still
// answered with ok, since the page could do nothing about a refusal.
const fehlerEimer = createTokenBucket({ capacity: 30, refillPerSec: 0.2 });
api.post('/client-fehler', requireAuth, (req, res) => {
  if (fehlerEimer.take()) merkeClientFehler(req.body, req.user!.username, req.get('user-agent') ?? '');
  res.json({ ok: true });
});

api.get('/admin/client-fehler', requireAuth, requireAdmin, (_req, res) => {
  res.json(clientFehler());
});

api.delete('/admin/client-fehler', requireAuth, requireAdmin, (_req, res) => {
  leereClientFehler();
  res.json({ ok: true });
});

// The server's own backups and the check each one got when it was written
// (backup.ts). Read-only, admin only for the same reason as the deploy routes:
// this is operations. File names only, never the backup directory's path.
api.get('/admin/backups', requireAuth, requireAdmin, (_req, res) => {
  const antwort: SicherungsStatus = { reihen: sicherungsStatus() };
  res.json(antwort);
});

// The orphan image sweep (assets/sweep.ts): its last run, the quarantine, and
// the two things only an admin may decide. Both actions are logged with who
// asked, like the deploy: they lift a guard that exists to prevent data loss.
api.get('/admin/bilder-aufraeumen', requireAuth, requireAdmin, (_req, res) => {
  const antwort: BilderAufraeumStatus = aufraeumStatus();
  res.json(antwort);
});

// "These two files belong together" — after the pair check refused them.
// Runs the sweep right away, WITH the brake, so the answer shows what it did.
api.post('/admin/bilder-aufraeumen/paar', requireAuth, requireAdmin, (req, res) => {
  console.log(`[assets] Paar-Bestätigung angefordert von ${req.user!.username} (id ${req.user!.id})`);
  try {
    bestaetigePaar();
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Paar ließ sich nicht bestätigen' });
    return;
  }
  fegeVerwaisteBilder();
  const antwort: BilderAufraeumStatus = aufraeumStatus();
  res.json(antwort);
});

// One run past the brake. Still only into quarantine, never a final delete of
// anything that was not already past its quarantine period.
api.post('/admin/bilder-aufraeumen/ohne-bremse', requireAuth, requireAdmin, (req, res) => {
  console.log(`[assets] Aufräumen ohne Bremse angefordert von ${req.user!.username} (id ${req.user!.id})`);
  fegeVerwaisteBilder({ ohneBremse: true });
  const antwort: BilderAufraeumStatus = aufraeumStatus();
  res.json(antwort);
});

api.post('/admin/deploy', requireAuth, requireAdmin, (req, res) => {
  if (!deployVerfuegbar()) {
    res.status(501).json({ error: 'Auf dieser Instanz ist kein Ausrollen eingerichtet.' });
    return;
  }
  if (deployLaeuft()) {
    res.status(409).json({ error: 'Es läuft bereits ein Ausrollen. Bitte warte, bis es durch ist.' });
    return;
  }

  const user = req.user!;
  try {
    stossDeployAn(user);
  } catch (e) {
    res.status(500).json({ error: `Der Anstoß ließ sich nicht ablegen: ${e instanceof Error ? e.message : e}` });
    return;
  }

  // Audit trail. The request file itself is consumed by helden-deploy-trigger
  // and gone seconds later — the journal is what remains.
  console.log(`[deploy] angefordert von ${user.username} (id ${user.id})`);
  broadcastWartung(user.displayName);

  // 202, not 200: accepted, not done. This response could not report "done"
  // even in principle — the process writing it gets killed by the very thing it
  // is starting. The outcome arrives through /admin/deploy/status.
  res.status(202).json({ boot: BOOT_ID });
});
