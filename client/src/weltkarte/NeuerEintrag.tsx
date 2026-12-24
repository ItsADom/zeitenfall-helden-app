// The two fields of a new legend entry, shared by the dialog for a freshly
// drawn shape and the panel of an existing one.
import type { KartenEbene } from 'shared';

const FARBEN = ['#3a6fb5', '#b5452f', '#3f7d3f', '#d4a017', '#7a4fa0', '#c07a1a', '#2a8a8a', '#a03a6f'];
const GRENZE_NAME = 120;

/** The select's value for "make a new entry". */
export const NEUER_EINTRAG = 'neu';

/** Default colour for a new entry: the first one the layer doesn't use yet. */
export function freieFarbe(legende: KartenEbene['legende']): string {
  const benutzt = new Set(legende.map((l) => l.farbe.toLowerCase()));
  return FARBEN.find((f) => !benutzt.has(f)) ?? FARBEN[0];
}

export function NeuerEintragFelder({
  name,
  setName,
  farbe,
  setFarbe,
  autoFocus,
}: {
  name: string;
  setName: (n: string) => void;
  farbe: string;
  setFarbe: (f: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <div className="wk-formular-zeile">
      <label className="wk-formular-wachsen">
        Neuer Eintrag
        <input autoFocus={autoFocus} value={name} maxLength={GRENZE_NAME} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Farbe
        <input type="color" className="wk-farbwahl" value={farbe} onChange={(e) => setFarbe(e.target.value)} />
      </label>
    </div>
  );
}
