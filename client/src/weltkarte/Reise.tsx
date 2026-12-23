// Travel calculator: a route of legs drawn on the map (or typed by hand) and
// the plain calculation from shared (berechneReise). The page keeps the last
// route of each map in this browser (routeSpeicher.ts).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { berechneReise, GELAENDE, REISEMODI, reisetageGerundet, streckeInPx, streckeText } from 'shared';
import type { ReisemodusKey } from 'shared';
import { ReiseDialog } from '../components/ReiseDialog';
import type { KartenGruppe } from './api';
import type { Punkt } from './Karte';

/** A point of the route; `ortId` when it was snapped onto a place. */
export interface Wegpunkt extends Punkt {
  ortId?: number;
}

export interface EtappenPlan {
  punkte: Wegpunkt[];
  modus: ReisemodusKey;
  kmh: number;
  stundenProTag: number;
  gelaende: number;
  /** A distance typed by hand; null = measured from the points. */
  kmHand: number | null;
}

/** Leg colours cycle through this many CSS classes (.wk-etappe-N). */
export const ETAPPEN_FARBEN = 4;

/** Just the fields of a waypoint, without whatever else the object carries. */
export function wegpunktAus(p: Wegpunkt): Wegpunkt {
  return p.ortId === undefined ? { x: p.x, y: p.y } : { x: p.x, y: p.y, ortId: p.ortId };
}

export function neueEtappe(start: Wegpunkt | null, modus: ReisemodusKey = 'fuss'): EtappenPlan {
  const m = REISEMODI.find((x) => x.key === modus) ?? REISEMODI[0];
  return { punkte: start ? [wegpunktAus(start)] : [], modus: m.key, kmh: m.kmh, stundenProTag: m.stundenProTag, gelaende: 1, kmHand: null };
}

/** km of a leg, or null when it can't be measured (no scale and nothing typed). */
export function etappenKm(e: EtappenPlan, kmProPx: number | null): number | null {
  if (e.kmHand !== null) return e.kmHand;
  if (!kmProPx) return e.punkte.length > 1 ? null : 0;
  return streckeInPx(e.punkte) * kmProPx;
}

const n1 = (v: number) => (Number.isFinite(v) ? v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : '–');

/** "2 Tage 3,5 Std." from hours on the move at a given number of hours per day. */
function tageText(stunden: number, proTag: number): string {
  if (!Number.isFinite(stunden)) return 'kein Vorankommen';
  const tage = Math.floor(stunden / proTag + 1e-9);
  const rest = stunden - tage * proTag;
  const teile: string[] = [];
  if (tage) teile.push(`${tage} ${tage === 1 ? 'Tag' : 'Tage'}`);
  if (rest > 0.05 || !tage) teile.push(`${n1(rest)} Std.`);
  return teile.join(' ');
}

/**
 * A number field that lets the reader type freely ("3," on the way to "3,5")
 * and reports only parseable values. It follows outside changes while it
 * isn't being edited.
 */
function ZahlFeld({
  wert,
  onWert,
  min = 0,
  max,
  schritt,
  titel,
}: {
  wert: number;
  onWert: (v: number) => void;
  min?: number;
  max?: number;
  schritt?: number;
  titel?: string;
}) {
  const [text, setText] = useState(String(wert));
  const [aktiv, setAktiv] = useState(false);
  useEffect(() => {
    if (!aktiv) setText(String(wert));
  }, [wert, aktiv]);
  return (
    <input
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={schritt ?? 'any'}
      value={text}
      title={titel}
      onFocus={() => setAktiv(true)}
      onBlur={() => setAktiv(false)}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value !== '' && Number.isFinite(v) && v >= min && (max === undefined || v <= max)) onWert(v);
      }}
    />
  );
}

