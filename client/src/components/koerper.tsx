import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KoerperAnsicht, KoerperArt, KoerperEintrag, KoerperForm, WundSchwere, WundZustand } from '@shared/koerper';
import {
  ANSICHT_LABELS,
  KOERPER_ART_LABELS,
  KOERPER_ARTEN,
  istPlatziert,
  makeKoerperEintrag,
  passtZurForm,
  teilZone,
  wundZahlen,
} from '@shared/koerper';
import type { TeilBox } from '@shared/koerperGeometrie';
import { aufBild, koerperBild, vonBild } from '@shared/koerperGeometrie';
import { useChar } from './charSheet';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Dialog } from './Dialog';
import { useGeaendert } from './useGeaendert';

// Building blocks of the Körper tab (tabs/Koerper.tsx) and of the sidebar's
// wound counters: the body figure with its marks, the entry dialog and the
// "which wound heals" dialog. Data model: shared/src/koerper.ts; outlines:
// shared/src/koerperGeometrie.ts; mockup: docs/concepts/body-map-mockup.

export const ART_FARBE: Record<KoerperArt, string> = {
  wunde: 'var(--mk-wunde)',
  narbe: 'var(--mk-narbe)',
  brand: 'var(--mk-brand)',
  tattoo: 'var(--mk-tattoo)',
  mutter: 'var(--mk-mutter)',
  mal: 'var(--mk-mal)',
  sonst: 'var(--mk-sonst)',
};

/** "Arm links · vorne", or null without a place. */
export function stelleText(e: Pick<KoerperEintrag, 'ansicht' | 'teil'>): string | null {
  if (!istPlatziert(e) || e.ansicht === '') return null;
  return `${teilZone(e.ansicht, e.teil)} · ${ANSICHT_LABELS[e.ansicht].replace(/^./, (c) => c.toLowerCase())}`;
}

/** Heals wounds: they become scars (keep place and text) or disappear. */
export function heilen(list: readonly KoerperEintrag[], uids: readonly string[], wie: 'narbe' | 'weg'): KoerperEintrag[] {
  if (wie === 'weg') return list.filter((e) => !uids.includes(e.uid));
  return list.map((e) => (uids.includes(e.uid) ? { ...e, art: 'narbe' } : e));
}

// --- marks ---

interface Punkt {
  x: number;
  y: number;
}
interface Linie extends Punkt {
  x2: number;
  y2: number;
}

