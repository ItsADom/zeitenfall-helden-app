# CLAUDE.md — working agreement for this repo

Rules for any AI assistant working on the Zeitenfall / Heldenverwaltung app. This
file is committed and travels with the repo, so it applies on **every machine**.
These are standing instructions — follow them without being reminded.

## Game system

**Zeitenfall is explicitly NOT DSA5 (Das Schwarze Auge).** It uses its own
heavily homebrewed, self-created ruleset — probe mechanics, attributes, and
formulas only coincidentally resemble DSA5 in places because that's the
GM's frame of reference, not because the app implements DSA5 rules. Never
assume a DSA5 rule applies here (e.g. for group/cooperation checks, crit
confirmation, energy types) without it being spelled out in this repo's own
docs/concepts or confirmed by the developer — check `shared/src/rules.ts`,
`shared/src/dice.ts`, and `docs/concepts/` for what this app actually does,
not general DSA5 knowledge.

## Git & branches

- **Work on `develop` by default.** It's the shared working line. Only create a
  separate feature branch when there's a specific reason to isolate the work
  (risky/large change, or parallel efforts that would interfere).
- **`main` is the release pointer** — "this is what's deployed/published".
  **Never suggest or perform `develop → main` merges on your own.** Merge to
  `main` only on direct, explicit instruction; the user decides when a release
  happens.
- **Don't auto-push.** Commit relevant work locally as it lands, then stop.
  Leave `git push` to the user — they push when they want to.
- **Delete merged feature branches.** After merging any branch that is *not*
  `develop` or `main`, run `git branch -d <branch>` automatically, without asking.
  `develop` and `main` are the only long-lived branches.
- Remote is `origin` (GitHub, business/collaborator account cached on the machine).

## Language

- **English by default for anything that isn't UI or otherwise user-visible:**
  commit messages, code comments you write, internal notes, `TODO.md` (it's a
  developer-only backlog, not player-facing). German stays reserved for
  actual player/GM-facing text — UI strings, the in-app changelog. Existing
  German comments in the codebase don't need to be translated retroactively;
  this is about what you write going forward.
- **Exception: changelog styling drafts.** Draft/preview text you write while
  iterating on a `shared/src/changelog.ts` entry's wording or tone may stay
  German, since it's a direct working draft of German user-facing copy, not
  an internal note.
- **No em-dashes (—) in changelog/user-facing text.** Use a period, comma,
  colon, semicolon, or parentheses instead, whichever reads best for the
  sentence. Applies to `shared/src/changelog.ts` entries and other
  player-facing copy.
- **Neutral tone in changelog/user-facing text: never address a reader directly.** No „du“/„ihr“/„euch“ forms and no imperatives aimed at a person („bitte melden“, „wähle …“). Use impersonal or passive phrasing instead („wird festgelegt“, „lassen sich weiterverwenden“, „Meldungen sind willkommen“). Applies to `shared/src/changelog.ts` entries going forward; existing entries need not be rewritten retroactively.

## Commits

- **Commit functional/bugfix work as it lands** (one coherent change per commit).
- **Batch design iteration.** For visual/design work (theming, animations,
  layout, styling), do NOT commit every tweak — it bloats history with tiny
  back-and-forth changes. Make the change, verify it, leave it uncommitted, and
  commit once the design round settles or the user asks.

## Working on tasks

- **Concept first for anything not fully fleshed out.** When a TODO entry is
  thin, ambiguous, or leaves design decisions open, do NOT jump straight into
  code. Work out a concept *together with the developer* first: surface the
  uncertainties, propose an approach, and get their feedback before building.
  Only well-specified tasks (clear scope, no open decisions) go straight to
  implementation. When in doubt, ask.
- **Leave dev servers running after verifying a change.** Don't shut down a
  server/client preview you started just to tidy up — only stop one when it's
  actually in the way (e.g. a port conflict, or a throwaway DB that must not
  linger). The developer wants to poke at the running app themselves after a
  change lands, so a live preview is more useful left up than torn down.

## Docs & user-facing text

