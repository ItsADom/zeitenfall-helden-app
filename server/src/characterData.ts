import {
  ABILITY_FORTSCHRITT_MAX,
  ABILITY_GRADE_MAX,
  ABILITY_PATCH_KEYS,
  ATTR_CODES,
  ATTR_LABELS,
  ATTR_ROW_CODES,
  BASE_VALUE_KEYS,
  BASE_VALUE_LABELS,
  LIST_SECTIONS,
  MAX_EXTERNAL_ATTR_POINTS,
  MAX_EXTERNAL_ATTR_POINT_NAME,
  MAX_SPECIAL_RESOURCES,
  MAX_SPECIAL_RESOURCE_NAME,
  RESOURCE_KEYS,
  RESOURCE_LABELS,
  VISIBILITY_SECTIONS,
  attrPointsActualTotal,
  attrPointsTheoreticalTotal,
  levelForAp,
  computeBaseValues,
  computeResource,
  applyFilterBonus,
  evaluateEnergyFormula,
  psycheMax,
  dynTabId,
  dynTabKey,
  erleichterung,
  BODY_ZONES,
  CONTAINER_ARTEN,
  KAPAZITAET_ARTEN,
  containerSlotCount,
  DYN_CONTAINER_KEY,
  DYN_SLOTS_KEY,
  INVENTAR_KATEGORIEN,
  isPairedZone,
  ELEMENT_BONUS_FELDER,
  ITEM_BONUS_KINDS,
  ITEM_LOCATIONS,
  makeUid,
  ohneVerborgeneItems,
  TALENT_BONUS_FELDER,
  WAFFEN_ARTEN,
  WAFFEN_STAT_FELDER,
  listSectionById,
  NOTIZ_KEY,
  readSlots,
  normalizeColumns,
  normalizeTabOrder,
  normalizeWidths,
  talentProbeZahl,
  weaponProbes,
  bogenBoni,
  isVorteilArt,
  VORTEIL_PATCH_KEYS,
  attrsMitBoni,
  baseInputsMitBoni,
  resourceInputMitBoni,
  specialMitBoni,
  talentMitBoni,
  talentProbeBonus,
} from 'shared';
import type {
  Ability,
  AttrCode,
  Attributes,
  BaseValueInputs,
  CharTalent,
  CharLanguage,
  CoinPouch,
  ContainerArt,
  KapazitaetArt,
  DynColumn,
  EnergyFormulaVars,
  EquipmentPreset,
  ExternalAttrPoint,
  ElementBonusFeld,
  Item,
  ItemBonus,
  ItemBonusKind,
  ItemLocation,
  ItemOp,
  ItemOwnerType,
  ItemText,
  ResourceInput,
  Resources,
  SpecialResource,
  StatBoni,
  TalentBonusFeld,
  VisibilitySection,
  WaffenArt,
  WaffenStat,
  WaffenStatFeld,
  Vorteil,
  VorteilArt,
} from 'shared';
import { cleanNaturalArmor, domainOwnerId, sectionDomain } from 'shared';
import {
  KOERPER_PATCH_KEYS,
  MAX_KOERPER_EINTRAEGE,
  MAX_WUNDEN,
  STANDARD_KOERPERFORM,
  diffKoerper,
  isKoerperForm,
  normalizeKoerperEintrag,
  wundZahlen,
  wundenAngleichen,
} from 'shared';
import type { KoerperEintrag, KoerperForm } from 'shared';
import type { NaturalArmor } from 'shared';
import type { DomainMode, SheetDomain } from 'shared';
import { loescheAssetsFuer } from './assets/store.js';
import { db, initCharacterRows } from './db.js';
import { ersetzeZeilen } from './zeilen.js';
import {
  hatPortrait,
  ladePortrait,
  loeschePortrait,
  speicherePortrait,
  speicherePortraitOriginal,
} from './assets/portraits.js';
import { hatMarkenBild, ladeMarkenBild, loescheMarkenBild, speichereMarkenBild } from './assets/tokenImage.js';
import { createDynSection, createTab, loadDynSections, loadDynTabs, ownSectionCount, saveDynRows, updateDynSection } from './dynSections.js';

// --- Mehrere Bögen pro Charakter (docs/concepts/shapeshifting.md) ---
//
// Zwei Arten von IDs, nie vermischen:
//  - IDENTITÄT = die characters-Zeile der Grundform. Ihr gehören Gegenstände,
//    Geld, Gegenstands-Kategorien, Ausrüstungs-Sets, GM-Notizen, Tags und die
//    Schicksalspunkte. VTT, Gruppe, Feed und Würfe kennen nur diese ID.
//  - BOGEN = die characters-Zeile, deren char_*-Zeilen den Inhalt tragen
//    (Heldenbrief, Talente, Sprachen, Fähigkeiten, eigene Reiter, Wunden, Bilder,
//    Sichtbarkeit, Reiterordnung, Spaltenbreiten). Für die Grundform ist das
//    dieselbe ID; eine weitere Form hat eine eigene Zeile in character_forms.
// Die *Raw-/load*-Funktionen unten nehmen durchweg eine BOGEN-ID. Wer von einer
// Identität kommt (Würfe, Brett, Gruppenübersicht), löst sie über
// activeSheetId() auf.

/**
 * Wessen Zeilen dieser Bogen für eine Domäne liest und schreibt: seine eigenen, oder (Form mit
 * verknüpfter Domäne) die der Grundform. Alle Lader/Speicher einer Domäne gehen hierdurch.
 */
export function dataOwner(sheetId: number, domain: SheetDomain): number {
  const row = db.prepare('SELECT mode FROM sheet_domain_mode WHERE character_id = ? AND domain = ?').get(sheetId, domain) as
    | { mode: DomainMode }
    | undefined;
  return row?.mode === 'linked' ? domainOwnerId(sheetId, identityOf(sheetId), row.mode) : sheetId;
}

/** Die Identität (Grundform) zu einer Bogen-ID; für eine Grundform sie selbst. */
export function identityOf(sheetId: number): number {
  const row = db.prepare('SELECT base_character_id AS b FROM character_forms WHERE character_id = ?').get(sheetId) as
    | { b: number }
    | undefined;
  return row ? row.b : sheetId;
}

/** Der Bogen, der gerade „im Spiel" ist (Grundform, solange keine andere Form aktiv ist). */
export function activeSheetId(identityId: number): number {
  const row = db.prepare('SELECT active_form_id AS a FROM characters WHERE id = ?').get(identityId) as
    | { a: number | null }
    | undefined;
  return row?.a ?? identityId;
}

/** Anzeigename: Name plus Form-Zusatz, solange eine weitere Form aktiv ist. */
export function displayName(name: string, identityId: number): string {
  const row = db
    .prepare(
      `SELECT f.label AS label FROM characters c JOIN character_forms f ON f.character_id = c.active_form_id
       WHERE c.id = ?`,
    )
    .get(identityId) as { label: string } | undefined;
  return row && row.label ? `${name} ${row.label}` : name;
}

export function isForm(characterId: number): boolean {
  return !!db.prepare('SELECT 1 FROM character_forms WHERE character_id = ?').get(characterId);
}

/**
 * SQL fragment: drops every row that is not a standalone character — forms
 * (character_forms) and companions (character_companions) — from a character
 * list. `col` is the id column. Companions are shown under their owner instead.
 */
export const NOT_A_SUB_SHEET = (col = 'id') =>
  `${col} NOT IN (SELECT character_id FROM character_forms) AND ${col} NOT IN (SELECT companion_id FROM character_companions)`;

export function isCompanion(characterId: number): boolean {
  return !!db.prepare('SELECT 1 FROM character_companions WHERE companion_id = ?').get(characterId);
}

// Schicksalspunkte gehören zum Charakter, stehen aber in char_meta (Bogen-Zeile).
// Eine weitere Form liest sie aus der Grundform und schreibt sie nie selbst.
const SCHICKSALS_COLS = new Set(['schicksalspunkteAktuell', 'schicksalspunkteMax']);

// --- Laden ---

export function loadAttributesRaw(charId: number): Attributes {
  const rows = db.prepare('SELECT attr, akt, mod FROM char_attributes WHERE character_id = ?').all(charId) as {
    attr: string;
    akt: number;
    mod: number;
  }[];
  const out = {} as Attributes;
  for (const code of ATTR_ROW_CODES) out[code] = { akt: 0, mod: 0 };
  for (const r of rows) if (r.attr in out) out[r.attr as keyof Attributes] = { akt: r.akt, mod: r.mod };
  return out;
}

export function loadBaseValueInputsRaw(charId: number): BaseValueInputs {
  const rows = db.prepare('SELECT key, mod, base FROM char_base_values WHERE character_id = ?').all(charId) as {
    key: string;
    mod: number;
    base: number;
  }[];
  const mods = Object.fromEntries(BASE_VALUE_KEYS.map((k) => [k, 0])) as BaseValueInputs['mods'];
  let gsBase = 0;
  let resilienzBase = 0;
  let mrBase = 0;
  let akBase = 0;
  for (const r of rows) {
    if (BASE_VALUE_KEYS.includes(r.key as never)) mods[r.key as keyof typeof mods] = r.mod;
    if (r.key === 'gs') gsBase = r.base;
    if (r.key === 'resilienz') resilienzBase = r.base;
    if (r.key === 'mr') mrBase = r.base;
    if (r.key === 'artefaktkontrolle') akBase = r.base;
  }
  return { mods, gsBase, resilienzBase, mrBase, akBase };
}

export function loadResourcesRaw(charId: number): Resources {
  const rows = db
    .prepare('SELECT key, permanent, kauf, aktuell, besonderes, raceBase FROM char_resources WHERE character_id = ?')
    .all(charId) as ({ key: string } & Resources['le'])[];
  const empty = () => ({ permanent: 0, kauf: 0, aktuell: 0, besonderes: '', raceBase: 0 });
  const out = { le: empty(), aus: empty(), ase: empty() } as Resources;
  for (const r of rows) {
    if (RESOURCE_KEYS.includes(r.key as never)) {
      const { key, ...rest } = r;
      out[key as keyof Resources] = rest;
    }
  }
  return out;
}

export function loadSingleRow(table: 'char_bio' | 'char_meta', charId: number): Record<string, unknown> {
  const row = (db.prepare(`SELECT * FROM ${table} WHERE character_id = ?`).get(charId) ?? {}) as Record<string, unknown>;
  delete row.character_id;
  return row;
}

// Natürlicher Rüstungsschutz je Körperzone, pro Bogen (siehe NaturalArmor in shared/src/items.ts).
export function loadNaturalArmor(sheetId: number): NaturalArmor {
  const rows = db.prepare('SELECT zone, rs FROM char_natural_armor WHERE character_id = ?').all(sheetId) as { zone: string; rs: number }[];
  return cleanNaturalArmor(Object.fromEntries(rows.map((r) => [r.zone, r.rs])));
}

export function loadTalents(sheetId: number): CharTalent[] {
  const charId = dataOwner(sheetId, 'talente');
  const rows = db
    .prepare(
      `SELECT talent_id AS talentId, taw, at, pa, bl, billiger, spezialisierung, waffenmeister, berufsbonus, notiz, favorit
       FROM char_talents WHERE character_id = ?`,
    )
    .all(charId) as (Omit<CharTalent, 'favorit'> & { favorit: number })[];
  return rows.map((r) => ({ ...r, favorit: !!r.favorit }));
}

export function loadLanguages(sheetId: number): CharLanguage[] {
  const charId = dataOwner(sheetId, 'sprachen');
  const rows = db
    .prepare('SELECT language_id AS languageId, taw, muttersprache FROM char_languages WHERE character_id = ?')
    .all(charId) as { languageId: number; taw: number; muttersprache: number }[];
  return rows.map((r) => ({ languageId: r.languageId, taw: r.taw, muttersprache: !!r.muttersprache }));
}

export function loadSpecialResources(charId: number): SpecialResource[] {
  return db
    .prepare('SELECT catalog_id AS catalogId, name, max, bonus, aktuell FROM char_special_resources WHERE character_id = ? ORDER BY pos, id')
    .all(charId) as SpecialResource[];
}

// Live-Maximum einer Spezialenergie: hat der Katalog-Eintrag eine Formel, ist
// das gespeicherte `max` nur ein ungenutzter Snapshot (siehe SpecialResource in
// shared/src/types.ts) — dasselbe evaluateEnergyFormula(...) + bonus wie im
// Heldenbrief (Heldenbrief.tsx computedMax), nur serverseitig, damit GM-Übersicht
// und Gruppen-Karten nicht den veralteten Snapshot statt des echten Werts zeigen.
function spezialenergieMax(sr: SpecialResource, formelnById: Map<number, string>, vars: EnergyFormulaVars): number {
  const formula = sr.catalogId != null ? (formelnById.get(sr.catalogId) ?? '') : '';
  if (!formula) return sr.max;
  const formulaMax = evaluateEnergyFormula(formula, vars);
  return formulaMax != null ? formulaMax + sr.bonus : sr.max;
}

function ladeSpezialenergieFormeln(): Map<number, string> {
  const rows = db.prepare('SELECT id, formula FROM special_energies_catalog').all() as { id: number; formula: string }[];
  return new Map(rows.map((r) => [r.id, r.formula]));
}

// Eingaben für eine Berechnung, EINMAL geladen (Attribute/Basiswerte/Ressourcen/
// Spezialenergien/Talente/Psyche/Traglast) — Gegenstück zu den *Raw-Ladern oben,
// die absichtlich roh bleiben (Bearbeiten-Pfad, siehe loadFullCharacter). Jeder
// NEUE Rechen-Aufrufort verwendet diese Funktion statt einzelner *Raw-Aufrufe,
// damit ein Bonus, der an einer Stelle einfließt (z. B. ein getragener
// Gegenstand), automatisch überall ankommt — Regel: eine Berechnung liest immer
// den vollen Wert, nie den rohen, sofern nicht ausdrücklich anders verlangt.
// Item-Boni fließen HIER ein (wornBoni + die *MitBoni-Helfer aus shared/items.ts)
// — jeder Aufrufer, der schon auf loadStats umgestellt ist (saveSection,
// buildSummary, overviewForChars, board.ts, diceSource.ts, ws.ts), bekommt sie
// dadurch automatisch, ohne selbst etwas zu wissen.
export interface CharStats {
  attrs: Attributes;
  baseInputs: BaseValueInputs;
  resources: Resources;
  special: SpecialResource[];
  talente: CharTalent[];
  psycheBonus: number;
  traglastBonus: number;
  // Roher StatBoni-Akkumulator, nur für Aufrufer, die die Boni selbst noch auf
  // einen Wert anwenden müssen, den loadStats nicht schon zurückgibt — z. B.
  // saveSection()'s resources-Zweig, der `input` frisch aus dem Request-Body
  // baut statt aus loadResourcesRaw, und dieselbe Ausbaugrenze für die
  // aktuell-Kappung sehen muss wie das Sheet.
  boni: StatBoni;
}

export function loadStats(charId: number): CharStats {
  const meta = loadSingleRow('char_meta', charId) as { psycheBase?: number; psycheBonus?: number; traglastBonus?: number };
  // Gegenstände gehören zur Identität, nicht zum Bogen (siehe oben).
  const boni = bogenBoni(loadItems(identityOf(charId)), loadVorteile(charId));
  const attrs = attrsMitBoni(loadAttributesRaw(charId), boni);
  const baseInputs = baseInputsMitBoni(loadBaseValueInputsRaw(charId), boni);
  const rawResources = loadResourcesRaw(charId);
  const resources: Resources = {
    le: resourceInputMitBoni(rawResources.le, 'le', boni),
    aus: resourceInputMitBoni(rawResources.aus, 'aus', boni),
    ase: resourceInputMitBoni(rawResources.ase, 'ase', boni),
  };
  const psycheBonus = (meta.psycheBonus ?? 0) + boni.psyche;
  const traglastBonus = (meta.traglastBonus ?? 0) + boni.traglast;

  const vars: EnergyFormulaVars = {
    attrs,
    leMax: computeResource(attrs, 'le', resources.le).ergebnis,
    auMax: computeResource(attrs, 'aus', resources.aus).ergebnis,
    aseMax: computeResource(attrs, 'ase', resources.ase).ergebnis,
    psycheMax: psycheMax(attrs, meta.psycheBase ?? 0, psycheBonus),
  };
  const formelnById = ladeSpezialenergieFormeln();
  const special = loadSpecialResources(charId).map((sr) => {
    const srMitBonus = specialMitBoni(sr, boni);
    return { ...srMitBonus, max: spezialenergieMax(srMitBonus, formelnById, vars) };
  });

  // Ein Item-Bonus kann ein Talent treffen, das der Charakter nie angerührt hat
  // (kein char_talents-Eintrag) — ein „ungelernter Versuch" ist trotzdem
  // würfelbar (siehe computeProbeForCharacter), und der Client synthetisiert
  // für genau diesen Fall schon eine leere Zeile (Talente.tsx, EMPTY). Ohne
  // dasselbe hier würde ein Wurf den Bonus nicht sehen, den das Blatt (und
  // buildSummary) längst anzeigen — das Sheet/Wurf-Auseinanderlaufen, das
  // dieser Plan eigentlich schließt.
  const geladeneTalente = loadTalents(charId).map((t) => talentMitBoni(t, boni));
  const bekannteIds = new Set(geladeneTalente.map((t) => t.talentId));
  const boniNurTalente = Object.keys(boni.talente)
    .map(Number)
    .filter((id) => !bekannteIds.has(id))
    .map((talentId) =>
      talentMitBoni(
        { talentId, taw: 0, at: 0, pa: 0, bl: 0, spezialisierung: '', waffenmeister: '', berufsbonus: '', notiz: '', favorit: false },
        boni,
      ),
    );

  return {
    attrs,
    baseInputs,
    resources,
    special,
    talente: [...geladeneTalente, ...boniNurTalente],
    psycheBonus,
    traglastBonus,
    boni,
  };
}

export function loadExternalAttrPoints(charId: number): ExternalAttrPoint[] {
  return db
    .prepare('SELECT quelle, punkte FROM char_attr_extern WHERE character_id = ? ORDER BY pos, id')
    .all(charId) as ExternalAttrPoint[];
}

export function loadList(sectionId: string, sheetId: number): Record<string, unknown>[] {
  const domain = sectionDomain(sectionId);
  const charId = domain ? dataOwner(sheetId, domain) : sheetId;
  return db.prepare(`SELECT * FROM sec_${sectionId} WHERE character_id = ? ORDER BY pos, id`).all(charId) as Record<
    string,
    unknown
  >[];
}

export function loadAllLists(charId: number): Record<string, Record<string, unknown>[]> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const s of LIST_SECTIONS) out[s.id] = loadList(s.id, charId);
  return out;
}

export function loadVisibility(charId: number): Record<VisibilitySection, boolean> {
  const rows = db.prepare('SELECT section, visible FROM character_visibility WHERE character_id = ?').all(charId) as {
    section: string;
    visible: number;
  }[];
  const out = Object.fromEntries(VISIBILITY_SECTIONS.map((s) => [s, false])) as Record<VisibilitySection, boolean>;
  for (const r of rows) if (r.section in out) out[r.section as VisibilitySection] = !!r.visible;
  return out;
}

// --- Spaltenbreiten der eingebauten Tabellen ---
//
// Der Schlüssel benennt die Tabelle im Client (z. B. 'list:vorteile' oder
// 'talente:Körperliche Talente'); der Server kennt ihn absichtlich nicht im
// Detail, sondern behandelt ihn als undurchsichtige Kennung. So kommen neue
// Tabellen ohne Server-Änderung aus. Geprüft wird nur, dass die Werte plausibel
// sind — normalisiert wird beim Speichern.

export const MAX_TABLE_KEY = 120;
export const MAX_TABLE_COLUMNS = 64;

export function loadTableWidths(charId: number): Record<string, number[]> {
  const rows = db.prepare('SELECT table_key, widths FROM character_table_widths WHERE character_id = ?').all(charId) as {
    table_key: string;
    widths: string;
  }[];
  const out: Record<string, number[]> = {};
  for (const r of rows) {
    try {
      const parsed = JSON.parse(r.widths) as unknown;
      if (Array.isArray(parsed) && parsed.every((v) => typeof v === 'number' && Number.isFinite(v))) {
        out[r.table_key] = parsed as number[];
      }
    } catch {
      // Defekter Eintrag — die Tabelle fällt auf Gleichverteilung zurück
    }
  }
  return out;
}

export function saveTableWidths(charId: number, tableKey: string, widths: number[]): void {
  db.prepare(
    `INSERT INTO character_table_widths (character_id, table_key, widths) VALUES (?, ?, ?)
     ON CONFLICT (character_id, table_key) DO UPDATE SET widths = excluded.widths`,
  ).run(charId, tableKey, JSON.stringify(widths));
}

// --- Reihenfolge der Reiter ---
//
// Auch hier bleibt der Server absichtlich unwissend: er prüft nur, dass eine
// Liste kurzer Zeichenketten ankommt, und verlässt sich darauf, dass der Client
// unbekannte Schlüssel beim Anzeigen wegfiltert. Sonst müsste jede neue Reiter-
// Art am Server nachgezogen werden.

export function loadTabOrder(charId: number): string[] {
  const row = db.prepare('SELECT keys FROM character_tab_order WHERE character_id = ?').get(charId) as
    | { keys: string }
    | undefined;
  if (!row) return [];
  try {
    const parsed = JSON.parse(row.keys) as unknown;
    return Array.isArray(parsed) ? normalizeTabOrder(parsed) : [];
  } catch {
    return []; // Defekter Eintrag — es gilt die Voreinstellung
  }
}

export function saveTabOrder(charId: number, keys: string[]): void {
  db.prepare(
    `INSERT INTO character_tab_order (character_id, keys) VALUES (?, ?)
     ON CONFLICT (character_id) DO UPDATE SET keys = excluded.keys`,
  ).run(charId, JSON.stringify(keys));
}

// --- Standard-Vorlage & Migration der festen Listen in Tabs mit Sektionen ---

// Konfigurierbare Inhalts-Tabs (die berechneten Tabs Heldenbrief/Talente/Waffen/
// Sprachen sind im Client fest). locked = Pflicht-Tab (nicht löschbar).
const VORTEILE_TAB = 'Vorteile & Nachteile';

// Alle jemals ausgelieferten Standard-Tabs. Dient HEUTE nur noch der Migration
// alter Charaktere (migrateCharacterPeriphery überführt darüber ihre Listendaten
// in Tabs). FRISCHE Charaktere bekommen davon nur NEW_CHARACTER_TABS — die Liste
// bleibt hier vollständig, damit ein noch nicht migrierter Alt-Charakter beim
// Migrieren nichts verliert (oberste Regel: kein stiller Datenverlust).
const STANDARD_TABS: { name: string; locked: boolean; sectionIds: string[] }[] = [
  { name: VORTEILE_TAB, locked: true, sectionIds: ['professionBoni', 'vorteile', 'nachteile', 'titel', 'perks'] },
  // „Inventar" und „Ausrüstung" sind seit Cluster 5 eingebaute Reiter auf dem
  // Gegenstands-Modell (char_items) — keine dynamischen Sektionen mehr. Neue
  // Charaktere bekommen stattdessen ein paar Standard-Kategorien (seedItemCategories).
  { name: 'Zauber/Fähigkeiten', locked: true, sectionIds: [] },
  { name: 'Bibliothek', locked: true, sectionIds: ['bibliothek'] },
  { name: 'Artefakte', locked: false, sectionIds: ['kraftspeicher', 'artefakte'] },
  { name: 'Besitz', locked: false, sectionIds: ['waehrungen', 'schulden', 'wertgegenstaende', 'einnahmequellen', 'immobilien', 'besitzSonstiges'] },
  { name: 'Boni', locked: false, sectionIds: ['boni'] },
  { name: 'Vorlieben', locked: false, sectionIds: ['vorlieben'] },
];

// Dynamic tabs a NEW character gets: none. „Vorteile & Nachteile" became a
// built-in tab (char_vorteile, see vorteileAltReiterNachziehen); the other
// former standard tabs (Zauber/Fähigkeiten, Bibliothek, Artefakte, Besitz,
// Boni, Vorlieben) the player creates when needed. All starting tabs are built
// into the client (Heldenbrief, Talente, Waffen, Zauber, Fähigkeiten,
// Inventar, Ausrüstung, Sprachen, Vorteile).
const NEW_CHARACTER_TABS: typeof STANDARD_TABS = [];

const ZAUBER_TAB = 'Zauber/Fähigkeiten';

// Einmaliger Nachtrag: „Vorteile & Nachteile" war als einziger der ersten fünf
// Standard-Reiter löschbar, obwohl er wie die übrigen zum Grundgerüst gehört.
// Läuft genau einmal über PRAGMA user_version als Migrationszähler (2 = Reiter
// nachträglich zum Pflicht-Tab gemacht); ein später selbst angelegter Reiter
// gleichen Namens bleibt also löschbar.
export function lockVorteileTab(): void {
  if (Number(db.pragma('user_version', { simple: true })) >= 2) return;
  const tx = db.transaction(() => {
    db.prepare('UPDATE char_tabs SET locked = 1 WHERE name = ? AND locked = 0').run(VORTEILE_TAB);
    db.pragma('user_version = 2');
  });
  tx();
}

// Für die Ausrüstungs-Sektionen: welche Spalte den Gegenstandsnamen trägt.
// Diese Spalte bekommt beim Anlegen den Typ 'equipment' und schaltet damit die
// Behälter-Funktion (feste Fächer je Zeile, z. B. Gürtel mit 4 Steckplätzen)
// direkt frei — ohne dass der Spieler die Spalte erst umstellen muss.
const EQUIPMENT_NAME_COL: Record<string, string> = {
  ausruestungSlots: 'beschreibung',
  behaelter: 'name',
  proviant: 'name',
  kleidungen: 'kleidung',
  tierAusruestung: 'name',
};

function zauberColumns(): DynColumn[] {
  return [
    { key: 'name', label: 'Name', type: 'text', width: 220 },
    { key: 'stufe', label: 'Stufe', type: 'text', width: 80 },
    { key: 'kosten', label: 'Kosten', type: 'text', width: 90 },
    { key: 'probe', label: 'Probe', type: 'text', width: 120 },
    { key: 'probeZahl', label: 'Probe (Zahl)', type: 'probe', width: 100, probeExprKey: 'probe' },
    { key: 'probeZahlManuell', label: 'Probe (manuell)', type: 'number', width: 100 },
    { key: 'effekt', label: 'Effekt', type: 'text', width: 300 },
    { key: 'fortschritt', label: 'Fortschritt', type: 'number', width: 90 },
  ];
}

function toDynColumns(
  defs: { key: string; label: string; type: string; width?: number }[],
  equipmentKey?: string,
): DynColumn[] {
  return defs
    .filter((c) => c.key !== 'notiz')
    .map((c) => {
      const base = (['text', 'number', 'bool'] as const).includes(c.type as never) ? (c.type as DynColumn['type']) : 'text';
      // Die Namens-/Gegenstandsspalte einer Ausrüstungs-Sektion als 'equipment'
      // markieren — verhält sich wie Text, schaltet aber die Behälter-Funktion frei.
      const type: DynColumn['type'] = c.key === equipmentKey ? 'equipment' : base;
      const col: DynColumn = { key: c.key, label: c.label, type };
      if (c.width) col.width = Math.max(90, c.width * 60);
      return col;
    });
}

const stripRowMeta = (row: Record<string, unknown>): Record<string, unknown> => {
  const { id, character_id, pos, ...rest } = row;
  void id;
  void character_id;
  void pos;
  return rest;
};

// Legt die Standard-Tabs samt Sektionen an; getRows liefert die Zeilen je Listen-ID.
function buildStandardTabs(
  charId: number,
  getRows: (sectionId: string) => Record<string, unknown>[],
  tabDefs: readonly { name: string; locked: boolean; sectionIds: string[] }[] = STANDARD_TABS,
): number {
  let created = 0;
  for (const tabDef of tabDefs) {
    const tabId = createTab(charId, tabDef.name, tabDef.locked);
    for (const sid of tabDef.sectionIds) {
      const def = listSectionById(sid);
      if (!def) continue;
      const secId = createDynSection(charId, tabId, def.label, 'table', toDynColumns(def.columns, EQUIPMENT_NAME_COL[sid]));
      created++;
      const rows = getRows(sid);
      if (rows.length) saveDynRows(secId, rows);
    }
  }
  return created;
}

