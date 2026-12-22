import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  ClientToServerMessage,
  CoopPoolRequest,
  FeedEntry,
  GroupRollRequest,
  KinoAuftrag,
  PendingRollRequest,
  PoolMode,
  ProbeSource,
  RollVisibility,
  ServerToClientMessage,
} from '@shared/diceProtocol';
import type { BoardImage, BoardInitiative, BoardOverlay, BoardRoundTracker, BoardSceneSummary, BoardSettings, BoardToken, ImageModus, LabelOverlayData, MeasureOverlayData } from '@shared/boardProtocol';
import { CHIME_STANDARD, type TonWahl, alsTonWahl } from '@shared/chimes';
import { parseRollFormula } from '@shared/dice';
import { useLive } from '../../live/useGeteilt';
import { apiGet, apiPut } from '../../api';
import { useAuth } from '../../App';
import { usePersistedState } from '../persist';
import { useWartung } from '../wartung';
import { spieleTon } from './ton';
import { wichtigVorbereiten } from './chimes';

const PAGE_SIZE = 30;
// Wie viele Einträge ein echter Neuverbindungsaufbau initial lädt — bewusst
// knapp, der Rest läuft über „Ältere Nachrichten laden" nach. Ein bloßer
// Reconnect nach einem Netz-Aussetzer lädt stattdessen PAGE_SIZE nach (siehe
// connect()), damit ein kurzer Verbindungsabbruch nicht sichtbar Einträge
// aus dem Feed reißt.
const INITIAL_LOAD_SIZE = 10;
// Deckel für die im Client gehaltene Live-Liste — ältere Einträge werden
// beim Eintreffen neuer stillschweigend vorne abgeschnitten (Server bleibt
// über loadMore() jederzeit erreichbar, das ist reine Anzeige-Hygiene). Ein
// Klick auf „Ältere Nachrichten laden" hebt den Deckel auf, bis der nächste
// ECHTE Neuverbindungsaufbau (Raumwechsel/Laden) ihn zurücksetzt — ein
// bloßer Reconnect nach Netz-Aussetzer tut das nicht (siehe connect()).
const MAX_LIVE_FEED = 100;
// Wie lange der Chat-Reiter nach einer Anfrage pulsiert. Danach bleibt der
// stille Punkt stehen: „hier ist etwas" muss bleiben, „schau JETZT hin" nicht —
// ein Reiter, der nach zwanzig Minuten immer noch zuckt, ist genau der Grund,
// aus dem Leute Benachrichtigungen dauerhaft abschalten.
const PULS_MS = 8000;
// Anfragen, für die in DIESEM Tab schon geläutet hat. In sessionStorage, nicht
// bloß in einem Ref: der Server reicht offene Anfragen bei jedem Verbinden noch
// einmal nach (ws.ts, „Offene Anfragen nachreichen"), und ein Neuladen der
// Seite baut ein Ref frisch auf — es hätte also erneut geläutet für etwas, das
// man vor dem Neuladen schon gehört hat. sessionStorage endet mit dem Tab, was
// genau die richtige Lebensdauer ist.
const ANGEKUENDIGT_KEY = 'chat:angekuendigt';
// Deckel, damit der Eintrag über eine lange Sitzung nicht unbegrenzt wächst.
// Anfragen laufen ohnehin ab; die jüngsten paar Dutzend reichen völlig.
const ANGEKUENDIGT_MAX = 80;

