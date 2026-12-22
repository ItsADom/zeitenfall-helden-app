// How every page loads, refreshes and saves data that others can change too.
//
//   useGeteilt  loads it, keeps it up to date and saves edits part by part;
//               incoming changes are merged with unsaved ones
//               (shared/src/geteilterStand.ts)
//   useLive     only calls back on a change, for pages with their own loading
//
// Topics: shared/src/liveThemen.ts. Which writes announce what:
// server/src/live/themen.ts.
import { useEffect, useMemo, useReducer, useRef } from 'react';
import { GeteilterStand, type SpeicherStatus, type Teil } from '@shared/geteilterStand';
import type { LiveThema } from '@shared/liveThemen';
import { ApiError } from '../api';
import { abonniere, themenBereit, type Hoerer } from './hub';

export type { Teil };

/** Calls `fn` when one of the topics may have changed. */
export function useLive(themen: readonly LiveThema[], fn: () => void): void {
  const cb = useRef(fn);
  cb.current = fn;
  const key = themen.join('|');
  useEffect(() => (key === '' ? undefined : abonniere(key.split('|'), { fn: () => cb.current() })), [key]);
}

export interface Geteilt<T> {
  /** What to show; null while loading, after an error, or without a key. */
  daten: T | null;
  fehler: string;
  status: SpeicherStatus;
  /** Fetches now; resolves when the answer is in. For after a request of its own (rename, new tab). */
  nachladen: () => Promise<void>;
  /** Changes a part and saves it shortly after. */
  setze: <P>(teil: Teil<T, P>, wert: P) => void;
  /** Takes over a part from the answer to a request of its own. */
  uebernimm: <P>(teil: Pick<Teil<T, P>, 'lese' | 'schreibe'>, wert: P) => void;
  /** Saves everything open right away. */
  sichern: () => Promise<void>;
}

const abgelehnt = (e: unknown) => e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;

export function useGeteilt<T>({
  schluessel,
  themen,
  laden,
  kennung,
}: {
  /** What this data is of (e.g. `char:51`); data of another key is never shown. null = nothing to load. */
  schluessel: string | null;
  themen: readonly LiveThema[];
  laden: () => Promise<T>;
  /** See StandOptionen.kennung. */
  kennung?: (daten: T) => unknown;
}): Geteilt<T> {
  const [, zeichne] = useReducer((n: number) => n + 1, 0);
  const akt = useRef<{ schluessel: string; stand: GeteilterStand<T> } | null>(null);
  const themenKey = themen.join('|');

  useEffect(() => {
    if (schluessel === null) return;
    const liste = themenKey === '' ? [] : themenKey.split('|');
    const stand: GeteilterStand<T> = new GeteilterStand<T>({
      laden, // of the render that set this key, so it always matches it
      kennung,
      beiAenderung: () => akt.current?.stand === stand && zeichne(),
      endgueltig: abgelehnt,
      // 400: what the address names no longer exists (a deleted form).
      zugriffWeg: (e) => e instanceof ApiError && [400, 403, 404].includes(e.status),
    });
    akt.current = { schluessel, stand };
    let zu = false;
    const hoerer: Hoerer = { fn: () => void stand.laden(), wartet: true };
    const abmelden = abonniere(liste, hoerer);
    void themenBereit(liste).then(() => {
      if (zu) return;
      hoerer.wartet = false;
      void stand.laden();
    });
    // The tab may be about to close: don't wait for the pause.
    const verdeckt = () => document.visibilityState === 'hidden' && void stand.sichern();
    document.addEventListener('visibilitychange', verdeckt);
    return () => {
      zu = true;
      abmelden();
      document.removeEventListener('visibilitychange', verdeckt);
      stand.beenden(); // saves what is still open
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schluessel, themenKey]);

  const stand = akt.current && akt.current.schluessel === schluessel ? akt.current.stand : null;
  const daten = stand?.daten ?? null;
  // What the handlers of this render compute their new values from.
  const gezeigt = useRef<T | null>(null);
  gezeigt.current = daten;

  const aktionen = useMemo(
    () => ({
      nachladen: () => akt.current?.stand.laden() ?? Promise.resolve(),
      setze: <P>(teil: Teil<T, P>, wert: P) => akt.current?.stand.setze(teil, wert, gezeigt.current),
      uebernimm: <P>(teil: Pick<Teil<T, P>, 'lese' | 'schreibe'>, wert: P) => akt.current?.stand.uebernimm(teil, wert),
      sichern: () => akt.current?.stand.sichern() ?? Promise.resolve(),
    }),
    [],
  );
  const e = stand?.fehler;
  return { daten, fehler: e == null ? '' : e instanceof Error ? e.message : 'Fehler', status: stand?.status ?? RUHIG, ...aktionen };
}
const RUHIG: SpeicherStatus = { art: 'ruhig' };

export function statusText(s: SpeicherStatus): string {
  return s.art === 'laeuft' ? 'Speichere…'
    : s.art === 'gespeichert' ? `Gespeichert (${s.um.toLocaleTimeString()})`
    : s.art === 'fehler' ? `Fehler beim Speichern: ${s.text}`
    : '';
}