// Leere Standard-Tabs für einen neuen Charakter anlegen.
export function instantiateStandardSections(charId: number): void {
  const tx = db.transaction(() => {
    buildStandardTabs(charId, () => [], NEW_CHARACTER_TABS);
    seedItemCategories(charId);
  });
  tx();
}

// Leere Standard-Tabs für einen weiteren Bogen (character_forms). Anders als
// instantiateStandardSections ohne Gegenstands-Kategorien: die gehören zum
// Charakter, nicht zum Bogen.
export function instantiateBlankSheet(sheetId: number): void {
  buildStandardTabs(sheetId, () => [], NEW_CHARACTER_TABS);
}

// Ein paar sinnvolle Ausgangs-Kategorien für einen neuen Owner (Charakter,
// Gruppenpool, GM-Pool), sofern er noch keine hat. Frei änderbar — nur eine
// Starthilfe, kein Zwang. Idempotent, damit sie auch für den GM-Pool (der
// keinen eigenen Anlege-Zeitpunkt hat) bei jedem Zugriff gefahrlos erneut
// aufgerufen werden kann (siehe GET-Route für den GM-Pool).
export function seedItemCategoriesForOwner(ownerType: ItemOwnerType, ownerId: number): void {
  const have = (
    db.prepare('SELECT COUNT(*) AS n FROM char_item_categories WHERE owner_type = ? AND owner_id = ?').get(ownerType, ownerId) as {
      n: number;
    }
  ).n;
  if (have > 0) return;
  const ins = db.prepare('INSERT INTO char_item_categories (owner_type, owner_id, pos, name) VALUES (?, ?, ?, ?)');
  INVENTAR_KATEGORIEN.forEach((name, i) => ins.run(ownerType, ownerId, i, name));
}

export function seedItemCategories(charId: number): void {
  seedItemCategoriesForOwner('character', charId);
}

// Einmalige Migration (Cluster 5a): den früheren dynamischen „Inventar"-Reiter
// jedes Charakters in das Gegenstands-Modell (char_items) überführen und den
// alten Reiter entfernen. Läuft genau einmal über PRAGMA user_version (= 3).
//
// Datenverlust vermeiden (oberste Regel): bekannte Spalten werden abgebildet,
// alle anderen (selbst angelegte) wandern als „Label: Wert" in die Notiz.
const KNOWN_INV_KEYS = new Set(['name', 'anzahl', 'eGewicht', 'kategorie', 'notiz']);

export function migrateInventarToItems(): void {
  if (Number(db.pragma('user_version', { simple: true })) >= 3) return;
  const tx = db.transaction(() => {
    const tabs = db.prepare("SELECT id, character_id FROM char_tabs WHERE name = 'Inventar'").all() as {
      id: number;
      character_id: number;
    }[];
    for (const tab of tabs) {
      const charId = tab.character_id;
      const sections = db.prepare('SELECT id, columns FROM char_sections WHERE tab_id = ? ORDER BY pos, id').all(tab.id) as {
        id: number;
        columns: string;
      }[];
      let pos = (db.prepare('SELECT COALESCE(MAX(pos), -1) AS m FROM char_items WHERE character_id = ?').get(charId) as { m: number }).m + 1;
      const existingCats = new Set(loadItemCategories(charId));
      const catsSeen: string[] = [];
      const insItem = db.prepare(
        'INSERT INTO char_items (character_id, pos, uid, name, anzahl, gewicht, kategorie, location, notiz) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const sec of sections) {
        let cols: DynColumn[] = [];
        try {
          cols = JSON.parse(sec.columns) as DynColumn[];
        } catch {
          cols = [];
        }
        const labelByKey = new Map(cols.map((c) => [c.key, c.label]));
        const rows = db.prepare('SELECT data FROM char_section_rows WHERE section_id = ? ORDER BY pos, id').all(sec.id) as {
          data: string;
        }[];
        for (const r of rows) {
          let d: Record<string, unknown> = {};
          try {
            d = JSON.parse(r.data) as Record<string, unknown>;
          } catch {
            d = {};
          }
          const name = String(d.name ?? '').trim();
          const anzahl = Number(d.anzahl) || 0;
          const gewicht = Number(d.eGewicht) || 0;
          const kategorie = String(d.kategorie ?? '').trim();
          // Nicht abbildbare Spalten in die Notiz falten — nichts geht verloren.
          const extras: string[] = [];
          for (const [k, v] of Object.entries(d)) {
            if (KNOWN_INV_KEYS.has(k)) continue;
            const val = String(v ?? '').trim();
            if (val) extras.push(`${labelByKey.get(k) ?? k}: ${val}`);
          }
          let notiz = String(d.notiz ?? '').trim();
          if (extras.length) notiz = notiz ? `${notiz}\n${extras.join('\n')}` : extras.join('\n');
          if (!name && !anzahl && !gewicht && !kategorie && !notiz) continue; // ganz leere Zeile
          insItem.run(charId, pos++, makeUid(), name, anzahl, gewicht, kategorie, 'inventar', notiz);
          if (kategorie && !existingCats.has(kategorie) && !catsSeen.includes(kategorie)) catsSeen.push(kategorie);
        }
      }
      if (catsSeen.length) {
        let cpos =
          (db.prepare('SELECT COALESCE(MAX(pos), -1) AS m FROM char_item_categories WHERE character_id = ?').get(charId) as { m: number }).m + 1;
        const insCat = db.prepare('INSERT INTO char_item_categories (character_id, pos, name) VALUES (?, ?, ?)');
        for (const c of catsSeen) insCat.run(charId, cpos++, c);
      }
      // Alten dynamischen Reiter samt Sektionen/Zeilen entfernen (ON DELETE CASCADE).
      db.prepare('DELETE FROM char_tabs WHERE id = ?').run(tab.id);
      // In der gemerkten Reiter-Reihenfolge den alten Schlüssel durch den
      // eingebauten 'Inventar' ersetzen — die Position bleibt so erhalten.
      const ord = db.prepare('SELECT keys FROM character_tab_order WHERE character_id = ?').get(charId) as { keys: string } | undefined;
      if (ord) {
        let keys: string[] = [];
        try {
          keys = JSON.parse(ord.keys) as string[];
        } catch {
          keys = [];
        }
        const oldKey = dynTabKey(tab.id);
        const idx = keys.indexOf(oldKey);
        if (idx >= 0) keys[idx] = 'Inventar';
        else if (!keys.includes('Inventar')) keys.push('Inventar');
        keys = keys.filter((k, i) => keys.indexOf(k) === i); // doppeltes 'Inventar' vermeiden
        db.prepare('UPDATE character_tab_order SET keys = ? WHERE character_id = ?').run(JSON.stringify(keys), charId);
      }
    }
    db.pragma('user_version = 3');
  });
  tx();
}

// --- Migration (Cluster 5b): dynamische „Ausrüstung" ins Gegenstands-Modell ---
//
// Läuft genau einmal über PRAGMA user_version (= 4). Überführt jeden dynamischen
// „Ausrüstung"-Reiter (getragene Ausrüstung, Behälter, Proviant, Kleidungen,
// Tier-Ausrüstung) in char_items und entfernt den alten Reiter. Datenverlust
// vermeiden (oberste Regel): bekannte Felder werden abgebildet, alle anderen
// wandern als „Label: Wert" in die Notiz. Der Behälter-/Fächer-Prototyp
// (__faecher/__inhalt) wird zu echten Behälter-Gegenständen mit Inhalt.

// Freitext einer „Körperstelle" auf eine feste Zone abbilden (best effort).
function mapSlotToZone(raw: string): string {
  const s = raw.toLowerCase();
  const links = /links|linke|linker|linkes|\bli\.?\b/.test(s);
  const rechts = /rechts|rechte|rechter|rechtes|\bre\.?\b/.test(s);
  if (s.includes('kopf') || s.includes('helm') || s.includes('haupt')) return 'Kopf';
  if (s.includes('hals') || s.includes('nacken') || s.includes('kragen')) return 'Hals';
  if (s.includes('hand') || s.includes('finger') || s.includes('handschuh')) return rechts ? 'Hand rechts' : 'Hand links';
  if (s.includes('arm') || s.includes('schulter')) return rechts ? 'Arm rechts' : 'Arm links';
  if (s.includes('gürtel') || s.includes('guertel') || s.includes('bauch') || s.includes('hüfte') || s.includes('huefte')) return 'Gürtel';
  if (s.includes('fuß') || s.includes('fuss') || s.includes('füße') || s.includes('fuesse') || s.includes('stiefel') || s.includes('schuh')) return 'Füße';
  if (s.includes('bein') || s.includes('knie') || s.includes('schenkel')) return rechts ? 'Bein rechts' : 'Bein links';
  if (s.includes('rücken') || s.includes('ruecken') || s.includes('umhang') || s.includes('mantel') || s.includes('cape')) return 'Rücken';
  if (s.includes('brust') || s.includes('torso') || s.includes('körper') || s.includes('koerper') || s.includes('rüstung') || s.includes('ruestung') || s.includes('panzer')) return 'Brust';
  void links;
  return '';
}

const numText = (v: unknown): number => {
  const m = String(v ?? '').replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : 0;
};

interface AusrItem {
  uid: string;
  name: string;
  anzahl: number;
  gewicht: number;
  kategorie: string;
  location: ItemLocation;
  zone: string;
  beidseitig: boolean;
  containerUid: string;
  istBehaelter: boolean;
  containerArt: ContainerArt;
  kapazitaet: number;
  gewichtsreduktion: number;
  rs: number;
  haltbarkeitMax: number;
  haltbarkeitAktuell: number;
  notiz: string;
}

// Eine dynamische Ausrüstungs-Zeile in einen (oder mehrere, bei Fächern)
// Gegenstände übersetzen. `keys` sind die Spaltenschlüssel der Sektion, über die
// der Typ erkannt wird; `labelByKey` liefert die Beschriftungen für die Notiz.
function ausrRowToItems(
  d: Record<string, unknown>,
  keys: Set<string>,
  labelByKey: Map<string, string>,
): AusrItem[] {
  const consumed = new Set<string>(['notiz', DYN_CONTAINER_KEY, DYN_SLOTS_KEY]);
  const extras: string[] = [];
  const note = (label: string, val: unknown) => {
    const s = String(val ?? '').trim();
    if (s) extras.push(`${label}: ${s}`);
  };

  const base: AusrItem = {
    uid: makeUid(), name: '', anzahl: 1, gewicht: 0, kategorie: '',
    location: 'inventar', zone: '', beidseitig: false, containerUid: '', istBehaelter: false, containerArt: 'storage',
    kapazitaet: 0, gewichtsreduktion: 0, rs: 0, haltbarkeitMax: 0, haltbarkeitAktuell: 0, notiz: '',
  };

  if (keys.has('slot') && keys.has('beschreibung')) {
    // Getragene Ausrüstung → am Körper.
    base.name = String(d.beschreibung ?? '').trim();
    base.location = 'getragen';
    base.zone = mapSlotToZone(String(d.slot ?? ''));
    consumed.add('slot').add('beschreibung');
    if (!base.zone) note('Körperstelle', d.slot);
  } else if (keys.has('kapazitaet')) {
    // Behälter → Stauraum, mitgeführt (oberste Ebene).
    base.name = String(d.name ?? '').trim();
    base.istBehaelter = true;
    base.containerArt = 'storage';
    base.kapazitaet = numText(d.kapazitaet);
    consumed.add('name').add('kapazitaet');
    if (!base.kapazitaet) note('Kapazität', d.kapazitaet);
  } else if (keys.has('portionen')) {
    // Proviant/Tränke/Magisches → loser Alt-Bestand (Migration).
    base.name = String(d.name ?? '').trim();
    base.anzahl = Number(d.portionen) || 1;
    base.gewicht = Number(d.gewicht) || 0;
    base.kategorie = 'Tränke/Proviant';
    consumed.add('name').add('portionen').add('gewicht');
  } else if (keys.has('kleidung')) {
    // Kleidungen → abgelegt (nicht getragene Ausrüstung, auf der Bank).
    base.name = String(d.kleidung ?? '').trim();
    base.gewicht = Number(d.gewicht) || 0;
    base.location = 'bench';
    consumed.add('kleidung').add('gewicht').add('anlass');
    note('Anlass', d.anlass);
  } else if (keys.has('tier')) {
    // Tier-Ausrüstung → loser Alt-Bestand (der Tier-Bereich wurde entfernt;
    // wer will, legt sich dafür einen eigenen Reiter an). Das Tier steht in der Notiz.
    base.name = String(d.name ?? '').trim();
    base.gewicht = Number(d.gewicht) || 0;
    base.location = 'inventar';
    consumed.add('name').add('gewicht').add('tier');
    note('Tier', d.tier);
  } else {
    // Unbekannte (selbst angelegte) Sektion: Name best effort, Rest in die Notiz.
    const nameKey = keys.has('name') ? 'name' : [...keys].find((k) => String(d[k] ?? '').trim());
    base.name = String((nameKey && d[nameKey]) ?? '').trim();
    if (nameKey) consumed.add(nameKey);
  }

  // Fächer-Prototyp: Zeile wird zum Behälter, jedes belegte Fach zum Inhalt.
  // Ein getragener Fächer-Behälter (z. B. Gürtel) ist Schnellzugriff (quick);
  // sonst Stauraum. Der Inhalt zählt weiterhin als getragen (behaelter).
  const children: AusrItem[] = [];
  if (containerSlotCount(d) > 0) {
    base.istBehaelter = true;
    base.containerArt = base.location === 'getragen' ? 'quick' : 'storage';
    for (const slotName of readSlots(d)) {
      const nm = slotName.trim();
      if (!nm) continue;
      children.push({ ...base, uid: makeUid(), name: nm, anzahl: 1, gewicht: 0,
        location: 'behaelter', zone: '', beidseitig: false, containerUid: base.uid, istBehaelter: false, containerArt: 'storage',
        kapazitaet: 0, gewichtsreduktion: 0, rs: 0, haltbarkeitMax: 0, haltbarkeitAktuell: 0, notiz: '' });
    }
  }

  // Nicht abgebildete Spalten in die Notiz falten — nichts geht verloren.
  for (const [k, v] of Object.entries(d)) {
    if (consumed.has(k)) continue;
    const val = String(v ?? '').trim();
    if (val) extras.push(`${labelByKey.get(k) ?? k}: ${val}`);
  }
  const ownNote = String(d.notiz ?? '').trim();
  base.notiz = [ownNote, ...extras].filter(Boolean).join('\n');

  // Ganz leere Zeile überspringen (kein Name, kein Gewicht, keine Notiz, keine Fächer).
  if (!base.name && !base.gewicht && !base.notiz && !base.istBehaelter && children.length === 0) return [];
  return [base, ...children];
}

