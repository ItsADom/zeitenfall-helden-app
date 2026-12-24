// Wire types for the virtual table's token/tile traffic — rides the SAME
// socket as diceProtocol.ts (extend the existing socket, don't add a second one).
// Kept in its own file so the dice protocol stays focused; re-exported from
// the shared barrel and folded into ClientToServerMessage/ServerToClientMessage
// in diceProtocol.ts.

import type { CellCoord } from './board.js';

export type BoardPerm = 'gm' | 'all';

/**
 * The subset of `boards` a client needs — cols/rows to size the grid, the
 * five `perm_*` rights (fog/measuring aren't columns at all, see the schema
 * comment in the plan), and `rev` for future gap-detection. Tiles/fog stay
 * server/board.ts-only until painting/fog actually ship (Phases 6/10) — no
 * point typing wire fields nothing sends yet.
 */
export interface BoardSettings {
  id: number;
  groupId: number;
  /** Scene name (a group has several boards, see board.scene.* below). */
  name: string;
  cols: number;
  rows: number;
  /** Deterministic autotile noise seed (feTurbulence) — same input, same picture on every client. Never changes after creation. */
  seed: number;
  permTiles: BoardPerm;
  permLabels: BoardPerm;
  permTokens: BoardPerm;
  permImages: BoardPerm;
  permMove: BoardPerm;
  /** "Ortspläne": players may load place plans as scenes and save into their group's plans (world map phase 2). */
  permPlans: BoardPerm;
  /** The place plan (world map) this scene is linked to; null = none. */
  planMapId: number | null;
  round: number;
  turnIndex: number;
  rev: number;
}

/** A persistent, movable text label anchored to a board position — see board_overlays.kind. */
export interface LabelOverlayData {
  x: number;
  y: number;
  text: string;
}

/**
 * Persistent, movable measure shapes — see "Measure shapes" in the plan.
 * None of these snap to the grid — same free, continuous positioning as a
 * token (settled with the developer during Phase 8 slice 3/3: a measure
 * shape's origin should follow the drag exactly, not jump to a cell
 * boundary/center). Ruler is `gridDistance` between two points; circle/
 * rectangle/cone are all rendered as true geometry (circle, rect, pie
 * wedge) rather than a unioned set of highlighted cells — `shared/src/
 * board.ts`'s `shapeCells`/`MeasureShape` stay available for a future
 * cell-coverage LOOKUP (e.g. "which tokens are inside this template"), just
 * not for how the shape is drawn. `spread` is the cone's full opening angle
 * in degrees, per-shape rather than a fixed constant — different effects
 * have different length/width ratios. `label`/`color` are both optional and
 * per-shape (never a board default) — a GM naming/coloring "Feuerball" vs.
 * "Kegelangriff" so several shapes on the table stay tellable apart; unset
 * means the plain default look every shape had before this existed.
 */
export type MeasureOverlayData =
  | { kind: 'ruler'; from: CellCoord; to: CellCoord; label?: string; color?: string }
  | { kind: 'trail'; from: CellCoord; to: CellCoord; label?: string; color?: string }
  | { kind: 'circle'; origin: CellCoord; radius: number; label?: string; color?: string }
  | { kind: 'rectangle'; from: CellCoord; to: CellCoord; label?: string; color?: string }
  | { kind: 'cone'; origin: CellCoord; angle: number; length: number; spread: number; label?: string; color?: string };

/**
 * board_overlays row — a discriminated union so `data`'s shape follows
 * `kind`. `ownerUserId` is only ever set on a 'measure' shape (a label is
 * never capped, see "Limit active measure shapes per player" in TODO.md) —
 * present on both variants anyway so a client can count its own active
 * shapes without a kind-narrowing dance first.
 */
export type BoardOverlay =
  | { id: number; boardId: number; kind: 'label'; data: LabelOverlayData; hidden: boolean; ownerUserId: number | null }
  | { id: number; boardId: number; kind: 'measure'; data: MeasureOverlayData; hidden: boolean; ownerUserId: number | null };