- **`TODO.md` is a forward-looking backlog, not a changelog.** It lists open
  tasks only. When a task is done, prune its entry (or delete it) — no "(DONE)"
  markers, no phase-by-phase history. Keep only residual forward-looking bits
  (a decided-but-unbuilt concept, a constraint, a follow-up). Git history already
  records what was finished. If the finished task was player-visible, don't just
  drop it — promote it to the changelog (see below).
- **The in-app changelog is curated, not a commit log.** The entries live in
  `shared/src/changelog.ts` and stay on the server: the Discord mirror reads
  them there, and the client gets the released ones from `GET /api/changelog`
  (`useChangelog` in `client/src/changelog.ts`), rendered by
  `client/src/pages/Changelog.tsx`. **Never import that file from the client or
  re-export it from `shared/src/index.ts`**: it would put the unreleased drafts
  into the publicly downloadable script (`shared/test/clientChangelog.test.ts`).
  Types and helpers are in `shared/src/changelogFormat.ts`. It is a short, user-facing summary for
  players. Only propose entries for notable, user-visible changes, and keep
  each to a few high-level bullets. Don't add entries proactively for routine
  work. Leave the `version` field unset until the user starts real versioned
  releases.
- **Finishing tracked work moves its entry into the changelog.** When you fix a
  bug or complete a feature that was tracked in a player-facing section — a
  `TODO.md` backlog item, a `KNOWN_BUGS` entry, or a `COMING_SOON` line — remove
  it from that section and fold a short player-facing note into the **newest
  unreleased changelog entry**: the top `CHANGELOG` entry that still has no
  `version`. If the top entry is already versioned (released), start a fresh
  draft entry above it (today's date, `version` left unset) and add to that.
  Sort the note into `added` (new features), `changed` (behaviour/renames/moves)
  or `fixed` (bugs). The curation bar above still holds — routine internal work
  that was never tracked gets no entry.
- **Changelog text is plain text in the app but Discord markdown in the
  mirror.** The in-app page shows an entry exactly as typed, so write it plain
  (backticks would show literally there). `server/src/discord.ts` posts every
  bullet and feature title through `discordMarkdown()` (`shared/src/changelogFormat.ts`),
  which backslash-escapes `*`, `_`, `~`, `|` and backticks: without it a chat
  formula like „2*Athletik" and, further on, „2*Akrobatik" italicizes the text
  between the asterisks. Formulas therefore appear as typed, without
  highlighting (decided: escaping is enough). A hand-written post has to do the
  same escaping, or put formulas in backticks, itself.
- **Mark admin-/GM-only changes as such.** A change that only touches the
  Spielleiter view or the Verwaltung/Kataloge routes — nothing a normal player
  sees on their own sheet — must say so in its changelog note (e.g. lead with
  „(Spielleiter)" or „(Verwaltung)"), so players reading it know it doesn't
  affect them.

- **The showcase group are the app's mascots.** Before making a picture, text or page
  with Jorunde, Borgrim, Adalmar, Silvio or Grauohr, read `docs/concepts/mascots.md`
  and keep their looks and character as described there.

### Versioning & releases

- **An unversioned entry is a draft — and invisible.** A `CHANGELOG` entry with
  no `version` is NOT shown to players on the Changelog page and NOT mirrored to
  Discord; it surfaces only once it gets a number. So finished work accumulates
  in the top version-less entry, and cutting the release is the moment someone
  assigns the version. (`veroeffentlichteEintraege()` filters for both the
  API and `server/src/discord.ts`; the Discord watermark
  therefore only ever tracks a stable `vX` key.)
- **Never assign a version yourself.** Numbering a release is the developer's
  decision, always. When a draft is ready, *recommend* a bump with a short
  reason and leave the `version` field for the developer to fill in — don't
  invent, bump, or guess numbers on your own.
- **How to frame the recommendation (pre-1.0 = `0.MINOR.PATCH`):**
  - `0.X.0` (minor) — a new player-facing capability or a substantial rework of
    an area (like the Ausrüstung/Inventar or Zauber & Fähigkeiten reworks): the
    player has to learn something new.
  - `0.X.Y` (patch) — smaller player-visible work: bug fixes, polish, navigation
    tweaks, small additions that don't change how an area works.
  - Litmus test: *does a player have to learn something new (minor), or is it the
    same app working better (patch)?* Untracked routine/internal work is neither
    — no entry, no bump.
- **`1.0.0` is a deliberate call by the developer:** core play loop complete,
  data model stable (no more disruptive migrations expected), `KNOWN_BUGS`
  essentially clear. After 1.0, normal semver — `MAJOR` for breaking or
  data-migrating changes, `MINOR` for new features, `PATCH` for fixes.
- **The version goes on before deploy.** Assigning it is part of cutting the
  release, so the draft never reaches production unnumbered — that keeps the
  Discord key stable and the release posts cleanly.
- **Re-check the entry's `title` when you assign the version.** The title is
  usually written early, while the draft entry is still growing, and can end
  up named after whatever landed first rather than what actually turned out
  to be the release's main point (happened with 0.5, titled „Event-Gruppen"
  — a minor addition — while the real weight was the money rework). Reread
  the finished entry at version-assignment time and rename it if a bigger
  point buried the original title.

