import { useEffect, useState } from 'react';
import type { AufraeumLauf, BilderAufraeumStatus } from 'shared';
import { ApiError, apiGet, apiPost } from '../api';
import { Dialog } from './Dialog';

// The "Verwaiste Bilder" part of the Wartung tab: what the orphan image sweep
// (server/src/assets/sweep.ts) did last, what sits in quarantine, and the two
// decisions only an admin may take when a guard stopped it.

const BESITZER_NAME: Record<string, string> = {
  wiki: 'Wiki-Seite',
  character: 'Charakter',
  group: 'Gruppe',
  user: 'Nutzer (Benachrichtigungston)',
  board: 'Spieltisch',
  house: 'Haus',
  map: 'Karte',
};

const besitzer = (typ: string, id: number) => `${BESITZER_NAME[typ] ?? typ} ${id}`;
const datum = (ms: number) => new Date(ms).toLocaleString('de-DE');
const tag = (ms: number) => new Date(ms).toLocaleDateString('de-DE');
const groesse = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

type Aktion = 'paar' | 'ohne-bremse';

function LaufText({ lauf, paarObenGezeigt }: { lauf: AufraeumLauf; paarObenGezeigt: boolean }) {
  const wann = `Letzter Lauf am ${datum(lauf.zeit)}`;
  switch (lauf.art) {
    case 'aufgeraeumt':
      return (
        <p>
          ✓ {wann}:{' '}
          {lauf.bilderVerschoben === 0 && lauf.endgueltigGeloescht === 0
            ? 'nichts zu tun.'
            : [
                lauf.bilderVerschoben > 0 && `${lauf.bilderVerschoben} Bild(er) von ${lauf.verwaistAnzahl} Besitzer(n) in Quarantäne verschoben`,
                lauf.endgueltigGeloescht > 0 && `${lauf.endgueltigGeloescht} Bild(er) nach Ablauf der Quarantäne endgültig gelöscht`,
              ]
                .filter(Boolean)
                .join(', ') + '.'}
        </p>
      );
    case 'paar':
      return (
        <p className="error">
          ✗ {wann}: übersprungen{paarObenGezeigt ? ', siehe oben.' : `. ${lauf.meldung}`}
        </p>
      );
    case 'gebremst':
      return (
        <p className="error">
          ✗ {wann}: gebremst. {lauf.meldung}
        </p>
      );
    case 'fehler':
      return (
        <p className="error">
          ✗ {wann}: fehlgeschlagen. {lauf.meldung}
        </p>
      );
  }
}

