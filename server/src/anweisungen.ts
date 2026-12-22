// Prepared statements are kept and reused. The code calls `db.prepare(sql)`
// inline nearly everywhere, and compiling the SQL again on every request cost
// about as much as running it.
//
// Safe because every statement here is read to the end by get/all/run before
// anything else can use it. Do not call pluck()/raw()/iterate()/bind() on a
// statement: those change it for everyone who prepares the same SQL.
//
// Imports nothing that opens a database (sicherungsprobe.ts, see CLAUDE.md).
import type { Database, Statement } from 'better-sqlite3';

// Queries with a variable number of placeholders make new texts; start over
// before that grows without bound.
const MAX = 3000;

export function merkeAnweisungen(db: Database, max = MAX): void {
  const gemerkt = new Map<string, Statement>();
  const prepare = db.prepare.bind(db) as (sql: string) => Statement;
  const exec = db.exec.bind(db);
  db.prepare = ((sql: string) => {
    let anweisung = gemerkt.get(sql);
    if (!anweisung) {
      anweisung = prepare(sql);
      if (gemerkt.size >= max) gemerkt.clear();
      gemerkt.set(sql, anweisung);
    }
    return anweisung;
  }) as Database['prepare'];
  // Schema changes go through exec(): start over, so no statement outlives them.
  db.exec = (sql: string) => {
    gemerkt.clear();
    return exec(sql);
  };
}
