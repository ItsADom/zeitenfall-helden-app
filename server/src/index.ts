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
import './seed.js';
import { datenNachziehen } from './nachziehen.js';

// Re-derive what the stored data implies (namespaces, houses, old tabs, search
// index, system pages). Shared with the restore drill (sicherungsprobe.ts), so
// a drill runs exactly what a boot runs.
datenNachziehen();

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
