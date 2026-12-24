// In-game calendar: date arithmetic and wire types. See docs/concepts/calendar.md.
//
// The house calendar is the Zwölfgöttliche Zeitrechnung with plain month and
// weekday names:
//
//  * A year has 12 months of 30 days plus 5 Namenlose Tage = 365 days, no
//    leap years.
//  * Months are Januar..Dezember, paired with the gods' months by season
//    (Januar = Firun, Juli = Praios). The YEAR starts on 1. Juli: it runs
//    Juli..Dezember, then the 5 Namenlose Tage, then Januar..Juni.
//  * The week (Montag..Sonntag) runs on endlessly, but the Namenlose Tage are
//    outside it: they have no weekday and do not advance it.
//
// A date is one integer, the day number: `jahr * 365 + tagImJahr`, where
// tagImJahr 0..179 is Juli..Dezember, 180..184 the Namenlose Tage and
// 185..364 Januar..Juni. Everything else is derived from that number.

export const TAGE_PRO_JAHR = 365;
export const TAGE_PRO_MONAT = 30;
export const NAMENLOSE_TAGE = 5;
/** First day of the Namenlose Tage within the year. */
const NAMENLOS_START = 180;
/** First day of Januar within the year. */
const JANUAR_START = NAMENLOS_START + NAMENLOSE_TAGE;

/** Calendar months, Januar = 0. Not the order within the year (that starts with Juli). */
export const MONATE = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
] as const;

/** Montag = 0. */
export const WOCHENTAGE = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'] as const;
export const WOCHENTAGE_KURZ = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;

/**
 * Suggested month names (the gods' months). Only a suggestion for the GM's
 * settings: the names a group actually shows are its own and may differ.
 */
export const GOETTERMONATE = [
  'Firun',
  'Tsa',
  'Phex',
  'Peraine',
  'Ingerimm',
  'Rahja',
  'Praios',
  'Rondra',
  'Efferd',
  'Travia',
  'Boron',
  'Hesinde',
] as const;

export type KalenderDatum =
  | { jahr: number; art: 'monat'; monat: number; tag: number }
  | { jahr: number; art: 'namenlos'; tag: number };

/** Floor-mod that stays non-negative for negative input. */
function mod(a: number, b: number): number {
  return ((a % b) + b) % b;
}

export function zerlegeTag(tagNr: number): KalenderDatum {
  const jahr = Math.floor(tagNr / TAGE_PRO_JAHR);
  const t = tagNr - jahr * TAGE_PRO_JAHR;
  if (t < NAMENLOS_START) {
    return { jahr, art: 'monat', monat: 6 + Math.floor(t / TAGE_PRO_MONAT), tag: (t % TAGE_PRO_MONAT) + 1 };
  }
  if (t < JANUAR_START) return { jahr, art: 'namenlos', tag: t - NAMENLOS_START + 1 };
  const r = t - JANUAR_START;
  return { jahr, art: 'monat', monat: Math.floor(r / TAGE_PRO_MONAT), tag: (r % TAGE_PRO_MONAT) + 1 };
}

/** Inverse of zerlegeTag. Throws on a date that does not exist. */
export function tagNummer(d: KalenderDatum): number {
  if (!Number.isInteger(d.jahr) || !Number.isInteger(d.tag)) throw new Error('Ungültiges Datum');
  if (d.art === 'namenlos') {
    if (d.tag < 1 || d.tag > NAMENLOSE_TAGE) throw new Error('Ungültiges Datum');
    return d.jahr * TAGE_PRO_JAHR + NAMENLOS_START + d.tag - 1;
  }
  if (!Number.isInteger(d.monat) || d.monat < 0 || d.monat > 11 || d.tag < 1 || d.tag > TAGE_PRO_MONAT) throw new Error('Ungültiges Datum');
  const start = d.monat >= 6 ? (d.monat - 6) * TAGE_PRO_MONAT : JANUAR_START + d.monat * TAGE_PRO_MONAT;
  return d.jahr * TAGE_PRO_JAHR + start + d.tag - 1;
}

