import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { merkeAnweisungen } from '../src/anweisungen.js';

const neu = (max?: number) => {
  const db = new Database(':memory:');
  merkeAnweisungen(db, max);
  db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT)');
  return db;
};

describe('merkeAnweisungen', () => {
  it('reuses a statement and keeps its results separate per call', () => {
    const db = neu();
    const sql = 'SELECT a FROM t WHERE id = ?';
    db.prepare('INSERT INTO t (id, a) VALUES (?, ?)').run(1, 'x');
    db.prepare('INSERT INTO t (id, a) VALUES (?, ?)').run(2, 'y');
    expect(db.prepare(sql)).toBe(db.prepare(sql));
    expect(db.prepare(sql).get(1)).toEqual({ a: 'x' });
    expect(db.prepare(sql).get(2)).toEqual({ a: 'y' });
    expect(db.prepare(sql).get(3)).toBeUndefined();
  });

  it('sees a column added later', () => {
    const db = neu();
    db.prepare('INSERT INTO t (id, a) VALUES (1, ?)').run('x');
    expect(db.prepare('SELECT * FROM t').get()).toEqual({ id: 1, a: 'x' });
    db.exec("ALTER TABLE t ADD COLUMN b TEXT NOT NULL DEFAULT 'neu'");
    expect(db.prepare('SELECT * FROM t').get()).toEqual({ id: 1, a: 'x', b: 'neu' });
  });

  it('works inside transactions, after an error and a rollback', () => {
    const db = neu();
    const rein = (id: number) => db.prepare('INSERT INTO t (id) VALUES (?)').run(id);
    expect(() =>
      db.transaction(() => {
        rein(1);
        rein(1);
      })(),
    ).toThrow();
    rein(1);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t').get()).toEqual({ n: 1 });
  });

  it('stays bounded', () => {
    const db = neu(2);
    const a = db.prepare('SELECT 1');
    db.prepare('SELECT 2');
    db.prepare('SELECT 3');
    expect(db.prepare('SELECT 1')).not.toBe(a);
  });
});