export function migrateAusruestungToItems(): void {
  if (Number(db.pragma('user_version', { simple: true })) >= 4) return;
  const tx = db.transaction(() => {
    const tabs = db.prepare("SELECT id, character_id FROM char_tabs WHERE name = 'Ausrüstung'").all() as {
      id: number;
      character_id: number;
    }[];
    for (const tab of tabs) {
      const charId = tab.character_id;
      const sections = db.prepare('SELECT id, columns FROM char_sections WHERE tab_id = ? ORDER BY pos, id').all(tab.id) as {
        id: number;
        columns: string;
      }[];
      let pos = (db.prepare('SELECT COALESCE(MAX(pos), -1) AS m FROM char_items WHERE character_id = ?').get(charId) as { m: number }).m + 1;
      const existingCats = new Set(loadItemCategories(charId));
      const catsSeen: string[] = [];
      const insItem = db.prepare(
        `INSERT INTO char_items (character_id, pos, uid, name, anzahl, gewicht, kategorie, location, zone, beidseitig, container_uid, ist_behaelter, container_art, kapazitaet, gewichtsreduktion, rs, notiz)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const sec of sections) {
        let cols: DynColumn[] = [];
        try {
          cols = JSON.parse(sec.columns) as DynColumn[];
        } catch {
          cols = [];
        }
        const keys = new Set(cols.map((c) => c.key));
        const labelByKey = new Map(cols.map((c) => [c.key, c.label]));
        const rows = db.prepare('SELECT data FROM char_section_rows WHERE section_id = ? ORDER BY pos, id').all(sec.id) as {
          data: string;
        }[];
        for (const r of rows) {
          let d: Record<string, unknown> = {};
          try {
            d = JSON.parse(r.data) as Record<string, unknown>;
          } catch {
            d = {};
          }
          for (const it of ausrRowToItems(d, keys, labelByKey)) {
            insItem.run(
              charId, pos++, it.uid, it.name, it.anzahl, it.gewicht, it.kategorie,
              it.location, it.zone, it.beidseitig ? 1 : 0, it.containerUid, it.istBehaelter ? 1 : 0, it.containerArt, it.kapazitaet,
              it.gewichtsreduktion, it.rs, it.notiz,
            );
            if (it.kategorie && !existingCats.has(it.kategorie) && !catsSeen.includes(it.kategorie)) catsSeen.push(it.kategorie);
          }
        }
      }
      if (catsSeen.length) {
        let cpos =
          (db.prepare('SELECT COALESCE(MAX(pos), -1) AS m FROM char_item_categories WHERE character_id = ?').get(charId) as { m: number }).m + 1;
        const insCat = db.prepare('INSERT INTO char_item_categories (character_id, pos, name) VALUES (?, ?, ?)');
        for (const c of catsSeen) insCat.run(charId, cpos++, c);
      }
      // Alten dynamischen Reiter samt Sektionen/Zeilen entfernen (ON DELETE CASCADE).
      db.prepare('DELETE FROM char_tabs WHERE id = ?').run(tab.id);
      // In der gemerkten Reiter-Reihenfolge den alten Schlüssel durch den
      // eingebauten 'Ausrüstung' ersetzen — die Position bleibt so erhalten.
      const ord = db.prepare('SELECT keys FROM character_tab_order WHERE character_id = ?').get(charId) as { keys: string } | undefined;
      if (ord) {
        let keys: string[] = [];
        try {
          keys = JSON.parse(ord.keys) as string[];
        } catch {
          keys = [];
        }
        const oldKey = dynTabKey(tab.id);
        const idx = keys.indexOf(oldKey);
        if (idx >= 0) keys[idx] = 'Ausrüstung';
        else if (!keys.includes('Ausrüstung')) keys.push('Ausrüstung');
        keys = keys.filter((k, i) => keys.indexOf(k) === i); // doppeltes 'Ausrüstung' vermeiden
        db.prepare('UPDATE character_tab_order SET keys = ? WHERE character_id = ?').run(JSON.stringify(keys), charId);
      }
    }
    db.pragma('user_version = 4');
  });
  tx();
}

// Weapon stacking (TODO.md "Cosmetic grouping for non-unique weapon stacks")
// started as automatic equality-matching (two weapons stacked iff identical
// except id/uid/Haltbarkeit), then got replaced by a player-set
// `waffenGruppe` tag before it ever shipped a released version — a manual tag
// lets a player stack e.g. "throwing knives of all kinds and shapes" that the
// old rule would have kept apart, and drops the surprise of an edit silently
// un-stacking a weapon. This ONE-TIME migration (PRAGMA user_version = 5)
// seeds that tag for weapons that are ALREADY identical under the OLD rule,
// using their shared name, so nobody's existing "Duplizieren for separate
// Haltbarkeit" stack visibly falls apart the moment this ships. Deliberately
// scoped to owner (character/group/gm) + kind: a stack never spans two
// different owners' inventories, and matches the WaffenNeu.tsx tab split
// (Nah/Fern render as separate lists, but both can carry a tag — no reason to
// restrict the migration to one, the display grouping already stays within
// its own waffenArt list regardless of what the tag says).
function legacyWeaponEqualityKey(item: Item): string {
  const { id, uid, haltbarkeitMax, haltbarkeitAktuell, waffenGruppe, waffenStats, bonusse, texte, ...rest } = item;
  void id;
  void uid;
  void haltbarkeitMax;
  void haltbarkeitAktuell;
  void waffenGruppe;
  const statsKey = waffenStats.map((s) => `${s.feld}:${s.wert}:${s.verborgen}`).sort();
  const bonusKey = bonusse.map((b) => `${b.kind}:${b.code}:${b.feld}:${b.wert}:${b.verborgen}`).sort();
  const textKey = texte.map((t) => `${t.text}:${t.verborgen}:${t.andeuten}`);
  return JSON.stringify({ ...rest, statsKey, bonusKey, textKey });
}

export function seedWeaponGruppenFromEquality(): void {
  if (Number(db.pragma('user_version', { simple: true })) >= 5) return;
  const owners = db
    .prepare("SELECT DISTINCT owner_type AS ownerType, owner_id AS ownerId FROM char_items WHERE waffen_art IN ('nah', 'fern')")
    .all() as { ownerType: ItemOwnerType; ownerId: number }[];
  const tx = db.transaction(() => {
    const setGruppe = db.prepare('UPDATE char_items SET waffen_gruppe = ? WHERE id = ?');
    for (const { ownerType, ownerId } of owners) {
      const weapons = loadItemsForOwner(ownerType, ownerId).filter((it) => it.waffenArt === 'nah' || it.waffenArt === 'fern');
      const byKey = new Map<string, Item[]>();
      for (const it of weapons) {
        const key = legacyWeaponEqualityKey(it);
        const group = byKey.get(key);
        if (group) group.push(it);
        else byKey.set(key, [it]);
      }
      for (const group of byKey.values()) {
        if (group.length < 2) continue;
        const tag = group[0].name.trim();
        if (!tag) continue; // nothing to name the stack with — stays ungrouped, player can tag it
        for (const it of group) setGruppe.run(tag, it.id);
      }
    }
    db.pragma('user_version = 5');
  });
  tx();
}

// Bestehende Listendaten in Tabs mit Sektionen überführen (idempotent).
export function migrateCharacterPeriphery(charId: number): { created: number } {
  const already = (db.prepare('SELECT COUNT(*) AS n FROM char_tabs WHERE character_id = ?').get(charId) as { n: number }).n;
  if (already > 0) return { created: 0 };
  let created = 0;
  const tx = db.transaction(() => {
    created += buildStandardTabs(charId, (sid) => loadList(sid, charId).map(stripRowMeta));
    // Zauber-Sektionen des Charakters in den Zauber/Fähigkeiten-Tab
    const zTab = db.prepare('SELECT id FROM char_tabs WHERE character_id = ? AND name = ?').get(charId, ZAUBER_TAB) as
      | { id: number }
      | undefined;
    if (zTab) {
      const zSecs = loadList('zauberSektionen', charId);
      const zEntries = loadList('zauberEintraege', charId);
      for (const zs of zSecs) {
        const name = String(zs.name);
        const secId = createDynSection(charId, zTab.id, name, 'table', zauberColumns());
        created++;
        const rows = zEntries
          .filter((e) => e.sektion === name)
          .map((e) => {
            const r = stripRowMeta(e);
            delete r.sektion;
            return r;
          });
        saveDynRows(secId, rows);
      }
    }
  });
  tx();
  return { created };
}

// Zeichnet einmalig einen „Migrationskorrektur"-Eintrag in die externen
// Attributspunkte, wenn ein Charakter (ohne jede externe Quelle) schon mehr
// Punkte gesetzt hat, als die Stufen-Formel theoretisch hergibt — sonst würde
// die Sperre gegen negative Werte im Heldenbrief Bestandscharaktere blockieren.
// Läuft bei jedem Laden mit; sobald eine Zeile existiert, greift es nie wieder.
function ensureAttrPointsMigration(charId: number, meta: Record<string, unknown>, attributes: Attributes): ExternalAttrPoint[] {
  const existing = loadExternalAttrPoints(charId);
  if (existing.length > 0) return existing;
  const level = levelForAp(Number(meta.ap) || 0);
  const deficit = attrPointsActualTotal(attributes) - attrPointsTheoreticalTotal(level, []);
  if (deficit <= 0) return existing;
  db.prepare('INSERT INTO char_attr_extern (character_id, pos, quelle, punkte) VALUES (?, 0, ?, ?)').run(
    charId,
    'Migrationskorrektur',
    deficit,
  );
  return loadExternalAttrPoints(charId);
}

/** char_meta of a sheet; a further form shows the base form's Schicksalspunkte. */
function loadMeta(charId: number): Record<string, unknown> {
  const meta = loadSingleRow('char_meta', charId);
  const identityId = identityOf(charId);
  if (identityId === charId) return meta;
  const base = loadSingleRow('char_meta', identityId);
  for (const c of SCHICKSALS_COLS) meta[c] = base[c];
  return meta;
}

// `requesterIsGm` gates Hidden/revealable Ausrüstung stats (TODO.md): a
// character's own owner is NOT exempt — an unrevealed item stays hidden from
// them too, only the GM sees the real rs/haltbarkeit/bonusse. Called with the
// VIEWER's GM status (viewerFor()'s simulated identity during "Ansehen als"
// in routes.ts), not always the raw session user.
export function loadFullCharacter(charId: number, requesterIsGm: boolean) {
  const identityId = identityOf(charId);
  const meta = loadMeta(charId);
  const attributes = loadAttributesRaw(charId);
  const items = loadItems(identityId);
  return {
    bio: loadSingleRow('char_bio', charId),
    meta,
    attributes,
    baseValues: loadBaseValueInputsRaw(charId),
    resources: loadResourcesRaw(charId),
    special: loadSpecialResources(charId),
    attrExtern: ensureAttrPointsMigration(charId, meta, attributes),
    talents: loadTalents(charId),
    languages: loadLanguages(charId),
    lists: loadAllLists(charId),
    tabs: loadDynTabs(charId),
    visibility: loadVisibility(charId),
    naturalArmor: loadNaturalArmor(charId),
    tableWidths: loadTableWidths(charId),
    tabOrder: loadTabOrder(charId),
    portrait: hasPortrait(charId),
    tokenImage: hasTokenImage(charId),
    items: requesterIsGm ? items : ohneVerborgeneItems(items),
    itemCategories: loadItemCategories(identityId),
    abilities: loadAbilities(charId),
    abilityLists: loadAbilityLists(charId),
    vorteile: loadVorteile(charId),
    koerper: loadKoerper(charId),
    koerperform: loadKoerperform(charId),
    pouches: loadPouches(identityId),
    equipmentPresets: loadEquipmentPresets(identityId),
  };
}

// --- Gegenstände (Cluster 5) ---

const MAX_ITEMS = 2000;
const MAX_ITEM_TEXT = 4000;
const MAX_CATEGORIES = 200;
const MAX_CATEGORY_LEN = 200;
const MAX_BONUSSE_PRO_ITEM = 20;
const MAX_TEXTE_PRO_ITEM = 20;
// War 64 (genug für talentId/attrCode-artige kurze Codes) — jetzt gleich
// MAX_CATEGORY_LEN, weil kind === 'element' hier einen vollen Elementnamen
// speichert (siehe manageAbilityList-Kaskade unten); zwei unterschiedliche
// Kappungen für denselben Namen würden ihn inkonsistent verkürzen.
const MAX_BONUS_CODE = MAX_CATEGORY_LEN;

// Boni-Zeile: `feld` whitelisten, je nach `kind` — talent kennt TALENT_BONUS_
// FELDER, element kennt ELEMENT_BONUS_FELDER, alles andere trägt kein feld.
// Eine Stelle statt der (zuvor zweimal separat ausgeschriebenen) talent-only-
// Prüfung, jetzt für beide Fälle gemeinsam genutzt von den Lade-Stellen UND
// normalizedBonusFields (Op-Anwendung).
function normalizeStoredFeld(kind: ItemBonusKind, feld: string): TalentBonusFeld | ElementBonusFeld | '' {
  if (kind === 'talent' && (TALENT_BONUS_FELDER as string[]).includes(feld)) return feld as TalentBonusFeld;
  if (kind === 'element' && (ELEMENT_BONUS_FELDER as string[]).includes(feld)) return feld as ElementBonusFeld;
  return '';
}

const clampMin = (v: unknown, min = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, n) : min;
};

export function loadItems(charId: number): Item[] {
  return loadItemsForOwner('character', charId);
}

// Text sections (ItemText) of all items of one owner, grouped by item row id.
function loadItemTexts(ownerType: ItemOwnerType, ownerId: number): Map<number, (ItemText & { dbId: number })[]> {
  const rows = db
    .prepare(
      `SELECT t.id, t.item_id, t.uid, t.text, t.verborgen, t.andeuten FROM char_item_texts t
       JOIN char_items ci ON ci.id = t.item_id WHERE ci.owner_type = ? AND ci.owner_id = ? ORDER BY t.pos, t.id`,
    )
    .all(ownerType, ownerId) as { id: number; item_id: number; uid: string; text: string; verborgen: number; andeuten: number }[];
  const byItem = new Map<number, (ItemText & { dbId: number })[]>();
  for (const r of rows) {
    const list = byItem.get(r.item_id) ?? [];
    list.push({ dbId: r.id, uid: r.uid, text: r.text, verborgen: !!r.verborgen, andeuten: !!r.andeuten });
    byItem.set(r.item_id, list);
  }
  return byItem;
}

export function loadItemsForOwner(ownerType: ItemOwnerType, ownerId: number): Item[] {
  const rows = db
    .prepare(
      'SELECT id, uid, name, anzahl, gewicht, kategorie, haus, raum, mitgebracht_von, location, zone, beidseitig, container_uid, ist_behaelter, container_art, kapazitaet, kapazitaet_art, gewichtsreduktion, rs, haltbarkeit_max, haltbarkeit_aktuell, ladung_max, ladung_aktuell, ladung_portion, notiz, rs_verborgen, haltbarkeit_verborgen, waffen_art, munition_schaden, munition_proben_bonus, waffen_gruppe FROM char_items WHERE owner_type = ? AND owner_id = ? ORDER BY pos, id',
    )
    .all(ownerType, ownerId) as {
    id: number;
    uid: string;
    name: string;
    anzahl: number;
    gewicht: number;
    kategorie: string;
    haus: string;
    raum: string;
    mitgebracht_von: string;
    location: string;
    zone: string;
    beidseitig: number;
    container_uid: string;
    ist_behaelter: number;
    container_art: string;
    kapazitaet: number;
    kapazitaet_art: string;
    gewichtsreduktion: number;
    rs: number;
    haltbarkeit_max: number;
    haltbarkeit_aktuell: number;
    ladung_max: number;
    ladung_aktuell: number;
    ladung_portion: number;
    notiz: string;
    rs_verborgen: number;
    haltbarkeit_verborgen: number;
    waffen_art: string;
    munition_schaden: string;
    munition_proben_bonus: number;
    waffen_gruppe: string;
  }[];
  // Zweite Abfrage + Gruppierung in JS statt JOIN, gleiche Form wie loadPouches
  // für char_pouch_coins — ein Item hat 0..N Boni, ein JOIN würde Items ohne
  // Bonus verlieren oder Items mit mehreren Boni vervielfachen.
  const bonusRows = db
    .prepare(
      `SELECT ib.item_id, ib.uid, ib.kind, ib.code, ib.feld, ib.wert, ib.verborgen FROM char_item_bonuses ib
       JOIN char_items ci ON ci.id = ib.item_id WHERE ci.owner_type = ? AND ci.owner_id = ? ORDER BY ib.pos, ib.id`,
    )
    .all(ownerType, ownerId) as { item_id: number; uid: string; kind: string; code: string; feld: string; wert: number; verborgen: number }[];
  const bonusesByItem = new Map<number, ItemBonus[]>();
  for (const r of bonusRows) {
    if (!(ITEM_BONUS_KINDS as string[]).includes(r.kind)) continue;
    const list = bonusesByItem.get(r.item_id) ?? [];
    list.push({
      uid: r.uid || makeUid(),
      kind: r.kind as ItemBonusKind,
      code: r.code,
      feld: normalizeStoredFeld(r.kind as ItemBonusKind, r.feld),
      wert: Number(r.wert) || 0,
      verborgen: !!r.verborgen,
    });
    bonusesByItem.set(r.item_id, list);
  }
  // Waffen-Stat-Zeilen — dieselbe Zweitabfrage-plus-Gruppierung wie bei den
  // Boni oben, aus demselben Grund (0..N Zeilen je Item).
  const weaponStatRows = db
    .prepare(
      `SELECT ws.item_id, ws.uid, ws.feld, ws.wert, ws.verborgen FROM char_item_weapon_stats ws
       JOIN char_items ci ON ci.id = ws.item_id WHERE ci.owner_type = ? AND ci.owner_id = ? ORDER BY ws.pos, ws.id`,
    )
    .all(ownerType, ownerId) as { item_id: number; uid: string; feld: string; wert: string; verborgen: number }[];
  const weaponStatsByItem = new Map<number, WaffenStat[]>();
  for (const r of weaponStatRows) {
    if (!(WAFFEN_STAT_FELDER as string[]).includes(r.feld)) continue;
    const list = weaponStatsByItem.get(r.item_id) ?? [];
    list.push({ uid: r.uid || makeUid(), feld: r.feld as WaffenStatFeld, wert: r.wert, verborgen: !!r.verborgen });
    weaponStatsByItem.set(r.item_id, list);
  }
  const textsByItem = loadItemTexts(ownerType, ownerId);
  return rows.map((r) => ({
    id: r.id,
    uid: r.uid || makeUid(),
    name: r.name,
    anzahl: r.anzahl,
    gewicht: r.gewicht,
    kategorie: r.kategorie,
    haus: r.haus,
    raum: r.raum,
    mitgebrachtVon: r.mitgebracht_von,
    location: (ITEM_LOCATIONS as string[]).includes(r.location) ? (r.location as ItemLocation) : 'inventar',
    zone: r.zone,
    beidseitig: !!r.beidseitig,
    containerUid: r.container_uid,
    istBehaelter: !!r.ist_behaelter,
    containerArt: (CONTAINER_ARTEN as string[]).includes(r.container_art) ? (r.container_art as ContainerArt) : 'storage',
    kapazitaet: r.kapazitaet,
    kapazitaetArt: (KAPAZITAET_ARTEN as string[]).includes(r.kapazitaet_art) ? (r.kapazitaet_art as KapazitaetArt) : 'gewicht',
    gewichtsreduktion: r.gewichtsreduktion,
    rs: r.rs,
    haltbarkeitMax: r.haltbarkeit_max,
    haltbarkeitAktuell: r.haltbarkeit_aktuell,
    ladungMax: r.ladung_max,
    ladungAktuell: r.ladung_aktuell,
    ladungPortion: r.ladung_portion,
    notiz: r.notiz,
    texte: (textsByItem.get(r.id) ?? []).map(({ dbId: _dbId, ...t }) => t),
    bonusse: bonusesByItem.get(r.id) ?? [],
    waffenArt: (WAFFEN_ARTEN as string[]).includes(r.waffen_art) ? (r.waffen_art as WaffenArt) : '',
    waffenStats: weaponStatsByItem.get(r.id) ?? [],
    rsVerborgen: !!r.rs_verborgen,
    haltbarkeitVerborgen: !!r.haltbarkeit_verborgen,
    munitionSchaden: r.munition_schaden,
    munitionProbenBonus: r.munition_proben_bonus,
    waffenGruppe: r.waffen_gruppe,
  }));
}

export function loadItemCategories(charId: number): string[] {
  return loadItemCategoriesForOwner('character', charId);
}

export function loadItemCategoriesForOwner(ownerType: ItemOwnerType, ownerId: number): string[] {
  return (
    db
      .prepare('SELECT name FROM char_item_categories WHERE owner_type = ? AND owner_id = ? ORDER BY pos, id')
      .all(ownerType, ownerId) as { name: string }[]
  ).map((r) => r.name);
}

// Ganze Liste ersetzen (wie die übrigen Sektionen). Serverseitig gedeckelt und
// normalisiert, damit über die Schnittstelle nichts Unsinniges in die DB kommt.
const ZONE_SET = new Set<string>(BODY_ZONES as readonly string[]);
const clampPct = (v: unknown): number => Math.min(100, Math.max(0, Number(v) || 0));

// Ein zusammengeführtes (bestehend+patch) Item-artiges Objekt auf die
// tatsächlichen DB-Spaltenwerte normalisieren — dieselben Regeln wie die
// frühere Ganze-Liste-saveItems (Zone/Behälter-Konsistenz, Clamps), jetzt für
// EINE Zeile statt die ganze Liste (siehe applyItemOps).
function normalizedItemRow(o: Record<string, unknown>) {
  const loc = (ITEM_LOCATIONS as string[]).includes(String(o.location)) ? String(o.location) : 'inventar';
  const zoneRaw = String(o.zone ?? '');
  const zone = loc === 'getragen' && ZONE_SET.has(zoneRaw) ? zoneRaw : '';
  const beidseitig = isPairedZone(zone) && o.beidseitig ? 1 : 0;
  const containerUid = loc === 'behaelter' ? String(o.containerUid ?? '').slice(0, 64) : '';
  const art = (CONTAINER_ARTEN as string[]).includes(String(o.containerArt)) ? String(o.containerArt) : 'storage';
  const kapArt = (KAPAZITAET_ARTEN as string[]).includes(String(o.kapazitaetArt)) ? String(o.kapazitaetArt) : 'gewicht';
  const haltbarkeitMax = clampMin(o.haltbarkeitMax);
  const haltbarkeitAktuell = Math.min(haltbarkeitMax, clampMin(o.haltbarkeitAktuell));
  const ladungMax = clampMin(o.ladungMax);
  const ladungAktuell = Math.min(ladungMax, clampMin(o.ladungAktuell));
  const ladungPortion = clampMin(o.ladungPortion, 1);
  const waffenArt = (WAFFEN_ARTEN as string[]).includes(String(o.waffenArt)) ? (String(o.waffenArt) as WaffenArt) : '';
  return {
    name: String(o.name ?? '').slice(0, MAX_ITEM_TEXT),
    anzahl: clampMin(o.anzahl),
    gewicht: clampMin(o.gewicht),
    kategorie: String(o.kategorie ?? '').slice(0, MAX_ITEM_TEXT),
    haus: String(o.haus ?? '').slice(0, MAX_ITEM_TEXT),
    raum: String(o.raum ?? '').slice(0, MAX_ITEM_TEXT),
    location: loc,
    zone,
    beidseitig,
    containerUid,
    istBehaelter: o.istBehaelter ? 1 : 0,
    containerArt: art,
    kapazitaet: clampMin(o.kapazitaet),
    kapazitaetArt: kapArt,
    gewichtsreduktion: clampPct(o.gewichtsreduktion),
    rs: clampMin(o.rs),
    haltbarkeitMax,
    haltbarkeitAktuell,
    ladungMax,
    ladungAktuell,
    ladungPortion,
    notiz: String(o.notiz ?? '').slice(0, MAX_ITEM_TEXT),
    rsVerborgen: o.rsVerborgen ? 1 : 0,
    haltbarkeitVerborgen: o.haltbarkeitVerborgen ? 1 : 0,
    waffenArt,
    munitionSchaden: String(o.munitionSchaden ?? '').slice(0, MAX_ITEM_TEXT),
    munitionProbenBonus: Number(o.munitionProbenBonus) || 0,
    waffenGruppe: String(o.waffenGruppe ?? '').slice(0, MAX_ITEM_TEXT),
  };
}

const ITEM_UPDATE_SQL = `UPDATE char_items SET name=?, anzahl=?, gewicht=?, kategorie=?, haus=?, raum=?, location=?, zone=?, beidseitig=?, container_uid=?, ist_behaelter=?, container_art=?, kapazitaet=?, kapazitaet_art=?, gewichtsreduktion=?, rs=?, haltbarkeit_max=?, haltbarkeit_aktuell=?, ladung_max=?, ladung_aktuell=?, ladung_portion=?, notiz=?, rs_verborgen=?, haltbarkeit_verborgen=?, waffen_art=?, munition_schaden=?, munition_proben_bonus=?, waffen_gruppe=? WHERE id=?`;
const itemUpdateParams = (n: ReturnType<typeof normalizedItemRow>, id: number) => [
  n.name, n.anzahl, n.gewicht, n.kategorie, n.haus, n.raum, n.location, n.zone, n.beidseitig, n.containerUid, n.istBehaelter,
  n.containerArt, n.kapazitaet, n.kapazitaetArt, n.gewichtsreduktion, n.rs, n.haltbarkeitMax, n.haltbarkeitAktuell,
  n.ladungMax, n.ladungAktuell, n.ladungPortion,
  n.notiz, n.rsVerborgen, n.haltbarkeitVerborgen, n.waffenArt, n.munitionSchaden, n.munitionProbenBonus, n.waffenGruppe, id,
];

const MAX_ITEM_OPS = 500;
const MAX_WEAPON_STATS_PRO_ITEM = 20;
const MAX_WEAPON_STAT_WERT = 4000;

// „Aufdecken" ist einseitig — sobald eine Zeile nicht mehr verdeckt ist, kann
// KEIN Patch sie wieder verstecken, es gibt bewusst keinen Verstecken-Knopf.
// Nur aufrufen, nachdem der Aufrufer bereits als SL bestätigt ist — ein
// Nicht-SL darf das Feld an keiner Stelle anfassen (siehe die jeweiligen
// Aufrufer, die das vorher separat sperren).
function nextVerborgen(existing: boolean, incoming: unknown): boolean {
  if (!existing) return false; // schon sichtbar: bleibt sichtbar, egal was ankommt
  return incoming === undefined ? existing : !!incoming;
}

// Boni-Zeile: Ziel/Feld normalisieren, ungültige kind-Werte verwerfen (wie
// savePouches mit veralteten Katalog-Verweisen umgeht) — Aufrufer prüft vorher
// bereits, ob kind überhaupt geändert werden darf.
function normalizedBonusFields(kind: ItemBonusKind, o: Record<string, unknown>): { code: string; feld: TalentBonusFeld | ElementBonusFeld | '' } {
  const feld = normalizeStoredFeld(kind, String(o.feld ?? ''));
  const code = kind === 'psyche' || kind === 'traglast' ? '' : String(o.code ?? '').slice(0, MAX_BONUS_CODE);
  return { code, feld };
}

interface WorkingItem extends Omit<Item, 'bonusse' | 'waffenStats' | 'texte'> {
  texte: (ItemText & { dbId: number })[];
  bonusse: (ItemBonus & { dbId: number })[];
  waffenStats: (WaffenStat & { dbId: number })[];
}

// Incremental item saves (Hidden/revealable Ausrüstung stats, TODO.md — siehe
// diffItems in shared/src/items.ts für die Client-Gegenseite und die
// Begründung, warum ein Ganze-Liste-Ersatz hier nicht mehr geht). Jede Zeile
// (Item wie Bonus) wird über ihre eigene stabile uid angesprochen — ein Op zu
// einer uid, die dieser Client nie gesehen hat (weil sie verdeckt war), kann
// es strukturell gar nicht geben, also muss hier nichts rekonstruiert werden.
export function applyItemOps(charId: number, raw: unknown, requesterIsGm: boolean): void {
  applyItemOpsForOwner('character', charId, raw, requesterIsGm);
}

export function applyItemOpsForOwner(ownerType: ItemOwnerType, ownerId: number, raw: unknown, requesterIsGm: boolean): void {
  const ops = (Array.isArray(raw) ? raw.slice(0, MAX_ITEM_OPS) : []) as Record<string, unknown>[];
  if (ops.length === 0) return;

  // Laufender Arbeitsstand, EINMAL geladen, dann pro Op weitergeschrieben —
  // spätere Ops im selben Batch (z. B. patch direkt nach add) sehen so den
  // Stand vorheriger Ops, ohne zwischendurch neu aus der DB zu lesen.
  const byUid = new Map<string, WorkingItem>();
  const idToUid = new Map<number, string>();
  const textsByItem = loadItemTexts(ownerType, ownerId);
  for (const it of loadItemsForOwner(ownerType, ownerId)) {
    byUid.set(it.uid, { ...it, bonusse: [], waffenStats: [], texte: textsByItem.get(it.id) ?? [] });
    idToUid.set(it.id, it.uid);
  }
  {
    const bonusRows = db
      .prepare(
        `SELECT ib.id, ib.item_id, ib.uid, ib.kind, ib.code, ib.feld, ib.wert, ib.verborgen FROM char_item_bonuses ib
         JOIN char_items ci ON ci.id = ib.item_id WHERE ci.owner_type = ? AND ci.owner_id = ?`,
      )
      .all(ownerType, ownerId) as { id: number; item_id: number; uid: string; kind: string; code: string; feld: string; wert: number; verborgen: number }[];
    for (const r of bonusRows) {
      const itemUid = idToUid.get(r.item_id);
      const item = itemUid ? byUid.get(itemUid) : undefined;
      if (!item || !(ITEM_BONUS_KINDS as string[]).includes(r.kind)) continue;
      item.bonusse.push({
        dbId: r.id, uid: r.uid || makeUid(), kind: r.kind as ItemBonusKind, code: r.code,
        feld: normalizeStoredFeld(r.kind as ItemBonusKind, r.feld),
        wert: Number(r.wert) || 0, verborgen: !!r.verborgen,
      });
    }
  }
  {
    const statRows = db
      .prepare(
        `SELECT ws.id, ws.item_id, ws.uid, ws.feld, ws.wert, ws.verborgen FROM char_item_weapon_stats ws
         JOIN char_items ci ON ci.id = ws.item_id WHERE ci.owner_type = ? AND ci.owner_id = ?`,
      )
      .all(ownerType, ownerId) as { id: number; item_id: number; uid: string; feld: string; wert: string; verborgen: number }[];
    for (const r of statRows) {
      const itemUid = idToUid.get(r.item_id);
      const item = itemUid ? byUid.get(itemUid) : undefined;
      if (!item || !(WAFFEN_STAT_FELDER as string[]).includes(r.feld)) continue;
      item.waffenStats.push({ dbId: r.id, uid: r.uid || makeUid(), feld: r.feld as WaffenStatFeld, wert: r.wert, verborgen: !!r.verborgen });
    }
  }

  const tx = db.transaction(() => {
    const insItem = db.prepare(
      `INSERT INTO char_items (owner_type, owner_id, pos, uid, name, anzahl, gewicht, kategorie, haus, raum, location, zone, beidseitig, container_uid, ist_behaelter, container_art, kapazitaet, kapazitaet_art, gewichtsreduktion, rs, haltbarkeit_max, haltbarkeit_aktuell, ladung_max, ladung_aktuell, ladung_portion, notiz, rs_verborgen, haltbarkeit_verborgen, waffen_art, munition_schaden, munition_proben_bonus, waffen_gruppe)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const updItem = db.prepare(ITEM_UPDATE_SQL);
    const delItem = db.prepare('DELETE FROM char_items WHERE id=?');
    const nextPos = db.prepare('SELECT COALESCE(MAX(pos), -1) + 1 AS p FROM char_items WHERE owner_type=? AND owner_id=?');
    const setPos = db.prepare('UPDATE char_items SET pos=? WHERE id=?');
    const insBonus = db.prepare('INSERT INTO char_item_bonuses (item_id, pos, uid, kind, code, feld, wert, verborgen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const updBonus = db.prepare('UPDATE char_item_bonuses SET kind=?, code=?, feld=?, wert=?, verborgen=? WHERE id=?');
    const delBonus = db.prepare('DELETE FROM char_item_bonuses WHERE id=?');
    const nextBonusPos = db.prepare('SELECT COALESCE(MAX(pos), -1) + 1 AS p FROM char_item_bonuses WHERE item_id=?');
    const insStat = db.prepare('INSERT INTO char_item_weapon_stats (item_id, pos, uid, feld, wert, verborgen) VALUES (?, ?, ?, ?, ?, ?)');
    const updStat = db.prepare('UPDATE char_item_weapon_stats SET feld=?, wert=?, verborgen=? WHERE id=?');
    const delStat = db.prepare('DELETE FROM char_item_weapon_stats WHERE id=?');
    const nextStatPos = db.prepare('SELECT COALESCE(MAX(pos), -1) + 1 AS p FROM char_item_weapon_stats WHERE item_id=?');

    const insText = db.prepare('INSERT INTO char_item_texts (item_id, pos, uid, text, verborgen, andeuten) VALUES (?, ?, ?, ?, ?, ?)');
    const updText = db.prepare('UPDATE char_item_texts SET text=?, verborgen=?, andeuten=? WHERE id=?');
    const delText = db.prepare('DELETE FROM char_item_texts WHERE id=?');
    const nextTextPos = db.prepare('SELECT COALESCE(MAX(pos), -1) + 1 AS p FROM char_item_texts WHERE item_id=?');

    const addText = (item: WorkingItem, raw: Record<string, unknown>): void => {
      if (item.texte.length >= MAX_TEXTE_PRO_ITEM) return;
      const uid = String(raw.uid ?? '').slice(0, 64) || makeUid();
      const text = String(raw.text ?? '').slice(0, MAX_ITEM_TEXT);
      const verborgen = !!raw.verborgen;
      const andeuten = !!raw.andeuten;
      const pos = (nextTextPos.get(item.id) as { p: number }).p;
      const dbId = Number(insText.run(item.id, pos, uid, text, verborgen ? 1 : 0, andeuten ? 1 : 0).lastInsertRowid);
      item.texte.push({ dbId, uid, text, verborgen, andeuten });
    };
    const patchText = (row: ItemText & { dbId: number }, patch: Record<string, unknown>): void => {
      if ('text' in patch) row.text = String(patch.text ?? '').slice(0, MAX_ITEM_TEXT);
      if ('andeuten' in patch) row.andeuten = !!patch.andeuten;
      row.verborgen = nextVerborgen(row.verborgen, patch.verborgen);
      updText.run(row.text, row.verborgen ? 1 : 0, row.andeuten ? 1 : 0, row.dbId);
    };

    const applyPatchToItem = (existing: WorkingItem, patch: Record<string, unknown>): void => {
      const p = { ...patch };
      if (!requesterIsGm) {
        delete p.rsVerborgen;
        delete p.haltbarkeitVerborgen;
        if (existing.rsVerborgen) delete p.rs;
        if (existing.haltbarkeitVerborgen) {
          delete p.haltbarkeitMax;
          delete p.haltbarkeitAktuell;
        }
      } else {
        if ('rsVerborgen' in p) p.rsVerborgen = nextVerborgen(existing.rsVerborgen, p.rsVerborgen);
        if ('haltbarkeitVerborgen' in p) p.haltbarkeitVerborgen = nextVerborgen(existing.haltbarkeitVerborgen, p.haltbarkeitVerborgen);
      }
      const merged = { ...existing, ...p };
      const n = normalizedItemRow(merged as unknown as Record<string, unknown>);
      updItem.run(...itemUpdateParams(n, existing.id));
      Object.assign(existing, {
        name: n.name, anzahl: n.anzahl, gewicht: n.gewicht, kategorie: n.kategorie, haus: n.haus, raum: n.raum,
        location: n.location as ItemLocation, zone: n.zone, beidseitig: !!n.beidseitig, containerUid: n.containerUid,
        istBehaelter: !!merged.istBehaelter, containerArt: n.containerArt as ContainerArt, kapazitaet: n.kapazitaet,
        kapazitaetArt: n.kapazitaetArt as KapazitaetArt, gewichtsreduktion: n.gewichtsreduktion, rs: n.rs,
        haltbarkeitMax: n.haltbarkeitMax, haltbarkeitAktuell: n.haltbarkeitAktuell,
        ladungMax: n.ladungMax, ladungAktuell: n.ladungAktuell, ladungPortion: n.ladungPortion, notiz: n.notiz,
        rsVerborgen: !!n.rsVerborgen, haltbarkeitVerborgen: !!n.haltbarkeitVerborgen, waffenArt: n.waffenArt,
        munitionSchaden: n.munitionSchaden, munitionProbenBonus: n.munitionProbenBonus, waffenGruppe: n.waffenGruppe,
      });
    };

    for (const rawOp of ops) {
      const o = (rawOp ?? {}) as Record<string, unknown>;
      const kindOfOp = String(o.op ?? '');

      if (kindOfOp === 'add') {
        const item = (o.item ?? {}) as Record<string, unknown>;
        let uid = String(item.uid ?? '').slice(0, 64);
        if (!uid) uid = makeUid();
        const already = byUid.get(uid);
        if (already) {
          // Wiederholter add (z. B. nach einem Netzwerk-Retry) — wie ein
          // Patch behandeln statt eine zweite Zeile anzulegen.
          applyPatchToItem(already, item);
          continue;
        }
        if (byUid.size >= MAX_ITEMS) continue;
        const fields: Record<string, unknown> = { ...item };
        // A copy made by a player: whatever is hidden from them comes from the
        // source item, since their client only holds blanks for it (or nothing).
        // "Hidden" on either side counts: the GM may have revealed the value
        // after the player's client last loaded it.
        const quelle = requesterIsGm ? undefined : byUid.get(String(item.kopieVon ?? ''));
        if (!requesterIsGm) {
          fields.rsVerborgen = false;
          fields.haltbarkeitVerborgen = false;
          if (quelle && (quelle.rsVerborgen || item.rsVerborgen)) {
            fields.rs = quelle.rs;
            fields.rsVerborgen = quelle.rsVerborgen;
          }
          if (quelle && (quelle.haltbarkeitVerborgen || item.haltbarkeitVerborgen)) {
            fields.haltbarkeitMax = quelle.haltbarkeitMax;
            fields.haltbarkeitAktuell = quelle.haltbarkeitAktuell;
            fields.haltbarkeitVerborgen = quelle.haltbarkeitVerborgen;
          }
        }
        const n = normalizedItemRow(fields);
        const pos = (nextPos.get(ownerType, ownerId) as { p: number }).p;
        const id = Number(
          insItem.run(
            ownerType, ownerId, pos, uid, n.name, n.anzahl, n.gewicht, n.kategorie, n.haus, n.raum, n.location, n.zone, n.beidseitig,
            n.containerUid, n.istBehaelter, n.containerArt, n.kapazitaet, n.kapazitaetArt, n.gewichtsreduktion,
            n.rs, n.haltbarkeitMax, n.haltbarkeitAktuell, n.ladungMax, n.ladungAktuell, n.ladungPortion,
            n.notiz, n.rsVerborgen, n.haltbarkeitVerborgen, n.waffenArt,
            n.munitionSchaden, n.munitionProbenBonus, n.waffenGruppe,
          ).lastInsertRowid,
        );
        const working: WorkingItem = {
          id, uid, name: n.name, anzahl: n.anzahl, gewicht: n.gewicht, kategorie: n.kategorie, haus: n.haus, raum: n.raum,
          // Server-set only via moveItem, never through an op — a freshly added item never arrived via a move.
          mitgebrachtVon: '',
          location: n.location as ItemLocation, zone: n.zone, beidseitig: !!n.beidseitig, containerUid: n.containerUid,
          istBehaelter: !!fields.istBehaelter, containerArt: n.containerArt as ContainerArt, kapazitaet: n.kapazitaet,
          kapazitaetArt: n.kapazitaetArt as KapazitaetArt, gewichtsreduktion: n.gewichtsreduktion, rs: n.rs,
          haltbarkeitMax: n.haltbarkeitMax, haltbarkeitAktuell: n.haltbarkeitAktuell,
          ladungMax: n.ladungMax, ladungAktuell: n.ladungAktuell, ladungPortion: n.ladungPortion, notiz: n.notiz,
          rsVerborgen: !!n.rsVerborgen, haltbarkeitVerborgen: !!n.haltbarkeitVerborgen, waffenArt: n.waffenArt,
          munitionSchaden: n.munitionSchaden, munitionProbenBonus: n.munitionProbenBonus, waffenGruppe: n.waffenGruppe,
          bonusse: [], waffenStats: [], texte: [],
        };
        byUid.set(uid, working);
        // Texts are GM-only, so a player's copy takes all of them from the source.
        const textRows = requesterIsGm
          ? (Array.isArray(item.texte) ? (item.texte as unknown[]) : [])
          : (quelle?.texte ?? []).map((t) => ({ ...t, uid: makeUid() }));
        for (const t of textRows) addText(working, (t ?? {}) as Record<string, unknown>);
        const initialBonusse = Array.isArray(item.bonusse) ? (item.bonusse as unknown[]).slice(0, MAX_BONUSSE_PRO_ITEM) : [];
        const versteckteBoni = (quelle?.bonusse ?? []).filter((b) => b.verborgen).map((b) => ({ ...b, uid: makeUid() }));
        [...initialBonusse, ...versteckteBoni].forEach((b, bi) => {
          const bo = (b ?? {}) as Record<string, unknown>;
          const kindRaw = String(bo.kind ?? '');
          if (!(ITEM_BONUS_KINDS as string[]).includes(kindRaw)) return;
          const kind = kindRaw as ItemBonusKind;
          const { code, feld } = normalizedBonusFields(kind, bo);
          const wert = Number(bo.wert);
          if (!Number.isFinite(wert)) return;
          const verborgen = requesterIsGm || bi >= initialBonusse.length ? !!bo.verborgen : false;
          let bUid = String(bo.uid ?? '').slice(0, 64);
          if (!bUid) bUid = makeUid();
          const bId = Number(insBonus.run(id, bi, bUid, kind, code, feld, wert, verborgen ? 1 : 0).lastInsertRowid);
          working.bonusse.push({ dbId: bId, uid: bUid, kind, code, feld, wert, verborgen });
        });
        const initialStats = Array.isArray(item.waffenStats) ? (item.waffenStats as unknown[]).slice(0, MAX_WEAPON_STATS_PRO_ITEM) : [];
        initialStats.forEach((s, si) => {
          const so = (s ?? {}) as Record<string, unknown>;
          const feldRaw = String(so.feld ?? '');
          if (!(WAFFEN_STAT_FELDER as string[]).includes(feldRaw)) return;
          const feld = feldRaw as WaffenStatFeld;
          const original = quelle?.waffenStats.find((x) => x.feld === feld);
          const ausQuelle = original && (original.verborgen || so.verborgen) ? original : undefined;
          const wert = ausQuelle?.wert ?? String(so.wert ?? '').slice(0, MAX_WEAPON_STAT_WERT);
          const verborgen = requesterIsGm ? !!so.verborgen : !!ausQuelle?.verborgen;
          let sUid = String(so.uid ?? '').slice(0, 64);
          if (!sUid) sUid = makeUid();
          const sId = Number(insStat.run(id, si, sUid, feld, wert, verborgen ? 1 : 0).lastInsertRowid);
          working.waffenStats.push({ dbId: sId, uid: sUid, feld, wert, verborgen });
        });
      } else if (kindOfOp === 'patch') {
        const existing = byUid.get(String(o.uid ?? ''));
        if (!existing) continue;
        applyPatchToItem(existing, (o.patch ?? {}) as Record<string, unknown>);
      } else if (kindOfOp === 'remove') {
        const existing = byUid.get(String(o.uid ?? ''));
        if (!existing) continue;
        delItem.run(existing.id);
        byUid.delete(existing.uid);
      } else if (kindOfOp === 'reorder') {
        const uids = Array.isArray(o.uids) ? (o.uids as unknown[]).map(String) : [];
        uids.forEach((uid, i) => {
          const it = byUid.get(uid);
          if (it) setPos.run(i, it.id);
        });
      } else if (kindOfOp === 'addBonus') {
        const item = byUid.get(String(o.itemUid ?? ''));
        if (!item) continue;
        const bonus = (o.bonus ?? {}) as Record<string, unknown>;
        let bUid = String(bonus.uid ?? '').slice(0, 64);
        if (!bUid) bUid = makeUid();
        const already = item.bonusse.find((b) => b.uid === bUid);
        const kindRaw = String(bonus.kind ?? '');
        if (!(ITEM_BONUS_KINDS as string[]).includes(kindRaw)) continue;
        const kind = kindRaw as ItemBonusKind;
        const { code, feld } = normalizedBonusFields(kind, bonus);
        const wert = Number(bonus.wert);
        if (!Number.isFinite(wert)) continue;
        if (already) {
          // Ein Retry (Netzwerkfehler, erneuter Flush) darf eine bereits
          // verdeckte Zeile nicht anfassen — Nicht-SL kennt ihre uid ohnehin
          // strukturell nie, das hier ist reine Verteidigung in der Tiefe.
          if (!requesterIsGm && already.verborgen) continue;
          const verborgen = requesterIsGm ? nextVerborgen(already.verborgen, bonus.verborgen) : false;
          updBonus.run(kind, code, feld, wert, verborgen ? 1 : 0, already.dbId);
          Object.assign(already, { kind, code, feld, wert, verborgen });
          continue;
        }
        if (item.bonusse.length >= MAX_BONUSSE_PRO_ITEM) continue;
        const verborgen = requesterIsGm ? !!bonus.verborgen : false;
        const pos = (nextBonusPos.get(item.id) as { p: number }).p;
        const dbId = Number(insBonus.run(item.id, pos, bUid, kind, code, feld, wert, verborgen ? 1 : 0).lastInsertRowid);
        item.bonusse.push({ dbId, uid: bUid, kind, code, feld, wert, verborgen });
      } else if (kindOfOp === 'patchBonus') {
        const item = byUid.get(String(o.itemUid ?? ''));
        const bonus = item?.bonusse.find((b) => b.uid === String(o.bonusUid ?? ''));
        if (!item || !bonus) continue;
        if (!requesterIsGm && bonus.verborgen) continue; // Nicht-SL kennt diese uid strukturell nie — defensiv trotzdem sperren
        const patch = { ...(o.patch ?? {}) } as Record<string, unknown>;
        if (!requesterIsGm) delete patch.verborgen;
        else if ('verborgen' in patch) patch.verborgen = nextVerborgen(bonus.verborgen, patch.verborgen);
        const kind = 'kind' in patch && (ITEM_BONUS_KINDS as string[]).includes(String(patch.kind)) ? (patch.kind as ItemBonusKind) : bonus.kind;
        const merged = { ...bonus, ...patch, kind };
        const { code, feld } = normalizedBonusFields(kind, merged as unknown as Record<string, unknown>);
        const wert = Number(merged.wert);
        if (!Number.isFinite(wert)) continue;
        const verborgen = !!merged.verborgen;
        updBonus.run(kind, code, feld, wert, verborgen ? 1 : 0, bonus.dbId);
        Object.assign(bonus, { kind, code, feld, wert, verborgen });
      } else if (kindOfOp === 'removeBonus') {
        const item = byUid.get(String(o.itemUid ?? ''));
        const idx = item?.bonusse.findIndex((b) => b.uid === String(o.bonusUid ?? '')) ?? -1;
        if (!item || idx < 0) continue;
        const bonus = item.bonusse[idx];
        if (!requesterIsGm && bonus.verborgen) continue;
        delBonus.run(bonus.dbId);
        item.bonusse.splice(idx, 1);
      } else if (kindOfOp === 'addWeaponStat') {
        const item = byUid.get(String(o.itemUid ?? ''));
        if (!item) continue;
        const stat = (o.stat ?? {}) as Record<string, unknown>;
        let sUid = String(stat.uid ?? '').slice(0, 64);
        if (!sUid) sUid = makeUid();
        const already = item.waffenStats.find((s) => s.uid === sUid);
        const feldRaw = String(stat.feld ?? '');
        if (!(WAFFEN_STAT_FELDER as string[]).includes(feldRaw)) continue;
        const feld = feldRaw as WaffenStatFeld;
        const wert = String(stat.wert ?? '').slice(0, MAX_WEAPON_STAT_WERT);
        if (already) {
          // Ein Retry darf eine bereits verdeckte Zeile nicht anfassen — wie
          // bei addBonus, aus demselben Grund.
          if (!requesterIsGm && already.verborgen) continue;
          const verborgen = requesterIsGm ? nextVerborgen(already.verborgen, stat.verborgen) : false;
          updStat.run(feld, wert, verborgen ? 1 : 0, already.dbId);
          Object.assign(already, { feld, wert, verborgen });
          continue;
        }
        if (item.waffenStats.length >= MAX_WEAPON_STATS_PRO_ITEM) continue;
        const verborgen = requesterIsGm ? !!stat.verborgen : false;
        const pos = (nextStatPos.get(item.id) as { p: number }).p;
        const dbId = Number(insStat.run(item.id, pos, sUid, feld, wert, verborgen ? 1 : 0).lastInsertRowid);
        item.waffenStats.push({ dbId, uid: sUid, feld, wert, verborgen });
      } else if (kindOfOp === 'patchWeaponStat') {
        const item = byUid.get(String(o.itemUid ?? ''));
        const stat = item?.waffenStats.find((s) => s.uid === String(o.statUid ?? ''));
        if (!item || !stat) continue;
        if (!requesterIsGm && stat.verborgen) continue; // Nicht-SL kennt diese uid strukturell nie — defensiv trotzdem sperren
        const patch = { ...(o.patch ?? {}) } as Record<string, unknown>;
        if (!requesterIsGm) delete patch.verborgen;
        else if ('verborgen' in patch) patch.verborgen = nextVerborgen(stat.verborgen, patch.verborgen);
        const feld = 'feld' in patch && (WAFFEN_STAT_FELDER as string[]).includes(String(patch.feld)) ? (patch.feld as WaffenStatFeld) : stat.feld;
        const merged = { ...stat, ...patch, feld };
        const wert = String(merged.wert ?? '').slice(0, MAX_WEAPON_STAT_WERT);
        const verborgen = !!merged.verborgen;
        updStat.run(feld, wert, verborgen ? 1 : 0, stat.dbId);
        Object.assign(stat, { feld, wert, verborgen });
      } else if (kindOfOp === 'removeWeaponStat') {
        const item = byUid.get(String(o.itemUid ?? ''));
        const idx = item?.waffenStats.findIndex((s) => s.uid === String(o.statUid ?? '')) ?? -1;
        if (!item || idx < 0) continue;
        const stat = item.waffenStats[idx];
        if (!requesterIsGm && stat.verborgen) continue;
        delStat.run(stat.dbId);
        item.waffenStats.splice(idx, 1);
      } else if (kindOfOp === 'addText' || kindOfOp === 'patchText' || kindOfOp === 'removeText') {
        // GM-only, revealed or not. A player's stale dialog can thus never
        // remove a text that was revealed while it was open.
        const item = byUid.get(String(o.itemUid ?? ''));
        if (!requesterIsGm || !item) continue;
        const neu = (o.text ?? {}) as Record<string, unknown>;
        const textUid = String((kindOfOp === 'addText' ? neu.uid : o.textUid) ?? '');
        const row = item.texte.find((t) => t.uid === textUid);
        if (kindOfOp === 'addText') {
          if (row) patchText(row, neu); // retried add
          else addText(item, neu);
        } else if (row && kindOfOp === 'patchText') {
          patchText(row, (o.patch ?? {}) as Record<string, unknown>);
        } else if (row) {
          delText.run(row.dbId);
          item.texte.splice(item.texte.indexOf(row), 1);
        }
      }
    }
  });
  tx();
  // Ein im Dialog neu genanntes Haus/Raum bekommt hier seine Zeile (siehe
  // registriereHaeuserUndRaeume), nachdem die Items gespeichert sind.
  if (ownerType === 'group') registriereFuerGruppe(ownerId);
}

export function saveItemCategories(charId: number, raw: unknown): void {
  saveItemCategoriesForOwner('character', charId, raw);
}

export function saveItemCategoriesForOwner(ownerType: ItemOwnerType, ownerId: number, raw: unknown): void {
  const arr = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const v of arr) {
    const name = String(v ?? '').trim().slice(0, MAX_CATEGORY_LEN);
    if (name && !seen.has(name)) {
      seen.add(name);
      clean.push(name);
    }
    if (clean.length >= MAX_CATEGORIES) break;
  }
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM char_item_categories WHERE owner_type = ? AND owner_id = ?').run(ownerType, ownerId);
    const ins = db.prepare('INSERT INTO char_item_categories (owner_type, owner_id, pos, name) VALUES (?, ?, ?, ?)');
    clean.forEach((name, i) => ins.run(ownerType, ownerId, i, name));
  });
  tx();
}