/**
 * Running count of week-bearing days: the Namenlose Tage are skipped. null for
 * a Namenloser Tag.
 */
export function wochenZaehler(tagNr: number): number | null {
  const jahr = Math.floor(tagNr / TAGE_PRO_JAHR);
  const t = tagNr - jahr * TAGE_PRO_JAHR;
  if (t >= NAMENLOS_START && t < JANUAR_START) return null;
  return jahr * (TAGE_PRO_JAHR - NAMENLOSE_TAGE) + (t < NAMENLOS_START ? t : t - NAMENLOSE_TAGE);
}

/**
 * Weekday of a day, Montag = 0, or null for a Namenloser Tag. `montagTag` is
 * the day number of any day the GM has declared a Montag (the anchor).
 */
export function wochentag(tagNr: number, montagTag: number): number | null {
  const w = wochenZaehler(tagNr);
  const a = wochenZaehler(montagTag);
  if (w === null) return null;
  // The server refuses an anchor on a Namenloser Tag; 0 keeps this total anyway.
  return mod(w - (a ?? 0), 7);
}

/** Day number of the n-th week-bearing day (inverse of wochenZaehler). */
export function tagAusWochenZaehler(w: number): number {
  const regulaer = TAGE_PRO_JAHR - NAMENLOSE_TAGE;
  const jahr = Math.floor(w / regulaer);
  const n = w - jahr * regulaer;
  return jahr * TAGE_PRO_JAHR + (n < NAMENLOS_START ? n : n + NAMENLOSE_TAGE);
}

/**
 * The anchor (day number of a Montag) that makes `tagNr` the weekday
 * `wochentagHeute` (Montag = 0). null when `tagNr` is a Namenloser Tag.
 */
export function montagFuer(tagNr: number, wochentagHeute: number): number | null {
  const w = wochenZaehler(tagNr);
  return w === null ? null : tagAusWochenZaehler(w - wochentagHeute);
}

/** One block of the year as shown in the month view: a month, or the Namenlose Tage. */
export interface KalenderBlock {
  jahr: number;
  /** 0..12 in year order: 0..5 = Juli..Dezember, 6 = Namenlose Tage, 7..12 = Januar..Juni. */
  index: number;
  art: 'monat' | 'namenlos';
  /** Calendar month (Januar = 0); only for art 'monat'. */
  monat?: number;
  erster: number;
  laenge: number;
}

export const BLOECKE_PRO_JAHR = 13;

export function kalenderBlock(jahr: number, index: number): KalenderBlock {
  const i = mod(index, BLOECKE_PRO_JAHR);
  const j = jahr + Math.floor(index / BLOECKE_PRO_JAHR);
  const basis = j * TAGE_PRO_JAHR;
  if (i < 6) return { jahr: j, index: i, art: 'monat', monat: 6 + i, erster: basis + i * TAGE_PRO_MONAT, laenge: TAGE_PRO_MONAT };
  if (i === 6) return { jahr: j, index: i, art: 'namenlos', erster: basis + NAMENLOS_START, laenge: NAMENLOSE_TAGE };
  return { jahr: j, index: i, art: 'monat', monat: i - 7, erster: basis + JANUAR_START + (i - 7) * TAGE_PRO_MONAT, laenge: TAGE_PRO_MONAT };
}

/** The block a day falls in. */
export function blockVon(tagNr: number): KalenderBlock {
  const d = zerlegeTag(tagNr);
  if (d.art === 'namenlos') return kalenderBlock(d.jahr, 6);
  return kalenderBlock(d.jahr, d.monat >= 6 ? d.monat - 6 : d.monat + 7);
}

/** How a group shows dates: its year count and month names. */
export interface KalenderAnzeige {
  /** Day number of a Montag (global). */
  montagTag: number;
  /** Shown after the year, e.g. „BF". Empty = no label. */
  jahrName: string;
  /** Added to the internal year for display. */
  jahrVersatz: number;
  /** The group's own month names, shown instead of ours: 12 entries, Januar = 0; empty string = keep ours. */
  untertitel: string[];
}

