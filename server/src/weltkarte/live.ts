// World map topics on the live channel (live/hub.ts):
//   karte:<mapId>          the GM's full view of a map
//   karte:<mapId>:<group>  a map as that group knows it
//   ortsplaene:<group>     the table's list of places and plans
//
// Changes are announced only to viewers whose view may actually have changed
// (betroffeneGruppen/mussNachladen in shared), so a group can't even learn
// WHEN the GM works on another group's secrets.
import { karteSichtbar, mussNachladen } from 'shared';
import type { BetroffeneGruppen, KartenBetrachter } from 'shared';
import { melde, pruefeThemen, registriereThema } from '../live/hub.js';
import { ladeKarte, ladeKartenBaum } from './daten.js';
import { betrachterFuer } from './zugriff.js';

registriereThema('karte', (user, mapId, gruppe): KartenBetrachter | null => {
  const betrachter = betrachterFuer(user, gruppe);
  return betrachter && ladeKarte(mapId) && karteSichtbar(mapId, ladeKartenBaum(), betrachter) ? betrachter : null;
});

// At an event table the GM still sees the whole map (tisch.ts), so a GM is
// always told; a player only as a member of a fixed group.
registriereThema('ortsplaene', (user, gruppe): KartenBetrachter | null =>
  user.isGm ? { istGm: true, gruppeId: null } : betrachterFuer(user, gruppe),
);

/** Tells every viewer of `mapId` whose view may have changed to refetch. */
export function meldeKartenAenderung(mapId: number, betroffen: BetroffeneGruppen): void {
  const angeht = (b: KartenBetrachter) => mussNachladen(betroffen, b);
  melde('karte', mapId, angeht);
  melde('ortsplaene', 'alle', angeht);
}

/**
 * Takes the subscription from everyone who may no longer see their map.
 * Called after any change to a place: a place decides the sub-maps hanging on
 * it, whose topics are other ones than the place's own map.
 */
export function pruefeAbos(): void {
  pruefeThemen('karte');
}