function ladeAngekuendigt(): string[] {
  try {
    const roh = JSON.parse(sessionStorage.getItem(ANGEKUENDIGT_KEY) ?? '[]') as unknown;
    return Array.isArray(roh) ? roh.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function merkeAngekuendigt(ids: Set<string>): void {
  try {
    sessionStorage.setItem(ANGEKUENDIGT_KEY, JSON.stringify([...ids].slice(-ANGEKUENDIGT_MAX)));
  } catch {
    // Merken ist optional — schlimmstenfalls läutet es nach einem Neuladen einmal mehr.
  }
}
// Length of the old scene's fade-out before a scene switch swaps in; keep in sync with .vtt-map-wrap.scene-out in styles/*.
const SCENE_FADE_MS = 250;
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30_000;
// Wie lange eine „wer ist da"-Notiz stehen bleibt, bevor sie von selbst
// verschwindet — sonst häufen sie sich über eine lange Sitzung im Dock an
// und drücken den eigentlichen Chat immer weiter nach oben aus dem Blick.
const PRESENCE_NOTE_TTL_MS = 8000;

function wsUrl(groupId: number): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws/groups/${groupId}`;
}

function mergeFeed(existing: FeedEntry[], incoming: FeedEntry[]): FeedEntry[] {
  const byId = new Map(existing.map((e) => [e.id, e]));
  for (const e of incoming) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

// `allow`=true (nach loadMore()) lässt den Deckel weg, bis der nächste echte
// Neuverbindungsaufbau ihn wieder scharf schaltet (siehe MAX_LIVE_FEED).
function trimFeed(entries: FeedEntry[], allow: boolean): FeedEntry[] {
  if (allow || entries.length <= MAX_LIVE_FEED) return entries;
  return entries.slice(entries.length - MAX_LIVE_FEED);
}

/**
 * Rein lokale Notiz „wer ist gerade da" — kommt aus presence.snapshot/
 * presence.joined, ist nie Teil des Feeds (kein `id` aus der DB, keine
 * Sichtbarkeitsregeln, niemand sonst sieht sie). `key` ist ein Client-Zufall,
 * nur für React's Listen-Rendering.
 */
export interface PresenceNote {
  key: string;
  text: string;
}

/**
 * A „großer Wurf" currently being announced.
 *
 * Purely local, exactly like PresenceNote: it comes off the socket, is never
 * part of the feed and is never persisted. `lauf` counts performances and is
 * used as the overlay's React key, so a second announcement REMOUNTS it rather
 * than reconciling one mid-animation — the same reason App.tsx keys BannerFx.
 * That guarantees the WebGL context of the old run is torn down.
 */
export interface KinoLauf {
  auftrag: KinoAuftrag;
  lauf: number;
}

export interface DiceGroupOption {
  id: number;
  name: string;
  // Who this user posts as in this room — always the group's own character
  // (GM: always null, chats under their account). Never mixed with other
  // pages/rooms: the room you have open decides who you are, not the page
  // you happen to be looking at.
  myCharacterId: number | null;
  myCharacterName: string | null;
  /**
   * Irgendein Charakter dieser Gruppe — bei der Spielleitung (die selbst
   * keinen hat) ein beliebiger, bei einem Spieler der eigene. Nur zum Laden
   * der „/koop"-Probenvorschläge (Katalog-Einträge sind gruppenweit gleich,
   * siehe RequestGroupProbePicker.tsx's anyCharId), NICHT zum Würfeln.
   */
  anyCharId: number | null;
  /**
   * Rohtext der Würfel-Favoriten (siehe parseDiceShortcuts) — bei einem
   * Spieler die des Charakters dieser Gruppe, bei der Spielleitung ihre
   * eigenen kontoweiten Favoriten (gleich in jedem Raum, siehe
   * /me/dice-shortcuts).
   */
  myDiceShortcuts: string;
  /** 0/0 für die Spielleitung (kontolos) oder ein gruppenloser Raum ohne eigenen Charakter. */
  schicksalspunkteAktuell: number;
  schicksalspunkteMax: number;
  /** Nur für die Spielleitung befüllt — Gegenüber-Auswahl für „SL-Wurf" (siehe VisibilityPicker). */
  members: { userId: number; name: string }[];
}

interface DicePanelCtxValue {
  groupId: number | null;
  charId: number | null;
  myGroups: DiceGroupOption[];
  feed: FeedEntry[];
  connected: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  collapsed: boolean;
  toggle: () => void;
  /** Ungesehenes im Chat, seit der Dock zuletzt offen war — der Punkt am eingeklappten Reiter. */
  ungelesen: boolean;
  /** Zusätzlich zum Punkt: eine Anfrage will beantwortet werden. Verfällt nach PULS_MS von selbst. */
  pulsiert: boolean;
  /** Benachrichtigungsklang (`/mute`, Einstellungen) — rein client-seitig, wie diceCode. */
  ton: TonWahl;
  setTon: (t: TonWahl) => void;
  /** Zuletzt gewählter Klang ungleich „aus" — damit `/mute` zurückschalten kann. */
  tonZuletzt: TonWahl;
  lautstaerke: number;
  setLautstaerke: (v: number) => void;
  hidden: boolean;
  setHidden: (h: boolean) => void;
  /** Letzte Ablehnung vom Server (Ratenlimit, falsche Gruppe, abgelaufene Anfrage, …) — verschwindet von selbst. */
  serverError: string | null;
  /**
   * Situative Erleichterung(-)/Erschwernis(+), von der Spielleitung am Tisch
   * angesagt — wirkt auf die geworfene Summe, nicht auf die Probe-Zahl (man
   * unterwürfelt den Zielwert, ein positiver Wert erschwert also). Gilt für
   * GENAU DIE NÄCHSTE Probe — Bogen wie Chat — und springt danach von selbst
   * auf 0 zurück (siehe rollProbe/acceptRequest): mehrere modifizierte Würfe
   * hintereinander sind selten, ein übersehener Rest-Modifikator wäre der
   * teurere Fehler.
   */
  modifier: number;
  setModifier: (m: number) => void;
  /** Anzeige-Vorliebe „w" vs. „d" für Würfelausdrücke (`/dicecode`) — rein client-seitig, betrifft nur die Darstellung, nie die Eingabe (beide bleiben als Eingabe-Alias gültig). */
  diceCode: 'w' | 'd';
  setDiceCode: (c: 'w' | 'd') => void;
  /** Explicit room switch (from the room selector) — the only thing that changes what's displayed and who you post as. */
  selectRoom: (groupId: number) => void;
  /** targetUserId: nur bei visibility 'gm_player' UND von der Spielleitung gewählt — siehe chat.send im Protokoll. */
  sendChat: (raw: string, visibility?: RollVisibility, targetUserId?: number) => void;
  /** targetUserId: nur bei visibility 'gm_player' UND von der Spielleitung gewählt — siehe roll.expr im Protokoll. */
  rollExpr: (
    expression: string,
    visibility: RollVisibility,
    label?: string,
    table?: 'master' | 'wild',
    targetUserId?: number,
  ) => void;
  /**
   * Probe vom Charakterbogen. Wechselt bei Bedarf in den Raum dieser Gruppe
   * (ein Wurf ist eine bewusste Handlung — anders als bloßes Blättern) und
   * klappt den Dock auf, damit Ergebnis und Reaktion sichtbar sind.
   */
  /**
   * targetUserId: nur bei visibility 'gm_player' UND von der Spielleitung
   * gewählt — wie bei rollExpr.
   */
  rollProbe: (
    groupId: number,
    charId: number,
    source: ProbeSource,
    visibility: RollVisibility,
    targetUserId?: number,
  ) => void;
  /**
   * Schaden einer Waffe würfeln (siehe roll.weaponDamage im Protokoll) — kein
   * Anfrage-Pendant, nur vom eigenen Bogen.
   */
  rollWeaponDamage: (
    groupId: number,
    charId: number,
    itemId: number,
    visibility: RollVisibility,
    targetUserId?: number,
  ) => void;
  /**
   * Schaden von Waffenlosem Kampf (Raufen) würfeln (siehe roll.waffenlosDamage
   * im Protokoll) — wie rollWeaponDamage, nur ohne Item.
   */
  rollWaffenlosDamage: (
    groupId: number,
    charId: number,
    technik: 'Raufen' | 'Ringen',
    visibility: RollVisibility,
    targetUserId?: number,
  ) => void;
  /** Offenen Bestätigungswurf erledigen — werfen, oder mit skip verwerfen. */
  confirmDie: (entryId: number, dieIndex: number, skip?: boolean) => void;
  /** Gives back the ammunition or energy a roll used up. */
  legeZurueck: (entryId: number) => void;
  /** The real amount of a variable cost („4 bis X"). */
  setzeKosten: (entryId: number, index: number, betrag: number) => void;
  /** Offene „SL + Spieler"-Anfragen, die diesen Nutzer betreffen. */
  pendingRequests: PendingRollRequest[];
  /**
   * Eigene, noch offene Gruppen-Sammelanfragen — nur bei der anfragenden
   * Spielleitung befüllt (siehe roll.group.created). Eine Karte je Anfrage,
   * mit Live-Status je Mitglied (GroupRollMember.status) statt N Karten, die
   * beim Antworten verschwinden.
   */
  groupRequests: GroupRollRequest[];
  /**
   * Offene Kooperationsprobe-Pools dieser Gruppe — anders als groupRequests
   * für JEDEN gefüllt, nicht nur die vorschlagende Person (siehe
   * server/src/coopPools.ts): selbstbedientes Beitreten statt SL-Broadcast.
   */
  coopPools: CoopPoolRequest[];
  /**
   * Rein lokale „wer ist da"-Notizen für den aktuellen Raum — eine
   * Momentaufnahme beim Verbinden, danach „X ist beigetreten" bei einer
   * echten Rückkehr (siehe presence.snapshot/presence.joined im Protokoll).
   * Leert sich bei jedem Raumwechsel/Reconnect neu.
   */
  presenceNotes: PresenceNote[];
  /**
   * Spielleitung fordert eine bestimmte Probe von einem Spieler an.
   * `modifier` ist optional situativ von der Spielleitung vorgegeben — ersetzt
   * beim Annehmen den eigenen Modifikator des Spielers vollständig.
   */
  requestProbe: (groupId: number, targetUserId: number, targetCharId: number, source: ProbeSource, modifier?: number) => void;
  acceptRequest: (requestId: string) => void;
  declineRequest: (requestId: string) => void;
  /** Spielleitung zieht eine eigene, noch offene Anfrage zurück. */
  cancelRequest: (requestId: string) => void;
  /**
   * Spielleitung löst eine eigene, noch offene Anfrage sofort aus — für eine
   * gerade abwesende Person am Tisch. Der Feed-Eintrag ist sichtbar als
   * erzwungen markiert (RollFeedEntry.roll.forcedByGm).
   */
  forceRequest: (requestId: string) => void;
  /**
   * Spielleitung fordert dieselbe Probe von JEDEM gerade verbundenen
   * Gruppenmitglied an — ein normales `roll.pending.request` je Mitglied
   * unter gemeinsamer groupRequestId, Ergebnisse erscheinen erst gemeinsam
   * im Feed, sobald alle geantwortet haben (siehe server/src/groupRolls.ts).
   */
  requestGroupProbe: (groupId: number, source: ProbeSource, modifier?: number) => void;
  /** Deckt eine Sammelanfrage vorzeitig auf — offene Zweige werden verworfen. */
  revealGroupRequest: (groupRequestId: string) => void;
  /** Verwirft eine Sammelanfrage komplett, auch bereits zurückgehaltene Ergebnisse. */
  cancelGroupRequest: (groupRequestId: string) => void;
  /** Schlägt einen offenen Kooperationsprobe-/Wettstreit-Pool vor — jeder darf, nicht nur die Spielleitung. */
  proposeCoopPool: (groupId: number, source: ProbeSource, mode: PoolMode) => void;
  /** Tritt einem offenen Pool mit dem eigenen Charakter bei / verlässt ihn wieder. */
  joinCoopPool: (poolId: string) => void;
  leaveCoopPool: (poolId: string) => void;
  /** Schließt den Pool — alle Beigetretenen würfeln jetzt gemeinsam. Nur Vorschlagende/Spielleitung. */
  startCoopPool: (poolId: string) => void;
  /** Verwirft den Pool ohne zu würfeln. Nur Vorschlagende/Spielleitung. */
  cancelCoopPool: (poolId: string) => void;
  /** Reload the room list (names, posting-as character, dice shortcuts) after an edit elsewhere. */
  refreshRooms: () => void;
  loadMore: () => void;
  /**
   * Schicksalspunkte des aktuell postenden Charakters ändern (nicht Teil des
   * Wurf-Protokolls — reine Charakterdaten, siehe PUT .../schicksalspunkte).
   * `max` weglassen, um nur `aktuell` zu setzen.
   */
  setSchicksalspunkte: (aktuell: number, max?: number) => void;
  /**
   * „/i": wie rollExpr, aber als Ansage an den ganzen Tisch.
   *
   * Its own method rather than a sixth argument to rollExpr: the invariants
   * (always public, never a table, never a counterpart) then live in ONE place
   * instead of at every call site, and rollExpr's three existing callers stay
   * untouched. The context already prefers narrow, purpose-named methods —
   * requestGroupProbe, proposeCoopPool, startCoopPool.
   */
  rollWichtig: (expression: string, label?: string) => void;
  /** Runs while a „großer Wurf" is being shown. Null the rest of the time. */
  kino: KinoLauf | null;
  /**
   * Called by the overlay when its performance is over — normally, skipped,
   * timed out or after an error. Appends the held-back entry to the feed.
   * Idempotent: whichever of those happens first wins, the rest are no-ops.
   */
  kinoBeenden: (entryId: number) => void;

  // --- Virtueller Tisch ---
  // Reitet denselben Socket wie Chat/Würfel statt eines zweiten (siehe
  // "Realtime design" im Plan). Anders als der Feed oben gibt es hierfür
  // keine REST-Historie über diesen Kontext — die Seite selbst holt den
  // vollständigen Schnappschuss (GET .../board) und übergibt ihn per
  // hydrateBoard(); von da an halten die WS-Deltas unten ihn aktuell.
  boardTokens: BoardToken[];
  boardSettings: BoardSettings | null;
  /** cellKey (shared/src/board.ts) -> tagged tile value (parseTileValue) — sparse, unpainted cells simply absent. */
  boardTiles: Record<string, string>;
  /** cellKey -> #rrggbb(aa) tint, GM-only layer ABOVE boardTiles — see paintHighlights below. */
  boardHighlights: Record<string, string>;
  /** Persistent, movable labels (board_overlays, kind 'label') — perm_labels-gated, see canLabel below. */
  boardOverlays: BoardOverlay[];
  /** cellKey -> hidden. GM-only to edit (canEditFog, hard-coded); everyone gets the same mask, only its contents are redacted server-side. */
  boardFog: Set<string>;
  /** Placed images (Phase 12, "Images on the table") — perm_images-gated, see canImages below. Hidden ones are already stripped server-side for a non-GM viewer. */
  boardImages: BoardImage[];
  /** The initiative roster (board_initiative), already redacted for hidden/fogged tokens by the server. Sorted by the caller (initiativeOrder), not here. */
  boardInitiative: BoardInitiative[];
  /** The caller's OWN round trackers only (board_round_trackers) — fully private, see BoardRoundTracker's doc comment in shared/src/boardProtocol.ts. Never filtered/redacted client-side because the server never sends anyone else's. */
  boardRoundTrackers: BoardRoundTracker[];
  /** Nach dem eigenen REST-Fetch der Seite aufrufen — füllt boardTokens/boardSettings/boardTiles/boardHighlights/boardOverlays/boardFog/boardInitiative/boardRoundTrackers einmalig. */
  hydrateBoard: (
    board: BoardSettings,
    tokens: BoardToken[],
    tiles: Record<string, string>,
    highlights: Record<string, string>,
    overlays: BoardOverlay[],
    fog: string[],
    initiative: BoardInitiative[],
    images: BoardImage[],
    roundTrackers: BoardRoundTracker[],
  ) => void;
  /** GM's scene picker list, filled by listScenes() and refreshed after every create/rename/delete. Empty for everyone else. */
  boardScenes: BoardSceneSummary[];
  /** True while the old scene fades out ahead of a scene switch (see SCENE_FADE_MS); the page dims its canvas with it. */
  boardSceneFading: boolean;
  listScenes: () => void;
  /** Creates a blank scene AND moves the room onto it. */
  createScene: (name: string) => void;
  renameScene: (boardId: number, name: string) => void;
  deleteScene: (boardId: number) => void;
  /** Moves the whole room (live, for everyone) to this scene. */
  switchScene: (boardId: number) => void;
  createToken: (input: {
    kind: 'character' | 'marker';
    characterId?: number;
    name?: string;
    color?: string;
    icon?: string;
    iconAsset?: string;
    x: number;
    y: number;
    size?: number;
    radius?: number;
    radiusColor?: string;
    statuses?: string[];
    cover?: string;
    wounds?: { small: number; big: number };
  }) => void;
  updateToken: (
    tokenId: number,
    patch: Partial<Pick<BoardToken, 'name' | 'color' | 'icon' | 'iconAsset' | 'hidden' | 'statuses' | 'cover' | 'size' | 'radius' | 'radiusColor' | 'rotation' | 'ownerUserId'>>,
  ) => void;
  /** One message on drop — the caller renders the whole drag locally, see VirtualTable.tsx's MapCanvas. */
  moveToken: (tokenId: number, x: number, y: number, final?: boolean) => void;
  deleteToken: (tokenId: number) => void;
  /** Absolute values, not deltas — same idiom as setInitiativeBasis. Character tokens: owner/GM-only server-side, and a token with `wounds: null` never reaches anyone else in the first place. Marker tokens: public wounds, ordinary token-edit rights. */
  setTokenWounds: (tokenId: number, small: number, big: number) => void;
  updateBoardSettings: (
    patch: Partial<Pick<BoardSettings, 'permTiles' | 'permLabels' | 'permTokens' | 'permImages' | 'permMove' | 'permPlans' | 'cols' | 'rows'>>,
  ) => void;
  /** value '' erases that cell. Sent once per stroke/fill, same "render locally, sync on release" shape as a token drag. */
  paintTiles: (cells: Record<string, string>) => void;
  /** Same shape as paintTiles, but for the GM-only highlight/tint layer — never touches boardTiles. */
  paintHighlights: (cells: Record<string, string>) => void;
  createOverlay(kind: 'label', data: LabelOverlayData): void;
  createOverlay(kind: 'measure', data: MeasureOverlayData): void;
  /** GM only (canEditFog). true hides a cell, false reveals it — same "one delta on release" shape as paintTiles, just boolean instead of a tagged value. */
  paintFog: (cells: Record<string, boolean>) => void;
  /**
   * A label patches individual fields (position from a drag, or text from
   * editing — see the protocol comment); a measure shape has no field that
   * survives a drag the way a label's text does, so a move/resize sends its
   * whole new `data` instead of a partial patch.
   */
  updateOverlay: (overlayId: number, patch: Partial<LabelOverlayData> | MeasureOverlayData) => void;
  deleteOverlay: (overlayId: number) => void;
  /** GM only (canManageInitiative). Before combat (round 0), always unrolled — waits for startCombat, `mode` ignored. Mid-combat, `mode` picks Normal (last this round, default) vs Überraschung (first, interrupts now) — see board.initiative.add in shared/src/boardProtocol.ts. */
  addInitiative: (tokenId: number, mode?: 'normal' | 'surprise') => void;
  /** GM only. */
  removeInitiative: (tokenId: number) => void;
  /** GM only — a marker/monster's Initiative-Basis (a character's always comes live from its sheet and ignores this). */
  setInitiativeBasis: (tokenId: number, basis: number) => void;
  /** GM only. Rolls the whole roster and begins round 1 — rejected server-side if the roster is empty or combat is already running. */
  startCombat: () => void;
  /** GM only. Clears the whole roster and resets round/turn back to 0. */
  endCombat: () => void;
  /** GM or the current combatant's own owner. Past the last combatant this bumps the round and rerolls everyone instead of just moving the pointer. */
  nextTurn: () => void;
  /** Available to everyone — no perm_ setting or GM gate, purely personal record-keeping. */
  createRoundTracker: (label: string, startCount: number) => void;
  /** Owner-only server-side; `count` is absolute, same idiom as setInitiativeBasis — covers both the +1/-1 buttons and a typed edit. */
  setRoundTrackerCount: (trackerId: number, count: number) => void;
  deleteRoundTracker: (trackerId: number) => void;
  /** Latest "center all on my view" broadcast (Phase 11) — ephemeral, not board state. `seq` changes on every broadcast so an effect keyed on it fires even for a repeat of the same view. */
  boardViewCenter: { x: number; y: number; zoom: number; by: string; seq: number } | null;
  /** Available to everyone, not just the GM — broadcasts the caller's own camera; every viewer, sender included, eases to it and shows the same toast. */
  centerView: (x: number, y: number, zoom: number) => void;
  /** Latest "point at a cell" ping — ephemeral, not board state. `seq` changes on every broadcast so an effect keyed on it fires even for a repeat ping on the same cell. */
  boardCellPing: { x: number; y: number; by: string; seq: number } | null;
  /** Available to everyone, not just the GM — broadcasts a cell (grid index, not board pixels); every viewer, sender included, shows the same pulsing ring + name. */
  pingCell: (x: number, y: number) => void;
  /**
   * Latest token move that carried a `fromX`/`fromY` origin (TODO.md
   * "Broadcast a token's step trail to everyone at the table") — ephemeral,
   * not board state, same `seq`-per-broadcast idiom as boardCellPing above.
   * VirtualTable.tsx derives the actual trail cells locally via
   * chebyshevPath(from, to); this context only carries the two endpoints.
   * `size` rides along so the client can center each endpoint the same way
   * the live drag preview does (floor(x + size/2), not floor(x)) — otherwise
   * a size-1 token whose fractional position sits past the cell's midpoint
   * lands the trail's last cell one off from what the preview showed.
   */
  boardTokenTrail: { tokenId: number; fromX: number; fromY: number; toX: number; toY: number; size: number; seq: number } | null;
  /** Places an already-uploaded asset (see POST .../board/images) on the board — perm_images-gated (canEditImages). */
  createImage: (input: { assetSlug: string; modus?: ImageModus; x: number; y: number; w: number; h: number; rotation?: number; opacity?: number }) => void;
  /** Move/resize/rotate/opacity/z-order/modus, and `hidden` (GM-only server-side — the one all-or-nothing fog escape hatch for images). */
  updateImage: (imageId: number, patch: Partial<Pick<BoardImage, 'modus' | 'x' | 'y' | 'w' | 'h' | 'rotation' | 'opacity' | 'z' | 'hidden'>>) => void;
  deleteImage: (imageId: number) => void;
}

const DicePanelCtx = createContext<DicePanelCtxValue | null>(null);

export function useDicePanel(): DicePanelCtxValue {
  return (
    useContext(DicePanelCtx) ?? {
      groupId: null,
      charId: null,
      myGroups: [],
      feed: [],
      connected: false,
      hasMore: false,
      loadingMore: false,
      collapsed: true,
      toggle: () => {},
      ungelesen: false,
      pulsiert: false,
      ton: CHIME_STANDARD,
      setTon: () => {},
      tonZuletzt: CHIME_STANDARD,
      lautstaerke: 0.6,
      setLautstaerke: () => {},
      hidden: false,
      setHidden: () => {},
      serverError: null,
      modifier: 0,
      setModifier: () => {},
      diceCode: 'w',
      setDiceCode: () => {},
      selectRoom: () => {},
      sendChat: () => {},
      rollExpr: () => {},
      rollProbe: () => {},
      rollWeaponDamage: () => {},
      rollWaffenlosDamage: () => {},
      confirmDie: () => {},
      legeZurueck: () => {},
      setzeKosten: () => {},
      pendingRequests: [],
      groupRequests: [],
      coopPools: [],
      presenceNotes: [],
      requestProbe: () => {},
      acceptRequest: () => {},
      declineRequest: () => {},
      cancelRequest: () => {},
      forceRequest: () => {},
      requestGroupProbe: () => {},
      revealGroupRequest: () => {},
      cancelGroupRequest: () => {},
      proposeCoopPool: () => {},
      joinCoopPool: () => {},
      leaveCoopPool: () => {},
      startCoopPool: () => {},
      cancelCoopPool: () => {},
      refreshRooms: () => {},
      loadMore: () => {},
      setSchicksalspunkte: () => {},
      rollWichtig: () => {},
      kino: null,
      kinoBeenden: () => {},
      boardTokens: [],
      boardSettings: null,
      boardTiles: {},
      boardHighlights: {},
      boardOverlays: [],
      boardFog: new Set<string>(),
      boardInitiative: [],
      boardRoundTrackers: [],
      hydrateBoard: () => {},
      boardScenes: [],
      boardSceneFading: false,
      listScenes: () => {},
      createScene: () => {},
      renameScene: () => {},
      deleteScene: () => {},
      switchScene: () => {},
      createToken: () => {},
      updateToken: () => {},
      moveToken: () => {},
      deleteToken: () => {},
      setTokenWounds: () => {},
      updateBoardSettings: () => {},
      paintTiles: () => {},
      paintHighlights: () => {},
      createOverlay: () => {},
      updateOverlay: () => {},
      deleteOverlay: () => {},
      paintFog: () => {},
      addInitiative: () => {},
      removeInitiative: () => {},
      setInitiativeBasis: () => {},
      startCombat: () => {},
      endCombat: () => {},
      nextTurn: () => {},
      createRoundTracker: () => {},
      setRoundTrackerCount: () => {},
      deleteRoundTracker: () => {},
      boardViewCenter: null,
      centerView: () => {},
      boardCellPing: null,
      pingCell: () => {},
      boardTokenTrail: null,
      boardImages: [],
      createImage: () => {},
      updateImage: () => {},
      deleteImage: () => {},
    }
  );
}

export function DicePanelProvider({ children }: { children: React.ReactNode }) {
  const [groupId, setGroupId] = useState<number | null>(null);
  const [charId, setCharId] = useState<number | null>(null);
  const [myGroups, setMyGroups] = useState<DiceGroupOption[]>([]);
  const [feed, setFeed] = useState<FeedEntry[]>([]);
  const [connected, setConnected] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [collapsed, setCollapsed] = usePersistedState<boolean>('dice:collapsed', true);
  // Bewusst NICHT persistiert: es gibt kein „zuletzt gesehen"-Datum, gegen das
  // sich ein nach dem Neuladen wieder auftauchender Punkt begründen ließe. Ein
  // frischer Start beginnt sauber.
  const [ungelesen, setUngelesen] = useState(false);
  const [pulsiert, setPulsiert] = useState(false);
  const pulsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hidden, setHidden] = useState(false);
  const [modifier, setModifier] = usePersistedState<number>('dice:modifier', 0);
  const [diceCode, setDiceCode] = usePersistedState<'w' | 'd'>('dice:code', 'w');
  // Wie diceCode eine reine Anzeige-/Geräte-Vorliebe: WELCHER Klang und wie laut
  // hängt am Ohr vor dem Rechner (Kopfhörer am Tisch vs. Handy quer im Raum),
  // nicht am Konto. Die hochgeladene DATEI liegt dagegen am Konto, damit sie
  // niemand zweimal hochladen muss.
  const [tonRoh, setTonRoh] = usePersistedState<TonWahl>('chat:ton', CHIME_STANDARD);
  const [tonZuletzt, setTonZuletzt] = usePersistedState<TonWahl>('chat:ton-zuletzt', CHIME_STANDARD);
  const [lautstaerke, setLautstaerke] = usePersistedState<number>('chat:ton-vol', 0.6);
  const [pendingRequests, setPendingRequests] = useState<PendingRollRequest[]>([]);
  const [groupRequests, setGroupRequests] = useState<GroupRollRequest[]>([]);
  const [coopPools, setCoopPools] = useState<CoopPoolRequest[]>([]);
  const [presenceNotes, setPresenceNotes] = useState<PresenceNote[]>([]);
  const [kino, setKino] = useState<KinoLauf | null>(null);
  // Read from ws.onmessage and from kinoBeenden, both of which may only touch
  // refs and setters (see the ref rationale below), so the running performance
  // is tracked in a ref alongside the state.
  const kinoRef = useRef<KinoLauf | null>(null);
  const kinoLaufRef = useRef(0);
  const [persistedRoom, setPersistedRoom] = usePersistedState<number | null>('dice:room', null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [boardTokens, setBoardTokens] = useState<BoardToken[]>([]);
  const [boardSettings, setBoardSettings] = useState<BoardSettings | null>(null);
  const [boardTiles, setBoardTiles] = useState<Record<string, string>>({});
  const [boardHighlights, setBoardHighlights] = useState<Record<string, string>>({});
  const [boardOverlays, setBoardOverlays] = useState<BoardOverlay[]>([]);
  const [boardImages, setBoardImages] = useState<BoardImage[]>([]);
  /** cellKey -> hidden — the fog mask itself is public (see board.fog.updated), only its CONTENTS get redacted server-side. */
  const [boardFog, setBoardFog] = useState<Set<string>>(new Set());
  const [boardInitiative, setBoardInitiative] = useState<BoardInitiative[]>([]);
  const [boardRoundTrackers, setBoardRoundTrackers] = useState<BoardRoundTracker[]>([]);
  const [boardScenes, setBoardScenes] = useState<BoardSceneSummary[]>([]);
  const [boardSceneFading, setBoardSceneFading] = useState(false);
  /** A scene switch waiting out its fade-out: the later board.* messages (they already belong to the NEW scene) are held back in `queue` and replayed after the swap. */
  const sceneSwapRef = useRef<{ timer: ReturnType<typeof setTimeout>; queue: MessageEvent[] } | null>(null);
  /** "Center all on my view" (Phase 11) — ephemeral, never board state (see board.view.center in shared/src/boardProtocol.ts). A new object on every broadcast, `seq` included, so the page's effect fires even if the same view is centered twice in a row. */
  const [boardViewCenter, setBoardViewCenter] = useState<{ x: number; y: number; zoom: number; by: string; seq: number } | null>(null);
  const boardViewCenterSeqRef = useRef(0);
  /** "Point at a cell" ping — ephemeral, never board state (see board.cell.ping in shared/src/boardProtocol.ts). Same `seq`-per-broadcast idiom as boardViewCenter above. */
  const [boardCellPing, setBoardCellPing] = useState<{ x: number; y: number; by: string; seq: number } | null>(null);
  const boardCellPingSeqRef = useRef(0);
  /** Latest board.token.move-derived trail endpoints — ephemeral, see boardTokenTrail's doc comment. */
  const [boardTokenTrail, setBoardTokenTrail] = useState<
    { tokenId: number; fromX: number; fromY: number; toX: number; toY: number; size: number; seq: number } | null
  >(null);
  const boardTokenTrailSeqRef = useRef(0);
  const serverErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { ankuendigungEmpfangen } = useWartung();
  const { user } = useAuth();

  const wsRef = useRef<WebSocket | null>(null);
  const groupIdRef = useRef<number | null>(null);
  // WARUM Refs: connect() ist useCallback(…, []), seine ws.onmessage-Closure
  // entsteht also GENAU EINMAL und sähe sonst für immer die Werte des ersten
  // Renders. Ohne das wäre `collapsed` dort dauerhaft true und der Klang
  // erklänge auch bei weit offenem Dock. groupIdRef daneben gibt es aus
  // demselben Grund.
  const collapsedRef = useRef(collapsed);
  const tonRef = useRef<TonWahl>(alsTonWahl(tonRoh, true));
  const lautstaerkeRef = useRef(lautstaerke);
  const meineUserIdRef = useRef<number | null>(null);
  // Siehe ANGEKUENDIGT_KEY: verhindert, dass ein Raumwechsel, ein
  // Verbindungsabriss oder ein Neuladen für dieselbe Anfrage noch einmal läutet.
  const angekuendigtRef = useRef<Set<string>>(new Set(ladeAngekuendigt()));
  const bufferingRef = useRef(false);
  const liveBufferRef = useRef<FeedEntry[]>([]);
  const reconnectDelayRef = useRef(RECONNECT_BASE_MS);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intentionalCloseRef = useRef(false);
  // Siehe MAX_LIVE_FEED — true nach loadMore(), zurückgesetzt bei jedem
  // echten Neuverbindungsaufbau (applyRoom), NICHT bei einem bloßen Reconnect.
  const trimOverrideRef = useRef(false);
  // Nachrichten, die abgeschickt wurden, während die Verbindung (noch) nicht
  // stand — vor allem beim Würfeln vom Bogen, das erst den Raum wechselt.
  const outboxRef = useRef<ClientToServerMessage[]>([]);

  // Gegen Müll in localStorage. „eigen" bleibt hier absichtlich gültig: ob die
  // Datei wirklich existiert, weiß nur die Einstellungen-Seite, und die setzt
  // die Auswahl beim Löschen selbst zurück.
  const ton = alsTonWahl(tonRoh, true);

  // Im Effekt statt beim Rendern: ein Ref während des Renderns zu beschreiben
  // ist genau das, was React abrät, und der Gewinn wäre hier ohnehin keiner.
  useEffect(() => {
    collapsedRef.current = collapsed;
    tonRef.current = ton;
    lautstaerkeRef.current = lautstaerke;
    meineUserIdRef.current = user?.id ?? null;
  }, [collapsed, ton, lautstaerke, user?.id]);

  useEffect(() => {
    return () => {
      if (pulsTimerRef.current) clearTimeout(pulsTimerRef.current);
    };
  }, []);

  /**
   * Der Punkt am eingeklappten Reiter. Nichts weiter — kein Ton, kein Puls.
   * Für alles, was man später nachlesen kann: eigene Würfe, fremder Chat.
   */
  const melde = useCallback(() => {
    if (!collapsedRef.current) return;
    setUngelesen(true);
  }, []);

  /**
   * Zusätzlich Puls und Klang: etwas WILL beantwortet werden (Proben-, Gruppen-
   * oder Kooperationsanfrage).
   *
   * Der Klang kommt IMMER, auch bei offenem Dock im Vordergrund: eine Anfrage
   * an den Tisch ist eine Aufforderung, keine Randnotiz — sie soll auch dann
   * ankommen, wenn man gerade woanders im Chat liest. Der Puls dagegen sitzt am
   * eingeklappten Reiter und ergibt nur dort Sinn.
   *
   * Zwei Fälle bleiben stumm (Punkt gibt es trotzdem):
   *   `vonMir`  — man hat selbst geklickt und weiß es. Die Gruppenanfrage geht
   *               an die anfragende Spielleitung zurück (ws.ts), der
   *               Kooperations-Pool sogar an den ganzen Raum inklusive der
   *               vorschlagenden Person; ohne das läutete der eigene Klick.
   *   bekannt   — dieselbe Anfrage wurde beim Verbinden nur nachgereicht.
   */
  const meldeDringend = useCallback((id: string, vonMir: boolean) => {
    melde();
    if (vonMir || angekuendigtRef.current.has(id)) return;
    angekuendigtRef.current.add(id);
    merkeAngekuendigt(angekuendigtRef.current);
    if (collapsedRef.current) {
      setPulsiert(true);
      if (pulsTimerRef.current) clearTimeout(pulsTimerRef.current);
      pulsTimerRef.current = setTimeout(() => setPulsiert(false), PULS_MS);
    }
    spieleTon(tonRef.current, lautstaerkeRef.current);
  }, [melde]);

  /**
   * Appends an entry that was held back for a cinematic.
   *
   * Deliberately NOT a blind merge. While the performance was running, a
   * feed.update for this very id may already have arrived: someone who
   * reconnected mid-cinematic has the entry from the history and can have
   * thrown its confirmation already. mergeFeed replaces by id, so appending our
   * older copy on top would silently undo the newer one.
   */
  const haengeEintragAn = useCallback((entry: FeedEntry) => {
    setFeed((prev) => (prev.some((e) => e.id === entry.id) ? prev : trimFeed(mergeFeed(prev, [entry]), trimOverrideRef.current)));
  }, []);

  /**
   * A „großer Wurf" has been announced. Called from ws.onmessage, so it may
   * touch only setters and refs.
   */
  const starteKino = useCallback(
    (auftrag: KinoAuftrag) => {
      // A second announcement while one is still running: end the running one
      // at once (its entry goes into the feed) and start the new one. The
      // server's per-group cooldown makes this practically impossible — this is
      // the belt to that pair of braces.
      const laufend = kinoRef.current;
      if (laufend) haengeEintragAn(laufend.auftrag.entry);
      kinoLaufRef.current += 1;
      const lauf: KinoLauf = { auftrag, lauf: kinoLaufRef.current };
      kinoRef.current = lauf;
      setKino(lauf);
    },
    [haengeEintragAn],
  );

  const kinoBeenden = useCallback(
    (entryId: number) => {
      const laufend = kinoRef.current;
      // Guarded by id: a late call from a performance that has already been
      // superseded must not clear the new one.
      if (!laufend || laufend.auftrag.entry.id !== entryId) return;
      kinoRef.current = null;
      haengeEintragAn(laufend.auftrag.entry);
      setKino(null);
    },
    [haengeEintragAn],
  );

  /**
   * Auf- und Zuklappen — und der einzige Weg, auf dem der Dock noch aufgeht
   * (die sieben `setCollapsed(false)`-Stellen sind ersatzlos entfallen).
   *
   * Das Aufräumen steht deshalb hier und nicht in einem Effekt: es gibt nichts
   * abzugleichen, nur ein „gesehen". Und ausdrücklich NICHT im State-Updater —
   * React ruft den im StrictMode doppelt auf, Seiteneffekte gehören da nicht hin.
   */
  const toggle = useCallback(() => {
    if (collapsed) {
      setUngelesen(false);
      setPulsiert(false);
      if (pulsTimerRef.current) clearTimeout(pulsTimerRef.current);
    }
    setCollapsed((v) => !v);
  }, [collapsed, setCollapsed]);

  /**
   * Auswahl des Benachrichtigungsklangs. Merkt sich jede Wahl außer „aus"
   * getrennt mit, damit `/mute` weiß, wohin es zurückschalten soll.
   */
  const setTon = useCallback(
    (t: TonWahl) => {
      if (t !== 'aus') setTonZuletzt(t);
      setTonRoh(t);
    },
    [setTonRoh, setTonZuletzt],
  );

  const sendMsg = useCallback((msg: ClientToServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else outboxRef.current.push(msg);
  }, []);

  // Verschwindet nach PRESENCE_NOTE_TTL_MS von selbst wieder (siehe dort) —
  // ein Timeout je Notiz statt eines Intervalls, das läuft auch bei einem
  // Raumwechsel einfach leer (die Notiz ist dann schon aus presenceNotes
  // verschwunden, das Filtern ist ein No-op).
  const addPresenceNote = useCallback((text: string) => {
    const key = crypto.randomUUID();
    setPresenceNotes((prev) => [...prev, { key, text }]);
    setTimeout(() => setPresenceNotes((prev) => prev.filter((p) => p.key !== key)), PRESENCE_NOTE_TTL_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (serverErrorTimerRef.current) clearTimeout(serverErrorTimerRef.current);
    };
  }, []);

  // `fresh`=true nur beim echten Neuverbindungsaufbau (applyRoom) — ein
  // automatischer Reconnect nach Netz-Aussetzer (onclose unten) ruft mit
  // false, damit weder der 10er-Anfangsdeckel noch der loadMore()-Override
  // dabei zurückgesetzt werden.
  const connect = useCallback((gid: number, fresh: boolean) => {
    bufferingRef.current = true;
    liveBufferRef.current = [];
    intentionalCloseRef.current = false;
    // Neuer Raum, neue Momentaufnahme — die alte gehörte zum vorherigen Raum.
    setPresenceNotes([]);
    const ws = new WebSocket(wsUrl(gid));
    wsRef.current = ws;

    ws.onopen = () => {
      const limit = fresh ? INITIAL_LOAD_SIZE : PAGE_SIZE;
      apiGet<{ entries: FeedEntry[]; hasMore: boolean }>(`/api/groups/${gid}/feed?limit=${limit}`)
        .then((page) => {
          if (wsRef.current !== ws) return; // superseded by a newer connection
          setFeed((prev) => trimFeed(mergeFeed(prev, mergeFeed(page.entries, liveBufferRef.current)), trimOverrideRef.current));
          setHasMore(page.hasMore);
          bufferingRef.current = false;
          liveBufferRef.current = [];
          setConnected(true);
      // Render the fanfare while the room is quiet. Worth doing for EVERYONE,
      // not just whoever types „/i": players never type it, and a buffer that
      // is not ready yet would make the announcement start visibly late.
      // Idle-time work, so it never competes with the history fetch below.
      const vorbereiten = () => wichtigVorbereiten();
      if (typeof requestIdleCallback === 'function') requestIdleCallback(vorbereiten);
      else setTimeout(vorbereiten, 2000);
          reconnectDelayRef.current = RECONNECT_BASE_MS;
          // Was während des Verbindungsaufbaus aufgelaufen ist, jetzt abschicken.
          const queued = outboxRef.current;
          outboxRef.current = [];
          for (const m of queued) ws.send(JSON.stringify(m));
        })
        .catch(() => {
          // History fetch failed — live pushes still buffer until the socket
          // itself gives up (onclose) and a reconnect retries the whole thing.
        });
    };
    ws.onmessage = (ev) => {
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(ev.data as string);
      } catch {
        return;
      }
      // Waiting out a scene fade-out: everything after the switch message
      // describes the NEW scene, so it must not land on the old state still on
      // screen. Hold it and replay it once the snapshot is applied.
      if (sceneSwapRef.current && msg.type.startsWith('board.') && msg.type !== 'board.scene.switched' && msg.type !== 'board.scene.list.result') {
        sceneSwapRef.current.queue.push(ev);
        return;
      }
      if (msg.type === 'roll.pending.created') {
        // Eine Anfrage will beantwortet werden — aber NICHT, indem der Dock
        // sich über den Bogen schiebt, in dem gerade jemand liest.
        setPendingRequests((prev) => [...prev.filter((r) => r.id !== msg.request.id), msg.request]);
        meldeDringend(msg.request.id, msg.request.gmUserId === meineUserIdRef.current);
        return;
      }
      if (
        msg.type === 'roll.pending.expired' ||
        msg.type === 'roll.pending.declined' ||
        msg.type === 'roll.pending.accepted' ||
        msg.type === 'roll.pending.cancelled'
      ) {
        // Per id, nicht per Charakter — sonst würde eine von mehreren offenen
        // Anfragen an denselben Charakter auch die anderen wegwischen.
        setPendingRequests((prev) => prev.filter((r) => r.id !== msg.requestId));
        return;
      }
      if (msg.type === 'roll.group.created') {
        setGroupRequests((prev) => [...prev.filter((r) => r.id !== msg.request.id), msg.request]);
        // Geht jetzt an alle Mitglieder, nicht mehr nur an die anfragende
        // Spielleitung (siehe ws.ts) — ein angefragtes Mitglied bekommt aber
        // ohnehin schon sein eigenes dringendes roll.pending.created für den
        // eigenen Zweig; ohne diese Prüfung würde es hier zusätzlich klingeln.
        const alreadyDringend =
          msg.request.gmUserId === meineUserIdRef.current || msg.request.members.some((m) => m.userId === meineUserIdRef.current);
        meldeDringend(msg.request.id, alreadyDringend);
        return;
      }
      if (msg.type === 'roll.group.member') {
        // Karte bleibt stehen — nur der Status DIESES Mitglieds ändert sich,
        // der Rest der Liste bleibt unangetastet (siehe GroupRollMember.status).
        setGroupRequests((prev) =>
          prev.map((r) =>
            r.id === msg.requestId
              ? { ...r, members: r.members.map((m) => (m.charId === msg.charId ? { ...m, status: msg.status } : m)) }
              : r,
          ),
        );
        return;
      }
      if (msg.type === 'roll.group.revealed' || msg.type === 'roll.group.cancelled') {
        setGroupRequests((prev) => prev.filter((r) => r.id !== msg.requestId));
        return;
      }
      if (msg.type === 'roll.coop.created') {
        // An ALLE in der Gruppe (nicht nur die vorschlagende Person) — damit ein
        // neuer Pool nicht unbemerkt bleibt.
        setCoopPools((prev) => [...prev.filter((p) => p.id !== msg.pool.id), msg.pool]);
        meldeDringend(msg.pool.id, msg.pool.initiatorUserId === meineUserIdRef.current);
        return;
      }
      if (msg.type === 'roll.coop.updated') {
        // Nur der Mitgliederstand ändert sich — kein Grund, einen bewusst
        // eingeklappten Dock wieder aufzuklappen.
        setCoopPools((prev) => prev.map((p) => (p.id === msg.pool.id ? msg.pool : p)));
        return;
      }
      if (msg.type === 'roll.coop.closed' || msg.type === 'roll.coop.cancelled') {
        setCoopPools((prev) => prev.filter((p) => p.id !== msg.poolId));
        return;
      }
      if (msg.type === 'schicksalspunkte.update') {
        // GM-Reset über die GM-Übersicht (REST, andere Session) — ohne
        // diesen Push bliebe der Klee-Zähler hier stumpf bis zum nächsten
        // Laden der Räume.
        setMyGroups((prev) =>
          prev.map((g) =>
            g.myCharacterId === msg.charId
              ? { ...g, schicksalspunkteAktuell: msg.aktuell, schicksalspunkteMax: msg.max }
              : g,
          ),
        );
        return;
      }
      if (msg.type === 'presence.snapshot') {
        const text = msg.names.length === 0 ? 'Gerade niemand sonst hier.' : `Verbunden: ${msg.names.join(', ')}`;
        addPresenceNote(text);
        return;
      }
      if (msg.type === 'presence.joined') {
        addPresenceNote(`${msg.name} ist beigetreten.`);
        return;
      }
      if (msg.type === 'roll.important') {
        // The entry deliberately does NOT go into the feed here — the overlay
        // hands it back through kinoBeenden when its performance is over. See
        // KinoAuftrag.entry.
        starteKino(msg);
        return;
      }
      if (msg.type === 'board.token.created') {
        setBoardTokens((prev) => [...prev.filter((t) => t.id !== msg.token.id), msg.token]);
        if (msg.fromX !== undefined && msg.fromY !== undefined) {
          boardTokenTrailSeqRef.current += 1;
          setBoardTokenTrail({ tokenId: msg.token.id, fromX: msg.fromX, fromY: msg.fromY, toX: msg.token.x, toY: msg.token.y, size: msg.token.size, seq: boardTokenTrailSeqRef.current });
        }
        return;
      }
      if (msg.type === 'board.token.updated') {
        // Auch die Live-Position während eines Ziehens läuft hier durch —
        // der ziehende Client selbst rendert währenddessen aus seinem eigenen
        // Drag-Zustand, nicht aus boardTokens (siehe VirtualTable.tsx).
        setBoardTokens((prev) => prev.map((t) => (t.id === msg.token.id ? msg.token : t)));
        // fromX/fromY only present when this broadcast came from
        // board.token.move (see BoardServerMessage) — an ordinary
        // color/size/etc. update must not trigger a trail.
        if (msg.fromX !== undefined && msg.fromY !== undefined) {
          boardTokenTrailSeqRef.current += 1;
          setBoardTokenTrail({ tokenId: msg.token.id, fromX: msg.fromX, fromY: msg.fromY, toX: msg.token.x, toY: msg.token.y, size: msg.token.size, seq: boardTokenTrailSeqRef.current });
        }
        return;
      }
      if (msg.type === 'board.token.deleted') {
        setBoardTokens((prev) => prev.filter((t) => t.id !== msg.tokenId));
        return;
      }
      if (msg.type === 'board.settings.updated') {
        setBoardSettings(msg.board);
        return;
      }
      if (msg.type === 'board.tiles.painted') {
        setBoardTiles((prev) => {
          const next = { ...prev };
          for (const [key, value] of Object.entries(msg.cells)) {
            if (value === '') delete next[key];
            else next[key] = value;
          }
          return next;
        });
        return;
      }
      if (msg.type === 'board.highlights.painted') {
        setBoardHighlights((prev) => {
          const next = { ...prev };
          for (const [key, value] of Object.entries(msg.cells)) {
            if (value === '') delete next[key];
            else next[key] = value;
          }
          return next;
        });
        return;
      }
      if (msg.type === 'board.overlay.created') {
        setBoardOverlays((prev) => [...prev, msg.overlay]);
        return;
      }
      if (msg.type === 'board.overlay.updated') {
        setBoardOverlays((prev) => prev.map((o) => (o.id === msg.overlay.id ? msg.overlay : o)));
        return;
      }
      if (msg.type === 'board.overlay.deleted') {
        setBoardOverlays((prev) => prev.filter((o) => o.id !== msg.overlayId));
        return;
      }
      if (msg.type === 'board.image.created') {
        // Filter-then-push, same dedupe shape as board.token.created — a
        // viewer whose `hidden` image just got un-hidden gets 'created' too,
        // even though the row already existed server-side.
        setBoardImages((prev) => [...prev.filter((i) => i.id !== msg.image.id), msg.image]);
        return;
      }
      if (msg.type === 'board.image.updated') {
        setBoardImages((prev) => prev.map((i) => (i.id === msg.image.id ? msg.image : i)));
        return;
      }
      if (msg.type === 'board.image.deleted') {
        setBoardImages((prev) => prev.filter((i) => i.id !== msg.imageId));
        return;
      }
      if (msg.type === 'board.fog.updated') {
        setBoardFog((prev) => {
          const next = new Set(prev);
          for (const [key, hidden] of Object.entries(msg.cells)) {
            if (hidden) next.add(key);
            else next.delete(key);
          }
          return next;
        });
        return;
      }
      if (msg.type === 'board.initiative.updated') {
        setBoardInitiative(msg.entries);
        setBoardSettings((prev) => (prev ? { ...prev, round: msg.round, turnIndex: msg.turnIndex } : prev));
        return;
      }
      if (msg.type === 'board.roundTracker.updated') {
        // Always this connection's own trackers — the server never sends
        // anyone else's (see BoardRoundTracker's doc comment) — so a plain
        // replace is correct even for the silent per-round-wrap decrement.
        setBoardRoundTrackers(msg.trackers);
        return;
      }
      if (msg.type === 'board.scene.list.result') {
        setBoardScenes(msg.scenes);
        return;
      }
      if (msg.type === 'board.scene.switched') {
        const snap = msg.snapshot;
        const applySnapshot = () => {
          setBoardSettings(snap.board);
          setBoardTokens(snap.tokens);
          setBoardTiles(snap.tiles);
          setBoardHighlights(snap.highlights);
          setBoardOverlays(snap.overlays);
          setBoardFog(new Set(snap.fog));
          setBoardInitiative(snap.initiative);
          setBoardImages(snap.images);
          setBoardRoundTrackers(snap.roundTrackers);
          // One-shot broadcasts (trail, center-view, ping) live here, not in the
          // canvas: the remounted canvas would replay the last one as if it
          // were new. Anything sent AFTER the switch is replayed from the queue.
          setBoardTokenTrail(null);
          setBoardViewCenter(null);
          setBoardCellPing(null);
          setBoardSceneFading(false);
        };
        // A second switch mid-fade supersedes the first: its snapshot is the
        // newer state, so whatever the first one had queued is obsolete.
        if (sceneSwapRef.current) clearTimeout(sceneSwapRef.current.timer);
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          sceneSwapRef.current = null;
          applySnapshot();
          return;
        }
        // Old scene fades out (the page reacts to boardSceneFading), THEN the
        // snapshot swaps in; the page remounts its canvas on the board id and
        // fades the new scene in.
        const swap = { timer: 0 as unknown as ReturnType<typeof setTimeout>, queue: [] as MessageEvent[] };
        swap.timer = setTimeout(() => {
          sceneSwapRef.current = null;
          applySnapshot();
          for (const queued of swap.queue) ws.onmessage?.(queued);
        }, SCENE_FADE_MS);
        sceneSwapRef.current = swap;
        setBoardSceneFading(true);
        return;
      }
      if (msg.type === 'board.view.centered') {
        boardViewCenterSeqRef.current += 1;
        setBoardViewCenter({ x: msg.x, y: msg.y, zoom: msg.zoom, by: msg.by, seq: boardViewCenterSeqRef.current });
        return;
      }
      if (msg.type === 'board.cell.pinged') {
        boardCellPingSeqRef.current += 1;
        setBoardCellPing({ x: msg.x, y: msg.y, by: msg.by, seq: boardCellPingSeqRef.current });
        return;
      }
      if (msg.type === 'wartung.angekuendigt') {
        // Nur weiterreichen — der Wartebildschirm gehört nicht zum Würfel-Dock.
        // Der Socket ist bloß der Kanal, der ohnehin schon steht.
        ankuendigungEmpfangen(msg.durch);
        return;
      }
      if (msg.type === 'error') {
        // Abgelehnte Aktion (Ratenlimit, falsche Gruppe, veraltete Anfrage, …)
        // — sonst bliebe eine Ablehnung unsichtbar, der Klick sähe nach
        // nichts aus. Verschwindet von selbst statt einer weiteren Klick-
        // fläche zum Wegklicken.
        if (serverErrorTimerRef.current) clearTimeout(serverErrorTimerRef.current);
        setServerError(msg.message);
        serverErrorTimerRef.current = setTimeout(() => setServerError(null), 6000);
        return;
      }
      // append und update laufen beide durch mergeFeed (dedupliziert nach id),
      // ein Update ersetzt den vorhandenen Eintrag also einfach.
      if (msg.type !== 'feed.append' && msg.type !== 'feed.update') return;
      // Nur bei NEUEN Einträgen und nur von anderen: ein Update ist die
      // Änderung an etwas, das schon dasteht, und der eigene Beitrag ist keine
      // Neuigkeit. Rein der Punkt — Chat allein soll nie läuten.
      //
      // Gemessen an authorUserId, nicht an `isMe`: das Feld trägt nur
      // ChatFeedEntry, ein RollFeedEntry hat es nicht (siehe diceProtocol.ts).
      if (msg.type === 'feed.append' && msg.entry.authorUserId !== meineUserIdRef.current) melde();
      if (bufferingRef.current) {
        liveBufferRef.current.push(msg.entry);
      } else {
        setFeed((prev) => trimFeed(mergeFeed(prev, [msg.entry]), trimOverrideRef.current));
      }
    };
    ws.onclose = () => {
      setConnected(false);
      if (wsRef.current !== ws) return; // already superseded
      if (intentionalCloseRef.current) return;
      const delay = reconnectDelayRef.current * (0.8 + Math.random() * 0.4);
      reconnectDelayRef.current = Math.min(reconnectDelayRef.current * 2, RECONNECT_MAX_MS);
      reconnectTimerRef.current = setTimeout(() => connect(gid, false), delay);
    };
    ws.onerror = () => {
      ws.close();
    };
  }, []);

  const applyRoom = useCallback(
    (option: DiceGroupOption) => {
      if (groupIdRef.current === option.id) return; // already the open room
      groupIdRef.current = option.id;
      setGroupId(option.id);
      setCharId(option.myCharacterId);
      setPersistedRoom(option.id);
      setFeed([]);
      setHasMore(false);
      setConnected(false);
      // Anfragen aus dem alten Raum haben hier nichts verloren — der neue
      // Raum reicht seine eigenen offenen Anfragen gleich nach dem Verbinden
      // nach (siehe server/src/ws.ts, pendingRequestsFor beim Upgrade).
      setPendingRequests([]);
      setGroupRequests([]);
      setCoopPools([]);
      // Gehört zum vorherigen Raum — die Seite ruft nach dem Wechsel ihr
      // eigenes GET .../board neu auf und hydriert erneut (siehe hydrateBoard).
      setBoardTokens([]);
      setBoardSettings(null);
      setBoardTiles({});
      setBoardHighlights({});
      setBoardOverlays([]);
      setBoardInitiative([]);
      setBoardScenes([]);
      if (sceneSwapRef.current) clearTimeout(sceneSwapRef.current.timer);
      sceneSwapRef.current = null;
      setBoardSceneFading(false);
      trimOverrideRef.current = false;
      reconnectDelayRef.current = RECONNECT_BASE_MS;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        intentionalCloseRef.current = true;
        wsRef.current.close();
      }
      connect(option.id, true);
    },
    [connect, setPersistedRoom],
  );

  const selectRoom = useCallback(
    (newGroupId: number) => {
      const option = myGroups.find((g) => g.id === newGroupId);
      if (option) applyRoom(option);
    },
    [myGroups, applyRoom],
  );

  // Nachladen nach Änderungen anderswo (z. B. Chat-Anzeigename oder
  // Würfel-Favoriten in den Einstellungen) — applyRoom greift dabei nicht,
  // der offene Raum bleibt offen.
  const refreshRooms = useCallback(() => {
    apiGet<DiceGroupOption[]>('/api/groups/mine').then(setMyGroups).catch(() => {});
  }, []);
  useLive(['liste'], refreshRooms);

  // Restores the last-picked room (localStorage) on load, or — if nothing's
  // picked yet and there's no ambiguity — auto-opens a player's one and only
  // group. 2+ groups with nothing persisted stays unselected: the room
  // selector is how you choose, not a guess.
  useEffect(() => {
    apiGet<DiceGroupOption[]>('/api/groups/mine')
      .then((groups) => {
        setMyGroups(groups);
        const persisted = persistedRoom !== null ? groups.find((g) => g.id === persistedRoom) : undefined;
        if (persisted) applyRoom(persisted);
        else if (groups.length === 1) applyRoom(groups[0]);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendChat = useCallback(
    (raw: string, visibility?: RollVisibility, targetUserId?: number) => {
      const isMe = raw.startsWith('/me ');
      const text = isMe ? raw.slice(4).trim() : raw.trim();
      if (!text) return;
      sendMsg({ type: 'chat.send', reqId: crypto.randomUUID(), text, isMe, charId, visibility, targetUserId });
    },
    [charId, sendMsg],
  );

  const rollExpr = useCallback(
    (expression: string, visibility: RollVisibility, label = '', table?: 'master' | 'wild', targetUserId?: number) => {
      // Situative Erschwernis/Erleichterung gilt für den nächsten Wurf, Bogen
      // wie Chat (siehe ModifierPicker) — freie Ausdrücke (getippt oder aus
      // den Würfel-Favoriten) sind da keine Ausnahme. Tabellenwürfe (/master,
      // /wild) sind ein Lookup, kein Ergebnis mit Summe, und bleiben außen vor.
      // Eine Formel nur aus Probe-Namen ist eine Probe: dort wirkt der
      // Modifikator wie bei roll.probe auf die geworfene Summe und reist als
      // eigenes Feld. Als Text an der Formel verschöbe er das ZIEL, in die
      // falsche Richtung.
      const isProbeFormula = !table && parseRollFormula(expression)?.mode === 'probe';
      const finalExpression = !table && !isProbeFormula && modifier !== 0 ? `${expression}${modifier > 0 ? '+' : ''}${modifier}` : expression;
      sendMsg({
        type: 'roll.expr',
        reqId: crypto.randomUUID(),
        label,
        expression: finalExpression,
        visibility,
        charId,
        table,
        targetUserId,
        ...(isProbeFormula && modifier !== 0 ? { modifier } : {}),
      });
      if (!table && modifier !== 0) setModifier(0);
    },
    [charId, sendMsg, modifier, setModifier],
  );

  const rollWichtig = useCallback(
    (expression: string, label = '') => {
      // No visibility, no table, no counterpart: „/i" is always a public
      // announcement, and the server enforces that regardless (see ws.ts).
      sendMsg({
        type: 'roll.expr',
        reqId: crypto.randomUUID(),
        label,
        expression,
        visibility: 'public',
        charId,
        important: true,
      });
    },
    [charId, sendMsg],
  );

  const rollProbe = useCallback(
    (
      forGroupId: number,
      forCharId: number,
      source: ProbeSource,
      visibility: RollVisibility,
      targetUserId?: number,
    ) => {
      // Ein Wurf vom Bogen gehört in den Raum DIESER Gruppe, als DIESER
      // Charakter — notfalls wird dorthin gewechselt (die Nachricht wartet
      // dann in der Outbox auf die neue Verbindung).
      if (groupIdRef.current !== forGroupId) {
        const option = myGroups.find((g) => g.id === forGroupId);
        if (option) applyRoom(option);
      }
      melde(); // das Ergebnis soll man finden — aber selbst hinsehen dürfen
      sendMsg({
        type: 'roll.probe',
        reqId: crypto.randomUUID(),
        source,
        charId: forCharId,
        visibility,
        modifier,
        targetUserId,
      });
      // Gilt nur für DIESEN einen Wurf — mehrere modifizierte Würfe hinter-
      // einander sind selten, ein vergessener Modifikator, der beim nächsten
      // Klick unbemerkt weiterwirkt, wäre schlimmer als ihn neu einzutippen.
      if (modifier !== 0) setModifier(0);
    },
    [myGroups, applyRoom, sendMsg, modifier, setModifier, melde],
  );

  const rollWeaponDamage = useCallback(
    (forGroupId: number, forCharId: number, itemId: number, visibility: RollVisibility, targetUserId?: number) => {
      if (groupIdRef.current !== forGroupId) {
        const option = myGroups.find((g) => g.id === forGroupId);
        if (option) applyRoom(option);
      }
      melde();
      sendMsg({
        type: 'roll.weaponDamage',
        reqId: crypto.randomUUID(),
        charId: forCharId,
        itemId,
        visibility,
        targetUserId,
      });
    },
    [myGroups, applyRoom, sendMsg, melde],
  );

  const rollWaffenlosDamage = useCallback(
    (forGroupId: number, forCharId: number, technik: 'Raufen' | 'Ringen', visibility: RollVisibility, targetUserId?: number) => {
      if (groupIdRef.current !== forGroupId) {
        const option = myGroups.find((g) => g.id === forGroupId);
        if (option) applyRoom(option);
      }
      melde();
      sendMsg({
        type: 'roll.waffenlosDamage',
        reqId: crypto.randomUUID(),
        charId: forCharId,
        technik,
        visibility,
        targetUserId,
      });
    },
    [myGroups, applyRoom, sendMsg, melde],
  );

  const confirmDie = useCallback(
    (entryId: number, dieIndex: number, skip = false) => {
      sendMsg({ type: 'roll.confirm', reqId: crypto.randomUUID(), entryId, dieIndex, skip });
    },
    [sendMsg],
  );

  const legeZurueck = useCallback(
    (entryId: number) => sendMsg({ type: 'roll.zuruecklegen', reqId: crypto.randomUUID(), entryId }),
    [sendMsg],
  );

  const setzeKosten = useCallback(
    (entryId: number, index: number, betrag: number) => sendMsg({ type: 'roll.kosten', reqId: crypto.randomUUID(), entryId, index, betrag }),
    [sendMsg],
  );

  const requestProbe = useCallback(
    (forGroupId: number, targetUserId: number, targetCharId: number, source: ProbeSource, modifier?: number) => {
      // Wie beim Würfeln vom Bogen: erst in den Raum dieser Gruppe, dann
      // senden (die Nachricht wartet notfalls in der Outbox).
      if (groupIdRef.current !== forGroupId) {
        const option = myGroups.find((g) => g.id === forGroupId);
        if (option) applyRoom(option);
      }
      melde();
      sendMsg({ type: 'roll.pending.request', reqId: crypto.randomUUID(), source, targetUserId, targetCharId, modifier });
    },
    [myGroups, applyRoom, sendMsg, melde],
  );

  const acceptRequest = useCallback(
    (requestId: string) => {
      setPendingRequests((prev) => prev.filter((r) => r.id !== requestId));
      sendMsg({ type: 'roll.pending.accept', reqId: crypto.randomUUID(), requestId, modifier });
      if (modifier !== 0) setModifier(0);
    },
    [sendMsg, modifier, setModifier],
  );

  const declineRequest = useCallback(
    (requestId: string) => {
      setPendingRequests((prev) => prev.filter((r) => r.id !== requestId));
      sendMsg({ type: 'roll.pending.decline', reqId: crypto.randomUUID(), requestId });
    },
    [sendMsg],
  );

  const cancelRequest = useCallback(
    (requestId: string) => {
      setPendingRequests((prev) => prev.filter((r) => r.id !== requestId));
      sendMsg({ type: 'roll.pending.cancel', reqId: crypto.randomUUID(), requestId });
    },
    [sendMsg],
  );

  const forceRequest = useCallback(
    (requestId: string) => {
      setPendingRequests((prev) => prev.filter((r) => r.id !== requestId));
      sendMsg({ type: 'roll.pending.force', reqId: crypto.randomUUID(), requestId });
    },
    [sendMsg],
  );

  const requestGroupProbe = useCallback(
    (forGroupId: number, source: ProbeSource, modifier?: number) => {
      if (groupIdRef.current !== forGroupId) {
        const option = myGroups.find((g) => g.id === forGroupId);
        if (option) applyRoom(option);
      }
      melde();
      sendMsg({ type: 'roll.group.request', reqId: crypto.randomUUID(), source, modifier });
    },
    [myGroups, applyRoom, sendMsg, melde],
  );

  const revealGroupRequest = useCallback(
    (groupRequestId: string) => {
      setGroupRequests((prev) => prev.filter((r) => r.id !== groupRequestId));
      sendMsg({ type: 'roll.group.reveal', reqId: crypto.randomUUID(), groupRequestId });
    },
    [sendMsg],
  );

  const cancelGroupRequest = useCallback(
    (groupRequestId: string) => {
      setGroupRequests((prev) => prev.filter((r) => r.id !== groupRequestId));
      sendMsg({ type: 'roll.group.cancel', reqId: crypto.randomUUID(), groupRequestId });
    },
    [sendMsg],
  );

  const proposeCoopPool = useCallback(
    (forGroupId: number, source: ProbeSource, mode: PoolMode) => {
      // Kein eigener Charakter nötig — die Spielleitung hat nie einen, und
      // Vorschlagen tritt nicht automatisch bei (siehe roll.coop.propose im
      // Protokoll).
      if (groupIdRef.current !== forGroupId) {
        const option = myGroups.find((g) => g.id === forGroupId);
        if (option) applyRoom(option);
      }
      melde();
      sendMsg({ type: 'roll.coop.propose', reqId: crypto.randomUUID(), source, mode });
    },
    [myGroups, applyRoom, sendMsg, melde],
  );

  const joinCoopPoolAction = useCallback(
    (poolId: string) => {
      if (charId === null) return;
      sendMsg({ type: 'roll.coop.join', reqId: crypto.randomUUID(), poolId, charId });
    },
    [sendMsg, charId],
  );

  const leaveCoopPoolAction = useCallback(
    (poolId: string) => {
      sendMsg({ type: 'roll.coop.leave', reqId: crypto.randomUUID(), poolId });
    },
    [sendMsg],
  );

  const startCoopPool = useCallback(
    (poolId: string) => {
      sendMsg({ type: 'roll.coop.start', reqId: crypto.randomUUID(), poolId });
    },
    [sendMsg],
  );

  const cancelCoopPool = useCallback(
    (poolId: string) => {
      setCoopPools((prev) => prev.filter((p) => p.id !== poolId));
      sendMsg({ type: 'roll.coop.cancel', reqId: crypto.randomUUID(), poolId });
    },
    [sendMsg],
  );

  const loadMore = useCallback(() => {
    if (groupId === null || loadingMore || !hasMore || feed.length === 0) return;
    // Bewusst angefordert — der 100er-Deckel gilt ab jetzt nicht mehr, bis
    // der nächste echte Neuverbindungsaufbau ihn zurücksetzt (siehe applyRoom).
    trimOverrideRef.current = true;
    setLoadingMore(true);
    const before = feed[0].id;
    apiGet<{ entries: FeedEntry[]; hasMore: boolean }>(`/api/groups/${groupId}/feed?before=${before}&limit=${PAGE_SIZE}`)
      .then((page) => {
        setFeed((prev) => mergeFeed(prev, page.entries));
        setHasMore(page.hasMore);
      })
      .finally(() => setLoadingMore(false));
  }, [groupId, hasMore, loadingMore, feed]);

  const setSchicksalspunkte = useCallback(
    (aktuell: number, max?: number) => {
      if (charId === null) return;
      // Optimistisch in myGroups spiegeln (das ist die einzige Quelle, die die
      // Anzeige liest) — der Server-Wert (geklemmt) kommt gleich danach nach.
      setMyGroups((prev) =>
        prev.map((g) =>
          g.myCharacterId === charId
            ? { ...g, schicksalspunkteAktuell: aktuell, schicksalspunkteMax: max ?? g.schicksalspunkteMax }
            : g,
        ),
      );
      apiPut<{ aktuell: number; max: number }>(`/api/characters/${charId}/schicksalspunkte`, max !== undefined ? { aktuell, max } : { aktuell })
        .then((res) => {
          setMyGroups((prev) =>
            prev.map((g) =>
              g.myCharacterId === charId
                ? { ...g, schicksalspunkteAktuell: res.aktuell, schicksalspunkteMax: res.max }
                : g,
            ),
          );
        })
        .catch(() => {});
    },
    [charId],
  );

  const hydrateBoard = useCallback(
    (
      board: BoardSettings,
      tokens: BoardToken[],
      tiles: Record<string, string>,
      highlights: Record<string, string>,
      overlays: BoardOverlay[],
      fog: string[],
      initiative: BoardInitiative[],
      images: BoardImage[],
      roundTrackers: BoardRoundTracker[],
    ) => {
      setBoardSettings(board);
      setBoardTokens(tokens);
      setBoardTiles(tiles);
      setBoardHighlights(highlights);
      setBoardOverlays(overlays);
      setBoardFog(new Set(fog));
      setBoardInitiative(initiative);
      setBoardImages(images);
      setBoardRoundTrackers(roundTrackers);
    },
    [],
  );

  const createToken = useCallback(
    (input: {
      kind: 'character' | 'marker';
      characterId?: number;
      name?: string;
      color?: string;
      icon?: string;
      iconAsset?: string;
      x: number;
      y: number;
      size?: number;
      radius?: number;
      radiusColor?: string;
      statuses?: string[];
      cover?: string;
      wounds?: { small: number; big: number };
    }) => {
      sendMsg({ type: 'board.token.create', reqId: crypto.randomUUID(), ...input });
    },
    [sendMsg],
  );

  const updateTokenAction = useCallback(
    (tokenId: number, patch: Partial<Pick<BoardToken, 'name' | 'color' | 'icon' | 'iconAsset' | 'hidden' | 'statuses' | 'cover' | 'size' | 'radius' | 'radiusColor' | 'rotation'>>) => {
      sendMsg({ type: 'board.token.update', reqId: crypto.randomUUID(), tokenId, patch });
    },
    [sendMsg],
  );

  const moveTokenAction = useCallback(
    (tokenId: number, x: number, y: number, final?: boolean) => {
      sendMsg({ type: 'board.token.move', reqId: crypto.randomUUID(), tokenId, x, y, final });
    },
    [sendMsg],
  );

  const setTokenWoundsAction = useCallback(
    (tokenId: number, small: number, big: number) => {
      sendMsg({ type: 'board.token.wounds.set', reqId: crypto.randomUUID(), tokenId, small, big });
    },
    [sendMsg],
  );

  const deleteTokenAction = useCallback(
    (tokenId: number) => {
      sendMsg({ type: 'board.token.delete', reqId: crypto.randomUUID(), tokenId });
    },
    [sendMsg],
  );

  const listScenesAction = useCallback(() => sendMsg({ type: 'board.scene.list', reqId: crypto.randomUUID() }), [sendMsg]);
  const createSceneAction = useCallback((name: string) => sendMsg({ type: 'board.scene.create', reqId: crypto.randomUUID(), name }), [sendMsg]);
  const renameSceneAction = useCallback(
    (boardId: number, name: string) => sendMsg({ type: 'board.scene.rename', reqId: crypto.randomUUID(), boardId, name }),
    [sendMsg],
  );
  const deleteSceneAction = useCallback((boardId: number) => sendMsg({ type: 'board.scene.delete', reqId: crypto.randomUUID(), boardId }), [sendMsg]);
  const switchSceneAction = useCallback((boardId: number) => sendMsg({ type: 'board.scene.switch', reqId: crypto.randomUUID(), boardId }), [sendMsg]);

  const updateBoardSettingsAction = useCallback(
    (
      patch: Partial<Pick<BoardSettings, 'permTiles' | 'permLabels' | 'permTokens' | 'permImages' | 'permMove' | 'permPlans' | 'cols' | 'rows'>>,
    ) => {
      sendMsg({ type: 'board.settings.update', reqId: crypto.randomUUID(), patch });
    },
    [sendMsg],
  );

  const paintTilesAction = useCallback(
    (cells: Record<string, string>) => {
      sendMsg({ type: 'board.tiles.paint', reqId: crypto.randomUUID(), cells });
    },
    [sendMsg],
  );

  const paintHighlightsAction = useCallback(
    (cells: Record<string, string>) => {
      sendMsg({ type: 'board.highlights.paint', reqId: crypto.randomUUID(), cells });
    },
    [sendMsg],
  );

  const createOverlayAction = useCallback(
    (kind: 'label' | 'measure', data: LabelOverlayData | MeasureOverlayData) => {
      // Die Überladungen im Interface halten Aufrufer bei kind<->data
      // ehrlich; hier innen reicht die vereinigte Form.
      sendMsg({ type: 'board.overlay.create', reqId: crypto.randomUUID(), kind, data } as ClientToServerMessage);
    },
    [sendMsg],
  );

  const updateOverlayAction = useCallback(
    (overlayId: number, patch: Partial<LabelOverlayData> | MeasureOverlayData) => {
      sendMsg({ type: 'board.overlay.update', reqId: crypto.randomUUID(), overlayId, patch });
    },
    [sendMsg],
  );

  const deleteOverlayAction = useCallback(
    (overlayId: number) => {
      sendMsg({ type: 'board.overlay.delete', reqId: crypto.randomUUID(), overlayId });
    },
    [sendMsg],
  );
  const createImageAction = useCallback(
    (input: { assetSlug: string; modus?: ImageModus; x: number; y: number; w: number; h: number; rotation?: number; opacity?: number }) => {
      sendMsg({ type: 'board.image.create', reqId: crypto.randomUUID(), ...input });
    },
    [sendMsg],
  );
  const updateImageAction = useCallback(
    (imageId: number, patch: Partial<Pick<BoardImage, 'modus' | 'x' | 'y' | 'w' | 'h' | 'rotation' | 'opacity' | 'z' | 'hidden'>>) => {
      sendMsg({ type: 'board.image.update', reqId: crypto.randomUUID(), imageId, patch });
    },
    [sendMsg],
  );
  const deleteImageAction = useCallback(
    (imageId: number) => {
      sendMsg({ type: 'board.image.delete', reqId: crypto.randomUUID(), imageId });
    },
    [sendMsg],
  );

  const paintFogAction = useCallback(
    (cells: Record<string, boolean>) => {
      sendMsg({ type: 'board.fog.set', reqId: crypto.randomUUID(), cells });
    },
    [sendMsg],
  );

  const addInitiativeAction = useCallback(
    (tokenId: number, mode?: 'normal' | 'surprise') => {
      sendMsg({ type: 'board.initiative.add', reqId: crypto.randomUUID(), tokenId, mode });
    },
    [sendMsg],
  );
  const removeInitiativeAction = useCallback(
    (tokenId: number) => {
      sendMsg({ type: 'board.initiative.remove', reqId: crypto.randomUUID(), tokenId });
    },
    [sendMsg],
  );
  const setInitiativeBasisAction = useCallback(
    (tokenId: number, basis: number) => {
      sendMsg({ type: 'board.initiative.setBasis', reqId: crypto.randomUUID(), tokenId, basis });
    },
    [sendMsg],
  );
  const startCombatAction = useCallback(() => {
    sendMsg({ type: 'board.combat.start', reqId: crypto.randomUUID() });
  }, [sendMsg]);
  const endCombatAction = useCallback(() => {
    sendMsg({ type: 'board.combat.end', reqId: crypto.randomUUID() });
  }, [sendMsg]);
  const nextTurnAction = useCallback(() => {
    sendMsg({ type: 'board.turn.next', reqId: crypto.randomUUID() });
  }, [sendMsg]);
  const createRoundTrackerAction = useCallback(
    (label: string, startCount: number) => {
      sendMsg({ type: 'board.roundTracker.create', reqId: crypto.randomUUID(), label, startCount });
    },
    [sendMsg],
  );
  const setRoundTrackerCountAction = useCallback(
    (trackerId: number, count: number) => {
      sendMsg({ type: 'board.roundTracker.setCount', reqId: crypto.randomUUID(), trackerId, count });
    },
    [sendMsg],
  );
  const deleteRoundTrackerAction = useCallback(
    (trackerId: number) => {
      sendMsg({ type: 'board.roundTracker.delete', reqId: crypto.randomUUID(), trackerId });
    },
    [sendMsg],
  );
  const centerViewAction = useCallback(
    (x: number, y: number, zoom: number) => {
      sendMsg({ type: 'board.view.center', reqId: crypto.randomUUID(), x, y, zoom });
    },
    [sendMsg],
  );
  const pingCellAction = useCallback(
    (x: number, y: number) => {
      sendMsg({ type: 'board.cell.ping', reqId: crypto.randomUUID(), x, y });
    },
    [sendMsg],
  );

  return (
    <DicePanelCtx.Provider
      value={{
        groupId,
        charId,
        myGroups,
        feed,
        connected,
        hasMore,
        loadingMore,
        collapsed,
        toggle,
        ungelesen,
        pulsiert,
        ton,
        setTon,
        tonZuletzt,
        lautstaerke,
        setLautstaerke,
        hidden,
        setHidden,
        serverError,
        modifier,
        setModifier,
        diceCode,
        setDiceCode,
        selectRoom,
        sendChat,
        rollExpr,
        rollProbe,
        rollWeaponDamage,
        rollWaffenlosDamage,
        confirmDie,
        legeZurueck,
        setzeKosten,
        pendingRequests,
        groupRequests,
        coopPools,
        presenceNotes,
        requestProbe,
        acceptRequest,
        declineRequest,
        cancelRequest,
        forceRequest,
        requestGroupProbe,
        revealGroupRequest,
        cancelGroupRequest,
        proposeCoopPool,
        joinCoopPool: joinCoopPoolAction,
        leaveCoopPool: leaveCoopPoolAction,
        startCoopPool,
        cancelCoopPool,
        refreshRooms,
        loadMore,
        setSchicksalspunkte,
        rollWichtig,
        kino,
        kinoBeenden,
        boardTokens,
        boardSettings,
        boardTiles,
        boardHighlights,
        boardOverlays,
        boardFog,
        boardInitiative,
        boardRoundTrackers,
        boardImages,
        hydrateBoard,
        boardScenes,
        boardSceneFading,
        listScenes: listScenesAction,
        createScene: createSceneAction,
        renameScene: renameSceneAction,
        deleteScene: deleteSceneAction,
        switchScene: switchSceneAction,
        createToken,
        updateToken: updateTokenAction,
        moveToken: moveTokenAction,
        deleteToken: deleteTokenAction,
        setTokenWounds: setTokenWoundsAction,
        updateBoardSettings: updateBoardSettingsAction,
        paintTiles: paintTilesAction,
        paintHighlights: paintHighlightsAction,
        createOverlay: createOverlayAction,
        updateOverlay: updateOverlayAction,
        deleteOverlay: deleteOverlayAction,
        paintFog: paintFogAction,
        addInitiative: addInitiativeAction,
        removeInitiative: removeInitiativeAction,
        setInitiativeBasis: setInitiativeBasisAction,
        startCombat: startCombatAction,
        endCombat: endCombatAction,
        nextTurn: nextTurnAction,
        createRoundTracker: createRoundTrackerAction,
        setRoundTrackerCount: setRoundTrackerCountAction,
        deleteRoundTracker: deleteRoundTrackerAction,
        boardViewCenter,
        centerView: centerViewAction,
        boardCellPing,
        pingCell: pingCellAction,
        boardTokenTrail,
        createImage: createImageAction,
        updateImage: updateImageAction,
        deleteImage: deleteImageAction,
      }}
    >
      {children}
    </DicePanelCtx.Provider>
  );
}
