// Charakterbogen-Datenschicht: laden, Katalog, entprelltes Speichern,
// Würfel-Kontexte. Extrahiert aus pages/Character.tsx, damit ein zweiter
// Ort (die geplante virtuelle Tischplatte) dieselbe Seitenleiste mit
// derselben Lade-/Speicherlogik einbinden kann, ohne die Pool-Rechnung,
// den AktuellFeld-Speicherpfad und die Attribut-Würfe ein zweites Mal zu
// bauen. Seiten-Belange (Reiterleiste, Reihenfolge, Druckmodus, „Ansehen
// als"-Auswahl, Namensbearbeitung, Tabellenbreiten, Scroll-Erinnerung)
// bleiben bewusst in pages/Character.tsx — das hier ist nur der Datenteil.
import { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import type { Attributes, BaseValueInputs, CharLanguage, CharTalent, ExternalAttrPoint, Resources, SpecialResource } from '@shared/types';
import type { DynTab } from '@shared/dynamicSections';
import type { SheetDomain } from '@shared/sheetDomains';
import type { CompanionOf, CompanionSummary } from '@shared/companions';
import type { Item, NaturalArmor, StatBoni } from '@shared/items';
import type { EquipmentPreset } from '@shared/equipmentPresets';
import type { Ability } from '@shared/abilities';
import { diffAbilities } from '@shared/abilities';
import type { Vorteil } from '@shared/vorteile';
import { bogenBoni, diffVorteile } from '@shared/vorteile';
import type { KoerperEintrag, KoerperForm } from '@shared/koerper';
import { diffKoerper } from '@shared/koerper';
import type { CoinPouch, CurrencySystem } from '@shared/currency';
import { apiGet, apiPut } from '../api';
import { useAuth, useThemeControls } from '../App';
import { statusText, useGeteilt, type Teil } from '../live/useGeteilt';
import type { SpeicherStatus } from '@shared/geteilterStand';
import { useKataloge } from '../live/kataloge';
import { blockSenden, itemsSenden, opsSenden, sektionsSpeicher, verschiebeItem, type SektionsSpeicher } from '../live/teile';
import { useDicePanel } from './dice/DicePanelProvider';
import type { MoveTarget, ZielCharakter } from './itemDialogs';
import type { Row } from './inputs';

export interface FullData {
  // Fast alle Bio-Felder sind Freitext; rasseId ist die einzige Zahl (Verweis
  // in races_catalog, null = keine Rasse gewählt).
  bio: Record<string, string> & { rasseId: number | null };
  meta: Record<string, number>;
  attributes: Attributes;
  baseValues: BaseValueInputs;
  resources: Resources;
  // Spezialenergien (light): frei benannte Vorräte, vom Spieler selbst gepflegt.
  // Eigene Liste, damit die festen Energie-Spalten sie nicht verformen.
  special: SpecialResource[];
  // Externe Attributspunkte: nur in Einstellungen editiert (eigene Route),
  // hier rein lesend für die Ungenutzt-Berechnung im Heldenbrief.
  attrExtern: ExternalAttrPoint[];
  talents: CharTalent[];
  languages: CharLanguage[];
  lists: Record<string, Row[]>;
  tabs: DynTab[];
  visibility: Record<string, boolean>;
  // Natürlicher Rüstungsschutz je Körperzone, pro Bogen (Form). Speichert über /section/naturalArmor.
  naturalArmor: NaturalArmor;
  // Spaltenbreiten der fest eingebauten Tabellen, je Tabellen-Schlüssel in
  // Prozent. Die selbst angelegten Tabellen führen ihre Breiten dagegen in der
  // Spaltendefinition mit (DynColumn.width).
  tableWidths: Record<string, number[]>;
  // Selbst gewählte Reihenfolge der Reiter als Liste von Schlüsseln. Leer =
  // Voreinstellung; unbekannte Schlüssel werden beim Anzeigen aussortiert.
  tabOrder: string[];
  portrait: boolean;
  // Einheitliches Gegenstands-Modell (Cluster 5): eine Liste plus die selbst
  // verwalteten Kategorien. Speichert über eigene Routen, nicht /section/:s.
  items: Item[];
  itemCategories: string[];
  // Ausrüstungs-Sets: Anwenden ist ein
  // reiner Client-Vorgang auf `items` (kein eigener Endpunkt, siehe dort) —
  // nur die gespeicherten Sets selbst laufen über ihre eigene Route.
  equipmentPresets: EquipmentPreset[];
  // Spells & abilities: one list behind both tabs („Zauber", „Fähigkeiten"),
  // edited in place there (AbilityTable.tsx). Saved incrementally through
  // /abilities/ops (see diffAbilities). abilityLists = auto-complete
  // suggestions for Element/Kategorie (see loadAbilityLists).
  abilities: Ability[];
  abilityLists: { element: string[]; kategorie: string[] };
  // Vorteile & Nachteile (built-in tab), saved incrementally through
  // /vorteile/ops (see diffVorteile). Their bonuses count in `stats`.
  vorteile: Vorteil[];
  // Körper tab: wounds, scars and marks of this sheet, saved incrementally
  // through /koerper/ops (diffKoerper). The wound entries ARE the wound
  // counters (sidebar, VTT token). koerperform saves through its own route
  // (PUT /koerperform, section 'koerperform' in flush).
  koerper: KoerperEintrag[];
  koerperform: KoerperForm;
  // Geldbeutel (Geld-Umbau): eine Liste, jeder Beutel an ein Katalog-
  // Währungssystem gebunden. Speichert über eine eigene Route, nicht /section/:s.
  pouches: CoinPouch[];
}

export interface TalentCatalogRow {
  id: number;
  kategorie: string;
  gruppe: string;
  name: string;
  probe: string;
  ableiten: string;
  skill100: string;
  sort: number;
}
export interface LanguageCatalogRow {
  id: number;
  kind: string;
  familie: string;
  name: string;
  komplexitaet: string;
  sort: number;
}
export interface RaceCatalogRow {
  id: number;
  gruppe: string;
  name: string;
  beschreibung: string;
  spezialisierung: string;
  talente: string;
  le: number | null;
  au: number | null;
  ae: number | null;
  mr: number | null;
  ak: number | null;
  gs: number | null;
  psyche: number | null;
  resilienz: number | null;
  notiz: string;
  sort: number;
}
export interface SpecialEnergyCatalogRow {
  id: number;
  name: string;
  formula: string;
  beschreibung: string;
  regeneration: string;
  umrechnung: string;
  sort: number;
}
// Sprache↔Schrift-Verknüpfung (TODO.md "Link spoken languages to their
// writing system"): eine echte m:n-Beziehung (eine Sprache kann mehrere
// Schriften haben und umgekehrt, siehe language_scripts in server/src/db.ts),
// rein informativ auf dem Sprachen-Tab — kein schriftId-Feld auf der Zeile.
export interface LanguageScriptLink {
  spracheId: number;
  schriftId: number;
}
export interface Catalogs {
  talents: TalentCatalogRow[];
  languages: LanguageCatalogRow[];
  languageScripts: LanguageScriptLink[];
  races: RaceCatalogRow[];
  specialEnergies: SpecialEnergyCatalogRow[];
  currencies: CurrencySystem[];
}

export interface CharacterInfo {
  id: number;
  name: string;
  ownerUserId: number;
  ownerName: string;
  // NULL, solange der Charakter keiner Gruppe angehört (Selbst-Anlage vor der
  // Freigabe) — der Server liefert das schon immer so, der Typ hier log früher.
  groupId: number | null;
  groupName: string;
  // Event-Gruppen: rein additiv zur festen Gruppe oben, nur-lesen hier (GM-only
  // verwaltet unter /verwaltung).
  tempGroups: { id: number; name: string }[];
  // Farbwelt des Charakters ('' = keine → Betrachter behält seine Vorgabe).
  theme?: string;
  // Mehrere Bögen pro Charakter (docs/concepts/shapeshifting.md). name bleibt der
  // Name der Identität; displayName trägt den Zusatz der aktiven Form.
  displayName?: string;
  /** Der Bogen, den VTT, Gruppe und Würfe sehen. */
  activeSheetId?: number;
  /** Der gerade betrachtete Bogen (nur mit Bearbeitungs-/Einsichtsrecht). */
  sheetId?: number;
  sheets?: SheetInfo[];
  /** Die selbst angelegten Reiter der Grundform (für den „Form anlegen“-Dialog). */
  baseTabs?: { id: number; name: string; locked: boolean }[];
  /** Set when this sheet IS a companion (docs/concepts/companions.md). */
  companion?: CompanionOf;
  /** This character's own companions (only with edit/inspect access). */
  companions?: CompanionSummary[];
}

export interface SheetInfo {
  /** characters-ID des Bogens (= Charakter-ID für die Grundform). */
  id: number;
  label: string;
  isBase: boolean;
  active: boolean;
  /** Nur bei einer Form: Zustand der teilbaren Teile. */
  domains?: Partial<Record<SheetDomain, { mode: 'linked' | 'own'; dormant: boolean; rows: number }>>;
  /** Nur bei einer Form: ihre aus der Grundform stammenden Reiter. */
  tabs?: { id: number; name: string; linked: boolean; hasDormant: boolean; ownSections: number }[];
}

// Der Kontext, den die Seitenleiste und die eingebauten Reiter tatsächlich
// brauchen — bewusst klein, damit ein zweiter Einbindungsort (virtuelle
// Tischplatte) ihn ohne die Lade-/„Ansehen als"-Feinheiten mitbringen kann.
interface CharCtxValue {
  charId: number;
  /** Der betrachtete Bogen (Grundform: dieselbe ID wie charId). Bogen-eigene Routen bekommen `?sheet=` dazu. */
  sheetId: number;
  /** Shared inventories: null = keine
   * Gruppe → der „Verschieben nach…"-Picker bietet nur noch `familie` und den SL-Vorrat an.
   * A companion's is its owner's group. */
  groupId: number | null;
  /** This character's companions, or on a companion's sheet its owner. */
  familie: ZielCharakter[];
  /** This sheet is a companion (Begleiter): no money, no further forms. */
  isCompanion: boolean;
  data: FullData;
  /**
   * Boni aller getragenen Items und aller Vorteile/Nachteile, EINMAL berechnet
   * (bogenBoni, siehe shared/src/vorteile.ts) — Reiter überlagern damit ihre eigenen
   * Attribute/Basiswerte/Ressourcen/Talente über die *MitBoni-Helfer, statt
   * jeder für sich data.items neu zu durchlaufen. `data` selbst bleibt roh
   * (siehe FullData) — Eingabefelder binden weiter dorthin, nie hierher.
   */
  stats: StatBoni;
  catalogs: Catalogs;
  update: (section: string, value: unknown) => void;
  /** Moves an item (with its contents) to another character, the group or the GM. */
  moveItem: (uid: string, target: MoveTarget) => Promise<void>;
  /** Fetches now, after a request of its own. */
  reload: () => Promise<void>;
  /**
   * Gesetzt, wenn von diesem Bogen aus gewürfelt werden darf: eigener
   * Charakter (nie ein fremder — dafür gibt es den SL-Anfrage-Fluss) UND in
   * einer Gruppe (ohne Gruppe kein Feed, in den der Wurf posten könnte).
   * null = die Reiter blenden ihre Würfel-Knöpfe aus.
   */
  rollCtx: { groupId: number; charId: number } | null;
  /**
   * Gegenstück für die Spielleitung auf einem FREMDEN Bogen: sie würfelt
   * nicht selbst, sondern fragt die Probe beim Spieler an („SL + Spieler").
   * null auf dem eigenen Bogen und ohne Gruppe.
   */
  requestCtx: { groupId: number; charId: number; targetUserId: number } | null;
}
const CharCtx = createContext<CharCtxValue | null>(null);
export const useChar = () => useContext(CharCtx)!;

type Access = 'edit' | 'summary' | 'inspect' | null;

// Der volle Ladezustand, inklusive dem, was nur die Seite selbst braucht
// (info/access/summary für die Nicht-„edit"-Ansichten, loading/error für den
// ersten Aufbau, saveState für die Kopfzeile). `useChar()` sieht davon absichtlich nur den schmalen Ausschnitt
// oben — dieser Typ ist für den Aufrufer von useCharSheet gedacht, heute nur
// pages/Character.tsx.
export interface CharSheetState {
  charId: number;
  /** Der betrachtete Bogen; solange nichts geladen ist, die Charakter-ID. */
  sheetId: number;
  info: CharacterInfo | null;
  access: Access;
  summary: unknown;
  data: FullData | null;
  stats: StatBoni;
  catalogs: Catalogs | null;
  loading: boolean;
  error: string;
  update: (section: string, value: unknown) => void;
  /** Free tables and notes on the self-made tabs. */
  sektionen: SektionsSpeicher;
  setTableWidths: (key: string, widths: number[]) => void;
  moveItem: CharCtxValue['moveItem'];
  /** Saves open edits now. */
  flush: () => Promise<void>;
  /** Fetches now (after a request of its own); the page stays as it is and takes over what changed. */
  reload: () => Promise<void>;
  saveState: string;
  status: SpeicherStatus;
  rollCtx: CharCtxValue['rollCtx'];
  requestCtx: CharCtxValue['requestCtx'];
}

/** Antwort von GET /characters/:id. */
export interface SheetDaten {
  character: CharacterInfo;
  access: Access;
  data?: FullData;
  summary?: unknown;
}
const mitDaten = (d: SheetDaten, fn: (x: FullData) => FullData): SheetDaten => (d.data ? { ...d, data: fn(d.data) } : d);
/** Where the self-made tabs sit in SheetDaten. */
export const TABS = {
  lese: (d: SheetDaten): DynTab[] => d.data?.tabs ?? [],
  schreibe: (d: SheetDaten, tabs: DynTab[]) => mitDaten(d, (x) => ({ ...x, tabs })),
};

// Sections kept directly in FullData. Lists with a uid save as ops; of the
// rest, some have a route of their own and all others go through /section/:s.
const FELDER = new Set([
  'bio', 'meta', 'attributes', 'baseValues', 'resources', 'special', 'talents', 'languages', 'visibility', 'naturalArmor',
  'items', 'itemCategories', 'equipmentPresets', 'abilities', 'vorteile', 'koerper', 'koerperform', 'pouches',
]);
// Items, money and sets belong to the character, not to one sheet: no ?sheet=.
const EIGENE_ROUTE: Record<string, string> = {
  itemCategories: 'item-categories',
  equipmentPresets: 'equipment-presets',
  pouches: 'pouches',
  visibility: 'visibility?sheet',
  koerperform: 'koerperform?sheet',
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function sektionsTeil(charId: number, sheetId: number, s: string): Teil<SheetDaten, any> {
  const basis = `/api/characters/${charId}`;
  const sq = `?sheet=${sheetId}`;
  const k = s as keyof FullData;
  return {
    name: s,
    lese: (d) => (FELDER.has(s) ? d.data?.[k] : d.data?.lists[s]),
    schreibe: (d, wert) => mitDaten(d, (x) => (FELDER.has(s) ? { ...x, [k]: wert } : { ...x, lists: { ...x.lists, [s]: wert } })),
    // Ops never touch what this client wasn't shown (hidden bonuses): see diffItems.
    sende:
      s === 'items' ? itemsSenden(`${basis}/items`)
      : s === 'abilities' ? opsSenden<Ability[]>(`${basis}/abilities/ops${sq}`, s, diffAbilities)
      : s === 'vorteile' ? opsSenden<Vorteil[]>(`${basis}/vorteile/ops${sq}`, s, diffVorteile)
      : s === 'koerper' ? opsSenden<KoerperEintrag[]>(`${basis}/koerper/ops${sq}`, s, diffKoerper)
      : blockSenden(EIGENE_ROUTE[s] ? `${basis}/${EIGENE_ROUTE[s].replace('?sheet', sq)}` : `${basis}/section/${s}${sq}`),
  };
}

/**
 * Der Datenteil des Charakterbogens: laden (inkl. „Ansehen als" über `asUser`)
 * und speichern über useGeteilt, der Katalog, die Würfel-Kontexte, die
 * Farbwelt-Übernahme. Reine Datenlogik, kein Layout — siehe Kommentar am
 * Dateianfang.
 */
export function useCharSheet(
  charId: number,
  asUser?: number,
  sheet?: number,
  /** The sheet isn't the page (InventarSuche): the page's colours stay as they are. */
  nebenbei = false,
): CharSheetState {
  const { user } = useAuth();
  const params = new URLSearchParams();
  if (asUser) params.set('asUser', String(asUser));
  if (sheet) params.set('sheet', String(sheet));
  const url = `/api/characters/${charId}${params.size ? `?${params}` : ''}`;
  // Catalogs too: deleting a catalog entry changes the sheets that used it.
  const g = useGeteilt<SheetDaten>({ schluessel: url, themen: [`charakter:${charId}`, 'kataloge'], laden: () => apiGet<SheetDaten>(url), kennung: (d) => d.character.sheetId });
  const { setze, uebernimm, sichern, nachladen } = g;
  const info = g.daten?.character ?? null;
  const data = g.daten?.data ?? null;
  const catalogs = useKataloge();
  // Der betrachtete Bogen: Schreibzugriffe auf Bogen-eigene Daten gehen ausdrücklich dorthin (?sheet=), nie
  // an „den aktiven", der sich zwischenzeitlich geändert haben kann.
  const sheetId = info?.sheetId ?? charId;

  // Der Charakter bringt seine eigene Farbwelt mit — sie gilt für JEDEN, der ihn
  // öffnet (Spieler, Spielleiter, Gruppenmitglied), für Farbe UND Kopf-Animation.
  // App wendet die überschreibende Farbwelt an; beim Verlassen wird sie
  // abgeräumt und die persönliche Vorgabe des Betrachters greift wieder.
  const { setOverrideTheme } = useThemeControls();
  useEffect(() => {
    if (nebenbei) return; // the clean-up neither: it would take the open sheet's theme away
    setOverrideTheme(info?.theme ?? null);
    return () => setOverrideTheme(null);
  }, [info?.theme, setOverrideTheme, nebenbei]);

  const update = useCallback(
    (section: string, value: unknown) => setze(sektionsTeil(charId, sheetId, section), value),
    [setze, charId, sheetId],
  );
  const sektionen = useMemo(
    () => sektionsSpeicher({ setze, nachladen }, TABS, `/api/characters/${charId}`, `?sheet=${sheetId}`),
    [setze, nachladen, charId, sheetId],
  );
  const setTableWidths = useCallback(
    (key: string, widths: number[]) =>
      setze<number[]>(
        {
          name: `breiten:${key}`,
          lese: (d) => d.data?.tableWidths[key] ?? [],
          schreibe: (d, w) => mitDaten(d, (x) => ({ ...x, tableWidths: { ...x.tableWidths, [key]: w } })),
          sende: (_basis, neu) =>
            apiPut<{ widths: number[] }>(`/api/characters/${charId}/table-widths?sheet=${sheetId}`, { key, widths: neu }).then((r) => r.widths),
        },
        widths,
      ),
    [setze, charId, sheetId],
  );
  const moveItem = useCallback(
    (uid: string, target: MoveTarget) => verschiebeItem({ uebernimm, sichern }, sektionsTeil(charId, sheetId, 'items'), `/api/characters/${charId}/items`, uid, target),
    [uebernimm, sichern, charId, sheetId],
  );

  // Ein Wurf gehört in den Raum, den man gerade offen hat (z.B. die virtuelle
  // Tischplatte eines Events), NICHT stur in die feste Heimat-Gruppe — sofern
  // der Charakter dort tatsächlich Mitglied ist (Heimat-Gruppe oder eine
  // seiner Event-Gruppen aus tempGroups). Sonst (kein Raum offen, oder ein
  // Raum, dem dieser Charakter gar nicht angehört) bleibt die Heimat-Gruppe
  // der Fallback.
  const { groupId: activeRoomId } = useDicePanel();
  // A companion is in no group itself: it plays in its owner's group and event groups.
  const homeGroupId = info ? (info.groupId ?? info.companion?.groupId ?? null) : null;
  const roomIds = info ? [...info.tempGroups.map((g) => g.id), ...(info.companion?.tempGroupIds ?? [])] : [];
  const rollGroupId =
    homeGroupId != null
      ? activeRoomId != null && (activeRoomId === homeGroupId || roomIds.includes(activeRoomId))
        ? activeRoomId
        : homeGroupId
      : null;
  // Würfeln nur vom eigenen Bogen und nur mit Gruppe — ein Spielleiter, der
  // einen fremden Bogen offen hat, würfelt hier NICHT für den Spieler (dafür
  // ist der SL-Anfrage-Fluss da), und ohne Gruppe gibt es keinen Feed.
  // Rollen kommen immer vom AKTIVEN Bogen: auf einem nur betrachteten Bogen keine Würfel-Knöpfe.
  const viewingActive = !info || info.sheetId === undefined || info.sheetId === info.activeSheetId;
  // Companions (docs/concepts/companions.md): with rolls_by 'gm' the GM rolls
  // for real from the sheet and its player gets no buttons at all; with
  // 'player' it behaves like the player's own character. The server enforces
  // the same (rollableChar in ws.ts).
  const gmRolls = info?.companion?.rollsBy === 'gm';
  const mayRoll = gmRolls ? !!user.isGm : info?.ownerUserId === user.id;
  const rollCtx = info && rollGroupId != null && mayRoll && viewingActive ? { groupId: rollGroupId, charId } : null;
  // Spielleitung auf einem fremden Bogen: anfragen statt würfeln.
  const requestCtx =
    info && rollGroupId != null && user.isGm && !gmRolls && info.ownerUserId !== user.id && viewingActive
      ? { groupId: rollGroupId, charId, targetUserId: info.ownerUserId }
      : null;

  // Einmal pro data.items-Wechsel berechnet, nicht in jedem Reiter neu — siehe
  // CharCtxValue.stats.
  const stats = useMemo(() => bogenBoni(data?.items ?? [], data?.vorteile ?? []), [data?.items, data?.vorteile]);

  return {
    charId, sheetId, info, access: g.daten?.access ?? null, summary: g.daten?.summary ?? null, data, stats, catalogs,
    loading: g.daten === null && !g.fehler, error: g.fehler, saveState: statusText(g.status), status: g.status,
    update, sektionen, setTableWidths, moveItem, flush: sichern, reload: nachladen, rollCtx, requestCtx,
  };
}

// Der rohe Kontext, exportiert für pages/Character.tsx: die Seite braucht die
// feineren Ladezustände (Zusammenfassung, kein Zugriff, „Ansehen als") selbst
// und ruft dafür useCharSheet direkt auf, muss den Kontext also selbst
// aufspannen — CharSheetProvider unten übernimmt das nur für den einfachen Fall.
export { CharCtx };

/**
 * Einfache Einbindung für einen zweiten Ort, der den Charakterbogen (bzw.
 * seine Seitenleiste) zeigen will, ohne sich um Lade-/Zusammenfassungs-/
 * Kein-Zugriff-Zustände zu kümmern — immer der eigene Charakter des
 * Betrachters (kein `asUser`), also praktisch immer `access === 'edit'`,
 * sobald geladen. Rendert `children` erst, wenn Daten UND Katalog stehen UND
 * Bearbeitungszugriff besteht; solange nicht, ein schlichtes „Lade…".
 *
 * pages/Character.tsx nutzt dies NICHT — die Seite braucht die feineren
 * Zustände (Zusammenfassung, kein Zugriff, „Ansehen als") selbst und ruft
 * dafür `useCharSheet` direkt auf.
 */
export function CharSheetProvider({ charId, children }: { charId: number; children: React.ReactNode }) {
  const ctx = bogenKontext(useCharSheet(charId));
  if (!ctx) return <p className="muted">Lade…</p>;
  return <CharCtx.Provider value={ctx}>{children}</CharCtx.Provider>;
}

/** Who a sheet can always hand items to, group or not (`familie`). */
export function familieVon(info: CharSheetState['info']): ZielCharakter[] {
  const besitzer = info?.companion;
  if (besitzer) return besitzer.ownerId === null ? [] : [{ id: besitzer.ownerId, name: besitzer.ownerName }];
  return info?.companions ?? [];
}

/** What useChar() hands out, once everything is loaded and may be edited. */
export function bogenKontext(sheet: CharSheetState): CharCtxValue | null {
  if (!sheet.data || !sheet.catalogs || sheet.access !== 'edit') return null;
  return {
    charId: sheet.charId, sheetId: sheet.sheetId, groupId: sheet.info?.groupId ?? sheet.info?.companion?.groupId ?? null, familie: familieVon(sheet.info), isCompanion: !!sheet.info?.companion, data: sheet.data, stats: sheet.stats, catalogs: sheet.catalogs, update: sheet.update, moveItem: sheet.moveItem, reload: sheet.reload,
    rollCtx: sheet.rollCtx, requestCtx: sheet.requestCtx,
  };
}
