// The panel for the shape selected in edit mode (phase 4, step 5, GM): name,
// legend entry (the "winner takes over" action), who sees it, and delete.
// It takes the place panel's slot. Without a lens it edits the canon; under
// the lens every change is the group's deviation, and each deviating field
// gets its own way back to the canon (↺). Texts are kept short on purpose
// (concept follow-up: no walls of text on this panel).
import { useEffect, useState } from 'react';
import { zeileWeichtAb } from 'shared';
import type { FormStufe, FormZeile, KartenEbene, KartenForm, ZeilenStufe, ZeitlinienForm } from 'shared';
import type { KanonFeld, KartenGruppe } from './api';
import { aendereFormen, formZumKanon, loescheForm, setzeFormStufe } from './api';
import { BestaetigenDialog } from './Dialoge';

const STUFEN: { wert: ZeilenStufe; name: string }[] = [
  { wert: 'verborgen', name: 'Verborgen' },
  { wert: 'umriss', name: 'Nur Umriss' },
  { wert: 'bekannt', name: 'Bekannt' },
];

/** What a group's row changes, in a few words. */
function abweichungText(z: FormZeile): string {
  const teile: string[] = [];
  if (z.ungueltig) teile.push('entfernt');
  if (z.punkte) teile.push('Umriss');
  if (z.name !== null) teile.push('Name');
  if (z.legendeId !== null) teile.push('Legende');
  return teile.join(', ');
}

