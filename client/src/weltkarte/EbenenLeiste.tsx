// Sidebar section "Ebenen" (phase 4): switch drawn layers on and off and read
// their legend. Clicking a legend entry highlights its shapes on the map and
// dims the rest of that layer, until clicked again. Viewing only; drawing and
// editing come with the edit modes.
import type { EbenenUebersicht, Hervorhebung } from './ebenen';

export function EbenenLeiste({
  uebersicht,
  aus,
  setzeAus,
  hervor,
  setzeHervor,
  zu,
  setzeZu,
}: {
  uebersicht: EbenenUebersicht[];
  aus: ReadonlySet<number>;
  setzeAus: (ebeneId: number, aus: boolean) => void;
  hervor: Hervorhebung | null;
  setzeHervor: (h: Hervorhebung | null) => void;
  zu: boolean;
  setzeZu: (zu: boolean) => void;
}) {
  if (!uebersicht.length) return null;
  const an = uebersicht.filter((u) => !aus.has(u.ebene.id)).length;
  return (
    <section className={`wk-sektion${zu ? ' wk-sektion--zu' : ''}`}>
      <div className="wk-sektion-kopf">
        <button type="button" className="wk-sektion-schalter" aria-expanded={!zu} onClick={() => setzeZu(!zu)}>
          <span className="wk-pfeil">▾</span>Ebenen
          <span className="wk-anzahl">
            ({an === uebersicht.length ? uebersicht.length : `${an} von ${uebersicht.length}`})
          </span>
        </button>
      </div>
      {!zu && (
        <div className="wk-sektion-inhalt">
          {uebersicht.map(({ ebene, legende }) => {
            const istAus = aus.has(ebene.id);
            return (
              <div key={ebene.id} className={`wk-ebene${istAus ? ' wk-ebene--aus' : ''}`}>
                <label className="wk-ebene-kopf">
                  <input
                    type="checkbox"
                    checked={!istAus}
                    onChange={(e) => {
                      setzeAus(ebene.id, !e.target.checked);
                      if (!e.target.checked && hervor?.ebeneId === ebene.id) setzeHervor(null);
                    }}
                  />
                  <span className="wk-ebene-name">{ebene.name}</span>
                </label>
                {legende.length > 0 && (
                  <div className="wk-legende">
                    {legende.map((l) => {
                      const aktiv = hervor?.ebeneId === ebene.id && hervor.schluessel === l.schluessel;
                      return (
                        <button
                          key={String(l.schluessel)}
                          type="button"
                          className={`wk-legende-zeile${aktiv ? ' wk-legende-zeile--an' : ''}`}
                          aria-pressed={aktiv}
                          disabled={istAus}
                          title={aktiv ? 'Hervorhebung aufheben' : 'Auf der Karte hervorheben'}
                          onClick={() => setzeHervor(aktiv ? null : { ebeneId: ebene.id, schluessel: l.schluessel })}
                        >
                          <span
                            className={`wk-farbfeld${l.farbe ? '' : ' wk-farbfeld--ohne'}`}
                            style={l.farbe ? { ['--c' as string]: l.farbe } : undefined}
                          />
                          <span className="wk-legende-name">{l.name}</span>
                          <span className="wk-anzahl">{l.anzahl}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
