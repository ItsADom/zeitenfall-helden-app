# In-game calendar (concept)

Players see what in-game day it is for their group and keep a diary of what
happened on which day. Status: *built* (shared/src/kalender.ts,
server/src/kalender/, client/src/pages/Kalender.tsx). Open: year counts, see
below. Journeys (travel spans) are built too.

Notes from the build:
- The weather roll is persistent state, not a pending roll request (those
  live in memory and expire after minutes): the day row names whose turn it
  is, and the page offers that player (and the GM) the roll. „Neuer Tag" also
  posts a feed message naming the date and the Wettermacher.
- The first „Datum setzen" starts the calendar without resets.
- A day reached by a jump backwards has no Wettermacher (skipped days have
  no weather); it only gets one if time moves forward onto it again.
- The year count is a per-group name plus offset; the weekday is set in the
  settings dialog as „Heute ist ein …" and stored as one global anchor.
- Live updates over the app's live channel, topic kalender:<gruppeId>
  (server/src/kalender/live.ts): every write pings
  "refetch"; a change only the GM can see (private entry or its notes) pings
  only GM sockets. The weekday anchor pings every open calendar.

## Decisions

- **Per group.** Every fixed group has its own "today" and its own diary, like
  the world map's per-group timelines. No spoilers between groups.
- **Events and the meeting hub are outside time.** Event groups get no
  calendar and no date. „Neuer Spieltag" on an event group keeps doing only
  its resets.
- **Calendar based on the Zwölfgöttliche Zeitrechnung, with house changes:**
  - 12 months of 30 days, plus 5 Namenlose Tage: 365 days, no leap years.
  - Months are paired with the gods' months by season: Januar is Firun,
    Dezember is Hesinde, so Juli is Praios.
  - **The year starts on 1. Juli (Praios).** It runs Juli to Dezember, then
    the 5 Namenlose Tage, then Januar to Juni (Rahja). The Namenlose Tage
    therefore sit mid-year, between Dezember and Januar, and the year number
    changes on 1. Juli.
  - Months are named Januar to Dezember. A group can have its own name for
    each month, set **per group** (one may call Januar „Firun", another
    something else). It is shown **instead of** the usual name, not beside it;
    months without one keep the usual name.
  - Weekdays are Montag to Sonntag, in an endless 7-day cycle.
  - **The Namenlose Tage are outside the week:** they have no weekday and do
    not advance it. If 30. Dezember is a Dienstag, 1. Januar is a Mittwoch.
  - Days only, no hours. A diary entry may carry a time of day, the date itself
    never does.
- **The GM moves time.**
  - „Neuer Spieltag" becomes „Neuer Tag": the date moves on by one day and
    the existing resets run (Schicksalspunkte to max, training/reading count
    to 0, companions included).
  - „Datum setzen" jumps to any date, forwards or backwards.
    - Forwards, the same resets run once (they refill to the maximum, so
      several skipped days are no different from one).
    - Backwards is a correction and runs no mechanics.
- **Diary entries.**
  - Each entry belongs to one day of one group, has an author and text, and
    may link to a world-map place the group knows. An optional time of day
    (`HH:MM`) sorts the entries of a day; those without one come first.
  - The GM chooses per entry: private (GM only) or visible to the group. No
    reveal tool beyond that toggle.
  - Players write their own entries and can append notes to entries of other
    group members. Exact edit rights get decided after seeing it in use.
