import { useState } from 'react';
import { computeBaseValues, weaponProbe, weaponProbes } from '@shared/rules';
import { attrsMitBoni, baseInputsMitBoni, itemNotizGesamt, talentMitBoni } from '@shared/items';
import type { Item, WaffenStatFeld } from '@shared/items';
import {
  effektiverSchaden, groupWeaponItems, handRs, kombiniereFormeln, mitPatch, munitionFuer, munitionProbenBonusFuer,
  SCHAERFE_UNBEKANNT, schaerfbar, waffenStatWert, waffenStatZahl, waffenStatZeile,
} from '@shared/items';
import type { ProbeSource } from '@shared/diceProtocol';
import { NOTIZ_KEY, listSectionById } from '@shared/sections';
import { CollapseChevron, CollapsiblePanel } from '../components/collapse';
import { BogenItemDialog } from '../components/BogenItemDialog';
import type { BogenItemZustand } from '../components/BogenItemDialog';
import ProbeRollButton from '../components/dice/ProbeRollButton';
import WeaponDamageRollButton from '../components/dice/WeaponDamageRollButton';
import WaffenlosDamageRollButton from '../components/dice/WaffenlosDamageRollButton';
import { FeldDialog } from '../components/FeldDialog';
import type { DialogFeld } from '../components/FeldDialog';
import { NumInput } from '../components/inputs';
import type { Row } from '../components/inputs';
import { ItemTexteAnzeige } from '../components/ItemTexte';
import { AlwaysEditable, useDialogeOffen, useDisplayMode } from '../components/displayMode';
import { apiPut } from '../api';
import { useAuth } from '../App';
import { useChar } from '../pages/Character';

// Waffen als Karten, nicht als Tabelle — löst den alten, generisch-
// listenbasierten Reiter „Waffen (alt)" (Waffen.tsx) ab.
//
// Warum keine Tabelle: eine Tabelle erzwingt EINE Spaltenbreite über ALLE
// Waffen. „Besonderes" braucht bei der einen Waffe drei Zeilen und bei der
// nächsten gar nichts — in einer Tabelle zahlt jede Zeile die Breite der
// breitesten, und der Rest wird zu Leerfläche. Genau daran sind die früheren
// Anläufe (gepaarte Spalten, zweizeiliger Kopf) gescheitert: sie haben
// waagerechten Platz gegen senkrechten getauscht, statt die geteilte
// Spaltenbreite loszuwerden. Eine Karte pro Waffe bemisst jedes Feld an
// ihrem eigenen Inhalt und bringt die Beschriftung direkt über den Wert.
//
// Dieselbe Denkweise wie bei den Gegenstands-Chips der Ausrüstung: eingeklappt
// steht nur, was im Spiel zählt (Name, Kampftalent, die fertigen Proben),
// aufgeklappt kommt der beschriftete Feldblock (`.chip-editor`, von dort
// übernommen). Der Kopf zeigt bewusst die BERECHNETE Probe, nicht den
// waffeneigenen Bonus — die Zahl, die am Tisch gewürfelt wird.
//
// Eine Karte ist reine Ansicht: geändert wird über „Bearbeiten", das den
// Gegenstands-Dialog öffnet (BogenItemDialog), bei Waffenlosem Kampf und
// Kampfstilen über FeldDialog. Einzige Ausnahme ist der Munitionsbestand, der
// sich im Kampf laufend ändert. Im Druck sind alle Karten offen (siehe
// `useOffeneKarten`); leere Felder bleiben weg, damit eine kaum ausgefüllte
// Waffe nicht als Gitter leerer Kästchen erscheint. Die Felder sind 1:1-Umbenennungen der alten
// Spalten (siehe Migration in db.ts).
//
// Weapons become real items (TODO.md): eine Waffe ist seit Kurzem ein ganz
// normales `char_items`-Item mit `waffenArt` gesetzt — dieselbe Liste, die
// Ausrüstung/Inventar zeigen. Diese Karte ist nur noch eine GEFILTERTE SICHT
// auf `data.items` (waffenArt === 'nah'/'fern'), dieselbe Zeile, die
// Ausrüstung zeigt, keine Kopie. Die
// eigentlichen Waffenwerte (Schaden, AT/PA/BL, Kampftalent, …) liegen als
// `WaffenStat`-Zeilen in `item.waffenStats` — jede einzeln SL-verdeckbar,
// genau wie eine Item-Bonus-Zeile („Hidden/revealable Ausrüstung stats",
// TODO.md, hier auf jedes Waffenfeld erweitert statt nur RS/Haltbarkeit).
//
// Waffenloser Kampf / Kampfstile hängen unten noch dran: sie sind keine Items
// und leben weiter in ihren alten Listen-Sektionen. Munition (Pfeile/Bolzen) hatte hier mal eine dritte, ebenso
// generische Tabelle — die ist inzwischen komplett entfallen: Munition ist
// jetzt ein ganz normales Inventar-Item (Kategorie „Munition", siehe
// MUNITION_KATEGORIE/effektiverSchaden in shared/src/items.ts), das eine
// Fernkampfwaffe über ihr `munitionUid`-Feld direkt auswählt (siehe WaffenCard
// unten) — kein eigener Reiter mehr nötig.

