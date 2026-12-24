import { useState } from 'react';

// Haus + Raum eines Gruppen-Gegenstands: Auswahl aus den vorhandenen Häusern und
// Räumen, plus „+ Neues Haus…" / „+ Neuer Raum…" am Ende. Ein neuer Name bleibt
// im Dialog-Zustand; die Zeile legt der Server beim Speichern an (siehe
// registriereHaeuserUndRaeume), ein Abbrechen hinterlässt also nichts.
//
// Ein getippter Name, der einem vorhandenen nur in Groß-/Kleinschreibung oder
// Leerzeichen unterscheidet, wird auf den vorhandenen gesetzt, damit kein
// „taverne" neben „Taverne" entsteht.

// Beginnt mit einem Leerzeichen: kein gültiger (getrimmter) Haus-/Raumname.
const NEU = ' neu';

const sortiert = (l: string[]) => [...l].sort((a, b) => a.localeCompare(b, 'de'));

function passend(name: string, vorhanden: string[]): string {
  const n = name.trim();
  if (!n) return '';
  return vorhanden.find((v) => v.toLowerCase() === n.toLowerCase()) ?? n;
}

export function HausRaumFelder({
  houses,
  roomsByHaus,
  haus,
  raum,
  onChange,
}: {
  houses: string[];
  roomsByHaus?: Record<string, string[]>;
  haus: string;
  raum: string;
  onChange: (haus: string, raum: string) => void;
}) {
  const [neuHaus, setNeuHaus] = useState(false);
  const [neuRaum, setNeuRaum] = useState(false);
  const raeume = roomsByHaus?.[haus] ?? [];

  // Wechsel des Hauses: ein Raum, den das neue Haus nicht kennt, fällt weg.
  const waehleHaus = (h: string) => {
    onChange(h, h && (roomsByHaus?.[h] ?? []).includes(raum) ? raum : '');
    setNeuRaum(false);
  };

  return (
    <div className="dlg-row2">
      <label className="dlg-field">
        Haus
        {neuHaus ? (
          <span className="haus-raum-neu">
            <input
              autoFocus
              value={haus}
              maxLength={200}
              placeholder="Name des neuen Hauses"
              onChange={(e) => onChange(e.target.value, '')}
              onBlur={() => {
                const n = passend(haus, houses);
                onChange(n, n && (roomsByHaus?.[n] ?? []).includes(raum) ? raum : '');
                setNeuHaus(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
            />
          </span>
        ) : (
          <select value={haus} onChange={(e) => (e.target.value === NEU ? (onChange('', ''), setNeuHaus(true)) : waehleHaus(e.target.value))}>
            <option value="">— ohne Haus —</option>
            {sortiert(houses).map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
            {haus && !houses.includes(haus) && <option value={haus}>{haus} (neu)</option>}
            <option value={NEU}>+ Neues Haus…</option>
          </select>
        )}
      </label>
      <label className="dlg-field">
        Raum
        {neuRaum ? (
          <span className="haus-raum-neu">
            <input
              autoFocus
              value={raum}
              maxLength={200}
              placeholder="Name des neuen Raums"
              onChange={(e) => onChange(haus, e.target.value)}
              onBlur={() => {
                onChange(haus, passend(raum, raeume));
                setNeuRaum(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
            />
          </span>
        ) : (
          <select
            value={raum}
            disabled={!haus}
            onChange={(e) => (e.target.value === NEU ? (onChange(haus, ''), setNeuRaum(true)) : onChange(haus, e.target.value))}
          >
            <option value="">{haus ? '— ohne Raum —' : '— erst ein Haus wählen —'}</option>
            {sortiert(raeume).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
            {raum && !raeume.includes(raum) && <option value={raum}>{raum} (neu)</option>}
            {haus && <option value={NEU}>+ Neuer Raum…</option>}
          </select>
        )}
      </label>
    </div>
  );
}
