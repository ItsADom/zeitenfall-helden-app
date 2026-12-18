import http from 'node:http';
import { cleanupSessions } from './auth.js';
import { createApp } from './app.js';
import { startBackupSchedule } from './backup.js';
import { startAssetSweep } from './assets/sweep.js';
import { migrierePortraits } from './assets/portraits.js';
import { mirrorChangelog } from './discord.js';
import { attachWsServer } from './ws.js';
import { seedWikiDemo } from './seedWikiDemo.js';
// db.js and every schema after it, in boot order (shared with the tests).
import './schema.js';
import { namensraeumeNachziehen } from './wiki/seiten.js';
import { indexNachziehen } from './wiki/suche.js';
import { seedSystemSeiten } from './wiki/seedSystemSeiten.js';
import './seed.js';
import { haeuserNachziehen, vorteileAltReiterNachziehen, zauberAltReiterNachziehen } from './characterData.js';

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

// Suchindex nachziehen, falls er hinter den Seiten hängt — nach einer
// Wiederherstellung aus einer Sicherung von vor dem Wiki etwa, oder nach einem
// Rücksprung auf eine ältere Version. Kostet eine Zählabfrage, wenn alles passt.
indexNachziehen();

// Zwei Systemseiten ("Würfeln", "Wiki-Hilfe"), die es immer geben soll —
// anders als seedWikiDemo.ts läuft das auch in Produktion, bei jedem Start.
// Idempotent (erkannt am Titel) und ohne Wirkung, solange noch kein
// Spielleiter-Konto existiert; der nächste Neustart holt das nach.
seedSystemSeiten();

// Porträts nach helden-assets.db kopieren, damit dort wirklich ALLE Bilder
// liegen. Kopiert, nicht verschoben: char_portraits bleibt als Rückfallebene
// stehen, bis eine Ausgabe ohne Rücksprung vergangen ist.
migrierePortraits();

// Demo-Inhalte für eine Wegwerf-Instanz: SEED_WIKI_DEMO=1 füllt ein leeres Wiki
// bei jedem Start mit der Beispielwelt. Bewusst eine eigene Variable statt
// NODE_ENV — sonst bekäme jeder, der lokal `npm run dev:server` startet, die
// Demo-Seiten ungefragt in seine eigene Datenbank. Steht nach migrierePortraits,
// damit die Bilder-Datenbank offen ist, bevor der Seed Bilder anlegt.
//
// Der Seed überspringt, was es schon gibt; ein Neustart kostet also nur eine
// Handvoll Titelabfragen. Gekapselt, weil ein Fehlschlag den Dienst nicht
// beenden darf — `Restart=always` machte daraus eine Schleife.
if (process.env.SEED_WIKI_DEMO === '1') {
  try {
    seedWikiDemo();
  } catch (err) {
    console.error('[seed:wiki] Demo-Seed übersprungen:', err instanceof Error ? err.message : err);
  }
}

// Abgelaufene Sitzungen beim Start und danach täglich aufräumen
cleanupSessions();
setInterval(cleanupSessions, 24 * 60 * 60 * 1000).unref();

// Sicherungen: helden.db täglich, helden-assets.db wöchentlich
startBackupSchedule();
// Verwaiste Bilder aufräumen — SQLite kann nicht über Dateigrenzen kaskadieren
startAssetSweep();

// Neue Changelog-Einträge nach Discord spiegeln (nur wenn ein Webhook gesetzt
// ist). Bewusst nicht blockierend: der Server startet auch, wenn Discord klemmt.
mirrorChangelog().catch((err) => console.error('[discord] Changelog-Spiegel fehlgeschlagen:', err));

// The HTTP app itself (middleware, API, built client) lives in app.ts, so the
// tests can build it without this file's boot work and listen().
const app = createApp();

const server = http.createServer(app);
attachWsServer(server);

const port = Number(process.env.PORT ?? 3001);
// '::' keeps today's behaviour exactly: dual-stack, all interfaces. Set
// HOST=127.0.0.1 per instance so nothing can reach the app past nginx, which
// would skip the login rate limit and the real-IP handling.
const host = process.env.HOST ?? '::';
server.listen(port, host, () => {
  console.log(`Helden-App Server läuft auf http://localhost:${port}`);
});