// --- Geldbeutel (Geld-Umbau) ---

const MAX_POUCHES = 50;
const MAX_POUCH_NAME = 200;

export function loadPouchesForOwner(ownerType: ItemOwnerType, ownerId: number): CoinPouch[] {
  const pouches = db
    .prepare('SELECT id, name, system_id, kapazitaet, is_bank FROM char_pouches WHERE owner_type = ? AND owner_id = ? ORDER BY pos, id')
    .all(ownerType, ownerId) as { id: number; name: string; system_id: number | null; kapazitaet: number; is_bank: number }[];
  const coinRows = db
    .prepare(
      `SELECT pc.pouch_id, pc.denomination_id, pc.anzahl FROM char_pouch_coins pc
       JOIN char_pouches p ON p.id = pc.pouch_id WHERE p.owner_type = ? AND p.owner_id = ?`,
    )
    .all(ownerType, ownerId) as { pouch_id: number; denomination_id: number; anzahl: number }[];
  const coinsByPouch = new Map<number, Record<number, number>>();
  for (const r of coinRows) {
    const coins = coinsByPouch.get(r.pouch_id) ?? {};
    coins[r.denomination_id] = r.anzahl;
    coinsByPouch.set(r.pouch_id, coins);
  }
  return pouches.map((p) => ({
    id: p.id,
    name: p.name,
    systemId: p.system_id,
    kapazitaet: p.kapazitaet,
    coins: coinsByPouch.get(p.id) ?? {},
    bank: !!p.is_bank,
  }));
}

export function loadPouches(charId: number): CoinPouch[] {
  return loadPouchesForOwner('character', charId);
}

// Ids that exist in the currency catalogs RIGHT NOW. Deliberately re-read on every
// call and never cached: a GM can delete a currency at any moment, and a pouch
// save must be checked against the live catalog (see the foreign-key note in
// savePouches). Only the prepared statements are reused.
type IdStatement = ReturnType<typeof db.prepare<[], { id: number }>>;
let currencySystemIdsStmt: IdStatement | undefined;
let currencyDenomIdsStmt: IdStatement | undefined;
function currentCurrencyIds(): { validSystemIds: Set<number>; validDenomIds: Set<number> } {
  currencySystemIdsStmt ??= db.prepare<[], { id: number }>('SELECT id FROM currency_systems');
  currencyDenomIdsStmt ??= db.prepare<[], { id: number }>('SELECT id FROM currency_denominations');
  return {
    validSystemIds: new Set(currencySystemIdsStmt.all().map((r) => r.id)),
    validDenomIds: new Set(currencyDenomIdsStmt.all().map((r) => r.id)),
  };
}

// Ganze Liste ersetzen (wie saveItems): Delete+Insert, serverseitig gedeckelt.
// Der Bank-Beutel (CoinPouch.bank) ist eine erzwungene Ausnahme: genau einer,
// Name fest „Bank", Kapazität immer unbegrenzt — unabhängig davon, was der
// Client schickt. Fehlt er im Payload (z. B. weil eine ältere Client-Version
// ihn nicht mitschickt), wird er hier neu angelegt statt verloren zu gehen.
export function savePouches(charId: number, raw: unknown): void {
  const arr = Array.isArray(raw) ? (raw as Record<string, unknown>[]).slice(0, MAX_POUCHES) : [];
  // Stets gegen den tatsächlichen Katalogstand prüfen: eine zwischenzeitlich vom
  // Spielleiter gelöschte Währung/Münzsorte darf nicht als Fremdschlüssel-
  // Verletzung den ganzen Speichervorgang zum Absturz bringen — solche
  // Verweise werden hier still ausgelassen (das Feld erscheint dann leer/„—").
  const { validSystemIds, validDenomIds } = currentCurrencyIds();
  const tx = db.transaction(() => {
    const insCoin = db.prepare('INSERT INTO char_pouch_coins (pouch_id, denomination_id, anzahl) VALUES (?, ?, ?)');
    const zeilen: { id?: unknown; werte: Record<string, string | number | null> }[] = [];
    const muenzen: Record<string, unknown>[] = [];
    let bankSeen = false;
    const insertOne = (o: Record<string, unknown>, isBank: boolean) => {
      const systemIdRaw = o.systemId == null || o.systemId === '' ? null : Math.trunc(Number(o.systemId));
      const systemId = systemIdRaw != null && validSystemIds.has(systemIdRaw) ? systemIdRaw : null;
      const name = isBank ? 'Bank' : String(o.name ?? '').slice(0, MAX_POUCH_NAME);
      const kapazitaet = isBank ? 0 : clampMin(o.kapazitaet);
      zeilen.push({ id: o.id, werte: { name, system_id: systemId, kapazitaet, is_bank: isBank ? 1 : 0 } });
      muenzen.push((o.coins ?? {}) as Record<string, unknown>);
    };
    arr.forEach((raw) => {
      const o = (raw ?? {}) as Record<string, unknown>;
      const isBank = !!o.bank && !bankSeen;
      if (isBank) bankSeen = true;
      insertOne(o, isBank);
    });
    if (!bankSeen) {
      const firstSystem = db.prepare('SELECT id FROM currency_systems ORDER BY sort, id LIMIT 1').get() as
        | { id: number }
        | undefined;
      insertOne({ systemId: firstSystem?.id ?? null, coins: {} }, true);
    }
    ersetzeZeilen('char_pouches', { owner_type: 'character', owner_id: charId }, zeilen).forEach((pouchId, i) => {
      db.prepare('DELETE FROM char_pouch_coins WHERE pouch_id = ?').run(pouchId);
      for (const [key, value] of Object.entries(muenzen[i])) {
        const denomId = Math.trunc(Number(key));
        const anzahl = clampMin(value);
        if (validDenomIds.has(denomId) && anzahl > 0) insCoin.run(pouchId, denomId, anzahl);
      }
    });
  });
  tx();
}

// --- Ausrüstungs-Sets ---
//
// Immer character-only (siehe db.ts-Kommentar) — kein owner_type/owner_id-
// Paar nötig. Ganze Liste ersetzen wie savePouches: Delete+Insert, kein
// Ops-Mechanismus, weil ein Charakter-eigenes Set nicht wie char_items
// nebenläufig von zwei Betrachtern zugleich bearbeitet wird.

const MAX_EQUIPMENT_PRESETS = 20;
const MAX_EQUIPMENT_PRESET_ITEMS = 200;
const MAX_PRESET_NAME = 100;

export function loadEquipmentPresets(charId: number): EquipmentPreset[] {
  const presets = db
    .prepare('SELECT id, name FROM char_equipment_presets WHERE character_id = ? ORDER BY pos, id')
    .all(charId) as { id: number; name: string }[];
  const itemRows = db
    .prepare(
      `SELECT pi.preset_id, pi.item_uid, pi.item_name, pi.zone, pi.beidseitig
       FROM char_equipment_preset_items pi
       JOIN char_equipment_presets p ON p.id = pi.preset_id
       WHERE p.character_id = ?
       ORDER BY pi.pos, pi.id`,
    )
    .all(charId) as { preset_id: number; item_uid: string; item_name: string; zone: string; beidseitig: number }[];
  const itemsByPreset = new Map<number, EquipmentPreset['items']>();
  for (const r of itemRows) {
    const arr = itemsByPreset.get(r.preset_id) ?? [];
    arr.push({ itemUid: r.item_uid, itemName: r.item_name, zone: r.zone, beidseitig: !!r.beidseitig });
    itemsByPreset.set(r.preset_id, arr);
  }
  return presets.map((p) => ({ id: p.id, name: p.name, items: itemsByPreset.get(p.id) ?? [] }));
}

export function saveEquipmentPresets(charId: number, raw: unknown): void {
  const arr = Array.isArray(raw) ? (raw as Record<string, unknown>[]).slice(0, MAX_EQUIPMENT_PRESETS) : [];
  const tx = db.transaction(() => {
    const presetIds = ersetzeZeilen(
      'char_equipment_presets',
      { character_id: charId },
      arr.map((r) => ({ id: r?.id, werte: { name: String(r?.name ?? '').slice(0, MAX_PRESET_NAME) } })),
    );
    for (const id of presetIds) db.prepare('DELETE FROM char_equipment_preset_items WHERE preset_id = ?').run(id);
    const insItem = db.prepare(
      'INSERT INTO char_equipment_preset_items (preset_id, pos, item_uid, item_name, zone, beidseitig) VALUES (?, ?, ?, ?, ?, ?)',
    );
    arr.forEach((rawPreset, pos) => {
      const o = (rawPreset ?? {}) as Record<string, unknown>;
      const presetId = presetIds[pos];
      const rawItems = Array.isArray(o.items) ? (o.items as Record<string, unknown>[]).slice(0, MAX_EQUIPMENT_PRESET_ITEMS) : [];
      rawItems.forEach((rawItem, ipos) => {
        const io = (rawItem ?? {}) as Record<string, unknown>;
        const itemUid = String(io.itemUid ?? '').slice(0, 64);
        // Eine Zeile ohne uid ist nutzlos (nichts, das sie beim Anwenden
        // träfe) — gar nicht erst speichern statt eine leere Geisterzeile.
        if (!itemUid) return;
        const itemName = String(io.itemName ?? '').slice(0, MAX_ITEM_TEXT);
        const zoneRaw = String(io.zone ?? '');
        const zone = ZONE_SET.has(zoneRaw) ? zoneRaw : '';
        const beidseitig = isPairedZone(zone) && io.beidseitig ? 1 : 0;
        insItem.run(presetId, ipos, itemUid, itemName, zone, beidseitig);
      });
    });
  });
  tx();
}

// --- Gruppenkasse ---
//
// Eine Gruppe hat GENAU einen Geldbeutel — „ein gemeinsamer Topf", analog zum
// Gruppeninventar, aber ohne dessen
// Add/Remove: kein Bank-Sonderfall, keine Liste, nur ein Objekt. Wird bei
// erstem Zugriff automatisch angelegt (wie getOrCreateBoard einen Brett-
// Datensatz), nicht erst über eine Reparatur beim Serverstart. Event-Gruppen
// bekommen keine Kasse (aufrufende Route filtert das, wie beim Gruppenpool).
function ensureGroupPouch(groupId: number): void {
  const existing = db.prepare("SELECT id FROM char_pouches WHERE owner_type = 'group' AND owner_id = ?").get(groupId);
  if (existing) return;
  const firstSystem = db.prepare('SELECT id FROM currency_systems ORDER BY sort, id LIMIT 1').get() as
    | { id: number }
    | undefined;
  db.prepare(
    "INSERT INTO char_pouches (owner_type, owner_id, pos, name, system_id, kapazitaet, is_bank) VALUES ('group', ?, 0, 'Gruppenkasse', ?, 0, 0)",
  ).run(groupId, firstSystem?.id ?? null);
}

export function loadGroupPouch(groupId: number): CoinPouch {
  ensureGroupPouch(groupId);
  return loadPouchesForOwner('group', groupId)[0];
}

// Ersetzt nur Name/System/Kapazität/Münzen der einen Gruppenkasse-Zeile — kein
// Delete+Insert der ganzen Liste wie savePouches, weil es keine Liste gibt.
export function saveGroupPouch(groupId: number, raw: unknown): CoinPouch {
  ensureGroupPouch(groupId);
  const o = (raw ?? {}) as Record<string, unknown>;
  const { validSystemIds, validDenomIds } = currentCurrencyIds();
  const systemIdRaw = o.systemId == null || o.systemId === '' ? null : Math.trunc(Number(o.systemId));
  const systemId = systemIdRaw != null && validSystemIds.has(systemIdRaw) ? systemIdRaw : null;
  const name = String(o.name ?? '').slice(0, MAX_POUCH_NAME) || 'Gruppenkasse';
  const kapazitaet = clampMin(o.kapazitaet);
  const pouch = db.prepare("SELECT id FROM char_pouches WHERE owner_type = 'group' AND owner_id = ?").get(groupId) as {
    id: number;
  };
  const tx = db.transaction(() => {
    db.prepare('UPDATE char_pouches SET name = ?, system_id = ?, kapazitaet = ? WHERE id = ?').run(name, systemId, kapazitaet, pouch.id);
    db.prepare('DELETE FROM char_pouch_coins WHERE pouch_id = ?').run(pouch.id);
    const insCoin = db.prepare('INSERT INTO char_pouch_coins (pouch_id, denomination_id, anzahl) VALUES (?, ?, ?)');
    const coins = (o.coins ?? {}) as Record<string, unknown>;
    for (const [key, value] of Object.entries(coins)) {
      const denomId = Math.trunc(Number(key));
      const anzahl = clampMin(value);
      if (validDenomIds.has(denomId) && anzahl > 0) insCoin.run(pouch.id, denomId, anzahl);
    }
  });
  tx();
  return loadGroupPouch(groupId);
}

// Manuelles Aufräumen beim Löschen einer Gruppe — die DB-Kaskade ist mit
// character_id gegangen (siehe die owner_type-Migration in db.ts), also
// übernimmt das hier von Hand, exakt wie loescheItemsFuer() es für char_items
// schon tut. char_pouch_coins hängt weiterhin per echter FK an
// char_pouches.id und räumt sich darüber von selbst mit.
export function loeschePouchenFuer(ownerType: ItemOwnerType, ownerId: number): void {
  db.prepare('DELETE FROM char_pouches WHERE owner_type = ? AND owner_id = ?').run(ownerType, ownerId);
}

// Kategorien verwalten MIT Kaskade auf die Gegenstände (für die Einstellungen-
// Seite): Umbenennen zieht die betroffenen char_items mit, Entfernen setzt deren
// Kategorie auf '' (ohne). Danach wird die Liste in der neuen Reihenfolge gesetzt.
export function manageItemCategories(charId: number, raw: unknown): string[] {
  return manageItemCategoriesForOwner('character', charId, raw);
}

export function manageItemCategoriesForOwner(ownerType: ItemOwnerType, ownerId: number, raw: unknown): string[] {
  const body = (raw ?? {}) as { order?: unknown; renames?: unknown; removes?: unknown };
  const renames = Array.isArray(body.renames) ? body.renames : [];
  const removes = Array.isArray(body.removes) ? body.removes : [];
  const orderArr = Array.isArray(body.order) ? body.order : [];
  const clean: string[] = [];
  const seen = new Set<string>();
  for (const v of orderArr) {
    const name = String(v ?? '').trim().slice(0, MAX_CATEGORY_LEN);
    if (name && !seen.has(name)) {
      seen.add(name);
      clean.push(name);
    }
    if (clean.length >= MAX_CATEGORIES) break;
  }
  const tx = db.transaction(() => {
    const up = db.prepare('UPDATE char_items SET kategorie = ? WHERE owner_type = ? AND owner_id = ? AND kategorie = ?');
    for (const r of renames) {
      const from = String((r as { from?: unknown })?.from ?? '').trim().slice(0, MAX_CATEGORY_LEN);
      const to = String((r as { to?: unknown })?.to ?? '').trim().slice(0, MAX_CATEGORY_LEN);
      if (from && to && from !== to) up.run(to, ownerType, ownerId, from);
    }
    for (const name of removes) {
      const n = String(name ?? '').trim().slice(0, MAX_CATEGORY_LEN);
      if (n) up.run('', ownerType, ownerId, n);
    }
    db.prepare('DELETE FROM char_item_categories WHERE owner_type = ? AND owner_id = ?').run(ownerType, ownerId);
    const ins = db.prepare('INSERT INTO char_item_categories (owner_type, owner_id, pos, name) VALUES (?, ?, ?, ?)');
    clean.forEach((name, i) => ins.run(ownerType, ownerId, i, name));
  });
  tx();
  return loadItemCategoriesForOwner(ownerType, ownerId);
}

// --- Houses: group-only location tags ---
//
// haus/raum on char_items are freeform strings — same role as kategorie, no
// foreign key (a curated list coexists safely with an unvalidated string
// field, as with item categories). group_houses/group_rooms
// are pure suggestion/rename lists, one level deeper than
// char_item_categories: a room is scoped to a house NAME within the group,
// not a house id. Houses are group-only — characters and the GM pool never
// populate haus/raum, so there is no ownerType parameter here.

const MAX_HOUSE_LEN = 200;
const MAX_HOUSES = 200;
const MAX_ROOMS_PER_HOUSE = 200;

export function loadHouses(groupId: number): string[] {
  return (
    db.prepare('SELECT name FROM group_houses WHERE group_id = ? ORDER BY pos, id').all(groupId) as { name: string }[]
  ).map((r) => r.name);
}