export default function WaffenNeuTab() {
  const { data, catalogs, stats, update } = useChar();
  const { user } = useAuth();
  const bv = computeBaseValues(attrsMitBoni(data.attributes, stats), baseInputsMitBoni(data.baseValues, stats));
  const base = { at: bv.at.ergebnis, pa: bv.pa.ergebnis, bl: bv.bl.ergebnis };
  const talents = new Map(data.talents.map((t) => [t.talentId, t]));
  const kampfTalente = catalogs.talents.filter((t) => t.kategorie === 'kampf');
  const nahItems = data.items.filter((it) => it.waffenArt === 'nah');
  const fernItems = data.items.filter((it) => it.waffenArt === 'fern');
  const [itemDlg, setItemDlg] = useState<BogenItemZustand>(null);
  const setAnzahl = (uid: string, anzahl: number) => update('items', mitPatch(data.items, uid, { anzahl }));

  const probesFor = (item: Item) => {
    const talentId = Number(waffenStatWert(item, 'talentId')) || 0;
    const raw = talents.get(talentId);
    const t = raw ? talentMitBoni(raw, stats) : undefined;
    return weaponProbes(
      { at: waffenStatZahl(item, 'at'), pa: waffenStatZahl(item, 'pa'), bl: waffenStatZahl(item, 'bl') },
      base,
      { at: t?.at ?? 0, pa: t?.pa ?? 0, bl: t?.bl ?? 0 },
    );
  };
  const fkProbeFor = (item: Item) => {
    const talentId = Number(waffenStatWert(item, 'talentId')) || 0;
    const raw = talents.get(talentId);
    const t = raw ? talentMitBoni(raw, stats) : undefined;
    // Ammunition (TODO.md): Proben-Bonus der per munitionUid gewählten
    // Munition wirkt wie ein zusätzlicher atMod.
    const atMod = waffenStatZahl(item, 'atMod') + munitionProbenBonusFuer(item, data.items);
    return weaponProbe(atMod, bv.fk.ergebnis, t?.at ?? 0);
  };
  // Waffenloser Kampf ist KEIN Item (siehe WaffenlosCards-Kommentar unten) —
  // dieselbe weaponProbes()-Formel wie probesFor oben, aber auf einer rohen
  // `Row` statt einem `Item`. Nur Raufen/Ringen existieren (Spieler-
  // Entscheidung: die einzigen beiden Kampftalente für Waffenlosen Kampf) —
  // das Kampftalent wird deshalb NICHT mehr aus der Zeile gelesen (kein
  // Auswahlfeld mehr), sondern jedes Mal frisch über den Namen aus dem
  // Katalog aufgelöst, robuster als eine gespeicherte id.
  const waffenlosProbesFor = (technik: 'Raufen' | 'Ringen', row: Row) => {
    const talentId = kampfTalente.find((t) => t.name === technik)?.id ?? 0;
    const raw = talents.get(talentId);
    const t = raw ? talentMitBoni(raw, stats) : undefined;
    return weaponProbes(
      { at: Number(row.at) || 0, pa: Number(row.pa) || 0, bl: Number(row.bl) || 0 },
      base,
      { at: t?.at ?? 0, pa: t?.pa ?? 0, bl: t?.bl ?? 0 },
    );
  };
  // Spieler-Feedback: Faustschlag-Schaden (Raufen) wird vom RS eines an einer
  // Hand getragenen Gegenstands (Stahlhandschuhe, Schlagringe) geboostet.
  const handRsBonus = handRs(data.items, data.naturalArmor);

  const karten = {
    allItems: data.items,
    isGm: !!user.isGm,
    talentName: (id: string) => kampfTalente.find((t) => t.id === Number(id))?.name ?? '',
    talent: (id: string) => kampfTalente.find((t) => t.id === Number(id)),
    onAnzahl: setAnzahl,
    onEdit: (uid: string) => setItemDlg({ uid, schritt: 'eigenschaften' }),
  };

  return (
    <>
      <p className="muted">
        Basiswerte: AT {base.at} · PA {base.pa} · BL {base.bl} · FK {bv.fk.ergebnis} · INI {bv.ini.ergebnis}
      </p>
      <CollapsiblePanel collapseKey="list:waffenNahNeu" title="Nahkampfwaffen" rows={nahItems.length}>
        <WaffenCards
          {...karten}
          art="nah"
          items={nahItems}
          onAdd={() => setItemDlg({ neu: { waffenArt: 'nah' }, mode: 'waffe' })}
          proben={(item) => {
            const p = probesFor(item);
            return (
              <>
                <ProbeChip label="AT" value={p.at} title="Attacke — fertige Probe" roll={rollFor(item, 'at')} />
                <ProbeChip label="PA" value={p.pa} title="Parade — fertige Probe" roll={rollFor(item, 'pa')} />
                <ProbeChip label="BL" value={p.bl} title="Block — fertige Probe" roll={rollFor(item, 'bl')} />
              </>
            );
          }}
        />
      </CollapsiblePanel>
      <CollapsiblePanel collapseKey="list:waffenFernNeu" title="Fernkampfwaffen" rows={fernItems.length}>
        <WaffenCards
          {...karten}
          art="fern"
          items={fernItems}
          onAdd={() => setItemDlg({ neu: { waffenArt: 'fern' }, mode: 'waffe' })}
          proben={(item) => <ProbeChip label="FK" value={fkProbeFor(item)} title="Fernkampf — fertige Probe" roll={rollFor(item, 'fk')} />}
        />
      </CollapsiblePanel>
      <CollapsiblePanel collapseKey="list:waffenlos" title="Waffenloser Kampf" rows={2}>
        <WaffenlosCards
          rows={data.lists.waffenlos}
          onChange={(rows) => update('waffenlos', rows)}
          probesFor={waffenlosProbesFor}
          handRsBonus={handRsBonus}
        />
      </CollapsiblePanel>
      <CollapsiblePanel collapseKey="list:kampfstile" title="Kampfstile" rows={data.lists.kampfstile.length}>
        <Kampfstile rows={data.lists.kampfstile} onChange={(rows) => update('kampfstile', rows)} />
      </CollapsiblePanel>
      <BogenItemDialog zustand={itemDlg} onClose={() => setItemDlg(null)} />
    </>
  );
}

