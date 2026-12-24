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

// ── Phase 2: sub-maps (docs/concepts/world-map.md, "Phase 2") ────────────────
//
// New columns on maps, added in place. They are links and settings, not
// derived values, so the DEFAULT is the right answer for every existing row
// (the world map stays a top-level GM image map; no boot-time re-derive).
//
//  * ort_id: the place a sub-map hangs on; NULL = top-level map.
//  * gruppe_id: owner group (a group's own sub-map); NULL = GM map.
//  * art: 'bild' (uploaded image) | 'plan' (place plan built in the VTT).
//  * entwurf: GM maps only, hidden from every group while 1.
//  * sort: order among the maps of one place (floors).
{
  const spalten = new Set((db.prepare('PRAGMA table_info(maps)').all() as { name: string }[]).map((c) => c.name));
  if (!spalten.has('ort_id')) db.exec('ALTER TABLE maps ADD COLUMN ort_id INTEGER REFERENCES map_places(id) ON DELETE SET NULL');
  if (!spalten.has('gruppe_id')) db.exec('ALTER TABLE maps ADD COLUMN gruppe_id INTEGER REFERENCES groups(id) ON DELETE SET NULL');
  if (!spalten.has('art')) db.exec("ALTER TABLE maps ADD COLUMN art TEXT NOT NULL DEFAULT 'bild'");
  if (!spalten.has('entwurf')) db.exec('ALTER TABLE maps ADD COLUMN entwurf INTEGER NOT NULL DEFAULT 0');
  if (!spalten.has('sort')) db.exec('ALTER TABLE maps ADD COLUMN sort INTEGER NOT NULL DEFAULT 0');
}

// The SET NULLs above must never make a map MORE visible. A group map whose
// group is deleted would become a GM map, visible to every group that sees
// its place; a sub-map whose place is hard-deleted would become a top-level
// map, visible to everyone. Both turn into GM drafts first, so they fall back
// to GM-only like everything else an owner loses (schema header). Soft
// deletes (the normal path) never reach these triggers: a soft-deleted place
// already hides what hangs on it.
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_maps_ort ON maps(ort_id);
  CREATE TRIGGER IF NOT EXISTS trg_maps_gruppe_weg BEFORE DELETE ON groups
  BEGIN
    UPDATE maps SET entwurf = 1 WHERE gruppe_id = OLD.id;
  END;
  CREATE TRIGGER IF NOT EXISTS trg_maps_ort_weg BEFORE DELETE ON map_places
  BEGIN
    UPDATE maps SET entwurf = 1 WHERE ort_id = OLD.id;
  END;
