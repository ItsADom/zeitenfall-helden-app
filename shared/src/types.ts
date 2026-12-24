// Attribute
export type AttrCode = 'MU' | 'KL' | 'IN' | 'CH' | 'FF' | 'GE' | 'KO' | 'KK';
export const ATTR_CODES: AttrCode[] = ['MU', 'KL', 'IN', 'CH', 'FF', 'GE', 'KO', 'KK'];
// Sozialstatus steht mit in der Attributtabelle, wird aber nie in Proben verwendet
export type AttrRowCode = AttrCode | 'SO';
export const ATTR_ROW_CODES: AttrRowCode[] = [...ATTR_CODES, 'SO'];

export const ATTR_LABELS: Record<AttrRowCode, string> = {
  MU: 'Mut',
  KL: 'Klugheit',
  IN: 'Intuition',
  CH: 'Charisma',
  FF: 'Fingerfertigkeit',
  GE: 'Gewandtheit',
  KO: 'Konstitution',
  KK: 'Körperkraft',
  SO: 'Sozialstatus',
};

export interface AttributeValue {
  akt: number;
  mod: number;
}
export type Attributes = Record<AttrRowCode, AttributeValue>;

// Basiswerte (Heldenbrief rechte Spalte)
export type BaseValueKey =
  | 'at'
  | 'pa'
  | 'bl'
  | 'fk'
  | 'ini'
  | 'artefaktkontrolle'
  | 'todesschwelle'
  | 'wundschwelle'
  | 'ausweichen'
  | 'resilienz'
  | 'mr'
  | 'gs';

// MR steht neben der Resilienz: beides sind Widerstände (Resilienz gegen
// Psyche-Schaden). MR ist zugleich Eingang für Artefaktkontrolle und Resilienz.
export const BASE_VALUE_KEYS: BaseValueKey[] = [
  'at', 'pa', 'bl', 'fk', 'ini', 'artefaktkontrolle',
  'todesschwelle', 'wundschwelle', 'ausweichen', 'resilienz', 'mr', 'gs',
];

export const BASE_VALUE_LABELS: Record<BaseValueKey, { label: string; formel: string }> = {
  at: { label: 'Attacke-Basis', formel: '(MU+GE+KK):5' },
  pa: { label: 'Parade-Basis', formel: '(IN+GE+FF):5' },
  bl: { label: 'Blocken-Basis', formel: '(KO+KK+IN):5' },
  fk: { label: 'Fernkampf-Basis', formel: '(IN+FF+KK):5' },
  ini: { label: 'Initiative-Basis', formel: '(MU+MU+IN+GE):5' },
  artefaktkontrolle: { label: 'Artefaktkontrolle', formel: '(IN+MR+MU)' },
  todesschwelle: { label: 'Todesschwelle', formel: '(Wundschwelle+MU):4' },
  wundschwelle: { label: 'Wundschwelle', formel: '(KO):2' },
  ausweichen: { label: 'Ausweichen', formel: '(GE+GE+IN):3' },
  resilienz: { label: 'Resilienz', formel: '(MU+MU+MR):5 + Rasse' },
  mr: { label: 'Magieresistenz', formel: '(MU+KL+KO):5' },
  gs: { label: 'Geschwindigkeit', formel: '' },
};

// Basiswert-Eingaben: Modifikator je Wert, GS hat zusätzlich einen Basiswert als Eingabe
export interface BaseValueInputs {
  mods: Record<BaseValueKey, number>;
  gsBase: number;
  // Rassengrundwert der Resilienz (additiv zur Attribut-Formel), analog zu
  // gsBase — vorbelegt bei der Rassen-Auswahl (races_catalog.resilienz),
  // danach über den Mod.-Spalte anpassbar (nicht direkt editierbar, sobald
  // die Rasse einen Wert liefert).
  resilienzBase: number;
  // Rassenbonus auf MR/Artefaktkontrolle (races_catalog.mr/.ak) — anders als
  // resilienzBase/gsBase nie freies Eingabefeld: MR und Artefaktkontrolle sind
  // reine Formelwerte ohne eigene Basis-Zelle, der Rassenbonus fließt still in
  // die Formel ein (siehe computeBaseValueBases). 0 ohne Rasse bzw. wenn die
  // Rasse dafür keinen Wert hinterlegt hat.
  mrBase: number;
  akBase: number;
}

