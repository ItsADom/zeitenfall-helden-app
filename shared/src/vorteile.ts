// Vorteile & Nachteile (built-in tab, replaces the former dynamic tab of the
// same name): professions, advantages, disadvantages and titles as structured
// entries, each edited in its own dialog like spells and items. An entry can
// carry bonuses in the same shape as an item's (ItemBonus); they always apply
// (no "worn" condition) and are never hidden: the player sets them.
import type { BonusQuelle, Item, ItemBonus, StatBoni } from './items.js';
import { boniAusQuellen, getrageneBonusQuellen, makeUid } from './items.js';
import { diffNachUid } from './listOps.js';
import type { UidListOp } from './listOps.js';

export type VorteilArt = 'profession' | 'vorteil' | 'nachteil' | 'titel';
// Also the order of the tab's tables.
export const VORTEIL_ARTEN: readonly VorteilArt[] = ['profession', 'vorteil', 'nachteil', 'titel'];

// Table headings (plural) and dialog wording (singular).
export const VORTEIL_ART_LABELS: Record<VorteilArt, string> = {
  profession: 'Professionsboni',
  vorteil: 'Vorteile',
  nachteil: 'Nachteile',
  titel: 'Titel / Orden',
};
export const VORTEIL_ART_EINZELN: Record<VorteilArt, string> = {
  profession: 'Profession',
  vorteil: 'Vorteil',
  nachteil: 'Nachteil',
  titel: 'Titel / Orden',
};

export const isVorteilArt = (v: unknown): v is VorteilArt => (VORTEIL_ARTEN as readonly unknown[]).includes(v);

export interface Vorteil {
  id: number;
  // Stable, client-assigned id; ops address an entry by it (see listOps.ts).
  uid: string;
  art: VorteilArt;
  name: string;
  // Free text: values like „III" or „2 (Gift)" occur.
  wert: string;
  beschreibung: string;
  notiz: string;
  // Same shape as an item's bonus rows; `verborgen` is always false here.
  boni: ItemBonus[];
}

export function makeVorteil(over: Partial<Vorteil> = {}): Vorteil {
  return { id: 0, uid: makeUid(), art: 'vorteil', name: '', wert: '', beschreibung: '', notiz: '', boni: [], ...over };
}

export type VorteilOp = UidListOp<Vorteil, 'vorteil'>;

// Fields a 'patch' may carry: everything except identity (`id`, `uid`). A
// changed bonus list travels whole inside the patch; that is safe because no
// bonus row is ever hidden from anyone who can edit the entry.
export const VORTEIL_PATCH_KEYS = ['art', 'name', 'wert', 'beschreibung', 'notiz', 'boni'] as const satisfies readonly (keyof Vorteil)[];

export function diffVorteile(prev: readonly Vorteil[], next: readonly Vorteil[]): VorteilOp[] {
  return diffNachUid(prev, next, VORTEIL_PATCH_KEYS, 'vorteil');
}

// Bonus sources for boniAusQuellen (items.ts): every entry counts, always.
export function vorteilBonusQuellen(list: readonly Vorteil[]): BonusQuelle[] {
  return list.map((v) => ({ name: v.name, bonusse: v.boni }));
}

// The sheet's whole StatBoni: worn items plus Vorteile & Nachteile. Client
// (charSheet.tsx) and server (loadStats) both go through this, so the sheet
// and the rolls never disagree.
export function bogenBoni(items: readonly Item[], vorteile: readonly Vorteil[]): StatBoni {
  return boniAusQuellen([...getrageneBonusQuellen(items), ...vorteilBonusQuellen(vorteile)]);
}
