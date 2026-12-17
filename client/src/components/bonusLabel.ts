import type { ItemBonus } from '@shared/items';
import type { AttrCode, BaseValueKey, ResourceKey } from '@shared/types';
import { ATTR_LABELS, BASE_VALUE_LABELS, RESOURCE_LABELS } from '@shared/types';
import type { SpecialEnergyCatalogRow, TalentCatalogRow } from './charSheet';

// Kurzbeschreibung eines Bonus (Item-Chip-Tooltip, .chip-bonus; Vorteile-Tabelle) — dieselbe
// Zielraum-Aufschlüsselung wie im Bonus-Editor des Dialogs (itemDialogs.tsx),
// nur als lesbarer Text statt als <select>.
export function bonusLabel(b: ItemBonus, talents: TalentCatalogRow[], specialEnergies: SpecialEnergyCatalogRow[]): string {
  const sign = b.wert > 0 ? '+' : '';
  switch (b.kind) {
    case 'attr':
      return `${ATTR_LABELS[b.code as AttrCode] ?? b.code} ${sign}${b.wert}`;
    case 'baseValue':
      return `${BASE_VALUE_LABELS[b.code as BaseValueKey]?.label ?? b.code} ${sign}${b.wert}`;
    case 'resource':
      return `${RESOURCE_LABELS[b.code as ResourceKey]?.label ?? b.code} ${sign}${b.wert}`;
    case 'talent': {
      const t = talents.find((x) => x.id === Number(b.code));
      return `${t?.name ?? '?'}${b.feld ? ` (${b.feld.toUpperCase()})` : ''} ${sign}${b.wert}`;
    }
    case 'spezial': {
      const e = specialEnergies.find((x) => x.id === Number(b.code));
      return `${e?.name ?? '?'} ${sign}${b.wert}`;
    }
    case 'psyche':
      return `Psyche ${sign}${b.wert}`;
    case 'traglast':
      return `Traglast ${sign}${b.wert} kg`;
    case 'element': {
      const ziel = b.feld === 'probe' ? 'Probe' : b.feld ? `Kosten: ${RESOURCE_LABELS[b.feld as ResourceKey]?.label ?? b.feld}` : '?';
      return `${b.code || '?'} (${ziel}) ${sign}${b.wert}`;
    }
  }
}
