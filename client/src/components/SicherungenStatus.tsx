import { useEffect, useState } from 'react';
import type { SicherungsReihe, SicherungsStatus } from 'shared';
import { ApiError, apiGet } from '../api';

// The "Sicherungen" part of the Wartung tab: which backups the server holds
// and whether the newest one passed its check (server/src/backup.ts). Read
// only; restoring stays a step on the server (DEPLOYMENT.md), on purpose.

const REIHEN_NAME: Record<string, string> = {
  helden: 'Spieldaten (helden.db)',
  'helden-assets': 'Bilder (helden-assets.db)',
};

const groesse = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const takt = (stunden: number) => (stunden === 24 ? 'täglich' : stunden === 168 ? 'wöchentlich' : `alle ${stunden} Stunden`);

function Reihe({ reihe }: { reihe: SicherungsReihe }) {
  const p = reihe.letztePruefung;
  return (
    <section>
      <h3>{REIHEN_NAME[reihe.prefix] ?? reihe.prefix}</h3>
      <p className="muted">
        {takt(reihe.intervalHours)}, die letzten {reihe.keep} werden aufbewahrt
      </p>
      {p ? (
        p.ok ? (
          <p>
            ✓ Letzte Prüfung: {p.datei} am {new Date(p.zeit).toLocaleString('de-DE')} ist intakt
            {p.fkVerstoesse > 0 && <> ({p.fkVerstoesse} Fremdschlüssel-Verstöße, Datei trotzdem lesbar)</>}.
          </p>
        ) : (
          <p className="error">
            ✗ Letzte Prüfung: {p.datei} am {new Date(p.zeit).toLocaleString('de-DE')} ist beschädigt und wurde beiseitegelegt.
            Ältere Sicherungen bleiben deshalb erhalten. Meldung: {p.meldung}
          </p>
        )
      ) : (
        <p className="muted">Noch keine Prüfung gelaufen (sie läuft beim nächsten Anlegen einer Sicherung).</p>
      )}
      {reihe.dateien.length === 0 ? (
        <p className="muted">Keine Sicherungen vorhanden.</p>
      ) : (
        <ul>
          {reihe.dateien.map((d) => (
            <li key={d.datei}>
              {d.datei} <span className="muted">({groesse(d.bytes)})</span>
            </li>
          ))}
        </ul>
      )}
      {reihe.defekt.length > 0 && (
        <p className="error">Beiseitegelegt als beschädigt: {reihe.defekt.join(', ')}</p>
      )}
    </section>
  );
}

export function SicherungenStatus() {
  const [status, setStatus] = useState<SicherungsStatus | null>(null);
  const [fehler, setFehler] = useState('');

  useEffect(() => {
    let aktuell = true;
    apiGet<SicherungsStatus>('/api/admin/backups')
      .then((s) => {
        if (aktuell) setStatus(s);
      })
      .catch((e) => {
        if (aktuell) setFehler(e instanceof ApiError ? e.message : 'Der Stand der Sicherungen ließ sich nicht laden.');
      });
    return () => {
      aktuell = false;
    };
  }, []);

  return (
    <>
      <h2>Sicherungen</h2>
      {fehler && <p className="error">{fehler}</p>}
      {!status && !fehler && <p>Wird geprüft …</p>}
      {status?.reihen.map((r) => <Reihe key={r.prefix} reihe={r} />)}
    </>
  );
}
