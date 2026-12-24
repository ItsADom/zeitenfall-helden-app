import { patchAbgleichen } from '@shared/abgleich';
import { useEffect, useState } from 'react';
import type { KoerperArt, KoerperEintrag, KoerperForm } from '@shared/koerper';
import {
  ANSICHTEN_JE_FAMILIE,
  KOERPERFORMEN,
  KOERPERFORM_LABELS,
  KOERPER_ARTEN,
  KOERPER_ART_LABELS,
  familieVon,
  istPlatziert,
  makeKoerperEintrag,
  passtZurForm,
  teilZone,
} from '@shared/koerper';
import { useDialogeOffen, useDisplayMode } from '../components/displayMode';
import type { NeueStelle } from '../components/koerper';
import { ART_FARBE, KoerperEintragDialog, KoerperFigur, KoerperIcon, WundZaehler, heilen, stelleText } from '../components/koerper';
import { usePersistedState } from '../components/persist';
import { useChar } from '../pages/Character';

// Tab „Körper": where on the body this sheet has wounds, scars and marks
// (the original paper sheet's body page; mockup in docs/concepts/body-map-
// mockup). With a kind of mark chosen, a click on the figure sets a point and
// a drag a line; both open the entry dialog and put the choice away again.
// Marks move only while „Verschieben" is on. With neither, the figure does
// nothing but open marks, so a stray click changes nothing. The wound entries
// are the wound counters (sidebar, VTT). Zone display and the shaded style
// are the viewer's own preferences (localStorage), not sheet data.

type DialogZustand = { eintrag: KoerperEintrag; neu: boolean } | null;

