# Companions (Begleiter) — concept

Status: concept agreed with the developer (2026-12-15). Phases 1 (model + sheet),
2 (rolls) and 3 (VTT) built. **Postponed to 1.1**, see the end of this file.
Loose reference: the group's paper "Tierbrief" (Vertrauter/Haustier block and an
animal block: Name, Art/Zucht, Ausbildung, Unarten, Vor-/Nachteile,
Fertigkeiten, Kampffertigkeiten, Rüstung table). The hit-zone graphic in that
document is deliberately out of scope for now.

## What a companion is

A character-like sheet that **belongs to another character**: an animal, a
familiar, a squire. Not a full PC, not an independent NPC.

- **Full sheet.** Attributes, base values, resources, energies and special
  energies, talents (tab always present, empty at creation), abilities,
  Vor-/Nachteile, items, wounds, portrait, token image. Nothing is "reduced".
- **Not a form.** Forms are mutually exclusive versions of one identity
  (`docs/concepts/shapeshifting.md`); companions are present **at the same time**
  as their owner and each other (a beast master may have six out at once). Each
  companion is its own identity: own token, own initiative entry, own items.
- **Shares nothing with its owner.** No money, no pouches, no Schicksalspunkte
  (none at all for companions), no sync domains.
- **Several per character**, and a companion **can change owner** (sold,
  inherited, given away).
- **Not a group member.** It does not appear in group member lists, group roll
  requests, or coop pools.

## Data model

A companion is a hidden `characters` row, marked in a side table — the same
pattern as forms (side table + resolver), **not** the same table and **not** the
"active form" mechanic:

```
character_companions(
  companion_id INTEGER PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
  owner_id     INTEGER NULL REFERENCES characters(id) ON DELETE SET NULL, -- NULL = handed to the GM
  group_id     INTEGER NULL REFERENCES groups(id),       -- only while handed to the GM: the owner's last group
  rolls_by     TEXT NOT NULL DEFAULT 'gm',               -- 'gm' | 'player'
  position     INTEGER NOT NULL DEFAULT 0                -- order on the owner's sheet
)
```

- `characters.owner_user_id` of the companion = the owning player's user, so the
  ordinary edit permission check works unchanged. `owner_id` points at the
  owning **character**. `syncCompanionUsers` keeps it in step when the
  Verwaltung gives the owner to another user.
- **Changed while building:** `characters.group_id` of a companion stays
  **NULL**, like a form's. Every roster/member query keys on
  `characters.group_id`, so they all skip companions without a filter each.
  The group a companion plays in is resolved through its owner
  (`companionGroupOf` in `server/src/companions.ts`; while handed to the GM,
  the remembered `character_companions.group_id`). Group members get summary
  access to a companion through that. Lists that select by anything else
  use `NOT_A_SUB_SHEET()` (forms + companions).
- Why a full `characters` row and not a lighter table: rolls, feed, abilities,
  items (`owner_type`/`owner_id`), tokens, wounds and portraits are all keyed on
  a character id. A separate pet table would need its own path through each.

### Starting templates, and one distinction

Decided 2026-12-23: a companion is either *Tier* or *Humanoid*
(`char_bio.begleiterArt`, switchable on the sheet). That is the only kind there
is, and it only decides which personal fields the Heldenbrief shows
(`shared/src/steckbrief.ts`); filled fields of the other kind stay visible.