/**
 * board_initiative row — one per token in the current combat's roster.
 * Nobody clicks a "roll" button: the whole roster rolls together, ini_basis +
 * a FRESH 1W6 (never cumulative), at combat start and again every time the
 * turn pointer wraps past the last combatant — see `nextTurn()`/
 * `activeTurnOrder()`/`tickDeathCountdowns()` in shared/src/board.ts.
 * `iniBasis` is GM-typed for a marker/monster token; for a character token
 * it's ignored and recomputed live from the sheet at every roll instead, so
 * it always reflects the sheet's current Initiative-Basis. `value` is that
 * round's rolled total, meaningless while `rolledThisRound` is false.
 * `activeThisRound` is false only before the very first roll (a pre-combat
 * add) — a mid-round add (Normal or Überraschung, see `board.initiative.add`)
 * is active immediately, ordered by `roundOrder` rather than `value` (see the
 * module comment in shared/src/board.ts for why). `deathCountdown` is null
 * while the token isn't dying.
 */
export interface BoardInitiative {
  id: number;
  boardId: number;
  tokenId: number;
  iniBasis: number;
  value: number;
  activeThisRound: boolean;
  roundOrder: number;
  rolledThisRound: boolean;
  deathCountdown: number | null;
}

/**
 * board_round_trackers row — a personal round-duration countdown (TODO.md
 * "Round tracker for spell duration"), independent of the ordered
 * board_initiative roster above. Fully private: never sent to any viewer but
 * its own creator, GM included — so there is no ownerUserId on the wire at
 * all, unlike BoardToken/BoardImage (a client only ever receives its own).
 * Decrements by 1 (floored at 0, no auto-removal) at the same round-wrap
 * point that rerolls initiative — see stepTurn in server/src/board.ts. The
 * owner can also bump it up/down freely at any time (board.roundTracker.
 * setCount), which covers recasting a spell to recharge its duration.
 */
export interface BoardRoundTracker {
  id: number;
  boardId: number;
  label: string;
  currentCount: number;
}

export type ImageModus = 'objekt' | 'hintergrund';

/**
 * board_images row (Phase 12, "Images on the table"). Placed AFTER its bytes
 * are uploaded through POST /api/groups/:id/board/images — that endpoint is
 * REST because it carries bytes; everything about an already-placed image
 * (move/resize/rotate/reorder/hide) goes over WS like every other board
 * mutation. `w`/`h` are the image's OWN footprint in cells, never "the whole
 * board" — a `hintergrund` image is not stretched, it just becomes locked
 * and non-interactive, drawn below the tile layer (see "Background ≠
 * backdrop" in the plan).
 */
export interface BoardImage {
  id: number;
  boardId: number;
  assetSlug: string;
  modus: ImageModus;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  z: number;
  /**
   * GM-only: withheld from players entirely. The one all-or-nothing escape
   * hatch for images — fog cannot redact an image's bytes per cell without
   * decoding it (see "Fog over images is cosmetic" in the plan), so this
   * flag is the mechanism for a prepared map section the GM wants to reveal
   * later.
   */
  hidden: boolean;
}

export type TokenKind = 'character' | 'marker';

/**
 * House-rule wound tracking (TODO.md "Wound tracking / count-display on VTT
 * tokens") — separate from the LE resource, purely manual entry (+1/-1, no
 * damage-number math), never touched by the character sheet. `small`/`big`
 * per the confirmed rule: damage ≥ Wundschwelle is one small wound, damage
 * ≥ 2×Wundschwelle is one big wound (two small ones internally count as one
 * big one, three big-wound-equivalents means death) — none of that is
 * computed here, this is just the raw counters.
 */
export interface TokenWounds {
  small: number;
  big: number;
}

