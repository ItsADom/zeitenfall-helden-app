// Starts the app on the showcase database (see seedShowcase.ts). Fixed files,
// no Discord mirror, no deploy button, backups outside the data folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const daten = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const DB = path.join(daten, 'showcase.db');
if (!fs.existsSync(DB)) {
  console.error('✗ Noch keine Showcase-Datenbank. Zuerst „npm run seed:showcase -w server" ausführen.');
  process.exit(1);
}
Object.assign(process.env, {
  HELDEN_DB: DB,
  HELDEN_ASSETS_DB: path.join(daten, 'showcase-assets.db'),
  BACKUP_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'showcase-')),
  PORT: process.env.PORT ?? '3055',
  DISCORD_CHANGELOG_WEBHOOK: '',
  HELDEN_DEPLOY_DIR: '',
  HELDEN_NEUIGKEITEN_ENTWURF: '1', // the "What's new" panel, also before its release
});
await import('./index.js');
