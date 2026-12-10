// World map schema. See docs/concepts/world-map.md and shared/src/weltkarte.ts.
//
// Its own file like the wiki's, imported in index.ts right after db.js, so the
// base schema and its migrations have run before this. All tables are new:
// `CREATE TABLE IF NOT EXISTS` is the whole migration, PRAGMA user_version
// stays untouched.
//
// Two rules shape the foreign keys:
//
//  * No data loss. Deleting a GROUP must not delete what its players wrote.
//    Owner columns use ON DELETE SET NULL, which turns a group's place or
//    entry into a GM one. That is also the safe direction for spoilers: a GM
//    place without `fuer_alle` or reveal rows, and a GM entry without
//    `fuer_alle` or group rows, are visible to nobody but the GM. Only the
//    pure visibility rows (reveals, entry groups) cascade away with a group.
//  * Places and entries are deleted softly (`geloescht_at`), like wiki
//    pages: an evening's notes don't vanish with one misclick. The CASCADEs
//    from maps downwards only matter for a deliberate hard delete.
//
// Tiles are NOT here: they live in helden-assets.db (owner_type 'map',
// owner_id = maps.id). There is no cross-database cascade, so any hard delete
// of a map must call loescheAssetsFuer() itself.
import { db } from '../db.js';

db.exec(`
  CREATE TABLE IF NOT EXISTS maps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    -- Size of the uploaded original in pixels. Every coordinate on this map
    -- (places, routes) is in these pixels, so re-uploading an image of the
    -- same size keeps every marker where it was.
    breite INTEGER NOT NULL DEFAULT 0,
    hoehe INTEGER NOT NULL DEFAULT 0,
    -- Tile pyramid: zoom levels 0..max_zoom, where max_zoom shows the
    -- original 1:1. kachel_version goes up with every upload; tile URLs
    -- carry it, so long browser caching can never serve an old image.
    kachel_groesse INTEGER NOT NULL DEFAULT 256,
    max_zoom INTEGER NOT NULL DEFAULT 0,
    kachel_version INTEGER NOT NULL DEFAULT 0,
    -- Scale set by the GM's calibration line; NULL = not calibrated yet
    -- (the travel calculator then only accepts typed distances).
    km_pro_px REAL,
    -- Later: sub-maps (click a city -> city map). Unused in the MVP.
    parent_map_id INTEGER REFERENCES maps(id) ON DELETE SET NULL,
    erstellt_von INTEGER REFERENCES users(id) ON DELETE SET NULL,
    geloescht_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS map_places (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    x REAL NOT NULL,
    y REAL NOT NULL,
    -- One of ORT_TYPEN (shared/src/weltkarte.ts); checked on write.
    typ TEXT NOT NULL DEFAULT 'sonstiges',
    -- The canonical name. A group may know the place under another name,
    -- see map_place_reveals.label.
    name TEXT NOT NULL,
    -- NULL = GM place (hidden until fuer_alle or a reveal row);
    -- a group id = that group's own place, never shown to anyone else.
    owner_group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
    -- Common knowledge: revealed to every fixed group, including later ones.
    -- Only meaningful for GM places.
    fuer_alle INTEGER NOT NULL DEFAULT 0,
    erstellt_von INTEGER REFERENCES users(id) ON DELETE SET NULL,
    geloescht_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_map_places_map ON map_places(map_id);

  -- GM place revealed to one group, optionally under another name.
  CREATE TABLE IF NOT EXISTS map_place_reveals (
    place_id INTEGER NOT NULL REFERENCES map_places(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    label TEXT,
    revealed_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (place_id, group_id)
  );

  CREATE TABLE IF NOT EXISTS map_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    place_id INTEGER NOT NULL REFERENCES map_places(id) ON DELETE CASCADE,
    -- One of EINTRAG_KATEGORIEN; checked on write.
    kategorie TEXT NOT NULL DEFAULT 'allgemein',
    titel TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    -- OWNER, separate from visibility: NULL = written by the GM, read-only
    -- for players even once revealed to them; a group id = that group's
    -- notebook, editable by its members and visible to that group only.
    owner_group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
    -- Common knowledge (GM entries only).
    fuer_alle INTEGER NOT NULL DEFAULT 0,
    autor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    geloescht_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_map_entries_place ON map_entries(place_id);

  -- GM entry revealed to one group. A GM entry with no rows here and without
  -- fuer_alle is GM-only.
  CREATE TABLE IF NOT EXISTS map_entry_groups (
    entry_id INTEGER NOT NULL REFERENCES map_entries(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    PRIMARY KEY (entry_id, group_id)
  );
`);