function sternPunkte(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${cx + rr * Math.cos(a)},${cy + rr * Math.sin(a)}`);
  }
  return pts.join(' ');
}

function PunktForm({ e, x, y, ring }: { e: KoerperEintrag; x: number; y: number; ring: boolean }) {
  const fill = { fill: ART_FARBE[e.art] };
  switch (e.art) {
    case 'wunde': {
      const r = e.schwere === 'schwer' ? 5.5 : 4;
      return (
        <>
          <circle className="koerper-mk-form" cx={x} cy={y} r={r} style={fill} />
          {e.schwere === 'schwer' && <circle cx={x} cy={y} r={1.6} className="koerper-mk-kern" />}
          {ring && e.zustand === 'frisch' && <circle className="koerper-mk-ring" cx={x} cy={y} r={r} />}
        </>
      );
    }
    case 'narbe':
      return (
        <>
          <line className="koerper-mk-unter" x1={x - 5} y1={y + 3} x2={x + 5} y2={y - 3} style={{ strokeWidth: 5 }} />
          <line className="koerper-mk-linie" x1={x - 5} y1={y + 3} x2={x + 5} y2={y - 3} style={{ stroke: ART_FARBE.narbe, strokeWidth: 2.4 }} />
        </>
      );
    case 'brand':
      return <circle className="koerper-mk-form" cx={x} cy={y} r={4.2} style={{ ...fill, strokeDasharray: '2 1.4' }} />;
    case 'tattoo':
      return <polygon className="koerper-mk-form" points={`${x},${y - 4.6} ${x + 4.6},${y} ${x},${y + 4.6} ${x - 4.6},${y}`} style={fill} />;
    case 'mutter':
      return <circle className="koerper-mk-form" cx={x} cy={y} r={2.4} style={fill} />;
    case 'mal':
      return <polygon className="koerper-mk-form" points={sternPunkte(x, y, 5.5)} style={fill} />;
    default:
      return <circle className="koerper-mk-form" cx={x} cy={y} r={3.6} style={fill} />;
  }
}

function LinienForm({ e, a, ring }: { e: KoerperEintrag; a: Linie; ring: boolean }) {
  const c = ART_FARBE[e.art];
  const wd = e.art === 'wunde' ? (e.schwere === 'schwer' ? 3.6 : 2.8) : 2.4;
  const L = { x1: a.x, y1: a.y, x2: a.x2, y2: a.y2 };
  const stiche: React.ReactNode[] = [];
  if (e.art === 'narbe') {
    // Stitch ticks across the line.
    const dx = a.x2 - a.x;
    const dy = a.y2 - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 2.6;
    const ny = (dx / len) * 2.6;
    const n = Math.max(1, Math.floor(len / 9));
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      stiche.push(<line key={i} className="koerper-mk-linie" x1={px - nx} y1={py - ny} x2={px + nx} y2={py + ny} style={{ stroke: c, strokeWidth: 1 }} />);
    }
  }
  return (
    <>
      <line className="koerper-mk-treffer" {...L} />
      <line className="koerper-mk-unter" {...L} style={{ strokeWidth: wd + 2.6 }} />
      <line className="koerper-mk-linie" {...L} style={{ stroke: c, strokeWidth: wd, strokeDasharray: e.art === 'tattoo' ? '1 2.5' : undefined }} />
      {stiche}
      {ring && e.art === 'wunde' && e.zustand === 'frisch' && <circle className="koerper-mk-ring" cx={(a.x + a.x2) / 2} cy={(a.y + a.y2) / 2} r={3} />}
    </>
  );
}

/** Small icon of an entry for lists and dialogs. */
export function KoerperIcon({ e }: { e: KoerperEintrag }) {
  const linie = e.u2 != null && istPlatziert(e);
  return (
    <svg className="koerper-icon" viewBox="0 0 16 16" aria-hidden>
      {linie ? <LinienForm e={e} a={{ x: 3, y: 13, x2: 13, y2: 3 }} ring={false} /> : <PunktForm e={e} x={8} y={8} ring={false} />}
    </svg>
  );
}

// --- the figure ---

export interface NeueStelle {
  ansicht: KoerperAnsicht;
  teil: string;
  u: number;
  v: number;
  u2: number | null;
  v2: number | null;
}

type Aktion =
  | { kind: 'zeichnen'; teil: string; start: Punkt; pointerId: number }
  | { kind: 'marke'; uid: string; start: Punkt; bewegt: boolean; pointerId: number };

const kurz = (zone: string) => zone.replace(/ links$/, ' l.').replace(/ rechts$/, ' r.');

/**
 * One view (front, back, left or right side) of a body. A click on a part
 * reports a point, a drag a line (onNeu), but only with `zeichnen`; a mark can
 * be opened (onOeffnen) and, with `verschieben`, dragged elsewhere
 * (onVerschieben). In `platzieren` mode a click only reports the spot (onNeu),
 * for a wound that has no place yet. With none of the three the figure is
 * just a picture: a stray click or swipe changes nothing.
 */
export function KoerperFigur({
  form,
  ansicht,
  eintraege,
  zeichnen,
  verschieben,
  platzieren,
  hl,
  onHl,
  onNeu,
  onVerschieben,
  onOeffnen,
  zonen,
  schattiert,
}: {
  form: KoerperForm;
  ansicht: KoerperAnsicht;
  eintraege: readonly KoerperEintrag[];
  zeichnen: boolean;
  verschieben: boolean;
  platzieren: boolean;
  hl: string | null;
  onHl: (uid: string | null) => void;
  onNeu: (s: NeueStelle) => void;
  onVerschieben: (uid: string, s: NeueStelle) => void;
  onOeffnen?: (uid: string) => void;
  zonen: boolean;
  schattiert: boolean;
}) {
  const bild = useMemo(() => koerperBild(form, ansicht), [form, ansicht]);
  const boxen = useMemo(() => new Map<string, TeilBox>(bild.teile.map((t) => [t.teil, t.box])), [bild]);
  const svgRef = useRef<SVGSVGElement>(null);
  const aktion = useRef<Aktion | null>(null);
  const [vorschau, setVorschau] = useState<Linie | null>(null);
  const [zug, setZug] = useState<{ uid: string; dx: number; dy: number } | null>(null);
  const verlaufId = `koerper-verlauf-${useId().replace(/:/g, '')}`;

  const sichtbar = eintraege.filter((e) => e.ansicht === ansicht && passtZurForm(e, form));
  const anzahlJeTeil = new Map<string, number>();
  for (const e of sichtbar) anzahlJeTeil.set(e.teil, (anzahlJeTeil.get(e.teil) ?? 0) + 1);
  const darfZeichnen = zeichnen || platzieren;

  const lokal = (ev: React.PointerEvent): Punkt | null => {
    const ctm = svgRef.current?.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };
  const teilUnter = (ev: React.PointerEvent): string | null => {
    const el = document
      .elementsFromPoint(ev.clientX, ev.clientY)
      .find((x) => x instanceof SVGPathElement && x.classList.contains('koerper-teil') && svgRef.current?.contains(x));
    return el?.getAttribute('data-teil') ?? null;
  };
  const abs = (e: KoerperEintrag): Punkt | Linie | null => {
    const box = boxen.get(e.teil);
    if (!box) return null;
    const p = aufBild(box, e.u, e.v);
    if (e.u2 == null || e.v2 == null) return p;
    const q = aufBild(box, e.u2, e.v2);
    return { ...p, x2: q.x, y2: q.y };
  };
  const ende = () => {
    aktion.current = null;
    setVorschau(null);
    setZug(null);
  };

  const onPointerDown = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (ev.button !== 0) return;
    const p = lokal(ev);
    if (!p) return;
    const ziel = ev.target as Element;
    const marke = ziel.closest('[data-uid]');
    if (marke && !platzieren) {
      aktion.current = { kind: 'marke', uid: marke.getAttribute('data-uid') ?? '', start: p, bewegt: false, pointerId: ev.pointerId };
    } else {
      const teil = ziel.closest('.koerper-teil')?.getAttribute('data-teil');
      if (!teil || !darfZeichnen) return;
      aktion.current = { kind: 'zeichnen', teil, start: p, pointerId: ev.pointerId };
    }
    try {
      svgRef.current?.setPointerCapture(ev.pointerId);
    } catch {
      // No live pointer (synthetic event): drawing still works without capture.
    }
  };

  const onPointerMove = (ev: React.PointerEvent<SVGSVGElement>) => {
    const a = aktion.current;
    if (!a || a.pointerId !== ev.pointerId) return;
    const p = lokal(ev);
    if (!p) return;
    const dx = p.x - a.start.x;
    const dy = p.y - a.start.y;
    if (a.kind === 'zeichnen') {
      if (!platzieren && Math.hypot(dx, dy) > 5) setVorschau({ x: a.start.x, y: a.start.y, x2: p.x, y2: p.y });
    } else if (verschieben) {
      if (Math.hypot(dx, dy) > 3) a.bewegt = true;
      if (a.bewegt) setZug({ uid: a.uid, dx, dy });
    }
  };

  const onPointerUp = (ev: React.PointerEvent<SVGSVGElement>) => {
    const a = aktion.current;
    if (!a || a.pointerId !== ev.pointerId) return;
    const p = lokal(ev);
    ende();
    if (!p) return;
    if (a.kind === 'marke') {
      if (!a.bewegt || !verschieben) {
        onOeffnen?.(a.uid);
        return;
      }
      const e = eintraege.find((x) => x.uid === a.uid);
      const alt = e && abs(e);
      const teil = teilUnter(ev);
      const box = teil ? boxen.get(teil) : undefined;
      if (!e || !alt || !teil || !box) return; // dropped outside the body: stays where it was
      const dx = p.x - a.start.x;
      const dy = p.y - a.start.y;
      const r1 = vonBild(box, alt.x + dx, alt.y + dy);
      const r2 = 'x2' in alt ? vonBild(box, alt.x2 + dx, alt.y2 + dy) : null;
      onVerschieben(a.uid, { ansicht, teil, u: r1.u, v: r1.v, u2: r2?.u ?? null, v2: r2?.v ?? null });
      return;
    }
    const box = boxen.get(a.teil);
    if (!box) return;
    const r = vonBild(box, a.start.x, a.start.y);
    const linie = !platzieren && Math.hypot(p.x - a.start.x, p.y - a.start.y) > 5;
    const r2 = linie ? vonBild(box, p.x, p.y) : null;
    onNeu({ ansicht, teil: a.teil, u: r.u, v: r.v, u2: r2?.u ?? null, v2: r2?.v ?? null });
  };

  const klassen = ['koerper-svg', (darfZeichnen || verschieben) && 'koerper-svg--edit', verschieben ? 'koerper-svg--verschieben' : darfZeichnen && 'koerper-svg--zeichnen', zonen && 'koerper-svg--zonen', schattiert && 'koerper-svg--schattiert']
    .filter(Boolean)
    .join(' ');

  return (
    <div className="koerper-view">
      <div className="koerper-view-label">{ANSICHT_LABELS[ansicht]}</div>
      <svg
        ref={svgRef}
        className={klassen}
        viewBox={`0 0 ${bild.breite} ${bild.hoehe}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={ende}
        role="group"
        aria-label={`Körper, ${ANSICHT_LABELS[ansicht]}`}
      >
        <defs>
          <radialGradient id={verlaufId} cx="40%" cy="35%" r="75%">
            <stop offset="0%" style={{ stopColor: 'var(--body-hi)' }} />
            <stop offset="70%" style={{ stopColor: 'var(--body-fill)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--body-lo)' }} />
          </radialGradient>
        </defs>
        {bild.teile.map((t) => {
          const n = anzahlJeTeil.get(t.teil) ?? 0;
          return (
            <path
              key={t.teil}
              className={`koerper-teil${t.fern ? ' koerper-teil--fern' : ''}`}
              data-teil={t.teil}
              d={t.d}
              style={{
                ...(schattiert && !t.fern ? { fill: `url(#${verlaufId})` } : {}),
                ['--koerper-heat' as string]: `${Math.min(55, n * 16)}%`,
              }}
            >
              <title>{n ? `${t.zone} · ${n} ${n === 1 ? 'Eintrag' : 'Einträge'}` : t.zone}</title>
            </path>
          );
        })}
        {bild.details.map((d, i) => (
          <path key={i} className="koerper-detail" d={d} />
        ))}
        {sichtbar.map((e) => {
          const a = abs(e);
          if (!a) return null;
          const verschoben = zug?.uid === e.uid;
          return (
            <g
              key={e.uid}
              data-uid={e.uid}
              className={`koerper-mk${hl === e.uid ? ' koerper-mk--hl' : ''}${verschoben ? ' koerper-mk--zug' : ''}`}
              transform={verschoben ? `translate(${zug.dx} ${zug.dy})` : undefined}
              onPointerEnter={() => onHl(e.uid)}
              onPointerLeave={() => onHl(null)}
              tabIndex={onOeffnen ? 0 : undefined}
              role={onOeffnen ? 'button' : undefined}
              aria-label={`${e.titel || KOERPER_ART_LABELS[e.art]} (${teilZone(ansicht, e.teil)})`}
              onKeyDown={(k) => {
                if (onOeffnen && (k.key === 'Enter' || k.key === ' ')) {
                  k.preventDefault();
                  onOeffnen(e.uid);
                }
              }}
            >
              <title>{`${e.titel || KOERPER_ART_LABELS[e.art]} · ${teilZone(ansicht, e.teil)}`}</title>
              {'x2' in a ? (
                <LinienForm e={e} a={a} ring />
              ) : (
                <>
                  <circle className="koerper-mk-treffer" cx={a.x} cy={a.y} r={8} />
                  <PunktForm e={e} x={a.x} y={a.y} ring />
                </>
              )}
            </g>
          );
        })}
        {vorschau && <line className="koerper-vorschau" x1={vorschau.x} y1={vorschau.y} x2={vorschau.x2} y2={vorschau.y2} />}
        {zonen &&
          bild.teile.map((t) => (
            <text key={t.teil} className="koerper-zone-label" x={t.box.x + t.box.w / 2} y={t.box.y + t.box.h / 2 + 2.5}>
              {kurz(t.zone)}
            </text>
          ))}
      </svg>
    </div>
  );
}

