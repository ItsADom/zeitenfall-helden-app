// Calendar live updates: a small WebSocket channel per group,
// /ws/kalender/<gruppeId>, like the world map's (weltkarte/live.ts) and for
// the same reasons: opening the calendar must not join a chat room, and the
// group shown may differ from the table a player sits at.
//
// The channel sends no content, only "this group's calendar changed,
// refetch". A change that only the GM can see (a private entry) pings only
// GM sockets, so players cannot even learn WHEN the GM writes private notes.
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { KalenderLiveNachricht } from 'shared';
import { getSessionToken, userForToken } from '../auth.js';
import { db } from '../db.js';

interface Abo {
  userId: number;
  isGm: boolean;
}

const wss = new WebSocketServer({ noServer: true });
const abos = new Map<number, Map<WebSocket, Abo>>();

function darfSehen(abo: Abo, gruppeId: number): boolean {
  if (!db.prepare('SELECT 1 FROM groups WHERE id = ? AND is_temp = 0').get(gruppeId)) return false;
  return abo.isGm || !!db.prepare('SELECT 1 FROM characters WHERE owner_user_id = ? AND group_id = ?').get(abo.userId, gruppeId);
}

/** Handles an upgrade for /ws/kalender/...; returns false if the path isn't ours. */
export function kalenderUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, url: URL): boolean {
  const match = /^\/ws\/kalender\/(\d{1,10})$/.exec(url.pathname);
  if (!match) return false;
  const token = getSessionToken(req as unknown as Parameters<typeof getSessionToken>[0]);
  const user = token ? userForToken(token) : null;
  const gruppeId = Number(match[1]);
  const abo: Abo | null = user ? { userId: user.id, isGm: user.isGm } : null;
  if (!abo || !darfSehen(abo, gruppeId)) {
    // 401 for everything: no hint whether the group exists.
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return true;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    let gruppe = abos.get(gruppeId);
    if (!gruppe) abos.set(gruppeId, (gruppe = new Map()));
    gruppe.set(ws, abo);
    let lebt = true;
    ws.on('pong', () => (lebt = true));
    const herzschlag = setInterval(() => {
      if (!lebt) return void ws.terminate();
      lebt = false;
      ws.ping();
    }, 30_000);
    ws.on('close', () => {
      clearInterval(herzschlag);
      gruppe.delete(ws);
      if (gruppe.size === 0) abos.delete(gruppeId);
    });
    // One-way channel; anything a client sends is ignored.
    ws.on('message', () => {});
  });
  return true;
}

/** Tells everyone looking at this group's calendar to refetch; `nurGm` for changes only the GM sees. */
export function meldeKalenderAenderung(gruppeId: number, nurGm = false): void {
  const gruppe = abos.get(gruppeId);
  if (!gruppe) return;
  const text = JSON.stringify({ type: 'kalender.geaendert', gruppeId } satisfies KalenderLiveNachricht);
  for (const [ws, abo] of gruppe) {
    if (nurGm && !abo.isGm) continue;
    // Re-check: the character may have left the group since the socket opened.
    if (!abo.isGm && !darfSehen(abo, gruppeId)) {
      ws.close(4403, 'Kein Zugriff');
      continue;
    }
    if (ws.readyState === ws.OPEN) ws.send(text);
  }
}

/** For the global weekday anchor: every open calendar refetches. */
export function meldeAllenKalendern(): void {
  for (const gruppeId of [...abos.keys()]) meldeKalenderAenderung(gruppeId);
}
