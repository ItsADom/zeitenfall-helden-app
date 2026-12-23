// Companions (Begleiter): animals, familiars, squires that belong to another
// character. See docs/concepts/companions.md.

import type { BegleiterArt } from './steckbrief.js';

/** Who rolls for a companion. Only the GM changes it. */
export type CompanionRollsBy = 'gm' | 'player';

export const MAX_COMPANIONS = 20;

/**
 * Postponed to 1.1: false hides „+ Begleiter", the only way to a companion in
 * the app, and everything else about companions shows only once one exists. The
 * server still creates them (tests, showcase seed). What else to undo for 1.1:
 * docs/concepts/companions.md, "Postponed to 1.1".
 */
export const BEGLEITER_ANLEGEN: boolean = false;

/**
 * Starting templates. A template only pre-fills a fresh sheet; afterwards it is
 * ordinary data. Only `art` is kept, and can be switched on the sheet: animal or
 * humanoid decides which personal fields it has (steckbrief.ts). `kategorien` become suggestions for the Kategorie field of abilities
 * (training like „Kommunikation III" is a passive ability). An animal's
 * Unarten (bad habits) are ordinary Nachteile on the Vorteile & Nachteile tab.
 */
export interface CompanionTemplate {
  key: string;
  label: string;
  hint: string;
  kategorien: string[];
  art: BegleiterArt;
  /** Body type the Körper tab starts with (koerper.ts); omitted = the humanoid default. */
  koerperform?: 'vierbeiner';
}

export const COMPANION_TEMPLATES: readonly CompanionTemplate[] = [
  {
    key: 'tier',
    label: 'Tier',
    hint: 'Reittier, Hund, Falke … mit Ausbildung, Fertigkeiten und Unarten',
    kategorien: ['Ausbildung', 'Fertigkeit', 'Kampffertigkeit'],
    art: 'tier',
    koerperform: 'vierbeiner',
  },
  {
    key: 'vertrauter',
    label: 'Vertrauter',
    hint: 'Magisch gebundenes Wesen mit eigenen Fähigkeiten',
    kategorien: ['Ausbildung', 'Fertigkeit', 'Vertrautenmagie'],
    art: 'tier',
  },
  {
    key: 'gefolge',
    label: 'Gefolgsperson',
    hint: 'Knappe, Diener, Söldner: ein Bogen wie für einen Charakter',
    kategorien: [],
    art: 'humanoid',
  },
];

export const companionTemplate = (key: unknown): CompanionTemplate =>
  COMPANION_TEMPLATES.find((t) => t.key === key) ?? COMPANION_TEMPLATES[0];

/** A companion as listed on its owner's sheet. */
export interface CompanionSummary {
  id: number;
  name: string;
  rollsBy: CompanionRollsBy;
}

/** Set on a sheet that IS a companion. ownerId null = handed to the GM. */
export interface CompanionOf {
  ownerId: number | null;
  ownerName: string;
  rollsBy: CompanionRollsBy;
  /** The group it plays in: its owner's (or, handed to the GM, the remembered one). Rolls go there. */
  groupId: number | null;
  /** The owner's event groups: a companion may be rolled for there too. */
  tempGroupIds: number[];
}