## CSS units & responsiveness

The app must behave on every window, from about 960px (half of a 1080p screen)
up to 4K, and on phones. Fixed pixel sizes are what broke it (a top bar, popups
and a table basis that all assumed one width), so:

- **New and touched CSS uses relative sizes.** Widths, font sizes, padding,
  margin and gap go in `rem` (or fluid: `%`, `fr`, `min()`/`max()`/`clamp()`,
  `minmax()`, `auto-fill`). `px` stays for what must not scale: borders and
  hairlines, outlines, radii, shadows and other 1px detail. Never leave a
  floating panel at a fixed width: cap it, e.g. `min(16.25rem, calc(100vw - 1.5rem))`.
- **Migrate area by area, never as a blanket replace.** Convert a component's
  font size, padding and gap together (mixing `rem` text with `px` boxes cramps
  the box when someone raises their text size). The conversion is mechanical,
  px ÷ 16, so the look at the default 16px root is identical; check that with a
  computed-style comparison before and after, and that it scales at a larger
  root size. Leave measured values (below) and `px` in JS alone.
- **The stylesheet is split into `client/src/styles/*`, and import order is the
  cascade.** `styles/index.css` holds only `@import` lines; `main.tsx` imports it
  (then `wiki.css`, `kino.css`, `konamiParty.css`, `easterEggTracker.css`). Where an
  equal-specificity rule must override another (the `pointer: coarse` blocks, dark
  mode, print), it has to live in a file imported after the rule it overrides. New
  CSS goes into the matching file; a new file gets inserted at the position its
  rules need, not appended by default. Never import CSS from a lazy-loaded page or
  component (it would become an async chunk outside the cascade). To check a CSS
  restructure, build before and after and compare the built `index-*.css`: a pure
  move of whole sections is byte-identical.
- **Layout changes by structure, not by guessing widths.** Add a breakpoint only
  where the layout really changes (sidebar stacks, top bar collapses into the
  menu); between breakpoints let content shrink and wrap (`flex-wrap`,
  `min-width: 0`, `minmax(0, 1fr)`). A flex *column* needs `align-items:
  stretch`, or its children size to their content and ignore `min-width: 0`.
- **Sideways scrolling is the exception.** It is allowed for wide tables (a
  `.table-wrap` below 700px; wiki tables via `.wiki-tabelle--scrollt` when they
  really overflow; toolbars and tab bars as one-row scrollers). Everything else
  wraps or stacks. Keep `main`'s `overflow-x: clip` (see below).
- **Heights that depend on wrapping are measured, not hard-coded** (sticky bars
  in `components/stickyChrome.ts`, the VTT toolbar via `--vtt-toolbar-h`). A
  fallback in `calc()` is fine; a fixed `top: 52px` is not.
- **Touch is by pointer type, not by width.** Mouse-sized targets get their
  touch size under `@media (pointer: coarse)`, so a half-width window on a PC
  stays compact. That block must come after the base rules it overrides.