On creation the player picks a starting template
(e.g. *Tier*, *Vertrauter*, *Gefolgsmann*) that only **pre-fills** the sheet:
Kategorie suggestions for abilities (*Ausbildung*, *Fertigkeit*,
*Kampffertigkeit*; Kategorie is free text since the abilities rework).
Unarten are ordinary Nachteile on the built-in Vorteile & Nachteile tab (the
template's separate *Unarten* table was folded in on 2026-12-17). After creation it is ordinary data;
apart from the kind above, nothing in the app branches on the template (`COMPANION_TEMPLATES` in
`shared/src/companions.ts`).

### Tierbrief fields → existing parts

| Tierbrief | Where it lives |
|---|---|
| Name, Art/Zucht | Name; Tierart and Zucht/Rasse in the animal's Steckbrief |
| Ausbildung (e.g. „Kommunikation III") | Passive abilities in an ability list; the level is just part of the name. No catalogue, no level field |
| Unarten | Nachteile on the Vorteile & Nachteile tab |
| Vor-/Nachteile | The existing `vorteile`/`nachteile` sections (they get structured bonuses for free once that TODO is built) |
| Fertigkeiten / Kampffertigkeiten | Ability lists (`char_ability_lists` + `char_abilities`), same as spells/abilities |
| Rüstung (Stück/RS/BE) | Worn items + natural armour, as on any sheet |

## Lifecycle

- **Create:** the player creates companions from their own character's sheet
  („+ Begleiter"), choosing a template.
- **Change owner:** update `owner_id`, `characters.owner_user_id` and
  `characters.group_id`. Items, wounds, portrait travel with the companion
  because they are its own.
- **Owner deleted:** companions are **handed to the GM**, not deleted:
  `owner_id = NULL`, `owner_user_id` = the group's GM, `group_id` kept. The GM
  sees them in a „Begleiter ohne Besitzer" list and can reassign them.
- **Companion deleted:** the usual delete path plus the manual cleanups that
  have no cascade: `char_items` by owner, `loescheAssetsFuer()`, board tokens,
  initiative entries.
- Every boot-time loop over `characters` must decide explicitly whether it
  includes companions (bank-pouch repair must not give them a pouch: they have
  no money).

## Rolls

The key rule: **companions are generally rolled by the GM**, because the owning
player does not fully control them.

- `rolls_by` per companion, default `'gm'`; **only the GM can change it**
  (e.g. to `'player'` for a squire the player plays themselves).
- `rolls_by = 'gm'`: the player gets **no roll button** on the companion's sheet
  (probe buttons, weapon/damage buttons, ability roll buttons all hidden). The
  server enforces the same: `roll.probe` etc. from the owning player for that
  companion are rejected, not just hidden.
- The GM rolls from the companion's sheet with a **real roll button**, not the
  „request from player" button (`ProbeRollButton`'s `requestCtx` path) that GM
  sees on other players' sheets today. The probe number is computed server-side
  from the **companion's** data (`computeProbeForCharacter(companion.id, …)`).
- **Feed author is simply the GM.** Who acted in-game is the GM's storytelling;
  no „Rex (Begleiter von Aldo)" authorship needed.
- `rolls_by = 'player'`: behaves like the player's own character, with roll
  buttons and the player as author.

Server changes this implies (`server/src/ws.ts`): `roll.probe` and friends
currently accept only `owner_user_id = sender` and `charBelongsToRoom`. They
need one shared check: *may this socket roll for this sheet?* =
own non-companion character, or own companion with `rolls_by = 'player'`, or
GM of the room for a companion with `rolls_by = 'gm'`. `charBelongsToRoom`
now treats a companion as belonging to every room its owner belongs to
(or, handed to the GM, its remembered group).

**As built (phase 2):** `rollableChar` in `server/src/ws.ts` is that one check,
used by `roll.probe`, `roll.weaponDamage` and `roll.waffenlosDamage`; GM rolls
go into the feed with the GM as author and no character. `gmControlled()`
also keeps a GM-controlled companion out of `resolveAuthor` (so the dock's
free formulas cannot post or resolve names as it), out of coop probes, and
refuses a „request from player" (`roll.pending.request`) for it. The client
mirrors this in `useCharSheet` (`rollCtx`/`requestCtx`), using
`companion.groupId`/`tempGroupIds` from the sheet info for the room. The GM
switches `rolls_by` in the companion's header („Würfe: Spielleitung /
Spieler"); players see it read-only.

## Where companions show up

- **Owner's sheet:** a „Begleiter" list (sidebar or tab) with a chip per
  companion that opens its sheet, plus „+ Begleiter".
- **Roster, group overview, Verwaltung:** listed under their owner, never as
  top-level characters or group members. Phase 1 lists them only in the
  owner's sidebar, on the character overview (`/charaktere`, plus the GM's
  „Begleiter ohne Besitzer") and in the settings page's character picker; the
  group overview and the Verwaltung do not show them yet. The GM deletes and
  re-homes a companion from its own sheet header.
- **VTT:** own token per companion (the owning player may move it), own
  initiative entry. Placing several at once matters for the beast-master case.

  **As built (phase 3):** the GM group overview (`buildGroupOverview`) lists
  each companion right after its owner (plus those handed to the GM from that
  group), marked `companion`; the GM overview page and the VTT roster
  (`VttRoster.tsx`) show „Begleiter von …", hide the Schicksalspunkte chip and
  reset, and hide „Probe anfordern" while the GM rolls. The roster places a
  companion like any character („Auf Tisch stellen"), and the owner's card has
  „n Begleiter aufstellen" for all not yet on the table. Token placement uses
  the extended `charBelongsToRoom`; the token's `owner_user_id` is the
  companion's player, so the ordinary owner bypass in `boardAccess.ts` lets
  that player move (and edit) it. `syncTokenOwners` in
  `server/src/companions.ts` rewrites those owners whenever a companion
  changes hands. Initiative entries are per token and read the companion's
  own stats, so nothing companion-specific was needed there. „Neuer Spieltag"
  also resets the companions' daily training counter.
- **Dice feed:** GM rolls appear as the GM; player-controlled companions appear
  under their own name.

## Build plan

1. **Model + sheet.** Side table, resolver/exclusion in all listings and
   boot loops, create from the owner's sheet with templates, full companion
   sheet, owner list, delete + hand-over-to-GM, owner change.
2. **Rolls.** `rolls_by` (GM-only toggle), hidden buttons for the player,
   real GM roll buttons on companion sheets, the shared server-side
   "may roll for this sheet" check.
3. **VTT.** Tokens, player may move own companions' tokens, initiative
   entries, bulk placement.

## Still open (decide while building, not blocking)

- Phase 1 made owner change and deleting a companion **GM-only**, like for
  characters. A player cannot undo a mis-created companion yet.

- Talents on a companion: catalogue talents like any sheet, or should the
  animal template pre-select a few? (Tab always exists, empty at creation.)
- Item transfers: built. Companions are ordinary targets of „Verschieben nach…"
  (`resolveMoveTarget` in `routes.ts`): for everyone in the owner's group, and
  between owner and companions even without a group.
- Hit zones for non-humanoid bodies (the Tierbrief's horse graphic) — left out
  on purpose for now.

## Postponed to 1.1 (decided 2026-12-23)

The code stays in place; only „+ Begleiter" is hidden, by `BEGLEITER_ANLEGEN` in
`shared/src/companions.ts`. No companion can be created in the app, and the rest
of the feature shows only where one exists. The server route is deliberately not
locked (the tests and the showcase seed use it). A database that already has a
companion, like the showcase, keeps showing it.

To bring it back:

1. Set `BEGLEITER_ANLEGEN` to `true`.
2. Move the changelog draft below into the 1.1 entry in `shared/src/changelog.ts`,
   and mention under „Körper" that new animal companions start as Vierbeiner.
3. In `client/src/pages/Einstellungen.tsx` the costs hint applies to „alle eigenen
   Charaktere und Begleiter" again.
4. Take the „Demnächst“ slide out of `server/src/neuigkeiten.ts`, or turn it into a real
   one (new `TOUR` name, button to the sheet) if 1.1 gets a "What's new" panel. Also remove the line from
   `COMING_SOON` in `shared/src/changelog.ts`.

Parked changelog draft:

```ts
{
  title: 'Begleiter',
  added: [
    'Charaktere können Begleiter haben: Tiere, Vertraute oder Gefolgsleute wie ein Knappe. Jeder Begleiter hat einen vollständigen eigenen Bogen mit Eigenschaften, Energien, Talenten, Fähigkeiten, Gegenständen und Wunden, aber kein Geld und keine Schicksalspunkte.',
    'Ein Begleiter ist entweder „Tier“ oder „Humanoid“; umgestellt wird das im Heldenbrief unter „Bearbeiten“. Tiere haben einen eigenen Steckbrief, etwa mit Tierart, Zucht und Fell oder Gefieder. Bereits ausgefüllte Angaben bleiben beim Umstellen erhalten.',
    'Der Block „Begleiterspezifisch“ im Heldenbrief nennt den Bindungsgrad, bei Tieren außerdem Reitbarkeit, Zugkraft und Fütterung, bei Humanoiden Aufgabe und Lohn oder Unterhalt. Leere Angaben werden dort nur beim Bearbeiten gezeigt.',
    'Angelegt werden Begleiter über „+ Begleiter“ in der Seitenleiste des eigenen Charakters. Eine Vorlage (Tier, Vertrauter, Gefolgsperson) füllt den neuen Bogen vor, etwa mit Kategorien wie „Ausbildung“ für die Fähigkeiten. Unarten eines Tiers stehen als Nachteile im Reiter „Vorteile & Nachteile“.',
    'Begleiter erscheinen unter ihrem Charakter (Seitenleiste und Charakterübersicht) und zählen nicht als eigene Gruppenmitglieder.',
    'Gegenstände lassen sich über „Verschieben nach…“ an Begleiter der Gruppe geben und von dort weitergeben, auch wenn der Charakter in keiner Gruppe ist.',
    'Am Virtuellen Tisch hat jeder Begleiter eine eigene Marke und einen eigenen Platz in der Initiative. Die Marken der eigenen Begleiter lassen sich wie die des eigenen Charakters verschieben.',
    'Für Begleiter würfelt in der Regel die Spielleitung direkt von deren Bogen; im Feed steht der Wurf dann unter ihrem Namen. Auf dem Bogen des Begleiters ist angegeben, wer würfelt. Würfelt die Spielleitung, gibt es für den Spieler dort keine Würfel-Knöpfe.',
  ],
  admin: [
    '(Spielleiter) Auf dem Bogen eines Begleiters wird unter „Würfe“ festgelegt, ob die Spielleitung oder der Spieler würfelt, etwa für einen Knappen, den der Spieler selbst führt. Würfelt der Spieler, erscheint der Wurf unter dem Namen des Begleiters.',
    '(Spielleiter) Gruppenübersicht und Gruppenleiste am Tisch zeigen Begleiter direkt unter ihrem Charakter. „Begleiter aufstellen“ stellt alle Begleiter eines Charakters auf einmal auf den Tisch. „Neuer Spieltag“ setzt auch das Training der Begleiter zurück.',
    '(Spielleiter) In der Gruppenübersicht lassen sich die Begleiter eines Charakters einklappen.',
    '(Spielleiter) Ein Begleiter lässt sich auf seinem Bogen über „Besitzer ändern“ einem anderen Charakter übergeben. Wird ein Charakter gelöscht, gehen seine Begleiter an die Spielleitung und erscheinen in der Charakterübersicht unter „Begleiter ohne Besitzer“.',
  ],
},
```