export function jahrText(jahr: number, a: Pick<KalenderAnzeige, 'jahrName' | 'jahrVersatz'>): string {
  const n = jahr + a.jahrVersatz;
  return a.jahrName ? `${n} ${a.jahrName}` : String(n);
}

/** The group's own name for a month (Januar = 0), else the usual one. */
const monatsName = (monat: number, a?: Pick<KalenderAnzeige, 'untertitel'>): string => a?.untertitel[monat]?.trim() || MONATE[monat];

export function blockName(b: KalenderBlock, a?: Pick<KalenderAnzeige, 'untertitel'>): string {
  return b.art === 'namenlos' ? 'Namenlose Tage' : monatsName(b.monat!, a);
}

/** E.g. „Mittwoch, 1. Firun 1049 BF" or „2. Namenloser Tag 1049 BF". */
export function datumText(tagNr: number, a: KalenderAnzeige, mitWochentag = true): string {
  const d = zerlegeTag(tagNr);
  const jahr = jahrText(d.jahr, a);
  if (d.art === 'namenlos') return `${d.tag}. Namenloser Tag ${jahr}`;
  const w = wochentag(tagNr, a.montagTag);
  const vorn = mitWochentag && w !== null ? `${WOCHENTAGE[w]}, ` : '';
  return `${vorn}${d.tag}. ${monatsName(d.monat, a)} ${jahr}`;
}

// ---------------------------------------------------------------------------
// Weather

/** True when a weather roll gets a second d20 (a 1 or a 20). The second number is only noted, never "confirms". */
export function wetterBrauchtZweiten(wurf: number): boolean {
  return wurf === 1 || wurf === 20;
}

/**
 * Who is Wettermacher after `aktuell`, going round `reihenfolge` (character
 * ids). Ids no longer in the group are skipped; null when nobody is left.
 */
export function naechsterWettermacher(reihenfolge: number[], aktuell: number | null): number | null {
  if (reihenfolge.length === 0) return null;
  const i = aktuell === null ? -1 : reihenfolge.indexOf(aktuell);
  return reihenfolge[(i + 1) % reihenfolge.length];
}

/**
 * The effective rotation: the stored order, minus characters that left the
 * group, plus new members at the place they belong. `mitglieder` comes in the
 * default order (alphabetical by player); a newcomer goes in front of the
 * first stored member who sorts after them, so in an alphabetical rotation
 * they land exactly where they belong. Today's Wettermacher is fixed on the
 * day itself, so a newcomer only gets a turn once the rotation reaches them
 * on a later day.
 */
export function wetterReihenfolge(gespeichert: number[], mitglieder: number[]): number[] {
  const rang = new Map(mitglieder.map((id, i) => [id, i]));
  const reihe = gespeichert.filter((id, i) => rang.has(id) && gespeichert.indexOf(id) === i);
  const drin = new Set(reihe);
  for (const id of mitglieder) {
    if (drin.has(id)) continue;
    const r = rang.get(id)!;
    const vor = reihe.findIndex((x) => rang.get(x)! > r);
    reihe.splice(vor === -1 ? reihe.length : vor, 0, id);
    drin.add(id);
  }
  return reihe;
}

// ---------------------------------------------------------------------------
// Journeys: spans of travel days (docs/concepts/calendar.md, "Journeys")

export const MAX_REISETAGE = 3650;

type Spanne = Pick<KalenderReise, 'startTag' | 'tage'>;

/** Arrival day. The departure day is travel day 1. */
export function reiseEnde(r: Spanne): number {
  return r.startTag + r.tage - 1;
}

/** Which travel day of the journey `tag` is (1 = departure), or null if it is not under way. */
export function reisetagAm(r: Spanne, tag: number): number | null {
  return tag >= r.startTag && tag <= reiseEnde(r) ? tag - r.startTag + 1 : null;
}

