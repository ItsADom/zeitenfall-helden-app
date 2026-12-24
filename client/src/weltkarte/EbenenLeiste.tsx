// Sidebar section "Ebenen" (phase 4): switch drawn layers on and off and read
// their legend. Clicking a legend entry highlights its shapes on the map and
// dims the rest of that layer, until clicked again. For the GM it is also
// where drawing starts: a new layer, and per layer the draw modes (desktop
// only, hidden for touch in CSS).
import type { FormArt, KartenEbene } from 'shared';
import type { KartenGruppe } from './api';
import { WeitereEbenen, geltungText } from './EbeneGeltung';
import { LegendenEditor } from './LegendenEditor';
import type { EbenenUebersicht, Hervorhebung } from './ebenen';

/** A layer's draw or edit mode. */
export interface Zeichenmodus {
  ebeneId: number;
  art: FormArt | 'bearbeiten';
}

export function EbenenLeiste({
  uebersicht,
  aus,
  setzeAus,
  hervor,
  setzeHervor,
  zu,
  setzeZu,
  zeichnen,
  onZeichnen,
  onNeueEbene,
  onEbeneErsetzt,
  onEbeneGeloescht,
  onFehler,
  gruppen = [],
  blick = null,
  weitere = [],
  onGilt,
}: {
  uebersicht: EbenenUebersicht[];
  aus: ReadonlySet<number>;
  setzeAus: (ebeneId: number, aus: boolean) => void;
  hervor: Hervorhebung | null;
  setzeHervor: (h: Hervorhebung | null) => void;
  zu: boolean;
  setzeZu: (zu: boolean) => void;
  /** GM: the active draw mode. */
  zeichnen?: Zeichenmodus | null;
  /** GM: start or stop a draw mode; given = the viewer may draw. */
  onZeichnen?: (m: Zeichenmodus | null) => void;
  onNeueEbene?: () => void;
  /** GM, edit mode: a layer or legend change came back, or the layer is gone. */
  onEbeneErsetzt?: (e: KartenEbene) => void;
  onEbeneGeloescht?: () => void;
  onFehler?: (text: string) => void;
  /** GM: the fixed groups. */
  gruppen?: KartenGruppe[];
  /** GM lens: the group in view, the layers that don't concern it, and the switch for one layer. */
  blick?: KartenGruppe | null;
  weitere?: KartenEbene[];
  onGilt?: (ebeneId: number, gilt: boolean) => Promise<void>;
}) {
  if (!uebersicht.length && !onNeueEbene) return null;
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
        {onNeueEbene && (
          <button type="button" className="wk-linkknopf wk-nur-maus" onClick={onNeueEbene}>
            + Ebene
          </button>
        )}
      </div>
      {!zu && (
        <div className="wk-sektion-inhalt">
          {!uebersicht.length && (
            <p className="wk-dialog-hinweis">
              {blick && weitere.length ? `Keine Ebene gilt für ${blick.name}.` : 'Noch keine Ebenen auf dieser Karte.'}
            </p>
          )}
          {uebersicht.map(({ ebene, legende }) => {
            const istAus = aus.has(ebene.id);
            // Without a lens a note says which groups a limited layer concerns.
            const nurFuer = !blick && ebene.gm ? geltungText(ebene.gm.gilt, gruppen) : null;
            return (
              <div key={ebene.id} className={`wk-ebene${istAus ? ' wk-ebene--aus' : ''}`}>
                <div className="wk-ebene-zeile">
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
                  {blick && onGilt && (
                    <button
                      type="button"
                      className="wk-linkknopf"
                      title={`Gilt nicht für ${blick.name}: hier und für die Gruppe ausblenden`}
                      aria-label={`„${ebene.name}“ für ${blick.name} ausblenden`}
                      onClick={() => void onGilt(ebene.id, false)}
                    >
                      Ausblenden
                    </button>
                  )}
                </div>
                {nurFuer && <div className="wk-ebene-geltung">{nurFuer}</div>}
                {onZeichnen && (
                  <div className="wk-ebene-werkzeuge wk-nur-maus" role="group" aria-label={`In „${ebene.name}“ zeichnen`}>
                    {(['flaeche', 'linie', 'bearbeiten'] as const).map((art) => {
                      const an = zeichnen?.ebeneId === ebene.id && zeichnen.art === art;
                      return (
                        <button
                          key={art}
                          type="button"
                          className={an ? 'small wk-an' : 'small'}
                          aria-pressed={an}
                          onClick={() => onZeichnen(an ? null : { ebeneId: ebene.id, art })}
                        >
                          {art === 'flaeche' ? '⬠ Fläche' : art === 'linie' ? '〰 Linie' : '✎ Bearbeiten'}
                        </button>
                      );
                    })}
                  </div>
                )}
                {zeichnen?.ebeneId === ebene.id && zeichnen.art === 'bearbeiten' && onEbeneErsetzt ? (
                  <LegendenEditor
                    ebene={ebene}
                    gruppen={gruppen}
                    onErsetzt={onEbeneErsetzt}
                    onGeloescht={() => onEbeneGeloescht?.()}
                    onFehler={(t) => onFehler?.(t)}
                  />
                ) : legende.length > 0 && (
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
          {blick && onGilt && <WeitereEbenen key={blick.id} ebenen={weitere} gruppe={blick} onHinzu={(id) => onGilt(id, true)} />}
        </div>
      )}
    </section>
  );
}