/** name -> group_houses.id. Ids are stable (see manageHouses), so a gallery can hang off one. */
export function loadHouseIds(groupId: number): Record<string, number> {
  const out: Record<string, number> = {};
  const rows = db.prepare('SELECT id, name FROM group_houses WHERE group_id = ? ORDER BY pos, id').all(groupId) as {
    id: number;
    name: string;
  }[];
  for (const r of rows) if (!(r.name in out)) out[r.name] = r.id;
  return out;
}

export function loadRoomsForGroup(groupId: number): Record<string, string[]> {
  const rows = db
    .prepare('SELECT haus, name FROM group_rooms WHERE group_id = ? ORDER BY pos, id')
    .all(groupId) as { haus: string; name: string }[];
  const out: Record<string, string[]> = {};
  for (const r of rows) {
    const list = out[r.haus] ?? [];
    list.push(r.name);
    out[r.haus] = list;
  }
  return out;
}

// Häuser verwalten MIT Kaskade — wie manageItemCategoriesForOwner, nur eine
// Ebene tiefer: eine Umbenennung/Entfernung trifft auch group_rooms.haus
// (Räume dieses Hauses) und char_items (owner_type='group'). Entfernen setzt
// BEIDE Felder (haus UND raum) auf '' zurück — ohne sein Haus bedeutet ein
// Raum-Name nichts mehr.
export function manageHouses(
  groupId: number,
  raw: unknown,
): { houses: string[]; houseIds: Record<string, number>; roomsByHaus: Record<string, string[]> } {
  const body = (raw ?? {}) as { order?: unknown; renames?: unknown; removes?: unknown };
  const renames = Array.isArray(body.renames) ? body.renames : [];
  const removes = Array.isArray(body.removes) ? body.removes : [];
  const orderArr = Array.isArray(body.order) ? body.order : [];
  const clean: string[] = [];
  const seen = new Set<string>();
  for (const v of orderArr) {
    const name = String(v ?? '').trim().slice(0, MAX_HOUSE_LEN);
    if (name && !seen.has(name)) {
      seen.add(name);
      clean.push(name);
    }
    if (clean.length >= MAX_HOUSES) break;
  }
  // A house keeps its id for life: its gallery images hang off group_houses.id,
  // so a delete + re-insert of the whole list (what this used to do) would
  // orphan every image on each save. Rows are updated in place instead, and only
  // a house that really leaves the list is deleted. Renames are resolved against
  // a snapshot taken BEFORE any change, by id, so a swap (A->B plus B->A) cannot
  // merge two rows (name has no UNIQUE constraint).
  const removedIds: number[] = [];
  const tx = db.transaction(() => {
    const snapshot = db.prepare('SELECT id, name FROM group_houses WHERE group_id = ? ORDER BY pos, id').all(groupId) as {
      id: number;
      name: string;
    }[];
    const idByName = new Map<string, number>();
    for (const r of snapshot) if (!idByName.has(r.name)) idByName.set(r.name, r.id);

    const upRooms = db.prepare('UPDATE group_rooms SET haus = ? WHERE group_id = ? AND haus = ?');
    const upItemsHaus = db.prepare("UPDATE char_items SET haus = ? WHERE owner_type = 'group' AND owner_id = ? AND haus = ?");
    const newNameById = new Map<number, string>();
    for (const r of renames) {
      const from = String((r as { from?: unknown })?.from ?? '').trim().slice(0, MAX_HOUSE_LEN);
      const to = String((r as { to?: unknown })?.to ?? '').trim().slice(0, MAX_HOUSE_LEN);
      if (from && to && from !== to) {
        upRooms.run(to, groupId, from);
        upItemsHaus.run(to, groupId, from);
        const id = idByName.get(from);
        if (id !== undefined) newNameById.set(id, to);
      }
    }
    const delRooms = db.prepare('DELETE FROM group_rooms WHERE group_id = ? AND haus = ?');
    const clearItems = db.prepare(
      "UPDATE char_items SET haus = '', raum = '' WHERE owner_type = 'group' AND owner_id = ? AND haus = ?",
    );
    const removeNames = new Set<string>();
    for (const name of removes) {
      const n = String(name ?? '').trim().slice(0, MAX_HOUSE_LEN);
      if (n) {
        removeNames.add(n);
        delRooms.run(groupId, n);
        clearItems.run(groupId, n);
      }
    }

    // Name each existing row will carry after the renames.
    const finalName = (r: { id: number; name: string }) => newNameById.get(r.id) ?? r.name;
    const keepByName = new Map<string, number>();
    const keepIds = new Set<number>();
    for (const r of snapshot) {
      const fin = finalName(r);
      if (removeNames.has(r.name) || !seen.has(fin) || keepByName.has(fin)) continue;
      keepByName.set(fin, r.id);
      keepIds.add(r.id);
    }
    const del = db.prepare('DELETE FROM group_houses WHERE id = ?');
    for (const r of snapshot) {
      if (!keepIds.has(r.id)) {
        del.run(r.id);
        removedIds.push(r.id);
      }
    }
    const upd = db.prepare('UPDATE group_houses SET name = ?, pos = ? WHERE id = ?');
    const ins = db.prepare('INSERT INTO group_houses (group_id, pos, name) VALUES (?, ?, ?)');
    clean.forEach((name, i) => {
      const id = keepByName.get(name);
      if (id !== undefined) upd.run(name, i, id);
      else ins.run(groupId, i, name);
    });
  });
  tx();
  // The images live in helden-assets.db, outside this transaction.
  for (const id of removedIds) loescheAssetsFuer('house', id);
  return { houses: loadHouses(groupId), houseIds: loadHouseIds(groupId), roomsByHaus: loadRoomsForGroup(groupId) };
}

// Legt für einen Hausnamen, der bisher nur als Text an Gegenständen steht, die
// Zeile in group_houses an (und liefert die vorhandene, wenn es sie schon gibt).
// Nötig, weil die Galerie an der Zeilen-id hängt: ein nur getipptes Haus hat
// keine. Idempotent und rein additiv, an den Gegenständen ändert sich nichts.
function ensureHouse(groupId: number, rawName: unknown): number | null {
  const name = String(rawName ?? '').trim().slice(0, MAX_HOUSE_LEN);
  if (!name) return null;
  const tx = db.transaction(() => {
    const row = db.prepare('SELECT id FROM group_houses WHERE group_id = ? AND name = ? ORDER BY id LIMIT 1').get(groupId, name) as
      | { id: number }
      | undefined;
    if (row) return row.id;
    const pos = (db.prepare('SELECT COALESCE(MAX(pos), -1) + 1 AS n FROM group_houses WHERE group_id = ?').get(groupId) as { n: number }).n;
    return Number(db.prepare('INSERT INTO group_houses (group_id, pos, name) VALUES (?, ?, ?)').run(groupId, pos, name).lastInsertRowid);
  });
  return tx();
}

// Legt für einen Raumnamen eines Hauses die Zeile in group_rooms an (oder liefert
// die vorhandene id). Räume hängen am Haus-NAMEN, nicht an einer Haus-id; das
// Haus selbst legt der Aufrufer bei Bedarf über ensureHouse an. Additiv und
// idempotent, an den Gegenständen ändert sich nichts.
function ensureRoom(groupId: number, rawHaus: unknown, rawName: unknown): number | null {
  const haus = String(rawHaus ?? '').trim().slice(0, MAX_HOUSE_LEN);
  const name = String(rawName ?? '').trim().slice(0, MAX_HOUSE_LEN);
  if (!haus || !name) return null;
  const tx = db.transaction(() => {
    const row = db
      .prepare('SELECT id FROM group_rooms WHERE group_id = ? AND haus = ? AND name = ? ORDER BY id LIMIT 1')
      .get(groupId, haus, name) as { id: number } | undefined;
    if (row) return row.id;
    const pos = (
      db.prepare('SELECT COALESCE(MAX(pos), -1) + 1 AS n FROM group_rooms WHERE group_id = ? AND haus = ?').get(groupId, haus) as { n: number }
    ).n;
    return Number(db.prepare('INSERT INTO group_rooms (group_id, haus, pos, name) VALUES (?, ?, ?, ?)').run(groupId, haus, pos, name).lastInsertRowid);
  });
  return tx();
}

/**
 * Registriert beim Start jedes Haus und jeden Raum, der an einem Gruppen-Item
 * steht, aber noch keine Zeile in group_houses/group_rooms hat (bisher reiner
 * Freitext). Danach gilt: jedes Haus an einem Item hat eine Zeile und damit eine
 * stabile id (Galerie, Verwaltung).
 *
 * Läuft bei JEDEM Start und nicht hinter einem Versionszähler, wie
 * namensraeumeNachziehen(): ein Rücksprung auf ältere Programmversion oder eine
 * ältere Sicherung kann ungeführte Namen wieder einführen. Rein additiv, an den
 * Gegenständen ändert sich nichts. Beinahe-Dubletten („taverne" / „Taverne")
 * werden getrennte Häuser; zusammenführen geht über Umbenennen in „Häuser
 * verwalten".
 */
export function haeuserNachziehen(): void {
  const n = registriereHaeuserUndRaeume(null);
  if (n.haeuser || n.raeume) console.log(`[haeuser] ${n.haeuser} Haus/Häuser und ${n.raeume} Raum/Räume aus Gegenständen registriert`);
}

/**
 * Der gemeinsame Kern: registriert alle Häuser/Räume, die an Items der Gruppe
 * (oder aller Gruppen bei `groupId === null`) stehen, aber noch keine Zeile
 * haben. Beim Speichern von Gruppen-Items läuft er nur für DIESE Gruppe
 * (applyItemOpsForOwner): so entsteht ein im Dialog neu benanntes Haus/Raum
 * serverseitig, und kein Speichern verliert je ein Etikett. Bekannter Preis: ein
 * veralteter Client, der ein soeben entferntes Haus noch nennt, legt es neu an.
 */
function registriereHaeuserUndRaeume(groupId: number | null): { haeuser: number; raeume: number } {
  const nurGruppe = groupId === null ? '' : ' AND i.owner_id = ?';
  const args = groupId === null ? [] : [groupId];
  const haeuser = db
    .prepare(
      `SELECT DISTINCT i.owner_id AS groupId, i.haus AS haus FROM char_items i
         JOIN groups g ON g.id = i.owner_id
        WHERE i.owner_type = 'group' AND i.haus <> ''${nurGruppe}
        ORDER BY i.owner_id, i.haus`,
    )
    .all(...args) as { groupId: number; haus: string }[];
  const raeume = db
    .prepare(
      `SELECT DISTINCT i.owner_id AS groupId, i.haus AS haus, i.raum AS raum FROM char_items i
         JOIN groups g ON g.id = i.owner_id
        WHERE i.owner_type = 'group' AND i.haus <> '' AND i.raum <> ''${nurGruppe}
        ORDER BY i.owner_id, i.haus, i.raum`,
    )
    .all(...args) as { groupId: number; haus: string; raum: string }[];
  const hatHaus = db.prepare('SELECT 1 FROM group_houses WHERE group_id = ? AND name = ?');
  const hatRaum = db.prepare('SELECT 1 FROM group_rooms WHERE group_id = ? AND haus = ? AND name = ?');
  let neuHaeuser = 0;
  let neuRaeume = 0;
  const tx = db.transaction(() => {
    for (const h of haeuser) {
      if (!hatHaus.get(h.groupId, h.haus.trim()) && ensureHouse(h.groupId, h.haus) !== null) neuHaeuser++;
    }
    for (const r of raeume) {
      if (!hatRaum.get(r.groupId, r.haus.trim(), r.raum.trim()) && ensureRoom(r.groupId, r.haus, r.raum) !== null) neuRaeume++;
    }
  });
  tx();
  return { haeuser: neuHaeuser, raeume: neuRaeume };
}

/** Nach dem Speichern von Gruppen-Items: fehlende Haus-/Raum-Zeilen dieser Gruppe anlegen. */
function registriereFuerGruppe(groupId: number): void {
  registriereHaeuserUndRaeume(groupId);
}

// Räume EINES Hauses verwalten — exakt wie manageItemCategoriesForOwner, nur
// zusätzlich auf `haus` gefiltert (sowohl bei group_rooms als auch beim
// char_items-Kaskade-UPDATE).
export function manageRoomsForHouse(groupId: number, haus: string, raw: unknown): string[] {
  const body = (raw ?? {}) as { order?: unknown; renames?: unknown; removes?: unknown };
  const renames = Array.isArray(body.renames) ? body.renames : [];
  const removes = Array.isArray(body.removes) ? body.removes : [];
  const orderArr = Array.isArray(body.order) ? body.order : [];
  const clean: string[] = [];
  const seen = new Set<string>();
  for (const v of orderArr) {
    const name = String(v ?? '').trim().slice(0, MAX_HOUSE_LEN);
    if (name && !seen.has(name)) {
      seen.add(name);
      clean.push(name);
    }
    if (clean.length >= MAX_ROOMS_PER_HOUSE) break;
  }
  const tx = db.transaction(() => {
    const up = db.prepare("UPDATE char_items SET raum = ? WHERE owner_type = 'group' AND owner_id = ? AND haus = ? AND raum = ?");
    for (const r of renames) {
      const from = String((r as { from?: unknown })?.from ?? '').trim().slice(0, MAX_HOUSE_LEN);
      const to = String((r as { to?: unknown })?.to ?? '').trim().slice(0, MAX_HOUSE_LEN);
      if (from && to && from !== to) up.run(to, groupId, haus, from);
    }
    for (const name of removes) {
      const n = String(name ?? '').trim().slice(0, MAX_HOUSE_LEN);
      if (n) up.run('', groupId, haus, n);
    }
    db.prepare('DELETE FROM group_rooms WHERE group_id = ? AND haus = ?').run(groupId, haus);
    const ins = db.prepare('INSERT INTO group_rooms (group_id, haus, pos, name) VALUES (?, ?, ?, ?)');
    clean.forEach((name, i) => ins.run(groupId, haus, i, name));
  });
  tx();
  return loadRoomsForGroup(groupId)[haus] ?? [];
}

// --- Shared inventories: cross-owner move ---
//
// A move is its OWN imperative call, never an ItemOp — diffItems compares one
// owner's list against its own previous state and structurally cannot express
// "this uid leaves my list and joins yours" (see ItemOwnerType in
// shared/src/items.ts). Containers move atomically with their contents
// (collectSubtree walks container_uid the same way the client's ancestors()
// walk does, just downward instead of up for cycle-checking); only the moved
// ROOT item resets location/zone/beidseitig/containerUid
// (ITEM_MOVE_RESET_PATCH in shared/src/items.ts is the single source of truth
// for that shape — mirrored by hand below, there is no shared SQL builder to
// import it through) — descendants keep theirs, so a moved backpack's
// contents stay exactly as packed.
// Root row also carries name/anzahl now (item movement log, TODO.md
// 2026-09-03) — moveItem needs a snapshot of both BEFORE the move for the log
// entry, and this is the one place that already reads the root row.
function collectSubtree(
  ownerType: ItemOwnerType,
  ownerId: number,
  rootUid: string,
): { rootId: number; rootName: string; rootAnzahl: number; ids: number[] } | null {
  const rows = db
    .prepare('SELECT id, uid, container_uid, name, anzahl FROM char_items WHERE owner_type = ? AND owner_id = ?')
    .all(ownerType, ownerId) as { id: number; uid: string; container_uid: string; name: string; anzahl: number }[];
  const root = rows.find((r) => r.uid === rootUid);
  if (!root) return null;
  const childrenByContainerUid = new Map<string, typeof rows>();
  for (const r of rows) {
    if (!r.container_uid) continue;
    const list = childrenByContainerUid.get(r.container_uid) ?? [];
    list.push(r);
    childrenByContainerUid.set(r.container_uid, list);
  }
  const ids = [root.id];
  const seen = new Set([root.uid]);
  const queue = [root.uid];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const child of childrenByContainerUid.get(cur) ?? []) {
      if (seen.has(child.uid)) continue;
      seen.add(child.uid);
      ids.push(child.id);
      queue.push(child.uid);
    }
  }
  return { rootId: root.id, rootName: root.name, rootAnzahl: root.anzahl, ids };
}

// Human-readable label for a move-log endpoint — resolved and snapshotted
// AT MOVE TIME (item_move_log stores the label, not the id), so a later
// rename or delete of the character/group can never turn an old log row into
// a dangling reference (same reasoning as the item name/anzahl snapshot).
function ownerLabel(ref: { type: ItemOwnerType; id: number }): string {
  if (ref.type === 'gm') return 'Spielleiter-Vorrat';
  if (ref.type === 'character') {
    const row = db.prepare('SELECT name FROM characters WHERE id = ?').get(ref.id) as { name: string } | undefined;
    return row?.name ?? '(gelöschter Charakter)';
  }
  const row = db.prepare('SELECT name FROM groups WHERE id = ?').get(ref.id) as { name: string } | undefined;
  return row?.name ?? '(gelöschte Gruppe)';
}

// Logs a move iff either side touches a group pool (TODO.md, 2026-09-03) — a
// character<->GM move is nobody's business but that character's own player.
// Filed under whichever side is the group (group<->group is unreachable
// through the UI today, since no move target picker ever offers another
// group's pool — see resolveMoveTarget's callers — but if it ever happened,
// filing under `to` is an arbitrary-but-harmless choice).
function logItemMoveIfRelevant(
  from: { type: ItemOwnerType; id: number },
  to: { type: ItemOwnerType; id: number },
  itemName: string,
  anzahl: number,
  actingUserName: string,
): void {
  if (from.type !== 'group' && to.type !== 'group') return;
  const groupId = to.type === 'group' ? to.id : from.id;
  db.prepare(
    'INSERT INTO item_move_log (group_id, ts, item_name, anzahl, from_label, to_label, acting_user) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(groupId, Date.now(), itemName, anzahl, ownerLabel(from), ownerLabel(to), actingUserName);
}

// Moves one item — and, if it's a container, everything inside it — from one
// owner to another. Returns false on a uid that doesn't exist under `from`
// (stale, or the same request retried after it already moved) or if the
// target owner would exceed MAX_ITEMS; both are silent no-ops for the caller,
// the same defensive posture applyItemOps already takes on its own caps.
// `actingUserName` is the real account's display name (never the character) —
// only used for the item movement log below, a no-op call for a move that
// never touches a group pool.
export function moveItem(
  from: { type: ItemOwnerType; id: number },
  to: { type: ItemOwnerType; id: number },
  uid: string,
  actingUserName: string,
): boolean {
  const found = collectSubtree(from.type, from.id, uid);
  if (!found) return false;
  const targetCount = (
    db.prepare('SELECT COUNT(*) AS n FROM char_items WHERE owner_type = ? AND owner_id = ?').get(to.type, to.id) as { n: number }
  ).n;
  if (targetCount + found.ids.length > MAX_ITEMS) return false;
  // "Brought in by" marker (TODO.md, 2026-09-03): set ONLY when the move lands
  // at a group pool coming from a character — blank (already reset by the
  // UPDATE below) for a GM-pool source, a same-owner reassignment can't reach
  // here at all (moveItem is cross-owner only), and a hypothetical group<->
  // group move (see logItemMoveIfRelevant) didn't come from a character either.
  const mitgebrachtVon = to.type === 'group' && from.type === 'character' ? ownerLabel(from) : '';
  const tx = db.transaction(() => {
    const setOwner = db.prepare('UPDATE char_items SET owner_type = ?, owner_id = ? WHERE id = ?');
    for (const id of found.ids) setOwner.run(to.type, to.id, id);
    db.prepare(
      "UPDATE char_items SET location = 'inventar', zone = '', beidseitig = 0, container_uid = '', haus = '', raum = '', mitgebracht_von = ? WHERE id = ?",
    ).run(mitgebrachtVon, found.rootId);
  });
  tx();
  logItemMoveIfRelevant(from, to, found.rootName, found.rootAnzahl, actingUserName);
  return true;
}

export interface ItemMoveLogEntry {
  id: number;
  ts: number;
  itemName: string;
  anzahl: number;
  fromLabel: string;
  toLabel: string;
  actingUser: string;
}

// Newest first, capped — the GM-only log dialog shows a scrollable table, not
// paged history; a group with more moves than this in its lifetime is not a
// case worth engineering pagination for yet.
const MAX_MOVE_LOG_ROWS = 2000;

export function loadItemMoveLog(groupId: number): ItemMoveLogEntry[] {
  const rows = db
    .prepare(
      'SELECT id, ts, item_name, anzahl, from_label, to_label, acting_user FROM item_move_log WHERE group_id = ? ORDER BY ts DESC, id DESC LIMIT ?',
    )
    .all(groupId, MAX_MOVE_LOG_ROWS) as {
    id: number;
    ts: number;
    item_name: string;
    anzahl: number;
    from_label: string;
    to_label: string;
    acting_user: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    ts: r.ts,
    itemName: r.item_name,
    anzahl: r.anzahl,
    fromLabel: r.from_label,
    toLabel: r.to_label,
    actingUser: r.acting_user,
  }));
}

// Retention placeholder (TODO.md, 2026-09-03): no UI trigger yet, nothing
// calls this — exists so a future retention policy has a function to hook
// into without re-deriving the table shape. Returns rows deleted.
export function pruneItemMoveLogBefore(tsCutoff: number): number {
  return db.prepare('DELETE FROM item_move_log WHERE ts < ?').run(tsCutoff).changes;
}

// Manuelles Aufräumen beim Löschen eines Charakters/einer Gruppe — die
// DB-Kaskade ist mit character_id gegangen (siehe die owner_type-Migration in
// db.ts), also übernimmt das hier von Hand, exakt wie loescheAssetsFuer() es
// für den (datei-übergreifenden) Bild-Store schon tut. char_item_bonuses/
// char_item_weapon_stats hängen weiterhin per echter FK an char_items.id und
// räumen sich darüber von selbst mit.
export function loescheItemsFuer(ownerType: ItemOwnerType, ownerId: number): void {
  db.prepare('DELETE FROM char_items WHERE owner_type = ? AND owner_id = ?').run(ownerType, ownerId);
  db.prepare('DELETE FROM char_item_categories WHERE owner_type = ? AND owner_id = ?').run(ownerType, ownerId);
}

// --- Zauber & Fähigkeiten (Cluster 6) ---
//
// Ein Bestand je Charakter (char_abilities), aus dem beide Reiter nur anzeigen.
// Speichern ist — wie bei den Gegenständen — ein Ersetzen der ganzen Liste; die
// stabile uid überlebt es. Element- und Kategorie-Listen liegen getrennt in
// char_ability_lists (kind).

const MAX_ABILITIES = 2000;
const MAX_ABILITY_TEXT = 8000;

// Robust gegen kaputten/alten Inhalt (ein einzelner String statt eines JSON-
// Arrays, falls je manuell in der DB gepfuscht wurde): fällt auf ein
// Ein-Element-Array bzw. leeres Array zurück statt zu werfen.
function parseKategorien(raw: string): string[] {
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v)) return v.map((s) => String(s));
  } catch {
    /* fällt durch auf die Textbehandlung unten */
  }
  return raw ? [raw] : [];
}

export function loadAbilities(sheetId: number): Ability[] {
  const charId = dataOwner(sheetId, 'faehigkeiten');
  const rows = db
    .prepare(
      'SELECT id, uid, magisch, passiv, signatur, name, element, kategorien, stufe, komplexitaet, kosten, probe, effekt, fortschritt, notiz, favorit, derived_from FROM char_abilities WHERE character_id = ? ORDER BY pos, id',
    )
    .all(charId) as {
    id: number;
    uid: string;
    magisch: number;
    passiv: number;
    signatur: number;
    name: string;
    element: string;
    kategorien: string;
    stufe: number;
    komplexitaet: number;
    kosten: string;
    probe: string;
    effekt: string;
    fortschritt: number;
    notiz: string;
    favorit: number;
    derived_from: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    uid: r.uid || makeUid(),
    magisch: !!r.magisch,
    passiv: !!r.passiv,
    signatur: !!r.signatur,
    name: r.name,
    element: r.element,
    kategorien: parseKategorien(r.kategorien),
    stufe: r.stufe,
    komplexitaet: r.komplexitaet,
    kosten: r.kosten,
    probe: r.probe,
    effekt: r.effekt,
    fortschritt: r.fortschritt,
    notiz: r.notiz,
    favorit: !!r.favorit,
    derivedFrom: r.derived_from,
  }));
}

// One normalized row as it goes into char_abilities.
interface AbilityRow {
  uid: string;
  magisch: number;
  passiv: number;
  signatur: number;
  name: string;
  element: string;
  kategorien: string;
  stufe: number;
  komplexitaet: number;
  kosten: string;
  probe: string;
  effekt: string;
  fortschritt: number;
  notiz: string;
  favorit: number;
  derivedFrom: string;
}

// Validates a WHOLE list (in its final order) and returns the rows to store.
// Shared by the whole-list path for fresh characters (saveAbilities) and the
// incremental path (applyAbilityOps), so both enforce the same rules:
// unique uids, derivedFrom chains without cycles/unknown targets/spell-vs-
// ability mixing/grade over ABILITY_GRADE_MAX, and at most ONE Markenzeichen
// per character. `preferredSignatur` is the uid that most recently got the
// Markenzeichen; it wins over an older one (otherwise the first in list order).
function normalizeAbilityList(arr: readonly unknown[], preferredSignatur = ''): AbilityRow[] {
  const seenUids = new Set<string>();

  // First pass: settle each uid (dedupe) BEFORE resolving derivedFrom — the
  // chain check needs a stable uid→(magisch, raw derivedFrom) snapshot over the
  // WHOLE array (an entry may point at a LATER one).
  const prepared = arr.slice(0, MAX_ABILITIES).map((it) => {
    const o = (it ?? {}) as Record<string, unknown>;
    let uid = String(o.uid ?? '').slice(0, 64);
    if (!uid || seenUids.has(uid)) uid = makeUid();
    seenUids.add(uid);
    return { o, uid };
  });
  const magischByUid = new Map(prepared.map((p) => [p.uid, !!p.o.magisch]));
  const rawDerivedByUid = new Map(prepared.map((p) => [p.uid, String(p.o.derivedFrom ?? '').slice(0, 64)]));

  // Walk ONE entry's own (raw) chain: a cycle, an unknown uid, a spell/ability
  // switch (spells derive only from spells, same split as zauberOf/
  // faehigkeitenOf) or a grade above ABILITY_GRADE_MAX invalidates it.
  const chainValid = (startUid: string): boolean => {
    let grade = 1;
    let cur = startUid;
    const seenChain = new Set<string>([startUid]);
    for (;;) {
      const next = rawDerivedByUid.get(cur) ?? '';
      if (!next) return true;
      if (seenChain.has(next)) return false;
      if (!magischByUid.has(next)) return false;
      if (magischByUid.get(next) !== magischByUid.get(cur)) return false;
      seenChain.add(next);
      grade++;
      if (grade > ABILITY_GRADE_MAX) return false;
      cur = next;
    }
  };

  const preferredValid = !!preferredSignatur && prepared.some((p) => p.uid === preferredSignatur && p.o.signatur);
  let signaturVergeben = false;
  return prepared.map(({ o, uid }) => {
    const wantsSig = !!o.signatur;
    const signatur = preferredValid ? uid === preferredSignatur : wantsSig && !signaturVergeben;
    if (signatur) signaturVergeben = true;
    const kategorien = Array.isArray(o.kategorien)
      ? [...new Set(o.kategorien.map((k) => String(k).trim().slice(0, MAX_CATEGORY_LEN)).filter(Boolean))].slice(0, 50)
      : [];
    const rawDerived = rawDerivedByUid.get(uid) ?? '';
    return {
      uid,
      magisch: o.magisch ? 1 : 0,
      passiv: o.passiv ? 1 : 0,
      signatur: signatur ? 1 : 0,
      name: String(o.name ?? '').slice(0, MAX_ABILITY_TEXT),
      element: String(o.element ?? '').slice(0, MAX_ABILITY_TEXT),
      kategorien: JSON.stringify(kategorien),
      stufe: clampMin(o.stufe),
      komplexitaet: clampMin(o.komplexitaet),
      kosten: String(o.kosten ?? '').slice(0, MAX_ABILITY_TEXT),
      probe: String(o.probe ?? '').slice(0, MAX_ABILITY_TEXT),
      effekt: String(o.effekt ?? '').slice(0, MAX_ABILITY_TEXT),
      fortschritt: Math.min(ABILITY_FORTSCHRITT_MAX, clampMin(o.fortschritt)),
      notiz: String(o.notiz ?? '').slice(0, MAX_ABILITY_TEXT),
      favorit: o.favorit ? 1 : 0,
      derivedFrom: rawDerived && chainValid(uid) ? rawDerived : '',
    };
  });
}

