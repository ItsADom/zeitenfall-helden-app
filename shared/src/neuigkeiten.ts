// Types of the "What's new" panel. Its texts live on the server only
// (server/src/neuigkeiten.ts): like the changelog drafts, they must not be
// readable in the public script before the release.

/** Where a slide's button leads (resolved in client/src/components/Neuigkeiten.tsx). */
export type NeuigkeitZiel = 'karte' | 'kalender' | 'koerper' | 'ausruestung' | 'suche' | 'abzug' | 'uebersicht' | 'changelog';

export interface NeuigkeitFolie {
  /** Name of the picture; served per colour mode as `<bild>-hell` and `<bild>-dunkel`. */
  bild?: string;
  titel: string;
  /** Small label beside the title. */
  marke?: 'Spielleitung' | 'Demnächst';
  text?: string;
  liste?: { titel: string; text: string }[];
  knopf?: { text: string; ziel: NeuigkeitZiel };
}

/** GET /api/neuigkeiten. No slides: nothing is released, the panel doesn't exist. */
export interface NeuigkeitenAntwort {
  gesehen: boolean;
  folien: NeuigkeitFolie[];
}
