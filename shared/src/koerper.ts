// Körper tab: where on the body a sheet has wounds, scars and marks
// (concept + mockup: docs/concepts/body-map-mockup/index.html).
//
// One uid-keyed list per sheet (form), saved incrementally like Vorteile
// (KoerperOp via diffNachUid). Wounds are ordinary entries of that list: the
// wound counters (sidebar, VTT token, char_meta.small_wounds/big_wounds) are
// DERIVED from it — wundZahlen() — and a counter change from outside the tab
// is turned into entries by wundenAngleichen().
//
// A position is stored relative to a body PART (`teil`, inside the part's
// reference box, see koerperGeometrie.ts), not to the whole picture, so a
// change of body type keeps every mark on the same spot of the same limb.
// Every field is always present (strings, or null for the line end), so a
// patch never needs to say "remove this field".
import { makeUid } from './items.js';
import { diffNachUid } from './listOps.js';
import type { UidListOp } from './listOps.js';

export const KOERPER_ARTEN = ['wunde', 'narbe', 'brand', 'tattoo', 'mutter', 'mal', 'sonst'] as const;
export type KoerperArt = (typeof KOERPER_ARTEN)[number];
export const KOERPER_ART_LABELS: Record<KoerperArt, string> = {
  wunde: 'Wunde',
  narbe: 'Narbe',
  brand: 'Brandmal',
  tattoo: 'Tätowierung',
  mutter: 'Muttermal',
  mal: 'Magisches Mal',
  sonst: 'Sonstiges',
};
export const isKoerperArt = (v: unknown): v is KoerperArt => (KOERPER_ARTEN as readonly unknown[]).includes(v);

// Only meaningful for art === 'wunde'; kept (and ignored) on other entries so
// a scar turned back into a wound gets its old values again.
export const WUND_SCHWEREN = ['leicht', 'schwer'] as const;
export type WundSchwere = (typeof WUND_SCHWEREN)[number];
export const WUND_ZUSTAENDE = ['frisch', 'versorgt'] as const;
export type WundZustand = (typeof WUND_ZUSTAENDE)[number];

// --- body types ---

export const KOERPERFORMEN = ['schlank', 'kraeftig', 'stammig', 'vierbeiner'] as const;
export type KoerperForm = (typeof KOERPERFORMEN)[number];
export const KOERPERFORM_LABELS: Record<KoerperForm, string> = {
  schlank: 'Schlank',
  kraeftig: 'Kräftig',
  stammig: 'Klein & stämmig',
  vierbeiner: 'Vierbeiner',
};
export const STANDARD_KOERPERFORM: KoerperForm = 'schlank';
export const isKoerperForm = (v: unknown): v is KoerperForm => (KOERPERFORMEN as readonly unknown[]).includes(v);

export type KoerperFamilie = 'zweibeiner' | 'vierbeiner';
export const familieVon = (form: KoerperForm): KoerperFamilie => (form === 'vierbeiner' ? 'vierbeiner' : 'zweibeiner');

export const KOERPER_ANSICHTEN = ['vorne', 'hinten', 'links', 'rechts'] as const;
export type KoerperAnsicht = (typeof KOERPER_ANSICHTEN)[number];
export const isKoerperAnsicht = (v: unknown): v is KoerperAnsicht => (KOERPER_ANSICHTEN as readonly unknown[]).includes(v);
export const ANSICHTEN_JE_FAMILIE: Record<KoerperFamilie, readonly KoerperAnsicht[]> = {
  zweibeiner: ['vorne', 'hinten'],
  vierbeiner: ['links', 'rechts'],
};
export const ANSICHT_LABELS: Record<KoerperAnsicht, string> = {
  vorne: 'Vorne',
  hinten: 'Hinten',
  links: 'Linke Seite',
  rechts: 'Rechte Seite',
};
export const familieDerAnsicht = (a: KoerperAnsicht): KoerperFamilie => (a === 'vorne' || a === 'hinten' ? 'zweibeiner' : 'vierbeiner');

