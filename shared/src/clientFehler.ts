/** One error from a browser, as the Wartung tab shows it (server/src/clientFehler.ts). */
export interface ClientFehler {
  id: number;
  meldung: string;
  stack: string;
  /** Address without query, of the latest occurrence (like browser and nutzer). */
  pfad: string;
  browser: string;
  nutzer: string;
  anzahl: number;
  zuerst: number;
  zuletzt: number;
}
