// Ordered lists that are saved as a whole (table rows, pouches, equipment
// sets). Written in place: a row that is still there keeps its id. Merging two
// people's edits (shared/src/abgleich.ts) matches rows by that id, so handing
// out new ids on every save would make everyone else's edits look like edits
// to deleted rows.
import { db } from './db.js';

type Wert = string | number | null;

/** Replaces all rows of `besitzer`; returns the row ids in order. */
export function ersetzeZeilen(
  tabelle: string,
  besitzer: Record<string, Wert>,
  zeilen: readonly { id?: unknown; werte: Record<string, Wert> }[],
): number[] {
  const besitzSpalten = Object.keys(besitzer);
  const wo = besitzSpalten.map((s) => `${s} = ?`).join(' AND ');
  const besitzWerte = Object.values(besitzer);
  return db.transaction(() => {
    const uebrig = new Set(
      (db.prepare(`SELECT id FROM ${tabelle} WHERE ${wo}`).all(...besitzWerte) as { id: number }[]).map((r) => r.id),
    );
    // A row copied with its id: the first one keeps it, the copy gets its own.
    const ziel = zeilen.map((z) => {
      const id = Number(z.id);
      return uebrig.delete(id) ? id : null;
    });
    const weg = db.prepare(`DELETE FROM ${tabelle} WHERE id = ?`);
    for (const id of uebrig) weg.run(id);
    if (zeilen.length === 0) return [];
    const spalten = Object.keys(zeilen[0].werte);
    const aendern = db.prepare(`UPDATE ${tabelle} SET pos = ?${spalten.map((s) => `, ${s} = ?`).join('')} WHERE id = ?`);
    const neu = db.prepare(
      `INSERT INTO ${tabelle} (${[...besitzSpalten, 'pos', ...spalten].join(', ')}) VALUES (${[...besitzSpalten, 'pos', ...spalten].map(() => '?').join(', ')})`,
    );
    return zeilen.map((z, pos) => {
      const werte = spalten.map((s) => z.werte[s]);
      const id = ziel[pos];
      if (id === null) return Number(neu.run(...besitzWerte, pos, ...werte).lastInsertRowid);
      aendern.run(pos, ...werte, id);
      return id;
    });
  })();
}
