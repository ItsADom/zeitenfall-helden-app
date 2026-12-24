import type { Item } from '@shared/items';
import { ITEM_SORTIERUNGEN, itemsSortiert, type ItemSortierung } from '@shared/itemSortierung';
import { usePersistedState } from './persist';

/**
 * How the items of each container are sorted, remembered per browser. This only
 * changes the view: the stored order stays, and shows again with „Eigene Reihenfolge".
 */
export function useItemSortierung(storageKey: string) {
  const [arten, setArten] = usePersistedState<Record<string, ItemSortierung>>(storageKey, {});
  const art = (behaelter: string): ItemSortierung => arten[behaelter] ?? '';
  return {
    art,
    sortiert: (behaelter: string, items: Item[]) => itemsSortiert(items, art(behaelter)),
    waehle: (behaelter: string, neu: ItemSortierung) =>
      setArten(({ [behaelter]: _alt, ...rest }) => (neu === '' ? rest : { ...rest, [behaelter]: neu })),
  };
}

export function SortierAuswahl({ behaelter, name, sortierung }: { behaelter: string; name: string; sortierung: ReturnType<typeof useItemSortierung> }) {
  return (
    <select
      className="inv-sort"
      value={sortierung.art(behaelter)}
      aria-label={`Sortierung: ${name}`}
      title="Sortierung der Gegenstände, nur in der Ansicht. Umsortieren durch Ziehen geht in der eigenen Reihenfolge."
      onChange={(e) => sortierung.waehle(behaelter, e.target.value as ItemSortierung)}
    >
      {ITEM_SORTIERUNGEN.map((s) => (
        <option key={s.art} value={s.art}>
          {s.label}
        </option>
      ))}
    </select>
  );
}
