# World map ("Weltkarte") — concept draft

Status: **MVP built (steps 1–9). Phase 2 (sub-maps and place plans) settled,
build plan in its own section below. Phase 3 (GM upkeep: group lens and
adopting group content) settled and built on 2026-12-16. Phase 4 (drawn
layers: regions and lines, and per-group timelines for layers and places)
settled on 2026-12-17, step 1 built.**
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

**Phase 2**: sub-maps and place plans, see below.

**Phase 4**: drawn layers (regions and lines), see below.

**Later**: saved group routes, group-drawn shapes, wiki links from places,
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
   limit `KARTENBILD_MAX_MB` in `shared/src/weltkarte.ts`, 100 MB) → `sharp` cuts 256 px WebP tiles for every zoom level →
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

## Phase 2: sub-maps and place plans

Decided with the developer on 2026-12-10, after the MVP.

### Decisions

- **Drill-down, any depth.** A place can carry sub-maps (World → City →
  Building → Floor → …). The place panel gets a "Karten" section with
  "Karte öffnen"; the page gets a breadcrumb (Weltkarte › Gareth › Zum Greifen
  › Keller) and a URL per map (`/karte/:id`). No seamless zoom: hand-drawn
  maps never line up, and 0.74 km/px vs. ~1 m/px would be ~10 extra zoom
  levels of alignment work.
- **Several maps per place** (floors: Erdgeschoss, Obergeschoss, Keller),
  ordered by the owner.
- **Visibility is inherited from the place.** A sub-map is visible exactly
  when the place it hangs on is visible to the viewer's group, and that rule
  repeats up the chain. Plus a **draft flag** (`entwurf`): a GM map stays
  GM-only while it is being prepared. No separate per-group reveal of maps.
- **Groups may add sub-maps too.** A group's map belongs to that group like
  its notes (shared notebook, only that group and the GM see it), on any
  place the group can see. GM maps follow their place's visibility.
- **Two kinds of sub-map:**
  - **Bild**: an uploaded image (a hand-drawn city map), tiled like the
    world map.
  - **Plan** (Ortsplan): a map built in the VTT, usable on the table again.
- **Units**: one VTT field is one Schritt, and **1 Schritt = 1 m** (developer
  decision for this app). A plan's scale follows from its grid, so it needs
  no calibration. Distances under 1 km show in m (on plans "m (Schritt)"),
  the travel calculator works on every map.
- **No fog on the world map**, plans included (kept simple). A GM holds a plan
  back with the draft flag.

### Ortsplan: the link between place and VTT

The GM won't draw every cellar by hand; house plans are built in the VTT. So
the VTT is the editor for plans and the place is where they are kept.

- **A plan stores a scene's map layer only:** grid size, seed, painted tiles,
  colour highlights, images (background and object, as asset copies) and
  labels, each with its hidden flag. **Not** in a plan: tokens (hidden
  monsters included), fog, initiative, round trackers, measurements. Those
  are play state and stay with the scene.
- **Copy-and-link with explicit sync** (not a live shared layer): a scene
  created from a plan remembers its source (`boards.plan_map_id`). At the
  table, a linked scene offers "Änderungen in den Ortsplan übernehmen" and
  "Aus dem Ortsplan neu laden". Repainting a wall mid-fight never changes the
  plan for another group. A fully live shared layer would need the board's
  storage and live sync reworked; it stays a possible later step.
- **Fog and hidden things stay in the VTT's version.** Saving never touches a
  scene's fog; "neu laden" replaces the map layer and leaves fog alone. Hidden
  images and labels travel with the plan (hidden flag kept) and come back
  hidden on the table, but are left out of the plan's picture on the world
  map. A VTT label has no hidden flag of its own (fog is how a GM keeps one
  secret), so a label standing under fog when the GM saves is stored as
  `verborgen`: left out of the picture, and its cell is fogged whenever the
  plan is brought to a table. A new scene from a plan otherwise starts
  without fog; the GM gets a checkbox "Komplett im Nebel starten".
- **Every copy between scene and plan runs on the server.** A player's
  browser never holds hidden images or fogged cells, so a browser-side copy
  would either drop them silently or ship them to players (CLAUDE.md: items
  ops, "you must not send it"). Rule for a save: **what the saver can't see
  is kept from the plan as it was.** A player's save writes the cells,
  images and labels that player sees; cells under fog and hidden things keep
  the plan's previous content. The GM's save writes everything.
- **The plan's picture** (what the world map shows) is rendered in the
  browser from the plan's player-visible data, which the server sends after a
  save: all tiles and highlights, images and labels without hidden ones. Any
  permitted client renders the same picture. It is uploaded and tiled like an
  image map, so markers, entries, reveals and the travel calculator work on
  plans unchanged. Rendering needs the VTT's static map layer as a module of
  its own (it lives inside the lazy VTT page today); textures are inlined so
  the SVG can be rasterised. If rendering fails, the plan still exists and
  shows "Noch kein Bild" with "Bild erneuern".
- **Pixel scale:** fixed px per field for the picture, so re-saving a plan of
  the same grid keeps every marker. Growing the grid to the right or bottom
  keeps the origin; the size is capped so the picture stays within canvas and
  tiling limits.

