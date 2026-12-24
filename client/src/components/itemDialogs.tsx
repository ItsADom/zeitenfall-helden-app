import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ElementBonusFeld, Item, ItemBonus, ItemBonusKind, ItemOwnerType, ItemText, KapazitaetArt, TalentBonusFeld, WaffenArt, WaffenStat, WaffenStatFeld } from '@shared/items';
import { istMunitionKategorie, makeUid, MUNITION_KATEGORIE, patchWaffenStat, waffenFelderFuerArt, waffenStatsFuerArt } from '@shared/items';
import { ATTR_CODES, ATTR_LABELS, BASE_VALUE_KEYS, BASE_VALUE_LABELS, RESOURCE_KEYS, RESOURCE_LABELS } from '@shared/types';
import { patchAbgleichen } from '@shared/abgleich';
import { apiGet } from '../api';
import { useGeteilt } from '../live/useGeteilt';
import type { SpecialEnergyCatalogRow, TalentCatalogRow } from './charSheet';
import { AlwaysEditable } from './displayMode';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Dialog } from './Dialog';
import { useGeaendert } from './useGeaendert';
import { HausRaumFelder } from './HausRaumFelder';
import { NumInput, SuggestInput, TextInput } from './inputs';
import { ItemTexteAnzeige, ItemTexteEditor } from './ItemTexte';

// --- Shared inventories: cross-owner move target picker ---
//
// "The permission split is enforced by the source, not the target list" — the
// picker below just needs a sane list of names, one per valid destination.
// `exclude` drops the caller's OWN owner from that list (moving a group pool
// item back into the same group pool makes no sense, etc.).
export interface MoveTarget {
  key: string;
  label: string;
  toOwnerType: ItemOwnerType;
  toOwnerId: number;
}

/** A group's character as a move target, with its companions. */
export interface ZielCharakter {
  id: number;
  name: string;
  companions?: { id: number; name: string }[];
}

/** Every character, each followed by its companions („Grauohr (Jorunde)"). */
export const charakterZiele = (characters: ZielCharakter[]): MoveTarget[] =>
  characters.flatMap((c) =>
    [{ id: c.id, label: c.name }, ...(c.companions ?? []).map((b) => ({ id: b.id, label: `${b.name} (${c.name})` }))].map(({ id, label }) => ({
      key: `char:${id}`,
      label,
      toOwnerType: 'character' as const,
      toOwnerId: id,
    })),
  );

/** `familie`: the character's own companions, or the companion's owner. They are offered even without a group. */
export function useMoveTargets(
  groupId: number | null,
  exclude: { type: ItemOwnerType; id: number } | null,
  familie: ZielCharakter[] = [],
): MoveTarget[] {
  const url = groupId == null ? null : `/api/groups/${groupId}`;
  const { daten } = useGeteilt<{ group: { name: string }; characters: ZielCharakter[] }>({
    schluessel: url,
    themen: groupId == null ? [] : [`gruppe:${groupId}`],
    laden: () => apiGet(url!),
  });
  const roster = { groupName: daten?.group.name ?? '', characters: daten?.characters ?? [] };

  const excluded = (type: ItemOwnerType, id: number) => exclude != null && exclude.type === type && exclude.id === id;
  const targets: MoveTarget[] = [];
  if (groupId != null && !excluded('group', groupId)) {
    targets.push({
      key: 'group',
      label: roster.groupName ? `Gruppeninventar (${roster.groupName})` : 'Gruppeninventar',
      toOwnerType: 'group',
      toOwnerId: groupId,
    });
  }
  for (const z of [...charakterZiele(roster.characters), ...charakterZiele(familie)]) {
    if (excluded('character', z.toOwnerId) || targets.some((t) => t.key === z.key)) continue;
    targets.push(z);
  }
  if (!excluded('gm', 0)) {
    targets.push({ key: 'gm', label: 'Spielleiter-Vorrat', toOwnerType: 'gm', toOwnerId: 0 });
  }
  return targets;
}

// Anlegen-/Bearbeiten-Dialoge fürs Inventar: sammeln alle Felder VOR dem
// Einfügen bzw. Patchen, statt einen leeren Item-Datensatz einzufügen und
// sofort zu bearbeiten (Item creation — fill fields while inserting). Zwei
// getrennte Dialoge, weil sich „Gegenstand" und „Behälter" fürs Anlegen
// unterschiedlich anfühlen, auch wenn beide am Ende ein `Item` sind.
// AddItemDialog ist bewusst BEIDES (anlegen UND bearbeiten) — siehe die
// `item`-Prop unten; AddContainerDialog bleibt reine Anlage, ein bestehender
// Behälter wird über AddItemDialog (mit `item` gesetzt) oder die Inline-Felder
// im Chip-Editor angefasst.

const AUSRUESTUNG_KATEGORIE = 'Ausrüstung';
// Weapons become real items (TODO.md): eigene, feste Kategorie wie
// AUSRUESTUNG_KATEGORIE — „Waffe" ist jetzt ein dritter, zum Allgemein-/
// Ausrüstung-Umschalter paralleler Modus, kein Zusatz-Abschnitt mehr
// (Spieler-Entscheidung: eigene, gleichrangige Kategorie statt eines Toggles
// obendrauf). Sorgt nebenbei dafür, dass Waffen auf Inventar/Ausrüstung unter
// einer eigenen Kategorie-Überschrift gruppiert erscheinen statt „Ohne Kategorie".
const WAFFE_KATEGORIE = 'Waffe';
// Client-seitiges Gegenstück zu MAX_BONUSSE_PRO_ITEM in
// server/src/characterData.ts — reine UX-Bremse (der Server deckelt ohnehin),
// verhindert nur, dass jemand über den „+ Bonus"-Knopf Zeilen anlegt, die beim
// Speichern klanglos verworfen würden.
const MAX_BONUSSE_PRO_ITEM = 20;

// Ziel+Code eines Bonus als EIN <select>-Wert kodiert (siehe ItemBonus in
// shared/src/items.ts): "attr:MU", "baseValue:at", "resource:le",
// "talent:42", "spezial:7", "psyche:", "traglast:". code ist bei
// psyche/traglast leer, daher reicht ein Split am ERSTEN ':' — talentId/
// catalogId sind reine Ziffern, enthalten selbst nie einen Doppelpunkt.
function bonusOptionValue(kind: ItemBonusKind, code: string): string {
  return `${kind}:${code}`;
}
function parseBonusOptionValue(value: string): { kind: ItemBonusKind; code: string } {
  const i = value.indexOf(':');
  return { kind: value.slice(0, i) as ItemBonusKind, code: value.slice(i + 1) };
}

