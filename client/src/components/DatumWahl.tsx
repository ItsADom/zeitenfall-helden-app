// Picks an in-game date: year as the group counts it, a block (month or
// Namenlose Tage), a day.
import { useState } from 'react';
import { BLOECKE_PRO_JAHR, blockName, blockVon, datumText, kalenderBlock } from 'shared';
import type { KalenderAnzeige } from 'shared';

/**
 * `start` only seeds the fields (give the component a `key` to seed it anew);
 * null leaves the year empty, so nothing is picked until it is typed in.
 * Reports null while the fields make no date.
 */
export function DatumWahl({ anzeige: a, start, onChange }: { anzeige: KalenderAnzeige; start: number | null; onChange: (tagNr: number | null) => void }) {
  const [felder, setFelder] = useState(() => {
    const b = blockVon(start ?? 0);
    return { jahr: start === null ? '' : String(b.jahr + a.jahrVersatz), index: b.index, tag: (start ?? 0) - b.erster + 1 };
  });
  const auswerten = (f: typeof felder) => {
    const jahr = f.jahr.trim() === '' ? NaN : Number(f.jahr);
    const b = kalenderBlock(Number.isInteger(jahr) ? jahr - a.jahrVersatz : 0, f.index);
    const tag = Math.min(f.tag, b.laenge);
    return { laenge: b.laenge, tag, tagNr: Number.isInteger(jahr) ? b.erster + tag - 1 : null };
  };
  const { laenge, tag, tagNr } = auswerten(felder);
  const aendern = (teil: Partial<typeof felder>) => {
    const neu = { ...felder, ...teil };
    setFelder(neu);
    onChange(auswerten(neu).tagNr);
  };
  return (
    <>
      <div className="kal-datumwahl">
        <label>
          Tag
          <select value={tag} onChange={(e) => aendern({ tag: Number(e.target.value) })}>
            {Array.from({ length: laenge }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}.
              </option>
            ))}
          </select>
        </label>
        <label>
          Monat
          <select value={felder.index} onChange={(e) => aendern({ index: Number(e.target.value) })}>
            {Array.from({ length: BLOECKE_PRO_JAHR }, (_, i) => (
              <option key={i} value={i}>
                {blockName(kalenderBlock(0, i), a)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Jahr{a.jahrName ? ` (${a.jahrName})` : ''}
          <input type="number" value={felder.jahr} onChange={(e) => aendern({ jahr: e.target.value })} />
        </label>
      </div>
      {tagNr !== null && <p className="kal-hinweis">{datumText(tagNr, a)}</p>}
    </>
  );
}
