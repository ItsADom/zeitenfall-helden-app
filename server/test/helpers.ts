// Shared test harness: a fresh in-memory database per test file (see
// vitest.config.ts), helpers to create users/groups/characters directly in it,
// and the real Express app on a random local port for route tests.
import type { AddressInfo } from 'node:net';
import http from 'node:http';
import '../src/schema.js';
import { createApp } from '../src/app.js';
import { createSession, hashPassword } from '../src/auth.js';
import { db, initCharacterRows } from '../src/db.js';
import { instantiateStandardSections } from '../src/characterData.js';

export { db };

let zaehler = 0;
const eindeutig = (praefix: string) => `${praefix}${++zaehler}`;

export interface TestUser {
  id: number;
  username: string;
  password: string;
  /** Session token, ready for the `helden_session` cookie. */
  token: string;
}

export function createUser(opts: { gm?: boolean; admin?: boolean; name?: string; password?: string } = {}): TestUser {
  const username = opts.name ?? eindeutig('nutzer');
  const password = opts.password ?? 'geheim123';
  const id = Number(
    db
      .prepare('INSERT INTO users (username, password_hash, display_name, is_gm, is_admin) VALUES (?, ?, ?, ?, ?)')
      .run(username, hashPassword(password), username, opts.gm ? 1 : 0, opts.admin ? 1 : 0).lastInsertRowid,
  );
  return { id, username, password, token: createSession(id) };
}

export function createGroup(name = eindeutig('Gruppe')): number {
  return Number(db.prepare('INSERT INTO groups (name) VALUES (?)').run(name).lastInsertRowid);
}

/** A character set up exactly like POST /characters does, optionally already in a group. */
export function createCharacter(ownerId: number, groupId: number | null = null, name = eindeutig('Held')): number {
  const id = Number(
    db.prepare('INSERT INTO characters (name, owner_user_id, group_id) VALUES (?, ?, ?)').run(name, ownerId, groupId).lastInsertRowid,
  );
  initCharacterRows(id);
  instantiateStandardSections(id);
  return id;
}

export interface TestServer {
  url: string;
  close: () => Promise<void>;
  /** fetch against the API as `user` (or anonymously), JSON in and out. */
  api: (method: string, pfad: string, user?: TestUser | null, body?: unknown) => Promise<{ status: number; body: any; text: string }>;
}

export async function startServer(): Promise<TestServer> {
  const server = http.createServer(createApp({ clientDist: null }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
    async api(method, pfad, user, body) {
      const headers: Record<string, string> = {};
      if (user) headers.cookie = `helden_session=${user.token}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const res = await fetch(url + '/api' + pfad, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }
      return { status: res.status, body: parsed, text };
    },
  };
}
