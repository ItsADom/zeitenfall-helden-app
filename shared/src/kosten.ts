// Costs of spells and abilities. `Ability.kosten` stays ONE text field; the
// dialog's rows and the automatic deduction (server/src/abzug.ts) read it
// through leseKosten and write it through schreibeKosten. So older entries need
// no migration: "5 AP" is understood as it stands, and a text nobody can
// calculate with ("1 AP pro Satz") stays exactly as typed and costs nothing
// automatically.
import type { ResourceKey } from './types.js';
import { RESOURCE_KEYS } from './types.js';

export const KOSTEN_KUERZEL: Record<ResourceKey, string> = { le: 'LP', aus: 'AUS', ase: 'ASP' };

export interface KostenTeil {
  betrag: number;
  /** A ResourceKey, or the name of one of the character's special energies. */
  energie: string;
  /** "4 bis X": `betrag` is only the minimum. */
  variabel: boolean;
}

export interface Kosten {
  teile: KostenTeil[];
  /** Free text: a remark in brackets behind the costs, or all of it when it can't be read. */
  zusatz: string;
}

const EINHEITEN: Record<ResourceKey, string[]> = {
  le: ['lp', 'le', 'leben', 'lebenspunkte', 'lebensenergie'],
  aus: ['aus', 'au', 'aup', 'ausdauer', 'ausdauerpunkte'],
  // In this game "AP" on a spell always means astral energy.
  ase: ['asp', 'ap', 'ase', 'ae', 'astralpunkte', 'astralenergie'],
};

const klein = (s: string): string => s.trim().toLowerCase();
export const MAX_KOSTEN = 9999;

export const istGrundEnergie = (energie: string): energie is ResourceKey => (RESOURCE_KEYS as string[]).includes(energie);
export const kostenEinheit = (energie: string): string => (istGrundEnergie(energie) ? KOSTEN_KUERZEL[energie] : energie);

function energieAus(einheit: string, magisch: boolean, spezial: readonly string[]): string | null {
  const e = klein(einheit);
  // A bare number means astral energy on a spell; on an ability it could be anything.
  if (!e) return magisch ? 'ase' : null;
  const fest = RESOURCE_KEYS.find((k) => EINHEITEN[k].includes(e));
  return fest ?? spezial.map((s) => s.trim()).find((s) => s && klein(s) === e) ?? null;
}

function leseTeil(text: string, magisch: boolean, spezial: readonly string[], zurueck: (s: string) => string): KostenTeil | null {
  const t = text.trim();
  let m: RegExpExecArray | null;
  let zahl = '';
  let einheit = '';
  let variabel = true;
  if ((m = /^(\d+)\s*(?:bis|-|–)\s*x(?:\s+(.+))?$/i.exec(t))) [zahl, einheit] = [m[1], m[2] ?? ''];
  else if ((m = /^(\d+)\s*(\D+?)\s+bis\s+x$/i.exec(t))) [zahl, einheit] = [m[1], m[2]];
  else if ((m = /^(?:min\.?|mind\.?|mindestens|ab)\s*(\d+)\s*(\D*)$/i.exec(t))) [zahl, einheit] = [m[1], m[2]];
  else if ((m = /^x(?:\s+(.+))?$/i.exec(t))) [zahl, einheit] = ['0', m[1] ?? ''];
  else if ((m = /^(\d+)\s*(\D*)$/.exec(t))) [zahl, einheit, variabel] = [m[1], m[2], false];
  else return null;
  const energie = energieAus(zurueck(einheit), magisch, spezial);
  const betrag = Number(zahl);
  return energie === null || betrag > MAX_KOSTEN ? null : { betrag, energie, variabel };
}

// A special energy's name may itself hold brackets, digits or a "+" ("Qi
// (dunkel)"), so known names are swapped for one private-use character each
// before the text is taken apart. Longest first: "Qi (dunkel)" before "Qi".
const PLATZHALTER = 0xe000;
function ersetzeNamen(text: string, namen: readonly string[]): string {
  let out = text;
  namen.forEach((n, i) => {
    const muster = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(\\d|x)\\s+${muster}(?=\\s*(?:$|\\+|\\(|bis\\s+x))`, 'gi'), `$1 ${String.fromCharCode(PLATZHALTER + i)}`);
  });
  return out;
}

/** `spezial`: names of the special energies the character has. */
export function leseKosten(text: string, magisch: boolean, spezial: readonly string[] = []): Kosten {
  const roh = text.trim();
  if (!roh) return { teile: [], zusatz: '' };
  const fest = Object.values(EINHEITEN).flat();
  const namen = [...new Set(spezial.map((s) => s.trim()))].filter((s) => s && !fest.includes(klein(s))).sort((a, b) => b.length - a.length);
  const zurueck = (s: string): string => s.replace(/[\ue000-\uf8ff]/g, (c) => namen[c.charCodeAt(0) - PLATZHALTER] ?? c);
  const ohneNamen = ersetzeNamen(roh, namen);
  const mitZusatz = /^([^(]+?)\s*\((.*)\)$/s.exec(ohneNamen);
  const teile = (mitZusatz ? mitZusatz[1] : ohneNamen).split(/\s*\+\s*(?=\d|x\b|min|ab\s)/i).map((t) => leseTeil(t, magisch, namen, zurueck));
  if (teile.some((t) => t === null)) return { teile: [], zusatz: roh };
  return { teile: teile as KostenTeil[], zusatz: mitZusatz ? zurueck(mitZusatz[2]).trim() : '' };
}

export function schreibeKosten({ teile, zusatz }: Kosten): string {
  const kosten = teile
    .filter((t) => t.betrag > 0 || t.variabel)
    .map((t) => `${t.betrag}${t.variabel ? ' bis X' : ''} ${kostenEinheit(t.energie)}`)
    .join(' + ');
  const rest = zusatz.trim();
  return kosten && rest ? `${kosten} (${rest})` : kosten || rest;
}

/** A bonus never makes something that costs energy free. */
export const MIN_KOSTEN_MIT_BONUS = 1;

/** One entry per energy, with the item bonuses on the element's costs applied. */
export function kostenMitBoni(teile: readonly KostenTeil[], boni: Partial<Record<ResourceKey, number>>): KostenTeil[] {
  const out: KostenTeil[] = [];
  for (const t of teile) {
    const da = out.find((o) => o.energie === t.energie);
    if (da) {
      da.betrag += t.betrag;
      da.variabel ||= t.variabel;
    } else out.push({ ...t });
  }
  for (const t of out) {
    const bonus = istGrundEnergie(t.energie) ? (boni[t.energie] ?? 0) : 0;
    if (bonus && t.betrag > 0) t.betrag = Math.max(MIN_KOSTEN_MIT_BONUS, Math.ceil(t.betrag + bonus));
  }
  return out;
}

/** A failed probe costs half, rounded up; a critical failure and every success the full amount. */
export function kostenNachWurf(betrag: number, wurf: { success: boolean; criticalFailure: boolean }): number {
  return wurf.success || wurf.criticalFailure ? betrag : Math.ceil(betrag / 2);
}