export interface BoardToken {
  id: number;
  boardId: number;
  kind: TokenKind;
  characterId: number | null;
  /**
   * Who controls this token. For `kind: 'character'` it's set at creation
   * from the linked character's own player and never independently
   * settable afterward (patching it is rejected server-side). For
   * `kind: 'marker'` it starts `null` (unowned — nobody's created a marker
   * "as" anyone) and, per TODO.md "show a token's current owner, and allow
   * changing it on the fly", is reassignable afterward via board.token.
   * update's patch — the GM or the token's CURRENT owner may hand it to
   * someone else or release it back to `null` (e.g. a marker the GM created
   * handed off to a player).
   */
  ownerUserId: number | null;
  name: string;
  color: string;
  icon: string;
  /**
   * Key into TOKEN_ICONS (shared/src/tokenIcons.ts), '' = none — a picked
   * piece of curated art, marker/monster tokens only (a character token
   * uses its own uploaded tokenImage instead, see below; never both).
   * Overrides `icon`/initials when set, same override order tokenImage has
   * over icon/initials for a character token.
   */
  iconAsset: string;
  x: number;
  y: number;
  size: number;
  /** Range ring around the token, in Schritt — 0 = none. AOE/torch/vision, moves with the token. */
  radius: number;
  /** Ring colour+opacity, #rrggbb(aa) — independent of `color` (the token itself). */
  radiusColor: string;
  /** GM-only token — Phase 5 does NOT redact this over the wire yet (see ws.ts); that structural piece lands with fog (Phase 10). */
  hidden: boolean;
  /** Facing/view direction, degrees, 0 = pointing right (same convention as MeasureOverlayData's cone `angle`) — purely cosmetic, drawn by rotating the token's own circle+icon content, not the range ring/statuses/cover. */
  rotation: number;
  /** Corner badges — keys into BOARD_STATUSES, never the emoji itself. */
  statuses: string[];
  /** At most one, drawn over the whole token — key into BOARD_COVERS, '' = none. */
  cover: string;
  /** Computed at read time from the linked character, never stored on the token row. */
  portrait: boolean;
  /**
   * Computed at read time from the linked character's own uploaded token
   * image (Einstellungen, separate upload from the sheet portrait — see
   * TODO.md/"VTT token appearance" concept notes), never stored on the token
   * row. Always false for a marker/monster token — that upload is
   * character-only; a marker/monster picks from `iconAsset` instead (see
   * above), never uploads its own image.
   */
  tokenImage: boolean;
  /**
   * A marker/monster token's wounds are public: everyone who can see the
   * token sees them. A character token's wounds are null when the viewer is
   * neither its owner nor the GM — this one field is redacted independently
   * of the token's own visibility (see woundsVisibleTo in server/src/board.ts):
   * the token itself can be perfectly visible to the whole room while its
   * wounds stay private to owner+GM, following the same owner-bypass
   * population as token edit rights, but as a display filter instead of an
   * edit check.
   */
  wounds: TokenWounds | null;
  sort: number;
}