// Part keys per family. `-l`/`-r` is the CHARACTER's side, never the viewer's.
export const KOERPERTEILE: Record<KoerperFamilie, readonly string[]> = {
  zweibeiner: ['kopf', 'hals', 'torso', 'guertel', 'arm-l', 'arm-r', 'hand-l', 'hand-r', 'bein-l', 'bein-r', 'fuss-l', 'fuss-r'],
  vierbeiner: ['kopf', 'hals', 'rumpf', 'vb-l', 'vb-r', 'hb-l', 'hb-r', 'schwanz'],
};

const seite = (k: string) => (k.endsWith('-l') ? 'links' : 'rechts');

// Zone name of a part. For humanoids these are the BODY_ZONES names of the
// Ausrüstung tab (items.ts), so a later hit-zone feature can join on them.
export function teilZone(ansicht: KoerperAnsicht, teil: string): string {
  if (familieDerAnsicht(ansicht) === 'zweibeiner') {
    if (teil === 'kopf') return 'Kopf';
    if (teil === 'hals') return 'Hals';
    if (teil === 'torso') return ansicht === 'vorne' ? 'Brust' : 'Rücken';
    if (teil === 'guertel') return 'Gürtel';
    if (teil.startsWith('arm-')) return `Arm ${seite(teil)}`;
    if (teil.startsWith('hand-')) return `Hand ${seite(teil)}`;
    if (teil.startsWith('bein-')) return `Bein ${seite(teil)}`;
    if (teil.startsWith('fuss-')) return 'Füße';
    return teil;
  }
  if (teil === 'kopf') return 'Kopf';
  if (teil === 'hals') return 'Hals';
  if (teil === 'rumpf') return 'Rumpf';
  if (teil === 'schwanz') return 'Schwanz';
  if (teil.startsWith('vb-')) return `Vorderbein ${seite(teil)}`;
  if (teil.startsWith('hb-')) return `Hinterbein ${seite(teil)}`;
  return teil;
}

// --- entries ---

export interface KoerperEintrag {
  id: number;
  uid: string;
  art: KoerperArt;
  schwere: WundSchwere;
  zustand: WundZustand;
  /** '' = no place yet („Ort offen"), e.g. a wound added through a counter. */
  ansicht: KoerperAnsicht | '';
  teil: string;
  /** Position inside the part's reference box (0..1, a little outside allowed). */
  u: number;
  v: number;
  /** End of a line (scar, cut); null = a point. */
  u2: number | null;
  v2: number | null;
  titel: string;
  herkunft: string;
  notiz: string;
}

export function makeKoerperEintrag(over: Partial<KoerperEintrag> = {}): KoerperEintrag {
  return {
    id: 0,
    uid: makeUid(),
    art: 'narbe',
    schwere: 'leicht',
    zustand: 'frisch',
    ansicht: '',
    teil: '',
    u: 0.5,
    v: 0.5,
    u2: null,
    v2: null,
    titel: '',
    herkunft: '',
    notiz: '',
    ...over,
  };
}

export const istPlatziert = (e: Pick<KoerperEintrag, 'ansicht' | 'teil'>): boolean => e.ansicht !== '' && e.teil !== '';

/** Placed AND on a part this body type has (a wolf form can't show a human's „Arm links"). */
export function passtZurForm(e: Pick<KoerperEintrag, 'ansicht' | 'teil'>, form: KoerperForm): boolean {
  if (e.ansicht === '' || e.teil === '') return false;
  const fam = familieVon(form);
  return ANSICHTEN_JE_FAMILIE[fam].includes(e.ansicht) && KOERPERTEILE[fam].includes(e.teil);
}

export const hatText = (e: Pick<KoerperEintrag, 'titel' | 'herkunft' | 'notiz'>): boolean =>
  e.titel.trim() !== '' || e.herkunft.trim() !== '' || e.notiz.trim() !== '';

export type KoerperOp = UidListOp<KoerperEintrag, 'eintrag'>;

export const KOERPER_PATCH_KEYS = [
  'art', 'schwere', 'zustand', 'ansicht', 'teil', 'u', 'v', 'u2', 'v2', 'titel', 'herkunft', 'notiz',
] as const satisfies readonly (keyof KoerperEintrag)[];

export function diffKoerper(prev: readonly KoerperEintrag[], next: readonly KoerperEintrag[]): KoerperOp[] {
  return diffNachUid(prev, next, KOERPER_PATCH_KEYS, 'eintrag');
}

