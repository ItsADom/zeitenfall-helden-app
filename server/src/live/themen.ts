// Which topics does a write request touch? One middleware above all routes
// answers that from the request, so a route never has to remember to announce
// its change. EVERY write route needs a rule here, even if it is "nothing"
// (server/test/live.test.ts fails on one without).
import type { NextFunction, Request, Response } from 'express';
import { listCompanions, companionGroupOf, companionOf } from '../companions.js';
import { identityOf } from '../characterData.js';
import { db } from '../db.js';
import { melde } from './hub.js';

// `art` or `art:id`; `art:alle` = every subscription of that kind; `…@7` = only user 7.
type Themen = string[];
type Regel = [muster: RegExp, themen: (m: string[], req: Request) => Themen];

const NICHTS = (): Themen => [];

function gruppenVon(charId: number): number[] {
  const zeilen = db
    .prepare('SELECT group_id AS id FROM characters WHERE id = ? AND group_id IS NOT NULL UNION SELECT temp_group_id FROM temp_group_members WHERE character_id = ?')
    .all(charId, charId) as { id: number }[];
  return zeilen.map((z) => z.id);
}

/** A character's data changed. `weit`: also what others show of it (name, portrait, group, forms ...). */
function charakter(rohId: string | number, weit = false): Themen {
  const id = identityOf(Number(rohId));
  const begleiter = companionOf(id);
  const gruppe = companionGroupOf(id);
  const gruppen = new Set([...gruppenVon(id), ...(begleiter?.ownerId ? gruppenVon(begleiter.ownerId) : []), ...(gruppe ? [gruppe] : [])]);
  const out = [`charakter:${id}`, ...[...gruppen].map((g) => `uebersicht:${g}`)];
  if (!weit) return out;
  out.push('liste', ...[...gruppen].flatMap((g) => [`gruppe:${g}`, `kalender:${g}`]));
  if (begleiter?.ownerId) out.push(`charakter:${begleiter.ownerId}`);
  for (const b of listCompanions(id)) out.push(`charakter:${b.id}`);
  return out;
}

const gruppe = (id: string | number): Themen => [`gruppe:${id}`, `uebersicht:${id}`];

function charaktereDerGruppe(id: string): Themen {
  const zeilen = db
    .prepare('SELECT id FROM characters WHERE group_id = ? UNION SELECT character_id FROM temp_group_members WHERE temp_group_id = ?')
    .all(Number(id), Number(id)) as { id: number }[];
  // Their companions, and those handed to the GM from this group, start a new day too.
  const begleiter = db
    .prepare('SELECT companion_id AS id FROM character_companions WHERE group_id = ?')
    .all(Number(id)) as { id: number }[];
  const ids = new Set([...zeilen.flatMap((z) => [z.id, ...listCompanions(z.id).map((b) => b.id)]), ...begleiter.map((b) => b.id)]);
  return [...gruppe(id), ...[...ids].flatMap((c) => charakter(c))];
}

function nutzer(id: string | number): Themen {
  const zeilen = db.prepare('SELECT id FROM characters WHERE owner_user_id = ?').all(Number(id)) as { id: number }[];
  return ['liste', ...zeilen.flatMap((z) => charakter(z.id, true))];
}

/** Where an item was moved to (the source is the route itself). */
function umzugsziel(req: Request): Themen {
  const b = (req.body ?? {}) as { toOwnerType?: unknown; toOwnerId?: unknown };
  if (b.toOwnerType === 'gm') return ['gm'];
  if (b.toOwnerType === 'group') return gruppe(Number(b.toOwnerId));
  return b.toOwnerType === 'character' ? charakter(Number(b.toOwnerId)) : [];
}