- **Weather.** Each day one player rolls the weather: a d20, higher is
  better. The GM interprets every result; the app only shows the number.
  - On a 1 or a 20 a second d20 follows. The app's usual confirmation rule
    (>=10) does NOT apply: the second number is simply stored and shown next
    to the first (20 then 20 is the best case, 1 then 1 the worst), and the GM
    reads it as they like.
  - The role of „Wettermacher" rotates through the group's players (no
    companions) in a fixed order: by default alphabetical by player name
    (then character name), which the GM can rearrange. A new member is
    slotted in where they belong alphabetically (before the first stored
    member who sorts after them), never simply appended; today's
    Wettermacher stays, so the newcomer only rolls once the rotation reaches
    them on a later day. Each day's weather is someone
    else's fault.
  - „Neuer Tag" moves the rotation on by one and sends the next Wettermacher a
    roll request. The roll goes through the normal dice system, so it shows in
    the chat feed, and lands on that day with the roller's name.
  - The GM can roll for a missing member; the day still names the member
    whose turn it was.
  - A forward jump counts as one day for the rotation: the next player in line
    rolls for the new date. Skipped days have no weather. A backward jump
    (correction) puts the rotation back to that day's Wettermacher if the day
    had one (so undoing an accidental „Neuer Tag" skips nobody), otherwise
    leaves it alone.
  - The GM can set or correct the stored roll by hand.
- **Links:** world-map places in v1. Wiki and the dice feed are optional
  later; travel routes come as journeys (next section).

## Journeys (decided 2026-12-23, built)

A calculated travel route shows up in the calendar as a **journey**: its own
object covering a span of days, not a diary entry. Entries on the departure and
arrival day would mix with the journaling and go wrong as soon as a trip is
interrupted.

- **Span.** Start day plus a whole number of days. The departure day is travel
  day 1, so the arrival day is `start + days - 1`: 2 days from the 23rd arrive
  on the 24th. The Namenlose Tage count like any other day.
- **Month view.** A thin coloured band along the bottom of each travel day,
  continuing across week rows and months. Days up to today are solid, later
  ones paler; this is derived from today's date, there is no status to keep.
  Entry dots and weather numbers stay as they are.
- **Overlap is allowed** (split groups, a GM-only journey): bands stack, in
  different colours. A day shows at most three; the day panel lists them all.
- **Day panel.** One line per journey above the entries: „🧭 Alte Brücke →
  Schrein am Quellstein · Reisetag 1 von 2 · Ankunft 24. Oktober", with
  „bearbeiten" and „löschen". Diary entries are not tied to a journey.
- **Changes.** Editing covers name, start day and number of days (a delay means
  raising the number). „Reise endet hier" on a travel day cuts the span off
  after that day. „Neuer Tag" and „Datum setzen" never change a journey, and a
  journey never moves the group's date.
- **Rights.** Every member of the group (and the GM) may create, change and
  delete a journey: it is a shared plan, and whoever entered it may be missing
  that evening. This differs from diary entries on purpose. The GM can mark
  their own journeys „Nur für mich" (an army on the march); those are filtered
  on the server and never sent to players.
- **Two ways in, one dialog** (group, start day defaulting to today, name,
  number of days, for the GM „Nur für mich"):
  - „In den Kalender…" in the travel calculator prefills it. Days are the
    calculated total including rest days, rounded up, at least 1. Distance and
    travel modes go along as a short editable text. The button is disabled
    while a leg's distance is unknown or the trip never arrives. The group
    defaults to the one on screen (for the GM the „Gruppe im Blick"); with none
    in view the GM has to pick one.
  - In the calendar itself, with empty fields, for trips nobody drew on the map.
  - A group without a date yet has no „today": the start day must be picked.
- **No spoilers from the map.** Place names in the prefilled name come from what
  the *chosen group* knows (`GET /api/kalender/:gruppeId/orte`, matched by the
  waypoints' `ortId`), never from the GM's own list; unknown places stay
  unnamed. The drawn route is not stored with the journey, because its points
  could give away hidden places.
- **No time of day:** a band covers whole days.
- **Left out:** marking rest days and naming the current leg per day. Both
  become wrong once somebody changes the number of days.

Model: one new table `kalender_reisen` (id, group_id, start_tag, tage, name,
text, privat, autor_user_id, autor_name, geloescht_at, created_at, updated_at),
sent with `GET /api/kalender/:gruppeId`. Writes ping `kalender:<gruppeId>` like
entries do, GM sockets only for a private one.

## Open

- **Year counts.** Groups count years differently: some in BF, some „nach dem
  Reich" (the elven count). The current date and the conversion between the
  counts are not known yet. Proposal: the date is stored in one internal year
  number; each group picks the count it shows (name + offset). Until the
  offsets are known a group can simply have its own count with no conversion.
  Needs the developer's numbers before it can be filled in, but does not
  block building the rest.

## Model (original proposal; the built tables are `kalender_*` in server/src/kalender/schema.ts)

A date is one integer: `year * 365 + dayOfYear`, counted from the year start:
dayOfYear 0-179 for Juli-Dezember, 180-184 for the Namenlose Tage, 185-364
for Januar-Juni. Month and day follow by
division. The weekday counts only non-Namenlos days: a Namenloser Tag has
none, every other day gets `(year * 360 + n - anchor) mod 7`, with n the
day's index among the year's 360 regular days, and
`anchor` is the same count for one date the GM declares a Montag. Pure
functions in `shared/` with tests. The anchor is one global setting, set once,
because the week is the same world-wide even though each group is at its own
date.

```
calendar_settings      (key, value)                 -- weekday anchor, global
group_calendar         (group_id PK, today, year_count_name, year_offset,
                        month_subtitles_json)
calendar_days          (group_id, day, weather_roll, weather_confirm NULL,
                        roller_character_id, rolled_by_gm, PK(group_id, day))
group_calendar.weather_order_json, weather_next_index  -- rotation
calendar_entries       (id, group_id, day, author_user_id, text,
                        gm_private, place_id NULL, created_at, updated_at)
calendar_entry_notes   (id, entry_id, author_user_id, text, created_at)
```

- Private GM entries are filtered on the server, never sent to players.
- A deleted map place sets `place_id` to NULL; the entry stays (no data loss).
- Appended notes are their own rows, so the original entry text is never
  rewritten by someone else.

## UI (proposal)

- New page „Kalender" (per group; group picker like the world map for
  characters in several groups).
- Header: today, e.g. „Mittwoch, 1. Januar 1049 BF · Firun". A Namenloser Tag
  reads „2. Namenloser Tag 1049 BF" (same year as the Dezember before it).
- The selected day shows its weather roll (and second roll, if any) and who
  rolled it above its entries; today's roll and today's Wettermacher also
  appear in the header.
- Month grid (Namenlose Tage as a short block between Dezember and Januar), days with
  entries marked, today highlighted. Clicking a day shows its entries below.
- GM: „Neuer Tag" and „Datum setzen" on the page; „Neuer Spieltag" on the
  group overview becomes the same action.
- GM in Verwaltung or on the page: month names and year count per group,
  weekday anchor once.
- No „Im Kalender" list in a world-map place's panel (decided 2026-12-22): the
  calendar is for journaling, the map doesn't need to know about its entries.