export type BoardClientMessage =
  // kind: 'character' needs characterId (server pulls name/portrait itself —
  // never trust a client-supplied name for someone else's character); kind:
  // 'marker' takes name/color/icon/iconAsset as typed, ad hoc. radius/
  // radiusColor/statuses/cover are marker-only (a pasted copy of another
  // marker's full appearance, see VirtualTable.tsx's copy/paste gesture) —
  // ignored for kind: 'character', same as the other cosmetic fields are for
  // a linked character's own values.
  | {
      type: 'board.token.create';
      reqId: string;
      kind: TokenKind;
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
      wounds?: TokenWounds;
    }
  // Everything about a token except its position — perm_tokens governs this
  // (create/delete/edit), perm_move governs only board.token.move below.
  // `ownerUserId` (TODO.md "show a token's current owner, and allow
  // changing it on the fly") is the one field in this patch NOT gated by
  // perm_tokens/canEditTokens like the rest — server-side it's restricted to
  // marker tokens (a character token's owner is implied by its player link)
  // and to the GM or the token's CURRENT owner, regardless of who else may
  // otherwise edit this token. `null` releases it to nobody.
  | {
      type: 'board.token.update';
      reqId: string;
      tokenId: number;
      patch: Partial<Pick<BoardToken, 'name' | 'color' | 'icon' | 'iconAsset' | 'hidden' | 'statuses' | 'cover' | 'size' | 'radius' | 'radiusColor' | 'rotation' | 'ownerUserId'>>;
    }
  // One message per drag, sent on release — the client renders the whole
  // drag locally and never broadcasts a live position (settled with the
  // developer: nobody needs to watch a token travel, only where it lands).
  | { type: 'board.token.move'; reqId: string; tokenId: number; x: number; y: number; final?: boolean }
  | { type: 'board.token.delete'; reqId: string; tokenId: number }
  // Character tokens: NOT gated by permTokens/canEditTokens like
  // board.token.update above — same stricter owner-or-GM-only population as
  // the wounds field's own visibility (see TokenWounds's doc comment), even
  // on a board where "all" may otherwise edit tokens. Marker tokens: their
  // wounds are public, so the ordinary token-edit rights apply. Absolute values (same
  // idiom as board.initiative.setBasis), so both the ±1 buttons and a typed
  // edit reuse the one message. Answered with the normal board.token.updated
  // broadcast, not a dedicated message type — wounds is just another
  // (per-viewer-redacted) field on the token.
  | { type: 'board.token.wounds.set'; reqId: string; tokenId: number; small: number; big: number }
  // GM only. Fog/measuring aren't here — fog has no toggle by design, measuring is always 'all'.
  // `cols`/`rows`: the grid size — governs grid-lines/fog/paint/cell-snapping
  // only, NEVER where tokens/images/overlays are allowed to exist (those stay
  // wherever they are; a shrink never strands them, see the "Bigger,
  // GM-configurable drawing area" plan).
  | {
      type: 'board.settings.update';
      reqId: string;
      patch: Partial<Pick<BoardSettings, 'permTiles' | 'permLabels' | 'permTokens' | 'permImages' | 'permMove' | 'permPlans' | 'cols' | 'rows'>>;
    }
  // Painting a stroke/brush/rectangle — client accumulates cells locally
  // (same "one message on release" shape as a token drag, see above) and
  // sends only the cells it actually touched, never a whole-map replace (see
  // "Tile and fog writes are deltas" in the plan — a player's tile map has
  // fogged cells already stripped once fog exists, so a whole-map save from
  // them would erase what's hidden underneath). Each value is a tagged
  // string per parseTileValue in shared/src/board.ts; '' erases that cell
  // back to unpainted.
  | { type: 'board.tiles.paint'; reqId: string; cells: Record<string, string> }
  // Same delta shape as board.tiles.paint, but for the highlight/tint layer
  // (highlights_json) — a GM-only overlay ABOVE the tile, kept as a separate
  // key so erasing a highlight never touches the tile underneath. Only ever
  // colour values ('' or #rrggbb(aa)), never a texture/asset tag.
  | { type: 'board.highlights.paint'; reqId: string; cells: Record<string, string> }
  | { type: 'board.overlay.create'; reqId: string; kind: 'label'; data: LabelOverlayData }
  // A measure shape is created whole (drag-to-size on the client, one
  // message on release — same "render locally, sync once" shape as
  // everything else that drags) rather than via a patch-based update
  // afterward; see board.overlay.update below for why edits still exist.
  | { type: 'board.overlay.create'; reqId: string; kind: 'measure'; data: MeasureOverlayData }
  // One message carries both a drag's dropped-at position AND a text edit —
  // labels have a single permission (perm_labels), unlike tokens' move/edit
  // split, so there is no reason for two message types. Same "render the
  // drag locally, sync once on release" shape as a token move. Reused for
  // measure shapes too — dragging one to reposition/resize sends its whole
  // new `data` as the patch (a measure shape has no field that survives a
  // drag the way a label's text does, so there's nothing to merge).
  | { type: 'board.overlay.update'; reqId: string; overlayId: number; patch: Partial<LabelOverlayData> | MeasureOverlayData }
  | { type: 'board.overlay.delete'; reqId: string; overlayId: number }
  // GM only (canEditFog — hard-coded, not a perm_*). Delta cells, same "never
  // a whole-map replace" shape as board.tiles.paint: true = hide this cell,
  // false = reveal it. The fog MASK itself is public (every viewer gets the
  // same board.fog.updated broadcast unfiltered) — only its CONTENTS are
  // redacted, which is why revealing a cell separately triggers synthetic
  // board.tiles.painted/board.highlights.painted/board.token.created/
  // board.overlay.created messages to players for whatever was hiding there
  // (see "Realtime design" in the plan and emitBoardChange in server/src/
  // ws.ts) — those aren't part of this message's own payload.
  | { type: 'board.fog.set'; reqId: string; cells: Record<string, boolean> }
  // Initiative and rounds (Phase 10, turn-pointer design). Roster
  // add/remove/setBasis and starting/ending combat are GM-only
  // (canManageInitiative — hard-coded, same shape as canEditFog: running
  // combat is not a delegable perm_*). Advancing the turn pointer
  // (board.turn.next) is the one exception — the GM OR the current
  // combatant's own owner may call it, same owner-bypass shape as
  // canMoveToken, so a player can pass their own turn without waiting on the
  // GM. Nobody ever sends a rolled value — every roll (combat start, and
  // every round wrap) is server-computed: Initiative-Basis (live from the
  // sheet for a character, `board.initiative.setBasis` for a marker/monster)
  // plus a fresh 1W6, never cumulative.
  // `mode` (GM's rule, see the module comment on InitiativeEntry in
  // shared/src/board.ts): only meaningful for a MID-COMBAT add (round > 0) —
  // 'normal' (the default, also what a pre-combat add always uses since the
  // choice is meaningless before the first roll) queues the token to act
  // LAST this round; 'surprise' cuts it in to act FIRST, right now,
  // interrupting/ending whoever is currently acting.
  | { type: 'board.initiative.add'; reqId: string; tokenId: number; mode?: 'normal' | 'surprise' }
  | { type: 'board.initiative.remove'; reqId: string; tokenId: number }
  /** Marker/monster only — a character's basis always comes from its sheet and ignores this. */
  | { type: 'board.initiative.setBasis'; reqId: string; tokenId: number; basis: number }
  // Rolls everyone currently in the roster and begins round 1. Rejected if
  // the roster is empty or a combat is already running (round > 0).
  | { type: 'board.combat.start'; reqId: string }
  // Deletes the whole roster and resets round/turn back to 0 — ending combat
  // is a full reset, not a pause; the next board.combat.start begins fresh.
  | { type: 'board.combat.end'; reqId: string }
  // Advances the turn pointer. Past the last combatant in the CURRENT
  // round's active order, this instead bumps the round: re-rolls the whole
  // roster (including anyone added mid-round), ticks death countdowns, and
  // resets the pointer to the top. Whatever this lands on, the server keeps
  // advancing past it automatically — without a further client message —
  // while it's a token hidden from players (developer feedback: a player
  // must never see the round stall on an invisible combatant, which would
  // itself give away that something is happening off-screen). The GM still
  // sees the normal round/turn state; only the skip itself is silent.
  | { type: 'board.turn.next'; reqId: string }
  // "Center all on my view" (Phase 11) — a one-shot broadcast, not board
  // state (see "Persisted vs ephemeral" in the plan): nothing is written to
  // `boards`, so a client that joins a moment later never sees it. Available
  // to everyone, not just the GM — small table, socially self-regulating.
  // Every viewer (the sender included — no discrimination between the two,
  // same message reaches everyone) eases its own camera to {x, y, zoom} and
  // shows the same toast.
  | { type: 'board.view.center'; reqId: string; x: number; y: number; zoom: number }
  // "Point at a cell" ping (rolz.org-style) — same ephemeral shape as
  // board.view.center: nothing written to `boards`, available to everyone,
  // sender included in the broadcast. Fires from a plain click on an empty
  // cell with the 'select' tool active (client-side gate; the cell bounds
  // check below is the only server-side validation). x/y are cell indices,
  // not board pixels.
  | { type: 'board.cell.ping'; reqId: string; x: number; y: number }
  // Places an already-uploaded asset (see POST .../board/images) on the
  // board. Guarded by perm_images (canEditImages), like every other
  // board.image.* message. `modus` defaults to 'objekt'; `rotation`/
  // `opacity` default to 0/1 if omitted.
  | {
      type: 'board.image.create';
      reqId: string;
      assetSlug: string;
      modus?: ImageModus;
      x: number;
      y: number;
      w: number;
      h: number;
      rotation?: number;
      opacity?: number;
    }
  // Move/resize/rotate/opacity/z-order/hidden/modus — one patch message,
  // same shape as board.token.update. `hidden` is GM-only server-side, same
  // reasoning as a token's hidden flag.
  | {
      type: 'board.image.update';
      reqId: string;
      imageId: number;
      patch: Partial<Pick<BoardImage, 'modus' | 'x' | 'y' | 'w' | 'h' | 'rotation' | 'opacity' | 'z' | 'hidden'>>;
    }
  | { type: 'board.image.delete'; reqId: string; imageId: number }
  // Round trackers (TODO.md "Round tracker for spell duration"). Available to
  // everyone, not just the GM — same "socially self-regulating, no perm_*"
  // shape as board.view.center, since this is personal record-keeping with
  // no shared/GM visibility at all. `startCount`/`count` are absolute values
  // (same idiom as board.initiative.setBasis's `basis`), so both the +1/-1
  // buttons and a typed edit reuse the one setCount message.
  | { type: 'board.roundTracker.create'; reqId: string; label: string; startCount: number }
  | { type: 'board.roundTracker.setCount'; reqId: string; trackerId: number; count: number }
  | { type: 'board.roundTracker.delete'; reqId: string; trackerId: number }
  // Scenes. All GM-only
  // (canManageScenes). The GM's picker is the only consumer of the list, which
  // is answered to the requester alone; `switch` is the one that reaches the room.
  | { type: 'board.scene.list'; reqId: string }
  | { type: 'board.scene.create'; reqId: string; name: string }
  | { type: 'board.scene.rename'; reqId: string; boardId: number; name: string }
  | { type: 'board.scene.delete'; reqId: string; boardId: number }
  | { type: 'board.scene.switch'; reqId: string; boardId: number };

