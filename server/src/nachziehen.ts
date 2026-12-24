// The re-derive passes every boot runs after the schema migrations and the
// seed (see CLAUDE.md: a derived column starts at its DEFAULT, so it is
// recomputed on every start, not once). Its own module so the restore drill
// (sicherungsprobe.ts) runs exactly the same passes as index.ts.
import { namensraeumeNachziehen } from './wiki/seiten.js';
import { indexNachziehen } from './wiki/suche.js';
import { seedSystemSeiten } from './wiki/seedSystemSeiten.js';
import { haeuserNachziehen, vorteileAltReiterNachziehen, wundenNachziehen, zauberAltReiterNachziehen } from './characterData.js';

export function datenNachziehen(): void {
  // Namensräume nachziehen, BEVOR der Index gebaut wird: eine Spalte, die einer
  // bestehenden Datenbank hinzugefügt wird, steht auf ihrem Vorgabewert und nicht
  // auf der richtigen Antwort — eine Seite, die schon vorher „Kategorie:Orte"
  // hieß, wäre sonst für immer ein gewöhnlicher Artikel.
  namensraeumeNachziehen();

  // Häuser/Räume, die nur als Text an Gegenständen stehen, als echte Zeilen
  // anlegen (jedes Haus mit stabiler id). Bei jedem Start, siehe haeuserNachziehen().
  haeuserNachziehen();

  // The old dynamic „Zauber/Fähigkeiten" tab: copy it into the ability list
  // where that list is still empty, drop it where it has no rows, otherwise keep
  // it renamed and unlocked for the player (see zauberAltReiterNachziehen).
  // Guarded: a failure here must not stop the server from starting.
  try {
    zauberAltReiterNachziehen();
  } catch (e) {
    console.error('zauberAltReiterNachziehen failed', e);
  }

  // The old dynamic „Vorteile & Nachteile" tab: its topic tables move into the
  // built-in tab's list; leftovers stay as „Vorteile (alt)" (see
  // vorteileAltReiterNachziehen). Each tab in its own transaction; guarded like
  // the pass above.
  try {
    vorteileAltReiterNachziehen();
  } catch (e) {
    console.error('vorteileAltReiterNachziehen failed', e);
  }

  // Wound counters (char_meta.small_wounds/big_wounds) are a cache of the
  // Körper list: on the first start after the tab arrived every counted wound
  // becomes an entry without a place; later it repairs a cache that drifted
  // (rollback, restore). See wundenNachziehen. Guarded like the passes above.
  try {
    wundenNachziehen();
  } catch (e) {
    console.error('wundenNachziehen failed', e);
  }

  // Suchindex nachziehen, falls er hinter den Seiten hängt — nach einer
  // Wiederherstellung aus einer Sicherung von vor dem Wiki etwa, oder nach einem
  // Rücksprung auf eine ältere Version. Kostet eine Zählabfrage, wenn alles passt.
  indexNachziehen();

  // Zwei Systemseiten ("Würfeln", "Wiki-Hilfe"), die es immer geben soll —
  // anders als seedWikiDemo.ts läuft das auch in Produktion, bei jedem Start.
  // Idempotent (erkannt am Titel) und ohne Wirkung, solange noch kein
  // Spielleiter-Konto existiert; der nächste Neustart holt das nach.
  seedSystemSeiten();
}
