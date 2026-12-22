// The GM's right-click menu on the map: the shapes under the cursor, topmost
// first. Picking one opens only that shape's panel; the layer stays locked
// (no corner handles, no other shape selectable).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface FormMenueEintrag {
  ebeneId: number;
  formId: number;
  name: string;
  ebeneName: string;
  /** Legend colour; null = no legend entry. */
  farbe: string | null;
}

export function FormMenue({
  x,
  y,
  eintraege,
  onWahl,
  onSchliessen,
}: {
  /** Click position in the viewport. */
  x: number;
  y: number;
  eintraege: FormMenueEintrag[];
  onWahl: (e: FormMenueEintrag) => void;
  onSchliessen: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const zu = useRef(onSchliessen);
  zu.current = onSchliessen;

  // At the cursor, moved back inside the map area where it would stick out.
  useLayoutEffect(() => {
    const el = box.current;
    const flaeche = el?.offsetParent;
    if (!el || !flaeche) return;
    const f = flaeche.getBoundingClientRect();
    setPos({
      left: Math.max(0, Math.min(x - f.left, f.width - el.offsetWidth - 8)),
      top: Math.max(0, Math.min(y - f.top, f.height - el.offsetHeight - 8)),
    });
  }, [x, y, eintraege]);

  useEffect(() => {
    const zeiger = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) zu.current();
    };
    // Capture: Escape closes only the menu, not a panel open beside it.
    const taste = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      zu.current();
    };
    const weg = () => zu.current();
    window.addEventListener('pointerdown', zeiger, true);
    window.addEventListener('keydown', taste, true);
    window.addEventListener('resize', weg);
    return () => {
      window.removeEventListener('pointerdown', zeiger, true);
      window.removeEventListener('keydown', taste, true);
      window.removeEventListener('resize', weg);
    };
  }, []);

  return (
    <div
      ref={box}
      className="wk-formmenue"
      role="menu"
      aria-label="Gebiet bearbeiten"
      style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {eintraege.map((e) => (
        <button key={e.formId} type="button" role="menuitem" className="wk-formmenue-eintrag" onClick={() => onWahl(e)}>
          <span
            className={`wk-farbfeld${e.farbe ? '' : ' wk-farbfeld--ohne'}`}
            style={e.farbe ? ({ '--c': e.farbe } as React.CSSProperties) : undefined}
            aria-hidden="true"
          />
          <span className="wk-formmenue-name">
            ✎ {e.name}
            <small>{e.ebeneName}</small>
          </span>
        </button>
      ))}
    </div>
  );
}
