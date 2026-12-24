// The personal fields of a sheet (char_bio): which ones a character, a humanoid
// companion and an animal companion have. A filled field of the other kind is
// never hidden (fremdeFelder), so switching the kind loses nothing.
import type { KoerperForm } from './koerper.js';

export const BEGLEITER_ARTEN = ['tier', 'humanoid'] as const;
export type BegleiterArt = (typeof BEGLEITER_ARTEN)[number];
export const BEGLEITER_ART_LABELS: Record<BegleiterArt, string> = { tier: 'Tier', humanoid: 'Humanoid' };

/** Stored kind of a companion; never chosen (older sheets) = by body type. */
export const begleiterArt = (gespeichert: unknown, form: KoerperForm): BegleiterArt =>
  BEGLEITER_ARTEN.find((a) => a === gespeichert) ?? (form === 'vierbeiner' ? 'tier' : 'humanoid');

export type BioFeld = readonly [key: string, label: string];

/** `singles` = short fields in a compact grid; `pairs` always stay together, `evenPairs` with equal widths. */
export interface BioGruppe {
  title: string;
  singles?: readonly BioFeld[];
  pairs?: readonly (readonly [BioFeld, BioFeld])[];
  evenPairs?: boolean;
}

export const PERSON_GRUPPEN: readonly BioGruppe[] = [
  {
    title: 'Eckdaten',
    singles: [
      ['alterGeburtstag', 'Alter/Geburtstag'],
      ['geschlecht', 'Geschlecht'],
      ['groesse', 'Größe'],
      ['gewicht', 'Gewicht'],
      ['familienstand', 'Familienstand'],
      ['anrede', 'Anrede'],
    ],
  },
  {
    title: 'Aussehen',
    singles: [
      ['augenfarbe', 'Augenfarbe'],
      ['haarfarbe', 'Haarfarbe'],
      ['hautfarbe', 'Hautfarbe'],
    ],
  },
  {
    title: 'Herkunft',
    pairs: [
      [['rasse', 'Rasse'], ['rasseMod', 'Modifikationen (Rasse)']],
      [['kultur', 'Kultur'], ['kulturMod', 'Modifikationen (Kultur)']],
    ],
  },
  {
    title: 'Beruf & Glaube',
    evenPairs: true,
    pairs: [
      [['profession', 'Profession'], ['zweitprofession', 'Zweitprofession']],
      [['gottheit', 'Gottheit'], ['goettergeschenke', 'Göttergeschenke']],
    ],
  },
];

export const TIER_GRUPPEN: readonly BioGruppe[] = [
  {
    title: 'Eckdaten',
    singles: [
      ['alterGeburtstag', 'Alter'],
      ['geschlecht', 'Geschlecht'],
      ['groesse', 'Größe (Schulterhöhe)'],
      ['gewicht', 'Gewicht'],
    ],
  },
  {
    title: 'Aussehen',
    singles: [
      ['augenfarbe', 'Augenfarbe'],
      ['haarfarbe', 'Fell/Gefieder'],
      ['merkmale', 'Besondere Merkmale'],
    ],
  },
  {
    title: 'Herkunft',
    singles: [
      ['tierart', 'Tierart'],
      ['zucht', 'Zucht/Rasse'],
      ['tierHerkunft', 'Herkunft'],
    ],
  },
];

/** The „Begleiterspezifisch" section; plain information. */
export const SPEZIFISCH: Record<BegleiterArt, readonly BioFeld[]> = {
  tier: [
    ['bindungsgrad', 'Bindungsgrad (0 bis 100)'],
    ['reitbarkeit', 'Reitbarkeit'],
    ['zugkraft', 'Zugkraft'],
    ['futter', 'Futter'],
    ['futterHaeufigkeit', 'Wie oft'],
    ['futterMenge', 'Menge pro Tag'],
  ],
  humanoid: [
    ['bindungsgrad', 'Bindungsgrad (0 bis 100)'],
    ['aufgabe', 'Aufgabe'],
    ['unterhalt', 'Lohn/Unterhalt'],
  ],
};

const felder = (gruppen: readonly BioGruppe[]): BioFeld[] => gruppen.flatMap((g) => [...(g.singles ?? []), ...(g.pairs ?? []).flat()]);
const ohne = (alle: readonly BioFeld[], eigene: readonly BioFeld[]) => alle.filter(([k]) => !eigene.some(([e]) => e === k));

export const steckbriefTitel = (art: BegleiterArt | null): string => (art === 'tier' ? 'Steckbrief' : 'Person');
export const steckbriefGruppen = (art: BegleiterArt | null): readonly BioGruppe[] => (art === 'tier' ? TIER_GRUPPEN : PERSON_GRUPPEN);

/** Personal fields of the other kind: shown only while they hold something. A character (null) has none. */
export const fremdeFelder = (art: BegleiterArt | null): BioFeld[] =>
  art === null ? [] : art === 'tier' ? ohne(felder(PERSON_GRUPPEN), felder(TIER_GRUPPEN)) : ohne(felder(TIER_GRUPPEN), felder(PERSON_GRUPPEN));

export const fremdeSpezifische = (art: BegleiterArt): BioFeld[] => ohne(SPEZIFISCH[art === 'tier' ? 'humanoid' : 'tier'], SPEZIFISCH[art]);

// Never part of the summary other players see.
const NICHT_IN_ZUSAMMENFASSUNG = ['rasseMod', 'kulturMod', 'goettergeschenke'];

/** The filled personal fields for the summary, ready to show. */
export const steckbriefZusammenfassung = (bio: Record<string, unknown>, art: BegleiterArt | null): { label: string; wert: string }[] =>
  [...felder(steckbriefGruppen(art)), ...fremdeFelder(art)]
    .filter(([k]) => !NICHT_IN_ZUSAMMENFASSUNG.includes(k) && String(bio[k] ?? '').trim() !== '')
    .map(([k, label]) => ({ label, wert: String(bio[k]) }));