/**
 * Aufgeklappt-Zustand der Karten, je Schlüssel (Item-uid, Gruppen-Name,
 * Technik). Bewusst NICHT gespeichert: er beschreibt, was jemand gerade
 * ansieht. Im Druck ist alles offen: auf Papier gibt es kein Aufklappen.
 */
function useOffeneKarten() {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const forPrint = useDisplayMode() === 'print';
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return { isOpen: (key: string) => forPrint || open.has(key), toggle };
}

/** Ein beschrifteter Wert im aufgeklappten Block; ohne Wert fällt er ganz weg. */
function Feld({ label, title, wide, children }: {
  label: string;
  title?: string;
  /** Über die volle Breite — für Freitext, der sonst in eine Spalte gequetscht wird. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  if (children === '' || children === null || children === undefined) return null;
  return (
    <label className={wide ? 'chip-notiz' : undefined} title={title}>
      {label}
      <div className="static-value static-text">{children}</div>
    </label>
  );
}

const VERDECKT = (
  <span className="chip-verborgen" title="Von der Spielleitung noch nicht aufgedeckt">
    ???
  </span>
);
const SCHLOSS = (
  <span className="chip-verborgen" title="Für Spieler noch verborgen">
    {' '}
    🔒
  </span>
);

// Der Server schlägt die Waffe über ihre Item-id nach; ein frisch angelegtes,
// noch nicht gespeichertes Item hat keine — dort bleibt der Würfel-Knopf weg,
// bis gespeichert wurde.
function rollFor(item: Item, probe: 'at' | 'pa' | 'bl' | 'fk'): ProbeSource | undefined {
  return item.id ? { kind: 'weapon', itemId: item.id, probe } : undefined;
}

// Dieselbe Grund-Bedingung wie rollFor: keine gespeicherte Zeile, kein Würfel-
// Knopf. Zusätzlich ohne Schaden-Text kein Knopf — sonst würfelt man gegen
// eine leere Formel und bekommt nur eine Fehlermeldung. Liest den EFFEKTIVEN
// Wert (effektiverSchaden, inkl. Munitions-Zusatz falls gewählt) — eine noch
// verdeckte Schaden-Formel ist noch nicht würfelbar, auch nicht für die SL
// selbst (siehe `inhalt` in WaffenCard).
function damageRollFor(item: Item, allItems: Item[]): { kind: 'item'; itemId: number } | undefined {
  return item.id && effektiverSchaden(item, allItems).trim() ? { kind: 'item', itemId: item.id } : undefined;
}

/**
 * Fertige Probe im Kartenkopf — die Zahl, die am Tisch gewürfelt wird.
 * `roll` hängt den Würfel-Knopf an: eine einzelne Stelle für alle vier Chips
 * (AT/PA/BL am Nahkampf, FK am Fernkampf), statt vier gleiche Knöpfe an den
 * jeweiligen Aufrufstellen.
 */
function ProbeChip({
  label,
  value,
  title,
  roll,
}: {
  label: string;
  value: number;
  title: string;
  roll?: ProbeSource;
}) {
  return (
    <span className="wpn-chip" title={title}>
      <span className="wpn-chip-label">{label}</span>
      <span className="wpn-chip-val">{value}</span>
      {roll && <ProbeRollButton source={roll} title={`${title} (${label})`} />}
    </span>
  );
}

/** Welche Art Würfel-Knopf der Schaden-Chip zeigt — ein echtes Item (Nah-/
 * Fernkampfwaffe) oder eine Waffenlos-Technik (kein Item, siehe
 * roll.waffenlosDamage). Genau EIN Knopf-Typ, nie beide zugleich. */
type DamageRoll = { kind: 'item'; itemId: number } | { kind: 'waffenlos'; technik: 'Raufen' | 'Ringen' };

function CardHead({
  name,
  sub,
  schaden,
  rd,
  damageRoll,
  notiz,
  open,
  onToggle,
  count,
  children,
}: {
  name: string;
  sub: string;
  /** Roher Schaden-String (z.B. "1W6+2") — im Kopf schon sichtbar, nicht erst beim Ausklappen. */
  schaden: string;
  /** Rüstungsdurchdringung — steht mit im Schaden-Chip, eigener Wert wäre hier zu klein. */
  rd: string;
  /** Gesetzt (siehe damageRollFor), wenn diese Zeile Schaden würfelbar ist. */
  damageRoll?: DamageRoll;
  notiz: string;
  open: boolean;
  onToggle: () => void;
  /** Manual weapon stacking (TODO.md): Anzahl Waffen in der Gruppe — nur bei
   * einer Stapel-Kopfzeile gesetzt (>1), eine einzelne Waffe zeigt kein
   * Abzeichen. Stapel-Mitglieder müssen sich sonst in NICHTS gleichen (siehe
   * Item.waffenGruppe), daher zeigt die Kopfzeile keine Proben/Schaden mehr,
   * sobald count gesetzt ist (siehe die Aufrufstelle in WaffenCards). */
  count?: number;
  /** Die Proben-Chips — bei einer Stapel-Kopfzeile weggelassen (siehe count). */
  children?: React.ReactNode;
}) {
  return (
    <div
      className="wpn-head"
      role="button"
      tabIndex={0}
      aria-expanded={open}
      title={open ? 'Einklappen' : 'Ausklappen'}
      // The dice in the head roll; only a click beside them opens or closes the card.
      onClick={(e) => {
        if (!(e.target as Element).closest('.probe-roll')) onToggle();
      }}
      onKeyDown={(e) => {
        if ((e.target as Element).closest('.probe-roll')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggle();
        }
      }}
    >
      <CollapseChevron open={open} />
      <span className="wpn-name">{name || '(ohne Name)'}</span>
      {!!count && count > 1 && (
        <span className="wpn-count" title={`${count} Waffen in dieser Gruppe — unten einzeln aufklappbar`}>
          ×{count}
        </span>
      )}
      {/* Die Proben stehen DIREKT beim Namen, nicht am rechten Rand: auf einem
          breiten Schirm liegen sonst 1500px zwischen Waffe und ihren Zahlen,
          und man verliert die Zuordnung. Nähe schlägt hier die saubere
          Zahlenkolonne. */}
      <span className="wpn-probes">
        {schaden && (
          <span className="wpn-chip" title="Schaden">
            <span className="wpn-chip-label">Schaden</span>
            <span className="wpn-chip-val">{schaden}{rd && ` · RD ${rd}`}</span>
            {damageRoll?.kind === 'item' && (
              <WeaponDamageRollButton itemId={damageRoll.itemId} title={`${name || 'Waffe'} — Schaden`} />
            )}
            {damageRoll?.kind === 'waffenlos' && (
              <WaffenlosDamageRollButton technik={damageRoll.technik} title={`${name} — Schaden`} />
            )}
          </span>
        )}
        {children}
      </span>
      {sub && <span className="muted wpn-sub">{sub}</span>}
      {notiz && (
        <span className="wpn-note-flag" title={notiz} aria-label="Notiz vorhanden">
          📝
        </span>
      )}
    </div>
  );
}

function EmptyNote({ what }: { what: string }) {
  return <p className="muted collapsed-note">Keine {what}</p>;
}

interface WaffenFeldDef {
  feld: WaffenStatFeld | 'haltbarkeit';
  label: string;
  title?: string;
  wide?: boolean;
}

const HALTBARKEIT: WaffenFeldDef = { feld: 'haltbarkeit', label: 'Haltbarkeit' };
const RD: WaffenFeldDef = { feld: 'rd', label: 'RD', title: 'Rüstungsdurchdringung' };
const BESONDERES: WaffenFeldDef = { feld: 'besonderes', label: 'Besonderes', wide: true };

// Waffeneigene Boni sind, was die Waffe zur Probe beisteuert. Die fertige Zahl
// steht im Kartenkopf.
const WAFFEN_FELDER: Record<'nah' | 'fern', WaffenFeldDef[]> = {
  nah: [
    { feld: 'schaden', label: 'Schaden' },
    { feld: 'material', label: 'Material' },
    RD,
    HALTBARKEIT,
    { feld: 'reichweite', label: 'Reichweite' },
    { feld: 'iniBonus', label: 'Ini-Bonus' },
    { feld: 'anforderung', label: 'Anforderung' },
    { feld: 'expLevel', label: 'EXP/LVL' },
    { feld: 'talentId', label: 'Kampftalent' },
    { feld: 'at', label: 'AT-Bonus', title: 'Bonus dieser Waffe auf die Attacke' },
    { feld: 'pa', label: 'PA-Bonus', title: 'Bonus dieser Waffe auf die Parade' },
    { feld: 'bl', label: 'BL-Bonus', title: 'Bonus dieser Waffe auf den Block' },
    BESONDERES,
  ],
  fern: [
    { feld: 'schaden', label: 'Schaden' },
    { feld: 'eBE', label: 'Material' },
    RD,
    { feld: 'entfernung', label: 'Entfernung' },
    HALTBARKEIT,
    { feld: 'talentId', label: 'Kampftalent' },
    { feld: 'atMod', label: 'AT-Mod', title: 'Modifikator dieser Waffe auf die Fernkampfprobe' },
    { feld: 'munitionUid', label: 'Munition', title: 'Munition aus dem eigenen Inventar (Kategorie „Munition“)' },
    BESONDERES,
  ],
};

interface KartenProps {
  art: 'nah' | 'fern';
  allItems: Item[];
  isGm: boolean;
  talentName: (id: string) => string;
  talent: (id: string) => { name: string; gruppe: string } | undefined;
  /** Die fertigen Proben im Kartenkopf. */
  proben: (item: Item) => React.ReactNode;
  onAnzahl: (uid: string, anzahl: number) => void;
  onEdit: (uid: string) => void;
}

/** Sharpened or not, and for how many hits; a click switches it. */
function SchaerfeKnopf({ item }: { item: Item }) {
  const { charId, reload } = useChar();
  const kannOeffnen = useDialogeOffen();
  const [fehler, setFehler] = useState('');
  const an = item.schaerfe !== 0;
  if (!kannOeffnen && !an) return null;
  const rest = item.schaerfe === SCHAERFE_UNBEKANNT ? VERDECKT : item.schaerfe;
  const klick = (e: React.MouseEvent) => {
    e.stopPropagation(); // the card head folds the card
    setFehler('');
    apiPut(`/api/characters/${charId}/items/${item.uid}/schaerfe`, { an: !an })
      .then(() => reload())
      .catch((x) => setFehler(x instanceof Error ? x.message : 'Schärfen fehlgeschlagen'));
  };
  return (
    <>
      <button
        type="button"
        className={`small wpn-schaerfe${an ? ' wpn-schaerfe--an' : ''}`}
        aria-pressed={an}
        disabled={!kannOeffnen || !item.id}
        title={an ? 'Geschärft: 10 % mehr Schaden. Jeder Schadenswurf verbraucht einen Schlag. Ein Klick beendet es.' : '10 % mehr Schaden für Haltbarkeit / 20 Schläge'}
        onClick={klick}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {an ? <>Geschärft: {rest}</> : 'Schärfen'}
      </button>
      {fehler && <span className="error">{fehler}</span>}
    </>
  );
}

/** Eine einzelne Waffe, für sich oder innerhalb eines aufgeklappten Stapels. */
function WaffenCard({ item, open, onToggle, art, allItems, isGm, talentName, talent, proben, onAnzahl, onEdit }: KartenProps & {
  item: Item;
  open: boolean;
  onToggle: () => void;
}) {
  const kannOeffnen = useDialogeOffen();
  // Das Kampftalent steht bewusst NICHT im Kopf: es ist bereits in die
  // Proben eingerechnet, die daneben stehen.
  const exp = art === 'nah' ? waffenStatWert(item, 'expLevel') : '';
  const munition = art === 'fern' ? munitionFuer(item, allItems) : undefined;

  // Was in einem Feld steht: ein verdeckter Wert ist für die SL der echte mit
  // 🔒, für alle anderen „???" (der Server schickt ihnen den Wert gar nicht,
  // siehe ohneVerborgeneItems). Deshalb der ROHE Wert, nicht waffenStatWert.
  const inhalt = (feld: WaffenFeldDef['feld']): React.ReactNode => {
    if (feld === 'haltbarkeit') {
      if (item.haltbarkeitVerborgen && !isGm) return VERDECKT;
      if (item.haltbarkeitMax <= 0) return '';
      return (
        <>
          {item.haltbarkeitAktuell} / {item.haltbarkeitMax}
          {item.haltbarkeitVerborgen && SCHLOSS}
        </>
      );
    }
    const zeile = waffenStatZeile(item, feld);
    if (!zeile) return '';
    if (zeile.verborgen && !isGm) return VERDECKT;
    const wert =
      feld === 'talentId' ? talentName(zeile.wert)
      : feld === 'munitionUid' ? (allItems.find((it) => it.uid === zeile.wert)?.name ?? '')
      : zeile.wert;
    return zeile.verborgen && wert ? <>{wert}{SCHLOSS}</> : wert;
  };

  return (
    <div className={`wpn-card${open ? ' open' : ''}`}>
      <CardHead
        name={item.name}
        sub={exp ? `EXP/LVL ${exp}` : ''}
        schaden={effektiverSchaden(item, allItems)}
        rd={waffenStatWert(item, 'rd')}
        damageRoll={damageRollFor(item, allItems)}
        notiz={itemNotizGesamt(item)}
        open={open}
        onToggle={onToggle}
      >
        {(item.schaerfe !== 0 || schaerfbar(item, talent(waffenStatWert(item, 'talentId')))) && <SchaerfeKnopf item={item} />}
        {proben(item)}
      </CardHead>
      {open && (
        <div className="chip-editor">
          {WAFFEN_FELDER[art].map((f) => (
            <Feld key={f.feld} label={f.label} title={f.title} wide={f.wide}>
              {inhalt(f.feld)}
            </Feld>
          ))}
          {munition && (
            <label title="Bestand der gewählten Munition — ändert direkt das zugehörige Inventar-Item">
              Munitionsbestand
              <AlwaysEditable>
                <NumInput value={munition.anzahl} min={0} onChange={(v) => onAnzahl(munition.uid, v)} />
              </AlwaysEditable>
            </label>
          )}
          <Feld label="Notiz" wide>
            {item.notiz}
          </Feld>
          <ItemTexteAnzeige texte={item.texte} />
          {kannOeffnen && (
            <button type="button" className="small chip-del" onClick={() => onEdit(item.uid)}>
              Bearbeiten
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function WaffenCards({ items, onAdd, ...karte }: KartenProps & { items: Item[]; onAdd: () => void }) {
  const kannOeffnen = useDialogeOffen();
  const karten = useOffeneKarten();
  const stapel = useOffeneKarten();
  const card = (it: Item) => (
    <WaffenCard key={it.uid} {...karte} item={it} open={karten.isOpen(it.uid)} onToggle={() => karten.toggle(it.uid)} />
  );

  // Manual weapon stacking (TODO.md "Cosmetic grouping for non-unique weapon
  // stacks"): items sharing a non-empty item.waffenGruppe (player-set, see
  // groupWeaponItems) show as ONE Stapel-Kopfzeile with a „×N"-Abzeichen,
  // aufklappbar zu den einzelnen Karten darunter. Members can otherwise
  // differ in every respect, so the collapsed header shows only the group
  // name + count — no shared probes/Schaden/roll button, since those could
  // silently apply the wrong instance's numbers. Der Gruppen-Schlüssel ist der
  // Tag-Text (nicht die uid des ersten Mitglieds) — bleibt stabil, auch wenn
  // ausgerechnet das bisher erste Mitglied gelöscht wird.
  return (
    <>
      <div className="wpn-list">
        {groupWeaponItems(items).map((group) => {
          if (group.length === 1) return card(group[0]);
          const groupKey = group[0].waffenGruppe.trim();
          const groupOpen = stapel.isOpen(groupKey);
          return (
            <div className="wpn-card wpn-group" key={`gruppe:${groupKey}`}>
              <CardHead
                name={groupKey}
                sub=""
                schaden=""
                rd=""
                notiz={group.some((it) => itemNotizGesamt(it)) ? 'Mindestens ein Exemplar hat eine Notiz — siehe unten' : ''}
                open={groupOpen}
                onToggle={() => stapel.toggle(groupKey)}
                count={group.length}
              />
              {groupOpen && <div className="wpn-group-items">{group.map(card)}</div>}
            </div>
          );
        })}
        {items.length === 0 && <EmptyNote what={karte.art === 'nah' ? 'Nahkampfwaffen' : 'Fernkampfwaffen'} />}
      </div>
      {kannOeffnen && (
        <button type="button" className="small add-row" onClick={onAdd}>
          + Waffe
        </button>
      )}
    </>
  );
}

const KAMPFSTIL_FELDER: DialogFeld[] = listSectionById('kampfstile')!.columns.map((c) => ({ key: c.key, label: c.label }));

/** Kampfstile: Tabelle, ein Klick auf eine Zeile öffnet ihren Dialog. */
function Kampfstile({ rows, onChange }: { rows: Row[]; onChange: (rows: Row[]) => void }) {
  const kannOeffnen = useDialogeOffen();
  const [dlg, setDlg] = useState<{ neu: true } | { id: unknown; index: number } | null>(null);
  // By id: rows can shift while the dialog is open. Only a row that was not
  // saved yet has none; it is found by its place.
  const index = !dlg || 'neu' in dlg ? -1 : dlg.id != null ? rows.findIndex((r) => r.id === dlg.id) : dlg.index;
  const zeile = rows[index];
  const leer = { name: '', besonderes: '', [NOTIZ_KEY]: '' };
  return (
    <>
      {rows.length === 0 ? (
        <EmptyNote what="Kampfstile" />
      ) : (
        <div className="table-wrap">
          <table className="sheet abil-tab">
            <thead>
              <tr>
                {KAMPFSTIL_FELDER.map((f) => (
                  <th key={f.key}>{f.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={String(r.id ?? `neu-${i}`)}
                  className={kannOeffnen ? 'abil-editable' : undefined}
                  title={kannOeffnen ? 'Klicken zum Bearbeiten' : undefined}
                  onClick={kannOeffnen ? () => setDlg({ id: r.id, index: i }) : undefined}
                >
                  {KAMPFSTIL_FELDER.map((f) => (
                    <td key={f.key} className="static-text">
                      {String(r[f.key] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {kannOeffnen && (
        <button type="button" className="small add-row" onClick={() => setDlg({ neu: true })}>
          + Kampfstil
        </button>
      )}
      {dlg && 'neu' in dlg && (
        <FeldDialog
          titel="Kampfstil anlegen"
          knopf="Anlegen"
          pflicht="name"
          felder={KAMPFSTIL_FELDER}
          wert={leer}
          onClose={() => setDlg(null)}
          onSave={(p) => onChange([...rows, { ...leer, ...p }])}
        />
      )}
      {zeile && (
        <FeldDialog
          titel="Kampfstil bearbeiten"
          felder={KAMPFSTIL_FELDER}
          wert={zeile}
          onClose={() => setDlg(null)}
          onSave={(p) => onChange(rows.map((r, i) => (i === index ? { ...r, ...p } : r)))}
          onDelete={() => onChange(rows.filter((_, i) => i !== index))}
        />
      )}
    </>
  );
}

// Die einzigen beiden Kampftalente für Waffenlosen Kampf (Spieler-
// Entscheidung) — feste Reihenfolge, feste Beschriftung, kein Freitext-Name
// und kein Kampftalent-Auswahlfeld mehr nötig: welche Karte welches Talent
// meint, steht von vornherein fest.
const WAFFENLOS_TECHNIKEN = ['Raufen', 'Ringen'] as const;
type WaffenlosTechnik = (typeof WAFFENLOS_TECHNIKEN)[number];

const WAFFENLOS_FELDER: DialogFeld[] = [
  { key: 'tpKk', label: 'Schaden' },
  { key: 'ini', label: 'INI', zahl: true },
  { key: 'at', label: 'AT-Bonus', zahl: true },
  { key: 'pa', label: 'PA-Bonus', zahl: true },
  { key: 'bl', label: 'BL-Bonus', zahl: true },
  { key: 'notiz', label: 'Notiz' },
];
const zahl = (v: unknown) => (Number(v) ? String(Number(v)) : '');

/**
 * Waffenloser Kampf bekommt dieselbe Karten-Optik wie echte Waffen — bleibt
 * aber bewusst KEIN `Item`: eine Technik hat kein Gewicht, keine Körperstelle,
 * ist nicht handelbar und existiert einfach, solange der Charakter sie kennt.
 * Sie in char_items zu stecken würde sie zwangsläufig auch in Inventar/
 * Ausrüstung auftauchen lassen (jedes Item hat eine `location`), was für eine
 * reine Kampftechnik keinen Sinn ergibt. Bleibt deshalb die alte
 * `sec_waffenlos`-Zeilenliste (weiterhin ein Ganze-Liste-Ersatz über
 * `update('waffenlos', rows)`, wie jede andere Listen-Sektion — anders als
 * Items ist das hier weder gemeinsam genutzt noch nebenläufig bearbeitet),
 * nur die Darstellung wechselt von der generischen `ListEditor`-Tabelle auf
 * `wpn-card`. Kein Item heißt aber NICHT „nicht würfelbar" — AT/PA/BL und
 * Schaden werden serverseitig genauso frisch aus den Charakterwerten plus
 * dieser Zeile berechnet wie bei einer echten Waffe (siehe ProbeSource
 * kind: 'waffenlos' und roll.waffenlosDamage, ws.ts/diceSource.ts), nur ohne
 * den Umweg über eine Item-id.
 *
 * Genau zwei Karten, Raufen und Ringen (siehe WAFFENLOS_TECHNIKEN) — kein
 * Hinzufügen/Löschen mehr, jede vorhandene Zeile mit einem ANDEREN
 * `technik`-Wert bleibt beim Speichern unangetastet stehen (no-data-loss
 * rule), auch wenn die aktuelle Karten-Ansicht sie nicht mehr zeigt.
 */
function WaffenlosCards({
  rows,
  onChange,
  probesFor,
  handRsBonus,
}: {
  rows: Row[];
  onChange: (rows: Row[]) => void;
  probesFor: (technik: WaffenlosTechnik, row: Row) => { at: number; pa: number; bl: number };
  /** Spieler-Feedback: RS eines an einer Hand getragenen Gegenstands, boostet Raufens Schaden. */
  handRsBonus: number;
}) {
  const kannOeffnen = useDialogeOffen();
  const { isOpen, toggle } = useOffeneKarten();
  const [dlg, setDlg] = useState<WaffenlosTechnik | null>(null);
  const slotFor = (technik: WaffenlosTechnik): Row =>
    rows.find((r) => r.technik === technik) ?? { technik, tpKk: '', ini: 0, at: 0, pa: 0, bl: 0, notiz: '' };
  const setSlot = (technik: WaffenlosTechnik, patch: Partial<Row>) => {
    const idx = rows.findIndex((r) => r.technik === technik);
    if (idx >= 0) onChange(rows.map((r, j) => (j === idx ? { ...r, ...patch } : r)));
    else onChange([...rows, { ...slotFor(technik), ...patch }]);
  };

  return (
    <>
      <div className="wpn-list">
        {WAFFENLOS_TECHNIKEN.map((technik) => {
          const row = slotFor(technik);
          const probes = probesFor(technik, row);
          const schadenBasis = String(row.tpKk ?? '');
          const notiz = String(row.notiz ?? '');
          const boost = technik === 'Raufen' ? handRsBonus : 0;
          const schaden = kombiniereFormeln(schadenBasis, boost > 0 ? `+${boost}` : '');
          const open = isOpen(technik);
          return (
            <div className={`wpn-card${open ? ' open' : ''}`} key={technik}>
              <CardHead
                name={technik}
                sub=""
                schaden={schaden}
                rd=""
                damageRoll={schaden.trim() ? { kind: 'waffenlos', technik } : undefined}
                notiz={notiz}
                open={open}
                onToggle={() => toggle(technik)}
              >
                <ProbeChip label="AT" value={probes.at} title="Attacke — fertige Probe" roll={{ kind: 'waffenlos', technik, probe: 'at' }} />
                <ProbeChip label="PA" value={probes.pa} title="Parade — fertige Probe" roll={{ kind: 'waffenlos', technik, probe: 'pa' }} />
                <ProbeChip label="BL" value={probes.bl} title="Block — fertige Probe" roll={{ kind: 'waffenlos', technik, probe: 'bl' }} />
              </CardHead>
              {open && (
                <div className="chip-editor">
                  <Feld label="Schaden">{schadenBasis}</Feld>
                  {boost > 0 && (
                    <Feld
                      label="Handschutz-Bonus"
                      title="Höchster RS eines an einer Hand-Zone getragenen Gegenstands (Stahlhandschuhe, Schlagringe o.Ä.) — wird oben automatisch auf den Schaden addiert."
                    >
                      +{boost}
                    </Feld>
                  )}
                  <Feld label="INI">{zahl(row.ini)}</Feld>
                  <Feld label="AT-Bonus">{zahl(row.at)}</Feld>
                  <Feld label="PA-Bonus">{zahl(row.pa)}</Feld>
                  <Feld label="BL-Bonus">{zahl(row.bl)}</Feld>
                  <Feld label="Notiz" wide>
                    {notiz}
                  </Feld>
                  {kannOeffnen && (
                    <button type="button" className="small chip-del" onClick={() => setDlg(technik)}>
                      Bearbeiten
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {dlg && (
        <FeldDialog
          key={dlg}
          titel={`${dlg} bearbeiten`}
          felder={WAFFENLOS_FELDER}
          wert={slotFor(dlg)}
          onClose={() => setDlg(null)}
          onSave={(p) => setSlot(dlg, p)}
        />
      )}
    </>
  );
}
