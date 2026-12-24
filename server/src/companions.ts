// Companions (Begleiter): docs/concepts/companions.md.
//
// A companion is its own characters row (own identity, own sheet, own items,
// own token) marked in character_companions. Its characters.group_id stays
// NULL like a form's, so no group roster ever lists it; the group it plays in
// is its owner's (companionGroupOf). characters.owner_user_id always mirrors
// the owning character's user, so the ordinary "may edit" check works.
import { MAX_COMPANIONS, companionTemplate } from 'shared';
import type { CompanionOf, CompanionRollsBy, CompanionSummary } from 'shared';
import { db, initCharacterRows } from './db.js';
import { loescheAssetsFuer } from './assets/store.js';
import { instantiateStandardSections, isForm, loeschePouchenFuer, loescheItemsFuer } from './characterData.js';

export const MAX_COMPANION_NAME = 60;

interface CompanionRow {
  companion_id: number;
  owner_id: number | null;
  group_id: number | null;
  rolls_by: CompanionRollsBy;
}

const rowOf = (id: number): CompanionRow | undefined =>
  db.prepare('SELECT companion_id, owner_id, group_id, rolls_by FROM character_companions WHERE companion_id = ?').get(id) as
    | CompanionRow
    | undefined;

/** A standalone character (no form, no companion) — the only thing that may own companions. */
export function canOwnCompanions(characterId: number): boolean {
  return !isForm(characterId) && !rowOf(characterId);
}

/** The group a companion plays in: its owner's, or (handed to the GM) the remembered one. */
export function companionGroupOf(companionId: number): number | null {
  const row = db
    .prepare(
      `SELECT COALESCE(o.group_id, cc.group_id) AS g FROM character_companions cc
       LEFT JOIN characters o ON o.id = cc.owner_id WHERE cc.companion_id = ?`,
    )
    .get(companionId) as { g: number | null } | undefined;
  return row?.g ?? null;
}

/** For the sheet of a companion; undefined for any other character. */
export function companionOf(companionId: number): CompanionOf | undefined {
  const row = rowOf(companionId);
  if (!row) return undefined;
  const owner = row.owner_id
    ? (db.prepare('SELECT name FROM characters WHERE id = ?').get(row.owner_id) as { name: string } | undefined)
    : undefined;
  const tempGroupIds = row.owner_id
    ? (db.prepare('SELECT temp_group_id AS id FROM temp_group_members WHERE character_id = ?').all(row.owner_id) as { id: number }[]).map((g) => g.id)
    : [];
  return { ownerId: row.owner_id, ownerName: owner?.name ?? '', rollsBy: row.rolls_by, groupId: companionGroupOf(companionId), tempGroupIds };
}

/** Who rolls for a companion; only the GM changes it (route). */
export function setCompanionRollsBy(companionId: number, raw: unknown): boolean {
  if (raw !== 'gm' && raw !== 'player') return false;
  return db.prepare('UPDATE character_companions SET rolls_by = ? WHERE companion_id = ?').run(raw, companionId).changes > 0;
}

export function listCompanions(ownerId: number): CompanionSummary[] {
  return (
    db
      .prepare(
        `SELECT c.id, c.name, cc.rolls_by AS rollsBy FROM character_companions cc
         JOIN characters c ON c.id = cc.companion_id
         WHERE cc.owner_id = ? ORDER BY cc.position, c.id`,
      )
      .all(ownerId) as CompanionSummary[]
  );
}

/** Companions whose owner was deleted (handed to the GM), with the group they played in. */
export function listOrphanCompanions(): (CompanionSummary & { groupId: number | null })[] {
  return db
    .prepare(
      `SELECT c.id, c.name, cc.rolls_by AS rollsBy, cc.group_id AS groupId FROM character_companions cc
       JOIN characters c ON c.id = cc.companion_id
       WHERE cc.owner_id IS NULL ORDER BY c.name`,
    )
    .all() as (CompanionSummary & { groupId: number | null })[];
}

export type CreateCompanionResult = { ok: true; id: number } | { ok: false; error: string };

