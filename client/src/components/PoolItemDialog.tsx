import type { Item } from '@shared/items';
import type { SpecialEnergyCatalogRow, TalentCatalogRow } from './charSheet';
import { AddItemDialog, type MoveTarget } from './itemDialogs';

/** The dialog for an existing item of a pool (group, GM); BogenItemDialog is the character's. */
export function PoolItemDialog({
  uid,
  onClose,
  items,
  categories,
  houses,
  roomsByHaus,
  talents,
  specialEnergies,
  isGm,
  moveTargets,
  onSave,
  onDuplicate,
  onDelete,
  onUseLadung,
  onMove,
}: {
  uid: string | null;
  onClose: () => void;
  items: Item[];
  categories: string[];
  houses?: string[];
  roomsByHaus?: Record<string, string[]>;
  talents: TalentCatalogRow[];
  specialEnergies: SpecialEnergyCatalogRow[];
  isGm: boolean;
  moveTargets: MoveTarget[];
  onSave: (uid: string, patch: Partial<Item>) => void;
  onDuplicate: (uid: string, patch: Partial<Item>) => void;
  onDelete: (uid: string) => void;
  onUseLadung: (uid: string, patch: Partial<Item>) => void;
  onMove: (uid: string, target: MoveTarget, patch: Partial<Item>) => void;
}) {
  const item = uid === null ? undefined : items.find((it) => it.uid === uid);
  return (
    <AddItemDialog
      open={!!item}
      onClose={onClose}
      categories={categories}
      // What lies in a container is where the container is.
      houses={item?.location !== 'behaelter' ? houses : undefined}
      roomsByHaus={roomsByHaus}
      item={item}
      talents={talents}
      specialEnergies={specialEnergies}
      elements={[]}
      isGm={isGm}
      onSave={(patch) => uid && onSave(uid, patch)}
      onDuplicate={(patch) => uid && onDuplicate(uid, patch)}
      onDelete={() => uid && onDelete(uid)}
      onUseLadung={(patch) => uid && onUseLadung(uid, patch)}
      moveTargets={moveTargets}
      onMove={(target, patch) => uid && onMove(uid, target, patch)}
    />
  );
}
