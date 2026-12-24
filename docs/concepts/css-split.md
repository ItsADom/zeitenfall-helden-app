# Splitting `client/src/styles.css`

Status: plan, nothing applied yet. `styles.css` is 7,716 lines; `wiki.css`, `kino.css`,
`konamiParty.css` and `easterEggTracker.css` already live beside it and are imported
after it in `client/src/main.tsx`.

## The one rule that makes this safe

**Cascade order is behaviour.** At equal specificity the later rule wins, and this
file leans on that in many places (the `@media (pointer: coarse)` blocks "must come
after the base rules they override", `.gm-request-row` "after the generic rule",
dark-mode and theme blocks, `@media print`). So phase 1 is a **purely mechanical,
order-preserving cut**: contiguous line ranges, no rule moved, no rule edited, no
selector touched. Grouping by domain (which would reorder) is a separate, optional
phase 2.

## What I found

- Entry point: `main.tsx` is the ONLY place that imports CSS (`styles.css`, `wiki.css`,
  `kino.css`, `konamiParty.css`, `easterEggTracker.css`, in that order). No page or
  component imports CSS, so there is no lazy-chunk CSS and nothing to reorder.
  Keep it that way: CSS imported from a `lazyPage` module would become an async chunk
  with a different position in the cascade.
- No `@font-face`, no `@layer`, no `@import` in the file today. All `url(...)` values
  are `data:` URIs, so moving files into subfolders breaks no relative path.
- Nothing reads stylesheets from JS (`styleSheets`, `cssRules`, `insertRule` : none).
- 45 header-delimited sections already exist (`/* ---------- Name ---------- */`),
  and 29 `@media` / 9 `@keyframes` blocks all sit inside one section each.
- Many classes appear in more than one section (the dark-mode block alone shares 13
  with later sections). That is exactly why reordering is risky and cutting in place
  is not.
- Preamble (lines 1-104) is the `:root` token block; 105-435 is themes, dark mode,
  the chaos/flip easter-egg modes; the rest is components, sheet tabs, dice chat,
  print, GM overview, wartung, VTT.
- Stale references to update afterwards (comments only, no behaviour): `theme.ts:7`,
  `App.tsx:61,223,240`, `DicePanelProvider.tsx:70`, `Die.tsx`, `FeedColumn.tsx`,
  `WichtigerWurfOverlay.tsx`, `stickyChrome.ts:83`, `GroupOverview.tsx:103`,
  `Home.tsx:17`, the headers of `wiki.css`/`kino.css`/`konamiParty.css`/
  `easterEggTracker.css`, `CLAUDE.md` (several mentions) and the two `TODO.md` lines
  (135, 192; remove them when done). Also comments inside the CSS that say
  "above"/"below"/"oben"/"unten" across what become file boundaries.

## Proposed layout (phase 1, order preserved)

`client/src/styles/index.css` contains only `@import` lines, in this exact order, under
a header comment saying that import order is the cascade order. `main.tsx` imports
`./styles/index.css` where it imported `./styles.css`, and its other four CSS imports
stay after it, unchanged.

