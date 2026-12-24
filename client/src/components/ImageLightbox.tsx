import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Großansicht für mehrere Bilder (Haus-Galerie): vor/zurück, Zoom und Verschieben.
//
// Kein Hochskalieren zum Einpassen: ein Bild, das kleiner als der Bildschirm ist,
// bleibt in Originalgröße; nur ein größeres wird verkleinert (fit = min(1, ...)).
// Mehr als „passend" gibt es nur durch bewusstes Zoomen.
//
// Per createPortal an document.body, aus demselben Grund wie PortraitView: ein
// `position: fixed`-Nachfahre eines transformierten Vorfahren bezieht sich sonst
// auf dessen Box statt auf den Viewport.
//
// Escape hört im Capture-Schritt und stoppt dort, sonst schließt derselbe
// Tastendruck zusätzlich den Dialog darunter (Dialog.tsx lauscht auf window).

export interface LightboxBild {
  src: string;
  label: string;
}

interface View {
  z: number; // 1 = eingepasst
  x: number;
  y: number;
}
const FIT: View = { z: 1, x: 0, y: 0 };
const MAX_ORIGINAL = 4; // höchstens das 4-fache der Originalgröße

export function ImageLightbox({
  bilder,
  index,
  onIndex,
  onClose,
  aktionen,
}: {
  bilder: LightboxBild[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** Zusätzliche Knöpfe/Hinweise in der Kopfleiste (z. B. „Auf den Tisch legen“), bezogen auf das gezeigte Bild. */
  aktionen?: (index: number) => React.ReactNode;
}) {
  const bild = bilder[index];
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  // Maße gehören zu der Adresse, die sie gemessen hat — kein Zurücksetzen im
  // Effekt (ein gecachtes Bild feuert onLoad VOR dem Effekt und würde gelöscht).
  const [gemessen, setGemessen] = useState<{ src: string; w: number; h: number } | null>(null);
  const natur = gemessen && bild && gemessen.src === bild.src ? gemessen : null;
  const [view, setView] = useState<View>(FIT);
  const viewRef = useRef<View>(FIT);

  // Gemessen, nicht geraten: Größe der Bühne (Fenster- und Seitenleisten-sicher).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const messen = () => setStage({ w: el.clientWidth, h: el.clientHeight });
    messen();
    const ro = new ResizeObserver(messen);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Eingepasste Größe: nie größer als das Original.
  const fit = natur && stage.w > 0 ? Math.min(1, (stage.w * 0.96) / natur.w, (stage.h * 0.96) / natur.h) : 1;
  const baseW = natur ? natur.w * fit : 0;
  const baseH = natur ? natur.h * fit : 0;
  const maxZ = Math.max(1, MAX_ORIGINAL / fit);

  const geom = useRef({ baseW: 0, baseH: 0, w: 0, h: 0, maxZ: 1 });
  geom.current = { baseW, baseH, w: stage.w, h: stage.h, maxZ };

  const setzen = useCallback((v: View) => {
    const g = geom.current;
    const z = Math.min(g.maxZ, Math.max(1, v.z));
    // Ist der Inhalt kleiner als die Bühne, bleibt er zentriert; sonst darf er
    // höchstens bis zum Rand verschoben werden.
    const klemme = (wert: number, inhalt: number, buehne: number) => {
      const spiel = Math.max(0, (inhalt - buehne) / 2);
      return Math.min(spiel, Math.max(-spiel, wert));
    };
    const next = { z, x: klemme(v.x, g.baseW * z, g.w), y: klemme(v.y, g.baseH * z, g.h) };
    viewRef.current = next;
    setView(next);
  }, []);

  // Zoom um einen Punkt (Bühnenkoordinaten, vom Bühnenmittelpunkt aus gemessen).
  const zoomUm = useCallback(
    (cx: number, cy: number, neuZ: number) => {
      const v = viewRef.current;
      const z = Math.min(geom.current.maxZ, Math.max(1, neuZ));
      const px = (cx - v.x) / v.z;
      const py = (cy - v.y) / v.z;
      setzen({ z, x: cx - px * z, y: cy - py * z });
    },
    [setzen],
  );

  // Bildwechsel: Ansicht zurück auf „eingepasst".
  useEffect(() => {
    viewRef.current = FIT;
    setView(FIT);
  }, [index]);

  // Tasten (Capture, siehe oben).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = bilder.length;
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && n > 1) {
        e.stopPropagation();
        onIndex((index - 1 + n) % n);
      } else if (e.key === 'ArrowRight' && n > 1) {
        e.stopPropagation();
        onIndex((index + 1) % n);
      } else if (e.key === '+' || e.key === '=') {
        zoomUm(0, 0, viewRef.current.z * 1.25);
      } else if (e.key === '-') {
        zoomUm(0, 0, viewRef.current.z / 1.25);
      } else if (e.key === '0') {
        setzen(FIT);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [bilder.length, index, onIndex, onClose, zoomUm, setzen]);

  // Mausrad: nativer, nicht-passiver Listener (React-onWheel ist passiv und
  // könnte die Seite dahinter nicht am Scrollen hindern).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const faktor = Math.exp(-e.deltaY * 0.0015);
      zoomUm(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, viewRef.current.z * faktor);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomUm]);

  // Verschieben (ein Zeiger) und Kneifen (zwei Zeiger).
  const zeiger = useRef(new Map<number, { x: number; y: number }>());
  const letzter = useRef<{ dist: number; mx: number; my: number } | null>(null);
  const bewegt = useRef(false);

  const mitte = () => {
    const pts = [...zeiger.current.values()];
    const r = stageRef.current!.getBoundingClientRect();
    if (pts.length >= 2) {
      const [a, b] = pts;
      return {
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        mx: (a.x + b.x) / 2 - r.left - r.width / 2,
        my: (a.y + b.y) / 2 - r.top - r.height / 2,
      };
    }
    return { dist: 0, mx: pts[0].x - r.left - r.width / 2, my: pts[0].y - r.top - r.height / 2 };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.img-lightbox-ctl')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    zeiger.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    letzter.current = mitte();
    bewegt.current = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!zeiger.current.has(e.pointerId)) return;
    zeiger.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const jetzt = mitte();
    const vor = letzter.current;
    letzter.current = jetzt;
    if (!vor) return;
    const v = viewRef.current;
    if (zeiger.current.size >= 2 && vor.dist > 0) {
      const z = v.z * (jetzt.dist / vor.dist);
      zoomUm(jetzt.mx, jetzt.my, z);
      bewegt.current = true;
    } else if (v.z > 1) {
      const dx = jetzt.mx - vor.mx;
      const dy = jetzt.my - vor.my;
      if (Math.abs(dx) + Math.abs(dy) > 0) bewegt.current = true;
      setzen({ ...v, x: v.x + dx, y: v.y + dy });
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const hatteZeiger = zeiger.current.delete(e.pointerId);
    letzter.current = zeiger.current.size ? mitte() : null;
    // Klick auf die leere Fläche (nicht aufs Bild, kein Ziehen) schließt.
    if (hatteZeiger && zeiger.current.size === 0 && !bewegt.current && e.target === e.currentTarget) onClose();
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.img-lightbox-ctl')) return;
    const r = stageRef.current!.getBoundingClientRect();
    // Eingepasst <-> Originalgröße (100 %), am Mauszeiger.
    if (viewRef.current.z > 1.01) setzen(FIT);
    else zoomUm(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, 1 / fit);
  };

  if (!bild) return null;
  const mehrere = bilder.length > 1;
  return createPortal(
    <div className="img-lightbox" role="dialog" aria-modal="true" aria-label={bild.label}>
      <div
        ref={stageRef}
        className="img-lightbox-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
      >
        <img
          key={bild.src}
          className="img-lightbox-img"
          src={bild.src}
          alt={bild.label}
          draggable={false}
          onLoad={(e) => setGemessen({ src: bild.src, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={{
            width: natur ? baseW : undefined,
            height: natur ? baseH : undefined,
            visibility: natur ? 'visible' : 'hidden',
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`,
            cursor: view.z > 1 ? 'grab' : 'zoom-in',
          }}
        />
      </div>
      <div className="img-lightbox-bar img-lightbox-ctl">
        <span className="img-lightbox-title">{bild.label}</span>
        {aktionen?.(index)}
        {mehrere && (
          <span className="img-lightbox-count muted">
            {index + 1} / {bilder.length}
          </span>
        )}
        <button type="button" className="small" title="Verkleinern (-)" onClick={() => zoomUm(0, 0, view.z / 1.25)}>
          −
        </button>
        <button type="button" className="small" title="Vergrößern (+)" onClick={() => zoomUm(0, 0, view.z * 1.25)}>
          +
        </button>
        <button type="button" className="small" title="Einpassen (0)" onClick={() => setzen(FIT)}>
          ⤢
        </button>
        <button type="button" className="small" title="Schließen (Esc)" onClick={onClose}>
          ✕
        </button>
      </div>
      {mehrere && (
        <>
          <button
            type="button"
            className="img-lightbox-nav img-lightbox-nav--prev img-lightbox-ctl"
            title="Vorheriges Bild (←)"
            onClick={() => onIndex((index - 1 + bilder.length) % bilder.length)}
          >
            ‹
          </button>
          <button
            type="button"
            className="img-lightbox-nav img-lightbox-nav--next img-lightbox-ctl"
            title="Nächstes Bild (→)"
            onClick={() => onIndex((index + 1) % bilder.length)}
          >
            ›
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}