// --- normalization (server input, import) ---

export const MAX_KOERPER_EINTRAEGE = 500;
export const MAX_KOERPER_TEXT = 4000;
/** Upper bound of a wound counter set from outside (VTT, sidebar). */
export const MAX_WUNDEN = 99;

const koord = (v: unknown, fallback: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.max(-1, Math.min(2, n)) * 10000) / 10000;
};

export function normalizeKoerperEintrag(raw: unknown): Omit<KoerperEintrag, 'id'> {
  const o = (raw ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => String(v ?? '').slice(0, MAX_KOERPER_TEXT);
  const ansicht = isKoerperAnsicht(o.ansicht) ? o.ansicht : '';
  const teilRaw = String(o.teil ?? '');
  const teil = ansicht !== '' && KOERPERTEILE[familieDerAnsicht(ansicht)].includes(teilRaw) ? teilRaw : '';
  const platziert = ansicht !== '' && teil !== '';
  const linie = platziert && o.u2 != null && o.v2 != null && Number.isFinite(Number(o.u2)) && Number.isFinite(Number(o.v2));
  return {
    uid: String(o.uid ?? '').slice(0, 64) || makeUid(),
    art: isKoerperArt(o.art) ? o.art : 'sonst',
    schwere: o.schwere === 'schwer' ? 'schwer' : 'leicht',
    zustand: o.zustand === 'versorgt' ? 'versorgt' : 'frisch',
    ansicht: platziert ? ansicht : '',
    teil: platziert ? teil : '',
    u: platziert ? koord(o.u, 0.5) : 0.5,
    v: platziert ? koord(o.v, 0.5) : 0.5,
    u2: linie ? koord(o.u2, 0.5) : null,
    v2: linie ? koord(o.v2, 0.5) : null,
    titel: text(o.titel),
    herkunft: text(o.herkunft),
    notiz: text(o.notiz),
  };
}

// --- wound counters ---

export interface WundZahlen {
  small: number;
  big: number;
}

export function wundZahlen(list: readonly Pick<KoerperEintrag, 'art' | 'schwere'>[]): WundZahlen {
  let small = 0;
  let big = 0;
  for (const e of list) {
    if (e.art !== 'wunde') continue;
    if (e.schwere === 'schwer') big++;
    else small++;
  }
  return { small, big };
}

const zielZahl = (n: number) => Math.max(0, Math.min(MAX_WUNDEN, Math.round(Number(n) || 0)));

/**
 * Brings the list to the given counts — for a counter changed outside the
 * Körper tab (VTT token, an old client's PUT .../wounds), where nobody can be
 * asked which wound is meant.
 *
 * More: fresh wounds without a place („Ort offen") are appended.
 * Fewer, newest first: a wound with neither place nor text disappears; one
 * that carries a place or any text becomes a scar instead, so nothing a
 * player entered is lost (the tab's own „Verheilt …" lets them choose).
 */
export function wundenAngleichen(
  list: readonly KoerperEintrag[],
  ziel: WundZahlen,
  neueUid: () => string = makeUid,
): KoerperEintrag[] {
  let out = list.slice();
  for (const schwere of WUND_SCHWEREN) {
    const soll = zielZahl(schwere === 'leicht' ? ziel.small : ziel.big);
    const istWunde = (e: KoerperEintrag) => e.art === 'wunde' && e.schwere === schwere;
    const ist = out.filter(istWunde).length;
    if (soll > ist) {
      for (let i = ist; i < soll; i++) out.push(makeKoerperEintrag({ uid: neueUid(), art: 'wunde', schwere, zustand: 'frisch' }));
      continue;
    }
    let weg = ist - soll;
    // Bare ones first (nothing to keep), newest first.
    for (let i = out.length - 1; i >= 0 && weg > 0; i--) {
      const e = out[i];
      if (istWunde(e) && !istPlatziert(e) && !hatText(e)) {
        out = [...out.slice(0, i), ...out.slice(i + 1)];
        weg--;
      }
    }
    for (let i = out.length - 1; i >= 0 && weg > 0; i--) {
      const e = out[i];
      if (istWunde(e)) {
        out[i] = { ...e, art: 'narbe' };
        weg--;
      }
    }
  }
  return out;
}
