import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { NeuigkeitenAntwort, NeuigkeitZiel } from '@shared/neuigkeiten';
import { useAuth, useThemeControls } from '../App';
import { apiGet, apiPost } from '../api';
import { Dialog } from './Dialog';
import { sucheVonAussen, useLetzterBogen } from './InventarSuche';
import { useOverview } from './overview';

// The "What's new" panel: opens by itself once per account after a big release,
// and again from the changelog page. Slides and pictures come from the server
// (server/src/neuigkeiten.ts), which sends none before the release.

/** Opens the panel; null while there is nothing to show. */
const NeuigkeitenCtx = createContext<(() => void) | null>(null);
export const useNeuigkeiten = () => useContext(NeuigkeitenCtx);

export function NeuigkeitenProvider({ children }: { children: React.ReactNode }) {
  const [daten, setDaten] = useState<NeuigkeitenAntwort | null>(null);
  const [offen, setOffen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    let aktuell = true;
    // Failing is fine: it comes with the next visit.
    apiGet<NeuigkeitenAntwort>('/api/neuigkeiten').then((d) => aktuell && setDaten(d), () => {});
    return () => {
      aktuell = false;
    };
  }, []);

  const da = !!daten?.folien.length;
  // Never into a running game or over another dialog; the next page will do.
  useEffect(() => {
    if (da && !daten.gesehen && !pathname.endsWith('/tisch') && !document.querySelector('[aria-modal="true"]')) setOffen(true);
  }, [da, daten, pathname]);

  const oeffnen = useCallback(() => setOffen(true), []);
  const schliessen = () => {
    setOffen(false);
    if (daten?.gesehen) return;
    setDaten((d) => d && { ...d, gesehen: true });
    apiPost('/api/me/neuigkeiten-gesehen').catch(() => {});
  };
  return (
    <NeuigkeitenCtx.Provider value={da ? oeffnen : null}>
      {children}
      {offen && da && <Panel folien={daten.folien} onZu={schliessen} />}
    </NeuigkeitenCtx.Provider>
  );
}

/** What a slide's button does, or null where it leads nowhere for this account. */
function useZiel(): (ziel: NeuigkeitZiel) => (() => void) | null {
  const navigate = useNavigate();
  const { user } = useAuth();
  const overview = useOverview();
  const [bogen] = useLetzterBogen();
  return useMemo(() => {
    const charakter = overview?.characters.find((c) => c.id === bogen) ?? overview?.characters[0];
    const gruppe = overview?.groups.find((g) => !g.isTemp) ?? overview?.groups[0];
    const reiter = (tab: string) => (charakter ? `/charakter/${charakter.id}?tab=${encodeURIComponent(tab)}` : '/charaktere');
    const pfade: Record<Exclude<NeuigkeitZiel, 'suche'>, string> = {
      karte: '/karte',
      kalender: '/kalender',
      koerper: reiter('Körper'),
      ausruestung: reiter('Ausrüstung'),
      abzug: '/einstellungen#abzug',
      uebersicht: gruppe && user.isGm ? `/${gruppe.isTemp ? 'event' : 'gruppe'}/${gruppe.id}/uebersicht` : '/gruppen',
      changelog: '/changelog',
    };
    return (ziel) => (ziel === 'suche' ? sucheVonAussen.oeffnen : () => navigate(pfade[ziel]));
  }, [navigate, user.isGm, overview, bogen]);
}

function Panel({ folien, onZu }: { folien: NeuigkeitenAntwort['folien']; onZu: () => void }) {
  const [n, setN] = useState(0);
  const { mode } = useThemeControls();
  const zielVon = useZiel();
  const folie = folien[n];
  const bild = (name: string) => `/api/neuigkeiten/bild/${name}-${mode === 'dark' ? 'dunkel' : 'hell'}`;
  const letzte = n === folien.length - 1;
  const ziel = folie.knopf && zielVon(folie.knopf.ziel);

  useEffect(() => {
    const naechstes = folien[n + 1]?.bild;
    if (naechstes) new Image().src = bild(naechstes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, mode, folien]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const schritt = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!schritt || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      setN((i) => Math.min(folien.length - 1, Math.max(0, i + schritt)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [folien.length]);

  return (
    <Dialog
      open
      onClose={onZu}
      title="Was ist neu"
      className="neu-panel"
      footer={
        <>
          <div className="neu-punkte">
            {folien.map((f, i) => (
              <button
                key={f.titel}
                type="button"
                className="neu-punkt"
                aria-label={`${i + 1} von ${folien.length}: ${f.titel}`}
                aria-current={i === n ? 'step' : undefined}
                onClick={() => setN(i)}
              />
            ))}
          </div>
          <button type="button" className="small" disabled={n === 0} onClick={() => setN(n - 1)}>
            Zurück
          </button>
          {ziel && (
            <button
              type="button"
              className="small"
              onClick={() => {
                onZu();
                ziel();
              }}
            >
              {folie.knopf!.text}
            </button>
          )}
          <button type="button" className="primary" onClick={() => (letzte ? onZu() : setN(n + 1))}>
            {letzte ? 'Fertig' : 'Weiter'}
          </button>
        </>
      }
    >
      {/* Key: a new slide starts at the top and never shows the previous picture. */}
      <div key={n}>
        {folie.bild && <img className="neu-bild" src={bild(folie.bild)} alt="" />}
        <div className="neu-text" aria-live="polite">
          <h3>
            {folie.titel}
            {folie.marke && <span className="neu-marke">{folie.marke}</span>}
          </h3>
          {folie.text && <p>{folie.text}</p>}
          {folie.liste && (
            <ul className="neu-anders">
              {folie.liste.map((p) => (
                <li key={p.titel}>
                  <b>{p.titel}</b>
                  <span>{p.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}