### At the table (VTT)

Everything sits in the existing "Szenen" flyout; the toolbar doesn't change
(CLAUDE.md flyout rule).

- **"+ Aus Ortsplan …"** opens a picker: a tree of places as the table's
  group sees them (breadcrumbs as headings, search, the world map's icons and
  colours), each with its plans. Image maps are listed too and open as a
  background image in a new scene. Only places that have maps appear. If the
  active scene came from a plan, the picker opens on that place, so other
  floors are one click away.
- **"Als Ortsplan speichern"** picks an existing place with the same picker
  (all places the group sees, plus its plans to overwrite). A new place is
  set on the world map first: the picker links to `/karte` in a new tab.
- **The picker's list loads when it opens** (one request, only what it shows:
  name, icon, breadcrumb, maps) and **reloads when the window regains focus**,
  so a place just set in the other tab is there on return. No permanent
  subscription to the world map's live channel. Setting a place inside the
  save dialog (a small map in the dialog) is a possible later extension.
- **A linked scene shows its source** ("Ortsplan: Zum Greifen · Keller") with
  "Änderungen übernehmen", "Neu laden" and a link to the place on the world
  map.
- **Rights:**
  - GM: import (the new scene becomes active for everyone), save, sync,
    any plan.
  - Players: behind a new table right **"Ortspläne"** (`perm_plans`,
    'gm' | 'all', like the other table rights). An import only adds the scene
    to the list; the chat says „X hat den Plan Keller (Zum Greifen)
    bereitgelegt". Switching the table stays with the GM. Players save into
    their group's plans only (new or existing); GM plans are GM-only.
  - Event-group tables: no world map knowledge, so only the GM gets the
    picker (full view).

### Access fix first

Today every logged-in user can list every map and load its tiles; harmless
with one world map, a leak with sub-maps (a secret dungeon plan by id). The
map list, places, tiles, plan data and the live socket all have to check the
chain: a map is visible to a viewer if it is top-level, or if its place is
visible to the viewer's group, its owner group is null or the viewer's group,
it isn't a draft (GM excepted), and its place's map is visible in turn. One
pure function in `shared/`, tested, used by every route. Hidden = 404.

### Data model additions

```
maps              + ort_id NULL REFERENCES map_places(id)  -- parent place; NULL = top level
                  + gruppe_id NULL REFERENCES groups(id) ON DELETE SET NULL -- owner; NULL = GM
                  + art 'bild' | 'plan'
                  + entwurf 0/1, sort
map_plans         (map_id PK -> maps, cols, rows, seed, tiles_json,
                   highlights_json, labels_json, aktualisiert_von, updated_at)
map_plan_images   (id, map_id, asset_slug, modus, x, y, w, h, rotation,
                   opacity, z, hidden)                -- assets: owner 'map', own role
boards            + plan_map_id NULL                  -- source link of a scene
                  + perm_plans 'gm' | 'all'
```

New columns are plain links/settings, not derived values, so their DEFAULT is
the right answer for existing rows (no boot-time re-derive needed). A deleted
place (soft delete) hides its sub-maps; nothing is removed. A map's assets
are cleaned up by `loescheAssetsFuer('map', id)` / the weekly sweep, as today.

### Phase 2 build plan

One commit per step on `develop`; each step leaves the app working.

1. **Shared rules**: map visibility chain, map edit rights, unit formatting
   (m/km), plan data types and the player view of a plan; tests.
2. **Schema + access fix**: the new `maps` columns; map list, places, tiles
   and the live socket check the chain (404 otherwise). Ships the security
   fix on its own.
3. **Sub-map API**: create, rename, reorder, delete, draft flag, image upload
   for group and GM sub-maps; live pings via the parent place.
4. **Client drill-down**: `/karte/:id`, breadcrumb, "Karten" section in the
   place panel, units in m.
5. **Plan storage**: `map_plans`, `map_plan_images`, `boards.plan_map_id`,
   `boards.perm_plans`; server copies scene → plan (save rule above) and
   plan → new scene (asset copies both ways); tested on a DB copy.
6. **Renderer module**: pull the VTT's static map layer out of
   `VirtualTable.tsx` so a plan can be rasterised; the VTT must look
   identical before and after (screenshots, light + dark).
7. **Plan pictures**: render after save, upload, tile; "Bild erneuern";
   plans open on the world map like image maps.
8. **VTT integration**: picker (on-demand list, reload on focus), import,
   save, linked-scene status with sync, fog checkbox, table right
   "Ortspläne", player import with chat notice.
9. **Verification** in the browser (GM, players in two groups, an event
   group table, live, light + dark, phone width).
10. **Changelog** note in the newest draft entry.

## Phase 3: GM upkeep with several groups

Decided with the developer on 2026-12-16.

### The problem