// --- dialogs ---

/**
 * Create/edit dialog of an entry (same role as VorteilEditDialog). `neu` =
 * the entry was just drawn and is not in the list yet. Read-only shows the
 * values and only „Schließen".
 */
export function KoerperEintragDialog({
  open,
  eintrag,
  neu,
  readOnly,
  onClose,
  onSave,
  onDelete,
  onOrtSetzen,
  onHeilen,
}: {
  open: boolean;
  eintrag: KoerperEintrag | null;
  neu: boolean;
  readOnly: boolean;
  onClose: () => void;
  onSave: (e: KoerperEintrag) => void;
  onDelete: () => void;
  /** Save the draft, then pick a (new) place on the figure. */
  onOrtSetzen?: (e: KoerperEintrag) => void;
  onHeilen: (e: KoerperEintrag, wie: 'narbe' | 'weg') => void;
}) {
  const [d, setD] = useState<KoerperEintrag>(() => eintrag ?? makeKoerperEintrag());
  const [heilFrage, setHeilFrage] = useState(false);
  useLayoutEffect(() => {
    if (!open || !eintrag) return;
    setD(eintrag);
    setHeilFrage(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, eintrag?.uid]);
  const geaendert = useGeaendert(open, d, [eintrag?.uid]);
  if (!eintrag) return null;

  const set = (p: Partial<KoerperEintrag>) => setD((x) => ({ ...x, ...p }));
  const istWunde = d.art === 'wunde';
  const stelle = stelleText(d);
  const titel = neu ? 'Neuer Eintrag' : readOnly ? d.titel || KOERPER_ART_LABELS[d.art] : `${KOERPER_ART_LABELS[d.art]} bearbeiten`;
  const save = () => {
    onSave({ ...d, titel: d.titel.trim(), herkunft: d.herkunft.trim() });
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={titel}
      geaendert={geaendert}
      footer={
        readOnly ? (
          <button type="button" className="small" onClick={onClose}>
            Schließen
          </button>
        ) : heilFrage ? (
          <>
            <span className="dlg-foot-left koerper-heilfrage">Wie verheilt die Wunde?</span>
            <button type="button" className="small" onClick={() => setHeilFrage(false)}>
              Zurück
            </button>
            <button
              type="button"
              className="danger"
              onClick={() => {
                onHeilen(d, 'weg');
                onClose();
              }}
            >
              Heilt spurlos
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                onHeilen(d, 'narbe');
                onClose();
              }}
            >
              Wird zur Narbe
            </button>
          </>
        ) : (
          <>
            {!neu && (
              <span className="dlg-foot-left">
                <ConfirmDeleteButton
                  title="Eintrag löschen"
                  onConfirm={() => {
                    onDelete();
                    onClose();
                  }}
                >
                  🗑 Löschen
                </ConfirmDeleteButton>
                {istWunde && (
                  <button type="button" className="small" onClick={() => setHeilFrage(true)}>
                    Verheilt …
                  </button>
                )}
              </span>
            )}
            <button type="button" className="small" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" className="primary" onClick={save}>
              {neu ? 'Eintragen' : 'Speichern'}
            </button>
          </>
        )
      }
    >
      <div className="koerper-dlg-kopf">
        <KoerperIcon e={d} />
        <span>{stelle ?? 'Ort offen'}</span>
        {!readOnly && !neu && onOrtSetzen && (
          <button type="button" className="small" onClick={() => onOrtSetzen(d)}>
            {stelle ? 'Neu setzen' : 'Ort festlegen'}
          </button>
        )}
      </div>
      <div className="dlg-row2">
        <label className="dlg-field">
          Bezeichnung
          <input
            value={d.titel}
            placeholder={KOERPER_ART_LABELS[d.art]}
            disabled={readOnly}
            autoFocus={!readOnly}
            onChange={(e) => set({ titel: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && !readOnly && save()}
          />
        </label>
        <label className="dlg-field">
          Art
          <select value={d.art} disabled={readOnly} onChange={(e) => set({ art: e.target.value as KoerperArt })}>
            {KOERPER_ARTEN.map((a) => (
              <option key={a} value={a}>
                {KOERPER_ART_LABELS[a]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {istWunde && (
        <div className="dlg-row2">
          <label className="dlg-field">
            Schwere
            <select value={d.schwere} disabled={readOnly} onChange={(e) => set({ schwere: e.target.value as WundSchwere })}>
              <option value="leicht">leicht</option>
              <option value="schwer">schwer</option>
            </select>
          </label>
          <label className="dlg-field">
            Zustand
            <select value={d.zustand} disabled={readOnly} onChange={(e) => set({ zustand: e.target.value as WundZustand })}>
              <option value="frisch">frisch</option>
              <option value="versorgt">versorgt</option>
            </select>
          </label>
        </div>
      )}
      <label className="dlg-field">
        Herkunft
        <input
          value={d.herkunft}
          disabled={readOnly}
          placeholder="Woher, wann (z. B. Sitzung 14, Hinterhalt am Pass)"
          onChange={(e) => set({ herkunft: e.target.value })}
        />
      </label>
      <label className="dlg-field">
        Notiz
        <textarea value={d.notiz} rows={3} disabled={readOnly} onChange={(e) => set({ notiz: e.target.value })} />
      </label>
    </Dialog>
  );
}

/** „Which wounds heal?" — the counters' „−"; one or several at once. */
export function HeilDialog({
  open,
  schwere,
  wunden,
  onClose,
  onHeilen,
}: {
  open: boolean;
  schwere: WundSchwere;
  wunden: readonly KoerperEintrag[];
  onClose: () => void;
  onHeilen: (uids: string[], wie: 'narbe' | 'weg') => void;
}) {
  const vorschlag = () => ([...wunden].reverse().find((e) => !istPlatziert(e)) ?? wunden[wunden.length - 1])?.uid ?? '';
  const [gewaehlt, setWahl] = useState<string[]>([]);
  // Someone else may have healed one of them meanwhile.
  const wahl = gewaehlt.filter((uid) => wunden.some((e) => e.uid === uid));
  const alle = wahl.length === wunden.length;
  useLayoutEffect(() => {
    if (open) setWahl([vorschlag()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, schwere]);
  const heile = (wie: 'narbe' | 'weg') => {
    if (wahl.length) onHeilen(wahl, wie);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Welche ${schwere === 'schwer' ? 'schweren' : 'leichten'} Wunden verheilen?`}
      footer={
        <>
          <button type="button" className="small" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="danger" disabled={!wahl.length} onClick={() => heile('weg')}>
            Heilt spurlos
          </button>
          <button type="button" className="primary" disabled={!wahl.length} onClick={() => heile('narbe')}>
            Wird zur Narbe
          </button>
        </>
      }
    >
      <div className="koerper-heil-liste">
        {wunden.length > 1 && (
          <label>
            <input type="checkbox" checked={alle} onChange={() => setWahl(alle ? [] : wunden.map((e) => e.uid))} />
            <span>Alle ({wunden.length})</span>
          </label>
        )}
        {wunden.map((e) => (
          <label key={e.uid}>
            <input
              type="checkbox"
              checked={wahl.includes(e.uid)}
              onChange={(ev) => setWahl(ev.target.checked ? [...wahl, e.uid] : wahl.filter((u) => u !== e.uid))}
            />
            <KoerperIcon e={e} />
            <span>{e.titel || 'Wunde'}</span>
            <span className="muted">· {stelleText(e) ?? 'Ort offen'}</span>
          </label>
        ))}
      </div>
    </Dialog>
  );
}

/**
 * The two wound counters (light/heavy), counted from the Körper list. „+"
 * adds a fresh wound without a place; „−" asks which wound heals and how.
 * Used by the sidebar (always editable, like before) and the Körper tab.
 */
export function WundZaehler({ editierbar, mitOrtHinweis = false }: { editierbar: boolean; mitOrtHinweis?: boolean }) {
  const { data, update } = useChar();
  const list = data.koerper;
  const zahlen = wundZahlen(list);
  const [heilSchwere, setHeilSchwere] = useState<WundSchwere | null>(null);
  const plus = (schwere: WundSchwere) => update('koerper', [...list, makeKoerperEintrag({ art: 'wunde', schwere, zustand: 'frisch' })]);
  const reihe = (schwere: WundSchwere, ico: string, name: string) => {
    const wunden = list.filter((e) => e.art === 'wunde' && e.schwere === schwere);
    const offen = wunden.filter((e) => !istPlatziert(e)).length;
    const n = schwere === 'schwer' ? zahlen.big : zahlen.small;
    return (
      <div className="side-wound-row" title={name}>
        <span aria-hidden>{ico}</span>
        {editierbar && (
          <button type="button" className="small" disabled={n === 0} onClick={() => setHeilSchwere(schwere)} aria-label={`${name}: verheilt`}>
            −
          </button>
        )}
        <span className="side-wound-value">{n}</span>
        {editierbar && (
          <button type="button" className="small" onClick={() => plus(schwere)} aria-label={`${name}: eine dazu`}>
            +
          </button>
        )}
        {mitOrtHinweis && offen > 0 && <span className="muted koerper-ohne-ort">({offen} ohne Ort)</span>}
      </div>
    );
  };
  return (
    <>
      <div className={`side-wounds${mitOrtHinweis ? ' koerper-wunden' : ''}`}>
        {reihe('leicht', '🩹', 'Leichte Wunden')}
        {reihe('schwer', '💥', 'Schwere Wunden')}
      </div>
      <HeilDialog
        open={heilSchwere !== null}
        schwere={heilSchwere ?? 'leicht'}
        wunden={list.filter((e) => e.art === 'wunde' && e.schwere === heilSchwere)}
        onClose={() => setHeilSchwere(null)}
        onHeilen={(uids, wie) => update('koerper', heilen(list, uids, wie))}
      />
    </>
  );
}