const ABILITY_INSERT_SQL = `INSERT INTO char_abilities (character_id, pos, uid, magisch, passiv, signatur, name, element, kategorien, stufe, komplexitaet, kosten, probe, effekt, fortschritt, notiz, favorit, derived_from)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const ABILITY_UPDATE_SQL = `UPDATE char_abilities SET pos=?, magisch=?, passiv=?, signatur=?, name=?, element=?, kategorien=?, stufe=?, komplexitaet=?, kosten=?, probe=?, effekt=?, fortschritt=?, notiz=?, favorit=?, derived_from=? WHERE id=?`;

const abilityFields = (r: AbilityRow) =>
  [r.magisch, r.passiv, r.signatur, r.name, r.element, r.kategorien, r.stufe, r.komplexitaet, r.kosten, r.probe, r.effekt, r.fortschritt, r.notiz, r.favorit, r.derivedFrom] as const;

// Whole-list replace. ONLY for a sheet whose list is being created from
// scratch (import, a form's carry-over copy) — the sheet saves through
// applyAbilityOps, never through this (see AbilityOp for why).
export function saveAbilities(sheetId: number, raw: unknown): void {
  const charId = dataOwner(sheetId, 'faehigkeiten');
  const rows = normalizeAbilityList(Array.isArray(raw) ? raw : []);
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM char_abilities WHERE character_id = ?').run(charId);
    const ins = db.prepare(ABILITY_INSERT_SQL);
    rows.forEach((r, i) => ins.run(charId, i, r.uid, ...abilityFields(r)));
  });
  tx();
}

const MAX_ABILITY_OPS = 4000;

// Applies a batch of AbilityOps (shared/src/abilities.ts) to the CURRENT
// stored list, then re-validates the whole result with normalizeAbilityList
// and writes it back: existing rows are UPDATEd in place (their `id` stays
// stable — dice requests address an ability by id), new ones INSERTed,
// removed ones DELETEd. An entry no op names keeps its stored values; only the
// list-wide rules (a derivedFrom whose target was just removed, a second
// Markenzeichen) can touch it.
export function applyAbilityOps(sheetId: number, raw: unknown): void {
  const ops = (Array.isArray(raw) ? raw.slice(0, MAX_ABILITY_OPS) : []) as Record<string, unknown>[];
  if (ops.length === 0) return;
  const charId = dataOwner(sheetId, 'faehigkeiten');

  const tx = db.transaction(() => {
    const stored = loadAbilities(sheetId);
    const idByUid = new Map(stored.map((a) => [a.uid, a.id]));
    // Working list in order; entries are plain objects, patched in place.
    let list: Record<string, unknown>[] = stored.map((a) => ({ ...a }));
    let preferredSignatur = '';

    for (const o of ops) {
      const kind = String(o?.op ?? '');
      if (kind === 'add') {
        const ab = (o.ability ?? {}) as Record<string, unknown>;
        const uid = String(ab.uid ?? '').slice(0, 64) || makeUid();
        const existing = list.find((a) => a.uid === uid);
        if (existing) {
          // A repeated add (network retry) — treat as a patch, no second row.
          for (const k of ABILITY_PATCH_KEYS) if (k in ab) existing[k] = ab[k];
        } else {
          if (list.length >= MAX_ABILITIES) continue;
          list.push({ ...ab, uid });
        }
        if (ab.signatur) preferredSignatur = uid;
      } else if (kind === 'patch') {
        const existing = list.find((a) => a.uid === String(o.uid ?? ''));
        if (!existing) continue; // deleted meanwhile by someone else — nothing to patch
        const patch = (o.patch ?? {}) as Record<string, unknown>;
        for (const k of ABILITY_PATCH_KEYS) if (k in patch) existing[k] = patch[k];
        if (patch.signatur) preferredSignatur = String(existing.uid);
      } else if (kind === 'remove') {
        const uid = String(o.uid ?? '');
        list = list.filter((a) => a.uid !== uid);
      } else if (kind === 'reorder') {
        const uids = Array.isArray(o.uids) ? (o.uids as unknown[]).map(String) : [];
        const byUid = new Map(list.map((a) => [String(a.uid), a]));
        const named = uids.map((u) => byUid.get(u)).filter((a): a is Record<string, unknown> => !!a);
        const namedSet = new Set(named);
        // Entries the client did not name (added by someone else meanwhile)
        // keep their relative order after the named ones.
        list = [...new Set([...named, ...list.filter((a) => !namedSet.has(a))])];
      }
    }

    const rows = normalizeAbilityList(list, preferredSignatur);
    const keep = new Set(rows.map((r) => r.uid));
    const del = db.prepare('DELETE FROM char_abilities WHERE id = ?');
    for (const [uid, id] of idByUid) if (!keep.has(uid)) del.run(id);
    const ins = db.prepare(ABILITY_INSERT_SQL);
    const upd = db.prepare(ABILITY_UPDATE_SQL);
    rows.forEach((r, i) => {
      const id = idByUid.get(r.uid);
      if (id !== undefined) upd.run(i, ...abilityFields(r), id);
      else ins.run(charId, i, r.uid, ...abilityFields(r));
    });
  });
  tx();
}

// --- Vorteile & Nachteile (built-in tab, shared/src/vorteile.ts) ---
//
// One list per sheet (domain 'vorteile', so a form can share it with the base
// form). Saved incrementally through applyVorteilOps; saveVorteile replaces the
// whole list and is only for a list created from scratch (import, form copy).

const MAX_VORTEILE = 1000;
const MAX_VORTEIL_TEXT = 8000;
const MAX_VORTEIL_OPS = 2000;

// A bonus row as it may be stored on an entry: known kind, whitelisted feld,
// finite value, never hidden. Anything else is dropped (same rules as items).
function normalizeVorteilBoni(raw: unknown): ItemBonus[] {
  const out: ItemBonus[] = [];
  for (const b of Array.isArray(raw) ? raw.slice(0, MAX_BONUSSE_PRO_ITEM) : []) {
    const bo = (b ?? {}) as Record<string, unknown>;
    const kindRaw = String(bo.kind ?? '');
    if (!(ITEM_BONUS_KINDS as string[]).includes(kindRaw)) continue;
    const kind = kindRaw as ItemBonusKind;
    const { code, feld } = normalizedBonusFields(kind, bo);
    const wert = Number(bo.wert);
    if (!Number.isFinite(wert)) continue;
    out.push({ uid: String(bo.uid ?? '').slice(0, 64) || makeUid(), kind, code, feld, wert, verborgen: false });
  }
  return out;
}

function parseVorteilBoni(raw: string): ItemBonus[] {
  try {
    return normalizeVorteilBoni(JSON.parse(raw));
  } catch {
    return [];
  }
}

interface VorteilRow {
  uid: string;
  art: VorteilArt;
  name: string;
  wert: string;
  beschreibung: string;
  notiz: string;
  boni: ItemBonus[];
}

function normalizeVorteil(raw: unknown): VorteilRow {
  const o = (raw ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => String(v ?? '').slice(0, MAX_VORTEIL_TEXT);
  return {
    uid: String(o.uid ?? '').slice(0, 64) || makeUid(),
    art: isVorteilArt(o.art) ? o.art : 'vorteil',
    name: text(o.name),
    wert: text(o.wert),
    beschreibung: text(o.beschreibung),
    notiz: text(o.notiz),
    boni: normalizeVorteilBoni(o.boni),
  };
}

export function loadVorteile(sheetId: number): Vorteil[] {
  const rows = db
    .prepare('SELECT id, uid, art, name, wert, beschreibung, notiz, boni FROM char_vorteile WHERE character_id = ? ORDER BY pos, id')
    .all(dataOwner(sheetId, 'vorteile')) as {
    id: number;
    uid: string;
    art: string;
    name: string;
    wert: string;
    beschreibung: string;
    notiz: string;
    boni: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    uid: r.uid || makeUid(),
    art: isVorteilArt(r.art) ? r.art : 'vorteil',
    name: r.name,
    wert: r.wert,
    beschreibung: r.beschreibung,
    notiz: r.notiz,
    boni: parseVorteilBoni(r.boni),
  }));
}

const VORTEIL_INSERT_SQL =
  'INSERT INTO char_vorteile (character_id, pos, uid, art, name, wert, beschreibung, notiz, boni) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)';
const VORTEIL_UPDATE_SQL = 'UPDATE char_vorteile SET pos=?, art=?, name=?, wert=?, beschreibung=?, notiz=?, boni=? WHERE id=?';
const vorteilFields = (r: VorteilRow) => [r.art, r.name, r.wert, r.beschreibung, r.notiz, JSON.stringify(r.boni)] as const;

// Whole-list replace: only for a list created from scratch (import, form copy).
export function saveVorteile(sheetId: number, raw: unknown): void {
  const charId = dataOwner(sheetId, 'vorteile');
  const rows = (Array.isArray(raw) ? raw.slice(0, MAX_VORTEILE) : []).map(normalizeVorteil);
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM char_vorteile WHERE character_id = ?').run(charId);
    const ins = db.prepare(VORTEIL_INSERT_SQL);
    rows.forEach((r, i) => ins.run(charId, i, r.uid, ...vorteilFields(r)));
  });
  tx();
}

// Applies a batch of VorteilOps to the CURRENT stored list: rows are updated
// in place (ids stay stable), new ones inserted, removed ones deleted. An entry
// no op names keeps its stored values.
export function applyVorteilOps(sheetId: number, raw: unknown): void {
  const ops = (Array.isArray(raw) ? raw.slice(0, MAX_VORTEIL_OPS) : []) as Record<string, unknown>[];
  if (ops.length === 0) return;
  const charId = dataOwner(sheetId, 'vorteile');

  const tx = db.transaction(() => {
    const stored = loadVorteile(sheetId);
    const idByUid = new Map(stored.map((v) => [v.uid, v.id]));
    let list: Record<string, unknown>[] = stored.map((v) => ({ ...v }));

    for (const o of ops) {
      const kind = String(o?.op ?? '');
      if (kind === 'add') {
        const v = (o.vorteil ?? {}) as Record<string, unknown>;
        const uid = String(v.uid ?? '').slice(0, 64) || makeUid();
        const existing = list.find((x) => x.uid === uid);
        if (existing) {
          // A repeated add (network retry): treat as a patch, no second row.
          for (const k of VORTEIL_PATCH_KEYS) if (k in v) existing[k] = v[k];
        } else if (list.length < MAX_VORTEILE) {
          list.push({ ...v, uid });
        }
      } else if (kind === 'patch') {
        const existing = list.find((x) => x.uid === String(o.uid ?? ''));
        if (!existing) continue; // deleted meanwhile by someone else
        const patch = (o.patch ?? {}) as Record<string, unknown>;
        for (const k of VORTEIL_PATCH_KEYS) if (k in patch) existing[k] = patch[k];
      } else if (kind === 'remove') {
        const uid = String(o.uid ?? '');
        list = list.filter((x) => x.uid !== uid);
      } else if (kind === 'reorder') {
        const uids = Array.isArray(o.uids) ? (o.uids as unknown[]).map(String) : [];
        const byUid = new Map(list.map((x) => [String(x.uid), x]));
        const named = uids.map((u) => byUid.get(u)).filter((x): x is Record<string, unknown> => !!x);
        const namedSet = new Set(named);
        // Entries the client did not name (added by someone else meanwhile)
        // keep their relative order after the named ones.
        list = [...new Set([...named, ...list.filter((x) => !namedSet.has(x))])];
      }
    }

    const rows = list.map(normalizeVorteil);
    const keep = new Set(rows.map((r) => r.uid));
    const del = db.prepare('DELETE FROM char_vorteile WHERE id = ?');
    for (const [uid, id] of idByUid) if (!keep.has(uid)) del.run(id);
    const ins = db.prepare(VORTEIL_INSERT_SQL);
    const upd = db.prepare(VORTEIL_UPDATE_SQL);
    rows.forEach((r, i) => {
      const id = idByUid.get(r.uid);
      if (id !== undefined) upd.run(i, ...vorteilFields(r), id);
      else ins.run(charId, i, r.uid, ...vorteilFields(r));
    });
  });
  tx();
}

export interface AbilityLists {
  element: string[];
  kategorie: string[];
}

// Auto-complete suggestions for the freeform Element/Kategorie fields (and the
// element picker of item bonuses): every value the character's entries use,
// plus whatever is still stored in char_ability_lists from the time these
// lists were managed by hand — kept as suggestions so nothing a player once
// typed there disappears, but no longer edited anywhere.
export function loadAbilityLists(sheetId: number): AbilityLists {
  const charId = dataOwner(sheetId, 'faehigkeiten');
  const rows = db
    .prepare('SELECT kind, name FROM char_ability_lists WHERE character_id = ? ORDER BY kind, pos, id')
    .all(charId) as { kind: string; name: string }[];
  const element = new Set<string>();
  const kategorie = new Set<string>();
  for (const r of rows) {
    if (r.kind === 'element') element.add(r.name);
    else if (r.kind === 'kategorie') kategorie.add(r.name);
  }
  for (const a of loadAbilities(sheetId)) {
    if (a.element.trim()) element.add(a.element.trim());
    for (const k of a.kategorien) if (k.trim()) kategorie.add(k.trim());
  }
  const sorted = (set: Set<string>) => [...set].filter(Boolean).sort((a, b) => a.localeCompare(b, 'de'));
  return { element: sorted(element), kategorie: sorted(kategorie) };
}

// Eine der beiden Listen (element/kategorie) verwalten, MIT Kaskade auf die
// char_abilities-Spalte gleichen Namens: Umbenennen zieht die Einträge mit,
// Entfernen setzt deren Wert auf '' (ohne). Body: { order, renames, removes }.
export function manageAbilityList(sheetId: number, kind: string, raw: unknown): AbilityLists {
  const charId = dataOwner(sheetId, 'faehigkeiten');
  const k: 'element' | 'kategorie' = kind === 'element' ? 'element' : 'kategorie';
  const body = (raw ?? {}) as { order?: unknown; renames?: unknown; removes?: unknown };
  const renames = Array.isArray(body.renames) ? body.renames : [];
  const removes = Array.isArray(body.removes) ? body.removes : [];
  const orderArr = Array.isArray(body.order) ? body.order : [];
  const clean: string[] = [];
  const seen = new Set<string>();
  for (const v of orderArr) {
    const name = String(v ?? '').trim().slice(0, MAX_CATEGORY_LEN);
    if (name && !seen.has(name)) {
      seen.add(name);
      clean.push(name);
    }
    if (clean.length >= MAX_CATEGORIES) break;
  }
  const renamePairs = renames
    .map((r) => ({
      from: String((r as { from?: unknown })?.from ?? '').trim().slice(0, MAX_CATEGORY_LEN),
      to: String((r as { to?: unknown })?.to ?? '').trim().slice(0, MAX_CATEGORY_LEN),
    }))
    .filter((r) => r.from && r.to && r.from !== r.to);
  const removeSet = new Set(
    removes.map((n) => String(n ?? '').trim().slice(0, MAX_CATEGORY_LEN)).filter(Boolean),
  );
  const tx = db.transaction(() => {
    if (k === 'element') {
      // Einzelwert-Spalte: exakter Treffer reicht.
      const up = db.prepare('UPDATE char_abilities SET element = ? WHERE character_id = ? AND element = ?');
      for (const r of renamePairs) up.run(r.to, charId, r.from);
      for (const n of removeSet) up.run('', charId, n);
      // Item-Boni ziehen mit: ein Bonus mit kind === 'element' speichert den
      // Elementnamen als `code` (siehe ItemBonusKind in shared/src/items.ts) —
      // ohne diese Kaskade würde ein Umbenennen/Entfernen die Bonus-Zeile
      // stillschweigend verwaisen lassen (zeigt dann auf ein nicht mehr
      // existierendes Element). Nur Items DIESES Charakters, wie oben.
      const upBonus = db.prepare(
        `UPDATE char_item_bonuses SET code = ? WHERE kind = 'element' AND code = ? AND item_id IN (
           SELECT id FROM char_items WHERE owner_type = 'character' AND owner_id = ?
         )`,
      );
      for (const r of renamePairs) upBonus.run(r.to, r.from, charId);
      for (const n of removeSet) upBonus.run('', n, charId);
    } else {
      // 'kategorien' ist ein JSON-Array je Zeile — Umbenennen/Entfernen muss
      // innerhalb jedes Arrays passieren, nicht als exakter Spaltenvergleich.
      const rows = db.prepare('SELECT id, kategorien FROM char_abilities WHERE character_id = ?').all(charId) as {
        id: number;
        kategorien: string;
      }[];
      const up = db.prepare('UPDATE char_abilities SET kategorien = ? WHERE id = ?');
      for (const row of rows) {
        const cats = parseKategorien(row.kategorien);
        if (cats.length === 0) continue;
        const next = [
          ...new Set(
            cats
              .filter((c) => !removeSet.has(c))
              .map((c) => renamePairs.find((r) => r.from === c)?.to ?? c),
          ),
        ];
        if (next.length !== cats.length || next.some((c, i) => c !== cats[i])) {
          up.run(JSON.stringify(next), row.id);
        }
      }
    }
    db.prepare('DELETE FROM char_ability_lists WHERE character_id = ? AND kind = ?').run(charId, k);
    const ins = db.prepare('INSERT INTO char_ability_lists (character_id, kind, pos, name) VALUES (?, ?, ?, ?)');
    clean.forEach((name, i) => ins.run(charId, k, i, name));
  });
  tx();
  return loadAbilityLists(charId);
}

// --- Seed-Import (Cluster 6): ersetzt die frühere „harte" Migration ---
//
// Anders als 5a/5b läuft dies NICHT beim Start und löscht nichts: es ist eine
// vom Spieler ausgelöste Aktion, die den bestehenden dynamischen Reiter
// „Zauber/Fähigkeiten" liest und daraus die Stammliste vorbefüllt. Der alte
// Reiter bleibt unangetastet, bis der Spieler ihn (später) bewusst stilllegt.
// Gemappt wird über die Spalten-BESCHRIFTUNG (die Schlüssel sind je Charakter
// frei vergeben); alles Unabbildbare wandert in die Notiz — kein Datenverlust.

const abNorm = (s: unknown): string =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[()\s.]/g, '')
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ß/g, 'ss');

const ABILITY_LABELMAP = new Map<string, string>();
{
  const put = (field: string, labels: string[]) => labels.forEach((l) => ABILITY_LABELMAP.set(abNorm(l), field));
  put('name', ['Name']);
  put('element', ['Typ', 'Element']);
  put('stufe', ['Stufe', 'Level']);
  put('komplexitaet', ['Komplexität', 'Komplex', 'Komplexitaet']);
  put('kosten', ['Kosten']);
  put('probe', ['Probe']); // die TEXT-Spalte mit dem Ausdruck
  put('effekt', ['Effekt', 'Wirkung']);
  put('fortschritt', ['Fortschritt', 'Punkte', 'EXP', 'Erfahrung']);
  put('kategorie', ['Kategorie']);
}
// Abgeleitete Spalten (werden neu berechnet, nicht übernommen).
const ABILITY_DROP_LABELS = new Set(['mgpunkte', 'magiepunkte'].map((s) => abNorm(s)));

const ZAUBER_IMPORT_TAB = 'Zauber/Fähigkeiten';

export interface AbilitySeedResult {
  skipped: boolean; // true, wenn schon Einträge da sind oder kein alter Reiter existiert
  zauber: number;
  faehigkeiten: number;
}

export function seedAbilitiesFromZauber(charId: number): AbilitySeedResult {
  const have = (db.prepare('SELECT COUNT(*) AS n FROM char_abilities WHERE character_id = ?').get(charId) as { n: number }).n;
  if (have > 0) return { skipped: true, zauber: 0, faehigkeiten: 0 };
  const tab = db.prepare('SELECT id FROM char_tabs WHERE character_id = ? AND name = ?').get(charId, ZAUBER_IMPORT_TAB) as
    | { id: number }
    | undefined;
  if (!tab) return { skipped: true, zauber: 0, faehigkeiten: 0 };

  let zauber = 0;
  let faehig = 0;
  const elementsSeen: string[] = [];
  const tx = db.transaction(() => {
    const sections = db.prepare('SELECT id, name, columns FROM char_sections WHERE tab_id = ? ORDER BY pos, id').all(tab.id) as {
      id: number;
      name: string;
      columns: string;
    }[];
    const ins = db.prepare(
      `INSERT INTO char_abilities (character_id, pos, uid, magisch, passiv, name, element, kategorien, stufe, komplexitaet, kosten, probe, effekt, fortschritt, notiz)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const kategorienSeen: string[] = [];
    let pos = 0;
    for (const sec of sections) {
      let cols: DynColumn[] = [];
      try {
        cols = JSON.parse(sec.columns || '[]') as DynColumn[];
      } catch {
        cols = [];
      }
      const colKeys = new Set(cols.map((c) => c.key));
      const fieldOfKey = new Map<string, string>();
      const keyOfField: Record<string, string> = {};
      const noteLabelOfKey = new Map<string, string>();
      let hasStufe = false;
      let hasKomplex = false;
      for (const c of cols) {
        if (c.type === 'probe') continue; // berechnete Spalte → verwerfen
        const nl = abNorm(c.label);
        if (ABILITY_DROP_LABELS.has(nl)) continue; // abgeleitet → verwerfen
        const field = ABILITY_LABELMAP.get(nl);
        if (field && !keyOfField[field]) {
          keyOfField[field] = c.key;
          fieldOfKey.set(c.key, field);
          if (field === 'stufe') hasStufe = true;
          if (field === 'komplexitaet') hasKomplex = true;
        } else {
          noteLabelOfKey.set(c.key, c.label); // unabbildbar → Notiz
        }
      }
      // Eine Sektion mit Stufe- UND Komplexitäts-Spalte ist magisch; eine ohne
      // (z. B. „Kampffertigkeiten") ist eine mundane Fähigkeitenliste.
      const magisch = hasStufe && hasKomplex;

      const rows = db.prepare('SELECT data FROM char_section_rows WHERE section_id = ? ORDER BY pos, id').all(sec.id) as {
        data: string;
      }[];
      for (const r of rows) {
        let d: Record<string, unknown> = {};
        try {
          d = JSON.parse(r.data || '{}') as Record<string, unknown>;
        } catch {
          d = {};
        }
        const a = {
          name: '',
          element: '',
          kategorie: '',
          stufe: 0,
          komplexitaet: 0,
          kosten: '',
          probe: '',
          effekt: '',
          fortschritt: 0,
        } as Record<string, string | number>;
        const extras: string[] = [];
        for (const [k, v] of Object.entries(d)) {
          const val = v == null ? '' : String(v).trim();
          const field = fieldOfKey.get(k);
          if (field) {
            if (field === 'fortschritt') a[field] = Math.min(ABILITY_FORTSCHRITT_MAX, numText(v));
            else if (field === 'stufe' || field === 'komplexitaet') a[field] = numText(v);
            else a[field] = val;
          } else if (k === 'notiz') {
            if (val) extras.unshift(val); // vorhandene Notiz zuerst
          } else if (k === '__faecher' || k === '__inhalt') {
            if (val && val !== '0' && val !== 'false') extras.push(`${k}: ${val}`);
          } else if (colKeys.has(k)) {
            const lbl = noteLabelOfKey.get(k);
            if (val && lbl) extras.push(`${lbl}: ${val}`);
          } else if (val && val !== 'false' && val !== '0') {
            extras.push(`(?): ${val}`); // Waise (gelöschte Spalte, kein Label mehr)
          }
        }
        const notiz = extras.filter(Boolean).join('\n');
        const stufe = a.stufe as number;
        const komplex = a.komplexitaet as number;
        if (!a.name && !a.effekt && !a.probe && !notiz && !stufe && !komplex) continue; // leere Zeile
        // Kategorie: eine echte „Kategorie"-Spalte hat Vorrang, sonst der
        // Sektionsname (Heilmagie, Kampfmagie …) — daraus wird die Gruppierung.
        const kategorie = (a.kategorie as string) || sec.name;
        ins.run(
          charId,
          pos++,
          makeUid(),
          magisch ? 1 : 0,
          0,
          a.name as string,
          a.element as string,
          JSON.stringify(kategorie ? [kategorie] : []),
          stufe,
          komplex,
          a.kosten as string,
          a.probe as string,
          a.effekt as string,
          a.fortschritt as number,
          notiz,
        );
        if (kategorie && !kategorienSeen.includes(kategorie)) kategorienSeen.push(kategorie);
        if (magisch) zauber++;
        else faehig++;
        const el = a.element as string;
        if (el && !elementsSeen.includes(el)) elementsSeen.push(el);
      }
    }
    const insL = db.prepare('INSERT INTO char_ability_lists (character_id, kind, pos, name) VALUES (?, ?, ?, ?)');
    elementsSeen.forEach((e, i) => insL.run(charId, 'element', i, e));
    kategorienSeen.forEach((k, i) => insL.run(charId, 'kategorie', i, k));
  });
  tx();
  return { skipped: false, zauber, faehigkeiten: faehig };
}

// Old tabs that still hold rows after the boot pass below get this name and
// lose their lock (the old tab was a Pflicht-Tab, so a player could not delete
// it). The new name is also what makes the pass run once per tab: it only ever
// matches ZAUBER_IMPORT_TAB exactly.
const ZAUBER_ALT_TAB = 'Zauber/Fähigkeiten (alt)';

function removeTab(charId: number, tabId: number): void {
  // Sections and rows go with it (ON DELETE CASCADE).
  db.prepare('DELETE FROM char_tabs WHERE id = ?').run(tabId);
  // Drop its key from the stored tab order.
  const ord = db.prepare('SELECT keys FROM character_tab_order WHERE character_id = ?').get(charId) as { keys: string } | undefined;
  if (!ord) return;
  let keys: string[] = [];
  try {
    keys = JSON.parse(ord.keys) as string[];
  } catch {
    keys = [];
  }
  const oldKey = dynTabKey(tabId);
  db.prepare('UPDATE character_tab_order SET keys = ? WHERE character_id = ?').run(JSON.stringify(keys.filter((k) => k !== oldKey)), charId);
}

// Boot-time successor of the former manual "Aus der alten Tabelle übernehmen"
// / "Alten Reiter entfernen" buttons, for every character (not forms) that
// still has the old dynamic „Zauber/Fähigkeiten" tab:
//  - empty new list → copy the old tab in (seedAbilitiesFromZauber: only
//    adds, unmappable columns go into the note);
//  - old tab without a single row → removed, nothing to lose;
//  - otherwise the tab stays, renamed to ZAUBER_ALT_TAB and unlocked, so the
//    player can compare and delete it. It is NEVER deleted automatically while
//    it has rows: a character that already had entries before (seed skipped)
//    may hold rows in it that exist nowhere else.
// Forms are skipped: their abilities may follow the base form, and an old tab
// on a form is a copy of the base's, which this pass already handles.
export function zauberAltReiterNachziehen(): void {
  const tabs = db
    .prepare(`SELECT id, character_id AS charId FROM char_tabs WHERE name = ? AND ${NOT_A_SUB_SHEET('character_id')}`)
    .all(ZAUBER_IMPORT_TAB) as { id: number; charId: number }[];
  for (const t of tabs) {
    const rows = (
      db
        .prepare('SELECT COUNT(*) AS n FROM char_sections s JOIN char_section_rows r ON r.section_id = s.id WHERE s.tab_id = ?')
        .get(t.id) as { n: number }
    ).n;
    const tx = db.transaction(() => {
      if (rows === 0) {
        removeTab(t.charId, t.id);
        return;
      }
      seedAbilitiesFromZauber(t.charId); // skips by itself when the list is not empty
      db.prepare('UPDATE char_tabs SET name = ?, locked = 0 WHERE id = ?').run(ZAUBER_ALT_TAB, t.id);
    });
    tx();
  }
}

