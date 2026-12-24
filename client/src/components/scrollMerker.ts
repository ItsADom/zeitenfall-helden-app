import { useEffect, useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

// „Zurück" and a reload return to where the page was scrolled. The router's own
// <ScrollRestoration> doesn't fit: it restores once, while pages here still show
// „Lade…" and are too short, and it counts a tab change on the sheet (a replaced
// ?tab=) as a new page.
//
// Positions belong to the history entry (location.key), not to the address. The
// path is still part of the key: every freshly loaded page has the key „default".

const SPEICHER = 'scroll-positionen';
const MAX_EINTRAEGE = 100;
const GEDULD_MS = 5000;
/** How long the position has to hold: pages scroll up themselves when they appear. */
const HALTEN_MS = 300;

const positionen = new Map<string, number>(lies());
let schluessel = '';
/** While true the page is on its way to the saved position, which must not be overwritten. */
let unterwegs = false;

function lies(): [string, number][] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(SPEICHER) ?? '[]');
    return Array.isArray(v) ? (v as [string, number][]) : [];
  } catch {
    return [];
  }
}

function merke(): void {
  if (unterwegs || schluessel === '') return;
  positionen.delete(schluessel); // to the end: the oldest entries go first
  positionen.set(schluessel, window.scrollY);
}

function sichere(): void {
  try {
    sessionStorage.setItem(SPEICHER, JSON.stringify([...positionen].slice(-MAX_EINTRAEGE)));
  } catch {
    // Storage blocked: „Zurück" still works, a reload starts at the top.
  }
}

/** Once, in App. */
export function useScrollMerker(): void {
  const { key, pathname, hash } = useLocation();
  const art = useNavigationType();

  useEffect(() => {
    window.history.scrollRestoration = 'manual';
    window.addEventListener('scroll', merke, { passive: true });
    window.addEventListener('pagehide', sichere);
    // Also for tabs the browser puts to sleep, which it later loads anew.
    document.addEventListener('visibilitychange', sichere);
    return () => {
      window.removeEventListener('scroll', merke);
      window.removeEventListener('pagehide', sichere);
      document.removeEventListener('visibilitychange', sichere);
    };
  }, []);

  // A new page starts at the top. Not a new ?query on the same page.
  useLayoutEffect(() => {
    if (art === 'PUSH' && hash === '') window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useLayoutEffect(() => {
    schluessel = `${key} ${pathname}`;
    const ziel = art === 'POP' ? positionen.get(schluessel) : undefined;
    if (ziel === undefined) {
      merke();
      return;
    }
    unterwegs = true;
    const beginn = performance.now();
    let angekommen = 0;
    let bild = 0;
    const ende = () => {
      if (!unterwegs) return;
      unterwegs = false;
      cancelAnimationFrame(bild);
      for (const e of EINGABEN) window.removeEventListener(e, ende);
      merke();
    };
    const schritt = (jetzt: number) => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (Math.abs(window.scrollY - ziel) > 1) {
        angekommen = 0;
        if (max >= ziel - 1) window.scrollTo(0, ziel);
      } else if (angekommen === 0) angekommen = jetzt;
      else if (jetzt - angekommen > HALTEN_MS) return ende();
      if (jetzt - beginn > GEDULD_MS) {
        window.scrollTo(0, Math.min(ziel, max)); // the page got shorter
        return ende();
      }
      bild = requestAnimationFrame(schritt);
    };
    // Whoever scrolls by hand meanwhile wins.
    for (const e of EINGABEN) window.addEventListener(e, ende, { passive: true });
    bild = requestAnimationFrame(schritt);
    return () => {
      // Left again before arriving: keep the saved position.
      if (unterwegs) {
        unterwegs = false;
        cancelAnimationFrame(bild);
        for (const e of EINGABEN) window.removeEventListener(e, ende);
      }
    };
  }, [key, pathname, art]);
}
const EINGABEN = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
