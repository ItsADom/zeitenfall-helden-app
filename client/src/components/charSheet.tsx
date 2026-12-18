// Charakterbogen-Datenschicht: laden, Katalog, entprelltes Speichern,
// Würfel-Kontexte. Extrahiert aus pages/Character.tsx, damit ein zweiter
// Ort (die geplante virtuelle Tischplatte) dieselbe Seitenleiste mit
// derselben Lade-/Speicherlogik einbinden kann, ohne die Pool-Rechnung,
// den AktuellFeld-Speicherpfad und die Attribut-Würfe ein zweites Mal zu
// bauen. Seiten-Belange (Reiterleiste, Reihenfolge, Druckmodus, „Ansehen
// als"-Auswahl, Namensbearbeitung, Tabellenbreiten, Scroll-Erinnerung)
// bleiben bewusst in pages/Character.tsx — das hier ist nur der Datenteil.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Attributes, BaseValueInputs, CharLanguage, CharTalent, ExternalAttrPoint, Resources, SpecialResource } from '@shared/types';
import type { DynTab } from '@shared/dynamicSections';
import type { SheetDomain } from '@shared/sheetDomains';
import type { CompanionOf, CompanionSummary } from '@shared/companions';
import type { Item, NaturalArmor, StatBoni } from '@shared/items';
import { diffItems } from '@shared/items';
import type { EquipmentPreset } from '@shared/equipmentPresets';
import type { Ability } from '@shared/abilities';
import { diffAbilities } from '@shared/abilities';
import type { Vorteil } from '@shared/vorteile';
import { bogenBoni, diffVorteile } from '@shared/vorteile';
import type { KoerperEintrag, KoerperForm } from '@shared/koerper';
import { diffKoerper } from '@shared/koerper';
import type { CoinPouch, CurrencySystem } from '@shared/currency';
import { apiGet, apiPost, apiPut } from '../api';
import { useAuth, useThemeControls } from '../App';
import { useDicePanel } from './dice/DicePanelProvider';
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
   * Gruppe → der „Verschieben nach…"-Picker bietet nur noch den SL-Vorrat an. */
  groupId: number | null;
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
// ersten Aufbau, saveState/reloadTick/dynDirty für die Kopf- bzw. Inhalts-
// Anzeige). `useChar()` sieht davon absichtlich nur den schmalen Ausschnitt
// oben — dieser Typ ist für den Aufrufer von useCharSheet gedacht, heute nur
// pages/Character.tsx.
export interface CharSheetState {
  charId: number;
  /** Der betrachtete Bogen; solange nichts geladen ist, die Charakter-ID. */
  sheetId: number;
  info: CharacterInfo | null;
  setInfo: React.Dispatch<React.SetStateAction<CharacterInfo | null>>;
  access: Access;
  summary: unknown;
  data: FullData | null;
  setData: React.Dispatch<React.SetStateAction<FullData | null>>;
  stats: StatBoni;
  catalogs: Catalogs | null;
  loading: boolean;
  error: string;
  update: (section: string, value: unknown) => void;
  flush: () => Promise<void>;
  /**
   * Lädt den betrachteten Bogen neu. Mit `quiet` ohne Lade-Anzeige: die Seite bleibt stehen (ein offener
   * Dialog bleibt offen) und übernimmt die frischen Daten an Ort und Stelle.
   */
  reload: (quiet?: boolean) => Promise<void>;
  saveState: string;
  setSaveState: React.Dispatch<React.SetStateAction<string>>;
  rollCtx: CharCtxValue['rollCtx'];
  requestCtx: CharCtxValue['requestCtx'];
  /** Bei stiller Aktualisierung hochgezählt — für den React-Key von ContentTabView. */
  reloadTick: number;
  /** Hat der aktive Inhalts-Tab ungespeicherte Zeilen? Von ContentTabView per onDirtyChange gesetzt. */
  dynDirty: React.MutableRefObject<boolean>;
}

/**
 * Der Datenteil des Charakterbogens: laden (inkl. „Ansehen als" über `asUser`),
 * Katalog, entprelltes Sammel-Speichern der festen Sektionen, die Würfel-
 * Kontexte, die Farbwelt-Übernahme. Reine Datenlogik, kein Layout — siehe
 * Kommentar am Dateianfang.
 */