| # | File | Original lines | Content |
|---|------|----------------|---------|
| 1 | `base/tokens.css` | 1-104 | `:root` design tokens |
| 2 | `base/themes.css` | 105-378 | colour themes, dark mode, `nacht`, chaos palette |
| 3 | `base/modes-fx.css` | 379-435 | chaos hue animation, upside-down mode |
| 4 | `components/popups.css` | 436-707 | popups, flyouts, theme picker, toggles |
| 5 | `layout/topbar.css` | 708-1078 | top bar, quick menus, narrow-window panel |
| 6 | `components/panels.css` | 1079-1269 | panels and cards |
| 7 | `pages/home.css` | 1270-1381 | start page |
| 8 | `sheet/header-tabs.css` | 1382-1454 | character header, tabs |
| 9 | `components/chips.css` | 1455-1687 | badges, chips |
| 10 | `components/tables.css` | 1688-2137 | tables and table tools |
| 11 | `components/forms.css` | 2138-2509 | inputs, buttons |
| 12 | `sheet/character-page.css` | 2510-3099 | level/points, layout helpers, sheet + sidebar, energy |
| 13 | `sheet/money.css` | 3100-3182 | pouches, currency catalogue |
| 14 | `pages/changelog.css` | 3183-3324 | changelog, "view as" |
| 15 | `sheet/portrait.css` | 3325-3559 | portrait, crop editor |
| 16 | `sheet/inventory.css` | 3560-4040 | inventory, equipment |
| 17 | `components/dialog.css` | 4041-4267 | dialogs |
| 18 | `pages/settings.css` | 4268-4376 | settings page |
| 19 | `sheet/abilities.css` | 4377-4747 | spell/ability workshop, labelled fieldset |
| 20 | `pages/group-members.css` | 4748-4805 | group members (Verwaltung) |
| 21 | `dice/chat.css` | 4806-5996 | dice chat dock and feed (1,190 lines) |
| 22 | `print.css` | 5997-6085 | print / PDF |
| 23 | `pages/gm-overview.css` | 6086-6341 | GM group overview |
| 24 | `sheet/weapons.css` | 6342-6551 | weapon cards |
| 25 | `wartung.css` | 6552-6698 | restart screen |
| 26 | `vtt/frame.css` | 6699-6910 | virtual table frame |
| 27 | `vtt/tokens.css` | 6911-7114 | tokens |
| 28 | `vtt/paint.css` | 7115-7327 | painting |
| 29 | `components/color-picker.css` | 7328-7471 | colour picker |
| 30 | `vtt/measure-initiative.css` | 7472-7716 | measuring shapes, initiative |

`dice/chat.css` stays one file in phase 1 (it has about 40 internal sub-blocks but they
interleave `@keyframes`, container queries and shared selectors; cutting inside it
saves little and costs risk). `wiki.css` and the three feature files stay where they are.

## How it is done (so it cannot silently break)

1. A script cuts `styles.css` at the line numbers above. It **asserts** that every cut
   sits at brace depth 0 and outside a comment (no cut inside an `@media` block), and
   that concatenating the parts in order reproduces `styles.css` byte for byte. It
   aborts otherwise.
2. `main.tsx` points at `styles/index.css`; `styles.css` is deleted in the same commit.
3. **Proof of equivalence:** build before and after and compare the built CSS. A dry run
   of this plan (30 files, layout above) produced a built `index-*.css` that is
   **byte-identical** to today's, with the same content hash, and an identical JS
   bundle. That is the acceptance test, not an eyeball check. If the bytes differ, the
   split is wrong and nothing ships.
4. Cut line numbers come from the current file; if `styles.css` changes before the
   split lands, regenerate them (the script takes a layout table, headers are
   searchable).
5. Then, once, in the browser: dev server loads, one character sheet, dice dock, VTT
   page, wiki page, light and dark (the build comparison already proves identity, this
   only guards the dev-server `@import` path).

Notes on the mechanics:
- Vite inlines `@import` in order, in dev and in the build; `@import` lines must come
  before any other rule in `index.css` (they will be the only content).
- Commit as ONE commit with a message that says "mechanical split, no rule changed", so
  `git log --follow` and blame on the old file stay understandable. Git will not track
  the old file's history into the parts; `git blame -C` can.
- This is not design work: it needs no light/dark visual pass beyond step 5.

## Rollback

`git revert` of the single commit. Nothing else depends on the file layout.

## Phase 2 (optional, later, separate decision)

Reordering so related rules live together (e.g. pulling the dark-mode overrides next to
the components they override). Do NOT do this as part of the split. If wanted: one
domain at a time, and prove each move with a computed-style comparison of the affected
pages in both modes (the same method CLAUDE.md prescribes for the px-to-rem migration),
since byte identity no longer holds once rules move. Also decide then whether the four
feature stylesheets move under `styles/features/` (safe if the import order is kept).

## Guidelines to add to CLAUDE.md once done

- New CSS goes into the matching `styles/*` file; a new file is added to `index.css` at
  the position its rules need in the cascade, never at the end by default.
- `index.css` import order is the cascade: a rule meant to override another must come
  in a file imported after it.
- Never import CSS from a lazy-loaded page or component.