export function createCompanion(ownerId: number, rawName: unknown, templateKey: unknown): CreateCompanionResult {
  const name = String(rawName ?? '').trim();
  if (!name) return { ok: false, error: 'Name darf nicht leer sein' };
  if (name.length > MAX_COMPANION_NAME) return { ok: false, error: `Name darf höchstens ${MAX_COMPANION_NAME} Zeichen lang sein` };
  if (!canOwnCompanions(ownerId)) return { ok: false, error: 'Nur ein Charakter kann Begleiter haben' };
  const owner = db.prepare('SELECT owner_user_id AS user FROM characters WHERE id = ?').get(ownerId) as { user: number } | undefined;
  if (!owner) return { ok: false, error: 'Charakter nicht gefunden' };
  const n = (db.prepare('SELECT COUNT(*) AS n FROM character_companions WHERE owner_id = ?').get(ownerId) as { n: number }).n;
  if (n >= MAX_COMPANIONS) return { ok: false, error: `Höchstens ${MAX_COMPANIONS} Begleiter` };
  const template = companionTemplate(templateKey);
  const tx = db.transaction((): number => {
    const r = db.prepare('INSERT INTO characters (name, owner_user_id, group_id) VALUES (?, ?, NULL)').run(name, owner.user);
    const id = Number(r.lastInsertRowid);
    // Mark it first: initCharacterRows' pouch step and every list filter key on this row.
    const pos = (db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM character_companions WHERE owner_id = ?').get(ownerId) as { p: number }).p;
    db.prepare('INSERT INTO character_companions (companion_id, owner_id, position) VALUES (?, ?, ?)').run(id, ownerId, pos);
    // No pouches: a companion has no money.
    initCharacterRows(id, false);
    instantiateStandardSections(id);
    const insList = db.prepare("INSERT INTO char_ability_lists (character_id, kind, pos, name) VALUES (?, 'kategorie', ?, ?)");
    template.kategorien.forEach((k, i) => insList.run(id, i, k));
    db.prepare('UPDATE char_bio SET begleiterArt = ? WHERE character_id = ?').run(template.art, id);
    if (template.koerperform) db.prepare('INSERT INTO char_koerperform (character_id, form) VALUES (?, ?)').run(id, template.koerperform);
    return id;
  });
  return { ok: true, id: tx() };
}

/**
 * Hand a companion to another character (sold, inherited, given away) or, from
 * the GM's ownerless list, back to one. Items, wounds and portrait travel along
 * because they are the companion's own.
 */
export function setCompanionOwner(companionId: number, newOwnerId: number): boolean {
  if (!rowOf(companionId) || newOwnerId === companionId || !canOwnCompanions(newOwnerId)) return false;
  const owner = db.prepare('SELECT owner_user_id AS user FROM characters WHERE id = ?').get(newOwnerId) as { user: number } | undefined;
  if (!owner) return false;
  const tx = db.transaction(() => {
    const pos = (db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM character_companions WHERE owner_id = ?').get(newOwnerId) as { p: number }).p;
    db.prepare('UPDATE character_companions SET owner_id = ?, group_id = NULL, position = ? WHERE companion_id = ?').run(newOwnerId, pos, companionId);
    db.prepare('UPDATE characters SET owner_user_id = ? WHERE id = ?').run(owner.user, companionId);
    syncTokenOwners();
  });
  tx();
  return true;
}

/** The owning character changed hands (Verwaltung): its companions follow to the new user. */
export function syncCompanionUsers(ownerId: number): void {
  db.prepare(
    `UPDATE characters SET owner_user_id = (SELECT owner_user_id FROM characters WHERE id = ?)
     WHERE id IN (SELECT companion_id FROM character_companions WHERE owner_id = ?)`,
  ).run(ownerId, ownerId);
  syncTokenOwners();
}

/**
 * Before an owner is deleted: its companions go to the GM instead of vanishing.
 * They remember the owner's group so the GM still knows where they played.
 */
export function handCompanionsToGm(ownerId: number, gmUserId: number): void {
  const tx = db.transaction(() => {
    const group = db.prepare('SELECT group_id AS g FROM characters WHERE id = ?').get(ownerId) as { g: number | null } | undefined;
    db.prepare(
      `UPDATE characters SET owner_user_id = ? WHERE id IN (SELECT companion_id FROM character_companions WHERE owner_id = ?)`,
    ).run(gmUserId, ownerId);
    db.prepare('UPDATE character_companions SET owner_id = NULL, group_id = ? WHERE owner_id = ?').run(group?.g ?? null, ownerId);
    syncTokenOwners();
  });
  tx();
}

/**
 * A companion's board tokens carry its player as owner (who may move them);
 * after an owner change they must follow, or the previous player keeps control.
 * The server checks the stored owner, so this holds at once; an open table
 * shows the new owner after its next board load.
 */
function syncTokenOwners(): void {
  db.prepare(
    `UPDATE board_tokens SET owner_user_id = (SELECT owner_user_id FROM characters WHERE id = board_tokens.character_id)
     WHERE character_id IN (SELECT companion_id FROM character_companions)`,
  ).run();
}

/** Delete a companion with the cleanups that have no DB cascade (items, pouches, images). Tokens and initiative cascade. */
export function deleteCompanion(companionId: number): boolean {
  if (!rowOf(companionId)) return false;
  db.prepare('DELETE FROM characters WHERE id = ?').run(companionId);
  loescheAssetsFuer('character', companionId);
  loescheItemsFuer('character', companionId);
  loeschePouchenFuer('character', companionId);
  return true;
}
