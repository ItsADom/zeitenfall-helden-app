// Guard: the changelog's texts never reach the client's script, which anyone
// can download without logging in. They include the drafts of unreleased
// entries. The client gets the released ones from GET /api/changelog.
//
// Reads the sources from disk, like clientKnoepfe.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { veroeffentlichteEintraege } from '../src/changelog.js';

const lies = (dir: string) =>
  (readdirSync(dir, { recursive: true }) as string[]).filter((n) => /\.tsx?$/.test(n)).map((n) => ({ n, text: readFileSync(join(dir, n), 'utf8') }));
const IMPORT = /from\s+'[^']*\/changelog(\.js)?'|import\('[^']*\/changelog(\.js)?'\)/;

describe('changelog drafts', () => {
  it('no client file imports the texts', () => {
    const client = lies(join(__dirname, '..', '..', 'client', 'src'));
    expect(client.length).toBeGreaterThan(50);
    // '../changelog' is the client's own hook, '@shared/…' or 'shared/…' the texts.
    expect(client.filter(({ text }) => /'@?shared\/(src\/)?changelog(\.js)?'/.test(text)).map(({ n }) => n)).toEqual([]);
  });
  it('no shared module passes them on', () => {
    expect(lies(join(__dirname, '..', 'src')).filter(({ text }) => IMPORT.test(text)).map(({ n }) => n)).toEqual([]);
  });
  it('an entry without a version is not released', () => {
    const e = { date: '2026-01-01', title: 'x' };
    expect(veroeffentlichteEintraege([e, { ...e, version: '0.1' }])).toEqual([{ ...e, version: '0.1' }]);
  });
});