`);

// ── Phase 2: place plans (Ortspläne) ─────────────────────────────────────────
//
// A plan is a VTT scene's map layer kept at a place: grid, painted tiles,
// highlights, labels and images. Play state (tokens, fog, initiative,
// measurements) stays with the scene. One row per plan map (maps.art = 'plan').
// labels_json holds PlanBeschriftung[] (shared/src/weltkarteKarten.ts),
// including labels that were secret (`verborgen`) when the GM saved.
db.exec(`
  CREATE TABLE IF NOT EXISTS map_plans (
    map_id INTEGER PRIMARY KEY REFERENCES maps(id) ON DELETE CASCADE,
    cols INTEGER NOT NULL,
    rows INTEGER NOT NULL,
    seed INTEGER NOT NULL DEFAULT 0,
    tiles_json TEXT NOT NULL DEFAULT '{}',
    highlights_json TEXT NOT NULL DEFAULT '{}',
    labels_json TEXT NOT NULL DEFAULT '[]',
    aktualisiert_von INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A plan's images, in field coordinates like board_images. The bytes are
  -- their own copy in helden-assets.db (owner_type 'map', owner_id = map_id,
  -- rolle 'plan:bild'), never shared with a scene: a scene's image can be
  -- deleted at the table without touching the plan, and the other way round.
  CREATE TABLE IF NOT EXISTS map_plan_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    asset_slug TEXT NOT NULL,
    modus TEXT NOT NULL DEFAULT 'objekt',
    x REAL NOT NULL DEFAULT 0,
    y REAL NOT NULL DEFAULT 0,
    w REAL NOT NULL DEFAULT 1,
    h REAL NOT NULL DEFAULT 1,
    rotation REAL NOT NULL DEFAULT 0,
    opacity REAL NOT NULL DEFAULT 1,
    z INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_map_plan_images_map ON map_plan_images(map_id);
`);

// Scenes: the plan a scene was created from (copy-and-link, explicit sync),
// and the table right for players to import/save plans ('gm' | 'all', like
// the other perm_* columns). Links and settings, so the DEFAULT is right for
// every existing scene (unlinked, GM only).
{
  const spalten = new Set((db.prepare('PRAGMA table_info(boards)').all() as { name: string }[]).map((c) => c.name));
  if (!spalten.has('plan_map_id')) db.exec('ALTER TABLE boards ADD COLUMN plan_map_id INTEGER REFERENCES maps(id) ON DELETE SET NULL');
  if (!spalten.has('perm_plans')) db.exec("ALTER TABLE boards ADD COLUMN perm_plans TEXT NOT NULL DEFAULT 'gm'");
}

// ── Phase 4: drawn layers (docs/concepts/world-map.md, "Phase 4") ────────────
//
// Layers of areas and lines on one map, each with a legend. All new tables,
// so CREATE TABLE IF NOT EXISTS is the whole migration. The rules (who sees
// which shape at which level) live in shared/src/weltkarteEbenen.ts.
//
//  * Shapes and legend entries are deleted softly, like places.
//  * points_json holds Punkt[] in original-image pixels of the map. Linked
//    corners of neighbouring areas are simply identical coordinates.
//  * legend_id SET NULL: a hard-deleted legend entry leaves its shapes
//    without one (grey), never deletes them.
//  * owner_group_id: NULL = GM shape (v1 only has these). SET NULL on a
//    group delete would make a group shape a GM shape; it is then visible to
//    nobody but the GM (no fuer_alle level, no reveal rows), like places.
//  * Every group lives in its own timeline: the shape's columns are the
//    canon, and a group's row in map_shape_reveals holds both what the group
//    knows (stufe) and how its timeline deviates (ungueltig = the shape does
//    not exist there; points/name/legend: NULL = as the canon).
//  * zeitlinie_gruppe_id: a GM shape that exists in that group's timeline
//    only (a conquered strip). SET NULL on a group delete leaves a GM shape
//    nobody but the GM sees, since the group's rows cascade away with it.
db.exec(`
  CREATE TABLE IF NOT EXISTS map_layers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0,
    erstellt_von INTEGER REFERENCES users(id) ON DELETE SET NULL,
    geloescht_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_map_layers_map ON map_layers(map_id);

  CREATE TABLE IF NOT EXISTS map_legend_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    layer_id INTEGER NOT NULL REFERENCES map_layers(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    -- #rrggbb, checked on write (istFarbe).
    farbe TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0,
    geloescht_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_map_legend_entries_layer ON map_legend_entries(layer_id);

  CREATE TABLE IF NOT EXISTS map_shapes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    layer_id INTEGER NOT NULL REFERENCES map_layers(id) ON DELETE CASCADE,
    -- 'flaeche' (polygon) or 'linie' (polyline); checked on write.
    art TEXT NOT NULL,
    points_json TEXT NOT NULL DEFAULT '[]',
    -- The region's own name, separate from who holds it (the legend entry).
    name TEXT,
    legend_id INTEGER REFERENCES map_legend_entries(id) ON DELETE SET NULL,
    owner_group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
    zeitlinie_gruppe_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
    -- Common knowledge level for every fixed group: NULL, 'umriss', 'bekannt'.
    fuer_alle_stufe TEXT,
    erstellt_von INTEGER REFERENCES users(id) ON DELETE SET NULL,
    geloescht_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_map_shapes_layer ON map_shapes(layer_id);

  CREATE TABLE IF NOT EXISTS map_shape_reveals (
    shape_id INTEGER NOT NULL REFERENCES map_shapes(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    -- Knowledge: NULL = the shape's fuer_alle_stufe applies; otherwise
    -- 'verborgen' | 'umriss' | 'bekannt', overriding it either way.
    stufe TEXT,
    -- Timeline deviations; NULL / 0 = as the canon.
    ungueltig INTEGER NOT NULL DEFAULT 0,
    points_json TEXT,
    name TEXT,
    legend_id INTEGER REFERENCES map_legend_entries(id) ON DELETE SET NULL,
    revealed_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (shape_id, group_id)
  );
`);

// ── Phase 4: which groups a layer concerns ───────────────────────────────────
//
// By default a layer concerns every fixed group, future ones included. A row
// in map_layer_limits turns that default around (no group), and
// map_layer_exceptions names the groups for which the opposite of the default
// holds. Separate tables, so neither needs an ALTER on map_layers. A deleted
// group takes its exception with it; the limit stays, so a layer meant for
// that group alone does not open up to everyone.
db.exec(`
  CREATE TABLE IF NOT EXISTS map_layer_limits (
    layer_id INTEGER PRIMARY KEY REFERENCES map_layers(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS map_layer_exceptions (
    layer_id INTEGER NOT NULL REFERENCES map_layers(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    PRIMARY KEY (layer_id, group_id)
  );
`);

// ── Phase 4: timelines for places and entries ────────────────────────────────
//
// Every group lives in its own timeline (concept: "Timelines"). For places and
// entries the deviations get their own tables instead of columns on the
// reveal tables, because there a row's EXISTENCE means "revealed": un-revealing
// deletes the row, and entry visibility is saved as delete-all-then-insert.
// Stored there, a deviation would vanish with an un-reveal, or keep a place
// revealed after the GM switched fuer_alle off. Knowledge (reveals) and state
// (timeline) stay apart, like the shape rows' stufe vs. their deviations.
//
//  * map_place_deviations: a GM place as it is in one group's world. NULL =
//    as the canon; a position deviates only with both x and y. The name
//    deviation is the reveal's label (map_place_reveals.label).
//  * map_entry_invalid: a GM entry no longer true in one group's world
//    („gilt nicht für"). Hidden from that group even if revealed or
//    fuer_alle.
// Both cascade with their place/entry and with the group: a deleted group's
// timeline is gone, the canon stays.
db.exec(`
  CREATE TABLE IF NOT EXISTS map_place_deviations (
    place_id INTEGER NOT NULL REFERENCES map_places(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    typ TEXT,
    x REAL,
    y REAL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (place_id, group_id)
  );

  CREATE TABLE IF NOT EXISTS map_entry_invalid (
    entry_id INTEGER NOT NULL REFERENCES map_entries(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (entry_id, group_id)
  );
`);
