import { Component, useEffect } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useRouteError } from 'react-router-dom';
import { meldeFehler } from '../fehlerMelden';

// What stays when a component crashes. Without a boundary React removes the
// whole app. Three of them: around the page (menu and dock survive), around the
// dock and overlays (the page survives), and on the route for everything else.
// None may use the app's own contexts: they can be what crashed.

export function Fehlerseite({ ganz = false }: { ganz?: boolean }) {
  return (
    <div className="fehlerseite" role="alert">
      <h1>Hier ist etwas schiefgegangen</h1>
      <p>
        Die Seite ließ sich nicht anzeigen. Bereits gespeicherte Daten sind davon nicht betroffen. Der Fehler wurde an die
        Verwaltung gemeldet.
      </p>
      <p>{ganz ? 'Oft hilft es, die Seite neu zu laden.' : 'Oft hilft es, die Seite neu zu laden. Alle anderen Seiten sind über das Menü weiter erreichbar.'}</p>
      <div className="fehlerseite-knoepfe">
        <button type="button" className="primary" onClick={() => window.location.reload()}>
          Neu laden
        </button>
        {ganz && (
          <button type="button" className="small" onClick={() => window.location.assign('/')}>
            Zur Startseite
          </button>
        )}
      </div>
    </div>
  );
}

interface Props {
  /** Another value clears the error. */
  ort: string;
  ersatz: ReactNode;
  children: ReactNode;
}

class Grenze extends Component<Props, { kaputt: boolean }> {
  state = { kaputt: false };

  static getDerivedStateFromError() {
    return { kaputt: true };
  }

  componentDidCatch(e: unknown) {
    meldeFehler(e);
  }

  componentDidUpdate(vorher: Props) {
    if (this.state.kaputt && vorher.ort !== this.props.ort) this.setState({ kaputt: false });
  }

  render() {
    return this.state.kaputt ? this.props.ersatz : this.props.children;
  }
}

/** Not `key={ort}`: that would rebuild healthy pages on every navigation. */
export function Fehlergrenze({ ersatz, children }: { ersatz: ReactNode; children: ReactNode }) {
  return (
    <Grenze ort={useLocation().key} ersatz={ersatz}>
      {children}
    </Grenze>
  );
}

/** `errorElement` of the route: the app itself crashed, menu included. */
export function RoutenFehler() {
  const e = useRouteError();
  useEffect(() => meldeFehler(e), [e]);
  return (
    <main>
      <Fehlerseite ganz />
    </main>
  );
}