- **Large screens:** `main` stays capped at 2200px and centred; no scaling up.

## Codebase constraints & gotchas (don't relearn these)

- **`npm test` type-checks first, and unused imports, variables and parameters
  are errors** (`noUnusedLocals`/`noUnusedParameters` in `tsconfig.base.json`;
  `npm run typecheck` alone is quick). Prefix a parameter that has to stay with
  `_`. Unused *exports* are not caught, so removing the last use of one means
  removing it too.
- **`db.prepare` hands out a shared, remembered statement**
  (`server/src/anweisungen.ts`), so inline `db.prepare(sql).get(...)` is cheap.
  Never call `pluck`/`raw`/`iterate`/`bind` on one; schema changes go through
  `db.exec`, which empties the memory. What stays expensive is loading a whole
  character in a loop: load once and pass it along (`ProbenKontext` in
  `diceSource.ts`).
- **Buttons: every `<button>` gets a class, never the browser default.** A bare
  `<button>` renders as the native grey button and looks broken next to the
  app's own. Use `primary` for the main action (a dialog's Speichern/Setzen/
  Eintragen), `small` for secondary ones (Abbrechen, toolbar-ish actions),
  `danger` for destructive ones (Löschen), or a component class. Dialog
  footers follow the same pattern: Abbrechen `small`, the confirming action
  `primary` (or `danger` when it deletes). The only bare buttons are those
  whose container styles them (step arrows, chip ✕, VTT context menu, map
  toolbar). `shared/test/clientKnoepfe.test.ts` (part of `npm test`) fails on
  any new bare button; if one really is styled by its container, raise that
  file's allowance there on purpose.

- **Source maps are never served.** The build moves them from `client/dist`
  (public) to `client/dist-karten`, where the server uses them to turn a reported
  browser error into source lines (`server/src/clientFehler.ts`).
- **Scroll position belongs to the history entry** (`components/scrollMerker.ts`,
  once in `App`): back, forward and reload return to it, a new page starts at the
  top. Pages don't restore their own; the sheet's per-tab memory is the exception.
- **The app doesn't play the game for people.** No applying damage, no simulated
  fights: rolls and values are shown, what follows from them stays at the table.

- **VTT toolbar sub-options open as a flyout, never as inline buttons.**
  `TilePicker`/`HighlightPicker` open as a floating panel below the toolbar
  (`.vtt-tile-picker`, `position: absolute`) rather than as inline buttons —
  Messen's shape-kind picker (Lineal/Kreis/Rechteck/Kegel) briefly broke that
  convention as an inline row and was converted to the same flyout pattern
  (`MeasureKindPicker`, reusing `.vtt-tile-picker`/`pickerOpen`). Additional
  always-visible buttons push the rest of the toolbar around, which also
  shifts button positions underfoot and breaks scripted/automated click
  sequences during testing. Every future `client/src/pages/VirtualTable.tsx`
  toolbar addition should follow the flyout pattern.
- **A table must not get its own scroll area.** `overflow-x: auto` silently makes
  a box a scroll container in BOTH axes, so a sticky `thead` inside can only stick
  to the box, never the page. Tables drop their own overflow; this only works
  because `main` uses `overflow-x: clip` (clip cuts off without creating a scroll
  container; `hidden` would break it). Below 700px is the deliberate exception:
  the table keeps its own horizontal scroller and the header sticks within it.
- **Sticky offsets are measured, not hard-coded.** Each thing stuck at the top
  (top bar, sheet header, tab bar, talent search, wiki bar) writes its height into
  a CSS variable via `components/stickyChrome.ts`; the stylesheet sums them with
  `calc()`. One variable per observer, so none depends on who measured first.
  **Adding a new sticky bar is not done when its own rule is written** — every
  `calc()` for something that sticks *below* it has to gain the new term, and
  some of those rules are shared with pages that never see the bar (`.talent-search`
  is the wiki's list filter *and* the character sheet's search; `.table-wrap
  table.sheet thead` renders inside wiki articles too). Adding the term there is
  safe precisely because an unset variable falls back to `0px`.
