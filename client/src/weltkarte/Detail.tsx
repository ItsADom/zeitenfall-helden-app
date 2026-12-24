// Detail panel for the selected place: what this viewer knows about it, the
// GM's reveal controls, and the group's notebook. With the GM's lens on
// ("Gruppe im Blick") the panel shows that group's world (phase 4, 2b):
// entries in three bins (known, true but unknown, other timelines folded
// away), and a GM place's type, position and name are edited in that
// group's timeline only. Without the lens it shows the canon and lists each
// group's deviations.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { EINTRAG_KATEGORIEN, eintragFach, ORT_TYPEN, ortBekannt, ortInZeitlinieFuer, ortNameFuer } from 'shared';
import type { EintragFach, EintragKategorie, KartenEintrag, KartenOrt, OrtTyp } from 'shared';
import { ConfirmDeleteButton } from '../components/ConfirmDeleteButton';
import { Dialog } from '../components/Dialog';
import type { Ansicht, KarteInfo, KartenGruppe } from './api';
import {
  aendereEintrag,
  aendereOrt,
  aendereOrtInZeitlinie,
  deckeOrtAuf,
  legeEintragAn,
  loescheEintrag,
  loescheOrt,
  ortZumKanon,
  setzeEintraegeUngueltig,
  setzeEintragGruppen,
  uebernimmEintrag,
  verbergeOrt,
  wandleOrtUm,
} from './api';
import { gruppenFarbe, kategorieName, typName } from './darstellung';
import { AufdeckenDialog, BestaetigenDialog, EintragDialog, OrtDialog } from './Dialoge';
import { Glyphe } from './glyphen';
import { OrtKarten } from './OrtKarten';

interface Props {
  ort: KartenOrt;
  ansicht: Ansicht;
  gmGesamt: boolean;
  /** GM lens: the group in view (null = none). */
  blick: number | null;
  /** Whether the group in view sees the map this place is on at all. */
  karteBekannt: boolean;
  gruppen: KartenGruppe[];
  /** Category filter inside the panel (starts as the sidebar's). */
  dKategorien: ReadonlySet<string>;
  setDKategorien: (s: Set<string>) => void;
  onSchliessen: () => void;
  /** A write answered with the place as it now looks (null = gone for this viewer). */
  onAktualisiert: (ort: KartenOrt | null, geloeschtId?: number) => void;
  onFehler: (text: string) => void;
  onVerschieben: () => void;
  /** Open the travel calculator with this place as the first waypoint. */
  onRouteAbHier: () => void;
  istGm: boolean;
  /** The maps hanging on this place (phase 2), from the page's map list. */
  karten: KarteInfo[];
  onKarteOeffnen: (id: number) => void;
  onKartenGeaendert: () => Promise<void>;
  /** GM, group place: start picking the GM place to merge it into. */
  onZusammenfuehren: () => void;
  /** Picking a merge target right now: nearby GM places as a shortcut. */
  zusammenfuehren: null | { ziele: { ort: KartenOrt; abstand: string | null }[]; onZiel: (id: number) => void; onAbbrechen: () => void };
}