// --- Vorteile & Nachteile: from the old dynamic tab to the built-in one ---
//
// The old locked tab „Vorteile & Nachteile" held free tables; its four topic
// sections (plus a companion's „Unarten", which become Nachteile) move into
// char_vorteile. Columns map by key or label; every other column and the row
// note go into the entry's notiz as „Label: value" (no data loss). Moved
// sections are deleted in the same transaction. Whatever is left (20+ Perks,
// renamed or self-made sections) stays in the tab, renamed VORTEILE_ALT_TAB and
// unlocked; a tab left without a single row is removed.

const VORTEILE_ALT_TAB = 'Vorteile (alt)';

const VORTEIL_SECTION_ART = new Map<string, VorteilArt>([
  [abNorm('Professionsboni'), 'profession'],
  [abNorm('Vorteile'), 'vorteil'],
  [abNorm('Nachteile'), 'nachteil'],
  [abNorm('Titel / Orden'), 'titel'],
  [abNorm('Titel/Orden'), 'titel'],
  [abNorm('Unarten'), 'nachteil'],
]);
const VORTEIL_NAME_KEYS = new Set(['name', 'bezeichnung']);
const VORTEIL_NAME_LABELS = new Set(['name', 'profession', 'vorteil', 'nachteil', 'titel/orden', 'titel', 'unart'].map(abNorm));
const VORTEIL_TEXT_KEYS = new Set(['beschreibung', 'effekt']);
const VORTEIL_TEXT_LABELS = new Set(['beschreibung', 'effekt', 'wirkung'].map(abNorm));

// One old row as a new entry, or null for an empty row.
function vorteilAusAlterZeile(art: VorteilArt, cols: DynColumn[], row: Record<string, unknown>): VorteilRow | null {
  const cell = (v: unknown): string => (v === undefined || v === null || v === false ? '' : String(v).trim());
  let name = '';
  let wert = '';
  const texte: string[] = [];
  const extras: string[] = [];
  const seen = new Set<string>(['id', NOTIZ_KEY]);
  for (const c of cols) {
    if (c.key === NOTIZ_KEY) continue; // the row note, appended below
    seen.add(c.key);
    const val = cell(row[c.key]);
    if (!val) continue;
    const lbl = abNorm(c.label);
    if (!name && (VORTEIL_NAME_KEYS.has(c.key) || VORTEIL_NAME_LABELS.has(lbl))) name = val;
    else if (!wert && (c.key === 'wert' || lbl === 'wert')) wert = val;
    else if (VORTEIL_TEXT_KEYS.has(c.key) || VORTEIL_TEXT_LABELS.has(lbl)) texte.push(val);
    else extras.push(`${c.label || c.key}: ${val}`);
  }
  // Keys no column names any more (a deleted column) still carry text.
  for (const [k, v] of Object.entries(row)) {
    if (seen.has(k)) continue;
    const val = cell(v);
    if (val && val !== '0') extras.push(`(${k}): ${val}`);
  }
  const alteNotiz = cell(row[NOTIZ_KEY]);
  const notiz = [...extras, alteNotiz].filter(Boolean).join('\n');
  const beschreibung = texte.join('\n');
  if (!name && !wert && !beschreibung && !notiz) return null;
  return normalizeVorteil({ art, name, wert, beschreibung, notiz, boni: [] });
}

// Puts „Vorteile" into a stored tab order where the old tab's key stands
// (before it, if the old tab stays). No stored order: nothing to do.
function vorteileInReiterfolge(charId: number, oldTabId: number, oldTabStays: boolean): void {
  const ord = db.prepare('SELECT keys FROM character_tab_order WHERE character_id = ?').get(charId) as { keys: string } | undefined;
  if (!ord) return;
  let keys: string[] = [];
  try {
    keys = JSON.parse(ord.keys) as string[];
  } catch {
    return;
  }
  if (keys.includes('Vorteile')) return;
  const oldKey = dynTabKey(oldTabId);
  const i = keys.indexOf(oldKey);
  if (i < 0) return; // the client puts a missing key at the end
  keys.splice(i, oldTabStays ? 0 : 1, 'Vorteile');
  db.prepare('UPDATE character_tab_order SET keys = ? WHERE character_id = ?').run(JSON.stringify(keys), charId);
}

export interface VorteileUmzug {
  eintraege: number;
  reiterBleibt: boolean;
}

// Moves one old tab's topic sections into the list of the sheet that owns the
// tab. Runs inside the caller's transaction. For a tab a form follows (linked),
// only that form's own, dormant sections are read; the shared rows belong to
// the base form's tab, which is moved on its own.
function vorteileReiterUmziehen(tabId: number): VorteileUmzug {
  const tab = db.prepare('SELECT character_id AS charId, linked, source_tab_id AS source FROM char_tabs WHERE id = ?').get(tabId) as
    | { charId: number; linked: number; source: number | null }
    | undefined;
  if (!tab) return { eintraege: 0, reiterBleibt: false };
  const sections = db.prepare('SELECT id, name, columns, visible FROM char_sections WHERE tab_id = ? ORDER BY pos, id').all(tabId) as {
    id: number;
    name: string;
    columns: string;
    visible: number;
  }[];
  const rowsOf = db.prepare('SELECT data FROM char_section_rows WHERE section_id = ? ORDER BY pos, id');
  const neu: VorteilRow[] = [];
  let sichtbar = false;
  for (const sec of sections) {
    const art = VORTEIL_SECTION_ART.get(abNorm(sec.name));
    if (!art) continue;
    let cols: DynColumn[] = [];
    try {
      cols = normalizeColumns(JSON.parse(sec.columns || '[]'));
    } catch {
      cols = [];
    }
    for (const r of rowsOf.all(sec.id) as { data: string }[]) {
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(r.data) as Record<string, unknown>;
      } catch {
        data = {};
      }
      const v = vorteilAusAlterZeile(art, cols, data);
      if (v) neu.push(v);
    }
    if (sec.visible) sichtbar = true;
    db.prepare('DELETE FROM char_sections WHERE id = ?').run(sec.id);
  }

  // Appended to the sheet's OWN rows (for a linked form that is its dormant
  // copy), after whatever is there already.
  if (neu.length) {
    const start = (db.prepare('SELECT COALESCE(MAX(pos), -1) + 1 AS p FROM char_vorteile WHERE character_id = ?').get(tab.charId) as { p: number }).p;
    const ins = db.prepare(VORTEIL_INSERT_SQL);
    neu.forEach((r, i) => ins.run(tab.charId, start + i, r.uid, ...vorteilFields(r)));
  }
  if (sichtbar) {
    db.prepare(
      "INSERT INTO character_visibility (character_id, section, visible) VALUES (?, 'vorteile', 1) ON CONFLICT (character_id, section) DO UPDATE SET visible = 1",
    ).run(tab.charId);
  }
  // A followed tab whose base tab was just removed has lost its source (ON
  // DELETE SET NULL) but still marks a form that shared this part.
  const follows = !!tab.linked;
  if (follows) {
    db.prepare("INSERT INTO sheet_domain_mode (character_id, domain, mode) VALUES (?, 'vorteile', 'linked') ON CONFLICT (character_id, domain) DO NOTHING").run(
      tab.charId,
    );
  }

  // What stays: rows of the remaining sections; for a followed tab also the
  // base form's tab, as long as that one still exists.
  const restRows = (
    db
      .prepare('SELECT COUNT(*) AS n FROM char_sections s JOIN char_section_rows r ON r.section_id = s.id WHERE s.tab_id = ?')
      .get(follows ? (tab.source ?? -1) : tabId) as { n: number }
  ).n;
  const ownLeft = ownSectionCount(tabId) > 0;
  const bleibt = restRows > 0 || (follows && ownLeft);
  vorteileInReiterfolge(tab.charId, tabId, bleibt);
  if (bleibt) db.prepare('UPDATE char_tabs SET name = ?, locked = 0 WHERE id = ?').run(VORTEILE_ALT_TAB, tabId);
  else removeTab(tab.charId, tabId);
  return { eintraege: neu.length, reiterBleibt: bleibt };
}

// Old tabs of one sheet (after an import of an older export file, or the
// manual periphery migration). Own tabs first, so a followed tab sees whether
// its base tab is still there.
export function vorteileAltReiterFuer(sheetId: number): number {
  const tabs = db
    .prepare('SELECT id FROM char_tabs WHERE character_id = ? AND name = ? AND locked = 1 ORDER BY linked, id')
    .all(sheetId, VORTEILE_TAB) as { id: number }[];
  let n = 0;
  const tx = db.transaction(() => {
    for (const t of tabs) n += vorteileReiterUmziehen(t.id).eintraege;
  });
  tx();
  return n;
}

// Boot pass over every sheet (characters, forms, companions). Only LOCKED tabs
// of that name: the old tab was a Pflicht-Tab, so a tab a player names that
// way later is left alone. Own tabs before followed ones (see above).
export function vorteileAltReiterNachziehen(): void {
  const tabs = db
    .prepare('SELECT id, character_id AS charId FROM char_tabs WHERE name = ? AND locked = 1 ORDER BY linked, id')
    .all(VORTEILE_TAB) as { id: number; charId: number }[];
  let eintraege = 0;
  for (const t of tabs) {
    const tx = db.transaction(() => vorteileReiterUmziehen(t.id));
    const r = tx();
    eintraege += r.eintraege;
  }
  if (tabs.length) console.log(`Vorteile & Nachteile: ${tabs.length} alte Reiter umgezogen, ${eintraege} Einträge übernommen`);
}

// --- Porträt ---
//
// Liegt seit dem Wiki in helden-assets.db, zusammen mit allen anderen Bildern
// und auf deren wöchentlichem Sicherungstakt. Die alte Tabelle `char_portraits`
// bleibt vorerst als Rückfallebene bestehen; die vier Funktionen hier sind nur
// noch die Naht, hinter der assets/portraits.ts das Ganze abwickelt.

export function hasPortrait(charId: number): boolean {
  return hatPortrait(charId);
}

export function loadPortrait(charId: number, full = false): { mime: string; data: Buffer } | undefined {
  return ladePortrait(charId, full);
}

export function savePortrait(charId: number, mime: string, data: Buffer, full = false): void {
  speicherePortrait(charId, mime, data, full);
}

export function savePortraitOriginal(charId: number, mime: string, data: Buffer): void {
  speicherePortraitOriginal(charId, mime, data);
}

// --- VTT-Marken-Bild ---
//
// Eigenes Bild fürs Brett, getrennt vom Bogen-Porträt oben (siehe TODO.md/
// Konzeptnotizen "VTT token appearance") — dieselbe Naht-Rolle wie bei
// hasPortrait & Co., nur hinter assets/tokenImage.ts statt assets/portraits.ts.

export function hasTokenImage(charId: number): boolean {
  return hatMarkenBild(charId);
}

export function loadTokenImage(charId: number): { mime: string; data: Buffer } | undefined {
  return ladeMarkenBild(charId);
}

export function saveTokenImage(charId: number, mime: string, data: Buffer): void {
  speichereMarkenBild(charId, mime, data);
}

export function deleteTokenImage(charId: number): void {
  loescheMarkenBild(charId);
}

// --- Körper: wounds, scars and marks (shared/src/koerper.ts) ---
//
// One list per sheet (form), never shared with the base form: a new form
// starts with an unmarked body (shapeshifting proposal in the mockup notes).
// Saved incrementally through applyKoerperOps; saveKoerper replaces the whole
// list and is only for a list created from scratch (import).
//
// The wound counters (sidebar, VTT token) are derived from this list. The two
// char_meta columns small_wounds/big_wounds are a CACHE of wundZahlen(),
// written by wundSpaltenSetzen() after every change of the list, so board.ts
// and the VTT keep reading two integers. A counter set from outside the tab
// (VTT, PUT .../wounds) goes through saveWounds, which changes the LIST
// (wundenAngleichen) and then the cache. The boot pass wundenNachziehen()
// repairs a cache that drifted (first upgrade, rollback, restore).

const MAX_KOERPER_OPS = 1000;

export interface Wounds {
  small: number;
  big: number;
}

const KOERPER_COLS = 'uid, art, schwere, zustand, ansicht, teil, u, v, u2, v2, titel, herkunft, notiz';

export function loadKoerper(sheetId: number): KoerperEintrag[] {
  const rows = db
    .prepare(`SELECT id, ${KOERPER_COLS} FROM char_koerper WHERE character_id = ? ORDER BY pos, id`)
    .all(sheetId) as Record<string, unknown>[];
  return rows.map((r) => ({ id: Number(r.id), ...normalizeKoerperEintrag(r) }));
}

const KOERPER_INSERT_SQL = `INSERT INTO char_koerper (character_id, pos, ${KOERPER_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const KOERPER_UPDATE_SQL =
  'UPDATE char_koerper SET pos=?, art=?, schwere=?, zustand=?, ansicht=?, teil=?, u=?, v=?, u2=?, v2=?, titel=?, herkunft=?, notiz=? WHERE id=?';
type KoerperRow = ReturnType<typeof normalizeKoerperEintrag>;
const koerperFields = (r: KoerperRow) =>
  [r.art, r.schwere, r.zustand, r.ansicht, r.teil, r.u, r.v, r.u2, r.v2, r.titel, r.herkunft, r.notiz] as const;

/** Writes the cache columns from the list; returns the counts. Runs in the caller's transaction. */
function wundSpaltenSetzen(sheetId: number): Wounds {
  const z = wundZahlen(loadKoerper(sheetId));
  db.prepare('UPDATE char_meta SET small_wounds = ?, big_wounds = ? WHERE character_id = ?').run(z.small, z.big, sheetId);
  return z;
}

// Whole-list replace: only for a list created from scratch (import).
export function saveKoerper(sheetId: number, raw: unknown): void {
  const rows = (Array.isArray(raw) ? raw.slice(0, MAX_KOERPER_EINTRAEGE) : []).map(normalizeKoerperEintrag);
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM char_koerper WHERE character_id = ?').run(sheetId);
    const ins = db.prepare(KOERPER_INSERT_SQL);
    rows.forEach((r, i) => ins.run(sheetId, i, r.uid, ...koerperFields(r)));
    wundSpaltenSetzen(sheetId);
  });
  tx();
}

/**
 * Applies a batch of KoerperOps to the CURRENT stored list (same model as
 * applyVorteilOps: rows updated in place, ids stable, an entry no op names
 * keeps its stored values) and brings the wound cache in step. Returns
 * whether the wound counts changed, so the caller can refresh open VTT views.
 */
export function applyKoerperOps(sheetId: number, raw: unknown): boolean {
  const ops = (Array.isArray(raw) ? raw.slice(0, MAX_KOERPER_OPS) : []) as Record<string, unknown>[];
  if (ops.length === 0) return false;
  const tx = db.transaction(() => {
    const vorher = loadWounds(sheetId);
    const stored = loadKoerper(sheetId);
    const idByUid = new Map(stored.map((e) => [e.uid, e.id]));
    let list: Record<string, unknown>[] = stored.map((e) => ({ ...e }));

    for (const o of ops) {
      const kind = String(o?.op ?? '');
      if (kind === 'add') {
        const e = (o.eintrag ?? {}) as Record<string, unknown>;
        const uid = String(e.uid ?? '').slice(0, 64) || makeUid();
        const existing = list.find((x) => x.uid === uid);
        if (existing) {
          for (const k of KOERPER_PATCH_KEYS) if (k in e) existing[k] = e[k];
        } else if (list.length < MAX_KOERPER_EINTRAEGE) {
          list.push({ ...e, uid });
        }
      } else if (kind === 'patch') {
        const existing = list.find((x) => x.uid === String(o.uid ?? ''));
        if (!existing) continue; // deleted meanwhile by someone else
        const patch = (o.patch ?? {}) as Record<string, unknown>;
        for (const k of KOERPER_PATCH_KEYS) if (k in patch) existing[k] = patch[k];
      } else if (kind === 'remove') {
        const uid = String(o.uid ?? '');
        list = list.filter((x) => x.uid !== uid);
      } else if (kind === 'reorder') {
        const uids = Array.isArray(o.uids) ? (o.uids as unknown[]).map(String) : [];
        const byUid = new Map(list.map((x) => [String(x.uid), x]));
        const named = uids.map((u) => byUid.get(u)).filter((x): x is Record<string, unknown> => !!x);
        const namedSet = new Set(named);
        list = [...new Set([...named, ...list.filter((x) => !namedSet.has(x))])];
      }
    }

    const rows = list.map(normalizeKoerperEintrag);
    const keep = new Set(rows.map((r) => r.uid));
    const del = db.prepare('DELETE FROM char_koerper WHERE id = ?');
    for (const [uid, id] of idByUid) if (!keep.has(uid)) del.run(id);
    const ins = db.prepare(KOERPER_INSERT_SQL);
    const upd = db.prepare(KOERPER_UPDATE_SQL);
    rows.forEach((r, i) => {
      const id = idByUid.get(r.uid);
      if (id !== undefined) upd.run(i, ...koerperFields(r), id);
      else ins.run(sheetId, i, r.uid, ...koerperFields(r));
    });
    const nachher = wundSpaltenSetzen(sheetId);
    return nachher.small !== vorher.small || nachher.big !== vorher.big;
  });
  return tx();
}

export function loadKoerperform(sheetId: number): KoerperForm {
  const row = db.prepare('SELECT form FROM char_koerperform WHERE character_id = ?').get(sheetId) as { form: string } | undefined;
  return row && isKoerperForm(row.form) ? row.form : STANDARD_KOERPERFORM;
}

export function saveKoerperform(sheetId: number, raw: unknown): KoerperForm {
  const form = isKoerperForm(raw) ? raw : STANDARD_KOERPERFORM;
  db.prepare(
    'INSERT INTO char_koerperform (character_id, form) VALUES (?, ?) ON CONFLICT (character_id) DO UPDATE SET form = excluded.form',
  ).run(sheetId, form);
  return form;
}

/** The cache (char_meta), kept equal to wundZahlen(loadKoerper(sheetId)). */
export function loadWounds(charId: number): Wounds {
  const row = db.prepare('SELECT small_wounds AS small, big_wounds AS big FROM char_meta WHERE character_id = ?').get(charId) as
    | Wounds
    | undefined;
  return row ?? { small: 0, big: 0 };
}

/** Clamped to [0, 20] — a hand-crafted WS message shouldn't be able to plant garbage. Marker (monster) tokens only; a sheet's counters go through saveWounds. */
export function clampWounds(wounds: Wounds): Wounds {
  return {
    small: Math.max(0, Math.min(20, Math.round(wounds.small))),
    big: Math.max(0, Math.min(20, Math.round(wounds.big))),
  };
}

/**
 * Sets a sheet's wound counters from outside the Körper tab (VTT token,
 * PUT .../wounds): the LIST is brought to the counts (wundenAngleichen — more
 * adds wounds without a place, fewer heals the newest, keeping anything with
 * a place or text as a scar), then the cache. Returns the new counts.
 */
export function saveWounds(sheetId: number, wounds: Wounds): Wounds {
  const ziel = {
    small: Math.max(0, Math.min(MAX_WUNDEN, Math.round(Number(wounds.small) || 0))),
    big: Math.max(0, Math.min(MAX_WUNDEN, Math.round(Number(wounds.big) || 0))),
  };
  const tx = db.transaction(() => {
    const list = loadKoerper(sheetId);
    const ops = diffKoerper(list, wundenAngleichen(list, ziel));
    if (ops.length) applyKoerperOps(sheetId, ops);
    return wundSpaltenSetzen(sheetId);
  });
  return tx();
}

/**
 * Boot pass (nachziehen.ts): brings every sheet's cache and list together.
 * Cache higher than the list (first upgrade: the old counters had no
 * entries; or a rollback where old code raised the counter) → the list is
 * brought to the cache's counts, i.e. wounds without a place are added. Cache
 * lower (old code lowered it) → the same, healing the newest as described at
 * saveWounds. Either way the counter a player last saw wins and no entry text
 * is lost. Costs one grouped query when everything already matches.
 */
export function wundenNachziehen(): number {
  const rows = db
    .prepare(
      `SELECT m.character_id AS id, m.small_wounds AS small, m.big_wounds AS big,
              COALESCE(SUM(CASE WHEN k.art = 'wunde' AND k.schwere <> 'schwer' THEN 1 ELSE 0 END), 0) AS ls,
              COALESCE(SUM(CASE WHEN k.art = 'wunde' AND k.schwere = 'schwer' THEN 1 ELSE 0 END), 0) AS lb
         FROM char_meta m LEFT JOIN char_koerper k ON k.character_id = m.character_id
        GROUP BY m.character_id`,
    )
    .all() as { id: number; small: number; big: number; ls: number; lb: number }[];
  let n = 0;
  for (const r of rows) {
    if (r.small === r.ls && r.big === r.lb) continue;
    saveWounds(r.id, { small: r.small, big: r.big });
    n++;
  }
  if (n) console.log(`Wunden: ${n} Bögen zwischen Zähler und Körper-Liste angeglichen`);
  return n;
}

export function deletePortrait(charId: number): void {
  loeschePortrait(charId);
}

// --- Speichern ---

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const str = (v: unknown): string => (v == null ? '' : String(v));

// Vorab-Diff für die Listen-Sektionen (talents/languages/Listen), die sonst
// blind DELETE+INSERT machen. Beide Seiten werden als Werte-Tupel in Spalten-
// reihenfolge normalisiert; sind sie deckungsgleich, wäre der Schreibvorgang ein
// reiner No-Op. Verglichen werden genau die Werte, die geschrieben würden — ein
// Save wird also nie fälschlich übersprungen.
const sameRows = (a: unknown[][], b: unknown[][]): boolean =>
  a.length === b.length && JSON.stringify(a) === JSON.stringify(b);

/** One section as the client holds it: the state a block save is merged into. */
export function loadSection(sheetId: number, section: string): unknown {
  switch (section) {
    case 'bio':
      return loadSingleRow('char_bio', sheetId);
    case 'meta':
      return loadMeta(sheetId);
    case 'attributes':
      return loadAttributesRaw(sheetId);
    case 'baseValues':
      return loadBaseValueInputsRaw(sheetId);
    case 'resources':
      return loadResourcesRaw(sheetId);
    case 'special':
      return loadSpecialResources(sheetId);
    case 'attrExtern':
      return loadExternalAttrPoints(sheetId);
    case 'talents':
      return loadTalents(sheetId);
    case 'languages':
      return loadLanguages(sheetId);
    case 'naturalArmor':
      return loadNaturalArmor(sheetId);
    default:
      return loadList(section, sheetId);
  }
}

export function saveSection(sheetId: number, section: string, data: unknown): void {
  // Teilt die Form diesen Teil mit der Grundform, geht der Schreibzugriff dorthin.
  const domain = sectionDomain(section);
  const charId = domain ? dataOwner(sheetId, domain) : sheetId;
  const tx = db.transaction(() => {
    if (section === 'bio' || section === 'meta') {
      const table = section === 'bio' ? 'char_bio' : 'char_meta';
      const existing = db.prepare(`SELECT * FROM ${table} WHERE character_id = ?`).get(charId) as Record<string, unknown>;
      const body = (data ?? {}) as Record<string, unknown>;
      // Geld-Umbau: geldD/geldS/geldH/geldK/bank sind kein Teil des Meta-Typs mehr
      // (siehe shared/src/types.ts) — die Spalten bleiben als Altbestand in
      // char_meta stehen, dürfen aber nicht länger mitgeschrieben werden (sonst
      // würde ein normales Meta-Speichern sie auf 0 zurücksetzen, weil `body`
      // diese Schlüssel gar nicht mehr enthält).
      const LEGACY_GELD_COLS = new Set(['geldD', 'geldS', 'geldH', 'geldK', 'bank']);
      // The wound counters are a cache of the Körper list (wundSpaltenSetzen)
      // with their own write paths; a meta save carries the client's possibly
      // stale snapshot of them and must not write them back.
      const OWN_ROUTE_COLS = new Set(['small_wounds', 'big_wounds']);
      // Eine weitere Form schreibt die Schicksalspunkte nie (sie gehören zur Grundform).
      const formRow = section === 'meta' && isForm(charId);
      const cols = Object.keys(existing).filter(
        (k) => k !== 'character_id' && !LEGACY_GELD_COLS.has(k) && !OWN_ROUTE_COLS.has(k) && !(formRow && SCHICKSALS_COLS.has(k)),
      );
      const assignments = cols.map((c) => `${c} = ?`).join(', ');
      // rasseId ist die einzige nicht-textuelle char_bio-Spalte (Verweis in
      // races_catalog) — nullbare Ganzzahl statt der sonst üblichen str().
      const values = cols.map((c) => {
        if (c === 'rasseId') {
          const v = body[c];
          return v == null || v === '' ? null : Math.trunc(num(v));
        }
        return section === 'meta' ? num(body[c]) : str(body[c]);
      });
      db.prepare(`UPDATE ${table} SET ${assignments} WHERE character_id = ?`).run(...values, charId);
      return;
    }
    if (section === 'naturalArmor') {
      // Der ganze (kleine) Satz Zonen wird ersetzt: es gibt höchstens 12 Zeilen und nur diesen Bogen.
      const clean = cleanNaturalArmor(data);
      db.prepare('DELETE FROM char_natural_armor WHERE character_id = ?').run(charId);
      const ins = db.prepare('INSERT INTO char_natural_armor (character_id, zone, rs) VALUES (?, ?, ?)');
      for (const [zone, rs] of Object.entries(clean)) ins.run(charId, zone, rs);
      return;
    }
    if (section === 'attributes') {
      const body = (data ?? {}) as Record<string, { akt?: unknown; mod?: unknown }>;
      const stmt = db.prepare('UPDATE char_attributes SET akt = ?, mod = ? WHERE character_id = ? AND attr = ?');
      for (const code of ATTR_ROW_CODES) {
        const v = body[code];
        if (v) stmt.run(num(v.akt), num(v.mod), charId, code);
      }
      return;
    }
    if (section === 'baseValues') {
      const body = (data ?? {}) as {
        mods?: Record<string, unknown>;
        gsBase?: unknown;
        resilienzBase?: unknown;
        mrBase?: unknown;
        akBase?: unknown;
      };
      const stmt = db.prepare('UPDATE char_base_values SET mod = ?, base = ? WHERE character_id = ? AND key = ?');
      for (const key of BASE_VALUE_KEYS) {
        const base =
          key === 'gs' ? num(body.gsBase)
          : key === 'resilienz' ? num(body.resilienzBase)
          : key === 'mr' ? num(body.mrBase)
          : key === 'artefaktkontrolle' ? num(body.akBase)
          : 0;
        stmt.run(num(body.mods?.[key]), base, charId, key);
      }
      return;
    }
    if (section === 'resources') {
      const body = (data ?? {}) as Record<string, Record<string, unknown>>;
      const stmt = db.prepare(
        'UPDATE char_resources SET permanent = ?, kauf = ?, aktuell = ?, besonderes = ?, raceBase = ? WHERE character_id = ? AND key = ?',
      );
      for (const key of RESOURCE_KEYS) {
        const v = body[key];
        if (!v) continue;
        const input: ResourceInput = {
          permanent: num(v.permanent),
          kauf: num(v.kauf),
          aktuell: num(v.aktuell),
          besonderes: str(v.besonderes),
          // Nicht vom Client editierbar (kommt aus der Rassen-Auswahl) — trotzdem
          // aus dem Body übernommen statt verworfen, sonst würde jedes Speichern
          // den Rassenbonus wieder auf 0 zurücksetzen.
          raceBase: num(v.raceBase),
        };
        // Aktuell wird NICHT gekappt, weder nach oben noch nach unten — ein
        // Vorrat darf bewusst über sein Maximum steigen (Überladung, siehe
        // AktuellFeld.tsx) und ins Minus fallen. Ein Server-seitiges Kappen
        // nach oben widersprach dieser Absicht: der Wert kam bei jedem
        // Speichern (auch dem automatischen bei jeder Änderung) auf das
        // Maximum zurückgestutzt, was nach einem Neuladen wie ein Reset wirkte.
        stmt.run(input.permanent, input.kauf, input.aktuell, input.besonderes, input.raceBase, charId, key);
      }
      return;
    }
    if (section === 'special') {
      // Spezialenergien: frei benannte Liste. Wie Talente/Sprachen per
      // Delete+Insert mit No-op-Wächter gespeichert. Namenlose Zeilen fallen
      // raus (leere „+ Zeile"-Reste), Name/Anzahl werden gekappt. Aktuell darf
      // — wie bei den festen Energien — bewusst über dem Maximum liegen
      // (Überladung), deshalb hier KEINE Deckelung nach oben.
      const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
      const next = rows
        .map(
          (r) =>
            [
              r.catalogId == null ? null : Number(r.catalogId),
              str(r.name).slice(0, MAX_SPECIAL_RESOURCE_NAME),
              num(r.max),
              num(r.bonus),
              num(r.aktuell),
            ] as [number | null, string, number, number, number],
        )
        .filter(([, name]) => name.trim() !== '')
        .slice(0, MAX_SPECIAL_RESOURCES);
      const cur = (db
        .prepare('SELECT catalog_id AS catalogId, name, max, bonus, aktuell FROM char_special_resources WHERE character_id = ? ORDER BY pos, id')
        .all(charId) as Record<string, unknown>[])
        .map((r) => [r.catalogId, r.name, r.max, r.bonus, r.aktuell]);
      if (sameRows(cur, next)) return;
      db.prepare('DELETE FROM char_special_resources WHERE character_id = ?').run(charId);
      const stmt = db.prepare(
        'INSERT INTO char_special_resources (character_id, pos, catalog_id, name, max, bonus, aktuell) VALUES (?, ?, ?, ?, ?, ?, ?)',
      );
      next.forEach((values, i) => stmt.run(charId, i, ...values));
      return;
    }
    if (section === 'attrExtern') {
      // Externe Attributspunkte: gleiches Muster wie Spezialenergien
      // (Delete+Insert, No-op-Wächter). Quellenlose Zeilen fallen raus.
      const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
      const next = rows
        .map((r) => [str(r.quelle).slice(0, MAX_EXTERNAL_ATTR_POINT_NAME), num(r.punkte)] as [string, number])
        .filter(([quelle]) => quelle.trim() !== '')
        .slice(0, MAX_EXTERNAL_ATTR_POINTS);
      const cur = (db
        .prepare('SELECT quelle, punkte FROM char_attr_extern WHERE character_id = ? ORDER BY pos, id')
        .all(charId) as Record<string, unknown>[])
        .map((r) => [r.quelle, r.punkte]);
      if (sameRows(cur, next)) return;
      db.prepare('DELETE FROM char_attr_extern WHERE character_id = ?').run(charId);
      const stmt = db.prepare('INSERT INTO char_attr_extern (character_id, pos, quelle, punkte) VALUES (?, ?, ?, ?)');
      next.forEach((values, i) => stmt.run(charId, i, ...values));
      return;
    }
    if (section === 'talents') {
      const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
      // TaW ist bei 100 gedeckelt (Meisterschaft). Oberfläche kappt bereits beim
      // Eintippen; hier nochmal, weil die API auch direkt erreichbar ist.
      const next = rows.map((r) => [
        num(r.talentId), Math.min(100, num(r.taw)), num(r.at), num(r.pa), num(r.bl),
        str(r.billiger), str(r.spezialisierung), str(r.waffenmeister), str(r.berufsbonus), str(r.notiz),
        r.favorit ? 1 : 0,
      ]);
      const cur = (db
        .prepare('SELECT talent_id, taw, at, pa, bl, billiger, spezialisierung, waffenmeister, berufsbonus, notiz, favorit FROM char_talents WHERE character_id = ? ORDER BY rowid')
        .all(charId) as Record<string, unknown>[])
        .map((r) => [r.talent_id, r.taw, r.at, r.pa, r.bl, r.billiger, r.spezialisierung, r.waffenmeister, r.berufsbonus, r.notiz, r.favorit]);
      if (sameRows(cur, next)) return;
      db.prepare('DELETE FROM char_talents WHERE character_id = ?').run(charId);
      const stmt = db.prepare(
        `INSERT INTO char_talents (character_id, talent_id, taw, at, pa, bl, billiger, spezialisierung, waffenmeister, berufsbonus, notiz, favorit)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const v of next) stmt.run(charId, ...v);
      return;
    }
    if (section === 'languages') {
      const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
      const next = rows.map((r) => [num(r.languageId), num(r.taw), r.muttersprache ? 1 : 0]);
      const cur = (db
        .prepare('SELECT language_id, taw, muttersprache FROM char_languages WHERE character_id = ? ORDER BY rowid')
        .all(charId) as Record<string, unknown>[])
        .map((r) => [r.language_id, r.taw, r.muttersprache]);
      if (sameRows(cur, next)) return;
      db.prepare('DELETE FROM char_languages WHERE character_id = ?').run(charId);
      const stmt = db.prepare('INSERT INTO char_languages (character_id, language_id, taw, muttersprache) VALUES (?, ?, ?, ?)');
      for (const v of next) stmt.run(charId, ...v);
      return;
    }
    const def = listSectionById(section);
    if (!def) throw new Error(`Unbekannte Sektion: ${section}`);
    const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
    const cols = def.columns.map((c) => c.key);
    const next = rows.map((r) =>
      def.columns.map((c) => (c.type === 'number' ? num(r[c.key]) : c.type === 'bool' ? (r[c.key] ? 1 : 0) : str(r[c.key]))),
    );
    const cur = (db.prepare(`SELECT ${cols.join(', ')} FROM sec_${section} WHERE character_id = ? ORDER BY pos, id`).all(charId) as Record<string, unknown>[])
      .map((r) => cols.map((k) => r[k]));
    if (sameRows(cur, next)) return;
    ersetzeZeilen(
      `sec_${section}`,
      { character_id: charId },
      next.map((values, i) => ({ id: rows[i].id, werte: Object.fromEntries(cols.map((k, j) => [k, values[j]])) })),
    );
  });
  tx();
}