// First match wins. Paths are relative to /api, lower case.
const REGELN: Regel[] = [
  [/^\/(login|logout)$/, NICHTS],
  [/^\/me\/displayname$/, (_m, req) => (req.user ? nutzer(req.user.id) : [])],
  [/^\/me\//, NICHTS],
  [/^\/easter-eggs\//, NICHTS],
  [/^\/client-fehler$/, NICHTS],

  [/^\/characters$/, () => ['liste', 'anfragen']],
  [/^\/characters\/([^/]+)\/request$/, ([, id]) => [...charakter(id), 'liste', 'anfragen']],
  // GM-only data, shown in the overview; the sheet doesn't have it.
  [/^\/characters\/([^/]+)\/(gm-notiz|tags)(\/|$)/, ([, id]) => charakter(id).filter((t) => t.startsWith('uebersicht:'))],
  [/^\/characters\/([^/]+)\/items\/[^/]+\/move$/, ([, id], req) => [...charakter(id), ...umzugsziel(req)]],
  [
    /^\/characters\/([^/]+)(\/(name|chat-name|theme|forms|active-sheet|sheets|companions|companion-owner|companion-rolls|portrait|token-image)(\/|$)|$)/,
    ([, id]) => charakter(id, true),
  ],
  [/^\/characters\/([^/]+)\//, ([, id]) => charakter(id)],

  // The table has its own room (ws.ts).
  [/^\/groups\/[^/]+\/board\//, NICHTS],
  [/^\/groups\/[^/]+\/houses\/.*\/to-table$/, NICHTS],
  [/^\/groups\/([^/]+)\/schicksalspunkte\/reset$/, ([, id]) => charaktereDerGruppe(id)],
  [/^\/groups\/([^/]+)\/items\/[^/]+\/move$/, ([, id], req) => [...gruppe(id), ...umzugsziel(req)]],
  [/^\/groups\/([^/]+)\/portrait(\/|$)/, ([, id]) => [...gruppe(id), 'liste']],
  [/^\/groups\/([^/]+)\//, ([, id]) => gruppe(id)],

  [/^\/gm\/items\/[^/]+\/move$/, (_m, req) => ['gm', ...umzugsziel(req)]],
  [/^\/gm\//, () => ['gm']],

  [/^\/admin\/users(\/([^/]+))?$/, (m) => (m[2] ? nutzer(m[2]) : ['liste'])],
  // Members see the group's name and each other.
  [/^\/admin\/(?:temp-)?groups(\/([^/]+))?$/, (m) => ['liste', ...(m[2] ? charaktereDerGruppe(m[2]) : [])]],
  [/^\/admin\/(catalogs|language-scripts|currency-systems|currency-denominations)(\/|$)/, () => ['kataloge']],
  [/^\/admin\/requests\/([^/]+)\//, ([, id]) => [...charakter(id, true), 'anfragen']],
  // The new character's id isn't in the request: every group page looks again.
  [/^\/admin\/characters(\/import)?$/, () => ['liste', 'anfragen', 'gruppe:alle', 'uebersicht:alle']],
  [/^\/admin\/characters\/([^/]+)\//, ([, id]) => charakter(id)],
  [/^\/admin\/(bilder-aufraeumen|deploy|client-fehler)(\/|$)/, NICHTS],

  // Reading marks concern only the reader (all of their tabs).
  [/^\/wiki\/(gelesen|alle-gelesen)$/, (_m, req) => (req.user ? [`wiki@${req.user.id}`] : [])],
  [/^\/wiki\//, () => ['wiki']],
  // Announce their own changes, narrowed to the groups that may know
  // (kalender/live.ts, weltkarte/live.ts); a new day, also
  // one reached by setting the date, resets characters as well.
  [/^\/kalender\/([^/]+)\/(?:neuer-tag|heute)$/, ([, id]) => charaktereDerGruppe(id)],
  [/^\/kalender\//, NICHTS],
  [/^\/weltkarte\//, NICHTS],
];

// Express matches paths case-insensitively and tolerates a trailing slash.
const normal = (pfad: string) => pfad.replace(/\/+$/, '').toLowerCase();

export function hatRegel(pfad: string): boolean {
  return REGELN.some(([muster]) => muster.test(normal(pfad)));
}

function themenFuer(req: Request, pfad: string): Themen {
  for (const [muster, themen] of REGELN) {
    const m = muster.exec(pfad);
    if (m) return themen([...m], req);
  }
  return [];
}

export function meldeThemen(themen: Iterable<string>): void {
  for (const thema of new Set(themen)) {
    const [ziel, nutzerId] = thema.split('@');
    const [art, id] = ziel.split(':');
    melde(art, id === undefined ? 0 : id === 'alle' ? 'alle' : Number(id), nutzerId === undefined ? undefined : (_k, u) => u.id === Number(nutzerId));
  }
}

/** For changes to a character that don't come in over REST (the table's wound counters). */
export function meldeCharakter(charId: number): void {
  meldeThemen(charakter(charId));
}

export function liveMeldung(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const pfad = normal(req.path);
  // Asked before AND after: a character that changes groups concerns both, a
  // deleted one can't be looked up any more.
  const vorher = themenFuer(req, pfad);
  res.once('close', () => {
    if (res.statusCode >= 400) return;
    try {
      meldeThemen([...vorher, ...themenFuer(req, pfad)]);
    } catch (e) {
      console.error('Live-Meldung fehlgeschlagen:', e);
    }
  });
  next();
}
