// Live updates for the open map: the server's dedicated channel
// (/ws/weltkarte/<mapId>?gruppe=, server/src/weltkarte/live.ts) only ever
// says "this map changed"; we answer by refetching over REST. Several pings
// in a burst (a GM revealing three entries) collapse into one refetch.
import { useEffect, useRef } from 'react';
import type { WeltkarteLiveNachricht } from 'shared';
import type { Ansicht } from './api';

export function useLive(karteId: number | null, ansicht: Ansicht | undefined, nachladen: () => void): void {
  const cb = useRef(nachladen);
  cb.current = nachladen;

  useEffect(() => {
    if (karteId === null || ansicht === undefined) return;
    let aktiv = true;
    let ws: WebSocket | null = null;
    let wiederTimer: number | undefined;
    let sammelTimer: number | undefined;
    let versuche = 0;

    const verbinde = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const q = ansicht === null ? '' : `?gruppe=${ansicht}`;
      ws = new WebSocket(`${proto}://${location.host}/ws/weltkarte/${karteId}${q}`);
      ws.onopen = () => {
        // Anything missed while disconnected: fetch once after (re)connecting.
        if (versuche > 0) cb.current();
        versuche = 0;
      };
      ws.onmessage = (ev) => {
        let msg: WeltkarteLiveNachricht | null = null;
        try {
          msg = JSON.parse(String(ev.data)) as WeltkarteLiveNachricht;
        } catch {
          return;
        }
        if (msg?.type !== 'weltkarte.geaendert' || msg.mapId !== karteId) return;
        window.clearTimeout(sammelTimer);
        sammelTimer = window.setTimeout(() => aktiv && cb.current(), 150);
      };
      ws.onclose = (ev) => {
        if (!aktiv) return;
        // 4403: this view lost the map (a place taken back, a draft, a
        // delete). Refetch so the page shows that instead of a stale map.
        if (ev.code === 4403) cb.current();
        // Back off up to 30 s; the page keeps working without live updates.
        versuche++;
        wiederTimer = window.setTimeout(verbinde, Math.min(30_000, 1000 * 2 ** Math.min(versuche, 5)));
      };
    };
    verbinde();
    return () => {
      aktiv = false;
      window.clearTimeout(wiederTimer);
      window.clearTimeout(sammelTimer);
      ws?.close();
    };
  }, [karteId, ansicht]);
}