export function FormPanel({
  ebene,
  zf,
  blick,
  gruppen,
  onAktualisiert,
  onFehler,
  onSchliessen,
}: {
  ebene: KartenEbene;
  /** The selected shape in the timeline shown. */
  zf: ZeitlinienForm;
  blick: number | null;
  /** The fixed groups (the lens's list). */
  gruppen: KartenGruppe[];
  onAktualisiert: (e: KartenEbene) => void;
  onFehler: (text: string) => void;
  onSchliessen: () => void;
}) {
  const f: KartenForm = zf.form;
  const gm = f.gm;
  const zeitlinieNur = gm?.zeitlinieGruppeId ?? null;
  const zeile = blick !== null ? gm?.zeilen.find((z) => z.gruppeId === blick) : undefined;
  const gruppenName = (id: number) => gruppen.find((g) => g.id === id)?.name ?? `Gruppe ${id}`;
  // A canon shape under the lens: changes become deviations.
  const abweichungMoeglich = blick !== null && zeitlinieNur === null;
  const [name, setName] = useState(zf.name ?? '');
  const [loeschen, setLoeschen] = useState(false);
  useEffect(() => setName(zf.name ?? ''), [f.id, zf.name]);

  const los = async (aufruf: () => Promise<KartenEbene>) => {
    try {
      onAktualisiert(await aufruf());
    } catch (e) {
      onFehler(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.');
    }
  };
  const aendern = (daten: { name?: string | null; legendeId?: number | null; fuerAlleStufe?: FormStufe | null }) =>
    los(() => aendereFormen(ebene.id, blick, [{ id: f.id, ...daten }]));
  const zumKanon = (gruppeId: number, felder?: KanonFeld[]) => los(() => formZumKanon(f.id, gruppeId, felder));
  const zurueck = (feld: KanonFeld) =>
    abweichungMoeglich && blick !== null ? (
      <button type="button" className="wk-linkknopf" title="Zurück zum Kanon" onClick={() => void zumKanon(blick, [feld])}>
        ↺ Kanon
      </button>
    ) : null;
  const nameSpeichern = () => {
    const neu = name.trim();
    if (neu !== (zf.name ?? '')) void aendern({ name: neu || null });
  };

  // Whose knowledge this panel sets: under the lens that group, for a
  // timeline-only shape its group, in the canon every fixed group.
  const wissenFuer = zeitlinieNur !== null ? [zeitlinieNur] : blick !== null ? [blick] : gruppen.map((g) => g.id);
  const abweichungen = blick === null ? (gm?.zeilen.filter(zeileWeichtAb) ?? []) : [];
  const legende = ebene.legende;
  // Under the lens a legend deviation can't say "none" (null = not deviated).
  const ohneMoeglich = !abweichungMoeglich || f.legendeId === null;
  const artName = f.art === 'flaeche' ? 'Fläche' : 'Linie';

  return (
    <aside className="wk-detail wk-formpanel" aria-label={`${artName}: ${zf.name ?? 'ohne Namen'}`}>
      <button type="button" className="wk-x" title="Auswahl aufheben" aria-label="Auswahl aufheben" onClick={onSchliessen}>
        ×
      </button>
      <div className="wk-detail-kopf">
        <h2>{zf.name ?? `${artName} ohne Namen`}</h2>
        <div className="wk-art">
          <span>{ebene.name}</span>
          <span>·</span>
          <span>
            {zeitlinieNur !== null ? `nur Zeitlinie ${gruppenName(zeitlinieNur)}` : blick !== null ? `Zeitlinie ${gruppenName(blick)}` : 'Kanon'}
          </span>
          {zf.abweichend && <span className="wk-abweichung-marke">weicht ab</span>}
        </div>
      </div>
      <div className="wk-detail-inhalt wk-formular">
        <label>
          <span className="wk-feldkopf">Name {zeile?.name != null && zurueck('name')}</span>
          <input
            value={name}
            maxLength={120}
            placeholder="ohne Namen"
            onChange={(e) => setName(e.target.value)}
            onBlur={nameSpeichern}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </label>
        <label>
          <span className="wk-feldkopf">Legende {zeile?.legendeId != null && zurueck('legende')}</span>
          <select
            value={zf.legendeId === null ? '' : String(zf.legendeId)}
            onChange={(e) => void aendern({ legendeId: e.target.value ? Number(e.target.value) : null })}
          >
            {(ohneMoeglich || zf.legendeId === null) && <option value="">Ohne Zuordnung</option>}
            {legende.map((l) => (
              <option key={l.id} value={String(l.id)}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        {zeile?.punkte && (
          <div className="wk-feldkopf">
            Umriss weicht ab {zurueck('punkte')}
          </div>
        )}
        {blick === null && zeitlinieNur === null && (
          <label>
            Für alle Gruppen
            <select
              value={gm?.fuerAlleStufe ?? ''}
              onChange={(e) => void aendern({ fuerAlleStufe: (e.target.value || null) as FormStufe | null })}
            >
              <option value="">Verborgen</option>
              <option value="umriss">Nur Umriss</option>
              <option value="bekannt">Bekannt</option>
            </select>
          </label>
        )}
        <div className="wk-abschnitt">{wissenFuer.length > 1 ? 'Wissen der Gruppen' : 'Wissen'}</div>
        <div className="wk-gruppenwissen">
          {wissenFuer.map((g) => {
            const z = gm?.zeilen.find((x) => x.gruppeId === g);
            const standard = zeitlinieNur !== null ? 'Bekannt' : `wie für alle`;
            return (
              <label key={g} className="wk-gruppenwissen-zeile">
                <span>{gruppenName(g)}</span>
                <select
                  value={z?.stufe ?? ''}
                  onChange={(e) => void los(() => setzeFormStufe(f.id, g, (e.target.value || null) as ZeilenStufe | null))}
                >
                  <option value="">{standard}</option>
                  {STUFEN.map((s) => (
                    <option key={s.wert} value={s.wert}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>
        {abweichungen.length > 0 && (
          <>
            <div className="wk-abschnitt">Abweichungen</div>
            {abweichungen.map((z) => (
              <div key={z.gruppeId} className="wk-gruppenwissen-zeile">
                <span>
                  {gruppenName(z.gruppeId)}: {abweichungText(z)}
                </span>
                <button type="button" className="wk-linkknopf" title="Zurück zum Kanon" onClick={() => void zumKanon(z.gruppeId)}>
                  ↺ Kanon
                </button>
              </div>
            ))}
          </>
        )}
        <div className="wk-formpanel-fuss">
          <button type="button" className="danger" onClick={() => setLoeschen(true)}>
            {abweichungMoeglich ? 'In dieser Zeitlinie entfernen' : 'Löschen'}
          </button>
        </div>
      </div>
      <BestaetigenDialog
        offen={loeschen}
        titel={abweichungMoeglich ? `${artName} entfernen` : `${artName} löschen`}
        zeilen={
          abweichungMoeglich && blick !== null
            ? [`„${zf.name ?? artName}“ gibt es in der Zeitlinie von ${gruppenName(blick)} dann nicht mehr. Im Kanon bleibt es.`]
            : [`„${zf.name ?? artName}“ wird für alle gelöscht.`]
        }
        knopf={abweichungMoeglich ? 'Entfernen' : 'Löschen'}
        onAbbrechen={() => setLoeschen(false)}
        onBestaetigen={async () => {
          onAktualisiert(await loescheForm(f.id, abweichungMoeglich ? blick : null));
          setLoeschen(false);
          onSchliessen();
        }}
      />
    </aside>
  );
}
