// Switcher between the top-level maps (continents, planes, dimensions …):
// a toolbar button whose list opens as a flyout below it. The GM's full view
// also adds, orders and deletes them here.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ConfirmDeleteButton } from '../components/ConfirmDeleteButton';
import type { KarteInfo } from './api';

export function KartenWahl(p: {
  karten: KarteInfo[];
  aktuell: number;
  verwalten: boolean;
  onWaehlen: (id: number) => void;
  onNeu: () => void;
  onOrdnen: (ids: number[]) => Promise<void>;
  onLoeschen: (id: number) => Promise<void>;
  onFehler: (text: string) => void;
}) {
  const [offen, setOffen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; flaeche: Element } | null>(null);
  const knopf = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const aktuelle = p.karten.find((k) => k.id === p.aktuell);

  // The toolbar scrolls sideways and would clip the list, so the list is
  // portalled into the map area and placed under the button.
  useLayoutEffect(() => {
    if (!offen || !knopf.current) return setPos(null);
    const flaeche = knopf.current.closest('.wk-flaeche');
    if (!flaeche) return;
    const k = knopf.current.getBoundingClientRect();
    const f = flaeche.getBoundingClientRect();
    setPos({ left: Math.max(0, k.left - f.left), top: k.bottom - f.top + 6, flaeche });
  }, [offen]);

  useEffect(() => {
    if (!offen) return;
    const zu = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !knopf.current?.contains(t)) setOffen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOffen(false);
    window.addEventListener('pointerdown', zu);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', zu);
      window.removeEventListener('keydown', esc);
    };
  }, [offen]);

  const schiebe = async (i: number, um: number) => {
    const ids = p.karten.map((k) => k.id);
    [ids[i], ids[i + um]] = [ids[i + um], ids[i]];
    try {
      await p.onOrdnen(ids);
    } catch (e) {
      p.onFehler(e instanceof Error ? e.message : 'Das hat nicht geklappt.');
    }
  };

  return (
    <>
      <button
        ref={knopf}
        type="button"
        className={offen ? 'wk-an' : ''}
        aria-expanded={offen}
        aria-haspopup="true"
        title="Karte wechseln"
        onClick={() => setOffen(!offen)}
      >
        🌍 {aktuelle?.name ?? 'Karte'} ▾
      </button>
      {offen &&
        pos &&
        createPortal(
          <div ref={panel} className="wk-kartenwahl" role="dialog" aria-label="Karte wechseln" style={{ left: pos.left, top: pos.top }}>
            <div className="wk-abschnitt">Karte wechseln</div>
            <ul>
              {p.karten.map((k, i) => (
                <li key={k.id} className={k.id === p.aktuell ? 'wk-kartenwahl--aktiv' : ''}>
                  <button
                    type="button"
                    className="small wk-kartenwahl-name"
                    aria-current={k.id === p.aktuell ? 'true' : undefined}
                    onClick={() => {
                      setOffen(false);
                      if (k.id !== p.aktuell) p.onWaehlen(k.id);
                    }}
                  >
                    {k.name}
                  </button>
                  {p.verwalten && p.karten.length > 1 && (
                    <span className="wk-kartenwahl-werkzeug">
                      <button type="button" className="small" title="Nach oben" disabled={i === 0} onClick={() => void schiebe(i, -1)}>
                        ↑
                      </button>
                      <button
                        type="button"
                        className="small"
                        title="Nach unten"
                        disabled={i === p.karten.length - 1}
                        onClick={() => void schiebe(i, 1)}
                      >
                        ↓
                      </button>
                      <ConfirmDeleteButton
                        title={`„${k.name}“ mit allen Orten löschen`}
                        onConfirm={async () => {
                          try {
                            await p.onLoeschen(k.id);
                          } catch (e) {
                            p.onFehler(e instanceof Error ? e.message : 'Das hat nicht geklappt.');
                          }
                        }}
                      >
                        🗑
                      </ConfirmDeleteButton>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {p.verwalten && (
              <button
                type="button"
                className="small wk-kartenwahl-neu"
                onClick={() => {
                  setOffen(false);
                  p.onNeu();
                }}
              >
                + Neue Karte
              </button>
            )}
          </div>,
          pos.flaeche,
        )}
    </>
  );
}