- **The `.scroll-box` class only picks a `top: 0` sticky offset — it does not
  make the box scroll.** For a table that's meant to scroll inside its own
  bounded box instead of the page (a modal, the catalog panel in Admin.tsx),
  `.table-wrap` needs `scroll-box` **and** an inline `maxHeight` +
  `overflowY: 'auto'` that actually constrains it — both together, every time.
  Adding just the class name (as `GroupOverviewPage`'s `AbilityLookupDialog`
  once did) leaves `.table-wrap` at `overflow: visible`, so some ANCESTOR ends
  up doing the real scrolling (here, `.dialog-body`) while the sticky `thead`
  still anchors to `.table-wrap`, which never moves — the header ends up
  overlapping the rows once you scroll. Admin.tsx's catalog table is the
  reference: `style={{ maxHeight: 420, overflowY: 'auto' }}` alongside the class.
- **Everything editable flows through `NumInput`/`TextInput`** (they read the
  display mode themselves), which is why one provider flips a whole sheet at once.
  Structural buttons (`+ Zeile`, columns, delete, tab reorder, portrait) do NOT
  pass through them and must be gated one by one.
- **„Bearbeiten" (edit mode) guards only tabs whose values are typed straight
  into the page and saved at once:** Heldenbrief, Talente, Sprachen and the free
  content tabs (`geschuetzt` in `Character.tsx`; remembered per character in
  sessionStorage). Every other tab always runs in `readonly`, so a bare
  `NumInput`/`TextInput` there is plain text forever. Changes on those tabs go
  through a dialog with „Speichern" (`BogenItemDialog` for items and weapons,
  `FeldDialog` for a few plain values), a deliberate tool (Körper: choose the
  mark first) or `ConfirmDeleteButton`, gated by `useDialogeOffen()`. Only
  values that move constantly in play (counts, progress) stay inline, in
  `<AlwaysEditable>`. A new tab follows that pattern instead of joining the
  guarded ones.
- **No data loss on migration** (top-ranking rule): map known fields and fold any
  unmapped/custom column into the row's `notiz` as `Label: value`. Nothing a
  player typed is ever silently dropped.
- **A derived column added by `ALTER TABLE` is filled with its DEFAULT, not with
  the right answer.** New tables are free (`CREATE TABLE IF NOT EXISTS` and
  `user_version` stays put), but a new *column* on an existing table starts wrong
  for every row already there. So each derived column gets a boot-time re-derive
  next to `indexNachziehen()` — `namensraeumeNachziehen()` recomputes the wiki's
  `namensraum`/`kategorie_key`/`weiterleitung` from title and text. This is not
  only about the first upgrade: a release **rollback** puts old code on a migrated
  database, and an edit made under that code updates the text while leaving the
  derived column stale. A `user_version` step would catch neither that nor a
  restore from an older backup.
- **Boot passes live in `server/src/nachziehen.ts`, not in `index.ts`.** A new
  re-derive or "move old data" pass goes into `datenNachziehen()`, because the
  restore drill (`npm run backup:probe`, `server/src/sicherungsprobe.ts`) runs
  exactly that function against a copy of a backup; a pass written into
  `index.ts` is never exercised by it. The drill's own static imports must not
  reach `db.js` or `assets/db.js` (directly or through another module): those
  open their file on import, before the drill can point `HELDEN_DB` at its
  copy. That happened once (through `backup.ts`); a tripwire now aborts if
  `db.name` is not the copy.
- **Async state read during render must carry the identity of what it describes.**
  Clearing it in an effect is TOO LATE — the render that reads it has already run
  and returned. The wiki page view kept `kanonisch` (the canonical slug of the
  page it had) in its own `useState`; after a click on a `[[Wikilink]]` the first
  render compared the NEW slug against the OLD page and its rename-redirect check
  navigated straight back where the reader came from. Moving the reset into
  `laden()` did NOT fix it and made it worse: the bounce became deterministic
  instead of a race, so the target page never loaded at all. The fix is to keep
  the response and the key it answers in ONE state object and derive
  `geladen?.schluessel === schluessel ? geladen : null` during render — then there
  is nothing to reset and no reset to forget. Separately, every fetch keyed on a
  route parameter or on typing needs a `let aktuell = true` guard whose cleanup
  drops the answer, or the slowest request wins over the newest.
  Browser-level regression check: drive the installed Edge through Playwright from
  a scratch directory (`channel: 'msedge'`, no download, nothing added to
  package.json) — reasoning about React's render-then-effect order is exactly what
  got this wrong twice.
