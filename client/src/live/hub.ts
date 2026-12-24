// The browser tab's one live connection (/ws/live, see shared/src/liveThemen.ts).
// Pages don't use this directly but useLive/useGeteilt next door.
//
// This is the ONLY place that deals with staying up to date: reconnecting,
// catching up after a gap, waking from sleep, tabs in the background. A page
// that listens for `focus` or polls on a timer is doing this file's job.
import type { LiveAnfrage, LiveMeldung, LiveThema } from '@shared/liveThemen';

export interface Hoerer {
  fn: () => void;
  /** Hasn't fetched yet (see themenBereit): nothing to catch up on. */
  wartet?: boolean;
}

/** Several changes in a row (the GM revealing three texts) lead to one refetch. */
const SAMMELN_MS = 150;

const hoerer = new Map<LiveThema, Set<Hoerer>>();
/** Topics the server has answered on the current connection. */
const beantwortet = new Set<LiveThema>();
let wartende: { themen: readonly LiveThema[]; fertig: () => void }[] = [];
const faellig = new Set<Hoerer>();
let sammelTimer: number | undefined;

let ws: WebSocket | null = null;
let versuche = 0;
let verbindeTimer: number | undefined;
let pongTimer: number | undefined;
let schlussTimer: number | undefined;

const sende = (m: LiveAnfrage) => {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
};

function benachrichtige(thema: LiveThema): void {
  for (const h of hoerer.get(thema) ?? []) if (!h.wartet) faellig.add(h);
  plane();
}

// A tab nobody looks at waits: it catches up once, when it is shown again.
function plane(): void {
  if (faellig.size === 0 || document.visibilityState !== 'visible') return;
  window.clearTimeout(sammelTimer);
  sammelTimer = window.setTimeout(() => {
    const jetzt = [...faellig];
    faellig.clear();
    for (const h of jetzt) h.fn();
  }, SAMMELN_MS);
}

function verbinde(): void {
  window.clearTimeout(verbindeTimer);
  if (ws || hoerer.size === 0) return;
  const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/live`);
  ws = s;
  s.onopen = () => {
    versuche = 0;
    sende({ abo: [...hoerer.keys()] });
  };
  s.onmessage = (ev) => {
    let m: LiveMeldung;
    try {
      m = JSON.parse(String(ev.data)) as LiveMeldung;
    } catch {
      return;
    }
    if (m.t === 'pong') return window.clearTimeout(pongTimer);
    // „bereit" counts as a change too: something may have happened between the
    // page's fetch and now (a reconnect, a slow connection).
    const erste = !beantwortet.has(m.thema);
    if (m.t !== 'neu') beantwortet.add(m.thema);
    if (m.t !== 'weg' || !erste) benachrichtige(m.thema);
    wartende = wartende.filter((w) => {
      if (!w.themen.every((t) => beantwortet.has(t))) return true;
      w.fertig();
      return false;
    });
  };
  s.onclose = () => {
    if (ws !== s) return;
    ws = null;
    beantwortet.clear();
    window.clearTimeout(pongTimer);
    if (hoerer.size === 0) return;
    // Up to 30 s apart, spread out so that a server restart doesn't bring
    // every tab back in the same moment. The page works on without it.
    versuche++;
    verbindeTimer = window.setTimeout(verbinde, Math.min(30_000, 1000 * 2 ** Math.min(versuche - 1, 5)) * (0.7 + Math.random() * 0.6));
  };
}

/** Drops a connection that may be dead and connects again right away. */
function neuVerbinden(): void {
  const alt = ws;
  ws = null;
  beantwortet.clear();
  alt?.close();
  versuche = 0;
  verbinde();
}

// After sleep or a network change a socket can look open and be dead for
// minutes. Ask; no answer means reconnect, and reconnecting catches up.
function pruefe(): void {
  if (hoerer.size === 0) return;
  if (ws?.readyState === WebSocket.CONNECTING) return;
  if (ws?.readyState !== WebSocket.OPEN) return neuVerbinden();
  window.clearTimeout(pongTimer);
  sende({ ping: 1 });
  pongTimer = window.setTimeout(neuVerbinden, 3000);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  pruefe();
  plane();
});
window.addEventListener('online', pruefe);
// A window left open on a second screen sees neither event, and a connection
// that dies silently looks open. The traffic also keeps proxies from closing it.
window.setInterval(() => {
  if (document.visibilityState === 'visible' && ws?.readyState === WebSocket.OPEN) pruefe();
}, 30_000);

/** Calls `h.fn` whenever one of the topics may have changed. Returns the unsubscribe function. */
export function abonniere(themen: readonly LiveThema[], h: Hoerer): () => void {
  window.clearTimeout(schlussTimer);
  const neu = themen.filter((t) => !hoerer.has(t));
  for (const t of themen) {
    const s = hoerer.get(t) ?? new Set();
    hoerer.set(t, s.add(h));
  }
  if (ws) {
    if (neu.length > 0) sende({ abo: neu });
  } else verbinde();
  return () => {
    faellig.delete(h);
    const ab = themen.filter((t) => {
      const s = hoerer.get(t);
      s?.delete(h);
      if (!s || s.size > 0) return false;
      hoerer.delete(t);
      beantwortet.delete(t);
      return true;
    });
    if (ab.length > 0) sende({ ab });
    // Logged out: nobody listens any more. Between two pages it stays open.
    if (hoerer.size === 0) schlussTimer = window.setTimeout(() => hoerer.size === 0 && ws?.close(), 1000);
  };
}

/** Resolves once the topics are live, or after a moment without an answer (the page must load either way). */
export function themenBereit(themen: readonly LiveThema[], hoechstensMs = 400): Promise<void> {
  if (themen.every((t) => beantwortet.has(t))) return Promise.resolve();
  return new Promise((fertig) => {
    const w = { themen, fertig };
    wartende.push(w);
    window.setTimeout(() => {
      wartende = wartende.filter((x) => x !== w);
      fertig();
    }, hoechstensMs);
  });
}
