// World map live updates: its own small WebSocket channel,
// /ws/weltkarte/<mapId>?gruppe=<id>, separate from the group rooms in ws.ts.
// Those rooms carry dice, chat and presence ("X joined"); opening the map
// must not announce anybody or subscribe them to a table's feed, and the
// group a player LOOKS AT on the map may differ from the table they sit at.
//
// The channel only ever sends "map N changed, refetch" — no content. And it
// sends it only to viewers whose view may actually have changed
// (betroffeneGruppen/mussNachladen in shared), so a group can't even learn
// WHEN the GM works on another group's secrets.
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { karteSichtbar, mussNachladen } from 'shared';
import type { BetroffeneGruppen, KartenBetrachter, WeltkarteLiveNachricht } from 'shared';
import { getSessionToken, userForToken } from '../auth.js';
import { ladeKarte, ladeKartenBaum } from './daten.js';
import { betrachterFuer, gruppeAusAnfrage } from './zugriff.js';

interface Abo {
  userId: number;
  isGm: boolean;
  gruppe: number | null;
  betrachter: KartenBetrachter;
}

const wss = new WebSocketServer({ noServer: true });
const abos = new Map<number, Map<WebSocket, Abo>>();

/** Handles an upgrade for /ws/weltkarte/...; returns false if the path isn't ours. */
export function weltkarteUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, url: URL): boolean {
  const match = /^\/ws\/weltkarte\/(\d{1,10})$/.exec(url.pathname);
  if (!match) return false;
  const ablehnen = () => {
    // 401 for everything, like the group sockets: no hint whether the map
    // or the group exists.
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
  };
  const token = getSessionToken(req as unknown as Parameters<typeof getSessionToken>[0]);
  const user = token ? userForToken(token) : null;
  const mapId = Number(match[1]);
  const gruppe = gruppeAusAnfrage(url.searchParams.get('gruppe') ?? undefined);
  const betrachter = user ? betrachterFuer(user, gruppe) : null;
  if (!user || !betrachter || !ladeKarte(mapId) || !karteSichtbar(mapId, ladeKartenBaum(), betrachter)) {
    ablehnen();
    return true;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    let karte = abos.get(mapId);
    if (!karte) abos.set(mapId, (karte = new Map()));
    karte.set(ws, { userId: user.id, isGm: user.isGm, gruppe, betrachter });

    let lebt = true;
    ws.on('pong', () => (lebt = true));
    const herzschlag = setInterval(() => {
      if (!lebt) return void ws.terminate();
      lebt = false;
      ws.ping();
    }, 30_000);
    ws.on('close', () => {
      clearInterval(herzschlag);
      karte.delete(ws);
      if (karte.size === 0) abos.delete(mapId);
    });
    // The channel is one-way; anything a client sends is ignored.
    ws.on('message', () => {});
  });
  return true;
}

/** Tells every viewer of `mapId` whose view may have changed to refetch. */
export function meldeKartenAenderung(mapId: number, betroffen: BetroffeneGruppen): void {
  const karte = abos.get(mapId);
  if (!karte) return;
  const nachricht: WeltkarteLiveNachricht = { type: 'weltkarte.geaendert', mapId };
  const text = JSON.stringify(nachricht);
  let baum: ReturnType<typeof ladeKartenBaum> | null = null;
  for (const [ws, abo] of karte) {
    if (!mussNachladen(betroffen, abo.betrachter)) continue;
    // Re-check: a character may have left the group since the socket opened,
    // or the map may have been hidden (phase 2: its place, a draft flag).
    baum ??= ladeKartenBaum();
    if (!darfNochZuhoeren(abo, mapId, baum)) {
      ws.close(4403, 'Kein Zugriff');
      continue;
    }
    if (ws.readyState === ws.OPEN) ws.send(text);
  }
}

function darfNochZuhoeren(abo: Abo, mapId: number, baum: ReturnType<typeof ladeKartenBaum>): boolean {
  return !!betrachterFuer({ id: abo.userId, isGm: abo.isGm }, abo.gruppe) && karteSichtbar(mapId, baum, abo.betrachter);
}

/**
 * Closes every subscription whose map its viewer may no longer see. Called
 * after any change to a place: a place decides the sub-maps hanging on it,
 * whose channels are other ones than the place's own map. Content-free like
 * the pings; the client learns nothing but "no longer".
 */
export function pruefeAbos(): void {
  if (abos.size === 0) return;
  const baum = ladeKartenBaum();
  for (const [mapId, karte] of abos) {
    for (const [ws, abo] of karte) {
      if (!darfNochZuhoeren(abo, mapId, baum)) ws.close(4403, 'Kein Zugriff');
    }
  }
}