/** One row of the GM's scene picker. */
export interface BoardSceneSummary {
  id: number;
  name: string;
  cols: number;
  rows: number;
}

export type BoardServerMessage =
  // fromX/fromY: only set when this broadcast comes from board.token.move
  // (never from board.token.update/wounds.set/create) — the origin cell the
  // move handler already had as `existing.x/y` before overwriting it, so
  // every receiving client (including the mover) can compute the same
  // step-counter trail locally via chebyshevPath (VirtualTable.tsx) without
  // the server ever serializing a path over the wire. Same tokenVisibleTo
  // filtering as the token itself, so a trail through/into fog respects
  // visibility exactly like the move.
  | { type: 'board.token.created'; token: BoardToken; fromX?: number; fromY?: number }
  | { type: 'board.token.updated'; token: BoardToken; fromX?: number; fromY?: number }
  | { type: 'board.token.deleted'; tokenId: number }
  | { type: 'board.settings.updated'; board: BoardSettings }
  | { type: 'board.tiles.painted'; cells: Record<string, string> }
  | { type: 'board.highlights.painted'; cells: Record<string, string> }
  | { type: 'board.overlay.created'; overlay: BoardOverlay }
  | { type: 'board.overlay.updated'; overlay: BoardOverlay }
  | { type: 'board.overlay.deleted'; overlayId: number }
  /** cellKey -> hidden? — the mask itself, same for every viewer (public per the fog design). */
  | { type: 'board.fog.updated'; cells: Record<string, boolean> }
  /**
   * The whole initiative roster PLUS round/turnIndex, per viewer, in one
   * message — same "full replace, not a delta" shape as board.settings.
   * updated, since the list is always short and round/turnIndex/the roster
   * change together on every mutation here (add/remove/setBasis/start/end/
   * next-turn all touch at least one of the three). Entries for a
   * hidden-from-this-viewer token are left out server-side (see
   * redactSnapshotForViewer/board.ts), same guarantee as tokens/labels.
   */
  | { type: 'board.initiative.updated'; round: number; turnIndex: number; entries: BoardInitiative[] }
  /** `by` is the sender's display name, for the toast every viewer (including the sender) shows on receipt. */
  | { type: 'board.view.centered'; x: number; y: number; zoom: number; by: string }
  /** `by` is the sender's display name, shown next to the pulsing ring every viewer (including the sender) renders on receipt. */
  | { type: 'board.cell.pinged'; x: number; y: number; by: string }
  | { type: 'board.image.created'; image: BoardImage }
  | { type: 'board.image.updated'; image: BoardImage }
  | { type: 'board.image.deleted'; imageId: number }
  /**
   * The sender's own round trackers, whole-list-replace (same "always short,
   * full state not a delta" shape as board.initiative.updated) — sent ONLY
   * to the connections of the tracker owner, never broadcast, including the
   * silent decrement every round-wrap triggers for everyone's trackers at
   * once (see stepTurn in server/src/board.ts — each connected owner gets
   * their own copy of this message, nobody else's).
   */
  | { type: 'board.roundTracker.updated'; trackers: BoardRoundTracker[] }
  /** To the requesting GM only, never broadcast. Answers list and follows every create/rename/delete so the picker needs no second round-trip. */
  | { type: 'board.scene.list.result'; scenes: BoardSceneSummary[] }
  /**
   * The room moved to another scene. Built per viewer (same redaction as the
   * REST snapshot, round trackers included: those are private and per scene),
   * carrying the WHOLE new scene so every client hydrates directly instead of
   * racing a follow-up fetch.
   */
  | { type: 'board.scene.switched'; snapshot: BoardSceneSnapshot };

/** Everything hydrateBoard() takes, in one piece — the wire shape of a scene switch. */
export interface BoardSceneSnapshot {
  board: BoardSettings;
  tokens: BoardToken[];
  tiles: Record<string, string>;
  highlights: Record<string, string>;
  overlays: BoardOverlay[];
  /** Cell keys of the fog mask (public, see board.fog.updated). */
  fog: string[];
  initiative: BoardInitiative[];
  images: BoardImage[];
  roundTrackers: BoardRoundTracker[];
}