export function saveVisibility(charId: number, data: Record<string, unknown>): void {
  const stmt = db.prepare(
    'INSERT INTO character_visibility (character_id, section, visible) VALUES (?, ?, ?) ON CONFLICT (character_id, section) DO UPDATE SET visible = excluded.visible',
  );
  const tx = db.transaction(() => {
    for (const s of VISIBILITY_SECTIONS) if (s in data) stmt.run(charId, s, data[s] ? 1 : 0);
  });
  tx();
}

// Legt aus einer exportierten Charakter-Datei einen neuen Charakter an. Alles
// läuft in einer Transaktion: schlägt ein Teil fehl, entsteht kein halber
// Charakter. Die festen Sektionen gehen durch saveSection (validiert/kappt
// bereits), die dynamischen Tabs werden 1:1 nachgebaut. Standard-Tabs werden
// bewusst NICHT angelegt — die Tabs kommen vollständig aus der Datei.
export function importFullCharacter(
  name: string,
  ownerUserId: number,
  groupId: number,
  data: ReturnType<typeof loadFullCharacter>,
): number {
  const tx = db.transaction(() => {
    const r = db.prepare('INSERT INTO characters (name, owner_user_id, group_id) VALUES (?, ?, ?)').run(name, ownerUserId, groupId);
    const charId = Number(r.lastInsertRowid);
    initCharacterRows(charId);
    writeSheetData(charId, data, true);
    return charId;
  });
  return tx();
}

// Schreibt den Inhalt einer exportierten Datei in eine frisch angelegte
// characters-Zeile (muss initCharacterRows schon hinter sich haben). Läuft in
// der Transaktion des Aufrufers. `includeIdentity` = false für eine weitere
// Form (character_forms): Gegenstände, Kategorien, Ausrüstungs-Sets und Geld
// gehören zum Charakter, nicht zum Bogen, und werden dort NICHT noch einmal
// angelegt.
// `data` darf unvollständig sein (Phase 2: nur die gewählten Teile). `preTabIdMap` (alter→neuer Reiter) nennt
// Reiter, die der Aufrufer schon angelegt hat (verknüpfte), damit die Reiter-Reihenfolge sie mitnimmt.
// Gibt die Zuordnung alter→neuer Reiter zurück.
export function writeSheetData(
  charId: number,
  data: Partial<ReturnType<typeof loadFullCharacter>>,
  includeIdentity: boolean,
  preTabIdMap?: ReadonlyMap<number, number>,
): Map<number, number> {
  {
    if (data.bio) saveSection(charId, 'bio', data.bio);
    if (data.meta) saveSection(charId, 'meta', data.meta);
    if (data.naturalArmor) saveSection(charId, 'naturalArmor', data.naturalArmor);
    if (data.attributes) saveSection(charId, 'attributes', data.attributes);
    if (data.baseValues) saveSection(charId, 'baseValues', data.baseValues);
    if (data.resources) saveSection(charId, 'resources', data.resources);
    if (data.special) saveSection(charId, 'special', data.special);
    if (data.attrExtern) saveSection(charId, 'attrExtern', data.attrExtern);
    if (data.talents) saveSection(charId, 'talents', data.talents);
    if (data.languages) saveSection(charId, 'languages', data.languages);
    for (const [sid, rows] of Object.entries(data.lists ?? {})) {
      if (listSectionById(sid)) saveSection(charId, sid, rows);
    }

    // Gegenstände (Cluster 5) laufen NICHT über saveSection — char_items ist
    // ein eigenes Modell mit stabilen uids (siehe applyItemOps oben). Ein
    // frischer Import-Charakter hat noch keine Zeilen, also ist ein Batch aus
    // lauter 'add'-Ops unbedenklich: jede trägt ihr Item MIT Boni und Waffen-
    // Stat-Zeilen in einem Rutsch ein und behält die ursprüngliche uid, auf
    // die equipmentPresets unten per itemUid verweisen. In MAX_ITEM_OPS-
    // großen Häppchen, falls ein Charakter mehr Gegenstände hat als ein
    // einzelner Batch fasst.
    if (includeIdentity && Array.isArray(data.items) && data.items.length) {
      const ops = data.items.map((item) => ({ op: 'add' as const, item }));
      for (let i = 0; i < ops.length; i += MAX_ITEM_OPS) {
        applyItemOpsForOwner('character', charId, ops.slice(i, i + MAX_ITEM_OPS), true);
      }
    }
    if (includeIdentity && data.itemCategories) saveItemCategories(charId, data.itemCategories);
    if (includeIdentity && data.equipmentPresets) saveEquipmentPresets(charId, data.equipmentPresets);
    if (data.abilities) saveAbilities(charId, data.abilities);
    if (data.abilityLists) {
      manageAbilityList(charId, 'element', { order: data.abilityLists.element ?? [] });
      manageAbilityList(charId, 'kategorie', { order: data.abilityLists.kategorie ?? [] });
    }
    if (data.vorteile) saveVorteile(charId, data.vorteile);
    if (includeIdentity && data.pouches) savePouches(charId, data.pouches);
    if (data.koerperform) saveKoerperform(charId, data.koerperform);
    // The Körper list carries the wounds. An export from before the tab has
    // only the two counters in meta (which saveSection no longer writes):
    // they become wounds without a place.
    if (Array.isArray(data.koerper)) saveKoerper(charId, data.koerper);
    else if (data.meta) {
      const m = data.meta as Record<string, unknown>;
      if (Number(m.small_wounds) > 0 || Number(m.big_wounds) > 0) {
        saveWounds(charId, { small: Number(m.small_wounds) || 0, big: Number(m.big_wounds) || 0 });
      }
    }

    // Beim Import bekommen die Reiter neue IDs. Die Zuordnung alt→neu wird
    // mitgeschrieben, damit die gespeicherte Reihenfolge (die Reiter über ihre
    // ID benennt) den Import übersteht.
    const tabIdMap = new Map<number, number>(preTabIdMap ?? []);
    for (const tab of data.tabs ?? []) {
      const tabId = createTab(charId, str(tab.name), !!tab.locked);
      if (typeof tab.id === 'number') tabIdMap.set(tab.id, tabId);
      for (const section of tab.sections ?? []) {
        const secId = createDynSection(charId, tabId, str(section.name), section.type, normalizeColumns(section.columns));
        if (Array.isArray(section.rows) && section.rows.length) saveDynRows(secId, section.rows);
        if (section.visible) updateDynSection(secId, { visible: true });
      }
    }

    if (data.visibility) saveVisibility(charId, data.visibility as Record<string, unknown>);

    // Spaltenbreiten aus der Datei übernehmen, damit ein importierter Charakter
    // genauso aussieht wie der exportierte. Ältere Dateien haben das Feld nicht.
    for (const [key, widths] of Object.entries(data.tableWidths ?? {})) {
      if (key.length > MAX_TABLE_KEY) continue;
      const clean = normalizeWidths((Array.isArray(widths) ? widths : []).slice(0, MAX_TABLE_COLUMNS));
      if (clean.length) saveTableWidths(charId, key, clean);
    }

    // Reiter-Reihenfolge übernehmen, mit den neuen IDs. Ein Schlüssel, dessen
    // Reiter nicht mitkam, fällt weg — der Client würde ihn ohnehin ignorieren.
    const order = normalizeTabOrder(Array.isArray(data.tabOrder) ? data.tabOrder : [])
      .map((key) => {
        const oldId = dynTabId(key);
        if (oldId === null) return key;
        const newId = tabIdMap.get(oldId);
        return newId === undefined ? '' : dynTabKey(newId);
      })
      .filter((key) => key !== '');
    if (order.length) saveTabOrder(charId, order);

    // An export from before the built-in Vorteile tab brings the old dynamic
    // one: move it right away, like the boot pass does for existing sheets.
    // After the tab order, so „Vorteile" takes the old tab's place in it.
    if (!data.vorteile) vorteileAltReiterFuer(charId);
    return tabIdMap;
  }
}

// --- Zusammenfassung für Gruppenmitglieder (serverseitig berechnet) ---

interface CatalogTalent {
  id: number;
  kategorie: string;
  gruppe: string;
  name: string;
  probe: string;
  ableiten: string;
}

// `identityId` ist die Identität; die Zusammenfassung zeigt immer den AKTIVEN Bogen.
export function buildSummary(identityId: number) {
  const charId = activeSheetId(identityId);
  const visibility = loadVisibility(charId);
  const stats = loadStats(charId);
  const { attrs: attributes, resources } = stats;
  const baseValues = computeBaseValues(attributes, stats.baseInputs);
  const bio = loadSingleRow('char_bio', charId);
  const meta = loadSingleRow('char_meta', charId) as { filterBonusMax?: number; gefiltert?: number };
  const lists = loadAllLists(charId);

  const sections: Record<string, unknown> = {};

  if (visibility.attribute) {
    sections.attribute = ATTR_ROW_CODES.map((code) => ({
      code,
      label: ATTR_LABELS[code],
      max: attributes[code].akt + attributes[code].mod,
    }));
  }
  if (visibility.basiswerte) {
    sections.basiswerte = BASE_VALUE_KEYS.map((key) => ({
      key,
      label: BASE_VALUE_LABELS[key].label,
      ergebnis: baseValues[key].ergebnis,
    }));
  }
  if (visibility.ressourcen) {
    sections.ressourcen = RESOURCE_KEYS.map((key) => {
      const r = computeResource(attributes, key, resources[key]);
      const ergebnis =
        key === 'ase' ? applyFilterBonus(r.ergebnis, meta.filterBonusMax ?? 0, meta.gefiltert ?? 0) : r.ergebnis;
      return {
        key,
        label: RESOURCE_LABELS[key].label,
        aktuell: resources[key].aktuell,
        ergebnis,
      };
    });
  }
  if (visibility.talente) {
    const catalog = db.prepare('SELECT * FROM talents_catalog').all() as CatalogTalent[];
    const byId = new Map(catalog.map((c) => [c.id, c]));
    sections.talente = stats.talente
      // Auch ein Talent zeigen, das nur über einen Item-„Probe"-Bonus wirkt
      // (siehe talentProbeBonus) — sonst würde eine an sich ungelernte Fähigkeit,
      // die ein Gegenstand trotzdem würfelbar erleichtert, in der Übersicht
      // spurlos verschwinden, obwohl der Bogen selbst die Zahl längst zeigt.
      .filter((t) => t.taw !== 0 || t.at !== 0 || t.pa !== 0 || t.bl !== 0 || talentProbeBonus(t.talentId, stats.boni) !== 0)
      .map((t) => {
        const cat = byId.get(t.talentId);
        const probe = cat?.probe ? (cat.probe.split('/') as AttrCode[]) : null;
        return {
          name: cat?.name ?? '?',
          kategorie: cat?.kategorie ?? '',
          probe: cat?.probe ?? '',
          taw: t.taw,
          probeZahl:
            probe && probe.length === 3
              ? talentProbeZahl(attributes, probe as [AttrCode, AttrCode, AttrCode], t.taw) + talentProbeBonus(t.talentId, stats.boni)
              : null,
          spezialisierung: t.spezialisierung,
        };
      });
  }
  if (visibility.waffen) {
    const talents = new Map(stats.talente.map((t) => [t.talentId, t]));
    const base = { at: baseValues.at.ergebnis, pa: baseValues.pa.ergebnis, bl: baseValues.bl.ergebnis };
    sections.waffen = {
      nah: lists.waffenNah.map((w) => {
        const talent = talents.get(Number(w.talentId));
        const split = { at: talent?.at ?? 0, pa: talent?.pa ?? 0, bl: talent?.bl ?? 0 };
        const probes = weaponProbes({ at: Number(w.at), pa: Number(w.pa), bl: Number(w.bl) }, base, split);
        return { ...w, probes };
      }),
      fern: lists.waffenFern,
      waffenlos: lists.waffenlos,
    };
  }
  if (visibility.sprachen) {
    const catalog = db.prepare('SELECT * FROM languages_catalog').all() as { id: number; kind: string; name: string; familie: string }[];
    const byId = new Map(catalog.map((c) => [c.id, c]));
    sections.sprachen = loadLanguages(charId)
      .filter((l) => l.taw !== 0 || l.muttersprache)
      .map((l) => ({ ...byId.get(l.languageId), taw: l.taw, muttersprache: l.muttersprache }));
  }

  if (visibility.vorteile) sections.vorteile = loadVorteile(charId);

  // Sichtbar geschaltete generische Sektionen (Probe-Spalten rechnet der Client)
  const dynSections = loadDynSections(charId).filter((s) => s.visible);

  return { bio, sections, dynSections, attributes, visibility, portrait: hasPortrait(charId) };
}

// Spielleiter-Übersicht einer Gruppe: je Charakter die wichtigsten Kennwerte für
// die chip-basierte Kartenansicht. Anders als buildSummary ignoriert das die
// Sichtbarkeits-Einstellungen — der Spielleiter sieht immer alles (die Route
// dahinter ist requireGm). Der Client besitzt Kurz-Labels und Färbung.
// Ein Charakter gehört zu dieser Gruppe entweder fest (characters.group_id,
// exklusiv) oder additiv über eine Event-Gruppen-Mitgliedschaft
// (temp_group_members) — dieselbe Übersicht bedient deshalb beide
// Gruppenarten mit EINER Abfrage: für eine feste Gruppe trägt kein Charakter
// je einen temp_group_members-Eintrag mit dieser id, für eine Event-Gruppe
// zeigt umgekehrt kein group_id je auf sie. Die UNION ist also nie doppelt
// befüllt, ohne dass hier bekannt sein muss, welche Art von Gruppe das ist.
export function buildGroupOverview(groupId: number) {
  const chars = db
    .prepare(
      `SELECT c.id, c.name AS name, c.owner_user_id AS ownerUserId, u.display_name AS ownerName
       FROM characters c JOIN users u ON u.id = c.owner_user_id WHERE c.group_id = ?
       UNION
       SELECT c.id, c.name AS name, c.owner_user_id AS ownerUserId, u.display_name AS ownerName
       FROM characters c
       JOIN users u ON u.id = c.owner_user_id
       JOIN temp_group_members tgm ON tgm.character_id = c.id
       WHERE tgm.temp_group_id = ?
       ORDER BY name`,
    )
    .all(groupId, groupId) as OverviewRow[];
  // Companions (docs/concepts/companions.md) are no group members, but the GM
  // plays them here: each right after its owner, then those handed to the GM
  // that last played in this group.
  const companionSql = `SELECT c.id, c.name AS name, c.owner_user_id AS ownerUserId, u.display_name AS ownerName,
       cc.owner_id AS companionOwnerId, COALESCE(o.name, '') AS companionOwnerName, cc.rolls_by AS rollsBy
     FROM character_companions cc
     JOIN characters c ON c.id = cc.companion_id
     JOIN users u ON u.id = c.owner_user_id
     LEFT JOIN characters o ON o.id = cc.owner_id`;
  const companionsOf = db.prepare(`${companionSql} WHERE cc.owner_id = ? ORDER BY cc.position, c.id`);
  const toRow = (r: CompanionOverviewSql): OverviewRow => ({
    id: r.id,
    name: r.name,
    ownerUserId: r.ownerUserId,
    ownerName: r.ownerName,
    companion: { ownerId: r.companionOwnerId, ownerName: r.companionOwnerName, rollsBy: r.rollsBy },
  });
  const withCompanions = chars.flatMap((c) => [c, ...(companionsOf.all(c.id) as CompanionOverviewSql[]).map(toRow)]);
  const orphans = (db.prepare(`${companionSql} WHERE cc.owner_id IS NULL AND cc.group_id = ? ORDER BY c.name`).all(groupId) as CompanionOverviewSql[]).map(
    toRow,
  );
  return overviewForChars([...withCompanions, ...orphans]);
}

interface OverviewRow {
  id: number;
  name: string;
  ownerUserId: number;
  ownerName: string;
  companion?: { ownerId: number | null; ownerName: string; rollsBy: string };
}
interface CompanionOverviewSql {
  id: number;
  name: string;
  ownerUserId: number;
  ownerName: string;
  companionOwnerId: number | null;
  companionOwnerName: string;
  rollsBy: string;
}

function overviewForChars(chars: OverviewRow[]) {
  return chars.map((c) => {
    // c.id ist die Identität; angezeigt wird der aktive Bogen. Schicksalspunkte
    // gehören zum Charakter und kommen immer aus der Grundform.
    const sheet = activeSheetId(c.id);
    const stats = loadStats(sheet);
    const { attrs: attributes, resources } = stats;
    const baseValues = computeBaseValues(attributes, stats.baseInputs);
    const baseMeta = loadSingleRow('char_meta', c.id) as { schicksalspunkteAktuell?: number; schicksalspunkteMax?: number };
    const meta = {
      ...(loadSingleRow('char_meta', sheet) as Record<string, unknown>),
      schicksalspunkteAktuell: baseMeta.schicksalspunkteAktuell,
      schicksalspunkteMax: baseMeta.schicksalspunkteMax,
    } as {
      ap?: number;
      psycheAkt?: number;
      psycheBase?: number;
      schicksalspunkteAktuell?: number;
      schicksalspunkteMax?: number;
      filterBonusMax?: number;
      gefiltert?: number;
    };

    // Vitale Pools als Chips „aktuell/max". AsE nur, wenn der Charakter sie
    // überhaupt nutzt: solange es kein „hat ASP"-Flag gibt (siehe TODO
    // Spezialenergien), gilt als Näherung „irgendein AsE-Feld ist gesetzt". So
    // verschwindet die Spalte bei reinen Nicht-Zauberern, ohne einem
    // erschöpften Magier den Chip wegzunehmen.
    const vitals: { key: string; aktuell: number; max: number }[] = [];
    for (const key of RESOURCE_KEYS) {
      const inp = resources[key];
      if (key === 'ase' && !(inp.aktuell || inp.permanent || inp.kauf)) continue;
      const r = computeResource(attributes, key, inp);
      const max = key === 'ase' ? applyFilterBonus(r.ergebnis, meta.filterBonusMax ?? 0, meta.gefiltert ?? 0) : r.ergebnis;
      vitals.push({ key, aktuell: inp.aktuell, max });
    }
    // Psyche ist kein echter Vorrat; Max aus Rassenwert +
    // Bonus + MU-Anteil — dieselbe Formel wie im Heldenbrief.
    vitals.push({
      key: 'psyche',
      aktuell: meta.psycheAkt ?? 0,
      max: psycheMax(attributes, meta.psycheBase ?? 0, stats.psycheBonus),
    });
    // Spezialenergien reihen sich als weitere Vital-Chips ein — der Schlüssel ist
    // der frei gewählte Name (dient zugleich als Chip-Beschriftung). Kein eigener
    // Chip-Typ nötig: sie färben wie die anderen (Überladung), zeigen aktuell/max.
    // stats.special trägt bereits das LIVE-Maximum (Formel + Bonus) statt des
    // gespeicherten Snapshots — vorher zeigte diese Übersicht bei Formel-
    // Energien einen veralteten Wert (siehe loadStats/spezialenergieMax).
    for (const sr of stats.special) {
      vitals.push({ key: sr.name, aktuell: sr.aktuell, max: sr.max });
    }
    // Schicksalspunkte: erlauben eine komplette Probe neu zu würfeln, wenn die
    // Spielleitung zustimmt (siehe DicePanel — Spieler verwalten sie dort selbst).
    // Chip hier ist reine Anzeige, damit die Übersicht den Stand jedes Charakters
    // zeigt, ohne dessen Bogen zu öffnen. Companions have none.
    if (!c.companion) {
      vitals.push({
        key: 'schicksalspunkte',
        aktuell: meta.schicksalspunkteAktuell ?? 0,
        max: meta.schicksalspunkteMax ?? 0,
      });
    }

    return {
      id: c.id,
      name: displayName(c.name, c.id),
      // Für „Probe anfordern" auf der Übersicht: die Anfrage geht an den Besitzer.
      ownerUserId: c.ownerUserId,
      ownerName: c.ownerName,
      ...(c.companion ? { companion: c.companion } : {}),
      // Abgeleitet wie auf dem Bogen (Heldenbrief), nicht aus der gespeicherten
      // Spalte stufe, die nichts mehr beschreibt.
      stufe: levelForAp(Number(meta.ap) || 0),
      portrait: hasPortrait(sheet),
      vitals,
      thresholds: { wund: baseValues.wundschwelle.ergebnis, tod: baseValues.todesschwelle.ergebnis },
      attributes: ATTR_CODES.map((code) => ({ code, value: attributes[code].akt + attributes[code].mod })),
      // Nur AUSGEBILDETE Talente (TaW ≠ 0), je Talent-ID auf den TaW verdichtet.
      // Der Katalog (Namen) reist getrennt mit, damit die GM-Abfrage jeden Namen
      // vorschlagen kann — auch einen, den in der Gruppe niemand kann.
      talents: loadTalents(sheet)
        .filter((t) => t.taw !== 0)
        .map((t) => ({ id: t.talentId, taw: t.taw })),
      tags: db
        .prepare(
          `SELECT t.id, t.name FROM char_tags ct JOIN tags_catalog t ON t.id = ct.tag_id
           WHERE ct.character_id = ? ORDER BY t.sort, t.name`,
        )
        .all(c.id) as { id: number; name: string }[],
      gmNotiz: (db.prepare('SELECT notiz FROM char_gm_notes WHERE character_id = ?').get(c.id) as { notiz: string } | undefined)
        ?.notiz ?? '',
    };
  });
}

// Katalog-Namen für die GM-Talentabfrage (Autovervollständigung). Global, also
// einmal pro Übersicht mitgeliefert, nicht pro Charakter.
export function talentCatalogList() {
  return db
    .prepare('SELECT id, name, gruppe FROM talents_catalog ORDER BY name')
    .all() as { id: number; name: string; gruppe: string }[];
}

// Merkmale-Katalog für die GM-Übersicht (Zuweis-Auswahl je Karte).
export function tagCatalogList() {
  return db.prepare('SELECT id, name FROM tags_catalog ORDER BY sort, name').all() as { id: number; name: string }[];
}

// Merkmal-Zuweisung und GM-Notiz sind bewusst NICHT über den normalen
// section-save-Weg (dort hat der Charakterbesitzer 'edit') — eigene,
// requireGm-geschützte Schreiboperationen (siehe routes.ts).
export function addCharTag(charId: number, tagId: number) {
  db.prepare('INSERT OR IGNORE INTO char_tags (character_id, tag_id) VALUES (?, ?)').run(charId, tagId);
}

export function removeCharTag(charId: number, tagId: number) {
  db.prepare('DELETE FROM char_tags WHERE character_id = ? AND tag_id = ?').run(charId, tagId);
}

export function setGmNotiz(charId: number, notiz: string) {
  db.prepare(
    `INSERT INTO char_gm_notes (character_id, notiz) VALUES (?, ?)
     ON CONFLICT(character_id) DO UPDATE SET notiz = excluded.notiz`,
  ).run(charId, notiz);
}
