# TODO — forward-looking backlog

Open work only. Finished work is pruned (git history + the in-app changelog
record what shipped). Keep this in English. Tasks inside a prio-category are not ordered by urgency.

Durable engineering rules (the scroll-container/sticky-offset/display-mode/no-
data-loss gotchas) now live in `CLAUDE.md`; run-book bits (HTTPS/secure cookies)
live in `README.md` / `DEPLOYMENT.md`.

## Readiness tags

Each open item is tagged: **[sketch]** = a raw idea + instructions; needs a
concept worked out (and sign-off) before building. Do not assume a sketch to be ready, because it looks trivial.
**[ready]** = concept agreed, can go straight to a build plan. Priority is the section (High/Mid/Low);
"on hold" / "blocked" notes stay inline and are a separate axis.

---

## User feedback

- [sketch] **Send-to-table follow-ups** (the feature itself is shipped, as a copy
  into the active scene's board assets): open the VTT's "Pixel pro Feld"
  alignment dialog right after sending (floor plans usually need it), and the
  reverse direction (table image into a house gallery). Not tested with a real
  non-GM account (the `perm_images` gate is the same `canEditBoardImages` as the
  table's own upload).
- [ready] **Trainings in the GM overview**: each character card shows
  "Training 2/4" (`trainingLeseHeute`), companions included. Display only.
- [ready] **Heal several wounds at once**: `HeilDialog` gets checkboxes and
  "Alle" instead of one radio choice; "Heilt spurlos" / "Wird zur Narbe" applies
  to everything ticked. Light and heavy wounds stay separate. Used by the sheet
  and the VTT token.
- [ready] **Collapsible companions in the GM overview**: "Begleiter (2)" on the
  owner's card folds its companions in or out. Open at first, remembered per
  browser.
- [ready] **Amount field for every energy cost**: not only "bis X" costs. Players
  can put more into any spell or ability to boost it, so the field under the roll
  is always there. Unchanged: the listed cost is taken off first, the player enters
  the full amount, a failure halves it.
- [ready] **Sort the items inside a container**: a small dropdown in the head of
  every container. Decided: per container, inline.
   - Proposed: own order (default), name, weight, amount; sorts within the category
     groups; remembered per browser; only changes the view, so the own order is
     kept and dragging to reorder is off while sorted. Same for the group inventory.
- [ready] **Leave rooms out of the item search (Ctrl+K)**: some players keep the
  contents of their bank locker in the group inventory, but can't get at them all
  the time.
   - A switch per room and per house of the group inventory (a house covers all its
     rooms), counting for the whole group. It covers everything in there, also items
     inside containers. Containers get no switch of their own.
   - The search says "3 Treffer in ausgeblendeten Räumen" with a button to show
     them, so nothing seems lost. Only this search is affected, not the inventory.
   - Houses and rooms are only names (`group_houses`, `group_rooms`), so the switch
     has to survive renaming them.
- [ready] **Pet details**: a "Tier" block on a companion's sheet. Reitbarkeit (free
  text), Zugkraft (kg), Bindungsgrad (0 to 100, as a bar; player and GM may change
  it), Fütterung (what, how often, how much per day). Information only, no hunger
  tracking. Empty fields stay hidden, so a squire doesn't show them.
- [sketch] **Sharpened weapons (Geschärft)**: a button on the weapon.
   - Decided: +10% damage, rounded up (always round up, a fixed rule across the
     app). Lasts for current durability / 20 hits, also rounded up. Each damage roll
     uses up one hit; at 0 the state ends by itself. Everyone who sees the weapon
     sees the remaining hits. Melee weapons with durability only. There is no
     "Stumpf" (dulled) state.
   - Open: what to do with blunt weapons. Proposal: weapons whose talent is
     Hämmer/Keulen, Zweihand-Hämmer, Stäbe or a Kettenwaffe can't be sharpened.

Inbox for raw feedback as it comes in. Drop new points here; they get refined and
sorted into the priority sections above in a later pass. (Empty = all caught up.)

## Mid-Prio

- [sketch] **"What's new" pop-up for the 1.0 release.** On hold until the
  release's content is complete; the developer likes the concept. Clickable
  draft: `docs/concepts/whats-new-mockup/index.html` (slides, texts, pictures).
  Before building: revisit the slide selection, retake the pictures, and settle
  whether brand-new accounts see it (suggested: no).
   - Once per account after the update, one highlight at a time with a button to
     the feature; closing counts as seen; reopenable from the changelog page. Two
     extra GM slides, a last slide "Das ist jetzt anders". Small updates get none.
   - Slides and pictures must not be public before the release (same rule as
     the changelog drafts), so the server hands them out, not the client build.
   - Pictures come from the showcase group (`npm run seed:showcase -w server`,
     then `npm run showcase -w server`), taken by `bilder.mjs` next to the draft.
     The group's own missing pictures are optional,
     see `server/data/showcase/PICTURES.md`.
- [ready] **Companion sheets (Begleiter: animals, familiars, squires)**: concept
  in `docs/concepts/companions.md`; phases 1–3 (sheet, rolls, VTT) are built.
  Remaining:
   - Listing companions in the Verwaltung (they show on the owner's sheet, the
     character overview and the GM group overview / VTT roster).
   - Open decisions from the concept doc: may players delete their own
     companions; talents pre-selected by the animal template; hit zones for
     non-humanoid bodies.
- [ready] **Multiple sheets per character (shapeshifting)**: concept settled,
  see `docs/concepts/shapeshifting.md` ("Revised direction" and "Build plan").
  Phases 1 and 2 (separate sheets, active vs viewed, carry-over dialog, sync, detach
  and re-link), the afterwork gaps, the export/import and backup check and the changelog
  draft are done. Remaining:
   - Open for later: worn-item bonuses and equipment presets across forms (items
     are shared; bonuses apply to the active form for now).
- [ready] **Weapon tab rework**: Nahkampf-/Fernkampfwaffen live in a bespoke
  card-based tab (`client/src/tabs/WaffenNeu.tsx`, key `WaffenNeu`, shown as
  „Waffen" — one collapsible card per weapon, computed AT/PA/BL or FK probe
  shown next to the name in the collapsed head, full field grid on expand;
  follows the Ausrüstung item-chip pattern). Remaining:
   - Weapon statuses: *Geschärft* has its own entry under "User feedback",
     *Stumpf* is dropped. Any other status stays free text (`Besonderes`/Notiz).
- [onHold] **20+ perk picker** — on hold until the GM has reviewed the content.
  - **Content:** fully rewritten in `docs/concepts/perk-content.md`: 8 attribute
    trees (10/5/3/1/1, incl. a first 34+ and 60 draft each), 5 bridges
    (3 perks each, both attributes 20+), and a 30-perk neutral pool without tiers.
    The PDF catalog in `docs/concepts/perk-trees.md` is inspiration only, so
    its old blockers (name conflicts, KO duplicate, stage counts, `stufenfk`
    list) no longer gate the build. Next: the GM reads the whole concept.
    Still open in content: *Vorausgedacht*/*Zuvorkommen* assume announced
    actions; Wurfgeschoss formulas are placeholders; KL needs a balancing pass.
  - **Rules still valid** (`perk-trees.md`): one point per stage, stage values
    absolute, base attribute only (never `attrMax`), later columns need points
    *spent*, Heldenkraft and Halbgöttlich are single picks with two aspects.
    Open: one shared point pool with spent points tracked per tree or neutral
    (decision 3) vs. the old per-attribute pool; how neutral spending meets the
    column unlock; how bridge perks and the neutral pool are gated.
  - **Code, once the content is signed off:** every perk carries an automation
    code (`W`/`P`/`B+`/`B−`/`N`/`E`/`Z`/`T`, appendix of `perk-content.md`).
    `W` perks reuse the item-bonus plumbing (`StatBoni`/`wornBoni` in
    `shared/src/items.ts`) instead of a second aggregator. The dice-side design
    (per-perk handlers, automatic thresholds, re-roll/override on feed entries,
    ally re-roll requests, calendar-windowed use log) is decided in the
    "Build decisions" section of `perk-content.md`. Also needed: a server-side reveal state:
    34+/60 perks must not be sent before the GM unveils them, same rule as the
    wiki's ` ```gm ` regions.
  - **Presentation:** player and GM pages exist as private claude.ai artifacts,
    generated from `perk-content.md` by `docs/concepts/perk-page/build.py`
    (`--gm` for the GM page); rebuild and republish after content changes.

## Low-Prio

- [sketch] **CSS tidy-up (second round)**: popups, chips, badges, buttons,
  search fields, tokens (colors, radii, z-index) are unified; what is left is
  optional:
   - the feed, dice dock and VTT blocks were read rule by rule (see git log);
     the VTT context menu was only tested with injected markup, not on a real token
   - checked and deliberately left alone: `gm-chip` vs `wpn-chip` (the weapon
     tile carries the sheet's computed-value tint), `.rules-table`/`.inv-table`
     (only the header typography is shared), the `*-empty` message classes
     (only container margins differ), `hold-button`/`note-toggle`/`cat-toggle`/
     `fav-pin` and the two segmented controls (distinct controls; only the
     active look is shared), the duplicate-rule groups whose rules carry their
     own comments (bio pairs, grips, resize cursors: merging would orphan the
     comments), section headings (panel titles already share one ornament; the
     serif sheet labels vs sans changelog labels are different hierarchy levels)
- [sketch] **Print / PDF follow-ups - PROBABLY OUTDATED**:
   - Tables break across pages mid-section — add break-inside handling / keep
    sections together / repeat table headers.
   - Talente and Waffen tables get cut off at the sides even in landscape — too
    wide; needs print-specific narrower columns / smaller font / scaling /
    wrapping (easier now that static text wraps where an input would not).
   - Sprachen has rendering issues (investigate).
   - Maybe clamp column widths to the minimum necessary in print for readability.
- [sketch] **Responsiveness: remaining follow-ups** (most players are on PC, so
  this is polish). Target range is about 960px (half of a 1080p screen) up to 4K;
  `main` stays capped at 2200px and centred, no scaling on big screens (decided).
  The clipping/overflow fixes and the burger top bar are in; what is left:
  - Text and spacing in the stylesheets are now rem-based (rule: CLAUDE.md,
    "CSS units & responsiveness"); what is deliberately still px: touch minimums,
    the 16px coarse-pointer input size, the 3px tab drop marker, `main`'s 2200px
    cap, measured-height fallbacks (`--topbar-h` 47px etc.), the `--sidebar-w`
    fallback, the 34px collapsed rail, the dock's viewport bounds and
    `kino.css`/`konamiParty.css` (animation geometry). Residue to look at when it
    matters at larger text sizes: JS-driven px geometry (dice dock `dice:w`/`dice:h`
    and `MIN_W`/`MAX_W` in `DicePanel.tsx`, so the dock does not grow with its
    content; inline `minWidth: heads.length * 64` on tables; a few inline `gap:
    '4px'` styles in TSX) and `CELL_CHROME_PX = 30` in `components/tableLayout.tsx`
    (double-click "fit column to content" assumes px cell padding). Roll
    entries, requests and the Schicksalspunkte control in the dock were never
    compared on screen (no roll history), nor the login page and print view.
  - Small visual nits seen at 386px, not fixed: the "Spielleiter" label in the
    Verwaltung > Benutzer role column is cut off (the table scrolls, so it is
    reachable), and the floating "Bemalen" tool chip slightly overlaps the right
    edge of an open VTT picker.
- [sketch] **Travel route into the calendar** (after 1.0; the developer collects
  opinions first): a button in the travel calculator writes its result as a
  calendar entry ("Birkenfurt → Hohenwacht, 3 Reisetage"). It only writes the
  note and never moves the group's date.
- [sketch] **Look-up lists** (needs GM data; none yet): e.g. which attributes can be raised
  per weapon level / per spell level. Separate from the catalogues — a different
  kind of list.
- [sketch] **Liturgien catalogue** (waits until the catalogue content is finished): read
  the character's priest level to unlock Liturgien accordingly. Priest-level
  requirements are still not fleshed out.

## Unsorted ideas (treat all as [sketch])

- **drop `char_portraits`** — portraits now live in `helden-assets.db`; the old
  table was deliberately kept as a read fallback (copied, not moved) so a
  rollback onto older code still shows portraits. Once a release has gone by
  without needing one, delete the table and the fallback branches in
  `assets/portraits.ts`. Not before: it is the only copy an older build can see.
- **In-game calendar: year counts** — groups count years differently (BF,
  „nach dem Reich"); the conversion is not known yet. The calendar already
  has a per-group year name and offset (settings dialog); once the numbers
  are known, decide whether that is enough. See `docs/concepts/calendar.md`.
