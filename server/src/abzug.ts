// Automatic deductions („Automatisch abziehen" in the settings), each off unless
// the character's own player switched it on:
//  - one piece of ammunition per ranged probe, hit or miss, taken off right away;
//  - the costs of a spell or ability, taken off once the result is final
//    (after any confirmation roll), because the result decides how much.
// Never blocks a roll; an empty stock only gives a hint.
import { elementKostenBoni, istGrundEnergie, kostenEinheit, kostenMitBoni, kostenNachWurf, leseKosten, MAX_KOSTEN, munitionFuer } from 'shared';
import type { EnergieKosten, EnergiePosten, Item, ProbeSource, ProbeRollPayload, RollFeedEntry, Verbrauch } from 'shared';
import { activeSheetId, dataOwner, loadItems, loadSpecialResources, loadStats } from './characterData.js';
import { db } from './db.js';
import { updateFeedRoll } from './feed.js';
import { meldeCharakter } from './live/themen.js';

export interface AbzugEinstellung {
  munition: boolean;
  energie: boolean;
}

export function ladeAbzug(userId: number): AbzugEinstellung {
  const row = db.prepare('SELECT abzug_munition AS munition, abzug_energie AS energie FROM users WHERE id = ?').get(userId) as
    | { munition: number; energie: number }
    | undefined;
  return { munition: !!row?.munition, energie: !!row?.energie };
}

/** Changes only the switches that are named. */
export function speichereAbzug(userId: number, roh: unknown): AbzugEinstellung {
  const neu = (roh ?? {}) as Record<string, unknown>;
  const jetzt = ladeAbzug(userId);
  const munition = typeof neu.munition === 'boolean' ? neu.munition : jetzt.munition;
  const energie = typeof neu.energie === 'boolean' ? neu.energie : jetzt.energie;
  db.prepare('UPDATE users SET abzug_munition = ?, abzug_energie = ? WHERE id = ?').run(munition ? 1 : 0, energie ? 1 : 0, userId);
  return { munition, energie };
}

/** What a probe costs; spread into the roll. The PLAYER's switches count, whoever rolls. */
export function verbrauche(charId: number, source: ProbeSource): Pick<ProbeRollPayload, 'verbrauch' | 'kosten'> {
  const fernkampf = source.kind === 'weapon' && source.probe === 'fk';
  if (!fernkampf && source.kind !== 'ability') return {};
  const besitzer = db.prepare('SELECT owner_user_id AS id FROM characters WHERE id = ?').get(charId) as { id: number } | undefined;
  if (!besitzer) return {};
  const an = ladeAbzug(besitzer.id);
  if (source.kind === 'ability') return an.energie ? merkeKosten(charId, source.abilityId) : {};
  return an.munition && source.kind === 'weapon' ? verbraucheMunition(charId, source.itemId) : {};
}

// --- Ammunition ---

function verbraucheMunition(charId: number, itemId: number): Pick<ProbeRollPayload, 'verbrauch'> {
  const items = loadItems(charId);
  const waffe = items.find((it) => it.id === itemId);
  const munition = waffe && munitionFuer(waffe, items);
  if (!munition) return {};
  const verbrauch: Verbrauch = { charId, uid: munition.uid, name: munition.name || 'Munition', rest: munition.anzahl };
  if (munition.anzahl <= 0) return { verbrauch: { ...verbrauch, leer: true } };
  return { verbrauch: { ...verbrauch, rest: aendere(charId, munition, -1) } };
}

function aendere(charId: number, item: Item, um: number): number {
  const rest = Math.max(0, item.anzahl + um);
  db.prepare('UPDATE char_items SET anzahl = ? WHERE id = ?').run(rest, item.id);
  meldeCharakter(charId);
  return rest;
}

// --- Energy ---

// The price as it stands at the moment of the roll. Nothing is taken off yet
// (`offen`); the sheet is noted too, since another form may be active by the
// time a confirmation is rolled or the roll is undone.
function merkeKosten(charId: number, abilityId: number): Pick<ProbeRollPayload, 'kosten'> {
  const sheetId = activeSheetId(charId);
  const a = db
    .prepare('SELECT kosten, magisch, element FROM char_abilities WHERE character_id = ? AND id = ?')
    .get(dataOwner(sheetId, 'faehigkeiten'), abilityId) as { kosten: string; magisch: number; element: string } | undefined;
  if (!a?.kosten) return {};
  const { teile } = leseKosten(a.kosten, !!a.magisch, loadSpecialResources(sheetId).map((s) => s.name));
  const posten = kostenMitBoni(teile, elementKostenBoni(a.element, loadStats(sheetId).boni))
    .filter((t) => t.betrag > 0 || t.variabel)
    .map((t): EnergiePosten => ({ energie: t.energie, name: kostenEinheit(t.energie), voll: t.betrag, betrag: t.betrag, genommen: 0, rest: 0, ...(t.variabel ? { variabel: true } : {}) }));
  return posten.length ? { kosten: { charId, sheetId, posten, offen: true } } : {};
}