export function Detail(p: Props) {
  const { ort, ansicht, gmGesamt, gruppen, blick } = p;
  const [neu, setNeu] = useState<{ kategorie: EintragKategorie; titel: string; text: string }>({
    kategorie: 'allgemein',
    titel: '',
    text: '',
  });
  const [aufdecken, setAufdecken] = useState<KartenGruppe | null>(null);
  const [bearbeite, setBearbeite] = useState<KartenEintrag | null>(null);
  const [umbenennen, setUmbenennen] = useState(false);
  const [umwandeln, setUmwandeln] = useState(false);
  const [uebernehmen, setUebernehmen] = useState<KartenEintrag | null>(null);
  // Entries start collapsed (title and category only); the panel is keyed by
  // the place, so this resets when another place is opened.
  const [offen, setOffen] = useState<ReadonlySet<number>>(new Set());
  const [eintragSuche, setEintragSuche] = useState('');
  const gruppenName = (id: number | null) => gruppen.find((g) => g.id === id)?.name ?? 'Gruppe';
  // Lens: does the group in view know this place, and which entries on it?
  const blickKenntOrt = blick !== null && p.karteBekannt && ortBekannt(ort, blick);
  const blickName = blickKenntOrt ? ortNameFuer(ort, blick) : null;
  // Which bin an entry goes into under the lens; without a lens all are "known".
  const fachVon = (e: KartenEintrag): EintragFach => {
    if (blick === null) return 'bekannt';
    const f = eintragFach(e, ort, blick);
    return f === 'bekannt' && !p.karteBekannt ? 'unbekannt' : f;
  };
  // Timelines: a GM place under the lens is edited in that group's world.
  const zeitlinie = gmGesamt && blick !== null && ort.gruppeId === null ? blick : null;
  const inZeitlinie = zeitlinie !== null ? ortInZeitlinieFuer(ort, zeitlinie) : null;
  const abweichung = zeitlinie !== null ? ort.gm?.abweichungen.find((a) => a.gruppeId === zeitlinie) : undefined;
  const typJetzt = inZeitlinie?.typ ?? ort.typ;
  const istGmEintrag = (e: KartenEintrag) => !!e.gm && e.gm.gruppeId === null;
  const ungueltigeZahl = zeitlinie !== null ? ort.eintraege.filter((e) => e.gm?.ungueltigFuer.includes(zeitlinie)).length : 0;
  // The cleanup checklist: canon GM entries still true for the group.
  const [aufraeumen, setAufraeumen] = useState(false);
  const [abgehakt, setAbgehakt] = useState<ReadonlySet<number>>(new Set());
  const pruefbar =
    zeitlinie !== null ? ort.eintraege.filter((e) => istGmEintrag(e) && !e.gm!.ungueltigFuer.includes(zeitlinie)) : [];
  const [andereOffen, setAndereOffen] = useState(false);

  const ausfuehren = async (aufruf: () => Promise<KartenOrt | null>): Promise<boolean> => {
    try {
      p.onAktualisiert(await aufruf());
      return true;
    } catch (e) {
      p.onFehler(e instanceof Error ? e.message : 'Das hat nicht geklappt.');
      return false;
    }
  };
  /** A type change in the group's world; then: which facts does it break? */
  const typInZeitlinie = async (typ: OrtTyp, name?: string) => {
    if (zeitlinie === null) return;
    const vorher = typJetzt;
    const ok = await ausfuehren(() => aendereOrtInZeitlinie(ort.id, zeitlinie, name === undefined ? { typ } : { typ, name }));
    if (ok && typ !== vorher && pruefbar.length) {
      setAbgehakt(new Set());
      setAufraeumen(true);
    }
  };

  const alleEintraege = ort.eintraege;
  const vorhanden = EINTRAG_KATEGORIEN.filter((k) => alleEintraege.some((e) => e.kategorie === k.key));
  // Same matching as the place search in the sidebar: title and text.
  const passtZu = (e: KartenEintrag, q: string) => !q || `${e.titel} ${e.text}`.toLocaleLowerCase('de').includes(q);
  const eq = eintragSuche.trim().toLocaleLowerCase('de');
  const gefiltert = (p.dKategorien.size ? alleEintraege.filter((e) => p.dKategorien.has(e.kategorie)) : alleEintraege).filter(
    (e) => passtZu(e, eq),
  );
  // Under the lens: what the group knows, then what is true but unknown to
  // it, then (folded) what belongs to other timelines.
  const bekannte = gefiltert.filter((e) => fachVon(e) === 'bekannt');
  const unbekannte = gefiltert.filter((e) => fachVon(e) === 'unbekannt');
  const andere = gefiltert.filter((e) => fachVon(e) === 'andere');
  const gezeigt = [...bekannte, ...unbekannte, ...(andereOffen ? andere : [])];
  const alleOffen = gezeigt.length > 0 && gezeigt.every((e) => offen.has(e.id));
  const umschalten = (id: number) =>
    setOffen((alt) => {
      const s = new Set(alt);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });
  // A search opens what it found, so the hit is readable at once; clearing it
  // goes back to all collapsed.
  const sucheEintraege = (wert: string) => {
    setEintragSuche(wert);
    const q = wert.trim().toLocaleLowerCase('de');
    setOffen(new Set(q ? alleEintraege.filter((e) => passtZu(e, q)).map((e) => e.id) : []));
  };
  const leer = !neu.titel.trim() && !neu.text.trim();
  // With the lens on a group that knows the place, a new GM entry starts
  // visible to that group (one request on the server).
  const aufdeckenFuer = gmGesamt && blickKenntOrt ? blick : null;

  const hinzufuegen = async () => {
    if (leer) return;
    await ausfuehren(() =>
      legeEintragAn(ort.id, ansicht, {
        ...neu,
        titel: neu.titel.trim(),
        text: neu.text.trim(),
        ...(aufdeckenFuer !== null ? { aufdecken: aufdeckenFuer } : {}),
      }),
    );
    setNeu({ kategorie: neu.kategorie, titel: '', text: '' });
  };

  // Under "Für alle" every group chip shows as on, so a click on one hides the
  // place from that group alone: the others get a reveal of their own first,
  // then "Für alle" goes off (in that order, so a failed request never hides
  // it from anyone). A group created later no longer sees it automatically.
  const ortNurOhne = async (ohne: number) => {
    for (const g of gruppen) {
      if (g.id !== ohne && !ort.gm!.aufgedeckt.some((a) => a.gruppeId === g.id)) await deckeOrtAuf(ort.id, g.id, '');
    }
    // The clicked group may hold a reveal of its own (a name of its own) too.
    if (ort.gm!.aufgedeckt.some((a) => a.gruppeId === ohne)) await verbergeOrt(ort.id, ohne);
    return aendereOrt(ort.id, null, { fuerAlle: false });
  };
  const eintragNurOhne = async (e: KartenEintrag, ohne: number) => {
    await setzeEintragGruppen(e.id, gruppen.map((g) => g.id).filter((id) => id !== ohne));
    return aendereEintrag(e.id, null, { fuerAlle: false });
  };

  // GM reveal toggles for the place itself.
  const ortSichtbarkeit = () => {
    if (!gmGesamt || !ort.gm) return null;
    if (ort.herkunft === 'gruppe') {
      return (
        <>
          <div className="wk-abschnitt">Ort der Gruppe</div>
          <div className="wk-chipzeile">
            <span className="wk-vis" style={{ ['--c' as string]: gruppenFarbe(ort.gruppeId ?? 0) }}>
              {gruppenName(ort.gruppeId)}
            </span>
          </div>
          {/* Adopting: the GM makes the group's place part of the GM's places. */}
          {!p.zusammenfuehren && (
            <div className="wk-uebernahme">
              <button type="button" className="small" title="Mit einem Ort der Spielleitung zusammenführen" onClick={p.onZusammenfuehren}>
                Zusammenführen mit …
              </button>
              <button type="button" className="small" title="Zum Ort der Spielleitung machen" onClick={() => setUmwandeln(true)}>
                In SL-Ort umwandeln
              </button>
            </div>
          )}
        </>
      );
    }
    const fuerAlle = ort.gm.fuerAlle;
    return (
      <>
        <div className="wk-abschnitt">Ort sichtbar für</div>
        <div className="wk-chipzeile">
          <button
            type="button"
            className={`wk-vis wk-vis--alle${fuerAlle ? '' : ' wk-vis--aus'}`}
            aria-pressed={fuerAlle}
            onClick={() => ausfuehren(() => aendereOrt(ort.id, null, { fuerAlle: !fuerAlle }))}
          >
            Für alle
          </button>
          {gruppen.map((g) => {
            const r = ort.gm!.aufgedeckt.find((a) => a.gruppeId === g.id);
            const an = fuerAlle || !!r;
            return (
              <button
                key={g.id}
                type="button"
                className={`wk-vis${an ? '' : ' wk-vis--aus'}`}
                style={{ ['--c' as string]: gruppenFarbe(g.id) }}
                aria-pressed={an}
                title={fuerAlle ? 'Für diese Gruppe verbergen' : r ? 'Aufdeckung zurücknehmen' : 'Für diese Gruppe aufdecken'}
                onClick={() =>
                  fuerAlle
                    ? ausfuehren(() => ortNurOhne(g.id))
                    : r
                      ? ausfuehren(() => verbergeOrt(ort.id, g.id))
                      : setAufdecken(g)
                }
              >
                {g.name}
                {r?.label ? ` („${r.label}“)` : ''}
              </button>
            );
          })}
        </div>
      </>
    );
  };

  // Canon view: how each group's world differs here, with the way back.
  const abweichungsListe = () => {
    if (!gmGesamt || blick !== null || !ort.gm || ort.gruppeId !== null) return null;
    const zeilen = gruppen
      .map((g) => {
        const a = ort.gm!.abweichungen.find((x) => x.gruppeId === g.id);
        const n = ort.eintraege.filter((e) => e.gm?.ungueltigFuer.includes(g.id)).length;
        const teile = [
          ...(a?.typ ? [typName(a.typ)] : []),
          ...(a && a.x !== null ? ['verschoben'] : []),
          ...(n ? [n === 1 ? '1 Eintrag ungültig' : `${n} Einträge ungültig`] : []),
        ];
        return { g, teile };
      })
      .filter((z) => z.teile.length);
    if (!zeilen.length) return null;
    return (
      <>
        <div className="wk-abschnitt">Abweichungen</div>
        {zeilen.map(({ g, teile }) => (
          <div key={g.id} className="wk-gruppenwissen-zeile wk-gruppenwissen-zeile--umbruch">
            <span>
              <i className="wk-gruppenpunkt" style={{ ['--c' as string]: gruppenFarbe(g.id) }} />
              {g.name}: {teile.join(' · ')}
            </span>
            <button type="button" className="wk-linkknopf" title="Zurück zum Kanon" onClick={() => void ausfuehren(() => ortZumKanon(ort.id, g.id))}>
              ↺ Kanon
            </button>
          </div>
        ))}
      </>
    );
  };

  const eintragSichtbarkeit = (e: KartenEintrag) => {
    if (gmGesamt && e.gm) {
      if (e.gm.gruppeId !== null) {
        return (
          <span className="wk-vis" style={{ ['--c' as string]: gruppenFarbe(e.gm.gruppeId) }}>
            {gruppenName(e.gm.gruppeId)}
          </span>
        );
      }
      const g = e.gm;
      return (
        <>
          <button
            type="button"
            className={`wk-vis wk-vis--alle${g.fuerAlle ? '' : ' wk-vis--aus'}`}
            aria-pressed={g.fuerAlle}
            onClick={() => ausfuehren(() => aendereEintrag(e.id, null, { fuerAlle: !g.fuerAlle }))}
          >
            Für alle
          </button>
          {gruppen.map((gr) => {
            const drin = g.gruppen.includes(gr.id);
            // An entry reaches a group only through its place: revealing it
            // to a group that doesn't know the place would do nothing.
            const gesperrt = !g.fuerAlle && !drin && !ortBekannt(ort, gr.id);
            return (
              <button
                key={gr.id}
                type="button"
                className={`wk-vis${g.fuerAlle || drin ? '' : ' wk-vis--aus'}`}
                style={{ ['--c' as string]: gruppenFarbe(gr.id) }}
                aria-pressed={g.fuerAlle || drin}
                disabled={gesperrt}
                title={
                  gesperrt
                    ? 'Der Ort ist für diese Gruppe nicht aufgedeckt'
                    : g.fuerAlle || drin
                      ? 'Für diese Gruppe verbergen'
                      : 'Für diese Gruppe aufdecken'
                }
                onClick={() =>
                  ausfuehren(() =>
                    g.fuerAlle
                      ? eintragNurOhne(e, gr.id)
                      : setzeEintragGruppen(e.id, drin ? g.gruppen.filter((x) => x !== gr.id) : [...g.gruppen, gr.id]),
                  )
                }
              >
                {gr.name}
              </button>
            );
          })}
        </>
      );
    }
    if (e.sichtbarkeit === 'alle') return <span className="wk-vis wk-vis--alle">Für alle</span>;
    if (e.sichtbarkeit === 'sl') return <span className="wk-vis wk-vis--sl">Nur Spielleitung</span>;
    return (
      <span className="wk-vis" style={{ ['--c' as string]: gruppenFarbe(ansicht ?? 0) }}>
        {gruppenName(ansicht)}
      </span>
    );
  };

  // Who sees an entry, at a glance on the collapsed row (GM view): one dot per
  // group, or one marker for "für alle" / "nur Spielleitung".
  const sichtPunkte = (e: KartenEintrag) => {
    if (!gmGesamt || !e.gm) return null;
    const g = e.gm;
    const bekannt = g.gruppen.filter((id) => gruppen.some((x) => x.id === id));
    const titel =
      g.gruppeId !== null
        ? `Notiz von ${gruppenName(g.gruppeId)}`
        : g.fuerAlle
          ? 'Für alle'
          : bekannt.length
            ? `Sichtbar für ${bekannt.map(gruppenName).join(', ')}`
            : 'Nur Spielleitung';
    return (
      <span className="wk-sicht" title={titel} aria-label={titel}>
        {g.gruppeId !== null ? (
          <i style={{ ['--c' as string]: gruppenFarbe(g.gruppeId) }} />
        ) : g.fuerAlle ? (
          <i className="wk-sicht--alle" />
        ) : bekannt.length ? (
          bekannt.map((id) => <i key={id} style={{ ['--c' as string]: gruppenFarbe(id) }} />)
        ) : (
          <i className="wk-sicht--sl" />
        )}
      </span>
    );
  };

  // One entry. Under the lens an entry from another timeline is read-only;
  // a GM entry can be marked „gilt nicht" for the group, or made valid again.
  const eintragZeile = (e: KartenEintrag, fach: EintragFach) => {
    const auf = offen.has(e.id);
    const fremd = fach === 'andere';
    const bearbeitbar = e.bearbeitbar && !fremd;
    const ungueltigHier = blick !== null && !!e.gm?.ungueltigFuer.includes(blick);
    const zeitlinienKnopf =
      gmGesamt && blick !== null && istGmEintrag(e) ? (
        <button
          type="button"
          className="wk-linkknopf"
          onClick={() =>
            void ausfuehren(() =>
              setzeEintraegeUngueltig(ort.id, blick, ungueltigHier ? { gueltig: [e.id] } : { ungueltig: [e.id] }),
            )
          }
        >
          {ungueltigHier ? 'Gilt wieder' : 'Gilt nicht mehr'}
        </button>
      ) : null;
    return (
      <article
        key={e.id}
        className={`wk-eintrag${auf ? ' wk-eintrag--offen' : ''}${gmGesamt && e.sichtbarkeit === 'sl' ? ' wk-eintrag--sl' : ''}${fach === 'unbekannt' ? ' wk-eintrag--unbekannt' : ''}${fremd ? ' wk-eintrag--andere' : ''}`}
      >
        <div className="wk-eintrag-kopf">
          <h3>
            <button type="button" className="wk-eintrag-schalter" aria-expanded={auf} onClick={() => umschalten(e.id)}>
              <span className="wk-eintrag-pfeil" aria-hidden="true">
                ▸
              </span>
              {/* An untitled entry shows the start of its text instead. */}
              <span className={`wk-eintrag-titel${e.titel ? '' : ' wk-eintrag-titel--ohne'}`}>{e.titel || e.text}</span>
            </button>
          </h3>
          {bearbeitbar ? (
            <label className="wk-kat-wahl">
              <Glyphe k={e.kategorie} />
              <select
                value={e.kategorie}
                aria-label="Kategorie"
                onChange={(ev) => ausfuehren(() => aendereEintrag(e.id, ansicht, { kategorie: ev.target.value as EintragKategorie }))}
              >
                {EINTRAG_KATEGORIEN.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="wk-kat">
              <Glyphe k={e.kategorie} />
              {kategorieName(e.kategorie)}
            </span>
          )}
          {sichtPunkte(e)}
        </div>
        {auf && e.text && <p>{e.text}</p>}
        {auf && (
          <div className="wk-meta">
            {fremd ? (
              ungueltigHier ? (
                <span className="wk-vis wk-vis--aus">Gilt hier nicht</span>
              ) : (
                e.gm?.gruppeId != null && (
                  <span className="wk-vis" style={{ ['--c' as string]: gruppenFarbe(e.gm.gruppeId) }}>
                    {gruppenName(e.gm.gruppeId)}
                  </span>
                )
              )
            ) : (
              eintragSichtbarkeit(e)
            )}
            {gmGesamt && blick === null && !!e.gm?.ungueltigFuer.length && (
              <span className="wk-ungueltig-fuer">gilt nicht für {e.gm.ungueltigFuer.map(gruppenName).join(', ')}</span>
            )}
            <span>· {e.autorName}</span>
            {(bearbeitbar || zeitlinienKnopf) && (
              <span className="wk-meta-aktionen">
                {zeitlinienKnopf}
                {bearbeitbar && gmGesamt && e.gm && e.gm.gruppeId !== null && (
                  <button type="button" className="wk-linkknopf" onClick={() => setUebernehmen(e)}>
                    Als SL-Wissen übernehmen
                  </button>
                )}
                {bearbeitbar && (
                  <>
                    <button type="button" className="wk-linkknopf" onClick={() => setBearbeite(e)}>
                      Bearbeiten
                    </button>
                    <ConfirmDeleteButton
                      className="wk-linkknopf"
                      title="Eintrag löschen"
                      onConfirm={() => ausfuehren(() => loescheEintrag(e.id, ansicht))}
                    >
                      Löschen
                    </ConfirmDeleteButton>
                  </>
                )}
              </span>
            )}
          </div>
        )}
      </article>
    );
  };

  const herkunftText =
    ort.herkunft === 'gruppe'
      ? `Ort der Gruppe ${gruppenName(ort.gruppeId)}`
      : ort.herkunft === 'alle'
        ? 'allgemein bekannt'
        : ort.herkunft === 'geheim'
          ? 'geheim'
          : ort.herkunft === 'aufgedeckt'
            ? 'teilweise aufgedeckt'
            : '';

  return (
    <aside className="wk-detail" aria-label={`Ort: ${ort.name}`}>
      <button type="button" className="wk-x" title="Schließen" aria-label="Schließen" onClick={p.onSchliessen}>
        ×
      </button>
      <div className="wk-detail-kopf">
        <h2>{blickName ?? ort.name}</h2>
        {blickName !== null && blickName !== ort.name && <div className="wk-echter-name">eigentlich „{ort.name}“</div>}
        {blick !== null && !blickKenntOrt && <div className="wk-echter-name">Für {gruppenName(blick)} unbekannt</div>}
        <div className="wk-art">
          {ort.bearbeitbar ? (
            <label className="wk-kat-wahl">
              <Glyphe k={typJetzt} />
              <select
                value={typJetzt}
                aria-label="Ortstyp"
                onChange={(e) =>
                  zeitlinie !== null
                    ? void typInZeitlinie(e.target.value as OrtTyp)
                    : void ausfuehren(() => aendereOrt(ort.id, ansicht, { typ: e.target.value as OrtTyp }))
                }
              >
                {ORT_TYPEN.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="wk-kat">
              <Glyphe k={ort.typ} />
              {typName(ort.typ)}
            </span>
          )}
          {herkunftText && <span>{herkunftText}</span>}
          {(inZeitlinie?.abweichend || ungueltigeZahl > 0) && <span className="wk-abweichung-marke">weicht ab</span>}
        </div>
        {zeitlinie !== null && (abweichung?.typ || abweichung?.x != null) && (
          <div className="wk-zeitlinie-abw">
            {abweichung.typ && (
              <span>
                Typ, Kanon: {typName(ort.typ)}{' '}
                <button type="button" className="wk-linkknopf" onClick={() => void ausfuehren(() => ortZumKanon(ort.id, zeitlinie, ['typ']))}>
                  ↺ Kanon
                </button>
              </span>
            )}
            {abweichung.x != null && (
              <span>
                Verschoben{' '}
                <button type="button" className="wk-linkknopf" onClick={() => void ausfuehren(() => ortZumKanon(ort.id, zeitlinie, ['lage']))}>
                  ↺ Kanon
                </button>
              </span>
            )}
          </div>
        )}
        {gmGesamt && ort.gm && ort.gm.aufgedeckt.some((a) => a.label) && (
          <div className="wk-bekannt-als">
            {ort.gm.aufgedeckt
              .filter((a) => a.label)
              .map((a) => (
                <div key={a.gruppeId}>
                  {gruppenName(a.gruppeId)} kennt den Ort als „{a.label}“
                </div>
              ))}
          </div>
        )}
      </div>
      <div className="wk-detail-inhalt">
        {p.zusammenfuehren && (
          <div className="wk-zielwahl">
            <div className="wk-abschnitt">Zusammenführen mit …</div>
            <p className="wk-hinweistext">Einen Ort der Spielleitung auf der Karte anklicken oder hier wählen.</p>
            {p.zusammenfuehren.ziele.length === 0 ? (
              <p className="wk-leer">Auf dieser Karte gibt es keinen Ort der Spielleitung.</p>
            ) : (
              <ul>
                {p.zusammenfuehren.ziele.map(({ ort: z, abstand }) => (
                  <li key={z.id}>
                    <button type="button" className="small" onClick={() => p.zusammenfuehren!.onZiel(z.id)}>
                      <Glyphe k={z.typ} />
                      {z.name}
                    </button>
                    {abstand && <span className="muted">{abstand}</span>}
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="wk-linkknopf" onClick={p.zusammenfuehren.onAbbrechen}>
              Abbrechen
            </button>
          </div>
        )}
        {ortSichtbarkeit()}
        {abweichungsListe()}
        <OrtKarten
          ortId={ort.id}
          ortName={ort.name}
          karten={p.karten}
          ansicht={ansicht}
          istGm={p.istGm}
          blick={blick}
          gruppen={gruppen}
          onOeffnen={p.onKarteOeffnen}
          onGeaendert={p.onKartenGeaendert}
          onFehler={p.onFehler}
        />
        <div className="wk-abschnitt-zeile">
          <div className="wk-abschnitt">Wissen</div>
          {gezeigt.length > 1 && (
            <button
              type="button"
              className="wk-linkknopf"
              onClick={() => setOffen(alleOffen ? new Set() : new Set(gezeigt.map((e) => e.id)))}
            >
              {alleOffen ? 'Alle zuklappen' : 'Alle aufklappen'}
            </button>
          )}
        </div>
        {alleEintraege.length > 3 && (
          <input
            type="search"
            className="wk-eintrag-suche"
            value={eintragSuche}
            placeholder="Einträge durchsuchen …"
            aria-label="Einträge dieses Ortes durchsuchen"
            onChange={(e) => sucheEintraege(e.target.value)}
          />
        )}
        {vorhanden.length > 1 && (
          <div className="wk-chips">
            <button
              type="button"
              className={`wk-chip${p.dKategorien.size ? '' : ' wk-chip--an'}`}
              onClick={() => p.setDKategorien(new Set())}
            >
              Alle<span className="wk-anzahl">{alleEintraege.length}</span>
            </button>
            {vorhanden.map((k) => {
              const an = p.dKategorien.has(k.key);
              return (
                <button
                  key={k.key}
                  type="button"
                  className={`wk-chip${an ? ' wk-chip--an' : ''}`}
                  aria-pressed={an}
                  onClick={() => {
                    const s = new Set(p.dKategorien);
                    if (an) s.delete(k.key);
                    else s.add(k.key);
                    p.setDKategorien(s);
                  }}
                >
                  <Glyphe k={k.key} />
                  {k.name}
                  <span className="wk-anzahl">{alleEintraege.filter((e) => e.kategorie === k.key).length}</span>
                </button>
              );
            })}
          </div>
        )}
        {gezeigt.length === 0 && andere.length === 0 && (
          <p className="wk-leer">
            {!alleEintraege.length
              ? 'Noch keine Einträge.'
              : eq
                ? `Kein Eintrag passt zu „${eintragSuche.trim()}“.`
                : 'Keine Einträge in dieser Kategorie.'}
          </p>
        )}
        {bekannte.map((e) => eintragZeile(e, 'bekannt'))}
        {unbekannte.length > 0 && blick !== null && <div className="wk-trennlinie">Noch unbekannt</div>}
        {unbekannte.map((e) => eintragZeile(e, 'unbekannt'))}
        {andere.length > 0 && (
          <button
            type="button"
            className="wk-trennlinie wk-trennlinie--knopf"
            aria-expanded={andereOffen}
            onClick={() => setAndereOffen(!andereOffen)}
          >
            {andereOffen ? '▾' : '▸'} Andere Zeitlinien ({andere.length})
          </button>
        )}
        {andereOffen && andere.map((e) => eintragZeile(e, 'andere'))}

        <div className="wk-abschnitt">Neuer Eintrag</div>
        <form
          className="wk-neu"
          onSubmit={(e) => {
            e.preventDefault();
            void hinzufuegen();
          }}
        >
          <label className="wk-kat-wahl">
            <Glyphe k={neu.kategorie} />
            <select
              value={neu.kategorie}
              aria-label="Kategorie"
              onChange={(e) => setNeu({ ...neu, kategorie: e.target.value as EintragKategorie })}
            >
              {EINTRAG_KATEGORIEN.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.name}
                </option>
              ))}
            </select>
          </label>
          <input
            value={neu.titel}
            maxLength={200}
            placeholder="Titel, z. B. Name der Person"
            aria-label="Titel"
            onChange={(e) => setNeu({ ...neu, titel: e.target.value })}
          />
          <textarea
            rows={3}
            value={neu.text}
            maxLength={20000}
            placeholder="Was ist über diesen Ort bekannt?"
            aria-label="Text"
            onChange={(e) => setNeu({ ...neu, text: e.target.value })}
          />
          <div className="wk-neu-fuss">
            <span className="wk-hinweistext">
              {gmGesamt
                ? aufdeckenFuer !== null
                  ? `Sichtbar für Spielleitung und ${gruppenName(aufdeckenFuer)}`
                  : 'Nur Spielleitung, danach aufdecken'
                : `Sichtbar für ${gruppenName(ansicht)}`}
            </span>
            <button type="submit" className="primary" disabled={leer}>
              Hinzufügen
            </button>
          </div>
        </form>

        <div className="wk-ort-aktionen">
          <button type="button" className="small" onClick={p.onRouteAbHier}>🧭 Route ab hier</button>
          {ort.bearbeitbar && (
            <>
          <button type="button" className="small" onClick={() => setUmbenennen(true)}>Umbenennen</button>
          <button type="button" className="small" onClick={p.onVerschieben}>Verschieben</button>
          {/* A place can't vanish from one timeline (its notes would go with it). */}
          {zeitlinie === null && (
          <ConfirmDeleteButton
            className="danger"
            title="Ort löschen"
            onConfirm={async () => {
              try {
                await loescheOrt(ort.id, ansicht);
                p.onAktualisiert(null, ort.id);
              } catch (e) {
                p.onFehler(e instanceof Error ? e.message : 'Das hat nicht geklappt.');
              }
            }}
          >
            Ort löschen
          </ConfirmDeleteButton>
          )}
            </>
          )}
        </div>
      </div>

      {createPortal(
        <>
      <AufdeckenDialog
        offen={!!aufdecken}
        gruppe={aufdecken?.name ?? ''}
        ortName={ort.name}
        onAbbrechen={() => setAufdecken(null)}
        onSpeichern={async (label) => {
          const ziel = aufdecken!;
          p.onAktualisiert(await deckeOrtAuf(ort.id, ziel.id, label));
          setAufdecken(null);
        }}
      />
      <EintragDialog
        offen={!!bearbeite}
        start={bearbeite ? { kategorie: bearbeite.kategorie, titel: bearbeite.titel, text: bearbeite.text } : neu}
        onAbbrechen={() => setBearbeite(null)}
        onSpeichern={async (d) => {
          p.onAktualisiert(await aendereEintrag(bearbeite!.id, ansicht, d));
          setBearbeite(null);
        }}
      />
      <EintragDialog
        offen={!!uebernehmen}
        titel="Als SL-Wissen übernehmen"
        knopf="Übernehmen"
        hinweis={
          uebernehmen?.gm?.gruppeId != null
            ? `Danach ist der Eintrag Wissen der Spielleitung: ${gruppenName(uebernehmen.gm.gruppeId)} sieht ihn weiter, kann ihn aber nicht mehr bearbeiten. Weiteren Gruppen lässt er sich wie jeder Eintrag der Spielleitung aufdecken. Der Text lässt sich vorher anpassen.`
            : undefined
        }
        start={uebernehmen ? { kategorie: uebernehmen.kategorie, titel: uebernehmen.titel, text: uebernehmen.text } : neu}
        onAbbrechen={() => setUebernehmen(null)}
        onSpeichern={async (d) => {
          p.onAktualisiert(await uebernimmEintrag(uebernehmen!.id, d));
          setUebernehmen(null);
        }}
      />
      <BestaetigenDialog
        offen={umwandeln}
        titel="In SL-Ort umwandeln"
        knopf="Umwandeln"
        zeilen={[
          `„${ort.name}“ wird ein Ort der Spielleitung, an derselben Stelle.`,
          `${gruppenName(ort.gruppeId)} sieht ihn weiter unter diesem Namen, kann ihn aber nicht mehr umbenennen, verschieben oder löschen. Ihre Notizen und Karten bleiben ihre eigenen.`,
          'Danach lässt sich der Ort umbenennen, weiteren Gruppen aufdecken oder geheim halten. Das lässt sich nicht rückgängig machen.',
        ]}
        onAbbrechen={() => setUmwandeln(false)}
        onBestaetigen={async () => {
          p.onAktualisiert(await wandleOrtUm(ort.id));
          setUmwandeln(false);
        }}
      />
      <OrtDialog
        offen={umbenennen}
        titel={zeitlinie !== null ? `Ort für ${gruppenName(zeitlinie)}` : 'Ort bearbeiten'}
        start={{ name: blickName ?? ort.name, typ: typJetzt }}
        onAbbrechen={() => setUmbenennen(false)}
        onSpeichern={async (d) => {
          if (zeitlinie !== null) {
            // The name is the group's label; unchanged, it isn't sent (an unknown place has none).
            const name = d.name !== (blickName ?? ort.name) ? d.name : undefined;
            const vorher = typJetzt;
            p.onAktualisiert(await aendereOrtInZeitlinie(ort.id, zeitlinie, name === undefined ? { typ: d.typ } : { typ: d.typ, name }));
            setUmbenennen(false);
            if (d.typ !== vorher && pruefbar.length) {
              setAbgehakt(new Set());
              setAufraeumen(true);
            }
            return;
          }
          p.onAktualisiert(await aendereOrt(ort.id, ansicht, d));
          setUmbenennen(false);
        }}
      />
      <Dialog
        open={aufraeumen}
        onClose={() => setAufraeumen(false)}
        title="Was gilt nicht mehr?"
        footer={
          <>
            <button type="button" className="small" onClick={() => setAufraeumen(false)}>
              Nichts
            </button>
            <button
              type="button"
              className="primary"
              disabled={!abgehakt.size}
              onClick={async () => {
                if (zeitlinie !== null && (await ausfuehren(() => setzeEintraegeUngueltig(ort.id, zeitlinie, { ungueltig: [...abgehakt] })))) {
                  setAufraeumen(false);
                }
              }}
            >
              Übernehmen
            </button>
          </>
        }
      >
        <div className="wk-formular">
          <p className="wk-hinweistext">Einträge der Spielleitung, die für {gruppenName(zeitlinie)} nicht mehr stimmen:</p>
          <div className="wk-checkliste">
            {pruefbar.map((e) => (
              <label key={e.id} className="wk-checkliste-zeile">
                <input
                  type="checkbox"
                  checked={abgehakt.has(e.id)}
                  onChange={() =>
                    setAbgehakt((alt) => {
                      const n = new Set(alt);
                      if (n.has(e.id)) n.delete(e.id);
                      else n.add(e.id);
                      return n;
                    })
                  }
                />
                <Glyphe k={e.kategorie} />
                <span>{e.titel || e.text}</span>
              </label>
            ))}
          </div>
        </div>
      </Dialog>
        </>,
        // The map area is its own stacking context (weltkarte.css); a dialog
        // rendered inside it would sit under the sidebar and map controls.
        document.body,
      )}
    </aside>
  );
}
