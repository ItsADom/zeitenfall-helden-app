import { useState } from 'react';
import { TRAGLAST_BONUS_KEY, lastInfo } from '@shared/items';
import { useChar } from '../pages/Character';
import { BonusWert } from './BonusWert';
import { FeldDialog } from './FeldDialog';
import { useDialogeOffen } from './displayMode';

const kg = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 3 });

/** Carried load against the maximum, on the Inventar and Ausrüstung tabs. */
export function TraglastPanel() {
  const { data, update, stats } = useChar();
  const kannAendern = useDialogeOffen();
  const [offen, setOffen] = useState(false);
  const bonus = data.meta.traglastBonus;
  const load = lastInfo(data.items, data.attributes, bonus, stats);
  const pct = load.max > 0 ? Math.min(100, (load.getragen / load.max) * 100) : 0;
  return (
    <div className="panel">
      <h3>Traglast</h3>
      <div className={`last-meter${load.ueberladen ? ' over' : ''}`}>
        <div className="last-bar" aria-hidden>
          <div className="last-fill" style={{ width: `${pct}%` }} />
        </div>
        <div className="last-num">
          <strong>{kg(load.getragen)}</strong> / <BonusWert quellen={stats.quellen[TRAGLAST_BONUS_KEY]}>{kg(load.max)}</BonusWert> kg
          {load.ueberladen && <span className="last-warn"> · überladen</span>}
          {kannAendern && (
            <button
              type="button"
              className="small last-bonus"
              title="Zusatz auf die maximale Traglast (kg). Additiv, darf negativ sein."
              onClick={() => setOffen(true)}
            >
              Bonus {bonus > 0 ? `+${kg(bonus)}` : kg(bonus)}
            </button>
          )}
        </div>
      </div>
      {offen && (
        <FeldDialog
          titel="Bonus auf die Traglast"
          felder={[{ key: 'traglastBonus', label: 'Zusatz (kg)', zahl: true, title: 'Additiv, darf negativ sein.' }]}
          wert={{ traglastBonus: bonus }}
          onClose={() => setOffen(false)}
          onSave={(p) => update('meta', { ...data.meta, ...p })}
        />
      )}
    </div>
  );
}
