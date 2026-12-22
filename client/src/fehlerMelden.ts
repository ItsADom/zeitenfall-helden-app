// Tells the server about errors in this browser (Wartung tab, server/src/clientFehler.ts).
// Must never cause an error itself, and never report in a loop.
import { ApiError } from './api';

const MAX_JE_TAB = 10;
const gemeldet = new Set<string>();

export function meldeFehler(e: unknown): void {
  try {
    // A refused or failed request is not a bug in the page.
    if (e instanceof ApiError || !(e instanceof Error)) return;
    const stack = String(e.stack ?? '');
    const schluessel = `${e.message}\n${stack}`;
    if (gemeldet.size >= MAX_JE_TAB || gemeldet.has(schluessel)) return;
    gemeldet.add(schluessel);
    // Plain fetch: apiPost would react to an expired session.
    void fetch('/api/client-fehler', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ meldung: `${e.name}: ${e.message}`.slice(0, 500), stack: stack.slice(0, 4000), pfad: location.pathname }),
    }).catch(() => {});
  } catch {
    // Reporting is a courtesy.
  }
}

/** Errors outside of rendering (a click, a timer). Only the app's own code, not browser extensions. */
export function beobachteFehler(): void {
  const eigener = (e: unknown) => {
    if (e instanceof Error && /\/(assets|src)\//.test(e.stack ?? '') && !/extension:\/\//.test(e.stack ?? '')) meldeFehler(e);
  };
  window.addEventListener('error', (ev) => eigener(ev.error));
  window.addEventListener('unhandledrejection', (ev) => eigener(ev.reason));
}