With two or more groups on the same places, the GM's full view gets hard to
read. A place panel lists GM truths, group A's notes and group B's notes in
one flat list; who sees an entry only shows once it is expanded; answering
"what does group A know here?" means switching to the read-only Vorschau and
back. Groups also create their own places for things the GM already has
(a group's „Seltsame Hütte" is the GM's „Versteck der Rotpelze"), and the
same discovery made by two groups ends up written down twice.

Two rounds, built in this order and independent of each other: the lens
first, then adopting.

### Round 1: "Gruppe im Blick" replaces the Vorschau

- **The GM's view selector** becomes a lens: „Gruppe im Blick: keine ·
  Gruppe A · Gruppe B …". The GM always loads the full payload (`ansicht =
  null`) and stays fully editable; the lens only changes presentation, so
  switching it makes no request. The Vorschau option goes away (the GM does
  not use it as it is). The player selector is unchanged. The server's
  read-only GM-as-group path (`?gruppe=` for a GM) stays: the page no longer
  uses it, but it is harmless, covered by tests, and is the handiest way to
  check the lens against what a group really receives. The lens is
  remembered in browser storage under the old view key, so a remembered
  Vorschau group becomes the lens.
- **Sub-maps**: the GM's map list carries `sichtbarFuer` (the fixed groups
  that see each map, from `gruppenMitKarte`), so sub-maps dim by the server's
  own chain rule, and a whole map a group can't see leaves every place on it
  unknown.
- **Same rules as the server.** Which places, entries and sub-maps the group
  in view knows is computed from the GM payload by shared functions that
  reuse `ortSichtbar`/`ortLabel`/`eintragSichtbar` and the map chain rule. A
  test pins that the lens marks exactly what `fuerBetrachter` would send that
  group. That test is what replaces the Vorschau as the check that the GM's
  picture matches the players'.
- **Map**: places the group in view doesn't know are drawn half-transparent
  (still clickable and draggable). Known places look as usual.
- **Sidebar list**: known places first, then unknown ones, dimmed.
- **Place panel**: header shows the name the group knows the place by (a
  reveal label), with the canonical name smaller below it. Entries: known
  first, then a divider „Für <Gruppe> unbekannt", then the rest dimmed, still
  editable and revealable (a reveal moves the entry up). Other groups' notes
  are not set apart: an entry is either known to the group in view or not.
  Sub-maps in the „Karten" section dim the same way.
- **Visibility dots** on collapsed entries in the GM view (lens or not): one
  dot per group colour that sees the entry, plus markers for "SL only" and
  "für alle", so the GM reads who knows what without expanding.
- **Creating with a lens on** starts the new thing revealed to the group in
  view: a new GM entry gets that group's visibility row, a new place is a GM
  place revealed to that group (no label). One request each (the create
  endpoints accept the initial group from a GM), so nothing is ever briefly
  GM-only or half-made. Without a lens, creating works as today (SL-only /
  secret).
- **Reveal chips** for an entry are disabled for groups that can't see its
  place (tooltip says why); the place has to be revealed first.

### Round 2: adopting group content („übernehmen")

One idea for places and entries: the GM takes something a group made and
makes it GM content, so it can be shared without copies. GM-only, no undo
(the confirmation dialog says what will happen).

**Merge a group place into a GM place** („Zusammenführen mit …"):

- On a group place, the GM picks the target the way „Verschieben" works: the
  map goes into a picking mode, nearby places are listed in the panel as a
  shortcut. Target: a live GM place on the same map. Two groups' places for
  the same spot: convert one (below), then merge the other into it.
- Confirmation names the effect: „„Seltsame Hütte" (Gruppe A) wird mit
  „Versteck der Rotpelze" zusammengeführt. Gruppe A kennt den Ort danach als
  „Seltsame Hütte". 3 Notizen und 1 Karte ziehen mit um." It also warns if the
  marker will move noticeably.
- One transaction: move **every** entry of the source (soft-deleted ones
  included) and every map hanging on it (`maps.ort_id`) to the target; give
  the group a reveal row on the target with the source's name as label (an
  existing reveal of that group is kept as it is; a `fuer_alle` target still
  gets the row, so the group's name survives); then **hard-delete** the
  source place. The hard delete is decided (no need to return to merged
  places, saves space) and safe only because of the moves:
  `map_entries` cascade on a place delete, so an entry left behind,
  including one players had already deleted softly, would be destroyed.
  The source's type and position are dropped; the target's win.
- The group's notes stay the group's notes (owner unchanged), and its
  sub-maps stay its own; both are now visible on the target, which the group
  sees through the new reveal.
- **Nothing widens** (found while building): GM entries the GM had written on
  the group place were, in practice, visible to that group at most, whatever
  their flags said. Before they move, their stored visibility is narrowed to
  exactly that (the group if it saw them, else nobody; soft-deleted ones
  too). Otherwise a „für alle" GM entry on the hut would show for every
  group that knows the target. GM sub-maps on the group place go back to
  draft for the same reason (maps have no per-group reveal), which hides
  them from the group too until the GM releases them; the dialog says so.
- Live pings: the group and the GM.

**Convert a group place** („In SL-Ort umwandeln"), no target: the place
becomes a GM place where it is (`owner_group_id` → null, not `fuer_alle`), and
the group gets a reveal with its name as label, so its players keep seeing
it under the same name (they can no longer rename, move or delete it; the
dialog says so). GM entries on it are narrowed the same way as in a merge,
so revealing the place to another group later doesn't carry old „für alle"
flags along. The GM can then rename it, reveal it to other groups or keep it
secret. Notes and sub-maps stay the group's.

**Adopt a group note** („Als SL-Wissen übernehmen"):

- Why not just reveal a group note to another group: the note shows its
  author (a player of another group, which tells group B another group was
  there), it's written in that group's voice, and the group could keep
  editing what another group reads.
- Instead the GM turns it into a GM entry. It opens the entry dialog with the
  text filled in, so the GM can smooth "wir"-phrasing or drop guesses before
  saving. On save: `owner_group_id` → null (shown as written by
  „Spielleitung", as GM entries already are; `autor_user_id` stays stored),
  plus a visibility row for the group that wrote it, so it keeps seeing it.
- **The group loses its edit rights** on the note (decided). If they learn
  more, they write a new note.
- From then on it's an ordinary GM entry: the GM reveals it to group B with
  the usual chips, one text for both groups. A note on a group's own place
  can only reach other groups after the place has been merged or converted
  (reveal rule from round 1).

No schema change for round 2: every step is an update of existing columns,
new reveal/visibility rows and one delete.

### Phase 3 build plan

One commit per step on `develop`.

1. **Shared lens rules** + test against `fuerBetrachter`; create endpoints
   accept an initial group from a GM.
2. **Client lens**: selector, map dimming, sidebar order, panel order and
   divider, group-name header, sub-map dimming, visibility dots, create with
   lens, disabled chips; Vorschau removed from the page.
3. **Verification** of round 1 in the browser (GM with lens on two groups,
   player of each group, light + dark, phone width) and changelog note
   („(Spielleiter)").
4. **Adopt API**: merge, convert, adopt note; transactional, live pings;
   tested on a copy of the dev DB (entry counts before and after, soft-deleted
   entries included).
5. **Client adopt**: pick mode and confirmation for merge, convert button,
   adopt dialog.
6. **Verification** of round 2 (a player of the merged group sees no loss,
   the other group sees nothing new until revealed) and changelog note.

## Phase 4: drawn layers (regions and lines)

Decided with the developer on 2026-12-16. Status: **concept settled, not
built.**

### The problem

The base map's borders are baked into the PNG, and many things a campaign
tracks don't follow them. The first concrete case: on Myranor the continent
is split into regions, each held by a powerful beast, independent of any
country borders. Whoever bests a beast takes over its region. The group
knows where every region lies, but not who holds some of them.

The feature is meant to be general, not built around that case: political
control, guild territory, danger zones, trade roads, rivers, climate. It all
becomes **layers** of drawn **shapes** with a **legend**.

### Decisions

- **Layers** (`Ebenen`) belong to one map (world map, sub-map or plan, the
  same coordinate rule as places: original-image pixels). Named, ordered,
  switchable on and off by every viewer (remembered per user in browser
  storage). Layer switches work on phones too.
- **Two shape kinds in v1**: area (polygon) and line (polyline). No freehand,
  circles or free-standing labels.
- **Legend per layer**: entries with name and colour (e.g. „Sturmgreif",
  „Die Aschenmutter", „Herrenlos"). A shape points at one entry or none. When
  control changes, the GM reassigns the shape to another entry: the outline
  stays, colour and label follow. A shape also has an optional name of its
  own (the region, e.g. „Sturmklippen"), separate from the legend entry (who
  holds it).
- **Current state only.** No history of who held a region before; an entry
  of hand-written lore can live in the wiki or on a place if wanted.
- **GM only draws in v1.** The GM is the source of truth. Shapes still carry
  `owner_group_id` (NULL = GM) like places, so **group drawing** (a group's
  shared-notebook shapes, e.g. "where we think the territory ends") can come
  later without a migration. Planned follow-up, not v1.
- **Desktop only for drawing and editing.** Phones view and switch layers.

### Visibility: three levels per shape and group

| Level | The group receives |
|---|---|
| **Verborgen** | nothing about the shape |
| **Umriss** (shrouded) | geometry and kind only; no name, no legend entry. Drawn grey and hatched. |
| **Bekannt** | everything: geometry, name, legend entry (name + colour) |

- Set per shape: a `fuer_alle` level (NULL / umriss / bekannt) for common
  knowledge, plus reveal rows per group. A row's level, if set, wins
  (it can also go down to Verborgen); NULL keeps the `fuer_alle` level. See
  "Timelines" below for what else a row carries.
- **A layer** is sent to a group only if at least one of its shapes is visible
  to it (Umriss or higher); then its name is sent too.
- **A layer may concern only some groups** (`gilt`), because campaigns differ
  and the GM's lens would otherwise show every layer. The setting is a default
  (all groups, future ones included, or none) plus exceptions per group. A
  group it doesn't concern never receives the layer, whatever its shapes say,
  and under that group's lens it is gone from map and sidebar. It reveals
  nothing by itself and touches no shape, reveal or deviation, so hiding is
  undone by adding the layer again. UI: under the lens „Ausblenden" per layer
  and „n weitere Ebenen" with + (asks first when shapes become visible at
  once); in edit mode „Gilt für …" for all groups. A layer made under a lens
  concerns that group only. Not a substitute for deviations: a region that
  merely developed differently stays one layer.
- **A legend entry** is sent to a group only if at least one shape that group
  sees as Bekannt points at it. Unrevealed beasts' names never leave the
  server.
- **Shroud areas.** Two neighbouring shrouded regions would still show the
  border between them, telling the group there are two. When that must stay
  open, the GM draws an area without a legend entry over the unknown territory
  and reveals only that one; the real regions underneath stay Verborgen. No
  extra mechanism: it is an ordinary shape. The GM view draws legend-less
  areas hatched so they read as shrouds.
- Same enforcement as everything else on the map: pure functions in
  `shared/` (`formStufe`, stripping for Umriss), covered by vitest, applied by
  `fuerBetrachter`; content-free live pings; 404 for what a viewer may not
  see.
- **„Gruppe im Blick" lens**: shapes Verborgen for the group in view are drawn
  half-transparent; Umriss ones get the hatch on top of their real colour. A
  test pins the lens against `fuerBetrachter`, like for places.

### Timelines: every group lives in its own

Decided with the developer on 2026-12-17, after step 1 was built.

The world is the same for every group, but what a group does only changes
**its** world. If group A conquers a region, bests a beast or burns a village,
group B still sees the world as it was, because B didn't do it. This splits
what used to be one thing:

- **Knowledge** (what a group knows) was per group from the start: reveals,
  entry visibility, group notes. Nothing changes here.
- **World state** (how the world is: who holds a region, where a border runs,
  whether a village is a ruin) was one shared canon. It now becomes **canon
  plus per-group deviations**.

**Timeline = fixed group.** Groups never share a timeline: members of
different groups meet only in events (and in the planned meeting hub), and
neither touches the map. So there is no timeline entity; state hangs on the
group, like knowledge.

**One mechanism for shapes and places: the canon plus a per-group deviation
row.** The canon is the default; every field set on group A's row wins for A.
Places already did this in a small way (the per-group label). For shapes the
deviations sit on the group's reveal row (a new table, built for it). For
places and entries they get their own tables (`map_place_deviations`,
`map_entry_invalid`), because there a reveal row's existence means
"revealed": un-revealing deletes it, and entry visibility is saved as
delete-all-then-insert, so a deviation stored there would vanish with an
un-reveal, or keep a place revealed after `fuer_alle` was switched off
(found while building 1c). Ids
never change, which matters: a group's notes, revealed GM entries and
sub-maps hang on a place's id, and linked corners rely on shapes staying the
same objects. (Considered and dropped: copying a shape or place per timeline.
A copy of a place would strand the group's notes on the original it no
longer sees.)

| | Canon | Deviation on A's row |
|---|---|---|
| Shape | geometry, name, legend entry, `fuer_alle` level | geometry, name, legend entry, level (incl. Verborgen), `ungueltig` |
| Place | name, type, position, `fuer_alle` | label (exists), type, position |

- **Fields not deviated follow the canon**, also later: if the GM renames a
  region in the canon, A sees the new name unless A's row has its own.
- **„Zurück zum Kanon"** clears a row's deviations (per field or all at
  once).
- **Things that exist in one timeline only.** A conquered strip of land is a
  shape with `zeitlinie_gruppe_id = A`: visible to A only, never in the canon
  view, shown under A's lens. (Places need no such column: a GM place created
  under A's lens is already revealed to A only, and places don't overlap the
  way areas do.)
- **Gone in one timeline.** A shape: A's row is marked `ungueltig`, the same
  flag entries get. This is state, not knowledge, and stays separate from the
  level: Verborgen means "A doesn't know it" (the GM's lens dims it), while
  `ungueltig` means "it doesn't exist in A's world" (the lens leaves it out).
  A timeline-only shape is known to its group fully unless its row says
  otherwise. A place cannot vanish from a timeline (its notes would vanish
  with it); a destroyed village becomes type Ruine plus an entry.
- **A reveal row now wins over `fuer_alle`** for shapes (it used to be the
  higher of the two): a row may carry deviations only, with level NULL =
  "as for everyone", or an explicit level that can also go down.
- **Legend override cannot say "no entry"** (NULL means "not deviated"). A
  layer that needs it gets an entry like „Herrenlos".
- **Out of scope**: sub-maps per timeline (a ruin's own city map for A only).
  Sub-maps have no per-group visibility; that would be its own step.

**The GM's lens becomes the timeline switch** (places and layers alike):

- No lens = the canon, edited for everyone. Timeline-only shapes are not
  shown.
- „Gruppe im Blick: A" = A's world, and **every edit made under the lens
  stays in A's timeline**: renaming, retyping or dragging a place, moving a
  corner, reassigning a region's legend entry all write A's reveal row. A
  small notice says „Änderung gilt nur für Gruppe A"; to change the canon
  the GM switches the lens off. This changes phase 3, where an edit under the
  lens changed the canon.
- Entry **text** is not deviated: different text for different groups means
  separate entries, as before. But a canon fact can stop being true for one
  group (the GM entry „Das Dorf hat 200 Einwohner" after A burned it), so
  entries get one deviation: **„gilt nicht für A"** as a row in
  `map_entry_invalid`. The entry is then hidden from A even if it was revealed
  before or is „für alle", and stays canon for everyone else.
- **Linked corners follow the timeline**: snapping and dragging work on the
  geometry the shown timeline has. A drag under A's lens writes A's geometry
  for every shape with a corner there, so a shared border moves on both
  sides for A only.
- Deviated places and shapes get a small marker in the GM view, so the GM
  sees where A's world differs.

**Keeping the GM oriented** (decided 2026-12-17). The risk is not the
players' view but the GM's: with every group's notes and every canon entry
on one place, something from another timeline can be mistaken for true in
this one. The rule the UI enforces: **without a lens the GM looks at the
canon; with a lens, at exactly one group's world, and anything from other
timelines is folded away.**

- **A visible frame under the lens**: a border in the group's colour around
  the map and a bar „Zeitlinie: Gruppe A, Änderungen gelten nur hier", always
  shown while the lens is on (not only on edit).
- **Three bins in the place panel under A's lens** (replaces phase 3's
  known/unknown split with its divider):

  | Bin | Contains | Shown |
  |---|---|---|
  | **A weiß** | entries known to A | normal |
  | **Wahr für A, noch unbekannt** | canon GM entries not revealed to A and not marked „gilt nicht für A" | dimmed, revealable |
  | **Nicht in A's Zeitlinie (n)** | other groups' notes, and canon entries marked „gilt nicht für A" | folded, greyed, read-only under the lens |

- **Cleanup checklist**: when the GM deviates a place under A's lens (e.g.
  type Ruine), a checklist of the place's canon GM entries asks „Welche
  SL-Einträge gelten für A nicht mehr?". The moment the GM changes the
  world state is the moment they know which facts it breaks.
- **Canon view (no lens)**: deviated places and shapes carry a marker; the
  place panel lists the deviations per group („Gruppe A: Ruine · 2 Einträge
  ungültig"). Other groups' notes keep their group colour and badge, so they
  never read as canon.

**Follow-up: keep the UI texts short.** The strings quoted in this section
(bar, bin headers, notices, checklist question) are working wording. With a
frame, three bins, deviation markers and notices on one panel, long German
sentences clump into a wall of text. When building 2b, cut them to the
shortest form that still reads (a word or two plus an icon or the group
colour where it carries the meaning), and check the panel as a whole in the
browser for visual weight, not each string alone.

**Players don't change world state.** The same GM runs every group and is
present whenever something happens in a session, so the GM applies a change
at the table, under the group's lens. Players stay read-only on GM places
and shapes (they write notes, as before). No suggestion or review queue.

### Viewing

- Draw order: areas (fill ~25 % opacity, solid outline) below lines, both
  below place markers. Layers stack in their configured order.
- **Areas are not clickable.** Regions may cover the whole continent, and a
  click on "free space" must keep deselecting a place. Shapes show a hover
  tooltip (shape name · legend entry), but clicks pass through to the map
  (Leaflet's default bubbling), and nothing on a shape is draggable outside
  edit mode.
- **Labels**: an area's name (else its legend entry's name) sits at its pole
  of inaccessibility (inside even for concave shapes; small pure function in
  `shared/`), not the centroid.
- **Legend in the sidebar**: per visible layer a toggle and its legend
  entries with colour swatch and shape count; Umriss shapes are listed as
  „Unbekannt". Clicking an entry highlights its shapes and dims the rest of
  the layer until clicked again. There is **no region panel** (decided:
  legend only).

### Drawing and editing (GM, desktop)

Shapes are **locked by default**. Changes happen only in explicit modes,
entered from a layer in the sidebar: **Fläche zeichnen**, **Linie zeichnen**,
**Bearbeiten**. Panning never moves a shape; a corner moves only by grabbing
its handle.

**Right-click** (GM, no tool active) lists the visible shapes at that spot
across all layers; picking one opens only that shape's panel (name, legend,
knowledge, delete). The layer stays locked: no corner handles, and a left
click still belongs to the map.

**Drawing** (same click-to-add pattern as the route tool):

- Click adds a corner. Clicking the start point closes an area (hit radius
  in screen pixels, so it works at every zoom). Double-click or Enter
  finishes a line.
- Backspace removes the last corner, Esc cancels.
- A self-crossing area gets a warning before it can be saved.

**Snapping with linked corners** (decided over independent shapes and over
true shared edges; storage stays one corner list per shape):

- A new or dragged corner near an existing corner of another shape **in the
  same layer** snaps onto it (radius in screen pixels). Shift held while
  placing switches snapping off.
- Snapping onto another shape's **edge** puts the corner on that edge **and
  inserts the same corner into the neighbour**, so the two are linked from
  then on.
- **Linked = identical coordinates.** Dragging a corner moves every corner of
  the same layer at exactly that spot, so neighbouring regions follow. Alt +
  drag moves only the corner itself (detaches it).
- Every edit that touches several shapes is saved in **one batch request,
  one transaction**, so neighbours never end up half moved.
- Known limit, accepted: inserting a corner in the middle of a shared border
  without snapping changes only one region.

**Edit mode**:

- Click a shape to select it; only then do corner handles appear, plus
  midpoint handles on each edge (drag one to insert a corner).
- Delete key or right-click on a corner removes it (areas keep at least 3,
  lines at least 2). Esc or a click on empty space ends the selection.
- A small shape panel for the selected shape: name, legend entry (dropdown,
  this is the "winner takes over" action), `fuer_alle` level, per-group level
  chips, delete (soft).
- The layer's legend entries are edited in the sidebar (name, colour, order,
  delete; deleting an entry leaves its shapes without one).

**Shortcut overlay**: while any of the three modes is active, a small control
legend sits on the map listing the shortcuts for that mode (e.g. Klick:
Punkt setzen · Klick auf Startpunkt: Fläche schließen · Backspace: letzten
Punkt entfernen · Esc: abbrechen · Shift: Einrasten aus · Alt + Ziehen:
Punkt lösen · Entf: Punkt löschen). Collapsible, the collapsed state is
remembered. Sizes in rem, capped width.

### Data model

New tables only (`CREATE TABLE IF NOT EXISTS`, no ALTER, no re-derive):

```
map_layers          (id, map_id, name, sort, erstellt_von,
                     geloescht_at, created_at, updated_at)
map_layer_limits    (layer_id)            -- row = concerns no group by default
map_layer_exceptions (layer_id, group_id) -- the opposite of the default
map_legend_entries  (id, layer_id, name, farbe, sort,
                     geloescht_at, created_at, updated_at)
map_shapes          (id, layer_id, art 'flaeche'|'linie', punkte_json,
                     name NULL, legende_id NULL -> map_legend_entries
                       ON DELETE SET NULL,
                     owner_group_id NULL  -- NULL = GM; groups later
                     zeitlinie_gruppe_id NULL  -- exists in this group's
                                               -- timeline only
                     fuer_alle_stufe NULL|'umriss'|'bekannt',
                     erstellt_von, geloescht_at, created_at, updated_at)
map_shape_reveals   (shape_id, group_id,
                     stufe NULL|'verborgen'|'umriss'|'bekannt',
                     -- timeline deviations, NULL = as the canon:
                     ungueltig 0/1, points_json NULL, name NULL,
                     legend_id NULL)
                    -- cascades with shape and group
```

Places and entries (new tables, no ALTER; both cascade with their
place/entry and with the group):

```
map_place_deviations (place_id, group_id, typ NULL, x NULL, y NULL,
                      updated_at)   -- GM places only; position needs both;
                                    -- the name deviation is the reveal label
map_entry_invalid    (entry_id, group_id, created_at)
                                    -- „gilt nicht für": hidden from that
                                    -- group, beats reveals and fuer_alle
```

Deletes are soft. A hard map delete cascades down through layers; no assets
are involved.

### Phase 4 build plan

One commit per step on `develop`.

1. **Schema + shared rules**: types, `formStufe`, Umriss stripping, layer and
   legend inclusion rules, lens rules, pole-of-inaccessibility helper; tests
   (incl. that an unrevealed legend name is never sent). *Built; revised in
   1b.*
1b. **Shape timelines**: reveal rows with nullable level (incl. Verborgen,
   row wins), deviation columns, `zeitlinie_gruppe_id`; the effective shape
   per group in the shared rules and the lens (timeline view for a group,
   canon view without lens); tests for the war case (border moved for A
   only, B unchanged) and the beast case (A's legend deviation). *Built.*
1c. **Place and entry timelines**: tables `map_place_deviations` and
   `map_entry_invalid`, read by the loader; `fuerBetrachter` and the lens
   helpers apply them (incl. the three-bin classification of entries); a
   GM-full payload carries them in `gm`; tests (village is a Ruine for A, a
   Dorf for B; a canon rename reaches A unless A has a label; an entry
   „gilt nicht für A" is hidden from A although „für alle"). *Built.*
2. **API**: layers, legend entries, shapes (create/patch/soft delete), batch
   save for linked edits, reveal levels; every write takes an optional
   timeline group, which turns it into a deviation on that group's row;
   „Zurück zum Kanon"; shapes through `ebenenFuerBetrachter`; live pings.
   *Built* (`server/src/weltkarte/ebenen.ts`; layers are their own GET next
   to the places, not part of the places payload):

   | Route | Who | Does |
   |---|---|---|
   | `GET /karten/:id/ebenen` | all | layers as this viewer receives them |
   | `POST /karten/:id/ebenen`, `PATCH`/`DELETE /ebenen/:id`, `PUT /karten/:id/ebenen/reihenfolge` | GM | layers |
   | `POST /ebenen/:id/legende`, `PATCH`/`DELETE /legende/:id`, `PUT /ebenen/:id/legende/reihenfolge` | GM | legend (delete is soft; shapes then read as having none) |
   | `POST /ebenen/:id/formen` | GM | create; `zeitlinie` = timeline-only shape |
   | `PATCH /ebenen/:id/formen` | GM | batch `{ zeitlinie?, formen: [{ id, punkte?, name?, legendeId?, fuerAlleStufe? }] }` in one transaction; under a timeline a canon shape gets a deviation (equal to canon = none) |
   | `DELETE /formen/:id?zeitlinie=` | GM | soft delete; under a timeline: `ungueltig` for that group |
   | `DELETE /formen/:id/zeitlinie/:gruppeId` | GM | „Zurück zum Kanon", body `{ felder? }` |
   | `PUT /formen/:id/gruppen/:gruppeId` | GM | the group's level (`stufe`, null = as „für alle") |

   Points are rounded to 1/100 px on write, so linked corners stay identical.
   Request helpers shared with `router.ts` moved to `anfrage.ts`.
2b. **Place timelines, API + client**: place edits under the lens write A's
   row (type, position, name as label); „gilt nicht für A" on entries; the
   lens frame (border + bar); the three bins; the cleanup checklist;
   deviation markers and the per-group deviation list in the canon view;
   „Zurück zum Kanon". Verified in the browser (GM lens on A, players of A
   and B, light + dark). *Built*:

   | Route | Does |
   |---|---|
   | `PATCH /orte/:id` with `zeitlinie` | type and position as the group's deviation (equal to canon = none), a name as its label (refused if the group doesn't know the place); GM places only, no `fuerAlle` |
   | `DELETE /orte/:id/zeitlinie/:gruppeId` | „Zurück zum Kanon", body `{ felder? }` of `typ`, `lage`, `eintraege`, `name`; default the first three (the label is knowledge) |
   | `PUT /orte/:id/zeitlinie/:gruppeId/eintraege` | `{ ungueltig?, gueltig? }`: GM entries of the place that stop or start being true for the group, in one change |

   Under the lens the page shows the group's world on the map, in the place
   list and in the filters; the place panel gets the canon place and works
   out the timeline itself. A GM place's type select, rename and
   „Verschieben" write the group's timeline; „Ort löschen" is hidden (a
   place can't vanish from one timeline). A type change opens the cleanup
   checklist („Was gilt nicht mehr?") when the place has GM entries still
   true for the group. Entries sit in three bins: known, „Noch unbekannt"
   (dimmed), „Andere Zeitlinien (n)" (folded, grey, read-only); a GM entry
   has „Gilt nicht mehr" / „Gilt wieder". The canon view lists each group's
   deviations („Ruine · verschoben · 1 Eintrag ungültig", one ↺ for all) and
   names, on an open entry, the groups it no longer applies to. Deviating
   pins get a ≠ badge. The lens badge („Zeitlinie A") sits in the hint slot
   under the toolbar whenever no tool hint is up (draw and edit hints name
   the timeline themselves), with a frame in the group's colour.
   Also checked logged in as a player of A and of B (testspieler): A sees
   the moved ruin without the invalidated entry, B neither the ruin nor the
   entry invalidated for B; no GM controls or markers in a player's view.
3. **Client view**: render layers (fill, hatch, labels, hover), sidebar legend
   with toggles and highlight; lens shows the group's timeline. *Built*
   (`client/src/weltkarte/ebenen.ts` decides what is drawn and how,
   `EbenenLeiste.tsx` is the sidebar section; shapes live in their own
   Leaflet panes below routes and pins, with their own SVG renderer).
4. **Client drawing**: draw modes, close on start point, undo/cancel,
   self-crossing warning, shortcut overlay. *Built*: „+ Ebene" and per layer „Fläche" /
   „Linie" in the sidebar (hidden for touch); Esc first drops the unfinished
   shape, a second Esc leaves the mode; the save dialog takes name, legend
   entry (or a new one made on the spot) and, in the canon, the „für alle"
   level; under the lens the shape goes into that group's timeline only.
   The mode stays on after saving, for the next neighbouring region.
5. **Client editing**: selection, corner and midpoint handles, snapping to
   corners and edges, linked drag (within the shown timeline), Alt detach,
   delete corner, shape panel, legend editor; edits under the lens become
   deviations, deviation markers, „Zurück zum Kanon". *Built*: a third
   mode per layer, „Bearbeiten". The handles and the drag live in
   `client/src/weltkarte/formEditor.ts` (imperative Leaflet, own pane); the
   geometry rules (snap, link, move, insert, hit test) are pure functions in
   `shared/src/weltkarteBearbeiten.ts`. A drop saves every shape it touched
   in one batch PATCH. The shape panel (`FormPanel.tsx`) takes the place
   panel's slot: name, legend entry, „für alle" (canon only), per-group
   knowledge, delete or „in dieser Zeitlinie entfernen", a „↺ Kanon" per
   deviating field under the lens and the per-group deviation list in the
   canon view. In edit mode the layer's legend turns into its editor
   (`LegendenEditor.tsx`: colour, name, order, delete; layer rename and
   delete). Deviating shapes get a dashed outline and a tooltip suffix.
   Resetting only one field can unlink a shared corner (the neighbour keeps
   its deviation); that is accepted, since the GM resets what they mean to.
   Restoring a shape removed in a timeline goes through the deviation list
   („↺ Kanon"), as the shape itself is no longer drawn there.
6. **Verification** in the browser (GM drawing neighbouring regions; players
   of two groups with Verborgen/Umriss/Bekannt mixes and a shroud area; a
   border moved in one group's timeline only; light + dark; phone viewing)
   and changelog note. *Done*: as testspieler, Alpha and Beta each receive
   exactly their mix of Bekannt, Umriss (hatched, no name or legend) and
   Verborgen, and the West/Ost border sits where their own timeline has it;
   phone width shows layers and legend (drawing stays desktop only). Notes
   are in the draft changelog entry's „Weltkarte" section.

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
