import { useChar } from './charSheet';
import { useReadOnly } from './displayMode';
import { TextInput } from './inputs';

const FUTTER = [
  ['futter', 'Futter'],
  ['futterHaeufigkeit', 'Wie oft'],
  ['futterMenge', 'Menge pro Tag'],
] as const;

/** Riding, pulling, bond and feeding of a companion; plain information. Reading shows only what is filled in. */
export function Tierwerte() {
  const { data, update } = useChar();
  const readOnly = useReadOnly();
  const { bio } = data;
  const wert = (key: string) => String(bio[key] ?? '');
  const setze = (key: string, v: string) => update('bio', { ...bio, [key]: v });
  const zeigen = (key: string) => !readOnly || wert(key).trim() !== '';
  if (!['reitbarkeit', 'zugkraft', 'bindungsgrad', ...FUTTER.map(([k]) => k)].some(zeigen)) return null;
  const bindung = Math.min(100, Number(wert('bindungsgrad')) || 0);

  const feld = (key: string, label: string, einheit = '') =>
    zeigen(key) && (
      <div className="bio-cell" key={key}>
        <label>{einheit && !readOnly ? `${label} (${einheit})` : label}</label>
        {readOnly ? (
          <div className="static-value static-text">{[wert(key), einheit].filter(Boolean).join(' ')}</div>
        ) : (
          <TextInput value={wert(key)} onChange={(v) => setze(key, einheit ? v.replace(/[^\d,.]/g, '') : v)} />
        )}
      </div>
    );

  return (
    <div className="panel">
      <h3>Tier</h3>
      <div className="bio-singles">
        {feld('reitbarkeit', 'Reitbarkeit')}
        {feld('zugkraft', 'Zugkraft', 'kg')}
        {zeigen('bindungsgrad') && (
          <div className="bio-cell">
            <label>Bindungsgrad (0 bis 100)</label>
            <div className="tier-bindung">
              {!readOnly && (
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Bindungsgrad"
                  value={wert('bindungsgrad')}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, '');
                    setze('bindungsgrad', v === '' ? '' : String(Math.min(100, Number(v))));
                  }}
                />
              )}
              <div className="last-bar" role="meter" aria-label="Bindungsgrad" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bindung}>
                <div className="last-fill" style={{ width: `${bindung}%` }} />
              </div>
              {readOnly && <span className="last-num">{bindung}</span>}
            </div>
          </div>
        )}
        {FUTTER.map(([key, label]) => feld(key, label))}
      </div>
    </div>
  );
}