/** Training and reading sessions per game day: one shared counter, noted by hand (char_meta.trainingLeseHeute). */
export const TRAINING_LESE_MAX = 4;
export const trainingHeute = (wert: unknown): number => Math.max(0, Math.min(TRAINING_LESE_MAX, Math.trunc(Number(wert) || 0)));

// Energien/Ressourcen (LE, AUS, AsE) — echte Vorräte mit Aktuell/Max.
// Die MR ist keiner davon und liegt bei den Basiswerten.
export type ResourceKey = 'le' | 'aus' | 'ase';
export const RESOURCE_KEYS: ResourceKey[] = ['le', 'aus', 'ase'];
export const RESOURCE_LABELS: Record<ResourceKey, { label: string; formel: string }> = {
  le: { label: 'Lebensenergie', formel: '(KO+KO+KK):2' },
  aus: { label: 'Ausdauer', formel: '(MU+GE+KO):2' },
  ase: { label: 'Astralenergie', formel: '(MU+IN+CH):2' },
};

// Spaltennamen der Energien-Tabellen — eine Stelle für Heldenbrief und Summary,
// damit die Namen nicht auseinanderlaufen. Bonus (permanent) und Gekauft (AP)
// bleiben getrennte Spalten, auch wenn die Formel sie nur addiert: die
// Trennung ist der Nachweis, was mit Abenteuerpunkten gekauft wurde. (Bei der
// MR gab es diesen Grund nicht — sie wurde deshalb zu einem einzelnen
// Basiswert-Modifikator zusammengelegt.) Es gab früher eine zweite,
// gespiegelte Spaltengruppe "Ausbaugrenze / Hard-Cap" (maxPlus/kaufMax) neben
// dieser hier — entfernt, siehe TODO.md "remove hard-caps".
export const RESOURCE_COLUMN_LABELS = {
  formelwert: 'Formelwert',
  bonus: 'Bonus',
  gekauft: 'Gekauft',
  summe: 'Summe',
  maximum: 'Maximum',
  aktuell: 'Aktuell',
} as const;

export interface ResourceInput {
  permanent: number;
  kauf: number;
  aktuell: number;
  besonderes: string;
  // Rassenbonus (races_catalog.le/.au/.ae) — additiv zum Formelwert, vorbelegt
  // bei der Rassen-Auswahl und danach gesperrt (analog zu resilienzBase),
  // NICHT über die Bonus-Spalte editierbar. 0 ohne Rasse bzw. wenn die Rasse
  // dafür keinen Wert hinterlegt hat.
  raceBase: number;
}
export type Resources = Record<ResourceKey, ResourceInput>;

// Spezialenergien: Vorräte neben LE/AUS/AsE, bewusst NUR name/max/aktuell,
// KEINE AP-/Ausbau-Aufteilung. Sie leben in einer EIGENEN Tabelle neben den
// festen Energien, damit die starren Spalten der Resources sie nicht verformen.
// Reihenfolge folgt der Liste (pos), wie bei Talenten/Sprachen.
//
// `catalogId` verweist auf special_energies_catalog (GM-Liste aus name +
// optionaler Formel + Beschreibung, siehe server/data/specialEnergies.json).
// Hat der Katalog-Eintrag eine Formel, wird das gespeicherte `max` NICHT
// benutzt — es wird wie LE/AUS/AsE bei jedem Rendern live aus den Attributen/
// Pools neu berechnet PLUS `bonus` (evaluateEnergyFormula in rules.ts), analog
// zu Bonus bei LE/AUS/AsE — ein Talent/Gegenstand, der NUR diese eine
// Energie anhebt, ohne die Formel selbst zu ändern. Hat der Eintrag KEINE
// Formel (oder `catalogId` ist `null`), bleibt `max` frei vom Spieler
// editierbar wie bisher und `bonus` ist ungenutzt (0, keine eigene Eingabe —
// dort deckt das freie `max` denselben Zweck ab). `catalogId: null` deckt
// außerdem Altbestand aus der Zeit vor dem Katalog ab, dessen Name zu keinem
// Katalog-Eintrag passte — bewusst NICHT automatisch in den Katalog
// übernommen (keine GM-Erfindungen durch Spielertext, siehe die
// Nachzieh-Migration in server/src/seed.ts).
export interface SpecialResource {
  catalogId: number | null;
  name: string;
  max: number;
  bonus: number;
  aktuell: number;
}
// Obergrenzen, damit weder die Oberfläche noch die Ablage überläuft.
export const MAX_SPECIAL_RESOURCES = 50;
export const MAX_SPECIAL_RESOURCE_NAME = 100;

