import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { matchPath, useLocation } from 'react-router-dom';
import { useAuth } from '../App';
import { useDicePanel } from './dice/DicePanelProvider';
import { Fehlergrenze } from './Fehlergrenze';
import { useOverview } from './overview';
import { usePersistedState } from './persist';

// Inventory search from every page: Ctrl+K or the magnifier in the top bar.
// This part only knows WHOSE items; everything else (InventarSucheFenster.tsx)
// is fetched when the search is first opened.

const Fenster = lazy(() => import('./InventarSucheFenster'));

export interface SuchZiel {
  /** null: only the group's inventory (GM without a character). */
  charId: number | null;
  /** Only used without a character; with one it is the character's own group. */
  groupId: number | null;
}

/** The sheet opened last, kept across visits. */
export const useLetzterBogen = () => usePersistedState<number | null>('inventarsuche:bogen', null);

/** Opens the search from elsewhere; null while there is nothing to search. */
export const sucheVonAussen: { oeffnen: (() => void) | null } = { oeffnen: null };

/**
 * The sheet or group page that is open decides; on every other page the chat
 * room that is selected and, with none selected yet, the sheet opened last.
 */
function useSuchZiel(): SuchZiel | null {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { groupId: raum, charId: raumChar, myGroups } = useDicePanel();
  const overview = useOverview();
  const [letzter, setLetzter] = useLetzterBogen();
  const zugaenglich = (id: number | null) =>
    overview?.characters.some((c) => c.id === id || c.companions?.some((b) => b.id === id)) || overview?.orphanCompanions?.some((b) => b.id === id);
  const seitenBogen = Number(matchPath('/charakter/:id/*', pathname)?.params.id);
  const bogen = zugaenglich(seitenBogen) ? seitenBogen : null;
  const zuletzt = zugaenglich(letzter) ? letzter : null;
  useEffect(() => {
    if (bogen !== null) setLetzter(bogen);
  }, [bogen, setLetzter]);
  return useMemo(() => {
    if (bogen !== null) return { charId: bogen, groupId: null };
    const seite = Number((matchPath('/gruppe/:id/*', pathname) ?? matchPath('/event/:id/*', pathname))?.params.id);
    const gruppe = myGroups.find((g) => g.id === seite);
    if (gruppe) return { charId: gruppe.myCharacterId, groupId: gruppe.id };
    if (raum !== null) return { charId: raumChar, groupId: raum };
    if (zuletzt !== null) return { charId: zuletzt, groupId: null };
    // A new browser: the first group's character; the window says whose items these are.
    if (myGroups.length > 0) return { charId: myGroups[0].myCharacterId, groupId: myGroups[0].id };
    if (!user.isGm && overview?.characters.length) return { charId: overview.characters[0].id, groupId: null };
    return null;
  }, [pathname, overview, myGroups, raum, raumChar, user.isGm, bogen, zuletzt]);
}

export function InventarSuche() {
  const ziel = useSuchZiel();
  // The target stays as it was on opening; `lauf` starts a fresh one.
  const [suche, setSuche] = useState<{ ziel: SuchZiel; lauf: number } | null>(null);
  const [offen, setOffen] = useState(false);

  const oeffnen = () => {
    if (!ziel) return;
    // Still saving from the last time: keep that one if it is about the same.
    setSuche((s) => (s && s.ziel.charId === ziel.charId && s.ziel.groupId === ziel.groupId ? s : { ziel, lauf: (s?.lauf ?? 0) + 1 }));
    setOffen(true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k' || !ziel) return;
      e.preventDefault(); // the browser's own search bar
      if (!e.repeat && !document.querySelector('[aria-modal="true"]')) oeffnen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    sucheVonAussen.oeffnen = ziel ? oeffnen : null;
    return () => {
      sucheVonAussen.oeffnen = null;
    };
  });

  if (!ziel && !suche) return null;
  return (
    <>
      <button type="button" className="topbar-suche" onClick={oeffnen} aria-label="Inventar durchsuchen" title="Inventar durchsuchen (Strg+K)">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="6.75" cy="6.75" r="4.5" />
          <path d="M10.2 10.2 14 14" />
        </svg>
      </button>
      {suche && (
        <Fehlergrenze
          key={suche.lauf}
          // Also when its script can't be loaded, e.g. offline.
          ersatz={createPortal(
            <div className="inv-suche-fehler" role="alert">
              <span>Die Suche ließ sich nicht öffnen.</span>
              <button type="button" className="small" onClick={() => window.location.reload()}>
                Neu laden
              </button>
            </div>,
            document.body,
          )}
        >
          <Suspense fallback={null}>
            <Fenster
              ziel={suche.ziel}
              offen={offen}
              onZu={() => setOffen(false)}
              onFertig={() => {
                setOffen(false);
                setSuche(null);
              }}
            />
          </Suspense>
        </Fehlergrenze>
      )}
    </>
  );
}