- **Hiding text from a reader is not enough — you must not send it.** The wiki's
  ` ```gm ` regions are removed server-side before the response. A client that
  merely declined to render them would still have shipped the text, and anyone
  could read it in the network tab. The same applies to search snippets (two FTS
  tables, not one filtered query), to old revisions, and to a 409 conflict body.
  When adding any new endpoint that returns page text, ask which of those it is.
- **…but never send it and then silently drop it either.** A reader who may edit
  gets `[[gm:n]]` markers where GM regions stand (`verbergeGmBloecke` /
  `stelleGmBloeckeHer`), so their save puts the original back. Stripping for both
  reading *and* editing would mean a player's ordinary edit deletes the GM's
  notes — that is the no-data-loss rule above, applied to somebody else's text.
- **A backticked fence inside a SQL template literal ends the literal.** Writing
  ` ```gm ` in a `db.exec(\`…\`)` comment produces a wall of confusing syntax
  errors far from the cause. Reword the comment; this has now bitten twice.
- **`--tabs-h` falls back to `0px`, and every `.tabs` bar is measured.** All three
  renderers (Character, Group, Admin) attach `useTabsHeight()`. A page without a
  tab bar — the wiki — must not inherit a guessed offset, so any new page that
  sticks a tab bar has to measure it rather than relying on a fallback.
- **SQLite has no cross-database CASCADE.** Images live in `helden-assets.db`,
  everything else in `helden.db`. Any new delete path must call
  `loescheAssetsFuer()` by hand; the weekly sweeper in `assets/sweep.ts` is a
  safety net for what gets missed, not the mechanism.
- **Verified FTS5 facts, so nobody "fixes" them:** raw user input in `MATCH`
  *throws* (always go through `ftsAnfrage`), `bm25()` returns negative values so
  the sort is `ASC`, and `remove_diacritics 2` folds `ü` but **not** `ß` — which
  is why `wikiSuchtext` indexes a written-out copy alongside the original.
- **One mechanism for loading, staying current and saving: `client/src/live/`.**
  No page polls, listens for `focus`/`visibilitychange` to refetch, or opens its
  own socket for updates. (The table's room socket in `ws.ts` is separate: dice,
  chat, board, presence.)
  - `useGeteilt({ schluessel, themen, laden })` loads data, refetches when one of
    its topics is announced and saves edits part by part (`setze(teil, wert)`).
    `useLive(themen, fn)` only calls back, for pages with their own loading.
    Changes with a request of their own (rename, new tab) send it, then call
    `nachladen()`; don't patch the result into local state by hand.
  - Catalogs come from `useKataloge()` (`live/kataloge.tsx`), loaded once per
    browser tab and kept current by the `kataloge` topic. Don't fetch them per page.
  - The server only ever says "topic X changed", never what
    (`server/src/live/hub.ts`); clients refetch over REST, so all access rules
    stay in the GET routes. Access is re-checked on every message.
  - **Every new write route needs a rule in `server/src/live/themen.ts`**, even
    if it is `NICHTS`; `server/test/live.test.ts` fails otherwise. A GET that
    writes something must announce only real changes, or the page it belongs to
    refetches in a loop (`merkeSeiteGelesen`).
  - Incoming data is merged with unsaved edits (`shared/src/abgleich.ts`, order
    of events in `shared/src/geteilterStand.ts`). **The base may only move in the
    same step in which the local state is merged**, or an edit is lost or undone.
    Blocks are sent as `{ basis, neu }`, the server merges into what is stored
    and answers `{ wert }`; a plain body still replaces everything (imports).
    Lists with a uid use ops (next point).
  - Rows are matched by `uid`/`id`, so a save must not give existing rows new
    ids: write lists with `ersetzeZeilen` (`server/src/zeilen.ts`), never
    DELETE+INSERT.
  - A dialog with its own draft remembers the entry as it was when opened and
    saves `patchAbgleichen(beimOeffnen, patch, jetzt)`: only what the dialog
    changed. Seed the draft on opening, not on every data change.
