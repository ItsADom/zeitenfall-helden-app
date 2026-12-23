// In-game calendar schema. See docs/concepts/calendar.md and shared/src/kalender.ts.
//
// Imported in index.ts after db.js (and after the world map schema, which
// kalender_eintraege.ort_id refers to). Columns added later are at the end.
//
// Only fixed groups have a calendar; event groups and the meeting hub are
// "outside time". A group can only be deleted once it has no characters left,
// and its diary goes with it (CASCADE), like its chat feed does.
//
// Days are day numbers (shared/src/kalender.ts: jahr * 365 + tagImJahr).
import { db } from '../db.js';

db.exec(`
  -- One row (id = 1): settings shared by every group. The week runs on
  -- world-wide, so which day is a Montag is decided once.
  CREATE TABLE IF NOT EXISTS kalender_einstellungen (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    montag_tag INTEGER NOT NULL DEFAULT 0
  );
  INSERT OR IGNORE INTO kalender_einstellungen (id, montag_tag) VALUES (1, 0);

  CREATE TABLE IF NOT EXISTS kalender_gruppen (
    group_id INTEGER PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
    -- NULL until the GM sets a first date.
    heute INTEGER,
    -- How this group counts years: shown name and offset onto the internal year.
    jahr_name TEXT NOT NULL DEFAULT 'BF',
    jahr_versatz INTEGER NOT NULL DEFAULT 0,
    -- 12 month subtitles, Januar first; '' = none.
    untertitel_json TEXT NOT NULL DEFAULT '[]',
    -- Weather rotation: character ids in order (see wetterReihenfolge).
    wetter_reihenfolge_json TEXT NOT NULL DEFAULT '[]',
    -- Whose turn it is today. Kept here (not only on the day row) so a jump
    -- backwards, which leaves the rotation alone, still knows where it stands.
    wettermacher_id INTEGER REFERENCES characters(id) ON DELETE SET NULL
  );

  -- A day that has had a Wettermacher. Created when the day becomes "today"
  -- through „Neuer Tag" or a jump forwards.
  CREATE TABLE IF NOT EXISTS kalender_tage (
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    tag INTEGER NOT NULL,
    wettermacher_id INTEGER REFERENCES characters(id) ON DELETE SET NULL,
    -- Name at the time, so the day still names them if the character is gone.
    wettermacher_name TEXT,
    wurf INTEGER,
    -- Second d20 after a 1 or a 20: only noted, never a confirmation.
    zweiter INTEGER,
    gewuerfelt_von TEXT,
    gewuerfelt_am TEXT,
    PRIMARY KEY (group_id, tag)
  );

  CREATE TABLE IF NOT EXISTS kalender_eintraege (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    tag INTEGER NOT NULL,
    autor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    -- Name at the time of writing: survives the account.
    autor_name TEXT NOT NULL,
    text TEXT NOT NULL,
    -- Optional time of day, 'HH:MM'. NULL = none given.
    uhrzeit TEXT,
    -- GM entry visible only to the GM. Never sent to players.
    privat INTEGER NOT NULL DEFAULT 0,
    -- Map places are soft-deleted; readers check geloescht_at themselves.
    ort_id INTEGER REFERENCES map_places(id) ON DELETE SET NULL,
    geloescht_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_kalender_eintraege_gruppe ON kalender_eintraege(group_id, tag);

  -- Notes appended to an entry by other group members. Own rows, so nobody
  -- ever rewrites somebody else's entry text.
  CREATE TABLE IF NOT EXISTS kalender_notizen (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    eintrag_id INTEGER NOT NULL REFERENCES kalender_eintraege(id) ON DELETE CASCADE,
    autor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    autor_name TEXT NOT NULL,
    text TEXT NOT NULL,
    geloescht_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_kalender_notizen_eintrag ON kalender_notizen(eintrag_id);

  -- Journeys: spans of travel days, shown as bands in the month view. The
  -- drawn route is deliberately not stored: its points could give away places
  -- the group does not know.
  CREATE TABLE IF NOT EXISTS kalender_reisen (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    start_tag INTEGER NOT NULL,
    tage INTEGER NOT NULL,
    name TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    -- GM journey visible only to the GM. Never sent to players.
    privat INTEGER NOT NULL DEFAULT 0,
    autor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    autor_name TEXT NOT NULL,
    geloescht_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_kalender_reisen_gruppe ON kalender_reisen(group_id, start_tag);
`);

// Added after the first build. NULL (no time given) is right for every older entry.
{
  const spalten = new Set((db.prepare('PRAGMA table_info(kalender_eintraege)').all() as { name: string }[]).map((c) => c.name));
  if (!spalten.has('uhrzeit')) db.exec('ALTER TABLE kalender_eintraege ADD COLUMN uhrzeit TEXT');
}
