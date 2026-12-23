// WebSocket infra for the group feed (chat + dice rolls). Scoped to this
// feature only — Group.tsx/GroupOverview.tsx stay on their existing polling.
import type http from 'node:http';
import type { IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type {
  BoardImage,
  BoardInitiative,
  BoardOverlay,
  BoardRoundTracker,
  BoardSceneSummary,
  BoardSettings,
  BoardToken,
  CellCoord,
  ClientToServerMessage,
  LabelOverlayData,
  MeasureOverlayData,
  ExpressionRollPayload,
  FeedEntry,
  GroupRollRequest,
  ProbeRollPayload,
  RollVisibility,
  ServerToClientMessage,
} from 'shared';
import type { RolledConfirmation } from 'shared';
import {
  ATTR_ROW_CODES,
  BOARD_COVER_BY_KEY,
  BOARD_STATUS_BY_KEY,
  MASTER_TABLE,
  WILD_MAGIC_TABLE,
  activeTurnOrder,
  cellKey,
  collectNames,
  evaluateProbeFormula,
  formulaToText,
  hatNxPraefix,
  NX_PRAEFIX_HINWEIS,
  mapNames,
  effektiverSchaden,
  effektiveRd,
  munitionsZusatz,
  schaerfeBonus,
  handRs,
  kombiniereFormeln,
  MAX_DICE_COUNT,
  overlayCell,
  parseCellKey,
  parseDiceExpression,
  parseRollFormula,
  parseTileValue,
  resolveExpressionRoll,
  resolveProbeRoll,
  tokenCells,
  TOKEN_ICON_BY_KEY,
  type AttrRowCode,
  type DiceExpression,
} from 'shared';
import { getSessionToken, userForToken } from './auth.js';
import { activeSheetId, displayName as formDisplayName, loadItems, loadList, loadNaturalArmor } from './characterData.js';
import { legeZurueck, setzeKosten, verbrauche, verrechneKosten } from './abzug.js';
import { verbraucheSchaerfe } from './schaerfe.js';
import { db } from './db.js';
import { performExpressionRoll, performProbeRoll, rollD20, rollSeed } from './dice.js';
import { computeProbeForCharacter, makeNameLookup, parseProbeSource, type NamedProbe } from './diceSource.js';
import {
  canEditFog as boardCanEditFog,
  canEditImages as boardCanEditImages,
  canEditTokens as boardCanEditTokens,
  canHighlightTiles as boardCanHighlightTiles,
  canLabel as boardCanLabel,
  canManageInitiative as boardCanManageInitiative,
  canManageScenes as boardCanManageScenes,
  canMeasure as boardCanMeasure,
  canMoveToken as boardCanMoveToken,
  canPaint as boardCanPaint,
} from './boardAccess.js';
import {
  type BoardImageRow,
  type BoardInitiativeRow,
  type BoardOverlayRow,
  type BoardRoundTrackerRow,
  type BoardRow,
  type BoardTokenRow,
  type BoardViewer,
  addInitiativeEntry as addBoardInitiativeEntry,
  advanceTurn as advanceBoardTurn,
  createImage as createBoardImage,
  createOverlay as createBoardOverlay,
  createRoundTracker as createBoardRoundTracker,
  createScene as createBoardScene,
  createToken as createBoardToken,
  countOverlaysByOwner as countBoardOverlaysByOwner,
  deleteImage as deleteBoardImage,
  deleteScene as deleteBoardScene,
  getBoardById,
  listBoardsForGroup,
  loadBoardSnapshot,
  redactSnapshotForViewer,
  renameScene as renameBoardScene,
  setActiveScene as setActiveBoardScene,
  deleteOverlay as deleteBoardOverlay,
  deleteRoundTracker as deleteBoardRoundTracker,
  deleteToken as deleteBoardToken,
  endCombat as endBoardCombat,
  fogSet,
  getImage as getBoardImage,
  getOrCreateBoard,
  getOverlay as getBoardOverlay,
  getToken as getBoardToken,
  getTokenByCharacter as getBoardTokenByCharacter,
  labelVisibleTo,
  loadInitiative as loadBoardInitiative,
  loadOverlays as loadBoardOverlays,
  loadRoundTrackers as loadBoardRoundTrackers,
  loadTokens as loadBoardTokens,
  moveToken as moveBoardToken,
  paintHighlights as paintBoardHighlights,
  paintTiles as paintBoardTiles,
  redactCells,
  redactImages,
  removeInitiativeEntry as removeBoardInitiativeEntry,
  setFog as setBoardFog,
  setInitiativeBasis as setBoardInitiativeBasis,
  setRoundTrackerCount as setBoardRoundTrackerCount,
  setTokenWounds as setBoardTokenWounds,
  startCombat as startBoardCombat,
  tokenVisibleTo,
  updateBoardSettings,
  updateImage as updateBoardImage,
  updateOverlay as updateBoardOverlay,
  updateToken as updateBoardToken,
  woundsVisibleTo,
} from './board.js';
import { ladeAsset, loescheAsset } from './assets/store.js';
import {
  createPendingRequest,
  getPendingRequest,
  pendingRequestsFor,
  removePendingRequest,
  removePendingRequestsForGroup,
} from './pendingRolls.js';
import {
  cancelGroupRollRequest,
  createGroupRollRequest,
  dropGroupMember,
  forceRevealGroup,
  getGroupRollRequest,
  groupRollRequestsFor,
  holdGroupResult,
  type HeldResult,
} from './groupRolls.js';
import {
  coopPoolsFor,
  createCoopPool,
  getCoopPool,
  joinCoopPool,
  leaveCoopPool,
  removeCoopPool,
} from './coopPools.js';
import { isRoomMember } from './routes.js';
import { liveUpgrade } from './live/hub.js';
import { meldeCharakter } from './live/themen.js';
import {
  canSeeFeedEntry,
  fuerBetrachter,
  insertFeedMessage,
  insertFeedRoll,
  loadFeedEntry,
  updateFeedRoll,
  writeFeedRoll,
  type FeedAuthor,
} from './feed.js';
import { createTokenBucket, type TokenBucket } from './rateLimit.js';

interface SocketMeta {
  userId: number;
  isGm: boolean;
  displayName: string;
  groupId: number;
  rateLimit: TokenBucket;
}

// Burst up to 20 chat/roll messages, refilling at 5/s after — generous for
// normal play (nobody rolls or types that fast by hand) while capping a
// stuck macro or reconnect loop from flooding the permanently-stored feed.
function createMessageRateLimit(): TokenBucket {
  return createTokenBucket({ capacity: 20, refillPerSec: 5 });
}

// Keyed by user, not by connection: a plain per-socket bucket would refill
// to a full burst on every reconnect, which is exactly the "reconnect loop"
// case the limiter is meant to guard against. Small, bounded by distinct
// users of this self-hosted app — never cleaned up, same tradeoff as `rooms`.
const userRateLimits = new Map<number, TokenBucket>();
function rateLimitFor(userId: number): TokenBucket {
  let bucket = userRateLimits.get(userId);
  if (!bucket) {
    bucket = createMessageRateLimit();
    userRateLimits.set(userId, bucket);
  }
  return bucket;
}

// Rate-limited by default; nothing is currently exempt. Explicit opt-out
// list instead of an allow-list match on msg.type, so a future message type
// can't silently skip the limiter just because it doesn't start with 'roll.'.
const RATE_LIMIT_EXEMPT: ReadonlySet<ClientToServerMessage['type']> = new Set();

const rooms = new Map<number, Set<WebSocket>>();
const socketMeta = new WeakMap<WebSocket, SocketMeta>();

// Wann ein Nutzer zuletzt aus einem Raum verschwand (seine letzte Socket dort
// schloss) — Grundlage für die „X ist beigetreten"-Ansage: kommt dieselbe
// Person innerhalb von RECONNECT_GRACE_MS zurück, war das vermutlich nur ein
// WLAN-Ruckler/Reconnect, keine echte Rückkehr, und bleibt still. Klein und
// an distinct (groupId, userId)-Paare gebunden — nie aufgeräumt, derselbe
// Kompromiss wie bei userRateLimits oben.
const lastLeftRoom = new Map<string, number>();
const RECONNECT_GRACE_MS = 60_000;
function leftKey(groupId: number, userId: number): string {
  return `${groupId}:${userId}`;
}

// When a „großer Wurf" („/i") was last announced in a group.
//
// The cooldown is per GROUP, not per user: the limit being expressed is "one
// cinematic per screen", and every Spielleiter of a group shares those screens.
// The token bucket above is the guard against flooding and is sufficient for
// that; it is not a guard against nonsense, and five performances a second
// would be a strobe light. Small and bounded by the number of groups, never
// cleaned up — the same compromise as rooms and userRateLimits.
//
// It has to clear a whole performance, not merely be "a while": the client that
// is slowest to finish is the one bounded by SAFETY_TIMEOUT_MS (14 s), and a
// second announcement arriving before that would cut the first one short on
// exactly the screen that was already struggling with it.
const IMPORTANT_COOLDOWN_MS = 15_000;
const lastImportantRoll = new Map<number, number>();

function grosserWurfErlaubt(groupId: number): boolean {
  const zuletzt = lastImportantRoll.get(groupId);
  return zuletzt === undefined || Date.now() - zuletzt >= IMPORTANT_COOLDOWN_MS;
}

/** Whether any cell this token occupies is in `cellSet` — used by the fog-reveal/-hide sweep below. */
function tokenCellsIntersect(token: BoardTokenRow, cellSet: ReadonlySet<string>): boolean {
  return tokenCells(token).some((c) => cellSet.has(cellKey(c.x, c.y)));
}

/** `viewer` decides `wounds` (woundsVisibleTo) — every other field is public to whoever can already see the token at all. */
function toWireToken(row: BoardTokenRow, viewer: BoardViewer): BoardToken {
  return {
    id: row.id,
    boardId: row.boardId,
    kind: row.kind === 'character' ? 'character' : 'marker',
    characterId: row.characterId,
    ownerUserId: row.ownerUserId,
    name: row.name,
    color: row.color,
    icon: row.icon,
    iconAsset: row.iconAsset,
    x: row.x,
    y: row.y,
    size: row.size,
    radius: row.radius,
    radiusColor: row.radiusColor,
    rotation: row.rotation,
    hidden: row.hidden,
    statuses: row.statuses,
    cover: row.cover,
    portrait: row.portrait,
    tokenImage: row.tokenImage,
    wounds: woundsVisibleTo(row, viewer),
    sort: row.sort,
  };
}

// `data` is trusted here — it only ever reaches board_overlays through
// createBoardOverlay/updateBoardOverlay above, both of which already build
// it from validated fields, never from an unchecked client payload.
function toWireOverlay(row: BoardOverlayRow): BoardOverlay {
  if (row.kind === 'measure') {
    return { id: row.id, boardId: row.boardId, kind: 'measure', data: row.data as MeasureOverlayData, hidden: row.hidden, ownerUserId: row.ownerUserId };
  }
  return { id: row.id, boardId: row.boardId, kind: 'label', data: row.data as LabelOverlayData, hidden: row.hidden, ownerUserId: row.ownerUserId };
}

/** "Limit active measure shapes per player" in TODO.md — one global cap across all shape kinds, GM exempt. */
const MEASURE_OVERLAY_CAP = 3;

function toWireImage(row: BoardImageRow): BoardImage {
  return {
    id: row.id,
    boardId: row.boardId,
    assetSlug: row.assetSlug,
    modus: row.modus,
    x: row.x,
    y: row.y,
    w: row.w,
    h: row.h,
    rotation: row.rotation,
    opacity: row.opacity,
    z: row.z,
    hidden: row.hidden,
  };
}

function toWireBoard(row: BoardRow): BoardSettings {
  return {
    id: row.id,
    groupId: row.groupId,
    name: row.name,
    cols: row.cols,
    rows: row.rows,
    seed: row.seed,
    permTiles: row.permTiles as 'gm' | 'all',
    permLabels: row.permLabels as 'gm' | 'all',
    permTokens: row.permTokens as 'gm' | 'all',
    permImages: row.permImages as 'gm' | 'all',
    permMove: row.permMove as 'gm' | 'all',
    permPlans: row.permPlans as 'gm' | 'all',
    planMapId: row.planMapId,
    round: row.round,
    turnIndex: row.turnIndex,
    rev: row.rev,
  };
}

function sceneSummaries(groupId: number): BoardSceneSummary[] {
  return listBoardsForGroup(groupId).map((b) => ({ id: b.id, name: b.name, cols: b.cols, rows: b.rows }));
}

/**
 * The room's now-active scene, in full, to everyone. Loaded once, redacted per
 * viewer exactly like the REST snapshot (fog, hidden tokens/images, wounds),
 * plus that viewer's OWN round trackers of this scene.
 */
export function broadcastScene(groupId: number): void {
  const full = loadBoardSnapshot(groupId);
  const fog = [...fogSet(full.board)];
  broadcastBuilt(groupId, (viewer) => {
    const s = redactSnapshotForViewer(full, viewer);
    return {
      type: 'board.scene.switched',
      snapshot: {
        board: toWireBoard(s.board),
        tokens: s.tokens.map((t) => toWireToken(t, viewer)),
        tiles: JSON.parse(s.board.tilesJson || '{}') as Record<string, string>,
        highlights: JSON.parse(s.board.highlightsJson || '{}') as Record<string, string>,
        overlays: s.overlays.map(toWireOverlay),
        fog,
        initiative: s.initiative.map(toWireInitiative),
        images: s.images.map(toWireImage),
        roundTrackers: loadBoardRoundTrackers(s.board.id, viewer.userId).map(toWireRoundTracker),
      },
    };
  });
}

/** No creatorUserId on the wire — a client only ever receives its OWN trackers (see BoardRoundTracker's doc comment). */
function toWireRoundTracker(row: BoardRoundTrackerRow): BoardRoundTracker {
  return { id: row.id, boardId: row.boardId, label: row.label, currentCount: row.currentCount };
}

function toWireInitiative(row: BoardInitiativeRow): BoardInitiative {
  return {
    id: row.id,
    boardId: row.boardId,
    tokenId: row.tokenId,
    iniBasis: row.iniBasis,
    value: row.value,
    activeThisRound: row.activeThisRound,
    roundOrder: row.roundOrder,
    rolledThisRound: row.rolledThisRound,
    deathCountdown: row.deathCountdown,
  };
}

/**
 * Full roster + round/turnIndex, per viewer, in one broadcast — same "whole
 * state, not a delta" shape as board.settings.updated (the list is always
 * short, and every initiative mutation touches at least one of the three
 * anyway). An entry for a token the viewer can't currently see (hidden, or
 * under fog) is left out, same guarantee as the token itself — see
 * redactSnapshotForViewer's matching filter for the REST snapshot. Reloads
 * the board row itself rather than trusting a caller-held one — some
 * mutations (e.g. removeInitiativeEntry clamping turn_index) change it
 * without the caller's copy knowing.
 */
function broadcastInitiative(groupId: number, boardId: number): void {
  const board = getOrCreateBoard(groupId);
  const entries = loadBoardInitiative(boardId);
  const tokensById = new Map(loadBoardTokens(board.id).map((t) => [t.id, t]));
  const fog = fogSet(board);
  broadcastBuilt(groupId, (v) => ({
    type: 'board.initiative.updated',
    round: board.round,
    turnIndex: board.turnIndex,
    entries: entries
      .filter((e) => {
        const token = tokensById.get(e.tokenId);
        return !!token && tokenVisibleTo(token, fog, v);
      })
      .map(toWireInitiative),
  }));
}

/**
 * A single user's own round trackers, whole-list-replace — sent ONLY to
 * their own connections (sendToUserInGroup), never broadcast, since the
 * table has no shared/GM visibility at all (see BoardRoundTracker's doc
 * comment). Used both after that user's own create/setCount/delete, and
 * from board.turn.next below for every connected owner at once when a round
 * wrap silently decremented everybody's trackers server-side.
 */
function broadcastRoundTrackersToUser(groupId: number, boardId: number, userId: number): void {
  const trackers = loadBoardRoundTrackers(boardId, userId).map(toWireRoundTracker);
  sendToUserInGroup(groupId, userId, { type: 'board.roundTracker.updated', trackers });
}

// Every field checked for a non-finite coordinate — a hand-crafted WS message
// could otherwise plant garbage. Returns null for anything that doesn't match
// one of the four known shapes rather than rejecting the whole message
// elsewhere, same tolerance style as parseTileValue. Deliberately NOT clamped
// to the board's cols/rows (unlike an earlier version of this function) — a
// measure shape is content, exactly like a token or image, and grid bounds
// only govern grid-lines/fog/paint/cell-snapping, never where content may
// exist (see the "Bigger, GM-configurable drawing area" plan).
function measurePoint(raw: unknown): CellCoord | null {
  const p = raw as Record<string, unknown> | null;
  if (!p) return null;
  const x = Number(p.x);
  const y = Number(p.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}
// Optional, per-shape, never required — unset means the plain default look.
// Same tolerant style as the rest of this validator: silently drop what
// doesn't look right rather than rejecting the whole message over it.
// Returns BOTH keys always, even as `undefined` — `updateOverlay()` (board.ts)
// shallow-merges the returned data onto the existing row (`{...existing,
// ...patch}`), so a key that's simply ABSENT here would leave a stale
// label/color from a previous edit in place forever. An explicit `undefined`
// property still overwrites in the spread (and JSON.stringify then drops it,
// same as never having been set) — that's the only way "clear the label
// field" can ever take effect.
function measureLabelColor(d: Record<string, unknown>): { label: string | undefined; color: string | undefined } {
  const label = typeof d.label === 'string' && d.label.trim() !== '' ? d.label.slice(0, 60).trim() : undefined;
  const color = typeof d.color === 'string' && parseTileValue(d.color)?.kind === 'color' ? d.color : undefined;
  return { label, color };
}
function validateMeasureData(raw: unknown): MeasureOverlayData | null {
  const d = raw as Record<string, unknown> | null;
  if (!d || typeof d.kind !== 'string') return null;
  const extra = measureLabelColor(d);
  if (d.kind === 'ruler' || d.kind === 'trail' || d.kind === 'rectangle') {
    const from = measurePoint(d.from);
    const to = measurePoint(d.to);
    if (!from || !to) return null;
    return { kind: d.kind, from, to, ...extra };
  }
  if (d.kind === 'circle') {
    const origin = measurePoint(d.origin);
    const radius = Number(d.radius);
    if (!origin || !Number.isFinite(radius)) return null;
    return { kind: 'circle', origin, radius: Math.min(50, Math.max(0, radius)), ...extra };
  }
  if (d.kind === 'cone') {
    const origin = measurePoint(d.origin);
    const angle = Number(d.angle);
    const length = Number(d.length);
    // Per-shape opening angle, not a fixed constant — clamped to a sane
    // wedge range (a 0° cone is a ruler, >180° stops reading as a cone).
    const spread = Number(d.spread);
    if (!origin || !Number.isFinite(angle) || !Number.isFinite(length) || !Number.isFinite(spread)) return null;
    return {
      kind: 'cone',
      origin,
      angle: ((angle % 360) + 360) % 360,
      length: Math.min(50, Math.max(0, length)),
      spread: Math.min(180, Math.max(1, spread)),
      ...extra,
    };
  }
  return null;
}

function send(ws: WebSocket, msg: ServerToClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(groupId: number, entry: FeedEntry, type: 'feed.append' | 'feed.update'): void {
  const room = rooms.get(groupId);
  if (!room) return;
  for (const ws of room) {
    const meta = socketMeta.get(ws);
    if (!meta) continue;
    if (!canSeeFeedEntry(entry, { userId: meta.userId })) continue;
    send(ws, { type, entry: fuerBetrachter(entry, meta) } as ServerToClientMessage);
  }
}

/**
 * A board image created over REST (house gallery -> table) instead of the
 * board.image.create message: same per-viewer redaction, so a GM-hidden image
 * reaches only the GM's socket.
 */
export function broadcastBoardImageCreated(groupId: number, image: BoardImageRow): void {
  broadcastBuilt(groupId, (v) => (redactImages([image], v).length > 0 ? { type: 'board.image.created', image: toWireImage(image) } : null));
}

export function broadcastToGroup(groupId: number, entry: FeedEntry): void {
  broadcast(groupId, entry, 'feed.append');
}

/** Geänderter Bestandseintrag (nachgereichte Bestätigung) statt neuer Zeile. */
export function broadcastUpdateToGroup(groupId: number, entry: FeedEntry): void {
  broadcast(groupId, entry, 'feed.update');
}

/** Gezielt an einen Nutzer in dieser Gruppe (er kann mehrere Tabs offen haben). */
function sendToUserInGroup(groupId: number, userId: number, msg: ServerToClientMessage): void {
  const room = rooms.get(groupId);
  if (!room) return;
  for (const ws of room) {
    if (socketMeta.get(ws)?.userId === userId) send(ws, msg);
  }
}

/**
 * An JEDEN in der Gruppe, ungefiltert — anders als broadcast()/broadcastToGroup()
 * kennt eine Kooperationsprobe-Pool-Nachricht keine Feed-Sichtbarkeitsregeln
 * (canSeeFeedEntry): der ganze Witz eines offenen, selbstbedienten Pools ist,
 * dass alle ihn sehen und beitreten können.
 *
 * The „großer Wurf" (roll.important) takes the same route, and it is safe for
 * the same reason: its entry always carries visibility 'public' (see
 * roll.expr.important), so canSeeFeedEntry would be a no-op there anyway.
 * Should „/i" ever gain a non-public variant, this sentence is the tripwire —
 * the roll would then have to go through broadcast() instead.
 */
function broadcastUngefiltert(groupId: number, msg: ServerToClientMessage): void {
  const room = rooms.get(groupId);
  if (!room) return;
  for (const ws of room) send(ws, msg);
}

/** The active scene's settings to the room (e.g. its place plan link changed over REST). */
export function broadcastBoardSettings(groupId: number): void {
  broadcastUngefiltert(groupId, { type: 'board.settings.updated', board: toWireBoard(getOrCreateBoard(groupId)) });
}

/**
 * Per-viewer broadcast — `build` runs once per connected socket and decides
 * what (if anything) THAT viewer gets; returning null sends nothing. This is
 * the fog/hidden-token counterpart to broadcastUngefiltert() above: every
 * board.* case that can carry redactable content (tiles, tokens, labels)
 * goes through this instead, consulting the pure redaction helpers in
 * board.ts (fogSet/tokenVisibleTo/labelVisibleTo/redactCells) inside its
 * builder. See "Realtime design" in the plan.
 */
function broadcastBuilt(groupId: number, build: (viewer: BoardViewer) => ServerToClientMessage | null): void {
  const room = rooms.get(groupId);
  if (!room) return;
  for (const ws of room) {
    const meta = socketMeta.get(ws);
    if (!meta) continue;
    const msg = build({ userId: meta.userId, isGm: meta.isGm });
    if (msg) send(ws, msg);
  }
}

/**
 * To EVERY room at once — the only message without a group: the instance is
 * about to restart, which concerns everyone. Deliberately its own function
 * rather than a special case inside broadcastUngefiltert(), so that skipping the
 * room boundary stays visible in the signature.
 *
 * Anyone who has never picked a room holds no socket and gets no warning. For
 * them it stays a few seconds of unavailability — accepted, rather than
 * building a second notification channel for it.
 */
export function broadcastWartung(durch: string): void {
  const msg: ServerToClientMessage = { type: 'wartung.angekuendigt', durch };
  for (const room of rooms.values()) {
    for (const ws of room) send(ws, msg);
  }
}

/**
 * Nach einem GM-Reset auf der GM-Übersicht (REST, eigene Session) an den
 * Charakterbesitzer pushen — sonst zeigt dessen Dock den alten Stand, bis
 * er neu lädt (die Klee-Buttons blieben fälschlich deaktiviert).
 */
export function pushSchicksalspunkte(groupId: number, ownerUserId: number, charId: number, aktuell: number, max: number): void {
  sendToUserInGroup(groupId, ownerUserId, { type: 'schicksalspunkte.update', charId, aktuell, max });
}

/**
 * Nach einem Wunden-Eintrag außerhalb des Tisches (Seitenleiste des
 * Charakterbogens, siehe PUT .../wounds in routes.ts) einen schon offenen VTT
 * frisch halten. Die Wunden selbst können nie veralten (loadWounds liest bei
 * jedem Marken-Aufbau frisch aus char_meta, siehe board.ts) — hier geht es
 * nur um den WS-Push, denselben, den setTokenWounds bei einer Änderung von
 * der Marke aus auslöst. No-op, wenn der Charakter gerade keine Marke auf dem
 * Brett dieser Gruppe hat.
 */
export function pushWoundsBoardSync(groupId: number, charId: number): void {
  const board = getOrCreateBoard(groupId);
  const token = getBoardTokenByCharacter(board.id, charId);
  if (!token) return;
  const fog = fogSet(board);
  broadcastBuilt(groupId, (v) => (tokenVisibleTo(token, fog, v) ? { type: 'board.token.updated', token: toWireToken(token, v) } : null));
}

// Wer postet: der Charakter, wenn einer mitgeschickt wurde UND er dem Absender
// gehört UND zu dieser Gruppe gehört (sonst könnte man unter fremdem Namen
// oder mit einem Charakter aus einer anderen Gruppe posten) — sonst das
// Konto. Der kurze Chat-Anzeigename hat Vorrang vor dem vollen Charakternamen.
// Situative Erleichterung(-)/Erschwernis(+), vom Spieler selbst eingetragen
// (Dock, neben VisibilityPicker) — nicht die Bogen-Bestätigung. Wirkt auf die
// GEWORFENE Summe, nicht auf probeZahl (siehe resolveProbeRoll in
// shared/src/dice.ts): man unterwürfelt den Zielwert, also erschwert ein
// positiver Wert. Trust-based wie Sichtbarkeit/Formeln auch; die Klemmung ist
// nur ein Schutz gegen Zahlendreher, kein Anti-Cheat, und der Wert steht
// sichtbar im Feed-Eintrag.
const MODIFIER_RANGE = 30;
function clampModifier(raw: unknown): number {
  const n = Math.trunc(Number(raw) || 0);
  return Math.max(-MODIFIER_RANGE, Math.min(MODIFIER_RANGE, n));
}

// Wie clampModifier, aber "nicht angegeben" bleibt unterscheidbar von "0" —
// für PendingRollRequest.modifier, wo undefined heißt "die Spielleitung hat
// keinen vorgegeben", nicht "vorgegeben ist 0".
function clampModifierOrUndefined(raw: unknown): number | undefined {
  return raw == null ? undefined : clampModifier(raw);
}

/**
 * 'gm_player'-Sichtbarkeit für einen freien Wurf (kein Anfrage-Fluss): wer
 * neben dem Werfer selbst noch mitliest. Ein Spieler wählt das Gegenüber
 * NICHT selbst — sonst könnte er sich einen beliebigen Mitspieler als
 * heimlichen Zeugen aussuchen; stattdessen zählt die (einzige) gerade in
 * diesem Raum verbundene Spielleitung. Die Spielleitung wählt umgekehrt
 * gezielt EIN Gruppenmitglied (`msg.targetUserId`). Ergebnis geht als
 * `gmUserId` in `insertFeedRoll`/`canSeeFeedEntry` — bei einem GM-Wurf trägt
 * das Feld also die ID des ZIELSPIELERS, nicht der Spielleitung; die
 * Prüfung selbst ist rollenblind (siehe feed.ts), das funktioniert trotzdem.
 * `null` heißt: kein gültiges Gegenüber gefunden.
 */
function resolveGmPlayerCounterpart(meta: SocketMeta, rawTargetUserId: unknown): number | null {
  if (meta.isGm) {
    const targetUserId = Number(rawTargetUserId);
    if (!targetUserId || !isRoomMember(targetUserId, meta.groupId)) return null;
    return targetUserId;
  }
  const room = rooms.get(meta.groupId);
  if (!room) return null;
  for (const socket of room) {
    const socketAuthor = socketMeta.get(socket);
    if (socketAuthor?.isGm) return socketAuthor.userId;
  }
  return null;
}

/**
 * Shared visibility/gmUserId resolution for the VisibilityPicker's three
 * states — used identically by chat.send, roll.expr and roll.probe so the
 * three message types can't drift apart (this used to be duplicated inline
 * per case, which is how chat.send ended up not having it at all). Sends the
 * error itself and returns null on an unresolvable 'gm_player' counterpart.
 */
function resolveMessageVisibility(
  ws: WebSocket,
  meta: SocketMeta,
  msg: { reqId: string; visibility?: unknown; targetUserId?: unknown },
): { visibility: RollVisibility; gmUserId: number | null } | null {
  if (msg.visibility === 'hidden') return { visibility: 'hidden', gmUserId: null };
  if (msg.visibility === 'gm_player') {
    const counterpart = resolveGmPlayerCounterpart(meta, msg.targetUserId);
    if (counterpart === null) {
      send(ws, {
        type: 'error',
        reqId: msg.reqId,
        message: meta.isGm ? 'Unbekanntes Gruppenmitglied' : 'Die Spielleitung ist gerade nicht verbunden',
      });
      return null;
    }
    return { visibility: 'gm_player', gmUserId: counterpart };
  }
  return { visibility: 'public', gmUserId: null };
}

/**
 * Ob dieser Charakter zu diesem Raum gehört — fest über characters.group_id
 * ODER additiv über temp_group_members (Event-Gruppe). Die beiden schließen
 * sich in der Praxis gegenseitig aus (ein group_id zeigt nie auf eine Event-
 * Gruppe, kein Charakter landet je additiv in seiner eigenen festen Gruppe),
 * ein simples ODER reicht also, ohne wissen zu müssen, welche Art Raum das ist.
 */
function charBelongsToRoom(charId: number, groupId: number): boolean {
  if (
    db.prepare('SELECT 1 FROM characters WHERE id = ? AND group_id = ?').get(charId, groupId) ||
    db.prepare('SELECT 1 FROM temp_group_members WHERE character_id = ? AND temp_group_id = ?').get(charId, groupId)
  ) {
    return true;
  }
  // A companion (docs/concepts/companions.md) is in no group itself: it plays
  // wherever its owner plays, or — handed to the GM — in the remembered group.
  const companion = db.prepare('SELECT owner_id, group_id FROM character_companions WHERE companion_id = ?').get(charId) as
    | { owner_id: number | null; group_id: number | null }
    | undefined;
  if (!companion) return false;
  return companion.owner_id != null ? charBelongsToRoom(companion.owner_id, groupId) : companion.group_id === groupId;
}

/**
 * The one check for a roll made FROM a sheet (probe, weapon and unarmed damage):
 * may this socket roll for this character in this room?
 *  - an ordinary character: only its owner;
 *  - a companion with rolls_by 'player': only its owner, rolling as the companion;
 *  - a companion with rolls_by 'gm': only the GM, and the feed shows the GM as
 *    author (who acted in-game is the GM's storytelling). Its player may not.
 * The probe number is always computed from THIS character's sheet.
 */
function rollableChar(meta: SocketMeta, rawCharId: unknown): { id: number; author: FeedAuthor } | null {
  const charId = Number(rawCharId);
  if (!charId) return null;
  const char = db.prepare('SELECT id, owner_user_id FROM characters WHERE id = ?').get(charId) as
    | { id: number; owner_user_id: number }
    | undefined;
  if (!char || !charBelongsToRoom(char.id, meta.groupId)) return null;
  if (gmControlled(char.id)) return meta.isGm ? { id: char.id, author: resolveAuthor(meta, null) } : null;
  return char.owner_user_id === meta.userId ? { id: char.id, author: resolveAuthor(meta, char.id) } : null;
}

function gmControlled(charId: number): boolean {
  return (
    (db.prepare('SELECT rolls_by FROM character_companions WHERE companion_id = ?').get(charId) as { rolls_by: string } | undefined)?.rolls_by === 'gm'
  );
}

function resolveAuthor(meta: SocketMeta, rawCharId: unknown): FeedAuthor {
  const charId = rawCharId != null ? Number(rawCharId) : null;
  if (charId != null) {
    const char = db.prepare('SELECT name, chat_name FROM characters WHERE id = ? AND owner_user_id = ?').get(charId, meta.userId) as
      | { name: string; chat_name: string }
      | undefined;
    // Der Name im Feed trägt die aktive Form (Mehrere Bögen), auch beim Chat-Namen.
    // Never as a GM-controlled companion: its player does not act or roll for it.
    if (char && charBelongsToRoom(charId, meta.groupId) && !gmControlled(charId)) return { userId: meta.userId, charId, name: formDisplayName(char.chat_name || char.name, charId) };
  }
  return { userId: meta.userId, charId: null, name: meta.displayName };
}

/**
 * Der eigene Charakter des Absenders in DIESER Gruppe — anders als
 * resolveAuthor() (die bei einem ungültigen charId stillschweigend auf „kein
 * Charakter" zurückfällt) hier ein hartes null, denn eine Kooperationsprobe
 * ohne echten Charakter dahinter ergibt keinen Sinn (propose/join).
 */
function resolveOwnCharacter(
  meta: SocketMeta,
  rawCharId: unknown,
): { id: number; name: string; chat_name: string } | null {
  const charId = Number(rawCharId);
  if (!charId) return null;
  const char = db.prepare('SELECT id, name, chat_name FROM characters WHERE id = ? AND owner_user_id = ?').get(charId, meta.userId) as
    | { id: number; name: string; chat_name: string }
    | undefined;
  if (!char || !charBelongsToRoom(charId, meta.groupId) || gmControlled(charId)) return null;
  return char;
}

// Veröffentlicht die zurückgehaltenen Ergebnisse einer Gruppen-Sammelanfrage
// (siehe groupRolls.ts) — jetzt PUBLIC statt 'gm_player' wie bei der
// einzelnen SL+Spieler-Anfrage: der ganze Witz einer Sammelanfrage ist ja,
// dass alle Ergebnisse gemeinsam sichtbar werden. Eine „/me"-Kopfzeile
// bündelt sie im Feed sichtbar unter der angefragten Probe, statt sie
// unbeschriftet zwischen den Chat-Zeilen stehen zu lassen. `order` bestimmt
// die Reihenfolge; ein Charakter ohne Eintrag in `held` (vorzeitig
// aufgedeckt, nie geantwortet) wird stillschweigend übersprungen — bei
// NIEMANDEM etwas Zurückgehaltenem (reines Verwerfen) bleibt auch die
// Kopfzeile weg.
// Statusänderung eines Mitglieds — an ALLE Beteiligten, nicht nur die
// Spielleitung, damit auch Spieler die Sammelkarte live mitverfolgen können
// (siehe TODO: „Group checks: give players the same per-member status view").
function broadcastGroupMember(request: GroupRollRequest, charId: number, status: 'rolled' | 'passed'): void {
  for (const uid of [request.gmUserId, ...request.members.map((m) => m.userId)]) {
    sendToUserInGroup(request.groupId, uid, { type: 'roll.group.member', requestId: request.id, charId, status });
  }
}

// Wie broadcastGroupMember, aber für ein beliebiges Nachrichten-Objekt — nutzt
// dieselbe [gmUserId, ...members]-Empfängerliste. revealGroupResults und der
// reveal/cancel-Zweig darunter schickten `roll.group.revealed`/`.cancelled`
// bislang nur an die Spielleitung selbst (sendToUserInGroup mit meta.userId
// statt dieser Liste) — die Karte blieb bei den Spielern hängen, weil sie die
// Nachricht nie sahen, die GroupRequestCard aus groupRequests entfernt.
function broadcastToGroupRequest(request: GroupRollRequest, msg: ServerToClientMessage): void {
  for (const uid of [request.gmUserId, ...request.members.map((m) => m.userId)]) {
    sendToUserInGroup(request.groupId, uid, msg);
  }
}

function revealGroupResults(request: GroupRollRequest, order: number[], held: Map<number, HeldResult>): void {
  if (held.size > 0) {
    insertFeedMessage(
      request.groupId,
      { userId: request.gmUserId, charId: null, name: request.gmName },
      `fordert eine Gruppenprobe an: ${request.label}`,
      true,
    );
  }
  for (const charId of order) {
    const entry = held.get(charId);
    if (!entry) continue;
    // groupRollId (request.id) markiert nur die WÜRFE/PÄSSE selbst, nicht die
    // Kopfzeile — die zieht ihre eigene, unverwechselbare Optik schon aus der
    // „/me"-Formatierung.
    if (entry.kind === 'roll') insertFeedRoll(request.groupId, entry.author, null, 'public', verrechneKosten(entry.roll), request.id);
    else insertFeedMessage(request.groupId, entry.author, 'hat gepasst.', true, request.id);
  }
  broadcastToGroupRequest(request, { type: 'roll.group.revealed', requestId: request.id });
}

function handleMessage(ws: WebSocket, raw: RawData): void {
  const meta = socketMeta.get(ws);
  if (!meta) return;
  let msg: ClientToServerMessage;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    return;
  }
  if (!msg || typeof msg !== 'object' || typeof msg.reqId !== 'string' || typeof msg.type !== 'string') return;

  if (!RATE_LIMIT_EXEMPT.has(msg.type) && !meta.rateLimit.take()) {
    send(ws, { type: 'error', reqId: msg.reqId, message: 'Zu viele Anfragen, bitte kurz warten' });
    return;
  }

  switch (msg.type) {
    case 'chat.send': {
      const text = String(msg.text ?? '').slice(0, 2000).trim();
      if (!text) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Leere Nachricht' });
        return;
      }
      const resolvedVisibility = resolveMessageVisibility(ws, meta, msg);
      if (!resolvedVisibility) return;
      // Posting as a character shows ITS name (e.g. "/me baut eine Sandburg"
      // -> "Raskir baut eine Sandburg"), not the account's display name.
      insertFeedMessage(
        meta.groupId,
        resolveAuthor(meta, msg.charId),
        text,
        !!msg.isMe,
        undefined,
        resolvedVisibility.visibility,
        resolvedVisibility.gmUserId,
      );
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.expr': {
      // „/master"/„/wild": Würfel UND Ergebnistext kommen komplett vom
      // Server, nie vom Client — sonst könnte sich ein manipulierter Client
      // sein Tabellenergebnis aussuchen (derselbe Grund wie bei probeZahl).
      const table = msg.table === 'master' || msg.table === 'wild' ? msg.table : undefined;
      // „/i": announced to the whole table before it reaches the chat. The
      // client hides the command from players, but that is a courtesy — this is
      // the check that actually holds, exactly like roll.pending.request below.
      const important = msg.important === true;
      const rest = String(msg.expression ?? '');
      // Das alte „Nx"-Präfix ist abgeschafft (wiederholt wird mit „*", siehe
      // repeatOf in formula.ts); ein Hinweis ist hilfreicher als „ungültig".
      if (!table && hatNxPraefix(rest)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: NX_PRAEFIX_HINWEIS });
        return;
      }
      // Ein Ausdruck mit Würfelblock ist eine Würfelsumme, einer nur aus Probe-
      // Namen eine Probe (siehe parseRollFormula).
      const formula = table ? null : parseRollFormula(rest);
      const expression: DiceExpression | null = table
        ? table === 'master'
          ? { kind: 'dice', count: 1, sides: 6 }
          : { kind: 'bin', op: '+', left: { kind: 'dice', count: 1, sides: 6 }, right: { kind: 'dice', count: 1, sides: 20 } }
        : (formula?.ast ?? null);
      if (!expression) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültiger Würfelausdruck' });
        return;
      }
      if (important && !meta.isGm) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung kann einen großen Wurf ansagen' });
        return;
      }
      if (important && !grosserWurfErlaubt(meta.groupId)) {
        // Rejected rather than queued: the roll has not happened yet, so nothing
        // is lost or hidden, and the dock's input history puts it one arrow key
        // away. A queued roll would sit in memory with its result already
        // decided, which is the worst of both.
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Der große Wurf läuft noch — einen Moment.' });
        return;
      }
      let visibility: RollVisibility = 'public';
      let gmUserId: number | null = null;
      // An announcement to the whole table with a hidden result behind it makes
      // no sense, so „/i" overrides the VisibilityPicker. The dock says so once,
      // rather than letting the setting quietly do nothing (see DicePanel.tsx).
      if (!important) {
        const resolved = resolveMessageVisibility(ws, meta, msg);
        if (!resolved) return;
        visibility = resolved.visibility;
        gmUserId = resolved.gmUserId;
      }
      const author = resolveAuthor(meta, msg.charId);
      // Namen ("Athletik", "FF", "Heilkunde Wunden") werden HIER gegen den
      // Charakter des Absenders aufgelöst, nie vom Client übernommen, aus
      // demselben Grund wie probeZahl. Alle vor dem ersten Wurf, damit ein
      // unbekannter Name nichts halb Gewürfeltes hinterlässt.
      const names = collectNames(expression);
      const resolvedNames = new Map<string, NamedProbe>();
      if (names.length > 0) {
        if (author.charId === null) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Namen in einer Formel brauchen einen gewählten Charakter' });
          return;
        }
        const lookup = makeNameLookup(author.charId);
        for (const name of names) {
          const hit = lookup(name);
          if (hit === null || hit === 'ambiguous') {
            const message = hit === null ? `Unbekannter Name: „${name}“` : `Der Name „${name}“ ist mehrdeutig`;
            send(ws, { type: 'error', reqId: msg.reqId, message });
            return;
          }
          resolvedNames.set(name, hit);
        }
      }
      const resolveId = (name: string): number | null => resolvedNames.get(name)?.probeZahl ?? null;
      const label = table ? (table === 'master' ? 'Meisterwurf' : 'Wilde Magie') : String(msg.label ?? '').slice(0, 60).trim();
      if (formula?.mode === 'probe') {
        // Formel nur aus Probe-Namen: eine Probe gegen das verrechnete Ziel,
        // je Attribut-Term ein W20 (siehe evaluateProbeFormula). Nicht für
        // „/i" — die Kino-Ansage kennt nur Würfelsummen.
        if (important) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Ein großer Wurf braucht einen Würfelausdruck' });
          return;
        }
        const probe = evaluateProbeFormula(expression, (name) => resolvedNames.get(name) ?? null);
        if (!probe.ok) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültiger Würfelausdruck' });
          return;
        }
        if (probe.n > MAX_DICE_COUNT) {
          send(ws, { type: 'error', reqId: msg.reqId, message: `Zu viele Würfel (${probe.n}, höchstens ${MAX_DICE_COUNT})` });
          return;
        }
        const display = formulaToText(mapNames(expression, (name) => resolvedNames.get(name)?.label ?? name), 'w');
        const modifier = clampModifier(msg.modifier);
        const parts = probe.parts.map((p) => ({ label: resolvedNames.get(p.name)?.label ?? p.name, n: p.n, probeZahl: p.probeZahl }));
        const result = performProbeRoll(probe.n, probe.probeZahl, modifier);
        const roll: ProbeRollPayload = {
          mode: 'probe',
          source: { kind: 'formula', expression: display },
          label: label || display,
          n: probe.n,
          probeZahl: probe.probeZahl,
          modifier,
          parts,
          dice: result.dice,
          confirmations: result.confirmations,
          pending: result.pending,
          resolved: result.resolved,
          rawSum: result.rawSum,
          adjustedSum: result.adjustedSum,
          criticalFailureCount: result.criticalFailureCount,
          criticalFailure: result.criticalFailure,
          success: result.success,
          narrow: result.narrow,
          criticalSuccess: result.criticalSuccess,
        };
        insertFeedRoll(meta.groupId, author, gmUserId, visibility, roll);
        send(ws, { type: 'ack', reqId: msg.reqId });
        return;
      }
      // Der Eintrag zeigt Namen so, wie sie heißen ("Athletik", "Schwert (AT)"),
      // nicht großgeschrieben wie im geparsten Baum; Attributs-Kürzel (MU, FF)
      // bleiben, wie getippt. Aufgelöst wurde schon vorher, am Originalbaum.
      const shownExpression =
        resolvedNames.size > 0
          ? mapNames(expression, (name) => (ATTR_ROW_CODES.includes(name as AttrRowCode) ? name : (resolvedNames.get(name)?.label ?? name)))
          : expression;
      const result = performExpressionRoll(expression, resolveId);
      if (!result) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültiger Würfelausdruck' });
        return;
      }
      // Nur der W6 trägt den Tabellennamen; der W20 in „/wild" bleibt reiner
      // Zahlenwert (Unterergebnis), siehe MASTER_TABLE/WILD_MAGIC_TABLE.
      const outcomeLabel =
        table === 'master'
          ? MASTER_TABLE[result.dice[0] - 1]
          : table === 'wild'
            ? `${WILD_MAGIC_TABLE[result.dice[0] - 1]}: ${result.dice[1]}`
            : undefined;
      const roll: ExpressionRollPayload = {
        mode: 'expr',
        label,
        expression: shownExpression,
        dice: result.dice,
        confirmations: result.confirmations,
        pending: result.pending,
        resolved: result.resolved,
        rawSum: result.rawSum,
        adjustedSum: result.adjustedSum,
        flagged: result.flagged,
        ...(result.gruppen?.length ? { gruppen: result.gruppen } : {}),
        ...(outcomeLabel !== undefined ? { outcomeLabel } : {}),
      };
      if (important) {
        // Persisted like any other roll, but NOT broadcast: the entry rides
        // along inside roll.important and each client appends it itself once
        // its own performance is done. Whoever reconnects meanwhile picks it up
        // through the ordinary history endpoint — the cinematic is a live
        // event, never a property of the entry.
        const entry = writeFeedRoll(meta.groupId, author, null, 'public', roll);
        lastImportantRoll.set(meta.groupId, Date.now());
        broadcastUngefiltert(meta.groupId, { type: 'roll.important', seed: rollSeed(), entry });
      } else {
        insertFeedRoll(meta.groupId, author, gmUserId, visibility, roll);
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.weaponDamage': {
      // Nur eigene Charaktere, und nur in der Gruppe dieses Feeds — derselbe
      // Check wie bei roll.probe.
      const char = rollableChar(meta, msg.charId);
      if (!char) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Charakter gehört nicht zu dieser Gruppe' });
        return;
      }
      // Die Schaden-Formel UND die RD werden IMMER hier aus dem Item gelesen,
      // nie vom Client übernommen — derselbe Grund wie bei probeZahl. Seit
      // "Weapons become real items" (TODO.md) ist das ein normaler char_items-
      // Eintrag mit waffenArt gesetzt, kein `ranged`-Flag vom Client mehr nötig.
      const items = loadItems(char.id);
      const item = items.find((it) => it.id === Number(msg.itemId) && it.waffenArt);
      if (!item) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Waffe nicht gefunden' });
        return;
      }
      // Ammunition (TODO.md): effektiverSchaden hängt den Schaden-Zusatz der
      // per munitionUid gewählten Munition an, falls vorhanden.
      const expression = parseDiceExpression(effektiverSchaden(item, items));
      if (!expression) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Kein gültiger Schadenswert bei dieser Waffe hinterlegt' });
        return;
      }
      const resolved = resolveMessageVisibility(ws, meta, msg);
      if (!resolved) return;
      const { visibility, gmUserId } = resolved;
      const result = performExpressionRoll(expression);
      if (!result) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Kein gültiger Schadenswert bei dieser Waffe hinterlegt' });
        return;
      }
      const rd = effektiveRd(item, items);
      const munition = munitionsZusatz(item, items);
      const schaerfe = verbraucheSchaerfe(char.id, item) ? schaerfeBonus(result.adjustedSum) : undefined;
      const roll: ExpressionRollPayload = {
        mode: 'expr',
        label: `${item.name || 'Waffe'} (Schaden)`,
        expression: result.expression,
        dice: result.dice,
        confirmations: result.confirmations,
        pending: result.pending,
        resolved: result.resolved,
        rawSum: result.rawSum,
        adjustedSum: result.adjustedSum + (schaerfe ?? 0),
        flagged: result.flagged,
        ...(rd ? { rd } : {}),
        ...(schaerfe !== undefined ? { schaerfe } : {}),
        ...(munition ? { munition } : {}),
      };
      insertFeedRoll(meta.groupId, char.author, gmUserId, visibility, roll);
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.waffenlosDamage': {
      // Wie roll.weaponDamage, aber ohne Item: die Zeile kommt aus
      // sec_waffenlos, identifiziert über `technik` statt einer Item-id.
      const char = rollableChar(meta, msg.charId);
      if (!char) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Charakter gehört nicht zu dieser Gruppe' });
        return;
      }
      const technik = msg.technik === 'Raufen' || msg.technik === 'Ringen' ? msg.technik : null;
      if (!technik) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Unbekannte Technik' });
        return;
      }
      const row = loadList('waffenlos', activeSheetId(char.id)).find((r) => r.technik === technik);
      // Spieler-Feedback: Faustschlag-Schaden (Raufen) wird vom RS eines an
      // einer Hand getragenen Gegenstands geboostet — Ringen bleibt unangetastet.
      const boost = technik === 'Raufen' ? handRs(loadItems(char.id), loadNaturalArmor(activeSheetId(char.id))) : 0;
      const schaden = kombiniereFormeln(String(row?.tpKk ?? ''), boost > 0 ? `+${boost}` : '');
      const expression = parseDiceExpression(schaden);
      if (!expression) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Kein gültiger Schadenswert bei dieser Technik hinterlegt' });
        return;
      }
      const resolved = resolveMessageVisibility(ws, meta, msg);
      if (!resolved) return;
      const { visibility, gmUserId } = resolved;
      const result = performExpressionRoll(expression);
      if (!result) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Kein gültiger Schadenswert bei dieser Technik hinterlegt' });
        return;
      }
      const roll: ExpressionRollPayload = {
        mode: 'expr',
        label: `${technik} (Schaden)`,
        expression: result.expression,
        dice: result.dice,
        confirmations: result.confirmations,
        pending: result.pending,
        resolved: result.resolved,
        rawSum: result.rawSum,
        adjustedSum: result.adjustedSum,
        flagged: result.flagged,
      };
      insertFeedRoll(meta.groupId, char.author, gmUserId, visibility, roll);
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.probe': {
      const source = parseProbeSource(msg.source);
      if (!source) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Unbekannte Probe' });
        return;
      }
      // Nur eigene Charaktere, und nur in der Gruppe dieses Feeds — sonst
      // könnte man über eine fremde Gruppe hinweg würfeln lassen.
      const char = rollableChar(meta, msg.charId);
      if (!char) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Charakter gehört nicht zu dieser Gruppe' });
        return;
      }
      // Die Probe-Zahl wird IMMER hier neu berechnet, nie vom Client
      // übernommen — sonst ließe sich gegen eine erfundene Schwelle würfeln.
      const computed = computeProbeForCharacter(char.id, source);
      if (!computed) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Für diesen Eintrag gibt es keine Probe' });
        return;
      }
      const resolved = resolveMessageVisibility(ws, meta, msg);
      if (!resolved) return;
      const { visibility, gmUserId } = resolved;
      const modifier = clampModifier(msg.modifier);
      const author = char.author;
      const result = performProbeRoll(computed.n, computed.probeZahl, modifier);
      const roll: ProbeRollPayload = {
        mode: 'probe',
        source,
        ...verbrauche(char.id, source),
        label: computed.label,
        n: computed.n,
        probeZahl: computed.probeZahl,
        modifier,
        ...(computed.attrParts ? { attrParts: computed.attrParts } : {}),
        dice: result.dice,
        confirmations: result.confirmations,
        pending: result.pending,
        resolved: result.resolved,
        rawSum: result.rawSum,
        adjustedSum: result.adjustedSum,
        criticalFailureCount: result.criticalFailureCount,
        criticalFailure: result.criticalFailure,
        success: result.success,
        narrow: result.narrow,
        criticalSuccess: result.criticalSuccess,
      };
      insertFeedRoll(meta.groupId, author, gmUserId, visibility, verrechneKosten(roll));
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.confirm': {
      const loaded = loadFeedEntry(Number(msg.entryId));
      if (!loaded || loaded.entry.kind !== 'roll' || loaded.groupId !== meta.groupId) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Wurf nicht gefunden' });
        return;
      }
      // Nur der Werfer selbst bestätigt — AUSSER die Spielleitung hat den
      // Wurf selbst erzwungen (roll.pending.force, AFK-Spieler): dann war die
      // angefragte Person ohnehin nie da, um zu bestätigen, also darf die
      // Spielleitung es an ihrer Stelle tun.
      if (loaded.entry.authorUserId !== meta.userId && !(meta.isGm && loaded.entry.roll.mode === 'probe' && loaded.entry.roll.forcedByGm)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur der Werfer kann bestätigen' });
        return;
      }
      const roll = loaded.entry.roll;
      const dieIndex = Number(msg.dieIndex);
      if (!roll.pending.some((p) => p.dieIndex === dieIndex)) {
        // Schon erledigt (oder nie offen gewesen) — z. B. doppelt geklickt.
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Für diesen Würfel steht nichts mehr aus' });
        return;
      }
      const done: RolledConfirmation[] = [
        ...roll.confirmations.map((c) => ({ dieIndex: c.dieIndex, value: c.value })),
        { dieIndex, value: msg.skip ? null : rollD20() },
      ];
      // Der ursprüngliche Modifikator muss beim Neu-Auflösen wieder mitgegeben
      // werden — roll.probeZahl ist der reine Zielwert, ohne ihn wäre die
      // Bestätigung mit einer STILLE Rückkehr zum unmodifizierten Wurf verbunden.
      const next =
        roll.mode === 'probe'
          ? { ...roll, ...resolveProbeRoll(roll.dice, done, roll.probeZahl, roll.modifier) }
          : { ...roll, ...resolveExpressionRoll(roll.expression, roll.dice, done, roll.rawSum) };
      // The confirmation changed the damage, so the edge adds something else.
      if (next.mode === 'expr' && next.schaerfe !== undefined) {
        next.schaerfe = schaerfeBonus(next.adjustedSum);
        next.adjustedSum += next.schaerfe;
      }
      updateFeedRoll(loaded.entry.id, meta.groupId, verrechneKosten(next));
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.kosten':
    case 'roll.zuruecklegen': {
      const loaded = loadFeedEntry(Number(msg.entryId));
      const entry = loaded?.entry;
      if (
        entry?.kind !== 'roll' || loaded!.groupId !== meta.groupId ||
        !canSeeFeedEntry(entry, meta) || (entry.authorUserId !== meta.userId && !meta.isGm)
      ) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Wurf nicht gefunden' });
        return;
      }
      const fehler =
        msg.type === 'roll.kosten' ? setzeKosten(entry, meta.groupId, msg.index, msg.betrag) : legeZurueck(entry, meta.groupId);
      send(ws, fehler ? { type: 'error', reqId: msg.reqId, message: fehler } : { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.pending.request': {
      // Nur die Spielleitung fordert Proben an.
      if (!meta.isGm) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung kann eine Probe anfordern' });
        return;
      }
      const source = parseProbeSource(msg.source);
      if (!source) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Unbekannte Probe' });
        return;
      }
      const targetCharId = Number(msg.targetCharId);
      const char = db.prepare('SELECT id, name, chat_name, owner_user_id FROM characters WHERE id = ?').get(targetCharId) as
        | { id: number; name: string; chat_name: string; owner_user_id: number }
        | undefined;
      if (!char || !charBelongsToRoom(char.id, meta.groupId) || char.owner_user_id !== Number(msg.targetUserId)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Charakter gehört nicht zu dieser Gruppe' });
        return;
      }
      // A GM-controlled companion is rolled by the GM directly, never by its player.
      if (gmControlled(char.id)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Für diesen Begleiter würfelt die Spielleitung selbst' });
        return;
      }
      // Nur zur Anzeige in der Karte — gewürfelt wird erst beim Annehmen, und
      // dann gegen die dann aktuellen Werte.
      const computed = computeProbeForCharacter(char.id, source);
      if (!computed) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Für diesen Eintrag gibt es keine Probe' });
        return;
      }
      const request = createPendingRequest({
        groupId: meta.groupId,
        source,
        label: computed.label,
        gmUserId: meta.userId,
        gmName: meta.displayName,
        targetUserId: char.owner_user_id,
        targetCharId: char.id,
        targetCharName: formDisplayName(char.chat_name || char.name, char.id),
        modifier: clampModifierOrUndefined(msg.modifier),
        onExpire: (expired) => {
          for (const uid of [expired.targetUserId, expired.gmUserId]) {
            sendToUserInGroup(expired.groupId, uid, { type: 'roll.pending.expired', requestId: expired.id });
          }
        },
      });
      // Beide Seiten sehen die Anfrage — der Spieler zum Beantworten, die
      // Spielleitung, damit sie weiß, dass sie noch offen ist.
      for (const uid of [request.targetUserId, request.gmUserId]) {
        sendToUserInGroup(meta.groupId, uid, { type: 'roll.pending.created', request });
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.group.request': {
      if (!meta.isGm) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung kann eine Probe anfordern' });
        return;
      }
      const source = parseProbeSource(msg.source);
      if (!source) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Unbekannte Probe' });
        return;
      }
      // „Ganze Gruppe" heißt currently CONNECTED, nicht jedes Gruppenmitglied
      // — wer offline ist, wartet nicht mit auf (siehe TODO-Konzept).
      const room = rooms.get(meta.groupId);
      const connectedUserIds = new Set<number>();
      if (room) {
        for (const socket of room) {
          const m = socketMeta.get(socket);
          if (m && m.userId !== meta.userId) connectedUserIds.add(m.userId);
        }
      }
      if (connectedUserIds.size === 0) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Gerade niemand sonst verbunden' });
        return;
      }
      // UNION statt eines einzelnen WHERE: characters.group_id (feste Gruppe)
      // und temp_group_members (additive Event-Gruppen-Mitgliedschaft) sind
      // exklusiv — dieselbe Abfrage bedient beide, ohne wissen zu müssen,
      // welche Art Raum das ist (siehe charBelongsToRoom).
      const chars = db
        .prepare(
          `SELECT id, name, chat_name, owner_user_id FROM characters WHERE group_id = ?
           UNION
           SELECT c.id, c.name, c.chat_name, c.owner_user_id FROM characters c
           JOIN temp_group_members tgm ON tgm.character_id = c.id WHERE tgm.temp_group_id = ?`,
        )
        .all(meta.groupId, meta.groupId) as { id: number; name: string; chat_name: string; owner_user_id: number }[];
      // Wer die Probe gar nicht kennt (z. B. ein Kampftalent ohne Formel für
      // den falschen Waffentyp), fällt einzeln aus dem Aufgebot, statt die
      // ganze Sammelanfrage zu blockieren.
      const members: { userId: number; charId: number; charName: string; label: string }[] = [];
      for (const c of chars) {
        if (!connectedUserIds.has(c.owner_user_id)) continue;
        const computed = computeProbeForCharacter(c.id, source);
        if (!computed) continue;
        members.push({ userId: c.owner_user_id, charId: c.id, charName: formDisplayName(c.chat_name || c.name, c.id), label: computed.label });
      }
      if (members.length === 0) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Für diesen Eintrag gibt es bei niemandem eine Probe' });
        return;
      }
      const group = createGroupRollRequest({
        groupId: meta.groupId,
        source,
        label: members[0].label,
        gmUserId: meta.userId,
        gmName: meta.displayName,
        members: members.map(({ userId, charId, charName }) => ({ userId, charId, charName })),
        onExpire: ({ request, order, held }) => revealGroupResults(request, order, held),
      });
      // Dieselbe Sammelkarte (roll.group.created) an ALLE Beteiligten — die
      // Spielleitung UND jedes Mitglied, mit der ganzen Mitgliederliste, damit
      // auch Spieler sehen, wer sonst noch gefragt ist und wer schon
      // geantwortet hat (nicht nur die Spielleitung). Jedes Mitglied bekommt
      // trotzdem zusätzlich sein eigenes GEWÖHNLICHES roll.pending.created (nur
      // an sich selbst) — die Spieler-Oberfläche (PendingRequestCard,
      // acceptRequest/declineRequest) läuft unverändert darüber, die Sammelkarte
      // ist nur zusätzliche Übersicht (siehe GroupRequestCard's Rollen-Zweig).
      for (const uid of [meta.userId, ...members.map((m) => m.userId)]) {
        sendToUserInGroup(meta.groupId, uid, { type: 'roll.group.created', request: group });
      }
      const groupModifier = clampModifierOrUndefined(msg.modifier);
      for (const m of members) {
        const sub = createPendingRequest({
          groupId: meta.groupId,
          source,
          label: m.label,
          gmUserId: meta.userId,
          gmName: meta.displayName,
          targetUserId: m.userId,
          targetCharId: m.charId,
          targetCharName: m.charName,
          groupRequestId: group.id,
          modifier: groupModifier,
          onExpire: (expired) => {
            sendToUserInGroup(expired.groupId, expired.targetUserId, { type: 'roll.pending.expired', requestId: expired.id });
            const done = dropGroupMember(group.id, expired.targetCharId);
            if (done) revealGroupResults(group, done.order, done.held);
          },
        });
        sendToUserInGroup(meta.groupId, sub.targetUserId, { type: 'roll.pending.created', request: sub });
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.group.reveal': {
      const request = getGroupRollRequest(msg.groupRequestId);
      if (!request || request.gmUserId !== meta.userId || request.groupId !== meta.groupId) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Anfrage nicht gefunden' });
        return;
      }
      const result = forceRevealGroup(msg.groupRequestId);
      // Noch offene Zweige (niemand hat geantwortet) räumen sich nicht von
      // selbst weg — ihre eigene PendingRequestCard muss verschwinden.
      for (const sub of removePendingRequestsForGroup(msg.groupRequestId)) {
        sendToUserInGroup(sub.groupId, sub.targetUserId, { type: 'roll.pending.cancelled', requestId: sub.id });
      }
      if (result) revealGroupResults(request, result.order, result.held);
      else broadcastToGroupRequest(request, { type: 'roll.group.revealed', requestId: request.id });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.group.cancel': {
      const request = getGroupRollRequest(msg.groupRequestId);
      if (!request || request.gmUserId !== meta.userId || request.groupId !== meta.groupId) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Anfrage nicht gefunden' });
        return;
      }
      cancelGroupRollRequest(msg.groupRequestId);
      broadcastToGroupRequest(request, { type: 'roll.group.cancelled', requestId: request.id });
      for (const sub of removePendingRequestsForGroup(msg.groupRequestId)) {
        sendToUserInGroup(sub.groupId, sub.targetUserId, { type: 'roll.pending.cancelled', requestId: sub.id });
      }
      // Ein „Verwerfen" schluckte bisher jede Spur der Anfrage — wer schon
      // eine wartende Karte sah, sah sie einfach verschwinden. Eine feste
      // Feed-Zeile macht das für alle sichtbar, statt es stillschweigend
      // fallenzulassen.
      insertFeedMessage(
        meta.groupId,
        { userId: request.gmUserId, charId: null, name: request.gmName },
        `verwirft die Gruppenprobe: ${request.label}`,
        true,
      );
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.coop.propose': {
      // Anders als roll.group.request: JEDER darf vorschlagen, nicht nur die
      // Spielleitung — der Pool ist selbstbedient, siehe coopPools.ts. Da
      // Vorschlagen NICHT automatisch beitritt, braucht es dafür auch KEINEN
      // eigenen Charakter (die Spielleitung hat nie einen) — genau wie
      // RequestGroupProbePicker.tsx die Vorschlagsliste von IRGENDEINEM
      // Charakter lädt (Katalog-Einträge sind gruppenweit gleich), reicht
      // hier irgendein Charakter der Gruppe, rein zur Anzeige des Labels.
      const source = parseProbeSource(msg.source);
      if (!source) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Unbekannte Probe' });
        return;
      }
      const anyChar = db
        .prepare(
          `SELECT id FROM (
             SELECT id FROM characters WHERE group_id = ?
             UNION
             SELECT c.id FROM characters c JOIN temp_group_members tgm ON tgm.character_id = c.id WHERE tgm.temp_group_id = ?
           ) ORDER BY id LIMIT 1`,
        )
        .get(meta.groupId, meta.groupId) as { id: number } | undefined;
      if (!anyChar) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Diese Gruppe hat noch keinen Charakter' });
        return;
      }
      // Nur zur Anzeige im Pool — gewürfelt wird erst bei roll.coop.start,
      // dann pro Mitglied gegen dessen dann aktuelle Werte (siehe dort).
      const computed = computeProbeForCharacter(anyChar.id, source);
      if (!computed) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Für diesen Eintrag gibt es keine Probe' });
        return;
      }
      const pool = createCoopPool({
        groupId: meta.groupId,
        source,
        label: computed.label,
        mode: msg.mode,
        initiatorUserId: meta.userId,
        initiatorName: meta.displayName,
      });
      broadcastUngefiltert(meta.groupId, { type: 'roll.coop.created', pool });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.coop.join': {
      const char = resolveOwnCharacter(meta, msg.charId);
      if (!char) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Charakter gehört nicht zu dieser Gruppe' });
        return;
      }
      const pool = joinCoopPool(msg.poolId, {
        userId: meta.userId,
        charId: char.id,
        charName: formDisplayName(char.chat_name || char.name, char.id),
      });
      if (!pool) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Pool nicht gefunden' });
        return;
      }
      broadcastUngefiltert(meta.groupId, { type: 'roll.coop.updated', pool });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.coop.leave': {
      const pool = getCoopPool(msg.poolId);
      if (!pool || pool.groupId !== meta.groupId) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Pool nicht gefunden' });
        return;
      }
      // Kein charId im Protokoll nötig — welcher Charakter des Absenders
      // beigetreten ist, steht schon in pool.members.
      const own = pool.members.find((m) => m.userId === meta.userId);
      const updated = own ? leaveCoopPool(msg.poolId, own.charId) : pool;
      if (updated) broadcastUngefiltert(meta.groupId, { type: 'roll.coop.updated', pool: updated });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.coop.start': {
      const pool = getCoopPool(msg.poolId);
      if (!pool || pool.groupId !== meta.groupId || (pool.initiatorUserId !== meta.userId && !meta.isGm)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Pool nicht gefunden' });
        return;
      }
      removeCoopPool(msg.poolId);
      // Wer die Probe inzwischen gar nicht mehr kennt (Wert geändert/entfernt
      // seit dem Beitritt), fällt einzeln raus — wie beim Aufgebot einer
      // Gruppen-Sammelanfrage (roll.group.request), statt den ganzen Pool zu
      // blockieren.
      const rolls: { charId: number; author: FeedAuthor; roll: ProbeRollPayload }[] = [];
      for (const m of pool.members) {
        const computed = computeProbeForCharacter(m.charId, pool.source);
        if (!computed) continue;
        const result = performProbeRoll(computed.n, computed.probeZahl, 0);
        rolls.push({
          charId: m.charId,
          author: { userId: m.userId, charId: m.charId, name: m.charName },
          roll: {
            mode: 'probe',
            source: pool.source,
            ...verbrauche(m.charId, pool.source),
            label: computed.label,
            n: computed.n,
            probeZahl: computed.probeZahl,
            modifier: 0,
            ...(computed.attrParts ? { attrParts: computed.attrParts } : {}),
            dice: result.dice,
            confirmations: result.confirmations,
            pending: result.pending,
            resolved: result.resolved,
            rawSum: result.rawSum,
            adjustedSum: result.adjustedSum,
            criticalFailureCount: result.criticalFailureCount,
            criticalFailure: result.criticalFailure,
            success: result.success,
            narrow: result.narrow,
            criticalSuccess: result.criticalSuccess,
          },
        });
      }
      if (rolls.length > 0) {
        insertFeedMessage(
          meta.groupId,
          { userId: pool.initiatorUserId, charId: null, name: pool.initiatorName },
          pool.mode === 'competitive' ? `schlägt einen Wettstreit vor: ${pool.label}` : `schlägt eine Kooperationsprobe vor: ${pool.label}`,
          true,
        );
        for (const r of rolls) insertFeedRoll(meta.groupId, r.author, null, 'public', verrechneKosten(r.roll), pool.id, pool.mode);
      }
      broadcastUngefiltert(meta.groupId, { type: 'roll.coop.closed', poolId: pool.id });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.coop.cancel': {
      const pool = getCoopPool(msg.poolId);
      if (!pool || pool.groupId !== meta.groupId || (pool.initiatorUserId !== meta.userId && !meta.isGm)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Pool nicht gefunden' });
        return;
      }
      removeCoopPool(msg.poolId);
      broadcastUngefiltert(meta.groupId, { type: 'roll.coop.cancelled', poolId: pool.id });
      // Wie beim Verwerfen einer Gruppenprobe: sichtbar machen statt
      // stillschweigend verschwinden lassen. Der TATSÄCHLICH Klickende steht
      // im Text — das kann die Spielleitung sein, die den Pool einer anderen
      // Person verwirft, nicht immer die vorschlagende Person selbst.
      insertFeedMessage(
        meta.groupId,
        { userId: meta.userId, charId: null, name: meta.displayName },
        pool.mode === 'competitive' ? `verwirft den Wettstreit: ${pool.label}` : `verwirft die Kooperationsprobe: ${pool.label}`,
        true,
      );
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.pending.accept': {
      const request = getPendingRequest(String(msg.requestId));
      // Annehmen darf nur der angefragte Spieler selbst.
      if (!request || request.targetUserId !== meta.userId || request.groupId !== meta.groupId) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Anfrage nicht gefunden' });
        return;
      }
      // Bewusst NEU rechnen statt den Wert von vorhin zu übernehmen: zwischen
      // Anfrage und Annahme kann sich der Bogen geändert haben.
      const computed = computeProbeForCharacter(request.targetCharId, request.source);
      if (!computed) {
        removePendingRequest(request.id);
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Für diesen Eintrag gibt es keine Probe' });
        return;
      }
      removePendingRequest(request.id);
      // Der Werfer sieht genau DIESE Anfrage als erledigt — per id, nicht per
      // Charakter, sonst würde das Annehmen einer von mehreren offenen
      // Anfragen an denselben Charakter auch die anderen wegwischen. Die
      // Spielleitung NUR bei einer normalen Einzelanfrage — bei einer
      // Gruppen-Sammelanfrage bleibt ihre EINE Karte stehen und bekommt
      // stattdessen unten ein roll.group.member („gewürfelt").
      sendToUserInGroup(request.groupId, request.targetUserId, { type: 'roll.pending.accepted', requestId: request.id });
      if (!request.groupRequestId) {
        sendToUserInGroup(request.groupId, request.gmUserId, { type: 'roll.pending.accepted', requestId: request.id });
      }
      // Ein von der Spielleitung bei der Anfrage vorgegebener Modifikator
      // ersetzt den eigenen des Spielers vollständig (siehe
      // PendingRollRequest.modifier) — sie adjudiziert die konkrete Situation.
      const modifier = request.modifier != null ? request.modifier : clampModifier(msg.modifier);
      const result = performProbeRoll(computed.n, computed.probeZahl, modifier);
      const roll: ProbeRollPayload = {
        mode: 'probe',
        source: request.source,
        ...verbrauche(request.targetCharId, request.source),
        label: computed.label,
        n: computed.n,
        probeZahl: computed.probeZahl,
        modifier,
        ...(computed.attrParts ? { attrParts: computed.attrParts } : {}),
        dice: result.dice,
        confirmations: result.confirmations,
        pending: result.pending,
        resolved: result.resolved,
        rawSum: result.rawSum,
        adjustedSum: result.adjustedSum,
        criticalFailureCount: result.criticalFailureCount,
        criticalFailure: result.criticalFailure,
        success: result.success,
        narrow: result.narrow,
        criticalSuccess: result.criticalSuccess,
      };
      if (request.groupRequestId) {
        // Teil einer Gruppen-Sammelanfrage: nicht sofort veröffentlichen,
        // sondern zurückhalten, bis auch die letzten Mitglieder geantwortet
        // haben (siehe groupRolls.ts) — dann geht alles gemeinsam raus. Bis
        // dahin bekommt die Spielleitung nur die Statusmeldung, ihre Karte
        // bleibt stehen (siehe GroupRollMember.status).
        const groupReq = getGroupRollRequest(request.groupRequestId);
        const done = holdGroupResult(request.groupRequestId, request.targetCharId, {
          kind: 'roll',
          author: resolveAuthor(meta, request.targetCharId),
          roll,
        });
        if (groupReq) broadcastGroupMember(groupReq, request.targetCharId, 'rolled');
        if (done && groupReq) revealGroupResults(groupReq, done.order, done.held);
      } else {
        insertFeedRoll(meta.groupId, resolveAuthor(meta, request.targetCharId), request.gmUserId, 'gm_player', verrechneKosten(roll));
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.pending.force': {
      const request = getPendingRequest(String(msg.requestId));
      // Nur die Spielleitung, die die Anfrage selbst gestellt hat — wie
      // roll.pending.cancel, nicht wie roll.pending.accept (das ist der
      // angefragten Person vorbehalten und bleibt für alle ANDEREN Anfragen
      // weiter möglich).
      if (!request || request.gmUserId !== meta.userId || request.groupId !== meta.groupId) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Anfrage nicht gefunden' });
        return;
      }
      const computed = computeProbeForCharacter(request.targetCharId, request.source);
      if (!computed) {
        removePendingRequest(request.id);
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Für diesen Eintrag gibt es keine Probe' });
        return;
      }
      removePendingRequest(request.id);
      // Dieselben Aufräum-Events wie ein normales Annehmen — die Karte
      // verschwindet bei beiden Seiten, egal ob die angefragte Person gerade
      // verbunden ist oder es erst beim nächsten Reconnect sieht.
      sendToUserInGroup(request.groupId, request.targetUserId, { type: 'roll.pending.accepted', requestId: request.id });
      if (!request.groupRequestId) {
        sendToUserInGroup(request.groupId, request.gmUserId, { type: 'roll.pending.accepted', requestId: request.id });
      }
      // Kein msg.modifier hier — es gibt niemanden mehr, der bei der
      // Annahme selbst noch einen einträgt. Nur der schon bei der Anfrage
      // vorgegebene Modifikator (falls gesetzt) wirkt noch.
      const modifier = request.modifier ?? 0;
      const result = performProbeRoll(computed.n, computed.probeZahl, modifier);
      const roll: ProbeRollPayload = {
        mode: 'probe',
        source: request.source,
        ...verbrauche(request.targetCharId, request.source),
        label: computed.label,
        n: computed.n,
        probeZahl: computed.probeZahl,
        modifier,
        ...(computed.attrParts ? { attrParts: computed.attrParts } : {}),
        dice: result.dice,
        confirmations: result.confirmations,
        pending: result.pending,
        resolved: result.resolved,
        rawSum: result.rawSum,
        adjustedSum: result.adjustedSum,
        criticalFailureCount: result.criticalFailureCount,
        criticalFailure: result.criticalFailure,
        success: result.success,
        narrow: result.narrow,
        criticalSuccess: result.criticalSuccess,
        forcedByGm: true,
      };
      // Die anfragende Person ist hier die Spielleitung, nicht die angefragte
      // — resolveAuthor(meta, …) würde also fälschlich auf „kein Charakter"
      // zurückfallen (die Ownership-Prüfung darin greift nur bei der eigenen
      // Verbindung des Charakter-Inhabers). Der Autor steht schon vollständig
      // in der Anfrage selbst.
      const author = { userId: request.targetUserId, charId: request.targetCharId, name: request.targetCharName };
      if (request.groupRequestId) {
        const groupReq = getGroupRollRequest(request.groupRequestId);
        const done = holdGroupResult(request.groupRequestId, request.targetCharId, { kind: 'roll', author, roll });
        if (groupReq) broadcastGroupMember(groupReq, request.targetCharId, 'rolled');
        if (done && groupReq) revealGroupResults(groupReq, done.order, done.held);
      } else {
        insertFeedRoll(meta.groupId, author, request.gmUserId, 'gm_player', verrechneKosten(roll));
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.pending.decline': {
      const request = getPendingRequest(String(msg.requestId));
      if (!request || request.targetUserId !== meta.userId || request.groupId !== meta.groupId) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Anfrage nicht gefunden' });
        return;
      }
      // Ablehnen schreibt nichts — es gab ja nie einen Datenbank-Eintrag. Bei
      // einer Gruppen-Sammelanfrage ist das anders: „passt" soll sichtbar
      // werden, sobald die ganze Gruppe geantwortet hat (siehe unten).
      removePendingRequest(request.id);
      if (request.groupRequestId) {
        const groupReq = getGroupRollRequest(request.groupRequestId);
        const done = holdGroupResult(request.groupRequestId, request.targetCharId, {
          kind: 'passed',
          author: resolveAuthor(meta, request.targetCharId),
        });
        if (groupReq) broadcastGroupMember(groupReq, request.targetCharId, 'passed');
        if (done && groupReq) revealGroupResults(groupReq, done.order, done.held);
      }
      sendToUserInGroup(request.groupId, request.targetUserId, { type: 'roll.pending.declined', requestId: request.id });
      if (!request.groupRequestId) {
        sendToUserInGroup(request.groupId, request.gmUserId, { type: 'roll.pending.declined', requestId: request.id });
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'roll.pending.cancel': {
      const request = getPendingRequest(String(msg.requestId));
      // Nur die Spielleitung, die die Anfrage selbst gestellt hat — sonst
      // könnte irgendwer fremde Anfragen wegklicken.
      if (!request || request.gmUserId !== meta.userId || request.groupId !== meta.groupId) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Anfrage nicht gefunden' });
        return;
      }
      removePendingRequest(request.id);
      // Bei einer Gruppen-Sammelanfrage nimmt das Zurückziehen NUR dieses eine
      // Mitglied aus dem Aufgebot — die übrigen warten weiter (Gegenstück zum
      // Ablauf-Timeout in roll.group.request, siehe dropGroupMember dort). Kein
      // eigener UI-Weg mehr dorthin (die Gruppenkarte hat nur noch die zwei
      // Sammel-Knöpfe), aber die Route bleibt für roll.pending.expired & Co.
      // korrekt, falls sie je wieder gebraucht wird.
      if (request.groupRequestId) {
        const groupReq = getGroupRollRequest(request.groupRequestId);
        const done = dropGroupMember(request.groupRequestId, request.targetCharId);
        if (done && groupReq) revealGroupResults(groupReq, done.order, done.held);
      }
      sendToUserInGroup(request.groupId, request.targetUserId, { type: 'roll.pending.cancelled', requestId: request.id });
      if (!request.groupRequestId) {
        sendToUserInGroup(request.groupId, request.gmUserId, { type: 'roll.pending.cancelled', requestId: request.id });
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    // Virtueller Tisch — reuses this same
    // socket/room rather than a second connection. Fog/hidden redaction
    // (broadcastBuilt + the pure helpers in board.ts) covers token.*,
    // tiles.paint, highlights.paint and the 'label' half of overlay.* below;
    // board.settings.update and the 'measure' half of overlay.* stay
    // unfiltered (broadcastUngefiltert) — settings aren't secret and measure
    // shapes are deliberately NOT redacted by fog (an in-play tool, not a
    // secret-planning annotation like a label — see board.ts's overlayVisibleTo).
    case 'board.token.create': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      if (!boardCanEditTokens(board, viewer, meta.groupId)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, Marken anzulegen' });
        return;
      }
      const x = Number(msg.x);
      const y = Number(msg.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültige Position' });
        return;
      }
      const size = Math.min(6, Math.max(1, Math.round(Number(msg.size) || 1)));
      let input: Parameters<typeof createBoardToken>[1];
      if (msg.kind === 'character') {
        const char = db.prepare('SELECT id, name, chat_name, owner_user_id FROM characters WHERE id = ?').get(Number(msg.characterId)) as
          | { id: number; name: string; chat_name: string; owner_user_id: number }
          | undefined;
        if (!char || !charBelongsToRoom(char.id, meta.groupId)) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Charakter gehört nicht zu dieser Gruppe' });
          return;
        }
        // Name/owner come from the character record, never the client — a
        // player editing their own request payload could otherwise post a
        // token under someone else's name. Colour/icon are cosmetic, so a
        // client-supplied value is harmless and stays.
        input = {
          kind: 'character',
          characterId: char.id,
          ownerUserId: char.owner_user_id,
          name: char.chat_name || char.name,
          color: String(msg.color ?? '').slice(0, 20),
          icon: String(msg.icon ?? '').slice(0, 4),
          x,
          y,
          size,
        };
      } else {
        input = {
          kind: 'marker',
          characterId: null,
          ownerUserId: null,
          name: String(msg.name ?? 'Marker').slice(0, 60).trim() || 'Marker',
          color: String(msg.color ?? '').slice(0, 20),
          icon: String(msg.icon ?? '').slice(0, 4),
          x,
          y,
          size,
        };
        // Same validation as board.token.update below — a pasted copy of
        // another marker's full appearance (see the copy/paste gesture in
        // VirtualTable.tsx), marker-only, never trusted for kind: 'character'.
        if (typeof msg.radius === 'number' && Number.isFinite(msg.radius)) input.radius = Math.min(50, Math.max(0, msg.radius));
        if (typeof msg.radiusColor === 'string' && parseTileValue(msg.radiusColor)?.kind === 'color') input.radiusColor = msg.radiusColor;
        if (Array.isArray(msg.statuses)) input.statuses = msg.statuses.filter((s): s is string => typeof s === 'string' && s in BOARD_STATUS_BY_KEY);
        if (typeof msg.cover === 'string' && (msg.cover === '' || msg.cover in BOARD_COVER_BY_KEY)) input.cover = msg.cover;
        if (msg.wounds && Number.isFinite(Number(msg.wounds.small)) && Number.isFinite(Number(msg.wounds.big))) {
          input.wounds = { small: Number(msg.wounds.small), big: Number(msg.wounds.big) };
        }
        if (typeof msg.iconAsset === 'string' && (msg.iconAsset === '' || msg.iconAsset in TOKEN_ICON_BY_KEY)) input.iconAsset = msg.iconAsset;
      }
      const token = createBoardToken(board.id, input);
      const fogAtCreate = fogSet(board);
      broadcastBuilt(meta.groupId, (v) => (tokenVisibleTo(token, fogAtCreate, v) ? { type: 'board.token.created', token: toWireToken(token, v) } : null));
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.token.update': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      const existing = getBoardToken(Number(msg.tokenId));
      if (!existing || existing.boardId !== board.id) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Marke nicht gefunden' });
        return;
      }
      if (!boardCanEditTokens(board, viewer, meta.groupId, existing.ownerUserId)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, diese Marke zu bearbeiten' });
        return;
      }
      const p = msg.patch ?? {};
      const patch: Parameters<typeof updateBoardToken>[1] = {};
      if (typeof p.name === 'string') patch.name = p.name.slice(0, 60).trim();
      if (typeof p.color === 'string') patch.color = p.color.slice(0, 20);
      if (typeof p.icon === 'string') patch.icon = p.icon.slice(0, 4);
      if (typeof p.iconAsset === 'string' && (p.iconAsset === '' || p.iconAsset in TOKEN_ICON_BY_KEY)) patch.iconAsset = p.iconAsset;
      // Bewusst NICHT über den Besitzer-Bypass oben erreichbar — „hidden"
      // ist der Spielleitung vorbehalten (siehe Spaltenkommentar in db.ts),
      // die Besitzerin eines Charakters bekommt sonst dieselben Rechte wie
      // die Spielleitung, aber gerade dieses eine Feld nicht.
      if (typeof p.hidden === 'boolean' && meta.isGm) patch.hidden = p.hidden;
      if (typeof p.size === 'number') patch.size = Math.min(6, Math.max(1, Math.round(p.size)));
      if (typeof p.radius === 'number' && Number.isFinite(p.radius)) patch.radius = Math.min(50, Math.max(0, p.radius));
      if (typeof p.radiusColor === 'string' && parseTileValue(p.radiusColor)?.kind === 'color') patch.radiusColor = p.radiusColor;
      // Blickrichtung, rein kosmetisch — auf ]-360, 360[ begrenzt statt streng
      // normalisiert, das Ziehen am Griff kann kurzzeitig über 360°/unter 0°
      // hinauslaufen, ohne dass ein Sprung entsteht (siehe onTokenRotateMove).
      if (typeof p.rotation === 'number' && Number.isFinite(p.rotation)) patch.rotation = Math.max(-360, Math.min(360, p.rotation));
      // Nie unbekannte Schlüssel übernehmen — ein veralteter Client oder ein
      // manuell gebasteltes Nachricht könnte sonst Katalog-fremde Werte
      // einschleusen, die BOARD_STATUS_BY_KEY/BOARD_COVER_BY_KEY nie kennen.
      if (Array.isArray(p.statuses)) patch.statuses = p.statuses.filter((s): s is string => typeof s === 'string' && s in BOARD_STATUS_BY_KEY);
      if (typeof p.cover === 'string' && (p.cover === '' || p.cover in BOARD_COVER_BY_KEY)) patch.cover = p.cover;
      // Owner reassignment (TODO.md "show a token's current owner, and
      // allow changing it on the fly"). Marker/monster tokens ONLY — a
      // character token's owner is implied by the character's own player
      // link, never independently settable (see BoardToken.ownerUserId's
      // doc comment). Bewusst NICHT über boardCanEditTokens/permTokens
      // erreichbar wie der Rest dieses Patches — GM oder die AKTUELLE
      // Besitzerin dürfen weiterreichen, sonst niemand, unabhängig davon,
      // wer sonst diese Marke stylen darf. `null` gibt die Marke frei; ein
      // anderer Wert muss ein echtes Mitglied dieses Raums sein.
      if ('ownerUserId' in p && existing.kind === 'marker' && (meta.isGm || existing.ownerUserId === meta.userId)) {
        if (p.ownerUserId === null) patch.ownerUserId = null;
        else if (typeof p.ownerUserId === 'number' && isRoomMember(p.ownerUserId, meta.groupId)) patch.ownerUserId = p.ownerUserId;
      }
      const updated = updateBoardToken(existing.id, patch);
      if (updated) {
        const fog = fogSet(board);
        // Only `hidden` can flip visibility here (position is untouched) —
        // still computed generally via tokenVisibleTo so this stays correct
        // if that ever changes. A viewer who never had this token needs
        // 'created' (the reducer's 'updated' handler only replaces an
        // existing entry, see DicePanelProvider.tsx), one who had it and
        // loses it needs 'deleted', and unchanged visibility keeps 'updated'.
        broadcastBuilt(meta.groupId, (v) => {
          const wasVisible = tokenVisibleTo(existing, fog, v);
          const nowVisible = tokenVisibleTo(updated, fog, v);
          if (!nowVisible) return wasVisible ? { type: 'board.token.deleted', tokenId: updated.id } : null;
          if (wasVisible) return { type: 'board.token.updated', token: toWireToken(updated, v) };
          return { type: 'board.token.created', token: toWireToken(updated, v) };
        });
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.token.move': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      const existing = getBoardToken(Number(msg.tokenId));
      if (!existing || existing.boardId !== board.id) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Marke nicht gefunden' });
        return;
      }
      if (!boardCanMoveToken(board, viewer, meta.groupId, existing.ownerUserId)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, Marken zu verschieben' });
        return;
      }
      const x = Number(msg.x);
      const y = Number(msg.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültige Position' });
        return;
      }
      // One message per drag — the client renders the whole drag locally and
      // only sends the dropped-at position (see VirtualTable.tsx), so there's
      // nothing to debounce or re-broadcast mid-drag: write and tell the room once.
      moveBoardToken(existing.id, existing.boardId, x, y);
      const moved = { ...existing, x, y };
      const fogAtMove = fogSet(board);
      // Moving into/out of a fogged cell is the plan's headline fog example:
      // players get 'removed' walking in, 'created' walking out — same
      // visibility-transition shape as board.token.update above.
      broadcastBuilt(meta.groupId, (v) => {
        const wasVisible = tokenVisibleTo(existing, fogAtMove, v);
        const nowVisible = tokenVisibleTo(moved, fogAtMove, v);
        if (!nowVisible) return wasVisible ? { type: 'board.token.deleted', tokenId: moved.id } : null;
        // fromX/fromY: the pre-move cell (TODO.md "Broadcast a token's step
        // trail to everyone at the table") — every receiving client derives
        // the same trail locally via chebyshevPath, no path over the wire.
        if (wasVisible) return { type: 'board.token.updated', token: toWireToken(moved, v), fromX: existing.x, fromY: existing.y };
        return { type: 'board.token.created', token: toWireToken(moved, v), fromX: existing.x, fromY: existing.y };
      });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.token.delete': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      const existing = getBoardToken(Number(msg.tokenId));
      if (!existing || existing.boardId !== board.id) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Marke nicht gefunden' });
        return;
      }
      if (!boardCanEditTokens(board, viewer, meta.groupId, existing.ownerUserId)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, diese Marke zu löschen' });
        return;
      }
      deleteBoardToken(existing.id);
      const fogAtDelete = fogSet(board);
      // Only tell a viewer who could actually see this token that it's gone
      // — nothing else about it leaks (not even that an id existed) to one
      // who couldn't.
      broadcastBuilt(meta.groupId, (v) => (tokenVisibleTo(existing, fogAtDelete, v) ? { type: 'board.token.deleted', tokenId: existing.id } : null));
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    // House-rule wound tracking (TODO.md "Wound tracking / count-display on
    // VTT tokens") — absolute values so both the ±1 buttons and a typed edit
    // reuse this one message. A CHARACTER token is deliberately NOT
    // boardCanEditTokens/permTokens like board.token.update above: the
    // population there is the SAME as wounds' own visibility (owner + GM
    // only), a stricter, always-private case even on a board where "all"
    // may otherwise edit tokens (see TokenWounds's doc comment). A MARKER
    // token's wounds are public, so editing follows the ordinary token-edit
    // rights instead.
    case 'board.token.wounds.set': {
      const board = getOrCreateBoard(meta.groupId);
      const existing = getBoardToken(Number(msg.tokenId));
      if (!existing || existing.boardId !== board.id) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Marke nicht gefunden' });
        return;
      }
      if (existing.characterId == null) {
        const viewer = { userId: meta.userId, isGm: meta.isGm };
        if (!boardCanEditTokens(board, viewer, meta.groupId, existing.ownerUserId)) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, diese Marke zu bearbeiten' });
          return;
        }
      } else if (!meta.isGm && existing.ownerUserId !== meta.userId) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Besitzerin oder die Spielleitung trägt Wunden ein' });
        return;
      }
      const small = Number(msg.small);
      const big = Number(msg.big);
      if (!Number.isFinite(small) || !Number.isFinite(big)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültiger Wert' });
        return;
      }
      const updated = setBoardTokenWounds(existing.id, { small, big });
      if (existing.characterId != null) meldeCharakter(existing.characterId);
      if (updated) {
        const fog = fogSet(board);
        // Same "whoever can see the token at all" filter as every other
        // token field update — toWireToken's own woundsVisibleTo call keeps a
        // character token's counts private to owner+GM for everyone else.
        broadcastBuilt(meta.groupId, (v) => (tokenVisibleTo(updated, fog, v) ? { type: 'board.token.updated', token: toWireToken(updated, v) } : null));
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.settings.update': {
      if (!meta.isGm) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung ändert die Karten-Rechte' });
        return;
      }
      const board = getOrCreateBoard(meta.groupId);
      const p = msg.patch ?? {};
      const isPerm = (v: unknown): v is 'gm' | 'all' => v === 'gm' || v === 'all';
      // Reine Notbremse gegen eine erfundene Nachricht (siehe die 10000-Zellen-
      // Grenze bei board.tiles.paint) — kein fachlicher Deckel, siehe TODO/Plan:
      // die tatsächliche Grenze ist unklar und bleibt bewusst offen.
      const isGridSize = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000;
      const patch: Parameters<typeof updateBoardSettings>[1] = {};
      if (isPerm(p.permTiles)) patch.permTiles = p.permTiles;
      if (isPerm(p.permLabels)) patch.permLabels = p.permLabels;
      if (isPerm(p.permTokens)) patch.permTokens = p.permTokens;
      if (isPerm(p.permImages)) patch.permImages = p.permImages;
      if (isPerm(p.permMove)) patch.permMove = p.permMove;
      if (isPerm(p.permPlans)) patch.permPlans = p.permPlans;
      if (isGridSize(p.cols)) patch.cols = p.cols;
      if (isGridSize(p.rows)) patch.rows = p.rows;
      const updated = updateBoardSettings(board.id, patch);
      broadcastUngefiltert(meta.groupId, { type: 'board.settings.updated', board: toWireBoard(updated) });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    // Scenes: hard-coded GM-only.
    case 'board.scene.list':
    case 'board.scene.create':
    case 'board.scene.rename':
    case 'board.scene.delete':
    case 'board.scene.switch': {
      if (!boardCanManageScenes({ userId: meta.userId, isGm: meta.isGm })) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung verwaltet Szenen' });
        return;
      }
      const activeBefore = getOrCreateBoard(meta.groupId);
      if (msg.type === 'board.scene.create') {
        // Lands the room on the blank scene right away rather than leaving the
        // GM to switch to it by hand (a judgment call, see the concept doc).
        const created = createBoardScene(meta.groupId, msg.name);
        setActiveBoardScene(meta.groupId, created.id);
        broadcastScene(meta.groupId);
      } else if (msg.type === 'board.scene.rename') {
        const target = getBoardById(Number(msg.boardId));
        if (!target || target.groupId !== meta.groupId) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Szene nicht gefunden' });
          return;
        }
        const renamed = renameBoardScene(target.id, msg.name)!;
        if (renamed.id === activeBefore.id) broadcastUngefiltert(meta.groupId, { type: 'board.settings.updated', board: toWireBoard(renamed) });
      } else if (msg.type === 'board.scene.delete') {
        const target = getBoardById(Number(msg.boardId));
        if (!target || target.groupId !== meta.groupId) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Szene nicht gefunden' });
          return;
        }
        if (deleteBoardScene(target.id) === 'last') {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Die letzte Szene kann nicht gelöscht werden' });
          return;
        }
        // Deleting the scene the room is standing on moves everyone off it.
        if (target.id === activeBefore.id) broadcastScene(meta.groupId);
      } else if (msg.type === 'board.scene.switch') {
        // setActiveScene validates the id belongs to THIS room, never trust the client's boardId.
        if (!setActiveBoardScene(meta.groupId, Number(msg.boardId))) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Szene nicht gefunden' });
          return;
        }
        if (Number(msg.boardId) !== activeBefore.id) broadcastScene(meta.groupId);
      }
      send(ws, { type: 'board.scene.list.result', scenes: sceneSummaries(meta.groupId) });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.tiles.paint': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      if (!boardCanPaint(board, viewer, meta.groupId)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, Kacheln zu bemalen' });
        return;
      }
      const raw = msg.cells ?? {};
      // Nie unbekannten Kram übernehmen: eine ungültige Zellen-Adresse, eine
      // Zelle außerhalb des Bretts, oder ein Wert, den parseTileValue nicht
      // kennt (außer der leere String, das ist Radieren) — still übersprungen
      // statt die ganze Nachricht abzulehnen, wie parseTileValue selbst schon
      // tolerant gegenüber Ausreißern ist. 10000 = das größte je erlaubte
      // Brett (100×100), als reine Notbremse gegen eine erfundene Nachricht.
      const cells: Record<string, string> = {};
      let n = 0;
      for (const [key, value] of Object.entries(raw)) {
        if (n >= 10000) break;
        if (typeof value !== 'string') continue;
        const cell = parseCellKey(key);
        if (!cell || cell.x < 0 || cell.y < 0 || cell.x >= board.cols || cell.y >= board.rows) continue;
        if (value !== '' && !parseTileValue(value)) continue;
        cells[key] = value;
        n++;
      }
      if (n === 0) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine gültigen Zellen' });
        return;
      }
      paintBoardTiles(board.id, cells);
      const fogAtPaint = fogSet(board);
      // A painted cell that's currently fogged is withheld from players
      // entirely (see redactCells) — GM still gets the full stroke.
      broadcastBuilt(meta.groupId, (v) => {
        const redacted = redactCells(cells, fogAtPaint, v);
        return Object.keys(redacted).length > 0 ? { type: 'board.tiles.painted', cells: redacted } : null;
      });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.highlights.paint': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      if (!boardCanHighlightTiles(viewer)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, Felder einzufärben' });
        return;
      }
      const raw = msg.cells ?? {};
      // Gleiche Toleranz wie board.tiles.paint, aber nur Farbwerte zulässig —
      // eine Textur/Asset-Kachel ergibt auf der Einfärbe-Ebene keinen Sinn.
      const cells: Record<string, string> = {};
      let n = 0;
      for (const [key, value] of Object.entries(raw)) {
        if (n >= 10000) break;
        if (typeof value !== 'string') continue;
        const cell = parseCellKey(key);
        if (!cell || cell.x < 0 || cell.y < 0 || cell.x >= board.cols || cell.y >= board.rows) continue;
        if (value !== '' && parseTileValue(value)?.kind !== 'color') continue;
        cells[key] = value;
        n++;
      }
      if (n === 0) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine gültigen Zellen' });
        return;
      }
      paintBoardHighlights(board.id, cells);
      const fogAtHighlight = fogSet(board);
      // Same fog redaction as tiles.paint — a GM tint over a fogged cell
      // would otherwise leak the room's shape to players who can't see the
      // tile itself.
      broadcastBuilt(meta.groupId, (v) => {
        const redacted = redactCells(cells, fogAtHighlight, v);
        return Object.keys(redacted).length > 0 ? { type: 'board.highlights.painted', cells: redacted } : null;
      });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.overlay.create': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      // Der Wire-Typ kennt heute 'label'/'measure', aber msg kam als beliebiges
      // JSON herein — ein handgebasteltes Paket könnte trotzdem etwas anderes
      // schicken, deshalb zur Laufzeit prüfen statt dem Typsystem zu trauen.
      const kind = msg.kind as string;
      if (kind === 'label') {
        if (!boardCanLabel(board, viewer, meta.groupId)) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, Beschriftungen anzulegen' });
          return;
        }
        const x = Number((msg.data as { x?: unknown })?.x);
        const y = Number((msg.data as { y?: unknown })?.y);
        // Nicht auf cols/rows geprüft — eine Beschriftung ist Inhalt wie eine
        // Marke oder ein Bild, kein Gitter-Mechanismus (siehe measurePoint).
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültige Position' });
          return;
        }
        const text = String((msg.data as { text?: unknown })?.text ?? '').slice(0, 80);
        const overlay = createBoardOverlay(board.id, 'label', { x, y, text });
        const fogAtLabel = fogSet(board);
        // GM plans maps secretly (developer's call): a label the GM drops on
        // a currently-fogged cell never reaches a player at all.
        broadcastBuilt(meta.groupId, (v) =>
          labelVisibleTo(overlay.data as LabelOverlayData, fogAtLabel, v) ? { type: 'board.overlay.created', overlay: toWireOverlay(overlay) } : null,
        );
        send(ws, { type: 'ack', reqId: msg.reqId });
        return;
      }
      if (kind === 'measure') {
        // Messen ist immer 'all' — jeder Raum-Teilnehmer darf, siehe canMeasure.
        if (!boardCanMeasure()) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, zu messen' });
          return;
        }
        const data = validateMeasureData(msg.data);
        if (!data) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültige Messform' });
          return;
        }
        // Cap active measure shapes per player at MEASURE_OVERLAY_CAP (see
        // "Limit active measure shapes per player" in TODO.md) — one global
        // count across all shape kinds, not per-kind. GM exempt/unlimited,
        // same "GM isn't bound by a player-facing limit" shape as everything
        // else hard-coded to isGm rather than a perm_*. Deleting an existing
        // shape stays unrestricted (board.overlay.delete below has no
        // ownership gate), so a capped player can always free a slot
        // themselves rather than being stuck.
        if (!meta.isGm && countBoardOverlaysByOwner(board.id, meta.userId) >= MEASURE_OVERLAY_CAP) {
          send(ws, { type: 'error', reqId: msg.reqId, message: `Maximum von ${MEASURE_OVERLAY_CAP} Formen erreicht` });
          return;
        }
        const overlay = createBoardOverlay(board.id, 'measure', data, meta.userId);
        broadcastUngefiltert(meta.groupId, { type: 'board.overlay.created', overlay: toWireOverlay(overlay) });
        send(ws, { type: 'ack', reqId: msg.reqId });
        return;
      }
      send(ws, { type: 'error', reqId: msg.reqId, message: 'Unbekannte Beschriftungsart' });
      return;
    }
    case 'board.overlay.update': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      const existing = getBoardOverlay(Number(msg.overlayId));
      if (!existing || existing.boardId !== board.id) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Objekt nicht gefunden' });
        return;
      }
      if (existing.kind === 'label') {
        if (!boardCanLabel(board, viewer, meta.groupId)) {
          send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, Beschriftungen zu bearbeiten' });
          return;
        }
        const p = (msg.patch ?? {}) as Record<string, unknown>;
        const patch: Record<string, unknown> = {};
        // Nicht auf cols/rows geklemmt — siehe die create-Seite oben.
        if (typeof p.x === 'number' && Number.isFinite(p.x)) patch.x = p.x;
        if (typeof p.y === 'number' && Number.isFinite(p.y)) patch.y = p.y;
        if (typeof p.text === 'string') patch.text = p.text.slice(0, 80);
        const updated = updateBoardOverlay(existing.id, patch);
        if (updated) {
          const fog = fogSet(board);
          // Same visibility-transition shape as a token move: dragging a
          // label into/out of a fogged cell needs 'created'/'deleted', not
          // 'updated', for a viewer who didn't already have it (see the
          // reducer comment on board.token.update above).
          broadcastBuilt(meta.groupId, (v) => {
            const wasVisible = labelVisibleTo(existing.data as LabelOverlayData, fog, v);
            const nowVisible = labelVisibleTo(updated.data as LabelOverlayData, fog, v);
            if (!nowVisible) return wasVisible ? { type: 'board.overlay.deleted', overlayId: updated.id } : null;
            if (wasVisible) return { type: 'board.overlay.updated', overlay: toWireOverlay(updated) };
            return { type: 'board.overlay.created', overlay: toWireOverlay(updated) };
          });
        }
        send(ws, { type: 'ack', reqId: msg.reqId });
        return;
      }
      // measure: eine Bewegung/Größenänderung schickt die ganze neue `data`
      // (siehe Protokoll-Kommentar) statt einzelner Felder — validateMeasureData
      // verlangt deshalb ein vollständiges, gültiges Objekt, kein Teil-Patch.
      if (!boardCanMeasure()) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, zu messen' });
        return;
      }
      const data = validateMeasureData(msg.patch);
      if (!data) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültige Messform' });
        return;
      }
      const updated = updateBoardOverlay(existing.id, data);
      if (updated) broadcastUngefiltert(meta.groupId, { type: 'board.overlay.updated', overlay: toWireOverlay(updated) });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.overlay.delete': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      const existing = getBoardOverlay(Number(msg.overlayId));
      if (!existing || existing.boardId !== board.id) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Objekt nicht gefunden' });
        return;
      }
      const allowed = existing.kind === 'label' ? boardCanLabel(board, viewer, meta.groupId) : boardCanMeasure();
      if (!allowed) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, das zu löschen' });
        return;
      }
      deleteBoardOverlay(existing.id);
      if (existing.kind === 'label') {
        const fog = fogSet(board);
        // Same "only tell whoever could actually see it" rule as a token delete.
        broadcastBuilt(meta.groupId, (v) =>
          labelVisibleTo(existing.data as LabelOverlayData, fog, v) ? { type: 'board.overlay.deleted', overlayId: existing.id } : null,
        );
      } else {
        broadcastUngefiltert(meta.groupId, { type: 'board.overlay.deleted', overlayId: existing.id });
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.image.create': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      if (!boardCanEditImages(board, viewer, meta.groupId)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, Bilder auf den Tisch zu legen' });
        return;
      }
      const assetSlug = String(msg.assetSlug ?? '');
      // The asset must exist, belong to THIS board, and have come through the
      // upload endpoint (ownerType 'board') — a client can't place someone
      // else's wiki/character picture just by knowing its slug.
      const asset = ladeAsset(assetSlug);
      if (!asset || asset.ownerType !== 'board' || asset.ownerId !== board.id) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Bild nicht gefunden' });
        return;
      }
      const x = Number(msg.x);
      const y = Number(msg.y);
      const w = Number(msg.w);
      const h = Number(msg.h);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültige Platzierung' });
        return;
      }
      const modus = msg.modus === 'hintergrund' ? 'hintergrund' : 'objekt';
      const rotation = Number.isFinite(Number(msg.rotation)) ? Number(msg.rotation) : 0;
      const opacity = Number.isFinite(Number(msg.opacity)) ? Math.min(1, Math.max(0, Number(msg.opacity))) : 1;
      const image = createBoardImage(board.id, { assetSlug, modus, x, y, w, h, rotation, opacity });
      // Freshly placed, never hidden yet — a plain broadcastUngefiltert would
      // also be correct today, but building it through the same visible/not
      // check as everything else keeps this correct if create ever grows a
      // hidden-at-creation option.
      broadcastBuilt(meta.groupId, (v) => (redactImages([image], v).length > 0 ? { type: 'board.image.created', image: toWireImage(image) } : null));
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.image.update': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      const existing = getBoardImage(Number(msg.imageId));
      if (!existing || existing.boardId !== board.id) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Bild nicht gefunden' });
        return;
      }
      if (!boardCanEditImages(board, viewer, meta.groupId)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, dieses Bild zu bearbeiten' });
        return;
      }
      const p = msg.patch ?? {};
      const patch: Parameters<typeof updateBoardImage>[1] = {};
      if (p.modus === 'objekt' || p.modus === 'hintergrund') patch.modus = p.modus;
      if (typeof p.x === 'number' && Number.isFinite(p.x)) patch.x = p.x;
      if (typeof p.y === 'number' && Number.isFinite(p.y)) patch.y = p.y;
      if (typeof p.w === 'number' && Number.isFinite(p.w) && p.w > 0) patch.w = p.w;
      if (typeof p.h === 'number' && Number.isFinite(p.h) && p.h > 0) patch.h = p.h;
      if (typeof p.rotation === 'number' && Number.isFinite(p.rotation)) patch.rotation = p.rotation;
      if (typeof p.opacity === 'number' && Number.isFinite(p.opacity)) patch.opacity = Math.min(1, Math.max(0, p.opacity));
      if (typeof p.z === 'number' && Number.isFinite(p.z)) patch.z = Math.round(p.z);
      // Same GM-only carve-out as a token's hidden flag (see board.token.update
      // above) — the one all-or-nothing fog escape hatch for images.
      if (typeof p.hidden === 'boolean' && meta.isGm) patch.hidden = p.hidden;
      const updated = updateBoardImage(existing.id, patch);
      if (updated) {
        // Same visibility-transition shape as a token update: only `hidden`
        // can flip visibility here, but computed generally via redactImages
        // so this stays correct if that ever changes.
        broadcastBuilt(meta.groupId, (v) => {
          const wasVisible = redactImages([existing], v).length > 0;
          const nowVisible = redactImages([updated], v).length > 0;
          if (!nowVisible) return wasVisible ? { type: 'board.image.deleted', imageId: updated.id } : null;
          if (wasVisible) return { type: 'board.image.updated', image: toWireImage(updated) };
          return { type: 'board.image.created', image: toWireImage(updated) };
        });
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.image.delete': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      const existing = getBoardImage(Number(msg.imageId));
      if (!existing || existing.boardId !== board.id) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Bild nicht gefunden' });
        return;
      }
      if (!boardCanEditImages(board, viewer, meta.groupId)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine Berechtigung, dieses Bild zu löschen' });
        return;
      }
      deleteBoardImage(existing.id);
      // Cross-database bookkeeping (SQLite has no cross-database CASCADE) —
      // the board_images row is gone, now the bytes in helden-assets.db too.
      loescheAsset(existing.assetSlug);
      broadcastBuilt(meta.groupId, (v) => (redactImages([existing], v).length > 0 ? { type: 'board.image.deleted', imageId: existing.id } : null));
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.fog.set': {
      if (!boardCanEditFog({ userId: meta.userId, isGm: meta.isGm })) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung ändert den Nebel' });
        return;
      }
      const board = getOrCreateBoard(meta.groupId);
      const raw = msg.cells ?? {};
      // Same tolerance/cap as board.tiles.paint — silently drop what doesn't
      // fit rather than reject the whole message.
      const delta: Record<string, boolean> = {};
      let n = 0;
      for (const [key, value] of Object.entries(raw)) {
        if (n >= 10000) break;
        if (typeof value !== 'boolean') continue;
        const cell = parseCellKey(key);
        if (!cell || cell.x < 0 || cell.y < 0 || cell.x >= board.cols || cell.y >= board.rows) continue;
        delta[key] = value;
        n++;
      }
      if (n === 0) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Keine gültigen Zellen' });
        return;
      }
      const { board: updatedBoard, revealedCells, hiddenCells } = setBoardFog(board.id, delta);
      if (revealedCells.length === 0 && hiddenCells.length === 0) {
        send(ws, { type: 'ack', reqId: msg.reqId });
        return;
      }
      // The mask itself is public — every viewer, GM and players alike, gets
      // the same delta unfiltered (see the plan: "the fog set itself is
      // public"). What's now UNDER a revealed/hidden cell is a separate,
      // per-viewer concern handled below.
      broadcastUngefiltert(meta.groupId, { type: 'board.fog.updated', cells: delta });

      if (revealedCells.length > 0) {
        const revealedSet = new Set(revealedCells);
        const tiles = JSON.parse(updatedBoard.tilesJson || '{}') as Record<string, string>;
        const revealedTiles: Record<string, string> = {};
        for (const key of revealedCells) if (tiles[key] !== undefined) revealedTiles[key] = tiles[key];
        const highlights = JSON.parse(updatedBoard.highlightsJson || '{}') as Record<string, string>;
        const revealedHighlights: Record<string, string> = {};
        for (const key of revealedCells) if (highlights[key] !== undefined) revealedHighlights[key] = highlights[key];
        // Players never had these — GM already does, so skip it there too
        // (redundant data over the wire for no reason).
        if (Object.keys(revealedTiles).length > 0) {
          broadcastBuilt(meta.groupId, (v) => (v.isGm ? null : { type: 'board.tiles.painted', cells: revealedTiles }));
        }
        if (Object.keys(revealedHighlights).length > 0) {
          broadcastBuilt(meta.groupId, (v) => (v.isGm ? null : { type: 'board.highlights.painted', cells: revealedHighlights }));
        }
        for (const token of loadBoardTokens(board.id)) {
          if (token.hidden || !tokenCellsIntersect(token, revealedSet)) continue;
          broadcastBuilt(meta.groupId, (v) => (v.isGm ? null : { type: 'board.token.created', token: toWireToken(token, v) }));
        }
        for (const overlay of loadBoardOverlays(board.id)) {
          if (overlay.kind !== 'label') continue;
          const cell = overlayCell(overlay.data as LabelOverlayData);
          if (!revealedSet.has(cellKey(cell.x, cell.y))) continue;
          broadcastBuilt(meta.groupId, (v) => (v.isGm ? null : { type: 'board.overlay.created', overlay: toWireOverlay(overlay) }));
        }
      }
      if (hiddenCells.length > 0) {
        const hiddenSet = new Set(hiddenCells);
        for (const token of loadBoardTokens(board.id)) {
          if (token.hidden || !tokenCellsIntersect(token, hiddenSet)) continue;
          broadcastBuilt(meta.groupId, (v) => (v.isGm ? null : { type: 'board.token.deleted', tokenId: token.id }));
        }
        for (const overlay of loadBoardOverlays(board.id)) {
          if (overlay.kind !== 'label') continue;
          const cell = overlayCell(overlay.data as LabelOverlayData);
          if (!hiddenSet.has(cellKey(cell.x, cell.y))) continue;
          broadcastBuilt(meta.groupId, (v) => (v.isGm ? null : { type: 'board.overlay.deleted', overlayId: overlay.id }));
        }
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    // Initiative and rounds (turn-pointer design). Roster add/remove/setBasis and starting/ending
    // combat are GM-only (boardCanManageInitiative, hard-coded — see its
    // comment in boardAccess.ts). board.turn.next is the one exception — the
    // GM OR the current combatant's own owner may call it, same owner-bypass
    // shape as board.token.move above. Every mutation re-broadcasts the
    // WHOLE roster (+ round/turnIndex) per viewer (broadcastInitiative)
    // rather than a per-entry delta — the list is always short, and this
    // keeps the fog/hidden-token filtering in one place instead of
    // duplicated per message type.
    case 'board.initiative.add': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      if (!boardCanManageInitiative(viewer)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung verwaltet die Initiative' });
        return;
      }
      const token = getBoardToken(Number(msg.tokenId));
      if (!token || token.boardId !== board.id) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Marke nicht gefunden' });
        return;
      }
      const mode = msg.mode === 'surprise' ? 'surprise' : 'normal';
      addBoardInitiativeEntry(board.id, token, mode);
      broadcastInitiative(meta.groupId, board.id);
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.initiative.remove': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      if (!boardCanManageInitiative(viewer)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung verwaltet die Initiative' });
        return;
      }
      removeBoardInitiativeEntry(board.id, Number(msg.tokenId));
      broadcastInitiative(meta.groupId, board.id);
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.initiative.setBasis': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      if (!boardCanManageInitiative(viewer)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung setzt die Initiative-Basis' });
        return;
      }
      const basis = Number(msg.basis);
      if (!Number.isFinite(basis)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültiger Wert' });
        return;
      }
      setBoardInitiativeBasis(board.id, Number(msg.tokenId), Math.round(Math.min(99, Math.max(-99, basis))));
      broadcastInitiative(meta.groupId, board.id);
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.combat.start': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      if (!boardCanManageInitiative(viewer)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung startet den Kampf' });
        return;
      }
      if (board.round > 0) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Der Kampf läuft bereits' });
        return;
      }
      if (loadBoardInitiative(board.id).length === 0) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Noch niemand in der Kampfliste' });
        return;
      }
      startBoardCombat(board.id);
      broadcastInitiative(meta.groupId, board.id);
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.combat.end': {
      const board = getOrCreateBoard(meta.groupId);
      const viewer = { userId: meta.userId, isGm: meta.isGm };
      if (!boardCanManageInitiative(viewer)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung beendet den Kampf' });
        return;
      }
      endBoardCombat(board.id);
      broadcastInitiative(meta.groupId, board.id);
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.turn.next': {
      const board = getOrCreateBoard(meta.groupId);
      if (board.round <= 0) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Der Kampf hat noch nicht begonnen' });
        return;
      }
      const active = activeTurnOrder(loadBoardInitiative(board.id));
      if (active.length === 0) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Niemand ist an der Reihe' });
        return;
      }
      const current = active[Math.min(board.turnIndex, active.length - 1)];
      const currentToken = getBoardToken(current.tokenId);
      if (!meta.isGm && currentToken?.ownerUserId !== meta.userId) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Nur die Spielleitung oder die aktuell Handelnde ist an der Reihe' });
        return;
      }
      const roundBefore = board.round;
      advanceBoardTurn(board.id);
      broadcastInitiative(meta.groupId, board.id);
      // A round wrap silently decremented EVERY connected user's round
      // trackers server-side (stepTurn -> decrementRoundTrackers in
      // board.ts) — each owner needs their own refreshed list, not just the
      // caller who happened to advance the turn. Fully private, so this
      // walks the room's connections directly rather than a single
      // broadcast.
      if (getOrCreateBoard(meta.groupId).round !== roundBefore) {
        const room = rooms.get(meta.groupId);
        if (room) {
          const notified = new Set<number>();
          for (const sock of room) {
            const uid = socketMeta.get(sock)?.userId;
            if (uid == null || notified.has(uid)) continue;
            notified.add(uid);
            broadcastRoundTrackersToUser(meta.groupId, board.id, uid);
          }
        }
      }
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.view.center': {
      const x = Number(msg.x);
      const y = Number(msg.y);
      const zoom = Number(msg.zoom);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültige Ansicht' });
        return;
      }
      // Ephemeral event, not board state — nothing is written, so a client
      // that joins a moment later never sees it (see "Persisted vs
      // ephemeral" in the plan). Same message to everyone, sender included —
      // no reason to special-case who gets told.
      broadcastUngefiltert(meta.groupId, { type: 'board.view.centered', x, y, zoom, by: meta.displayName });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.cell.ping': {
      const board = getOrCreateBoard(meta.groupId);
      const x = Number(msg.x);
      const y = Number(msg.y);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= board.cols || y >= board.rows) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültige Position' });
        return;
      }
      // Ephemeral, same as board.view.center above — nothing written, same
      // broadcast reaches everyone including the sender.
      broadcastUngefiltert(meta.groupId, { type: 'board.cell.pinged', x, y, by: meta.displayName });
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    // Round trackers (TODO.md "Round tracker for spell duration"). Available
    // to everyone, not just the GM — no perm_ setting or canManageInitiative gate at
    // all, since a tracker is purely personal record-keeping (see
    // BoardRoundTracker's doc comment in shared/src/boardProtocol.ts).
    // create/setCount/delete all reply with the caller's OWN full list via
    // broadcastRoundTrackersToUser rather than a per-item message — same
    // "small list, full replace" shape as board.initiative.updated.
    case 'board.roundTracker.create': {
      const board = getOrCreateBoard(meta.groupId);
      const label = typeof msg.label === 'string' ? msg.label.slice(0, 100) : '';
      const startCount = Number(msg.startCount);
      if (!Number.isFinite(startCount)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültiger Startwert' });
        return;
      }
      createBoardRoundTracker(board.id, meta.userId, label, Math.round(startCount));
      broadcastRoundTrackersToUser(meta.groupId, board.id, meta.userId);
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.roundTracker.setCount': {
      const board = getOrCreateBoard(meta.groupId);
      const count = Number(msg.count);
      if (!Number.isFinite(count)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Ungültiger Wert' });
        return;
      }
      const tracker = setBoardRoundTrackerCount(Number(msg.trackerId), meta.userId, Math.round(count));
      if (!tracker) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Zähler nicht gefunden' });
        return;
      }
      broadcastRoundTrackersToUser(meta.groupId, board.id, meta.userId);
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    case 'board.roundTracker.delete': {
      const board = getOrCreateBoard(meta.groupId);
      if (!deleteBoardRoundTracker(Number(msg.trackerId), meta.userId)) {
        send(ws, { type: 'error', reqId: msg.reqId, message: 'Zähler nicht gefunden' });
        return;
      }
      broadcastRoundTrackersToUser(meta.groupId, board.id, meta.userId);
      send(ws, { type: 'ack', reqId: msg.reqId });
      return;
    }
    default: {
      // Alle bekannten Typen sind oben abgehandelt — TypeScript hält diesen
      // Zweig deshalb für unerreichbar. Zur Laufzeit ist er es nicht: die
      // Nachricht kam als beliebiges JSON herein.
      const unknown = msg as { reqId?: unknown };
      if (typeof unknown.reqId === 'string') {
        send(ws, { type: 'error', reqId: unknown.reqId, message: 'Unbekannte Anfrage' });
      }
    }
  }
}