export function useCharSheet(charId: number, asUser?: number, sheet?: number): CharSheetState {
  const { user } = useAuth();
  const [info, setInfo] = useState<CharacterInfo | null>(null);
  const [access, setAccess] = useState<Access>(null);
  const [data, setData] = useState<FullData | null>(null);
  const [summary, setSummary] = useState<unknown>(null);
  const [catalogs, setCatalogs] = useState<Catalogs | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState('');

  // Wird bei einer stillen Aktualisierung hochgezählt und geht in den React-Key
  // des aktiven Inhalts-Tabs ein — so übernimmt ContentTabView (hält Zeilen in
  // eigenem State) die frischen Serverdaten.
  const [reloadTick, setReloadTick] = useState(0);
  // Der zuletzt geladene (betrachtete) Bogen: Schreibzugriffe auf Bogen-eigene
  // Daten gehen ausdrücklich dorthin (?sheet=), nie an „den aktiven", der sich
  // zwischenzeitlich geändert haben kann.
  const sheetRef = useRef<number>(charId);

  // Lädt den Charakter. quiet=true: stille Hintergrund-Aktualisierung ohne
  // Lade-Spinner — die bisherige Anzeige bleibt stehen, bis neue Daten da sind.
  const loadCharacter = useCallback(
    (quiet = false) => {
      if (!quiet) {
        setLoading(true);
        setData(null);
        setSummary(null);
      }
      setError('');
      const params = new URLSearchParams();
      if (asUser) params.set('asUser', String(asUser));
      if (sheet) params.set('sheet', String(sheet));
      const q = params.size ? `?${params}` : '';
      return apiGet<{ character: CharacterInfo; access: Access; data?: FullData; summary?: unknown }>(`/api/characters/${charId}${q}`)
        .then((res) => {
          // A quiet reload (window focus) checks for own unsaved changes only
          // when it starts; one made while it was in flight (the first click
          // after focusing the window, e.g. placing a mark on the Körper
          // figure) would be overwritten by this older answer. Drop it then;
          // the next focus loads again.
          if (quiet && (dirty.current.size > 0 || saving.current || dynDirty.current)) return;
          setInfo(res.character);
          sheetRef.current = res.character.sheetId ?? charId;
          setAccess(res.access);
          setData(res.data ?? null);
          setSummary(res.summary ?? null);
          // Vergleichsstand für diffItems() (siehe flush) auf den frisch
          // geladenen Stand zurücksetzen — sonst würde die nächste Item-
          // Änderung gegen einen veralteten Stand verglichen und lauter
          // Phantom-Ops erzeugen (oder, bei einer stillen Aktualisierung
          // durch fremde Änderungen, deren Boni fälschlich als „von mir
          // entfernt" interpretieren).
          itemsBaseline.current = res.data?.items ?? null;
          abilitiesBaseline.current = res.data?.abilities ?? null;
          vorteileBaseline.current = res.data?.vorteile ?? null;
          koerperBaseline.current = res.data?.koerper ?? null;
          if (quiet) setReloadTick((t) => t + 1);
        })
        .catch((e) => {
          // Fehler einer stillen Aktualisierung nicht anzeigen — der alte Stand
          // bleibt stehen, es wird beim nächsten Fokus erneut versucht.
          if (!quiet) setError(e instanceof Error ? e.message : 'Fehler');
        })
        .finally(() => {
          if (!quiet) setLoading(false);
        });
    },
    [charId, asUser, sheet],
  );

  useEffect(() => {
    void loadCharacter();
    apiGet<Catalogs>('/api/catalogs').then(setCatalogs);
  }, [loadCharacter]);

  // Der Charakter bringt seine eigene Farbwelt mit — sie gilt für JEDEN, der ihn
  // öffnet (Spieler, Spielleiter, Gruppenmitglied), für Farbe UND Kopf-Animation.
  // App wendet die überschreibende Farbwelt an; beim Verlassen wird sie
  // abgeräumt und die persönliche Vorgabe des Betrachters greift wieder.
  const { setOverrideTheme } = useThemeControls();
  useEffect(() => {
    setOverrideTheme(info?.theme ?? null);
    return () => setOverrideTheme(null);
  }, [info?.theme, setOverrideTheme]);

  // Automatisches Speichern geänderter Sektionen (entprellt)
  const dirty = useRef(new Set<string>());
  const saving = useRef(false); // läuft gerade ein Speichern der festen Sektionen?
  const dynDirty = useRef(false); // hat der aktive Inhalts-Tab ungespeicherte Zeilen?
  const timer = useRef<number | undefined>(undefined);
  const dataRef = useRef<FullData | null>(null);
  dataRef.current = data;
  // Letzter mit dem Server abgeglichener items-Stand — diffItems() vergleicht
  // JEDEN Flush gegen diesen, nicht gegen den vorherigen Flush, damit mehrere
  // schnelle Änderungen vor dem ersten Speichern (Entprellung) sich zu EINEM
  // korrekten Satz Ops summieren statt sich einzeln zu überschreiben.
  const itemsBaseline = useRef<Item[] | null>(null);
  // Same for abilities (diffAbilities, AbilityOp).
  const abilitiesBaseline = useRef<Ability[] | null>(null);
  // Same for Vorteile & Nachteile (diffVorteile).
  const vorteileBaseline = useRef<Vorteil[] | null>(null);
  // Same for the Körper list (diffKoerper).
  const koerperBaseline = useRef<KoerperEintrag[] | null>(null);

  const flush = useCallback(async () => {
    const sections = [...dirty.current];
    dirty.current.clear();
    const d = dataRef.current;
    if (!d || sections.length === 0) return;
    saving.current = true;
    setSaveState('Speichere…');
    try {
      for (const s of sections) {
        const sq = `?sheet=${sheetRef.current}`;
        if (s === 'visibility') await apiPut(`/api/characters/${charId}/visibility${sq}`, d.visibility);
        else if (s === 'items') {
          // Incremental (Hidden/revealable Ausrüstung stats, TODO.md): ein
          // Ganze-Liste-PUT würde alles verlieren, was dieser Client nie zu
          // Gesicht bekam (verdeckte Boni-Zeilen), siehe diffItems für die
          // Begründung. `prev`/`next` sind beide der eigene lokale Stand,
          // nie ein fremder — genau deshalb kann hier strukturell nie ein Op
          // entstehen, der eine verdeckte Zeile berührt.
          const ops = diffItems(itemsBaseline.current ?? [], d.items);
          if (ops.length > 0) {
            const res = await apiPost<{ items: Item[] }>(`/api/characters/${charId}/items/ops`, ops);
            itemsBaseline.current = res.items;
            setData((prev) => (prev ? { ...prev, items: res.items } : prev));
          }
        } else if (s === 'itemCategories') await apiPut(`/api/characters/${charId}/item-categories`, d.itemCategories);
        else if (s === 'equipmentPresets') await apiPut(`/api/characters/${charId}/equipment-presets`, d.equipmentPresets);
        else if (s === 'abilities') {
          const ops = diffAbilities(abilitiesBaseline.current ?? [], d.abilities);
          if (ops.length > 0) {
            const res = await apiPost<{ abilities: Ability[] }>(`/api/characters/${charId}/abilities/ops${sq}`, ops);
            abilitiesBaseline.current = res.abilities;
            // The answer carries the db ids of new entries (dice requests
            // address an ability by id) and the server's normalization. If the
            // player already changed abilities again while this request ran,
            // keep their newer local list and only take over the ids — the
            // next flush diffs that list against the baseline just set.
            setData((prev) => {
              if (!prev) return prev;
              if (!dirty.current.has('abilities')) return { ...prev, abilities: res.abilities };
              const idByUid = new Map(res.abilities.map((a) => [a.uid, a.id]));
              return { ...prev, abilities: prev.abilities.map((a) => ({ ...a, id: idByUid.get(a.uid) ?? a.id })) };
            });
          }
        }
        else if (s === 'vorteile') {
          const ops = diffVorteile(vorteileBaseline.current ?? [], d.vorteile);
          if (ops.length > 0) {
            const res = await apiPost<{ vorteile: Vorteil[] }>(`/api/characters/${charId}/vorteile/ops${sq}`, ops);
            vorteileBaseline.current = res.vorteile;
            // Same as abilities: keep a newer local list, only take over ids.
            setData((prev) => {
              if (!prev) return prev;
              if (!dirty.current.has('vorteile')) return { ...prev, vorteile: res.vorteile };
              const idByUid = new Map(res.vorteile.map((v) => [v.uid, v.id]));
              return { ...prev, vorteile: prev.vorteile.map((v) => ({ ...v, id: idByUid.get(v.uid) ?? v.id })) };
            });
          }
        }
        else if (s === 'koerper') {
          const ops = diffKoerper(koerperBaseline.current ?? [], d.koerper);
          if (ops.length > 0) {
            const res = await apiPost<{ koerper: KoerperEintrag[] }>(`/api/characters/${charId}/koerper/ops${sq}`, ops);
            koerperBaseline.current = res.koerper;
            // Same as abilities: keep a newer local list, only take over ids.
            // The answer may also carry wounds added meanwhile from the VTT.
            setData((prev) => {
              if (!prev) return prev;
              if (!dirty.current.has('koerper')) return { ...prev, koerper: res.koerper };
              const idByUid = new Map(res.koerper.map((e) => [e.uid, e.id]));
              return { ...prev, koerper: prev.koerper.map((e) => ({ ...e, id: idByUid.get(e.uid) ?? e.id })) };
            });
          }
        }
        else if (s === 'koerperform') await apiPut(`/api/characters/${charId}/koerperform${sq}`, { koerperform: d.koerperform });
        else if (s === 'pouches') await apiPut(`/api/characters/${charId}/pouches`, d.pouches);
        else {
          const value =
            s === 'bio' ? d.bio
            : s === 'meta' ? d.meta
            : s === 'attributes' ? d.attributes
            : s === 'baseValues' ? d.baseValues
            : s === 'resources' ? d.resources
            : s === 'special' ? d.special
            : s === 'talents' ? d.talents
            : s === 'languages' ? d.languages
            : s === 'naturalArmor' ? d.naturalArmor
            : d.lists[s];
          await apiPut(`/api/characters/${charId}/section/${s}${sq}`, value);
        }
      }
      setSaveState(`Gespeichert (${new Date().toLocaleTimeString()})`);
    } catch (e) {
      dirty.current = new Set([...dirty.current, ...sections]);
      setSaveState(`Fehler beim Speichern: ${e instanceof Error ? e.message : e}`);
    } finally {
      saving.current = false;
    }
  }, [charId]);

  const update = useCallback(
    (section: string, value: unknown) => {
      setData((prev) => {
        if (!prev) return prev;
        if (section === 'bio') return { ...prev, bio: value as FullData['bio'] };
        if (section === 'meta') return { ...prev, meta: value as FullData['meta'] };
        if (section === 'attributes') return { ...prev, attributes: value as Attributes };
        if (section === 'baseValues') return { ...prev, baseValues: value as BaseValueInputs };
        if (section === 'resources') return { ...prev, resources: value as Resources };
        if (section === 'special') return { ...prev, special: value as SpecialResource[] };
        if (section === 'talents') return { ...prev, talents: value as CharTalent[] };
        if (section === 'languages') return { ...prev, languages: value as CharLanguage[] };
        if (section === 'visibility') return { ...prev, visibility: value as FullData['visibility'] };
        if (section === 'naturalArmor') return { ...prev, naturalArmor: value as NaturalArmor };
        if (section === 'items') return { ...prev, items: value as Item[] };
        if (section === 'itemCategories') return { ...prev, itemCategories: value as string[] };
        if (section === 'equipmentPresets') return { ...prev, equipmentPresets: value as EquipmentPreset[] };
        if (section === 'abilities') return { ...prev, abilities: value as Ability[] };
        if (section === 'vorteile') return { ...prev, vorteile: value as Vorteil[] };
        if (section === 'koerper') return { ...prev, koerper: value as KoerperEintrag[] };
        if (section === 'koerperform') return { ...prev, koerperform: value as KoerperForm };
        if (section === 'pouches') return { ...prev, pouches: value as CoinPouch[] };
        return { ...prev, lists: { ...prev.lists, [section]: value as Row[] } };
      });
      dirty.current.add(section);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), 1500);
    },
    [flush],
  );

  // Kehrt der Tab/das Fenster in den Vordergrund zurück, still nachladen — so
  // sieht man Änderungen anderer (Spielleiter ⇄ Spieler), ohne neu zu laden.
  // Bewusst NICHT während eigener ungespeicherter Änderungen (feste Sektionen:
  // dirty/saving; aktiver Inhalts-Tab: dynDirty) — sonst würde der eigene Stand
  // vom Serverstand überschrieben.
  useEffect(() => {
    const maybeReload = () => {
      if (document.visibilityState !== 'visible') return;
      if (dirty.current.size > 0 || saving.current || dynDirty.current) return;
      void loadCharacter(true);
    };
    window.addEventListener('focus', maybeReload);
    document.addEventListener('visibilitychange', maybeReload);
    return () => {
      window.removeEventListener('focus', maybeReload);
      document.removeEventListener('visibilitychange', maybeReload);
    };
  }, [loadCharacter]);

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
    charId, sheetId: info?.sheetId ?? charId, info, setInfo, access, summary, data, setData, stats, catalogs, loading, error,
    update, flush, reload: (quiet = false) => loadCharacter(quiet), saveState, setSaveState, rollCtx, requestCtx, reloadTick, dynDirty,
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
  const sheet = useCharSheet(charId);
  if (!sheet.data || !sheet.catalogs || sheet.access !== 'edit') {
    return <p className="muted">Lade…</p>;
  }
  const ctx: CharCtxValue = {
    charId, sheetId: sheet.sheetId, groupId: sheet.info?.groupId ?? null, isCompanion: !!sheet.info?.companion, data: sheet.data, stats: sheet.stats, catalogs: sheet.catalogs, update: sheet.update,
    rollCtx: sheet.rollCtx, requestCtx: sheet.requestCtx,
  };
  return <CharCtx.Provider value={ctx}>{children}</CharCtx.Provider>;
}