export default function KoerperTab() {
  const { data, update } = useChar();
  const mode = useDisplayMode();
  const editierbar = useDialogeOffen();
  const kannOeffnen = mode !== 'print';
  const list = data.koerper;
  const form: KoerperForm = data.koerperform;
  const ansichten = ANSICHTEN_JE_FAMILIE[familieVon(form)];

  // Deliberately not remembered: the figure starts out inert.
  const [werkzeug, setWerkzeug] = useState<KoerperArt | 'verschieben' | null>(null);
  const [zonen, setZonen] = usePersistedState('koerper.zonen', false);
  const [schattiert, setSchattiert] = usePersistedState('koerper.schattiert', false);
  const [versteckt, setVersteckt] = useState<Set<KoerperArt>>(new Set());
  const [hl, setHl] = useState<string | null>(null);
  const [dlg, setDlg] = useState<DialogZustand>(null);
  // uid of the entry whose place is being picked on the figure.
  const [platzieren, setPlatzieren] = useState<string | null>(null);
  const platzEintrag = platzieren ? list.find((e) => e.uid === platzieren) : undefined;

  const aktiv = platzieren !== null || werkzeug !== null;
  useEffect(() => {
    if (!aktiv) return;
    const onKey = (e: KeyboardEvent) => {
      // An open dialog takes the Escape for itself.
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      setPlatzieren(null);
      setWerkzeug(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aktiv]);

  const patch = (uid: string, p: Partial<KoerperEintrag>) => update('koerper', list.map((e) => (e.uid === uid ? { ...e, ...p } : e)));
  // The dialog hands back the whole entry; of an existing one only what the
  // dialog changed is applied, on top of the current state.
  const mitDialog = (e: KoerperEintrag) =>
    list.map((x) => (x.uid === e.uid ? { ...x, ...patchAbgleichen(dlg?.eintrag.uid === e.uid && !dlg.neu ? dlg.eintrag : x, e, x) } : x));
  const speichern = (e: KoerperEintrag) => update('koerper', list.some((x) => x.uid === e.uid) ? mitDialog(e) : [...list, e]);

  const onNeu = (s: NeueStelle) => {
    if (platzEintrag) {
      patch(platzEintrag.uid, s);
      setPlatzieren(null);
      return;
    }
    if (!werkzeug || werkzeug === 'verschieben') return;
    setDlg({ eintrag: makeKoerperEintrag({ art: werkzeug, ...s }), neu: true });
    setWerkzeug(null);
  };

  // What the figure shows: the list, filtered by type, plus a just-drawn
  // entry while its dialog is open (so the mark is visible meanwhile).
  const gezeigt = [...list, ...(dlg?.neu ? [dlg.eintrag] : [])].filter((e) => !versteckt.has(e.art));
  const wunden = list.filter((e) => e.art === 'wunde');
  const male = list.filter((e) => e.art !== 'wunde');
  const unpassend = list.filter((e) => istPlatziert(e) && !passtZurForm(e, form)).length;

  const stelleZelle = (e: KoerperEintrag) => {
    if (!istPlatziert(e)) {
      return (
        <>
          <span className="koerper-badge koerper-badge--offen">Ort offen</span>
          {editierbar && (
            <button
              type="button"
              className="small koerper-ort-knopf"
              onClick={() => {
                setWerkzeug(null);
                setPlatzieren(e.uid);
              }}
            >
              Ort festlegen
            </button>
          )}
        </>
      );
    }
    if (!passtZurForm(e, form)) {
      return (
        <>
          {e.ansicht !== '' && teilZone(e.ansicht, e.teil)}{' '}
          <span className="koerper-badge" title="Dieser Eintrag liegt an einer Stelle, die die gewählte Körperform nicht hat. Er bleibt erhalten und erscheint wieder, sobald die Körperform passt.">
            passt nicht zur Körperform
          </span>
        </>
      );
    }
    return stelleText(e);
  };

  const zeile = (e: KoerperEintrag, extra: React.ReactNode) => (
    <tr
      key={e.uid}
      className={[kannOeffnen && 'abil-editable', hl === e.uid && 'koerper-zeile--hl'].filter(Boolean).join(' ') || undefined}
      onPointerEnter={() => setHl(e.uid)}
      onPointerLeave={() => setHl(null)}
      onClick={(ev) => {
        if (!kannOeffnen) return;
        if (ev.target instanceof Element && ev.target.closest('button')) return;
        setDlg({ eintrag: e, neu: false });
      }}
      title={kannOeffnen ? 'Klicken zum Öffnen' : undefined}
    >
      <td className="koerper-icon-zelle">
        <KoerperIcon e={e} />
      </td>
      <td>{e.titel || <span className="muted">{KOERPER_ART_LABELS[e.art]}</span>}</td>
      {extra}
      <td>{stelleZelle(e)}</td>
      <td className="muted">{e.herkunft}</td>
    </tr>
  );

  const hinweis =
    platzEintrag || !editierbar ? null
    : werkzeug === 'verschieben' ? 'Markierungen lassen sich jetzt an eine andere Stelle ziehen. Escape oder ein zweiter Klick auf „Verschieben“ beendet das.'
    : werkzeug ? 'Ein Klick auf den Körper setzt einen Punkt, Ziehen zeichnet einen Strich (z. B. eine Narbe). Escape oder ein zweiter Klick auf die Art bricht ab.'
    : 'Neue Markierung: erst oben die Art wählen, dann auf den Körper klicken. Ein Klick auf eine Markierung öffnet ihren Eintrag.';

  return (
    <>
      <div className="koerper-layout">
        <section className={`panel koerper-figur-panel${platzEintrag ? ' koerper-figur-panel--platzieren' : ''}`}>
          {editierbar && !platzEintrag && (
            <div className="koerper-werkzeuge" role="group" aria-label="Markierungen setzen und verschieben">
              <span className="muted">Neu setzen</span>
              {KOERPER_ARTEN.map((a) => (
                <button
                  key={a}
                  type="button"
                  className={`koerper-chip${werkzeug === a ? ' koerper-chip--an' : ''}`}
                  aria-pressed={werkzeug === a}
                  onClick={() => setWerkzeug(werkzeug === a ? null : a)}
                >
                  <span className="koerper-sw" style={{ background: ART_FARBE[a] }} />
                  {KOERPER_ART_LABELS[a]}
                </button>
              ))}
              {list.some((e) => istPlatziert(e) && passtZurForm(e, form)) && (
                <button
                  type="button"
                  className={`koerper-chip${werkzeug === 'verschieben' ? ' koerper-chip--an' : ''}`}
                  aria-pressed={werkzeug === 'verschieben'}
                  title="Vorhandene Markierungen an eine andere Stelle ziehen"
                  onClick={() => setWerkzeug(werkzeug === 'verschieben' ? null : 'verschieben')}
                >
                  ✥ Verschieben
                </button>
              )}
            </div>
          )}
          {platzEintrag && (
            <div className="koerper-platzieren">
              <strong>Stelle wählen</strong> für „{platzEintrag.titel || KOERPER_ART_LABELS[platzEintrag.art]}“
              <button type="button" className="small" onClick={() => setPlatzieren(null)}>
                Abbrechen
              </button>
            </div>
          )}
          <div className={`koerper-views${familieVon(form) === 'vierbeiner' ? ' koerper-views--breit' : ''}`}>
            {ansichten.map((a) => (
              <KoerperFigur
                key={a}
                form={form}
                ansicht={a}
                eintraege={gezeigt}
                zeichnen={!platzEintrag && werkzeug !== null && werkzeug !== 'verschieben'}
                verschieben={!platzEintrag && werkzeug === 'verschieben'}
                platzieren={!!platzEintrag}
                hl={hl}
                onHl={setHl}
                onNeu={onNeu}
                onVerschieben={(uid, s) => patch(uid, s)}
                onOeffnen={
                  kannOeffnen
                    ? (uid) => {
                        const e = list.find((x) => x.uid === uid);
                        if (e) setDlg({ eintrag: e, neu: false });
                      }
                    : undefined
                }
                zonen={zonen}
                schattiert={schattiert}
              />
            ))}
          </div>
          {hinweis && <p className="muted koerper-hinweis">{hinweis}</p>}
        </section>

        {mode !== 'print' && (
          <aside className="koerper-seite">
            <div className="panel">
              <h3>Wunden</h3>
              <WundZaehler editierbar={mode !== 'inspect'} mitOrtHinweis />
              <p className="muted koerper-hinweis">
                Dieselben Zähler wie in der Seitenleiste und an der Marke am Tisch. Jede Wunde ist zugleich ein Eintrag hier; „+“ trägt eine
                Wunde ohne Ort ein, die Stelle lässt sich später nachtragen.
              </p>
            </div>
            <div className="panel">
              <h3>Darstellung</h3>
              <label className="dlg-field">
                Körperform
                <select value={form} disabled={!editierbar} onChange={(e) => update('koerperform', e.target.value as KoerperForm)}>
                  {KOERPERFORMEN.map((k) => (
                    <option key={k} value={k}>
                      {KOERPERFORM_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
              {unpassend > 0 && (
                <p className="muted koerper-hinweis">
                  {unpassend === 1 ? 'Ein Eintrag passt' : `${unpassend} Einträge passen`} nicht zu dieser Körperform und{' '}
                  {unpassend === 1 ? 'steht' : 'stehen'} nur in der Liste.
                </p>
              )}
              <label className="koerper-check">
                <input type="checkbox" checked={zonen} onChange={(e) => setZonen(e.target.checked)} /> Zonen zeigen
              </label>
              <label className="koerper-check">
                <input type="checkbox" checked={schattiert} onChange={(e) => setSchattiert(e.target.checked)} /> Schattiert
              </label>
              {list.length > 0 && (
                <div className="koerper-werkzeuge koerper-filter" role="group" aria-label="Anzeigen">
                  {KOERPER_ARTEN.filter((a) => list.some((e) => e.art === a)).map((a) => (
                    <button
                      key={a}
                      type="button"
                      className={`koerper-chip${versteckt.has(a) ? ' koerper-chip--aus' : ''}`}
                      aria-pressed={!versteckt.has(a)}
                      title={versteckt.has(a) ? 'Am Körper einblenden' : 'Am Körper ausblenden'}
                      onClick={() =>
                        setVersteckt((v) => {
                          const n = new Set(v);
                          if (n.has(a)) n.delete(a);
                          else n.add(a);
                          return n;
                        })
                      }
                    >
                      <span className="koerper-sw" style={{ background: ART_FARBE[a] }} />
                      {KOERPER_ART_LABELS[a]} {list.filter((e) => e.art === a).length}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      <div className="panel">
        <h3 className="has-actions">
          <span className="panel-title">Wunden</span>
          {wunden.length > 0 && <span className="muted panel-info">· {wunden.length}</span>}
          <span className="head-rule" aria-hidden />
        </h3>
        {wunden.length === 0 ? (
          <p className="muted">Keine Wunden.</p>
        ) : (
          <div className="table-wrap">
            <table className="sheet koerper-tab">
              <thead>
                <tr>
                  <th aria-label="Symbol" />
                  <th>Bezeichnung</th>
                  <th>Schwere</th>
                  <th>Zustand</th>
                  <th>Stelle</th>
                  <th>Herkunft</th>
                </tr>
              </thead>
              <tbody>
                {wunden.map((e) =>
                  zeile(
                    e,
                    <>
                      <td>{e.schwere}</td>
                      <td>
                        <span className={`koerper-badge koerper-badge--${e.zustand}`}>{e.zustand}</span>
                      </td>
                    </>,
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <h3 className="has-actions">
          <span className="panel-title">Narben &amp; Male</span>
          {male.length > 0 && <span className="muted panel-info">· {male.length}</span>}
          <span className="head-rule" aria-hidden />
        </h3>
        {male.length === 0 ? (
          <p className="muted">Keine Narben oder Male.</p>
        ) : (
          <div className="table-wrap">
            <table className="sheet koerper-tab">
              <thead>
                <tr>
                  <th aria-label="Symbol" />
                  <th>Bezeichnung</th>
                  <th>Art</th>
                  <th>Stelle</th>
                  <th>Herkunft</th>
                </tr>
              </thead>
              <tbody>{male.map((e) => zeile(e, <td>{KOERPER_ART_LABELS[e.art]}</td>))}</tbody>
            </table>
          </div>
        )}
      </div>

      <KoerperEintragDialog
        // Closes when someone else removes the entry (a wound healed at the table).
        open={dlg !== null && (dlg.neu || list.some((e) => e.uid === dlg.eintrag.uid))}
        eintrag={dlg?.eintrag ?? null}
        neu={dlg?.neu ?? false}
        readOnly={!editierbar}
        onClose={() => setDlg(null)}
        onSave={speichern}
        onDelete={() => dlg && update('koerper', list.filter((e) => e.uid !== dlg.eintrag.uid))}
        onOrtSetzen={(e) => {
          speichern(e);
          setDlg(null);
          setWerkzeug(null);
          setPlatzieren(e.uid);
        }}
        onHeilen={(e, wie) => update('koerper', heilen(mitDialog(e), [e.uid], wie))}
      />
    </>
  );
}
