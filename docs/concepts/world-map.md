# World map ("Weltkarte") — concept draft

Status: **concept settled, MVP build plan below; nothing built yet.**
Worked out with the developer on 2026-12-10, with a clickable mockup.

## Goal

A separate page next to the wiki and the VTT: a pannable/zoomable world map
the GM designs, which everyone uses to look up places, landscape and general
information. Players and GM place markers and attach notes. A travel
calculator estimates distances and travel times.

The defining constraint: **knowledge is per group.** No group may see what
another group knows or has noted, so the map can't become a spoiler or a
meta-gaming source.

## Decisions so far

- **Players create and see markers only for their own group.** No
  cross-group visibility for player content.
- **Partial reveal**: the GM can reveal a place to a group and later reveal
  more information about it, piece by piece.
- **Fixed groups only.** Event groups (`groups.is_temp = 1`) don't get map
  knowledge; they're small-scale and use the VTT. A player always views the
  map as one of their fixed groups.
- **No fog of war** on the world map.
- **Travel is a plain calculator** (no house rules exist): distance × speed ×
  hours per day, with configurable parameters, not a rules engine.
- **Several maps** are supported by the data model from the start (world,
  later region/city maps), even if only the world map exists at first.
- **Common knowledge = pre-revealed.** A GM place (or entry) can be flagged
  "for all groups": automatically revealed to every fixed group, including
  groups created later. It is otherwise an ordinary GM place, so the GM can
  still attach secret or group-specific entries to it.
- **Group content is a shared notebook**: every member of a group can edit and
  delete every marker and entry of that group.
- **A group selector inside the map.** Most players have characters in several
  fixed groups. The map always shows exactly one group's view; the selector
  switches between the viewer's groups (remembered per user). Never a union.

## Rendering

Leaflet with `CRS.Simple` (a flat image coordinate system, no geo
projection). It gives pan/zoom, touch gestures, markers, polylines and popups
out of the box, so we don't build a second canvas engine next to the VTT.

- Base image: uploaded by the GM. The world map is 6000×4134 px (~25 MP),
  too large to hand phones as one image, so the server cuts it into a tile
  pyramid once at upload (`sharp`, new server dependency; 256 px WebP tiles,
  ~6 zoom levels) and Leaflet loads only the visible tiles. The same pipeline
  handles any later map, so small maps don't need a separate code path.
- Tiles/images live in `helden-assets.db` like all other images; deleting a
  map must call `loescheAssetsFuer()` (no cross-DB cascade).
- Marker coordinates are stored in **image pixels of the original**, so
  re-tiling or swapping a cleaned-up image of the same dimensions keeps every
  marker in place. (Swapping an image with different dimensions needs a
  rescale step; keep that in mind for the "enhanced map" plan.)

## Visibility model

Separate **the place** from **what a group knows about it**.

### Places (markers)

A place exists once per map: position, icon/kind, GM's canonical name.

- **GM places**: created by the GM. Invisible to every group until revealed.
  Flag `fuer_alle` = pre-revealed to all fixed groups (common knowledge, e.g.
  the cities already drawn on the map).
- **Group places**: created by a player (or the GM) *for* a group. Visible to
  that group and the GM only; every member may edit/delete them.

A **reveal** row links a GM place to a group. It can carry a per-group label
override: group A knows the place as „Der schwarze Turm“, while the GM's
canonical name stays hidden until revealed.

### Knowledge entries

Text attached to a place (title + body). Each entry has a **set of groups**
it is visible to (many-to-many), not one fixed scope:

- No rows = GM-only (the GM's truth).
- Flag `fuer_alle` = common knowledge, visible to every group that sees the
  place (a flag rather than one row per group, so new groups get it too).
- The GM reveals an entry to group B later by adding a row, not by copying the
  text, so a correction later shows up for every group that has the entry.
- A player's entry is created with exactly their group, and they can't widen
  it.

This covers partial reveal: a place can carry five GM entries, of which
group A sees two and group B sees four.

**Ownership is separate from visibility** (found while writing the rules in
step 1): each entry has an **owner group**, like places do. `null` = written
by the GM, read-only for players even once revealed to them; a group id =
that group's notebook, editable by every member and visible to that group
only (`fuer_alle`/reveal rows don't apply to group entries). Without the
owner, "visible to my group" would have let players edit GM text revealed
to them.

### Types, categories, filters

- **Place type** (`map_places.type`) = the marker's **icon**: Stadt, Dorf,
  Hafen, Burg/Festung, Tempel, Ruine, Gasthaus, Lager, Versteck, Landschaft,
  Sonstiges. The marker's **colour** is its owner class (common/known →
  accent, a group's own place → group colour, GM secret → dashed purple,
  GM view only).
- **Entry category** (`map_entries.kategorie`) = what a piece of knowledge
  is about: Allgemein, Person, Geschichte, Gerücht, Handel, Gefahr, Auftrag.
  Chosen when writing an entry, changeable by whoever may edit the entry.
  An important person is an *entry* on the place where they are found, not
  a marker of their own.
- Both lists start as fixed constants in `shared/`. Making them
  GM-editable (a catalog) is a possible later step, not MVP.
- **Everything is filterable** (sidebar, applies to list AND map): place
  type, entry category ("places where we noted a person"), owner class, plus
  a search over names and visible entry text. Multi-select chips with counts;
  options with zero hits are hidden. Players get two owner classes only
  ("Bekannte Orte" / "Orte von <Gruppe>"): a revealed GM place must not be
  distinguishable from common knowledge. The entry-category filter carries
  into the place panel, which has its own category chips for its entries.
- Filters are computed from what the server already sent for the current
  group, so they cannot leak anything.

### Enforcement

Same principles as the wiki (`wiki/zugriff.ts`), different mechanism:

- Filtering happens **server-side**. A group's places/entries are never sent
  to another group's client: not in lists, search, live updates or error
  bodies.
- The rules are **pure functions in `shared/`** (who sees which place/entry,
  under which label, who may edit what), covered by vitest. The server loads
  a map's places and entries in one query and filters them through exactly
  those functions. The wiki filters in SQL because it pages; a map has no
  paging (hundreds of places, not thousands), and the repo only has tests in
  `shared/`, so tested predicates beat an untested hand-written `WHERE`.
- Something a viewer may not see answers 404, never 403.
- Live updates carry **no content**: the server sends an invalidation ping
  (`weltkarte.geaendert`, map id only) and clients refetch over REST. The
  filter then lives in one place, and a ping to the wrong socket leaks
  nothing.
- The GM gets a "view as group X" switch to check what a group actually sees;
  it requests the same filtered payload a player of that group gets.

### Wiki links

A place may link to a wiki page. Wiki pages are global (only `gm_only`), so
**group-specific knowledge belongs in map entries**; wiki links are meant for
general lore. Linking a group place to a GM-only wiki page just shows nothing
for players (the existing 404 behaviour).

## Travel calculator

1. **Scale**: the GM calibrates each map once by drawing a line and entering
   its real length (km). Stored as `km_per_px` on the map.
   World map: **0.74 km/px** (map ≈ 4400 × 3050 km; miles = km in this
   frame). Derived from the travel table in Ulisses' "Gareth – Kaiserstadt
   des Mittelreiches" excerpt, which lists straight-line distances from
   Gareth to 14 towns; each town's house icon was located on the 6000 px
   original. The 8 towns over 300 miles away (Fasar, Trallop, Vinsalt,
   Khunchom, Havena, Festum, Thorwal, Al'Anfa) all fall within
   0.69–0.79 km/px, median 0.74. Near towns scatter more (0.57–0.89) because
   a few px of placement error weighs heavily on short distances. Expect
   roughly ±10 % locally; the hand-drawn map isn't geometrically exact.
   The table's Gareth → Perricum road trip (310 miles, 9.5 days, ~33 km/day)
   also confirms the foot default below.
2. **Route**: anyone draws a polyline on the map, or types a distance by hand.
   A route can have **legs** with different modes (e.g. march to the coast,
   then ship).
3. **Per leg**: travel mode preset (speed in km/h), hours travelled per day,
   a terrain/road factor (manual multiplier, e.g. ×0.5 for mountains, ×1.2 on
   a good road).
4. **Optional**: a rest day every N days.
5. **Output**: total distance, total travel hours, days + remaining hours,
   per-leg breakdown.

Mode presets are fixed constants in `shared/` (decided: fixed lists are
fine); every value is still editable per leg. Starting values: on foot
4 km/h × 8 h, horse 6 km/h × 8 h, cart 3.5 km/h × 8 h, river boat
5 km/h × 12 h, ship 7 km/h × 24 h. The calculation itself is a pure function
in `shared/` with tests.

Optional later: a group saves a route as its "journey so far", visible only to
that group.

## Data model sketch

Implemented in `server/src/weltkarte/schema.ts` (the source of truth for
column names; the sketch below is the shape). Deleting a group never deletes
what its players wrote: owner columns are `ON DELETE SET NULL`, which turns
the group's places/entries into GM-only ones; only reveal/visibility rows
cascade.

```
maps                (id, name, width_px, height_px, km_per_px NULL,
                     image/tiles asset ref, parent_map_id NULL,
                     parent_place_id NULL, created_at)
map_places          (id, map_id, x, y, type, name,
                     owner_group_id NULL  -- NULL = GM place
                     fuer_alle 0/1, wiki_slug NULL,
                     sub_map_id NULL, created_by, created_at, updated_at,
                     deleted_at)
map_place_reveals   (place_id, group_id, label_override NULL, revealed_at)
map_entries         (id, place_id, kategorie, title, body, author_user_id,
                     owner_group_id NULL  -- NULL = GM entry
                     fuer_alle 0/1, created_at, updated_at, deleted_at)
map_entry_groups    (entry_id, group_id)  -- GM reveals; GM entry without rows
                                          -- and without fuer_alle = GM-only
map_routes          (id, map_id, group_id, name, legs_json, created_by, ...)  -- later
```

All new tables, so `CREATE TABLE IF NOT EXISTS` is the whole migration.
Deletes are soft (`deleted_at`) in line with the no-data-loss rule.

## Scope

**MVP**: page + top-bar entry; GM uploads the map (tiled); group selector;
places with types; GM reveal per group (with label) and `fuer_alle`; entries
with categories and per-group visibility; group places/entries as a shared
notebook; filters and search; server-side filtering; live updates; GM "view
as group"; **travel calculator** (scale calibration, route with legs,
presets, rest days; routes are not saved).

**Later**: sub-maps (click a city → city map), saved group routes, overlay
layers (borders/roads as toggleable vectors), wiki links from places,
GM-editable type/category catalogs.

## MVP build plan

Work on `develop`, one commit per step. Each step leaves the app working.

1. **Shared module** `shared/src/weltkarte.ts` (+ `shared/test/weltkarte.test.ts`):
   - Constants: place types, entry categories, travel modes, terrain factors.
   - Wire types: map, place, entry, payload per viewer.
   - Visibility rules as pure functions: `ortSichtbar`, `ortLabel`,
     `eintragSichtbar`, `darfOrtBearbeiten`, `darfEintragBearbeiten`, and
     `fuerBetrachter(daten, betrachter)` that reduces a full map to exactly
     what one viewer may receive. The tests pin the spoiler rules: a group never
     receives another group's place or entry, a GM-only entry, the canonical
     name of a place revealed under a label, or reveal rows of other groups.
   - Travel calculation (legs → km, hours, travel days, rest days).
2. **Schema** `server/src/weltkarte/schema.ts`: the tables above (new tables
   only, so `CREATE TABLE IF NOT EXISTS` is the migration). Soft deletes.
3. **Tiles** `server/src/weltkarte/kacheln.ts`: upload (raw body, PNG/JPEG/WebP,
   limit ~16 MB) → `sharp` cuts 256 px WebP tiles for every zoom level →
   stored in `helden-assets.db` with a new `OwnerTyp` `'map'`. Tile route with
   long cache headers (tile URLs carry a version, so a re-upload busts the
   cache). Re-uploading with the same dimensions keeps all markers; deleting
   a map calls `loescheAssetsFuer()`.
4. **Access + REST** `server/src/weltkarte/zugriff.ts`, `router.ts`, mounted with
   one line `api.use('/weltkarte', …)` **below** `instanceGate` (see the
   comment in `routes.ts`). Viewer = the user + one of *their* fixed groups
   (`is_temp = 0`, via their characters); a GM may pass any group or
   "alles". Endpoints: list maps; map payload for a viewer; create/patch/
   move/delete places and entries; GM-only: reveal/hide a place for a group
   (with label), `fuer_alle`, entry visibility, scale, upload. Every
   write re-checks with the shared `darf…` functions; a player can never
   widen visibility or touch GM content.
5. **Live updates**: after each write, an invalidation ping
   `weltkarte.geaendert { mapId }`. Settled while building: the map has its
   **own channel** `/ws/weltkarte/<mapId>?gruppe=<id>` (`weltkarte/live.ts`,
   hooked into the upgrade handler in `ws.ts`), not the group rooms: those
   carry dice, chat and presence, and the group a player looks at on the map
   may differ from the table they sit at. Pings go only to viewers whose view
   may have changed (`betroffeneGruppen`: groups that see the place or entry
   before OR after the write, so losing sight also refreshes). A group can't
   even tell when the GM works on another group's secrets.
6. **Client page** `client/src/pages/Weltkarte.tsx` + `client/src/weltkarte/*`,
   route `/karte`, nav entry „Karte". New dependency `leaflet`
   (+ `@types/leaflet`). Its CSS and ours go into `client/src/styles/`
   (a new `pages/weltkarte.css` imported in `styles/index.css`): **never**
   imported from the lazy page (CLAUDE.md, CSS cascade). Built from the
   mockup: overlay sidebar with slide, group selector (last choice
   remembered), folding filters, list, detail panel, GM reveal chips (label
   via the app's `Dialog`, not `prompt()`), place create/drag-move,
   entry CRUD with categories. rem units, light + dark, phone width.
7. **Travel calculator** in the client: route tool, legs, presets, rest days,
   GM scale calibration, scale bar; math from step 1.
8. **Verification**: `npm test`; browser check against the dev server as
   `testspieler` (needs characters in two fixed groups for the selector; add
   them in the existing dev DB if missing, never reset it), as GM (reveal, preview), in light
   + dark and at phone width; a second browser as another group confirms that
   a reveal arrives live and nothing foreign does (network tab included).
9. **Changelog**: a player-facing note in the newest draft entry (no version).

New dependencies: `sharp` (server), `leaflet` (client). `sharp` ships
prebuilt binaries for Linux x64; on the server `npm ci` fetches the right
platform package (check this on the first deploy, same caveat as
`better-sqlite3` in DEPLOYMENT.md).

## The base map

Original: `aventurien politis.png`, 6000×4134 px PNG (~2 MB). At full size
the small town labels and the house icons (1–3 houses = settlement size) are
readable. Political colours, region names, town labels and terrain are
**baked into one image**.

- The baked towns become the first batch of `fuer_alle` GM places: a marker
  placed on each house icon makes it clickable and lets entries hang off it,
  while the baked label stays as the visual. Placing them by hand is fine for
  a start; a semi-automatic import (detect the house icons, GM types names)
  is possible later but not worth it up front.
- Without a layered source, borders can't be toggled off. That's acceptable;
  vector overlays (phase 3) can add new borders/roads on top.

The PNG is the only source (no layers): it is the final base, and
improvements happen as markers and later vector overlays.

## Mockup

`docs/concepts/world-map-mockup/` (launch config `map-mockup`, port 8421):
a static Leaflet page on the real map with mock data. Shows the player view
with group selector, the GM view with place/entry reveal chips and a
"Vorschau" per group, adding places and entries, and the travel calculator
with legs. Uses one `ImageOverlay`, not tiles; tiling is a server concern.

UI decisions confirmed on the mockup:

- Layout: sidebar (group selector, search, filters, place list) | map |
  right panel (place details or travel calculator, one at a time).
- The **whole sidebar folds away** («) with a short slide; a small » tab on
  the map's left edge brings it back. Remembered per viewer; narrow screens
  start folded. The sidebar *overlays* the map instead of sharing its width:
  the map never resizes, so folding can't make it jump, and the slide is a
  pure `transform`. Overlays on the map's left edge (scale bar) follow the
  sidebar's edge.
- **Nothing in the map toolbar may appear/disappear with UI state.** The
  first version put the reopen button into the centred toolbar, which shifted
  every other button (same lesson as the VTT toolbar rule in CLAUDE.md). The
  toolbar is centred on the window, not the map area, for the same reason.
- The **filter block folds** separately (header shows the number of active
  filters plus "zurücksetzen"), so the place list keeps its room.
- A click on empty map (no tool active) clears the selection and closes the
  place panel.
- Fold states are per-viewer conveniences (browser storage), not server data.