export function BonusRowsEditor({
  bonusse,
  onChange,
  talents,
  specialEnergies,
  elements,
  isGm,
  label = 'Boni beim Tragen',
  labelTitle = 'Wirkt nur, solange der Gegenstand getragen wird (Ausrüstung, Körperzone).',
  allowHidden = true,
}: {
  bonusse: ItemBonus[];
  onChange: (next: ItemBonus[]) => void;
  talents: TalentCatalogRow[];
  specialEnergies: SpecialEnergyCatalogRow[];
  /** Elementnamen des Charakters (AbilityLists.element, siehe abilities.ts) —
   * dieselbe Liste, aus der Zauber/Fähigkeiten ihr Element wählen. Kein eigener
   * Katalog: ein Element-Bonus zielt auf genau diese Namen. */
  elements: string[];
  /** Hidden/revealable Ausrüstung stats (TODO.md): nur die SL kann Bonus-Zeilen
   * verborgen anlegen/aufdecken — Spieler sehen weder Umschalter noch verdeckte
   * Zeilen (die kommen serverseitig nie in `bonusse` an, siehe ohneVerborgeneItems). */
  isGm: boolean;
  /** Group heading; items say „Boni beim Tragen", Vorteile just „Boni". */
  label?: string;
  labelTitle?: string;
  /** false: no hidden rows at all (Vorteile & Nachteile, set by the player). */
  allowHidden?: boolean;
}) {
  const verbergbar = isGm && allowHidden;
  // Spezialenergien ohne Formel haben kein Bonus-Feld, das ein Item-Bonus
  // treffen könnte (siehe SpecialResource) — würden hier gelistet, liefe der
  // Bonus ins Leere. Aus der Auswahl fernhalten, statt eine tote Option
  // anzubieten.
  const formelSpezialEnergien = specialEnergies.filter((e) => e.formula.trim());
  const patchRow = (i: number, patch: Partial<ItemBonus>) => onChange(bonusse.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  // Kampftalente führen TaW/AT/PA/BL als vier UNABHÄNGIGE Werte (siehe
  // Talente.tsx KampfTable) — es gibt nirgends eine Formel, die TaW in
  // AT/PA/BL umrechnet. Ein TaW-Bonus auf ein Kampftalent würde also nur die
  // Anzeige/Meisterschaftsschwelle heben, nie eine Probe — deshalb fällt die
  // Option dort weg; AT/PA/BL bleiben die Ziele, die eine Kampfprobe wirklich
  // treffen.
  const istKampftalent = (talentId: string): boolean =>
    talents.find((t) => String(t.id) === talentId)?.kategorie === 'kampf';

  return (
    <div className="dlg-fade-group">
      <div className="dlg-group-label" title={labelTitle}>
        {label}
      </div>
      <div className="cat-editor">
        {bonusse.map((b, i) => (
          <div className="cat-row bonus-row" key={b.uid}>
            {verbergbar && b.verborgen && (
              <ConfirmDeleteButton
                title="Bonus aufdecken — einseitig, keine Rückgängig-Funktion"
                className="small"
                onConfirm={() => patchRow(i, { verborgen: false })}
              >
                👁 Aufdecken
              </ConfirmDeleteButton>
            )}
            <select
              value={bonusOptionValue(b.kind, b.code)}
              onChange={(e) => {
                const { kind, code } = parseBonusOptionValue(e.target.value);
                const feld = kind === 'talent' ? (istKampftalent(code) ? 'at' : 'taw') : kind === 'element' ? 'probe' : '';
                patchRow(i, { kind, code, feld });
              }}
            >
              <optgroup label="Attribut">
                {ATTR_CODES.map((code) => (
                  <option key={code} value={bonusOptionValue('attr', code)}>
                    {ATTR_LABELS[code]}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Basiswert">
                {BASE_VALUE_KEYS.map((key) => (
                  <option key={key} value={bonusOptionValue('baseValue', key)}>
                    {BASE_VALUE_LABELS[key].label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Energie">
                {RESOURCE_KEYS.map((key) => (
                  <option key={key} value={bonusOptionValue('resource', key)}>
                    {RESOURCE_LABELS[key].label}
                  </option>
                ))}
              </optgroup>
              {formelSpezialEnergien.length > 0 && (
                <optgroup label="Spezialenergie">
                  {formelSpezialEnergien.map((e) => (
                    <option key={e.id} value={bonusOptionValue('spezial', String(e.id))}>
                      {e.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {talents.length > 0 && (
                <optgroup label="Talent">
                  {talents.map((t) => (
                    <option key={t.id} value={bonusOptionValue('talent', String(t.id))}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {elements.length > 0 && (
                <optgroup label="Element">
                  {elements.map((el) => (
                    <option key={el} value={bonusOptionValue('element', el)}>
                      {el}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Sonstiges">
                <option value={bonusOptionValue('psyche', '')}>Psyche</option>
                <option value={bonusOptionValue('traglast', '')}>Traglast (kg)</option>
              </optgroup>
            </select>
            {b.kind === 'talent' && (
              <select value={b.feld} onChange={(e) => patchRow(i, { feld: e.target.value as TalentBonusFeld })}>
                {istKampftalent(b.code) ? (
                  <>
                    <option value="at">AT</option>
                    <option value="pa">PA</option>
                    <option value="bl">BL</option>
                  </>
                ) : (
                  <>
                    <option value="taw" title="Hebt den Talentwert selbst an — wirkt auf die Probe nur grob (alle 5 TaW +1).">
                      TaW
                    </option>
                    <option value="probe" title="Direkte Erschwernis/Erleichterung auf die Probe-Zahl, unabhängig vom TaW.">
                      Probe
                    </option>
                  </>
                )}
              </select>
            )}
            {b.kind === 'element' && (
              <select value={b.feld} onChange={(e) => patchRow(i, { feld: e.target.value as ElementBonusFeld })}>
                <option value="probe" title="Direkte Erschwernis/Erleichterung auf die Probe-Zahl von Zaubern/Fähigkeiten dieses Elements.">
                  Probe
                </option>
                {RESOURCE_KEYS.map((key) => (
                  <option
                    key={key}
                    value={key}
                    title="Nur eine Anmerkung neben den Kosten — die Kosten sind Freitext und werden nicht automatisch verrechnet."
                  >
                    Kosten: {RESOURCE_LABELS[key].label}
                  </option>
                ))}
              </select>
            )}
            <NumInput value={b.wert} onChange={(v) => patchRow(i, { wert: v })} />
            <ConfirmDeleteButton title="Bonus entfernen" onConfirm={() => onChange(bonusse.filter((_, j) => j !== i))} />
          </div>
        ))}
        <button
          type="button"
          className="small"
          disabled={bonusse.length >= MAX_BONUSSE_PRO_ITEM}
          onClick={() => onChange([...bonusse, { uid: makeUid(), kind: 'attr', code: 'MU', feld: '', wert: 0, verborgen: verbergbar }])}
        >
          + Bonus
        </button>
      </div>
    </div>
  );
}

// Weapons become real items (TODO.md): dritter Abschnitt im selben Dialog —
// „ist das ein Nahkampf-/Fernkampf-Item, und wenn ja, mit welchen Werten".
// Genau der Ort, an dem auch der geplante GM-Vorrats-Pool (owner_type: 'gm',
// TODO.md) eine Waffe komplett verdeckt anlegen würde, bevor sie je an
// jemanden geht — daher volle Sichtbarkeit hier, nicht nur auf dem
// Waffen-Reiter. Jedes Feld läuft über dieselbe Aufdecken-Konvention wie
// RS/Haltbarkeit oben (SL sieht den echten Wert + Aufdecken-Knopf, ein
// Nicht-SL sieht ausschließlich „???").
const WAFFEN_NAH_LABELS: Partial<Record<WaffenStatFeld, string>> = {
  schaden: 'Schaden', material: 'Material', rd: 'RD', reichweite: 'Reichweite', iniBonus: 'Ini-Bonus',
  anforderung: 'Anforderung', expLevel: 'EXP/LVL', at: 'AT-Bonus', pa: 'PA-Bonus', bl: 'BL-Bonus', besonderes: 'Besonderes',
};
const WAFFEN_FERN_LABELS: Partial<Record<WaffenStatFeld, string>> = {
  schaden: 'Schaden', eBE: 'Material', rd: 'RD', entfernung: 'Entfernung', atMod: 'AT-Mod', besonderes: 'Besonderes',
};
const WAFFEN_NUMERIC_FELDER = new Set<WaffenStatFeld>(['iniBonus', 'at', 'pa', 'bl', 'atMod']);

function WeaponStatRow({
  stat,
  label,
  isGm,
  numeric,
  onChange,
  onReveal,
}: {
  stat: WaffenStat;
  label: string;
  isGm: boolean;
  numeric: boolean;
  onChange: (wert: string) => void;
  onReveal: () => void;
}) {
  return (
    <label className="dlg-field">
      {label}
      {!isGm && stat.verborgen ? (
        <span className="dlg-locked" title="Von der Spielleitung noch nicht aufgedeckt">???</span>
      ) : numeric ? (
        <NumInput value={Number(stat.wert) || 0} onChange={(v) => onChange(String(v))} />
      ) : (
        <input value={stat.wert} onChange={(e) => onChange(e.target.value)} />
      )}
      {isGm && stat.verborgen && (
        <ConfirmDeleteButton title="Aufdecken — einseitig, keine Rückgängig-Funktion" className="small" onConfirm={onReveal}>
          👁 Aufdecken
        </ConfirmDeleteButton>
      )}
    </label>
  );
}

function WeaponAuswahlRow({
  stat,
  label,
  optionen,
  isGm,
  onChange,
  onReveal,
}: {
  stat: WaffenStat;
  label: string;
  optionen: { wert: string; name: string }[];
  isGm: boolean;
  onChange: (wert: string) => void;
  onReveal: () => void;
}) {
  return (
    <label className="dlg-field">
      {label}
      {!isGm && stat.verborgen ? (
        <span className="dlg-locked" title="Von der Spielleitung noch nicht aufgedeckt">???</span>
      ) : (
        <select value={optionen.some((x) => x.wert === stat.wert) ? stat.wert : ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {optionen.map((x) => (
            <option key={x.wert} value={x.wert}>{x.name}</option>
          ))}
        </select>
      )}
      {isGm && stat.verborgen && (
        <ConfirmDeleteButton title="Aufdecken — einseitig, keine Rückgängig-Funktion" className="small" onConfirm={onReveal}>
          👁 Aufdecken
        </ConfirmDeleteButton>
      )}
    </label>
  );
}

// Nur gerendert, wenn der Dialog im „Waffe"-Modus ist (siehe AddItemDialog) —
// waffenArt ist dann strukturell immer 'nah' oder 'fern', nie ''. Die
// Nah-/Fernkampf-Auswahl selbst sitzt jetzt in Schritt 1 („Art") des Anlege-
// Assistenten, nicht mehr hier — „welche Art Waffe" ist dieselbe Entscheidungs-
// Ebene wie „Waffe" selbst, keine Detail-Eigenschaft.
function WeaponSection({
  waffenArt,
  stats,
  onStatsChange,
  talents,
  isGm,
  munition,
}: {
  waffenArt: 'nah' | 'fern';
  stats: WaffenStat[];
  onStatsChange: (next: WaffenStat[]) => void;
  talents: TalentCatalogRow[];
  isGm: boolean;
  /** The owner's ammunition; without it (pools) the field is left out. */
  munition?: Item[];
}) {
  // Upsert (patchWaffenStat), nicht reines Map — eine Waffe von vor
  // Einführung eines Felds hat dafür noch keine Zeile (siehe dessen
  // Kommentar in shared/src/items.ts).
  const patchStat = (feld: WaffenStatFeld, wert: string) => onStatsChange(patchWaffenStat(stats, feld, wert, isGm));
  const revealStat = (feld: WaffenStatFeld) => onStatsChange(stats.map((s) => (s.feld === feld ? { ...s, verborgen: false } : s)));
  const statFor = (feld: WaffenStatFeld): WaffenStat => stats.find((s) => s.feld === feld) ?? { uid: '', feld, wert: '', verborgen: false };
  const labels = waffenArt === 'nah' ? WAFFEN_NAH_LABELS : WAFFEN_FERN_LABELS;

  return (
    <>
      {waffenFelderFuerArt(waffenArt).filter((feld) => feld !== 'munitionUid' || munition).map((feld) =>
        feld === 'talentId' || feld === 'munitionUid' ? (
          <WeaponAuswahlRow
            key={feld}
            stat={statFor(feld)}
            label={feld === 'talentId' ? 'Kampftalent' : 'Munition'}
            optionen={
              feld === 'talentId'
                ? talents.filter((t) => t.kategorie === 'kampf').map((t) => ({ wert: String(t.id), name: t.name }))
                : (munition ?? []).map((it) => ({ wert: it.uid, name: it.name || '(ohne Name)' }))
            }
            isGm={isGm}
            onChange={(v) => patchStat(feld, v)}
            onReveal={() => revealStat(feld)}
          />
        ) : (
          <WeaponStatRow
            key={feld}
            stat={statFor(feld)}
            label={labels[feld] ?? feld}
            isGm={isGm}
            numeric={WAFFEN_NUMERIC_FELDER.has(feld)}
            onChange={(v) => patchStat(feld, v)}
            onReveal={() => revealStat(feld)}
          />
        ),
      )}
    </>
  );
}

// Haltbarkeit-Feld — gebraucht sowohl im Ausrüstung- als auch im Waffe-Modus
// (beide teilen sich dieselben Item-Felder haltbarkeitMax/Aktuell/Verborgen),
// deshalb als eigene Komponente statt zweimal dieselbe verzweigte JSX.
function HaltbarkeitField({
  haltbarkeitAktuell,
  haltbarkeitMax,
  haltbarkeitVerborgen,
  isGm,
  onAktuellChange,
  onMaxChange,
  onReveal,
}: {
  haltbarkeitAktuell: number;
  haltbarkeitMax: number;
  haltbarkeitVerborgen: boolean;
  isGm: boolean;
  onAktuellChange: (v: number) => void;
  onMaxChange: (v: number) => void;
  onReveal: () => void;
}) {
  return (
    <label className="dlg-field" title="0 = nicht verfolgt, keine %-Anzeige. Sonst startet die Ausrüstung voll.">
      Haltbarkeit
      {!isGm && haltbarkeitVerborgen ? (
        <span className="dlg-locked" title="Von der Spielleitung noch nicht aufgedeckt">
          ???
        </span>
      ) : (
        <div className="dlg-row2">
          <NumInput value={haltbarkeitAktuell} min={0} max={haltbarkeitMax} onChange={onAktuellChange} />
          <NumInput value={haltbarkeitMax} min={0} onChange={onMaxChange} />
        </div>
      )}
      {isGm && haltbarkeitVerborgen && (
        <ConfirmDeleteButton title="Haltbarkeit aufdecken — einseitig, keine Rückgängig-Funktion" className="small" onConfirm={onReveal}>
          👁 Aufdecken
        </ConfirmDeleteButton>
      )}
    </label>
  );
}

// Ladung (TODO.md "Potion charges"): das „Hat Ladungen"-Kästchen selbst sitzt
// inline in Schritt „Grunddaten" (siehe AddItemDialog) — hier nur der Inhalt
// von Schritt „Füllverhalten", der überhaupt nur erscheint, wenn dort
// angehakt wurde. Presets ergeben nur für Tränke & Co. Sinn (feste Portionen);
// bei einer Waffe mit Zauber-Ladungen (Spieler-Beispiel: 1000 „Kraftpunkte", je
// 200 pro Zauber) wären „Klein/Mittel/Groß" irreführend, siehe showPresets.
function LadungField({
  ladungAktuell,
  ladungMax,
  ladungPortion,
  showPresets,
  onAktuellChange,
  onMaxChange,
  onPortionChange,
}: {
  ladungAktuell: number;
  ladungMax: number;
  ladungPortion: number;
  showPresets: boolean;
  onAktuellChange: (v: number) => void;
  onMaxChange: (v: number) => void;
  onPortionChange: (v: number) => void;
}) {
  const setPreset = (n: number) => {
    onMaxChange(n);
    onAktuellChange(n);
  };
  return (
    <>
      {showPresets && (
        <div className="dlg-seg">
          <button type="button" className="small" onClick={() => setPreset(1)}>Klein (1)</button>
          <button type="button" className="small" onClick={() => setPreset(2)}>Mittel (2)</button>
          <button type="button" className="small" onClick={() => setPreset(4)}>Groß (4)</button>
        </div>
      )}
      <div className="dlg-row2">
        <label className="dlg-field">
          Ladung (aktuell / max)
          <div className="dlg-row2">
            <NumInput value={ladungAktuell} min={0} max={ladungMax} onChange={onAktuellChange} />
            <NumInput value={ladungMax} min={1} onChange={onMaxChange} />
          </div>
        </label>
        <label
          className="dlg-field"
          title="Wie viel EINE Nutzung verbraucht — meist 1 (ein Schluck/eine Dosis). Frei wählbar, wenn eine Nutzung nicht 1 Stück entspricht, z. B. 200 von 1000 Kraftpunkten einer magischen Waffe."
        >
          Verbrauch pro Nutzung
          <NumInput value={ladungPortion} min={1} onChange={onPortionChange} />
        </label>
      </div>
    </>
  );
}

// Anlege-/Bearbeiten-Assistent (Spieler-Idee): ein "Gegenstand anlegen" fühlt
// sich wie ein Installations-Assistent an — erst grob (Art), dann immer
// konkreter — statt eines einzigen langen Formulars. „Füllverhalten" existiert
// als Schritt nur, wenn „Hat Ladungen" in „Grunddaten" angehakt ist, siehe
// steps unten. Bearbeiten teilt sich denselben Fünf-Schritt-Aufbau, navigiert
// aber anders (siehe AddItemDialog): frei anklickbare Schritte statt eines
// linearen Weiter/Zurück, weil beim Bearbeiten schon alles feststeht — kein
// Fortschritt, den man verlassen könnte.
const WIZARD_STEP_IDS = ['art', 'grunddaten', 'eigenschaften', 'fuellverhalten', 'boni'] as const;
type WizardStepId = (typeof WIZARD_STEP_IDS)[number];
const WIZARD_STEP_LABELS: Record<WizardStepId, string> = {
  art: 'Art',
  grunddaten: 'Grunddaten',
  eigenschaften: 'Eigenschaften',
  fuellverhalten: 'Füllverhalten',
  boni: 'Boni & Notiz',
};

export function AddItemDialog({
  open,
  onClose,
  categories,
  houses,
  roomsByHaus,
  initialHaus,
  initialRaum,
  initialMode = 'allgemein',
  initialWaffenArt,
  startSchritt,
  besitzerItems,
  item,
  talents,
  specialEnergies,
  elements,
  isGm,
  onAdd,
  onSave,
  onDuplicate,
  onDelete,
  onUseLadung,
  moveTargets,
  onMove,
}: {
  open: boolean;
  onClose: () => void;
  categories: string[];
  /** Houses: nur im Gruppeninventar gesetzt — blendet
   * die Haus-/Raum-Felder ein, genau wie moveTargets den Verschieben-Picker.
   * Charakter- und SL-Vorrat lassen beide weg, keine Häuser dort. */
  houses?: string[];
  roomsByHaus?: Record<string, string[]>;
  /** Vorbelegung aus dem gerade aktiven Raum-Filter (PoolInventory) — nur im
   * Anlegen-Modus wirksam (der `item`-Zweig unten seedet immer aus dem
   * bestehenden Item). Bleibt im Dialog änderbar. */
  initialHaus?: string;
  initialRaum?: string;
  initialMode?: 'allgemein' | 'ausruestung' | 'waffe';
  /** New weapon of a known kind („+ Waffe" on the Waffen tab): skips the step „Art". */
  initialWaffenArt?: WaffenArt;
  /** Step an existing item opens on (default „Grunddaten"). */
  startSchritt?: WizardStepId;
  /** The owner's items: a ranged weapon picks its ammunition from them, and
   * weapon groups are suggested. Left out for pools, where neither applies. */
  besitzerItems?: Item[];
  /** Gesetzt → Bearbeiten-Modus für ein bestehendes Item statt Anlegen. */
  item?: Item;
  talents: TalentCatalogRow[];
  specialEnergies: SpecialEnergyCatalogRow[];
  /** Elementnamen des Charakters, fürs Boni-Editor „Element"-Optgroup — siehe
   * BonusRowsEditor. */
  elements: string[];
  /** Hidden/revealable Ausrüstung stats (TODO.md): nur die SL bekommt den
   * Verborgen-Zustand/Aufdecken-Knopf zu sehen. Von der SL neu angelegte
   * RS/Haltbarkeit/Bonus-Zeilen starten verdeckt (kein Verstecken-Knopf nötig —
   * es gibt keinen Weg zurück außer Aufdecken). */
  isGm: boolean;
  /** Anlegen-Modus (kein `item`). */
  onAdd?: (fields: Partial<Item>) => void;
  /** Bearbeiten-Modus (`item` gesetzt) — nur die tatsächlich geänderten Felder. */
  onSave?: (patch: Partial<Item>) => void;
  /** Bearbeiten-Modus: Duplizieren-Knopf im Fuß, falls gesetzt. */
  /** `patch` here and below: the dialog's unsaved changes, to be applied first. */
  onDuplicate?: (patch: Partial<Item>) => void;
  /** Bearbeiten-Modus: Löschen-Knopf im Fuß, falls gesetzt. */
  onDelete?: () => void;
  /** Bearbeiten-Modus: „Ladung verwenden"-Knopf im Fuß (TODO.md "Potion
   * charges") — nur sinnvoll (und daher nur gerendert), wenn das Item
   * überhaupt Ladung führt, siehe der `item.ladungMax > 0`-Guard unten. */
  onUseLadung?: (patch: Partial<Item>) => void;
  /** Shared inventories: „Verschieben
   * nach…"-Ziele. Nur im Bearbeiten-Modus sinnvoll (ein noch nicht
   * gespeichertes Item hat keine uid zum Verschieben) — leer/undefined blendet
   * den Picker aus, ganz ohne den Konzept-Unterbau zu berühren. */
  moveTargets?: MoveTarget[];
  onMove?: (target: MoveTarget, patch: Partial<Item>) => void;
}) {
  const kategorieListId = useId();
  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState('');
  const [kategorie, setKategorie] = useState('');
  const [haus, setHaus] = useState('');
  const [raum, setRaum] = useState('');
  const [anzahl, setAnzahl] = useState(1);
  const [gewicht, setGewicht] = useState(0);
  const [rs, setRs] = useState(0);
  const [rsVerborgen, setRsVerborgen] = useState(false);
  const [haltbarkeitMax, setHaltbarkeitMax] = useState(0);
  const [haltbarkeitAktuell, setHaltbarkeitAktuell] = useState(0);
  const [haltbarkeitVerborgen, setHaltbarkeitVerborgen] = useState(false);
  const [ladungMax, setLadungMax] = useState(0);
  const [ladungAktuell, setLadungAktuell] = useState(0);
  const [ladungPortion, setLadungPortion] = useState(1);
  const [quickslots, setQuickslots] = useState(0);
  const [notiz, setNotiz] = useState('');
  const [texte, setTexte] = useState<ItemText[]>([]);
  const [bonusse, setBonusse] = useState<ItemBonus[]>([]);
  const [waffenArt, setWaffenArt] = useState<WaffenArt>('');
  const [waffenStats, setWaffenStats] = useState<WaffenStat[]>([]);
  const [waffenGruppe, setWaffenGruppe] = useState('');
  // Storage containers only (see isStorageContainer).
  const [kapazitaet, setKapazitaet] = useState(0);
  const [kapazitaetArt, setKapazitaetArt] = useState<KapazitaetArt>('gewicht');
  const [gewichtsreduktion, setGewichtsreduktion] = useState(0);
  const [munitionSchaden, setMunitionSchaden] = useState('');
  const [munitionProbenBonus, setMunitionProbenBonus] = useState(0);
  const [munitionRd, setMunitionRd] = useState('');
  const [moveTargetKey, setMoveTargetKey] = useState('');
  // Bearbeiten landet auf „Grunddaten" (Art steht schon fest, kein Grund, den
  // Assistenten wieder bei Schritt 1 zu öffnen) — Anlegen startet bei „Art".
  const [step, setStep] = useState<WizardStepId>('art');
  const hatLadungen = ladungMax > 0;
  // Nur dieser eine Schritt ist bedingt — siehe „Füllverhalten bekommt einen
  // eigenen Schritt, erscheint aber nur, wenn ... 'Hat Ladungen' ausgewählt
  // wird" (Spieler-Entscheidung).
  const steps: WizardStepId[] = WIZARD_STEP_IDS.filter((s) => s !== 'fuellverhalten' || hatLadungen);
  const stepIdx = steps.indexOf(step);
  // „Zurückgehen setzt die irrelevanten Felder zurück" (Spieler-Entscheidung,
  // Bug-Festigkeit): das Häkchen abwählen räumt Füllverhalten vollständig weg,
  // statt nur den jetzt unerreichbaren Schritt zu verstecken. Springt außerdem
  // vom (jetzt nicht mehr existierenden) Schritt weg, falls man gerade dort stand.
  const setLadungTracked = (checked: boolean) => {
    setLadungMax(checked ? 1 : 0);
    setLadungAktuell(checked ? 1 : 0);
    setLadungPortion(1);
    if (!checked && step === 'fuellverhalten') setStep('grunddaten');
  };
  // Weiter/Speichern-Knopf: im Anlegen-Assistenten ein Schritt weiter (letzter
  // Schritt → anlegen), im Bearbeiten-Modus speichert der Knopf ohnehin immer
  // direkt (siehe footer) — advance() wird dort nicht gebraucht.
  const advance = () => {
    if (step === 'grunddaten' && !name.trim()) return;
    if (stepIdx < steps.length - 1) setStep(steps[stepIdx + 1]);
    else commit();
  };
  // Wechsel der Waffenart sät den Feldsatz komplett neu — keine Wertübernahme
  // zwischen Nah-/Fernkampf, dieselbe bewusst simple Regel wie beim Umschalten
  // von Ausrüstung → Allgemein oben. Von der SL frisch angelegte Waffen-Felder
  // starten verdeckt, dieselbe Regel wie rsVerborgen/haltbarkeitVerborgen oben
  // — es gibt keinen Verstecken-Knopf, das ist der einzige Zeitpunkt, an dem
  // der Zustand entsteht.
  const changeWaffenArt = (art: WaffenArt) => {
    setWaffenArt(art);
    setWaffenStats(art ? waffenStatsFuerArt(art).map((s) => ({ ...s, verborgen: isGm })) : []);
  };
  // Allgemein/Ausrüstung/Waffe sind jetzt gleichrangige, sich gegenseitig
  // ausschließende Modi (Spieler-Entscheidung: „Waffe" ist eine eigene
  // Kategorie, kein Zusatz-Toggle mehr) — der Wechsel setzt/räumt waffenArt
  // mit auf, statt eines eigenen „kein Waffe"-Zustands innerhalb des
  // Waffen-Abschnitts. Neu in den Waffe-Modus: startet als Nahkampfwaffe
  // (häufigster Fall), umschaltbar auf Fernkampf im Abschnitt selbst.
  const changeMode = (next: 'allgemein' | 'ausruestung' | 'waffe') => {
    setMode(next);
    if (next === 'waffe') {
      if (!waffenArt) changeWaffenArt('nah');
    } else if (waffenArt) {
      changeWaffenArt('');
    }
  };

  // Beim Öffnen (neu) seeden statt bei reset() beim Schließen — AddItemDialog
  // selbst bleibt gemountet, während Dialog.tsx nur sein eigenes DOM ab- und
  // aufbaut (if (!open) return null), siehe NeueSeiteDialog.tsx fürs gleiche
  // Muster. `item?.uid` als Abhängigkeit: ein Wechsel des Bearbeiten-Ziels
  // (anderes Item, Dialog bleibt offen) seedet neu, ohne dass open selbst
  // wechseln müsste.
  // The item as it was when the dialog opened: only what the dialog changed is
  // saved, so an update arriving meanwhile (a reveal, a spent charge) survives.
  const anfang = useRef<Item | undefined>(undefined);
  // Layout effect: no first frame with the previous item's values (see AbilityEditDialog).
  useLayoutEffect(() => {
    if (!open) return;
    anfang.current = item;
    setMoveTargetKey('');
    setStep(item ? startSchritt ?? 'grunddaten' : initialWaffenArt ? 'grunddaten' : 'art');
    setWaffenGruppe(item?.waffenGruppe ?? '');
    setKapazitaet(item?.kapazitaet ?? 0);
    setKapazitaetArt(item?.kapazitaetArt ?? 'gewicht');
    setGewichtsreduktion(item?.gewichtsreduktion ?? 0);
    if (item) {
      setMode(item.waffenArt ? 'waffe' : item.kategorie === AUSRUESTUNG_KATEGORIE ? 'ausruestung' : 'allgemein');
      setName(item.name);
      setKategorie(item.kategorie);
      setHaus(item.haus);
      setRaum(item.raum);
      setAnzahl(item.anzahl);
      setGewicht(item.gewicht);
      setRs(item.rs);
      setRsVerborgen(item.rsVerborgen);
      setHaltbarkeitMax(item.haltbarkeitMax);
      setHaltbarkeitAktuell(item.haltbarkeitAktuell);
      setHaltbarkeitVerborgen(item.haltbarkeitVerborgen);
      setLadungMax(item.ladungMax);
      setLadungAktuell(item.ladungAktuell);
      setLadungPortion(item.ladungPortion);
      setQuickslots(item.istBehaelter && item.containerArt === 'quick' ? item.kapazitaet : 0);
      setNotiz(item.notiz);
      setTexte(item.texte);
      setBonusse(item.bonusse);
      setWaffenArt(item.waffenArt);
      setWaffenStats(item.waffenStats);
      setMunitionSchaden(item.munitionSchaden);
      setMunitionProbenBonus(item.munitionProbenBonus);
      setMunitionRd(item.munitionRd);
    } else {
      setMode(initialMode);
      setName('');
      setKategorie('');
      setHaus(initialHaus ?? '');
      setRaum(initialRaum ?? '');
      setAnzahl(1);
      setGewicht(0);
      setRs(0);
      // Hidden/revealable Ausrüstung stats (TODO.md): von der SL neu angelegte
      // Ausrüstung startet verdeckt — es gibt keinen Verstecken-Knopf, das ist
      // der einzige Zeitpunkt, an dem der Zustand entsteht. Spieler legen nie
      // etwas Verdecktes an.
      setRsVerborgen(isGm);
      setHaltbarkeitMax(0);
      setHaltbarkeitAktuell(0);
      setHaltbarkeitVerborgen(isGm);
      setLadungMax(0);
      setLadungAktuell(0);
      setLadungPortion(1);
      setQuickslots(0);
      setNotiz('');
      setTexte([]);
      setBonusse([]);
      changeWaffenArt(initialWaffenArt ?? '');
      setMunitionSchaden('');
      setMunitionProbenBonus(0);
      setMunitionRd('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?.uid, initialMode, initialWaffenArt, initialHaus, initialRaum]);
  const geaendert = useGeaendert(
    open,
    [
      mode, name, kategorie, haus, raum, anzahl, gewicht, rs, rsVerborgen, haltbarkeitMax, haltbarkeitAktuell, haltbarkeitVerborgen,
      ladungMax, ladungAktuell, ladungPortion, quickslots, notiz, texte, bonusse, waffenArt, waffenStats, waffenGruppe, munitionSchaden, munitionProbenBonus, munitionRd,
      kapazitaet, kapazitaetArt, gewichtsreduktion,
    ],
    [item?.uid, initialMode, initialWaffenArt, initialHaus, initialRaum],
  );

  const close = () => onClose();

  // Ein Item, das schon ein Stauraum-Behälter ist (containerArt === 'storage',
  // z. B. ein per AddContainerDialog angelegter Rucksack), bekommt eigene
  // Felder für Kapazität & Co. und behält seine Behälterart — das Quickslots-
  // Feld unten ist nur die kompakte Schreibweise für „Ausrüstung mit
  // Schnellzugriffs-Fächern" (Gürtel, Bandelier), keine allgemeine Behälter-
  // Bearbeitung. Ohne diese Sperre würde commit() unten containerArt/
  // kapazitaetArt/istBehaelter blind auf die Quickslot-Form umschreiben und
  // einen Stauraum-Rucksack in einen Schnellzugriffs-Behälter verwandeln.
  const isStorageContainer = !!item?.istBehaelter && item.containerArt === 'storage';

  // A weapon keeps the category it was filed under; only a new one, or an item
  // turned into a weapon, gets „Waffe".
  const waffenKategorie = item?.waffenArt ? kategorie : WAFFE_KATEGORIE;

  const entwurf = (): Partial<Item> => {
    const ausr = mode === 'ausruestung';
    const waffe = mode === 'waffe';
    const patch: Partial<Item> = {
      name: name.trim(),
      kategorie: ausr ? AUSRUESTUNG_KATEGORIE : waffe ? waffenKategorie : kategorie,
      anzahl,
      gewicht,
      notiz,
      bonusse,
      waffenArt,
      waffenStats,
      ladungMax,
      ladungAktuell,
      ladungPortion,
    };
    // Texts are GM-only: a player's dialog must not send the list it was opened
    // with, which may predate a reveal. Emptied rows are dropped, but not ones
    // that arrived empty: in the dev "Ansehen als" view a GM holds the player's
    // stripped teaser, and dropping that would delete the real text.
    if (isGm) patch.texte = texte.filter((t) => t.text.trim() || item?.texte.some((o) => o.uid === t.uid && !o.text));
    // Houses: nur einbeziehen, wenn die Felder auch
    // sichtbar waren (houses gesetzt) — Charakter-/SL-Vorrat sollen ein
    // Bearbeiten sonst nie stillschweigend auf '' zurücksetzen.
    if (houses) {
      patch.haus = haus;
      patch.raum = haus ? raum : '';
    }
    // RS/Haltbarkeit/Quickslots-Behälter nur einbeziehen, wenn ihr Feld auch
    // sichtbar war (ausr/waffe) — sonst würde das Umschalten auf „Allgemein"
    // beim Bearbeiten eines Items, dessen Kategorie einmal von „Ausrüstung"
    // weg geändert wurde (z. B. durch Umkategorisieren per Ziehen im
    // Inventar-Reiter), dessen RS/Haltbarkeit/Behälter-Status stillschweigend
    // auf 0 zurücksetzen, obwohl niemand diese Felder je zu Gesicht bekam.
    // Beim Anlegen macht das Weglassen keinen Unterschied: makeItem() setzt
    // ohnehin dieselben Nullwerte für alles, was `fields` nicht mitbringt.
    if (ausr || waffe) {
      patch.haltbarkeitMax = haltbarkeitMax;
      patch.haltbarkeitAktuell = haltbarkeitAktuell;
      patch.haltbarkeitVerborgen = haltbarkeitVerborgen;
    }
    if (ausr) {
      patch.rs = rs;
      patch.rsVerborgen = rsVerborgen;
      if (!isStorageContainer) {
        // Quickslots > 0 macht die Ausrüstung selbst zum Schnellzugriff-
        // Behälter (dieselbe Mechanik wie Gürtel/Bandelier) — ein Feld statt
        // der vollen Behälter-Konfiguration.
        patch.istBehaelter = quickslots > 0;
        patch.containerArt = 'quick';
        patch.kapazitaetArt = 'stueck';
        patch.kapazitaet = quickslots;
      }
    }
    if (waffe && besitzerItems) patch.waffenGruppe = waffenGruppe.trim();
    if (isStorageContainer) {
      patch.kapazitaet = kapazitaet;
      patch.kapazitaetArt = kapazitaetArt;
      // Kept with „Stück": it applies again once the unit is back to kg.
      patch.gewichtsreduktion = gewichtsreduktion;
    }
    // Munitions-Zusatzfelder (Ammunition, TODO.md): nur einbeziehen, wenn ihr
    // Abschnitt auch sichtbar war (Allgemein-Modus + Kategorie "Munition") —
    // derselbe Grund wie bei rs/haltbarkeit oben, sonst würde ein Umtippen der
    // Kategorie weg von "Munition" beim Speichern stillschweigend nie
    // gesehene Werte auf '' /0 zurücksetzen.
    if (mode === 'allgemein' && istMunitionKategorie(kategorie)) {
      patch.munitionSchaden = munitionSchaden;
      patch.munitionProbenBonus = munitionProbenBonus;
      patch.munitionRd = munitionRd;
    }
    return patch;
  };
  // What „Speichern" stores. The other footer actions take it along, so nothing
  // typed is lost when one of them closes the dialog.
  const aenderungen = (it: Item): Partial<Item> => {
    const patch = entwurf();
    if (!patch.name) delete patch.name; // emptied: „Speichern" refuses that, the others keep the old name
    return patchAbgleichen(anfang.current ?? it, patch, it);
  };
  // Untouched means untouched: the draft of a weapon someone filed under another
  // category would otherwise put it back under „Waffe".
  const mitgenommen = (it: Item): Partial<Item> => (geaendert ? aenderungen(it) : {});
  const commit = () => {
    if (!name.trim()) return;
    if (item) onSave?.(aenderungen(item));
    else onAdd?.(entwurf());
    close();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title={item ? 'Gegenstand bearbeiten' : 'Gegenstand anlegen'}
      wide
      geaendert={geaendert}
      footer={
        <>
          {item && (onDuplicate || onDelete || onUseLadung || (onMove && moveTargets && moveTargets.length > 0)) && (
            <span className="dlg-foot-left">
              {onMove && moveTargets && moveTargets.length > 0 && (
                <>
                  <select
                    className="dlg-move-select"
                    value={moveTargetKey}
                    onChange={(e) => setMoveTargetKey(e.target.value)}
                    title="Verschiebt den Gegenstand (samt Inhalt, falls Behälter) sofort — keine Bestätigung nötig"
                  >
                    <option value="">Verschieben nach…</option>
                    {moveTargets.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="primary"
                    disabled={!moveTargetKey}
                    onClick={() => {
                      const target = moveTargets.find((t) => t.key === moveTargetKey);
                      if (!target) return;
                      onMove(target, mitgenommen(item));
                      close();
                    }}
                  >
                    Verschieben
                  </button>
                </>
              )}
              {onUseLadung && ladungMax > 0 && ladungAktuell > 0 && (
                <button
                  type="button"
                  className="small"
                  title={`Verbraucht ${ladungPortion} Ladung(en). Bei mehreren Exemplaren (Anzahl > 1) wird eines mit dem verminderten Stand abgespalten, der Rest des Stapels bleibt unangetastet.`}
                  onClick={() => {
                    onUseLadung(mitgenommen(item));
                    close();
                  }}
                >
                  ⚡ Ladung verwenden
                </button>
              )}
              {onDuplicate && (
                <button
                  type="button"
                  className="small"
                  title="Duplizieren — legt eine exakte Kopie daneben an"
                  onClick={() => {
                    onDuplicate(mitgenommen(item));
                    close();
                  }}
                >
                  ⧉ Duplizieren
                </button>
              )}
              {onDelete && (
                <ConfirmDeleteButton
                  title="Gegenstand entfernen"
                  onConfirm={() => {
                    onDelete();
                    close();
                  }}
                >
                  🗑 Löschen
                </ConfirmDeleteButton>
              )}
            </span>
          )}
          <button type="button" className="small" onClick={close}>
            Abbrechen
          </button>
          {item ? (
            <button type="button" className="primary" disabled={!name.trim()} onClick={commit}>
              Speichern
            </button>
          ) : (
            <>
              {stepIdx > 0 && (
                <button type="button" className="small" onClick={() => setStep(steps[stepIdx - 1])}>
                  ← Zurück
                </button>
              )}
              {stepIdx < steps.length - 1 && (
                <button
                  type="button"
                  className={name.trim() ? 'small' : 'primary'}
                  disabled={step === 'grunddaten' && !name.trim()}
                  onClick={advance}
                >
                  Weiter →
                </button>
              )}
              {/* A name is all an item needs: the remaining steps are optional. */}
              {name.trim() && (
                <button type="button" className="primary" onClick={commit}>
                  Gegenstand anlegen
                </button>
              )}
            </>
          )}
        </>
      }
    >
      {/* Bleibt bearbeitbar unabhängig vom Blatt-Anzeigemodus — Duplizieren/
          Löschen im Fuß oben laufen schon unbedingt, die Feldwerte hier sollen
          es genauso (siehe TODO.md, "AddItemDialog's fields should stay
          editable in read-only mode"). */}
      <AlwaysEditable>
        {/* Schritt-Reiter: im Anlegen-Assistenten reine Fortschrittsanzeige
            (disabled — linear, kein Vorgriff), beim Bearbeiten frei anklickbar,
            weil dort schon alles feststeht und es keinen "Fortschritt" gibt,
            den man verlassen könnte (Spieler-Entscheidung). */}
        <div className="dlg-seg">
          {steps.map((s) => (
            <button
              key={s}
              type="button"
              className={step === s ? 'active' : ''}
              disabled={!item}
              onClick={() => item && setStep(s)}
            >
              {WIZARD_STEP_LABELS[s]}
            </button>
          ))}
        </div>

        {step === 'art' && (
          <>
            <div className="dlg-seg">
              <button type="button" className={mode === 'allgemein' ? 'active' : ''} onClick={() => changeMode('allgemein')}>
                Allgemein
              </button>
              <button type="button" className={mode === 'ausruestung' ? 'active' : ''} onClick={() => changeMode('ausruestung')}>
                Ausrüstung
              </button>
              <button type="button" className={mode === 'waffe' ? 'active' : ''} onClick={() => changeMode('waffe')}>
                Waffe
              </button>
            </div>
            {/* Nah-/Fernkampf ist dieselbe Entscheidungs-Ebene wie "Waffe"
                selbst ("welche Art Waffe es ist", Spieler-Formulierung) — daher
                hier, nicht erst in "Eigenschaften". */}
            {mode === 'waffe' && (
              <div className="dlg-seg">
                <button type="button" className={waffenArt === 'nah' ? 'active' : ''} onClick={() => changeWaffenArt('nah')}>
                  Nahkampf
                </button>
                <button type="button" className={waffenArt === 'fern' ? 'active' : ''} onClick={() => changeWaffenArt('fern')}>
                  Fernkampf
                </button>
              </div>
            )}
          </>
        )}

        {step === 'grunddaten' && (
          <>
            <label className="dlg-field">
              Name
              <input
                value={name}
                autoFocus
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (item ? commit() : advance())}
              />
            </label>

            <div className="dlg-row2">
              <label className="dlg-field">
                Anzahl
                <NumInput value={anzahl} min={0} onChange={setAnzahl} />
              </label>
              <label className="dlg-field">
                Gewicht (kg/St.)
                <NumInput value={gewicht} min={0} onChange={setGewicht} />
              </label>
            </div>

            {isStorageContainer && (
              <div className="dlg-row2">
                <label className="dlg-field" title="Fassungsvermögen (0 = ohne Angabe)">
                  Kapazität
                  <div className="dlg-row2">
                    <NumInput value={kapazitaet} min={0} onChange={setKapazitaet} />
                    <select aria-label="Einheit" value={kapazitaetArt} onChange={(e) => setKapazitaetArt(e.target.value as KapazitaetArt)}>
                      <option value="gewicht">kg</option>
                      <option value="stueck">Stück</option>
                    </select>
                  </div>
                </label>
                {kapazitaetArt !== 'stueck' && (
                  <label className="dlg-field" title="Gewichtsreduktion des Inhalts. 100 % = zählt gar nicht (Beutel des Fassungsvermögens).">
                    Gewichtsreduktion (%)
                    <NumInput value={gewichtsreduktion} min={0} max={100} onChange={setGewichtsreduktion} />
                  </label>
                )}
              </div>
            )}

            {mode === 'allgemein' ? (
              <label className="dlg-field">
                Kategorie
                <input
                  value={kategorie}
                  onChange={(e) => setKategorie(e.target.value)}
                  placeholder="— ohne Kategorie —"
                  list={kategorieListId}
                />
                {/* "Munition" ist fest angepinnt (immer als erste Option da, auch
                    bevor irgendjemand sie je benutzt hat) — siehe MUNITION_KATEGORIE:
                    ein Treffer schaltet in "Eigenschaften" die Munitions-Zusatzfelder
                    frei, ohne dass Munition ein eigener Dialog-Modus wie Ausrüstung/
                    Waffe wäre. */}
                <datalist id={kategorieListId}>
                  {[MUNITION_KATEGORIE, ...categories.filter((c) => c !== MUNITION_KATEGORIE)].map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
            ) : (
              <div className="dlg-field">
                Kategorie
                <div className="dlg-locked">
                  <span className="dlg-badge">{mode === 'waffe' ? waffenKategorie || 'ohne Kategorie' : AUSRUESTUNG_KATEGORIE}</span> fest vorgegeben
                </div>
              </div>
            )}

            {houses && <HausRaumFelder houses={houses} roomsByHaus={roomsByHaus} haus={haus} raum={raum} onChange={(h, r) => (setHaus(h), setRaum(r))} />}

            <label className="dlg-checkbox-row">
              <input type="checkbox" checked={hatLadungen} onChange={(e) => setLadungTracked(e.target.checked)} />
              Hat Ladungen (Zaubertrank-Dosen, Züge aus einem Wasserschlauch, Zauber-Ladungen einer Waffe, …)
            </label>
          </>
        )}

        {step === 'eigenschaften' && (
          <>
            {mode === 'allgemein' && istMunitionKategorie(kategorie) && (
              <div className="dlg-fade-group">
                <div className="dlg-group-label" title="Wird an die Schaden-Formel/FK-Probe der Fernkampfwaffe angehängt, die diese Munition wählt.">
                  Nur für Munition
                </div>
                <div className="dlg-row2">
                  <label className="dlg-field">
                    Schaden-Zusatz
                    <input value={munitionSchaden} onChange={(e) => setMunitionSchaden(e.target.value)} placeholder="z. B. +1W2 oder +2" />
                  </label>
                  <label className="dlg-field" title="Rüstungsdurchdringung, die zur RD der Waffe dazukommt">
                    RD-Zusatz
                    <input value={munitionRd} onChange={(e) => setMunitionRd(e.target.value)} placeholder="z. B. +2" />
                  </label>
                  <label className="dlg-field">
                    Proben-Bonus
                    <NumInput value={munitionProbenBonus} onChange={setMunitionProbenBonus} />
                  </label>
                </div>
              </div>
            )}

            {mode === 'ausruestung' && (
              <div className="dlg-fade-group">
                <div className="dlg-group-label">Nur für Ausrüstung</div>
                <div className="dlg-row2">
                  <label className="dlg-field">
                    RS
                    {!isGm && rsVerborgen ? (
                      <span className="dlg-locked" title="Von der Spielleitung noch nicht aufgedeckt">
                        ???
                      </span>
                    ) : (
                      <NumInput value={rs} min={0} onChange={setRs} />
                    )}
                    {isGm && rsVerborgen && (
                      <ConfirmDeleteButton
                        title="RS aufdecken — einseitig, keine Rückgängig-Funktion"
                        className="small"
                        onConfirm={() => setRsVerborgen(false)}
                      >
                        👁 Aufdecken
                      </ConfirmDeleteButton>
                    )}
                  </label>
                  <HaltbarkeitField
                    haltbarkeitAktuell={haltbarkeitAktuell}
                    haltbarkeitMax={haltbarkeitMax}
                    haltbarkeitVerborgen={haltbarkeitVerborgen}
                    isGm={isGm}
                    onAktuellChange={setHaltbarkeitAktuell}
                    onMaxChange={(v) => {
                      // Neu eingeschaltet (war 0/0) → auf voll starten, statt
                      // sofort bei 0 % (dieselbe Regel wie im Chip-Editor).
                      setHaltbarkeitMax(v);
                      if (haltbarkeitMax === 0 && haltbarkeitAktuell === 0) setHaltbarkeitAktuell(v);
                    }}
                    onReveal={() => setHaltbarkeitVerborgen(false)}
                  />
                </div>
                {!isStorageContainer && (
                  <label className="dlg-field">
                    Quickslots
                    <NumInput value={quickslots} min={0} onChange={setQuickslots} />
                  </label>
                )}
              </div>
            )}

            {mode === 'waffe' && waffenArt && (
              <div className="dlg-fade-group">
                <div className="dlg-group-label">Nur für Waffen</div>
                <HaltbarkeitField
                  haltbarkeitAktuell={haltbarkeitAktuell}
                  haltbarkeitMax={haltbarkeitMax}
                  haltbarkeitVerborgen={haltbarkeitVerborgen}
                  isGm={isGm}
                  onAktuellChange={setHaltbarkeitAktuell}
                  onMaxChange={(v) => {
                    setHaltbarkeitMax(v);
                    if (haltbarkeitMax === 0 && haltbarkeitAktuell === 0) setHaltbarkeitAktuell(v);
                  }}
                  onReveal={() => setHaltbarkeitVerborgen(false)}
                />
                <WeaponSection
                  waffenArt={waffenArt}
                  stats={waffenStats}
                  onStatsChange={setWaffenStats}
                  talents={talents}
                  isGm={isGm}
                  munition={besitzerItems?.filter((it) => istMunitionKategorie(it.kategorie))}
                />
                {besitzerItems && (
                  <label
                    className="dlg-field"
                    title="Waffen mit demselben Text stapeln sich im Waffen-Reiter zu einer Karte, unabhängig von ihren übrigen Werten. Leer lassen für eine eigene Karte."
                  >
                    Gruppe
                    <SuggestInput
                      value={waffenGruppe}
                      onChange={setWaffenGruppe}
                      placeholder="— eigene Karte —"
                      options={[
                        ...new Set(besitzerItems.filter((it) => it.waffenArt === waffenArt).map((it) => it.waffenGruppe.trim()).filter(Boolean)),
                      ].sort()}
                    />
                  </label>
                )}
              </div>
            )}

            {mode === 'allgemein' && !istMunitionKategorie(kategorie) && (
              <p className="muted">Keine weiteren Eigenschaften für diese Art.</p>
            )}
          </>
        )}

        {step === 'fuellverhalten' && hatLadungen && (
          <LadungField
            ladungAktuell={ladungAktuell}
            ladungMax={ladungMax}
            ladungPortion={ladungPortion}
            showPresets={mode !== 'waffe'}
            onAktuellChange={setLadungAktuell}
            onMaxChange={setLadungMax}
            onPortionChange={setLadungPortion}
          />
        )}

        {step === 'boni' && (
          <>
            <label className="dlg-field">
              Notiz
              <TextInput value={notiz} onChange={setNotiz} />
            </label>
            {isGm ? (
              <ItemTexteEditor texte={texte} onChange={setTexte} />
            ) : (
              // From the live item, not dialog state: a reveal shows up while open.
              item && <ItemTexteAnzeige texte={item.texte} />
            )}

            <BonusRowsEditor bonusse={bonusse} onChange={setBonusse} talents={talents} specialEnergies={specialEnergies} elements={elements} isGm={isGm} />
          </>
        )}
      </AlwaysEditable>
    </Dialog>
  );
}

export function AddContainerDialog({
  open,
  onClose,
  houses,
  roomsByHaus,
  initialHaus,
  initialRaum,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  /** Houses: nur im Gruppeninventar gesetzt — blendet
   * die Haus-/Raum-Felder ein, genau wie bei AddItemDialog. */
  houses?: string[];
  roomsByHaus?: Record<string, string[]>;
  /** Vorbelegung aus dem gerade aktiven Raum-Filter (PoolInventory) — ein neu
   * angelegter Behälter landet dort, wo man gerade hinschaut, statt immer
   * „ohne Haus". Nur ein Vorschlag: bleibt im Dialog änderbar. */
  initialHaus?: string;
  initialRaum?: string;
  onAdd: (fields: Partial<Item>) => void;
}) {
  const [name, setName] = useState('');
  const [haus, setHaus] = useState('');
  const [raum, setRaum] = useState('');
  const [gewicht, setGewicht] = useState(0);
  const [kapazitaet, setKapazitaet] = useState(0);
  const [kapazitaetArt, setKapazitaetArt] = useState<KapazitaetArt>('gewicht');
  const [gewichtsreduktion, setGewichtsreduktion] = useState(0);
  const [notiz, setNotiz] = useState('');

  // Beim Öffnen aus dem aktiven Raum-Filter seeden — dasselbe Muster wie
  // AddItemDialogs Seed-Effekt (siehe dort), nur ohne `item`-Zweig, da dieser
  // Dialog reine Anlage bleibt.
  useLayoutEffect(() => {
    if (!open) return;
    setHaus(initialHaus ?? '');
    setRaum(initialRaum ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialHaus, initialRaum]);
  const geaendert = useGeaendert(open, [name, haus, raum, gewicht, kapazitaet, kapazitaetArt, gewichtsreduktion, notiz], [initialHaus, initialRaum]);

  const reset = () => {
    setName('');
    setHaus('');
    setRaum('');
    setGewicht(0);
    setKapazitaet(0);
    setKapazitaetArt('gewicht');
    setGewichtsreduktion(0);
    setNotiz('');
  };
  const close = () => {
    reset();
    onClose();
  };
  const commit = () => {
    if (!name.trim()) return;
    onAdd({
      name: name.trim(),
      istBehaelter: true,
      // Immer 'storage': Schnellzugriff (containerArt 'quick') gehört getragener
      // Ausrüstung und wird ausschließlich über deren Quickslots-Feld angelegt
      // (itemDialogs.tsx, AddItemDialog mode 'ausruestung') — das setzt korrekt
      // location: 'bench'. Über diesen Dialog (Inventar/Gruppenpool) angelegt,
      // landete ein 'quick'-Behälter dagegen bei location: 'inventar', wo ihn
      // weder Inventar.tsx noch Ausruestung.tsx je rendert: unsichtbar, aber im
      // Traglast-Gewicht trotzdem mitgezählt. Im Gruppenpool ergibt „Schnell-
      // zugriff" ohnehin nie Sinn — ein Pool-Item hat niemanden, der es trägt.
      containerArt: 'storage',
      gewicht,
      kapazitaet,
      kapazitaetArt,
      gewichtsreduktion: kapazitaetArt === 'stueck' ? 0 : gewichtsreduktion,
      notiz,
      // Wie bei AddItemDialog: nur einbeziehen, wenn die Felder auch sichtbar
      // waren (houses gesetzt) — sonst nie stillschweigend haus/raum setzen.
      ...(houses ? { haus, raum: haus ? raum : '' } : {}),
    });
    close();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Behälter anlegen"
      geaendert={geaendert}
      footer={
        <>
          <button type="button" className="small" onClick={close}>
            Abbrechen
          </button>
          <button type="button" className="primary" disabled={!name.trim()} onClick={commit}>
            Behälter anlegen
          </button>
        </>
      }
    >
      {/* Also outside the sheet's edit mode, like AddItemDialog. */}
      <AlwaysEditable>
        <label className="dlg-field">
          Name
          <input
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && commit()}
          />
        </label>

        {houses && <HausRaumFelder houses={houses} roomsByHaus={roomsByHaus} haus={haus} raum={raum} onChange={(h, r) => (setHaus(h), setRaum(r))} />}

        <div className="dlg-row2">
          <label className="dlg-field">
            Eigengewicht (kg)
            <NumInput value={gewicht} min={0} onChange={setGewicht} />
          </label>
          <label className="dlg-field">
            Kapazität
            <NumInput value={kapazitaet} min={0} onChange={setKapazitaet} />
          </label>
        </div>

        <label className="dlg-field">
          Einheit
          <select value={kapazitaetArt} onChange={(e) => setKapazitaetArt(e.target.value as KapazitaetArt)}>
            <option value="gewicht">kg</option>
            <option value="stueck">Stück</option>
          </select>
        </label>

        {kapazitaetArt !== 'stueck' && (
          <label className="dlg-field">
            Gewichtsreduktion (%)
            <NumInput value={gewichtsreduktion} min={0} max={100} onChange={setGewichtsreduktion} />
          </label>
        )}

        <label className="dlg-field">
          Notiz
          <TextInput value={notiz} onChange={setNotiz} />
        </label>
      </AlwaysEditable>
    </Dialog>
  );
}