- **A dialog with fields passes `geaendert` to `<Dialog>`** (`useGeaendert`, or
  its own dirty flag), so Escape, a click beside it and ✕ ask before throwing
  input away. Seed the fields in a `useLayoutEffect` and hand the hook the same
  dependencies. „Abbrechen" closes directly. Any other footer action that closes
  the dialog takes the unsaved changes along (`mitgenommen` in `AddItemDialog`),
  applied together with the action in one new list. „+ …" buttons that open a
  dialog are gated by `useDialogeOffen()`, not by edit mode, and the dialog's
  `NumInput`/`TextInput` fields then need `<AlwaysEditable>`.
- **A dialog can open over any page** (the inventory search, Ctrl+K,
  `components/InventarSuche.tsx`). A page's own `window` key listener therefore
  asks `fuerDialog(e)` (`components/Dialog.tsx`) first, or Escape in the dialog
  also drops a tool or leaves the wiki editor. A sheet loaded beside the page
  passes `nebenbei` to `useCharSheet`, or it changes the page's colour theme.
- **Items save incrementally, not as a whole-list replace — don't regress this.**
  `char_items`/`char_item_bonuses` used to be a full delete+reinsert per save
  (`saveItems`); that's gone. `PUT .../items` is replaced by `POST
  .../items/ops`, carrying a batch of targeted `ItemOp`s (`shared/src/items.ts`:
  add/patch/remove/reorder for items, addBonus/patchBonus/removeBonus for bonus
  rows — both items and bonus rows now carry a stable `uid`) applied by
  `applyItemOps` (`characterData.ts`). The client computes the ops itself via
  `diffItems(basis, neu)` when the part is saved (`itemsSenden` in
  `client/src/live/teile.ts`), comparing against the last server-confirmed
  state (`GeteilterStand`), not the previous save — a client
  never has to echo back data it was never shown. This replaced a real bug: two
  people with the sheet open at once (a GM revealing a hidden stat, a player
  saving something unrelated a moment later) — a whole-list save can only ever
  send what its own client currently holds, so anything it never received
  (a still-hidden field/row, or one revealed after its last load) silently
  vanishes on the next save, because the row is entirely absent from the
  DELETE+INSERT rather than merely stale. Ops fix this structurally: a client
  can only ever address a uid it has actually seen, so it can't accidentally
  touch what it doesn't know exists. **Anything that edits items must go
  through an op, never resurrect a whole-list PUT** — that includes the
  planned group/GM-pool inventory and cross-owner item transfer (TODO.md),
  which should express a move as a `patch`/`move`-style op, not a full-array
  save of the source and destination owners' lists (that would reintroduce
  exactly this bug, and worse, since those lists are shared/concurrently
  edited by construction). See `diffItems`'s tests in `shared/test/items.test.ts`
  for the exact "never touch a row this client didn't see" property this
  depends on. **Abilities (spells/Fähigkeiten) follow the same model**:
  `POST .../abilities/ops` with `AbilityOp`s from `diffAbilities`
  (`shared/src/abilities.ts`), applied by `applyAbilityOps`, which then
  re-validates the whole list (derivedFrom chains, one Markenzeichen) and
  updates rows in place so ability ids stay stable. `saveAbilities` (whole
  list) is only for a list created from scratch (import, form copy).
  **Vorteile & Nachteile** (`shared/src/vorteile.ts`) use the same model:
  `POST .../vorteile/ops` from `diffVorteile`, applied by `applyVorteilOps`;
  both diffs run on the generic `diffNachUid` (`shared/src/listOps.ts`), which
  any new uid-keyed list should reuse.
