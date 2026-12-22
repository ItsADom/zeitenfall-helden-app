// The live channel's server side: one WebSocket per browser tab (/ws/live) and
// topics to subscribe to (shared/src/liveThemen.ts). Used by the whole app
// except the group rooms in ws.ts, which carry dice, chat, the table and
// presence ("X joined"): looking at a page must not enter anybody into a room.
//
// Nothing but "topic X changed" is ever sent. Who may subscribe is decided by
// the module owning the topic (registriereThema), checked again on every
// message: a character may have left the group since, a role been taken away.
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { zerlegeThema } from 'shared';
import type { LiveAnfrage, LiveMeldung, LiveThema } from 'shared';
import { mayEnter } from '../accessGate.js';
import { getSessionToken, userForToken, type SessionUser } from '../auth.js';

/**
 * May this user listen to this topic? `null` = no; anything else is passed to
 * the filter of `melde` (e.g. as which group the map is being looked at).
 */
type Pruefung<K> = (user: SessionUser, id: number, zusatz: number | null) => K | null;

const pruefungen = new Map<string, Pruefung<unknown>>();
export function registriereThema<K>(art: string, pruefung: Pruefung<K>): void {
  pruefungen.set(art, pruefung);
}

const MAX_THEMEN = 60;
const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
/** Socket -> session token and its topics. */
const sockets = new Map<WebSocket, { token: string; themen: Set<LiveThema> }>();

const sende = (ws: WebSocket, m: LiveMeldung) => {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
};

function userFuer(token: string): SessionUser | null {
  const user = userForToken(token);
  return user && mayEnter(user) ? user : null;
}

function pruefe(user: SessionUser, thema: LiveThema): unknown {
  const t = zerlegeThema(thema);
  return (t && pruefungen.get(t.art)?.(user, t.id, t.zusatz)) ?? null;
}

/** Handles an upgrade for /ws/live; returns false if the path isn't ours. */
export function liveUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, url: URL): boolean {
  if (url.pathname !== '/ws/live') return false;
  const token = getSessionToken(req as unknown as Parameters<typeof getSessionToken>[0]);
  if (!token || !userFuer(token)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return true;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const abo = { token, themen: new Set<LiveThema>() };
    sockets.set(ws, abo);
    let lebt = true;
    ws.on('pong', () => (lebt = true));
    const herzschlag = setInterval(() => {
      if (!lebt) return void ws.terminate();
      lebt = false;
      ws.ping();
    }, 30_000);
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearInterval(herzschlag);
      sockets.delete(ws);
    });
    ws.on('message', (data) => {
      let m: LiveAnfrage | null;
      try {
        m = JSON.parse(String(data)) as LiveAnfrage | null;
      } catch {
        return;
      }
      if (m?.ping) sende(ws, { t: 'pong' });
      if (Array.isArray(m?.ab)) for (const thema of m.ab) abo.themen.delete(thema);
      if (!Array.isArray(m?.abo)) return;
      const user = userFuer(token);
      if (!user) return void ws.close(4401, 'Abgemeldet');
      for (const thema of m.abo) {
        if (abo.themen.size < MAX_THEMEN && pruefe(user, thema) !== null) {
          abo.themen.add(thema);
          sende(ws, { t: 'bereit', thema });
        } else sende(ws, { t: 'weg', thema: String(thema) });
      }
    });
  });
  return true;
}

/**
 * Announces a change to everyone subscribed to `art:id` (whatever their third
 * part). `filter` narrows it to viewers whose view may have changed.
 */
export function melde<K = unknown>(art: string, id: number | 'alle' = 0, filter?: (kontext: K, user: SessionUser) => boolean): void {
  for (const [ws, abo] of sockets) {
    for (const thema of abo.themen) {
      const t = zerlegeThema(thema);
      if (!t || t.art !== art || (id !== 'alle' && t.id !== id)) continue;
      const user = userFuer(abo.token);
      if (!user) {
        ws.close(4401, 'Abgemeldet');
        break;
      }
      const kontext = pruefe(user, thema);
      if (kontext === null) {
        abo.themen.delete(thema);
        sende(ws, { t: 'weg', thema });
      } else if (!filter || filter(kontext as K, user)) sende(ws, { t: 'neu', thema });
    }
  }
}

/** Re-checks every subscription to this kind of topic, e.g. after maps moved out of sight. */
export function pruefeThemen(art: string): void {
  melde(art, 'alle', () => false);
}
