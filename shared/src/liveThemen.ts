// The live channel (/ws/live): one socket per browser tab for the whole app.
// A page subscribes to topics; the server answers with "topic X changed" and
// nothing else. Content always comes over REST, where access rules and hidden
// values are applied. Server: server/src/live/, client: client/src/live/.

/** `art`, `art:id` or `art:id:zusatz`, e.g. `charakter:51`, `karte:3:12`. */
export type LiveThema = string;

export interface LiveAnfrage {
  abo?: LiveThema[];
  ab?: LiveThema[];
  ping?: 1;
}

export type LiveMeldung =
  /** Subscribed; every change from now on is announced. */
  | { t: 'bereit'; thema: LiveThema }
  /** Something behind this topic changed: refetch. */
  | { t: 'neu'; thema: LiveThema }
  /** No (more) access. Refetching shows what is left, usually an error. */
  | { t: 'weg'; thema: LiveThema }
  | { t: 'pong' };

export function zerlegeThema(thema: unknown): { art: string; id: number; zusatz: number | null } | null {
  const m = typeof thema === 'string' ? /^([a-z]{2,20})(?::(\d{1,10})(?::(\d{1,10}))?)?$/.exec(thema) : null;
  return m ? { art: m[1], id: Number(m[2] ?? 0), zusatz: m[3] === undefined ? null : Number(m[3]) } : null;
}