// Externe Attributspunkte: Quellen außerhalb der Stufen-Vergabe (Boni, Artefakte,
// Ausnahmen …), die der Spieler selbst einträgt — nur Quelle + Punktzahl, KEINE
// Zuordnung zu einzelnen Attributen. Fließen in die Berechnung der theoretisch
// verfügbaren Attributspunkte ein (siehe attrPointsTheoreticalTotal in rules.ts).
export interface ExternalAttrPoint {
  quelle: string;
  punkte: number;
}
export const MAX_EXTERNAL_ATTR_POINTS = 50;
export const MAX_EXTERNAL_ATTR_POINT_NAME = 100;

// Talente
export type TalentKategorie = 'kampf' | 'koerper' | 'gesellschaft' | 'natur' | 'wissen' | 'handwerk' | 'gaben';
export const TALENT_KATEGORIE_LABELS: Record<TalentKategorie, string> = {
  kampf: 'Kampftalente',
  koerper: 'Körperliche Talente',
  gesellschaft: 'Gesellschaftliche Talente',
  natur: 'Natur-Talente',
  wissen: 'Wissenstalente',
  handwerk: 'Handwerkstalente',
  gaben: 'Gaben',
};

export interface CharTalent {
  talentId: number;
  taw: number;
  // Nur Kampftalente: Aufteilung des TaW auf AT/PA/BL
  at: number;
  pa: number;
  bl: number;
  spezialisierung: string;
  waffenmeister: string;
  berufsbonus: string;
  notiz: string;
  // Favorit fürs Würfel-Dock (📌 im Talente-Reiter) — taucht dann zusätzlich
  // in der Würfel-Favoriten-Flyout auf (ShortcutsFlyout.tsx).
  favorit: boolean;
}

// Sprachen & Schriften
export interface CharLanguage {
  languageId: number;
  taw: number;
  muttersprache: boolean;
}

// Charakter / Verwaltung
export interface UserInfo {
  id: number;
  username: string;
  displayName: string;
  // Rollen sind unabhängig kombinierbar (jeder ist zusätzlich immer Spieler):
  //   isGm    — Spielleitung: sieht/bearbeitet ALLE Charakterbögen, GM-Übersicht.
  //   isAdmin — Verwaltung: legt Konten an und vergibt Rollen, hat aber KEINEN
  //             Einblick in fremde Charakterbögen (Anti-Cheat). Ein reiner Admin
  //             ist bei Charakteren nur Spieler; wer BEIDES ist, hat GM-Einblick.
  isGm: boolean;
  isAdmin: boolean;
  // Nur im Entwicklungs-/Opt-in-Modus gesetzt: erlaubt dem Spielleiter die
  // „Ansehen als"-Vorschau von Charakteren aus Sicht anderer Nutzer.
  // Deliberately required: an absent field looks exactly like "switched off",
  // which is how the login response lost it once — the bar stayed hidden until
  // a full page reload.
  devViewAs: boolean;
}

// Sichtbarkeits-Sektionen des berechneten Kerns (Bio ist immer sichtbar).
// Generische Sektionen tragen ihre Sichtbarkeit selbst (DynSection.visible).
export const VISIBILITY_SECTIONS = ['attribute', 'basiswerte', 'ressourcen', 'talente', 'waffen', 'sprachen', 'vorteile'] as const;
export type VisibilitySection = (typeof VISIBILITY_SECTIONS)[number];

export const VISIBILITY_LABELS: Record<VisibilitySection, string> = {
  attribute: 'Attribute',
  basiswerte: 'Basiswerte',
  ressourcen: 'Energien',
  talente: 'Talente',
  waffen: 'Waffen',
  sprachen: 'Sprachen',
  vorteile: 'Vorteile & Nachteile',
};