export function BilderAufraeumen() {
  const [status, setStatus] = useState<BilderAufraeumStatus | null>(null);
  const [fehler, setFehler] = useState('');
  const [frage, setFrage] = useState<Aktion | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    let aktuell = true;
    apiGet<BilderAufraeumStatus>('/api/admin/bilder-aufraeumen')
      .then((s) => {
        if (aktuell) setStatus(s);
      })
      .catch((e) => {
        if (aktuell) setFehler(e instanceof ApiError ? e.message : 'Der Stand ließ sich nicht laden.');
      });
    return () => {
      aktuell = false;
    };
  }, []);

  const ausfuehren = async (aktion: Aktion) => {
    setFrage(null);
    setLaeuft(true);
    setFehler('');
    try {
      setStatus(await apiPost<BilderAufraeumStatus>(`/api/admin/bilder-aufraeumen/${aktion}`));
    } catch (e) {
      setFehler(e instanceof ApiError ? e.message : 'Die Anfrage ist nicht durchgekommen.');
    } finally {
      setLaeuft(false);
    }
  };

  const lauf = status?.letzterLauf ?? null;
  const gesamtBilder = status?.quarantaene.reduce((n, q) => n + q.bilder, 0) ?? 0;
  const gesamtBytes = status?.quarantaene.reduce((n, q) => n + q.bytes, 0) ?? 0;
  const tageMs = (status?.quarantaeneTage ?? 0) * 24 * 60 * 60 * 1000;

  return (
    <>
      <h2>Verwaiste Bilder</h2>
      <p className="muted">
        Bilder, deren Charakter, Wiki-Seite, Karte oder Haus es nicht mehr gibt, räumt der Server beim Start und danach
        wöchentlich weg. Sie wandern zuerst in eine Quarantäne und werden erst nach{' '}
        {status ? status.quarantaeneTage : '…'} Tagen endgültig gelöscht.
      </p>
      {fehler && <p className="error">{fehler}</p>}
      {!status && !fehler && <p>Wird geprüft …</p>}

      {status?.paarOk === null && <p className="error">Die Bilddatenbank ist nicht geöffnet.</p>}
      {status?.paarOk === false && (
        <>
          <p className="error">
            Spieldaten und Bilddatenbank gelten nicht als zusammengehörig, deshalb wird nichts aufgeräumt.{' '}
            {status.paarMeldung}
          </p>
          <p>
            Das ist richtig so, wenn der Server gerade auf eine falsche oder leere helden.db zeigt. Nach dem Zurückspielen
            einer älteren Sicherung von vor dieser Prüfung gehören die beiden aber zusammen und lassen sich hier bestätigen.
          </p>
          <button type="button" className="primary" disabled={laeuft} onClick={() => setFrage('paar')}>
            Die beiden Dateien gehören zusammen …
          </button>
        </>
      )}

      {lauf && <LaufText lauf={lauf} paarObenGezeigt={status?.paarOk === false} />}
      {lauf && lauf.art !== 'aufgeraeumt' && lauf.verwaist.length > 0 && (
        <details>
          <summary>
            {lauf.verwaistAnzahl} Besitzer ohne Eintrag in helden.db
            {lauf.verwaistAnzahl > lauf.verwaist.length && ` (die ersten ${lauf.verwaist.length})`}
          </summary>
          <p>{lauf.verwaist.map((v) => besitzer(v.ownerType, v.ownerId)).join(', ')}</p>
        </details>
      )}
      {lauf?.art === 'gebremst' && status?.paarOk && (
        <button type="button" className="primary" disabled={laeuft} onClick={() => setFrage('ohne-bremse')}>
          Trotzdem aufräumen …
        </button>
      )}

      {status && (
        <>
          <h3>Quarantäne</h3>
          {status.quarantaene.length === 0 ? (
            <p className="muted">Leer.</p>
          ) : (
            <>
              <p>
                {gesamtBilder} Bild(er) von {status.quarantaene.length} früheren Besitzer(n), zusammen {groesse(gesamtBytes)}.
                Zurückholen geht bisher nur auf dem Server (DEPLOYMENT.md, „Bilder aus der Quarantäne zurückholen").
              </p>
              <ul>
                {status.quarantaene.map((q) => (
                  <li key={`${q.ownerType}:${q.ownerId}`}>
                    {besitzer(q.ownerType, q.ownerId)}: {q.bilder} Bild(er), {groesse(q.bytes)}{' '}
                    <span className="muted">
                      (seit {tag(q.seit)}, endgültig gelöscht ab {tag(q.seit + tageMs)})
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      <Dialog
        open={frage === 'paar'}
        onClose={() => setFrage(null)}
        title="Dateien als zusammengehörig bestätigen"
        footer={
          <>
            <button type="button" className="small" onClick={() => setFrage(null)}>
              Abbrechen
            </button>
            <button type="button" className="primary" onClick={() => void ausfuehren('paar')}>
              Bestätigen und aufräumen
            </button>
          </>
        }
      >
        <p>
          Nur bestätigen, wenn der Server auf die richtige helden.db zeigt. Danach läuft das Aufräumen sofort: Jedes Bild,
          dessen Besitzer in dieser helden.db fehlt, wandert in die Quarantäne. Die Bremse bleibt dabei aktiv.
        </p>
      </Dialog>

      <Dialog
        open={frage === 'ohne-bremse'}
        onClose={() => setFrage(null)}
        title="Ohne Bremse aufräumen"
        footer={
          <>
            <button type="button" className="small" onClick={() => setFrage(null)}>
              Abbrechen
            </button>
            <button type="button" className="primary" onClick={() => void ausfuehren('ohne-bremse')}>
              Trotzdem aufräumen
            </button>
          </>
        }
      >
        <p>
          {lauf?.verwaistAnzahl ?? 0} von {lauf?.besitzerGesamt ?? 0} Bild-Besitzern fehlen in helden.db. Wenn das
          gewollt ist (etwa nach dem Löschen vieler Testcharaktere), wandern ihre Bilder jetzt einmalig in die Quarantäne
          und sind dort noch {status?.quarantaeneTage ?? 0} Tage lang zu retten.
        </p>
      </Dialog>
    </>
  );
}