export function attachWsServer(server: http.Server): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    const url = new URL(req.url ?? '', 'http://localhost');
    // Everything outside the room (dice, chat, table, presence): live/hub.ts.
    if (liveUpgrade(req, socket, head, url)) return;
    const match = /^\/ws\/groups\/(\d+)$/.exec(url.pathname);
    if (!match) {
      socket.destroy();
      return;
    }
    const groupId = Number(match[1]);

    // getSessionToken only reads req.headers.cookie — an upgrade request has
    // the same shape as an Express Request there, just not the same TS type.
    const token = getSessionToken(req as unknown as Parameters<typeof getSessionToken>[0]);
    const user = token ? userForToken(token) : null;
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    const groupExists = !!db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId);
    if (!groupExists || (!user.isGm && !isRoomMember(user.id, groupId))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      socketMeta.set(ws, { userId: user.id, isGm: user.isGm, displayName: user.displayName, groupId, rateLimit: rateLimitFor(user.id) });
      let room = rooms.get(groupId);
      if (!room) {
        room = new Set();
        rooms.set(groupId, room);
      }
      // Wer schon im Raum ist, VOR dem Hinzufügen dieser Socket ermitteln —
      // sonst zählte man sich selbst mit.
      const othersBefore = new Map<number, string>();
      for (const socket of room) {
        const m = socketMeta.get(socket);
        if (m) othersBefore.set(m.userId, m.displayName);
      }
      room.add(ws);
      // Another tab or device of the same user is already here: this is no
      // arrival, so no announcement, and the user is not listed among the
      // "others" in their own snapshot.
      const schonDa = othersBefore.delete(user.id);

      // Nur für diesen einen, gerade verbundenen Nutzer sichtbar — siehe
      // presence.snapshot im Protokoll.
      send(ws, { type: 'presence.snapshot', names: [...othersBefore.values()].sort((a, b) => a.localeCompare(b, 'de')) });

      // „X ist beigetreten" an alle SCHON verbundenen — aber nur bei einer
      // echten Rückkehr, kein bloßes Reconnect-Aufflackern kurz nach dem
      // eigenen letzten Verbindungsabbruch in diesem Raum (siehe RECONNECT_GRACE_MS),
      // und nicht, wenn die Person in einem anderen Tab schon verbunden ist.
      const key = leftKey(groupId, user.id);
      const leftAt = lastLeftRoom.get(key);
      if (!schonDa && (leftAt === undefined || Date.now() - leftAt >= RECONNECT_GRACE_MS)) {
        for (const socket of room) {
          if (socket === ws) continue;
          send(socket, { type: 'presence.joined', name: user.displayName });
        }
      }

      // Offene Anfragen nachreichen — wer nach dem Anfragen neu lädt oder die
      // Verbindung verliert, soll die Karte wiedersehen. Ein Zweig einer
      // Gruppen-Sammelanfrage NUR für den angefragten Spieler selbst — die
      // Spielleitung sieht ihn nicht einzeln, sondern über die EINE
      // roll.group.created-Karte gleich darunter (siehe groupRollRequestsFor).
      for (const request of pendingRequestsFor(groupId, user.id)) {
        if (request.groupRequestId && request.targetUserId !== user.id) continue;
        send(ws, { type: 'roll.pending.created', request });
      }
      for (const groupRequest of groupRollRequestsFor(groupId, user.id)) {
        send(ws, { type: 'roll.group.created', request: groupRequest });
      }
      // Kooperationsprobe-Pools sind für ALLE in der Gruppe sichtbar, nicht
      // nur für die vorschlagende Person — anders als die beiden oben also
      // ungefiltert an jeden neu Verbundenen.
      for (const pool of coopPoolsFor(groupId)) {
        send(ws, { type: 'roll.coop.created', pool });
      }

      let alive = true;
      ws.on('pong', () => {
        alive = true;
      });
      const heartbeat = setInterval(() => {
        if (!alive) {
          ws.terminate();
          return;
        }
        alive = false;
        ws.ping();
      }, 30_000);

      ws.on('close', () => {
        clearInterval(heartbeat);
        room?.delete(ws);
        // Nur vermerken, wenn das die LETZTE Socket dieses Nutzers in diesem
        // Raum war — mehrere Tabs/Geräte zählen als weiter verbunden.
        const stillHere = room && [...room].some((s) => socketMeta.get(s)?.userId === user.id);
        if (!stillHere) lastLeftRoom.set(leftKey(groupId, user.id), Date.now());
        if (room && room.size === 0) rooms.delete(groupId);
        socketMeta.delete(ws);
      });
      ws.on('message', (data) => handleMessage(ws, data));
    });
  });
}