export function Reise({
  etappen,
  setEtappen,
  rastAlle,
  setRastAlle,
  kmProPx,
  gruppen,
  gruppeId,
  istGm,
  userId,
  onSchliessen,
}: {
  etappen: EtappenPlan[];
  setEtappen: (e: EtappenPlan[]) => void;
  rastAlle: number;
  setRastAlle: (n: number) => void;
  kmProPx: number | null;
  gruppen: KartenGruppe[];
  /** Group on screen (for the GM the one „im Blick"), suggested for the calendar. */
  gruppeId: number | null;
  istGm: boolean;
  userId: number;
  onSchliessen: () => void;
}) {
  const liste = etappen.length ? etappen : [neueEtappe(null)];
  const aendern = (i: number, teil: Partial<EtappenPlan>) =>
    setEtappen(liste.map((e, j) => (j === i ? { ...e, ...teil } : e)));

  const kms = liste.map((e) => etappenKm(e, kmProPx));
  const unbekannt = kms.some((k) => k === null);
  const ergebnis = berechneReise(
    liste.map((e, i) => ({ km: kms[i] ?? 0, kmh: e.kmh, stundenProTag: e.stundenProTag, gelaende: e.gelaende })),
    rastAlle,
  );
  const tage = ergebnis.tage;

  const [kalenderDialog, setKalenderDialog] = useState(false);
  // Belongs to the route it was entered for: gone as soon as that changes.
  const [eingetragen, setEingetragen] = useState<{ etappen: EtappenPlan[]; gruppe: number; tag: number } | null>(null);
  const hindernis = unbekannt
    ? 'Eine Etappe hat noch keine bekannte Strecke.'
    : !Number.isFinite(tage)
      ? 'Mit diesem Tempo gibt es kein Ankommen.'
      : ergebnis.km <= 0
        ? 'Noch keine Strecke.'
        : null;
  // Only a leg that was actually drawn ends at its last point.
  const schluss = liste[liste.length - 1].punkte;
  const vorlage = {
    vonOrt: liste[0].punkte[0]?.ortId ?? null,
    nachOrt: schluss.length > 1 ? (schluss[schluss.length - 1].ortId ?? null) : null,
    tage: hindernis ? 1 : reisetageGerundet(tage),
    text: `${streckeText(ergebnis.km)} · ${[...new Set(liste.map((e) => REISEMODI.find((m) => m.key === e.modus)?.name ?? ''))].join(', ')}`,
  };

  const letzterPunkt = () => {
    for (let i = liste.length - 1; i >= 0; i--) {
      const p = liste[i].punkte;
      if (p.length) return p[p.length - 1];
    }
    return null;
  };

  return (
    <aside className="wk-detail wk-reise" aria-label="Reiserechner">
      <button type="button" className="wk-x" title="Schließen" aria-label="Schließen" onClick={onSchliessen}>
        ×
      </button>
      <div className="wk-detail-kopf">
        <h2>Reiserechner</h2>
        <div className="wk-art">
          Auf die Karte klicken setzt Wegpunkte; ein Klick auf einen Ort rastet dort ein. Eine neue Etappe beginnt am
          letzten Punkt, z. B. für die Weiterreise per Schiff.
        </div>
      </div>
      <div className="wk-detail-inhalt">
        {!kmProPx && (
          <p className="wk-hinweistext">
            Für diese Karte ist noch kein Maßstab festgelegt. Strecken lassen sich deshalb nur von Hand eintragen.
          </p>
        )}
        {liste.map((e, i) => {
          const km = kms[i];
          const r = ergebnis.etappen[i];
          return (
            <section key={i} className={`wk-etappe wk-etappe-${i % ETAPPEN_FARBEN}`}>
              <div className="wk-etappe-kopf">
                <span>Etappe {i + 1}</span>
                {liste.length > 1 && (
                  <button type="button" className="wk-linkknopf" onClick={() => setEtappen(liste.filter((_, j) => j !== i))}>
                    entfernen
                  </button>
                )}
              </div>
              <div className="wk-etappe-felder">
                <label>
                  Strecke (km)
                  <ZahlFeld
                    wert={km === null ? 0 : Math.round(km)}
                    titel="Gemessen, von Hand überschreibbar"
                    onWert={(v) => aendern(i, { kmHand: v })}
                  />
                </label>
                <label>
                  Reiseart
                  <select
                    value={e.modus}
                    onChange={(ev) => {
                      const m = REISEMODI.find((x) => x.key === ev.target.value) ?? REISEMODI[0];
                      aendern(i, { modus: m.key, kmh: m.kmh, stundenProTag: m.stundenProTag });
                    }}
                  >
                    {REISEMODI.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Tempo (km/h)
                  <ZahlFeld wert={e.kmh} schritt={0.5} onWert={(v) => aendern(i, { kmh: v })} />
                </label>
                <label>
                  Std. pro Tag
                  <ZahlFeld wert={e.stundenProTag} min={1} max={24} onWert={(v) => aendern(i, { stundenProTag: v })} />
                </label>
                <label className="wk-etappe-breit">
                  Gelände
                  <select value={String(e.gelaende)} onChange={(ev) => aendern(i, { gelaende: Number(ev.target.value) })}>
                    {GELAENDE.map((g) => (
                      <option key={g.faktor} value={String(g.faktor)}>
                        {g.name} (×{n1(g.faktor)})
                      </option>
                    ))}
                    {!GELAENDE.some((g) => g.faktor === e.gelaende) && (
                      <option value={String(e.gelaende)}>Eigener Wert (×{n1(e.gelaende)})</option>
                    )}
                  </select>
                </label>
              </div>
              <div className="wk-etappe-ergebnis">
                {km === null ? (
                  'Strecke unbekannt'
                ) : (
                  <>
                    {streckeText(km)} · {n1(r.stunden)} Std. unterwegs · {tageText(r.stunden, e.stundenProTag)}
                  </>
                )}
                {e.kmHand !== null && (
                  <>
                    {' · '}
                    <button type="button" className="wk-linkknopf" onClick={() => aendern(i, { kmHand: null })}>
                      {kmProPx ? 'Messung verwenden' : 'Eingabe löschen'}
                    </button>
                  </>
                )}
              </div>
            </section>
          );
        })}

        <div className="wk-reise-knoepfe">
          <button type="button" className="small" onClick={() => setEtappen([...liste, neueEtappe(letzterPunkt(), 'schiff')])}>
            + Neue Etappe
          </button>
          <button
            type="button"
            className="small"
            disabled={!liste.some((e) => e.punkte.length)}
            onClick={() => {
              const neu = liste.map((e) => ({ ...e, punkte: [...e.punkte] }));
              let i = neu.length - 1;
              while (i > 0 && !neu[i].punkte.length) i--;
              neu[i].punkte.pop();
              // A follow-up leg holding only its start point is empty.
              if (i > 0 && neu[i].punkte.length <= 1 && neu[i].kmHand === null) neu.splice(i, 1);
              setEtappen(neu);
            }}
          >
            Letzten Punkt entfernen
          </button>
          <button type="button" className="small" onClick={() => setEtappen([])}>
            Leeren
          </button>
        </div>

        <label className="wk-rast">
          Rasttag alle
          <ZahlFeld wert={rastAlle} schritt={1} onWert={(v) => setRastAlle(Math.floor(v))} />
          Reisetage (0 = keine)
        </label>

        <div className="wk-summe" aria-live="polite">
          <div className="wk-summe-gross">
            ≈ {n1(tage)} {tage === 1 ? 'Tag' : 'Tage'} Reise
          </div>
          <div className="wk-hinweistext">
            {streckeText(ergebnis.km)} gesamt · {n1(ergebnis.stunden)} Std. in Bewegung · {n1(ergebnis.reisetage)} Reisetage
            {ergebnis.rasttage > 0 && ` + ${ergebnis.rasttage} ${ergebnis.rasttage === 1 ? 'Rasttag' : 'Rasttage'}`}
          </div>
          {unbekannt && <div className="wk-hinweistext">Etappen ohne bekannte Strecke zählen nicht mit.</div>}
        </div>
        {gruppen.length > 0 && (
          <div className="wk-reise-knoepfe">
            <button
              type="button"
              className="small"
              disabled={hindernis !== null}
              title={hindernis ?? 'Als Reise im Kalender einer Gruppe eintragen'}
              onClick={() => setKalenderDialog(true)}
            >
              📅 In den Kalender…
            </button>
            {eingetragen && eingetragen.etappen === etappen && (
              <span className="wk-hinweistext" role="status">
                Eingetragen.{' '}
                <Link to="/kalender" state={{ gruppe: eingetragen.gruppe, tag: eingetragen.tag }}>
                  Im Kalender zeigen
                </Link>
              </span>
            )}
          </div>
        )}
        {kalenderDialog && (
          <ReiseDialog
            gruppen={gruppen}
            gruppeStart={gruppeId}
            vorlage={vorlage}
            istGm={istGm}
            userId={userId}
            onClose={() => setKalenderDialog(false)}
            onGespeichert={(gruppe, _a, tag) => {
              setEingetragen({ etappen, gruppe, tag });
              setKalenderDialog(false);
            }}
          />
        )}
      </div>
    </aside>
  );
}