/** Takes the costs off as soon as the result is final; otherwise returns the roll as it is. */
export function verrechneKosten<R extends { mode: string }>(roll: R): R {
  const probe = roll as unknown as ProbeRollPayload;
  if (roll.mode !== 'probe' || !probe.kosten?.offen || !probe.resolved) return roll;
  const { offen: _offen, ...kosten } = probe.kosten;
  const posten = kosten.posten.map((p) => nimm(kosten.sheetId, p, kostenNachWurf(p.betrag, probe)));
  meldeCharakter(kosten.charId);
  return { ...roll, kosten: { ...kosten, posten } };
}

// Special energies are found by name: their rows get new ids whenever the list is saved.
function energieZeile(sheetId: number, energie: string): { aktuell: number; setze: (wert: number) => void } | null {
  if (istGrundEnergie(energie)) {
    const r = db.prepare('SELECT aktuell FROM char_resources WHERE character_id = ? AND key = ?').get(sheetId, energie) as { aktuell: number } | undefined;
    return r ? { aktuell: r.aktuell, setze: (w) => db.prepare('UPDATE char_resources SET aktuell = ? WHERE character_id = ? AND key = ?').run(w, sheetId, energie) } : null;
  }
  const name = energie.trim().toLowerCase();
  const r = (db.prepare('SELECT id, name, aktuell FROM char_special_resources WHERE character_id = ? ORDER BY pos, id').all(sheetId) as {
    id: number;
    name: string;
    aktuell: number;
  }[]).find((s) => s.name.trim().toLowerCase() === name);
  return r ? { aktuell: r.aktuell, setze: (w) => db.prepare('UPDATE char_special_resources SET aktuell = ? WHERE id = ?').run(w, r.id) } : null;
}

/** Makes `betrag` the amount taken off for this entry, instead of what was taken before. Stops at 0. */
function nimm(sheetId: number, p: EnergiePosten, betrag: number): EnergiePosten {
  const zeile = energieZeile(sheetId, p.energie);
  const da = (zeile?.aktuell ?? 0) + p.genommen;
  const genommen = Math.min(betrag, Math.max(0, da));
  const rest = da - genommen;
  if (zeile && rest !== zeile.aktuell) zeile.setze(rest);
  return { ...p, betrag, genommen, rest };
}

/** What was really put into a variable cost ("4 bis X"), entered under the roll; a failure halves it like any other cost. An error text, or null when done. */
export function setzeKosten(entry: RollFeedEntry, groupId: number, index: unknown, roh: unknown): string | null {
  const probe = entry.roll.mode === 'probe' ? entry.roll : undefined;
  const kosten = probe?.kosten;
  const posten = kosten?.posten[Number(index)];
  if (!probe || !kosten || kosten.offen || kosten.zurueck || !posten?.variabel) return 'Hier lässt sich nichts eintragen';
  if (typeof roh !== 'number' || !Number.isInteger(roh) || roh < 0 || roh > MAX_KOSTEN) return 'Ungültiger Betrag';
  if (!energieZeile(kosten.sheetId, posten.energie)) return `${posten.name}: nicht mehr auf dem Bogen`;
  speichereKosten(entry, groupId, { ...kosten, posten: kosten.posten.map((p) => (p === posten ? nimm(kosten.sheetId, { ...p, voll: roh }, kostenNachWurf(roh, probe)) : p)) });
  return null;
}

function speichereKosten(entry: RollFeedEntry, groupId: number, kosten: EnergieKosten): void {
  meldeCharakter(kosten.charId);
  updateFeedRoll(entry.id, groupId, { ...(entry.roll as ProbeRollPayload), kosten });
}

/** „Zurücklegen": the shot or spell didn't happen. An error text, or null when done. */
export function legeZurueck(entry: RollFeedEntry, groupId: number): string | null {
  const roll = entry.roll.mode === 'probe' ? entry.roll : undefined;
  const k = roll?.kosten;
  if (k && !k.offen && !k.zurueck) {
    const weg = k.posten.find((p) => p.genommen > 0 && !energieZeile(k.sheetId, p.energie));
    if (weg) return `${weg.name}: nicht mehr auf dem Bogen`;
    const posten = k.posten.map((p) => ({ ...nimm(k.sheetId, p, 0), betrag: p.betrag }));
    speichereKosten(entry, groupId, { ...k, posten, zurueck: true });
    return null;
  }
  const v = roll?.verbrauch;
  if (!v || v.leer || v.zurueck) return 'Hier gibt es nichts zurückzulegen';
  const item = loadItems(v.charId).find((it) => it.uid === v.uid);
  if (!item) return `${v.name}: nicht mehr im Inventar`;
  const rest = aendere(v.charId, item, 1);
  updateFeedRoll(entry.id, groupId, { ...(entry.roll as ProbeRollPayload), verbrauch: { ...v, rest, zurueck: true } });
  return null;
}
