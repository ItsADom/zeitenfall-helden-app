import type { Item } from '@shared/items';
import { dupliziereIn, makeItem, mitPatch, verwendeLadung } from '@shared/items';
import { useAuth } from '../App';
import { useChar } from '../pages/Character';
import { AddItemDialog, useMoveTargets } from './itemDialogs';

/** Which item dialog a sheet tab has open: an existing item, or a new one with the fields its place gives it. */
export type BogenItemZustand =
  | { uid: string; schritt?: 'eigenschaften' }
  | { neu: Partial<Item>; mode?: 'ausruestung' | 'waffe' }
  | null;

/** The item dialog wired to the character sheet, shared by Inventar, Ausrüstung and Waffen. */
export function BogenItemDialog({ zustand, onClose }: { zustand: BogenItemZustand; onClose: () => void }) {
  const { data, update, moveItem, charId, groupId, catalogs } = useChar();
  const { user } = useAuth();
  const moveTargets = useMoveTargets(groupId, { type: 'character', id: charId });
  const items = data.items;
  const setItems = (next: Item[]) => update('items', next);
  const neu = zustand && 'neu' in zustand ? zustand : null;
  const uid = zustand && 'uid' in zustand ? zustand.uid : '';
  const item = items.find((it) => it.uid === uid);
  const categories = [...new Set([...(data.itemCategories ?? []), ...items.map((it) => it.kategorie).filter(Boolean)])].sort((a, b) =>
    a.localeCompare(b, 'de'),
  );
  return (
    <AddItemDialog
      open={!!neu || !!item}
      onClose={onClose}
      categories={categories}
      initialMode={neu?.mode}
      initialWaffenArt={neu?.neu.waffenArt}
      item={item}
      startSchritt={zustand && 'uid' in zustand ? zustand.schritt : undefined}
      besitzerItems={items}
      talents={catalogs.talents}
      specialEnergies={catalogs.specialEnergies}
      elements={data.abilityLists.element}
      isGm={user.isGm}
      onAdd={(fields) => setItems([...items, makeItem({ ...neu?.neu, ...fields })])}
      onSave={(patch) => setItems(mitPatch(items, uid, patch))}
      // The actions come with the dialog's unsaved changes; both go into ONE new
      // list, a second setItems from the same `items` would not see the first.
      onDuplicate={(patch) => setItems(dupliziereIn(mitPatch(items, uid, patch), uid))}
      onUseLadung={(patch) => setItems(verwendeLadung(mitPatch(items, uid, patch), uid))}
      // What a removed container held becomes loose.
      onDelete={() =>
        setItems(
          items
            .filter((it) => it.uid !== uid)
            .map((it) => (it.containerUid === uid ? { ...it, location: 'inventar', containerUid: '' } : it)),
        )
      }
      moveTargets={moveTargets}
      onMove={(target, patch) => {
        setItems(mitPatch(items, uid, patch)); // moveItem saves it before moving
        void moveItem(uid, target);
      }}
    />
  );
}
