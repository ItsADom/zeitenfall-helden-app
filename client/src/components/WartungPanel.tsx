import { useEffect, useState } from 'react';
import { ApiError, apiPost } from '../api';
import { useThemeControls } from '../App';
import { Dialog } from './Dialog';
import { HoldButton } from './HoldButton';
import { SicherungenStatus } from './SicherungenStatus';
import { BilderAufraeumen } from './BilderAufraeumen';
import { ClientFehlerListe } from './ClientFehlerListe';
import { useWartung } from './wartung';
import type { DeployStatus } from 'shared';

// The "Wartung" tab of the Verwaltung: the one place from which an admin can
// put a pushed commit onto this instance without an SSH session.
//
// Three gates on the way there, in this order: a notice saying what will
// happen, a short follow-up question, and a ten-second hold. The hold is last
// on purpose — it is the point of no return, so nothing is asked after it.

const HALTEDAUER_MS = 10_000;

type Schritt = 'aus' | 'hinweis' | 'rueckfrage' | 'halten';

export function WartungPanel() {
  const { starteAlsAusloeser } = useWartung();
  const { anim } = useThemeControls();
  const [verfuegbar, setVerfuegbar] = useState<boolean | null>(null);
  const [schritt, setSchritt] = useState<Schritt>('aus');
  const [fehler, setFehler] = useState('');
  const [letztes, setLetztes] = useState<DeployStatus | null>(null);

  useEffect(() => {
    let aktuell = true;
    let timer: number | undefined;
    const frage = () => fetch('/api/admin/deploy/status', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { verfuegbar?: boolean; status?: DeployStatus | null }) => {
        if (!aktuell) return;
        setVerfuegbar(d.verfuegbar === true);
        setLetztes(d.status ?? null);
        // After a rollback the page reloads as soon as the old version is back,
        // a few seconds before the script has written its verdict.
        if (d.status && ['pruefe', 'baue', 'starte'].includes(d.status.phase)) timer = window.setTimeout(frage, 5000);
      })
      .catch(() => {
        if (aktuell) setVerfuegbar(false);
      });
    void frage();
    return () => {
      aktuell = false;
      window.clearTimeout(timer);
    };
  }, []);

  const ausloesen = async () => {
    setSchritt('aus');
    setFehler('');
    try {
      // The boot id comes straight out of this response on purpose. Fetched
      // separately it could race the restart and already be the NEW one, and
      // the waiting screen would then wait forever for a change that had
      // already happened.
      const antwort = await apiPost<{ boot: string }>('/api/admin/deploy');
      starteAlsAusloeser(antwort.boot);
    } catch (e) {
      setFehler(e instanceof ApiError ? e.message : 'Der Anstoß ist nicht durchgekommen.');
    }
  };

  if (verfuegbar === null) return <p>Wird geprüft …</p>;

  if (!verfuegbar) {
    return (
      <>
        <h2>Wartung</h2>
        <p>
          Auf dieser Instanz ist das Ausrollen aus der Oberfläche nicht eingerichtet. Das ist der
          Normalfall auf einem Entwicklungsrechner — auf dem Server fehlt dann die Einstellung
          <code> HELDEN_DEPLOY_DIR</code>.
        </p>
        <ClientFehlerListe />
        <SicherungenStatus />
        <BilderAufraeumen />
      </>
    );
  }

  return (
    <>
      <h2>Wartung</h2>
      <p>
        Holt den neuesten Stand des Branches, der <strong>{window.location.host}</strong> zugeordnet
        ist, baut ihn und startet die Anwendung damit neu. Welcher Branch das ist, steht auf dem
        Server fest und lässt sich von hier aus nicht wählen.
      </p>
      <p>
        Der Vorgang dauert je nach Umfang drei bis fünf Minuten. Die Anwendung bleibt fast die ganze
        Zeit erreichbar — wirklich weg ist sie nur für ein paar Sekunden am Ende. Alle gerade
        angemeldeten Spieler bekommen eine Ansage und danach denselben Wartebildschirm.
      </p>
      <p>Gibt es nichts Neues auszurollen, passiert nichts und es wird auch nicht neu gestartet.</p>

      {fehler && <p className="error">{fehler}</p>}
      {letztes?.phase === 'fehlgeschlagen' && (
        <>
          <p className="error">
            ✗ Das letzte Ausrollen am {new Date(letztes.zeit * 1000).toLocaleString('de-DE')} ist fehlgeschlagen. Es läuft der vorige Stand.
          </p>
          {letztes.fehler && <pre className="wartung-fehler">{letztes.fehler}</pre>}
        </>
      )}

      {schritt === 'halten' ? (
        <div className="wartung-halten">
          <HoldButton
            dauerMs={HALTEDAUER_MS}
            animiert={anim}
            label="Zum Ausrollen 10 Sekunden gedrückt halten"
            laufendLabel="Loslassen bricht ab —"
            onComplete={() => void ausloesen()}
          />
          <button type="button" className="small" onClick={() => setSchritt('aus')}>
            Abbrechen
          </button>
        </div>
      ) : (
        <button type="button" className="primary" onClick={() => setSchritt('hinweis')}>
          Neue Version ausrollen …
        </button>
      )}

      <Dialog
        open={schritt === 'hinweis'}
        onClose={() => setSchritt('aus')}
        title="Neue Version ausrollen"
        footer={
          <>
            <button type="button" className="small" onClick={() => setSchritt('aus')}>
              Abbrechen
            </button>
            <button type="button" className="primary" onClick={() => setSchritt('rueckfrage')}>
              Weiter
            </button>
          </>
        }
      >
        <p>Beim Ausrollen passiert Folgendes:</p>
        <ul>
          <li>Der neueste Stand des zugeordneten Branches wird von GitHub geholt und gebaut.</li>
          <li>Danach startet die Anwendung neu — alle Verbindungen reißen für ein paar Sekunden ab.</li>
          <li>Alle angemeldeten Spieler sehen währenddessen einen Wartebildschirm.</li>
          <li>Vor dem Neustart wird die Datenbank gesichert.</li>
          <li>Scheitert der Bau, bleibt der bisherige Stand unangetastet in Betrieb. Startet die neue Version nicht, wird auf ihn zurückgeschaltet.</li>
        </ul>
      </Dialog>

      <Dialog
        open={schritt === 'rueckfrage'}
        onClose={() => setSchritt('aus')}
        title="Wirklich jetzt?"
        footer={
          <>
            <button type="button" className="small" onClick={() => setSchritt('aus')}>
              Nein, abbrechen
            </button>
            <button type="button" className="primary" onClick={() => setSchritt('halten')}>
              Ja, ausrollen
            </button>
          </>
        }
      >
        <p>
          Läuft gerade eine Spielrunde, ist jetzt vermutlich der falsche Moment — der Neustart
          unterbricht sie kurz und alle offenen, ungespeicherten Eingaben gehen verloren.
        </p>
      </Dialog>

      <ClientFehlerListe />
      <SicherungenStatus />
      <BilderAufraeumen />
    </>
  );
}
