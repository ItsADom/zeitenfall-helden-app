import { useRef } from 'react';
import { begleiterArt, fremdeSpezifische, SPEZIFISCH } from '@shared/steckbrief';
import type { BegleiterArt, BioFeld } from '@shared/steckbrief';
import { useChar } from './charSheet';
import { useReadOnly } from './displayMode';
import { TextInput } from './inputs';

/** Kind of the companion whose sheet is open; null on a character's own sheet. */
export function useBegleiterArt(): BegleiterArt | null {
  const { isCompanion, data } = useChar();
  return isCompanion ? begleiterArt(data.bio.begleiterArt, data.koerperform) : null;
}

/**
 * The fields that hold something. While editing, one that was filled stays in
 * the list after being emptied, so it doesn't vanish under the cursor.
 */
export function useGefuellt(felder: readonly BioFeld[]): BioFeld[] {
  const { data, sheetId } = useChar();
  const readOnly = useReadOnly();
  const gesehen = useRef({ sheetId, keys: new Set<string>() });
  if (readOnly || gesehen.current.sheetId !== sheetId) gesehen.current = { sheetId, keys: new Set() };
  for (const [k] of felder) if (String(data.bio[k] ?? '').trim()) gesehen.current.keys.add(k);
  return felder.filter(([k]) => gesehen.current.keys.has(k));
}

/** Bond, task, riding, feeding and so on; plain information. Reading shows only what is filled in. */
export function Begleiterspezifisch({ art }: { art: BegleiterArt }) {
  const { data, update } = useChar();
  const readOnly = useReadOnly();
  const { bio } = data;
  const eigene = SPEZIFISCH[art];
  const gefuellt = useGefuellt([...eigene, ...fremdeSpezifische(art)]);
  const zeigen = readOnly ? gefuellt : [...eigene, ...gefuellt.filter(([k]) => !eigene.some(([e]) => e === k))];
  if (!zeigen.length) return null;

  const wert = (key: string) => String(bio[key] ?? '');
  const setze = (key: string, v: string) => update('bio', { ...bio, [key]: v });
  const bindung = Math.min(100, Number(wert('bindungsgrad')) || 0);

  return (
    <div className="panel">
      <h3>Begleiterspezifisch</h3>
      <div className="bio-singles">
        {zeigen.map(([key, label]) => {
          const einheit = key === 'zugkraft' ? 'kg' : '';
          return (
            <div className="bio-cell" key={key}>
              <label>{einheit && !readOnly ? `${label} (${einheit})` : label}</label>
              {key === 'bindungsgrad' ? (
                <div className="begleiter-bindung">
                  {!readOnly && (
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="Bindungsgrad"
                      value={wert(key)}
                      onChange={(e) => {
                        const v = e.target.value.replace(/\D/g, '');
                        setze(key, v === '' ? '' : String(Math.min(100, Number(v))));
                      }}
                    />
                  )}
                  <div className="last-bar" role="meter" aria-label="Bindungsgrad" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bindung}>
                    <div className="last-fill" style={{ width: `${bindung}%` }} />
                  </div>
                  {readOnly && <span className="last-num">{bindung}</span>}
                </div>
              ) : readOnly ? (
                <div className="static-value static-text">{[wert(key), einheit].filter(Boolean).join(' ')}</div>
              ) : (
                <TextInput value={wert(key)} onChange={(v) => setze(key, einheit ? v.replace(/[^\d,.]/g, '') : v)} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
