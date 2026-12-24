// Brings images of one former owner back out of quarantine (assets/sweep.ts).
//
//   npm run bilder:zurueck -- <helden-assets.db> <ownerType> <ownerId>
//   npm run bilder:zurueck -- <helden-assets.db> --liste
//
// Opens ONLY the image file it is given, never helden.db, so it cannot check
// whether that owner exists. Two things to know before running it:
//  - If the owner does not exist in helden.db, the next sweep simply puts the
//    images back into quarantine. Harmless, but pointless.
//  - If an owner with that id exists but is a DIFFERENT one (helden.db handed
//    the id out again, e.g. after a restore), the images land on the wrong
//    character or page. Check first which owner the id belongs to now.
// An image whose slug is in use again by now stays in quarantine (reported).
import path from 'node:path';
import Database from 'better-sqlite3';

const SPALTEN =
  'slug, owner_type, owner_id, rolle, titel, mime, bytes, breite, hoehe, pos, gm_only, data, uploader_user_id, uploader_name, created_at';

function main(): number {
  const [datei, typOderListe, idText] = process.argv.slice(2);
  if (!datei || (typOderListe !== '--liste' && (!typOderListe || !idText))) {
    console.error('Aufruf: npm run bilder:zurueck -- <helden-assets.db> <ownerType> <ownerId>');
    console.error('        npm run bilder:zurueck -- <helden-assets.db> --liste');
    return 1;
  }
  const pfad = path.resolve(process.env.INIT_CWD ?? process.cwd(), datei);
  const db = new Database(pfad, { fileMustExist: true });
  try {
    if (typOderListe === '--liste') {
      const zeilen = db
        .prepare(
          `SELECT owner_type AS typ, owner_id AS id, COUNT(*) AS n, MIN(quarantaene_seit) AS seit
           FROM assets_quarantaene GROUP BY owner_type, owner_id ORDER BY seit DESC`,
        )
        .all() as { typ: string; id: number; n: number; seit: number }[];
      if (zeilen.length === 0) console.log('Die Quarantäne ist leer.');
      for (const z of zeilen) console.log(`${z.typ} ${z.id}: ${z.n} Bild(er), seit ${new Date(z.seit).toLocaleString('de-DE')}`);
      return 0;
    }

    const ownerId = Number(idText);
    if (!Number.isInteger(ownerId)) {
      console.error(`Keine gültige Besitzer-Id: ${idText}`);
      return 1;
    }
    const kandidaten = db
      .prepare('SELECT id, slug FROM assets_quarantaene WHERE owner_type = ? AND owner_id = ?')
      .all(typOderListe, ownerId) as { id: number; slug: string }[];
    if (kandidaten.length === 0) {
      console.error(`In der Quarantäne liegt nichts von ${typOderListe} ${ownerId}.`);
      return 1;
    }
    const belegt = db.prepare('SELECT 1 FROM assets WHERE slug = ?');
    const zurueck = db.prepare(`INSERT INTO assets (${SPALTEN}) SELECT ${SPALTEN} FROM assets_quarantaene WHERE id = ?`);
    const raus = db.prepare('DELETE FROM assets_quarantaene WHERE id = ?');
    const ergebnis = db.transaction(() => {
      let n = 0;
      const blockiert: string[] = [];
      for (const k of kandidaten) {
        if (belegt.get(k.slug)) {
          blockiert.push(k.slug);
          continue;
        }
        zurueck.run(k.id);
        raus.run(k.id);
        n++;
      }
      return { n, blockiert };
    })();
    console.log(`${ergebnis.n} Bild(er) von ${typOderListe} ${ownerId} zurückgeholt.`);
    if (ergebnis.blockiert.length > 0) {
      console.warn(`In Quarantäne geblieben, weil der Name inzwischen vergeben ist: ${ergebnis.blockiert.join(', ')}`);
    }
    return 0;
  } finally {
    db.close();
  }
}

process.exit(main());
