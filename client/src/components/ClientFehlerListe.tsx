import { useEffect, useState } from 'react';
import type { ClientFehler } from 'shared';
import { apiDelete, apiGet } from '../api';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';

// The "Fehler in der Oberfläche" part of the Wartung tab (server/src/clientFehler.ts).

const zeit = (ms: number) => new Date(ms).toLocaleString('de-DE');

export function ClientFehlerListe() {
  const [liste, setListe] = useState<ClientFehler[] | null>(null);
  const [fehler, setFehler] = useState('');

  useEffect(() => {
    let aktuell = true;
    apiGet<ClientFehler[]>('/api/admin/client-fehler')
      .then((l) => aktuell && setListe(l))
      .catch((e: Error) => aktuell && setFehler(e.message));
    return () => {
      aktuell = false;
    };
  }, []);

  const leeren = () =>
    void apiDelete('/api/admin/client-fehler')
      .then(() => setListe([]))
      .catch((e: Error) => setFehler(e.message));

  return (
    <>
      <h2>Fehler in der Oberfläche</h2>
      <p className="muted">Abstürze, die in einem Browser aufgetreten sind. Gleiche Fehler werden zusammengezählt, die neuesten 50 bleiben stehen.</p>
      {fehler && <p className="error">{fehler}</p>}
      {!liste && !fehler && <p>Wird geprüft …</p>}
      {liste?.length === 0 && <p>✓ Keine Fehler gemeldet.</p>}
      {liste?.map((f) => (
        <details key={f.id} className="client-fehler">
          <summary>
            {f.meldung}{' '}
            <span className="muted">
              ({f.anzahl}×, zuletzt {zeit(f.zuletzt)})
            </span>
          </summary>
          <p className="muted">
            Zuletzt auf {f.pfad} bei {f.nutzer}, zuerst am {zeit(f.zuerst)}. Browser: {f.browser}
          </p>
          <pre className="wartung-fehler">{f.stack}</pre>
        </details>
      ))}
      {!!liste?.length && (
        <ConfirmDeleteButton title="Liste leeren" onConfirm={leeren}>
          Liste leeren
        </ConfirmDeleteButton>
      )}
    </>
  );
}