/** Whole calendar days of a calculated travel time: rounded up, at least one. */
export function reisetageGerundet(tage: number): number {
  return Math.max(1, Math.ceil(tage - 1e-9));
}

/** Suggested name; null = a place the group doesn't know, or no place at all. */
export function reiseName(von: string | null, nach: string | null): string {
  if (von && nach) return von === nach ? `Rundreise ab ${von}` : `${von} → ${nach}`;
  if (nach) return `Reise nach ${nach}`;
  return von ? `Reise ab ${von}` : 'Reise';
}

export const REISE_FARBEN = 4;

/**
 * Where each journey's band goes: `bahn` is the lowest lane free on all its
 * days, `farbe` the lowest colour no overlapping or directly adjoining journey
 * has (once all are taken, colours repeat).
 */
export function reiseBaender<T extends Spanne & { id: number }>(reisen: readonly T[]): { reise: T; bahn: number; farbe: number }[] {
  const fertig: { reise: T; bahn: number; farbe: number }[] = [];
  const kleinste = (belegt: number[]) => {
    let i = 0;
    while (belegt.includes(i)) i++;
    return i;
  };
  for (const reise of [...reisen].sort((a, b) => a.startTag - b.startTag || a.id - b.id)) {
    const beruehrt = fertig.filter((f) => reiseEnde(f.reise) >= reise.startTag - 1);
    const bahn = kleinste(beruehrt.filter((f) => reiseEnde(f.reise) >= reise.startTag).map((f) => f.bahn));
    fertig.push({ reise, bahn, farbe: kleinste(beruehrt.map((f) => f.farbe)) % REISE_FARBEN });
  }
  return fertig;
}

// ---------------------------------------------------------------------------
// Wire types (GET /api/kalender/:gruppeId)

export interface KalenderWetter {
  /** Character whose turn it was (null if the group had nobody). */
  wettermacherId: number | null;
  wettermacherName: string | null;
  wurf: number | null;
  zweiter: number | null;
  /** Name of whoever actually rolled (the GM when standing in). */
  gewuerfeltVon: string | null;
}

export interface KalenderNotiz {
  id: number;
  autorId: number | null;
  autorName: string;
  text: string;
  erstelltAm: string;
}

/** A time of day as entries store it: '00:00' to '23:59'. */
export function istUhrzeit(v: unknown): v is string {
  return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

export interface KalenderEintrag {
  id: number;
  tag: number;
  autorId: number | null;
  autorName: string;
  text: string;
  /** Time of day, 'HH:MM'; null = none given. */
  uhrzeit: string | null;
  /** GM entry visible only to the GM. Never sent to players. */
  privat: boolean;
  ort: { id: number; kartenId: number; name: string } | null;
  notizen: KalenderNotiz[];
  erstelltAm: string;
  geaendertAm: string;
}

export interface KalenderReise {
  id: number;
  startTag: number;
  /** Whole travel days, at least 1. */
  tage: number;
  name: string;
  /** Short remark, e.g. distance and means of travel. */
  text: string;
  /** GM journey visible only to the GM. Never sent to players. */
  privat: boolean;
  autorId: number | null;
  autorName: string;
}

export interface KalenderMitglied {
  id: number;
  name: string;
  ownerUserId: number;
}

export interface KalenderAntwort {
  gruppe: { id: number; name: string };
  anzeige: KalenderAnzeige;
  /** null = the GM has not set a date yet. */
  heute: number | null;
  /** Rotation, effective order (see wetterReihenfolge). */
  reihenfolge: KalenderMitglied[];
  /** Whose turn it is today (character id). */
  wettermacherHeute: number | null;
  /** Days that carry weather or entries, keyed by day number. */
  wetter: Record<number, KalenderWetter>;
  eintraege: KalenderEintrag[];
  /** By start day. */
  reisen: KalenderReise[];
}

